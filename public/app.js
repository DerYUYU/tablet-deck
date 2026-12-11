'use strict';
const SLEEP_ENABLED = false; // Schlafmodus vorerst aus (Yilcay, 13.11.); true schaltet ihn wieder ein
const SLEEP_AFTER = 30000;   // ms ohne Berührung bis schwarz
const POLL = 2000;           // Discord- und Audio-Zustand abfragen, solange wach
const OFFLINE_AFTER = 3000;  // so lange ohne Verbindung, dann komplett schwarz (PC aus)

const I = {
  prev: '<svg viewBox="0 0 24 24"><path d="M6 5v14M19 5 9 12l10 7z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M4 5.5l8 6.5-8 6.5z"/><path d="M16 6v12M20.5 6v12"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M18 5v14M5 5l10 7-10 7z"/></svg>',
  discord: '<svg viewBox="0 0 24 24"><path d="M20 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/><circle cx="9" cy="10" r=".6"/><circle cx="15" cy="10" r=".6"/></svg>',
  panepos: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M9 4v16M9 10h12.5"/></svg>',
  dmute: '<svg viewBox="0 0 24 24"><rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5v3.5M8.5 21h7"/><path class="slash" d="M3.5 3.5l17 17"/></svg>',
  ddeaf: '<svg viewBox="0 0 24 24"><path d="M4 14.5V12a8 8 0 0 1 16 0v2.5"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.6"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.6"/><path class="slash" d="M3.5 3.5l17 17"/></svg>',
  cam: '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.5 21 7v10l-5.5-3.5"/></svg>'
};
// Raster 5 x 2, links oben nach rechts unten. Die Limits-Taste ist doppelt breit (ersetzt Leiser und Lauter).
const KEYS = [
  ['dmute', 'Mute'], ['ddeaf', 'Full Mute'], ['cam', 'Cam'], ['discord', 'Discord'], ['panepos', 'Pane'],
  ['limits'], ['prev', 'Zurück'], ['play', 'Play/Pause'], ['next', 'Weiter'], ['tv']
];
// Läuft TradingView (nicht minimiert), ersetzt das Chart-Feld die drei Medientasten und die obere Reihe wird flach
// (Entwurf C, 01.12.); Tipp darauf = Vollbild, lang drücken = TradingView am PC nach vorne. Sonst Deck wie gehabt.
const TV_HOLD = 600;   // ms bis „lang gedrückt“
const TOAST = {};   // keine Info-Pop-ups (Yilcay, 14.11.); Fehler werden weiter angezeigt

const $ = id => document.getElementById(id);
const limitRows = '<div class="lrow" data-k="five_hour"><span class="ln">5h</span><i><b></b></i><span class="lp">–</span><span class="lr"></span></div>' +
                  '<div class="lrow" data-k="seven_day"><span class="ln">Woche</span><i><b></b></i><span class="lp">–</span><span class="lr"></span></div>';
$('grid').innerHTML = KEYS.map(([a, l]) => a === 'limits'
  ? '<div class="key limits" data-a="limits"><div class="lhead">Claude-Limits <span id="lage"></span></div>' + limitRows + '</div>'
  : a === 'tv'
  ? '<div class="key tvkey" data-a="tv"><img id="tv-img" alt=""><span class="tvpill"><span class="tvdot"></span><span id="tv-title">TradingView</span></span></div>'
  : '<div class="key" data-a="' + a + '">' + I[a] + '<span class="lbl">' + l + '</span></div>').join('');
$('sleepinfo').innerHTML = limitRows;

let toastTimer;
function say(s) {
  const t = $('toast'); t.textContent = s; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1100);
}

// ---------- Uhr rechts oben ----------
function tick() {
  const n = new Date();
  $('time').textContent = $('tvf-time').textContent = n.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  $('date').textContent = n.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
}
tick(); setInterval(tick, 1000);

// ---------- Verbindung (PC aus -> schwarz) ----------
let lastContact = Date.now();
function contact(ok) {
  if (ok) { lastContact = Date.now(); document.body.classList.remove('offline'); }
}
setInterval(() => { if (Date.now() - lastContact > OFFLINE_AFTER) document.body.classList.add('offline'); }, 500);

