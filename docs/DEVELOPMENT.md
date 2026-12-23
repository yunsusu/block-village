# 블록 마을 개발·배포 안내

> 게임 소개와 다운로드는 [README](../README.md)를 보세요. 이 문서는 직접 빌드하거나 릴리스를 내는 사람을 위한 안내예요.

저장소: <https://github.com/yunsusu/block-village> · 만든 사람: yunsusu

작업표시줄 위에 사는 블록 마을이에요. 휴지통에 버린 파일을 주민들이 하나씩 가져가 연구하고, 기술을 발견하고, 알아서 마을을 지어요. 실제 날씨를 따라 비와 눈이 내리고, 다른 사람이 키운 마을을 갤러리에서 구경하고 응원할 수 있어요.

이 폴더를 GitHub에 올리면 GitHub가 Windows 설치 파일(`.exe`)을 자동으로 만들어 줘요. 아래 순서대로 한 번만 설정하면 돼요.

---

## 1. Supabase 만들기 (갤러리용, 무료)

갤러리 없이 혼자 쓰는 앱만 먼저 만들고 싶다면 이 단계는 건너뛰어도 돼요.

1. <https://supabase.com> 에 가입하고 **New project** 를 만들어요. 지역은 `Northeast Asia (Seoul)` 을 고르면 빨라요.
2. 왼쪽 메뉴 **SQL Editor** 를 열고, 이 폴더의 `supabase/schema.sql` 내용을 통째로 붙여넣은 뒤 **Run** 을 눌러요.
   - 이미 예전에 실행했다면, 놀러가기 기능용으로 `supabase/visits.sql` 만 한 번 더 실행하면 돼요.
   - 패치 내역 탭용으로 `supabase/patch_notes.sql` 도 한 번 실행해요. 새 버전을 낼 때는 Table Editor의 `patch_notes` 표에 한 줄 추가하면 앱에 바로 보여요(version: `0.1.48`, body: 한 줄에 한 항목, visible: 체크).
   - 패치 내역은 세 곳에서 모여요: 앱에 들어 있는 기본 목록 < 깃허브 릴리스 설명 < `patch_notes` 표. 그래서 릴리스할 때 **설명란에 한 줄에 하나씩** 적기만 해도 앱 패치 내역에 떠요. 표에 같은 버전이 있으면 표 내용이 이기고, 표에서 visible 체크를 빼면 그 버전은 어디서 왔든 숨겨요.

> **테스트판(exe, Electron)과 본판(Tauri)의 차이**: 테스트판은 작업표시줄 자동 숨기기를 마우스 위치로만 짐작하고(본판은 윈도우에 직접 물어봐요), 새 버전 알림·자동 업데이트가 없어요. 작업표시줄 관련 확인은 본판으로 해 주세요.
3. **Authentication → Sign In / Providers** 에서 **Allow anonymous sign-ins** 를 켜요. 설치한 앱마다 익명 아이디가 하나씩 생기고, 그 아이디로 자기 마을만 고칠 수 있어요.
4. 주소와 공개 키를 복사해 둬요. 프로젝트 화면 위쪽의 **Connect** 버튼을 누르면 둘 다 보여요. 주소창 끝에 `?showConnect=true` 를 붙여도 열려요.
   - `Project URL` (예: `https://abcd1234.supabase.co`). 주소창의 `dashboard/project/abcd1234` 에서 뒤의 글자로 직접 만들어도 돼요.
   - 공개 키: `sb_publishable_...` (새 방식) 또는 `anon` `public` 키 `eyJ...` (예전 방식). 둘 다 **Settings → API Keys** 에 있어요. "Create new API keys" 버튼만 보이면 눌러서 만들면 돼요.

공개 키는 앱 안에 들어가는 키라서 남이 봐도 괜찮아요. 데이터는 `schema.sql` 의 규칙이 지켜요. 누구나 읽을 수 있고, 자기 줄만 만들고 고치고 지울 수 있어요. 반대로 `service_role` 키와 `sb_secret_...` 키는 절대 어디에도 넣지 마세요.

> 이 저장소의 `src/config.js` 에는 이미 테스트용 Supabase 주소와 공개 키가 들어 있어요. GitHub Secrets를 넣으면 빌드할 때 그 값으로 바뀌고, 넣지 않으면 이 파일 그대로 빌드돼요.

## 2. GitHub에 올리기

