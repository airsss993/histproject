// Внешняя граница страны для карты: public/russia-regions.geojson -> public/russia-outline.geojson.
// Запускать после замены файла регионов: node scripts/russia-outline.ts
import { readFileSync, writeFileSync } from 'node:fs'
import type { FeatureCollection, Position } from 'geojson'

const file = (name: string) => new URL(`../public/${name}`, import.meta.url)
const fc = JSON.parse(readFileSync(file('russia-regions.geojson'), 'utf8')) as FeatureCollection
const polygons = fc.features.flatMap(({ geometry: g }) => g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [])
  .map(rings => rings.map(r => r.map(([x, y]) => [x < 0 ? x + 360 : x, y])))
const rings = polygons.flat()

const boxes = polygons.map(p => ({
  p, w: Math.min(...p[0].map(c => c[0])), e: Math.max(...p[0].map(c => c[0])), s: Math.min(...p[0].map(c => c[1])), n: Math.max(...p[0].map(c => c[1])),
}))
const inRing = (r: Position[], x: number, y: number) => {
  let hit = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, ay] = r[i], [bx, by] = r[j]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit
  }
  return hit
}
const inside = (x: number, y: number) => boxes.some(b =>
  x >= b.w && x <= b.e && y >= b.s && y <= b.n && inRing(b.p[0], x, y) && !b.p.slice(1).some(h => inRing(h, x, y)))

const key = (a: Position, b: Position) => { const [x, y] = [a.join(), b.join()]; return x < y ? `${x}|${y}` : `${y}|${x}` }
const seen = new Map<string, number>()
for (const r of rings) for (let i = 1; i < r.length; i++) { const k = key(r[i - 1], r[i]); seen.set(k, (seen.get(k) ?? 0) + 1) }

// Соседи нарисованы с разной детализацией, на стыках остаются щели. Щель узкая: по обе стороны от неё снова Россия.
const GAP = [0.02, 0.05, 0.1]
const isSeam = (a: Position, b: Position) => {
  const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = Math.cos((my * Math.PI) / 180)
  const [dx, dy] = [(b[0] - a[0]) * k, b[1] - a[1]], len = Math.hypot(dx, dy) || 1
  const side = (s: number) => GAP.some(d => inside(mx + (s * -dy / len) * d / k, my + (s * dx / len) * d))
  return side(1) && side(-1)
}

const lines: Position[][] = []
for (const r of rings) {
  let line: Position[] | undefined
  for (let i = 1; i < r.length; i++) {
    if (seen.get(key(r[i - 1], r[i])) !== 1 || isSeam(r[i - 1], r[i])) { line = undefined; continue }
    if (!line) lines.push(line = [r[i - 1]])
    line.push(r[i])
  }
}
// Регионы хранят границу кусками. Куски, чьи концы рядом, сшиваем, иначе на стыках видны разрывы.
const JOIN = 0.12
const dist = (a: Position, b: Position) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1])
const pool = lines.filter(l => l.length > 2)
const joined: Position[][] = []
while (pool.length) {
  let line = pool.pop()!
  for (;;) {
    let best = JOIN, at = -1, turn = 0
    if (dist(line[0], line[line.length - 1]) > JOIN) pool.forEach((l, i) => {
      const [s, e, a, b] = [line[0], line[line.length - 1], l[0], l[l.length - 1]]
      ;[dist(e, a), dist(e, b), dist(s, b), dist(s, a)].forEach((d, t) => { if (d < best) { best = d; at = i; turn = t } })
    })
    if (at < 0) break
    const [next] = pool.splice(at, 1)
    if (turn === 1 || turn === 3) next.reverse()
    line = turn < 2 ? [...line, ...next] : [...next, ...line]
  }
  joined.push(line)
}
// Углы срезаем (Чайкин): исходная граница огрублена до отрезков в 4-5 км и без этого выглядит рваной.
const smooth = (l: Position[]): Position[] => {
  const closed = dist(l[0], l[l.length - 1]) < 1e-6
  const cut = l.slice(1).flatMap((b, i) => { const a = l[i]; return [0.25, 0.75].map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) })
  return closed ? [...cut, cut[0]] : [l[0], ...cut, l[l.length - 1]]
}
// Лишние точки на почти прямых участках (допуск около 300 м).
const thin = (l: Position[]): Position[] => {
  if (l.length < 3) return l
  const [a, b] = [l[0], l[l.length - 1]], k = Math.cos((a[1] * Math.PI) / 180), [dx, dy] = [(b[0] - a[0]) * k, b[1] - a[1]], len = Math.hypot(dx, dy)
  let far = 0, at = 0
  for (let i = 1; i < l.length - 1; i++) {
    const [x, y] = [(l[i][0] - a[0]) * k, l[i][1] - a[1]], d = len ? Math.abs(x * dy - y * dx) / len : Math.hypot(x, y)
    if (d > far) { far = d; at = i }
  }
  return far > 0.003 ? [...thin(l.slice(0, at + 1)).slice(0, -1), ...thin(l.slice(at))] : [a, b]
}
const round = (l: Position[]) => l.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)])
// Обрывки щелей в пару отрезков - мусор, а не граница.
const kept = joined.filter(l => l.length > 4).map(l => round(thin(smooth(smooth(l)))))
console.log(`линий ${kept.length} из ${lines.length}, точек ${kept.flat().length}`)
writeFileSync(file('russia-outline.geojson'), JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: kept } }))
