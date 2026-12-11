# tablet-deck

A self-built stream deck: an old Android tablet (Galaxy Tab A 10.1) on a USB cable becomes a touch control panel for my Windows PC. No app on the tablet, no cloud, no npm dependencies.

![The deck on the tablet: live PC stats, Spotify, AirPods battery, Claude usage; taps on Mute, Cam and Next](docs/demo.gif)

<sub>Demo with made-up data (no real PC, accounts or songs). Rebuild it with `node tools/demo-gif.mjs`: it starts `tools/demo-server.js` on port 8797 with fake live values, records the page in Playwright's headless Chromium shell and turns it into a GIF with ffmpeg.</sub>

## What it does

- **Keys:** Discord mute, full mute and camera, start Discord, bring Pane (my agent workspace) to a remembered window position, media keys.
- **Live top bar:** CPU, GPU (load and temperature) and RAM every second, PS5 controller battery (DualSense, from the sibling tool `controller-akku`, only while connected), AirPods battery (left and right, only while they are connected to the PC), the Spotify track with cover, date and time.
- **Claude usage:** 5-hour and weekly limits with reset times.
- **TradingView live:** while TradingView is open, a chart tile replaces the media keys; it is a real video stream of the window (also when it is covered), tap for fullscreen.
- Goes black when the PC is off or the cable is unplugged and comes back on its own.

## How it works

- `server.js` (Node.js, standard library only) listens on `127.0.0.1:8765` only. It keeps `adb reverse` up, so the tablet reaches the page through the USB cable, sets the tablet up (screen on while charging, landscape, brightness) and opens the deck in Chrome. Live data goes to the page via Server-Sent Events.
- `helper.ps1` stays running and talks to Windows: Core Audio, key presses, UI Automation for Discord's camera button, window placement. Discord's mute state is read from its local storage.
- `media.ps1` reads the Windows media session (title, artist, position, cover), no Spotify account needed.
- `tv.ps1` watches the TradingView window; ffmpeg captures it with Windows Graphics Capture and streams MJPEG.
- `tools/apscan.cs` is a tiny C# program (built with the C# compiler that ships with Windows) that listens to Apple's Bluetooth LE advertisements to read the AirPods battery levels and checks whether the AirPods are connected.
- GPU values come from one long-running `nvidia-smi` process; every helper only runs while a tablet is listening.

## Sibling tool: controller-akku

[`controller-akku/`](controller-akku) is a small Python tray icon for Windows that shows the battery of a PS5 DualSense controller (Bluetooth or USB): a controller glyph with the percentage, red at 20 % or less, green while charging, hidden while no controller is connected. It reacts to Windows device events (`WM_DEVICECHANGE`) and only reads from the controller. Details in its own (German) README.

## Setup

1. Install Node.js and the Android platform tools (`winget install Google.PlatformTools`), enable USB debugging on the tablet.
2. `node server.js` in this folder, or put a shortcut to `start.vbs` into the Windows startup folder.
3. Plug in the tablet. The first tap switches to fullscreen.

Keys, actions and icons are plain lists in `public/app.js` and `server.js`. Paths and window names are tuned to my PC, so expect to adjust them.

The detailed German documentation is in [README.de.md](README.de.md).

## License

MIT
