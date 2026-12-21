'use client'

import { useEffect, useRef, useState } from 'react'
import { SlideCanvas } from '@/components/shared/SlideCanvas'
import { textSettingsToStyle, chromaApplies } from '@/components/settings/appSettings'
import { RunningTextOverlay, tickerHeight } from '@/components/shared/RunningTextOverlay'
import { PropsLayer } from '@/components/shared/PropsLayer'
import { OutputTimer } from '@/components/shared/OutputTimer'
import { LyricShowLayers } from '@/components/shared/LyricVideoLayer'
import { BumperLayer } from '@/components/shared/BumperLayer'
import { openOutputChannel, runningTextOn, type OutputMessage, type OutputState } from '@/lib/outputBus'
import { setLowSpec } from '@/lib/perfMode'
import type { SlideBackground, TextStyle } from '@/components/types'

const VIDEO_DRIFT = 0.5  // seconds before re-syncing to the operator's master player

/** Muted video that follows the operator window's master player */
function SyncedVideo({ url, video }: { url: string; video: NonNullable<OutputState['video']> }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    v.loop = video.loop
    if (Math.abs(v.currentTime - video.currentTime) > VIDEO_DRIFT) v.currentTime = video.currentTime
    if (video.playing && v.paused) v.play().catch(() => {})
    if (!video.playing && !v.paused) v.pause()
  }, [video])
  return <video ref={ref} src={url} muted playsInline className="w-full h-full object-contain" />
}

/**
 * Projector / stream output — /output?display=1 (main) or /output?display=2 (second layer).
 * Receives the live state from the operator window over BroadcastChannel.
 */
export default function OutputPage() {
  const [display, setDisplay] = useState<1 | 2>(1)
  const [state, setState]     = useState<OutputState | null>(null)
  const [size, setSize] = useState({ w: 1920, h: 1080 })

  useEffect(() => {
    setDisplay(new URLSearchParams(window.location.search).get('display') === '2' ? 2 : 1)

    const ch = openOutputChannel()
    if (ch) {
      ch.onmessage = (e: MessageEvent<OutputMessage>) => {
        if (e.data.type === 'state') {
          setState(e.data.state)
          setLowSpec(e.data.state.lowSpec)
        }
      }
      ch.postMessage({ type: 'request-state' } satisfies OutputMessage)
    }

    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    onResize()
    window.addEventListener('resize', onResize)
    return () => { ch?.close(); window.removeEventListener('resize', onResize) }
  }, [])

  // Fit a 16:9 frame inside the window
  const boxW = Math.min(size.w, (size.h * 16) / 9)
  const boxH = (boxW * 9) / 16

  // Display 2 "custom": own font / position / per-type backgrounds, no text animation
  let background: SlideBackground | null = state?.background ?? null
  let textStyle: TextStyle | null = state?.textStyle ?? null
  if (state && display === 2 && state.display2Mode === 'custom') {
    textStyle = { ...state.textStyle, ...textSettingsToStyle(state.display2.text, state.itemType === 'scripture' ? 'scripture' : 'song'), animation: undefined }
    // "Selalu pakai" off → follow Display 1's background (song's own / playlist)
    const d2 = state.display2
    if (state.itemType === 'song' && d2.alwaysSongBackground !== false) background = d2.songBackground
    else if (state.itemType === 'scripture' && d2.alwaysScriptureBackground !== false) background = d2.scriptureBackground
  }

  // Chroma key (ATEM): blank / empty areas are the key colour; keyed item types also lose their
  // background (and go to the bottom in subtitle mode) so only the text lays over the camera
  const key = state?.key[`display${display}`]
  const idle = key?.color ?? '#000000'
  if (key?.color && chromaApplies(key.for, state?.itemType ?? null)) {
    background = { type: 'solid', color: key.color }
    if (key.subtitle && textStyle) textStyle = { ...textStyle, verticalPosition: 'bottom', fontSize: key.subtitleSize }
  }
  // Clear Background: only the text (and props) over plain black / the key colour
  if (state?.clearBg) background = { type: 'solid', color: idle }

  if (display === 2 && state?.display2Mode === 'stage') {
    return (
      <div className="w-screen h-screen flex items-center justify-center text-center px-8" style={{ background: '#000', color: '#94a3b8' }}>
        Display 2 dalam mode Stage — tampilan Stage dibuka lewat link Stage di menu 📱 Remote.
      </div>
    )
  }

  return (
    <div className="w-screen h-screen flex items-center justify-center overflow-hidden" style={{ cursor: 'none', background: idle }}>
      <div className="relative overflow-hidden" style={{ width: boxW, height: boxH, background: idle }}>
        {state && !state.blank && (
          state.media ? (
            state.media.type === 'video' && state.video ? (
              <SyncedVideo url={state.media.url} video={state.video} />
            ) : state.media.type === 'pdf' ? (
              <iframe src={state.media.url} className="w-full h-full" style={{ border: 'none' }} title="PDF" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={state.media.url} alt="" className="w-full h-full object-contain" />
            )
          ) : state.slide && background && textStyle ? (
            <SlideCanvas
              text={state.slide.text}
              image={state.slide.image}
              imageFill={state.imageFill ?? 'black'}
              background={background}
              textStyle={textStyle}
              containerWidth={boxW}
              scaled
              animate
            />
          ) : null
        )}

        {/* Bumper while nothing is live (ECS just opened) — under props / running text */}
        {state?.bumper && state.bumper[`display${display}`] && <BumperLayer url={state.bumper.url} kind={state.bumper.kind} />}

        {/* Video Lirik over the background (text of the slide is empty while it runs) */}
        {state && !state.blank && !state.media && state.lyricVideo && <LyricShowLayers show={state.lyricVideo} />}

        {/* Props behave like the running text: Blank does not hide them (Clear → Props / Shift+L does) */}
        {state && state.propsOn?.[`display${display}`] && (
          <PropsLayer props={state.props ?? []} width={boxW}
            bottomReserve={state.runningText && runningTextOn(state.runningText, display) ? tickerHeight(boxW) : 0} />
        )}

        {state?.runningText && runningTextOn(state.runningText, display) && (
          <RunningTextOverlay runningText={state.runningText} width={boxW} />
        )}

        {/* Stage timer, only when the operator also shows it to the congregation */}
        {state?.timer && !state.hardBlank && <OutputTimer timer={state.timer} width={boxW} />}
      </div>
    </div>
  )
}
