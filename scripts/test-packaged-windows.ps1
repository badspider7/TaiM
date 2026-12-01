param([Parameter(Mandatory)][string]$Executable)
$ErrorActionPreference = 'Stop'
$addon = Join-Path (Split-Path $Executable) 'resources/app.asar.unpacked/node_modules/get-windows/lib/binding/napi-9-win32-unknown-x64/node-get-windows.node'
if (!(Test-Path -LiteralPath $addon -PathType Leaf)) { throw "Missing Windows activity module: $addon" }
$profileDir = Join-Path ([IO.Path]::GetTempPath()) ('taim-packaged-' + [guid]::NewGuid())
[IO.Directory]::CreateDirectory($profileDir) | Out-Null
$previousDataDir = $env:TAIM_DATA_DIR
try {
  $env:TAIM_DATA_DIR = $profileDir
  $appProcess = Start-Process -FilePath $Executable -ArgumentList "--user-data-dir=`"$profileDir`" --hidden" -WindowStyle Hidden -PassThru
  $deadline = [DateTime]::UtcNow.AddSeconds(30)
  do {
    if ($appProcess.HasExited) { throw "Packaged TaiM exited with code $($appProcess.ExitCode)" }
    if ((Test-Path (Join-Path $profileDir 'test.sqlite3-wal')) -and
        (Get-CimInstance Win32_Process -Filter "ParentProcessId = $($appProcess.Id)" | Where-Object CommandLine -Match '--type=renderer')) {
      Write-Output 'Packaged TaiM initialized SQLite and started its renderer.'
      return
    }
    Start-Sleep -Milliseconds 400
  } while ([DateTime]::UtcNow -lt $deadline)
  throw 'Packaged TaiM failed to initialize SQLite and its renderer.'
} finally {
  if ($appProcess -and !$appProcess.HasExited) { $appProcess.Kill(); $appProcess.WaitForExit() }
  $env:TAIM_DATA_DIR = $previousDataDir
}
