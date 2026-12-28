import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'

export interface OdometerHandle { set: (from: number, to: number, t: number) => void }

// Полных оборотов сверх пути до нужной цифры: младшие разряды крутятся дольше, как у счётчика.
const TURNS = [0, 0, 1, 2]
const smooth = (t: number) => t * t * (3 - 2 * t)
const digits = (year: number) => String(Math.round(year)).padStart(4, '0').split('').map(Number)

/** Год, который перематывается по разрядам. set(1242, 1552, 0.4) - 40% пути между годами. Для читалок скрыт. */
export const Odometer: React.FC<{ className?: string; year: number; ref?: React.Ref<OdometerHandle> }> = ({ className = '', year, ref }) => {
  const root = useRef<HTMLDivElement>(null)
  const widths = useRef<number[]>([])
  const last = useRef<[number, number, number]>([year, year, 0])

  const set = (from: number, to: number, t: number) => {
    last.current = [from, to, t]
    const a = digits(from), b = digits(to)
    root.current?.querySelectorAll<HTMLElement>('.od-col').forEach((col, i) => {
      const way = (b[i] - a[i] + 10) % 10 + (from === to ? 0 : TURNS[i] * 10)
      // Старшие разряды трогаются позже младших.
      const own = Math.min(1, Math.max(0, (t - (3 - i) * 0.05) / 0.85))
      const at = (a[i] + way * smooth(own)) % 10
      const w = widths.current
      if (w.length) {
        const lo = Math.floor(at)
        // Пустая колонка тысяч места не занимает.
        const wide = (n: number) => (i === 0 && n === 0 ? 0 : w[n])
        col.style.width = `${wide(lo) + (wide((lo + 1) % 10) - wide(lo)) * (at - lo)}em`
      }
      ;(col.firstElementChild as HTMLElement).style.transform = `translateY(${-at}em)`
    })
  }
  useImperativeHandle(ref, () => ({ set }))

  // У Prata цифры разной ширины: колонка плавно подстраивается под ту, что видна.
  useLayoutEffect(() => {
    let live = true
    const measure = () => {
      if (!live || !root.current) return
      const g = document.createElement('canvas').getContext('2d')!
      g.font = `400 100px ${getComputedStyle(root.current).fontFamily}`
      widths.current = Array.from({ length: 10 }, (_, n) => g.measureText(String(n)).width / 100)
      set(...last.current)
    }
    measure()
    document.fonts.load("400 100px Prata", '0123456789').then(measure, () => {})
    return () => { live = false }
  }, [])
  useLayoutEffect(() => { set(year, year, 0) }, [year])

  return (
    <div ref={root} className={`od ${className}`} aria-hidden="true">
      {[0, 1, 2, 3].map(i => (
        <span key={i} className="od-col"><span className="od-strip">
          {/* Нуля тысяч нет: у трёхзначного года первая колонка пустая. */}
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n, k) => <span key={k}>{i === 0 && n === 0 ? '' : n}</span>)}
        </span></span>
      ))}
    </div>
  )
}

const RUN_MS = 1100
// Год, на котором счётчик остановился: карточка события пересоздаётся при каждом выборе, а перемотка идёт от прошлого года.
let stopped = 862
/** Год события, который сам перематывается от предыдущего: вперёд или назад по времени. */
export const RollingYear: React.FC<{ year: number }> = ({ year }) => {
  const od = useRef<OdometerHandle>(null)
  const [from] = React.useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? year : stopped)
  useEffect(() => {
    let raf = 0, start = 0
    const tick = (now: number) => {
      start ||= now
      const t = Math.min(1, (now - start) / RUN_MS)
      if (year >= from) od.current?.set(from, year, t)
      else od.current?.set(year, from, 1 - t)
      stopped = t > 0.5 ? year : from
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    if (from !== year) raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [from, year])
  return <><span className="pm-vh">{year}</span><Odometer ref={od} year={from} /></>
}
