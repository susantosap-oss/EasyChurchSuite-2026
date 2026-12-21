import { NextRequest, NextResponse } from 'next/server'
import { existsSync, unlinkSync } from 'fs'
import { join, basename } from 'path'
import { mediaDir, mediaKind } from '../shared'
import { dropFontReport } from '@/lib/pptFonts.server'
import { dropShowFile } from '@/lib/office.server'

/** Permanently delete one media library file */
export async function DELETE(_req: NextRequest, { params }: { params: { name: string } }) {
  const file = basename(decodeURIComponent(params.name))
  const path = join(mediaDir(), file)
  if (!mediaKind(file) || !existsSync(path)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  unlinkSync(path)
  try { dropFontReport(file) } catch { /* no notes */ }
  // A PDF made from a PPTX: the presentation kept for Slide Show PowerPoint
  if (mediaKind(file) === 'pdf') dropShowFile(mediaDir(), file)
  // A lyric clip: its hold-point notes and the stacked stream of the output player
  for (const extra of [`${path}.json`, `${path}.stack.h264`, `${path}.stack.json`]) if (existsSync(extra)) unlinkSync(extra)
  return NextResponse.json({ success: true })
}
