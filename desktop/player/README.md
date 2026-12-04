# Welfarego PLAYER (신규 배포 중단)

> PLAYER 1.0.0의 Windows 설치본 배포가 일시 중단됐습니다. 기존 앱 소스와 확인된 엔진 정보는 [배포 안내](https://welfarego.co.kr/player) 및 [대응 소스 안내](legal/SOURCE-OFFER.md)를 참조하세요.

- 기존 1.0.0 설치본은 `shinchiro/mpv-winbuild-cmake` 기반 `libmpv-2.dll`(FFmpeg `--enable-gpl --enable-version3` 포함)을 번들했습니다.
- 전체 대응 소스 확보 및 멀티미디어 코덱 특허·라이선스 검토가 완료되기 전까지 `.github/workflows/build-player-setup.yml`의 빌드·배포는 비활성화(`if: false`) 상태를 유지합니다.
- 기존판과 함께 게시했던 웰페어고 앱 소스 아카이브는 `legacy/WelfaregoPLAYER_1.0.0_Source.zip` 및 `https://welfarego.co.kr/player/download/source.zip`에서 계속 내려받을 수 있습니다.
