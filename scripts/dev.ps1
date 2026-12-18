param(
  [switch]$Restart
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$envFile = Join-Path $root '.env.local'
$logDir = Join-Path $env:TEMP 'forgelane-dev-logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

if (-not (Test-Path -LiteralPath $envFile)) {
  New-Item -ItemType File -Path $envFile | Out-Null
}

# Load a small dotenv subset into this process only. Secrets never enter the Vite process.
foreach ($line in Get-Content -LiteralPath $envFile) {
  if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$' -and $line -notmatch '^\s*#') {
    $name = $Matches[1]
    $value = $Matches[2]
    if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    [Environment]::SetEnvironmentVariable($name, $value, 'Process')
  }
}

# Create the shared secret once and persist it locally. It is reused on every subsequent run.
$hostToken = [Environment]::GetEnvironmentVariable('FORGELANE_HOST_TOKEN', 'Process')
if ([string]::IsNullOrWhiteSpace($hostToken)) {
  $bytes = New-Object byte[] 48
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $hostToken = [Convert]::ToBase64String($bytes)
  Add-Content -LiteralPath $envFile -Value "FORGELANE_HOST_TOKEN=$hostToken" -Encoding UTF8
  [Environment]::SetEnvironmentVariable('FORGELANE_HOST_TOKEN', $hostToken, 'Process')
}
if ($hostToken.Length -lt 32) { throw 'FORGELANE_HOST_TOKEN in .env.local must contain at least 32 characters.' }

$required = @('DATABASE_URL')
foreach ($name in $required) {
  if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name, 'Process'))) {
    throw "$name is missing from .env.local. Add the local PostgreSQL connection string and run this script again."
  }
}

# Windows logon starts WSL/Docker asynchronously. Wait for PostgreSQL itself,
# not merely the Docker process, before allowing the Server to boot.
try {
  $databaseUri = [uri]([Environment]::GetEnvironmentVariable('DATABASE_URL', 'Process'))
  $databaseHost = $databaseUri.Host
  $databasePort = if ($databaseUri.IsDefaultPort) { 5432 } else { $databaseUri.Port }
} catch {
  throw 'DATABASE_URL is not a valid PostgreSQL connection URL.'
}
if ([string]::IsNullOrWhiteSpace($databaseHost) -or $databasePort -lt 1) {
  throw 'DATABASE_URL must include a valid PostgreSQL host and port.'
}
Write-Host "Waiting for PostgreSQL at ${databaseHost}:$databasePort..."
$databaseReady = $false
for ($attempt = 0; $attempt -lt 90; $attempt++) {
  $tcp = $null
  try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $connect = $tcp.BeginConnect($databaseHost, $databasePort, $null, $null)
    if ($connect.AsyncWaitHandle.WaitOne(1000) -and $tcp.Connected) {
      $tcp.EndConnect($connect)
      $databaseReady = $true
      break
    }
  } catch {
    # Docker/WSL may still be starting after Windows logon.
  } finally {
    if ($tcp) { $tcp.Dispose() }
  }
  Start-Sleep -Seconds 1
}
if (-not $databaseReady) {
  throw "PostgreSQL did not become reachable at ${databaseHost}:$databasePort within 90 seconds. Check WSL, Docker Engine, and the forgelane-postgres-dev container, then rerun bun run dev:stack."
}
Write-Host 'PostgreSQL is reachable.'

$defaults = @{
  FORGELANE_HOST_URL = 'http://127.0.0.1:4321'
  FORGELANE_SERVER_URL = 'http://127.0.0.1:3001'
  FORGELANE_SERVER_BIND = '127.0.0.1'
  FORGELANE_HOST_BIND = '127.0.0.1'
  FORGELANE_WORKSPACES = (ConvertTo-Json -Compress @{ 'workspace-main' = $root.Replace('\', '/') })
  OPENCODE_BIN = 'opencode'
}
foreach ($entry in $defaults.GetEnumerator()) {
  if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($entry.Key, 'Process'))) {
    [Environment]::SetEnvironmentVariable($entry.Key, [string]$entry.Value, 'Process')
  }
}

function Get-ListenerPid([int]$port) {
  $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($listener) { return [int]$listener.OwningProcess }
  return $null
}

function Stop-ForgeLaneListener([int]$port) {
  # Stop the Bun package runner (and its watcher/Node descendants), not only
  # the leaf listener which the package runner would otherwise respawn.
  # Server and Host are restarted together; Web has its own Vite process.
  $runnerPattern = if ($port -eq 5173) {
    'bun(\.exe)?"?\s+run\s+--filter\s+@forgelane/web\s+dev'
  } else {
    'bun(\.exe)?"?\s+run\s+--filter\s+@forgelane/(server|host)\s+dev'
  }
  $runners = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match $runnerPattern }
  foreach ($runner in $runners) {
    & taskkill.exe /PID $runner.ProcessId /T /F | Out-Null
    Write-Host "Stopped ForgeLane $port runner (PID $($runner.ProcessId))."
  }
  if (-not $runners) {
    $pidOnPort = Get-ListenerPid $port
    if ($pidOnPort) {
      throw "Port $port is occupied by PID $pidOnPort, which is not a recognized ForgeLane Server/Host runner. It was not stopped."
    }
  }
}

