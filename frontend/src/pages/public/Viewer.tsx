import React, { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { NotFound } from './NotFound.tsx'
import { StarButton, Views } from './Star.tsx'
import { Avatar } from '../../shared/ui/Avatar.tsx'
import { Icon3D } from '../../shared/ui/Icon3D.tsx'
import { fetchEvent, formatDate, profilePath, startView, touchView, TYPE_LABEL, visitorId, yearOf, type HistEvent } from './api.ts'
import './public.css'

// Длительность дописывается и по ходу просмотра: мобильный браузер может убить вкладку без pagehide.
const STAR_PROMPT_SECONDS = 45
const FLUSH_EVERY_SECONDS = 30
// Без движения мыши, клавиш, касаний и прокрутки сайта столько секунд счёт стоит: открытая и забытая
// вкладка иначе набирает часы (на проде был просмотр в 7200 с - половина всего времени).
const IDLE_SECONDS = 120

const storage = {
  get: (key: string) => { try { return localStorage.getItem(key) } catch { return null } },
  set: (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* приватное окно */ } },
}

const dismissedKey = (id: number) => `hp-star-prompt-dismissed:${id}`
export const Viewer: React.FC = () => {
  const { id: param } = useParams()
  if (!param || !/^\d+$/.test(param) || !Number.isSafeInteger(Number(param))) return <NotFound path={`/event/${param}`} kind="event" />
  const id = Number(param)
  return <EventViewer key={id} id={id} />
}

const EventViewer: React.FC<{ id: number }> = ({ id }) => {
  const { state } = useLocation()
  const search = new URLSearchParams(typeof state?.mapSearch === 'string' ? state.mapSearch : '')
  search.set('event', String(id))
  search.delete('propose')
  search.delete('start')
  const [event, setEvent] = useState<HistEvent | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  // Просмотр записан (не автор) и набрал порог - можно предложить звезду.
  const [promptDue, setPromptDue] = useState(false)
  const [dismissed, setDismissed] = useState(() => storage.get(dismissedKey(id)) !== null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const ac = new AbortController()
    fetchEvent(id, ac.signal).then(setEvent, (e: Error) => { if (e.name !== 'AbortError') setFailed(true) })
    return () => ac.abort()
  }, [id, attempt])

  const ready = !!event
  useEffect(() => {
    if (!ready) return
    const visitor = visitorId()
    let viewId: number | null = null
    let active = 0, sent = 0, scroll = 0, sentScroll = 0, lastInput = Date.now()
    const onInput = () => { lastInput = Date.now() }
    // Мышь над iframe родителю не видна: изнутри сайта сигнал - сообщение о прокрутке, а клик в него - blur окна.
    const inputs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'focus', 'blur'] as const
    inputs.forEach(type => window.addEventListener(type, onInput, { passive: true, capture: true }))
    const flush = () => {
      if (viewId === null || (active === sent && scroll === sentScroll)) return
      touchView(id, viewId, visitor, active, scroll)
      sent = active
      sentScroll = scroll
    }
    // Прокрутку присылает скрипт, который worker дописал в HTML сайта (sites/scroll.go).
    const onMessage = (e: MessageEvent) => {
      const p = (e.data as { hpScroll?: unknown } | null)?.hpScroll
      if (e.source !== frameRef.current?.contentWindow || typeof p !== 'number') return
      onInput()
      scroll = Math.max(scroll, Math.min(100, Math.max(0, Math.round(p))))
    }
    window.addEventListener('message', onMessage)
    // Старт через таймер: StrictMode в dev сразу снимает первый эффект, и лишний просмотр не пишется.
    const start = setTimeout(() => {
      void startView(id, visitor).then(v => { viewId = v })
    }, 0)
    const tick = setInterval(() => {
      if (document.visibilityState !== 'visible' || !document.hasFocus() || Date.now() - lastInput > IDLE_SECONDS * 1000) return
      active++
      if (active === STAR_PROMPT_SECONDS && viewId !== null) setPromptDue(true)
      if (active % FLUSH_EVERY_SECONDS === 0) flush()
    }, 1000)
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    return () => {
      clearTimeout(start)
      clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('message', onMessage)
      inputs.forEach(type => window.removeEventListener(type, onInput, { capture: true }))
      flush()
    }
  }, [ready, id])

  if (event === null) return <NotFound path={`/event/${id}`} kind="event" />

  const dismiss = () => {
    storage.set(dismissedKey(id), '1')
    setDismissed(true)
  }
  const showPrompt = promptDue && !dismissed && !!event && !event.starred

  return (
    <main className="pm-root sv-page">
      <div className="sv-content">
        <header className="sv-bar">
          <Link className="pm-btn-ghost pm-pill sv-back" to={{ pathname: '/map', search: `?${search}` }}>
            <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden="true" fill="none" stroke="currentColor"
              strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
            Назад к карте
          </Link>
          <span className="pm-grow" />
          {showPrompt && (
            <span className="sv-prompt" role="status">
              Понравился сайт? Поставьте звезду
              <button type="button" className="pm-close-sm" onClick={dismiss} aria-label="Скрыть подсказку">×</button>
            </span>
          )}
          {event && <Views count={event.visitors} />}
          {event && <StarButton id={event.id} stars={event.stars} starred={event.starred}
            onChange={value => setEvent({ ...event, ...value })} className="pm-btn-ghost pm-pill sv-star" />}
        </header>
        <section className="sv-info">
          {event && <div className="sv-year">{yearOf(event)}</div>}
          <h1 className="sv-title">{event?.title ?? 'Событие'}</h1>
          {event ? (
            <>
              <div className="pm-card-sub">
                <span className="pm-card-type"><Icon3D name={event.eventType} size={32} />{TYPE_LABEL[event.eventType]}</span>
                <span>{formatDate(event.eventDate)}</span>
                {event.author && (
                    <Link className="sv-author" to={profilePath(event.author.publicId)} aria-label={`Автор сайта: ${event.author.firstName} ${event.author.lastName}`}>
                      <Avatar seed={event.author.publicId} size={24} />
                      {event.author.firstName} {event.author.lastName}
                    </Link>
                )}
              </div>
              {event.description && <p className="sv-text">{event.description}</p>}
            </>
          ) : failed ? (
            <div className="sv-message" role="alert">
              Не удалось загрузить событие.
              <button type="button" className="pm-btn-ghost" onClick={() => { setFailed(false); setAttempt(n => n + 1) }}>Повторить</button>
            </div>
          ) : <p role="status">Загружаем событие...</p>}
        </section>
        {event && (
          <div className="sv-window pm-glass">
            <div className="sv-window-bar"><Icon3D name="site" size={26} />Сайт автора</div>
            <iframe ref={frameRef} className="sv-frame" src={event.siteUrl} title={event.title} sandbox="allow-scripts allow-forms allow-popups" />
          </div>
        )}
      </div>
    </main>
  )
}
