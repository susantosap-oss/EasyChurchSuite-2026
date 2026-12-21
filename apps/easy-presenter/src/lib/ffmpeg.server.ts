// Server-only: FFmpeg detection, video probing and background H.264 conversion for low-end playback PCs.
import { execFile, spawn } from 'child_process'
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { VideoLimits } from '@/components/settings/appSettings'

export interface FfmpegInfo { path: string; version: string }

export interface VideoInfo {
  codec: string
  width: number
  height: number
  fps: number
  bitrateKbps: number   // stream bitrate, or container bitrate when the stream has none
  durationSec: number
  /** Transparent video (ProRes 4444 / QuickTime Animation / PNG / VP9 alpha) — a Video Lirik */
  alpha: boolean
}

export interface ConvertJob {
  file: string            // source (stored name in the media folder)
  target: string          // converted file name
  state: 'queued' | 'converting' | 'done' | 'error'
  progress: number        // 0–1
  reasons: string[]
  encoder?: string
  error?: string
  /** PPTX → PDF: fonts lent / replaced / missing (see pptFonts.server.ts) */
  fonts?: import('./pptFonts.server').FontReport
}

// Module state lives on globalThis so every route bundle shares it (and it survives dev hot reloads)
const g = globalThis as typeof globalThis & {
  __ecFfmpeg?: { at: number; info: FfmpegInfo | null }
  __ecEncoder?: string
  __ecJobs?: Map<string, ConvertJob>
  __ecQueue?: Promise<void>
}
const jobs = (g.__ecJobs ??= new Map())

function run(cmd: string, args: string[], timeout = 8000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0
      resolve({ code, stdout: String(stdout), stderr: String(stderr) })
    })
  })
}

/**
 * Find a working FFmpeg: FFMPEG_PATH → bundled with the installed app (EASYCHURCH_FFMPEG / resources/ffmpeg)
 * → PATH. Result is cached (a miss only for one minute, so installing FFmpeg is picked up quickly).
 */
export async function resolveFfmpeg(): Promise<FfmpegInfo | null> {
  const cached = g.__ecFfmpeg
  if (cached && (cached.info || Date.now() - cached.at < 60_000)) return cached.info

  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const candidates = [
    process.env.FFMPEG_PATH,
    process.env.EASYCHURCH_FFMPEG,
    join(process.cwd(), 'resources', 'ffmpeg', exe),
    'ffmpeg',
  ].filter((c): c is string => !!c && (c === 'ffmpeg' || existsSync(c)))

  let info: FfmpegInfo | null = null
  for (const c of candidates) {
    const r = await run(c, ['-hide_banner', '-version'])
    const m = r.stdout.match(/ffmpeg version (\S+)/)
    if (r.code === 0 && m) { info = { path: c, version: m[1]! }; break }
  }
  g.__ecFfmpeg = { at: Date.now(), info }
  return info
}

