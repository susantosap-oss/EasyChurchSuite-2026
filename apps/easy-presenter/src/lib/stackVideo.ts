// Client-only: the Video Lirik output player's decoder side.
//
// A lyric clip's "stacked alpha" stream (colour on top, alpha below, raw H.264 Annex-B, made by ffmpeg.server.ts)
// is split into access units once, then decoded with WebCodecs — on the GPU — one frame at a time, exactly where
// the player asks. The player (LyricVideoLayer) shows one frame per 2 screen refreshes and draws it with WebGL.
// Chromium's own <video> picks frames by its own clock and, on a second display, drops refreshes when two clips
// play at once; measured on the TV output: this path showed every frame for exactly 2 refreshes.

export interface StackClip {
  /** One encoded frame each */
  aus: { data: Uint8Array; key: boolean }[]
  /** Indexes of the key frames (a decoder can only start there) */
  keys: number[]
  fps: number
  bytes: number
}

// High profile, level 5.1 (1920×2160 needs > 5.0); the decoder reads the real values from the stream
const CODEC = 'avc1.640033'
/** Whole-song videos above this stay on the old <video> path (each window would hold the whole file) */
const MAX_BYTES = 160 * 1024 * 1024
/** Parsed clips kept per window (a Sunday set is ~10 clips of a few MB) */
const MAX_CACHE = 320 * 1024 * 1024

export function stackSupported(): boolean {
  return typeof window !== 'undefined' && 'VideoDecoder' in window && 'EncodedVideoChunk' in window
}

/** Annex-B stream → access units (they start with an AUD, NAL type 9); key = holds an IDR slice (type 5) */
function splitAccessUnits(d: Uint8Array): StackClip['aus'] {
  const starts: number[] = []
  for (let i = 0; i + 4 < d.length; i++) {
    if (d[i] !== 0 || d[i + 1] !== 0) continue
    if (d[i + 2] === 1 && (d[i + 3]! & 31) === 9) { starts.push(i); i += 3 }
    else if (d[i + 2] === 0 && d[i + 3] === 1 && (d[i + 4]! & 31) === 9) { starts.push(i); i += 4 }
  }
  return starts.map((s, k) => {
    const data = d.subarray(s, starts[k + 1] ?? d.length)
    let key = false
    for (let i = 0; i + 3 < data.length; i++) {
      if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
        const t = data[i + 3]! & 31
        if (t === 5) { key = true; break }
        if (t === 1) break               // a non-IDR slice: not a key frame
        i += 2
      }
    }
    return { data, key }
  })
}

const cache = new Map<string, { p: Promise<StackClip | null>; bytes: number }>()

function evict() {
  let total = 0
  for (const v of cache.values()) total += v.bytes
  for (const [k, v] of cache) {
    if (total <= MAX_CACHE) break
    cache.delete(k); total -= v.bytes
  }
}

