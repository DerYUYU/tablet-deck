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
// Ein dauerhafter nvidia-smi-Prozess (--loop-ms=1000) statt jede Sekunde ein neuer; läuft nur, solange ein Tablet zuhört.
// Stirbt er oder fehlt nvidia-smi, gibt es nach 5 Sekunden einen neuen Versuch, die GPU-Werte sind bis dahin leer.
function parseGpuLine(line) {
  const [util, temp, used, total] = String(line).split(',').map(Number);
  return util >= 0 ? { util, temp, vram: +(used / 1024).toFixed(1), vramTotal: Math.round(total / 1024) } : null;
}
// liest Zeilen aus einem Datenstrom; der letzte gültige Wert landet in sys.gpu
function gpuReader() {
  let b = '';
  return d => {
    b += d.toString('utf8');
    let i;
    while ((i = b.indexOf('\n')) >= 0) { const l = b.slice(0, i).trim(); b = b.slice(i + 1); if (l) sys.gpu = parseGpuLine(l); }
  };
}
let gpuProc = null, gpuStarted = 0;
function gpuRun(want) {
  if (want && !gpuProc && Date.now() - gpuStarted >= 5000) {
    gpuStarted = Date.now();
    let c;
    try {
      c = gpuProc = spawn('nvidia-smi', ['--query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits', '--loop-ms=1000'], { windowsHide: true });
    } catch (e) { gpuProc = null; sys.gpu = null; log('nvidia-smi Start fehlgeschlagen: ' + e.message); return; }
    c.stdout.on('data', gpuReader());
    c.stderr.on('data', () => {});
    c.on('error', e => log('nvidia-smi: ' + e.message));
    c.on('exit', () => { if (gpuProc === c) { gpuProc = null; sys.gpu = null; } });
  } else if (!want && gpuProc) {
    const c = gpuProc; gpuProc = null; sys.gpu = null;
    c.kill();
  }
}
process.on('exit', () => { if (gpuProc) try { gpuProc.kill(); } catch {} });
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(s, () => process.exit(0));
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
// TradingView live: tv.ps1 meldet jede Sekunde, ob TradingView offen oder minimiert ist (Titel mit Kurs).
// Das Bild selbst nimmt ffmpeg per Windows Graphics Capture über die Grafikkarte auf (auch verdeckt, nicht minimiert)
// und liefert es als MJPEG-Strom; /api/tvstream reicht ihn ans Tablet weiter. Alles läuft nur, solange ein Tablet zuhört.
// Ist TradingView zu oder minimiert, zeigt das Deck wieder die Medientasten.
const FFMPEG = process.env.DECK_FFMPEG || path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
const TV_FPS = 15, TV_W = 1600;
// Chart-Ausschnitt im TradingView-Fenster (gemessen 01.12. bei maximiertem Fenster 2560 x 1392, Watchlist rechts offen):
// links Zeichenleiste, oben Leisten, rechts Preisliste und Symbole, unten Zeitleiste
const TV_CROP = { left: 56, top: 76, right: 250, bottom: 60 };
const tvStreams = new Set();
let tvFrame = null, ffProc = null, ffStarted = 0, ffBuf = Buffer.alloc(0);
function tvSend(res, frame) {
  if (res.writableLength > 2 * 1024 * 1024) return;   // Tablet kommt nicht hinterher: Bild auslassen statt stauen
  res.write('--deckframe\r\nContent-Type: image/jpeg\r\nContent-Length: ' + frame.length + '\r\n\r\n');
  res.write(frame); res.write('\r\n');
}
function tvPush(frame) {
  tvFrame = frame;
  for (const res of tvStreams) tvSend(res, frame);
}
function ffRun(want) {
  if (want && !ffProc && Date.now() - ffStarted > 3000) {
    ffStarted = Date.now(); ffBuf = Buffer.alloc(0);
    const src = 'gfxcapture=window_exe=(?i)tradingview.exe:capture_cursor=0:max_framerate=' + TV_FPS +
      ':crop_left=' + TV_CROP.left + ':crop_top=' + TV_CROP.top + ':crop_right=' + TV_CROP.right + ':crop_bottom=' + TV_CROP.bottom +
      ',hwdownload,format=bgra,scale=' + TV_W + ':-2';
    const c = ffProc = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-filter_complex', src,
      '-c:v', 'mjpeg', '-q:v', '5', '-pix_fmt', 'yuvj420p', '-f', 'mpjpeg', '-'], { windowsHide: true });
    // mpjpeg: je Bild ein Kopf mit Content-Length, danach die JPEG-Daten
    c.stdout.on('data', d => {
      ffBuf = Buffer.concat([ffBuf, d]);
      for (;;) {
        const h = ffBuf.indexOf('\r\n\r\n');
        if (h < 0) break;
        const m = /Content-Length:\s*(\d+)/i.exec(ffBuf.subarray(0, h).toString('latin1'));
        if (!m) { ffBuf = ffBuf.subarray(h + 4); continue; }
        const len = +m[1];
        if (ffBuf.length < h + 4 + len) break;
        tvPush(Buffer.from(ffBuf.subarray(h + 4, h + 4 + len)));
        ffBuf = ffBuf.subarray(h + 4 + len);
      }
    });
    c.stderr.on('data', d => log('ffmpeg: ' + d.toString().trim()));
    c.on('error', e => log('ffmpeg Start fehlgeschlagen: ' + e.message));
    c.on('exit', () => { if (ffProc === c) ffProc = null; });
  } else if (!want && ffProc) {
    const c = ffProc; ffProc = null; tvFrame = null;
    c.kill();
  }
}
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
// AirPods-Akku: tools/apscan.exe lauscht auf die Bluetooth-Werbung der AirPods (eine JSON-Zeile je Änderung).
// Läuft nur, solange ein Tablet zuhört; fehlt die exe, wird sie einmal mit tools/apscan-bauen.cmd gebaut.
// Angezeigt nur, solange die AirPods mit dem PC verbunden sind (apscan meldet {"conn":…}); das Case zeigt das Deck nicht (Yilcay, 06.12.2026).
const APSCAN = path.join(ROOT, 'tools', 'apscan.exe');
let ap = null, apConn = false, apProc = null, apStarted = 0, apBuilt = false;
function apRun(want) {
  if (want && !apProc && Date.now() - apStarted >= 10000) {
    apStarted = Date.now();
    if (!fs.existsSync(APSCAN)) {
      if (apBuilt) return;
      apBuilt = true;
      execFile('cmd.exe', ['/c', path.join(ROOT, 'tools', 'apscan-bauen.cmd')], { windowsHide: true }, e => log(e ? 'apscan bauen: ' + e.message : 'apscan gebaut'));
      return;
    }
    const c = apProc = spawn(APSCAN, [String(process.pid)], { windowsHide: true });
    let b = '';
    c.stdout.on('data', d => {
      b += d.toString('utf8');
      let i;
      while ((i = b.indexOf('\n')) >= 0) {
        const l = b.slice(0, i).trim(); b = b.slice(i + 1);
        try {
          if (!l) continue;
          const n = JSON.parse(l), now = Date.now();
          if ('conn' in n) { apConn = n.conn; continue; }
          n.at = now; ap = n;
        } catch {}
      }
    });
    c.stderr.on('data', d => log('apscan: ' + d.toString().trim()));
    c.on('error', e => log('apscan: ' + e.message));
    c.on('exit', () => { if (apProc === c) { apProc = null; apConn = false; } });
  } else if (!want && apProc) {
    const c = apProc; apProc = null; apConn = false;
    c.kill();
  }
}
process.on('exit', () => { if (apProc) try { apProc.kill(); } catch {} });
// Controller-Akku: das Tray-Tool controller-akku schreibt bei jedem Lesen (alle 30 s) und Trennen eine Statusdatei.
// Angezeigt nur, solange der Controller verbunden ist und die Datei frisch ist (läuft das Tool nicht, verschwindet die Anzeige).
const PAD_FILE = path.join(process.env.LOCALAPPDATA || '', 'controller-akku', 'status.json');
function padState() {
  try {
    const p = JSON.parse(fs.readFileSync(PAD_FILE, 'utf8'));
    if (!p.connected || !(Date.now() - p.at < 90000)) return null;
    return { percent: p.percent, charging: !!p.charging, full: !!p.full };
  } catch { return null; }
}
function watchSys() {
  startMedia();
  setInterval(() => {
    sampleCpu();
    gpuRun(clients.size > 0);
    tvRun(clients.size > 0);
    apRun(clients.size > 0);
    ffRun(clients.size > 0 && tv.on && !tv.min);
    const msg = 'data: ' + JSON.stringify({ sys, media, tv, ap: apConn && ap && Date.now() - ap.at < 90000 ? ap : null, pad: padState() }) + '\n\n';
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
    if (url.pathname === '/api/tvstream' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=deckframe', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      tvStreams.add(res);
      if (tvFrame) tvSend(res, tvFrame);   // sofort das letzte Bild, nicht erst auf das nächste warten
      req.on('close', () => tvStreams.delete(res));
      return;
    }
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
