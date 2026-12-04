# Welfarego PLAYER 2.0.0

**순수 MIT 오픈소스 · 외부 코덱 0개 · Windows OS 내장 미디어 엔진(Windows Media Foundation)** 기반의 초경량 Windows 10·11 64비트 동영상·음악 플레이어입니다.

별도의 외부 코덱(FFmpeg·libmpv 등)을 배포 파일에 포함하지 않으므로 코덱 특허나 GPL 대응 소스 부담 없이 개인·영리 기업·소상공인·학교·공공기관·사회복지시설 누구나 상업적 무료로 사용할 수 있습니다.

## 주요 기능
- **Windows OS 내장 미디어 엔진(Media Foundation)**: 외부 코덱 DLL 0개, 초경량 설치(~1.5MB), `MP4`, `MOV`, `M4V`, `WMV`, `AVI`, `MP3`, `M4A`, `WAV`, `WMA`, `AAC` 등 Windows 기본 포맷 즉시 재생 및 Windows에 설치된 공식 시스템 코덱(HEVC·AV1·VP9·MKV 등) 자동 연동
- **선명한 한국어 자막 오버레이 엔진**: `SMI`(CP949/EUC-KR 깨짐 자동 복구), `SRT`, `VTT`, `ASS/SSA` 자막 자동 불러오기 + 싱크 ±0.1초 조절 + 글자 크기 조절 + 표시 전환(`Alt+H`)
- **실무·학습 편의 기능**: `0.25x`~`4.0x` 배속 재생, **A-B 구간 반복**(`[`, `]`, `\`), **90° 화면 회전**, 좌우 반전, 화면 맞춤/채움 전환, 현재 프레임 **PNG 즉시 캡처**, 항상 위 고정(`Ctrl+T`), 이어보기 자동 기억, 재생목록 사이드바(`L`)
- **친숙한 단축키 기본 지원**: G사·P사 플레이어와 유사한 직관적 키보드 단축키
- **6개월 정기 갱신 안내**: 공식 설치본은 설치 후 6개월이 지나면 실행이 종료되며, 만료 5일 전부터 안내 팝업이 표시되고 홈페이지에서 최신 무료 버전을 다시 설치해 계속 이용할 수 있습니다. (MIT 라이선스가 우선 적용됩니다.)

## 빌드 방법 (Windows x64)
1. `python desktop/player/scripts/generate_branding.py`
2. `python desktop/player/scripts/verify_compliance.py`
3. `powershell -File desktop/player/scripts/build-app.ps1`
4. GitHub Actions: `.github/workflows/build-player-setup.yml`

> 참고: 이전 1.0.0(배포 중단판)의 레거시 앱 소스와 GPLv3 고지는 `legacy/` 디렉터리 및 `/player/download/legacy-1.0.0-source.zip`에 별도 보존합니다.
