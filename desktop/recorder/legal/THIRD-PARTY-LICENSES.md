# 화면녹화기 1.2.0 구성요소 및 라이선스 목록

| 구성요소 | 버전 | 라이선스 | 용도 | 출처 |
|---|---|---|---|---|
| 화면녹화기 UI · 캡처 · 인코딩 · 설치 스크립트 | 1.2.0 | 0BSD (Zero-Clause BSD) | WinForms UI, 화면·창·영역 캡처, 오디오 믹싱, MP4 저장, 6개월 갱신 안내 | https://github.com/BUSTUDY/welfarego |
| DXGI · Windows.Graphics.Capture · WASAPI · Media Foundation · .NET Framework 4.x | Windows 10/11 OS 기본 내장 | Microsoft Windows OS 구성요소 (미동봉) | 화면 캡처, 소리 녹음, H.264/AAC 인코딩 (사용자 Windows PC 내장 API 호출) | Microsoft Windows |
| Inno Setup (설치기 빌드 도구) | 6.x | Inno Setup License (Modified BSD) | Windows x64 설치/제거 패키지 생성 | https://jrsoftware.org/isinfo.php |

> **코덱 안내**: H.264·AAC는 Windows가 제공하는 인코더를 호출하며 별도 코덱 바이너리를 동봉하지 않습니다. 녹화 영상을 공개 상업 배포할 때는 대상 국가와 배포 방식에 적용되는 코덱 권리 조건을 확인하세요.
