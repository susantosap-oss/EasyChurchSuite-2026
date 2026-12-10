import { NextRequest, NextResponse } from 'next/server'
import { propFromRow, type PropDef } from '@/lib/props'
import { db, propData } from './shared'

export const dynamic = 'force-dynamic'

type Row = { id: number; name: string; kind: string; is_logo: number; data: string | null }

/** Props library in the operator's order */
export async function GET() {
  try {
    const rows = db().prepare('SELECT id, name, kind, is_logo, data FROM presenter_props ORDER BY sort_order, id').all() as Row[]
    return NextResponse.json({ props: rows.map(propFromRow) })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}

/** New prop: { prop: Omit<PropDef, 'id'> } → { prop } */
export async function POST(req: NextRequest) {
  try {
    const { prop } = await req.json() as { prop?: Partial<PropDef> }
    if (!prop?.kind || !prop.name?.trim()) return NextResponse.json({ error: 'Nama dan jenis wajib diisi' }, { status: 400 })
    const conn = db()
    const next = (conn.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM presenter_props').get() as { n: number }).n
    const r = conn.prepare('INSERT INTO presenter_props(name, kind, is_logo, sort_order, data) VALUES (?, ?, ?, ?, ?)')
      .run(prop.name.trim(), prop.kind, prop.isLogo ? 1 : 0, next, propData(prop))
    const row = conn.prepare('SELECT id, name, kind, is_logo, data FROM presenter_props WHERE id = ?').get(r.lastInsertRowid) as Row
    return NextResponse.json({ prop: propFromRow(row) })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}
