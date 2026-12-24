# Run from a Windows source checkout after packaging. All tests use synthetic data.
param([string]$PackageDirectory = "win-release")
$ErrorActionPreference = "Stop"
$bundle = Join-Path $PackageDirectory 'AgentBell-v0.7.0-alpha.1-windows-x64.zip'
$sha = (Get-Content -LiteralPath (Join-Path $PackageDirectory 'SHA256SUMS.txt') -Raw).Split(' ')[0]
if ((Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash -ne $sha) {
    throw 'Checksum failed'
}
$testDir = Join-Path ([IO.Path]::GetTempPath()) ("AgentBell Smoke " + [guid]::NewGuid().ToString())
Expand-Archive -LiteralPath $bundle -DestinationPath $testDir
$root = Join-Path $testDir 'AgentBell'
$node = Join-Path $root 'resources\node.exe'
& $node --test windows/model.test.cjs windows/recent.test.cjs windows/hooks.test.cjs
if ($LASTEXITCODE -ne 0) { throw 'Windows tests failed' }

# Never open the live panel or alter a host's settings in this check.
$app = Start-Process -FilePath (Join-Path $root 'AgentBell.exe') -ArgumentList '--self-test' -PassThru
if (-not $app.WaitForExit(60000)) {
    $app.Kill()
    throw 'Isolated tray self-test timed out'
}
if ($app.ExitCode -ne 0) { throw "Tray self-test failed with code $($app.ExitCode)" }
Write-Output 'PASS packaged AgentBell.exe and the bundled Windows runtime'
