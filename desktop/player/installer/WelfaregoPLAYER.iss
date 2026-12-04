; Welfarego PLAYER 2.0 — Windows x64 One-Click Setup (.exe) Inno Setup 6 Script
; Pure MIT License WPF Player using Windows OS Media Foundation (zero bundled external codecs)

#ifndef AppVersion
  #define AppVersion "2.0.0"
#endif

#ifndef AppExe
  #define AppExe "..\dist\WelfaregoPlayer.exe"
#endif

#ifndef OutputDirPath
  #define OutputDirPath "..\dist"
#endif

[Setup]
AppId={{9B4E2A71-3F5D-48B2-A19C-8E2D7F4C6B12}
AppName=Welfarego PLAYER
AppVersion={#AppVersion}
AppVerName=Welfarego PLAYER {#AppVersion}
AppPublisher=Welfarego
AppPublisherURL=https://welfarego.co.kr/player
AppSupportURL=https://welfarego.co.kr/player
AppUpdatesURL=https://welfarego.co.kr/player
DefaultDirName={autopf}\Welfarego PLAYER
DefaultGroupName=Welfarego PLAYER
DisableProgramGroupPage=yes
LicenseFile=..\legal\INSTALLER-LICENSE-KO.txt
SetupIconFile=..\branding\icons\welfarego-player.ico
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
OutputBaseFilename=WelfaregoPLAYER_{#AppVersion}_Setup_x64
UninstallDisplayName=Welfarego PLAYER {#AppVersion}
UninstallDisplayIcon={app}\welfarego-player.ico
VersionInfoVersion={#AppVersion}.0
VersionInfoCompany=Welfarego
VersionInfoProductName=Welfarego PLAYER

[Languages]
Name: "korean"; MessagesFile: "Korean.isl"

[Tasks]
Name: "desktopicon"; Description: "바탕 화면에 Welfarego PLAYER 바로가기 만들기"; GroupDescription: "추가 옵션:"
Name: "contextmenu"; Description: "윈도우 탐색기 우클릭 메뉴에 [Welfarego PLAYER로 재생] 추가"; GroupDescription: "탐색기 연동:"
Name: "assoc"; Description: "주요 동영상 파일(.mp4, .mov, .wmv, .avi, .m4v)을 Welfarego PLAYER에 연결"; GroupDescription: "파일 연결:"

[InstallDelete]
; Clean up any retired v1.0.0 third-party DLLs and GPL/LGPL texts if upgrading over 1.0.0
Type: files; Name: "{app}\libmpv-2.dll"
Type: files; Name: "{app}\vulkan-1.dll"
Type: files; Name: "{app}\welfarego-legal\GPL-3.0.txt"
Type: files; Name: "{app}\welfarego-legal\LGPL-2.1.txt"
Type: files; Name: "{app}\welfarego-legal\Vulkan-Loader-LICENSE.txt"

[Files]
Source: "{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\branding\icons\welfarego-player.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\branding\icons\media-file.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\NOTICE"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\PRIVACY.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\SOURCE-OFFER.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\THIRD-PARTY-LICENSES.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\INSTALLER-LICENSE-KO.txt"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Welfarego PLAYER\Welfarego PLAYER"; Filename: "{app}\WelfaregoPlayer.exe"; IconFilename: "{app}\welfarego-player.ico"
Name: "{autoprograms}\Welfarego PLAYER\Welfarego PLAYER 제거"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Welfarego PLAYER"; Filename: "{app}\WelfaregoPlayer.exe"; IconFilename: "{app}\welfarego-player.ico"; Tasks: desktopicon

[Registry]
; Application ProgID
Root: HKLM; Subkey: "Software\Classes\Welfarego.MediaFile"; ValueType: string; ValueName: ""; ValueData: "Welfarego PLAYER 미디어 파일"; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Classes\Welfarego.MediaFile\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\media-file.ico,0"; Flags: uninsdeletekey
Root: HKLM; Subkey: "Software\Classes\Welfarego.MediaFile\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\WelfaregoPlayer.exe"" ""%1"""; Flags: uninsdeletekey

#define RegisterMediaExt(str Ext) \
  "Root: HKLM; Subkey: ""Software\Classes\" + Ext + "\OpenWithProgids""; ValueType: string; ValueName: ""Welfarego.MediaFile""; ValueData: """"; Flags: uninsdeletevalue" + NewLine + \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoPlayerOpen""; ValueType: string; ValueName: """"; ValueData: ""Welfarego PLAYER로 재생""; Tasks: contextmenu; Flags: uninsdeletekey" + NewLine + \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoPlayerOpen""; ValueType: string; ValueName: ""Icon""; ValueData: ""{app}\welfarego-player.ico""; Tasks: contextmenu" + NewLine + \
  "Root: HKLM; Subkey: ""Software\Classes\SystemFileAssociations\" + Ext + "\shell\WelfaregoPlayerOpen\command""; ValueType: string; ValueName: """"; ValueData: """"""{app}\WelfaregoPlayer.exe"""" """"%1""""""; Tasks: contextmenu" + NewLine

#emit RegisterMediaExt(".mp4")
#emit RegisterMediaExt(".mov")
#emit RegisterMediaExt(".m4v")
#emit RegisterMediaExt(".wmv")
#emit RegisterMediaExt(".asf")
#emit RegisterMediaExt(".avi")
#emit RegisterMediaExt(".mkv")
#emit RegisterMediaExt(".webm")
#emit RegisterMediaExt(".mp3")
#emit RegisterMediaExt(".m4a")
#emit RegisterMediaExt(".wav")
#emit RegisterMediaExt(".wma")
#emit RegisterMediaExt(".aac")
#emit RegisterMediaExt(".flac")

Root: HKLM; Subkey: "Software\Classes\.mp4"; ValueType: string; ValueName: ""; ValueData: "Welfarego.MediaFile"; Tasks: assoc; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.mov"; ValueType: string; ValueName: ""; ValueData: "Welfarego.MediaFile"; Tasks: assoc; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.wmv"; ValueType: string; ValueName: ""; ValueData: "Welfarego.MediaFile"; Tasks: assoc; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.avi"; ValueType: string; ValueName: ""; ValueData: "Welfarego.MediaFile"; Tasks: assoc; Flags: uninsdeletevalue
Root: HKLM; Subkey: "Software\Classes\.m4v"; ValueType: string; ValueName: ""; ValueData: "Welfarego.MediaFile"; Tasks: assoc; Flags: uninsdeletevalue

[Run]
Filename: "{app}\WelfaregoPlayer.exe"; Description: "Welfarego PLAYER 실행"; Flags: nowait postinstall skipifsilent

[Code]
procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    RegWriteStringValue(HKLM, 'Software\Welfarego\PLAYER', 'InstallDate', GetDateTimeString('yyyy-mm-dd', '-', ':'));
  end;
end;
