# Corre el worker sin ventana y lo reinicia si se cae. Lo lanza la tarea programada "CRM Colectivo - Worker IA".
# Salida en apps/worker/logs/worker.log (se rota al pasar de 5 MB).
param([string]$Node = 'node')

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null
$log = Join-Path $logs 'worker.log'

function Write-Log([string]$msg) {
  Add-Content -Path $log -Value "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $msg" -Encoding utf8
}

while ($true) {
  if ((Test-Path $log) -and ((Get-Item $log).Length -gt 5MB)) {
    Move-Item -Force $log (Join-Path $logs 'worker.anterior.log')
  }
  Write-Log 'Iniciando el worker'
  # cmd escribe la salida de node tal cual (UTF-8); el redireccionamiento de PowerShell la pasaría a UTF-16.
  cmd.exe /d /c "`"$Node`" `"$(Join-Path $root 'dist\index.js')`" >> `"$log`" 2>&1"
  Write-Log "El worker terminó (código $LASTEXITCODE). Se reinicia en 30 s."
  Start-Sleep -Seconds 30
}