function show(st, ms) {
  const conn = $('conn');
  if (!st || st.error && st.vol === undefined) { conn.className = 'bad'; $('conntext').textContent = 'getrennt'; return; }
  conn.className = 'ok';
  $('conntext').textContent = 'verbunden' + (ms !== undefined ? ' · ' + ms + ' ms' : '');
  const dm = document.querySelector('[data-a="dmute"]'), dd = document.querySelector('[data-a="ddeaf"]');
  dm.classList.toggle('on', st.dmute === true);
  dm.querySelector('.lbl').textContent = st.dmute === true ? 'Gemutet' : 'Mute';
  dd.classList.toggle('on', st.ddeaf === true);
  dd.querySelector('.lbl').textContent = st.ddeaf === true ? 'Full Mute an' : 'Full Mute';
  const cam = document.querySelector('[data-a="cam"]');
  cam.classList.toggle('live', st.cam === true);
  cam.querySelector('.lbl').textContent = st.cam === true ? 'Cam an' : st.cam === false ? 'Cam aus' : 'Cam';
}

async function call(method, url) {
  const t0 = performance.now();
  try {
    const r = await fetch(url, { method, cache: 'no-store' });
    const st = await r.json();
    contact(true);
    return { st, ms: Math.round(performance.now() - t0), ok: r.ok };
  } catch { return { st: null }; }
}

// ---------- Claude-Limits (sofort per Server-Sent Events) ----------
let limits = null;
function untilReset(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now();
  if (!(ms > 0)) return 'Reset gleich';
  const min = Math.floor(ms / 60000), d = Math.floor(min / 1440), h = Math.floor(min % 1440 / 60), m = min % 60;
  return 'Reset in ' + (d > 0 ? d + ' T ' + h + ' h' : h > 0 ? h + ' h ' + m + ' min' : m + ' min');
}
function ago(ms) {
  const s = Math.floor(ms / 1000);
  return s < 60 ? 'vor ' + s + ' s' : s < 3600 ? 'vor ' + Math.floor(s / 60) + ' min' : 'vor ' + Math.floor(s / 3600) + ' h';
}
function renderLimits() {
  if (!limits) return;
  document.querySelectorAll('.lrow').forEach(row => {
    const l = limits[row.dataset.k];
    row.classList.toggle('warn', !!l && l.pct >= 80 && l.pct < 95);
    row.classList.toggle('crit', !!l && l.pct >= 95);
    row.querySelector('b').style.width = (l ? Math.min(100, l.pct) : 0) + '%';
    row.querySelector('.lp').textContent = l ? l.pct + ' %' : '–';
    row.querySelector('.lr').textContent = l ? untilReset(l.resetsAt) : '';
  });
  $('lage').textContent = limits.at ? '· ' + ago(Date.now() - limits.at) : '';
}
setInterval(renderLimits, 1000);

// ---------- PC-Werte (obere Leiste) ----------
// Grenzen: orange / rot
const lvl = (v, w, r) => v === null || v === undefined ? '' : v >= r ? 'r' : v >= w ? 'w' : '';
const gb = v => (v >= 10 ? v.toFixed(0) : v.toFixed(1)).replace('.', ',');
function stat(id, pct, html, cls) {
  const box = $(id);
  box.className = 'st' + (cls ? ' ' + cls : '');
  box.querySelector('u').style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
  box.querySelector('.sv').innerHTML = html;
}
function renderSys(s) {
  $('sys').classList.toggle('empty', s.cpu === null && !s.gpu);
  if (s.cpu !== null) stat('s-cpu', s.cpu, s.cpu + '<small>%</small>', lvl(s.cpu, 85, 95));
  if (s.ram) { const p = s.ram.used / s.ram.total * 100; stat('s-ram', p, gb(s.ram.used) + '<small>/ ' + s.ram.total + ' GB</small>', lvl(p, 85, 95)); }
  if (s.gpu) {
    const t = lvl(s.gpu.temp, 80, 87);
    stat('s-gpu', s.gpu.util, s.gpu.util + '<small>%</small>', t);
    const em = $('s-temp'); em.textContent = s.gpu.temp + '°'; em.className = t;
  }
}
// ---------- Spotify oben rechts ----------
const mmss = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
let coverKey = null;
function renderMedia(m) {
  const np = $('np');
  np.classList.add('ready');
  np.classList.toggle('off', !m.on);
  if (!m.on) return;
  np.classList.toggle('paused', !m.playing);
  np.classList.toggle('nocover', !m.cover);
  if (m.cover && m.key !== coverKey) { coverKey = m.key; $('np-cover').src = '/api/cover?k=' + encodeURIComponent(m.key); }
  $('np-title').textContent = m.title;
  $('np-sub').textContent = (m.artist ? m.artist + ' · ' : '') + (m.dur > 0 ? mmss(m.pos) + ' / ' + mmss(m.dur) : '') + (m.playing ? '' : ' · Pause');
}

