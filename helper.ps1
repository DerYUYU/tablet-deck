# Deck helper: stays running, reads one command per line from stdin,
# answers each with one JSON line (current audio state).
# ASCII only: Windows PowerShell 5.1 reads BOM-less files as ANSI.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int f();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

public static class DeckAudio {
  // dataFlow 0 = speakers, 1 = microphone; role 0 = console default
  static IAudioEndpointVolume Ep(int flow) {
    var en = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice dev;
    Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(flow, 0, out dev));
    IAudioEndpointVolume v;
    var id = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(dev.Activate(ref id, 23, 0, out v));
    return v;
  }
  public static float GetVol() { float x; Marshal.ThrowExceptionForHR(Ep(0).GetMasterVolumeLevelScalar(out x)); return x; }
  public static void SetVol(float x) {
    if (x < 0) x = 0; if (x > 1) x = 1;
    var e = Ep(0);
    Marshal.ThrowExceptionForHR(e.SetMasterVolumeLevelScalar(x, Guid.Empty));
    Marshal.ThrowExceptionForHR(e.SetMute(false, Guid.Empty));
  }
  public static bool GetMute(int flow) { bool m; Marshal.ThrowExceptionForHR(Ep(flow).GetMute(out m)); return m; }
  public static void SetMute(int flow, bool m) { Marshal.ThrowExceptionForHR(Ep(flow).SetMute(m, Guid.Empty)); }

  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static void Key(byte vk) { keybd_event(vk, 0, 1, UIntPtr.Zero); keybd_event(vk, 0, 3, UIntPtr.Zero); }
  public static void Combo(byte[] vks) {
    foreach (var vk in vks) keybd_event(vk, 0, 0, UIntPtr.Zero);
    for (int i = vks.Length - 1; i >= 0; i--) keybd_event(vks[i], 0, 2, UIntPtr.Zero);
  }
  public static void WinPrint() {
    keybd_event(0x5B, 0, 1, UIntPtr.Zero);
    keybd_event(0x2C, 0, 0, UIntPtr.Zero); keybd_event(0x2C, 0, 2, UIntPtr.Zero);
    keybd_event(0x5B, 0, 3, UIntPtr.Zero);
  }

  // Fenster nach vorne holen. Windows erlaubt das einem Hintergrundprozess nur direkt nach einer
  // Tasteneingabe, deshalb vorher einmal Alt antippen.
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  public static bool Front(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    return SetForegroundWindow(h);
  }

  // Fenster an eine feste Stelle setzen (Pane-Taste). Liegt die Stelle auf keinem Monitor
  // (zweiter Bildschirm aus), wird nur nach vorne geholt.
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromRect(ref RECT r, uint flags);
  public static int[] Where(IntPtr h) { RECT r; GetWindowRect(h, out r); return new int[] { r.L, r.T, r.R - r.L, r.B - r.T, IsZoomed(h) ? 1 : 0 }; }
  // max = 1: auf dem Monitor dieser Stelle maximieren (gemerkt wurde ein maximiertes Fenster)
  public static bool Place(IntPtr h, int x, int y, int w, int hh, int max) {
    var r = new RECT { L = x, T = y, R = x + w, B = y + hh };
    bool onScreen = MonitorFromRect(ref r, 0) != IntPtr.Zero;
    if (onScreen) {
      if (IsZoomed(h) || IsIconic(h)) ShowWindow(h, 9);
      SetWindowPos(h, IntPtr.Zero, x, y, w, hh, 0x0004 | 0x0010);
      if (max == 1) ShowWindow(h, 3);
    }
    Front(h);
    return onScreen;
  }
}
'@

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$UIA = [System.Windows.Automation.AutomationElement]
$DESC = [System.Windows.Automation.TreeScope]::Descendants
function Cond($prop, $val) { New-Object System.Windows.Automation.PropertyCondition($prop, $val) }
function AnyName($names) { $c = @($names | ForEach-Object { Cond $UIA::NameProperty $_ }); New-Object System.Windows.Automation.OrCondition($c) }
$BTN = Cond $UIA::ControlTypeProperty ([System.Windows.Automation.ControlType]::Button)
# Kameraknopf im Sprachfeld (Name wechselt mit dem Zustand)
$CAM_ON_NAMES = 'Kamera ausschalten', 'Turn Off Camera'
$CAM_OFF_NAMES = 'Kamera anschalten', 'Turn On Camera'
$CAM = New-Object System.Windows.Automation.AndCondition($BTN, (AnyName ($CAM_ON_NAMES + $CAM_OFF_NAMES)))
# Kontrollkaestchen im Vorschau-Fenster "Bereit fuer den Videochat?"
$PREVIEW = AnyName @('Immer Videovorschau anzeigen', 'Always preview video')
$CONFIRM = New-Object System.Windows.Automation.AndCondition($BTN, (AnyName $CAM_OFF_NAMES))

