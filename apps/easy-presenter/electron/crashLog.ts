/**
 * Crash / stability log — userData/logs/crash.log (the previous one is kept as crash.old.log).
 *
 * Written so a crash at church can be traced afterwards: renderer / GPU process crashes, windows
 * that stop responding, monitors plugged / unplugged (videotron senders re-sync their HDMI), sleep /
 * resume, errors in the main process and the windows, and a heartbeat every 5 minutes. A session
 * that never reached a clean quit (PC froze, power cut, process killed) is reported at the next start.
 */
import { app, screen, powerMonitor, type BrowserWindow, type WebContents } from 'electron'
import { join } from 'path'
import os from 'os'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync, unlinkSync } from 'fs'

const MAX_BYTES = 2 * 1024 * 1024
const HEARTBEAT_MS = 5 * 60 * 1000
/** Window console errors per session — a broken page must not flood the file */
const MAX_CONSOLE_ERRORS = 60

let logDir = ''
let logFile = ''
let sessionFile = ''
let consoleErrors = 0

export function crashLogDir(): string { return logDir }
export function crashLogFile(): string { return logFile }

function stamp(): string {
  const d = new Date()
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function logLine(kind: string, msg: string): void {
  if (!logFile) return
  try {
    if (existsSync(logFile) && statSync(logFile).size > MAX_BYTES) {
      const old = join(logDir, 'crash.old.log')
      if (existsSync(old)) unlinkSync(old)
      renameSync(logFile, old)
    }
    appendFileSync(logFile, `[${stamp()}] ${kind.padEnd(10)} ${msg}\n`)
  } catch { /* disk full / read-only profile: never let logging break the app */ }
}

const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`

function displaysSummary(): string {
  try {
    const primary = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((d, i) =>
      `#${i + 1}${d.id === primary ? '*' : ''} id=${d.id} "${d.label || '-'}" ${d.bounds.width}x${d.bounds.height}` +
      `@${d.bounds.x},${d.bounds.y} scale=${d.scaleFactor} ${d.displayFrequency ? `${d.displayFrequency}Hz` : ''}`.trim(),
    ).join(' | ')
  } catch { return '?' }
}

function memorySummary(): string {
  try {
    const procs = app.getAppMetrics()
    const total = procs.reduce((s, p) => s + (p.memory?.workingSetSize ?? 0), 0) * 1024
    const gpu = procs.find(p => p.type === 'GPU')
    return `app=${mb(total)} (${procs.length} proses${gpu ? `, GPU ${mb((gpu.memory?.workingSetSize ?? 0) * 1024)}` : ''})` +
      ` · RAM bebas ${mb(os.freemem())} / ${mb(os.totalmem())}`
  } catch { return '?' }
}

/** Which window a WebContents belongs to, for the log ("Operator", "Output 1", …) */
export type WindowNamer = (wc: WebContents) => string

export interface CrashLogOptions {
  nameOf: WindowNamer
  /** A window's page process died (not a clean exit) — e.g. reload an output window */
  onRendererGone?: (wc: WebContents, reason: string) => void
  /** Native settings worth recording at start (GPU flags, memory limit) */
  settings: () => unknown
}

