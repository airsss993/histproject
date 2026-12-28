import React from 'react'
import type { EventType } from '../../pages/public/api.ts'

// Двухслойная иконка: сзади цветная фигура с градиентом, спереди матовое стекло с её размытой копией.
const GRADIENT = {
  gold: ['#fff3d2', '#d9b871', '#8a6428'],
  copper: ['#f4dfc4', '#c39a6e', '#6f4a2e'],
  blue: ['#dbe3ff', '#7288ff', '#2c3bb0'],
  silver: ['#ffffff', '#b7c0ea', '#636ea8'],
} as const

type Extra = 'map' | 'eye' | 'star' | 'add' | 'find' | 'time' | 'globe' | 'site' | 'key'
export type IconName = EventType | Extra

// [цвет, задняя фигура, стекло, рисунок поверх стекла], viewBox 48.
const SHAPES: Record<IconName, [keyof typeof GRADIENT, string, string, string]> = {
  military: ['copper',
    '<path d="M44 3l-1 8-26 26-6-6L37 5z"/><path d="M4 3l1 8 26 26 6-6L11 5z"/><path d="M7 30l11 11-3 3-3.500-3.500L7 45l-4-4 4.500-4.500L4 33zM41 30L30 41l3 3 3.500-3.500L41 45l4-4-4.500-4.500L44 33z"/>',
    '<path d="M24 12l12 4v10c0 7-5 11.500-12 14-7-2.500-12-7-12-14V16z"/>',
    '<path d="M24 19l1.900 4.200 4.600.5-3.400 3.100.9 4.500-4-2.300-4 2.300.9-4.500-3.400-3.100 4.600-.5z"/>'],
  political: ['blue',
    '<path d="M24 5l19 11v4H5v-4z"/><rect x="5" y="37" width="38" height="6" rx="2"/>',
    '<rect x="9" y="17" width="30" height="23" rx="3"/>',
    '<path d="M15 23h3v13h-3zM22.500 23h3v13h-3zM30 23h3v13h-3z"/>'],
  personality: ['silver',
    '<circle cx="24" cy="15" r="10"/>',
    '<path d="M6 42c0-13 8-20 18-20s18 7 18 20z"/>',
    '<path d="M24 28l1.6 3.4 3.700.4-2.800 2.500.8 3.700-3.300-1.900-3.300 1.900.8-3.700-2.800-2.500 3.700-.4z"/>'],
  map: ['gold',
    '<path d="M30 4c7 0 12 5 12 12 0 8-12 18-12 18S18 24 18 16c0-7 5-12 12-12z"/>',
    '<path d="M5 21l12-4 14 5 12-4v20l-12 5-14-5-12 4z"/>',
    '<circle cx="30" cy="15.500" r="3.500"/>'],
  eye: ['gold',
    '<circle cx="33" cy="33" r="11"/>',
    '<rect x="5" y="8" width="33" height="26" rx="5"/>',
    '<path fill-rule="evenodd" d="M10 21c5-8 18-8 23 0-5 8-18 8-23 0zm11.500-4a4 4 0 100 8 4 4 0 000-8z"/>'],
  star: ['gold',
    '<path d="M28 5l5.300 11 12 1.600-8.800 8.400 2.200 12L28 32l-10.700 6 2.200-12-8.800-8.400 12-1.600z"/>',
    '<path d="M20 13l5 10.200 11 1.600-8 7.800 1.900 11L20 38.400l-9.900 5.200 1.900-11-8-7.800 11-1.600z"/>',
    ''],
  add: ['gold',
    '<circle cx="34" cy="33" r="11"/>',
    '<path d="M8 9c0-2 2-4 4-4h15l9 9v22c0 2-2 4-4 4H12c-2 0-4-2-4-4z"/>',
    '<path d="M32.700 26h2.600v5.700H41v2.600h-5.700V40h-2.600v-5.700H27v-2.600h5.700zM14 15h9v2.500h-9zM14 22h14v2.500H14z"/>'],
  find: ['blue',
    '<path d="M29 26l14 13-5 5-13-14z"/><circle cx="25" cy="14" r="9"/>',
    '<circle cx="19" cy="20" r="14"/>',
    '<path d="M11 20a8 8 0 018-8v2.500a5.500 5.500 0 00-5.500 5.500z"/>'],
  time: ['gold',
    '<path d="M12 4h24v4c0 8-7 11-7 16s7 8 7 16v4H12v-4c0-8 7-11 7-16s-7-8-7-16z"/>',
    '<rect x="6" y="15" width="36" height="18" rx="9"/>',
    '<circle cx="15" cy="24" r="2.500"/><circle cx="24" cy="24" r="3.500"/><circle cx="33" cy="24" r="2.500"/>'],
  globe: ['blue',
    '<circle cx="28" cy="19" r="15"/>',
    '<circle cx="19" cy="27" r="15"/>',
    '<path d="M4.500 26h29v2h-29zM18 12h2v30h-2z"/>'],
  site: ['blue',
    '<rect x="14" y="5" width="30" height="24" rx="5"/>',
    '<rect x="4" y="15" width="32" height="27" rx="5"/>',
    '<path d="M9 20h3v3H9zM14 20h3v3h-3zM9 27h22v2.500H9zM9 33h14v2.500H9z"/>'],
  key: ['silver',
    '<circle cx="31" cy="16" r="12"/>',
    '<path d="M23 19l7 7-14 14H6v-9z"/>',
    '<circle cx="33" cy="14" r="3.500"/>'],
}

const inner = (html: string) => ({ dangerouslySetInnerHTML: { __html: html } })

/** Градиенты и фигуры иконок. Ставится один раз на приложение (app.tsx), Icon3D ссылается на них по id. */
export const IconDefs: React.FC = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
    <defs>
      {Object.entries(GRADIENT).map(([name, [a, b, c]]) => (
        <linearGradient key={name} id={`ic-${name}`} x1="0" y1="0" x2=".7" y2="1">
          <stop stopColor={a} /><stop offset=".45" stopColor={b} /><stop offset="1" stopColor={c} />
        </linearGradient>
      ))}
      <linearGradient id="ic-glass" x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#aebaff" stopOpacity=".1" />
      </linearGradient>
      <linearGradient id="ic-edge" x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#fff" stopOpacity=".95" /><stop offset=".6" stopColor="#fff" stopOpacity=".18" /><stop offset="1" stopColor="#fff" stopOpacity=".5" />
      </linearGradient>
      <filter id="ic-blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" /></filter>
      {Object.entries(SHAPES).map(([name, [color, back, front, top]]) => (
        <React.Fragment key={name}>
          <clipPath id={`ic-clip-${name}`} {...inner(front)} />
          <symbol id={`ic-${name}`} viewBox="0 0 48 48">
            <g fill={`url(#ic-${color})`} {...inner(back)} />
            <g clipPath={`url(#ic-clip-${name})`}>
              <rect width="48" height="48" fill="#141b45" />
              <g fill={`url(#ic-${color})`} filter="url(#ic-blur)" {...inner(back)} />
            </g>
            <g fill="url(#ic-glass)" stroke="url(#ic-edge)" strokeWidth="1" {...inner(front)} />
            <g fill="#fff" fillOpacity=".95" {...inner(top)} />
          </symbol>
        </React.Fragment>
      ))}
    </defs>
  </svg>
)

export const Icon3D: React.FC<{ name: IconName; size?: number }> = ({ name, size = 28 }) => (
  <svg className="ui-icon3d" width={size} height={size} aria-hidden="true"><use href={`#ic-${name}`} /></svg>
)
