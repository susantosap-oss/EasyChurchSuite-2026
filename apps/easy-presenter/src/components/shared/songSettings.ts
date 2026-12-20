import type { ServiceItem, SongSettings, SongArrangement } from '../types'
import { songIdOf, songSettingsOf } from '../types'

/** Save an item's presenter settings as the default for its song in the database */
export async function saveSongSettings(item: ServiceItem): Promise<void> {
  const zh = !!item.songZhId
  const id = item.songZhId ?? songIdOf(item)
  if (!id) throw new Error('Lagu ini belum ada di database')
  const res = await fetch(zh ? `/api/songs-zh/${id}/` : `/api/songs/${id}/`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings: songSettingsOf(item) }),
  })
  const data = await res.json() as { error?: string }
  if (!res.ok || data.error) throw new Error(data.error ?? 'Gagal menyimpan setting lagu')
  // Let the song library refresh its cached defaults
  window.dispatchEvent(new CustomEvent<SongSettingsSavedDetail>(SONG_SETTINGS_SAVED, {
    detail: { songId: id, zh, settings: songSettingsOf(item) },
  }))
}

export const SONG_SETTINGS_SAVED = 'easychurch:song-settings-saved'
/** zh = the id is a Mandarin song (songs_zh), not songs */
export interface SongSettingsSavedDetail { songId: number; zh?: boolean; settings: SongSettings }

/** Save settings of every DB song in a service; returns how many were saved */
export async function saveAllSongSettings(items: ServiceItem[]): Promise<number> {
  // The last occurrence wins when a song appears twice in the service
  const bySong = new Map<string, ServiceItem>()
  for (const item of items) {
    const id = songIdOf(item)
    if (id) bySong.set(`id:${id}`, item)
    if (item.songZhId) bySong.set(`zh:${item.songZhId}`, item)
  }
  await Promise.all(Array.from(bySong.values()).map(saveSongSettings))
  return bySong.size
}

/** Apply saved song defaults to a freshly created service item */
export function applySongSettings(item: ServiceItem, settings: SongSettings | null | undefined): ServiceItem {
  if (!settings) return item
  return {
    ...item,
    background:      settings.background ?? item.background,
    textStyle:       settings.animation
      ? { ...item.textStyle, ...settings.textStyle, animation: settings.animation }
      : settings.textStyle ? { ...item.textStyle, ...settings.textStyle } : item.textStyle,
    groupAnimations: settings.groupAnimations,
    bgPlaylist:      settings.bgPlaylist,
    activeBgId:      settings.activeBgId,
    lyricVideo:      settings.lyricVideo,
    arrangements:    settings.arrangements,
    arrangementId:   settings.defaultArrangementId,
    defaultArrangementId: settings.defaultArrangementId,
  }
}

/** Where a song lives in the database (songs or songs_zh) */
export interface SongRef { id: number; zh: boolean }

export function songRefOf(item: ServiceItem): SongRef | null {
  if (item.songZhId) return { id: item.songZhId, zh: true }
  const id = songIdOf(item)
  return id ? { id, zh: false } : null
}

export const SONG_ARRANGEMENTS_SAVED = 'easychurch:song-arrangements-saved'
export interface SongArrangementsSavedDetail { songId: number; zh: boolean; arrangements: SongArrangement[]; defaultArrangementId?: string }

/** Save a song's arrangements (only these two keys of songs.settings change) */
export async function saveSongArrangements(ref: SongRef, arrangements: SongArrangement[], defaultArrangementId?: string): Promise<void> {
  const res = await fetch(ref.zh ? `/api/songs-zh/${ref.id}/` : `/api/songs/${ref.id}/`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ arrangements: { list: arrangements, defaultId: defaultArrangementId ?? null } }),
  })
  const data = await res.json() as { error?: string }
  if (!res.ok || data.error) throw new Error(data.error ?? 'Gagal menyimpan arrangement')
  window.dispatchEvent(new CustomEvent<SongArrangementsSavedDetail>(SONG_ARRANGEMENTS_SAVED, {
    detail: { songId: ref.id, zh: ref.zh, arrangements, defaultArrangementId },
  }))
}

/** Library cache: presenter settings were saved — keep the song's arrangements */
export function mergeSavedSettings(old: SongSettings | null | undefined, next: SongSettings): SongSettings {
  return { ...next, arrangements: old?.arrangements, defaultArrangementId: old?.defaultArrangementId }
}

/** Library cache: arrangements were saved */
export function withArrangements(old: SongSettings | null | undefined, d: SongArrangementsSavedDetail): SongSettings {
  return { ...(old ?? {}), arrangements: d.arrangements, defaultArrangementId: d.defaultArrangementId } as SongSettings
}
