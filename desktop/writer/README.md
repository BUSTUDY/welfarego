# Welfarego Writer 1.0.0

Welfarego Writer는 자체 호스팅한 rHWP 편집기를 Windows 64비트 앱으로 제공합니다. Windows 10 또는 11에서 실행합니다. 메뉴에서 HWP·HWPX 문서를 열고 다른 이름으로 저장할 수 있습니다. 문서는 PC에서 처리합니다. WebView2가 설치돼 있으면 인터넷 연결 없이 사용할 수 있습니다.

## 문서 형식 및 상표 안내

본 제품은 한컴의 HWP 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.

Welfarego Writer는 웰페어고가 배포하는 독립 프로그램입니다. HWP·HWPX는 호환 파일 형식을 표시합니다. 한컴의 문서 형식 공개 조건은 https://www.hancom.com/support/downloadCenter/hwpOwpml 에서 확인할 수 있습니다.

## 출처와 라이선스

- 웰페어고 Windows 실행부 및 설치 설정: 이 배포본의 소스 ZIP 안 `desktop/writer` 참조. 라이선스는 `LICENSE`입니다.
- rHWP Studio 및 코어 0.9.1: MIT. 소스 https://github.com/edwardkim/rhwp/tree/981ce66b4183b13c1a3b5907e04a8969c8c42034. 편집기 구성요소와 글꼴 고지는 설치 폴더 `editor/static/rhwp/notices`, `editor/static/rhwp/fonts/licenses`에 있습니다.
- Microsoft WebView2 SDK 1.0.4370.26: 설치 폴더 `licenses`에 SDK 약관과 고지를 동봉합니다. Windows의 WebView2 Runtime을 사용합니다. Runtime이 없으면 설치 프로그램이 Microsoft 공식 Evergreen 부트스트래퍼를 시작합니다.
- Inno Setup 설치기: https://jrsoftware.org/files/is/license.txt
