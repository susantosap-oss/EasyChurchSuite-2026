'use client'

import { useCallback, useEffect, useState } from 'react'
import type { PropDef } from '@/lib/props'

/** Props library (Pustaka Props) from the database, plus the CRUD calls the Props panel uses */
export function useProps() {
  const [props, setProps] = useState<PropDef[]>([])
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    try {
      const d = await fetch('/api/props/').then(r => r.json() as Promise<{ props?: PropDef[]; error?: string }>)
      if (d.error) throw new Error(d.error)
      setProps(d.props ?? [])
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => { void reload() }, [reload])

  const call = async (url: string, method: string, body?: unknown) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    const d = await res.json() as { prop?: PropDef; error?: string }
    if (!res.ok || d.error) throw new Error(d.error ?? 'Gagal menyimpan props')
    await reload()
    return d.prop
  }

  return {
    props, error, reload,
    create: (prop: Omit<PropDef, 'id'>) => call('/api/props/', 'POST', { prop }),
    update: (prop: PropDef) => call(`/api/props/${prop.id}/`, 'PUT', { prop }),
    move:   (id: string, move: 1 | -1) => call(`/api/props/${id}/`, 'PUT', { move }),
    remove: (id: string) => call(`/api/props/${id}/`, 'DELETE'),
  }
}

export type PropsApi = ReturnType<typeof useProps>

/** Upload a prop image (same raw-body upload as the Media library) → its URL */
export async function uploadPropImage(file: File): Promise<string> {
  const res = await fetch(`/api/props/upload/?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file })
  const d = await res.json() as { url?: string; error?: string }
  if (!res.ok || !d.url) throw new Error(d.error ?? 'Upload gagal')
  return d.url
}
