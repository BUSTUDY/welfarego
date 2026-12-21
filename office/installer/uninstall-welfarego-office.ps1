$ErrorActionPreference = "SilentlyContinue"

# 1. Stop any running Welfarego Office processes
Start-Process -FilePath "taskkill.exe" -ArgumentList "/F /IM soffice.bin /IM soffice.exe /T" -WindowStyle Hidden -Wait | Out-Null

# 2. Remove Welfarego shell-association branding layered on top of the core MSI registry entries
#    (done before the MSI uninstall so Windows Installer can delete the emptied ProgID keys)
$uriHandlers = @("ms-word", "ms-excel", "ms-powerpoint", "ms-visio", "vnd.libreoffice.command")
$classesKey = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey("SOFTWARE\Classes", $true)
if ($null -ne $classesKey) {
    try {
        foreach ($exe in @("soffice.exe", "swriter.exe", "scalc.exe", "simpress.exe", "sdraw.exe", "smath.exe", "sbase.exe", "sweb.exe")) {
            $appKey = $classesKey.OpenSubKey("Applications\$exe", $false)
            if ($null -ne $appKey) {
                $friendly = [string]$appKey.GetValue("FriendlyAppName", "")
                $appKey.Close()
                if ($friendly -like "Welfarego*") {
                    $classesKey.DeleteSubKeyTree("Applications\$exe", $false)
                }
            }
        }
        $progIds = @($classesKey.GetSubKeyNames() | Where-Object {
            $_ -like "LibreOffice.*" -or $_ -like "soffice.*" -or $_ -eq "office.Extension.1" -or $_ -in $uriHandlers
        })
        foreach ($progId in $progIds) {
            $appSub = $classesKey.OpenSubKey("$progId\Application", $false)
            if ($null -ne $appSub) {
                $company = [string]$appSub.GetValue("ApplicationCompany", "")
                $appSub.Close()
                if ($company -eq "Welfarego") {
                    $classesKey.DeleteSubKeyTree("$progId\Application", $false)
                }
            }
            $openKey = $classesKey.OpenSubKey("$progId\shell\open", $true)
            if ($null -ne $openKey) {
                try {
                    if ([string]$openKey.GetValue("FriendlyAppName", "") -like "Welfarego*") {
                        $openKey.DeleteValue("FriendlyAppName", $false)
                    }
                } finally {
                    $openKey.Close()
                }
            }
        }
    } finally {
        $classesKey.Close()
    }
}

# 3. Uninstall underlying LibreOffice MSI silently by ProductCode
$uninstRoots = @(
    "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"
)
foreach ($root in $uninstRoots) {
    if (-not (Test-Path $root)) { continue }
    Get-ChildItem -Path $root | ForEach-Object {
        $p = Get-ItemProperty -Path $_.PSPath
        if ($null -ne $p -and ($p.DisplayName -like "LibreOffice*" -or $p.Comments -like "*LibreOffice*") -and $_.PSChildName -match "^\{[0-9A-Fa-f\-]+\}$") {
            $guid = $_.PSChildName
            Start-Process -FilePath "msiexec.exe" -ArgumentList "/x $guid /qn /norestart" -WindowStyle Hidden -Wait | Out-Null
        }
    }
}

# 4. Remove Welfarego OFFICE Desktop & Start Menu shortcuts
$publicDesktop = [Environment]::GetFolderPath("CommonDesktopDirectory")
if (-not $publicDesktop) { $publicDesktop = "C:\Users\Public\Desktop" }
$userDesktop = [Environment]::GetFolderPath("Desktop")
$commonPrograms = [Environment]::GetFolderPath("CommonPrograms")
if (-not $commonPrograms) { $commonPrograms = "C:\ProgramData\Microsoft\Windows\Start Menu\Programs" }

foreach ($desk in @($publicDesktop, $userDesktop)) {
    if ($desk -and (Test-Path $desk)) {
        Remove-Item -Path (Join-Path $desk "Welfarego OFFICE.lnk") -Force
        Get-ChildItem -Path $desk -Filter "LibreOffice*.lnk" | Remove-Item -Force
    }
}
if ($commonPrograms -and (Test-Path $commonPrograms)) {
    Remove-Item -Path (Join-Path $commonPrograms "Welfarego OFFICE") -Recurse -Force
}

# 5. Notify Explorer to clear cached icons and file associations
try {
    Add-Type -Namespace Welfarego -Name ShellNotify -MemberDefinition '[System.Runtime.InteropServices.DllImport("shell32.dll")] public static extern void SHChangeNotify(int wEventId, uint uFlags, System.IntPtr dwItem1, System.IntPtr dwItem2);' -ErrorAction Stop
    [Welfarego.ShellNotify]::SHChangeNotify(0x08000000, 0, [System.IntPtr]::Zero, [System.IntPtr]::Zero)
} catch {
    [void]$_
}
