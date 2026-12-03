# SPDX-License-Identifier: MPL-2.0
param(
    [string]$OutputPath = (Join-Path $PSScriptRoot "..\dist\WelfaregoZip.exe")
)

$ErrorActionPreference = "Stop"
$zipDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$srcDir = Join-Path $zipDir "src"
$sources = @(Get-ChildItem -LiteralPath $srcDir -File -Filter "*.cs" | Sort-Object Name)
if ($sources.Count -eq 0) {
    throw "No C# source files found in $srcDir"
}

$frameworkDir = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319"
$compiler = Join-Path $frameworkDir "csc.exe"
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw ".NET Framework C# compiler not found at $compiler"
}

$referenceFiles = @(
    "System.dll",
    "System.Core.dll",
    "System.Xaml.dll",
    "System.Windows.Forms.dll",
    "WPF\WindowsBase.dll",
    "WPF\PresentationCore.dll",
    "WPF\PresentationFramework.dll"
)

$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
New-Item -ItemType Directory -Path (Split-Path -Parent $output) -Force | Out-Null

$compilerArgs = @(
    "/nologo",
    "/target:winexe",
    "/platform:x64",
    "/langversion:5",
    "/optimize+",
    "/codepage:65001",
    "/win32icon:$(Join-Path $zipDir 'branding\icons\welfarego-zip.ico')",
    "/out:$output"
)
foreach ($ref in $referenceFiles) {
    $compilerArgs += "/reference:$(Join-Path $frameworkDir $ref)"
}
foreach ($s in $sources) {
    $compilerArgs += $s.FullName
}

& $compiler @compilerArgs
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $output -PathType Leaf)) {
    throw "Welfarego ZIP compilation failed (csc exit $LASTEXITCODE)"
}
Write-Host "[OK] Built $output ($((Get-Item $output).Length) bytes)" -ForegroundColor Green