if ($Restart) {
  Stop-ForgeLaneListener 3001
  Stop-ForgeLaneListener 4321
  Stop-ForgeLaneListener 5173
}

$bun = Join-Path $env:APPDATA 'npm\node_modules\bun\bin\bun.exe'
if (-not (Test-Path -LiteralPath $bun)) {
  $bunCommand = Get-Command bun.exe -ErrorAction SilentlyContinue
  if ($bunCommand) { $bun = $bunCommand.Source }
}
if (-not (Test-Path -LiteralPath $bun)) { throw 'bun.exe was not found. Install Bun or add it to PATH.' }

# Keep the local schema in sync before starting application processes. Migrations
# are forward-only and must fail loudly rather than starting against an old schema.
Write-Host 'Applying pending database migrations...'
& $bun run --filter @forgelane/database db:migrate
if ($LASTEXITCODE -ne 0) {
  throw 'Database migrations failed. ForgeLane services were not started; inspect the migration error above.'
}

foreach ($port in @(3001, 4321)) {
  $existingPid = Get-ListenerPid $port
  if ($existingPid) { throw "Port $port is already occupied by PID $existingPid. Re-run with -Restart to restart ForgeLane Server and Host." }
}

function Start-ForgeLaneService([string]$name, [string[]]$arguments, [int]$port = 0) {
  $stdout = Join-Path $logDir "$name.out.log"
  $stderr = Join-Path $logDir "$name.err.log"
  $previousPort = $env:PORT
  if ($port -gt 0) { $env:PORT = [string]$port }
  $process = Start-Process -FilePath $bun -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
  if ($null -eq $previousPort) { Remove-Item Env:PORT -ErrorAction SilentlyContinue } else { $env:PORT = $previousPort }
  Write-Host "$name started (PID $($process.Id)); logs: $logDir"
}

Start-ForgeLaneService 'server' @('run', '--filter', '@forgelane/server', 'dev') 3001
Start-ForgeLaneService 'host' @('run', '--filter', '@forgelane/host', 'dev') 4321

function Wait-Health([string]$name, [string]$url) {
  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    try {
      $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
      if ($response.StatusCode -eq 200) { Write-Host "$name healthy: $url"; return }
    } catch { Start-Sleep -Milliseconds 750 }
  }
  $stderr = Join-Path $logDir "$name.err.log"
  if (Test-Path $stderr) { Get-Content $stderr -Tail 30 | Write-Host }
  throw "$name did not become healthy at $url. Inspect logs in $logDir."
}

Wait-Health 'Server' 'http://127.0.0.1:3001/health'
Wait-Health 'Host' 'http://127.0.0.1:4321/health'

function Wait-RegisteredWorkspaces {
  $configured = [System.Text.Json.JsonDocument]::Parse($env:FORGELANE_WORKSPACES)
  try {
    $expectedIds = @($configured.RootElement.EnumerateObject() | ForEach-Object { $_.Name })
  } finally {
    $configured.Dispose()
  }
  if ($expectedIds.Count -eq 0) { throw 'FORGELANE_WORKSPACES must register at least one workspace.' }

  $missing = $expectedIds
  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    try {
      $registered = @(Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/workspaces' -TimeoutSec 3)
      $registeredIds = @($registered | ForEach-Object { $_.workspaceId })
      $missing = @($expectedIds | Where-Object { $_ -notin $registeredIds })
      if ($missing.Count -eq 0) {
        Write-Host "Agent Host workspace registration verified: $($registeredIds -join ', ')"
        return
      }
    } catch {
      # The Server may be healthy before its Host dependency is reachable.
    }
    Start-Sleep -Milliseconds 750
  }
  throw "Agent Host did not register all configured workspaces through the Server API: $($missing -join ', '). Inspect Server and Host logs in $logDir."
}

Wait-RegisteredWorkspaces

$webPid = Get-ListenerPid 5173
if (-not $webPid) {
  Start-ForgeLaneService 'web' @('run', '--filter', '@forgelane/web', 'dev')
  Wait-Health 'Web' 'http://127.0.0.1:5173'
} else {
  Write-Host "Reusing existing Web dev server on port 5173 (PID $webPid)."
}

Write-Host ''
Write-Host 'ForgeLane development stack is ready:'
Write-Host '  Web:    http://localhost:5173'
Write-Host '  Server: http://127.0.0.1:3001'
Write-Host '  Host:   http://127.0.0.1:4321'
Write-Host 'The Server and Host inherited the same persisted FORGELANE_HOST_TOKEN.'
