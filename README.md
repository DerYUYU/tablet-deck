# Deck

Eigenes Stream Deck für das Galaxy Tab A 10.1 (SM-T585) am PC. Design „Graphit“, Raster 5 × 2.

## So funktioniert es

- `server.js` (Node, keine Abhängigkeiten) läuft nur auf `127.0.0.1:8765`. Aus dem WLAN oder Internet ist er nicht erreichbar.
- Das Tablet hängt per USB am PC. Der Server richtet alle 5 Sekunden `adb reverse tcp:8765 tcp:8765` ein, so erreicht das Tablet `http://localhost:8765` durchs Kabel.
- Sobald das Tablet erkannt wird, stellt der Server ein: Bildschirm bleibt am Kabel an, Querformat, feste Helligkeit. Danach öffnet er das Deck in Chrome. Der erste Tipper schaltet Vollbild ein.
- `helper.ps1` läuft dauerhaft im Hintergrund: Lautstärke und Mikrofon über die Windows-Core-Audio-Schnittstelle, Medientasten, Screenshot (Win+Druck).
- Schlafmodus: Nach 30 Sekunden ohne Berührung wird das Deck schwarz und die Helligkeit geht auf 0. Ein Tipper weckt es, löst aber keine Taste aus. Verlässt man das Deck, geht das Licht wieder an.

## Tasten ändern

In `public/app.js` die Liste `KEYS` (Reihenfolge links oben nach rechts unten) und in `server.js` die Liste `ACTIONS`.

## Start

- Von Hand: `node server.js` in diesem Ordner.
- Autostart: Verknüpfung `Deck.lnk` im Windows-Autostart-Ordner zeigt auf `start.vbs` (startet ohne Fenster).
- Log: `deck.log`.

## Voraussetzungen

- Android Platform-Tools (`adb`) per `winget install Google.PlatformTools`; Pfad in `server.js` oder über die Umgebungsvariable `DECK_ADB`.
- Am Tablet USB-Debugging an, dieser PC dauerhaft zugelassen.
