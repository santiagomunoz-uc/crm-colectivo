# Instala o quita la tarea programada que enciende el worker al iniciar sesión en Windows.
#   npm run inicio:instalar   → crea la tarea y la arranca ya
#   npm run inicio:quitar     → la detiene y la borra
#   npm run inicio:estado     → muestra si está corriendo
param([ValidateSet('instalar', 'quitar', 'estado')][string]$Accion = 'estado')

$ErrorActionPreference = 'Stop'
$name = 'CRM Colectivo - Worker IA'
$root = Split-Path -Parent $PSScriptRoot
$loop = Join-Path $PSScriptRoot 'worker-en-segundo-plano.ps1'

# Al detener la tarea, el node que lanzó puede quedar vivo: se cierra el de este worker.
function Stop-WorkerNode {
  $script = Join-Path $root 'dist\index.js'
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($script) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

switch ($Accion) {
  'instalar' {
    if (-not (Test-Path (Join-Path $root 'dist\index.js'))) { throw 'Falta compilar: corre "npm run build" primero.' }
    $node = (Get-Command node -ErrorAction Stop).Source
    $argLine = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$loop`" -Node `"$node`""
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argLine -WorkingDirectory $root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Description 'Motor de IA del CRM del Colectivo (apps/worker)' -Force | Out-Null
    Start-ScheduledTask -TaskName $name
    Write-Host "Listo: '$name' arranca al iniciar sesión y ya está corriendo. Registro: $root\logs\worker.log"
  }
  'quitar' {
    if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
      Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
      Unregister-ScheduledTask -TaskName $name -Confirm:$false
      Stop-WorkerNode
      Write-Host "Se quitó '$name'. El worker ya no arranca solo."
    } else { Write-Host "No hay ninguna tarea '$name'." }
  }
  'estado' {
    $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if (-not $t) { Write-Host "No está instalada. Usa: npm run inicio:instalar"; break }
    Write-Host "Tarea '$name': $($t.State)"
    $log = Join-Path $root 'logs\worker.log'
    if (Test-Path $log) { Get-Content $log -Tail 5 }
  }
}
