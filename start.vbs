' Startet den Deck-Server unsichtbar (Autostart über eine Verknüpfung im Autostart-Ordner).
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "C:\Projekte\deck"
sh.Run """C:\Program Files\nodejs\node.exe"" server.js", 0, False
