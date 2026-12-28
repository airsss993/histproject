import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FeatureCollection } from 'geojson'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Avatar } from '../../shared/ui/Avatar.tsx'
import { LoadMark } from '../../shared/ui/Loader.tsx'
import { eventPath, profilePath, fetchAllEvents, fetchEvent, fetchMe, logoutUser, type User, formatDate, track, TYPE_LABEL, TYPE_PLURAL, TYPES, yearOf, type EventType, type HistEvent, type StarState } from './api.ts'
import { StarButton } from './Star.tsx'
import { MapView, type Inset, type MapHandle } from './MapView.tsx'
import { ProposeModal } from './Propose.tsx'
import { Presence } from './presence.tsx'
import { groupByRegion, loadRussia, regionOf, type RegionGroup } from './regions.ts'
import { Icon3D } from '../../shared/ui/Icon3D.tsx'
import { setGlobe, setTheme, useGlobe, useTheme } from '../../shared/ui/theme.ts'
import './public.css'
import './map.css'

export const MIN_YEAR = 862
export const MAX_YEAR = new Date().getFullYear()
export const ROMAN = ['IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI']

const yearLabel = (y: number) => (y >= MAX_YEAR ? 'н.в.' : String(y))
const plural = (n: number, [one, few, many]: [string, string, string]) => {
  const m10 = n % 10, m100 = n % 100
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
}
const clampYear = (v: number, dflt: number) => (Number.isFinite(v) ? Math.min(MAX_YEAR, Math.max(MIN_YEAR, v)) : dflt)

interface Filter { types: EventType[]; from: number; to: number }
const matches = (f: Filter, e: HistEvent) => {
  const y = yearOf(e)
  return (f.types.length === 0 || f.types.includes(e.eventType)) && y >= f.from && y <= f.to
}
const isDefault = (f: Filter) => f.types.length === 0 && f.from === MIN_YEAR && f.to === MAX_YEAR

const hasPeriod = (f: Filter) => f.from !== MIN_YEAR || f.to !== MAX_YEAR
const normalizeSearch = (value: string) => value.toLowerCase().replace(/ё/g, 'е').trim()

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; events: HistEvent[] }

export function useIsMobile() {
  const q = '(max-width: 640px)'
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return m
}

export const Logo: React.FC<{ short?: boolean; onClick?: () => void }> = ({ short, onClick }) => (
  <button type="button" className="pm-logo" onClick={onClick} aria-label="Россия - страна Героев, на карту">
    <img className="pm-logo-mark" src="/logo.svg" alt="" />
    <img className="pm-logo-mark ink" src="/logo-ink.svg" alt="" />
    <span className="pm-logo-text">{short ? 'Страна Героев' : 'Россия - страна Героев'}</span>
  </button>
)

const LINE = {
  find: 'M15 9A6 6 0 1 1 3 9a6 6 0 0 1 12 0ZM13.5 13.5 18 18',
  list: 'M7 5h10M7 10h10M7 15h10M3 5h.01M3 10h.01M3 15h.01',
  globe: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM3 10h14M10 3c5 5 5 9 0 14M10 3c-5 5-5 9 0 14',
  plus: 'M10 4v12M4 10h12',
  minus: 'M4 10h12',
  next: 'M4 10h12M11 5l5 5-5 5',
  prev: 'M16 10H4M9 5l-5 5 5 5',
  menu: 'M3 7h14M3 13h14',
  close: 'M5 5l10 10M15 5L5 15',
  down: 'M6 8.5l4 4 4-4',
  share: 'M10 13V3M6.5 6 10 3l3.5 3M4 11v5h12v-5',
  sun: 'M13.5 10a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4',
  moon: 'M16 12A6.5 6.5 0 0 1 8 4a6.5 6.5 0 1 0 8 8Z',
}
const Line: React.FC<{ d: keyof typeof LINE; size?: number }> = ({ d, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={LINE[d]} /></svg>
)

// Меню шапки карты и профиля: разделы капсулой, тема, вход или аккаунт. На телефоне всё, кроме темы, в одном меню.
// children - то, что нужно только карте (поиск).
export const HeaderNav: React.FC<{
  me: User | null; mobile: boolean; onLogout: () => void; onPropose: () => void; children?: React.ReactNode
}> = ({ me, mobile, onLogout, onPropose, children }) => {
  const theme = useTheme()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [adminRole, setAdminRole] = useState<'admin' | 'super_admin' | null>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!me) { setAdminRole(null); return }
    const ac = new AbortController()
    fetch(`${import.meta.env.VITE_API_BASE ?? ''}/api/v1/auth/session`, { credentials: 'include', signal: ac.signal })
      .then(async r => { const role = r.ok ? (await r.json()).admin.role : null; if (!ac.signal.aborted) setAdminRole(role) }).catch(() => {})
    return () => ac.abort()
  }, [me?.id])
  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  const other = theme === 'light' ? 'dark' : 'light'
  const links = (cls?: string) => <>
    <Link to="/map" className={cls && `${cls}${pathname === '/map' ? ' on' : ''}`} onClick={() => setOpen(false)}>Карта</Link>
    <Link to="/about" className={cls} onClick={() => setOpen(false)}>О проекте</Link>
    <button type="button" className={cls} onClick={() => { setOpen(false); onPropose() }}>Предложить событие</button>
  </>
  return <>
    {!mobile && <nav className="pm-nav" aria-label="Разделы">{links('pm-nav-item')}</nav>}
    {children}
    <div className="pm-head-nav">
      <button type="button" className="pm-theme" onClick={() => setTheme(other)}
        aria-label={other === 'light' ? 'Светлая тема' : 'Тёмная тема'} title={other === 'light' ? 'Светлая тема' : 'Тёмная тема'}>
        <Line d={other === 'light' ? 'sun' : 'moon'} />
      </button>
      {me || mobile
        ? <div className="pm-account" ref={menu}>
            <button type="button" className={`pm-user${mobile ? ' burger' : ''}`} aria-label={mobile ? 'Меню' : 'Меню аккаунта'} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(v => !v)}>
              {mobile ? <Line d={open ? 'close' : 'menu'} /> : me && <>
                <Avatar seed={me.publicId} size={30} />
                <span className="pm-user-name">{me.firstName}{me.lastName ? ` ${me.lastName[0]}.` : ''}</span>
                <span className="pm-user-caret"><Line d="down" size={18} /></span>
              </>}
            </button>
            <Presence>{open && <div className="pm-account-menu pm-glass">
              {me && <div className="pm-account-head"><Avatar seed={me.publicId} size={34} /><span><strong>{me.firstName} {me.lastName}</strong>{adminRole && <small>{adminRole === 'super_admin' ? 'Супер-админ' : 'Модератор'}</small>}</span></div>}
              {mobile && links()}
              {me && <Link to={profilePath(me.publicId)} onClick={() => setOpen(false)}>Мой профиль</Link>}
              {me && adminRole && <Link to="/admin" onClick={() => setOpen(false)}>Панель модератора</Link>}
              {me
                ? <button type="button" onClick={() => { setOpen(false); onLogout() }}>Выйти</button>
                : <Link to="/login">Войти</Link>}
            </div>}</Presence>
          </div>
        : <Link to="/login" className="pm-btn-ghost pm-login">Войти</Link>}
    </div>
  </>
}

