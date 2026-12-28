import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTheme } from '../../shared/ui/theme.ts'
import { fetchAllEvents, fetchMe, logoutUser, yearOf, type HistEvent, type User } from './api.ts'
import { HeaderNav, Line, Logo, useIsMobile } from './Header.tsx'
import { Odometer, type OdometerHandle } from './Odometer.tsx'
import { project, startParticles, type Particles, type RelicName } from './particles.ts'
import './public.css'
import './prologue.css'

interface Scene { relic: RelicName; year: number; title: string; text: string; object: string; find: RegExp; scale: number; side?: 'left' | 'above' }

const SCENES: Scene[] = [
  { relic: 'helmet', year: 1242, title: 'Ледовое побоище', scale: 1, side: 'left', find: /ледов|чудск/i,
    text: '5 апреля войско Александра Невского разбило рыцарей Ливонского ордена на льду Чудского озера.', object: 'Шлем с кольчужной бармицей' },
  { relic: 'basil', year: 1552, title: 'Взятие Казани', scale: 1.04, find: /казан/i,
    text: '2 октября войско Ивана IV взяло Казань. В память об этом на Красной площади построили собор Покрова на Рву.', object: 'Собор Василия Блаженного' },
  { relic: 'rider', year: 1709, title: 'Полтавская битва', scale: 1, side: 'above', find: /полтав/i,
    text: '8 июля русская армия под командованием Петра I разбила войско шведского короля Карла XII.', object: 'Медный всадник, памятник Петру I' },
  { relic: 'sloop', year: 1820, title: 'Открытие Антарктиды', scale: 1.14, find: /антаркти/i,
    text: '28 января экспедиция Беллинсгаузена и Лазарева на шлюпах "Восток" и "Мирный" подошла к берегам шестого материка.', object: 'Шлюп "Восток"' },
  { relic: 'tank', year: 1943, title: 'Курская битва', scale: 1.14, find: /курск/i,
    text: '5 июля началось одно из крупнейших танковых сражений Второй мировой войны.', object: 'Танк Т-34' },
  { relic: 'rocket', year: 1961, title: 'Первый полёт в космос', scale: 1.04, find: /гагарин|космос/i,
    text: '12 апреля Юрий Гагарин облетел Землю на корабле "Восток".', object: 'Ракета-носитель "Восток"' },
]
const LAST = SCENES.length
const RELICS: RelicName[] = [...SCENES.map(s => s.relic), 'russia']
const START_YEAR = 862
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Строка, которая выезжает из-под края: слова по очереди. */
const Rise: React.FC<{ text: string; from?: number }> = ({ text, from = 0 }) => <>
  {text.split(' ').map((w, i) => <React.Fragment key={i}><span className="pr-word"><span style={{ '--n': from + i } as React.CSSProperties}>{w}</span></span>{' '}</React.Fragment>)}
</>

