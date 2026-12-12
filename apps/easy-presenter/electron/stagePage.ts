// The Stage display page — one self-contained HTML document, no framework (old smart-TV browsers,
// low-spec PCs). Served by the remote server at /stage; the Stage output window (Display 3 /
// Display 2 mode Stage) loads the same page. Live state arrives over Server-Sent Events (/events).
// Only the clock and timer text change every second; nothing animates except a message set to blink.
// The inline script must not use template literals: this whole file is one.

const CSS = `
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:#000;color:#fff;font-family:Segoe UI,Roboto,Arial,sans-serif;overflow:hidden;cursor:none}
body{display:flex;flex-direction:column;padding:1.6vh 2vw;gap:1.4vh}
.top{display:flex;align-items:center;gap:2vw;flex-shrink:0;min-height:7vh}
.clk{font-size:6.2vh;font-weight:700;font-variant-numeric:tabular-nums;color:#e2e8f0}
.st{font-size:2vh;font-weight:700;padding:.5vh 1vw;border-radius:99px;background:#1f2937;color:#94a3b8;letter-spacing:.05em}
.st.live{background:#dc2626;color:#fff}
.off{font-size:2vh;color:#fca5a5;display:none}.off.show{display:block}
.sp{flex:1}
.tmr{text-align:right;line-height:1}
.tmr small{display:block;font-size:2.2vh;font-weight:700;color:#94a3b8;letter-spacing:.06em;margin-bottom:.4vh;text-transform:uppercase}
.tmr b{font-size:8.5vh;font-variant-numeric:tabular-nums;color:#4ade80}
.tmr.warn b{color:#facc15}.tmr.over b{color:#ef4444}
.tmr.pause b{opacity:.55}
.msg{display:none;flex-shrink:0;padding:2vh 2vw;border-radius:1.2vh;background:#facc15;color:#000;font-weight:800;text-align:center;font-size:7vh;line-height:1.1;word-break:break-word}
.msg.show{display:block}
.msg.flash{animation:blink 1s steps(1) infinite}
@keyframes blink{50%{background:#dc2626;color:#fff}}
.lowspec .msg.flash{animation-duration:1.6s}
.lvp{flex:1;min-height:0;display:flex;flex-direction:column;border:.4vh solid #1f2937;border-radius:1.4vh;padding:1.4vh 2vw}
.lvp.on{border-color:#dc2626}
.cap{display:flex;align-items:center;gap:1vw;flex-shrink:0;margin-bottom:1vh;min-width:0}
.chip{font-size:2.4vh;font-weight:800;padding:.3vh .9vw;border-radius:.6vh;background:#334155;color:#fff;white-space:nowrap}
.ttl{font-size:2.4vh;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.box{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;align-items:center;overflow:hidden}
.ref{color:#fde047;font-weight:700;margin-bottom:.4em;text-align:center}
.txt{white-space:pre-line;text-align:center;font-weight:700;line-height:1.18;width:100%}
.box img{max-width:100%;max-height:100%;object-fit:contain}
.in{width:100%;flex-shrink:0;display:flex;flex-direction:column;align-items:center}
.nxb .in{align-items:flex-start}
.dim{color:#475569 !important;font-weight:600}
.nx{flex-shrink:0;display:flex;gap:2vw;align-items:stretch;height:21vh;border-top:.3vh solid #1f2937;padding-top:1.2vh}
.nx .cap{margin:0 0 .6vh}
.nx .chip{font-size:2vh}
.nxb{flex:1;min-width:0;display:flex;flex-direction:column}
.nxb .box{justify-content:flex-start;align-items:flex-start}
.nxb .txt{text-align:left;font-weight:600;color:#cbd5e1;line-height:1.2}
.nxb .ref{text-align:left}
.nxb img{max-height:100%;border-radius:.6vh}
.items{flex-shrink:0;display:flex;gap:2vw;font-size:2.6vh;color:#94a3b8;white-space:nowrap;overflow:hidden}
.items b{color:#e2e8f0}.items span{overflow:hidden;text-overflow:ellipsis}
.hide{display:none !important}
`