/** События с прошлого показа карты: при возврате на неё рисуем сразу, свежий список догружаем в фоне. */
let eventsCache: HistEvent[] | undefined

export const PublicMap: React.FC = () => {
  const globe = useGlobe()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const mapRef = useRef<MapHandle>(null)
  const [vw, vh] = useViewport()

  const q = params.get('q') ?? ''
  const applied: Filter = useMemo(() => ({
    types: (params.get('types') ?? '').split(',').filter((t): t is EventType => TYPES.includes(t as EventType)),
    from: clampYear(Number(params.get('from') ?? MIN_YEAR), MIN_YEAR),
    to: clampYear(Number(params.get('to') ?? MAX_YEAR), MAX_YEAR),
  }), [params])
  const eventParam = params.get('event')
  const selectedId = eventParam && /^\d+$/.test(eventParam) && Number.isSafeInteger(Number(eventParam)) ? Number(eventParam) : null

  const patch = useCallback((next: Record<string, string | null>) => {
    setParams(prev => {
      const p = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(next)) v === null || v === '' ? p.delete(k) : p.set(k, v)
      return p
    }, { replace: true })
  }, [setParams])
  // Лента внизу карты - основной вид, список открывается рядом с картой (на телефоне поверх неё). 'find' - сразу с курсором в поиске.
  const [list, setList] = useState<false | 'open' | 'find'>(false)
  const [preview, setPreview] = useState(false)
  const [load, setLoad] = useState<Load>(() => eventsCache ? { status: 'ready', events: eventsCache } : { status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const abortRef = useRef<AbortController | undefined>(undefined)
  const proposeOpen = params.get('propose') === '1'
  // undefined - сессия ещё проверяется, null - гость.
  const [me, setMe] = useState<User | null | undefined>(undefined)
  useEffect(() => {
    const ac = new AbortController()
    fetchMe(ac.signal).then(setMe, () => { if (!ac.signal.aborted) setMe(null) })
    return () => ac.abort()
  }, [])
  const toLogin = () => {
    const next = new URLSearchParams(params)
    next.set('propose', '1')
    next.set('start', '1')
    navigate('/login', { state: { back: `/map?${next}` } })
  }
  // Сначала ответ сервера, потом сброс: иначе следующий fetchMe успеет вернуть ещё живую сессию.
  const logout = async () => { await logoutUser(); setMe(null) }

  useEffect(() => {
    const ac = new AbortController()
    abortRef.current = ac
    // С кэшем обновляем молча: без плашки, а ошибка оставляет то, что уже на карте.
    const quiet = attempt === 0 && !!eventsCache
    if (!quiet) setLoad({ status: 'loading' })
    // Ответ устаревшего запуска эффекта не должен перетирать текущий.
    fetchAllEvents(ac.signal).then(
      events => { if (abortRef.current === ac) setLoad({ status: 'ready', events }) },
      () => { if (abortRef.current === ac && !quiet) setLoad({ status: 'error' }) },
    )
    return () => ac.abort()
  }, [attempt])
  useEffect(() => { if (load.status === 'ready') eventsCache = load.events }, [load])

  const events = load.status === 'ready' ? load.events : []
  const searched = useMemo(() => {
    const words = normalizeSearch(q).split(/\s+/).filter(Boolean)
    if (!words.length) return events
    return events.filter(e => {
      const text = normalizeSearch(`${e.title} ${yearOf(e)} ${e.description}`)
      return words.every(word => text.includes(word))
    })
  }, [events, q])
  const found = useMemo(() => searched.filter(e => matches(applied, e)), [searched, applied])
  // Лента по регионам: регион события считаем по полигонам russia-regions.geojson.
  const [fc, setFc] = useState<FeatureCollection | null>(null)
  useEffect(() => {
    let live = true
    loadRussia().then(f => { if (live) setFc(f) }, () => {})
    return () => { live = false }
  }, [])
  const groups = useMemo(() => (list && fc ? groupByRegion(found, fc) : null), [list, found, fc])
  // Выбранный регион; события берём из свежих групп, у региона без событий список пуст.
  const [region, setRegion] = useState<RegionGroup | null>(null)
  useEffect(() => { if (!list) setRegion(null) }, [list])
  const picked = useMemo(() => region && (groups?.find(g => g.iso === region.iso && g.name === region.name) ?? { ...region, events: [] }), [region, groups])

  const foundIds = useMemo(() => new Set((picked?.events ?? found).map(e => e.id)), [picked?.events, found])
  const isActive = useCallback((e: HistEvent) => foundIds.has(e.id), [foundIds])

  // Событие из ссылки может не попасть в список (снято, ещё грузится) - спрашиваем отдельно.
  const [extra, setExtra] = useState<{ id: number; event?: HistEvent | null; failed?: boolean } | null>(null)
  const inList = events.find(e => e.id === selectedId)
  useEffect(() => {
    if (selectedId === null || inList || load.status !== 'ready' || extra?.id === selectedId) return
    const ac = new AbortController()
    fetchEvent(selectedId, ac.signal).then(
      event => { if (!ac.signal.aborted) setExtra({ id: selectedId, event }) },
      () => { if (!ac.signal.aborted) setExtra({ id: selectedId, failed: true }) },
    )
    return () => ac.abort()
  }, [selectedId, inList, load.status, extra])
  const selected = inList ?? (extra?.id === selectedId ? extra.event : undefined)

  const missingEvent = eventParam !== null && (selectedId === null || selected === null)
  const detailFailed = extra?.id === selectedId && extra.failed

  // В ленте всегда есть выбранное событие: без ссылки это середина хроники, по возможности с обложкой
  // и не в Антарктиде, иначе карта открывается пустым морем.
  const tape = useMemo(() => [...found].sort(byDate), [found])
  const start = useMemo(() => { const c = tape.filter(e => e.previewImageUrl && e.latitude > 40); return (c.length ? c : tape)[(c.length || tape.length) >> 1] }, [tape])
  const current = selectedId === null ? start : selected ?? undefined
  const select = (id: number) => { patch({ event: String(id) }); if (mobile) setList(false) }
  const closeCard = () => patch({ event: null })
  const applyFilter = (f: Filter) => patch({
    types: f.types.join(','),
    from: f.from === MIN_YEAR ? null : String(f.from),
    to: f.to === MAX_YEAR ? null : String(f.to),
    ...(selected && !matches(f, selected) ? { event: null } : {}),
  })
  // Звезда меняет само событие из ответа сервера: и в списке, и в отдельно запрошенном.
  const onStar = (id: number, star: StarState) => {
    setLoad(l => l.status === 'ready' ? { ...l, events: l.events.map(e => e.id === id ? { ...e, ...star } : e) } : l)
    setExtra(x => x?.event?.id === id ? { ...x, event: { ...x.event, ...star } } : x)
  }
  const closeList = () => setList(false)
  const resetFilters = () => patch({ q: null, types: null, from: null, to: null })
  const propose = () => patch({ propose: '1' })
  const closePropose = () => patch({ propose: null, start: null })

  // Век в капсуле - век выбранного события, стрелки ведут к ближайшему веку, где события есть.
  const century = current && centuryOf(current)
  const stepTo = (dir: 1 | -1) => {
    if (!century) return undefined
    const next = dir > 0 ? tape.find(e => centuryOf(e) > century) : [...tape].reverse().find(e => centuryOf(e) < century)
    return next && tape.find(e => centuryOf(e) === centuryOf(next))
  }

  const showCard = selectedId !== null && !missingEvent && !detailFailed && load.status !== 'error'
  const selectedEventId = selected?.id
  useEffect(() => {
    if (showCard && selectedEventId !== undefined) track('card_open', selectedEventId)
  }, [showCard, selectedEventId])
  const overlay = load.status === 'error'
    ? { kind: 'error', title: 'Нет связи с сервером', text: 'Фильтры и период сохранены.', action: 'Повторить', run: () => setAttempt(a => a + 1) }
    : missingEvent
      ? { kind: 'empty', title: 'Событие не найдено', text: 'Возможно, его убрали с карты или ссылка устарела.', action: 'Продолжить поиск', run: closeCard }
      : detailFailed
        ? { kind: 'error', title: 'Не удалось открыть событие', text: 'Карта и поиск доступны.', action: 'Повторить', run: () => setExtra(null) }
        : load.status === 'ready' && !events.length
          ? { kind: 'empty', title: 'Событий пока нет', text: 'На карте ещё ничего не опубликовано.', action: 'Предложить событие', run: propose }
          : load.status === 'ready' && !found.length && !list
            ? { kind: 'empty', title: 'Ничего не нашлось', text: 'По этим условиям событий нет.', action: 'Сбросить условия', run: resetFilters }
            : null

  // Окно всегда вторым в фрагменте: при смене ветки React сохраняет черновик заявки.
  const modal = <ProposeModal key={me?.publicId ?? 'guest'} open={proposeOpen && me !== undefined} account={me ?? null}
    start={params.get('start') === '1'} mobile={mobile} onLogin={toLogin} onClose={closePropose} />
  const chips = (!isDefault(applied) || q.trim()) && <ActiveFilters filter={applied} query={q} onChange={applyFilter} onClearQuery={() => patch({ q: null })} />
  // Свободная часть карты: сюда подвозим выбранную точку и сюда вписываем регион.
  const inset: Inset = list && !mobile
    ? { left: listWidth(vw) + 40, top: 110, right: 90, bottom: 60 }
    : mobile
      ? { left: 70, top: 90, right: 70, bottom: vh - tapeTop(vh) + 150 }
      : { left: Math.max(480, vw * 0.4), top: 120, right: 130, bottom: 300 }
  // Клик по региону на шаре выбирает его, повторный - снимает выбор.
  const pickAt = (lat: number, lng: number) => {
    const r = fc && regionOf(fc, lng, lat)
    if (r) setRegion(picked?.iso === r.iso ? null : { iso: r.iso, name: r.name, bbox: r.bbox, events: [] })
  }

  const shown = !overlay && !(list && mobile)
  return (
    <>
    <div className={`pm-root pm-atlas${list ? ' listing' : ''}${preview ? ' previewing' : ''}`}>
      <MapView ref={mapRef} events={events} isActive={isActive} selectedId={overlay ? null : list ? (showCard ? selectedId : null) : current?.id ?? null}
        onSelect={select} globe={globe} inset={inset} onMapClick={list ? pickAt : undefined} pad={mobile ? 16 : 48} labels={!mobile}
        callout={list && showCard && !mobile && selected && <Card key={selected.id} e={selected} onClose={closeCard} onStar={onStar} />} />
      <div className="mp-scrim" />

      <div role="banner" className="pm-header mp-header">
        {!(list && !mobile) && <Logo short={mobile || vw < 1180} onClick={() => { setList(false); setPreview(false); navigate('/map') }} />}
        <HeaderNav me={me ?? null} mobile={mobile} onLogout={logout} onPropose={propose}>
          {!mobile && !list && <div className="pm-nav mp-find" role="search">
            <button type="button" className="mp-find-open" onClick={() => setList('find')}><Line d="find" /><span>Найти событие</span></button>
            <button type="button" className="pm-nav-item icon" onClick={() => setList('open')} aria-label="Все события списком" title="Все события списком"><Line d="list" /></button>
          </div>}
        </HeaderNav>
      </div>
      {!list && chips && <div className="mp-chips">{chips}</div>}

      {load.status === 'loading' && <div className="mp-loading" role="status"><LoadMark />Загружаем события</div>}

      {shown && !list && current && <Lead key={current.id} e={current} search={params.toString()} preview={preview} mobile={mobile} onPreview={setPreview} onStar={onStar} />}
      {shown && !preview && !mobile && <div className="mp-zoom" role="group" aria-label="Управление картой">
        <button type="button" onClick={() => mapRef.current?.zoomBy(1.6)} aria-label="Приблизить" title="Приблизить"><Line d="plus" /></button>
        <button type="button" onClick={() => mapRef.current?.zoomBy(1 / 1.6)} aria-label="Отдалить" title="Отдалить"><Line d="minus" /></button>
        <button type="button" onClick={() => setGlobe(!globe)} className={globe ? 'on' : ''} aria-pressed={globe} aria-label="Глобус" title="Глобус"><Line d="globe" /></button>
      </div>}
      {shown && !list && current && century && <>
        <Tape events={tape} current={current} width={vw} mobile={mobile} quiet={preview && !mobile} onSelect={select} />
        {!(preview && !mobile) && <div className="mp-century" role="group" aria-label="Век">
          <CenturyStep dir={-1} to={stepTo(-1)} onSelect={select} />
          {!mobile && <span className="mp-century-near">{ROMAN[century - 10]}</span>}
          <strong aria-live="polite">{ROMAN[century - 9]} век</strong>
          {!mobile && <span className="mp-century-near">{ROMAN[century - 8]}</span>}
          <CenturyStep dir={1} to={stepTo(1)} onSelect={select} />
          {mobile && <>
            <i />
            <button type="button" onClick={() => setList('find')} aria-label="Найти событие"><Line d="find" /></button>
            <button type="button" onClick={() => setList('open')} aria-label="Все события списком"><Line d="list" /></button>
          </>}
        </div>}
      </>}

      <Presence>{shown && !list && preview && current && <Preview e={current} search={params.toString()} mobile={mobile} onClose={() => setPreview(false)} />}</Presence>
      <Presence>{list && <List mobile={mobile} focus={list === 'find'} query={q} onQuery={v => patch({ q: v, event: null })}
        types={applied.types} onTypes={types => applyFilter({ ...applied, types })} searched={searched.filter(e => matches({ ...applied, types: [] }, e))}
        chips={hasPeriod(applied) && <ActiveFilters filter={{ ...applied, types: [] }} query="" onChange={f => applyFilter({ ...f, types: applied.types })} onClearQuery={() => {}} />}
        events={found} loading={load.status === 'loading'} groups={groups} picked={picked} onPick={setRegion} selectedId={selectedId} onSelect={select} onClose={closeList}
        onRegion={(g, close) => { if (!mobile) mapRef.current?.focusRegion(g?.iso ?? null, g?.bbox, close) }} />}</Presence>

      <Presence>{overlay && !(list && mobile) && (
        <div className={`pm-state pm-glass pm-state-${overlay.kind}`} role={overlay.kind === 'error' ? 'alert' : 'status'}>
          <div className="pm-state-title" key={`t${overlay.kind}`}>{overlay.title}</div>
          <div className="pm-state-text" key={`x${overlay.kind}`}>{overlay.text}</div>
          <button type="button" className="pm-btn" onClick={overlay.run}>{overlay.action}</button>
        </div>
      )}</Presence>
    </div>
    {modal}
    </>
  )
}

const byDate = (a: HistEvent, b: HistEvent) => a.eventDate.localeCompare(b.eventDate)
const centuryOf = (e: HistEvent) => Math.ceil(yearOf(e) / 100)
const listWidth = (vw: number) => Math.min(590, vw * 0.5)
/** Верх ленты на телефоне: плитка, под ней описание, кнопки и капсула веков. */
const tapeTop = (vh: number) => vh - 446

function useViewport() {
  const read = () => [window.innerWidth, window.innerHeight] as const
  const [size, setSize] = useState(read)
  useEffect(() => {
    const on = () => setSize(read())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

/** Обложка события; если её нет или файл не открылся - поле с иконкой типа. */
const Cover: React.FC<{ e: HistEvent; icon: number; className: string }> = ({ e, icon, className }) => {
  const [broken, setBroken] = useState<string | null>(null)
  return e.previewImageUrl && broken !== e.previewImageUrl
    ? <img className={className} src={e.previewImageUrl} alt="" loading="lazy" draggable={false} onError={() => setBroken(e.previewImageUrl ?? null)} />
    : <span className={`${className} mp-nocover`}><Icon3D name={e.eventType} size={icon} /></span>
}

function useShare(e: HistEvent) {
  const [copied, setCopied] = useState(false)
  const share = async () => {
    const url = `${location.origin}/map?event=${e.id}`
    if (navigator.share) { navigator.share({ title: e.title, url }).catch(() => {}); return }
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return { share, copied }
}

const ShareButton: React.FC<{ e: HistEvent }> = ({ e }) => {
  const { share, copied } = useShare(e)
  return <>
    <button type="button" className="pm-btn-ghost pm-round" onClick={share} aria-label="Поделиться" title="Поделиться"><Line d="share" /></button>
    {copied && <span className="mp-copied" role="status">Ссылка скопирована</span>}
  </>
}

const SiteLink: React.FC<{ e: HistEvent; search: string; className?: string; children: React.ReactNode }> = ({ e, search, className, children }) => (
  <Link className={className} to={eventPath(e.id)} state={{ mapSearch: search }} onClick={() => track('card_click', e.id)}>{children}</Link>
)

type OnStar = (id: number, star: StarState) => void

/** Выбранное событие слева от карты, при предпросмотре - колонка рядом с окном сайта. */
const Lead: React.FC<{
  e: HistEvent; search: string; preview: boolean; mobile: boolean; onPreview: (on: boolean) => void; onStar: OnStar
}> = ({ e, search, preview, mobile, onPreview, onStar }) => {
  const star = <StarButton id={e.id} stars={e.stars} starred={e.starred} onChange={s => onStar(e.id, s)} className="pm-btn-ghost" />
  const open = preview && !mobile
  return (
    <article className="mp-lead">
      <div className="mp-lead-head">
        <div className="mp-year">{yearOf(e)}</div>
        <h1 className="mp-title"><SiteLink e={e} search={search}>{e.title}</SiteLink></h1>
      </div>
      <div className="mp-lead-body">
        {e.description && <p className="mp-text">{e.description}</p>}
        <div className="mp-meta"><Icon3D name={e.eventType} size={32} />{formatDate(e.eventDate)}, {TYPE_LABEL[e.eventType].toLowerCase()}</div>
        {open && <div className="mp-meta"><Icon3D name="eye" size={32} />{e.visitors} {plural(e.visitors, ['посетитель', 'посетителя', 'посетителей'])}</div>}
        <div className="mp-actions">
          {open
            ? <SiteLink e={e} search={search} className="pm-btn">Открыть сайт<Line d="next" /></SiteLink>
            : <button type="button" className="pm-btn" onClick={() => onPreview(true)}>Предпросмотр<Line d="next" /></button>}
          {star}
          {open && <ShareButton e={e} />}
        </div>
      </div>
    </article>
  )
}

/** Сайт события поверх карты. Просмотр не засчитывается: счётчик ведёт только страница события. */
const Preview: React.FC<{ e: HistEvent; search: string; mobile: boolean; onClose: () => void; className?: string }> = ({ e, search, mobile, onClose, className = '' }) => {
  const [loaded, setLoaded] = useState<number>()
  const close = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    close.current?.focus({ preventScroll: true })
    const escape = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onCloseRef.current() }
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('keydown', escape); before?.focus?.({ preventScroll: true }) }
  }, [])
  return (
    <section className={`mp-window ${className}`} inert={className.endsWith(' out')} aria-label={`Предпросмотр: ${e.title}`}>
      <header className="mp-window-bar">
        <Icon3D name="site" size={26} /><span>{mobile ? e.title : 'Сайт автора'}</span>
        <button ref={close} type="button" onClick={onClose}>Закрыть</button>
      </header>
      <div className="mp-window-body">
        {loaded !== e.id && <div className="mp-window-wait" role="status"><LoadMark />Открываем сайт</div>}
        <iframe key={e.id} title={e.title} src={e.siteUrl} sandbox="allow-scripts allow-forms allow-popups" onLoad={() => setLoaded(e.id)} />
      </div>
      {mobile && <footer className="mp-window-foot"><SiteLink e={e} search={search} className="pm-btn">Открыть сайт<Line d="next" /></SiteLink><ShareButton e={e} /></footer>}
    </section>
  )
}

const CenturyStep: React.FC<{ dir: 1 | -1; to: HistEvent | undefined; onSelect: (id: number) => void }> = ({ dir, to, onSelect }) => (
  <button type="button" disabled={!to} onClick={() => to && onSelect(to.id)}
    aria-label={to ? `${ROMAN[centuryOf(to) - 9]} век` : dir > 0 ? 'Позже событий нет' : 'Раньше событий нет'}><Line d={dir > 0 ? 'next' : 'prev'} /></button>
)

// Размеры ленты: выбранная плитка w x h, обычная tw x th, y - линия времени, верх подъёма top и его пик.
const TAPE = {
  wide: { w: 276, tw: 172, gap: 16, y: 92, top: 48, peak: 30 },
  phone: { w: 288, tw: 220, gap: 16, y: 40, top: 23, peak: 7 },
}
// Дальше экрана плитки не рисуем: на хронике в сотни событий остаётся два десятка кнопок.
const NEAR = 5, FAR = 10

/** Линия времени: ровная, над выбранной плиткой поднимается и огибает её. */
const arc = (w: number, y: number, top: number, peak: number, x0: number, x1: number) => {
  const c = (x0 + x1) / 2
  return `M0 ${y}H${x0 - 40}C${x0 - 18} ${y} ${x0 - 20} ${top} ${x0 + 14} ${top}H${c - 54}C${c - 24} ${top} ${c - 10} ${top - 3} ${c} ${peak}C${c + 10} ${top - 3} ${c + 24} ${top} ${c + 54} ${top}H${x1 - 14}C${x1 + 20} ${top} ${x1 + 18} ${y} ${x1 + 40} ${y}H${w}`
}

const Tape: React.FC<{
  events: HistEvent[]; current: HistEvent; width: number; mobile: boolean; quiet: boolean; onSelect: (id: number) => void
}> = ({ events, current, width, mobile, quiet, onSelect }) => {
  const box = useRef<HTMLElement>(null)
  const size = mobile ? TAPE.phone : TAPE.wide
  const step = size.tw + size.gap
  const x0 = mobile ? 16 : Math.round(Math.max(360, width * 0.33))
  // Открытое по ссылке событие может не подходить под фильтр: показываем его на своём месте в хронике.
  const items = useMemo(() => events.some(e => e.id === current.id) ? events : [...events, current].sort(byDate), [events, current])
  const index = items.findIndex(e => e.id === current.id)
  const go = (to: number) => { const e = items[Math.max(0, Math.min(items.length - 1, to))]; if (e && e.id !== current.id) onSelect(e.id) }
  const goRef = useRef(go)
  goRef.current = go
  const indexRef = useRef(index)
  indexRef.current = index

  // Колесо и тачпад листают по одному: один жест не проматывает век целиком.
  useEffect(() => {
    const el = box.current!
    let sum = 0, last = 0
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault()
      if (ev.timeStamp - last > 250) sum = 0
      last = ev.timeStamp
      sum += Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY
      if (Math.abs(sum) < 60) return
      goRef.current(indexRef.current + Math.sign(sum))
      sum = 0
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Протяжка: лента едет за пальцем, отпустили - встаёт ближайшее событие.
  const drag = useRef<{ x: number; dx: number; moved: boolean } | null>(null)
  const setDrag = (dx: number, live: boolean) => {
    box.current!.style.setProperty('--drag', `${dx}px`)
    box.current!.classList.toggle('dragging', live)
  }
  const drop = () => {
    const d = drag.current
    if (!d?.moved) { drag.current = null; return }
    setDrag(0, false)
    const n = Math.round(-d.dx / step) || (Math.abs(d.dx) > 40 ? -Math.sign(d.dx) : 0)
    if (n) go(index + n)
    // Клик после протяжки приходит следом - его гасит onClickCapture.
    setTimeout(() => { drag.current = null }, 0)
  }
  const line = arc(width, size.y, size.top, size.peak, x0, x0 + size.w)

  return (
    <section ref={box} className={`mp-tape${quiet ? ' quiet' : ''}`} aria-label="Хроника событий"
      onKeyDown={ev => {
        const dir = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0
        if (dir) { ev.preventDefault(); go(index + dir) }
      }}
      onPointerDown={ev => { if (ev.button === 0) drag.current = { x: ev.clientX, dx: 0, moved: false } }}
      onPointerMove={ev => {
        const d = drag.current
        if (!d) return
        if (!ev.buttons) { drop(); return }
        d.dx = ev.clientX - d.x
        if (!d.moved && Math.abs(d.dx) > 8) { d.moved = true; box.current!.setPointerCapture(ev.pointerId) }
        if (d.moved) setDrag(d.dx, true)
      }}
      onPointerUp={drop} onPointerCancel={drop}
      onClickCapture={ev => { if (drag.current?.moved) { ev.preventDefault(); ev.stopPropagation() } }}>
      <svg className="mp-line" width={width} height={size.y + 20} aria-hidden="true">
        <defs>
          <linearGradient id="mp-line" gradientUnits="userSpaceOnUse" x1="0" x2={width} y1="0" y2="0">
            <stop offset="0" stopOpacity="0" /><stop offset={Math.min(0.14, x0 / width / 2)} stopOpacity={mobile ? 0.9 : 0.5} />
            <stop offset={x0 / width} stopOpacity="1" /><stop offset={Math.min(1, (x0 + size.w) / width)} stopOpacity="1" />
            <stop offset="1" stopOpacity={mobile ? 0.6 : 0} />
          </linearGradient>
        </defs>
        <path className="mp-line-glow" d={line} strokeDasharray={`0 ${x0 - 40 > 0 ? x0 - 40 : 0} ${size.w + 110} 9999`} />
        <path className="mp-line-path" d={line} stroke="url(#mp-line)" />
      </svg>
      <div className="mp-tiles">
        {items.map((e, i) => {
          const k = i - index
          if (k < -NEAR || k > FAR) return null
          return (
            <button key={e.id} type="button" className={`mp-tile${k === 0 ? ' on' : ''}`} aria-current={k === 0 || undefined} draggable={false}
              aria-label={`${yearOf(e)}, ${e.title}`} style={{ '--x': `${x0 + k * step + (k > 0 ? size.w - size.tw : 0)}px` } as React.CSSProperties} onClick={() => onSelect(e.id)}>
              <b>{yearOf(e)}</b><i />
              <Cover e={e} icon={58} className="mp-pic" />
              <span>{e.title}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** Карточка у точки, когда рядом открыт список. */
const Card: React.FC<{ e: HistEvent; onClose: () => void; onStar: OnStar }> = ({ e, onClose, onStar }) => {
  const { search } = useLocation()
  return (
    <article className="mp-card">
      <Cover e={e} icon={72} className="mp-card-pic" />
      <button type="button" className="pm-close" onClick={onClose} aria-label="Закрыть"><Line d="close" size={18} /></button>
      <div className="mp-card-body">
        <div className="mp-card-year">{yearOf(e)}</div>
        <h2>{e.title}</h2>
        <div className="mp-meta"><Icon3D name={e.eventType} size={32} />{TYPE_LABEL[e.eventType]}</div>
        <div className="mp-actions">
          <SiteLink e={e} search={search} className="pm-btn">Открыть сайт</SiteLink>
          <StarButton id={e.id} stars={e.stars} starred={e.starred} onChange={s => onStar(e.id, s)} className="pm-btn-ghost" />
        </div>
      </div>
    </article>
  )
}

const ActiveFilters: React.FC<{ filter: Filter; query: string; onChange: (f: Filter) => void; onClearQuery: () => void }> = ({ filter, query, onChange, onClearQuery }) => (
  <div className="pm-chips" role="group" aria-label="Активные условия">
    {query.trim() && <button type="button" className="on" aria-label="Очистить поиск" onClick={onClearQuery}>{query.trim()} <Line d="close" size={16} /></button>}
    {hasPeriod(filter) && (
      <button type="button" className="on" aria-label="Снять фильтр по периоду"
        onClick={() => onChange({ ...filter, from: MIN_YEAR, to: MAX_YEAR })}>
        {filter.from} - {yearLabel(filter.to)} <Line d="close" size={16} />
      </button>
    )}
    {filter.types.map(t => (
      <button type="button" key={t} className="on" aria-label={`Снять фильтр: ${TYPE_PLURAL[t]}`}
        onClick={() => onChange({ ...filter, types: filter.types.filter(type => type !== t) })}>
        {TYPE_PLURAL[t]} <Line d="close" size={16} />
      </button>
    ))}
  </div>
)

const Row: React.FC<{ e: HistEvent; on: boolean; onSelect: (id: number) => void }> = ({ e, on, onSelect }) => (
  <button type="button" className={`mp-row${on ? ' on' : ''}`} aria-current={on || undefined} onClick={() => onSelect(e.id)}>
    <Cover e={e} icon={30} className="mp-thumb" />
    <b>{yearOf(e)}</b>
    <span>{e.title}</span>
    <Icon3D name={e.eventType} size={28} />
  </button>
)

/**
 * Список с поиском и типами. События по регионам: регион, чей заголовок дошёл до верха списка, показывается
 * на карте через onRegion, клик по заголовку оставляет только этот регион.
 */
const List: React.FC<{
  mobile: boolean; focus: boolean; query: string; onQuery: (q: string) => void
  types: EventType[]; onTypes: (t: EventType[]) => void
  /** События под поиском и периодом без учёта типов: по ним числа на кнопках типов. */
  searched: HistEvent[]
  chips: React.ReactNode; events: HistEvent[]; loading: boolean; groups: RegionGroup[] | null; picked: RegionGroup | null
  onPick: (g: RegionGroup | null) => void; selectedId: number | null
  onSelect: (id: number) => void; onClose: () => void
  /** close - регион выбран, а не просто прокручен: камера подходит ближе. */
  onRegion: (g: RegionGroup | null, close?: boolean) => void; className?: string
}> = ({ mobile, focus, query, onQuery, types, onTypes, searched, chips, events, loading, groups, picked, onPick, selectedId, onSelect, onClose, onRegion, className = '' }) => {
  const panel = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // Адрес обновляется позже ввода: поле, привязанное прямо к нему, при быстром наборе теряет буквы.
  const [text, setText] = useState(query)
  const type = (v: string) => { setText(v); onQuery(v) }
  // На телефоне без просьбы искать клавиатуру не поднимаем: она закроет половину списка.
  useLayoutEffect(() => { (focus || !mobile ? input : panel).current?.focus({ preventScroll: true }) }, [])
  const sorted = useMemo(() => [...events].sort(byDate), [events])
  const shown = picked ? [picked] : groups

  const list = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const onScroll = () => {
    const el = list.current!
    let i = 0
    el.querySelectorAll<HTMLElement>('.mp-region').forEach((sec, k) => { if (sec.offsetTop <= el.scrollTop + 8) i = k })
    setActive(i)
  }
  // Сняли выбор - возвращаемся в общем списке к этому же региону.
  const last = useRef<string | null>(null)
  useLayoutEffect(() => {
    const el = list.current!
    const key = picked && `${picked.iso}:${picked.name}`
    if (!key && last.current) el.scrollTop = el.querySelector<HTMLElement>(`[data-region="${CSS.escape(last.current)}"]`)?.offsetTop ?? 0
    else el.scrollTop = 0
    last.current = key
    onScroll()
  }, [picked?.iso, picked?.name])
  const current = shown?.[Math.min(active, shown.length - 1)]
  const onRegionRef = useRef(onRegion)
  onRegionRef.current = onRegion
  // Пока список не трогали, карта остаётся на общем виде.
  const touched = active > 0 || !!picked
  useEffect(() => { onRegionRef.current(touched ? current ?? null : null, !!picked) }, [touched && current?.iso, touched && current?.name, !!picked])
  useEffect(() => () => onRegionRef.current(null), [])
  const count = (t: EventType) => searched.filter(e => e.eventType === t).length

  return (
    <section ref={panel} tabIndex={-1} inert={className.endsWith(' out')} className={`mp-list ${className}`}
      aria-label="Все события" onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <header className="mp-list-head">
        {mobile ? <h2>Все события</h2> : <Logo short onClick={onClose} />}
        <button type="button" className="pm-theme" onClick={onClose} aria-label="Закрыть список" title="Закрыть список"><Line d="close" /></button>
      </header>
      <div className="mp-search" role="search">
        <Icon3D name="find" size={32} />
        <input ref={input} value={text} maxLength={100} placeholder="Год, название или слово" aria-label="Найти событие" enterKeyHint="search"
          onChange={e => type(e.target.value)}
          onKeyDown={e => { const first = (picked?.events ?? shown?.[0]?.events ?? sorted)[0]; if (e.key === 'Enter' && first) onSelect(first.id) }} />
        {text && <button type="button" onClick={() => { type(''); input.current?.focus() }} aria-label="Очистить поиск"><Line d="close" /></button>}
      </div>
      <div className="pm-chips mp-types" role="group" aria-label="Тип события">
        <button type="button" className={types.length ? '' : 'on'} aria-pressed={!types.length} onClick={() => onTypes([])}>Все {searched.length}</button>
        {TYPES.map(t => {
          const on = types.includes(t)
          return <button type="button" key={t} className={on ? 'on' : ''} aria-pressed={on} aria-label={`${TYPE_PLURAL[t]}, ${count(t)}`} onClick={() => onTypes(on ? types.filter(x => x !== t) : [t])}>
            <Icon3D name={t} size={28} />{mobile ? count(t) : TYPE_SHORT[t]}
          </button>
        })}
      </div>
      {chips}
      <div className="mp-rows" ref={list} onScroll={onScroll}>
        {!events.length && <div className="mp-none">{loading ? 'Загружаем события' : 'Ничего не нашлось. Попробуйте другое слово или год.'}</div>}
        {shown
          ? shown.map(g => (
            <section key={g.iso ?? 'out'} className="mp-region" aria-label={g.name} data-region={`${g.iso}:${g.name}`}>
              <button type="button" className="mp-region-head" aria-pressed={!!picked} onClick={() => onPick(picked ? null : g)}
                title={picked ? 'Показать все регионы' : 'Показать только этот регион'}>
                {g.name}<small>{picked ? 'все регионы' : g.events.length}</small>
              </button>
              {g.events.length === 0 && events.length > 0 && <div className="mp-none">Здесь событий пока нет</div>}
              {g.events.map(e => <Row key={e.id} e={e} on={e.id === selectedId} onSelect={onSelect} />)}
            </section>
          ))
          : sorted.map(e => <Row key={e.id} e={e} on={e.id === selectedId} onSelect={onSelect} />)}
      </div>
    </section>
  )
}

const TYPE_SHORT: Record<EventType, string> = { military: 'Военные', political: 'Политика', personality: 'Личности' }