/** Call once, before app 'ready' (creates the folder, checks the previous session) */
export function initCrashLog(opts: CrashLogOptions): void {
  logDir = join(app.getPath('userData'), 'logs')
  logFile = join(logDir, 'crash.log')
  sessionFile = join(logDir, 'session.json')
  try { mkdirSync(logDir, { recursive: true }) } catch { /* ignore */ }

  // ── Previous session: still marked running = it never quit cleanly ──
  try {
    if (existsSync(sessionFile)) {
      const prev = JSON.parse(readFileSync(sessionFile, 'utf8')) as { running?: boolean; started?: string; lastBeat?: string }
      if (prev.running) {
        logLine('ABNORMAL', `Sesi sebelumnya (mulai ${prev.started ?? '?'}) TIDAK ditutup normal — ` +
          `terakhir aktif ${prev.lastBeat ?? prev.started ?? '?'}. Kemungkinan PC hang / restart paksa / mati listrik / aplikasi di-kill.`)
      }
    }
  } catch { /* corrupt marker */ }

  const uptimeMin = Math.round(os.uptime() / 60)
  logLine('START', `EasyChurch Suite ${app.getVersion()} · Electron ${process.versions.electron} · ` +
    `${os.type()} ${os.release()} ${os.arch()} · CPU ${os.cpus()[0]?.model?.trim() ?? '?'} x${os.cpus().length} · ` +
    `RAM ${mb(os.totalmem())} · Windows menyala ${uptimeMin} menit`)
  logLine('SETTINGS', JSON.stringify(opts.settings()))
  writeSession(true)

  process.on('uncaughtException', err => logLine('MAIN-ERR', err?.stack ?? String(err)))
  process.on('unhandledRejection', err => logLine('MAIN-ERR', `unhandled rejection: ${err instanceof Error ? err.stack : String(err)}`))

  app.on('render-process-gone', (_e, wc, details) => {
    const name = safeName(opts.nameOf, wc)
    logLine('CRASH', `Jendela ${name}: proses halaman berhenti — reason=${details.reason} exitCode=${details.exitCode} · ${memorySummary()}`)
    if (details.reason !== 'clean-exit') opts.onRendererGone?.(wc, details.reason)
  })
  app.on('child-process-gone', (_e, details) => {
    // GPU crashes are the usual sign of a graphics-driver problem
    logLine(details.type === 'GPU' ? 'GPU-CRASH' : 'CHILD-GONE',
      `${details.type}${details.name ? ` (${details.name})` : ''}: reason=${details.reason} exitCode=${details.exitCode} · ${memorySummary()}`)
  })

  app.on('browser-window-created', (_e, win: BrowserWindow) => watchWindow(win, opts.nameOf))

  app.whenReady().then(() => {
    logLine('DISPLAYS', displaysSummary())
    app.getGPUInfo('basic').then(info => {
      const g = info as { gpuDevice?: Array<{ vendorId: number; deviceId: number; active?: boolean; driverVendor?: string; driverVersion?: string }> }
      const devs = (g.gpuDevice ?? []).map(d =>
        `${d.active ? '*' : ''}vendor=0x${d.vendorId.toString(16)} device=0x${d.deviceId.toString(16)}` +
        `${d.driverVersion ? ` driver=${d.driverVendor ?? ''} ${d.driverVersion}` : ''}`)
      logLine('GPU', devs.join(' | ') || 'tidak terbaca')
    }).catch(() => logLine('GPU', 'tidak terbaca'))
    // Feature status is only final once the GPU process reported in (it reads "software" before that)
    let featLogged = false
    const logFeatures = () => {
      if (featLogged) return
      featLogged = true
      try {
        const feat = app.getGPUFeatureStatus() as unknown as Record<string, string>
        logLine('GPU-FEAT', Object.entries(feat).map(([k, v]) => `${k}=${v}`).join(' '))
      } catch { /* ignore */ }
    }
    app.once('gpu-info-update', () => setTimeout(logFeatures, 2000))
    setTimeout(logFeatures, 20_000).unref()

    // Monitors: a videotron sender (Novastar) re-syncing shows up as remove + add
    screen.on('display-added', (_e, d) => logLine('DISPLAY+', `ditambah id=${d.id} "${d.label || '-'}" ${d.bounds.width}x${d.bounds.height} → ${displaysSummary()}`))
    screen.on('display-removed', (_e, d) => logLine('DISPLAY-', `dilepas id=${d.id} "${d.label || '-'}" → ${displaysSummary()}`))
    screen.on('display-metrics-changed', (_e, d, changed) => changed.length > 0 &&
      logLine('DISPLAY~', `berubah id=${d.id} "${d.label || '-'}" (${changed.join(', ')}) ${d.bounds.width}x${d.bounds.height} scale=${d.scaleFactor}`))

    powerMonitor.on('suspend', () => logLine('POWER', 'PC sleep / suspend'))
    powerMonitor.on('resume', () => logLine('POWER', 'PC bangun dari sleep'))
    powerMonitor.on('shutdown', () => logLine('POWER', 'Windows shutdown / restart'))

    setInterval(() => {
      logLine('BEAT', memorySummary())
      writeSession(true)
    }, HEARTBEAT_MS).unref()
  }).catch(() => { /* app failed to start: the server log covers it */ })

  app.on('will-quit', () => {
    logLine('QUIT', 'Aplikasi ditutup normal')
    writeSession(false)
  })
}

function writeSession(running: boolean): void {
  try {
    let started = stamp()
    if (existsSync(sessionFile) && running) {
      const cur = JSON.parse(readFileSync(sessionFile, 'utf8')) as { running?: boolean; started?: string; pid?: number }
      if (cur.running && cur.pid === process.pid && cur.started) started = cur.started
    }
    writeFileSync(sessionFile, JSON.stringify({ running, pid: process.pid, started, lastBeat: stamp() }))
  } catch { /* ignore */ }
}

function safeName(nameOf: WindowNamer, wc: WebContents): string {
  try { return nameOf(wc) } catch { return '?' }
}

function watchWindow(win: BrowserWindow, nameOf: WindowNamer): void {
  const wc = win.webContents
  win.on('unresponsive', () => logLine('HANG', `Jendela ${safeName(nameOf, wc)} tidak merespons · ${memorySummary()}`))
  win.on('responsive', () => logLine('HANG-OK', `Jendela ${safeName(nameOf, wc)} merespons lagi`))
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) logLine('LOAD-FAIL', `Jendela ${safeName(nameOf, wc)}: ${desc} (${code}) ${url}`)
  })
  wc.on('console-message', (_e, level, message, line, sourceId) => {
    if (level < 3 || consoleErrors >= MAX_CONSOLE_ERRORS) return
    consoleErrors++
    const where = sourceId ? ` @ ${sourceId.split('/').pop()}:${line}` : ''
    logLine('PAGE-ERR', `Jendela ${safeName(nameOf, wc)}: ${message.slice(0, 500)}${where}` +
      (consoleErrors === MAX_CONSOLE_ERRORS ? ' (batas error per sesi tercapai, error berikutnya tidak dicatat)' : ''))
  })
}
