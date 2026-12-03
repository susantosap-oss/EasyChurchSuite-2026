import { NextRequest, NextResponse } from 'next/server'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { getPresenterDb, getDataDir } from '@/lib/db.server'
import { invalidateSpellDict } from '@/lib/spell/spell.server'

export async function GET() {
  try {
    const db = getPresenterDb() as unknown as import('better-sqlite3').Database
    const songs = db.prepare(`
      SELECT id, title, artist, settings FROM songs ORDER BY title COLLATE NOCASE
    `).all() as { id: number; title: string; artist: string; settings: string | null }[]

    const result = songs.map(song => {
      const slides = (db.prepare(`
        SELECT id, slide_order, label, lyrics FROM song_slides
        WHERE song_id = ? ORDER BY slide_order
      `).all(song.id)) as { id: number; slide_order: number; label: string; lyrics: string }[]
      return { ...song, settings: song.settings ? JSON.parse(song.settings) : null, slides }
    })

    return NextResponse.json({ songs: result })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 503 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = getPresenterDb() as unknown as import('better-sqlite3').Database
    const body = await req.json() as {
      title: string
      artist?: string
      slides: Array<{ label: string; lyrics: string }>
      /** Set once the operator saw that the title already exists: save it as a second song anyway */
      allowDuplicate?: boolean
    }

    const { title, artist, slides } = body
    if (!title?.trim()) return NextResponse.json({ error: 'Title required' }, { status: 400 })
    if (!slides?.length) return NextResponse.json({ error: 'Slides required' }, { status: 400 })

    // Same title already in the library → let the operator choose (Timpa / simpan sebagai lagu baru)
    if (!body.allowDuplicate) {
      const key = title.trim().toLowerCase()
      const dup = (db.prepare('SELECT id, title, artist FROM songs').all() as { id: number; title: string; artist: string }[])
        .find(s => s.title.trim().toLowerCase() === key)
      if (dup) return NextResponse.json({ duplicate: dup }, { status: 409 })
    }

    const result = db.prepare(
      'INSERT INTO songs(title, artist) VALUES (?, ?)'
    ).run(title.trim(), (artist ?? '').trim())

    const songId = result.lastInsertRowid as number

    const insertSlide = db.prepare(
      'INSERT INTO song_slides(song_id, slide_order, label, lyrics) VALUES (?, ?, ?, ?)'
    )

    const insertAll = db.transaction(() => {
      slides.forEach((slide, i) => {
        insertSlide.run(songId, i + 1, slide.label || `Slide ${i + 1}`, slide.lyrics)
      })
    })
    insertAll()
    invalidateSpellDict()

    return NextResponse.json({ id: songId, success: true })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 503 })
  }
}

/**
 * Delete every song (Import → "Hapus semua lagu"), e.g. to import a clean copy again.
 * The whole database is backed up first to <data>/backups/. Bible, scenes, backgrounds and the
 * church spelling dictionary are not touched.
 */
export async function DELETE() {
  try {
    const db = getPresenterDb() as unknown as import('better-sqlite3').Database
    const dir = join(getDataDir(), 'backups')
    mkdirSync(dir, { recursive: true })
    const stamp  = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
    const backup = join(dir, `easy_bible-${stamp}-sebelum-hapus-lagu.db`)
    await db.backup(backup)

    const count = (db.prepare('SELECT COUNT(*) AS n FROM songs').get() as { n: number }).n
    db.transaction(() => {
      db.prepare('DELETE FROM song_slides').run()
      db.prepare('DELETE FROM songs').run()
    })()
    invalidateSpellDict()
    return NextResponse.json({ success: true, deleted: count, backup })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 503 })
  }
}
