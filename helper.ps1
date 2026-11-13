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
      'combo' { [DeckAudio]::Combo([byte[]]($p[1..($p.Length - 1)] | ForEach-Object { [int]$_ })) }
      default { $err = "unknown command: $($p[0])" }
    }
  } catch { $err = $_.Exception.Message }
  $s = State
  if ($err) { $s.error = $err }
  [Console]::Out.WriteLine(($s | ConvertTo-Json -Compress))
}
