# Deck stats: one JSON line per second with internet traffic and ping.
# rx/tx in Mbit/s of the real LAN adapter (not Tailscale, ZeroTier, Hyper-V), ping to 1.1.1.1 in ms (null = lost).
# ASCII only: Windows PowerShell 5.1 reads BOM-less files as ANSI.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Continue'
$VIRTUAL = 'Tailscale|ZeroTier|Hyper-V|Virtual|VPN|Loopback|TAP-'
function PickAdapter {
  [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
    $_.OperationalStatus -eq 'Up' -and $_.Description -notmatch $VIRTUAL -and
    ($_.GetIPProperties().GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' })
  } | Select-Object -First 1
}
$pinger = New-Object System.Net.NetworkInformation.Ping
$nic = PickAdapter; $picked = [Diagnostics.Stopwatch]::StartNew()
$last = $null; $clock = [Diagnostics.Stopwatch]::StartNew()
while ($true) {
  $t0 = $clock.ElapsedMilliseconds
  if ($picked.ElapsedMilliseconds -gt 30000) { $nic = PickAdapter; $picked.Restart(); $last = $null }
  $rx = $null; $tx = $null
  if ($nic) {
    try {
      $s = $nic.GetIPStatistics(); $now = $clock.ElapsedMilliseconds
      if ($last) {
        $dt = ($now - $last.t) / 1000.0
        if ($dt -gt 0) { $rx = [math]::Round(($s.BytesReceived - $last.rx) * 8 / 1e6 / $dt, 2); $tx = [math]::Round(($s.BytesSent - $last.tx) * 8 / 1e6 / $dt, 2) }
      }
      $last = @{ t = $now; rx = $s.BytesReceived; tx = $s.BytesSent }
    } catch { $nic = $null }
  }
  $ping = $null
  try { $r = $pinger.Send('1.1.1.1', 900); if ($r.Status -eq 'Success') { $ping = [int]$r.RoundtripTime } } catch {}
  # Server weg (Neustart, beendet): selbst beenden statt verwaist weiterzulaufen
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  try { [Console]::Out.WriteLine((@{ rx = $rx; tx = $tx; ping = $ping } | ConvertTo-Json -Compress)) } catch { exit }
  $wait = 1000 - ($clock.ElapsedMilliseconds - $t0)
  if ($wait -gt 0) { Start-Sleep -Milliseconds $wait }
}
