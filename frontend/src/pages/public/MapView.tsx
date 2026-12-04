import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { TYPE_LABEL, yearOf, type EventType, type HistEvent } from './api.ts'
import { LEAVE_MS, Presence } from './presence.tsx'
import { loadRussia, type BBox } from './regions.ts'

// maplibre-gl 6 не находит свой воркер внутри бандла Vite: URL отдаём явно.
maplibregl.setWorkerUrl(workerUrl)

export const TYPE_COLOR: Record<EventType, string> = { political: '#9ed3c6', military: '#ffc469', personality: '#f2b4a3' }
const CELL = 56
const INK = '#010014'
const MUTED = '#45668E'
const GOLD = TYPE_COLOR.military

// Метка из "Логотип и метки": капля 64x64 с остриём в (32, 58), глиф типа в окне.
const DROP = 'M32 58C32 58 13 37 13 25A19 19 0 0 1 51 25C51 37 32 58 32 58Z'
export const GLYPH: Record<EventType, string[]> = {
  military: ['M32 11V19', 'M24.5 19H39.5', 'M28.5 19V29L32 36L35.5 29V19'],
  political: ['M24 16H40', 'M27 16V32', 'M37 16V32', 'M23 32H41'],
  personality: ['M32 13A4.5 4.5 0 1 1 32 22A4.5 4.5 0 1 1 32 13Z', 'M24.5 34C24.5 28.5 27.5 25.5 32 25.5C36.5 25.5 39.5 28.5 39.5 34'],
}
const alpha = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, '0')

// Размер метки в px по приближению k относительно начального вида.
const pinSize = (k: number) => (k < 1.5 ? 36 : k < 2.5 ? 40 : k < 4 ? 44 : 48)

export type PinState = 'normal' | 'hover' | 'selected' | 'inactive'

/** Капля в координатах viewBox 0 0 64 64. */
export function PinShape({ type, size, state = 'normal' }: { type: EventType; size: number; state?: PinState }) {
  const color = state === 'inactive' ? MUTED : TYPE_COLOR[type]
  if (size < 24) return <path d={DROP} fill={color} />
  const selected = state === 'selected'
  const stroke = size < 32 ? 3.4 : size < 44 ? 2.8 : state === 'inactive' ? 2 : 2.4
  const fill = selected ? color : state === 'hover' ? alpha(color, 0.14) : INK
  return (
    <g fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {selected && <circle className="pm-ring" cx={32} cy={28} r={33} stroke={alpha(color, 0.34)} strokeWidth={1.6} />}
      <path d={DROP} fill={fill} />
      {size < 32
        ? <circle cx={32} cy={25} r={4} fill={selected ? INK : color} stroke="none" />
        : GLYPH[type].map(d => <path key={d} d={d} stroke={selected ? INK : color} />)}
    </g>
  )
}

