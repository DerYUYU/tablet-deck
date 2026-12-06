// AirPods-Akku für das Deck: lauscht auf Apples Bluetooth-Werbung (Proximity Pairing, Firma 0x004C, Typ 0x07)
// und schreibt je Änderung eine JSON-Zeile. Aufbau der 27 Bytes wie in AirPodsDesktop (Source/Core/AppleCP.h).
// Bauen: tools/apscan-bauen.cmd (csc aus .NET Framework 4, keine Abhängigkeiten). Beendet sich mit dem Elternprozess.
using System; using System.Diagnostics; using System.Threading;
using Windows.Devices.Bluetooth.Advertisement;
using Windows.Storage.Streams;
using Windows.Devices.Bluetooth; using Windows.Devices.Enumeration; using Windows.Foundation;
class ApScan {
  static string last = ""; static DateTime lastAt = DateTime.MinValue; static readonly object L = new object();
  static string Wert(int v) { return v >= 0 && v <= 10 ? (v * 10).ToString() : "null"; }
  static bool Verbunden() {
    try {
      var op = DeviceInformation.FindAllAsync(BluetoothDevice.GetDeviceSelectorFromConnectionStatus(BluetoothConnectionStatus.Connected));
      for (int i = 0; i < 50 && op.Status == AsyncStatus.Started; i++) Thread.Sleep(100);
      if (op.Status != AsyncStatus.Completed) return false;
      foreach (var d in op.GetResults()) if (d.Name.IndexOf("AirPods", StringComparison.OrdinalIgnoreCase) >= 0) return true;
    } catch { }
    return false;
  }
  static void Main(string[] args) {
    int parent = args.Length > 0 ? int.Parse(args[0]) : 0;
    var w = new BluetoothLEAdvertisementWatcher(); w.ScanningMode = BluetoothLEScanningMode.Active;
    w.Received += (s, a) => {
      if (a.RawSignalStrengthInDBm < -80) return;   // fremde AirPods im Nachbarraum
      foreach (var m in a.Advertisement.ManufacturerData) {
        if (m.CompanyId != 0x004C || m.Data.Length != 27) continue;
        var b = new byte[27]; DataReader.FromBuffer(m.Data).ReadBytes(b);
        if (b[0] != 0x07 || b[1] != 0x19) continue;
        bool vonLinks = (b[5] & 0x20) != 0;          // Status: von welchem Ohrhörer gesendet
        int cur = b[6] & 0x0F, ano = b[6] >> 4, box = b[7] & 0x0F;
        bool curL = (b[7] & 0x10) != 0, anoL = (b[7] & 0x20) != 0, boxL = (b[7] & 0x40) != 0;
        string j = string.Format("{{\"model\":{0},\"l\":{1},\"r\":{2},\"c\":{3},\"lc\":{4},\"rc\":{5},\"cc\":{6},\"lid\":{7}}}",
          b[3] | (b[4] << 8), Wert(vonLinks ? cur : ano), Wert(vonLinks ? ano : cur), Wert(box),
          (vonLinks ? curL : anoL) ? "true" : "false", (vonLinks ? anoL : curL) ? "true" : "false", boxL ? "true" : "false",
          (b[8] & 0x08) == 0 ? "true" : "false");
        lock (L) {
          if (j == last && (DateTime.Now - lastAt).TotalSeconds < 10) return;
          last = j; lastAt = DateTime.Now; Console.WriteLine(j); Console.Out.Flush();
        }
      }
    };
    w.Stopped += (s, a) => { Console.Error.WriteLine("Scanner gestoppt: " + a.Error); Environment.Exit(2); };
    w.Start();
    string conn = "";
    while (true) {
      // Mit dem PC verbunden? Verbundene Bluetooth-Geräte mit „AirPods“ im Namen (alle 2 s, Zeile nur bei Änderung)
      string jetzt = Verbunden() ? "{\"conn\":true}" : "{\"conn\":false}";
      if (jetzt != conn) { conn = jetzt; lock (L) { Console.WriteLine(jetzt); Console.Out.Flush(); } }
      Thread.Sleep(2000);
      if (parent > 0) { try { if (Process.GetProcessById(parent).HasExited) return; } catch { return; } }
    }
  }
}
