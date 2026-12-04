import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FeatureCollection } from 'geojson'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Avatar } from '../../shared/ui/Avatar.tsx'
import { LoadMark } from '../../shared/ui/Loader.tsx'
import { eventPath, profilePath, fetchAllEvents, fetchEvent, fetchMe, logoutUser, type User, formatDate, track, TYPE_LABEL, TYPE_PLURAL, TYPES, yearOf, type EventType, type HistEvent, type StarState } from './api.ts'
import { StarButton, Views } from './Star.tsx'
import { GLYPH, MapView, TYPE_COLOR, type MapHandle } from './MapView.tsx'
import { ProposeModal } from './Propose.tsx'
import { Presence } from './presence.tsx'
import { groupByRegion, loadRussia, regionOf, type RegionGroup } from './regions.ts'
import './public.css'

export const MIN_YEAR = 862
export const MAX_YEAR = new Date().getFullYear()
export const ROMAN = ['IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI']

const yearLabel = (y: number) => (y >= MAX_YEAR ? 'н.в.' : String(y))
const plural = (n: number, [one, few, many]: [string, string, string]) => {
  const m10 = n % 10, m100 = n % 100
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
}
const EVENTS_WORDS: [string, string, string] = ['событие', 'события', 'событий']
const clampYear = (v: number, dflt: number) => (Number.isFinite(v) ? Math.min(MAX_YEAR, Math.max(MIN_YEAR, v)) : dflt)

interface Filter { types: EventType[]; from: number; to: number }
const DEFAULT_FILTER: Filter = { types: [], from: MIN_YEAR, to: MAX_YEAR }
const matches = (f: Filter, e: HistEvent) => {
  const y = yearOf(e)
  return (f.types.length === 0 || f.types.includes(e.eventType)) && y >= f.from && y <= f.to
}
const isDefault = (f: Filter) => f.types.length === 0 && f.from === MIN_YEAR && f.to === MAX_YEAR
const filterBadge = (f: Filter) => f.types.length + (f.from !== MIN_YEAR || f.to !== MAX_YEAR ? 1 : 0)

const hasPeriod = (f: Filter) => f.from !== MIN_YEAR || f.to !== MAX_YEAR
const centuryRange = (i: number) => ({
  from: Math.max(MIN_YEAR, (i + 8) * 100 + 1),
  to: Math.min(MAX_YEAR, (i + 9) * 100),
})
const normalizeSearch = (value: string) => value.toLowerCase().replace(/ё/g, 'е').trim()
const SEARCH_PREVIEW = 8

type Layer = 'none' | 'search' | 'filters' | 'feed'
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
    <span className="pm-logo-text">{short ? 'Страна Героев' : 'Россия - страна Героев'}</span>
  </button>
)

// Дверь и стрелка: внутрь - войти, наружу - выйти.
const LOGIN = 'M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4 M4 12h11 M11 8l4 4-4 4'
const LOGOUT = 'M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4 M9 12h11 M16 8l4 4-4 4'
const CHEVRON = 'M7 10l5 5 5-5'
const CLOSE = 'M7 7l10 10 M17 7L7 17'
const NavIcon: React.FC<{ d: string }> = ({ d }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)

