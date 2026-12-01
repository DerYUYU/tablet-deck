# Deck TradingView: one JSON line per second saying whether TradingView is open, minimized,
# and its window title (symbol and price). The live picture itself comes from ffmpeg (server.js).
# Runs only while a tablet is connected; server.js starts and stops it.
# ASCII only: Windows PowerShell 5.1 reads BOM-less files as ANSI.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # window title (symbol, price) intact to Node
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class DeckTv { [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); }
'@

while ($true) {
  $o = @{ on = $false }
  try {
    $p = Get-Process TradingView -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($p) { $o = @{ on = $true; min = [DeckTv]::IsIconic($p.MainWindowHandle); title = ($p.MainWindowTitle -split ' / ')[0] } }
  } catch {}
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  try { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)) } catch { exit }
  Start-Sleep -Milliseconds 1000
}
