import { app, BrowserWindow, screen, ipcMain, dialog, shell, globalShortcut, type Display, type WebContents } from 'electron'
import { join, dirname } from 'path'
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, createWriteStream, readdirSync } from 'fs'
import { execFile, spawn, type ChildProcess } from 'child_process'
import http from 'http'
import net from 'net'
import os from 'os'
import { RemoteServer } from './remote'
import { listSerialPorts, sendMatrix, type MatrixSendRequest } from './matrix'
import { initCrashLog, logLine, crashLogDir, crashLogFile } from './crashLog'
import { SlideShowRunner, type ShowEvent } from './slideshow'

// One running instance only — a second copy would start a second server on the same data
if (!app.requestSingleInstanceLock()) app.quit()

// ── Native settings (written by the renderer via Settings ⚙, read before app start) ──

interface OutputTarget { enabled: boolean; displayId: number | null }
interface NativeSettings {
  output: { display1: OutputTarget; display2: OutputTarget & { mode: string }; display3: OutputTarget }
  performance: { hardwareAcceleration: boolean; gpuRasterization: boolean; maxMemoryMB: number }
}

const DEFAULT_NATIVE: NativeSettings = {
  output: {
    display1: { enabled: true, displayId: null },
    display2: { enabled: false, displayId: null, mode: 'custom' },
    // Stage display on a screen of its own (pulpit TV, e.g. over an HDMI-over-LAN extender)
    display3: { enabled: false, displayId: null },
  },
  performance: { hardwareAcceleration: true, gpuRasterization: true, maxMemoryMB: 4096 },
}

const SETTINGS_FILE = join(app.getPath('userData'), 'presenter-native.json')

function loadNative(): NativeSettings {
  try {
    if (existsSync(SETTINGS_FILE)) {
      const raw = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')) as Partial<NativeSettings>
      return {
        output: { ...DEFAULT_NATIVE.output, ...raw.output },
        performance: { ...DEFAULT_NATIVE.performance, ...raw.performance },
      }
    }
  } catch { /* corrupt file → defaults */ }
  return DEFAULT_NATIVE
}

let native = loadNative()

// Installed app: FFmpeg ships in resources/ffmpeg (video conversion for low-end PCs).
// The Next.js server finds it through this variable; dev falls back to FFmpeg on PATH.
const bundledFfmpeg = join(process.resourcesPath ?? '', 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
if (app.isPackaged && existsSync(bundledFfmpeg)) process.env.EASYCHURCH_FFMPEG = bundledFfmpeg

// GPU / memory flags must be set before the app is ready (changes need a restart)
if (!native.performance.hardwareAcceleration) {
  app.disableHardwareAcceleration()
} else if (native.performance.gpuRasterization) {
  app.commandLine.appendSwitch('enable-gpu-rasterization')
  app.commandLine.appendSwitch('enable-zero-copy')
}
app.commandLine.appendSwitch('js-flags', `--max-old-space-size=${native.performance.maxMemoryMB}`)
// Keep output animations / video running when windows are not focused
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')

// ── Windows ──

let operatorWindow: BrowserWindow | null = null
type OutputN = 1 | 2 | 3
const outputWindows = new Map<OutputN, BrowserWindow>()
/** URL each output window has loaded (Display 2 switches between /output and the Stage page) */
const outputUrls = new Map<OutputN, string>()

const isDev = !app.isPackaged
const DEV_URL = 'http://localhost:3001'
let baseUrl = DEV_URL   // installed app: the bundled server on 127.0.0.1:<free port>

// ── Crash log (userData/logs/crash.log) ──

function windowName(wc: WebContents): string {
  if (operatorWindow && !operatorWindow.isDestroyed() && operatorWindow.webContents === wc) return 'Operator'
  for (const [n, w] of outputWindows) if (!w.isDestroyed() && w.webContents === wc) return n === 3 ? 'Stage (Display 3)' : `Output ${n}`
  return 'lain'
}

/** Page process of a window died: reload it so the screen does not stay black — at most 3× per 10 min */
const recoveries = new Map<number, number[]>()
let quitting = false
app.on('before-quit', () => { quitting = true })
function recoverWindow(wc: WebContents, reason: string) {
  if (quitting) return
  const now = Date.now()
  const recent = (recoveries.get(wc.id) ?? []).filter(t => now - t < 10 * 60_000)
  const name = windowName(wc)
  if (recent.length >= 3) { logLine('RECOVER', `Jendela ${name}: sudah 3× crash dalam 10 menit — tidak di-reload otomatis lagi`); return }
  recoveries.set(wc.id, [...recent, now])
  setTimeout(() => {
    if (wc.isDestroyed()) return
    logLine('RECOVER', `Jendela ${name}: dimuat ulang otomatis`)
    wc.reload()
  }, 1500)
}

initCrashLog({ nameOf: windowName, onRendererGone: recoverWindow, settings: () => native })
let serverProcess: ChildProcess | null = null

// ── Bundled server (installed app) ──

function findFreePort(preferred: number): Promise<number> {
  return new Promise(resolve => {
    const srv = net.createServer()
    srv.once('error', () => {
      const any = net.createServer()
      any.listen(0, '127.0.0.1', () => {
        const port = (any.address() as net.AddressInfo).port
        any.close(() => resolve(port))
      })
    })
    srv.listen(preferred, '127.0.0.1', () => srv.close(() => resolve(preferred)))
  })
}

function waitForHttp(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const attempt = () => {
      http.get(url, res => { res.resume(); resolve() })
        .on('error', () => {
          if (Date.now() > deadline) reject(new Error('Server tidak merespons'))
          else setTimeout(attempt, 300)
        })
    }
    attempt()
  })
}