// ---------- AirPods links neben Spotify ----------
// L und R in 10-%-Stufen aus der Bluetooth-Werbung; nur sichtbar, solange die AirPods mit dem PC verbunden sind
const apLvl = v => v === null ? '' : v <= 10 ? 'r' : v <= 20 ? 'w' : '';
function apVal(id, v, charging) {
  const e = $(id); e.innerHTML = v === null ? '–' : v + '<small>%</small>';
  e.className = (apLvl(v) + (charging ? ' ch' : '')).trim();
}
function renderAp(a) {
  $('ap').classList.toggle('on', !!a);
  if (!a) return;
  apVal('ap-l', a.l, a.lc); apVal('ap-r', a.r, a.rc);
}

// ---------- Controller-Akku neben den AirPods ----------
// Wert vom Tray-Tool controller-akku (10-%-Stufen); rot bis 20 %, ⚡ beim Laden oder voll am Kabel
function renderPad(p) {
  $('pad').classList.toggle('on', !!p);
  if (!p) return;
  const e = $('pad-v'), kabel = p.charging || p.full;
  e.innerHTML = p.percent + '<small>%</small>';
  e.className = ((p.percent <= 20 && !kabel ? 'r' : '') + (kabel ? ' ch' : '')).trim();
}

// ---------- TradingView live ----------
// Videostrom (MJPEG) vom PC; immer nur ein Bild-Element hängt am Strom: das Feld oder das Vollbild
let tvLive = false;
function stream(el, on, fresh) {
  if (el.dataset.s && (!on || fresh)) { el.removeAttribute('src'); delete el.dataset.s; }
  if (on && !el.dataset.s) { el.src = '/api/tvstream?' + Date.now(); el.dataset.s = '1'; }
}
function tvStreams(fresh) {
  const full = document.body.classList.contains('tvopen');
  stream($('tv-img'), tvLive && !full, fresh);
  stream($('tvf-img'), tvLive && full, fresh);
  keepBright(tvLive && full);
}
// Am Kabel dimmt Android nach 15 s ohne Berührung. Im TradingView-Vollbild hält eine Wake Lock den Bildschirm hell
// (Yilcay, 01.12.); außerhalb darf er wieder dimmen.
let wakeLock = null, wantBright = false;
async function keepBright(on) {
  wantBright = on;
  if (on && !wakeLock && 'wakeLock' in navigator) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
      if (!wantBright) keepBright(false);   // inzwischen wieder geschlossen
    } catch { wakeLock = null; }
  } else if (!on && wakeLock) {
    const w = wakeLock; wakeLock = null;
    w.release().catch(() => {});
  }
}
// Chrome gibt die Wake Lock ab, sobald die Seite verdeckt ist; beim Zurückkommen neu holen
document.addEventListener('visibilitychange', () => { if (!document.hidden && wantBright) keepBright(true); });
function tvFull(open) {
  document.body.classList.toggle('tvopen', open && tvLive);
  tvStreams();
}
function renderTv(t) {
  const live = !!(t.on && !t.min);
  if (live) $('tv-title').textContent = $('tvf-title').textContent = t.title || 'TradingView';
  if (live === tvLive) return;
  tvLive = live;
  document.body.classList.toggle('tv', live);
  if (!live) document.body.classList.remove('tvopen');
  tvStreams(true);
}

function listen() {
  const es = new EventSource('/api/events');
  es.onmessage = e => { contact(true); try { const d = JSON.parse(e.data); if (d.limits) { limits = d.limits; renderLimits(); } if (d.sys) renderSys(d.sys); if (d.media) renderMedia(d.media); if ('ap' in d) renderAp(d.ap); if ('pad' in d) renderPad(d.pad); if (d.tv) renderTv(d.tv); } catch {} };
  es.onopen = () => { contact(true); tvStreams(true); };   // nach einem Server-Neustart den Videostrom neu holen
  // Lebenszeichen kommen als Kommentar und lösen kein Ereignis aus; die Abfrage unten hält die Verbindung im Blick
}
listen();

