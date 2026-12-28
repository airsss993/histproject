import React, { useEffect, useRef } from 'react'
import { useTheme } from '../../shared/ui/theme.ts'
import { startParticles, type Layout, type Particles, type RelicName } from './particles.ts'

const centered = (w: number, h: number): Layout => ({ x: w / 2, y: h / 2, size: Math.min(w, h) * 0.46 })

/** Один предмет из точек: собирается, когда попал на экран, поворачивается за указателем. Размер задаёт родитель. */
export const Relic: React.FC<{
  name: RelicName; className?: string; layout?: (w: number, h: number) => Layout; stars?: [number, number][]
}> = ({ name, className = '', layout = centered, stars }) => {
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<Particles | null>(null)
  const light = useTheme() === 'light'
  const place = useRef(layout)
  place.current = layout
  useEffect(() => {
    const p = startParticles(canvas.current!, light, { relics: [name], layout: (w, h) => place.current(w, h) })
    engine.current = p
    return () => { p?.destroy(); engine.current = null }
    // Смену темы движок принимает на ходу, пересоздавать его не нужно.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name])
  useEffect(() => engine.current?.setTheme(light), [light])
  useEffect(() => { if (stars) engine.current?.setStars(stars) }, [stars, name])
  return <canvas ref={canvas} className={`relic ${className}`} aria-hidden="true" />
}
