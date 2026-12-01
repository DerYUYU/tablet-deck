// Deck: Stream-Deck-Ersatz fürs Tablet. Nur localhost, das Tablet kommt per
// `adb reverse` durchs USB-Kabel. Keine Abhängigkeiten außer Node.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');

const PORT = 8765;
const HOST = '127.0.0.1';
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const LOG = path.join(ROOT, 'deck.log');
const ADB = process.env.DECK_ADB || path.join(process.env.LOCALAPPDATA,
  'Microsoft', 'WinGet', 'Packages', 'Google.PlatformTools_Microsoft.Winget.Source_8wekyb3d8bbwe', 'platform-tools', 'adb.exe');
const BRIGHT_ON = 60;    // 0 bis 255
const BRIGHT_OFF = 0;

function log(msg) {
  const line = new Date().toISOString() + ' ' + msg + '\n';
  try { if (fs.existsSync(LOG) && fs.statSync(LOG).size > 512 * 1024) fs.renameSync(LOG, LOG + '.1'); } catch {}
  fs.appendFile(LOG, line, () => {});
}

// ---------- PowerShell-Helfer (Audio, Tasten), läuft dauerhaft ----------
let helper, buf = '', waiting = [], chain = Promise.resolve();
function startHelper() {
  helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'helper.ps1')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  buf = '';
  helper.stdout.on('data', d => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let obj; try { obj = JSON.parse(line); } catch { continue; }
      if (obj.ready) continue;
      const w = waiting.shift(); if (w) w(obj);
    }
  });
  helper.stderr.on('data', d => log('helper stderr: ' + d.toString().trim()));
  helper.on('exit', code => {
    log('helper beendet (' + code + '), Neustart');
    waiting.splice(0).forEach(w => w({ error: 'helper neu gestartet' }));
    setTimeout(startHelper, 1000);
  });
}
function cmd(line) {
  const p = chain.then(() => new Promise(resolve => {
    const t = setTimeout(() => resolve({ error: 'Zeitüberschreitung' }), 5000);
    waiting.push(o => { clearTimeout(t); resolve(o); });
    helper.stdin.write(line + '\n');
  }));
  chain = p.catch(() => {});
  return p;
}

