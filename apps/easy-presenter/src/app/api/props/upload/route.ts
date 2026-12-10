import { NextRequest, NextResponse } from 'next/server'
import { createWriteStream, existsSync, mkdirSync, unlinkSync } from 'fs'
import { join, basename, extname } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import { propFileUrl } from '@/lib/props'
import { propsDir, PROP_IMAGE_MIME } from '../shared'

/** Upload a prop image as the raw request body: POST /api/props/upload/?name=<file name> (same as the Media upload) */
export async function POST(req: NextRequest) {
  const original = basename(req.nextUrl.searchParams.get('name') ?? '')
  if (!original || !PROP_IMAGE_MIME[extname(original).toLowerCase()]) {
    return NextResponse.json({ error: 'Pakai gambar PNG / WebP / GIF / JPG / SVG' }, { status: 400 })
  }
  if (!req.body) return NextResponse.json({ error: 'File kosong' }, { status: 400 })
  const dir = propsDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const stored = `${Date.now()}_${original.replace(/[^\w.\- ]+/g, '_')}`
  const path = join(dir, stored)
  try {
    await pipeline(Readable.fromWeb(req.body as import('stream/web').ReadableStream), createWriteStream(path))
    return NextResponse.json({ file: stored, url: propFileUrl(stored) })
  } catch (err) {
    if (existsSync(path)) unlinkSync(path)
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}
