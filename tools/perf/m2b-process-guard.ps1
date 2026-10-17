function Get-M2bInterferingProcesses([int[]]$OwnIds = @(), $Inventory = $null) {
    if ($null -eq $Inventory) { $Inventory = Get-CimInstance Win32_Process }
    foreach ($entry in $inventory) {
        if ($OwnIds -contains [int]$entry.ProcessId) { continue }
        $native = $entry.Name -match '^(cargo|rustc|skein|clippy-driver|wasm-pack|skein_engine.*|skein_autonomy.*|skein_model.*|skein_cli.*|skein_wasm.*|chrome-headless-shell|headless_shell|msedge)\.exe$'
        $nodeJob = $entry.Name -eq 'node.exe' -and $entry.CommandLine -match 'tools[/\\](parity[/\\]run-wasm|perf[/\\](wasm-tick|bench-links))\.mjs|playwright|vitest|tinypool|typescript[/\\]bin[/\\]tsc|(?:npm-cli|npx-cli)\.js.*(?:test|build|lint)'
        if ($native -or $nodeJob) { "$($entry.Name):$($entry.ProcessId)" }
    }
}
