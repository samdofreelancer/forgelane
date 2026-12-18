$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path.TrimEnd('\')
$services = @(
  @{ Name = 'Server'; Port = 3001; Runner = 'bun(\.exe)?"?\s+run\s+--filter\s+@forgelane/server\s+dev' },
  @{ Name = 'Host'; Port = 4321; Runner = 'bun(\.exe)?"?\s+run\s+--filter\s+@forgelane/host\s+dev' },
  @{ Name = 'Web'; Port = 5173; Runner = 'bun(\.exe)?"?\s+run\s+--filter\s+@forgelane/web\s+dev' }
)

$processes = Get-CimInstance Win32_Process
$failed = $false

foreach ($service in $services) {
  $listeners = @(Get-NetTCPConnection -LocalPort $service.Port -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique)

  if ($listeners.Count -eq 0) {
    Write-Host "$($service.Name) is already stopped (port $($service.Port) is free)."
    continue
  }

  foreach ($listenerPid in $listeners) {
    $current = $processes | Where-Object { $_.ProcessId -eq $listenerPid } | Select-Object -First 1
    $workspaceProcessFound = $false
    $runner = $null

    # Walk from the port listener to its ancestors. Only stop a Bun runner when
    # both its service command and a descendant's workspace path match this checkout.
    for ($depth = 0; $current -and $depth -lt 12; $depth++) {
      if ($current.CommandLine -and $current.CommandLine.IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
        $workspaceProcessFound = $true
      }
      if ($current.Name -match '^bun(\.exe)?$' -and $current.CommandLine -match $service.Runner) {
        $runner = $current
        break
      }
      $parentPid = $current.ParentProcessId
      $current = $processes | Where-Object { $_.ProcessId -eq $parentPid } | Select-Object -First 1
    }

    if (-not $runner -or -not $workspaceProcessFound) {
      Write-Warning "Port $($service.Port) is occupied by PID $listenerPid, but it could not be safely identified as this checkout's ForgeLane $($service.Name). Leaving it untouched."
      $failed = $true
      continue
    }

    & taskkill.exe /PID $runner.ProcessId /T /F | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Write-Warning "Could not stop ForgeLane $($service.Name) runner PID $($runner.ProcessId)."
      $failed = $true
    } else {
      Write-Host "Stopped ForgeLane $($service.Name) (runner PID $($runner.ProcessId), port $($service.Port))."
    }
  }
}

if ($failed) {
  throw 'One or more listeners were not stopped. Review the warnings above; unrelated processes were left untouched.'
}

Write-Host 'ForgeLane development stack stopped.'