/**
 * Copy the backgrounds shipped with the installer (ECsuite001.mp4 …, ECsuite01.jpg …) into the
 * background library. Each file is copied once: a file the church deleted from the library is
 * not brought back, while backgrounds added in a newer installer still arrive.
 */
function installBundledBackgrounds(srcDir: string, destDir: string) {
  try {
    if (!existsSync(srcDir)) return
    mkdirSync(destDir, { recursive: true })
    const markerPath = join(destDir, '.bundled.json')
    const done: string[] = existsSync(markerPath) ? JSON.parse(readFileSync(markerPath, 'utf8')) : []
    const copied = new Set(done)
    for (const name of readdirSync(srcDir)) {
      if (name === 'manifest.json' || copied.has(name)) continue
      const dest = join(destDir, name)
      if (!existsSync(dest)) copyFileSync(join(srcDir, name), dest)
      copied.add(name)
    }
    writeFileSync(markerPath, JSON.stringify([...copied].sort(), null, 2))
  } catch (err) {
    console.error('[backgrounds] bundled copy failed:', err)
  }
}

/** Start the bundled Next.js server with Electron's Node; data lives in %APPDATA%/EasyChurch Suite/data */
async function startBundledServer(): Promise<string> {
  const resources = process.resourcesPath
  const serverJs  = join(resources, 'server', 'apps', 'easy-presenter', 'server.js')
  const dataDir   = join(app.getPath('userData'), 'data')
  const dbPath    = join(dataDir, 'easy_bible.db')
  mkdirSync(dataDir, { recursive: true })
  // First run: copy the starter database (TB + KJV) out of the read-only install folder
  if (!existsSync(dbPath)) copyFileSync(join(resources, 'seed', 'easy_bible.db'), dbPath)
  installBundledBackgrounds(join(resources, 'backgrounds'), join(dataDir, 'backgrounds'))

  const port = await findFreePort(3901)
  const log  = createWriteStream(join(app.getPath('userData'), 'server.log'), { flags: 'w' })
  serverProcess = spawn(process.execPath, [serverJs], {
    cwd: dirname(serverJs),
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
      DB_PATH: dbPath,
      // Free fonts shipped for PPTX → PDF (lent to PowerPoint during a conversion)
      EC_BUNDLED_FONTS: join(resources, 'fonts'),
      NODE_OPTIONS: `--max-old-space-size=${native.performance.maxMemoryMB}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  serverProcess.stdout?.pipe(log)
  serverProcess.stderr?.pipe(log)

  const url = `http://127.0.0.1:${port}`
  await waitForHttp(`${url}/api/settings/`, 45_000)
  return url
}

// Startup splash with the app logo (build/logo-app.png in dev, assets/logo-app.png when installed)
function splashUrl(): string {
  let logo = ''
  try {
    const p = join(__dirname, app.isPackaged ? '../assets/logo-app.png' : '../build/logo-app.png')
    if (existsSync(p)) logo = `<img src="data:image/png;base64,${readFileSync(p).toString('base64')}" width="220" height="220" style="margin-bottom:18px">`
  } catch { /* text only */ }
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(
    '<body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
    `background:#0f172a;color:#94a3b8;font-family:Segoe UI,sans-serif">${logo}<div>Memulai EasyChurch Suite…</div></body>`)
}

const webPreferences = () => ({
  nodeIntegration: false,
  contextIsolation: true,
  preload: join(__dirname, 'preload.js'),
  backgroundThrottling: false,
})

function createOperatorWindow() {
  operatorWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0f172a',
    titleBarStyle: 'hiddenInset',
    frame: process.platform !== 'darwin',
    // The default File/Edit/View menu bar only eats vertical space (Alt still shows it)
    autoHideMenuBar: true,
    webPreferences: webPreferences(),
    title: 'EasyChurch Suite',
    show: false,
  })

  operatorWindow.once('ready-to-show', () => operatorWindow!.maximize())
  // Pointer Windows-wide only while ECS itself is not focused (focused: the page handles the keys)
  operatorWindow.on('focus', syncPointerKeys)
  operatorWindow.on('blur', syncPointerKeys)
  operatorWindow.loadURL(isDev ? DEV_URL : splashUrl())

  operatorWindow.on('closed', () => {
    operatorWindow = null
    outputWindows.forEach(w => w.close())
  })
}

