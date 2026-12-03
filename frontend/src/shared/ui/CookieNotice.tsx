import React, { useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

// Уведомление о cookie входа и номере браузера для просмотров. Согласие на них не нужно, только уведомить;
// закрытие запоминается в localStorage. Хранилище может быть недоступно - тогда плашка просто покажется снова.
const KEY = 'cookie-notice'
const seen = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }

export const CookieNotice: React.FC = () => {
  const [open, setOpen] = useState(() => !seen())
  const { pathname } = useLocation()
  const visible = open && !pathname.startsWith('/admin')
  const notice = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = notice.current
    if (!visible || !el) return
    const root = document.documentElement
    const measure = () => root.style.setProperty('--pm-cookie-space', `${el.offsetHeight + 24}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--pm-cookie-space')
    }
  }, [visible])
  if (!visible) return null
  const close = () => {
    try { localStorage.setItem(KEY, '1') } catch { /* приватный режим */ }
    setOpen(false)
  }
  return (
    <div ref={notice} className="pm-root pm-cookie pm-glass" role="region" aria-label="Уведомление о cookie">
      <p>
        Сайт хранит в браузере cookie для входа в аккаунт и случайный номер для подсчёта просмотров и статистики.
        Подробнее - в <Link to="/privacy">Политике обработки персональных данных</Link>.
      </p>
      <button type="button" className="pm-btn pm-pill" onClick={close}>Понятно</button>
    </div>
  )
}