// ---------- Aktionen ----------
const VK = { mute: 173, next: 176, prev: 177, play: 179 };
function launch(file, args) {
  const c = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true });
  c.on('error', e => log('Start fehlgeschlagen: ' + file + ' ' + e.message));
  c.unref();
}
const ACTIONS = {
  mic: () => cmd('mic'),
  mute: () => cmd('mute'),
  down: () => cmd('vol -5'),
  up: () => cmd('vol 5'),
  prev: () => cmd('key ' + VK.prev),
  play: () => cmd('key ' + VK.play),
  next: () => cmd('key ' + VK.next),
  shot: () => cmd('shot'),
  // drückt Discords Kameraknopf direkt (UI Automation) und bestätigt das Vorschau-Fenster;
  // ohne Discord-Fenster Rückfall auf die Tastenbelegung Strg+Alt+Umschalt+C
  cam: () => cmd('cam'),
  // Discord: Stummschalten und Ein-/Ausgabe deaktivieren, ebenfalls direkt über die Knöpfe im Sprachfeld
  // Mute drückt Discords eigene Tastenbelegung (Ziffernblock +, VK 107), damit sich Discord nicht öffnet (Yilcay, 17.11.); vorher: cmd('dmute')
  dmute: () => cmd('dkey mute 107'),
  // Full Mute drückt Discords Tastenbelegung (Entf, VK 46) statt den Knopf im Fenster (Yilcay, 17.11.); vorher: cmd('ddeaf')
  ddeaf: () => cmd('dkey deaf 46'),
  discord: () => { launch(path.join(process.env.LOCALAPPDATA, 'Discord', 'Update.exe'), ['--processStart', 'Discord.exe']); return cmd('state'); },
  spotify: () => { launch('explorer.exe', ['spotify:']); return cmd('state'); },
  // langer Druck auf das Chart-Feld: TradingView am PC nach vorne holen
  tvfront: () => cmd('front TradingView'),
  // Tipp auf das Limits-Feld: offenes Pane-Fenster nach vorne holen, sonst Pane starten
  pane: async () => {
    const r = await cmd('front Pane');
    if (r.error !== 'kein Fenster') return r;
    launch(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Pane', 'Pane.exe'), []);
    delete r.error;
    return r;
  },
  // Pane-Taste: Pane an die gemerkte Stelle setzen und nach vorne holen; Halten merkt die aktuelle Stelle
  panepos: async () => {
    let p; try { p = JSON.parse(fs.readFileSync(PANE_POS, 'utf8')); } catch { return ACTIONS.pane(); }
    const r = await cmd(['place Pane', p.x, p.y, p.w, p.h, p.max ? 1 : 0].join(' '));
    if (r.error === 'kein Fenster') return ACTIONS.pane();
    return r;
  },
  panesave: async () => {
    const r = await cmd('where Pane');
    if (r.rect) { fs.writeFileSync(PANE_POS, JSON.stringify(r.rect)); log('Pane-Position gemerkt: ' + JSON.stringify(r.rect)); }
    return r;
  },
};
const PANE_POS = path.join(ROOT, 'pane-pos.json');

// ---------- Tablet per adb ----------
function adb(args) {
  return new Promise(resolve => execFile(ADB, args, { windowsHide: true, timeout: 8000 },
    (err, out) => resolve(err ? null : String(out))));
}
let tabletConnected = false;
async function watchTablet() {
  const ok = (await adb(['reverse', 'tcp:' + PORT, 'tcp:' + PORT])) !== null;
  if (ok && !tabletConnected) {
    tabletConnected = true;
    log('Tablet verbunden, Tunnel steht');
    // Bildschirm bleibt am Kabel an (Schlafmodus macht das Deck), Querformat, feste Helligkeit.
    // Ohne Strom (PC aus) geht er nach 15 s ganz aus. Beim Verbinden einmal wecken.
    await adb(['shell', 'settings put global stay_on_while_plugged_in 3; settings put system screen_off_timeout 15000; settings put system accelerometer_rotation 0; settings put system user_rotation 1; settings put system screen_brightness_mode 0; settings put system screen_brightness ' + BRIGHT_ON + '; input keyevent KEYCODE_WAKEUP']);
    // application_id sorgt dafür, dass Chrome immer denselben Tab nimmt statt neue zu öffnen
    await adb(['shell', 'am start -a android.intent.action.VIEW -d http://localhost:' + PORT + '/ -e com.android.browser.application_id deck com.android.chrome']);
  } else if (!ok && tabletConnected) {
    tabletConnected = false;
    log('Tablet getrennt');
  }
  // Sicherheitsnetz: Licht ist aus, aber vorne läuft nicht mehr Chrome -> Licht an
  if (ok && screenOff) {
    const focus = await adb(['shell', 'dumpsys window windows | grep -m1 mCurrentFocus']);
    if (focus && !focus.includes('com.android.chrome')) { log('Deck nicht mehr vorne, Licht an'); await screen(true); }
  }
}
let screenOff = false;
function screen(on) {
  screenOff = !on;
  return adb(['shell', 'settings put system screen_brightness ' + (on ? BRIGHT_ON : BRIGHT_OFF)]);
}

// ---------- Claude-Limits ----------
// Zwei Quellen, die neueste gewinnt: limits-live.json schreibt jede Claude-Sitzung (Mod limit-cockpit)
// sofort nach einer Antwort, usage-live.json der Hintergrund-Helfer usage-live alle 20 s.
const CLAUDE_DIR = path.join(process.env.USERPROFILE || '', '.claude');
const LIMIT_FILES = ['limits-live.json', 'usage-live.json'];
let limits = { at: 0, five_hour: null, seven_day: null };
function readLimits() {
  let best = null;
  for (const f of LIMIT_FILES) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, f), 'utf8'));
      if (typeof d.updatedAt === 'number' && Array.isArray(d.limits) && (!best || d.updatedAt > best.updatedAt)) best = d;
    } catch {}
  }
  if (!best || best.updatedAt <= limits.at) return false;
  const next = { at: best.updatedAt, five_hour: limits.five_hour, seven_day: limits.seven_day };
  for (const l of best.limits) {
    if ((l.kind === 'five_hour' || l.kind === 'seven_day') && typeof l.percentUsed === 'number')
      next[l.kind] = { pct: Math.round(l.percentUsed), resetsAt: l.resetsAt || null };
  }
  limits = next;
  return true;
}
const clients = new Set();
function broadcast() {
  const msg = 'data: ' + JSON.stringify({ limits }) + '\n\n';
  for (const res of clients) res.write(msg);
}
let limitTimer;
function watchLimits() {
  readLimits();
  try {
    fs.watch(CLAUDE_DIR, (ev, name) => {
      if (!name || !LIMIT_FILES.includes(String(name))) return;
      clearTimeout(limitTimer);
      limitTimer = setTimeout(() => { if (readLimits()) broadcast(); }, 30);
    });
  } catch (e) { log('fs.watch fehlgeschlagen: ' + e.message); }
  setInterval(() => { if (readLimits()) broadcast(); }, 5000);   // Rückfall, falls ein Ereignis verloren geht
}

