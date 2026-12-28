/*
  Предметы из точек на WebGL2. Точки выбираются по картам плотности public/atlas/relic-*.webp (scripts/relics.py):
  три кадра рядом - свет для тёмной темы, тень для светлой, глубина. Каждая точка знает своё место в двух
  соседних фигурах и перелетает между ними; сам полёт считает вершинный шейдер.
*/
export type RelicName = 'helmet' | 'basil' | 'rider' | 'sloop' | 'tank' | 'rocket' | 'russia'

/** Границы карты России в проекции scripts/relics.py. */
const MAP = { x0: -0.71738, x1: 0.58189, y0: -0.21908, y1: 0.47886 }
const rad = Math.PI / 180
const N = (Math.sin(52 * rad) + Math.sin(64 * rad)) / 2
const C = Math.cos(52 * rad) ** 2 + 2 * N * Math.sin(52 * rad)
const RHO0 = Math.sqrt(C - 2 * N * Math.sin(60 * rad)) / N
/** Место на карте России из точек: координаты фигуры, центр в нуле, большая сторона равна 2. */
export function project(lng: number, lat: number): [number, number] {
  const rho = Math.sqrt(C - 2 * N * Math.sin(lat * rad)) / N
  const t = N * ((lng < -30 ? lng + 360 : lng) - 100) * rad
  const half = (MAP.x1 - MAP.x0) / 2
  return [(rho * Math.sin(t) - (MAP.x0 + MAP.x1) / 2) / half, (RHO0 - rho * Math.cos(t) - (MAP.y0 + MAP.y1) / 2) / half]
}

