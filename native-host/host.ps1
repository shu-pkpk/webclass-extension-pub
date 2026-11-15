# Chrome native messaging host for the "WebClass" extension.
# Replies immediately, then runs `sync-webclass --sort` once inside WSL
# (via the systemd user service: serialized if called repeatedly, logs go to journald).
$stdin = [Console]::OpenStandardInput()
$lenBytes = New-Object byte[] 4
[void]$stdin.Read($lenBytes, 0, 4)
$len = [BitConverter]::ToInt32($lenBytes, 0)
if ($len -gt 0 -and $len -lt 65536) { $buf = New-Object byte[] $len; [void]$stdin.Read($buf, 0, $len) }

# Log each call so it can be verified without looking at browser data
Add-Content -Path (Join-Path $PSScriptRoot "host.log") -Value ("{0} called" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"))

Start-Process -FilePath "wsl.exe" -WindowStyle Hidden -ArgumentList @(
  "-d", "Ubuntu", "-u", "shu_pk", "--", "env", "XDG_RUNTIME_DIR=/run/user/1000",
  "systemctl", "--user", "start", "--no-block", "webclass-sort.service"
)

$out = [Text.Encoding]::UTF8.GetBytes('{"ok":true}')
$stdout = [Console]::OpenStandardOutput()
$stdout.Write([BitConverter]::GetBytes($out.Length), 0, 4)
$stdout.Write($out, 0, $out.Length)
$stdout.Flush()
