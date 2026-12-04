# Welfarego PLAYER 1.0.0 배포 및 소스 안내

Windows 설치본은 미디어 엔진의 대응 소스를 확인하는 동안 신규 배포를 중단했습니다.

- 1.0.0 설치본과 함께 게시한 웰페어고 앱 소스: https://welfarego.co.kr/player/download/source.zip
- 앱 소스의 Git 태그: https://github.com/BUSTUDY/welfarego/tree/player-v1.0.0/desktop/player
- libmpv 빌드 레시피: https://github.com/shinchiro/mpv-winbuild-cmake/tree/bda10a2816ce9908d419b3f4b564227330457e76
- 내장 DLL에서 식별한 mpv 소스 리비전: https://github.com/mpv-player/mpv/tree/bcde6b93cca4d128d84e1a60d1a6db2cd81c889e
- 내장 DLL에서 식별한 FFmpeg 소스 리비전: https://github.com/FFmpeg/FFmpeg/tree/cd4e96eb314630788b7ff2f9820c395788c023e2
- 문의: sllwe7@gmail.com

기존 설치본의 `libmpv-2.dll`은 위 레시피의 20261111 x86_64 공개 빌드와 SHA-256이 일치합니다. 이 레시피는 FFmpeg를 `--enable-gpl`과 `--enable-version3`으로 설정합니다. 웰페어고 앱 소스 ZIP은 출시 때 게시한 파일이며, 이 DLL의 빌드에 사용된 전체 대응 소스를 포함하지 않습니다.