1. GitHub에서 새 저장소를 만들어요. 이름은 예를 들어 `block-village` 로 해요.
2. 이 폴더의 모든 파일을 올려요. 웹에서 **Add file → Upload files** 로 끌어다 놓아도 되고, git을 쓰셔도 돼요. `.github` 폴더도 꼭 함께 올려야 해요. 웹에서 끌어다 놓으면 점(.)으로 시작하는 폴더는 빠지니, 그때는 `.github/workflows/` 안의 파일을 **Add file → Create new file**로 직접 만들어 붙여 넣어요.
3. 저장소의 **Settings → Secrets and variables → Actions → New repository secret** 에서 두 개를 추가해요.
   - `SUPABASE_URL` : 1단계에서 복사한 Project URL
   - `SUPABASE_ANON_KEY` : 1단계에서 복사한 공개 키 (`sb_publishable_...` 또는 `eyJ...`)

   비밀값을 넣어 두면 빌드할 때 `src/config.js` 가 자동으로 채워져요. 넣지 않으면 갤러리 없이 빌드돼요.

## 3. 설치 파일 만들기

**바로 받아 보고 싶을 때**
**Actions** 탭 → **build-windows** → **Run workflow** 를 눌러요. 10~15분쯤 걸려요. 끝나면 그 실행 화면 아래 **Artifacts** 에서 `BlockVillage-setup` 을 내려받아요.

**사람들에게 배포할 때**
저장소 오른쪽 **Releases → Draft a new release** 에서 태그 칸에 새 태그(예: `v0.1.1`, 이름은 자유)를 적고 **Create new tag on publish** 를 고른 뒤 **Publish release** 를 눌러요. 릴리스가 공개되는 순간 빌드가 시작되고, 10~15분 뒤 그 릴리스에 설치 파일이 붙어요. (태그만 올리고 릴리스를 만들지 않으면 빌드되지 않아요.)

설치 파일은 두 개가 붙어요. 버전이 들어간 `블록 마을_0.1.0_x64-setup.exe` 와, 이름이 고정된 복사본 `BlockVillage-setup.exe` 예요. 고정된 쪽 덕분에 아래 링크는 **누르면 바로 최신 exe가 받아지고**, 새 버전을 내도 바뀌지 않아요. 로그인도 필요 없어요. 사람들에게는 이 링크 하나만 주면 돼요.

```
https://github.com/yunsusu/block-village/releases/latest/download/BlockVillage-setup.exe
```

(Actions 화면의 **Artifacts** 는 저장소 주인 확인용이에요. 로그인이 필요하고 zip으로 받아져서 남에게 주기에는 맞지 않아요.)

새 버전을 낼 때는 `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `package.json`, `electron/package.json`, `electron/app/package.json` 다섯 곳의 `version` 을 올리고 새 태그를 붙여요. 다섯 곳이 다르면 Windows 앱(zip) 빌드가 멈춰요.

**태그는 앱 버전과 똑같이** 달아 주세요(앱 버전이 `0.2.9`면 태그는 `v0.2.9`). 앱은 최신 릴리스의 태그 번호로 새 버전을 판단해서, 번호가 다르면 알림이 뜨지 않거나 잘못 떠요.


## 3-0. Windows 앱(zip, Electron) 만들기

설치 없이 압축만 풀어 쓰는 `BlockVillage-win64.zip` 도 같은 방식으로 만들어져요. 소스는 `electron/` 폴더예요.

- 릴리스를 Publish하면 **build-electron** 이 zip을 만들어 같은 릴리스에 붙여요. Actions 탭에서 직접 실행하면 **Artifacts** 에 `BlockVillage-win64` 로 올라가요.
- 게임 화면은 `src/` 를 그대로 써요. 빌드할 때 설치 안내 한 줄만 zip용 문장으로 바꿔요.
- Electron 버전은 `electron/package.json` 에 고정돼 있어요(지금 33.2.1).
- 내 컴퓨터에서 만들 때: `cd electron` → `npm ci` → `npm run build` → `electron/out/BlockVillage-win64.zip`. Windows가 아닌 곳에서는 `npm_config_platform=win32 npm_config_arch=x64 npm ci` 로 받아요.
- `electron/app/package.json` 의 `name` 과 `productName` 은 바꾸지 마세요. 바꾸면 Windows가 마을 기록을 다른 폴더에서 찾을 수 있어요.

## 3-1. 웹 버전 올리기 (GitHub Pages, 선택)

같은 게임을 웹사이트로도 열 수 있어요. 웹 버전과 exe 앱이 **같은 Supabase 갤러리**를 써서, 어디서 등록하든 서로의 마을이 보여요. 웹에서는 휴지통 감시 대신 파일을 끌어다 놓아 체험하고, 다운로드 메뉴에 설치 파일 받기 버튼이 나와요.

1. 저장소 **Settings → Pages** 에서 **Source** 를 **GitHub Actions** 로 바꿔요. 저장소가 공개(Public)여야 무료로 쓸 수 있어요.
2. **Actions → pages → Run workflow** 를 눌러요. 그다음부터는 `src/` 를 고쳐 올릴 때마다 자동으로 다시 올라가요.
3. 1~2분 뒤 `https://<GitHub 아이디>.github.io/<저장소 이름>/` 에서 열려요. 이 저장소라면 <https://yunsusu.github.io/block-village/> 예요.

