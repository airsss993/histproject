import React, { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Avatar } from '../../shared/ui/Avatar.tsx'
import { setTheme, useTheme } from '../../shared/ui/theme.ts'
import { profilePath, type User } from './api.ts'
import { Presence } from './presence.tsx'

// Шапка живёт отдельно от PublicMap: страницам без карты не нужен чанк с MapLibre.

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
export const Line: React.FC<{ d: keyof typeof LINE; size?: number }> = ({ d, size = 20 }) => (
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
