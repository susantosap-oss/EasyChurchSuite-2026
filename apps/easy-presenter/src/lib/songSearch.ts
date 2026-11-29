// Song Library search: by title / artist, and by a phrase from the lyrics. Pure — no React here.

export interface SearchableSong {
  id: number
  title: string
  artist: string
  slides: Array<{ label: string; lyrics: string }>
}

/** Where a lyric match was found: the whole slide, and which of its lines hold the match */
export interface LyricHit { label: string; lines: string[]; matched: number[] }

export interface SongMatch<T> { song: T; hit: LyricHit | null }

/**
 * Lower case, no accents, punctuation → space, single spaces ("Kau-lah  Raja!" → "kau lah raja").
 * Apostrophes and invisible characters (zero-width space, BOM — common in imported EasyWorship
 * songs) are dropped instead, so "S'perti" = "sperti" and a hidden character never splits a word.
 */
export function normalizeSearch(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[\p{Cf}'’‘`´]/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

const compact = (s: string) => s.replace(/ /g, '')

interface IndexedSong<T> {
  song: T
  title: string
  artist: string
  /** Title without spaces: "kudaki" finds "Ku Daki-Daki" */
  titleCompact: string
  /** Normalized lyrics per slide — lines joined, so a phrase may run across a line break */
  slides: string[]
}

export type SongIndex<T> = IndexedSong<T>[]

/** Build once per song list (normalizing thousands of lyrics on every keystroke is slow on old PCs) */
export function buildSongIndex<T extends SearchableSong>(songs: T[]): SongIndex<T> {
  return songs.map(song => {
    const title = normalizeSearch(song.title)
    return {
      song,
      title,
      artist: normalizeSearch(song.artist),
      titleCompact: compact(title),
      slides: song.slides.map(s => normalizeSearch(s.lyrics)),
    }
  })
}

/** Lyric phrases only from this length on — "a" or "ku" would match nearly every song */
const MIN_LYRIC_QUERY = 3

/** The whole slide, with the lines that contain the match (a phrase may span several lines) */
function hitOf(song: SearchableSong, slideIdx: number, q: string, words: string[]): LyricHit {
  const slide = song.slides[slideIdx]!
  const lines = slide.lyrics.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const norm  = lines.map(normalizeSearch)
  let matched: number[] = []
  // Exact phrase: the run of consecutive lines it starts and ends in
  for (let i = 0; i < norm.length && !matched.length; i++) {
    let joined = ''
    for (let j = i; j < norm.length; j++) {
      joined = joined ? `${joined} ${norm[j]}` : norm[j]!
      if (joined.includes(q)) {
        // Shrink from the left: the phrase may not need line i
        matched = Array.from({ length: j - i + 1 }, (_, k) => i + k)
        break
      }
    }
  }
  if (matched.length > 1) {
    // Drop leading lines the phrase does not reach into
    while (matched.length > 1 && norm.slice(matched[1]!, matched.at(-1)! + 1).join(' ').includes(q)) matched.shift()
  }
  // Loose match (words in any order): every line holding one of the words
  if (!matched.length) matched = norm.flatMap((l, i) => (words.some(w => l.includes(w)) ? [i] : []))
  return { label: slide.label, lines, matched }
}

/**
 * Ranking: title starts with the query → title contains it → artist → the exact phrase in the
 * lyrics → all the words somewhere in one slide (any order, so a half-remembered line still works).
 * Within a rank the library order (A–Z) is kept.
 */
export function searchSongs<T extends SearchableSong>(index: SongIndex<T>, query: string): SongMatch<T>[] {
  const q = normalizeSearch(query)
  if (!q) return index.map(e => ({ song: e.song, hit: null }))
  const words = q.split(' ')
  const qc = compact(q)
  const lyricSearch = q.length >= MIN_LYRIC_QUERY

  const ranked: { rank: number; order: number; match: SongMatch<T> }[] = []
  index.forEach((e, order) => {
    let rank = -1
    let hit: LyricHit | null = null
    if (e.title.startsWith(q) || e.titleCompact.startsWith(qc)) rank = 0
    else if (e.title.includes(q) || e.titleCompact.includes(qc) || words.every(w => e.title.includes(w))) rank = 1
    else if (e.artist.includes(q)) rank = 2
    else if (lyricSearch) {
      const exact = e.slides.findIndex(s => s.includes(q))
      if (exact >= 0) { rank = 3; hit = hitOf(e.song, exact, q, words) }
      else if (words.length > 1) {
        const loose = e.slides.findIndex(s => words.every(w => s.includes(w)))
        if (loose >= 0) { rank = 4; hit = hitOf(e.song, loose, q, words) }
      }
    }
    if (rank >= 0) ranked.push({ rank, order, match: { song: e.song, hit } })
  })
  ranked.sort((a, b) => a.rank - b.rank || a.order - b.order)
  return ranked.map(r => r.match)
}
