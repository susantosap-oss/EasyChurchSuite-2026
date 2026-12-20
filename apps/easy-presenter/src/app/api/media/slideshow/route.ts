import { NextRequest, NextResponse } from 'next/server'
import { basename } from 'path'
import { mediaDir } from '../shared'
import { showFileFor } from '@/lib/office.server'
import { planFonts } from '@/lib/pptFonts.server'
import { lendFonts, unlendFonts } from '@/lib/officeFonts.server'

// Slide Show PowerPoint: the presentation kept next to a library PDF, played by PowerPoint itself
// (animations per click). The Electron main process runs the show; this route only finds the file and
// lends the fonts it needs that this PC lacks (shipped / church fonts) for as long as the show runs.

const g = globalThis as typeof globalThis & { __ecShowFonts?: Map<string, string[]> }
const lent = (g.__ecShowFonts ??= new Map())

/** GET /api/media/slideshow/?file=<pdf> → { available } */
export async function GET(req: NextRequest) {
  const file = basename(req.nextUrl.searchParams.get('file') ?? '')
  return NextResponse.json({ available: !!file && !!showFileFor(mediaDir(), file) })
}

/** POST { action: 'prepare' | 'release', file } */
export async function POST(req: NextRequest) {
  const { action, file: raw } = await req.json() as { action?: string; file?: string }
  const file = basename(raw ?? '')
  if (!file) return NextResponse.json({ error: 'file?' }, { status: 400 })

  if (action === 'release') {
    const fonts = lent.get(file)
    lent.delete(file)
    if (fonts?.length) await unlendFonts(fonts)
    return NextResponse.json({ success: true })
  }

  const path = showFileFor(mediaDir(), file)
  if (!path) {
    return NextResponse.json({
      error: 'File PowerPoint aslinya tidak tersimpan (diupload sebelum fitur ini ada, atau diupload sebagai PDF). Upload ulang file PPTX-nya.',
    }, { status: 404 })
  }
  const plan = await planFonts(path).catch(() => null)
  const files = plan?.files ?? []
  if (files.length && !lent.has(file)) { await lendFonts(files); lent.set(file, files) }
  return NextResponse.json({ path, replace: plan?.report.replaced ?? [] })
}
