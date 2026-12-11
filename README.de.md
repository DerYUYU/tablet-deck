# Deck

Eigenes Stream Deck für das Galaxy Tab A 10.1 (SM-T585) am PC. Design „Graphit“, Raster 5 × 2.

![Das Deck auf dem Tablet: PC-Werte live, Spotify, AirPods-Akku, Claude-Limits; Tipps auf Mute, Cam und Weiter](docs/demo.gif)

<sub>Demo mit ausgedachten Daten (kein echter PC, keine echten Konten oder Songs). Neu erzeugen mit `node tools/demo-gif.mjs`: startet `tools/demo-server.js` auf Port 8797 mit erfundenen Live-Werten, nimmt die Seite mit Playwrights Headless-Chromium-Shell auf und macht daraus mit ffmpeg ein GIF.</sub>

## So funktioniert es

- `server.js` (Node, keine Abhängigkeiten) läuft nur auf `127.0.0.1:8765`. Aus dem WLAN oder Internet ist er nicht erreichbar.
- Das Tablet hängt per USB am PC. Der Server richtet alle 5 Sekunden `adb reverse tcp:8765 tcp:8765` ein, so erreicht das Tablet `http://localhost:8765` durchs Kabel.
- Sobald das Tablet erkannt wird, stellt der Server ein: Bildschirm bleibt am Kabel an (ohne Strom nach 15 s aus), Querformat, feste Helligkeit. Danach öffnet er das Deck in Chrome. Der erste Tipper schaltet Vollbild ein.
- `helper.ps1` läuft dauerhaft im Hintergrund: Audio-Zustand über die Windows-Core-Audio-Schnittstelle, Tastendrücke an Windows und Discord (Windows UI Automation), Fenster nach vorne holen und platzieren.
- `media.ps1` meldet jede Sekunde, was Spotify spielt (Titel, Interpret, Position, Cover als `cover.png`). `tv.ps1` meldet, ob TradingView offen oder minimiert ist. `tv.ps1` läuft nur, solange ein Tablet zuhört.
- Verbindung: Das Deck fragt jede Sekunde den Server an. Kommt 3 Sekunden lang keine Antwort (PC aus, Kabel weg), wird es komplett schwarz und kommt von selbst zurück.

## Tasten

Raster links oben nach rechts unten:

- Oben: **Mute**, **Full Mute**, **Cam**, **Discord**, **Pane**.
  - Mute drückt Discords eigene Tastenbelegung (Ziffernblock +), Full Mute ebenso (Entf). Die Anzeige liest Discords gespeicherten Zustand und zeigt Tablet-Drücke sofort.
  - Cam drückt den Kameraknopf in Discord und bestätigt das Vorschau-Fenster. Ohne Discord-Fenster Rückfall auf Strg+Alt+Umschalt+C.
  - Discord startet Discord.
  - Pane: Tipp setzt Pane an die gemerkte Stelle und holt es nach vorne, 1 s halten merkt die aktuelle Stelle (`pane-pos.json`). Läuft Pane nicht, wird es gestartet.
- Unten: **Claude-Limits** (doppelt breit) mit 5-Stunden- und Wochenwert samt Reset-Zeit, Tipp holt Pane nach vorne. Daneben **Zurück**, **Play/Pause**, **Weiter** (Medientasten).
- **TradingView live:** Ist TradingView offen und nicht minimiert, ersetzt ein Chart-Feld die drei Medientasten und die obere Reihe wird flach. Das Bild ist ein Videostrom (MJPEG, bis 15 Bilder/s): ffmpeg nimmt das Chart-Fenster per Windows Graphics Capture (`gfxcapture`) auf, auch wenn es verdeckt ist. Tipp = Vollbild, 0,6 s drücken = TradingView am PC nach vorne. Im Vollbild hält eine Wake Lock das Tablet hell, außerhalb darf es dimmen. Der Chart-Ausschnitt (`TV_CROP`) ist auf ein maximiertes Fenster mit offener Watchlist ausgelegt. Ohne TradingView zeigt das Deck wieder die Medientasten.
- **Obere Leiste:** Verbindungsanzeige, CPU, GPU (mit Temperatur, über `nvidia-smi`) und RAM, Spotify mit Cover, Titel, Interpret und Position, rechts Datum und Uhrzeit. Ist Spotify zu, steht dort ein Knopf „Spotify öffnen“ (grüner Rand), Tipp öffnet Spotify.
- **Controller-Akku** links neben den AirPods: Akku des PS5-DualSense in 10-%-Stufen, rot bis 20 %, ⚡ beim Laden. Den Wert schreibt das Tray-Tool `controller-akku` bei jedem Lesen (alle 30 s) nach `%LOCALAPPDATA%\controller-akku\status.json`; sichtbar nur, solange der Controller verbunden ist und die Datei jünger als 90 s ist.
- **AirPods** links neben Spotify: Akku links und rechts in 10-%-Stufen, gelesen aus der Bluetooth-Werbung der AirPods (`tools/apscan.exe`, gebaut aus `tools/apscan.cs` mit `tools/apscan-bauen.cmd`, läuft nur, solange ein Tablet zuhört). Sichtbar nur, solange die AirPods mit dem PC verbunden sind und in den letzten 90 s gefunkt haben; das Case zeigt das Deck nicht.
- **Claude-Limits** kommen aus `~/.claude/limits-live.json` und `~/.claude/usage-live.json`. Die neuere Datei gewinnt.

## Schlafmodus

Im Code vorhanden, aber aus (`SLEEP_ENABLED = false` in `public/app.js`). Mit `true` wird das Deck nach 30 Sekunden ohne Berührung schwarz und die Helligkeit geht auf 0, ein Tipper weckt es, ohne eine Taste auszulösen.

## Tasten ändern

In `public/app.js` die Liste `KEYS` (Reihenfolge links oben nach rechts unten) und in `server.js` die Liste `ACTIONS`. Die Symbole stehen in `I` in `public/app.js`.

## Start

- Von Hand: `node server.js` in diesem Ordner.
- Autostart: Verknüpfung `Deck.lnk` im Windows-Autostart-Ordner zeigt auf `start.vbs` (startet ohne Fenster).
- Log: `deck.log`.

## Voraussetzungen

- Android Platform-Tools (`adb`) per `winget install Google.PlatformTools`; Pfad in `server.js` oder über die Umgebungsvariable `DECK_ADB`.
- Am Tablet USB-Debugging an, dieser PC dauerhaft zugelassen.
- Für TradingView live: `ffmpeg` mit `gfxcapture` (Standardpfad der WinGet-Verknüpfung, sonst Umgebungsvariable `DECK_FFMPEG`).
- Für die GPU-Anzeige: `nvidia-smi` (gehört zum Nvidia-Treiber). Der Server startet es als einen dauerhaften Prozess (`--loop-ms=1000`), solange ein Tablet zuhört; stirbt er, folgt nach 5 Sekunden ein neuer Start.
