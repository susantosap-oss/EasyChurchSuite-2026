import { join, extname } from 'path'
import { getDataDir } from '@/lib/db.server'
import { MEDIA_MIME } from '@/lib/fileServe'
import { CONVERT_ONLY_EXT } from '@/lib/ffmpeg.server'

export type MediaKind = 'image' | 'video' | 'pdf' | 'ppt' | 'audio'

/** Media library files (left panel → Media), stored in data/media */
export function mediaDir(): string {
  return join(getDataDir(), 'media')
}

export const MEDIA_LIB_MIME: Record<string, string> = {
  ...MEDIA_MIME,
  '.pdf': 'application/pdf',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // Songs: played as background music on the operator PC (not shown on the output)
  // Video Lirik stacked stream (output player reads it with fetch; never listed — mediaKind ignores it)
  '.h264': 'application/octet-stream', '.json': 'application/json',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
}

const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.ogg'])

export function mediaKind(name: string): MediaKind | null {
  const ext = extname(name).toLowerCase()
  if (ext === '.pdf') return 'pdf'
  if (ext === '.ppt' || ext === '.pptx') return 'ppt'
  if (AUDIO_EXT.has(ext)) return 'audio'
  if (CONVERT_ONLY_EXT.has(ext)) return 'video'
  const mime = MEDIA_MIME[ext]
  if (!mime) return null
  return mime.startsWith('video/') ? 'video' : 'image'
}

/** Video the browser can play as uploaded (convert-only containers need FFmpeg first) */
export function isPlayable(name: string): boolean {
  return !CONVERT_ONLY_EXT.has(extname(name).toLowerCase())
}

// No trailing slash: with trailingSlash=true Next redirects paths ending in a file extension
export function mediaFileUrl(file: string): string {
  return `/api/media/file/${encodeURIComponent(file)}`
}

/** Display name: stored as "<timestamp>_<original>" */
export function displayName(file: string): string {
  return file.replace(/^\d+_/, '')
}