/** Read codec / resolution / fps / bitrate from `ffmpeg -i` (no ffprobe needed) */
export async function probeVideo(ff: FfmpegInfo, file: string): Promise<VideoInfo | null> {
  const { stderr } = await run(ff.path, ['-hide_banner', '-i', file], 15_000)
  const stream = stderr.split('\n').find(l => /Stream #\d+:\d+.*: Video:/.test(l))
  if (!stream) return null
  const codec = stream.match(/Video: (\w+)/)?.[1] ?? 'unknown'
  const size  = stream.match(/, (\d{2,5})x(\d{2,5})[,\s]/)
  const fps   = parseFloat(stream.match(/([\d.]+) fps/)?.[1] ?? stream.match(/([\d.]+) tbr/)?.[1] ?? '0')
  const sbr   = parseInt(stream.match(/(\d+) kb\/s/)?.[1] ?? '0', 10)
  const dur   = stderr.match(/Duration: (\d+):(\d+):([\d.]+)/)
  const cbr   = parseInt(stderr.match(/bitrate: (\d+) kb\/s/)?.[1] ?? '0', 10)
  return {
    codec,
    width:  size ? parseInt(size[1]!, 10) : 0,
    height: size ? parseInt(size[2]!, 10) : 0,
    fps,
    bitrateKbps: sbr || cbr,
    durationSec: dur ? parseInt(dur[1]!, 10) * 3600 + parseInt(dur[2]!, 10) * 60 + parseFloat(dur[3]!) : 0,
    alpha: /\b(yuva\w*|argb|rgba\w*|bgra|abgr|gbrap\w*|ya8|ya16\w*)\b/.test(stream) || /alpha_mode\s*:\s*1/.test(stderr),
  }
}

/** Containers Chromium cannot play at all — always converted */
export const CONVERT_ONLY_EXT = new Set(['.avi', '.mkv', '.wmv', '.mpg', '.mpeg', '.flv', '.3gp', '.ts', '.mts', '.m2ts'])
// H.264 / VP8 / VP9 decode in hardware on practically every GPU from the last decade
const LIGHT_CODECS = new Set(['h264', 'vp8', 'vp9'])

/** Why a video should be converted for smooth playback (empty = play as is) */
export function conversionReasons(info: VideoInfo, limits: VideoLimits, ext: string): string[] {
  const r: string[] = []
  if (CONVERT_ONLY_EXT.has(ext)) r.push(`format ${ext} tidak bisa diputar langsung`)
  if (!LIGHT_CODECS.has(info.codec)) r.push(`codec ${info.codec.toUpperCase()} berat / tidak didukung`)
  if (info.height > limits.maxHeight) r.push(`resolusi ${info.height}p > ${limits.maxHeight}p`)
  if (info.bitrateKbps > limits.maxBitrateKbps) r.push(`bitrate ${(info.bitrateKbps / 1000).toFixed(1)} Mbps > ${limits.maxBitrateKbps / 1000} Mbps`)
  if (info.fps > limits.maxFps + 0.5) r.push(`${Math.round(info.fps)} fps > ${limits.maxFps} fps`)
  return r
}

/** Pick the fastest H.264 encoder that actually works on this PC (Intel QSV / NVIDIA NVENC / AMD AMF / CPU) */
export async function pickEncoder(ff: FfmpegInfo): Promise<string> {
  if (g.__ecEncoder) return g.__ecEncoder
  for (const enc of ['h264_nvenc', 'h264_qsv', 'h264_amf']) {
    const r = await run(ff.path, [
      '-hide_banner', '-f', 'lavfi', '-i', 'color=c=black:s=320x240:d=0.2',
      '-pix_fmt', enc === 'h264_qsv' ? 'nv12' : 'yuv420p', '-c:v', enc, '-f', 'null', '-',
    ], 15_000)
    if (r.code === 0) { g.__ecEncoder = enc; return enc }
  }
  g.__ecEncoder = 'libx264'
  return 'libx264'
}

function encoderArgs(enc: string, maxKbps: number): string[] {
  const rate = ['-maxrate', `${maxKbps}k`, '-bufsize', `${maxKbps * 2}k`]
  switch (enc) {
    case 'h264_nvenc': return ['-c:v', enc, '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0', ...rate, '-pix_fmt', 'yuv420p']
    case 'h264_qsv':   return ['-c:v', enc, '-preset', 'faster', '-global_quality', '23', ...rate, '-pix_fmt', 'nv12']
    case 'h264_amf':   return ['-c:v', enc, '-quality', 'balanced', '-rc', 'vbr_peak', '-b:v', `${Math.round(maxKbps * 0.75)}k`, ...rate, '-pix_fmt', 'yuv420p']
    default:           return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', ...rate, '-pix_fmt', 'yuv420p', '-profile:v', 'high']
  }
}

export interface ConvertOptions {
  /** Drop the audio track (looping backgrounds are always muted) */
  noAudio?: boolean
  /** Keep transparency: WebM VP9 + alpha (the only transparent video Chromium plays), no audio */
  alpha?: boolean
}

/** Transparent lyric video → WebM VP9 with alpha. Realtime preset: fast enough for church PCs */
function alphaArgs(): string[] {
  return [
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '30',
    '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-auto-alt-ref', '0', '-an',
    // keyframe every 1 s (libvpx default ~4 s): a jump / Next decodes ≤ 30 frames, not ~128;
    // tile columns let the player decode with several threads
    '-g', '30', '-tile-columns', '2',
  ]
}

function transcode(
  ff: FfmpegInfo, input: string, output: string, info: VideoInfo, limits: VideoLimits, enc: string,
  onProgress: (p: number) => void, opts: ConvertOptions = {},
): Promise<void> {
  const height  = Math.min(info.height || limits.maxHeight, limits.maxHeight)
  const filters = [`scale=-2:${height % 2 === 0 ? height : height - 1}`]
  if (info.fps > limits.maxFps + 0.5) filters.push(`fps=${limits.maxFps}`)
  const args = opts.alpha ? [
    '-y', '-hide_banner', '-nostats', '-progress', 'pipe:1',
    '-i', input,
    '-map', '0:v:0',
    // keep the alpha plane (yuva) through scaling
    '-vf', [...filters, 'format=yuva420p'].join(','),
    ...alphaArgs(),
    '-f', 'webm', output,
  ] : [
    '-y', '-hide_banner', '-nostats', '-progress', 'pipe:1',
    '-i', input,
    '-map', '0:v:0', ...(opts.noAudio ? [] : ['-map', '0:a:0?']),
    '-vf', filters.join(','),
    ...encoderArgs(enc, Math.min(limits.maxBitrateKbps, height <= 720 ? 5000 : height <= 1080 ? 10000 : limits.maxBitrateKbps)),
    ...(opts.noAudio ? ['-an'] : ['-c:a', 'aac', '-b:a', '160k', '-ac', '2']),
    '-movflags', '+faststart',
    '-f', 'mp4', output,
  ]
  return new Promise((resolve, reject) => {
    const p = spawn(ff.path, args, { windowsHide: true })
    let tail = ''
    p.stdout.on('data', (d: Buffer) => {
      const m = d.toString().match(/out_time_us=(\d+)/g)
      const last = m?.[m.length - 1]
      if (last && info.durationSec > 0) onProgress(Math.min(0.99, parseInt(last.split('=')[1]!, 10) / 1e6 / info.durationSec))
    })
    p.stderr.on('data', (d: Buffer) => { tail = (tail + d.toString()).slice(-2000) })
    p.on('error', reject)
    p.on('close', code => (code === 0 ? resolve() : reject(new Error(tail.split('\n').filter(Boolean).pop() ?? `ffmpeg exit ${code}`))))
  })
}

/**
 * Queue a conversion. Jobs run one at a time (gentle on low-end PCs); a failing hardware
 * encoder falls back to the CPU encoder. On success the source is removed unless keepOriginal.
 */
export function enqueueConversion(
  ff: FfmpegInfo, dir: string, file: string, target: string, info: VideoInfo, limits: VideoLimits, reasons: string[],
  opts: ConvertOptions = {},
): ConvertJob {
  const job: ConvertJob = { file, target, state: 'queued', progress: 0, reasons }
  jobs.set(file, job)

  g.__ecQueue = (g.__ecQueue ?? Promise.resolve()).then(async () => {
    const input = join(dir, file)
    const part  = join(dir, `${target}.part`)
    job.state = 'converting'
    try {
      let enc = opts.alpha ? 'libvpx-vp9' : await pickEncoder(ff)
      job.encoder = enc
      try {
        await transcode(ff, input, part, info, limits, enc, p => { job.progress = opts.alpha ? p * 0.6 : p }, opts)
      } catch (err) {
        if (enc === 'libx264' || opts.alpha) throw err
        enc = 'libx264'                       // hardware encoder failed on this file → CPU
        job.encoder = enc
        job.progress = 0
        await transcode(ff, input, part, info, limits, enc, p => { job.progress = p }, opts)
      }
      renameSync(part, join(dir, target))
      if (opts.alpha) {
        // Lyric clip: where the lyric is fully shown (Per slide holds there until Next)
        const clip = await analyzeClip(ff, join(dir, target)).catch(() => null)
        if (clip) writeFileSync(join(dir, `${target}.json`), JSON.stringify(clip))
        // ...and the stream the output player shows (from the original: best quality). On failure the
        // output falls back to the .alpha.webm, and a later media listing retries from the webm.
        job.progress = 0.6
        await makeStack(ff, dir, input, target, info, limits, p => { job.progress = 0.6 + p * 0.4 }).catch(() => {})
      }
      if (!limits.keepOriginal && existsSync(input)) unlinkSync(input)
      job.state = 'done'
      job.progress = 1
    } catch (err) {
      if (existsSync(part)) unlinkSync(part)
      job.state = 'error'
      job.error = err instanceof Error ? err.message : String(err)
    }
  })
  return job
}


// ── Video Lirik for the output player: "stacked alpha" H.264 ──
// Colour on top, alpha below (as luma) in one H.264 frame: the GPU decodes it (VP9 + alpha is always decoded on
// the CPU), and the output player (WebCodecs + WebGL) shows exactly one frame per 2 screen refreshes.
// Raw Annex-B stream with access-unit delimiters, no B-frames, keyframe every second — the player splits it into
// frames itself (no MP4 demuxer needed). Saved next to the .alpha.webm (which the editor previews keep using).

export interface StackInfo {
  fps: number; frames: number; width: number; height: number
  /** Byte offset where each frame (access unit) starts, and which are key frames — so players need not scan */
  offsets?: number[]
  keys?: number[]
}

/** Access units of an Annex-B stream (they start with an AUD, NAL type 9); key = holds an IDR slice (NAL 5) */
export function indexAccessUnits(d: Buffer): { offsets: number[]; keys: number[] } {
  const offsets: number[] = []
  for (let i = 0; i + 4 < d.length; i++) {
    if (d[i] !== 0 || d[i + 1] !== 0) continue
    if (d[i + 2] === 1 && (d[i + 3]! & 31) === 9) { offsets.push(i); i += 3 }
    else if (d[i + 2] === 0 && d[i + 3] === 1 && (d[i + 4]! & 31) === 9) { offsets.push(i); i += 4 }
  }
  const keys: number[] = []
  offsets.forEach((s, k) => {
    const end = offsets[k + 1] ?? d.length
    for (let i = s; i + 3 < end; i++) {
      if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 1) {
        const t = d[i + 3]! & 31
        if (t === 5) { keys.push(k); break }
        if (t === 1) break
        i += 2
      }
    }
  })
  return { offsets, keys }
}

