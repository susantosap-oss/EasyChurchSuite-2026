// Slide Show PowerPoint: PowerPoint itself plays the speaker's presentation (animations / builds per
// click), full screen on the Display 1 monitor. One PowerShell process per show drives it over COM:
// commands come in on stdin (next / prev / goto N / black / stop), state goes out on stdout as JSON
// lines, so the operator UI, Display 2 and the pointer follow every click — also clicks made in
// PowerPoint itself (polled).
import { spawn, type ChildProcess } from 'child_process'
import { createInterface } from 'readline'

export type ShowEvent =
  | { t: 'started'; total: number; visible: number[]; placed?: string }
  | { t: 'state'; slide: number; click: number; clicks: number; black: boolean }
  | { t: 'error'; msg: string }
  | { t: 'ended' }

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
# PowerPoint answers "busy" (RPC_E_SERVERCALL_RETRYLATER 0x8001010A) while it draws a transition: retry
function Com([scriptblock]$sb) {
  for ($i = 0; $i -lt 25; $i++) {
    try { return & $sb } catch {
      if ("$($_.Exception.Message)" -notmatch '8001010A|busy|sibuk') { throw }
      Start-Sleep -Milliseconds 120
    }
  }
  return & $sb
}
function Send($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 3)); [Console]::Out.Flush() }
Add-Type -Namespace EcShow -Name W -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct MONITORINFOEX {
  public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice; }
[DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
[DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, uint flags);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFOEX mi);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
'@
$app = $null; $deck = $null; $regKey = $null; $oldMon = $null; $hadMon = $false
try {
  # Physical pixels, same as the rectangle Electron sends
  [void][EcShow.W]::SetThreadDpiAwarenessContext([IntPtr](-4))
  try { $app = New-Object -ComObject PowerPoint.Application } catch { $app = New-Object -ComObject KWPP.Application }
  $deck = $app.Presentations.Open($env:EC_IN, -1, 0, 0)
  if ($env:EC_REPLACE) {
    foreach ($pair in ($env:EC_REPLACE -split [char]10)) {
      $p = $pair -split [char]9
      if ($p.Count -eq 2) { try { [void]$deck.Fonts.Replace($p[0], $p[1]) } catch {} }
    }
  }
  $total = $deck.Slides.Count
  $visible = @(foreach ($s in $deck.Slides) { if ($s.SlideShowTransition.Hidden -ne -1) { $s.SlideIndex } })
  if ($visible.Count -eq 0) { throw 'Semua slide disembunyikan (Hide Slide)' }
  $ss = $deck.SlideShowSettings
  $ss.ShowPresenterView = 0   # never Presenter View on the operator's screen
  $ss.AdvanceMode = 1         # manual: the speaker / operator decides, no rehearsed timings
  $ss.LoopUntilStopped = 0
  $ss.RangeType = 1
  $target = $null
  if ($env:EC_RECT) {
    $r = $env:EC_RECT -split ','
    $target = @{ x = [int]$r[0]; y = [int]$r[1]; w = [int]$r[2]; h = [int]$r[3] }
    $ss.ShowType = 1
    # PowerPoint's own "Monitor" choice (Slide Show → Monitor) is a registry value: point it at Display 1
    $pt = New-Object EcShow.W+POINT
    $pt.X = $target.x + [int]($target.w / 2); $pt.Y = $target.y + [int]($target.h / 2)
    $mi = New-Object EcShow.W+MONITORINFOEX
    $mi.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($mi)
    if ([EcShow.W]::GetMonitorInfo([EcShow.W]::MonitorFromPoint($pt, 2), [ref]$mi)) {
      try {
        $regKey = "HKCU:\Software\Microsoft\Office\$($app.Version)\PowerPoint\Options"
        if (-not (Test-Path $regKey)) { [void](New-Item $regKey -Force) }
        $prop = Get-ItemProperty $regKey -Name DisplayMonitor -ErrorAction SilentlyContinue
        if ($prop) { $hadMon = $true; $oldMon = $prop.DisplayMonitor }
        Set-ItemProperty $regKey -Name DisplayMonitor -Value $mi.szDevice
      } catch { $regKey = $null }
    }
  } else {
    $ss.ShowType = 2   # no Display 1 screen (laptop alone): in a window, so the operator UI stays usable
  }
  $win = Com { $ss.Run() }
  # The show window takes a moment to appear (longer on a slow PC)
  $h = [IntPtr]::Zero
  for ($i = 0; $i -lt 40 -and $h -eq [IntPtr]::Zero; $i++) {
    Start-Sleep -Milliseconds 100
    $h = [EcShow.W]::FindWindow('screenClass', [NullString]::Value)
  }
  if ($regKey) {
    if ($hadMon) { Set-ItemProperty $regKey -Name DisplayMonitor -Value $oldMon } else { Remove-ItemProperty $regKey -Name DisplayMonitor -ErrorAction SilentlyContinue }
    $regKey = $null
  }
  $placed = 'jendela slide show tidak ditemukan'
  if ($h -ne [IntPtr]::Zero) {
    $wr = New-Object EcShow.W+RECT
    [void][EcShow.W]::GetWindowRect($h, [ref]$wr)
    # Still not on Display 1 (registry value ignored by this version): move the show window there
    if ($target -and ($wr.L -ne $target.x -or $wr.T -ne $target.y -or ($wr.R - $wr.L) -ne $target.w)) {
      [void][EcShow.W]::SetWindowPos($h, [IntPtr]::Zero, $target.x, $target.y, $target.w, $target.h, 0x0050)
      [void][EcShow.W]::GetWindowRect($h, [ref]$wr)
    }
    $placed = "$($wr.L),$($wr.T) $($wr.R - $wr.L)x$($wr.B - $wr.T) visible=$([EcShow.W]::IsWindowVisible($h))"
  }
  $v = $win.View
  Send @{ t = 'started'; total = $total; visible = $visible; placed = $placed }
  $lastVisible = $visible[$visible.Count - 1]
  # [Console]::In.ReadLineAsync blocks in .NET Framework — a StreamReader on the raw stdin really waits in the background
  $reader = New-Object IO.StreamReader([Console]::OpenStandardInput())
  $task = $reader.ReadLineAsync()
  $last = ''
  while ($true) {
    if ($app.SlideShowWindows.Count -eq 0) { break }   # ended in PowerPoint (Esc)
    if ($task.IsCompleted) {
      $line = $task.Result
      if ($null -eq $line) { break }                     # ECS closed
      $cmd = $line.Trim()
      if ($cmd -eq 'stop') { break }
      $task = $reader.ReadLineAsync()
      try {
        if ($cmd -eq 'next') {
          # Never past the last click of the last slide (no "End of slide show" black screen)
          $atEnd = Com { $v.Slide.SlideIndex -eq $lastVisible -and $v.GetClickIndex() -ge $v.GetClickCount() }
          if (-not $atEnd) { Com { $v.Next() } }
        }
        elseif ($cmd -eq 'prev') { Com { $v.Previous() } }
        elseif ($cmd -eq 'black') { Com { if ($v.State -eq 3) { $v.State = 1 } else { $v.State = 3 } } }
        elseif ($cmd -match '^goto (\d+)$') { $n = [int]$Matches[1]; Com { $v.GotoSlide($n) } }
      } catch { Send @{ t = 'error'; msg = $_.Exception.Message } }
    }
    try {
      $state = $v.State
      if ($state -eq 5) { break }                        # done
      $now = [ordered]@{ t = 'state'; slide = $v.Slide.SlideIndex; click = $v.GetClickIndex(); clicks = $v.GetClickCount(); black = ($state -eq 3) }
      $json = $now | ConvertTo-Json -Compress
      if ($json -ne $last) { $last = $json; Send $now }
    } catch { }                                          # mid-transition: next round
    Start-Sleep -Milliseconds 120
  }
} catch {
  Send @{ t = 'error'; msg = "$($_.Exception.Message)" }
} finally {
  if ($regKey) { try { if ($hadMon) { Set-ItemProperty $regKey -Name DisplayMonitor -Value $oldMon } else { Remove-ItemProperty $regKey -Name DisplayMonitor -ErrorAction SilentlyContinue } } catch {} }
  try { if ($app -and $app.SlideShowWindows.Count -gt 0) { Com { $app.SlideShowWindows.Item(1).View.Exit() } } } catch {}
  try { if ($deck) { $deck.Close() } } catch {}
  # Quit only a PowerPoint this show started — never the operator's own presentations
  try { if ($app -and $app.Presentations.Count -eq 0) { $app.Quit() } } catch {}
  Send @{ t = 'ended' }
}
`

const ENCODED = Buffer.from(SCRIPT, 'utf16le').toString('base64')

export class SlideShowRunner {
  private proc: ChildProcess | null = null

  get running(): boolean { return !!this.proc }

  /** rect = Display 1 in physical pixels "x,y,w,h"; null = in a window (no Display 1 screen) */
  start(path: string, replace: { from: string; to: string }[], rect: string | null, onEvent: (e: ShowEvent) => void): void {
    this.stop()
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, EC_IN: path, EC_RECT: rect ?? '', EC_REPLACE: replace.map(r => `${r.from}\t${r.to}`).join('\n') },
    })
    this.proc = proc
    let ended = false
    const emit = (e: ShowEvent) => {
      if (e.t === 'ended') { if (ended) return; ended = true }
      onEvent(e)
    }
    createInterface({ input: proc.stdout! }).on('line', line => {
      try { emit(JSON.parse(line) as ShowEvent) } catch { /* not ours */ }
    })
    let err = ''
    proc.stderr!.on('data', d => { err += String(d) })
    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null
      if (!ended && err.trim()) emit({ t: 'error', msg: err.trim().split('\n')[0]! })
      emit({ t: 'ended' })
    })
  }

  send(cmd: string): void {
    if (!/^(next|prev|black|stop|goto \d{1,4})$/.test(cmd)) return
    this.proc?.stdin?.write(cmd + '\n')
  }

  /** onGone: called once the show's process has exited (PowerPoint closed or released) */
  stop(onGone?: () => void): void {
    const p = this.proc
    if (!p) { onGone?.(); return }
    if (onGone) p.once('exit', () => onGone())
    this.send('stop')
    p.stdin?.end()
    // PowerPoint must not keep the show open if the script hangs
    setTimeout(() => { if (p.exitCode === null) p.kill() }, 8000)
  }
}
