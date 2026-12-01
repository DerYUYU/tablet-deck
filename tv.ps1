# Deck TradingView: one JSON line per second. While TradingView is open and not minimized,
# the chart area of its window is written to tv.jpg next to this script (PrintWindow, works
# when the window is behind others or on the other screen, not when minimized).
# Runs only while a tablet is connected; server.js starts and stops it.
# ASCII only: Windows PowerShell 5.1 reads BOM-less files as ANSI.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # window title (symbol, price) intact to Node
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class DeckTv {
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public struct RECT { public int L, T, R, B; }
}
'@
$null = [DeckTv]::SetProcessDPIAware()   # real pixels, otherwise Windows scales the picture down

# Chart area inside the TradingView window (measured 01.12.2026 at 2576 x 1408, watchlist open on the right):
# left drawing toolbar, top bars, right price list and icons, bottom time bar
$CUT_L = 64; $CUT_T = 84; $CUT_R = 258; $CUT_B = 68
$MAX_W = 1920                            # tablet width, no need for more
$OUT = Join-Path $PSScriptRoot 'tv.jpg'
$jpeg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$qual = New-Object Drawing.Imaging.EncoderParameters 1
$qual.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), 80L
$n = 0

function Grab($h) {
  $r = New-Object DeckTv+RECT
  if (-not [DeckTv]::GetWindowRect($h, [ref]$r)) { return $false }
  $w = $r.R - $r.L; $ht = $r.B - $r.T
  if ($w -lt 600 -or $ht -lt 400) { return $false }
  $full = New-Object Drawing.Bitmap $w, $ht
  try {
    $g = [Drawing.Graphics]::FromImage($full); $dc = $g.GetHdc()
    $ok = [DeckTv]::PrintWindow($h, $dc, 2)   # 2 = PW_RENDERFULLCONTENT, needed for Chromium apps
    $g.ReleaseHdc($dc); $g.Dispose()
    if (-not $ok) { return $false }
    $cw = $w - $CUT_L - $CUT_R; $ch = $ht - $CUT_T - $CUT_B
    $scale = [math]::Min(1.0, $MAX_W / $cw)
    $ow = [int]($cw * $scale); $oh = [int]($ch * $scale)
    $pic = New-Object Drawing.Bitmap $ow, $oh
    $g2 = [Drawing.Graphics]::FromImage($pic)
    $g2.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g2.DrawImage($full, (New-Object Drawing.Rectangle 0, 0, $ow, $oh), (New-Object Drawing.Rectangle $CUT_L, $CUT_T, $cw, $ch), [Drawing.GraphicsUnit]::Pixel)
    $g2.Dispose()
    $tmp = "$OUT.tmp"
    $pic.Save($tmp, $jpeg, $qual); $pic.Dispose()
    Move-Item -Force $tmp $OUT
    return $true
  } finally { $full.Dispose() }
}

while ($true) {
  $o = @{ on = $false }
  try {
    $p = Get-Process TradingView -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($p) {
      $title = ($p.MainWindowTitle -split ' / ')[0]   # e.g. "EURUSD <arrow> 1,09228 +0.38%"
      if ([DeckTv]::IsIconic($p.MainWindowHandle)) { $o = @{ on = $true; min = $true; title = $title } }
      elseif (Grab $p.MainWindowHandle) { $n++; $o = @{ on = $true; min = $false; key = $n; title = $title } }
      else { $o = @{ on = $true; min = $false; fail = $true; title = $title } }
    }
  } catch {}
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  try { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)) } catch { exit }
  Start-Sleep -Milliseconds 1000
}
