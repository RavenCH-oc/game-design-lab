$ErrorActionPreference = 'Stop'
$phase41Root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$phase41Gate = Join-Path $PSScriptRoot ('run-' + [guid]::NewGuid().ToString('N') + '.log')
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'raw\matches.jsonl')) { throw '逐場原始資料已存在，請用獨立工作目錄重跑。' }
$phase41Process = Start-Process -FilePath (Get-Command node).Source -ArgumentList @('research/phase4.1/batch.mjs', ('"' + $phase41Gate + '"')) -WorkingDirectory $phase41Root -WindowStyle Hidden -PassThru
try {
    $phase41Report = @{ pid = $phase41Process.Id; workers = 0; executionLanes = 1; priority = $null; affinity = $null; errors = @() }
    try {
        $phase41Process.PriorityClass = 'BelowNormal'
        $phase41Report.priority = $phase41Process.PriorityClass.ToString()
    } catch { $phase41Report.errors += $_.Exception.Message }
    try {
        $phase41Mask = $phase41Process.ProcessorAffinity.ToInt64()
        $phase41Processor = $phase41Mask -band (-$phase41Mask)
        $phase41Process.ProcessorAffinity = [IntPtr] $phase41Processor
        $phase41Report.affinity = $phase41Process.ProcessorAffinity.ToInt64()
    } catch { $phase41Report.errors += $_.Exception.Message }
    $phase41Report | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath ($phase41Gate + '.tmp')
    Move-Item -LiteralPath ($phase41Gate + '.tmp') -Destination $phase41Gate
    $phase41Process.WaitForExit()
    if ($phase41Process.ExitCode -ne 0) { throw "模擬程序結束碼 $($phase41Process.ExitCode)，請檢查 raw/run-error.log" }
    Get-Content -LiteralPath (Join-Path $PSScriptRoot 'raw\progress.log') -Tail 1
} finally {
    if (!$phase41Process.HasExited) { Stop-Process -Id $phase41Process.Id }
    Remove-Item -LiteralPath $phase41Gate -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath ($phase41Gate + '.tmp') -ErrorAction SilentlyContinue
}
