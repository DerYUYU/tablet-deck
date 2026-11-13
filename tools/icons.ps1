# Erzeugt public/icon-192.png und public/icon-512.png (Graphit, Raster 5 x 2). ASCII only.
Add-Type -AssemblyName System.Drawing
function RoundRect($g, $brush, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = 2 * $r
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure(); $g.FillPath($brush, $p)
}
foreach ($size in 192, 512) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::FromArgb(14, 15, 18))
  $s = $size / 512.0
  $key = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(40, 43, 51))
  $acc = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(61, 214, 198))
  $cols = 5; $rows = 2; $pad = 96 * $s; $gap = 18 * $s
  $w = ($size - 2 * $pad - ($cols - 1) * $gap) / $cols
  $h = $w
  $top = ($size - ($rows * $h + ($rows - 1) * $gap)) / 2
  for ($r = 0; $r -lt $rows; $r++) { for ($c = 0; $c -lt $cols; $c++) {
    $b = if ($r -eq 0 -and $c -eq 0) { $acc } else { $key }
    RoundRect $g $b ($pad + $c * ($w + $gap)) ($top + $r * ($h + $gap)) $w $h (12 * $s)
  } }
  $out = Join-Path $PSScriptRoot "..\public\icon-$size.png"
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
'ok'