export const stackFile = (file: string) => `${file}.stack.h264`
export const stackInfoFile = (file: string) => `${file}.stack.json`

export function stackInfoOf(dir: string, file: string): StackInfo | null {
  try {
    if (!existsSync(join(dir, stackFile(file)))) return null
    return JSON.parse(readFileSync(join(dir, stackInfoFile(file)), 'utf8')) as StackInfo
  } catch { return null }
}

function stackEncoderArgs(enc: string): string[] {
  const rate = ['-maxrate', '16000k', '-bufsize', '32000k']
  switch (enc) {
    case 'h264_nvenc': return ['-c:v', enc, '-preset', 'p4', '-rc', 'vbr', '-cq', '21', '-b:v', '0', ...rate, '-pix_fmt', 'yuv420p']
    case 'h264_qsv':   return ['-c:v', enc, '-preset', 'faster', '-global_quality', '21', ...rate, '-pix_fmt', 'nv12']
    case 'h264_amf':   return ['-c:v', enc, '-quality', 'balanced', '-rc', 'vbr_peak', '-b:v', '12000k', ...rate, '-pix_fmt', 'yuv420p']
    default:           return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', ...rate, '-pix_fmt', 'yuv420p', '-profile:v', 'high']
  }
}

/** input: the original transparent video, or an .alpha.webm (decoded with libvpx to keep its alpha) */
function transcodeStack(
  ff: FfmpegInfo, input: string, output: string, info: VideoInfo, limits: VideoLimits, enc: string,
  onProgress: (p: number) => void,
): Promise<number> {
  const height = Math.min(info.height || limits.maxHeight, limits.maxHeight)
  const h = height % 2 === 0 ? height : height - 1
  const fps = info.fps > limits.maxFps + 0.5 ? `,fps=${limits.maxFps}` : ''
  const args = [
    '-y', '-hide_banner', '-nostats', '-progress', 'pipe:1',
    ...(/\.webm$/i.test(input) ? ['-c:v', 'libvpx-vp9'] : []),
    '-i', input,
    // alpha → luma of the lower half (FFmpeg maps 0–255 to video range 16–235, as the decoder expects)
    '-filter_complex', `[0:v:0]scale=-2:${h}${fps},format=yuva444p,split[c][a];[a]alphaextract[al];[c]format=yuv444p[cc];[cc][al]vstack[out]`,
    '-map', '[out]', '-an',
    ...stackEncoderArgs(enc),
    '-bf', '0', '-g', '30',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-bsf:v', 'h264_metadata=aud=insert',
    '-f', 'h264', output,
  ]
  return new Promise((resolve, reject) => {
    const p = spawn(ff.path, args, { windowsHide: true })
    let tail = '', frames = 0
    p.stdout.on('data', (d: Buffer) => {
      const txt = d.toString()
      const f = txt.match(/frame=(\d+)/g)?.pop()
      if (f) frames = parseInt(f.split('=')[1]!, 10)
      const m = txt.match(/out_time_us=(\d+)/g)?.pop()
      if (m && info.durationSec > 0) onProgress(Math.min(0.99, parseInt(m.split('=')[1]!, 10) / 1e6 / info.durationSec))
    })
    p.stderr.on('data', (d: Buffer) => { tail = (tail + d.toString()).slice(-2000) })
    p.on('error', reject)
    p.on('close', code => (code === 0 ? resolve(frames) : reject(new Error(tail.split('\n').filter(Boolean).pop() ?? `ffmpeg exit ${code}`))))
  })
}

