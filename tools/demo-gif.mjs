// Erzeugt docs/demo.gif: startet tools/demo-server.js (ausgedachte Daten, Port 8797), öffnet den Tablet-Rahmen
// in Playwrights Headless-Chromium-Shell, tippt ein paar Tasten an und baut aus den Bildern mit ffmpeg ein GIF.
// Aufruf: node tools/demo-gif.mjs   (braucht ffmpeg im PATH und `npx playwright install chromium-headless-shell`)
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, '.demo-raw');
const OUT = path.join(ROOT, 'docs', 'demo.gif');
const PORT = 8797;
const W = 1440, H = 960;          // Seite mit Tablet-Rahmen; das Deck selbst läuft in 1280 x 800
const FPS = 12, GIF_W = 960;
const DURATION = 16000;           // ms
// Ablauf: Zeitpunkt in ms, Taste (data-a im Deck). Am Ende ist alles wie am Anfang, damit die Schleife ruhig wirkt.
const SCRIPT = [
  [2500, 'dmute'],
  [5000, 'cam'],
  [7800, 'next'],
  [10800, 'dmute'],
  [13200, 'cam'],
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const dirs = fs.existsSync(base) ? fs.readdirSync(base).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse() : [];
  for (const d of dirs) {
    const exe = path.join(base, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error('chrome-headless-shell nicht gefunden (npx playwright install chromium-headless-shell)');
}

// kleiner CDP-Client über Nodes eingebautes WebSocket
function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0; const pending = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
  };
  const ready = new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP-Verbindung fehlgeschlagen')); });
  return {
    ready,
    send: (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); }),
    close: () => { try { ws.close(); } catch {} },
  };
}

async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch {}
    if (Date.now() > end) throw new Error('Zeitüberschreitung: ' + what);
    await sleep(150);
  }
}

let server, chrome, client;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-demo-'));
function cleanup() {
  if (client) client.close();
  for (const p of [chrome, server]) if (p && p.exitCode === null) try { p.kill(); } catch {}
}
process.on('exit', cleanup);
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(s, () => process.exit(1));

try {
  // Rohbilder-Ordner leeren (nur unseren eigenen)
  fs.mkdirSync(RAW, { recursive: true });
  for (const f of fs.readdirSync(RAW)) fs.rmSync(path.join(RAW, f), { recursive: true, force: true });

  // 1. Demo-Server
  server = spawn(process.execPath, [path.join(ROOT, 'tools', 'demo-server.js')],
    { env: { ...process.env, DEMO_PORT: String(PORT), DEMO_PARENT: String(process.pid) }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  await new Promise((res, rej) => {
    server.stdout.on('data', d => { if (String(d).includes('demo ready')) res(); });
    server.on('exit', c => rej(new Error('Demo-Server beendet (' + c + '), Port ' + PORT + ' belegt?')));
  });

  // 2. Headless-Chromium mit dem Tablet-Rahmen
  chrome = spawn(findChrome(), ['--headless', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + H, '--force-device-scale-factor=1', '--hide-scrollbars', '--mute-audio',
    '--no-first-run', '--disable-extensions', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const port = await waitFor(() => {
    const f = path.join(profile, 'DevToolsActivePort');
    return fs.existsSync(f) && fs.readFileSync(f, 'utf8').split('\n')[0].trim();
  }, 15000, 'Chromium-Start');
  const pages = await waitFor(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).filter(t => t.type === 'page'), 10000, 'Chromium-Seite');
  client = cdp(pages[0].webSocketDebuggerUrl);
  await client.ready;
  const send = client.send;
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/_demo/frame.html' });
  const evalJs = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
  await waitFor(() => evalJs('typeof deckReady === "function" && deckReady()'), 15000, 'Deck bereit');
  await sleep(1500);   // Balken einschwingen lassen

  // 3. Aufnahme: so schnell wie möglich Bilder mit Zeitstempel, die Tipps laufen parallel
  async function tap(a) {
    const p = await evalJs('keyPoint(' + JSON.stringify(a) + ')');
    if (!p) throw new Error('Taste nicht gefunden: ' + a);
    await evalJs('showTap(' + p.sx + ',' + p.sy + ')');
    await sleep(110);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await sleep(140);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  }
  const frames = [];
  const start = Date.now();
  const taps = SCRIPT.map(([t, a]) => sleep(t).then(() => tap(a)));
  while (Date.now() - start < DURATION) {
    const t = Date.now() - start;
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
    const name = 'f' + String(frames.length).padStart(4, '0') + '.jpg';
    fs.writeFileSync(path.join(RAW, name), Buffer.from(data, 'base64'));
    frames.push({ name, t });
  }
  await Promise.all(taps);
  console.log(frames.length + ' Bilder in ' + DURATION / 1000 + ' s (' + (frames.length / DURATION * 1000).toFixed(1) + ' pro Sekunde)');
  cleanup();

  // 4. GIF: Bilder mit echten Abständen, auf feste Bildrate, zwei Durchläufe Palette
  let list = '';
  frames.forEach((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].t : DURATION;
    list += "file '" + f.name + "'\nduration " + ((next - f.t) / 1000).toFixed(3) + '\n';
  });
  list += "file '" + frames[frames.length - 1].name + "'\n";
  fs.writeFileSync(path.join(RAW, 'list.txt'), list);
  const vf = 'fps=' + FPS + ',scale=' + GIF_W + ':-1:flags=lanczos';
  const palette = path.join(RAW, 'palette.png');
  const ff = args => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd: RAW, stdio: 'inherit' });
  ff(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-vf', vf + ',palettegen=max_colors=256:stats_mode=diff', palette]);
  ff(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', palette, '-lavfi', vf + ' [x]; [x][1:v] paletteuse=dither=sierra2_4a:diff_mode=rectangle',
      '-loop', '0', OUT]);
  const mb = fs.statSync(OUT).size / 2 ** 20;
  console.log('fertig: ' + path.relative(ROOT, OUT) + ' (' + mb.toFixed(2) + ' MB)');
  if (mb > 6) console.warn('Achtung: GIF größer als 6 MB');
} catch (e) {
  console.error('Fehler: ' + e.message);
  process.exitCode = 1;
} finally {
  cleanup();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
