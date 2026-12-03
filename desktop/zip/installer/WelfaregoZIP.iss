; Welfarego ZIP — Windows x64 One-Click Setup (.exe) Inno Setup 6 Script
; Bundles WelfaregoZip.exe (MPL-2.0) + official 7-Zip x64 engine (LGPL-2.1+)

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif

#ifndef AppExe
  #define AppExe "..\dist\WelfaregoZip.exe"
#endif

#ifndef SevenZipDir
  #define SevenZipDir "..\dist\7zip"
#endif

#ifndef OutputDirPath
  #define OutputDirPath "..\dist"
#endif

[Setup]
AppId={{6D2B8F14-7A3E-4C19-9E5A-4B1C8D2F0A91}
AppName=Welfarego ZIP
AppVersion={#AppVersion}
AppVerName=Welfarego ZIP {#AppVersion}
AppPublisher=Welfarego
AppPublisherURL=https://welfarego.co.kr/zip
AppSupportURL=https://welfarego.co.kr/zip
AppUpdatesURL=https://welfarego.co.kr/zip
DefaultDirName={autopf}\Welfarego ZIP
DefaultGroupName=Welfarego ZIP
DisableProgramGroupPage=yes
LicenseFile=..\legal\INSTALLER-LICENSE-KO.txt
SetupIconFile=..\branding\icons\welfarego-zip.ico
WizardImageFile=..\branding\wizard\WizardImage.bmp
WizardSmallImageFile=..\branding\wizard\WizardSmall.bmp
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
Compression=lzma2/max
SolidCompression=yes
ChangesAssociations=yes
OutputDir={#OutputDirPath}
OutputBaseFilename=WelfaregoZIP_{#AppVersion}_Setup_x64
UninstallDisplayName=Welfarego ZIP {#AppVersion}
UninstallDisplayIcon={app}\welfarego-zip.ico
VersionInfoVersion={#AppVersion}.0
VersionInfoCompany=Welfarego
VersionInfoProductName=Welfarego ZIP

[Languages]
Name: "korean"; MessagesFile: "Korean.isl"

[Tasks]
Name: "desktopicon"; Description: "바탕 화면에 Welfarego ZIP 바로가기 만들기"; GroupDescription: "추가 옵션:"
Name: "contextmenu"; Description: "윈도우 탐색기 우클릭 메뉴 추가 (알아서 풀기 · 여기에 풀기 · ZIP 압축)"; GroupDescription: "탐색기 연동:"
Name: "assoc"; Description: "압축 파일(.zip, .7z, .rar, .tar, .gz, .xz)을 Welfarego ZIP으로 열기"; GroupDescription: "파일 연결:"

[Files]
Source: "{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\branding\icons\welfarego-zip.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\branding\icons\archive-file.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SevenZipDir}\7z.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SevenZipDir}\7z.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#SevenZipDir}\License.txt"; DestDir: "{app}\welfarego-legal"; DestName: "7-Zip-License.txt"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\NOTICE"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\LGPL-2.1.txt"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\PRIVACY.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\SOURCE-OFFER.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\THIRD-PARTY-LICENSES.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\INSTALLER-LICENSE-KO.txt"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Welfarego ZIP\Welfarego ZIP"; Filename: "{app}\WelfaregoZip.exe"; IconFilename: "{app}\welfarego-zip.ico"
Name: "{autoprograms}\Welfarego ZIP\Welfarego ZIP 제거"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Welfarego ZIP"; Filename: "{app}\WelfaregoZip.exe"; IconFilename: "{app}\welfarego-zip.ico"; Tasks: desktopicon

[Registry]
; Application ProgID
Root: HKLM; Subkey: "Software\Classes\Welfarego.ZipArchive"; ValueType: string; ValueName: ""; ValueData: "Welfarego ZIP 압축 파일"; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Classes\Welfarego.ZipArchive\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\archive-file.ico,0"; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Classes\Welfarego.ZipArchive\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\WelfaregoZip.exe"" ""%1"""; Flags: uninsdeletekey

; File Associations (optional task)
Root: HKLM; Subkey: "Software\Classes\.zip\OpenWithProgids"; ValueType: string; ValueName: "Welfarego.ZipArchive"; ValueData: ""; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.7z\OpenWithProgids"; ValueType: string; ValueName: "Welfarego.ZipArchive"; ValueData: ""; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.rar\OpenWithProgids"; ValueType: string; ValueName: "Welfarego.ZipArchive"; ValueData: ""; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.tar\OpenWithProgids"; ValueType: string; ValueName: "Welfarego.ZipArchive"; ValueData: ""; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.gz\OpenWithProgids"; ValueType: string; ValueName: "Welfarego.ZipArchive"; ValueData: ""; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.xz\OpenWithProgids"; ValueType: string; ValueName: "Welfarego.ZipArchive"; ValueData: ""; Flags: uninsdeletevalue

Root: HKLM; Subkey: "Software\Classes\.7z"; ValueType: string; ValueName: ""; ValueData: "Welfarego.ZipArchive"; Tasks: assoc; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.rar"; ValueType: string; ValueName: ""; ValueData: "Welfarego.ZipArchive"; Tasks: assoc; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.tar"; ValueType: string; ValueName: ""; ValueData: "Welfarego.ZipArchive"; Tasks: assoc; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.gz"; ValueType: string; ValueName: ""; ValueData: "Welfarego.ZipArchive"; Tasks: assoc; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.xz"; ValueType: string; ValueName: ""; ValueData: "Welfarego.ZipArchive"; Tasks: assoc; Flags: uninsdeletevalue

; Explorer Right-Click Menu: Compress any file or folder
Root: HKLM; Subkey: "Software\Classes\*\shell\WelfaregoZipCompress"; ValueType: string; ValueName: ""; ValueData: "Welfarego ZIP — ZIP으로 바로 압축"; Tasks: contextmenu; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Classes\*\shell\WelfaregoZipCompress"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\welfarego-zip.ico"; Tasks: contextmenu
Root: HKLM; Subkey: "Software\Classes\*\shell\WelfaregoZipCompress\command"; ValueType: string; ValueName: ""; ValueData: """{app}\WelfaregoZip.exe"" --compress-zip ""%1"""; Tasks: contextmenu

Root: HKLM; Subkey: "Software\Classes\Directory\shell\WelfaregoZipCompress"; ValueType: string; ValueName: ""; ValueData: "Welfarego ZIP — ZIP으로 바로 압축"; Tasks: contextmenu; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Classes\Directory\shell\WelfaregoZipCompress"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\welfarego-zip.ico"; Tasks: contextmenu
Root: HKLM; Subkey: "Software\Classes\Directory\shell\WelfaregoZipCompress\command"; ValueType: string; ValueName: ""; ValueData: """{app}\WelfaregoZip.exe"" --compress-zip ""%1"""; Tasks: contextmenu

Root: HKLM; Subkey: "Software\Classes\Directory\shell\WelfaregoZipCompressAdv"; ValueType: string; ValueName: ""; ValueData: "Welfarego ZIP — 암호·분할 설정 압축..."; Tasks: contextmenu; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Classes\Directory\shell\WelfaregoZipCompressAdv"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\welfarego-zip.ico"; Tasks: contextmenu
Root: HKLM; Subkey: "Software\Classes\Directory\shell\WelfaregoZipCompressAdv\command"; ValueType: string; ValueName: ""; ValueData: """{app}\WelfaregoZip.exe"" --compress-dialog ""%1"""; Tasks: contextmenu

; Explorer Right-Click Menu: Smart Extract & Extract Here on archives
#define AddExtractMenus(str Ext) \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoZipSmart""; ValueType: string; ValueName: """"; ValueData: ""Welfarego ZIP — 알아서 풀기 (자동 폴더)""; Tasks: contextmenu; Flags: uninsdeletekey" + NewLine + \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoZipSmart""; ValueType: string; ValueName: ""Icon""; ValueData: ""{app}\welfarego-zip.ico""; Tasks: contextmenu" + NewLine + \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoZipSmart\command""; ValueType: string; ValueName: """"; ValueData: """"""{app}\WelfaregoZip.exe"""" --smart-extract """"%1""""""; Tasks: contextmenu" + NewLine + \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoZipHere""; ValueType: string; ValueName: """"; ValueData: ""Welfarego ZIP — 여기에 풀기""; Tasks: contextmenu; Flags: uninsdeletekey" + NewLine + \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoZipHere""; ValueType: string; ValueName: ""Icon""; ValueData: ""{app}\welfarego-zip.ico""; Tasks: contextmenu" + NewLine + \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoZipHere\command""; ValueType: string; ValueName: """"; ValueData: """"""{app}\WelfaregoZip.exe"""" --extract-here """"%1""""""; Tasks: contextmenu" + NewLine

#emit AddExtractMenus(".zip")
#emit AddExtractMenus(".7z")
#emit AddExtractMenus(".rar")
#emit AddExtractMenus(".tar")
#emit AddExtractMenus(".gz")
#emit AddExtractMenus(".tgz")
#emit AddExtractMenus(".bz2")
#emit AddExtractMenus(".xz")
#emit AddExtractMenus(".iso")
#emit AddExtractMenus(".cab")
#emit AddExtractMenus(".zst")

[Run]
Filename: "{app}\WelfaregoZip.exe"; Description: "Welfarego ZIP 실행"; Flags: nowait postinstall skipifsilent

[Code]
procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    RegWriteStringValue(HKLM, 'Software\Welfarego\ZIP', 'InstallDate', GetDateTimeString('yyyy-mm-dd', '-', ':'));
  end;
end;