/** Make the stacked stream of a lyric clip (hardware encoder when it works, else CPU) */
async function makeStack(ff: FfmpegInfo, dir: string, input: string, webm: string, info: VideoInfo, limits: VideoLimits,
  onProgress: (p: number) => void): Promise<void> {
  const out  = join(dir, stackFile(webm))
  const part = `${out}.part`
  let enc = await pickEncoder(ff)
  let frames: number
  try {
    frames = await transcodeStack(ff, input, part, info, limits, enc, onProgress)
  } catch (err) {
    if (enc === 'libx264') throw err
    enc = 'libx264'
    frames = await transcodeStack(ff, input, part, info, limits, enc, onProgress)
  }
  renameSync(part, out)
  const height = Math.min(info.height || limits.maxHeight, limits.maxHeight)
  const h = height % 2 === 0 ? height : height - 1
  const w = Math.round((info.width || 1920) * h / (info.height || h) / 2) * 2
  const { offsets, keys } = indexAccessUnits(readFileSync(out))
  const st: StackInfo = { fps: info.fps > limits.maxFps + 0.5 ? limits.maxFps : (info.fps || 30), frames: offsets.length || frames, width: w, height: h, offsets, keys }
  writeFileSync(join(dir, stackInfoFile(webm)), JSON.stringify(st))
}