const THEMES = [
  { id: 'globe', label: '3D-глобус', icon: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20ZM2 12h20M12 2c5 4 5 16 0 20M12 2c-5 4-5 16 0 20' },
  { id: 'blue', label: 'Синяя тема', icon: 'm3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15M15 6v15' },
  { id: 'light', label: 'Светлая тема', icon: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5' },
] as const
type Theme = typeof THEMES[number]['id']

function savedTheme(): Theme {
  const value = document.documentElement.dataset.atlasTheme
  return THEMES.find(theme => theme.id === value)?.id ?? 'light'
}

// Меню шапки карты и профиля. На карту ведёт логотип, отдельного пункта нет.
export const HeaderNav: React.FC<{
  me: User | null; mobile: boolean; onLogout: () => void; onPropose: () => void
}> = ({ me, mobile, onLogout, onPropose }) => {
  const [open, setOpen] = useState(false)
  const [adminRole, setAdminRole] = useState<'admin' | 'super_admin' | null>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!me) { setAdminRole(null); setOpen(false); return }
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
  return <nav className="pm-nav">
    <Link to="/about" className="pm-nav-item">О проекте</Link>
    {!mobile && <button type="button" className="pm-btn-ghost pm-pill pm-propose-cta" onClick={onPropose}>Предложить событие</button>}
    {me
      ? <div className="pm-account" ref={menu}>
          <button type="button" className="pm-user" aria-label="Меню аккаунта" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(v => !v)}>
            <Avatar seed={me.publicId} size={30} />
            {!mobile && <span className="pm-user-name">{me.firstName}{me.lastName ? ` ${me.lastName[0]}.` : ''}</span>}
            <span className="pm-user-caret"><NavIcon d={CHEVRON} /></span>
          </button>
          <Presence>{open && <div className="pm-account-menu pm-glass">
            <div className="pm-account-head"><Avatar seed={me.publicId} size={34} /><span><strong>{me.firstName} {me.lastName}</strong>{adminRole && <small>{adminRole === 'super_admin' ? 'Супер-админ' : 'Модератор'}</small>}</span></div>
            <Link to={profilePath(me.publicId)} onClick={() => setOpen(false)}>Мой профиль</Link>
            {adminRole && <Link to="/admin" onClick={() => setOpen(false)}>Панель модератора</Link>}
            <button type="button" onClick={() => { setOpen(false); onLogout() }}><NavIcon d={LOGOUT} />Выйти</button>
          </div>}</Presence>
        </div>
      : <Link to="/login" className="pm-btn-ghost pm-pill pm-login"><NavIcon d={LOGIN} />Войти</Link>}

  </nav>
}

/** События с прошлого показа карты: при возврате на неё рисуем сразу, свежий список догружаем в фоне. */
let eventsCache: HistEvent[] | undefined

