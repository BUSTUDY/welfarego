# 화면녹화기 (Welfarego RECORDER) 1.2.0

Windows 10·11 64비트용 화면 및 게임 녹화기입니다. 홈페이지 [welfarego.co.kr/recorder](https://welfarego.co.kr/recorder)에서 설치파일(`.exe`)을 받아 설치하면 시작 메뉴·바탕 화면에서 실행할 수 있습니다. Python, 별도 코덱 프로그램, 관리자 권한 없이 Windows의 화면·소리·동영상 기능을 사용합니다.

## 녹화하기

1. 녹화할 화면과 화질을 고릅니다. 기본 **활성 창 모니터 (자동)** 모드는 단축키를 누르는 순간 활성 창이 있는 모니터를 녹화 대상으로 삼습니다. 다중 모니터 환경에서 화면을 직접 고정할 수 있습니다.
2. 앱과 게임 소리는 **PC 소리**를 켭니다. 목소리도 넣으려면 **마이크**를 함께 켭니다. Windows 기본 출력과 기본 입력 장치를 사용하며 둘 다 켜면 하나의 스테레오 오디오 트랙에 섞습니다. 가능하면 녹화 도중 Windows 기본 오디오 장치를 바꾸지 마세요.
3. 녹화할 앱이나 게임을 띄운 뒤 **Ctrl + Shift + F9**를 누릅니다. 같은 키로 녹화를 끝냅니다. 앱의 **전역 단축키**에서 **Alt + Shift + F9**와 다른 조합을 선택할 수 있습니다.
4. 파일은 기본적으로 **동영상 → 화면 녹화**에 MP4로 저장됩니다. **폴더 변경** 옆의 **폴더 열기**로 저장 위치를 확인하거나 **최근 영상 재생**으로 바로 엽니다.

### 특정 창이나 화면 일부 녹화

- **특정 창 → 창 선택**에서 열려 있는 앱이나 게임 창을 고릅니다. 다른 창이 앞을 지나가도 선택한 창의 화면을 계속 녹화합니다. 선택한 창을 최소화하면 마지막 화면이 유지됩니다. 창을 닫으면 녹화가 종료되고 파일이 저장됩니다. 창 녹화는 Windows 10 버전 1903 이상 또는 Windows 11에서 사용할 수 있습니다. [Microsoft 창 캡처 문서](https://learn.microsoft.com/windows/win32/api/windows.graphics.capture.interop/nf-windows-graphics-capture-interop-igraphicscaptureiteminterop-createforwindow)
- **화면 영역 → 영역 지정**을 누르고 한 모니터 안에서 원하는 부분을 드래그하세요. 마우스를 놓으면 영역이 지정됩니다. `Esc`로 선택을 취소할 수 있습니다. 영역 녹화는 지정한 위치에 현재 보이는 화면을 녹화합니다.
- 대상을 고른 뒤에는 기존 시작·종료 단축키를 그대로 사용합니다. PC 소리와 마이크도 현재 설정에 따라 녹음됩니다. 앱을 다시 실행하면 창이나 영역을 다시 선택할 수 있습니다.

녹화 시작과 함께 창을 숨기면 작업 표시줄 오른쪽 알림 영역에 아이콘이 남습니다. 아이콘을 두 번 클릭하면 화면녹화기 창을 열 수 있습니다. 우클릭 메뉴에서도 녹화를 시작하거나 끝낼 수 있습니다. 앱이 MP4를 마무리하면 창이 다시 표시되고 **저장 완료**, 파일 이름, 실제 해상도와 FPS를 확인할 수 있습니다.

## 화질

기본 화질은 **고화질**입니다. **최대 해상도**에서 480p부터 4K까지 고를 수 있고, **프레임 속도(FPS)**에 30부터 120까지 원하는 정수를 입력할 수 있습니다. 해상도 목록의 **프리셋 기본**과 FPS 옆의 **프리셋값으로**를 사용하면 아래 기본값을 적용합니다. 직접 고른 값은 화질을 바꿔도 유지됩니다.

| 설정 | 기본 최대 해상도 | 기본 FPS | 기본 설정의 목표 비트레이트 |
|---|---:|---:|---:|
| 중간화질 | 1280 × 720 | 30 fps | 6 Mbps |
| 고화질 | 1920 × 1080 | 60 fps | 18 Mbps |
| 매우 고화질 | 2560 × 1440 (QHD) | 60 fps | 32 Mbps |
| 초고화질 | 3840 × 2160 (4K) | 60 fps | 55 Mbps |

같은 해상도와 FPS에서는 높은 화질을 고를수록 목표 비트레이트가 높아집니다. 원본의 화면 비율을 유지하고 작은 원본 화면을 확대하지 않습니다. 실제 새 프레임 속도는 게임의 프레임 속도, 모니터 주사율과 PC 부하에 따라 달라집니다. 선택한 인코딩 설정을 열 수 없으면 Windows에서 열 수 있는 낮은 설정을 시도하고 저장 화면에 적용된 값을 표시합니다.

## Windows 설정

- 게임이나 앱 소리가 빠지면 해당 프로그램이 Windows의 기본 재생 장치로 소리를 내는지 확인하세요. 마이크를 켰는데 녹음되지 않으면 Windows의 **설정 → 개인정보 → 마이크**에서 데스크톱 앱의 접근 권한과 기본 입력 장치를 확인하세요. [Microsoft 마이크 권한 안내](https://support.microsoft.com/en-us/windows/privacy/turn-on-app-permissions-for-your-microphone-in-windows)
- Windows N 에디션에서 미디어 기능을 사용할 수 없으면 Microsoft의 Media Feature Pack이 필요합니다. [Microsoft Media Feature Pack 안내](https://support.microsoft.com/en-au/windows/experience/platform-variants/media-feature-pack-for-windows-n)
- 보안 데스크톱, DRM 보호 영상, 일부 보호된 게임 화면은 Windows나 게임의 화면 캡처 제한이 적용됩니다. [Microsoft Desktop Duplication 문서](https://learn.microsoft.com/en-us/windows/win32/direct3ddxgi/desktop-dup-api)

## 6개월 정기 갱신

공식 설치본은 설치일로부터 6개월이 지나면 실행이 종료됩니다(만료 5일 전부터 실행할 때마다 안내 창 표시). 요금은 무료이며 [홈페이지](https://welfarego.co.kr/recorder)에서 최신 설치파일을 받아 다시 설치하면 사용 기간이 새로 시작됩니다. 설치일은 설치 프로그램이 `HKLM\Software\Welfarego\RECORDER\InstallDate`에 기록하며 `src/ExpiryGuard.cs`가 시작 시와 새 녹화를 시작할 때 확인합니다. 녹화 중에는 중단하지 않습니다.

## 소스 빌드와 상업적 이용

Windows PowerShell에서 `scripts\build-app.ps1`을 실행하면 `dist\WelfaregoRecorder.exe`가 생성됩니다. 빌드는 Windows에 설치된 .NET Framework x64 C# 컴파일러를 사용하며 별도로 내려받아야 하는 개발 패키지는 없습니다. 설치파일은 Inno Setup 6으로 `installer/WelfaregoRECORDER.iss`를 컴파일해 만들며 `.github/workflows/build-recorder-setup.yml`이 빌드·검증·GitHub Releases 게시를 자동으로 수행합니다.

실행 파일을 만든 뒤 `WelfaregoRecorder.exe --self-test`로 6개월 만료 규칙과 설정 저장을 점검할 수 있습니다.

- `src/RecorderWindow.cs`는 WinForms 창, 전역 단축키, 트레이 메뉴를 담당합니다.
- `src/RecordingSession.cs`는 화면·오디오를 동기화하고 파일 저장을 관리합니다.
- `src/ScreenCapture.cs`와 `src/WindowCapture.cs`는 DXGI·GDI 모니터/영역 캡처와 Windows 창 캡처를 담당합니다. `src/AudioCapture.cs`와 `src/MediaEncoder.cs`는 WASAPI와 Media Foundation을 연결합니다.
- `src/ExpiryGuard.cs`는 6개월 사용 기간 확인과 안내 창을 담당합니다.

이 프로젝트의 소스는 [0BSD](LICENSE)로 제공되어 상업적 수정과 배포가 가능합니다. 실행 파일은 광고·추적 SDK를 포함하지 않으며 녹화 파일을 로컬에 저장합니다. H.264와 AAC는 Windows 제공 인코더를 사용합니다. 공개 상업 배포 시 대상 국가와 배포 방식에 적용되는 코덱 권리를 확인하세요. [Via LA AVC/H.264 안내](https://www.via-la.com/licensing-programs/avc-h-264/)
