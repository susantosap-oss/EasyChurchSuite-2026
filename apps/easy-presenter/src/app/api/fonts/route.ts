import { NextRequest, NextResponse } from 'next/server'
import { execFile } from 'child_process'
import { existsSync, unlinkSync, writeFileSync } from 'fs'
import { join, basename } from 'path'
import {
  churchFontDir, fontLibrary, fontNames, missingFontLog, pruneFontLog, FONT_FILE,
} from '@/lib/pptFonts.server'

/** Fonts for PPTX → PDF: shipped families, the church's own font files, and fonts presentations lacked */
export async function GET() {
  try {
    await pruneFontLog()
    const lib = fontLibrary()
    const family = (names: string[]) => names[0] ?? ''
    const bundled = [...new Set(lib.filter(f => f.source === 'bundled').map(f => family(f.names).replace(/ (Thin|ExtraLight|Light|Medium|SemiBold|ExtraBold|Black)$/, '')))].sort()
    const church  = lib.filter(f => f.source === 'church').map(f => ({ file: basename(f.file), name: f.names.find(n => /\s/.test(n)) ?? family(f.names) }))
    return NextResponse.json({ dir: churchFontDir(), bundled, church, missing: missingFontLog().slice(0, 40) })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}

/**
 * POST /api/fonts/?name=<file.ttf> with the file as body → added to the church font folder.
 * POST /api/fonts/?open=1 → open that folder in Explorer (the server runs on this PC).
 */
export async function POST(req: NextRequest) {
  const dir = churchFontDir()
  if (req.nextUrl.searchParams.get('open')) {
    if (process.platform === 'win32') execFile('explorer.exe', [dir], () => {})
    return NextResponse.json({ success: true, dir })
  }
  const name = basename(req.nextUrl.searchParams.get('name') ?? '').replace(/[^\w.\- ]+/g, '_')
  if (!FONT_FILE.test(name)) return NextResponse.json({ error: 'Hanya file font .ttf / .otf' }, { status: 400 })
  const buf = Buffer.from(await req.arrayBuffer())
  const names = fontNames(buf)
  if (!names.length) return NextResponse.json({ error: `${name}: bukan file font yang bisa dibaca` }, { status: 400 })
  writeFileSync(join(dir, name), buf)
  return NextResponse.json({ success: true, file: name, names })
}

/** DELETE /api/fonts/?file=<name> — remove a font from the church folder */
export async function DELETE(req: NextRequest) {
  const file = basename(req.nextUrl.searchParams.get('file') ?? '')
  const path = join(churchFontDir(), file)
  if (!FONT_FILE.test(file) || !existsSync(path)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  unlinkSync(path)
  return NextResponse.json({ success: true })
}
