# electron/ — 블록 마을 Windows 앱(zip)

| 파일 | 하는 일 |
| --- | --- |
| `app/main.js` | 창(일반 창 / 작업표시줄 위 투명 창), 트레이, 알림, 자동 실행, 휴지통·날씨용 명령 |
| `app/preload.js` | 화면에 Tauri와 같은 모양의 `window.__TAURI__` 를 만들어 줘요(`src/platform.js` 가 이걸 써요) |
| `app/package.json` | 앱 이름과 버전. `name`, `productName` 은 저장 위치와 이어져 있어서 바꾸지 않아요 |
| `app/icon.png` | 트레이·창 아이콘 |
| `dist-readme.txt` | zip 안에 들어가는 README.txt |
| `build.mjs` | zip을 만드는 스크립트 |
| `package.json`, `package-lock.json` | 빌드에 쓰는 Electron 버전 고정 |

만들기: `npm ci` → `npm run build` → `out/BlockVillage-win64.zip`
게임 화면(`../src`)은 복사해서 쓰고, 설치 안내 한 줄만 바꿔요.
