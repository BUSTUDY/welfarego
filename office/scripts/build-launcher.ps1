# SPDX-License-Identifier: MPL-2.0

param(
    [string]$OutputPath = (Join-Path $PSScriptRoot "..\dist\WelfaregoOfficeLauncher.exe")
)

$ErrorActionPreference = "Stop"
$officeDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$sourceDir = Join-Path $officeDir "launcher"
$sources = @(Get-ChildItem -LiteralPath $sourceDir -File -Filter "*.cs" | Sort-Object Name)
if ($sources.Count -eq 0) {
    throw "No C# source files found in $sourceDir"
}
$xaml = Join-Path $sourceDir "Launcher.xaml"

$frameworkDir = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319"
$compiler = Join-Path $frameworkDir "csc.exe"
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw ".NET Framework C# compiler not found at $compiler"
}
$referenceFiles = @(
    "System.Xaml.dll",
    "WPF\WindowsBase.dll",
    "WPF\PresentationCore.dll",
    "WPF\PresentationFramework.dll"
)
$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
New-Item -ItemType Directory -Path (Split-Path -Parent $output) -Force | Out-Null
$compilerArgs = @(
    "/nologo",
    "/target:winexe",
    "/platform:anycpu",
    "/langversion:5",
    "/optimize+",
    "/codepage:65001",
    "/win32icon:$(Join-Path $officeDir 'branding\icons\soffice.ico')",
    "/resource:$xaml,Welfarego.Office.Launcher.Launcher.xaml",
    "/out:$output"
)
foreach ($reference in $referenceFiles) {
    $compilerArgs += "/reference:$(Join-Path $frameworkDir $reference)"
}
$compilerArgs += $sources.FullName
& $compiler @compilerArgs
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $output -PathType Leaf)) {
    throw "Welfarego OFFICE launcher compilation failed (csc exit $LASTEXITCODE)"
}
Write-Host "[OK] Built $output"
