import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Logo, useIsMobile } from './Header.tsx'
import { project } from './particles.ts'
import { Relic } from './Relic.tsx'
import { fetchAllEvents, MAX_ARCHIVE_MB, yearOf, type HistEvent } from './api.ts'
import './public.css'
import './about.css'

// Команда и контакты - со страницы "О нас" trudovaya-slava.
// photo - путь от public/, например '/team/sklyarova.jpg'. Без него в портрете буква.
const TEAM: { initial: string; role: string; name: string; photo?: string }[] = [
  {
    initial: 'Д',
    role: 'Менеджер проекта',
    name: 'Дарья Склярова',
  },
  {
    initial: 'А',
    role: 'Разработчик',
    name: 'Артём Джапаридзе',
  },
]

// Ответы сверены с формой заявки (Propose.tsx) и письмами автору (backend notifications).
const FAQ = [
  {
    q: 'Какие события есть на карте?',
    a: 'Военные и политические события истории России с IX по XXI век. У каждого события есть точка на карте, дата, короткое описание и отдельная страница.',
  },
  {
    q: 'Как добавить событие?',
    a: `Войдите или зарегистрируйтесь, затем нажмите "Предложить событие" на карте. В форме нужны тип события, название, дата не раньше 862 года, описание до 450 символов и точка на карте. Страницу события прикладывают ZIP-архивом сайта до ${MAX_ARCHIVE_MB} МБ с index.html в корне. Для вопросов модератора укажите Telegram.`,
  },
  {
    q: 'Что происходит после отправки заявки?',
    a: 'Заявку проверяет модератор. На почту аккаунта приходят письма: когда заявку взяли на проверку, когда событие опубликовано (со ссылкой на него) и когда заявка отклонена (с комментарием модератора).',
  },
  {
    q: 'Заявку отклонили. Что делать?',
    a: 'Прочитайте комментарий в письме, исправьте то, что в нём указано, и отправьте заявку заново через ту же форму.',
  },
  {
    q: 'Я нашёл ошибку в событии. Как её поправить?',
    a: 'Напишите нам в Telegram или на почту: ссылки внизу страницы. Укажите событие и приложите источник, если он есть.',
  },
]

// Связь с проектом - контакты менеджера.
const MAIL = 'mailto:doctorin7@gmail.com'
const TELEGRAM = 'https://t.me/dsxwwx_z'

const plural = (n: number) => {
  const d = n % 10, h = n % 100
  return d === 1 && h !== 11 ? 'событие' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'события' : 'событий'
}
const wide = (w: number, h: number) => ({ x: w / 2, y: h / 2, size: Math.min(w * 0.45, h * 0.84) })

const Tag: React.FC<{ children: string }> = ({ children }) => (
  <div className="pm-about-tag"><span>{children}</span><i /></div>
)

// Превью события, пока его нет - штриховка.
const Preview: React.FC<{ e?: HistEvent; className: string; onError: (id: number) => void }> = ({ e, className, onError }) => (
  e?.previewImageUrl
    ? <img className={className} src={e.previewImageUrl} alt="" loading="lazy" onError={() => onError(e.id)} />
    : <span className={`${className} pm-hatch`} />
)

const Star: React.FC = () => (
  <svg className="pm-about-star" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 0C12.6 7.2 16.8 11.4 24 12C16.8 12.6 12.6 16.8 12 24C11.4 16.8 7.2 12.6 0 12C7.2 11.4 11.4 7.2 12 0Z" />
  </svg>
)

