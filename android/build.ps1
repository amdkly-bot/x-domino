[CmdletBinding()]
param(
    [string]$Jdk = 'C:\Users\first\Documents\Codex\x-domino-android-tools\jdk\jdk-17.0.21.1+2',
    [string]$PlatformJar = 'C:\Users\first\Documents\Codex\x-domino-android-tools\platforms-android-36\android-36\android.jar',
    [string]$BuildTools = 'C:\Users\first\Documents\Codex\x-domino-android-tools\build-tools-36.0.0\android-16',
    [string]$Website = ''
)

$ErrorActionPreference = 'Stop'
if (-not $Website) { $Website = Join-Path $PSScriptRoot '..' }
$out = Join-Path $PSScriptRoot 'out'
$jdkBin = Join-Path (Resolve-Path -LiteralPath $Jdk) 'bin'
$androidJar = (Resolve-Path -LiteralPath $PlatformJar).Path
$buildToolsDir = (Resolve-Path -LiteralPath $BuildTools).Path
$websiteSource = (Resolve-Path -LiteralPath $Website).Path

function Run([string]$Tool, [string[]]$ToolArgs) {
    & $Tool @ToolArgs
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit code $LASTEXITCODE" }
}

Push-Location -LiteralPath $PSScriptRoot
try {
    Run 'node' @('prepare-assets.mjs', $websiteSource)
    $generated = Join-Path $out 'generated'
    $compiled = Join-Path $out 'classes'
    $dex = Join-Path $out 'dex'
    New-Item -ItemType Directory -Force -Path $generated, $compiled, $dex | Out-Null
    $aapt = Join-Path $buildToolsDir 'aapt2.exe'
    $resources = Join-Path $out 'resources.zip'
    $icon = Join-Path $out 'icon.zip'
    $unsigned = Join-Path $out 'unsigned.apk'
    $aligned = Join-Path $out 'aligned.apk'
    $apk = Join-Path $out 'X-Domino-Android-Test.apk'
    Run $aapt @('compile', '--dir', 'res', '-o', $resources)
    Run $aapt @('compile', '--dir', (Join-Path $out 'res'), '-o', $icon)
    Run $aapt @('link', '-I', $androidJar, '--manifest', 'AndroidManifest.xml', '--java', $generated,
        '-A', (Join-Path $out 'assets'), '-o', $unsigned, $resources, $icon)
    $sources = Get-ChildItem -LiteralPath 'src', $generated -Filter '*.java' -Recurse | ForEach-Object FullName
    Run (Join-Path $jdkBin 'javac.exe') (@('--release', '8', '-encoding', 'UTF-8', '-classpath', $androidJar, '-d', $compiled) + $sources)
    $classesJar = Join-Path $out 'classes.jar'
    Run (Join-Path $jdkBin 'jar.exe') @('cf', $classesJar, '-C', $compiled, '.')
    $java = Join-Path $jdkBin 'java.exe'
    Run $java @('-cp', (Join-Path $buildToolsDir 'lib/d8.jar'), 'com.android.tools.r8.D8',
        '--lib', $androidJar, '--min-api', '30', '--output', $dex, $classesJar)
    Run (Join-Path $jdkBin 'jar.exe') @('uf', $unsigned, '-C', $dex, 'classes.dex')
    Run (Join-Path $buildToolsDir 'zipalign.exe') @('-f', '4', $unsigned, $aligned)

    $key = Join-Path $out 'test-keystore.jks'
    if (!(Test-Path -LiteralPath $key)) {
        Run (Join-Path $jdkBin 'keytool.exe') @('-genkeypair', '-keystore', $key,
            '-alias', 'domino-test', '-storepass', 'android', '-keypass', 'android',
            '-keyalg', 'RSA', '-keysize', '2048', '-validity', '3650', '-dname', 'CN=X Domino Test')
    }
    $signer = Join-Path $buildToolsDir 'lib/apksigner.jar'
    Run $java @('-jar', $signer, 'sign', '--ks', $key, '--ks-pass', 'pass:android', '--out', $apk, $aligned)
    Run $java @('-jar', $signer, 'verify', '--verbose', $apk)
    Run $aapt @('dump', 'badging', $apk)
    $releaseDir = Join-Path $websiteSource 'release'
    New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
    $manifestText = Get-Content -LiteralPath 'AndroidManifest.xml' -Raw
    $verMatch = [regex]::Match($manifestText, 'versionName="([^"]+)"')
    $verName = if ($verMatch.Success) { $verMatch.Groups[1].Value } else { '0.11' }
    Get-ChildItem -LiteralPath $releaseDir -Filter 'X-Domino-*.apk' -ErrorAction SilentlyContinue | Remove-Item -Force
    Copy-Item -Force $apk (Join-Path $releaseDir "X-Domino-$verName.apk")
    Write-Output $apk
} finally {
    Pop-Location
}