/** Display for output N: the chosen one, else the Nth secondary screen; null when only one screen exists */
function pickDisplay(n: OutputN, wantedId: number | null): Display | null {
  const all = screen.getAllDisplays()
  const primary = screen.getPrimaryDisplay()
  if (wantedId != null) {
    const d = all.find(x => x.id === wantedId)
    if (d) return d
  }
  const secondary = all.filter(d => d.id !== primary.id)
  // Stage never falls back onto another output's screen: only its own (third secondary) one
  if (n === 3) return secondary[2] ?? null
  return secondary[n - 1] ?? secondary[0] ?? null
}

/** The Stage page (served by the remote server); a notice when that server could not start */
function stageUrl(): string {
  return remote?.localStageUrl() ?? 'data:text/html;charset=utf-8,' + encodeURIComponent(
    '<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#000;color:#fca5a5;' +
    'font:28px Segoe UI,sans-serif;text-align:center">Stage tidak bisa tampil: server Remote tidak berjalan<br>(port 3902–3911 terpakai)</body>')
}

function outputUrl(n: OutputN): string {
  if (n === 3 || (n === 2 && native.output.display2.mode === 'stage')) return stageUrl()
  return `${baseUrl}/output/?display=${n}`
}

function openOutput(n: OutputN, displayId: number | null) {
  const display = pickDisplay(n, displayId)
  // Single screen (laptop without projector): a floating output window would cover the
  // operator UI, and the OUTPUT preview in the right panel already shows the same thing
  if (!display) { outputWindows.get(n)?.close(); return }
  let win = outputWindows.get(n)

  if (!win || win.isDestroyed()) {
    win = new BrowserWindow({
      backgroundColor: '#000000',
      frame: false,
      webPreferences: webPreferences(),
      title: n === 3 ? 'EasyChurch Suite Stage' : `EasyChurch Suite Output ${n}`,
      show: false,
      skipTaskbar: true,
    })
    const created = win
    win.once('ready-to-show', () => created.show())
    win.on('closed', () => { if (outputWindows.get(n) === created) { outputWindows.delete(n); outputUrls.delete(n) } })
    outputWindows.set(n, win)
  }
  const url = outputUrl(n)
  if (outputUrls.get(n) !== url) { outputUrls.set(n, url); void win.loadURL(url) }

  win.setFullScreen(false)
  win.setBounds(display.bounds)
  win.setFullScreen(true)
}

