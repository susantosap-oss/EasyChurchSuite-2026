declare global {
  interface NativeDisplay {
    id: number
    label: string
    bounds: { x: number; y: number; width: number; height: number }
    isPrimary: boolean
    /** Physical connector reported by Windows (HDMI / DVI / VGA / DisplayPort / SDI / Internal …) — null if unknown */
    connector: string | null
  }

  interface NativeSettings {
    output: {
      display1: { enabled: boolean; displayId: number | null }
      display2: { enabled: boolean; displayId: number | null; mode: string }
      display3: { enabled: boolean; displayId: number | null }
    }
    performance: { hardwareAcceleration: boolean; gpuRasterization: boolean; maxMemoryMB: number }
  }

  interface ElectronAPI {
    getDisplays: () => Promise<NativeDisplay[]>
    /** Monitor plugged / unplugged; returns an unsubscribe function */
    onDisplaysChanged?: (cb: () => void) => () => void
    /** Persist native settings (read at startup) and (re)open output windows */
    applyNativeSettings?: (s: NativeSettings) => Promise<void>
    /** GPU feature status from Chromium */
    getGpuInfo?: () => Promise<Record<string, string>>
    /** CPU / RAM / Windows of this PC (Settings → Spesifikasi PC) */
    systemInfo?: () => Promise<{ cpu: string; threads: number; ramGB: number; os: string; build: string; arch: string; displays: number }>
    /** Crash log location (userData/logs/crash.log) */
    logInfo?: () => Promise<{ dir: string; file: string }>
    /** Open the log folder in Explorer */
    openLogs?: () => Promise<string>
    relaunch?: () => void
    /** COM ports with Device Manager names (HDMI matrix control) */
    matrixListPorts?: () => Promise<{ port: string; name: string }[]>
    /** Send RS-232 commands to the HDMI matrix; replies are printable text with \xNN escapes */
    matrixSend?: (req: {
      port: string; baud: number; commands: string[]; lineEnding: 'none' | 'cr' | 'lf' | 'crlf'; gapMs?: number
    }) => Promise<{ ok: boolean; error?: string; replies: string[] }>
    /** Phone remote: push the operator snapshot (JSON) to connected phones */
    remoteSendState?: (json: string) => void
    remoteInfo?: () => Promise<RemoteInfo | null>
    /** Stage display: push its state (JSON) to the Stage window and Stage browsers */
    stageSendState?: (json: string) => void
    /** New Operator / Speaker keys — old phone links stop working */
    remoteRegenerate?: () => Promise<RemoteInfo | null>
    onRemoteCommand?: (cb: (cmd: unknown) => void) => () => void
    onRemoteClients?: (cb: (clients: RemoteInfo['clients']) => void) => () => void
    /** Pointer keys to take Windows-wide while ECS is not focused (null = none) */
    pointerGlobal?: (keys: Record<'next' | 'prev' | 'blank', string[]> | null) => void
    onPointerAction?: (cb: (action: 'next' | 'prev' | 'blank') => void) => () => void
    /** Slide Show PowerPoint: play the kept presentation full screen on Display 1 */
    slideshowStart?: (req: { path: string; replace?: { from: string; to: string }[] }) =>
      Promise<{ ok: true; total: number; visible: number[] } | { error: string }>
    /** next | prev | black | stop | goto <slide> */
    slideshowCmd?: (cmd: string) => void
    onSlideshowEvent?: (cb: (e: import('@/lib/slideshow').ShowEvent) => void) => () => void
  }

  interface RemoteInfo {
    port: number
    addresses: { name: string; address: string }[]
    keys: { operator: string; speaker: string; stage: string }
    clients: { operator: number; speaker: number; stage: number }
  }

  interface Window {
    electronAPI?: ElectronAPI
  }
}

export {}