export const PublicMap: React.FC = () => {
  const [theme, setTheme] = useState(savedTheme)
  const changeTheme = (next: Theme) => {
    document.documentElement.dataset.atlasTheme = next
    setTheme(next)
    try { localStorage.setItem('atlas-theme', next) } catch { /* Хранилище может быть отключено. */ }
  }
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const mapRef = useRef<MapHandle>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const filterButton = useRef<HTMLButtonElement>(null)
  const listButton = useRef<HTMLButtonElement>(null)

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
  const [layer, setLayer] = useState<Layer>('none')
  const [draft, setDraft] = useState<Filter>(applied)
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
  const groups = useMemo(() => (layer === 'feed' && fc ? groupByRegion(found, fc) : null), [layer, found, fc])
  // Выбранный регион; события берём из свежих групп, у региона без событий список пуст.
  const [region, setRegion] = useState<RegionGroup | null>(null)
  useEffect(() => { if (layer !== 'feed') setRegion(null) }, [layer])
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

  // На десктопе лента остаётся открытой рядом с картой, на телефоне уступает место листу события.
  const split = layer === 'feed'
  const select = (id: number) => { patch({ event: String(id) }); if (mobile || !split) setLayer('none') }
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
  const openLayer = (l: Layer) => {
    if (l === 'filters') setDraft(applied)
    setLayer(cur => (cur === l ? 'none' : l))
  }
  const closeLayer = () => {
    setLayer('none')
    const trigger = layer === 'filters' ? filterButton : listButton
    requestAnimationFrame(() => (trigger.current ?? searchRef.current)?.focus())
  }
  const resetFilters = () => { setDraft(DEFAULT_FILTER); applyFilter(DEFAULT_FILTER) }
  const propose = () => patch({ propose: '1' })
  const closePropose = () => patch({ propose: null, start: null })

  const highlight = hasPeriod(applied)
    ? (i: number) => (i + 9) * 100 >= applied.from && (i + 8) * 100 + 1 <= applied.to
    : (i: number) => !!selected && Math.ceil(yearOf(selected) / 100) === i + 9
  const pickCentury = (i: number) => applyFilter({ ...applied, ...centuryRange(i) })

  const showCard = (layer === 'none' || (split && !mobile)) && selectedId !== null && !missingEvent && !detailFailed && load.status !== 'error'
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
          ? { kind: 'empty', title: 'Событий пока нет', text: 'На карте ещё ничего не опубликовано.', action: 'Предложить событие', run: propose, buttonClass: 'pm-btn-ghost pm-pill pm-propose-cta' }
          : null

  const filtersPanel = (
    <Filters mobile={mobile} draft={draft} setDraft={setDraft} events={searched}
      onClose={closeLayer}
      onApply={() => { applyFilter(draft); closeLayer() }}
      onReset={() => setDraft(DEFAULT_FILTER)} />
  )

  // Окно всегда вторым в фрагменте: при смене ветки React сохраняет черновик заявки.
  const modal = <ProposeModal key={me?.publicId ?? 'guest'} open={proposeOpen && me !== undefined} account={me ?? null}
    start={params.get('start') === '1'} mobile={mobile} onLogin={toLogin} onClose={closePropose} />
  // На телефоне фильтры и лента - экраны поверх карты: карта остаётся смонтированной и не теряет вид.
  const screen = mobile && (layer === 'filters' || layer === 'feed')
  const activeFilters = !isDefault(applied) && <ActiveFilters filter={applied} onChange={applyFilter} />
  const feed = <Feed mobile={mobile} events={found} groups={groups} picked={picked} onPick={setRegion} query={q} filters={activeFilters} onClearQuery={() => patch({ q: null })}
    selectedId={selectedId} onSelect={select} onClose={closeLayer}
    onRegion={(g, close) => mapRef.current?.focusRegion(g?.iso ?? null, g?.bbox, close)} />
  // Клик по региону на шаре выбирает его, повторный - снимает выбор.
  const pickAt = (lat: number, lng: number) => {
    const r = fc && regionOf(fc, lng, lat)
    if (r) setRegion(picked?.iso === r.iso ? null : { iso: r.iso, name: r.name, bbox: r.bbox, events: [] })
  }

  return (
    <>
    <div className={`pm-root pm-atlas${overlay?.kind === 'error' ? ' pm-dim' : ''}${split ? ' pm-split' : ''}`}>
      <MapView ref={mapRef} events={events} isActive={isActive} selectedId={showCard ? selectedId : null}
        onSelect={select} globe={theme === 'globe'} light={theme === 'light'}
        cover={split ? (mobile ? 'bottom' : 'right') : undefined} onMapClick={split ? pickAt : showCard ? closeCard : undefined} pad={mobile ? 16 : 48} labels={!mobile}
        callout={showCard && !mobile && <Card key={selectedId} event={selected ?? undefined} onClose={closeCard} onStar={onStar} />} />

      {!screen && (
      <>
        <div role="banner" className="pm-header pm-map-header">
          <Logo short={mobile} onClick={() => { setLayer('none'); navigate('/map') }} />
          <div className="pm-theme-switch pm-glass" role="group" aria-label="Тема карты">
            {THEMES.map(({ id, label, icon }) => (
              <button type="button" key={id} aria-label={label} title={label} aria-pressed={theme === id}
                onClick={() => changeTheme(id)}><NavIcon d={icon} /></button>
            ))}
          </div>
          <HeaderNav me={me ?? null} mobile={mobile} onLogout={logout} onPropose={propose} />
        </div>

        <Presence>{!mobile && layer !== 'filters' && (
          <nav className="pm-rail pm-glass" aria-label="Управление картой">
            <button ref={filterButton} type="button" onClick={() => openLayer('filters')} title="Фильтры" className={filterBadge(applied) ? 'on' : ''} aria-label="Фильтры">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path transform="translate(3 4)" d="M14.3879,9.708 C16.1039,9.708 17.4999,11.097 17.4999,12.804 C17.4999,14.511 16.1039,15.9 14.3879,15.9 C12.6709,15.9 11.2739,14.511 11.2739,12.804 C11.2739,11.097 12.6709,9.708 14.3879,9.708 Z M14.3879,11.208 C13.4979,11.208 12.7739,11.924 12.7739,12.804 C12.7739,13.685 13.4979,14.4 14.3879,14.4 C15.2769,14.4 15.9999,13.685 15.9999,12.804 C15.9999,11.924 15.2769,11.208 14.3879,11.208 Z M7.0803,12.0928 C7.4943,12.0928 7.8303,12.4288 7.8303,12.8428 C7.8303,13.2568 7.4943,13.5928 7.0803,13.5928 L0.7793,13.5928 C0.3653,13.5928 0.0293,13.2568 0.0293,12.8428 C0.0293,12.4288 0.3653,12.0928 0.7793,12.0928 L7.0803,12.0928 Z M3.113,0 C4.83,0 6.226,1.39 6.226,3.097 C6.226,4.804 4.83,6.192 3.113,6.192 C1.397,6.192 0,4.804 0,3.097 C0,1.39 1.397,0 3.113,0 Z M3.113,1.5 C2.224,1.5 1.5,2.216 1.5,3.097 C1.5,3.977 2.224,4.692 3.113,4.692 C4.003,4.692 4.726,3.977 4.726,3.097 C4.726,2.216 4.003,1.5 3.113,1.5 Z M16.1911,2.4004 C16.6051,2.4004 16.9411,2.7364 16.9411,3.1504 C16.9411,3.5644 16.6051,3.9004 16.1911,3.9004 L9.8911,3.9004 C9.4771,3.9004 9.1411,3.5644 9.1411,3.1504 C9.1411,2.7364 9.4771,2.4004 9.8911,2.4004 L16.1911,2.4004 Z" />
              </svg>
            </button>
            <button ref={listButton} type="button" onClick={() => openLayer('feed')} title="Лента по регионам" className={split ? 'on' : ''} aria-label="Лента по регионам" aria-pressed={split}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true">
                <path d="M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01" />
              </svg>
            </button>
            <button type="button" onClick={() => mapRef.current?.zoomBy(1.6)} title="Приблизить">+</button>
            <button type="button" onClick={() => mapRef.current?.zoomBy(1 / 1.6)} title="Отдалить">-</button>
          </nav>
        )}</Presence>

        <div className={`pm-search-wrap${layer === 'filters' ? ' pm-muted' : ''}`}>
          {!showCard && layer === 'none' && <h1 className="atlas-map-title">Исторический атлас</h1>}
          <div className="pm-search pm-glass pm-glow" role="search">
            <NavIcon d="M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15 15l6 6" />
            <input ref={searchRef} value={q} maxLength={100} placeholder="Найти событие" aria-label="Найти событие"
              onChange={e => { patch({ q: e.target.value, event: null }); if (!split) setLayer('search') }}
              onClick={() => q.trim() && !split && setLayer('search')}
              onKeyDown={e => {
                if (e.key === 'Escape') setLayer('none')
                const first = (picked?.events ?? found)[0]
                if (e.key === 'Enter' && first) select(first.id)
              }} />
            {q && <button type="button" className="pm-search-clear pm-close-sm" aria-label="Очистить поиск"
              onClick={() => { patch({ q: null }); searchRef.current?.focus() }}>×</button>}
            {!showCard && load.status === 'ready' && <span className="pm-counter" role="status">
              {found.length} {plural(found.length, EVENTS_WORDS)}
            </span>}
          </div>
          {!split && activeFilters}
          {load.status === 'loading' && <div className="pm-map-loading pm-glass" role="status"><LoadMark />Загружаем события</div>}
          <Presence>{!showCard && load.status === 'ready' && ((layer === 'search' && !!q.trim()) || (layer === 'none' && !found.length && events.length > 0)) && (
            <div className="pm-results pm-glass">
              {!found.length && <div className="pm-results-empty">
                {hasPeriod(applied) || applied.types.length ? 'Событий по этим условиям нет.' : 'Ничего не нашлось. Попробуйте другое название или год.'}
                {!isDefault(applied) && <button type="button" className="pm-btn-text" onClick={resetFilters}>Сбросить фильтры</button>}
              </div>}
              {found.slice(0, SEARCH_PREVIEW).map((e, i) => (
                <button type="button" key={e.id} className="pm-result" style={{ '--i': i } as React.CSSProperties} onClick={() => select(e.id)}>
                  <Thumb e={e} size={40} />
                  <span className="pm-year">{yearOf(e)}</span>
                  <span className="pm-result-title">{e.title}</span>
                  <span className="pm-dim-text pm-result-type">{TYPE_LABEL[e.eventType]}</span>
                </button>
              ))}
              {found.length > SEARCH_PREVIEW && <button type="button" className="pm-btn-text pm-all-results"
                onClick={() => openLayer('feed')}>Все результаты ({found.length})</button>}
            </div>
          )}</Presence>
        </div>

        <Presence>{!mobile && layer === 'filters' && filtersPanel}</Presence>
        <Presence>{!mobile && layer === 'feed' && feed}</Presence>

        {!mobile && !showCard && layer === 'none' && !q && found.length > 0 && (
          <section aria-label="События на карте" className="atlas-shelf">
            <div className="atlas-shelf-head"><h2>События на карте</h2><button onClick={() => openLayer('feed')}>Все события</button></div>
            <div className="atlas-shelf-items">{found.slice(0, 3).map(e => (
              <button key={e.id} onClick={() => select(e.id)}>
                <Thumb e={e} size={64} /><span><small>{yearOf(e)} · {TYPE_LABEL[e.eventType]}</small><b>{e.title}</b></span>
              </button>
            ))}</div>
          </section>
        )}

        {!mobile && (split || (layer === 'none' && !showCard)) && <div className="pm-centuries" aria-label="Шкала веков">
          <span className="atlas-period-label">Век</span>
          {ROMAN.map((n, i) => (
            <button type="button" key={n} className={highlight(i) ? 'on' : ''} onClick={() => pickCentury(i)}
              aria-label={`${n} век`} aria-pressed={hasPeriod(applied) && highlight(i)} title={`${n} век`}>
              <span>{n}</span><i />
            </button>
          ))}
        </div>}

        {mobile && (
          <div className="pm-bottombar">
            <button ref={filterButton} type="button" className="pm-glass pm-grow" onClick={() => openLayer('filters')}>
              Фильтры {filterBadge(applied) > 0 && <span className="pm-badge">{filterBadge(applied)}</span>}
            </button>
            <button ref={listButton} type="button" className="pm-glass pm-grow" onClick={() => openLayer('feed')}>Список событий</button>
            <button type="button" className="pm-btn-ghost pm-pill pm-propose-cta pm-map-propose" onClick={propose}>Предложить событие</button>
          </div>
        )}

        <Presence>{showCard && mobile && <Sheet event={selected ?? undefined} onClose={closeCard} onStar={onStar} />}</Presence>

        <Presence>{overlay && (
          <div className={`pm-state pm-glass pm-state-${overlay.kind}`} role={overlay.kind === 'error' ? 'alert' : 'status'}>
            <div className="pm-state-icon">{overlay.kind === 'error' ? '!' : '0'}</div>
            <div className="pm-state-title" key={`t${overlay.kind}`}>{overlay.title}</div>
            <div className="pm-state-text" key={`x${overlay.kind}`}>{overlay.text}</div>
            <button type="button" className={overlay.buttonClass ?? 'pm-btn'} onClick={overlay.run}>{overlay.action}</button>
          </div>
        )}</Presence>
      </>
      )}
      {/* На телефоне фильтры и лента - экраны поверх остального; уходя, закрывают уже вернувшийся интерфейс. */}
      <Presence>{screen && (layer === 'filters' ? filtersPanel : feed)}</Presence>
    </div>
    {modal}
    </>
  )
}

