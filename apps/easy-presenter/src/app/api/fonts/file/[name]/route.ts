import { NextRequest, NextResponse } from 'next/server'
import { join, basename } from 'path'
import { serveFile } from '@/lib/fileServe'
import { bundledFontDir } from '@/lib/pptFonts.server'

const FONT_MIME: Record<string, string> = { '.ttf': 'font/ttf', '.otf': 'font/otf' }

/** Serve a free font shipped with the app (e.g. Inter for Bible verses) — used by @font-face in globals.css */
export async function GET(req: NextRequest, { params }: { params: { name: string } }) {
  const dir = bundledFontDir()
  if (!dir) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return serveFile(req, join(dir, basename(decodeURIComponent(params.name))), FONT_MIME)
}
