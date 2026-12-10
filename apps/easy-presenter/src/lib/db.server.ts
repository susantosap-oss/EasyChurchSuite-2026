// Server-only module — never import from client components
import Database from 'better-sqlite3'
import { existsSync } from 'fs'
import { resolve, join, dirname } from 'path'
import type { DbInstance } from '@easychurch/db'

function resolveDbPath(): string {
  if (process.env.DB_PATH) return resolve(process.env.DB_PATH)
  const candidates = [
    join(process.cwd(), '../../data/easy_bible.db'),
    join(process.cwd(), '../data/easy_bible.db'),
    join(process.cwd(), 'data/easy_bible.db'),
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return candidates[0]!
}

let _db: DbInstance | null = null

/** Directory next to the database for persisted files (uploaded backgrounds, …) */
export function getDataDir(): string {
  return dirname(resolveDbPath())
}

// Additive migrations for databases created before a column existed
function migrate(db: Database.Database) {
  const songCols = db.prepare('PRAGMA table_info(songs)').all() as { name: string }[]
  if (songCols.length && !songCols.some(c => c.name === 'settings')) {
    db.exec('ALTER TABLE songs ADD COLUMN settings TEXT')
  }
  // Church dictionary for the lyric spell checker (words marked "correct" by the operator)
  db.exec(`CREATE TABLE IF NOT EXISTS spell_words (
    word     TEXT PRIMARY KEY,
    added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  )`)
  // Mandarin songs (汉字 + pinyin + Indonesia) — their own tables, so clearing / re-importing the
  // Indonesian song library never touches them (docs/IDE-LAGU-MANDARIN.md)
  db.exec(`CREATE TABLE IF NOT EXISTS songs_zh (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT NOT NULL,
    source     TEXT,                         -- imported file name
    settings   TEXT,                         -- JSON presenter defaults, like songs.settings
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS songs_zh_slides (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    song_id     INTEGER NOT NULL REFERENCES songs_zh(id) ON DELETE CASCADE,
    slide_order INTEGER NOT NULL,
    label       TEXT,
    rows        TEXT NOT NULL,               -- JSON [{ zh, py, id }]
    UNIQUE(song_id, slide_order)
  )`)
  // Props library (logo / text / lower third over the slide) — src/lib/props.ts
  db.exec(`CREATE TABLE IF NOT EXISTS presenter_props (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    kind       TEXT NOT NULL,                -- image | text | lowerThird
    is_logo    INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    data       TEXT,                         -- JSON PropDef fields (position, size, fade, text, …)
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
  )`)
}

export function getPresenterDb(): DbInstance {
  if (_db) return _db
  const dbPath = resolveDbPath()
  if (!existsSync(dbPath)) {
    throw new Error(
      `[EasyChurch Suite] Database not found at ${dbPath}.\n` +
      `Run: pnpm db:seed-demo  to create the demo database.`
    )
  }
  _db = new Database(dbPath) as unknown as DbInstance
  ;(_db as unknown as Database.Database).pragma('journal_mode = WAL')
  ;(_db as unknown as Database.Database).pragma('foreign_keys = ON')
  ;(_db as unknown as Database.Database).pragma('cache_size = -16000')
  migrate(_db as unknown as Database.Database)
  return _db
}
