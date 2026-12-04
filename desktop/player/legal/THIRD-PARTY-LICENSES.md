# Welfarego PLAYER 서드파티 오픈소스 라이선스 목록

| 구성요소 | 버전 / 태그 | 라이선스 | 용도 | 출처 |
|---|---|---|---|---|
| Welfarego PLAYER UI & Installer | 1.0.0 | GPL-2.0-or-later | 한국어 다크 시네마 WPF UI, SMI→SRT CP949 복구기, 이어보기, 단축키 | https://github.com/BUSTUDY/welfarego |
| libmpv (`libmpv-2.dll`) | 20261111 (`git-bcde6b93cc`) | GPL 빌드 · 내장 FFmpeg에 GPLv3 조건 적용 | 초경량 GPU 하드웨어 가속(D3D11) 미디어 재생 코어 | https://github.com/mpv-player/mpv |
| FFmpeg (libmpv 내장) | 20261111 build | GPL-3.0-or-later · `--enable-gpl`과 `--enable-version3` | MP4·MKV·AVI·WMV·MOV·HEVC·AV1·FLAC·MP3 통합 코덱 | https://github.com/FFmpeg/FFmpeg |
| libass / dav1d / libplacebo | 20261111 build | ISC / BSD-2-Clause / LGPL-2.1+ | 고품질 ASS/SRT 자막 렌더링 및 AV1 고속 디코딩 | https://github.com/shinchiro/mpv-winbuild-cmake |
| Khronos Vulkan-Loader (`vulkan-1.dll`) | vulkan-sdk-1.4.363.0 | Apache-2.0 | 구형 업무 PC 포함 모든 Windows에서 libmpv DLL 로드 호환성 보장 | https://github.com/KhronosGroup/Vulkan-Loader |
| Inno Setup (설치기 컴파일러) | 6.x | Inno Setup License (Modified BSD) | Windows x64 설치/제거 패키지 생성 | https://jrsoftware.org/isinfo.php |

1.0.0 설치본의 배포는 미디어 엔진 전체의 대응 소스를 확인할 때까지 보류합니다. GPLv3 전문은 [GPL-3.0.txt](GPL-3.0.txt), 확인한 소스와 상위 빌드 정보는 [SOURCE-OFFER.md](SOURCE-OFFER.md)에 있습니다.
