# Controller-Akku

Taskleisten-Anzeige für den Akku eines PS5-DualSense-Controllers über Bluetooth (USB geht auch).

Das Tray-Symbol zeigt die Akkuzahl direkt an:

| Anzeige | Bedeutung |
|---|---|
| grün | ab 50 % |
| gelb | 21 bis 49 % |
| rot | bis 20 % |
| weißer Balken unten | lädt oder voll |
| grau "–" | kein Controller verbunden |

Tooltip beim Drüberfahren, z. B. `DualSense: 35 %, lädt nicht, Bluetooth`.
Unter 20 % kommt einmalig eine Windows-Benachrichtigung, erneut erst nach
Aufladen über 30 %. Aktualisierung alle 30 Sekunden.

Der Controller meldet den Akku in 10er-Stufen, angezeigt wird wie beim
Linux-Treiber die Mitte der Stufe (5, 15, 25 … 95, 100).

## Installation

```
C:\Python\Python312\python.exe -m pip install -r requirements.txt
```

## Start

Doppelklick auf `akku_tray.pyw` oder:

```
C:\Python\Python312\pythonw.exe akku_tray.pyw
```

Es öffnet sich kein Konsolenfenster. Windows 11 legt neue Tray-Symbole
manchmal im ausgeblendeten Bereich (Pfeil ^) ab. Dauerhaft sichtbar machen:
Einstellungen > Personalisierung > Taskleiste > Andere Taskleistensymbole >
`pythonw.exe` bzw. "Python" einschalten.

## Autostart

Rechtsklick auf das Symbol > "Beim Windows-Start starten". Das legt den Wert
`DualSenseAkku` unter `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` an
(nur für den eigenen Benutzer, kein Admin nötig). Nochmal klicken entfernt ihn.
Der Eintrag zeigt auf den aktuellen Ort von `akku_tray.pyw`; nach dem
Verschieben des Ordners einmal aus- und wieder einschalten.

## Deinstallation

1. Falls aktiv: Rechtsklick > "Beim Windows-Start starten" ausschalten.
2. Rechtsklick > "Beenden".
3. Ordner löschen. Optional: `python -m pip uninstall hidapi pystray`.

## Tests

```
C:\Python\Python312\python.exe -m pytest
```

Die Tests prüfen Report-Auswertung, Farbschwellen, Tooltip und
Benachrichtigungslogik ohne echten Controller.

## Dependencies

- **hidapi**: Python hat keinen HID-Zugriff in der Standardbibliothek. Der
  Umweg über ctypes und die Windows-HID-API wäre deutlich mehr eigener Code.
  hidapi öffnet das Gerät unter Windows im Share-Modus, also nicht exklusiv.
- **pystray**: Ein Tray-Symbol mit Kontextmenü und Benachrichtigung ginge nur
  über viel ctypes-Code gegen `Shell_NotifyIcon` und eine eigene Fensterschleife.
- **Pillow**: Wird von pystray für das Symbol benötigt und zeichnet hier die
  Zahl ins Symbol. War bereits installiert.

Alles andere (Registry für Autostart, Threads) kommt aus der Standardbibliothek.

## Technik und Quellen

- Report-Aufbau und Akkuformel nach dem Linux-Treiber
  [`drivers/hid/hid-playstation.c`](https://github.com/torvalds/linux/blob/master/drivers/hid/hid-playstation.c):
  Bluetooth-Report `0x31` (78 Byte, Nutzdaten ab Byte 2), USB-Report `0x01`
  (64 Byte, Nutzdaten ab Byte 1), Statusbyte an Nutzdaten-Offset 52.
  Untere 4 Bit Stufe, Prozent = min(Stufe × 10 + 5, 100). Obere 4 Bit:
  0 entlädt, 1 lädt, 2 voll, 0xA/0xB/0xF Fehler.
- Der Linux-Treiber schreibt: "Bluetooth uses a minimal HID report for
  reportID 1 and reports the full report using reportID 49". SDL
  ([`SDL_hidapi_ps5.c`](https://github.com/libsdl-org/SDL/blob/main/src/joystick/hidapi/SDL_hidapi_ps5.c))
  vermerkt beim Lesen von Feature-Reports: "This will also enable enhanced
  reports over Bluetooth".

### Nur lesen, Verhalten gegenüber Steam

Das Tool öffnet den Controller alle 30 Sekunden kurz geteilt, liest einen
Input-Report und schließt wieder. Es sendet nie Output-Reports (keine LEDs,
keine Vibration, keine Trigger-Einstellungen) und fängt keine Eingaben ab;
Windows verteilt Input-Reports an jeden offenen Handle, Steam bekommt also
weiterhin alles.

Nur wenn ausschließlich verkürzte `0x01`-Reports ankommen, liest das Tool
einmal den Feature-Report `0x05` (Kalibrierung). Das ist ein reiner
Lesevorgang, schaltet den Controller aber bis zum nächsten Neuverbinden in den
vollen `0x31`-Modus. Steam kommt damit zurecht, Steam Input schaltet den
Controller selbst ebenso um (siehe SDL). **Einschränkung:** Spiele, die den
DualSense ohne Steam direkt per DirectInput lesen, sehen im `0x31`-Modus keine
Eingaben mehr, bis der Controller neu verbunden wird. Das ist dieselbe Folge,
die jedes Tool mit Akku-Anzeige über Bluetooth hat. Beim Test lief Steam
bereits und der Controller war schon im `0x31`-Modus, der Abruf war also gar
nicht nötig.

### Akkuwert gegenprüfen

Steam > Einstellungen > Controller: dort wird der Akkustand des verbundenen
DualSense angezeigt, in Big Picture auch oben rechts in der Statusleiste bzw.
im Schnellmenü (PS-Taste). Der Wert sollte in derselben 10er-Stufe liegen.
