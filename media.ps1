# Deck media: one JSON line per second with what Spotify is playing (title, artist, position, cover key).
# The cover is written to cover.png next to this script only when the song changes.
# Reads the Windows media session (the same one the volume flyout shows), no Spotify account needed.
# ASCII only: Windows PowerShell 5.1 reads BOM-less files as ANSI.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # Umlaute in Titeln heil an Node
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $null = $task.Wait(3000); $task.Result }
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$MGR_T = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$PROPS_T = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
# PowerShell cannot call methods on the raw WinRT stream object, reflection can
$toStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [Type[]]@([Windows.Storage.Streams.IInputStream]))
$COVER = Join-Path $PSScriptRoot 'cover.png'
$mgr = Await ($MGR_T::RequestAsync()) $MGR_T
$lastKey = ''

function SaveCover($thumb) {
  try {
    $st = Await ($thumb.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $ms = New-Object IO.MemoryStream; $toStream.Invoke($null, @($st)).CopyTo($ms)
    $tmp = "$COVER.tmp"; [IO.File]::WriteAllBytes($tmp, $ms.ToArray()); Move-Item -Force $tmp $COVER
    return $true
  } catch { return $false }
}

while ($true) {
  $out = @{ on = $false }
  try {
    $s = $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -match 'Spotify' } | Select-Object -First 1
    if ($s) {
      $p = Await ($s.TryGetMediaPropertiesAsync()) $PROPS_T
      if ($p -and $p.Title) {
        $tl = $s.GetTimelineProperties()
        $playing = [string]$s.GetPlaybackInfo().PlaybackStatus -eq 'Playing'
        $pos = $tl.Position.TotalSeconds
        if ($playing) { $pos += ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds }
        $dur = $tl.EndTime.TotalSeconds
        if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }
        $key = "$($p.Artist)|$($p.Title)"
        if ($key -ne $lastKey) { if (-not $p.Thumbnail -or (SaveCover $p.Thumbnail)) { $lastKey = $key } }
        $out = @{ on = $true; title = $p.Title; artist = $p.Artist; playing = $playing; pos = [math]::Floor($pos); dur = [math]::Floor($dur); cover = [bool]$p.Thumbnail; key = $key }
      }
    }
  } catch {}
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  try { [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress)) } catch { exit }
  Start-Sleep -Milliseconds 1000
}
