# Welfarego ZIP

광고·제휴 프로그램·기업 유료 라이선스 걱정 없이 누구나 무료로 사용하는 초경량 Windows 64비트 압축 프로그램입니다.

## 주요 기능
- **공식 7-Zip 26.06 x64 엔진** 기반 초고속 멀티스레드 압축·해제 (`ZIP`, `7Z`, `RAR`, `TAR`, `GZ`, `BZ2`, `XZ`, `ISO`, `CAB`, `ZSTD` 등)
- **윈도우 탐색기 우클릭 메뉴**: `알아서 풀기(스마트 폴더)`, `여기에 풀기`, `폴더에 풀기`, `ZIP으로 바로 압축`, `암호·분할 설정 압축`
- **한글 파일명 깨짐 자동 복구**: 구형 Windows CP949/EUC-KR 코드페이지 전환(`-mcp=949`) 및 macOS NFD 자모 분리 자동 정규화
- **압축 안 풀고 즉시 미리보기**: 사진(PNG/JPG/BMP/GIF/WebP) 및 텍스트·CSV·JSON·로그 바로 보기
- **위험 실행파일 보안 경고**: `.exe`, `.bat`, `.vbs`, `.ps1`, `.scr` 및 이중 확장자(`문서.pdf.exe`) 자동 탐지 배너
- **AES-256 암호 압축 & 이메일 분할 압축** (`10MB` / `20MB` / `100MB` / `700MB`)

## 빌드 방법 (Windows x64)
1. `python desktop/zip/scripts/generate_branding.py`
2. `powershell -File desktop/zip/scripts/build-app.ps1`
3. GitHub Actions: `.github/workflows/build-zip-setup.yml`
