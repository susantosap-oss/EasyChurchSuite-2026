'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from 'react'
import type { SlideBackground, TextStyle, VerticalPosition, MandarinLines, TextAnimation, ImageFill } from '../types'
import { textEffectStyle, textExitMs } from '../types'
import { AnimatedText, hasTextAnimation } from './AnimatedText'

/** Fonts with 汉字 glyphs (Windows ships Microsoft YaHei) — used when the chosen font has none */
const CJK_FALLBACK = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "SimHei", sans-serif'

/**
 * Mandarin song slide: the text holds 汉字 / pinyin / Indonesia triplets. Pinyin and Indonesian
 * are drawn smaller (em of the 汉字 size, so auto-fit shrinks all three together) and can be hidden.
 * Animation: entrance of the whole block only (light on low-spec PCs).
 */
function MandarinText({ text, m, style, anim, delayMs = 0 }: { text: string; m: MandarinLines; style: CSSProperties; anim?: TextAnimation; delayMs?: number }) {
  const l = text.split('\n')
  const rows: { zh: string; py: string; id: string }[] = []
  for (let i = 0; i < l.length; i += 3) rows.push({ zh: l[i] ?? '', py: l[i + 1] ?? '', id: l[i + 2] ?? '' })
  // Delay fixed at mount (the text remounts per slide), so ending the exit phase doesn't shift it
  const [delay] = useState(delayMs)
  const enter = anim && anim.enter !== 'none'
    ? { animation: `ec-in-${anim.enter} ${anim.duration}ms ease-out ${delay}ms both` } : {}
  const sub: CSSProperties = { display: 'block', lineHeight: 1.25, whiteSpace: 'normal' }
  return (
    <div style={{ ...style, whiteSpace: 'normal', ...enter }}>
      {rows.map((r, i) => (
        <div key={i} style={{ marginBottom: i < rows.length - 1 ? '0.3em' : 0 }}>
          {r.zh && <span style={{ ...sub, lineHeight: style.lineHeight, fontFamily: `${style.fontFamily}, ${CJK_FALLBACK}` }}>{r.zh}</span>}
          {m.pinyin && r.py && <span style={{ ...sub, fontSize: `${m.pinyinScale}em`, opacity: 0.85 }}>{r.py}</span>}
          {m.indo && r.id && <span style={{ ...sub, fontSize: `${m.indoScale}em`, color: m.indoColor, fontStyle: 'italic' }}>{r.id}</span>}
        </div>
      ))}
    </div>
  )
}

const DESIGN_WIDTH = 1920

const FILL: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 0 }
const BG_FILE_PREFIX = '/api/backgrounds/file/'

/**
 * Thumbnail of a background video: a server-made JPEG still instead of a <video> element.
 * Each <video> holds a decoder; a grid full of them turned the operator window black on
 * low-end PCs. Falls back to a paused <video> when no still can be made (no FFmpeg, blob URL).
 */
