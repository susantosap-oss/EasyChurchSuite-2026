import { NextRequest, NextResponse } from 'next/server'
import { execFile } from 'child_process'
import { existsSync, mkdirSync, readFileSync, statSync } from 'fs'
import { join, basename } from 'path'
import { resolveFfmpeg } from '@/lib/ffmpeg.server'
import { backgroundsDir, bgKind } from '../../shared'

/**
 * Small JPEG still of a background video, for library grids and pickers.
 *
 * Every <video> element holds a decoder (often on the GPU). A library with many videos opened
 * in two grids at once (center panel + Settings picker) exhausted that on low-end church PCs
 * and the whole operator window went black. Grids now show this picture instead.
 *
 * Cached next to the backgrounds in `.thumbs/`. Generated one at a time so opening a full
 * library does not start dozens of FFmpeg processes together.
 */

const g = globalThis as typeof globalThis & { __ecThumbQueue?: Promise<unknown> }

function makeThumb(ffmpeg: string, src: string, out: string): Promise<boolean> {
  return new Promise(resolve => {
    execFile(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-ss', '0.5', '-i', src,
      '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '5',
      out,
    ], { timeout: 20_000, windowsHide: true }, err => resolve(!err && existsSync(out)))
  })
}

function queued<T>(task: () => Promise<T>): Promise<T> {
  const run = (g.__ecThumbQueue ?? Promise.resolve()).then(task, task)
  g.__ecThumbQueue = run.catch(() => undefined)
  return run
}

export async function GET(_req: NextRequest, { params }: { params: { name: string } }) {
  const name = basename(decodeURIComponent(params.name))
  const src  = join(backgroundsDir(), name)
  if (bgKind(name) !== 'video' || !existsSync(src)) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const dir = join(backgroundsDir(), '.thumbs')
  const out = join(dir, `${name}.jpg`)
  const fresh = () => existsSync(out) && statSync(out).mtimeMs >= statSync(src).mtimeMs

  if (!fresh()) {
    const ff = await resolveFfmpeg()
    if (!ff) return NextResponse.json({ error: 'FFmpeg not found' }, { status: 404 })
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const ok = await queued(() => (fresh() ? Promise.resolve(true) : makeThumb(ff.path, src, out)))
    if (!ok) return NextResponse.json({ error: 'Thumbnail failed' }, { status: 404 })
  }

  return new NextResponse(readFileSync(out), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-cache' },
  })
}
