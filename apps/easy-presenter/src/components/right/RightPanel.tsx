'use client'

import { useState, type ReactNode } from 'react'
import { OutputPanel } from './OutputPanel'
import { StudioPanel } from './StudioPanel'
import { FormatPanel } from './FormatPanel'
import type { Slide, ServiceItem, SlideBackground, TextStyle, MediaControl, MediaStatus, ImageFill } from '../types'
import type { RunningText } from '@/lib/outputBus'
import type { BgLibrary } from '../center/BackgroundPanels'
import type { PropDef } from '@/lib/props'

type BottomTab = 'format' | 'studio' | 'props' | 'stage'

interface Props {
  liveSlide: Slide | null
  isBlank: boolean
  isLive: boolean
  onNext: () => void
  onPrev: () => void
  onBlank: () => void
  onGoLive: () => void
  activeItem: ServiceItem
  /** Urutan Ibadah is empty — activeItem is only a placeholder */
  isEmpty: boolean
  runningText: RunningText | null
  onRunningText: (rt: RunningText | null) => void
  /** Display 1 chroma key (the preview mirrors Display 1): colour, whether it keys the live item, subtitle */
  chromaKey: string | null
  keyLive: boolean
  subtitle: boolean
  subtitleSize: number
  liveBackground: SlideBackground
  liveImageFill: ImageFill
  liveTextStyle: TextStyle
  liveMediaUrl?: string
  liveMediaType?: 'image' | 'video' | 'pdf'
  mediaControl: MediaControl
  onMediaStatus: (status: MediaStatus) => void
  onUpdateBackground: (bg: SlideBackground) => void
  onUpdateTextStyle: (style: Partial<TextStyle>) => void
  bgLibrary: BgLibrary
  /** Props Display 1 shows, for the preview */
  previewProps: PropDef[]
  clearBg: boolean
  /** Content of the Props tab */
  propsPanel: ReactNode
  /** Number of props on — shown on the tab */
  propsOnCount: number
  /** Stage tab: message to the pulpit screen + timer */
  stagePanel: ReactNode
  /** A stage message is up or a timer runs — dot on the Stage tab */
  stageActive: boolean
  /** Video Lirik on air (shown in the output preview) */
  lyricShow?: import('@/lib/lyricVideo').LyricShow | null
  /** Bumper on Display 1 while nothing is live */
  bumper?: { url: string; kind: 'image' | 'video' } | null
}

export function RightPanel(props: Props) {
  const [tab, setTab] = useState<BottomTab>('format')
  const {
    activeItem, liveBackground, liveImageFill, liveTextStyle, liveSlide,
    liveMediaUrl, liveMediaType,
    onUpdateBackground, onUpdateTextStyle, bgLibrary, isEmpty, runningText, onRunningText, chromaKey, keyLive, subtitle, subtitleSize,
    propsPanel, propsOnCount, stagePanel, stageActive,
    ...panelProps
  } = props

  return (
    <div
      className="flex flex-col flex-shrink-0 overflow-hidden"
      style={{ width: '20%', minWidth: 250, maxWidth: 300, height: '100%', borderLeft: '1px solid #2a3347', background: '#0f1117' }}
    >
      {/* ── OUTPUT — as tall as its content (max 50%), the rest goes to Format / Studio ── */}
      <div
        className="flex flex-col overflow-hidden"
        style={{ flex: '0 0 auto', maxHeight: '50%', borderBottom: '1px solid #2a3347' }}
      >
        {/* Header */}
        <div
          className="px-3 py-1 flex items-center gap-2 flex-shrink-0"
          style={{ background: '#161b27', borderBottom: '1px solid #2a3347' }}
        >
          <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#ffffff' }}>Output</span>
          {props.isLive && !props.isBlank && (
            <span className="flex items-center gap-1 text-[9px] font-bold" style={{ color: '#dc2626' }}>
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              ON AIR
            </span>
          )}
          {liveMediaType && props.isLive && (
            <span className="text-[9px] px-1.5 py-0.5 rounded" style={{ background: '#a855f722', color: '#a855f7' }}>
              {liveMediaType === 'video' ? '🎬' : liveMediaType === 'pdf' ? '📄' : '🖼'}
            </span>
          )}
        </div>
        {/* OutputPanel — scrollable within its half */}
        <div className="flex-1 overflow-y-auto">
          <OutputPanel
            {...panelProps}
            liveSlide={liveSlide}
            background={liveBackground}
            imageFill={liveImageFill}
            textStyle={liveTextStyle}
            liveMediaUrl={liveMediaUrl}
            liveMediaType={liveMediaType}
            runningText={runningText}
            chromaKey={chromaKey}
            keyLive={keyLive}
            subtitle={subtitle}
            subtitleSize={subtitleSize}
          />
        </div>
      </div>

      {/* ── BOTTOM TABS: Format | Run Text | Props | Stage — remaining height ── */}
      <div className="flex flex-col flex-1 overflow-hidden">
        <div
          className="flex items-center px-3 h-8 gap-1 flex-shrink-0"
          style={{ background: '#161b27', borderBottom: '1px solid #2a3347' }}
        >
          {(['format', 'studio', 'props', 'stage'] as BottomTab[]).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className="px-3 py-0.5 rounded text-xs font-medium transition-colors capitalize"
              style={{
                background:   tab === t ? '#1e2535' : 'transparent',
                color:        '#ffffff',
                borderBottom: tab === t ? '2px solid #3b82f6' : '2px solid transparent',
              }}
            >
              {t === 'format' ? 'Format' : t === 'studio' ? 'Run Text' : t === 'props' ? 'Props' : 'Stage'}
              {t === 'props' && propsOnCount > 0 && (
                <span className="ml-1 text-[9px] px-1 rounded-full font-bold" style={{ background: '#16a34a', color: '#fff' }}>{propsOnCount}</span>
              )}
              {t === 'stage' && stageActive && (
                <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full align-middle" style={{ background: '#facc15' }} />
              )}
            </button>
          ))}
          <div className="flex-1" />
          {tab === 'format' && (
            <span className="text-[9px]" style={{ color: '#374151' }}>
              {activeItem.title.substring(0, 18)}{activeItem.title.length > 18 ? '…' : ''}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-hidden flex flex-col">
          {tab === 'format' && isEmpty && (
            <div className="flex-1 flex items-center justify-center px-6 text-center text-xs" style={{ color: '#475569' }}>
              Pilih item di Urutan Ibadah untuk mengatur background dan teks.
            </div>
          )}
          {tab === 'format' && !isEmpty && (
            <FormatPanel
              background={activeItem.background}
              textStyle={activeItem.textStyle}
              onUpdateBackground={onUpdateBackground}
              onUpdateTextStyle={onUpdateTextStyle}
              lib={bgLibrary}
            />
          )}
          {tab === 'studio' && (
            <StudioPanel liveSlide={liveSlide} runningText={runningText} onRunningText={onRunningText} />
          )}
          {tab === 'props' && propsPanel}
          {tab === 'stage' && stagePanel}
        </div>
      </div>
    </div>
  )
}
