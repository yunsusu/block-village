// 블록 마을 Windows 앱(Electron) 빌드
//
// 하는 일 (손으로 만들던 방식과 똑같아요):
//   1. node_modules/electron/dist (Windows용 Electron)를 out/BlockVillage 로 복사하고
//      electron.exe 를 BlockVillage.exe 로 이름만 바꿔요. 기본 앱(default_app.asar)은 빼요.
//   2. resources/app 에 app/ 폴더(main.js, preload.js, icon.png, package.json)를 넣어요.
//   3. resources/app/web 에 게임 화면(../src)을 복사하고, 설치 안내 한 줄만 zip용 문장으로 바꿔요.
//   4. README.txt 를 넣고 out/BlockVillage-win64.zip 으로 묶어요.
//
// 실행: npm ci 뒤에 npm run build
//   Windows가 아닌 곳에서는 Windows용 Electron이 필요해요:
//   npm_config_platform=win32 npm_config_arch=x64 npm ci
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'src');
const dist = path.join(here, 'node_modules', 'electron', 'dist');
const out = path.join(here, 'out');
const appDir = path.join(out, 'BlockVillage');
const res = path.join(appDir, 'resources');
const fail = (m) => { console.error('빌드 실패: ' + m); process.exit(1); };

/* versions: the app, this build tool and the Tauri app must say the same version */
const appPkg = JSON.parse(fs.readFileSync(path.join(here, 'app', 'package.json'), 'utf8'));
const toolPkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
const rootPkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
if (appPkg.version !== rootPkg.version || toolPkg.version !== rootPkg.version)
  fail(`버전이 서로 달라요: app/package.json ${appPkg.version}, electron/package.json ${toolPkg.version}, package.json ${rootPkg.version}`);

/* the Electron that will be shipped must be the Windows build of the pinned version */
if (!fs.existsSync(path.join(dist, 'electron.exe')))
  fail('Windows용 Electron이 없어요. Windows에서 npm ci 를 하거나, npm_config_platform=win32 npm_config_arch=x64 npm ci 로 받아 주세요.');
const want = toolPkg.devDependencies.electron;
const got = fs.readFileSync(path.join(dist, 'version'), 'utf8').trim();
if (got !== want) fail(`Electron 버전이 달라요: 고정 ${want}, 설치됨 ${got}`);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

/* 1. Electron itself, renamed */
fs.cpSync(dist, appDir, { recursive: true });
fs.renameSync(path.join(appDir, 'electron.exe'), path.join(appDir, 'BlockVillage.exe'));
fs.rmSync(path.join(res, 'default_app.asar'), { force: true });

/* 2. the app */
const appOut = path.join(res, 'app');
fs.cpSync(path.join(here, 'app'), appOut, { recursive: true });

/* 3. the game page, shared with the Tauri app; only the install guide line differs */
const web = path.join(appOut, 'web');
fs.mkdirSync(web, { recursive: true });
for (const f of ['index.html', 'config.js', 'platform.js', 'fonts', 'vendor'])
  fs.cpSync(path.join(src, f), path.join(web, f), { recursive: true });
const INSTALL_TAURI = '<li><b>설치 파일 실행</b>BlockVillage_x.x.x_x64-setup.exe를 실행해요. "Windows의 PC 보호" 창이 뜨면 "추가 정보"를 누르고 "실행"을 눌러요. 아직 코드 서명이 없어서 뜨는 안내예요.</li>';
const INSTALL_ZIP = '<li><b>압축 풀고 실행</b>받은 zip의 압축을 풀고 BlockVillage.exe를 실행해요. "Windows의 PC 보호" 창이 뜨면 "추가 정보"를 누르고 "실행"을 눌러요. 체험판이라 서명이 없어서 뜨는 안내예요.</li>';
const idx = path.join(web, 'index.html');
const html = fs.readFileSync(idx, 'utf8');
if (html.split(INSTALL_TAURI).length !== 2) fail('index.html 에서 설치 안내 문장을 정확히 한 번 찾지 못했어요. build.mjs 의 INSTALL_TAURI 를 확인해 주세요.');
fs.writeFileSync(idx, html.replace(INSTALL_TAURI, INSTALL_ZIP));

/* 4. readme and zip (same layout as before: one BlockVillage folder inside the zip) */
fs.copyFileSync(path.join(here, 'dist-readme.txt'), path.join(appDir, 'README.txt'));
const zip = path.join(out, 'BlockVillage-win64.zip');
if (process.platform === 'win32') {
  execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${appDir}' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' });
} else {
  execFileSync('zip', ['-qr', '-X', zip, 'BlockVillage'], { cwd: out, stdio: 'inherit' });
}
console.log(`완료: ${path.relative(here, zip)} (${(fs.statSync(zip).size / 1048576).toFixed(1)}MB, 블록 마을 ${appPkg.version}, Electron ${got})`);
