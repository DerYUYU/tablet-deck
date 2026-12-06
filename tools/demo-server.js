// Demo-Server fürs README-GIF: liefert public/ aus und einen ausgedachten SSE-Strom im selben Format wie server.js.
// Nichts kommt vom echten PC (kein PowerShell, kein adb, kein nvidia-smi); alle Werte, Songs und Cover sind erfunden.
// Start: node tools/demo-server.js  ->  http://127.0.0.1:8797/  (Tablet-Rahmen fürs GIF: /_demo/frame.html)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.DEMO_PORT) || 8797;
const HOST = '127.0.0.1';
const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const FRAME = path.join(__dirname, 'demo-frame.html');

// ---------- ausgedachte Daten ----------
const SONGS = [
  { title: 'Northern Lights', artist: 'Example Band', dur: 224, c: ['#1b2a6b', '#3dd6c6', '#e7f7ff'] },
  { title: 'Paper Satellites', artist: 'Placeholders', dur: 197, c: ['#5a1d4f', '#ff8a5c', '#ffe3b0'] },
  { title: 'Slow Orbit', artist: 'Mock Harbor', dur: 251, c: ['#14301f', '#8fd16a', '#f0ffd8'] },
];
let song = 0, pos = 71, playing = true;
const state = { vol: 40, muted: false, mic: null, cam: false, dmute: false, ddeaf: false };
const t0 = Date.now();
const limits = {
  at: t0 - 8000,
  five_hour: { pct: 37, resetsAt: new Date(t0 + (2 * 60 + 14) * 60000).toISOString() },
  seven_day: { pct: 21, resetsAt: new Date(t0 + ((3 * 24 + 5) * 60 + 30) * 60000).toISOString() },
};
const ap = { l: 80, r: 70, lc: false, rc: false, at: t0 };

// sanftes Schwanken ohne Zufallsrauschen, damit jede Aufnahme gleich aussieht
const wave = (s, a, b, c) => Math.sin(s * a) * 0.6 + Math.sin(s * b + c) * 0.4;
function sys() {
  const s = (Date.now() - t0) / 1000;
  return {
    cpu: Math.round(24 + 9 * wave(s, 0.9, 2.3, 1)),
    gpu: { util: Math.round(46 + 14 * wave(s, 0.7, 1.9, 2)), temp: Math.round(61 + 2 * wave(s, 0.3, 0.8, 0)), vram: 5.8, vramTotal: 12 },
    ram: { used: +(14.6 + 0.4 * wave(s, 0.25, 0.6, 3)).toFixed(1), total: 32 },
  };
}
function media() {
  const m = SONGS[song];
  return { on: true, playing, title: m.title, artist: m.artist, pos: Math.floor(pos), dur: m.dur, cover: true, key: 'demo-' + song };
}
function cover(i) {
  const [a, b, c] = SONGS[i].c;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
<radialGradient id="s" cx=".72" cy=".3" r=".35"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs>
<rect width="120" height="120" fill="url(#g)"/><circle cx="86" cy="36" r="40" fill="url(#s)"/>
<path d="M0 92 Q30 70 60 88 T120 80 V120 H0z" fill="${a}" opacity=".75"/>
<circle cx="86" cy="36" r="9" fill="${c}"/></svg>`;
}

// ---------- SSE ----------
const clients = new Set();
function push(obj) { const msg = 'data: ' + JSON.stringify(obj) + '\n\n'; for (const res of clients) res.write(msg); }
const live = () => ({ sys: sys(), media: media(), tv: { on: false }, ap });
let last = Date.now();
setInterval(() => {
  const now = Date.now();
  if (playing) pos += (now - last) / 1000;
  last = now;
  if (pos >= SONGS[song].dur) { song = (song + 1) % SONGS.length; pos = 0; }
  limits.at = now - 8000 - ((now - t0) % 20000);   // „vor 8 s“ bis „vor 27 s“
  push(live());
}, 1000);
setInterval(() => push({ limits }), 5000);

// ---------- Tasten ----------
const ACTIONS = {
  dmute: () => { state.dmute = !state.dmute; },
  ddeaf: () => { state.ddeaf = !state.ddeaf; if (state.ddeaf) state.dmute = true; },
  cam: () => { state.cam = !state.cam; },
  mute: () => { state.muted = !state.muted; },
  mic: () => {},
  down: () => { state.vol = Math.max(0, state.vol - 5); },
  up: () => { state.vol = Math.min(100, state.vol + 5); },
  play: () => { playing = !playing; },
  next: () => { song = (song + 1) % SONGS.length; pos = 0; playing = true; },
  prev: () => { if (pos > 3) pos = 0; else song = (song + SONGS.length - 1) % SONGS.length; pos = 0; },
  shot: () => {}, discord: () => {}, spotify: () => {}, tvfront: () => {}, pane: () => {}, panepos: () => {},
  panesave: () => ({ rect: { x: 0, y: 0, w: 1280, h: 720, max: false } }),
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (p === '/api/state') return send(res, 200, state);
  if (p === '/api/ping' || /^\/api\/screen\/(on|off)$/.test(p)) return send(res, 200, { ok: true });
  if (p === '/api/cover') return send(res, 200, cover(song), 'image/svg+xml');
  if (p === '/api/tvstream') return send(res, 404, { error: 'kein TradingView in der Demo' });
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 1000\n\ndata: ' + JSON.stringify({ limits }) + '\n\n');
    res.write('data: ' + JSON.stringify(live()) + '\n\n');
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 5000);
    req.on('close', () => { clearInterval(ping); clients.delete(res); });
    return;
  }
  const m = p.match(/^\/api\/action\/([a-z]+)$/);
  if (m && req.method === 'POST') {
    const fn = ACTIONS[m[1]];
    if (!fn) return send(res, 404, { error: 'unbekannte Aktion' });
    const extra = fn() || {};
    send(res, 200, Object.assign({}, state, extra));
    push(live());   // Änderung sofort sichtbar, nicht erst beim nächsten Takt
    return;
  }
  if (p === '/_demo/frame.html') return fs.readFile(FRAME, (e, d) => e ? send(res, 404, {}) : send(res, 200, d, TYPES['.html']));
  let file = path.normalize(path.join(PUB, p === '/' ? '/index.html' : p));
  if (!file.startsWith(PUB + path.sep)) return send(res, 403, { error: 'verboten' });
  fs.readFile(file, (err, data) => err ? send(res, 404, { error: 'nicht gefunden' })
    : send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream'));
});
server.on('error', e => { console.error('Demo-Server: ' + e.message); process.exit(1); });
server.listen(PORT, HOST, () => console.log('demo ready http://' + HOST + ':' + PORT + '/'));
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(s, () => process.exit(0));
// Elternprozess weg (Aufnahmeskript abgestürzt): mit beenden
if (process.env.DEMO_PARENT) setInterval(() => { try { process.kill(+process.env.DEMO_PARENT, 0); } catch { process.exit(0); } }, 1000);