function applyOutputs(s: NativeSettings) {
  ;([1, 2, 3] as const).forEach(n => {
    const t = s.output[`display${n}`]
    if (t.enabled) openOutput(n, t.displayId)
    else outputWindows.get(n)?.close()
  })
}

// ── Connector detection (Windows WMI: VideoOutputTechnology) ──

const OUTPUT_TECH: Record<number, string> = {
  0: 'VGA', 1: 'S-Video', 2: 'Composite', 3: 'Component', 4: 'DVI', 5: 'HDMI', 6: 'LVDS',
  8: 'D-Jpn', 9: 'SDI', 10: 'DisplayPort', 11: 'DisplayPort', 12: 'UDI', 13: 'UDI',
  14: 'SDTV', 15: 'Miracast', 16: 'Wired', 2147483648: 'Internal',
}

interface WmiMonitor { name: string; tech: number }
let connectorCache: WmiMonitor[] | null = null

function detectConnectors(): Promise<WmiMonitor[]> {
  if (connectorCache) return Promise.resolve(connectorCache)
  if (process.platform !== 'win32') return Promise.resolve([])
  const ps = [
    '$c = Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorConnectionParams -ErrorAction SilentlyContinue',
    '$i = Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorID -ErrorAction SilentlyContinue',
    '@($c | ForEach-Object { $inst = $_.InstanceName; $id = $i | Where-Object { $_.InstanceName -eq $inst } | Select-Object -First 1;',
    '  $name = if ($id) { -join ($id.UserFriendlyName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) } else { "" };',
    '  [pscustomobject]@{ name = $name; tech = [int64]$_.VideoOutputTechnology } }) | ConvertTo-Json -Compress',
  ].join(' ')
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 10_000 }, (err, stdout) => {
      if (err || !stdout.trim()) { resolve([]); return }
      try {
        const parsed = JSON.parse(stdout) as WmiMonitor | WmiMonitor[]
        connectorCache = (Array.isArray(parsed) ? parsed : [parsed])
          .map(m => ({ ...m, name: (m.name ?? '').replace(/\u0000/g, '').trim() }))
      } catch { connectorCache = [] }
      resolve(connectorCache)
    })
  })
}

async function listDisplays() {
  const all = screen.getAllDisplays()
  const primaryId = screen.getPrimaryDisplay().id
  const wmi = await detectConnectors()
  return all.map((d, idx) => {
    const label = d.label || `Display ${idx + 1}`
    // Match Electron's monitor name with the WMI friendly name; fall back to enumeration order
    const byName = wmi.find(m => m.name && label.toLowerCase().includes(m.name.toLowerCase()))
    const match  = byName ?? (wmi.length === all.length ? wmi[idx] : undefined)
    return {
      id: d.id,
      label,
      bounds: d.bounds,
      isPrimary: d.id === primaryId,
      connector: match ? (OUTPUT_TECH[match.tech] ?? 'Other') : (d.internal ? 'Internal' : null),
    }
  })
}

// ── IPC ──

ipcMain.handle('app:get-displays', () => listDisplays())

ipcMain.handle('settings:apply-native', (_event, s: NativeSettings) => {
  native = { output: { ...DEFAULT_NATIVE.output, ...s.output }, performance: { ...DEFAULT_NATIVE.performance, ...s.performance } }
  try { writeFileSync(SETTINGS_FILE, JSON.stringify(native, null, 2)) } catch { /* read-only profile */ }
  applyOutputs(native)
})

// ── HDMI matrix (Wall mode) over RS-232 ──

