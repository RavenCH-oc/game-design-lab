$ErrorActionPreference = 'Stop'
$phase5Root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
New-Item -ItemType Directory -Force -Path (Join-Path $PSScriptRoot 'raw') | Out-Null
$phase5Gate = Join-Path $PSScriptRoot ('run-' + [guid]::NewGuid().ToString('N') + '.log')
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'raw\matches.jsonl')) { throw '逐場原始資料已存在，請用獨立工作目錄重跑。' }
$phase5Process = Start-Process -FilePath (Get-Command node).Source -ArgumentList @('research/phase5/batch.mjs', ('"' + $phase5Gate + '"')) -WorkingDirectory $phase5Root -WindowStyle Hidden -PassThru
try {
    $phase5Report = @{ pid = $phase5Process.Id; workers = 0; executionLanes = 1; priority = $null; affinity = $null; errors = @() }
    try {
        $phase5Process.PriorityClass = 'BelowNormal'
        $phase5Report.priority = $phase5Process.PriorityClass.ToString()
    } catch { $phase5Report.errors += $_.Exception.Message }
    try {
        $phase5Mask = $phase5Process.ProcessorAffinity.ToInt64()
        $phase5Processor = $phase5Mask -band (-$phase5Mask)
        $phase5Process.ProcessorAffinity = [IntPtr] $phase5Processor
        $phase5Report.affinity = $phase5Process.ProcessorAffinity.ToInt64()
    } catch { $phase5Report.errors += $_.Exception.Message }
    $phase5Report | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath ($phase5Gate + '.tmp')
    Move-Item -LiteralPath ($phase5Gate + '.tmp') -Destination $phase5Gate
    $phase5Process.WaitForExit()
    if ($phase5Process.ExitCode -ne 0) { throw "模擬程序結束碼 $($phase5Process.ExitCode)，請檢查 raw/run-error.log" }
    Get-Content -LiteralPath (Join-Path $PSScriptRoot 'raw\progress.log') -Tail 1
} finally {
    if (!$phase5Process.HasExited) { Stop-Process -Id $phase5Process.Id }
    Remove-Item -LiteralPath $phase5Gate -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath ($phase5Gate + '.tmp') -ErrorAction SilentlyContinue
}
