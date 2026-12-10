import { join } from 'path'
import { getDataDir, getPresenterDb } from '@/lib/db.server'
import type { PropDef } from '@/lib/props'

export type Db = import('better-sqlite3').Database
export const db = () => getPresenterDb() as unknown as Db

/** Uploaded prop images (data/props) — separate from the Media library so they are never listed / deleted there */
export function propsDir(): string {
  return join(getDataDir(), 'props')
}

export const PROP_IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
}

/** Fields kept in the data column (name / kind / is_logo have their own columns) */
export function propData(p: Partial<PropDef>): string {
  const { id: _id, name: _n, kind: _k, isLogo: _l, ...rest } = p
  return JSON.stringify(rest)
}