const Thumb: React.FC<{ e: HistEvent; size: number }> = ({ e, size }) => (
  e.previewImageUrl
    ? <img className="pm-thumb" src={e.previewImageUrl} alt="" width={size} height={size} />
    : <span className="pm-thumb pm-hatch" style={{ width: size, height: size }} />
)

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

type OnStar = (id: number, star: StarState) => void

const Card: React.FC<{ event: HistEvent | undefined; onClose: () => void; onStar: OnStar }> = ({ event: e, onClose, onStar }) => {
  if (!e) {
    return (
      <div className="pm-card pm-card-loading" aria-busy="true">
        <span className="pm-skel-circle" />
        <span className="pm-grow pm-skel-lines"><i /><i /></span>
        <button type="button" className="pm-close" onClick={onClose} aria-label="Закрыть"><NavIcon d={CLOSE} /></button>
      </div>
    )
  }
  return (
    <article className="pm-card">
      <div className={`pm-card-preview${e.previewImageUrl ? '' : ' pm-hatch'}`}>
        {e.previewImageUrl && <img src={e.previewImageUrl} alt="" />}
        <button type="button" className="pm-close" onClick={onClose} aria-label="Закрыть"><NavIcon d={CLOSE} /></button>
      </div>
      <div className="pm-card-body">
        <EventInfo e={e} onStar={onStar} />
        <EventActions e={e} />
      </div>
    </article>
  )
}