/** A stacked stream made before the frame index existed: add it (a quick scan) */
export function ensureStackIndex(dir: string, webm: string): void {
  const st = stackInfoOf(dir, webm)
  if (!st || st.offsets?.length) return
  try {
    const { offsets, keys } = indexAccessUnits(readFileSync(join(dir, stackFile(webm))))
    writeFileSync(join(dir, stackInfoFile(webm)), JSON.stringify({ ...st, frames: offsets.length, offsets, keys }))
  } catch { /* leave it: the player scans instead */ }
}

/**
 * A lyric clip converted before the stacked format existed: make it from the .alpha.webm, in the background,
 * one at a time with the other conversions. Returns the job (null = nothing to do / no FFmpeg).
 */
export function enqueueStack(ff: FfmpegInfo, dir: string, webm: string, limits: VideoLimits): ConvertJob | null {
  const key = `stack:${webm}`
  const known = jobs.get(key)
  if (known && known.state !== 'error') return known
  if (existsSync(join(dir, stackFile(webm)))) return null
  const job: ConvertJob = { file: key, target: stackFile(webm), state: 'queued', progress: 0, reasons: ['Video Lirik → format output halus'] }
  jobs.set(key, job)
  g.__ecQueue = (g.__ecQueue ?? Promise.resolve()).then(async () => {
    // made meanwhile (an upload's own job writes it right after its webm)
    if (existsSync(join(dir, stackFile(webm)))) { jobs.delete(key); return }
    job.state = 'converting'
    try {
      const input = join(dir, webm)
      const info = await probeVideo(ff, input)
      if (!info) throw new Error('Video tidak terbaca')
      await makeStack(ff, dir, input, webm, info, limits, p => { job.progress = p })
      job.state = 'done'; job.progress = 1
    } catch (err) {
      const part = join(dir, `${stackFile(webm)}.part`)
      if (existsSync(part)) unlinkSync(part)
      job.state = 'error'
      job.error = err instanceof Error ? err.message : String(err)
    }
  })
  return job
}

