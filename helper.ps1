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
}
'@

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$UIA = [System.Windows.Automation.AutomationElement]
function DiscordWindows {
  $ids = @((Get-Process Discord -ErrorAction SilentlyContinue).Id)
  if (-not $ids) { return @() }
  $UIA::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition) |
    Where-Object { $ids -contains $_.Current.ProcessId }
}
# Discord (Chromium) gibt seine Bedienelemente erst nach der ersten Abfrage frei, deshalb einmal vorab anfragen.
function WarmUp { foreach ($w in DiscordWindows) { $null = $w.FindFirst([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition) } }
# Bestaetigt das Fenster "Bereit fuer den Videochat?" per Klick auf "Kamera anschalten", ohne Fokus oder Tastendruck.
# Achtung: Der Kameraknopf im Sprachfeld heisst ebenfalls "Kamera anschalten". Deshalb nur innerhalb des
# Vorschau-Fensters suchen: Ausgangspunkt ist dessen Kontrollkaestchen "Immer Videovorschau anzeigen",
# von dort aufwaerts bis zum ersten Vorfahren, der den Knopf enthaelt.
function CamConfirm([int]$ms) {
  $T = [System.Windows.Automation.TreeScope]::Descendants
  $btnType = New-Object System.Windows.Automation.PropertyCondition($UIA::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
  $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt $ms) {
    foreach ($w in DiscordWindows) {
      $all = $w.FindAll($T, [System.Windows.Automation.Condition]::TrueCondition)
      $anchor = $null
      foreach ($e in $all) { if ($e.Current.Name -match 'Videovorschau|Always preview video') { $anchor = $e; break } }
      if (-not $anchor) { continue }
      $node = $anchor
      # hoechstens 4 Ebenen hoch: Knopf und Kaestchen stehen im Fenster direkt beieinander,
      # weiter oben laege irgendwann die ganze App samt Sprachfeld-Knopf
      for ($i = 0; $i -lt 4 -and $node; $i++) {
        $node = $walker.GetParent($node)
        if (-not $node) { break }
        foreach ($n in 'Kamera anschalten', 'Turn On Camera') {
          $c = New-Object System.Windows.Automation.AndCondition($btnType, (New-Object System.Windows.Automation.PropertyCondition($UIA::NameProperty, $n)))
          $b = $node.FindFirst($T, $c)
          if ($b) { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); return $true }
        }
      }
    }
    Start-Sleep -Milliseconds 150
  }
  return $false
}
try { WarmUp } catch {}

function State {
  $s = @{ vol = -1; muted = $false; mic = $null }
  try { $s.vol = [int][math]::Round([DeckAudio]::GetVol() * 100); $s.muted = [DeckAudio]::GetMute(0) } catch {}
  try { $s.mic = [DeckAudio]::GetMute(1) } catch {}
  return $s
}

[Console]::Out.WriteLine('{"ready":true}')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $err = $null
  try {
    $p = $line.Trim().Split(' ')
    switch ($p[0]) {
      'state' { }
      'vol'   { [DeckAudio]::SetVol([DeckAudio]::GetVol() + [float]$p[1] / 100) }
      'mute'  { [DeckAudio]::SetMute(0, -not [DeckAudio]::GetMute(0)) }
      'mic'   { [DeckAudio]::SetMute(1, -not [DeckAudio]::GetMute(1)) }
      'key'   { [DeckAudio]::Key([byte][int]$p[1]) }
      'shot'  { [DeckAudio]::WinPrint() }
      'camconfirm' { WarmUp; $null = CamConfirm 3000 }
      'combo' { [DeckAudio]::Combo([byte[]]($p[1..($p.Length - 1)] | ForEach-Object { [int]$_ })) }
      default { $err = "unknown command: $($p[0])" }
    }
  } catch { $err = $_.Exception.Message }
  $s = State
  if ($err) { $s.error = $err }
  [Console]::Out.WriteLine(($s | ConvertTo-Json -Compress))
}
