# Controller-Akku

Taskleisten-Anzeige für den Akku eines PS5-DualSense-Controllers über Bluetooth (USB geht auch).

Das Tray-Symbol zeigt oben eine kleine Controller-Glyphe und darunter die
Akkuzahl, passend zu den weißen Symbolen der Taskleiste im dunklen Design:

| Zahl | Bedeutung |
|---|---|
| weiß | normal |
| rot | bis 20 % |
| grün | lädt oder voll am Kabel |

Ohne verbundenen Controller ist das Symbol **ausgeblendet**. Das Programm
läuft unsichtbar weiter und blendet das Symbol sofort wieder ein, sobald der
Controller verbunden ist.

Verbinden und Trennen meldet Windows als Geräteereignis (`WM_DEVICECHANGE`
für die HID-Geräteklasse, siehe `device_watch.py`), das Symbol reagiert
darauf ohne Verzögerung. Weil Bluetooth-Ereignisse unter Windows nicht immer
zuverlässig ankommen, prüft das Tool zusätzlich alle 10 Sekunden die
Geräteliste (ohne das Gerät zu öffnen). Den Akkustand liest es beim
Verbinden sofort und danach alle 30 Sekunden. Ein Lesefehler am Gerät gilt
als getrennt und blendet das Symbol aus.

Wie schnell Windows ein Bluetooth-Trennen selbst bemerkt, hängt vom
Bluetooth-Stack ab: Beim Ausschalten per PS-Taste meldet sich der
Controller normalerweise ab, bei leerem Akku oder Funkabriss merkt Windows
es erst nach dem Bluetooth-Verbindungs-Timeout. Das Tool kann nicht
schneller sein als Windows.

Tooltip beim Drüberfahren, z. B. `DualSense: 35 %, lädt nicht, Bluetooth`.
Unter 20 % kommt einmalig eine Windows-Benachrichtigung, erneut erst nach
Aufladen über 30 %.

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

Ist der Controller beim Start nicht verbunden, erscheint zunächst kein
Symbol. Das ist Absicht.

## Beenden

Mit sichtbarem Symbol: Rechtsklick > "Beenden".

Ohne sichtbares Symbol (Controller aus), eine der beiden Möglichkeiten:

- Controller einschalten, bis das Symbol erscheint, dann Rechtsklick > "Beenden".
- PowerShell, beendet nur dieses Tool und keine anderen Python-Programme:

  ```
  Get-CimInstance Win32_Process -Filter "name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*akku_tray.pyw*' } | ForEach-Object { Stop-Process -Id $_.ProcessId }
  ```

Im Task-Manager heißt der Prozess "pythonw.exe" (Registerkarte Details, die
Spalte "Befehlszeile" zeigt `akku_tray.pyw`).

## Autostart

Rechtsklick auf das Symbol > "Beim Windows-Start starten". Das legt den Wert
`DualSenseAkku` unter `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` an
(nur für den eigenen Benutzer, kein Admin nötig). Nochmal klicken entfernt ihn.
Der Eintrag zeigt auf den aktuellen Ort von `akku_tray.pyw`; nach dem
Verschieben des Ordners einmal aus- und wieder einschalten.

## Deinstallation

1. Falls aktiv: Rechtsklick > "Beim Windows-Start starten" ausschalten.
2. Beenden, siehe oben.
3. Ordner löschen. Optional: `python -m pip uninstall hidapi pystray`.

## Tests

```
C:\Python\Python312\python.exe -m pytest
```

Die Tests prüfen Report-Auswertung, Zahlenfarben, Tooltip,
Benachrichtigungslogik, Aus- und Einblenden des Symbols, das gezeichnete
Symbol in allen Größen, den Ablauf bei Verbinden, Trennen und Lesefehlern
sowie das Nachrichtenfenster für Geräteereignisse mit simulierten
`WM_DEVICECHANGE`-Nachrichten, alles ohne echten Controller.

## Dependencies

- **hidapi**: Python hat keinen HID-Zugriff in der Standardbibliothek. Der
  Umweg über ctypes und die Windows-HID-API wäre deutlich mehr eigener Code.
  hidapi öffnet das Gerät unter Windows im Share-Modus, also nicht exklusiv.
- **pystray**: Ein Tray-Symbol mit Kontextmenü und Benachrichtigung ginge nur
  über viel ctypes-Code gegen `Shell_NotifyIcon` und eine eigene Fensterschleife.
- **Pillow**: Wird von pystray für das Symbol benötigt und zeichnet hier
  Glyphe und Zahl. War bereits installiert.

Alles andere (Registry für Autostart, Threads, Geräteereignisse per ctypes)
kommt aus der Standardbibliothek.

## Symbol und Schrift

- **Controller-Glyphe**: `ic_fluent_xbox_controller_20_filled` (Codepoint
  U+EEB8) aus [Microsoft Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons),
  MIT-Lizenz, siehe `assets/LICENSE-fluentui-system-icons.txt`. Einmalig aus
  `fonts/FluentSystemIcons-Filled.ttf` gerendert und als fertige PNGs je
  Tray-Größe abgelegt (`assets/controller_16.png` bei Schriftgröße 9 px, `_20`
  bei 12, `_24` bei 14, `_32` bei 18). Die Font-Datei selbst (2,5 MB) ist
  nicht im Repo, es wird nur diese eine Glyphe gebraucht.
- **Zahl**: Segoe UI Variable Semibold, die Systemschrift von Windows 11. Sie
  wird zur Laufzeit aus `C:\Windows\Fonts` geladen und nicht mitgeliefert
  (Lizenz erlaubt keine Weitergabe). Fehlt sie, wird Segoe UI Bold genommen.
- Das Symbol wird pixelgenau in der echten Tray-Größe gezeichnet (16 px bei
  100 %, 20/24/32 px bei 125/150/200 %). pystray lädt Symbole sonst als
  32-px-Icon, das Windows unscharf verkleinert; `akku_tray.pyw` lädt es
  deshalb über eine kleine Unterklasse in der richtigen Größe. Die
  Unterklasse nutzt interne Teile von pystray (getestet mit 0.19.5).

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

Das Tool öffnet den Controller beim Verbinden und danach alle 30 Sekunden kurz geteilt, liest einen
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
