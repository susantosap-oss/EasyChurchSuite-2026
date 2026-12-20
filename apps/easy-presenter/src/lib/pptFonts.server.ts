// Fonts of a PPTX vs. the fonts this PC can offer PowerPoint during PPTX → PDF:
//   installed in Windows · shipped free fonts (resources/fonts) · the church's own font folder (data/fonts).
// Shipped / church fonts are lent only for the conversion (never installed). A typeface nobody has gets a
// look-alike (PowerPoint Fonts.Replace) instead of PowerPoint's default, which reflows the slide.
import { execFile } from 'child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { join } from 'path'
import JSZip from 'jszip'
import { getDataDir } from './db.server'

export const FONT_FILE = /\.(ttf|otf)$/i

export interface FontReport {
  /** Typefaces the slides ask for */
  used: string[]
  /** Carried inside the PPTX (PowerPoint uses them itself) */
  embedded: string[]
  /** Not on this PC, lent from the shipped / church fonts */
  lent: string[]
  /** Not anywhere — drawn with a look-alike */
  replaced: { from: string; to: string }[]
  /** Not anywhere and no look-alike known — PowerPoint picks one */
  missing: string[]
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/** The church's own fonts: any .ttf / .otf put here is lent to PowerPoint when needed */
export function churchFontDir(): string {
  const dir = join(getDataDir(), 'fonts')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Free fonts shipped with the app (resources/fonts in the installer, vendor/fonts in dev) */
export function bundledFontDir(): string | null {
  const dir = process.env.EC_BUNDLED_FONTS || join(process.cwd(), 'vendor', 'fonts')
  return existsSync(dir) ? dir : null
}

// ── Font file names ──────────────────────────────────────────────────────────

/** Family, full and typographic family names (name IDs 1, 4, 16) of a TrueType / OpenType file */
export function fontNames(buf: Buffer): string[] {
  try {
    const sig = buf.readUInt32BE(0)
    if (sig !== 0x00010000 && sig !== 0x4f54544f && sig !== 0x74727565) return []   // not TTF / OTF (e.g. .ttc)
    const tables = buf.readUInt16BE(4)
    for (let i = 0; i < tables; i++) {
      const rec = 12 + 16 * i
      if (buf.toString('latin1', rec, rec + 4) !== 'name') continue
      const start = buf.readUInt32BE(rec + 8)
      const count = buf.readUInt16BE(start + 2)
      const strings = start + buf.readUInt16BE(start + 4)
      const out = new Set<string>()
      for (let j = 0; j < count; j++) {
        const p = start + 6 + 12 * j
        const plat = buf.readUInt16BE(p), id = buf.readUInt16BE(p + 6)
        if (id !== 1 && id !== 4 && id !== 16) continue
        const len = buf.readUInt16BE(p + 8), off = strings + buf.readUInt16BE(p + 10)
        const raw = Buffer.from(buf.subarray(off, off + len))
        const text = plat === 3 || plat === 0 ? raw.swap16().toString('utf16le') : raw.toString('latin1')
        if (text.trim()) out.add(text.trim())
      }
      return [...out]
    }
  } catch { /* malformed */ }
  return []
}

export interface LibraryFont { file: string; names: string[]; source: 'bundled' | 'church' }

const g = globalThis as typeof globalThis & {
  __ecFontLib?: { key: string; list: LibraryFont[] }
  __ecInstalled?: { at: number; names: Set<string> }
}

/** Shipped + church font files with their names (re-read only when a folder changes) */
export function fontLibrary(): LibraryFont[] {
  const dirs: [string, LibraryFont['source']][] = []
  const b = bundledFontDir()
  if (b) dirs.push([b, 'bundled'])
  dirs.push([churchFontDir(), 'church'])
  const entries = dirs.flatMap(([dir, source]) =>
    readdirSync(dir).filter(f => FONT_FILE.test(f)).map(f => ({ path: join(dir, f), source })))
  const key = entries.map(e => `${e.path}:${statSync(e.path).mtimeMs}`).join('|')
  if (g.__ecFontLib?.key === key) return g.__ecFontLib.list
  const list = entries.map(e => ({ file: e.path, source: e.source, names: fontNames(readFileSync(e.path)) }))
    .filter(f => f.names.length)
  g.__ecFontLib = { key, list }
  return list
}

// ── Installed fonts (Windows) ────────────────────────────────────────────────

function regFontNames(key: string): Promise<string[]> {
  return new Promise(resolve => {
    execFile('reg', ['query', key], { timeout: 10_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (_err, stdout) => {
      const names: string[] = []
      for (const line of String(stdout ?? '').split(/\r?\n/)) {
        const m = /^\s{2,}(.+?)\s{2,}REG_\w+/.exec(line)
        if (!m) continue
        // "Cambria & Cambria Math (TrueType)" → Cambria, Cambria Math
        for (const n of m[1]!.replace(/\s*\([^)]*\)\s*$/, '').split(' & ')) if (n.trim()) names.push(n.trim())
      }
      resolve(names)
    })
  })
}

/** Font names Windows knows (all users + this user); null off Windows (nothing to compare with) */
export async function installedFonts(): Promise<Set<string> | null> {
  if (process.platform !== 'win32') return null
  if (g.__ecInstalled && Date.now() - g.__ecInstalled.at < 60_000) return g.__ecInstalled.names
  const lists = await Promise.all([
    regFontNames('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'),
    regFontNames('HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'),
  ])
  const names = new Set(lists.flat().map(norm))
  g.__ecInstalled = { at: Date.now(), names }
  return names
}

/** "Arial" is there when Windows has "Arial" or "Arial Bold"… */
function knows(names: Iterable<string>, typeface: string): boolean {
  const t = norm(typeface)
  for (const n of names) if (n === t || n.startsWith(t + ' ')) return true
  return false
}

const libFilesFor = (lib: LibraryFont[], typeface: string) =>
  lib.filter(f => knows(f.names.map(norm), typeface)).map(f => f.file)

// ── Typefaces in a PPTX ──────────────────────────────────────────────────────

const unxml = (s: string) => s.replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')

/** Typefaces the slides, layouts, masters and themes name (theme references like +mn-lt are resolved by the theme) */
export async function pptxTypefaces(path: string): Promise<{ used: string[]; embedded: string[] }> {
  let zip: JSZip
  try { zip = await JSZip.loadAsync(readFileSync(path)) } catch { return { used: [], embedded: [] } }   // .ppt (binary)
  const used = new Map<string, string>()
  const parts = Object.keys(zip.files).filter(n => /^ppt\/(slides|slideLayouts|slideMasters|theme)\/[^/]+\.xml$/.test(n))
  for (const part of parts) {
    const xml = await zip.file(part)!.async('string')
    for (const m of xml.matchAll(/<a:(?:latin|ea|cs)\b[^>]*?\btypeface="([^"]*)"/g)) {
      const face = unxml(m[1]!).trim()
      if (!face || face.startsWith('+')) continue
      used.set(norm(face), face)
    }
  }
  const pres = await zip.file('ppt/presentation.xml')?.async('string') ?? ''
  const embedded = [...pres.matchAll(/<p:embeddedFont>\s*<p:font\b[^>]*?\btypeface="([^"]+)"/g)].map(m => unxml(m[1]!))
  return { used: [...used.values()].sort((a, b) => a.localeCompare(b)), embedded }
}

// ── Look-alikes for fonts nobody has ─────────────────────────────────────────

const WEIGHTS = ['Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black']
const WEIGHT_ALIAS: Record<string, string> = {
  hairline: 'Thin', ultralight: 'ExtraLight', extralight: 'ExtraLight', light: 'Light', book: 'Regular',
  regular: 'Regular', normal: 'Regular', medium: 'Medium', semibold: 'SemiBold', demibold: 'SemiBold', demi: 'SemiBold',
  bold: 'Bold', extrabold: 'ExtraBold', ultrabold: 'ExtraBold', heavy: 'Black', black: 'Black', ultra: 'Black', thin: 'Thin',
}

/** Commercial / app fonts templates use → a free or Windows font of similar shape and width */
const SIMILAR: [RegExp, string][] = [
  [/^(gotham|proxima nova|metropolis|montserrat)/, 'Montserrat'],
  [/^(product sans|google sans|gilroy|circular|cerebri|sofia pro|brandon|filson|tt norms|tt commons|eina|poppins)/, 'Poppins'],
  [/^(avenir|nunito|museo sans|quicksand|varela)/, 'Nunito'],
  [/^(canva sans|open sans|source sans|noto sans|pt sans|work sans|mulish|rubik|manrope|dm sans|outfit|urbanist|figtree|be vietnam|lexend|hind)/, 'Open Sans'],
  [/^(helvetica|neue haas|nimbus sans|arimo|liberation sans|swiss)/, 'Arial'],
  // Aptos = Office's default font since 2024 (Microsoft's, may not be shipped) — on PCs whose Office lacks it
  [/^(sf pro|san francisco|segoe ui variable|myriad|frutiger|calibri|aptos)/, 'Segoe UI'],
  [/^(futura|century gothic|avant garde|league spartan|spartan)/, 'League Spartan'],
  [/^(gill sans|lato|fira sans|ubuntu)/, 'Lato'],
  [/^(roboto|sf ui|inter|aileron)/, 'Roboto'],
  [/^(din|bahnschrift|barlow|oswald|league gothic|fjalla|teko|antonio)/, 'Oswald'],
  [/^(bebas|anton|impact|alfa slab|archivo black|haettenschweiler)/, 'Bebas Neue'],
  [/^(playfair|didot|bodoni|abril|dm serif|prata)/, 'Playfair Display'],
  [/^(times|tiempos|georgia|merriweather|garamond|baskerville|caslon|minion|cormorant|crimson|noto serif|pt serif|lora|libre)/, 'Lora'],
  [/^(great vibes|alex brush|allura|parisienne|pinyon|tangerine|sail|style script)/, 'Great Vibes'],
  [/^(brush|pacifico|lobster|sacramento|satisfy|kaushan|caveat|shadows|playball|cookie|yellowtail|dancing|mistral|segoe script|lucida handwriting)/, 'Dancing Script'],
]

/** "Gotham Bold" → base "gotham", weight "Bold" */
function splitWeight(typeface: string): { base: string; weight: string | null } {
  const words = norm(typeface).split(' ')
  let weight: string | null = null
  while (words.length > 1) {
    const last = words[words.length - 1]!.replace(/-/g, '')
    const two  = words.length > 2 ? (words[words.length - 2]! + last) : ''
    if (two && WEIGHT_ALIAS[two]) { weight = WEIGHT_ALIAS[two]!; words.splice(-2); continue }
    if (WEIGHT_ALIAS[last]) { weight = weight ?? WEIGHT_ALIAS[last]!; words.pop(); continue }
    if (last === 'italic' || last === 'oblique') { words.pop(); continue }
    break
  }
  return { base: words.join(' '), weight: weight && WEIGHTS.includes(weight) ? weight : null }
}

// ── Plan a conversion ────────────────────────────────────────────────────────

/**
 * What PowerPoint needs for this PPTX: the shipped / church font files to lend and the look-alike
 * replacements. Off Windows nothing can be checked — an empty plan.
 */
export async function planFonts(pptxPath: string): Promise<{ report: FontReport; files: string[] }> {
  const { used, embedded } = await pptxTypefaces(pptxPath)
  const report: FontReport = { used, embedded, lent: [], replaced: [], missing: [] }
  const installed = await installedFonts()
  if (!installed) return { report, files: [] }
  const lib   = fontLibrary()
  const files = new Set<string>()
  const embeddedSet = new Set(embedded.map(norm))
  const available = (face: string) => knows(installed, face) || libFilesFor(lib, face).length > 0
  const lend = (face: string) => { if (!knows(installed, face)) libFilesFor(lib, face).forEach(f => files.add(f)) }

  for (const face of used) {
    if (embeddedSet.has(norm(face)) || knows(installed, face)) continue
    const own = libFilesFor(lib, face)
    if (own.length) { own.forEach(f => files.add(f)); report.lent.push(face); continue }
    const { base, weight } = splitWeight(face)
    const target = SIMILAR.find(([re]) => re.test(base))?.[1]
    // Same weight when the look-alike has it as its own family ("Montserrat ExtraBold"). Bold is only a style
    // of the family (no "Montserrat Bold" face name), so a bold typeface gets the SemiBold family instead.
    const heavier = weight && weight !== 'Regular' ? `${target} ${weight === 'Bold' ? 'SemiBold' : weight}` : null
    const to = target && [heavier, target].find((t): t is string => !!t && available(t))
    if (to) { report.replaced.push({ from: face, to }); lend(to) }
    else report.missing.push(face)
  }
  return { report, files: [...files] }
}

// ── Notes kept on disk ───────────────────────────────────────────────────────

const reportsFile = () => join(getDataDir(), 'media-fonts.json')
const logFile     = () => join(getDataDir(), 'font-log.json')

function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(readFileSync(file, 'utf8')) as T } catch { return fallback }
}