# Discord-Hauptfenster, zwischengespeichert. Chromium gibt seine Bedienelemente erst nach der
# ersten Abfrage frei, deshalb beim Finden einmal vorab anfragen.
$script:dw = $null
function DiscordWindow {
  if ($script:dw) { try { $null = $script:dw.Current.ProcessId; return $script:dw } catch { $script:dw = $null } }
  $ids = @((Get-Process Discord -ErrorAction SilentlyContinue).Id)
  if (-not $ids) { return $null }
  $w = $UIA::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition) |
    Where-Object { $ids -contains $_.Current.ProcessId } | Select-Object -First 1
  if ($w) { $null = $w.FindFirst($DESC, [System.Windows.Automation.Condition]::TrueCondition); Start-Sleep -Milliseconds 200 }
  $script:dw = $w
  return $w
}
function CamButton { $w = DiscordWindow; if (-not $w) { return $null }; return $w.FindFirst($DESC, $CAM) }
function CamState { $b = CamButton; if (-not $b) { return $null }; return [bool]($CAM_ON_NAMES -contains $b.Current.Name) }
# Vorschau-Fenster "Bereit fuer den Videochat?" bestaetigen. Anker ist das Kontrollkaestchen, gesucht wird
# nur in dessen Naehe, damit nie der gleichnamige Knopf in der Anrufleiste erwischt wird.
function CamConfirm([int]$ms) {
  $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt $ms) {
    $w = DiscordWindow
    if ($w) {
      $anchor = $w.FindFirst($DESC, $PREVIEW)
      $node = $anchor
      for ($i = 0; $i -lt 4 -and $node; $i++) {
        $node = $walker.GetParent($node)
        if (-not $node) { break }
        $b = $node.FindFirst($DESC, $CONFIRM)
        if ($b) { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); return $true }
      }
    }
    Start-Sleep -Milliseconds 30
  }
  return $false
}
function CamToggle {
  $b = CamButton
  if (-not $b) { [DeckAudio]::Combo([byte[]](17, 18, 16, 67)); $null = CamConfirm 3000; return }
  $turnOn = $CAM_OFF_NAMES -contains $b.Current.Name
  $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  if ($turnOn) { $null = CamConfirm 2000 }
}

# Mute und Full Mute unten links neben dem Profilbild. Dort sind es Umschalter (TogglePattern),
# die Namen bleiben in beiden Zustaenden gleich. Die gleichnamigen Knoepfe in der Anrufleiste
# sind normale Knoepfe ohne TogglePattern und fallen dadurch heraus.
$TOGGLE = [System.Windows.Automation.TogglePattern]::Pattern
$ISTOGGLE = Cond $UIA::IsTogglePatternAvailableProperty $true
$PANEL = @{
  mute = New-Object System.Windows.Automation.AndCondition((AnyName @('Stummschalten', 'Mute')), $ISTOGGLE)
  deaf = New-Object System.Windows.Automation.AndCondition((AnyName @('Ein- und Ausgabe deaktivieren', 'Deafen')), $ISTOGGLE)
}
function DiscordButton($k) {
  $w = DiscordWindow; if (-not $w) { return $null }
  return $w.FindFirst($DESC, $PANEL[$k])
}
# Discord speichert Mute und Full Mute sofort in seinem Local Storage (LevelDB-Log, Eintrag MediaEngineStore).
# Das geht auch, wenn das Fenster im Hintergrund liegt; das Fenster gibt seine Knoepfe dann nicht heraus.
# Gelesen wird nur das Ende der Log-Datei; ohne Treffer gilt der zuletzt gelesene Wert (17.11.2026).
$LEVELDB = Join-Path $env:APPDATA 'discord\Local Storage\leveldb'
$script:stored = $null
function DiscordStored {
  foreach ($f in Get-ChildItem $LEVELDB -Filter *.log -ErrorAction SilentlyContinue) {
    try {
      $fs = [IO.File]::Open($f.FullName, 'Open', 'Read', 'ReadWrite')
      try {
        $n = [Math]::Min($fs.Length, 262144); $null = $fs.Seek(-$n, 'End')
        $buf = New-Object byte[] $n; $null = $fs.Read($buf, 0, $n)
      } finally { $fs.Close() }
      $m = [regex]::Matches([Text.Encoding]::UTF8.GetString($buf), 'MediaEngineStore[\s\S]{0,2000}?"mute":(true|false),"deaf":(true|false)')
      if ($m.Count) { $x = $m[$m.Count - 1]; $script:stored = @{ mute = $x.Groups[1].Value -eq 'true'; deaf = $x.Groups[2].Value -eq 'true' } }
    } catch {}
  }
  return $script:stored
}
# Discord schreibt die Datei erst einige Sekunden spaeter. Nach einem Druck auf dem Tablet gilt deshalb
# sofort der erwartete Zustand, bis die Datei ihn bestaetigt (hoechstens 15 s).
$script:pred = @{}
function DiscordKey($k, [byte]$vk) {
  $cur = DiscordStored
  $mute = [bool]($cur -and $cur.mute); $deaf = [bool]($cur -and $cur.deaf)
  if ($script:pred.ContainsKey('mute')) { $mute = $script:pred.mute.v }
  if ($script:pred.ContainsKey('deaf')) { $deaf = $script:pred.deaf.v }
  [DeckAudio]::Key($vk)
  $bis = (Get-Date).AddSeconds(15)
  if ($k -eq 'mute') {
    $script:pred.mute = @{ v = -not $mute; bis = $bis }
    if ($mute) { $script:pred.deaf = @{ v = $false; bis = $bis } }   # Entmuten hebt auch Full Mute auf
  } else {
    $script:pred.deaf = @{ v = -not $deaf; bis = $bis }
    if (-not $deaf) {
      $script:muteVorFull = $mute                                    # Discord stellt diesen Zustand beim Aufheben wieder her
      $script:pred.mute = @{ v = $true; bis = $bis }                 # Full Mute schaltet auch stumm
    } else {
      $script:pred.mute = @{ v = [bool]$script:muteVorFull; bis = $bis }
    }
  }
}
function DiscordState($k) {
  $st = DiscordStored
  if ($script:pred.ContainsKey($k)) {
    $p = $script:pred[$k]
    if ((Get-Date) -gt $p.bis -or ($st -and [bool]$st[$k] -eq $p.v)) { $script:pred.Remove($k) } else { return $p.v }
  }
  if ($st) { return [bool]$st[$k] }
  $b = DiscordButton $k; if (-not $b) { return $null }
  return [bool]($b.GetCurrentPattern($TOGGLE).Current.ToggleState -eq [System.Windows.Automation.ToggleState]::On)
}
function DiscordToggle($k) {
  $b = DiscordButton $k
  if (-not $b) { throw 'Discord-Knopf nicht gefunden (Discord-Fenster offen?)' }
  $before = DiscordState $k
  $b.GetCurrentPattern($TOGGLE).Toggle()
  # warten, bis Discord umgeschaltet hat, damit die Anzeige stimmt und der naechste Druck frisch sucht
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt 800) {
    if ((DiscordState $k) -ne $before) { return }
    Start-Sleep -Milliseconds 25
  }
  throw 'Discord hat nicht umgeschaltet'
}
try { $null = DiscordWindow } catch {}

