# Welfarego PLAYER

> PLAYER 1.0.0의 Windows 설치본 배포가 일시 중단됐습니다. 기존 앱 소스와 확인된 엔진 정보는 [배포 안내](https://welfarego.co.kr/player) 및 [대응 소스 안내](legal/SOURCE-OFFER.md)를 참조하세요.


G사 플레이어 대신 빠르고 가볍게 쓰는 **초경량 4K GPU 가속 · 기업/개인 상업적 무료** Windows 64비트 동영상·음악 플레이어입니다. (요금은 무료이며, 보안·오류 수정 반영을 위해 6개월마다 홈페이지에서 최신 무료 버전 재설치가 필요합니다.)

## 주요 기능
- **`libmpv` + FFmpeg 내장**: 별도 코덱 설치 없이 `MP4`, `MKV`, `AVI`, `WMV`, `MOV`, `TS`, `FLV`, `WebM`, `HEVC(H.265)`, `AV1`, `MP3`, `FLAC`, `M4A`, `WAV`, `OGG` 전부 재생
- **초경량 GPU 하드웨어 가속 (`D3D11 / DXVA2`)**: 저사양 업무 PC에서도 4K 영상 부드럽게 재생
- **한국어 자막 완벽 지원**: `SMI`(CP949/EUC-KR 깨짐 자동 복구 + UTF-8 SRT 자동 변환), `SRT`, `ASS`, `VTT`, 내장 MKV 자막 + 싱크 0.1초 조절 + 글씨 크기 조절
- **실무·학습 편의 기능**: 소리 **최대 300% 증폭**, 0.25x~4.0x 배속(음정 유지), **A-B 구간 반복**, 90도 화면 회전, 밝기·대비·채도 보정, 순간 고화질 캡처(PNG), 항상 위 고정, 이어보기 자동 기억, 재생목록 사이드바
- **G사·P사 플레이어 호환 단축키** 기본 지원

## 빌드 방법 (Windows x64)
1. `python desktop/player/scripts/generate_branding.py`
2. `powershell -File desktop/player/scripts/build-app.ps1`
3. GitHub Actions: `.github/workflows/build-player-setup.yml`