ipcMain.handle('matrix:list-ports', () => listSerialPorts())
ipcMain.handle('matrix:send', (_event, req: MatrixSendRequest) => sendMatrix(req))

ipcMain.handle('app:log-info', () => ({ dir: crashLogDir(), file: crashLogFile() }))
ipcMain.handle('app:open-logs', () => shell.openPath(crashLogDir()))

// ── Presentation pointer while another program has the focus ──
// The page asks for it only while a PPT / PDF is on air (or Slide Show PowerPoint runs), with keys nobody
// types with (Page Up / Down, media, F keys). Registered only while the operator window is NOT focused,
// so other programs keep their keys the rest of the time.

type PointerAction = 'next' | 'prev' | 'blank'
let pointerKeys: Record<PointerAction, string[]> | null = null
const pointerRegistered: string[] = []
const pointerLastHit = new Map<string, number>()

const ACCEL: Record<string, string> = {
  PageDown: 'PageDown', PageUp: 'PageUp',
  MediaTrackNext: 'MediaNextTrack', MediaTrackPrevious: 'MediaPreviousTrack', MediaPlayPause: 'MediaPlayPause',
  AudioVolumeUp: 'VolumeUp', AudioVolumeDown: 'VolumeDown', AudioVolumeMute: 'VolumeMute',
}
/** Page token (e.key, "Shift+F5") → Electron accelerator; null = never taken Windows-wide */
function toAccelerator(token: string): string | null {
  const shift = token.startsWith('Shift+')
  const k = shift ? token.slice(6) : token
  const a = ACCEL[k] ?? (/^F\d{1,2}$/.test(k) ? k : null)
  return a ? (shift ? `Shift+${a}` : a) : null
}

function syncPointerKeys() {
  for (const a of pointerRegistered.splice(0)) globalShortcut.unregister(a)
  const win = operatorWindow
  if (!pointerKeys || !win || win.isDestroyed() || win.isFocused()) return
  for (const action of ['next', 'prev', 'blank'] as const) {
    for (const token of pointerKeys[action]) {
      const accel = toAccelerator(token)
      if (!accel || pointerRegistered.includes(accel)) continue
      try {
        const ok = globalShortcut.register(accel, () => {
          // Key auto-repeat (button held down) must not race through the deck
          const now = Date.now()
          if (now - (pointerLastHit.get(accel) ?? 0) < 300) return
          pointerLastHit.set(accel, now)
          operatorWindow?.webContents.send('pointer:action', action)
        })
        if (ok) pointerRegistered.push(accel)
      } catch { /* taken by another program */ }
    }
  }
}

ipcMain.on('pointer:global', (_event, keys: Record<PointerAction, string[]> | null) => {
  pointerKeys = keys && Array.isArray(keys.next) ? keys : null
  syncPointerKeys()
})

// ── Slide Show PowerPoint (speaker's presentation with its animations, on Display 1) ──

const slideShow = new SlideShowRunner()
let showHidOutput = false
/** The show running now: replayed on the new Display 1 when a screen is plugged / unplugged */
let showReq: { path: string; replace: { from: string; to: string }[] } | null = null
let showSlide = 1
/** Where the running show is: "x,y,w,h", or '' in a window */
let showAt = ''
/** Each start gets a number; events of a show that was replaced are not passed on */
let showGen = 0

/** Display 1 in physical pixels "x,y,w,h"; null = no Display 1 screen (PowerPoint plays in a window) */
function showRect(): string | null {
  const t = native.output.display1
  const display = t.enabled ? pickDisplay(1, t.displayId) : null
  const r = display ? screen.dipToScreenRect(null, display.bounds) : null
  return r ? `${r.x},${r.y},${r.width},${r.height}` : null
}

