import { NextRequest, NextResponse } from 'next/server'
import { getPresenterDb } from '@/lib/db.server'
import type { ZhRow } from '@/lib/mandarin'

type Db = import('better-sqlite3').Database
const db = () => getPresenterDb() as unknown as Db

export interface ZhSongRecord {
  id: number
  title: string
  source: string | null
  settings: unknown
  slides: { label: string; rows: ZhRow[] }[]
}

/** All Mandarin songs with their slides */
export async function GET() {
  try {
    const conn = db()
    const songs = conn.prepare('SELECT id, title, source, settings FROM songs_zh ORDER BY title COLLATE NOCASE')
      .all() as { id: number; title: string; source: string | null; settings: string | null }[]
    const slides = conn.prepare('SELECT song_id, label, rows FROM songs_zh_slides ORDER BY song_id, slide_order')
      .all() as { song_id: number; label: string | null; rows: string }[]
    const bySong = new Map<number, ZhSongRecord['slides']>()
    for (const s of slides) {
      const list = bySong.get(s.song_id) ?? []
      list.push({ label: s.label ?? `Slide ${list.length + 1}`, rows: JSON.parse(s.rows) as ZhRow[] })
      bySong.set(s.song_id, list)
    }
    const result: ZhSongRecord[] = songs.map(s => ({
      ...s, settings: s.settings ? JSON.parse(s.settings) : null, slides: bySong.get(s.id) ?? [],
    }))
    return NextResponse.json({ songs: result })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}

/**
 * Save imported songs. A song whose title already exists follows its `onDuplicate`: 'replace'
 * (default — lyrics only, its saved presenter settings stay, so a fixed file can be imported again)
 * or 'skip' (the old song stays untouched).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as {
      songs: { title: string; source?: string; onDuplicate?: 'skip' | 'replace'; slides: { label: string; rows: ZhRow[] }[] }[]
    }
    const list = (body.songs ?? []).filter(s => s.title?.trim() && s.slides?.length)
    if (!list.length) return NextResponse.json({ error: 'Tidak ada lagu untuk disimpan' }, { status: 400 })

    const conn = db()
    const find   = conn.prepare('SELECT id FROM songs_zh WHERE title = ? COLLATE NOCASE')
    const insert = conn.prepare('INSERT INTO songs_zh(title, source) VALUES (?, ?)')
    const touch  = conn.prepare(`UPDATE songs_zh SET source = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?`)
    const clear  = conn.prepare('DELETE FROM songs_zh_slides WHERE song_id = ?')
    const addSl  = conn.prepare('INSERT INTO songs_zh_slides(song_id, slide_order, label, rows) VALUES (?, ?, ?, ?)')

    let added = 0, replaced = 0, skipped = 0
    conn.transaction(() => {
      for (const s of list) {
        const title = s.title.trim()
        const old = find.get(title) as { id: number } | undefined
        let id: number
        if (old && s.onDuplicate === 'skip') { skipped++; continue }
        if (old) { id = old.id; touch.run(s.source ?? null, id); clear.run(id); replaced++ }
        else { id = Number(insert.run(title, s.source ?? null).lastInsertRowid); added++ }
        s.slides.forEach((sl, i) => addSl.run(id, i + 1, sl.label || `Slide ${i + 1}`,
          JSON.stringify(sl.rows.map(r => ({ zh: r.zh ?? '', py: r.py ?? '', id: r.id ?? '' })))))
      }
    })()
    return NextResponse.json({ success: true, added, replaced, skipped })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}