function VideoThumb({ url }: { url: string }) {
  const [failed, setFailed] = useState(false)
  if (url.startsWith(BG_FILE_PREFIX) && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/backgrounds/thumb/${url.slice(BG_FILE_PREFIX.length)}`} alt="" loading="lazy" decoding="async"
      onError={() => setFailed(true)} style={FILL} />
  }
  return <video src={`${url}#t=0.5`} preload="metadata" muted playsInline style={FILL} />
}
/** Auto-fit never shrinks text below this share of the chosen font size */
const MIN_FIT = 0.4

function verticalStyle(pos: VerticalPosition, offsetPx: number): CSSProperties {
  const off = `${offsetPx}px`
  switch (pos) {
    case 'top':    return { justifyContent: 'flex-start', paddingTop: `calc(8% + ${off})`,  paddingBottom: '4%' }
    case 'upper':  return { justifyContent: 'flex-start', paddingTop: `calc(22% + ${off})`, paddingBottom: '4%' }
    case 'center': return { justifyContent: 'center',     paddingTop: '5%',                 paddingBottom: '5%' }
    case 'lower':  return { justifyContent: 'flex-end',   paddingTop: '4%',  paddingBottom: `calc(22% + ${off})` }
    case 'bottom': return { justifyContent: 'flex-end',   paddingTop: '4%',  paddingBottom: `calc(2% + ${off})` }
    default:       return { justifyContent: 'center' }
  }
}

interface Props {
  text: string
  background: SlideBackground
  textStyle: TextStyle
  /** Pixel width of the outer container. Used to scale font size. Default: 284 */
  containerWidth?: number
  /** If true, renders at DESIGN_WIDTH (1920px) then CSS-scales down — more accurate preview */
  scaled?: boolean
  /** Play textStyle.animation (output / previews only — thumbnails stay static) */
  animate?: boolean
  /** Slide picture (e.g. a PDF page) drawn letterboxed above the background */
  image?: string
  /** Static preview: videos show one paused frame, CSS animations are frozen (grids / libraries) */
  thumbnail?: boolean
  /** `image` that is not 16:9 (4:3 deck page): what fills the sides — default black bars over the background */
  imageFill?: ImageFill
}

/** Text of the previous slide while it plays its exit (the entrance reversed) */
interface Outgoing {
  n: number
  ms: number
  text: string
  style: CSSProperties
  container: CSSProperties
  mandarin?: MandarinLines
  enter: string
}
let outgoingSeq = 0

/** Width / height of slide pictures already loaded — a page seen once is framed right away next time */
const IMAGE_RATIO = new Map<string, number>()
/** Blur radius of the side fill at 1920 px wide */
const FILL_BLUR = 40

export function SlideCanvas({ text, background, textStyle, containerWidth = 284, scaled = false, animate = false, image, thumbnail = false, imageFill = 'black' }: Props) {
  const scale  = containerWidth / DESIGN_WIDTH

  // Framing of a non-16:9 page (4:3): the page stays whole in the middle, the sides get the fill
  const [, setRatioTick] = useState(0)
  const ratio  = image ? IMAGE_RATIO.get(image) : undefined
  const framed = !!image && imageFill !== 'black' && ratio !== undefined && Math.abs(ratio - 16 / 9) > 0.04
  const blurPx = Math.max(1, FILL_BLUR * (scaled ? 1 : scale))
  const onImageLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget
    if (!image || !img.naturalHeight || IMAGE_RATIO.has(image)) return
    IMAGE_RATIO.set(image, img.naturalWidth / img.naturalHeight)
    setRatioTick(n => n + 1)
  }
  // 'bg': the background picture / video itself is blurred (solid / gradient need nothing)
  const bgFill: CSSProperties = framed && imageFill === 'bg'
    ? { filter: `blur(${blurPx * 0.6}px)`, transform: 'scale(1.1)' } : {}
  const scaledOffset = scaled ? textStyle.positionOffset : textStyle.positionOffset * scale
  const fSize  = scaled ? textStyle.fontSize : Math.max(8, textStyle.fontSize * scale)
  const baseSize = scaled ? textStyle.fontSize : fSize

  // ── Exit animation: when the text changes, the previous text plays its entrance backwards first,
  // then the new text enters. Detected during render so the new text mounts already delayed.
  const lastShown = useRef<{ text: string; style: CSSProperties; container: CSSProperties; textStyle: TextStyle; fontSize?: number } | null>(null)
  const [phase, setPhase] = useState<{ text: string; out: Outgoing | null }>({ text, out: null })
  let outgoing = phase.out
  if (phase.text !== text) {
    const last = lastShown.current
    const ms   = animate && last?.text ? textExitMs(last.textStyle.animation) : 0
    outgoing = ms && last ? {
      n: ++outgoingSeq, ms, text: last.text, container: last.container, mandarin: last.textStyle.mandarin,
      enter: last.textStyle.animation!.enter,
      style: { ...last.style, ...(last.fontSize ? { fontSize: last.fontSize } : {}) },
    } : null
    setPhase({ text, out: outgoing })
  }
  useEffect(() => {
    const out = phase.out
    if (!out) return
    const t = setTimeout(() => setPhase(p => (p.out?.n === out.n ? { ...p, out: null } : p)), out.ms)
    return () => clearTimeout(t)
  }, [phase.out])
  const exitDelay = outgoing?.ms ?? 0

  // Auto-fit: long text (a long verse + its reference line) shrinks until it fits the frame
  // instead of being cut off at the top / bottom. Short text keeps the chosen size.
  const textLayerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const layer = textLayerRef.current
    const el = layer?.firstElementChild as HTMLElement | null
    if (!layer || !el) return
    let alive = true
    const fit = () => {
      if (!alive) return
      const cs = getComputedStyle(layer)
      const availH = layer.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
      const availW = layer.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      const min = baseSize * MIN_FIT
      let size = baseSize
      el.style.fontSize = `${size}px`
      while (size > min && (el.offsetHeight > availH || el.scrollWidth > availW + 1)) {
        size = Math.max(min, size * 0.93)
        el.style.fontSize = `${size}px`
      }
      if (lastShown.current?.text === text) lastShown.current.fontSize = size
    }
    fit()
    // Web fonts can finish loading after the first measurement
    document.fonts?.ready.then(fit).catch(() => {})
    return () => { alive = false }
  // (animation is in the deps because changing it remounts the text element at its base size)
  }, [text, baseSize, textStyle.fontFamily, textStyle.fontWeight, textStyle.lineHeight,
      textStyle.verticalPosition, textStyle.positionOffset, JSON.stringify(textStyle.animation), JSON.stringify(textStyle.mandarin), containerWidth, scaled])

  // Background element — only apply CSS class for the 4 built-in animated presets
  const bgClass = [
    background.type === 'animated' && background.animated && background.animated !== 'custom' ? `slide-bg-${background.animated}` : '',
    thumbnail ? 'ec-static' : '',
  ].filter(Boolean).join(' ')

  // Thumbnails use <VideoThumb> (a still picture); only live canvases play the video
  const videoProps = { autoPlay: true, loop: true, muted: true, playsInline: true }
  const videoSrc = (url: string) => url

  const bgInline: CSSProperties = (() => {
    switch (background.type) {
      case 'solid':    return { background: background.color ?? '#0a0f1a' }
      case 'gradient': return { background: background.gradient ?? 'linear-gradient(135deg,#0f172a,#1e1b4b)' }
      case 'image':
      case 'video':    return {}
      default:         return {}
    }
  })()

  const textAlignItems: CSSProperties['alignItems'] =
    textStyle.textAlign === 'left'  ? 'flex-start' :
    textStyle.textAlign === 'right' ? 'flex-end'   : 'center'

  const textContainerStyle: CSSProperties = {
    display:       'flex',
    flexDirection: 'column',
    alignItems:    textAlignItems,
    paddingLeft:   scaled ? '8%' : '5%',
    paddingRight:  scaled ? '8%' : '5%',
    width:         '100%',
    height:        '100%',
    position:      'absolute',
    inset:         0,
    zIndex:        2,
    ...verticalStyle(textStyle.verticalPosition, scaledOffset),
  }

  const textP: CSSProperties = {
    fontFamily:       textStyle.fontFamily,
    fontSize:         scaled ? textStyle.fontSize : fSize,
    fontWeight:       textStyle.fontWeight,
    fontStyle:        textStyle.fontStyle ?? 'normal',
    textAlign:        textStyle.textAlign,
    color:            textStyle.color,
    lineHeight:       textStyle.lineHeight,
    ...textEffectStyle(textStyle),
    whiteSpace:       'pre-line',
    margin:           0,
    maxWidth:         '100%',
  }

  // What is on screen now — the exit of the next slide change starts from this
  useLayoutEffect(() => {
    // the auto-fitted size (set on the element by the effect above)
    const el = textLayerRef.current?.firstElementChild as HTMLElement | null
    lastShown.current = { text, style: textP, container: textContainerStyle, textStyle,
      fontSize: el ? parseFloat(el.style.fontSize) || undefined : undefined }
  })

  const W = scaled ? DESIGN_WIDTH       : '100%'
  const H = scaled ? DESIGN_WIDTH * 9/16 : '100%'

  const inner = (
    <div
      className={bgClass}
      style={{
        position:     'relative',
        width:        W,
        height:       H,
        overflow:     'hidden',
        ...(scaled ? { transformOrigin: 'top left', transform: `scale(${scale})` } : {}),
        ...bgInline,
      }}
    >
      {/* Image background */}
      {background.type === 'image' && background.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={background.imageUrl}
          alt=""
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 0, ...bgFill }}
        />
      )}

      {/* Video background */}
      {background.type === 'video' && background.videoUrl && thumbnail && (
        <div style={{ ...FILL, ...bgFill }}><VideoThumb url={background.videoUrl} /></div>
      )}
      {background.type === 'video' && background.videoUrl && !thumbnail && (
        <video
          src={videoSrc(background.videoUrl)}
          {...videoProps}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 0, ...bgFill }}
        />
      )}

      {/* Custom animated background (uploaded video or GIF) */}
      {background.type === 'animated' && background.animated === 'custom' && background.animatedCustomUrl && (
        background.animatedCustomType === 'gif' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={background.animatedCustomUrl}
            alt=""
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 0, ...bgFill }}
          />
        ) : thumbnail ? <div style={{ ...FILL, ...bgFill }}><VideoThumb url={background.animatedCustomUrl} /></div> : (
          <video
            src={videoSrc(background.animatedCustomUrl)}
            {...videoProps}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 0, ...bgFill }}
          />
        )
      )}

      {/* Dark overlay (image + video + custom animated) */}
      {(background.type === 'image' || background.type === 'video' ||
        (background.type === 'animated' && background.animated === 'custom')) && (
        <div
          style={{
            position: 'absolute', inset: 0, zIndex: 1,
            background: `rgba(0,0,0,${background.imageOverlayOpacity ?? 0.4})`,
          }}
        />
      )}

      {/* 4:3 page, "Blur slide": the page itself, enlarged and blurred, fills the whole 16:9 frame */}
      {framed && imageFill === 'blur' && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt=""
          aria-hidden
          style={{
            position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 1,
            filter: `blur(${blurPx}px) brightness(0.6)`, transform: 'scale(1.15)',
          }}
        />
      )}

      {/* Slide picture (presentation page) — whole, centred; framed pages get a soft shadow */}
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt=""
          onLoad={onImageLoad}
          style={{
            position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', zIndex: 1,
            ...(framed ? { filter: `drop-shadow(0 0 ${blurPx * 0.5}px rgba(0,0,0,0.7))` } : {}),
          }}
        />
      )}

      {/* Previous slide's text leaving (exit = its entrance reversed) */}
      {outgoing && (
        <div key={outgoing.n} aria-hidden style={{ ...outgoing.container, pointerEvents: 'none',
          animation: `ec-in-${outgoing.enter} ${outgoing.ms}ms ease-in reverse both` }}>
          {outgoing.mandarin
            ? <MandarinText text={outgoing.text} m={outgoing.mandarin} style={outgoing.style} />
            : <p style={outgoing.style}>{outgoing.text}</p>}
        </div>
      )}

      {/* Text layer — hidden while the previous text is still leaving */}
      <div ref={textLayerRef} style={exitDelay
        ? { ...textContainerStyle, animation: `ec-appear 1ms linear ${exitDelay}ms both` } : textContainerStyle}>
        {textStyle.mandarin ? (
          <MandarinText key={animate ? text + JSON.stringify(textStyle.animation) : undefined}
            text={text} m={textStyle.mandarin} style={textP} anim={animate ? textStyle.animation : undefined} delayMs={exitDelay} />
        ) : animate && hasTextAnimation(textStyle.animation) ? (
          // key restarts the entrance whenever the slide text or settings change
          <AnimatedText key={text + JSON.stringify(textStyle.animation)}
            text={text} anim={textStyle.animation} style={textP} delayMs={exitDelay} />
        ) : (
          <p style={textP}>{text}</p>
        )}
      </div>
    </div>
  )

  if (scaled) {
    return (
      <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        {inner}
      </div>
    )
  }
  return inner
}