/** Load the stacked stream of a lyric clip (its media URL, …​.alpha.webm). null = not made yet / not usable here */
export function loadStack(url: string): Promise<StackClip | null> {
  if (!stackSupported()) return Promise.resolve(null)
  const hit = cache.get(url)
  if (hit) { cache.delete(url); cache.set(url, hit); return hit.p }   // most recently used last
  const entry = { bytes: 0, p: null as unknown as Promise<StackClip | null> }
  entry.p = (async () => {
    const info = await fetch(`${url}.stack.json`)
      .then(r => (r.ok ? r.json() as Promise<{ fps?: number; offsets?: number[]; keys?: number[] }> : null)).catch(() => null)
    if (!info?.fps) return null
    const res = await fetch(`${url}.stack.h264`).catch(() => null)
    if (!res?.ok || Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return null
    const buf = new Uint8Array(await res.arrayBuffer())
    // the server's frame index (no scan of the whole file here); older sidecars without one: scan
    const aus = info.offsets?.length && info.keys
      ? info.offsets.map((o, i) => ({ data: buf.subarray(o, info.offsets![i + 1] ?? buf.length), key: false }))
      : splitAccessUnits(buf)
    if (info.offsets?.length && info.keys) for (const k of info.keys) if (aus[k]) aus[k]!.key = true
    if (!aus.length || !aus[0]!.key) return null
    const ok = await VideoDecoder.isConfigSupported({ codec: CODEC }).then(r => !!r.supported).catch(() => false)
    if (!ok) return null
    entry.bytes = buf.byteLength
    return { aus, keys: aus.flatMap((a, i) => (a.key ? [i] : [])), fps: info.fps, bytes: buf.byteLength }
  })()
  cache.set(url, entry)
  // not there (yet): ask again next time — the stream may be made meanwhile
  entry.p.then(c => { if (!c) cache.delete(url); else evict() }, () => cache.delete(url))
  return entry.p
}

const AHEAD = 10                      // decoded frames kept ready (a slow moment of the GPU must not starve the player)
// timestamp = generation × GEN + frame × 1000 µs: after a seek, frames of the old position still coming out of the
// decoder are recognised and dropped (no reset — a reset and a new decoder both stall the GPU for a moment)
const GEN = 1e8
const idxOf = (f: VideoFrame) => Math.round((f.timestamp % GEN) / 1000)
const genOf = (f: VideoFrame) => Math.floor(f.timestamp / GEN)

// ── Decoders, reused: creating a hardware decoder holds up the GPU (seen as a stall right after Next, when the
// clip after it got its own decoder). A window keeps a few, configured once, and hands them out. ──

interface PooledDecoder {
  dec: VideoDecoder
  sink: ((f: VideoFrame) => void) | null
  onError: ((e: unknown) => void) | null
  dead: boolean
}
const decoders: PooledDecoder[] = []

function createDecoder(): PooledDecoder {
  const pd: PooledDecoder = { dec: null as unknown as VideoDecoder, sink: null, onError: null, dead: false }
  pd.dec = new VideoDecoder({
    output: f => { if (pd.sink) pd.sink(f); else f.close() },
    error: e => { pd.dead = true; pd.onError?.(e) },
  })
  pd.dec.configure({ codec: CODEC, optimizeForLatency: true })
  return pd
}

function acquireDecoder(): PooledDecoder {
  let pd: PooledDecoder | undefined
  while (decoders.length && !pd) { const x = decoders.pop()!; if (!x.dead && x.dec.state === 'configured') pd = x }
  pd ??= createDecoder()
  if (decoders.length < 1) {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 200))
    idle(() => { if (decoders.length < 1) decoders.push(createDecoder()) })
  }
  return pd
}

function releaseDecoder(pd: PooledDecoder) {
  pd.sink = null; pd.onError = null
  if (pd.dead || pd.dec.state !== 'configured' || decoders.length >= 4) { try { pd.dec.close() } catch { /* closed */ } return }
  decoders.push(pd)
}

/** Decodes one clip on demand: take(n) gives the newest frame ≤ n, seeking (from a key frame) only when needed */
export class StackStream {
  private pd: PooledDecoder | null = null
  private gen = 0
  private next = 0                    // next access unit to send to the decoder
  private produced = -1               // last frame index that came out of the decoder
  private dropBelow = 0               // after a seek: frames before the target are decoded but not kept
  private queue: VideoFrame[] = []
  private failed = false
  private target = 0                  // last frame asked for
  /** Frame index on screen (-1 = none yet) */
  shown = -1

  constructor(private clip: StackClip, private onError: (e: unknown) => void) {}

  get last() { return this.clip.aus.length - 1 }
  get open() { return !!this.pd }

  private start(target: number) {
    for (const f of this.queue) f.close()
    this.queue = []
    if (!this.pd) {
      const pd = acquireDecoder()
      pd.onError = e => { if (this.pd === pd) { this.failed = true; this.close(); this.onError(e) } }
      this.pd = pd
    }
    const gen = ++this.gen
    this.pd.sink = f => {
      const i = idxOf(f)
      if (genOf(f) !== gen || gen !== this.gen || i < this.dropBelow) { f.close(); return }
      this.produced = i
      this.queue.push(f)
      this.feed(this.target)          // keep the decoder busy between screen refreshes too
    }
    let k = 0
    for (const i of this.clip.keys) { if (i <= target) k = i; else break }
    this.next = k
    this.produced = k - 1
    this.dropBelow = target
  }

  /** Give the decoder back (and drop its frames); the next take() starts again from a key frame */
  close() {
    if (this.pd) { const pd = this.pd; this.pd = null; this.gen++; releaseDecoder(pd) }
    for (const f of this.queue) f.close()
    this.queue = []
  }