/** Font notes of converted PDFs (media file name → report) */
export function fontReports(): Record<string, FontReport> {
  return readJson(reportsFile(), {} as Record<string, FontReport>)
}

export function saveFontReport(pdfFile: string, report: FontReport): void {
  const all = fontReports()
  if (report.replaced.length || report.missing.length || report.lent.length) all[pdfFile] = report
  else delete all[pdfFile]
  writeFileSync(reportsFile(), JSON.stringify(all, null, 1))
}

export function dropFontReport(file: string): void {
  const all = fontReports()
  if (!(file in all)) return
  delete all[file]
  writeFileSync(reportsFile(), JSON.stringify(all, null, 1))
}

export interface MissingFontLog { name: string; count: number; last: string }

/** Fonts presentations asked for that this PC did not have (names only) — shows which fonts to add */
export function missingFontLog(): MissingFontLog[] {
  const log = readJson(logFile(), {} as Record<string, { count: number; last: string }>)
  return Object.entries(log).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
}

export function logMissingFonts(report: FontReport): void {
  const names = [...report.replaced.map(r => r.from), ...report.missing]
  if (!names.length) return
  const log = readJson(logFile(), {} as Record<string, { count: number; last: string }>)
  const now = new Date().toISOString()
  for (const n of names) log[n] = { count: (log[n]?.count ?? 0) + 1, last: now }
  writeFileSync(logFile(), JSON.stringify(log, null, 1))
}

/** Forget logged names that are now available (a font file was added) */
export async function pruneFontLog(): Promise<void> {
  const installed = await installedFonts()
  const lib = fontLibrary()
  const log = readJson(logFile(), {} as Record<string, { count: number; last: string }>)
  let changed = false
  for (const name of Object.keys(log)) {
    if ((installed && knows(installed, name)) || libFilesFor(lib, name).length) { delete log[name]; changed = true }
  }
  if (changed) writeFileSync(logFile(), JSON.stringify(log, null, 1))
}