const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec4 aFrom; // x, y, глубина, яркость
layout(location=1) in vec4 aTo;
layout(location=2) in vec4 aRnd;
uniform float uT, uTime, uPx, uBurst, uLight, uGather;
uniform vec2 uView, uOffset, uTurn, uMouse;
uniform vec3 uCool, uGold, uHot, uStar;
uniform float uPush;
out vec4 vColor;
vec3 swirl(vec3 p) {
  return vec3(
    sin(p.y * 2.1 + uTime * 0.35) + cos(p.z * 1.7 - p.y * 1.3),
    sin(p.z * 1.9 - uTime * 0.28) + cos(p.x * 2.3 + p.y * 0.7),
    sin(p.x * 2.0 + uTime * 0.31) + cos(p.y * 1.8));
}
void main() {
  // Волна слева направо плюс личная задержка: фигура осыпается с края, а не вся разом.
  float delay = 0.30 * (aFrom.x * 0.5 + 0.5) + 0.22 * aRnd.x;
  float t = clamp((uT - delay) / 0.48, 0.0, 1.0);
  t = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  float air = sin(3.14159 * t);
  vec3 a = vec3(aFrom.xy, aFrom.z), b = vec3(aTo.xy, aTo.z);
  vec3 p = mix(a, b, t);
  p += swirl(p * 1.4 + aRnd.w * 0.6) * air * (0.10 + 0.20 * aRnd.y);
  p.y += air * 0.16 * (aRnd.z - 0.35);
  p.z += air * (aRnd.y - 0.5) * 1.1;
  // Первый сбор: пыль со всего экрана.
  float g = clamp((uGather - 0.35 * aRnd.x) / 0.65, 0.0, 1.0);
  g = 1.0 - pow(1.0 - g, 4.0);
  vec3 dust = vec3((aRnd.xy - 0.5) * vec2(5.0, 3.4), (aRnd.z - 0.5) * 2.4);
  p = mix(dust + swirl(dust) * 0.2, p, g);
  p += (swirl(vec3(aRnd.xyz * 9.0)) * 0.0022);
  // Немного пыли остаётся висеть вокруг предмета.
  float bright = mix(aFrom.w, aTo.w, t);
  float mote = step(0.965, aRnd.y) * step(bright, 1.05);
  vec3 drift = vec3((aRnd.xz - 0.5) * vec2(4.6, 2.9), (aRnd.w - 0.5) * 2.2);
  p = mix(p, drift + swirl(drift + aRnd.w) * 0.12, mote);
  // Уход на карту: точки разлетаются на зрителя.
  p += normalize(vec3(p.xy + (aRnd.xy - 0.5) * 0.8, 0.9 + aRnd.w)) * uBurst * uBurst * (1.2 + 2.6 * aRnd.y);
  // Указатель раздвигает точки.
  vec2 d = p.xy - uMouse;
  float push = exp(-dot(d, d) * 26.0) * uPush;
  p.xy += (d / (length(d) + 0.05)) * push * (0.05 + 0.13 * aRnd.y);
  p.z += push * 0.35 * aRnd.w;
  float cy = cos(uTurn.x), sy = sin(uTurn.x), cx = cos(uTurn.y), sx = sin(uTurn.y);
  p.xz = mat2(cy, sy, -sy, cy) * p.xz;
  p.yz = mat2(cx, sx, -sx, cx) * p.yz;
  float k = 3.4 / max(3.4 - p.z, 0.25);
  gl_Position = vec4(p.xy * k * uView + uOffset, 0.0, 1.0);
  float star = max(bright - 1.0, 0.0);
  float loose = max(air, 1.0 - g);
  gl_PointSize = uPx * k * (0.75 + 0.75 * aRnd.w + star * 3.6 + loose * 0.5 * aRnd.y);
  vec3 c = mix(uCool, uGold, smoothstep(0.05, 0.7, bright + (aRnd.z - 0.5) * 0.35));
  c = mix(c, uHot, smoothstep(0.72, 1.05, bright));
  c = mix(c, uStar, smoothstep(1.1, 1.7, bright));
  float alpha = (mix(0.30, 0.42, uLight) + mix(0.55, 0.45, uLight) * min(bright, 1.0)) * (1.0 - 0.5 * loose) + star;
  vColor = vec4(c, min(alpha, 1.0) * mix(0.25, 1.0, g) * (1.0 - 0.55 * mote) * (1.0 - smoothstep(0.55, 1.0, uBurst)));
}`
const FRAG = `#version 300 es
precision highp float;
in vec4 vColor;
uniform float uLight;
out vec4 color;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = vColor.a * (1.0 - smoothstep(0.35, 1.0, r));
  color = vec4(vColor.rgb * a, a * mix(0.6, 1.0, uLight));
}`

interface Sheet { w: number; h: number; data: Uint8ClampedArray; row: number }
const sheets = new Map<RelicName, Promise<Sheet>>()
const loadSheet = (name: RelicName) => {
  let sheet = sheets.get(name)
  if (!sheet) {
    sheet = (async () => {
      const img = new Image()
      img.src = `/atlas/relic-${name}.webp`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(img, 0, 0)
      return { w: c.width / 3, h: c.height, row: c.width, data: g.getImageData(0, 0, c.width, c.height).data }
    })()
    sheet.catch(() => sheets.delete(name))
    sheets.set(name, sheet)
  }
  return sheet
}

// Свой генератор: у фигуры при каждом заходе один и тот же рисунок точек.
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const spread = (v: number) => { v = (v | (v << 4)) & 0x0f0f; v = (v | (v << 2)) & 0x3333; return (v | (v << 1)) & 0x5555 }

/** count точек фигуры: x, y, глубина, яркость. Порядок по близости: соседи остаются соседями и в следующей фигуре. */
function sample(s: Sheet, count: number, light: boolean, stars: [number, number][]) {
  const shift = light ? s.w : 0
  const sum = new Float32Array(s.w * s.h)
  let total = 0
  for (let y = 0, i = 0; y < s.h; y++) for (let x = 0; x < s.w; x++, i++) {
    const v = s.data[(y * s.row + x + shift) * 4]
    total += v < 10 ? 0 : v
    sum[i] = total
  }
  const rnd = random(7)
  const half = Math.max(s.w, s.h) / 2
  const pts = Array.from({ length: count }, (_, n) => {
    // Шаг по накопленной сумме с дрожью внутри шага: точки ложатся ровнее, чем при чистой случайности.
    const want = ((n + rnd()) / count) * total
    let lo = 0, hi = sum.length - 1
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sum[mid] < want) lo = mid + 1; else hi = mid }
    const px = lo % s.w, py = (lo / s.w) | 0
    const at = (k: number) => s.data[(py * s.row + px + s.w * k) * 4] / 255
    const x = (px + rnd() - s.w / 2) / half, y = (s.h / 2 - py - rnd()) / half
    const key = spread(((x + 1) * 127) | 0) | (spread(((y + 1) * 127) | 0) << 1)
    return { key, v: [x, y, (at(2) - 0.35) * 0.62, at(light ? 1 : 0)] }
  }).sort((a, b) => a.key - b.key)
  const out = new Float32Array(count * 4)
  pts.forEach((p, i) => out.set(p.v, i * 4))
  // События на карте: каждая звезда забирает точку, раскиданную по всему списку.
  stars.forEach(([x, y], i) => out.set([x, y, 0.16, 2], Math.floor(((i + 0.5) / stars.length) * count) * 4))
  return out
}

const PALETTE = {
  dark: { cool: [0.42, 0.5, 0.86], gold: [0.87, 0.75, 0.52], hot: [1, 0.96, 0.86], star: [1, 0.9, 0.66] },
  light: { cool: [0.4, 0.47, 0.72], gold: [0.13, 0.17, 0.38], hot: [0.07, 0.1, 0.27], star: [0.62, 0.38, 0.05] },
}

export interface Layout { x: number; y: number; size: number }
export interface Frame { place: (x: number, y: number, z: number) => [number, number] }
interface Options {
  relics: RelicName[]
  /** Центр фигуры и половина её большей стороны в пикселях холста. */
  layout: (width: number, height: number) => Layout
  /** Номер фигуры с долей: 1.5 - на полпути от второй к третьей. */
  progress?: (dt: number) => number
  onFrame?: (frame: Frame) => void
  onReady?: () => void
}
export interface Particles {
  setTheme(light: boolean): void
  setStars(stars: [number, number][]): void
  burst(): void
  destroy(): void
}

/** null - WebGL2 нет, вызывающий показывает страницу без фигуры. */
export function startParticles(canvas: HTMLCanvasElement, light: boolean, opts: Options): Particles | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' })
  if (!gl) return null
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const shader = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
  const program = gl.createProgram()!
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT))
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(program)); return null }
  gl.useProgram(program)
  const u = (name: string) => gl.getUniformLocation(program, name)
  const loc = Object.fromEntries(['uT', 'uTime', 'uPx', 'uBurst', 'uLight', 'uGather', 'uView', 'uOffset', 'uTurn', 'uMouse', 'uPush', 'uCool', 'uGold', 'uHot', 'uStar'].map(n => [n, u(n)]))
  gl.enable(gl.BLEND)

  const small = Math.min(window.innerWidth, window.innerHeight) < 600
  const count = small ? 26_000 : 64_000
  const rnd = random(3)
  const noise = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, noise)
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: count * 4 }, rnd), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(2)
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0)

  let stars: [number, number][] = []
  let dead = false
  const buffers: (WebGLBuffer | undefined)[] = []
  const build = async (i: number) => {
    const name = opts.relics[i]
    const sheet = await loadSheet(name)
    if (dead) return
    const data = sample(sheet, count, light, name === 'russia' ? stars : [])
    buffers[i] ??= gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]!)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  }
  // Первая фигура сразу, остальные по одной: выборка занимает десятки миллисекунд и не должна рвать кадры.
  const buildAll = async () => {
    for (let i = 0; i < opts.relics.length && !dead; i++) {
      await build(i).catch(() => {})
      if (i === 0 && !dead) opts.onReady?.()
      await new Promise(r => setTimeout(r, 40))
    }
  }

  let width = 0, height = 0, dpr = 1
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, small ? 2 : 1.75)
    width = canvas.clientWidth
    height = canvas.clientHeight
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    gl.viewport(0, 0, canvas.width, canvas.height)
    kick()
  }

  const mouse = { x: 0, y: 0, tx: 0, ty: 0, push: 0, live: false }
  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect()
    mouse.tx = e.clientX - r.left
    mouse.ty = e.clientY - r.top
    if (!mouse.live) { mouse.x = mouse.tx; mouse.y = mouse.ty }
    mouse.live = true
  }
  const onLeave = () => { mouse.live = false }

  let raf = 0, last = 0, time = 0, gather = calm ? 1 : 0, burstAt = 0, burst = 0, seen = true
  const turn = [0, 0]
  const draw = (now: number) => {
    raf = 0
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    time += calm ? 0 : dt
    const at = opts.progress?.(dt) ?? 0
    const i = Math.max(0, Math.min(opts.relics.length - 1, Math.floor(at)))
    const j = Math.min(opts.relics.length - 1, i + 1)
    const from = buffers[i]
    if (from && width && height) {
      const to = buffers[j] ?? from
      if (!calm) gather = Math.min(1, gather + dt / 2.6)
      if (burstAt) burst = Math.min(1, burst + dt / 0.75)
      const ease = 1 - Math.exp(-dt * 5)
      mouse.x += (mouse.tx - mouse.x) * ease * 1.6
      mouse.y += (mouse.ty - mouse.y) * ease * 1.6
      mouse.push += ((mouse.live && !calm ? 1 : 0) - mouse.push) * ease
      const { x, y, size } = opts.layout(width, height)
      // Карта почти не поворачивается: на ней стоят подписи.
      const flat = opts.relics[j] === 'russia' ? Math.max(0, at - i) : opts.relics[i] === 'russia' ? 1 : 0
      const swing = 1 - 0.8 * flat
      const wantX = calm ? 0 : (Math.sin(time * 0.33) * 0.16 + (mouse.live ? (mouse.tx / width - 0.5) * 0.5 : 0)) * swing
      const wantY = calm ? 0 : (mouse.live ? (mouse.ty / height - 0.5) * 0.22 : 0) * swing
      turn[0] += (wantX - turn[0]) * ease
      turn[1] += (wantY - turn[1]) * ease
      const [cy, sy, cx, sx] = [Math.cos(turn[0]), Math.sin(turn[0]), Math.cos(turn[1]), Math.sin(turn[1])]
      const colors = PALETTE[light ? 'light' : 'dark']
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.blendFunc(gl.ONE, light ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE)
      gl.bindBuffer(gl.ARRAY_BUFFER, from)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0)
      gl.bindBuffer(gl.ARRAY_BUFFER, to)
      gl.enableVertexAttribArray(1)
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0)
      // При отключённой анимации фигуры сменяются без полёта.
      gl.uniform1f(loc.uT, calm ? Math.round(at - i) : at - i)
      gl.uniform1f(loc.uTime, time)
      gl.uniform1f(loc.uPx, dpr * Math.max(1, size / 330) * (small ? 1.05 : 1.25))
      gl.uniform1f(loc.uBurst, burst)
      gl.uniform1f(loc.uGather, gather)
      gl.uniform1f(loc.uLight, light ? 1 : 0)
      gl.uniform2f(loc.uView, (size * 2) / width, (size * 2) / height)
      gl.uniform2f(loc.uOffset, (x / width) * 2 - 1, 1 - (y / height) * 2)
      gl.uniform2f(loc.uTurn, turn[0], turn[1])
      gl.uniform2f(loc.uMouse, (mouse.x - x) / size, (y - mouse.y) / size)
      gl.uniform1f(loc.uPush, mouse.push)
      gl.uniform3fv(loc.uCool, colors.cool)
      gl.uniform3fv(loc.uGold, colors.gold)
      gl.uniform3fv(loc.uHot, colors.hot)
      gl.uniform3fv(loc.uStar, colors.star)
      gl.drawArrays(gl.POINTS, 0, count)
      opts.onFrame?.({
        place: (px, py, pz) => {
          const x1 = cy * px - sy * pz, z1 = sy * px + cy * pz
          const y1 = cx * py - sx * z1, z2 = sx * py + cx * z1
          const k = 3.4 / Math.max(3.4 - z2, 0.25)
          return [x + x1 * k * size, y - y1 * k * size]
        },
      })
    }
    kick()
  }
  const kick = () => { if (!raf && !dead && seen) raf = requestAnimationFrame(draw) }

  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; kick() })
  io.observe(canvas)
  window.addEventListener('pointermove', onMove, { passive: true })
  document.documentElement.addEventListener('pointerleave', onLeave)
  void buildAll()

  return {
    setTheme(next) { if (next !== light) { light = next; void buildAll() } },
    setStars(next) { stars = next; const i = opts.relics.indexOf('russia'); if (i >= 0 && buffers[i]) void build(i) },
    burst() { burstAt = 1 },
    destroy() {
      dead = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      buffers.forEach(b => b && gl.deleteBuffer(b))
      gl.deleteBuffer(noise)
      gl.deleteProgram(program)
    },
  }
}