const JS = `
var KEY = window.__KEY;
var S = null, offset = 0, msgId = -1, lastFit = '';
var $ = function (id) { return document.getElementById(id) };
function p2(n) { return (n < 10 ? '0' : '') + n }
function now() { return Date.now() + offset }

// ── Timer (same rules as src/lib/stage.ts) ──
function elapsed(t, n) { return t.accumulatedMs + (t.running && t.startedAt != null ? Math.max(0, n - t.startedAt) : 0) }
function untilTarget(u, n) {
  var m = /^(\\d{1,2}):(\\d{2})$/.exec(String(u || '').trim()), d = new Date(n);
  d.setHours(m ? +m[1] : 0, m ? +m[2] : 0, 0, 0);
  if (d.getTime() < n - 12 * 3600000) d.setDate(d.getDate() + 1);
  return d.getTime();
}
function readTimer(t, n) {
  if (t.mode === 'stopwatch') return { ms: elapsed(t, n), state: 'normal' };
  var ms = t.mode === 'until' ? untilTarget(t.until, n) - n : t.durationMs - elapsed(t, n);
  return { ms: ms, state: ms < 0 ? 'over' : ms < 120000 ? 'warn' : 'normal' };
}
function fmt(ms) {
  var neg = ms < 0, total = neg ? Math.floor(-ms / 1000) : Math.ceil(ms / 1000);
  var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return (neg ? '-' : '') + (h ? h + ':' + p2(m) : p2(m)) + ':' + p2(s);
}

function tick() {
  var d = new Date(now());
  $('clk').textContent = p2(d.getHours()) + ':' + p2(d.getMinutes());
  var t = S && S.timer, box = $('tmr');
  if (!t || !S.layout.showTimer) { box.className = 'tmr hide'; return }
  var r = readTimer(t, now());
  box.className = 'tmr ' + r.state + (t.mode !== 'until' && !t.running ? ' pause' : '');
  $('tml').textContent = t.label || (t.mode === 'stopwatch' ? 'Stopwatch' : t.mode === 'until' ? 'Menuju ' + t.until : 'Timer');
  $('tmv').textContent = fmt(r.ms);
}

// Pictures come through the remote's image proxy (the app server is not on the network)
function imgUrl(u) { return '/img?k=' + encodeURIComponent(KEY) + '&u=' + encodeURIComponent(u) }

function fill(box, s, empty) {
  box.innerHTML = '';
  if (!s) { var e = document.createElement('div'); e.className = 'txt dim'; e.textContent = empty; box.appendChild(e); return null }
  if (s.image) { var im = document.createElement('img'); im.src = imgUrl(s.image); im.alt = ''; box.appendChild(im); return null }
  var inner = document.createElement('div'); inner.className = 'in';
  if (s.reference) { var r = document.createElement('div'); r.className = 'ref'; r.textContent = s.reference; inner.appendChild(r) }
  var x = document.createElement('div'); x.className = 'txt'; x.textContent = s.text || ''; inner.appendChild(x);
  box.appendChild(inner);
  return x;
}

function chip(el, s) {
  el.textContent = s ? (s.label || 'Slide') : '';
  el.style.background = s && s.color ? s.color : '#334155';
  el.style.color = s && s.color && light(s.color) ? '#052e16' : '#fff';
  el.className = 'chip' + (s && s.label ? '' : ' hide');
}
function light(hex) {
  var n = parseInt(String(hex).slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255 > 0.62;
}

// Largest font size (vh) at which the text still fits its box
function fit(box, txt, maxVh, minVh) {
  if (!txt) return;
  // Measure the content block itself: a centred box hides overflow on both sides
  var inner = txt.parentNode, ref = box.querySelector('.ref'), lo = minVh, hi = maxVh, best = minVh, H = box.clientHeight, W = box.clientWidth;
  for (var i = 0; i < 10; i++) {
    var mid = (lo + hi) / 2;
    txt.style.fontSize = mid + 'vh';
    if (ref) ref.style.fontSize = (mid * 0.75) + 'vh';
    if (inner.offsetHeight <= H && txt.scrollWidth <= W + 1) { best = mid; lo = mid } else hi = mid;
  }
  txt.style.fontSize = best + 'vh';
  if (ref) ref.style.fontSize = (best * 0.75) + 'vh';
}

function render() {
  document.documentElement.className = S && S.lowSpec ? 'lowspec' : '';
  if (!S) return;
  var L = S.layout;
  $('clk').className = 'clk' + (L.showClock ? '' : ' hide');
  tick();   // the timer box changes the top row's height: lay it out before fitting the text
  var on = S.onAir && !S.blank;
  $('st').className = 'st' + (on ? ' live' : '');
  $('st').textContent = !S.onAir ? 'STANDBY' : S.blank ? 'BLANK' : 'LIVE';
  $('lv').className = 'lvp' + (on ? ' on' : '');

  // Message: shown until the operator clears it; a new send blinks again
  var m = S.message, mb = $('msg');
  if (m && m.text) {
    if (m.id !== msgId) { mb.textContent = m.text; msgId = m.id }
    mb.className = 'msg show' + (m.flash ? ' flash' : '');
  } else { mb.className = 'msg'; msgId = -1 }

  chip($('lvc'), S.live);
  $('lvt').textContent = S.liveItem || '';
  var key = JSON.stringify([S.live, S.next, S.onAir, S.blank, !!(S.timer && L.showTimer), L.showClock, L.fontScale, L.showNext, L.showItems, !!(m && m.text), window.innerWidth, window.innerHeight]);
  var t1 = null;
  if (key !== lastFit) {
    t1 = fill($('lvb'), S.live, !S.onAir ? 'Belum ada yang Live' : S.blank ? '— Blank —' : '');
  }

  $('nx').className = 'nx' + (L.showNext ? '' : ' hide');
  chip($('nxc'), S.next);
  $('nxt').textContent = S.next ? 'BERIKUTNYA' : 'BERIKUTNYA: —';
  var t2 = null;
  if (key !== lastFit && L.showNext) t2 = fill($('nxb'), S.next, '');

  $('its').className = 'items' + (L.showItems ? '' : ' hide');
  $('itl').textContent = S.liveItem || '—';
  $('itn').textContent = S.nextItem || '—';

  if (key !== lastFit) {
    lastFit = key;
    fit($('lvb'), t1, 30 * (L.fontScale || 1), 3);
    if (t2) fit($('nxb'), t2, 5.5 * (L.fontScale || 1), 1.6);
  }
  tick();
}

function connect() {
  var es = new EventSource('/events?k=' + encodeURIComponent(KEY));
  es.onopen = function () { $('off').className = 'off' };
  es.onerror = function () {
    $('off').className = 'off show';
    // A browser that gave up (closed) reconnects from scratch
    if (es.readyState === 2) { es.close(); setTimeout(connect, 3000) }
  };
  es.onmessage = function (e) {
    try {
      var d = JSON.parse(e.data);
      if (!d || !d.layout) return;
      offset = (d.now || Date.now()) - Date.now();
      S = d; render();
    } catch (x) {}
  };
}

window.addEventListener('resize', function () { lastFit = ''; render() });
document.addEventListener('DOMContentLoaded', function () { tick(); setInterval(tick, 1000); connect() });
`

const BODY = `
<div class="top"><span class="clk" id="clk"></span><span class="st" id="st">STANDBY</span><span class="off" id="off">Terputus dari PC — menyambung ulang…</span><span class="sp"></span>
<div class="tmr hide" id="tmr"><small id="tml"></small><b id="tmv"></b></div></div>
<div class="msg" id="msg"></div>
<div class="lvp" id="lv"><div class="cap"><span class="chip hide" id="lvc"></span><span class="ttl" id="lvt"></span></div><div class="box" id="lvb"></div></div>
<div class="nx" id="nx"><div class="nxb"><div class="cap"><span class="ttl" id="nxt">BERIKUTNYA</span><span class="chip hide" id="nxc"></span></div><div class="box" id="nxb"></div></div></div>
<div class="items" id="its"><span>Sekarang: <b id="itl">—</b></span><span>Berikutnya: <b id="itn">—</b></span></div>
`

export function stagePage(key: string): string {
  return `<!doctype html>
<html lang="id"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/icon.png">
<title>EasyChurch Stage</title>
<style>${CSS}</style>
</head><body>
${BODY}
<script>window.__KEY=${JSON.stringify(key)};</script>
<script>${JS}</script>
</body></html>`
}
