# welfarego

[welfarego.co.kr](https://welfarego.co.kr) — **개인·기업·기관 누구나 상업적 무료로 쓰는 Windows PC 프로그램(Welfarego OFFICE·ZIP·PLAYER·화면녹화기·Writer), 브라우저 AI 편집 도구 및 2026 주·야간보호시설·지역아동센터 실무 포털** 저장소입니다.
파일 변환, 한글 문서 편집, 사진 편집(AI), 영상 편집은 자체 호스팅한 상업적 이용 가능 오픈소스 브라우저 도구(MIT·Apache-2.0)로 처리하며, Windows 설치형 프로그램(`Welfarego OFFICE`, `Welfarego ZIP`, `Welfarego PLAYER 2.0`, `화면녹화기`, `Welfarego Writer`)은 GitHub Actions(`windows-2022`) + Inno Setup 6으로 자동 빌드·검증하여 GitHub Releases로 배포합니다. (`Welfarego OFFICE`·`Welfarego ZIP`·`Welfarego PLAYER`·`화면녹화기` 설치본은 설치 후 6개월 경과 시 실행이 종료되며 무료 재설치로 계속 사용할 수 있습니다.)

## 주요 서비스 및 경로

| 서비스 | 경로 | 제공 내용 |
| --- | --- | --- |
| 서비스 홈 | `/` | 무료 PC 프로그램·AI 편집·문서·시설 매뉴얼 통합 디렉터리 |
| 무료 오피스 다운로드 | `/office` | 개인·기업·기관 상업적 무료 오피스(`Welfarego OFFICE`, MPL-2.0 · LibreOffice 26.8.3 기반) 설치 안내, 웹 리본 UI 체험(`/office/preview`), 오픈소스 라이선스 안내서 발급(`/office/license-certificate`), 버전별 소스 ZIP |
| 무료 압축 프로그램 | `/zip` | A사·B사 압축 프로그램 대체 초경량 Windows x64 무료 압축 프로그램(`Welfarego ZIP`, MPL-2.0 + 공식 7-Zip 26.06 LGPL-2.1+) 설치파일(`.exe`), 탐색기 우클릭 알아서 풀기, 한글 깨짐 복구, 오픈소스 라이선스 안내서 발급(`/zip/license-certificate`), 소스 ZIP |
| 무료 동영상 플레이어 | `/player` | MIT 오픈소스 기반 Windows x64 초경량 무료 동영상 플레이어(`Welfarego PLAYER 2.0`, 약 2MB 단독 설치) 설치파일(`.exe`), SMI·SRT·VTT·ASS 한글 자막 복구·오버레이, 0.25~4.0배속, A-B 반복, 90° 회전·PNG 캡처, 오픈소스 라이선스 안내서 발급(`/player/license-certificate`), 전체 MIT 소스 ZIP |
| 무료 화면녹화기 | `/recorder` | 0BSD 오픈소스 Windows x64 무료 화면·게임 녹화 프로그램(`화면녹화기 1.2`) 설치파일(`.exe`), 모니터·특정 창·지정 영역 녹화, PC 소리+마이크 동시 녹음, 480p~4K·30~120fps MP4 저장, 전역 단축키, 오픈소스 라이선스 안내서 발급(`/recorder/license-certificate`), 전체 0BSD 소스 ZIP |
| 사진 편집 | `/photo` | 여러 장 불러오기·AI 얼굴 일괄 인식·일괄 모자이크/스티커/필터/크기/회전/워터마크/누끼 변경·ZIP 저장(fflate MIT), 원클릭 AI 투명 배경 PNG(MODNet·U²-Net·MediaPipe Apache-2.0, ONNX Runtime Web MIT), 그림판 전체 기능, AI 동안·주름 보정 |
| 영상 편집 | `/video` | 멀티트랙 타임라인, AI 한국어 자동 자막(Whisper MIT/Apache-2.0), AI 영상 인물 누끼·배경 흐림·얼굴 모자이크, 클립 애니메이션·마스크·크롭·속도 곡선·오디오 분리·정지화면·키프레임, 워터마크 없는 MP4·WebM 내보내기 |
| 고급 디자인 편집실 | `/design` | miniPaint(MIT) 레이어 사진 편집, SVGEdit(MIT) 벡터 편집 |
| 브라우저 PDF 편집기 | `/pdf` | PDF.js(Apache-2.0)·pdf-lib(MIT)·fflate(MIT) 기반 PDF 합치기·분할·회전·순서 변경·한글 텍스트·화이트아웃·개인정보 가리기·전자서명/도장·워터마크·쪽 번호 |
| 브라우저 파일 변환 | `/convert` | PDF.js(Apache-2.0)·pdf-lib(MIT)·fflate(MIT) 기반 PDF·JPEG·PNG 브라우저 변환 |
| 한글 문서 편집 | `/writer` | rHWP 0.9.1(MIT) 기반 브라우저 HWP·HWPX 편집 및 `Welfarego Writer` Windows 64비트 설치판(`.exe`)·대응 소스 제공 |
| 주·야간보호시설 실무 홈 | `/daycare` | 4대 핵심 실무 포털 안내, 실시간 4대 영역 모의 점수·서류 점검률, 주요 서식 바로받기 |
| 주·야간보호 평가매뉴얼 | `/evaluation` | 2026 공단 36개 평가지표(100점) 전체 해설, A등급 자가진단·연동 감점 자동잠금, 주기별 실무 일정 34건, 면담·시연 대비 18건, 표본 수 계산기 |
| 주·야간보호 운영매뉴얼 | `/operations` | 2026 최신 고시 수가표·본인부담금/월한도액 계산기, 법정 인력배치·48.6% 의무 인건비 진단기, 장기근속장려금, 입소~30일 SOP, 법정교육 10종, 현지조사 예방 8선 |
| 최신 서식자료실 (주·야간보호) | `/forms` | 법정 별지 4종 + 2026 평가 필수 표준서식 16종 (총 20종, 기관명·기관기호 자동 기입 후 `HWPX`·`DOCX`·`XLSX`·일괄 `ZIP`·A4 인쇄 제공) |
| 지역아동센터 실무 홈 | `/childcenter` | 제5기 평가·2026 사업안내 운영매뉴얼·실무 자동화 4종·표준서식 20종 통합 포털 |
| 지역아동센터 평가매뉴얼 | `/childcenter/evaluation` | 아동권리보장원 제5기(2024~2026) 4개 영역 17개 지표(100점) 해설, 통과·컨설팅 자가진단, 주기별 실무 일정 26건, 면담·현장점검 대비 12건 |
| 지역아동센터 운영매뉴얼 | `/childcenter/operations` | 보건복지부 2026 지원 사업안내 인건비·운영비·급식비 계산기, 25인+ 법정인력·전용면적·우선돌봄 50% 시뮬레이터, 10대 개정사항, 의무교육 12종, 지도점검 예방 8선 |
| 지역아동센터 실무 자동화 | `/childcenter/tools` | 우선돌봄 비율·인력 판정기, 아동 관찰·상담·프로그램 문구 생성기, 2026 급식비 정산 달력, 안전한 귀가·통학버스 일지 |
| 지역아동센터 서식자료실 | `/childcenter/forms` | 2026 지역아동센터 필수 표준서식 20종 (센터명 자동 기입 `HWPX`·`DOCX`·`XLSX`·A4 인쇄·일괄 `ZIP`) |
| 포털·출처·개인정보 안내 | `/about` | 공식 법령·고시 출처 목록, 오픈소스 라이선스, 로컬 저장 안내, 저작권·면책 안내 |

- 기존 `/daycare/evaluation`, `/daycare/operations`, `/daycare/forms` 경로는 각각 `/evaluation`, `/operations`, `/forms`로 `301` 영구 리다이렉트합니다.
- **Welfarego OFFICE** 원본은 [`office/`](office/README.md), **Welfarego ZIP** 원본은 [`desktop/zip/`](desktop/zip/README.md), **Welfarego PLAYER 2.0** 원본은 [`desktop/player/`](desktop/player/README.md), **화면녹화기** 원본은 [`desktop/recorder/`](desktop/recorder/README.md), **Welfarego Writer** 원본은 [`desktop/writer/`](desktop/writer/README.md)에 공개되어 있습니다.

## 로컬 실행

별도 DB나 외부 API 키 없이 실행됩니다.

```sh
pip install -r requirements.txt
gunicorn welfare_app:app
```

개발 환경에서는 `python welfare_app.py`로 실행합니다(기본 포트 `5001`, 환경변수 `PORT`로 변경 가능).

## Render 배포 설정

- Repository: `https://github.com/BUSTUDY/welfarego`
- Branch: `main`
- Root Directory: 비워 둠
- Build Command: `pip install -r requirements.txt`
- Start Command: `gunicorn welfare_app:app`
- Health Check Path: `/healthz`

선택 환경변수:
- `WELFARE_SITE_BASE`: 기본값 `https://welfarego.co.kr`
- `WELFAREGO_OFFICE_EXE_URL` / `WELFAREGO_OFFICE_MSI_URL`: 자체 빌드한 Welfarego OFFICE 설치 파일 직접 URL이 준비되면 설정합니다(미설정 시 LibreOffice 26.2 한국어 공식 다운로드 페이지로 안내).

## 광고 차단 및 검색 설정

- `/ads.txt`는 `410 Gone`으로 응답합니다.
- canonical, Open Graph 및 JSON-LD 구조화 데이터는 `SITE_BASE` 도메인을 사용합니다.
- `robots_welfare.txt`, `llms_welfare.txt`, `/sitemap.xml`을 독립 제공합니다.

## 검증

```sh
python -m unittest discover -s tests -v
```

## 브라우저 도구 배포본

`static/rhwp`와 `static/workspace-vendor`에는 검증된 브라우저 배포본과 고지가 포함됩니다. 일반 서버 배포는 Python만 필요합니다. 버전을 바꿀 때는 Linux에서 Node 24, Python 3, Git, rsync를 준비하고 `bash scripts/web-assets/build.sh`로 재생성합니다.
