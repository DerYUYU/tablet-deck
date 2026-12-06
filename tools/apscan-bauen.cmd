@echo off
rem Baut tools\apscan.exe aus tools\apscan.cs mit dem C#-Compiler aus .NET Framework 4 (in Windows enthalten).
set F=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
set W=%WINDIR%\System32\WinMetadata
"%F%\csc.exe" -nologo -out:"%~dp0apscan.exe" -r:"%F%\System.Runtime.dll" -r:"%F%\System.Runtime.InteropServices.WindowsRuntime.dll" -r:"%W%\Windows.Devices.winmd" -r:"%W%\Windows.Foundation.winmd" -r:"%W%\Windows.Storage.winmd" "%~dp0apscan.cs"
