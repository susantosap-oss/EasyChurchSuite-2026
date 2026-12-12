// Builds the Stage display's view of a slide from the operator's service items.
import type { ServiceItem, Slide } from '@/components/types'
import { slideLabelColor } from '@/components/center/SlideGrid'
import type { StageSlide } from './stage'

/** Pictures the Stage can load through the remote's image proxy */
const PROXY_IMAGE = /^\/api\/(slides|media|backgrounds)\/file\//

const SCRIPTURE_COLOR = '#0891b2'

export function stageSlide(item: ServiceItem, slide: Slide): StageSlide {
  if (item.type === 'scripture') {
    return { label: 'Alkitab', color: SCRIPTURE_COLOR, reference: slide.label || undefined, text: slide.text }
  }
  if (item.type === 'media') {
    const picture = slide.image ?? (item.mediaType === 'image' ? item.mediaUrl : undefined)
    const label = item.mediaType === 'slides' ? slide.label : item.mediaType === 'video' ? 'Video' : item.mediaType === 'image' ? 'Gambar' : 'Media'
    return {
      label, color: '#475569',
      text: picture && PROXY_IMAGE.test(picture) ? '' : item.title,
      image: picture && PROXY_IMAGE.test(picture) ? picture : undefined,
    }
  }
  return { label: slide.label, color: item.type === 'song' ? slideLabelColor(slide.label) : '#475569', text: slide.text || item.title }
}

/** A quick-launched verse (Pustaka Alkitab search) */
export function stageQuickSlide(label: string, text: string): StageSlide {
  return { label: 'Alkitab', color: SCRIPTURE_COLOR, reference: label, text }
}
