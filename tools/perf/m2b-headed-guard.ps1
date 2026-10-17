$ErrorActionPreference='Stop'
. "$PSScriptRoot/m2b-process-guard.ps1"
$samples=[System.Collections.Generic.List[object]]::new()
$timingOwn=[System.Collections.Generic.HashSet[int]]::new()
[void]$timingOwn.Add($PID)
$script:timingHandles=@{}
$logical=(Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
function Measure-Guard([string]$Phase) {
    $reading = Get-Counter -Counter @('\Processor(_Total)\% Processor Time','\Process(*)\% Processor Time','\Process(*)\ID Process') -SampleInterval 1 -MaxSamples 1 -ErrorAction SilentlyContinue
    $total = @($reading.CounterSamples | Where-Object { $_.Path -match '\\processor\(_total\)\\% processor time$' })
    if ($total.Count -ne 1) { throw 'Missing total CPU counter; measurement cannot be accepted.' }
    $load = $total[0].CookedValue
    if ($total[0].Status -notin @(0,1) -or [double]::IsNaN($load) -or [double]::IsInfinity($load) -or $load -lt 0 -or $load -gt 100) { throw 'Invalid total CPU counter; measurement cannot be accepted.' }
    $inventory=Get-CimInstance Win32_Process
    do {
        $added=$false
        foreach ($entry in $inventory) {
            if ($timingOwn.Contains([int]$entry.ParentProcessId) -and $timingOwn.Add([int]$entry.ProcessId)) { $added=$true }
        }
    } while ($added)
    $now=[DateTime]::UtcNow
    foreach ($entry in (Get-Process -Id @($timingOwn) -ErrorAction SilentlyContinue)) {
        if (-not $script:timingHandles.ContainsKey($entry.Id)) {
            try {
                $null=$entry.Handle
                $script:timingHandles[$entry.Id]=@{process=$entry;started=$entry.StartTime.ToUniversalTime()}
            } catch { }
        }
    }
    # Only pinned process identities may be excluded across samples.
    foreach ($entryId in @($timingOwn)) {
        if (-not $script:timingHandles.ContainsKey($entryId)) { [void]$timingOwn.Remove($entryId) }
    }
    # Use process and total CPU from the same counter interval. Lifetime deltas over
    # CIM inventory time do not share the total counter's one-second window.
    $counterIds = @{}
    foreach ($counter in $reading.CounterSamples) {
        if ($counter.Path -match '\\id process$' -and $counter.Status -in @(0,1) -and -not [double]::IsNaN($counter.CookedValue) -and -not [double]::IsInfinity($counter.CookedValue) -and $counter.CookedValue -ge 0 -and $counter.CookedValue -le [int]::MaxValue -and $counter.CookedValue -eq [math]::Floor($counter.CookedValue)) { $counterIds[$counter.Path -replace '\\id process$',''] = [int]$counter.CookedValue }
    }
    $cpuRows = @($reading.CounterSamples | Where-Object { $_.Path -match '\\process\(.+\)\\% processor time$' -and $_.InstanceName -notin @('_Total','Idle') } | ForEach-Object {
        $entryId = $counterIds[$_.Path -replace '\\% processor time$','']
        [pscustomobject]@{name=$_.InstanceName;process_id=$entryId;cpu_percent=$_.CookedValue/$logical;valid=($_.Status -in @(0,1) -and -not [double]::IsNaN($_.CookedValue) -and -not [double]::IsInfinity($_.CookedValue) -and $_.CookedValue -ge 0 -and $_.CookedValue -le 100*$logical);own=($null -ne $entryId -and $timingOwn.Contains([int]$entryId))}
    })
    $ownPercent=($cpuRows | Where-Object { $_.own -and $_.valid } | Measure-Object -Property cpu_percent -Sum).Sum
    # If the counters are inconsistent, subtract nothing; all CPU counts as other.
    $deducted=if ($ownPercent -le $load) { $ownPercent } else { 0.0 }
    $otherPercent=$load-$deducted
    # The same inventory supplies the descendant closure and competing-job check.
    $intruders=@(Get-M2bInterferingProcesses -OwnIds @($timingOwn) -Inventory $inventory)
    $busy=@($cpuRows | Sort-Object cpu_percent -Descending | Select-Object -First 8)
    $samples.Add([pscustomobject]@{utc=$now.ToString('o');phase=$Phase;cpu_percent=$load;own_cpu_percent=$ownPercent;deducted_cpu_percent=$deducted;other_cpu_percent=$otherPercent;intruders=$intruders;busy_processes=$busy})
}
1..5 | ForEach-Object { Measure-Guard 'before' }
if (@($samples | Where-Object {$_.cpu_percent -ge 15 -or $_.intruders.Count -gt 0}).Count -gt 0) {
    $samples | ConvertTo-Json -Depth 8 | Set-Content target/m2b-headed-preflight-rejected.json -Encoding utf8
    throw 'Pre-window is busy; headed probe was not started. Attribution saved in target/m2b-headed-preflight-rejected.json.'
}
$env:PERF='1'
$env:SKEIN_TEST_PORT='5193'
$outPath=Join-Path (Get-Location) 'target/m2b-headed-probe.log'
$errPath=Join-Path (Get-Location) 'target/m2b-headed-probe-stderr.log'
$process=Start-Process -FilePath (Get-Command node).Source -ArgumentList @('node_modules/@playwright/test/cli.js','test','e2e/perf.spec.ts','--grep','contested','--headed','--workers=1','--reporter=list') -WorkingDirectory (Join-Path (Get-Location) 'web') -WindowStyle Hidden -PassThru -RedirectStandardOutput $outPath -RedirectStandardError $errPath
[void]$timingOwn.Add($process.Id)
while (-not $process.HasExited) { Measure-Guard 'during'; $process.Refresh() }
Measure-Guard 'after'
$process.WaitForExit()
$mean=($samples | Measure-Object -Property cpu_percent -Average).Average
$quiet=@($samples | Where-Object {$_.intruders.Count -gt 0 -or $_.other_cpu_percent -gt 15}).Count -eq 0
$guard=[ordered]@{accepted=($quiet -and $process.ExitCode -eq 0);process_exit_code=$process.ExitCode;rule='M1.5b guard: every sample rejects competing Rust build/CLI/test, Node benchmark/Playwright/Vitest/build, headless browser or Edge processes; CPU excluding this guard and its headed probe descendants never above15%. Pre-window total must also be below15%. Own and total CPU use the same performance-counter interval; the same process inventory supplies descendant recognition and the competing-job check. Only valid finite counters subtract own CPU; invalid totals reject. Only retained process handles may be excluded, preventing ID reuse; unobserved short-lived children conservatively count as other CPU.';mean_cpu_percent=$mean;mean_other_cpu_percent=($samples | Measure-Object -Property other_cpu_percent -Average).Average;samples=$samples}
$guard | ConvertTo-Json -Depth 8 | Set-Content docs/perf/m2b/headed-guard.json -Encoding utf8
if ($process.ExitCode -ne 0) { Get-Content $outPath -Tail 35; exit $process.ExitCode }
Copy-Item -LiteralPath web/captures/perf/probe-desktop-contested.json -Destination docs/perf/m2b/headed-contested.json
Copy-Item -LiteralPath web/captures/perf/probe-desktop-contested-uncapped.json -Destination docs/perf/m2b/headed-contested-uncapped.json
[pscustomobject]@{guardAccepted=$quiet;exitCode=$process.ExitCode;mean_cpu_percent=$mean} | ConvertTo-Json
if (-not $quiet) { exit 1 }