/** Вход на сайт: шесть событий и карта. Предметы собраны из одних и тех же точек и перетекают друг в друга по прокрутке. */
export const Prologue: React.FC = () => {
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const theme = useTheme()
  const [me, setMe] = useState<User | null>(null)
  const [events, setEvents] = useState<HistEvent[]>([])
  const [active, setActive] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [still, setStill] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<Particles | null>(null)
  const odometer = useRef<OdometerHandle>(null)
  const yearBox = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const marks = useRef<(HTMLButtonElement | null)[]>([])
  const at = useRef(0)
  const intro = useRef(calm() ? 1 : 0)
  const shown = useRef(0)
  const timer = useRef(0)
  const flat = useRef(false)

  useEffect(() => {
    const ac = new AbortController()
    fetchMe(ac.signal).then(setMe).catch(() => {})
    fetchAllEvents(ac.signal).then(setEvents).catch(() => {})
    scroller.current?.focus({ preventScroll: true })
    // Карту подгружаем заранее: переход на неё не должен ждать чанк.
    const warm = setTimeout(() => { void import('./PublicMap.tsx') }, 2500)
    return () => { ac.abort(); clearTimeout(warm); clearTimeout(timer.current) }
  }, [])
  const found = useMemo(() => SCENES.map(s => events.find(e => yearOf(e) === s.year && s.find.test(e.title))), [events])
  const places = useRef<([number, number] | null)[]>([])
  // Антарктиды на карте России нет: метка есть только у событий, которые на неё попадают.
  places.current = found.map(e => e && e.latitude > 40 ? project(e.longitude, e.latitude) : null)

  // Кадр: положение по прокрутке, год, видимый текст. Возвращает номер фигуры с долей.
  const step = (dt: number) => {
    const el = scroller.current
    if (!el) return at.current
    const target = Math.min(LAST, el.scrollTop / Math.max(1, el.clientHeight))
    if (calm() || flat.current) at.current = Math.round(target)
    else {
      // Перелёт идёт в своём темпе и не обгоняется рывком колеса; чем дальше цель, тем быстрее перемотка.
      const gap = target - at.current, far = Math.abs(gap)
      at.current += Math.sign(gap) * Math.min(far, Math.min(0.62 + Math.max(0, far - 1) * 1.5, far * 5 + 0.04) * dt)
      intro.current = Math.min(1, intro.current + dt / 2.4)
    }
    const p = at.current, i = Math.min(LAST - 1, Math.floor(p)), next = Math.min(LAST - 1, i + 1)
    if (intro.current < 1 && p < 0.02) odometer.current?.set(START_YEAR, SCENES[0].year, intro.current)
    else odometer.current?.set(SCENES[i].year, SCENES[next].year, p - i)
    if (yearBox.current) {
      const gone = clamp01((p - (LAST - 1)) * 2.2)
      yearBox.current.style.opacity = String(1 - gone)
      yearBox.current.style.transform = `translateY(${-gone * 12}%)`
    }
    if (line.current) line.current.style.transform = `scaleX(${p / LAST})`
    const near = Math.round(p)
    const now = Math.abs(p - near) < 0.26 ? near : -1
    if (now !== shown.current) { shown.current = now; setActive(now) }
    return p
  }

  useEffect(() => {
    const engineOf = startParticles(canvas.current!, theme === 'light', {
      relics: RELICS,
      progress: step,
      layout: (w, h) => {
        const p = at.current, i = Math.floor(p), t = clamp01((p - i - 0.2) / 0.6), e = t * t * (3 - 2 * t)
        const spot = (n: number) => {
          const map = n >= LAST, narrow = w <= 640, k = map ? 1 : SCENES[n].scale
          if (narrow) return { x: w / 2, y: 72 + h * (map ? 0.17 : h <= 700 ? 0.195 : 0.215), size: map ? w * 0.47 : Math.min(h * (h <= 700 ? 0.19 : 0.205), w * 0.46) * k }
          return map
            ? { x: w * 0.645, y: h * 0.47, size: Math.min(w * 0.312, h * 0.72) }
            : { x: w * 0.7, y: h * 0.49, size: Math.min(h * 0.385 * k, w * 0.235) }
        }
        const a = spot(i), b = spot(Math.min(LAST, i + 1))
        return { x: mix(a.x, b.x, e), y: mix(a.y, b.y, e), size: mix(a.size, b.size, e) }
      },
      onFrame: ({ place }) => {
        const on = clamp01((at.current - LAST + 0.12) / 0.1)
        marks.current.forEach((el, i) => {
          const pt = places.current[i]
          if (!el || !pt) return
          const [x, y] = place(pt[0], pt[1], 0.16)
          el.style.transform = `translate(${x}px, ${y}px)`
          el.style.opacity = String(on)
          el.style.visibility = on ? 'visible' : 'hidden'
        })
      },
    })
    engine.current = engineOf
    if (engineOf) return () => { engineOf.destroy(); engine.current = null }
    // Без WebGL2 те же сцены на неподвижных картинках.
    setStill(true)
    flat.current = true
    let raf = 0, last = performance.now()
    const loop = (now: number) => { step(Math.min((now - last) / 1000, 0.05)); last = now; raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => engine.current?.setTheme(theme === 'light'), [theme])
  useEffect(() => engine.current?.setStars(events.map(e => project(e.longitude, e.latitude))), [events])

  const go = (n: number) => scroller.current?.scrollTo({ top: n * scroller.current.clientHeight, behavior: calm() ? 'auto' : 'smooth' })
  const open = (e?: HistEvent) => {
    if (leaving) return
    const to = e ? `/map?event=${e.id}` : '/map'
    if (calm() || !engine.current) { navigate(to); return }
    setLeaving(true)
    engine.current.burst()
    timer.current = window.setTimeout(() => navigate(to), 620)
  }

  return (
    <div className={`pm-root pr${leaving ? ' leaving' : ''}`}>
      <div className="pr-scroll" ref={scroller} tabIndex={0} aria-label="Шесть событий и карта">
        <div className="pr-stage">
          <h1 className="pm-vh">Россия - страна Героев: история России на карте</h1>
          <div className="pr-year" ref={yearBox}><Odometer ref={odometer} year={START_YEAR} /></div>
          {still && active >= 0 && (
            <div className="pr-still" style={{ maskImage: `url(/atlas/relic-${RELICS[active]}.webp)` }}><img src={`/atlas/relic-${RELICS[active]}.webp`} alt="" /></div>
          )}
          <canvas className="pr-canvas" ref={canvas} aria-hidden="true" />
          {SCENES.map((s, i) => (
            <section key={s.relic} className={`pr-scene${active === i ? ' on' : ''}`} inert={active !== i} aria-label={`${s.year}, ${s.title}`}>
              <h2><Rise text={s.title} /></h2>
              <p style={{ '--n': 3 } as React.CSSProperties}>{s.text}</p>
              <div className="pr-foot" style={{ '--n': 5 } as React.CSSProperties}>
                {found[i] && <button type="button" className="pm-btn-ghost" onClick={() => open(found[i])}>Открыть на карте<Line d="next" /></button>}
                <span className="pr-object">{s.object}</span>
              </div>
            </section>
          ))}
          <section className={`pr-scene pr-final${active === LAST ? ' on' : ''}`} inert={active !== LAST} aria-label="Карта">
            <h2><Rise text="У каждого события своё место" /></h2>
            <p style={{ '--n': 5 } as React.CSSProperties}>
              {events.length > 0 && `Сейчас на карте ${events.length}. `}К каждому событию школьники и студенты сделали отдельный сайт.
            </p>
            <div className="pr-foot" style={{ '--n': 7 } as React.CSSProperties}>
              <button type="button" className="pm-btn" onClick={() => open()}>Открыть карту<Line d="next" /></button>
            </div>
          </section>
          <div className="pr-marks" inert={active !== LAST}>
            {found.map((e, i) => e && places.current[i] && (
              <button key={e.id} type="button" ref={el => { marks.current[i] = el }} style={{ visibility: 'hidden' }} onClick={() => open(e)} aria-label={`${SCENES[i].year}, ${e.title}, на карте`}>
                <span className={SCENES[i].side}>{SCENES[i].year}</span>
              </button>
            ))}
          </div>
          <nav className="pr-scale" aria-label="События пролога">
            <span className="pr-line"><span ref={line} /></span>
            {[...SCENES.map(s => String(s.year)), 'Карта'].map((label, i) => (
              <button key={label} type="button" className={active === i ? 'on' : ''} aria-current={active === i ? 'step' : undefined} onClick={() => go(i)}>{label}</button>
            ))}
          </nav>
        </div>
        {RELICS.map(r => <div key={r} className="pr-stop" />)}
      </div>
      <header className="pm-header pm-header-plain">
        <Logo short={mobile} onClick={() => open()} />
        <HeaderNav me={me} mobile={mobile} onPropose={() => navigate('/map?propose=1')}
          onLogout={() => { void logoutUser().catch(() => {}).then(() => setMe(null)) }} />
      </header>
    </div>
  )
}