// Тёмная подложка OpenFreeMap (схема OpenMapTiles). Россия и регионы - из russia-regions.geojson (OSM).
const OMF = 'https://tiles.openfreemap.org'
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:ru'], ['get', 'name']]
const HALO = { 'text-halo-color': INK, 'text-halo-width': 1.2 }
const LABEL_LAYERS = ['country-label', 'city-label', 'village-label']
const SKY: NonNullable<StyleSpecification['sky']> = {
  'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.6, 5, 0.3, 7, 0],
}
const terrainPaint = (sea: string, light: boolean) => ({
  relief: { 'raster-opacity': light ? 1 : 0 },
  water: { 'fill-color': sea, 'fill-opacity': light ? 0.38 : 1 },
  borders: { 'line-color': light ? '#d6d5bd' : '#373D5B' },
  'country-label': { 'text-color': light ? '#e5e6da' : '#9CAFC6' },
  'city-label': { 'text-color': light ? '#f4f3e7' : '#CED7E5' },
  'village-label': { 'text-color': light ? '#e5e6da' : '#9CAFC6' },
  russia: { 'fill-color': light ? '#324832' : '#1B233D', 'fill-opacity': light ? 0.12 : 1 },
  regions: { 'line-color': light ? '#c1c4a4' : '#454D75' },
})
const style = (sea: string, globe: boolean, light: boolean): StyleSpecification => {
  const paint = terrainPaint(sea, light)
  return {
    version: 8,
    ...(globe && { projection: { type: 'globe' }, sky: SKY }),
    glyphs: `${OMF}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      relief: {
        type: 'raster', tiles: [location.origin + '/atlas/terrain/{z}/{x}/{y}.webp'],
        tileSize: 1024, maxzoom: 2, attribution: 'Natural Earth',
      },
      omf: {
        type: 'vector', url: `${OMF}/planet`,
        attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': '#0C1023' } },
      { id: 'relief', type: 'raster', source: 'relief', paint: {
        ...paint.relief, 'raster-brightness-max': 0.72, 'raster-saturation': -0.3, 'raster-contrast': 0.1,
      } },
      { id: 'water', type: 'fill', source: 'omf', 'source-layer': 'water', paint: paint.water },
      { id: 'roads', type: 'line', source: 'omf', 'source-layer': 'transportation', minzoom: 6,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
        paint: { 'line-color': '#262B44', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 12, 2] } },
      { id: 'borders', type: 'line', source: 'omf', 'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['==', ['get', 'maritime'], 0], ['==', ['get', 'disputed'], 0]],
        paint: { ...paint.borders, 'line-width': 0.8 } },
      { id: 'country-label', type: 'symbol', source: 'omf', 'source-layer': 'place', filter: ['==', ['get', 'class'], 'country'],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-transform': 'uppercase', 'text-letter-spacing': 0.14 },
        paint: { ...paint['country-label'], ...HALO } },
      { id: 'city-label', type: 'symbol', source: 'omf', 'source-layer': 'place', minzoom: 4,
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 10, 14] },
        paint: { ...paint['city-label'], ...HALO } },
      { id: 'village-label', type: 'symbol', source: 'omf', 'source-layer': 'place', minzoom: 9,
        filter: ['in', ['get', 'class'], ['literal', ['village', 'hamlet']]],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
        paint: { ...paint['village-label'], ...HALO } },
    ],
  }
}

const RUSSIA_BOUNDS: [number, number, number, number] = [19, 41, 191, 82]
const PICK_PIN = `<svg width="40" height="40" viewBox="0 0 64 64" fill="none" stroke="${GOLD}" stroke-width="2.8" style="display:block">`
  + `<path d="${DROP}" fill="${INK}"/><circle cx="32" cy="25" r="6" fill="${GOLD}" stroke="none"/></svg>`

export interface MapHandle {
  zoomBy(k: number): void
  flyTo(lat: number, lng: number, zoom?: number): void
  /** Подсветить регион по iso и показать bbox; iso null - снять подсветку, bbox не задан - камеру не трогать. */
  focusRegion(iso: string | null, bbox?: BBox, close?: boolean): void
}

interface Props {
  events: HistEvent[]
  isActive: (e: HistEvent) => boolean
  selectedId: number | null
  onSelect: (id: number) => void
  pad: number
  labels: boolean
  sea?: string
  interactive?: boolean
  /** Режим выбора места: клик по карте и перетаскивание метки вызывают onPick. */
  pick?: { lat: number; lng: number } | null
  onPick?: (lat: number, lng: number) => void
  /** Карточка выбранного события: встаёт рядом с его меткой и ездит вместе с картой. */
  callout?: React.ReactNode
  /** 3D-шар вместо плоской карты. */
  globe?: boolean
  light?: boolean
  /** Панель поверх карты: справа на половину ширины или снизу на 58% высоты. Вид сдвигается в открытую часть. */
  cover?: 'right' | 'bottom'
  /** Клик по карте мимо меток. */
  onMapClick?: (lat: number, lng: number) => void
}

// Точка за горизонтом шара: пиксель, куда её спроецировали, обратно даёт точку на видимой стороне.
// isLocationOccluded из maplibre в публичных типах нет.
const hidden = (map: maplibregl.Map, lng: number, lat: number) => {
  const q = map.unproject(map.project([lng, lat]))
  return Math.abs(q.lat - lat) > 0.5 || Math.abs(((q.lng - lng + 540) % 360) - 180) > 0.5
}

// Сколько карты закрывают панели. Отступ передаём в каждое движение камеры, а не в padding карты:
// fitBounds на шаре padding карты не учитывает. Справа - лента (.pm-feed в public.css)
// и шкала веков внизу, на телефоне - лента снизу на 58% высоты.
const covered = (map: maplibregl.Map, cover: Props['cover']) =>
  cover === 'right' ? { right: Math.min(420, map.getContainer().clientWidth * 0.42) + 36, bottom: 60 }
  : cover === 'bottom' ? { right: 0, bottom: Math.round(map.getContainer().clientHeight * 0.58) }
  : { right: 0, bottom: 0 }

// Подсветка региона через feature-state: фильтр и выражения от свойств пересчитываются в воркере и во время
// полёта камеры применяются только в конце.
const ON: ExpressionSpecification = ['case', ['boolean', ['feature-state', 'on'], false], 1, 0]

// На шаре maplibre при сдвиге по широте меняет zoom на log2(1/cos(lat)), чтобы шар на экране не менял размер.
// Размер меток и сетку кластеров считаем от zoom, приведённого к экватору: иначе они скачут при каждом сдвиге.
const viewZoom = (map: maplibregl.Map, globe: boolean) =>
  map.getZoom() + (globe ? -Math.log2(Math.cos((map.getCenter().lat * Math.PI) / 180)) : 0)

const selectedPx = (size: number) => Math.max(size, 32) * 1.1

/** Метка на карте: остриё в (0, 0), наведение увеличивает в 1.14 раза. Масштаб в CSS, чтобы он анимировался. */
function Marker({ type, state, size }: { type: EventType; state: PinState; size: number }) {
  const px = state === 'selected' ? selectedPx(size) : state === 'hover' ? size * 1.14 : size
  return (
    <g className={state === 'selected' ? 'pm-pin sel' : 'pm-pin'} style={{ '--s': px / 64 } as React.CSSProperties}>
      <g transform="translate(-32 -58)">
        <circle cx={32} cy={30} r={32 * Math.max(1, 28 / px)} fill="transparent" />
        <PinShape type={type} size={px} state={state} />
      </g>
    </g>
  )
}

// Поля под шапку, рейл и шкалу веков: в них карточка не заходит, пока метка на экране.
const EDGE = { top: 104, right: 110, bottom: 32, left: 100 }
// При lo > hi побеждает lo.
const clamp = (v: number, lo: number, hi: number) => Math.max(Math.min(v, hi), lo)

/** Выноска у метки (x, y - остриё): справа, если влезает, иначе слева; по вертикали прижата к экрану. */
function Callout({ x, y, pin, width, height, out, children }:
  { x: number; y: number; pin: number; width: number; height: number; out: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [[w, h], setSize] = useState([0, 0])
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => setSize([el.offsetWidth, el.offsetHeight])
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const gap = pin * 0.35 + 14
  const cy = y - pin / 2
  const right = x + gap + w <= width - EDGE.right || x - gap - w < EDGE.left
  // Уехавшую за край метку карточка догоняет, а не остаётся прижатой к краю.
  const top = clamp(clamp(cy - h / 2, EDGE.top, height - EDGE.bottom - h), cy - h + 28, cy - 28)
  const arrow = clamp(cy - top, 20, h - 20)
  return (
    <div ref={ref} className={`pm-callout ${right ? 'right' : 'left'}${out ? ' out' : ''}`}
      style={{ left: right ? x + gap : x - gap - w, top, '--ay': `${arrow}px` } as React.CSSProperties}>
      <i className="pm-callout-arrow" />
      {children}
    </div>
  )
}

export const MapView = forwardRef<MapHandle, Props>(function MapView(
  { events, isActive, selectedId, onSelect, pad, labels, sea: customSea, interactive = true, pick, onPick, callout, globe = false, light = !document.documentElement.matches('[data-atlas-theme=blue], [data-atlas-theme=globe]'), cover, onMapClick }, ref) {
  const sea = customSea ?? (light ? INK : globe ? '#080d22' : INK)
  const appearance = useRef({ sea, globe, light })
  appearance.current = { sea, globe, light }
  const wrap = useRef<HTMLDivElement>(null)
  const hasCallout = !!callout
  const mapRef = useRef<maplibregl.Map | undefined>(undefined)
  const pickRef = useRef<maplibregl.Marker | undefined>(undefined)
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const onMapClickRef = useRef(onMapClick)
  onMapClickRef.current = onMapClick
  const coverRef = useRef(cover)
  coverRef.current = cover
  const labelsRef = useRef(labels)
  labelsRef.current = labels
  const baseZoom = useRef(0)
  const flatZoom = useRef<number | null>(null)
  // Движение камеры, заказанное до загрузки стиля.
  const pendingCam = useRef<((map: maplibregl.Map) => void) | undefined>(undefined)
  const regionRef = useRef<string | null>(null)
  const loadedRef = useRef(false)
  const [tick, setTick] = useState(0)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const atlas = interactive && !onPickRef.current
    const mobileAtlas = atlas && wrap.current!.clientWidth <= 640
    const initialView = globe
      ? { center: [72, 56] as [number, number], zoom: mobileAtlas ? 0.7 : 1.5 }
      : mobileAtlas
      ? { center: [58, 59] as [number, number], zoom: 3.2 }
      : { bounds: atlas ? [19, 42, 177, 73] as [number, number, number, number] : RUSSIA_BOUNDS,
          fitBoundsOptions: { padding: atlas ? { top: pad, left: pad, right: pad, bottom: Math.min(140, wrap.current!.clientHeight / 5) } : pad } }
    const map = new maplibregl.Map({
      container: wrap.current!, style: style(sea, globe, light), ...initialView,
      interactive, maxZoom: 14, renderWorldCopies: true, dragRotate: false, pitchWithRotate: false,
      attributionControl: { compact: true },
    })
    map.touchZoomRotate.disableRotation()
    mapRef.current = map
    baseZoom.current = viewZoom(map, globe)
    const redraw = () => setTick(t => t + 1)
    map.on('move', redraw)
    map.on('resize', redraw)
    map.on('click', e => {
      onPickRef.current?.(e.lngLat.lat, e.lngLat.wrap().lng)
      onMapClickRef.current?.(e.lngLat.lat, e.lngLat.wrap().lng)
    })
    // Камере и регионам нужен только стиль: load ждёт ещё и все тайлы, на шаре это десятки секунд.
    map.once('style.load', () => {
      pendingCam.current?.(map)
      pendingCam.current = undefined
      loadedRef.current = true
    })
    map.once('style.load', () => loadRussia().then(fc => {
      if (mapRef.current !== map) return
      const paint = terrainPaint(appearance.current.sea, appearance.current.light)
      map.addSource('russia', { type: 'geojson', data: fc, promoteId: 'iso' })
      map.addLayer({ id: 'russia', type: 'fill', source: 'russia', paint: paint.russia }, 'water')
      map.addLayer({ id: 'regions', type: 'line', source: 'russia', paint: { ...paint.regions, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.4, 6, 1] } }, 'borders')
      map.addLayer({ id: 'region-on', type: 'fill', source: 'russia', paint: { 'fill-color': alpha(GOLD, 0.08), 'fill-opacity': ON } }, 'water')
      map.addLayer({ id: 'region-on-line', type: 'line', source: 'russia', paint: { 'line-color': GOLD, 'line-width': 1.6, 'line-opacity': ON } }, 'borders')
      if (regionRef.current) map.setFeatureState({ source: 'russia', id: regionRef.current }, { on: true })
    }).catch(() => undefined))
    redraw()
    return () => { map.remove(); mapRef.current = undefined; pickRef.current = undefined; loadedRef.current = false }
    // Карта создаётся один раз, проекция и цвета обновляются отдельно.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current!
    const apply = () => {
      const projection = globe ? 'globe' : 'mercator'
      if ((map.getProjection()?.type ?? 'mercator') !== projection) {
        const zoom = map.getZoom()
        const overview = wrap.current!.clientWidth <= 640 ? 0.7 : 1.5
        map.setProjection({ type: projection })
        if (globe && zoom < 4 && selectedId === null && !cover) {
          flatZoom.current = zoom
          map.setZoom(overview)
        } else if (!globe) {
          if (flatZoom.current !== null && Math.abs(zoom - overview) < 0.1) map.setZoom(flatZoom.current)
          flatZoom.current = null
        }
        map.setSky(globe ? SKY : { 'atmosphere-blend': 0 })
        baseZoom.current = viewZoom(map, globe)
      }
      for (const [layer, properties] of Object.entries(terrainPaint(sea, light))) {
        if (!map.getLayer(layer)) continue
        for (const [property, value] of Object.entries(properties)) map.setPaintProperty(layer, property as Parameters<maplibregl.Map['setPaintProperty']>[1], value)
      }
      setTick(t => t + 1)
    }
    if (loadedRef.current) apply()
    else map.once('style.load', apply)
    return () => { map.off('style.load', apply) }
  }, [globe, light, sea])

  useEffect(() => {
    const map = mapRef.current!
    const apply = () => LABEL_LAYERS.forEach(id => map.setLayoutProperty(id, 'visibility', labelsRef.current ? 'visible' : 'none'))
    // isStyleLoaded() ложно, пока грузятся тайлы, поэтому проверяем сами слои.
    if (map.getLayer(LABEL_LAYERS[0])) apply()
    else map.once('styledata', apply)
  }, [labels])

  useEffect(() => {
    const map = mapRef.current!
    map.getCanvas().style.cursor = onPick ? 'crosshair' : ''
    if (!pick) { pickRef.current?.remove(); pickRef.current = undefined; return }
    if (!pickRef.current) {
      const el = document.createElement('div')
      el.innerHTML = PICK_PIN
      el.className = 'pm-pick'
      el.setAttribute('aria-label', 'Место события, можно перетащить')
      const m = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 4], draggable: true })
      m.on('dragend', () => { const p = m.getLngLat(); onPickRef.current?.(p.lat, p.wrap().lng) })
      pickRef.current = m.setLngLat([pick.lng, pick.lat]).addTo(map)
    } else pickRef.current.setLngLat([pick.lng, pick.lat])
  }, [pick, onPick])

  // До загрузки стиля движение камеры теряется: в dev StrictMode пересоздаёт карту сразу после первого монтирования.
  const camera = (run: (map: maplibregl.Map) => void) => {
    const map = mapRef.current
    if (map && loadedRef.current) run(map)
    else pendingCam.current = run
  }
  useImperativeHandle(ref, () => ({
    zoomBy: k => { const map = mapRef.current; if (map) map.zoomTo(map.getZoom() + Math.log2(k)) },
    flyTo: (lat, lng, zoom = 10) => camera(m => m.flyTo({ center: [lng, lat], zoom, duration: 800 })),
    focusRegion: (iso, bbox, close) => {
      const map = mapRef.current
      if (map?.getSource('russia')) {
        if (regionRef.current) map.setFeatureState({ source: 'russia', id: regionRef.current }, { on: false })
        if (iso) map.setFeatureState({ source: 'russia', id: iso }, { on: true })
      }
      regionRef.current = iso
      // На телефоне шар над лентой без рейла и шкалы веков: поля EDGE съели бы его целиком.
      if (bbox) camera(m => {
        const { right, bottom } = covered(m, coverRef.current)
        const pad = m.getContainer().clientWidth < 500 ? { top: 24, right: 24, bottom: 24, left: 24 } : { ...EDGE, top: EDGE.top + 50 }
        m.fitBounds(bbox, { padding: { ...pad, right: (right ? 24 : pad.right) + right, bottom: pad.bottom + bottom }, maxZoom: close ? 8 : 4.5, duration: 1200 })
      })
    },
  }), [])

  // Ушедшую карточку (закрыли или выбрали другую) держим, пока играет анимация ухода
  // (LEAVE_MS); новая в это время уже выезжает у своей метки. Список считаем в рендере, как
  // useLeaving: в эффекте он обновлялся бы после коммита, и на кадре смены ключа уходящая
  // карточка получила бы тот же key, что и живая, а сама размонтировалась бы и начала анимацию
  // заново.
  type Shown = { key: number | null; node: React.ReactNode }
  const liveKey = callout ? selectedId : undefined
  const live = useRef<Shown | undefined>(undefined)
  const [leaving, setLeaving] = useState<(Shown & { at: number })[]>([])
  const shownKey = useRef(liveKey)
  if (shownKey.current !== liveKey) {
    const gone = live.current
    shownKey.current = liveKey
    setLeaving(l => {
      // Карточку того же события, если её выбрали снова, забираем из уходящих: иначе два одинаковых key.
      const rest = l.filter(x => x.key !== liveKey)
      return gone ? [...rest, { ...gone, at: performance.now() }] : rest.length === l.length ? l : rest
    })
  }
  live.current = liveKey === undefined ? undefined : { key: liveKey, node: callout }
  // Каждой уходящей карточке свой таймер на остаток LEAVE_MS; при изменении списка их заводим
  // заново, поэтому новая карточка не продлевает жизнь предыдущей.
  useEffect(() => {
    const timers = leaving.map(c =>
      setTimeout(() => setLeaving(l => l.filter(x => x !== c)), Math.max(0, LEAVE_MS - (performance.now() - c.at))))
    return () => timers.forEach(clearTimeout)
  }, [leaving])
  const cards = [
    ...leaving.map(c => ({ ...c, out: true })),
    ...(liveKey === undefined ? [] : [{ key: liveKey, node: callout, out: false }]),
  ]
  const anchorIds = cards.map(c => c.key).join()

  // Выбранное за краем экрана (из поиска, ленты, ссылки) подвозим в центр, иначе карточку не видно.
  useEffect(() => {
    const map = mapRef.current!
    const e = events.find(ev => ev.id === selectedId)
    if (!e || !hasCallout) return
    const lng = e.longitude + 360 * Math.round((map.getCenter().lng - e.longitude) / 360)
    const { x, y } = map.project([lng, e.latitude])
    const { width, height } = map.getContainer().getBoundingClientRect()
    const { right, bottom } = covered(map, cover)
    if ((globe && hidden(map, lng, e.latitude)) || x < EDGE.left || y < EDGE.top || x > width - right - EDGE.right || y > height - bottom - EDGE.bottom)
      map.easeTo({ center: [lng, e.latitude], offset: [-right / 2, -bottom / 2], duration: 600 })
  }, [selectedId, events, hasCallout, globe, cover])

  // Точки в экранных координатах; кластеризуем только активные, по сетке CELL.
  // Сетку считаем в мировых пикселях, а не в экранных: от экранных состав кластеров и цифры
  // менялись при каждом сдвиге карты. Группируем все метки, за край экрана отсекаем уже готовые.
  // ponytail: сеточная кластеризация O(n), на десятках тысяч меток понадобится supercluster.
  const view = useMemo(() => {
    type P = { e: HistEvent; x: number; y: number; lng: number }
    const map = mapRef.current
    const pts: (P & { active: boolean })[] = [], clusters: { x: number; y: number; members: P[] }[] = []
    const anchors = new Map<number, { x: number; y: number }>()
    if (!map) return { pins: pts, clusters, anchors, k: 1, width: 0, height: 0, free: [0, 0] }
    const wanted = new Set(anchorIds.split(',').map(Number))
    const { width, height } = map.getContainer().getBoundingClientRect()
    const center = map.getCenter().lng
    const zoom = viewZoom(map, globe)
    const world = 512 * 2 ** zoom
    const onScreen = (x: number, y: number) => x >= -CELL && y >= -CELL && x <= width + CELL && y <= height + CELL
    const cells = new Map<string, P[]>()
    for (const e of events) {
      // Берём копию мира, ближайшую к центру, иначе метки у 180-го меридиана уезжают за экран.
      const lng = e.longitude + 360 * Math.round((center - e.longitude) / 360)
      // На обратной стороне шара project всё равно даёт точку внутри диска: такие метки не рисуем.
      if (globe && hidden(map, lng, e.latitude)) continue
      const { x, y } = map.project([lng, e.latitude])
      if (wanted.has(e.id)) anchors.set(e.id, { x, y })
      const pt = { e, x, y, lng, active: isActive(e) }
      pts.push(pt)
      if (!pt.active) continue
      const w = maplibregl.MercatorCoordinate.fromLngLat([lng, e.latitude])
      const key = e.id === selectedId ? 'sel'
        : `${Math.floor((w.x * world) / CELL)}:${Math.floor((w.y * world) / CELL)}`
      cells.set(key, [...(cells.get(key) ?? []), pt])
    }
    const grouped = new Set<number>()
    for (const m of cells.values()) {
      if (m.length === 1) continue
      m.forEach(p => grouped.add(p.e.id))
      const x = m.reduce((s, p) => s + p.x, 0) / m.length, y = m.reduce((s, p) => s + p.y, 0) / m.length
      if (onScreen(x, y)) clusters.push({ x, y, members: m })
    }
    // Активные и неактивные одним списком в порядке events: при смене фильтра метка остаётся тем же
    // DOM-узлом и перекрашивается плавно, а не пересоздаётся.
    const pins = pts.filter(p => !grouped.has(p.e.id) && onScreen(p.x, p.y))
    // Выбранную метку рисуем последней: в SVG порядок отрисовки задаёт порядок в документе,
    // иначе соседняя отфильтрованная метка перекрывает её вместе с кольцом.
    const sel = pins.findIndex(p => p.e.id === selectedId)
    if (sel >= 0) pins.push(...pins.splice(sel, 1))
    // Карточка держится в части, не закрытой панелью.
    const { right, bottom } = covered(map, coverRef.current)
    return { pins, clusters, anchors, k: 2 ** (zoom - baseZoom.current), width, height, free: [width - right, height - bottom] }
    // tick - перерисовка при движении карты.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, isActive, tick, selectedId, anchorIds, globe, cover])

  // Долготы уже подогнаны к видимой копии мира, иначе группа через 180-й меридиан растянется на весь мир.
  const zoomToCluster = (members: { e: HistEvent; lng: number }[]) => {
    const b = new maplibregl.LngLatBounds()
    members.forEach(({ e, lng }) => b.extend([lng, e.latitude]))
    mapRef.current?.fitBounds(b, { padding: 80, maxZoom: 12, duration: 600 })
  }

  const button = (run: () => void) => ({
    className: 'pm-hit', role: 'button', tabIndex: 0, onClick: run,
    onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); run() } },
  })
  const hovered = view.pins.find(p => p.active && p.e.id === hover && p.e.id !== selectedId)
  const pin = pinSize(view.k)

  return (
    <div className="pm-map" style={{ background: sea }}>
      <div ref={wrap} className="pm-map-canvas" />
      <svg className="pm-map-overlay">
        {light && mapRef.current && view.k < 2 && [
          { name: 'Урал', lng: 64, lat: 63 }, { name: 'Сибирь', lng: 97, lat: 62 },
          { name: 'Дальний Восток', lng: 141, lat: 64 },
        ].map(place => {
          const point = mapRef.current!.project([place.lng, place.lat])
          return <text key={place.name} className="atlas-region" x={point.x} y={point.y} textAnchor="middle">{place.name}</text>
        })}
        {view.clusters.map(c => (
          <g key={`c${c.members[0].e.id}`} transform={`translate(${c.x},${c.y})`} {...button(() => zoomToCluster(c.members))}
            className="pm-hit pm-appear" aria-label={`${c.members.length} событий, приблизить`}>
            <circle className="pm-cluster" r={16.5} fill={light ? "#263b33" : "#101832"} stroke={light ? GOLD : "#C7AE7F"} strokeWidth={1.6} />
            <text textAnchor="middle" dy={4.5} className="pm-cluster-n">{c.members.length}</text>
          </g>
        ))}
        {view.pins.map(p => p.active ? (
          <g key={p.e.id} transform={`translate(${p.x},${p.y})`} {...button(() => onSelect(p.e.id))} aria-label={p.e.title}
            className="pm-hit pm-appear"
            onMouseEnter={() => setHover(p.e.id)} onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(p.e.id)} onBlur={() => setHover(null)}>
            {!light ? <Marker type={p.e.eventType} size={pin} state={p.e.id === selectedId ? 'selected' : p.e.id === hover ? 'hover' : 'normal'} /> :
            <g className="atlas-date-pin" data-selected={p.e.id === selectedId}>
              <path className="atlas-date-frame" d="M-23 -34H23Q28 -34 28 -29V-13Q28 -8 23 -8H4L0 -2L-4 -8H-23Q-28 -8 -28 -13V-29Q-28 -34 -23 -34Z" />
              <circle cx="-16" cy="-21" r="8" fill={TYPE_COLOR[p.e.eventType]} />
              <g transform="translate(-32,-33) scale(.5)" stroke="#173528" strokeWidth="2.8" fill="none" strokeLinecap="round">
                {GLYPH[p.e.eventType].map(d => <path key={d} d={d} />)}
              </g>
              <text x="7" y="-17" textAnchor="middle">{yearOf(p.e)}</text>
            </g>}
          </g>
        ) : (
          <g key={p.e.id} transform={`translate(${p.x},${p.y})`} className="pm-appear">
            <Marker type={p.e.eventType} state="inactive" size={pin} />
          </g>
        ))}
      </svg>
      <Presence>{hovered && (
        <div className="pm-popup" style={{ left: Math.max(116, Math.min(view.width - 116, hovered.x)), top: hovered.y - 42 }}>
          {hovered.e.previewImageUrl && <img className="atlas-tooltip-photo" src={hovered.e.previewImageUrl} alt="" onError={e => { e.currentTarget.hidden = true }} key={hovered.e.previewImageUrl} />}
          <div className="pm-popup-title">{hovered.e.title}</div>
          <div className="pm-popup-meta">{yearOf(hovered.e)} · {TYPE_LABEL[hovered.e.eventType]}</div>
        </div>
      )}</Presence>
      {cards.map(c => {
        const at = c.key === null ? undefined : view.anchors.get(c.key)
        return at
          ? <Callout key={c.key} x={at.x} y={at.y} pin={selectedPx(pin)} width={view.free[0]} height={view.free[1]} out={c.out}>{c.node}</Callout>
          // Событие не в списке (ссылка на снятое, ещё грузится): метки нет, карточка в углу.
          : <div key={c.key} className={`pm-callout fixed${c.out ? ' out' : ''}`}>{c.node}</div>
      })}
    </div>
  )
})