/** Общее у карточки и мобильного листа: заголовок, подпись, строки с иконками. */
const EventInfo: React.FC<{ e: HistEvent; onStar: OnStar }> = ({ e, onStar }) => (
  <>
    <div className="pm-card-head">
      <h2 className="pm-card-title">{e.title}</h2>
    </div>
    <div className="pm-card-sub">
      <span className={`pm-card-type ${e.eventType}`}>{TYPE_LABEL[e.eventType]}</span>
      <i />
      <span>{formatDate(e.eventDate)}</span>
      <Views count={e.visitors} className="pm-card-views" />
      <StarButton id={e.id} stars={e.stars} starred={e.starred} onChange={s => onStar(e.id, s)} className="pm-btn-ghost pm-pill pm-card-star" />
    </div>
    {e.description && (
      <ul className="pm-card-info">
        <li><Icon d={ICON.text} /><p className="pm-card-text">{e.description}</p></li>
      </ul>
    )}
  </>
)

const EventActions: React.FC<{ e: HistEvent; className?: string }> = ({ e, className = 'pm-card-actions' }) => {
  const { share, copied } = useShare(e)
  const { search } = useLocation()
  return (
    <div className={className}>
      <button type="button" className="pm-card-share" onClick={share}>
        <Icon d={ICON.share} />{copied ? 'Скопировано' : 'Поделиться'}
      </button>
      <Link className="pm-card-more" to={eventPath(e.id)} state={{ mapSearch: search }} onClick={() => track('card_click', e.id)}>
        <Icon d={ICON.open} />Читать событие
      </Link>
    </div>
  )
}

