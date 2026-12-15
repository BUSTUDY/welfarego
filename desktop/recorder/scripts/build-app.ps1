# SPDX-License-Identifier: 0BSD
param(
    [string]$OutputPath = (Join-Path $PSScriptRoot "..\dist\WelfaregoRecorder.exe")
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$compiler = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw "The Windows .NET Framework x64 C# compiler is required ($compiler)." }
$sources = @(Get-ChildItem -LiteralPath (Join-Path $root "src") -Filter "*.cs" -File | Sort-Object Name)
if ($sources.Count -eq 0) { throw "No C# source files found in $root\src" }
$manifest = Join-Path $root "app.manifest"
$icon = Join-Path $root "branding\icons\welfarego-recorder.ico"
$destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
$arguments = @("/nologo", "/codepage:65001", "/unsafe", "/target:winexe", "/platform:x64", "/optimize+", "/warnaserror+",
  "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll", "/r:System.Xml.Linq.dll",
  "/win32manifest:$manifest", "/win32icon:$icon", "/out:$destination") + @($sources | ForEach-Object FullName)
& $compiler $arguments
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $destination -PathType Leaf)) { throw "Recorder compilation failed (csc exit $LASTEXITCODE)" }
Write-Host "[OK] Built $destination ($((Get-Item $destination).Length) bytes)" -ForegroundColor Green
