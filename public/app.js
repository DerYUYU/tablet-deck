'use strict';
const SLEEP_AFTER = 30000;   // ms ohne Berührung bis schwarz
const POLL = 2000;           // Lautstärke und Mikro abfragen, solange wach

const I = {
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5v3.5M8.5 21h7"/><path class="slash" d="M3.5 3.5l17 17"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 12h5"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 12h5M18 9.5v5"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M6 5v14M19 5 9 12l10 7z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M4 5.5l8 6.5-8 6.5z"/><path d="M16 6v12M20.5 6v12"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M18 5v14M5 5l10 7-10 7z"/></svg>',
  discord: '<svg viewBox="0 0 24 24"><path d="M20 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/><circle cx="9" cy="10" r=".6"/><circle cx="15" cy="10" r=".6"/></svg>',
  spotify: '<svg viewBox="0 0 24 24"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
  dmute: '<svg viewBox="0 0 24 24"><rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5v3.5M8.5 21h7"/><path class="slash" d="M3.5 3.5l17 17"/></svg>',
  ddeaf: '<svg viewBox="0 0 24 24"><path d="M4 14.5V12a8 8 0 0 1 16 0v2.5"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.6"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.6"/><path class="slash" d="M3.5 3.5l17 17"/></svg>',
  cam: '<svg viewBox="0 0 24 24"><rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.5 21 7v10l-5.5-3.5"/></svg>',
  shot: '<svg viewBox="0 0 24 24"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3.2"/></svg>'
};
// Reihenfolge = Raster 5 x 2, links oben nach rechts unten
// Obere Reihe: was Yilcay braucht. Untere Reihe: Platzhalter, bis etwas Besseres einfällt.
const KEYS = [
  ['dmute', 'Mute'], ['ddeaf', 'Full Mute'], ['cam', 'Cam'], ['discord', 'Discord'], ['spotify', 'Spotify'],
  ['down', 'Leiser'], ['up', 'Lauter'], ['prev', 'Zurück'], ['play', 'Play/Pause'], ['next', 'Weiter']
];
const TOAST = { prev: 'Vorheriger Titel', next: 'Nächster Titel', play: 'Play/Pause', discord: 'Discord wird geöffnet', spotify: 'Spotify wird geöffnet', shot: 'Screenshot gespeichert' };

const $ = id => document.getElementById(id);
$('grid').innerHTML = KEYS.map(([a, l]) => '<div class="key" data-a="' + a + '">' + I[a] + '<span class="lbl">' + l + '</span></div>').join('');

let toastTimer;
function say(s) {
  const t = $('toast'); t.textContent = s; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1100);
}

function show(st, ms) {
  const conn = $('conn');
  if (!st || st.error && st.vol === undefined) { conn.className = 'bad'; $('conntext').textContent = 'getrennt'; return; }
  conn.className = 'ok';
  $('conntext').textContent = 'verbunden' + (ms !== undefined ? ' · ' + ms + ' ms' : '');
  if (st.vol >= 0) { $('volbar').style.width = st.vol + '%'; $('volnum').textContent = st.vol + ' %'; }
  $('vol').classList.toggle('muted', !!st.muted);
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
    return { st, ms: Math.round(performance.now() - t0), ok: r.ok };
  } catch { return { st: null }; }
}

// ---------- Tasten ----------
document.querySelectorAll('.key').forEach(key => {
  const a = key.dataset.a;
  key.addEventListener('pointerdown', async e => {
    if (asleep) return;   // erster Tipper weckt nur
    e.preventDefault();
    key.classList.add('down');
    if (TOAST[a]) say(TOAST[a]);
    const r = await call('POST', '/api/action/' + a);
    key.classList.toggle('fail', !r.ok);
    if (r.st && r.st.error) say('Fehler: ' + r.st.error);
    show(r.st, r.ms);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => key.addEventListener(ev, () => key.classList.remove('down')));
});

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
setInterval(() => { if (!asleep && Date.now() - lastTouch > SLEEP_AFTER) sleep(); }, 1000);
// Verlässt man das Deck (andere App), Licht sofort wieder an
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (asleep) wake(); }
  else lastTouch = Date.now();
});

// ---------- Zustand abfragen ----------
async function poll() { const r = await call('GET', '/api/state'); show(r.st, r.ms); }
setInterval(() => { if (!asleep) poll(); }, POLL);
poll();
call('POST', '/api/screen/on');

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