const ICON = {
  text: 'M5 6h14 M5 10h14 M5 14h14 M5 18h9',
  share: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M8.6 13.5l6.8 4 M15.4 6.5l-6.8 4',
  open: 'M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
}
const Icon: React.FC<{ d: string }> = ({ d }) => (
  <svg className="pm-icon" viewBox="0 0 24 24" width={20} height={20} aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)

const Sheet: React.FC<{ event: HistEvent | undefined; onClose: () => void; onStar: OnStar; className?: string }> = ({ event: e, onClose, onStar, className = '' }) => {
  const [open, setOpen] = useState(false)
  const startY = useRef<number | null>(null)
  const dragged = useRef(false)
  const onUp = (y: number) => {
    if (startY.current === null) return
    const dy = y - startY.current
    startY.current = null
    if (dy < -30) setOpen(true)
    else if (dy > 30) open ? setOpen(false) : onClose()
  }
  return (
    <>
      <div className={`pm-sheet-shade ${className}`} onClick={onClose} />
      <section className={`pm-sheet${open ? ' open' : ''} ${className}`} inert={className.endsWith(' out')} aria-label="Карточка события">
        <div className="pm-sheet-toolbar">
          <button type="button" className="pm-sheet-handle" aria-expanded={open} aria-label={open ? 'Свернуть' : 'Развернуть'}
            onClick={ev => { if (!ev.detail || !dragged.current) setOpen(o => !o) }}
            onPointerDown={ev => { dragged.current = false; startY.current = ev.clientY; ev.currentTarget.setPointerCapture(ev.pointerId) }}
            onPointerUp={ev => {
              dragged.current = startY.current !== null && Math.abs(ev.clientY - startY.current) > 30
              if (dragged.current) onUp(ev.clientY)
              startY.current = null
            }}
            onPointerCancel={() => { startY.current = null }}>
            <i />
          </button>
          <button type="button" className="pm-close-sm" onClick={onClose} aria-label="Закрыть карточку">×</button>
        </div>
        {!e ? <div className="pm-sheet-body"><span className="pm-skel-lines"><i /><i /></span></div> : (
          <>
            <div className="pm-sheet-scroll">
              <div className={`pm-sheet-preview${e.previewImageUrl ? '' : ' pm-hatch'}`}>
                {e.previewImageUrl && <img src={e.previewImageUrl} alt="" />}
              </div>
              <div className="pm-sheet-body"><EventInfo e={e} onStar={onStar} /></div>
            </div>
            <EventActions e={e} className="pm-card-actions pm-sheet-foot" />
          </>
        )}
      </section>
    </>
  )
}

// Значок типа без капли: тот же глиф, что внутри метки на карте.
const TypeGlyph: React.FC<{ t: EventType }> = ({ t }) => (
  <svg className="pm-type-pin" width={22} height={22} viewBox="20 8 24 32" fill="none" stroke={TYPE_COLOR[t]} strokeWidth={2.6}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden>{GLYPH[t].map(d => <path key={d} d={d} />)}</svg>
)

const ActiveFilters: React.FC<{ filter: Filter; onChange: (f: Filter) => void }> = ({ filter, onChange }) => (
  <div className="pm-chips pm-applied-filters" role="group" aria-label="Активные фильтры">
    {hasPeriod(filter) && (
      <button type="button" className="on" aria-label="Снять фильтр по периоду"
        onClick={() => onChange({ ...filter, from: MIN_YEAR, to: MAX_YEAR })}>
        {filter.from} - {yearLabel(filter.to)} <span aria-hidden="true">×</span>
      </button>
    )}
    {filter.types.map(t => (
      <button type="button" key={t} className="on" aria-label={`Снять фильтр: ${TYPE_PLURAL[t]}`}
        onClick={() => onChange({ ...filter, types: filter.types.filter(type => type !== t) })}>
        {TYPE_PLURAL[t]} <span aria-hidden="true">×</span>
      </button>
    ))}
  </div>
)

