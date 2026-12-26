param(
    [Parameter(Mandatory)][int]$RootProcessId,
    [Parameter(Mandatory)][string]$Output
)

# Sample private committed bytes. Summed working sets double-count shared pages;
# neither counter includes all GPU VRAM. This sampler is outside the app tree.
$writer = [System.IO.StreamWriter]::new($Output, $false)
$known = @($RootProcessId)
$nextDiscovery = [DateTime]::MinValue
try {
    while (Get-Process -Id $RootProcessId -ErrorAction SilentlyContinue) {
        if ([DateTime]::UtcNow -ge $nextDiscovery) {
            $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
            $known = @($RootProcessId)
            do {
                $oldCount = $known.Count
                $known += @($all | Where-Object {
                    $_.ParentProcessId -in $known -and $_.ProcessId -notin $known
                } | ForEach-Object { [int]$_.ProcessId })
            } while ($known.Count -ne $oldCount)
            $nextDiscovery = [DateTime]::UtcNow.AddSeconds(1)
        }
        $processes = @(Get-Process -Id $known -ErrorAction SilentlyContinue)
        $rows = @($processes | ForEach-Object {
            @{
                pid = $_.Id
                name = $_.ProcessName
                privateBytes = $_.PrivateMemorySize64
                workingSetBytes = $_.WorkingSet64
                peakWorkingSetBytes = $_.PeakWorkingSet64
                cpuSeconds = $_.CPU
            }
        })
        $writer.WriteLine((@{
            timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            processes = $rows
        } | ConvertTo-Json -Depth 4 -Compress))
        $writer.Flush()
        Start-Sleep -Milliseconds 100
    }
} finally {
    $writer.Dispose()
}
