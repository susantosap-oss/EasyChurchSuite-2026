import { NextRequest, NextResponse } from 'next/server'
import { createWriteStream, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'fs'
import { join, basename, extname } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { mediaDir, mediaKind, mediaFileUrl, displayName, isPlayable } from './shared'
import { resolveFfmpeg, probeVideo, conversionReasons, enqueueConversion, jobFor, clipInfoOf, stackInfoOf, stackFile, enqueueStack, ensureStackIndex } from '@/lib/ffmpeg.server'
import { getServerSettings } from '@/lib/settings.server'
import { enqueueOfficeConversion } from '@/lib/office.server'
import { fontReports, type FontReport } from '@/lib/pptFonts.server'

const describe = (file: string, size: number, fonts?: Record<string, FontReport>) => ({
  file, name: displayName(file), kind: mediaKind(file), size, url: mediaFileUrl(file),
  playable: isPlayable(file), job: jobFor(file) ?? null,
  // Transparent lyric video (converted by ECS) — attached to a song as Video Lirik
  alpha: /\.alpha\.webm$/i.test(file),
  clip: /\.alpha\.webm$/i.test(file) ? clipInfoOf(mediaDir(), file) : null,
  // ...and its stacked H.264 stream for the output player (null = not made yet → the output plays the webm)
  stack: (() => {
    const st = /\.alpha\.webm$/i.test(file) ? stackInfoOf(mediaDir(), file) : null
    return st ? { url: mediaFileUrl(stackFile(file)), fps: st.fps, frames: st.frames, indexed: !!st.offsets?.length } : null
  })(),
  // PDF made from a PPTX: fonts that were lent / replaced / missing during the conversion
  fonts: fonts?.[file] ?? null,
})

/** List media library files (newest first) */
export async function GET() {
  try {
    const dir = mediaDir()
    if (!existsSync(dir)) return NextResponse.json({ files: [] })
    const fonts = (() => { try { return fontReports() } catch { return {} } })()
    const names = readdirSync(dir)
    // notes / stacked streams of lyric clips deleted by an older version (it left them behind)
    const present = new Set(names)
    for (const n of names) {
      const base = n.match(/^(.+\.alpha\.webm)\.(?:json|stack\.h264|stack\.json)$/)?.[1]
      if (base && !present.has(base) && !jobFor(base) && !names.some(x => x === `${base}.part`)) {
        try { unlinkSync(join(dir, n)) } catch { /* in use: next time */ }
      }
    }
    const files = names
      .filter(n => mediaKind(n))
      .map(n => ({ n, st: statSync(join(dir, n)) }))
      .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)
      .map(({ n, st }) => describe(n, st.size, fonts))
    for (const f of files) if (f.stack && !f.stack.indexed) ensureStackIndex(dir, f.file)
    // Lyric clips from before the stacked format: make their output stream in the background
    const ff = files.some(f => f.alpha && !f.stack) ? await resolveFfmpeg() : null
    if (ff) {
      const limits = getServerSettings().performance.video
      for (const f of files) if (f.alpha && !f.stack && !f.job) enqueueStack(ff, dir, f.file, limits)
    }
    return NextResponse.json({ files })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 503 })
  }
}

/** Upload one file as the raw request body: POST /api/media/?name=<original file name> (streamed to disk) */
export async function POST(req: NextRequest) {
  const original = basename(req.nextUrl.searchParams.get('name') ?? '')
  if (!original || !mediaKind(original)) {
    return NextResponse.json({ error: 'Format file tidak didukung' }, { status: 400 })
  }
  if (!req.body) return NextResponse.json({ error: 'File kosong' }, { status: 400 })

  const dir = mediaDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const stored = `${Date.now()}_${original.replace(/[^\w.\- ]+/g, '_')}`
  const path   = join(dir, stored)

  try {
    await pipeline(Readable.fromWeb(req.body as import('stream/web').ReadableStream), createWriteStream(path))
    const size = statSync(path).size
    let note: string | null = null

    // Presentations become PDFs (PowerPoint / LibreOffice) and then work like any uploaded PDF
    if (mediaKind(stored) === 'ppt') enqueueOfficeConversion(dir, stored)

    // Videos above the playback limits are converted to H.264 MP4 in the background
    if (mediaKind(stored) === 'video') {
      const limits = getServerSettings().performance.video
      const ff     = await resolveFfmpeg()
      const info   = ff ? await probeVideo(ff, path) : null
      const ext    = extname(stored).toLowerCase()
      if (!ff) {
        if (!isPlayable(stored)) note = 'FFmpeg tidak ditemukan — format ini tidak bisa diputar tanpa konversi'
      } else if (info?.alpha) {
        // Video Lirik (transparent): always to WebM VP9 + alpha — an H.264 MP4 would lose the transparency
        const base   = stored.replace(/^\d+_/, '').replace(/\.[^.]+$/, '')
        const height = Math.min(info.height || limits.maxHeight, limits.maxHeight)
        enqueueConversion(ff, dir, stored, `${Date.now()}_${base}-${height}p.alpha.webm`, info, limits,
          ['video transparan → WebM (Video Lirik)'], { alpha: true })
      } else if (info) {
        const reasons = conversionReasons(info, limits, ext)
        if (reasons.length && (limits.autoConvert || !isPlayable(stored))) {
          const base   = stored.replace(/^\d+_/, '').replace(/\.[^.]+$/, '')
          const height = Math.min(info.height || limits.maxHeight, limits.maxHeight)
          enqueueConversion(ff, dir, stored, `${Date.now()}_${base}-${height}p.mp4`, info, limits, reasons)
        } else if (reasons.length) {
          note = `Video berat: ${reasons.join(', ')}`
        }
      }
    }

    return NextResponse.json({ ...describe(stored, size), note })
  } catch (err) {
    if (existsSync(path)) unlinkSync(path)   // drop partial uploads
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 503 })
  }
}