const Filters: React.FC<{
  mobile: boolean; draft: Filter; setDraft: (f: Filter) => void; events: HistEvent[]
  onClose: () => void; onApply: () => void; onReset: () => void; className?: string
}> = ({ mobile, draft, setDraft, events, onClose, onApply, onReset, className = '' }) => {
  const panelRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => { panelRef.current?.focus() }, [])
  const n = events.filter(e => matches(draft, e)).length
  const toggle = (t: EventType) => setDraft({ ...draft, types: draft.types.includes(t) ? draft.types.filter(x => x !== t) : [...draft.types, t] })
  const setFrom = (v: number) => setDraft({ ...draft, from: Math.min(clampYear(v, MIN_YEAR), draft.to) })
  const setTo = (v: number) => setDraft({ ...draft, to: Math.max(clampYear(v, MAX_YEAR), draft.from) })
  const badge = filterBadge(draft)
  const century = ROMAN.findIndex((_, i) => {
    const { from, to } = centuryRange(i)
    return from === draft.from && to === draft.to
  })
  return (
    <section ref={panelRef} tabIndex={-1} inert={className.endsWith(' out')} className={`${mobile ? 'pm-screen' : 'pm-panel pm-glass'} ${className}`}
      aria-label="Фильтры" onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="pm-panel-head">
        <h2>Фильтры</h2>
        {badge > 0 && <span className="pm-badge">{badge}</span>}
        <span className="pm-grow" />
        <button type="button" className="pm-close-sm" onClick={onClose} aria-label="Закрыть">×</button>
      </div>
      <div className="pm-panel-sec">
        <div className="pm-label">Тип события</div>
        <div className={mobile ? 'pm-types col' : 'pm-types'}>
          {TYPES.map(t => (
            <button type="button" key={t} aria-pressed={draft.types.includes(t)} className={draft.types.includes(t) ? 'on' : ''} onClick={() => toggle(t)}>
              <TypeGlyph t={t} />
              <span>{TYPE_PLURAL[t]}</span>
              <span className="pm-grow" /><span className="pm-mono">{events.filter(e => e.eventType === t && yearOf(e) >= draft.from && yearOf(e) <= draft.to).length}</span>
            </button>
          ))}
        </div>
        {draft.types.length === 0 && <div className="pm-hint">Ничего не выбрано - показываем все типы</div>}
      </div>
      <div className="pm-panel-sec">
        <div className="pm-label">Период</div>
        <select className="pm-century-select" aria-label="Выбрать век" value={century < 0 ? (hasPeriod(draft) ? 'custom' : '') : String(century)}
          onChange={e => setDraft({ ...draft, ...(e.target.value ? centuryRange(Number(e.target.value)) : { from: MIN_YEAR, to: MAX_YEAR }) })}>
          <option value="">Все века</option>
          {century < 0 && hasPeriod(draft) && <option value="custom" disabled>Свой период</option>}
          {ROMAN.map((name, i) => <option key={name} value={i}>{name} век</option>)}
        </select>
        <div className="pm-years">
          <input type="number" min={MIN_YEAR} max={MAX_YEAR} value={draft.from || ''} aria-label="С года"
            onChange={e => setDraft({ ...draft, from: Number(e.target.value) })} onBlur={e => setFrom(Number(e.target.value))} />
          <span className="pm-dim-text">-</span>
          <input type="number" min={MIN_YEAR} max={MAX_YEAR} value={draft.to || ''} aria-label="По год"
            onChange={e => setDraft({ ...draft, to: Number(e.target.value) })} onBlur={e => setTo(Number(e.target.value || MAX_YEAR))} />
        </div>
      </div>
      {mobile && <div className="pm-grow" />}
      <div className="pm-panel-foot">
        <button type="button" className="pm-btn pm-grow" onClick={onApply}>
          {`Показать ${n} ${plural(n, EVENTS_WORDS)}`}
        </button>
        <button type="button" className="pm-btn-text" onClick={onReset}>Сбросить</button>
      </div>
    </section>
  )
}

