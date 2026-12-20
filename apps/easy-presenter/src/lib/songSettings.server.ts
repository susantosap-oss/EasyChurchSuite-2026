// songs.settings / songs_zh.settings writes. Presenter settings and arrangements share the one JSON
// column but are saved from different places, so neither may wipe the other.
import { withSongAnimation, type SongAnimation } from './songAnimation'

type Db = import('better-sqlite3').Database

const ARRANGEMENT_KEYS = ['arrangements', 'defaultArrangementId'] as const

export interface SettingsBody {
  /** Presenter defaults (null = clear them); arrangements already stored are kept */
  settings?: unknown
  /** Replace the song's arrangements only */
  arrangements?: { list: unknown[]; defaultId?: string | null }
  /** The song's text animation only (Edit Lagu); the rest of the settings stay */
  animation?: SongAnimation
  /** The song's Video Lirik only (null = detach); the rest of the settings stay */
  lyricVideo?: unknown
}

/**
 * Apply a settings / arrangements write to one song. Returns false when the song does not exist,
 * null when the body has neither field.
 */
export function writeSongSettings(db: Db, table: 'songs' | 'songs_zh', id: number, body: SettingsBody): boolean | null {
  if (body.settings === undefined && body.arrangements === undefined && body.animation === undefined && body.lyricVideo === undefined) return null
  const row = db.prepare(`SELECT settings FROM ${table} WHERE id = ?`).get(id) as { settings: string | null } | undefined
  if (!row) return false

  let old: Record<string, unknown> = {}
  try { old = row.settings ? JSON.parse(row.settings) as Record<string, unknown> : {} } catch { /* broken JSON → start fresh */ }

  let next: Record<string, unknown> | null
  if (body.settings !== undefined) {
    // New presenter defaults; the song's arrangements stay
    next = body.settings && typeof body.settings === 'object' ? { ...(body.settings as Record<string, unknown>) } : null
    const kept = Object.fromEntries(ARRANGEMENT_KEYS.filter(k => old[k] !== undefined).map(k => [k, old[k]]))
    if (Object.keys(kept).length) next = { ...(next ?? {}), ...kept }
  } else {
    next = { ...old }
  }

  if (body.arrangements !== undefined) {
    const list = Array.isArray(body.arrangements.list) ? body.arrangements.list : []
    next = { ...(next ?? {}) }
    if (list.length) next.arrangements = list
    else delete next.arrangements
    if (list.length && body.arrangements.defaultId) next.defaultArrangementId = body.arrangements.defaultId
    else delete next.defaultArrangementId
  }

  if (body.animation && typeof body.animation === 'object') {
    next = withSongAnimation(next ?? {}, { all: body.animation.all ?? null, groups: body.animation.groups ?? null })
  }

  if (body.lyricVideo !== undefined) {
    next = { ...(next ?? {}) }
    if (body.lyricVideo && typeof body.lyricVideo === 'object') next.lyricVideo = body.lyricVideo
    else delete next.lyricVideo
  }

  const json = next && Object.keys(next).length ? JSON.stringify(next) : null
  db.prepare(`UPDATE ${table} SET settings = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?`).run(json, id)
  return true
}
