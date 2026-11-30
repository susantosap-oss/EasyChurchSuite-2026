import { NextRequest, NextResponse } from 'next/server'
import { getPresenterDb } from '@/lib/db.server'

type Db = import('better-sqlite3').Database
const db = () => getPresenterDb() as unknown as Db

/** Save presenter defaults (background, text style, playlist…) of a Mandarin song */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = Number(params.id)
    const body = await req.json() as { settings?: unknown; title?: string }
    const conn = db()
    if (body.settings !== undefined) {
      conn.prepare(`UPDATE songs_zh SET settings = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?`)
        .run(body.settings == null ? null : JSON.stringify(body.settings), id)
    }
    if (body.title?.trim()) {
      conn.prepare(`UPDATE songs_zh SET title = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?`)
        .run(body.title.trim(), id)
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = Number(params.id)
    const conn = db()
    conn.transaction(() => {
      conn.prepare('DELETE FROM songs_zh_slides WHERE song_id = ?').run(id)
      conn.prepare('DELETE FROM songs_zh WHERE id = ?').run(id)
    })()
    return NextResponse.json({ success: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}
