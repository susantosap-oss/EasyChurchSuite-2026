import { NextRequest, NextResponse } from 'next/server'
import { propFromRow, type PropDef } from '@/lib/props'
import { db, propData } from '../shared'

type Row = { id: number; name: string; kind: string; is_logo: number; data: string | null }

/** { prop } → replace the prop; { move: -1 | 1 } → one place up / down in the list */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const id = Number(params.id)
    const conn = db()
    const body = await req.json() as { prop?: Partial<PropDef>; move?: number }
    if (body.move === 1 || body.move === -1) {
      const rows = conn.prepare('SELECT id FROM presenter_props ORDER BY sort_order, id').all() as { id: number }[]
      const ids = rows.map(r => r.id)
      const i = ids.indexOf(id), j = i + body.move
      if (i < 0 || j < 0 || j >= ids.length) return NextResponse.json({ success: true })
      ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
      const upd = conn.prepare('UPDATE presenter_props SET sort_order = ? WHERE id = ?')
      conn.transaction(() => ids.forEach((pid, k) => upd.run(k + 1, pid)))()
      return NextResponse.json({ success: true })
    }
    const p = body.prop
    if (!p?.name?.trim() || !p.kind) return NextResponse.json({ error: 'Nama dan jenis wajib diisi' }, { status: 400 })
    const r = conn.prepare(`UPDATE presenter_props SET name = ?, kind = ?, is_logo = ?, data = ?,
      updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?`)
      .run(p.name.trim(), p.kind, p.isLogo ? 1 : 0, propData(p), id)
    if (!r.changes) return NextResponse.json({ error: 'Props tidak ditemukan' }, { status: 404 })
    const row = conn.prepare('SELECT id, name, kind, is_logo, data FROM presenter_props WHERE id = ?').get(id) as Row
    return NextResponse.json({ prop: propFromRow(row) })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    db().prepare('DELETE FROM presenter_props WHERE id = ?').run(Number(params.id))
    return NextResponse.json({ success: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 503 })
  }
}
