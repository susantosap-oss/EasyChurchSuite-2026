// Read Mandarin songs from the team's PowerPoint / Word / text files — in the browser, offline.
// Format: docs/IDE-LAGU-MANDARIN.md
import JSZip from 'jszip'
import { parseZhSlide, isHanziLine, isPinyinOf, type ZhSongDraft } from './mandarin'

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&')

/** "1. Hosana In The Highest ( New ) - Mandarin.pptx" → "Hosana In The Highest (New)" */
const baseName = (name: string) => name
  .replace(/\.[^.]+$/, '')
  .replace(/_+/g, ' ')
  .replace(/^\s*\d+\s*[.)-]\s*/, '')                                  // order number in the service list
  .replace(/\s*[-–]\s*(mandarin|chinese|中文|华语|國語|国语)\s*$/i, '')
  .replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
  .replace(/\s+/g, ' ')
  .trim()

/** Text of one OOXML paragraph (<w:p> or <a:p>); <w:br>/<a:br> become line breaks */
function paragraphText(xml: string, ns: 'w' | 'a'): string {
  // PowerPoint writes a line break as <a:br><a:rPr …/></a:br> (not self-closing): match the opening tag
  const re = new RegExp(`<${ns}:t(?:\\s[^>]*)?>([^<]*)</${ns}:t>|<${ns}:br\\b[^>]*>|<${ns}:tab\\b[^>]*>`, 'g')
  let out = ''
  for (const m of xml.matchAll(re)) {
    if (m[1] != null) out += decode(m[1])
    else if (m[0].includes(':br')) out += '\n'
    else out += ' '
  }
  return out
}

// ── PowerPoint: 1 file = 1 song, 1 slide = 1 slide ──

async function readPptx(file: File): Promise<ZhSongDraft[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  // Slide order as shown in PowerPoint (presentation.xml), not the file numbering
  const pres = await zip.file('ppt/presentation.xml')?.async('string') ?? ''
  const rels = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string') ?? ''
  const target = new Map<string, string>()
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/Id="([^"]+)"/)?.[1], t = m[0].match(/Target="([^"]+)"/)?.[1]
    if (id && t) target.set(id, 'ppt/' + t.replace(/^\/?ppt\//, '').replace(/^\.\//, ''))
  }
  let paths = Array.from(pres.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)).map(m => target.get(m[1]!)).filter((p): p is string => !!p)
  if (!paths.length) {
    paths = Object.keys(zip.files).filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p))
      .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))
  }

  const slides: string[][] = []
  for (const p of paths) {
    const xml = await zip.file(p)?.async('string')
    if (!xml || /<p:sld\b[^>]*\bshow="0"/.test(xml)) continue   // hidden slide
    const lines = Array.from(xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g))
      .flatMap(m => paragraphText(m[1]!, 'a').split('\n'))
      .map(l => l.trim()).filter(Boolean)
    if (lines.length) slides.push(lines)
  }
  // A title-only first slide (no 汉字 lyric pairs, 1–2 lines) is the song title, not a lyric slide
  let title = baseName(file.name)
  if (slides.length > 1 && slides[0]!.length <= 2 && !slides[0]!.some(l => l.length > 40)) {
    const first = slides[0]!
    // …unless it is one short lyric line with its pinyin (e.g. 哈利路亚 / hā lì lù yà)
    const lyricPair = first.length === 2 && isHanziLine(first[0]!) && isPinyinOf(first[1]!, first[0]!)
    if (!lyricPair) { title = first.join(' / '); slides.shift() }
  }
  return [{ title, source: file.name, slides: slides.map((l, i) => parseZhSlide(l, `Slide ${i + 1}`)) }]
}

// ── Word / text: many songs per file; "Judul: …" or Heading 1 starts a song; blank line = next slide ──

type Para = { text: string; heading: boolean }

async function readDocxParas(file: File): Promise<Para[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const xml = await zip.file('word/document.xml')?.async('string') ?? ''
  const paras: Para[] = []
  for (const m of xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>|<w:p\b[^>]*\/>/g)) {
    const body = m[1] ?? ''
    const style = body.match(/<w:pStyle w:val="([^"]+)"/)?.[1] ?? ''
    const heading = /^(heading|judul|kop)\s*1$|^title$/i.test(style.replace(/(\D)(\d)/, '$1 $2'))
    const pageBreak = /<w:br\b[^>]*w:type="page"/.test(body)
    const text = paragraphText(body, 'w')
    for (const line of text.split('\n')) paras.push({ text: line, heading })
    if (pageBreak) paras.push({ text: '', heading: false })
  }
  return paras
}

const TITLE_LINE = /^(judul|title|标题|標題)\s*[:：]\s*(.+)$/i

function songsFromParas(paras: Para[], fileName: string): ZhSongDraft[] {
  const songs: { title: string; blocks: string[][] }[] = []
  let cur: { title: string; blocks: string[][] } | null = null
  let block: string[] = []
  const flush = () => { if (block.length) { (cur ??= { title: baseName(fileName), blocks: [] }).blocks.push(block); block = [] } }
  const start = (title: string) => {
    flush()
    if (cur && cur.blocks.length) songs.push(cur)
    cur = { title, blocks: [] }
  }

  for (const p of paras) {
    const t = p.text.replace(/\s+/g, ' ').trim()
    const titled = t.match(TITLE_LINE)
    if (titled) { start(titled[2]!.trim()); continue }
    if (p.heading && t) { start(t); continue }
    if (!t) { flush(); continue }
    block.push(t)
  }
  flush()
  if (cur && (cur as { blocks: string[][] }).blocks.length) songs.push(cur)

  return songs.map(s => ({
    title: s.title,
    source: fileName,
    slides: s.blocks.map((b, i) => parseZhSlide(b, `Slide ${i + 1}`)),
  }))
}

export async function readMandarinFile(file: File): Promise<ZhSongDraft[]> {
  const ext = file.name.toLowerCase().split('.').pop()
  if (ext === 'pptx') return readPptx(file)
  if (ext === 'docx') return songsFromParas(await readDocxParas(file), file.name)
  if (ext === 'txt')  return songsFromParas((await file.text()).split(/\r?\n/).map(text => ({ text, heading: false })), file.name)
  if (ext === 'ppt' || ext === 'doc') {
    throw new Error(`${file.name}: format lama (.${ext}) — buka di PowerPoint/Word lalu "Save As" .${ext}x`)
  }
  throw new Error(`${file.name}: format tidak didukung (pakai .pptx, .docx atau .txt)`)
}