## 4. 설치하고 쓰기

1. `블록 마을_0.1.0_x64-setup.exe` 를 실행해요.
   - "Windows의 PC 보호" 창이 뜨면 **추가 정보 → 실행** 을 눌러요. 코드 서명이 없는 앱이라서 뜨는 안내예요.
2. 앱을 열면 휴지통 감시가 바로 켜져요. 그때 이미 휴지통에 있던 파일은 건너뛰고, 그 뒤로 버리는 파일부터 연구해요.
3. **데스크탑 연결 → 작업표시줄 위로 올리기** 를 누르면 마을이 투명한 띠가 되어 작업표시줄 바로 위에 떠요.
   - 빈 곳은 클릭이 뒤로 통과해요. 주민, 건물, 오른쪽 아래 버튼만 눌려요.
   - 창을 닫아도 시스템 트레이에 남아 있어요. 완전히 끄려면 트레이 아이콘 → **블록 마을 끝내기** 를 눌러요.
4. **날씨** 칸에 동네 이름을 적고, **설정 → 윈도우 시작 시 실행** 을 켜 두면 끝이에요.

## 5. 직접 빌드하기 (선택)

내 컴퓨터에서 바로 고쳐 보며 실행하고 싶을 때만 필요해요.

1. [Node.js 22](https://nodejs.org) 와 [Rust](https://rustup.rs) 를 설치해요. Windows에서는 Rust 설치 중에 "Visual Studio C++ Build Tools" 설치도 함께 해요.
2. 이 폴더에서 다음을 실행해요.

```
npm install
npm run dev      # 개발용으로 실행
npm run build    # 설치 파일 만들기 → src-tauri/target/release/bundle/nsis/
```

---

## 폴더 구조

| 위치 | 내용 |
|---|---|
| `src/index.html` | 마을 전체(게임, 그림, 화면). 웹 버전과 같은 코드예요 |
| `src/platform.js` | 페이지가 쓰는 기능을 Windows 앱과 Supabase에 연결하는 부분 |
| `src/config.js` | Supabase 주소와 키, 릴리스 주소 |
| `src/fonts/` | 갈무리 픽셀 글꼴 (SIL OFL 1.1) |
| `src/vendor/supabase.js` | Supabase 클라이언트 2.119.2 (MIT) |
| `src-tauri/src/lib.rs` | 휴지통 기록 읽기, 작업 영역, 커서 위치 같은 Windows 기능 |
| `src-tauri/tauri.conf.json` | 앱 이름, 창, 설치 파일 설정 |
| `supabase/schema.sql` | 갤러리 데이터베이스와 보안 규칙 |
| `supabase/patch_notes.sql` | 패치 내역 표와 보안 규칙(읽기만 공개), 지금까지의 내역 |
| `.github/workflows/build-windows.yml` | 설치 파일을 만드는 자동 빌드 |
| `.github/workflows/pages.yml` | 웹 버전을 GitHub Pages에 올리는 자동 배포 |

## 개인정보와 안전

- 파일 내용은 열지 않아요. 휴지통의 `$I` 기록(원래 이름, 크기, 지운 시각)과 `$R` 항목의 수정 날짜만 읽어요.
- 앱은 어떤 파일도 지우거나 바꾸지 않아요. 쓰는 파일은 마을 저장 파일 `%USERPROFILE%\.block-village.json` 하나뿐이고, 이 제한은 앱 코드(`fs_write_text`)에 박혀 있어요.
- 실행하는 프로그램은 `whoami`(휴지통 폴더 찾기)와 `curl.exe`(날씨 받기) 두 개로 제한돼 있어요.
- 인터넷으로 나가는 것
  - 날씨 서비스(Open-Meteo): 동네 이름과 좌표
  - 갤러리(Supabase): 공개를 눌렀을 때만 마을 모습, 시대, 주민 수, 연구한 파일 수와 용량
  - 파일 이름은 컴퓨터 밖으로 나가지 않아요.

## 알아두실 점

- **코드 서명**: 서명이 없으면 설치할 때 SmartScreen 경고가 떠요. 인증서를 사서 서명하면 사라지는데, 1년에 수십만 원 정도 들어요.
- **새 버전 알림**: 앱이 켜질 때와 6시간마다 GitHub의 최신 릴리스를 확인해서, 더 높은 버전이 있으면 알려 주고 설치 파일을 바로 받게 해 줘요. 자동 설치는 아직 없어요. 마을 기록은 새로 설치해도 그대로 남아요.
- **익명 계정 남용 방지**: 사람이 많아지면 Supabase의 CAPTCHA 설정(Authentication → Attack Protection)을 켜는 걸 권해요.
- 마인크래프트의 텍스처, 캐릭터, 소리는 쓰지 않았어요. 모든 그림은 이 프로젝트에서 새로 그린 거예요.
