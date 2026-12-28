import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Logo } from './Header.tsx'
import { Relic } from './Relic.tsx'
import './public.css'

const place = (w: number, h: number) => w <= 640
  ? { x: w / 2, y: 70 + h * 0.2, size: Math.min(w * 0.46, h * 0.22) }
  : { x: w * 0.7, y: h * 0.5, size: Math.min(w * 0.26, h * 0.42) }

const TITLE = { event: 'Событие не найдено', profile: 'Автор не найден', page: 'Страница не найдена' }
const TEXT = {
  event: 'Событие удалено с карты или ссылка неверна.',
  profile: 'Такой учётки нет или её удалили.',
  page: 'Такой страницы нет.',
}

export const NotFound: React.FC<{ path?: string; kind?: 'event' | 'profile' | 'page' }> = ({ path, kind = 'page' }) => {
  const navigate = useNavigate()
  const loc = useLocation()
  return (
    <div className="pm-root pm-404">
      <div className="pm-404-relic"><Relic name="sloop" layout={place} /></div>
      <div role="banner" className="pm-header pm-header-plain">
        <Logo onClick={() => navigate('/map')} />
      </div>
      <main className="pm-404-body">
        <div className="pm-404-code">404</div>
        <h1>{TITLE[kind]}</h1>
        <p>
          {TEXT[kind]}
          {' '}Вернитесь к карте - на ней события с IX по XXI век.
        </p>
        <div className="pm-row">
          <button type="button" className="pm-btn" onClick={() => navigate('/map')}>Перейти к карте</button>
          <button type="button" className="pm-btn-ghost pm-pill pm-propose-cta" onClick={() => navigate('/map?propose=1')}>Предложить событие</button>
        </div>
        <div className="pm-mono pm-dim-text">{path ?? loc.pathname + loc.search}</div>
      </main>
    </div>
  )
}