// ---------- PC-Werte für die obere Leiste ----------
// CPU und RAM aus Node, Grafikkarte aus nvidia-smi (gehört zum Treiber). Jede Sekunde ein Paket an alle Tablets.
const sys = { cpu: null, ram: null, gpu: null };
let cpuPrev = os.cpus().map(c => c.times);
function sampleCpu() {
  const now = os.cpus().map(c => c.times);
  let busy = 0, total = 0;
  now.forEach((t, i) => {
    const p = cpuPrev[i] || t;
    const d = k => t[k] - p[k];
    const all = d('user') + d('nice') + d('sys') + d('idle') + d('irq');
    total += all; busy += all - d('idle');
  });
  cpuPrev = now;
  sys.cpu = total > 0 ? Math.round(busy / total * 100) : null;
  sys.ram = { used: +((os.totalmem() - os.freemem()) / 2 ** 30).toFixed(1), total: Math.round(os.totalmem() / 2 ** 30) };
}
function sampleGpu() {
  execFile('nvidia-smi', ['--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'],
    { windowsHide: true, timeout: 2000 }, (err, out) => {
      const [util, temp, used, total] = err ? [] : String(out).split(',').map(Number);
      sys.gpu = util >= 0 ? { util, temp, vram: +(used / 1024).toFixed(1), vramTotal: Math.round(total / 1024) } : null;
    });
}
// Spotify: was gerade läuft, aus media.ps1 (eine Zeile pro Sekunde, Cover als cover.png daneben)
const COVER = path.join(ROOT, 'cover.png');
let media = { on: false };
function startMedia() {
  const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'media.ps1'), '-ParentPid', String(process.pid)], { windowsHide: true });
  let b = '';
  c.stdout.on('data', d => {
    b += d.toString('utf8');
    let i;
    while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i).trim(); b = b.slice(i + 1); try { if (l) media = JSON.parse(l); } catch {} }
  });
  c.stderr.on('data', d => log('media stderr: ' + d.toString().trim()));
  c.on('exit', () => { media = { on: false }; setTimeout(startMedia, 3000); });
}
// TradingView: tv.ps1 schreibt jede Sekunde den Chart als tv.jpg, aber nur solange ein Tablet zuhört.
// Ist TradingView zu oder minimiert, zeigt das Deck wieder die Medientasten.
const TV_JPG = path.join(ROOT, 'tv.jpg');
let tv = { on: false }, tvProc = null;
function tvRun(want) {
  if (want && !tvProc) {
    const c = tvProc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tv.ps1'), '-ParentPid', String(process.pid)], { windowsHide: true });
    let b = '';
    c.stdout.on('data', d => {
      b += d.toString('utf8');
      let i;
      while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i).trim(); b = b.slice(i + 1); try { if (l) tv = JSON.parse(l); } catch {} }
    });
    c.stderr.on('data', d => log('tv stderr: ' + d.toString().trim()));
    c.on('exit', () => { if (tvProc === c) { tvProc = null; tv = { on: false }; } });
  } else if (!want && tvProc) {
    const c = tvProc; tvProc = null; tv = { on: false };
    c.kill();
  }
}
function watchSys() {
  startMedia();
  setInterval(() => {
    sampleCpu(); sampleGpu();
    tvRun(clients.size > 0);
    const msg = 'data: ' + JSON.stringify({ sys, media, tv }) + '\n\n';
    for (const res of clients) res.write(msg);
  }, 1000);
}

// ---------- HTTP ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const server = http.createServer(async (req, res) => {
  // Nur Anfragen über localhost (PC selbst oder der adb-Tunnel)
  const host = (req.headers.host || '').split(':')[0];
  if (host !== 'localhost' && host !== '127.0.0.1') return send(res, 403, { error: 'nur localhost' });
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/state' && req.method === 'GET') return send(res, 200, await cmd('state'));
    if (url.pathname === '/api/ping') return send(res, 200, { ok: true });
    if (url.pathname === '/api/tv') return fs.readFile(TV_JPG, (err, data) => err ? send(res, 404, { error: 'kein Bild' }) : send(res, 200, data, 'image/jpeg'));
    if (url.pathname === '/api/cover') return fs.readFile(COVER, (err, data) => err ? send(res, 404, { error: 'kein Cover' }) : send(res, 200, data, 'image/png'));
    if (url.pathname === '/api/events' && req.method === 'GET') {
      // Server-Sent Events: Limits sofort bei jeder Änderung, dazu ein Lebenszeichen alle 5 s
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 1000\n\ndata: ' + JSON.stringify({ limits }) + '\n\n');
      clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 5000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }
    let m = url.pathname.match(/^\/api\/action\/([a-z]+)$/);
    if (m && req.method === 'POST') {
      const fn = ACTIONS[m[1]];
      if (!fn) return send(res, 404, { error: 'unbekannte Aktion' });
      return send(res, 200, await fn());
    }
    m = url.pathname.match(/^\/api\/screen\/(on|off)$/);
    if (m && req.method === 'POST') { await screen(m[1] === 'on'); return send(res, 200, { ok: true }); }
    // statische Dateien
    let file = url.pathname === '/' ? '/index.html' : url.pathname;
    file = path.normalize(path.join(PUB, file));
    if (!file.startsWith(PUB + path.sep)) return send(res, 403, { error: 'verboten' });
    fs.readFile(file, (err, data) => err ? send(res, 404, { error: 'nicht gefunden' })
      : send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream'));
  } catch (e) {
    log('Fehler: ' + e.message);
    send(res, 500, { error: e.message });
  }
});
server.on('error', e => { log('Server-Fehler: ' + e.message); process.exit(1); });
server.listen(PORT, HOST, () => {
  log('Deck läuft auf http://' + HOST + ':' + PORT);
  startHelper();
  watchLimits();
  watchSys();
  watchTablet();
  setInterval(watchTablet, 5000);
});
