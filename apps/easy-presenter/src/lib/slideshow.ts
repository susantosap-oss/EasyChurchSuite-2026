// Slide Show PowerPoint — renderer side. The show itself runs in the Electron main process
// (electron/slideshow.ts); these are its events and the slide ↔ PDF page mapping.

export type ShowEvent =
  | { t: 'started'; total: number; visible: number[] }
  | { t: 'state'; slide: number; click: number; clicks: number; black: boolean }
  | { t: 'error'; msg: string }
  | { t: 'ended' }

export interface ShowState {
  /** Service item (the deck made from the PDF) the show belongs to */
  itemId: string
  /** Library PDF file */
  file: string
  total: number
  /** Slide numbers that are not hidden (Hide Slide) */
  visible: number[]
  slide: number
  click: number
  clicks: number
  black: boolean
}

/**
 * PowerPoint slide number → PDF page index (0-based). The PDF has either every slide or only the
 * visible ones (hidden slides left out), whichever its page count says.
 */
export function pageForSlide(show: Pick<ShowState, 'total' | 'visible'>, slide: number, pages: number): number {
  if (pages === show.total || pages !== show.visible.length) return Math.min(Math.max(slide - 1, 0), pages - 1)
  const i = show.visible.indexOf(slide)
  return i >= 0 ? i : Math.max(0, show.visible.filter(v => v < slide).length - 1)
}

/** PDF page index (0-based) → PowerPoint slide number */
export function slideForPage(show: Pick<ShowState, 'total' | 'visible'>, page: number, pages: number): number {
  if (pages === show.total || pages !== show.visible.length) return page + 1
  return show.visible[page] ?? page + 1
}