export interface ClipInfo {
  duration: number
  /** Time (s) of the last frame before the lyric starts to leave — Per slide holds here */
  hold: number
}

/**
 * How much of each frame is visible (mean alpha), small and fast. A lyric clip made in After Effects
 * usually animates in, stays, and animates out: the hold point is the end of the "fully shown" stretch.
 */
export async function analyzeClip(ff: FfmpegInfo, file: string): Promise<ClipInfo | null> {
  const { stderr } = await run(ff.path, [
    '-hide_banner', '-c:v', 'libvpx-vp9', '-i', file,
    '-vf', 'alphaextract,scale=160:-2,signalstats,metadata=print:key=lavfi.signalstats.YAVG',
    '-f', 'null', '-',
  ], 120_000)
  const frames: { t: number; a: number }[] = []
  let t = 0
  for (const line of stderr.split('\n')) {
    const pt = line.match(/pts_time:([\d.]+)/)
    if (pt) t = parseFloat(pt[1]!)
    const av = line.match(/YAVG=([\d.]+)/)
    if (av) frames.push({ t, a: parseFloat(av[1]!) })
  }
  if (!frames.length) return null
  const fps = frames.length > 1 ? (frames.length - 1) / Math.max(0.001, frames.at(-1)!.t - frames[0]!.t) : 30
  const duration = frames.at(-1)!.t + 1 / fps
  const hi = Math.max(...frames.map(f => f.a))
  const last = frames.length - 1
  // A clip can hold several phrases timed to the music; it is held where it ends, unless it ends with an
  // out-animation (fades / dissolves away): then on the last full picture before that.
  const tail = frames.filter(f => f.t >= frames[last]!.t - 2)
  const tailMax = Math.max(...tail.map(f => f.a))
  if (hi < 0.5 || frames[last]!.a >= tailMax * 0.9) return { duration, hold: frames[last]!.t }
  const tol = hi * 0.01
  let p = last
  while (p > 0 && frames[p - 1]!.a >= frames[p]!.a - tol) p--      // back through the out-animation to its peak
  let j = p
  while (j + 1 < frames.length && frames[j + 1]!.a >= frames[p]!.a - tol) j++   // end of that full picture
  return { duration, hold: frames[j]!.t }
}

/** Saved next to a converted lyric clip */
export function clipInfoOf(dir: string, file: string): ClipInfo | null {
  try { return JSON.parse(readFileSync(join(dir, `${file}.json`), 'utf8')) as ClipInfo } catch { return null }
}

/** Resolves once every queued conversion (including the one just queued) has finished */
export function conversionsSettled(): Promise<void> {
  return g.__ecQueue ?? Promise.resolve()
}

export function listJobs(): ConvertJob[] {
  return Array.from(jobs.values())
}

export function jobFor(file: string): ConvertJob | undefined {
  return jobs.get(file)
}
