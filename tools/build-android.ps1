# Execute from the project root on a Windows development machine.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (-not (Get-Command java -ErrorAction SilentlyContinue)) { throw 'Install JDK 17 and set JAVA_HOME.' }
if (-not $env:ANDROID_HOME) {
    $candidate = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
    if (Test-Path $candidate) { $env:ANDROID_HOME = $candidate } else { throw 'Install Android SDK 35 using Android Studio.' }
}
if (-not (Test-Path (Join-Path $env:ANDROID_HOME 'platforms\android-35\android.jar'))) { throw 'Install Android SDK Platform 35.' }
if (Test-Path '.\gradlew.bat') { $gradle = '.\gradlew.bat' } elseif (Get-Command gradle -ErrorAction SilentlyContinue) { $gradle = 'gradle' } else { throw 'Install Gradle 8.9 or use Android Studio with Gradle 8.9.' }
& $gradle --no-daemon :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
if ($LASTEXITCODE -ne 0) { throw "Gradle build/test/lint failed: $LASTEXITCODE" }
$apk = 'app\build\outputs\apk\debug\app-debug.apk'
if (-not (Test-Path $apk)) { throw 'No APK was produced.' }
Get-Item $apk | Select-Object FullName,Length
Get-FileHash -Algorithm SHA256 $apk
Write-Host 'Debug APK built. Device acceptance remains a separate gate.'
