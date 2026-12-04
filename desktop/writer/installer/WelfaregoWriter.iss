#define AppName "Welfarego Writer"
#define AppVersion "1.0.0"

[Setup]
AppId=Welfarego.Writer
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Welfarego
AppPublisherURL=https://welfarego.co.kr/writer
DefaultDirName={localappdata}\Programs\Welfarego Writer
DefaultGroupName=Welfarego Writer
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\WelfaregoWriter.exe
VersionInfoVersion={#AppVersion}
SetupIconFile=..\..\..\office\branding\icons\writer_app.ico
OutputDir={#OutputDir}
OutputBaseFilename=WelfaregoWRITER_{#AppVersion}_Setup_x64
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "ko"; MessagesFile: "..\..\zip\installer\Korean.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "{#AppDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Bootstrapper}"; DestDir: "{tmp}"; DestName: "MicrosoftEdgeWebview2Setup.exe"; Flags: deleteafterinstall

[Icons]
Name: "{group}\Welfarego Writer"; Filename: "{app}\WelfaregoWriter.exe"

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Microsoft Edge WebView2 Runtime을 설치하고 있습니다."; Check: NeedsWebView2Runtime

[Code]
function HasRuntimeIn(Root: Integer): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root,
    'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'pv', Version) and (Version <> '') and (Version <> '0.0.0.0');
end;

function NeedsWebView2Runtime: Boolean;
begin
  Result := not (HasRuntimeIn(HKLM32) or HasRuntimeIn(HKCU));
end;