function runShow(req: { path: string; replace: { from: string; to: string }[] }, gotoSlide: number | null,
  settle: (r: { ok: true; total: number; visible: number[] } | { error: string }) => void) {
  const gen = ++showGen
  const rect = showRect()
  showAt = rect ?? ''
  let settled = false
  const done = (r: Parameters<typeof settle>[0]) => { if (!settled) { settled = true; settle(r) } }
  logLine('SLIDESHOW', `Mulai: ${req.path}${rect ? ` di ${rect}` : ' (jendela — tidak ada layar Display 1)'}`)
  showReq = req
  slideShow.start(req.path, req.replace, rect, (e: ShowEvent) => {
    if (gen !== showGen) return   // replaced by a restart on another screen
    if (e.t === 'started') {
      logLine('SLIDESHOW', `Tampil: ${e.placed ?? '?'} · ${e.total} slide`)
      if (gotoSlide && gotoSlide > 1) slideShow.send(`goto ${gotoSlide}`)
      // PowerPoint now covers Display 1: ECS's own output steps aside until the show ends
      const out = outputWindows.get(1)
      if (rect && out && !out.isDestroyed() && out.isVisible()) { out.hide(); showHidOutput = true }
      // Keyboard / pointer back to ECS (PowerPoint took the focus), which forwards them to the show
      if (rect && operatorWindow && !operatorWindow.isDestroyed()) {
        operatorWindow.setAlwaysOnTop(true)
        operatorWindow.focus()
        operatorWindow.setAlwaysOnTop(false)
      }
      done({ ok: true, total: e.total, visible: e.visible })
    }
    if (e.t === 'state') showSlide = e.slide
    if (e.t === 'error') { logLine('SLIDESHOW', `Error: ${e.msg}`); done({ error: e.msg }) }
    if (e.t === 'ended') {
      const out = outputWindows.get(1)
      if (showHidOutput && out && !out.isDestroyed()) out.showInactive()
      showHidOutput = false
      showReq = null
      done({ error: 'Slide show berhenti sebelum mulai' })
      logLine('SLIDESHOW', 'Selesai')
    }
    // A restart's "started" is not news for the operator UI (it keeps its state)
    if (e.t === 'started' && gotoSlide) return
    operatorWindow?.webContents.send('slideshow:event', e)
  })
}

/** Screen plugged / unplugged during a show: same slide again, on the (new) Display 1 */
function replaceShow() {
  const req = showReq
  if (!req || !slideShow.running) return
  const slide = showSlide
  const rect = showRect()
  if ((rect ?? '') === showAt) return   // Display 1 did not move (e.g. only the Stage screen changed)
  logLine('SLIDESHOW', `Layar berubah — slide show dipindah${rect ? ` ke ${rect}` : ' ke jendela'} (slide ${slide})`)
  showGen++                     // the old show's events (its "ended") are not passed on
  const out = outputWindows.get(1)
  if (showHidOutput && out && !out.isDestroyed()) out.showInactive()
  showHidOutput = false
  slideShow.stop(() => runShow(req, slide, r => {
    if ('error' in r) operatorWindow?.webContents.send('slideshow:event', { t: 'error', msg: r.error })
  }))
}

/** Resolves when the show is on screen ({ ok }) or could not start ({ error }) */
ipcMain.handle('slideshow:start', (_event, req: { path: string; replace?: { from: string; to: string }[] }) =>
  new Promise<{ ok: true; total: number; visible: number[] } | { error: string }>(resolve => {
    if (process.platform !== 'win32') { resolve({ error: 'Slide Show PowerPoint hanya di Windows' }); return }
    if (!req?.path || !/\.(pptx|pptm|ppsx|ppsm|potx|potm|ppt|pps)$/i.test(req.path) || !existsSync(req.path)) {
      resolve({ error: 'File presentasi tidak ditemukan' }); return
    }
    showSlide = 1
    runShow({ path: req.path, replace: req.replace ?? [] }, null, resolve)
  }))
ipcMain.on('slideshow:cmd', (_event, cmd: string) => {
  if (cmd === 'stop') slideShow.stop()
  else slideShow.send(String(cmd))
})