// ---------- Tasten ----------
document.querySelectorAll('.key').forEach(key => {
  const a = key.dataset.a === 'limits' ? 'pane' : key.dataset.a;   // Limits-Feld öffnet Pane
  async function run(act) {
    if (TOAST[act]) say(TOAST[act]);
    const r = await call('POST', '/api/action/' + act);
    key.classList.toggle('fail', !r.ok);
    if (r.st && r.st.error) say('Fehler: ' + r.st.error);
    else if (r.st && r.st.placed === false) say('Zweiter Monitor nicht da, nur nach vorne geholt');
    show(r.st, r.ms);
  }
  if (a === 'tv') { tvPress(key, () => tvFull(true), key); return; }
  if (a === 'panepos') {
    // Tippen: Pane an die gemerkte Stelle. 1 s halten: aktuelle Stelle merken.
    let timer = null;
    key.addEventListener('pointerdown', e => {
      if (asleep) return;
      e.preventDefault();
      key.classList.add('down', 'holding');
      timer = setTimeout(() => { timer = null; key.classList.remove('holding'); run('panesave'); }, 1000);
    });
    key.addEventListener('pointerup', () => { key.classList.remove('down', 'holding'); if (timer) { clearTimeout(timer); timer = null; run('panepos'); } });
    ['pointerleave', 'pointercancel'].forEach(ev => key.addEventListener(ev, () => { key.classList.remove('down', 'holding'); clearTimeout(timer); timer = null; }));
    return;
  }
  key.addEventListener('pointerdown', e => {
    if (asleep) return;   // erster Tipper weckt nur
    e.preventDefault();
    key.classList.add('down');
    run(a);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => key.addEventListener(ev, () => key.classList.remove('down')));
});

// Chart-Feld und Vollbild: kurz tippen = onTap, lang drücken = TradingView am PC nach vorne
function tvPress(el, onTap, mark) {
  let timer = null;
  el.addEventListener('pointerdown', e => {
    if (asleep) return;
    e.preventDefault();
    mark.classList.add('down', 'holding');
    timer = setTimeout(async () => {
      timer = null; mark.classList.remove('down', 'holding');
      const r = await call('POST', '/api/action/tvfront');
      if (r.st && r.st.error) say('Fehler: ' + r.st.error);
    }, TV_HOLD);
  });
  el.addEventListener('pointerup', () => { mark.classList.remove('down', 'holding'); if (timer) { clearTimeout(timer); timer = null; onTap(); } });
  ['pointerleave', 'pointercancel'].forEach(ev => el.addEventListener(ev, () => { mark.classList.remove('down', 'holding'); clearTimeout(timer); timer = null; }));
}
tvPress($('tvfull'), () => tvFull(false), $('tvf-bar'));

// Spotify zu: Knopf oben rechts öffnet Spotify
$('spo').addEventListener('pointerdown', async e => {
  if (asleep) return;
  e.preventDefault();
  const b = $('spo'); b.classList.add('down');
  const r = await call('POST', '/api/action/spotify');
  b.classList.toggle('fail', !r.ok);
  if (!r.ok) say('Fehler: Spotify ließ sich nicht öffnen');
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => $('spo').addEventListener(ev, () => $('spo').classList.remove('down')));

// ---------- Schlafmodus ----------
let asleep = false, lastTouch = Date.now();
function sleep() {
  if (asleep || document.hidden) return;
  asleep = true; document.body.classList.add('sleeping');
  call('POST', '/api/screen/off');
}
function wake() {
  asleep = false; document.body.classList.remove('sleeping');
  call('POST', '/api/screen/on');
  poll();
}
document.addEventListener('pointerdown', () => {
  lastTouch = Date.now();
  // Echter Vollbildmodus (ohne Adress- und Statusleiste) geht nur nach einer Berührung
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
  if (asleep) wake();
}, true);
setInterval(() => { if (SLEEP_ENABLED && !asleep && Date.now() - lastTouch > SLEEP_AFTER) sleep(); }, 1000);
// Verlässt man das Deck (andere App), Licht sofort wieder an
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (asleep) wake(); }
  else lastTouch = Date.now();
});

// ---------- Zustand abfragen ----------
// Wach: Discord und Audio alle 2 s. Dazu immer ein leichtes Lebenszeichen pro Sekunde, damit „PC aus“ schnell erkannt wird.
async function poll() { const r = await call('GET', '/api/state'); show(r.st, r.ms); }
setInterval(() => { if (!asleep) poll(); }, POLL);
setInterval(() => call('GET', '/api/ping'), 1000);
poll();
call('POST', '/api/screen/on');

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