  /** Newest decoded frame at or before `target` that is not on screen yet (caller draws and closes it), or null */
  take(target: number): VideoFrame | null {
    if (this.failed) return null
    target = Math.max(0, Math.min(this.last, target))
    this.target = target
    if (target === this.shown && !this.queue.length) { this.feed(target); return null }
    const earliest = this.queue.length ? idxOf(this.queue[0]!) : this.produced + 1
    const farAhead = target > this.next + 45 && this.clip.keys.some(k => k > this.next && k <= target)
    if (!this.pd || (target < earliest && target !== this.shown) || farAhead) this.start(target)
    let pick: VideoFrame | null = null
    while (this.queue.length && idxOf(this.queue[0]!) <= target) {
      pick?.close()
      pick = this.queue.shift()!
    }
    this.feed(target)
    if (pick) this.shown = idxOf(pick)
    return pick
  }

  private feed(target: number) {
    const d = this.pd?.dec
    if (!d || d.state !== 'configured') return
    while (d.decodeQueueSize < 4 && this.queue.length < AHEAD && this.next <= this.last && this.next <= target + AHEAD * 2) {
      const i = this.next++
      const au = this.clip.aus[i]!
      d.decode(new EncodedVideoChunk({ type: au.key ? 'key' : 'delta', timestamp: this.gen * GEN + i * 1000, data: au.data }))
    }
  }
}

// ── WebGL canvases, reused: creating a WebGL context blocks the page for a moment (seen as a stall right
// after Next, when the clip after it got a new canvas). A window keeps a few and hands them out. ──

const VERT = `#version 300 es
in vec2 p; out vec2 uv; uniform vec4 box;
void main() { uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(box.xy + p * box.zw, 0.0, 1.0); }`
// colour from the upper half, alpha from the lower half's luma; premultiplied for the page compositor
const FRAG = `#version 300 es
precision mediump float; in vec2 uv; uniform sampler2D t; out vec4 o;
void main() {
  vec3 c = texture(t, vec2(uv.x, uv.y * 0.5)).rgb;
  float a = texture(t, vec2(uv.x, 0.5 + uv.y * 0.5)).r;
  o = vec4(c * a, a);
}`

export interface GlCanvas {
  canvas: HTMLCanvasElement
  gl: WebGL2RenderingContext
  tex: WebGLTexture
  box: WebGLUniformLocation | null
  /** Picture size of the uploaded frame (0 = nothing uploaded) */
  texW: number; texH: number
}

const pool: GlCanvas[] = []

function createGlCanvas(): GlCanvas | null {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false })
  if (!gl || gl.isContextLost()) return null
  const sh = (type: number, src: string) => { const o = gl.createShader(type)!; gl.shaderSource(o, src); gl.compileShader(o); return o }
  const prog = gl.createProgram()!
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
  gl.useProgram(prog)
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.disable(gl.BLEND)
  const c: GlCanvas = { canvas, gl, tex, box: gl.getUniformLocation(prog, 'box'), texW: 0, texH: 0 }
  canvas.addEventListener('webglcontextlost', e => e.preventDefault())
  return c
}

/** A ready canvas (from the pool, or new). Spare ones are made while the page is idle. */
export function acquireGlCanvas(): GlCanvas | null {
  let c: GlCanvas | null = null
  while (pool.length && !c) { const x = pool.pop()!; if (!x.gl.isContextLost()) c = x }
  c ??= createGlCanvas()
  // the next Next will want one more (the clip after it): make it now, not then
  if (pool.length < 1) {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 200))
    idle(() => { if (pool.length < 1) { const x = createGlCanvas(); if (x) pool.push(x) } })
  }
  return c
}

export function releaseGlCanvas(c: GlCanvas) {
  c.canvas.remove()
  if (c.gl.isContextLost() || pool.length >= 4) return
  c.gl.clearColor(0, 0, 0, 0); c.gl.clear(c.gl.COLOR_BUFFER_BIT)
  c.texW = c.texH = 0
  pool.push(c)
}

/** Draw the uploaded frame, object-fit: contain (the picture is the upper half of the stream) */
export function drawGlCanvas(c: GlCanvas) {
  const { gl, canvas } = c
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
  if (!c.texW) return
  const va = c.texW / (c.texH / 2), ca = canvas.width / canvas.height
  const w = va > ca ? 2 : 2 * va / ca, h = va > ca ? 2 * ca / va : 2
  gl.uniform4f(c.box, -w / 2, -h / 2, w, h)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
}

export function uploadFrame(c: GlCanvas, f: VideoFrame) {
  const { gl } = c
  gl.bindTexture(gl.TEXTURE_2D, c.tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f)
  c.texW = f.displayWidth; c.texH = f.displayHeight
}
