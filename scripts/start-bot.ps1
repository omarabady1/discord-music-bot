$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $root 'logs'
$pidFile = Join-Path $logs 'bot.pid'
$outLog = Join-Path $logs 'bot.log'
$errLog = Join-Path $logs 'bot.err.log'
$envFile = Join-Path $root '.env'
$shell = New-Object -ComObject WScript.Shell

function Show-BotMessage([string]$text, [int]$seconds, [int]$icon) {
    $null = $shell.Popup($text, $seconds, 'Discord Music Bot', $icon)
}

function Get-WebRemoteUrl {
    $port = 3000
    $hostAddr = '127.0.0.1'

    if (Test-Path $envFile) {
        foreach ($rawLine in (Get-Content $envFile -ErrorAction SilentlyContinue)) {
            $line = $rawLine.Trim()
            if (-not $line -or $line.StartsWith('#')) { continue }

            if ($line -match '^WEB_PORT\s*=\s*(.*)$') {
                $val = $Matches[1].Trim().Trim('"').Trim("'")
                $parsed = 0
                if ([int]::TryParse($val, [ref]$parsed)) {
                    $port = $parsed
                }
            } elseif ($line -match '^WEB_HOST\s*=\s*(.*)$') {
                $val = $Matches[1].Trim().Trim('"').Trim("'")
                if ($val) { $hostAddr = $val }
            }
        }
    }

    if ($port -le 0) { return $null }
    if ($hostAddr -eq '0.0.0.0' -or $hostAddr -eq '::') { $hostAddr = '127.0.0.1' }
    return "http://${hostAddr}:${port}"
}

function Open-WebRemote([string]$url) {
    if (-not $url) { return }
    Start-Process $url
}

function Get-BotProcess {
    if (Test-Path $pidFile) {
        $raw = Get-Content $pidFile -Raw -ErrorAction SilentlyContinue
        $botPid = 0
        if ($raw -and [int]::TryParse($raw.Trim(), [ref]$botPid)) {
            $process = Get-CimInstance Win32_Process -Filter "ProcessId = $botPid" -ErrorAction SilentlyContinue
            if ($null -ne $process -and $process.Name -eq 'node.exe' -and $process.CommandLine -and $process.CommandLine -match 'src[\\/]index\.js') {
                return $process
            }
        }
    }

    $candidates = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue
    foreach ($proc in $candidates) {
        if ($proc.CommandLine -and $proc.CommandLine -match 'src[\\/]index\.js') {
            return $proc
        }
    }

    return $null
}

try {
    $webUrl = Get-WebRemoteUrl

    if ($null -ne (Get-BotProcess)) {
        if ($webUrl) {
            Open-WebRemote $webUrl
        } else {
            Show-BotMessage 'The bot is already running.' 4 64
        }
        exit 0
    }

    New-Item -ItemType Directory -Path $logs -Force | Out-Null
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    Set-Location $root

    $node = (Get-Command node -ErrorAction SilentlyContinue).Source
    if (-not $node) {
        Show-BotMessage 'Node.js was not found. Install Node.js 20 or newer.' 8 16
        exit 1
    }

    $startArgs = @{
        FilePath               = $node
        ArgumentList           = 'src/index.js'
        WorkingDirectory       = $root
        WindowStyle            = 'Hidden'
        RedirectStandardOutput = $outLog
        RedirectStandardError  = $errLog
        PassThru               = $true
    }
    $bot = Start-Process @startArgs
    Set-Content -Path $pidFile -Value $bot.Id

    $deadline = (Get-Date).AddSeconds(20)
    $online = $false
    $webReady = $false

    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 350
        $bot.Refresh()

        if ($bot.HasExited) { break }

        if (Test-Path $outLog) {
            if (-not $webReady) {
                $webReady = Select-String -Path $outLog -Pattern 'Web remote listening at' -Quiet -ErrorAction SilentlyContinue
            }
            $online = Select-String -Path $outLog -Pattern 'Logged in as' -Quiet -ErrorAction SilentlyContinue
            if ($online -and ($webReady -or -not $webUrl)) {
                break
            }
        }
    }

    if ($bot.HasExited) {
        Remove-Item $pidFile -Force -ErrorAction SilentlyContinue

        $details = ''
        if (Test-Path $errLog) {
            $details = (Get-Content $errLog -Tail 5 -Encoding UTF8 -ErrorAction SilentlyContinue) -join "`n"
        }
        if (-not $details -and (Test-Path $outLog)) {
            $details = (Get-Content $outLog -Tail 5 -Encoding UTF8 -ErrorAction SilentlyContinue) -join "`n"
        }

        Show-BotMessage ("The bot stopped right after starting.`n`n" + $details) 15 16
        exit 1
    }

    if ($webUrl) {
        Open-WebRemote $webUrl
    } elseif ($online) {
        Show-BotMessage 'Discord Music Bot is online.' 3 64
    } else {
        Show-BotMessage 'The bot is starting. Check logs\bot.log if it does not appear in Discord.' 5 64
    }
} catch {
    Show-BotMessage ("Could not start the bot.`n`n" + $_.Exception.Message) 12 16
    exit 1
}
