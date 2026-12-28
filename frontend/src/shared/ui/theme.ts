import { useSyncExternalStore } from 'react'

export type Theme = 'dark' | 'light'

const listeners = new Set<() => void>()
const subscribe = (run: () => void) => { listeners.add(run); return () => { listeners.delete(run) } }
const root = document.documentElement
const save = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* Хранилище может быть отключено. */ } }

// Начальные значения ставит скрипт в index.html до первой отрисовки.
const theme = (): Theme => root.dataset.atlasTheme === 'light' ? 'light' : 'dark'
const globe = () => root.dataset.atlasGlobe === '1'

export const useTheme = () => useSyncExternalStore(subscribe, theme)
export const useGlobe = () => useSyncExternalStore(subscribe, globe)

export const setTheme = (next: Theme) => {
  root.dataset.atlasTheme = next
  save('atlas-theme', next)
  listeners.forEach(run => run())
}
export const setGlobe = (on: boolean) => {
  root.dataset.atlasGlobe = on ? '1' : '0'
  save('atlas-globe', on ? '1' : '0')
  listeners.forEach(run => run())
}
