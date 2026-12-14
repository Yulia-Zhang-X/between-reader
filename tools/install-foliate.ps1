param([Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{40}$')][string]$Commit)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$tmp=Join-Path ([IO.Path]::GetTempPath()) ('between-foliate-'+[guid]::NewGuid())
$dest=Join-Path $root 'app/src/main/assets/www/vendor/foliate-js'
try {
 git clone https://github.com/johnfactotum/foliate-js.git $tmp
 if($LASTEXITCODE -ne 0){throw 'git clone failed'}
 git -C $tmp checkout --detach $Commit
 if($LASTEXITCODE -ne 0){throw 'checkout failed'}
 Push-Location $tmp
 try { npm ci; if($LASTEXITCODE -ne 0){throw 'npm ci failed'}; npm run build; if($LASTEXITCODE -ne 0){throw 'build failed'} } finally { Pop-Location }
 if(!(Test-Path (Join-Path $tmp 'view.js'))){throw 'Missing view.js'}
 New-Item -ItemType Directory -Force $dest | Out-Null
 Get-ChildItem $tmp -Force | Where-Object { $_.Name -notin @('.git','node_modules') } | Copy-Item -Destination $dest -Recurse -Force
 Set-Content (Join-Path $dest 'UPSTREAM_COMMIT.txt') $Commit
 Write-Host 'Vendored source. Run MOBI/AZW3 adapter tests and verify bundle import paths before enabling release.'
} finally { if(Test-Path $tmp){Remove-Item $tmp -Recurse -Force} }
