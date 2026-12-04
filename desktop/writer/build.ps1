$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$staging = Join-Path $env:RUNNER_TEMP "welfarego-writer"
$app = Join-Path $staging "app"
$out = Join-Path $staging "out"
$licenses = Join-Path $app "licenses"
$sdk = Join-Path $staging "sdk"
New-Item -ItemType Directory -Force $app,$out,$licenses | Out-Null

$version = "1.0.4370.26"
$package = Join-Path $staging "webview2.zip"
$url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
& curl.exe -fLsS --retry 3 -o $package $url
if ($LASTEXITCODE -ne 0 -or (Get-FileHash $package -Algorithm SHA256).Hash.ToLower() -ne "1c0dacac84b70109b3fd42f90c53a0ba942abc3a87590d7a4e0ccd86e4a06cf4") {
    throw "The WebView2 SDK package did not match the pinned checksum."
}
Expand-Archive -LiteralPath $package -DestinationPath $sdk -Force
$lib = Join-Path $sdk "lib\net462"
$core = Join-Path $lib "Microsoft.Web.WebView2.Core.dll"
$forms = Join-Path $lib "Microsoft.Web.WebView2.WinForms.dll"
Copy-Item -LiteralPath $core,$forms,(Join-Path $sdk "runtimes\win-x64\native\WebView2Loader.dll") -Destination $app
Copy-Item -LiteralPath (Join-Path $sdk "LICENSE.txt") -Destination (Join-Path $licenses "WebView2-SDK-LICENSE.txt")
Copy-Item -LiteralPath (Join-Path $sdk "NOTICE.txt") -Destination (Join-Path $licenses "WebView2-SDK-NOTICE.txt")
Copy-Item -LiteralPath (Join-Path $PSScriptRoot "README.md"),(Join-Path $PSScriptRoot "LICENSE") -Destination $app

$editorStatic = Join-Path $app "editor\static"
New-Item -ItemType Directory -Force $editorStatic | Out-Null
Copy-Item -Recurse -LiteralPath (Join-Path $root "static\rhwp") -Destination $editorStatic
foreach ($file in @("notices\rhwp-LICENSE.txt", "notices\format-notice.txt", "fonts\licenses\font-notices.json")) {
    if (-not (Test-Path -LiteralPath (Join-Path $editorStatic "rhwp\$file"))) { throw "Missing rHWP notice $file" }
}

$exe = Join-Path $app "WelfaregoWriter.exe"
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$icon = Join-Path $root "office\branding\icons\writer_app.ico"
& $csc /nologo /target:winexe /platform:x64 /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$core" "/reference:$forms" "/win32icon:$icon" "/out:$exe" (Join-Path $PSScriptRoot "src\Writer.cs")
if ($LASTEXITCODE -ne 0) { throw "The Windows launcher failed to compile." }

$bootstrapper = Join-Path $staging "MicrosoftEdgeWebview2Setup.exe"
& curl.exe -fLsS --retry 3 -o $bootstrapper "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
if ($LASTEXITCODE -ne 0) { throw "Could not download Microsoft's Evergreen WebView2 bootstrapper." }
$signature = Get-AuthenticodeSignature $bootstrapper
if ($signature.Status -ne "Valid" -or $signature.SignerCertificate.Subject -notmatch "(^|,\s*)O=Microsoft Corporation(,|$)") {
    throw "The WebView2 bootstrapper is not signed by Microsoft."
}

$iscc = Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe"
if (-not (Test-Path $iscc)) { throw "Inno Setup compiler not found." }
Push-Location (Join-Path $PSScriptRoot "installer")
try {
    & $iscc "/DAppDir=$app" "/DOutputDir=$out" "/DBootstrapper=$bootstrapper" "WelfaregoWriter.iss"
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed." }
} finally {
    Pop-Location
}

$setup = Join-Path $out "WelfaregoWRITER_1.0.0_Setup_x64.exe"
$installDir = Join-Path $staging "installed"
$installer = Start-Process -FilePath $setup -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR=`"$installDir`"" -Wait -PassThru
if ($installer.ExitCode -ne 0) { throw "Test installation failed. Exit code: $($installer.ExitCode)" }
foreach ($file in @("WelfaregoWriter.exe", "licenses\WebView2-SDK-LICENSE.txt", "licenses\WebView2-SDK-NOTICE.txt", "editor\static\rhwp\index.html", "editor\static\rhwp\notices\rhwp-LICENSE.txt")) {
    if (-not (Test-Path -LiteralPath (Join-Path $installDir $file))) { throw "Installer omitted $file" }
}

$log = Join-Path $env:TEMP "welfarego-writer-self-test.txt"
Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue
$test = Start-Process -FilePath (Join-Path $installDir "WelfaregoWriter.exe") -ArgumentList "--self-test" -PassThru
if (-not $test.WaitForExit(90000)) {
    Stop-Process -Id $test.Id -Force -ErrorAction SilentlyContinue
    throw "Offline editor startup test timed out."
}
if ($test.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $log)) {
    throw "Offline editor startup test failed."
}
Get-Content -LiteralPath $log

$source = Join-Path $out "WelfaregoWRITER_1.0.0_Source.zip"
& git -C $root archive --format=zip --prefix=WelfaregoWRITER_1.0.0_Source/ -o $source HEAD desktop/writer scripts/web-assets/build-hangul.sh
if ($LASTEXITCODE -ne 0) { throw "Could not archive the versioned source." }
Get-Item -LiteralPath $setup,$source | ForEach-Object {
    "{0}  {1}" -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.Name
} | Set-Content -Encoding ascii (Join-Path $out "SHA256SUMS.txt")