/** Settings → Spesifikasi PC: this PC next to the minimum */
ipcMain.handle('app:system-info', () => {
  const cpus = os.cpus()
  return {
    cpu: (cpus[0]?.model ?? '').replace(/\s+/g, ' ').trim(),
    threads: cpus.length,
    ramGB: Math.round(os.totalmem() / 1024 ** 3 * 10) / 10,
    os: typeof os.version === 'function' ? os.version() : os.type(),
    build: os.release(),
    arch: os.arch(),
    displays: screen.getAllDisplays().length,
  }
})

ipcMain.handle('app:gpu-info', () => app.getGPUFeatureStatus() as unknown as Record<string, string>)

// ── Phone remote (Operator / Speaker) ──

let remote: RemoteServer | null = null
// The operator may send its first state before the remote server is listening
let lastRemoteState = '{}'
let lastStageState = '{}'

/** Resolves once the server listens (or failed) — Stage windows need its address */
function startRemote(): Promise<void> {
  // build/icon.png in dev; copied next to dist-electron as assets/icon.png in the installed app
  const iconPath = join(__dirname, app.isPackaged ? '../assets/icon.png' : '../build/icon.png')
  remote = new RemoteServer(
    join(app.getPath('userData'), 'remote.json'),
    existsSync(iconPath) ? readFileSync(iconPath) : null,
    cmd => operatorWindow?.webContents.send('remote:command', cmd),
    clients => operatorWindow?.webContents.send('remote:clients', clients),
    path => new Promise((resolve, reject) => {
      http.get(baseUrl + path, res => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { body += chunk })
        res.on('end', () => resolve(body))
      }).on('error', reject)
    }),
    (path, out) => {
      http.get(baseUrl + path, res => {
        out.writeHead(res.statusCode ?? 502, {
          'Content-Type': res.headers['content-type'] ?? 'application/octet-stream',
          'Cache-Control': 'max-age=3600',
        })
        res.pipe(out)
      }).on('error', () => { out.writeHead(502); out.end() })
    },
  )
  return remote.start()
    .then(() => { remote?.setSnapshot(lastRemoteState); remote?.setStageSnapshot(lastStageState) })
    .catch(() => { remote = null })
}

ipcMain.on('remote:state', (_event, json: string) => {
  lastRemoteState = json
  remote?.setSnapshot(json)
})
ipcMain.on('stage:state', (_event, json: string) => {
  lastStageState = json
  remote?.setStageSnapshot(json)
})
ipcMain.handle('remote:info', () => remote?.info() ?? null)
ipcMain.handle('remote:regenerate', () => {
  const info = remote?.regenerateKeys() ?? null
  applyOutputs(native)   // Stage windows reload with the new Stage key
  return info
})

ipcMain.on('app:relaunch', () => {
  app.relaunch()
  app.exit(0)
})

app.on('second-instance', () => {
  if (operatorWindow) { if (operatorWindow.isMinimized()) operatorWindow.restore(); operatorWindow.focus() }
})

app.whenReady().then(async () => {
  createOperatorWindow()
  if (!isDev) {
    try {
      baseUrl = await startBundledServer()
      await operatorWindow?.loadURL(baseUrl)
    } catch (err) {
      dialog.showErrorBox('EasyChurch Suite gagal mulai',
        `${err instanceof Error ? err.message : String(err)}

Log: ${join(app.getPath('userData'), 'server.log')}`)
      app.quit()
      return
    }
  }
  // Remote first: the Stage output window loads its page from the remote server
  await startRemote()
  applyOutputs(native)

  // Monitor plugged / unplugged → re-place output windows
  const replace = () => {
    connectorCache = null
    applyOutputs(native)
    // Output windows are placed first: the show then goes onto the new Display 1
    setTimeout(replaceShow, 1500)
    operatorWindow?.webContents.send('displays:changed')
  }
  screen.on('display-added', replace)
  screen.on('display-removed', replace)

  app.on('activate', () => {
    if (!operatorWindow) createOperatorWindow()
  })
})

app.on('will-quit', () => { globalShortcut.unregisterAll(); slideShow.stop(); serverProcess?.kill(); remote?.stop() })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
