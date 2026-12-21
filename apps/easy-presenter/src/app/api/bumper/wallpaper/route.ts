import { NextResponse } from 'next/server'
import { execFileSync } from 'child_process'
import { existsSync, readFileSync, statSync } from 'fs'
import { join } from 'path'

export const dynamic = 'force-dynamic'

/** The Windows desktop wallpaper file of the signed-in user (null = none / not Windows / solid colour) */
function wallpaperPath(): string | null {
  if (process.platform !== 'win32') return null
  const tries: string[] = []
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Control Panel\\Desktop', '/v', 'WallPaper'], { encoding: 'utf8', windowsHide: true, timeout: 3000 })
    const p = out.match(/WallPaper\s+REG_(?:EXPAND_)?SZ\s+(.+)/i)?.[1]?.trim()
    if (p) tries.push(p.replace(/%([^%]+)%/g, (_, v: string) => process.env[v] ?? ''))
  } catch { /* no value */ }
  // Windows keeps its own copy of whatever is on the desktop (also for slideshows / pictures since moved)
  if (process.env.APPDATA) tries.push(join(process.env.APPDATA, 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper'))
  return tries.find(p => { try { return existsSync(p) && statSync(p).size > 0 } catch { return false } }) ?? null
}

function mimeOf(b: Buffer): string {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp'
  if (b.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp'
  return 'image/jpeg'
}

/** GET → the wallpaper picture (404 when Windows shows a solid colour or no picture) */
export async function GET() {
  const p = wallpaperPath()
  if (!p) return NextResponse.json({ error: 'Wallpaper Windows tidak ditemukan' }, { status: 404 })
  const buf = readFileSync(p)
  return new NextResponse(new Uint8Array(buf), { headers: { 'Content-Type': mimeOf(buf), 'Cache-Control': 'no-cache' } })
}
