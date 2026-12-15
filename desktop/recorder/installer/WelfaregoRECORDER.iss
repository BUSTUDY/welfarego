; 화면녹화기 (Welfarego RECORDER) — Windows x64 One-Click Setup (.exe) Inno Setup 6 Script
; 0BSD licensed WinForms recorder using Windows built-in capture / Media Foundation (no bundled third-party DLLs)

#ifndef AppVersion
  #define AppVersion "1.2.0"
#endif

#ifndef AppExe
  #define AppExe "..\dist\WelfaregoRecorder.exe"
#endif

#ifndef OutputDirPath
  #define OutputDirPath "..\dist"
#endif

[Setup]
AppId={{5C7D3E19-8A64-4B0F-9D2E-61F0A3B7C485}
AppName=화면녹화기
AppVersion={#AppVersion}
AppVerName=화면녹화기 {#AppVersion}
AppPublisher=Welfarego
AppPublisherURL=https://welfarego.co.kr/recorder
AppSupportURL=https://welfarego.co.kr/recorder
AppUpdatesURL=https://welfarego.co.kr/recorder
DefaultDirName={autopf}\Welfarego RECORDER
DefaultGroupName=화면녹화기
DisableProgramGroupPage=yes
LicenseFile=..\legal\INSTALLER-LICENSE-KO.txt
SetupIconFile=..\branding\icons\welfarego-recorder.ico
WizardImageFile=..\branding\wizard\WizardImage.bmp
WizardSmallImageFile=..\branding\wizard\WizardSmall.bmp
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
PrivilegesRequired=admin
Compression=lzma2/max
SolidCompression=yes
OutputDir={#OutputDirPath}
OutputBaseFilename=WelfaregoRECORDER_{#AppVersion}_Setup_x64
UninstallDisplayName=화면녹화기 {#AppVersion}
UninstallDisplayIcon={app}\welfarego-recorder.ico
CloseApplications=yes
VersionInfoVersion={#AppVersion}.0
VersionInfoCompany=Welfarego
VersionInfoProductName=화면녹화기

[Languages]
Name: "korean"; MessagesFile: "Korean.isl"

[Tasks]
Name: "desktopicon"; Description: "바탕 화면에 화면녹화기 바로가기 만들기"; GroupDescription: "추가 옵션:"

[Files]
Source: "{#AppExe}"; DestDir: "{app}"; DestName: "WelfaregoRecorder.exe"; Flags: ignoreversion
Source: "..\branding\icons\welfarego-recorder.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\NOTICE"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\PRIVACY.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\SOURCE-OFFER.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\THIRD-PARTY-LICENSES.md"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion
Source: "..\legal\INSTALLER-LICENSE-KO.txt"; DestDir: "{app}\welfarego-legal"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\화면녹화기\화면녹화기"; Filename: "{app}\WelfaregoRecorder.exe"; IconFilename: "{app}\welfarego-recorder.ico"
Name: "{autoprograms}\화면녹화기\화면녹화기 제거"; Filename: "{uninstallexe}"
Name: "{autodesktop}\화면녹화기"; Filename: "{app}\WelfaregoRecorder.exe"; IconFilename: "{app}\welfarego-recorder.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\WelfaregoRecorder.exe"; Description: "화면녹화기 실행"; Flags: nowait postinstall skipifsilent

[Code]
// Installing (or re-installing the latest version) restarts the 6-month usage period.
procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    RegWriteStringValue(HKLM, 'Software\Welfarego\RECORDER', 'InstallDate', GetDateTimeString('yyyy-mm-dd', '-', ':'));
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
  begin
    RegDeleteKeyIncludingSubkeys(HKLM, 'Software\Welfarego\RECORDER');
  end;
end;