const FeedItem: React.FC<{ e: HistEvent; on: boolean; onSelect: (id: number) => void }> = ({ e, on, onSelect }) => (
  <button type="button" className={`pm-feed-item${on ? ' on' : ''}`} onClick={() => onSelect(e.id)}>
    <Thumb e={e} size={52} />
    <span className="pm-feed-text">
      <span className="pm-row-tight"><span className="pm-year">{yearOf(e)}</span><span className="pm-feed-title">{e.title}</span></span>
      <span className="pm-feed-line">{e.description}</span>
    </span>
  </button>
)

/**
 * Лента по регионам: регион, чей заголовок дошёл до верха списка, показывается на карте через onRegion.
 * Клик по заголовку оставляет в ленте только этот регион.
 */
const Feed: React.FC<{
  mobile?: boolean; events: HistEvent[]; groups: RegionGroup[] | null; picked: RegionGroup | null
  onPick: (g: RegionGroup | null) => void; query: string; filters: React.ReactNode; onClearQuery: () => void; selectedId: number | null
  onSelect: (id: number) => void; onClose: () => void
  /** close - регион выбран, а не просто прокручен: камера подходит ближе. */
  onRegion: (g: RegionGroup | null, close?: boolean) => void; className?: string
}> = ({ mobile, events, groups, picked, onPick, query, filters, onClearQuery, selectedId, onSelect, onClose, onRegion, className = '' }) => {
  const panelRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => { panelRef.current?.focus() }, [])
  const sorted = useMemo(() => [...events].sort((a, b) => a.eventDate.localeCompare(b.eventDate)), [events])
  const shown = picked ? [picked] : groups

  const list = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const onScroll = () => {
    const el = list.current!
    let i = 0
    el.querySelectorAll<HTMLElement>('.pm-region').forEach((sec, k) => { if (sec.offsetTop <= el.scrollTop + 8) i = k })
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
  useEffect(() => { onRegionRef.current(current ?? null, !!picked) }, [current?.iso, current?.name, !!picked])
  useEffect(() => () => onRegionRef.current(null), [])

  return (
    <section ref={panelRef} tabIndex={-1} inert={className.endsWith(' out')} className={`${mobile ? 'pm-screen pm-feed' : 'pm-panel pm-glass pm-feed'} ${className}`}
      aria-label="Список событий" onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="pm-panel-head">
        <h2>Список событий</h2>
        <span className="pm-grow" />
        <span className="pm-dim-text">{picked ? picked.events.length : events.length}</span>
        {!mobile && <button type="button" className="pm-close-sm" onClick={onClose} aria-label="Закрыть">×</button>}
      </div>
      {query.trim() && <div className="pm-feed-query">
        <span>Поиск: {query}</span>
        <button type="button" className="pm-close-sm" aria-label="Очистить поиск" onClick={onClearQuery}>×</button>
      </div>}
      {filters}
      {picked && <div className="pm-feed-chips">
        <button type="button" className="pm-btn-text" onClick={() => onPick(null)} aria-label={`Все регионы, снять ${picked.name}`}>{picked.name} ×</button>
      </div>}
      {!picked && groups && groups.length > 1 && <div className="pm-feed-hint pm-dim-text">Выберите регион в списке или на карте</div>}
      <div className="pm-feed-list" ref={list} onScroll={onScroll}>
        {events.length === 0 && <div className="pm-results-empty">Под фильтр ничего не попало</div>}
        {shown
          ? shown.map(g => (
            <section key={g.iso ?? 'out'} className="pm-region" aria-label={g.name} data-region={`${g.iso}:${g.name}`}>
              <button type="button" className={`pm-region-head${g === current ? ' on' : ''}`} aria-pressed={!!picked}
                onClick={() => onPick(picked ? null : g)} title={picked ? 'Все регионы' : 'Только этот регион'}>
                <span className="pm-label">{g.name}</span>
                <span className="pm-dim-text">{g.events.length}</span>
              </button>
              {g.events.length === 0 && events.length > 0 && <div className="pm-results-empty">Здесь событий пока нет</div>}
              {g.events.map(e => <FeedItem key={e.id} e={e} on={e.id === selectedId} onSelect={onSelect} />)}
            </section>
          ))
          : sorted.map(e => <FeedItem key={e.id} e={e} on={e.id === selectedId} onSelect={onSelect} />)}
      </div>
      {mobile && (
        <div className="pm-panel-foot">
          <button type="button" className="pm-glass pm-grow pm-tall" onClick={onClose}>На карту</button>
        </div>
      )}
    </section>
  )
}