export const About: React.FC = () => {
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [events, setEvents] = useState<HistEvent[]>([])
  const [brokenPreviews, setBrokenPreviews] = useState<number[]>([])
  useEffect(() => {
    const ac = new AbortController()
    fetchAllEvents(ac.signal).then(setEvents).catch(() => {}) // без событий страница остаётся со штриховкой
    return () => ac.abort()
  }, [])
  const previews = events.filter(e => e.previewImageUrl && !brokenPreviews.includes(e.id)).sort((a, b) => b.id - a.id)
  const latest = previews[0]
  const stars = useMemo(() => events.map(e => project(e.longitude, e.latitude)), [events])
  const skipPreview = (id: number) => setBrokenPreviews(ids => ids.includes(id) ? ids : [...ids, id])
  const propose = () => navigate('/map?propose=1')

  return (
    <div className="pm-root pm-about">
      <div role="banner" className="pm-header pm-about-header">
        <Logo short={mobile} onClick={() => navigate('/map')} />
        <div className="pm-about-header-end">
          {mobile
            ? <Link to="/map" className="pm-btn-ghost pm-pill pm-nowrap">К карте</Link>
            : <button type="button" className="pm-btn-ghost pm-pill pm-propose-cta pm-nowrap" onClick={propose}>Предложить событие</button>}
        </div>
      </div>

      <main className="pm-about-main">
        <section className="pm-about-hero">
          <div className="pm-about-hero-lead">
            <h1>История России на карте</h1>
            <p>От IX до XXI века. Найдите исторические события и узнайте, где и когда они произошли.</p>
            <Link to="/map" className="pm-btn pm-pill pm-about-open">
              Открыть карту <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M4 10h11m-4-4 4 4-4 4" /></svg>
            </Link>
          </div>
          <div className="pm-about-hero-map">
            <Relic name="russia" stars={stars} layout={wide} />
            {events.length > 0 && <span className="pm-about-chip pm-glass">{events.length} {plural(events.length)} на карте</span>}
          </div>
        </section>

        <section className={`pm-about-story${latest ? ' has-preview' : ''}`}>
          <div className="pm-about-story-copy">
            <h2>У каждого события своё место</h2>
            <p>События на карту предлагают читатели. Модератор проверяет каждое перед публикацией.</p>
            <Link to="/guide" className="pm-about-story-link">Как добавить событие</Link>
          </div>
          {latest && (
            <Link to={`/map?event=${latest.id}`} className="pm-about-shot">
              <Preview key={latest.id} e={latest} className="pm-about-shot-img" onError={skipPreview} />
              <span className="pm-about-shot-caption"><b>{yearOf(latest)}</b>{latest.title}</span>
            </Link>
          )}
        </section>

        {previews.length > 1 && <section className="atlas-collection">
          <h2>На карте событий</h2>
          <div>{previews.slice(0, 3).map(e => <Link key={e.id} to={`/map?event=${e.id}`}>
            <Preview e={e} className="atlas-collection-image" onError={skipPreview} />
            <span><b>{yearOf(e)}</b>{e.title}</span>
          </Link>)}</div>
        </section>}

        <section className="pm-about-team">
          <h2>Команда проекта</h2>
          <div className="atlas-team-list">
            {TEAM.map(p => <article key={p.name}>
              {p.photo ? <img src={p.photo} alt="" /> : <span aria-hidden="true">{p.initial}</span>}
              <div><h3>{p.name}</h3><p>{p.role}</p></div>
            </article>)}
          </div>
        </section>

        <section className="pm-about-faq">
          <div className="pm-about-faq-side">
            <Tag>FAQ</Tag>
            <h2>Частые вопросы</h2>
            <p>Как устроена карта, как предложить событие и что происходит с заявкой после отправки.</p>
          </div>
          <div className="pm-about-faq-list">
            {FAQ.map((item, i) => {
              const open = openFaq === i
              return (
                <div key={item.q} className={`pm-about-faq-item${open ? ' open' : ''}`}>
                  <button type="button" id={`faq-q-${i}`} aria-expanded={open} aria-controls={`faq-a-${i}`}
                    onClick={() => setOpenFaq(open ? null : i)}>
                    <span className="pm-grow">{item.q}</span>
                    <span className="pm-about-faq-toggle" aria-hidden="true" />
                  </button>
                  {/* Высоту анимирует grid-template-rows 0fr -> 1fr: ответ в DOM всегда, закрытый недоступен через inert. */}
                  <div className="pm-about-faq-body" id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`} inert={!open}>
                    <div><p>{item.a}</p></div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </main>

      <footer className="pm-about-foot">
        <div className="pm-about-foot-top">
          <nav className="pm-about-socials" aria-label="Связь">
            <a href={TELEGRAM} className="pm-about-sticker fill" style={{ '--r': '-22deg', left: '44%', top: '6%' } as React.CSSProperties}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.4 3.6 2.9 10.7c-1.3.5-1.2 2.3.1 2.6l4.6 1.3 1.8 5.5c.3 1 1.6 1.3 2.3.5l2.6-2.6 4.6 3.4c.8.6 2 .1 2.2-.9L24 5.2c.3-1.2-1.3-2.2-2.6-1.6ZM9.6 14.4l8.6-7.6-6.9 9.1-.4 2.9-1.3-4.4Z" /></svg>
              Telegram
            </a>
            <a href={MAIL} className="pm-about-sticker" style={{ '--r': '5deg', left: '4%', top: '38%' } as React.CSSProperties}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5" /><path d="m3.5 6.5 8.5 7 8.5-7" /></svg>
              Почта
            </a>
            <Link to="/map" className="pm-about-sticker fill" style={{ '--r': '-4deg', left: '30%', top: '66%' } as React.CSSProperties}>Карта</Link>
          </nav>
          <div className="pm-about-foot-side">
            <button type="button" className="pm-btn-ghost pm-pill pm-propose-cta" onClick={propose}>Предложить событие</button>
            <span>© 2026<br />Россия - страна Героев</span>
            <nav className="pm-about-legal" aria-label="Документы">
              <Link to="/privacy">Политика обработки данных</Link>
              <Link to="/rules">Правила публикации</Link>
            </nav>
          </div>
        </div>
        <div className="pm-about-bigword" aria-hidden="true">Страна<Star />Героев</div>
      </footer>
    </div>
  )
}
