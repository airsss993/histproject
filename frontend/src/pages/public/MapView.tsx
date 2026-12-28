import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { TYPE_LABEL, yearOf, type HistEvent } from './api.ts'
import { LEAVE_MS, Presence } from './presence.tsx'
import { loadRussia, type BBox } from './regions.ts'
import { useTheme } from '../../shared/ui/theme.ts'

// maplibre-gl 6 не находит свой воркер внутри бандла Vite: URL отдаём явно.
maplibregl.setWorkerUrl(workerUrl)

// Сторона ячейки, внутри которой метки собираются в группу. Точка 9 px, поэтому сетка мелкая.
const CELL = 34

// Подложка OpenFreeMap (схема OpenMapTiles). Россия и регионы - из russia-regions.geojson (OSM).
const OMF = 'https://tiles.openfreemap.org'
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:ru'], ['get', 'name']]
const LABEL_LAYERS = ['country-label', 'city-label', 'village-label']
const SKY: NonNullable<StyleSpecification['sky']> = {
  'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.6, 5, 0.3, 7, 0],
}
// Цвета карты двух тем, по id слоя. Те же значения уходят и в новый стиль, и в setPaintProperty при смене темы.
const terrainPaint = (sea: string, light: boolean) => {
  const label = (color: string) => ({ 'text-color': color, 'text-halo-color': light ? '#f4f6fc' : '#080c28', 'text-halo-width': 1.2 })
  return {
    land: { 'background-color': light ? '#dbe1ee' : '#0d1336' },
    water: { 'fill-color': sea },
    coast: { 'line-color': light ? '#6f82b5' : '#33428a' },
    roads: { 'line-color': light ? '#c3cbe0' : '#2a3670' },
    borders: { 'line-color': light ? '#a9b4d0' : '#2c3970' },
    'country-label': label(light ? '#5b6793' : '#6c79b4'),
    'city-label': label(light ? '#38446f' : '#a7b0d6'),
    'village-label': label(light ? '#4d5884' : '#8f9ac8'),
    russia: { 'fill-color': light ? '#fbfaf7' : '#182150' },
    'russia-inner': { 'line-color': light ? '#e8cf9d' : '#4a5a9c', 'line-opacity': light ? 0.5 : 0.42 },
    'russia-glow': { 'line-color': light ? '#c99a4a' : '#c7ae7f', 'line-opacity': light ? 0.4 : 0.5 },
    'russia-line': { 'line-color': light ? '#96692a' : '#dcc596' },
    regions: { 'line-color': light ? '#97a3c6' : '#3a4884', 'line-opacity': light ? 0.5 : 0.62 },
    'region-on': { 'fill-color': light ? 'rgba(150,105,42,.12)' : 'rgba(220,197,150,.12)' },
    'region-on-line': { 'line-color': light ? '#96692a' : '#dcc596' },
  }
}
const style = (sea: string, globe: boolean, light: boolean): StyleSpecification => {
  const paint = terrainPaint(sea, light)
  return {
    version: 8,
    ...(globe && { projection: { type: 'globe' }, sky: SKY }),
    glyphs: `${OMF}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      omf: {
        type: 'vector', url: `${OMF}/planet`,
        attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    layers: [
      { id: 'land', type: 'background', paint: paint.land },
      { id: 'water', type: 'fill', source: 'omf', 'source-layer': 'water', paint: paint.water },
      { id: 'coast', type: 'line', source: 'omf', 'source-layer': 'water', paint: { ...paint.coast, 'line-width': 0.8, 'line-opacity': 0.55 } },
      { id: 'roads', type: 'line', source: 'omf', 'source-layer': 'transportation', minzoom: 6,
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
        paint: { ...paint.roads, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 12, 2] } },
      { id: 'borders', type: 'line', source: 'omf', 'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['==', ['get', 'maritime'], 0], ['==', ['get', 'disputed'], 0]],
        paint: { ...paint.borders, 'line-width': 0.8 } },
      { id: 'country-label', type: 'symbol', source: 'omf', 'source-layer': 'place', filter: ['==', ['get', 'class'], 'country'],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-transform': 'uppercase', 'text-letter-spacing': 0.14 },
        paint: { ...paint['country-label'] } },
      { id: 'city-label', type: 'symbol', source: 'omf', 'source-layer': 'place', minzoom: 4,
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 10, 14] },
        paint: { ...paint['city-label'] } },
      { id: 'village-label', type: 'symbol', source: 'omf', 'source-layer': 'place', minzoom: 9,
        filter: ['in', ['get', 'class'], ['literal', ['village', 'hamlet']]],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
        paint: { ...paint['village-label'] } },
    ],
  }
}

const RUSSIA_BOUNDS: [number, number, number, number] = [19, 41, 191, 82]
const PICK_PIN = `<svg width="40" height="40" viewBox="0 0 64 64" stroke-width="3" style="display:block;stroke:var(--map-ring);fill:var(--map-dot)">`
  + `<path d="M32 58C32 58 13 37 13 25A19 19 0 0 1 51 25C51 37 32 58 32 58Z"/><circle cx="32" cy="25" r="6.5" style="fill:var(--card);stroke:none"/></svg>`

export interface MapHandle {
  zoomBy(k: number): void
  flyTo(lat: number, lng: number, zoom?: number): void
  /** Подсветить регион по iso и показать bbox; iso null - снять подсветку, bbox не задан - камеру не трогать. */
  focusRegion(iso: string | null, bbox?: BBox, close?: boolean): void
}

export interface Inset { top: number; right: number; bottom: number; left: number }
const NO_INSET: Inset = { top: 24, right: 24, bottom: 24, left: 24 }

interface Props {
  events: HistEvent[]
  isActive: (e: HistEvent) => boolean
  selectedId: number | null
  onSelect: (id: number) => void
  pad: number
  labels: boolean
  interactive?: boolean
  /** Режим выбора места: клик по карте и перетаскивание метки вызывают onPick. */
  pick?: { lat: number; lng: number } | null
  onPick?: (lat: number, lng: number) => void
  /** Карточка выбранного события: встаёт рядом с его меткой и ездит вместе с картой. */
  callout?: React.ReactNode
  /** 3D-шар вместо плоской карты. */
  globe?: boolean
  /** Сколько пикселей с каждого края закрывают панели: выбранное событие и регион показываем в свободной части. */
  inset?: Inset
  /** Клик по карте мимо меток. */
  onMapClick?: (lat: number, lng: number) => void
}

// Точка за горизонтом шара: пиксель, куда её спроецировали, обратно даёт точку на видимой стороне.
// isLocationOccluded из maplibre в публичных типах нет.
const hidden = (map: maplibregl.Map, lng: number, lat: number) => {
  const q = map.unproject(map.project([lng, lat]))
  return Math.abs(q.lat - lat) > 0.5 || Math.abs(((q.lng - lng + 540) % 360) - 180) > 0.5
}

// Подсветка региона через feature-state: фильтр и выражения от свойств пересчитываются в воркере и во время
// полёта камеры применяются только в конце.
const ON: ExpressionSpecification = ['case', ['boolean', ['feature-state', 'on'], false], 1, 0]

// На шаре maplibre при сдвиге по широте меняет zoom на log2(1/cos(lat)), чтобы шар на экране не менял размер.
// Размер меток и сетку кластеров считаем от zoom, приведённого к экватору: иначе они скачут при каждом сдвиге.
const viewZoom = (map: maplibregl.Map, globe: boolean) =>
  map.getZoom() + (globe ? -Math.log2(Math.cos((map.getCenter().lat * Math.PI) / 180)) : 0)

// При lo > hi побеждает lo.
const clamp = (v: number, lo: number, hi: number) => Math.max(Math.min(v, hi), lo)

/** Карточка у точки (x, y): справа, если влезает, иначе слева; по вертикали прижата к свободной части карты. */
function Callout({ x, y, width, height, inset, out, children }:
  { x: number; y: number; width: number; height: number; inset: Inset; out: boolean; children: React.ReactNode }) {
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
  const gap = 28
  const right = x + gap + w <= width - inset.right || x - gap - w < inset.left
  // Уехавшую за край метку карточка догоняет, а не остаётся прижатой к краю.
  const top = clamp(clamp(y - h / 2, inset.top, height - inset.bottom - h), y - h + 28, y - 28)
  return (
    <div ref={ref} className={`pm-callout ${right ? 'right' : 'left'}${out ? ' out' : ''}`}
      style={{ left: right ? x + gap : x - gap - w, top }}>
      {children}
    </div>
  )
}

/**
 * Где писать годы у точек: справа, иначе слева, а если место занято - точка без года (он есть в подсказке).
 * ponytail: перебор всех пар на каждый кадр движения, на сотнях точек в кадре понадобится сетка.
 */
function yearSides(pins: { e: HistEvent; x: number; y: number; active: boolean }[], clusters: { x: number; y: number }[], selectedId: number | null) {
  type Box = [number, number, number, number]
  const dot = (x: number, y: number, r: number): Box => [x - r, y - r, x + r, y + r]
  const taken: { id?: number; box: Box }[] = [
    ...pins.map(p => ({ id: p.e.id, box: dot(p.x, p.y, 7) })), ...clusters.map(c => ({ box: dot(c.x, c.y, 18) })),
  ]
  const sides = new Map<number, 'left' | 'right'>()
  const order = [...pins].filter(p => p.active).sort((a, b) => Number(b.e.id === selectedId) - Number(a.e.id === selectedId))
  for (const p of order) {
    const sel = p.e.id === selectedId
    const gap = sel ? 24 : 12, w = sel ? 48 : 36, h = sel ? 12 : 9
    for (const side of sel ? ['left', 'right'] as const : ['right', 'left'] as const) {
      const box: Box = side === 'right' ? [p.x + gap, p.y - h, p.x + gap + w, p.y + h] : [p.x - gap - w, p.y - h, p.x - gap, p.y + h]
      if (!sel && taken.some(t => t.id !== p.e.id && t.box[0] < box[2] && t.box[2] > box[0] && t.box[1] < box[3] && t.box[3] > box[1])) continue
      sides.set(p.e.id, side)
      taken.push({ box })
      break
    }
  }
  return sides
}

export const MapView = forwardRef<MapHandle, Props>(function MapView(
  { events, isActive, selectedId, onSelect, pad, labels, interactive = true, pick, onPick, callout, globe = false, inset = NO_INSET, onMapClick }, ref) {
  const light = useTheme() === 'light'
  const sea = light ? '#a9b9dc' : '#02031a'
  const appearance = useRef({ sea, globe, light })
  appearance.current = { sea, globe, light }
  const wrap = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | undefined>(undefined)
  const pickRef = useRef<maplibregl.Marker | undefined>(undefined)
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const onMapClickRef = useRef(onMapClick)
  onMapClickRef.current = onMapClick
  const insetRef = useRef(inset)
  insetRef.current = inset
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
      ? { center: [40, 44] as [number, number], zoom: 2.6 }
      : atlas
      // Европейская часть крупно: там почти все события. На широком экране тот же охват.
      ? { center: [29, 52] as [number, number], zoom: 3.5 + Math.log2(Math.max(1000, wrap.current!.clientWidth) / 1440) }
      : { bounds: RUSSIA_BOUNDS, fitBoundsOptions: { padding: pad } }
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
      map.addSource('russia-outline', { type: 'geojson', data: '/russia-outline.geojson' })
      const width = (low: number, high: number): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], 2, low, 6, high]
      const round = { 'line-join': 'round', 'line-cap': 'round' } as const
      map.addLayer({ id: 'russia', type: 'fill', source: 'russia', paint: paint.russia }, 'water')
      map.addLayer({ id: 'russia-inner', type: 'line', source: 'russia-outline', layout: round, paint: { ...paint['russia-inner'], 'line-width': width(20, 60), 'line-blur': width(20, 60) } }, 'water')
      map.addLayer({ id: 'region-on', type: 'fill', source: 'russia', paint: { ...paint['region-on'], 'fill-opacity': ON } }, 'water')
      map.addLayer({ id: 'regions', type: 'line', source: 'russia', paint: { ...paint.regions, 'line-width': width(0.4, 1) } }, 'borders')
      map.addLayer({ id: 'russia-glow', type: 'line', source: 'russia-outline', layout: round, paint: { ...paint['russia-glow'], 'line-width': width(7, 14), 'line-blur': width(7, 14) } }, 'country-label')
      map.addLayer({ id: 'russia-line', type: 'line', source: 'russia-outline', layout: round, paint: { ...paint['russia-line'], 'line-width': width(0.9, 1.8) } }, 'country-label')
      map.addLayer({ id: 'region-on-line', type: 'line', source: 'russia', paint: { ...paint['region-on-line'], 'line-width': 1.6, 'line-opacity': ON } }, 'country-label')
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
        if (globe && zoom < 4 && selectedId === null) {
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
      if (bbox) camera(m => m.fitBounds(bbox, { padding: insetRef.current, maxZoom: close ? 8 : 4.5, duration: 1200 }))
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

  // Маршрут от прошлого события к выбранному: дуга прорисовывается и гаснет. На паузе между ними id пропадает из адреса - прошлый помним.
  const [route, setRoute] = useState<{ from: number; to: number } | null>(null)
  const lastSelected = useRef(selectedId)
  useEffect(() => {
    const from = lastSelected.current
    if (selectedId === null || from === selectedId) return
    lastSelected.current = selectedId
    setRoute(from !== null && interactive ? { from, to: selectedId } : null)
  }, [selectedId, interactive])

  // Выбранное под панелью или за краем экрана подвозим в середину свободной части карты.
  useEffect(() => {
    const map = mapRef.current!
    const e = events.find(ev => ev.id === selectedId)
    if (!e || !interactive) return
    const lng = e.longitude + 360 * Math.round((map.getCenter().lng - e.longitude) / 360)
    const { x, y } = map.project([lng, e.latitude])
    const { width, height } = map.getContainer().getBoundingClientRect()
    const { top, right, bottom, left } = insetRef.current
    if ((globe && hidden(map, lng, e.latitude)) || x < left || y < top || x > width - right || y > height - bottom)
      camera(m => m.easeTo({ center: [lng, e.latitude], offset: [(left - right) / 2, (top - bottom) / 2], duration: 700 }))
  }, [selectedId, events, interactive, globe, inset.left, inset.bottom])

  // Точки в экранных координатах; кластеризуем только активные, по сетке CELL.
  // Сетку считаем в мировых пикселях, а не в экранных: от экранных состав кластеров и цифры
  // менялись при каждом сдвиге карты. Группируем все метки, за край экрана отсекаем уже готовые.
  // ponytail: сеточная кластеризация O(n), на десятках тысяч меток понадобится supercluster.
  const view = useMemo(() => {
    type P = { e: HistEvent; x: number; y: number; lng: number }
    const map = mapRef.current
    const pts: (P & { active: boolean })[] = [], clusters: { x: number; y: number; members: P[] }[] = []
    const anchors = new Map<number, { x: number; y: number }>()
    if (!map) return { pins: pts, clusters, anchors, width: 0, height: 0, sides: new Map<number, 'left' | 'right'>(), arc: '' }
    const wanted = new Set(anchorIds.split(',').map(Number))
    const { width, height } = map.getContainer().getBoundingClientRect()
    const center = map.getCenter().lng
    const zoom = viewZoom(map, globe)
    const world = 512 * 2 ** zoom
    const onScreen = (x: number, y: number) => x >= -CELL && y >= -CELL && x <= width + CELL && y <= height + CELL
    const cells = new Map<string, P[]>()
    const ends: ({ x: number; y: number } | undefined)[] = []
    for (const e of events) {
      // Берём копию мира, ближайшую к центру, иначе метки у 180-го меридиана уезжают за экран.
      const lng = e.longitude + 360 * Math.round((center - e.longitude) / 360)
      // На обратной стороне шара project всё равно даёт точку внутри диска: такие метки не рисуем.
      if (globe && hidden(map, lng, e.latitude)) continue
      const { x, y } = map.project([lng, e.latitude])
      if (wanted.has(e.id)) anchors.set(e.id, { x, y })
      if (e.id === route?.from) ends[0] = { x, y }
      if (e.id === route?.to) ends[1] = { x, y }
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
    const [a, b] = ends
    // Дуга выгнута вверх, как линия перелёта.
    const arc = a && b ? `M${a.x},${a.y} Q${(a.x + b.x) / 2},${(a.y + b.y) / 2 - Math.hypot(b.x - a.x, b.y - a.y) * 0.28} ${b.x},${b.y}` : ''
    return { pins, clusters, anchors, width, height, sides: yearSides(pins, clusters, selectedId), arc }
    // tick - перерисовка при движении карты.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, isActive, tick, selectedId, anchorIds, globe, route])

  // Долготы уже подогнаны к видимой копии мира, иначе группа через 180-й меридиан растянется на весь мир.
  const zoomToCluster = (members: { e: HistEvent; lng: number }[]) => {
    const b = new maplibregl.LngLatBounds()
    members.forEach(({ e, lng }) => b.extend([lng, e.latitude]))
    mapRef.current?.fitBounds(b, { padding: interactive ? insetRef.current : 80, maxZoom: 12, duration: 600 })
  }

  const button = (run: () => void) => ({
    className: 'pm-hit', role: 'button', tabIndex: 0, onClick: run,
    onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); run() } },
  })
  const hovered = view.pins.find(p => p.active && p.e.id === hover && p.e.id !== selectedId)

  return (
    <div className="pm-map" style={{ background: sea }}>
      <div ref={wrap} className="pm-map-canvas" />
      <svg className="pm-map-overlay">
        <defs><radialGradient id="pm-dot-glow">
          <stop offset="0.2" stopColor="#c7ae7f" stopOpacity="0.55" /><stop offset="1" stopColor="#c7ae7f" stopOpacity="0" />
        </radialGradient></defs>
        {route && view.arc && <path key={`${route.from}-${route.to}`} className="pm-route" d={view.arc} pathLength={1} onAnimationEnd={() => setRoute(null)} />}
        {view.clusters.map(c => (
          <g key={`c${c.members[0].e.id}`} transform={`translate(${c.x},${c.y})`} {...button(() => zoomToCluster(c.members))}
            className="pm-hit pm-appear" aria-label={`${c.members.length} событий, приблизить`}>
            <circle className="pm-cluster" r={15} />
            <text textAnchor="middle" dy={5.5} className="pm-cluster-n">{c.members.length}</text>
          </g>
        ))}
        {view.pins.map(p => {
          if (!p.active) return <circle key={p.e.id} className="pm-dot off pm-appear" cx={p.x} cy={p.y} r={3.5} />
          const sel = p.e.id === selectedId
          const side = view.sides.get(p.e.id)
          const gap = sel ? 25 : 13
          return (
            <g key={p.e.id} transform={`translate(${p.x},${p.y})`} {...button(() => onSelect(p.e.id))} aria-label={`${yearOf(p.e)}, ${p.e.title}`}
              className="pm-hit pm-appear"
              onMouseEnter={() => setHover(p.e.id)} onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(p.e.id)} onBlur={() => setHover(null)}>
              {/* Нажимать удобно пальцем: зона больше самой точки. */}
              <circle r={18} fill="transparent" />
              {sel && <circle className="pm-dot-glow" r={36} />}
              {sel && <circle className="pm-dot-ring" r={15} />}
              <circle className={`pm-dot${sel ? ' sel' : ''}`} r={4.5} />
              {side && <text className={`pm-dot-year${sel ? ' sel' : ''}`} x={side === 'right' ? gap : -gap} dy="0.35em" textAnchor={side === 'right' ? 'start' : 'end'}>{yearOf(p.e)}</text>}
            </g>
          )
        })}
      </svg>
      <Presence>{hovered && (
        <div className="pm-popup" style={{ left: Math.max(130, Math.min(view.width - 130, hovered.x)), top: hovered.y - 18 }}>
          {hovered.e.previewImageUrl && <img className="pm-popup-photo" src={hovered.e.previewImageUrl} alt="" onError={e => { e.currentTarget.hidden = true }} key={hovered.e.previewImageUrl} />}
          <div className="pm-popup-title">{hovered.e.title}</div>
          <div className="pm-popup-meta">{yearOf(hovered.e)}, {TYPE_LABEL[hovered.e.eventType].toLowerCase()}</div>
        </div>
      )}</Presence>
      {cards.map(c => {
        const at = c.key === null ? undefined : view.anchors.get(c.key)
        return at
          ? <Callout key={c.key} x={at.x} y={at.y} width={view.width} height={view.height} inset={inset} out={c.out}>{c.node}</Callout>
          // Событие не в списке (ссылка на снятое, ещё грузится): метки нет, карточка в углу.
          : <div key={c.key} className={`pm-callout fixed${c.out ? ' out' : ''}`}>{c.node}</div>
      })}
    </div>
  )
})