function State {
  $s = @{ vol = -1; muted = $false; mic = $null; cam = $null; dmute = $null; ddeaf = $null }
  try { $s.vol = [int][math]::Round([DeckAudio]::GetVol() * 100); $s.muted = [DeckAudio]::GetMute(0) } catch {}
  try { $s.mic = [DeckAudio]::GetMute(1) } catch {}
  try { $s.cam = CamState } catch {}
  try { $s.dmute = DiscordState 'mute' } catch {}
  try { $s.ddeaf = DiscordState 'deaf' } catch {}
  return $s
}

[Console]::Out.WriteLine('{"ready":true}')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $err = $null; $extra = $null
  try {
    $p = $line.Trim().Split(' ')
    switch ($p[0]) {
      'state' { }
      'vol'   { [DeckAudio]::SetVol([DeckAudio]::GetVol() + [float]$p[1] / 100) }
      'mute'  { [DeckAudio]::SetMute(0, -not [DeckAudio]::GetMute(0)) }
      'mic'   { [DeckAudio]::SetMute(1, -not [DeckAudio]::GetMute(1)) }
      'key'   { [DeckAudio]::Key([byte][int]$p[1]) }
      'shot'  { [DeckAudio]::WinPrint() }
      'cam'   { CamToggle }
      'dmute' { DiscordToggle 'mute' }
      'ddeaf' { DiscordToggle 'deaf' }
      'dkey'  { DiscordKey $p[1] ([byte][int]$p[2]) }
      'front' {
        $w = Get-Process $p[1] -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
        if (-not $w) { throw 'kein Fenster' }
        $null = [DeckAudio]::Front($w.MainWindowHandle)
      }
      'place' {
        $w = Get-Process $p[1] -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
        if (-not $w) { throw 'kein Fenster' }
        $extra = @{ placed = [DeckAudio]::Place($w.MainWindowHandle, [int]$p[2], [int]$p[3], [int]$p[4], [int]$p[5], [int]$p[6]) }
      }
      'where' {
        $w = Get-Process $p[1] -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
        if (-not $w) { throw 'kein Fenster' }
        $r = [DeckAudio]::Where($w.MainWindowHandle)
        $extra = @{ rect = @{ x = $r[0]; y = $r[1]; w = $r[2]; h = $r[3]; max = $r[4] } }
      }
      'combo' { [DeckAudio]::Combo([byte[]]($p[1..($p.Length - 1)] | ForEach-Object { [int]$_ })) }
      default { $err = "unknown command: $($p[0])" }
    }
  } catch { $err = $_.Exception.Message }
  $s = State
  if ($err) { $s.error = $err }
  if ($extra) { foreach ($k in $extra.Keys) { $s[$k] = $extra[$k] } }
  [Console]::Out.WriteLine(($s | ConvertTo-Json -Compress))
}
