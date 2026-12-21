// 블록 마을 체험판 (Electron). The village page in ./web is the same as the Tauri app's;
// preload.js gives it the small "Tauri-like" API that web/platform.js expects.
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, Notification, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

app.setName('BlockVillage');
// keep drawing when another window (a screen capture overlay, a full-screen app) covers the village for a moment;
// otherwise Chromium stops painting the hidden window and the village flashes when it comes back
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.setAppUserModelId('com.blockvillage.trial');
if (!app.requestSingleInstanceLock()) { app.quit(); }

const ICON = path.join(__dirname, 'icon.png');
let win = null, mode = 'normal', tray = null, quitting = false;

function expand(p) {
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(app.getPath('home'), p.slice(2));
  return p;
}

const MODEF = () => path.join(app.getPath('userData'), 'bv-mode.txt');
function lastMode() { try { return fs.readFileSync(MODEF(), 'utf8').trim() === 'overlay' ? 'overlay' : 'normal'; } catch (e) { return 'normal'; } }
function createWindow(m) {
  const old = win;
  mode = m;
  try { fs.writeFileSync(MODEF(), m); } catch (e) { /* not important */ }
  const overlay = m === 'overlay';
  const wa = screen.getPrimaryDisplay().workArea;
  const opts = overlay
    ? { x: wa.x, y: wa.y, width: wa.width, height: wa.height, frame: false, transparent: true, alwaysOnTop: true,
        skipTaskbar: true, resizable: false, hasShadow: false, backgroundColor: '#00000000' }
    : { width: 1080, height: 800, minWidth: 420, minHeight: 200, frame: true, transparent: false, backgroundColor: '#e4e6df', center: true };
  win = new BrowserWindow({
    ...opts,
    title: '블록 마을',
    icon: ICON,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      additionalArguments: [overlay ? '--bv-overlay=1' : '--bv-overlay=0'],
    },
  });
  if (overlay) win.setAlwaysOnTop(true, 'floating');
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'web', 'index.html'), { hash: 'village' });
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => { if (!quitting && tray) { e.preventDefault(); win.hide(); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
  if (old && !old.isDestroyed()) { old.removeAllListeners('close'); old.destroy(); }
}

const fromCurrent = (e) => win && !win.isDestroyed() && e.sender === win.webContents;

/* commands: same names, arguments and limits as src-tauri/src/lib.rs */
const commands = {
  fs_readdir: ({ path: p }) => fs.readdirSync(expand(p), { withFileTypes: true }).map((d) => ({ name: d.name, isFile: d.isFile(), isDirectory: d.isDirectory() })),
  fs_read_bytes: ({ path: p }) => {
    const f = expand(p);
    if (fs.statSync(f).size > 64 * 1024) throw new Error('EFBIG: file too large');
    return Array.from(fs.readFileSync(f));
  },
  fs_read_text: ({ path: p }) => fs.readFileSync(expand(p), 'utf8'),
  fs_write_text: ({ path: p, data }) => {
    const f = expand(p);
    if (path.basename(f) !== '.block-village.json') throw new Error('EPERM: only the village save file can be written');
    fs.writeFileSync(f, String(data), 'utf8');
    return null;
  },
  fs_stat: ({ path: p }) => { const s = fs.statSync(expand(p)); return { size: s.size, mtimeMs: s.mtimeMs, isFile: s.isFile(), isDirectory: s.isDirectory() }; },
  fs_exists: ({ path: p }) => fs.existsSync(expand(p)),
  run_cmd: ({ cmd, args }) => new Promise((resolve, reject) => {
    if (!['curl.exe', 'curl', 'whoami', 'whoami.exe'].includes(cmd)) return reject(new Error('EPERM: command not allowed'));
    execFile(cmd, args || [], { windowsHide: true, timeout: 20000, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') return reject(new Error('ENOENT: ' + cmd));
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  }),
  work_area: () => { const w = screen.getPrimaryDisplay().workArea; return [w.x, w.y, w.width, w.height]; },
  displays: () => {
    const prim = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d) => ({ name: d.label || '', x: d.bounds.x, y: d.bounds.y, w: d.bounds.width, h: d.bounds.height,
      wx: d.workArea.x, wy: d.workArea.y, ww: d.workArea.width, wh: d.workArea.height, sf: d.scaleFactor, primary: d.id === prim }));
  },
  cursor_pos: () => { const p = screen.getCursorScreenPoint(); return [p.x, p.y]; },
  taskbar_info: () => new Promise((resolve) => {
    const d = screen.getPrimaryDisplay(), b = d.bounds, sf = d.scaleFactor || 1, h = Math.round(48 * sf);
    const rect = [Math.round(b.x * sf), Math.round((b.y + b.height) * sf) - h, Math.round((b.x + b.width) * sf), Math.round((b.y + b.height) * sf)];
    if (process.platform !== 'win32') return resolve([0, 3, ...rect]);
    execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StuckRects3', '/v', 'Settings'], { windowsHide: true, timeout: 5000 }, (err, out) => {
      const m = /REG_BINARY\s+([0-9A-F]+)/i.exec(String(out || ''));
      if (!m) return resolve([0, 3, ...rect]);
      const byte = (i) => parseInt(m[1].substr(i * 2, 2), 16) || 0;
      resolve([byte(8) & 1 ? 1 : 0, byte(12), ...rect]);
    });
  }),
  quit_app: () => { quitting = true; app.quit(); return null; },
};
ipcMain.handle('cmd', async (e, name, args) => {
  const f = commands[name];
  if (!f) throw new Error('unknown command ' + name);
  return f(args || {});
});

/* window operations; turning the title bar off or on rebuilds the window in the other mode */
ipcMain.handle('win', (e, op, a) => {
  if (!fromCurrent(e)) return null;
  switch (op) {
    case 'setDecorations':
      if (!a && mode !== 'overlay') setImmediate(() => createWindow('overlay'));
      if (a && mode === 'overlay') setImmediate(() => createWindow('normal'));
      return null;
    case 'setShadow': win.setHasShadow(!!a); return null;
    case 'setResizable': win.setResizable(!!a); return null;
    case 'setAlwaysOnTop': win.setAlwaysOnTop(!!a, 'floating'); return null;
    case 'setSkipTaskbar': win.setSkipTaskbar(!!a); return null;
    case 'setIgnoreCursorEvents': win.setIgnoreMouseEvents(!!a && mode === 'overlay', { forward: true }); return null;   // a normal window never lets clicks through
    case 'setSize': win.setBounds({ width: Math.round(a.width), height: Math.round(a.height) }); return null;
    case 'setPosition': win.setBounds({ x: Math.round(a.x), y: Math.round(a.y) }); return null;
    case 'setBoundsAll': win.setBounds({ x: Math.round(a.x), y: Math.round(a.y), width: Math.round(a.width), height: Math.round(a.height) }); return null;
    case 'center': win.center(); return null;
    case 'show': win.show(); return null;
    case 'hide': win.hide(); return null;
    case 'setFocus': win.focus(); return null;
    case 'outerPosition': { const [x, y] = win.getPosition(); return { x, y }; }
    case 'outerSize': { const [width, height] = win.getSize(); return { width, height }; }
    case 'scaleFactor': return 1; // Electron already works in screen-independent pixels
    default: return null;
  }
});

/* tray: the page sends the item labels; picks come back to the page by index */
ipcMain.handle('tray', (e, labels) => {
  const template = labels.map((label, i) => ({ label, click: () => { if (win && !win.isDestroyed()) win.webContents.send('tray-pick', i); } }));
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
    tray.setToolTip('블록 마을');
    tray.on('click', () => { if (win) { win.show(); win.focus(); } });
  }
  tray.setContextMenu(Menu.buildFromTemplate(template));
  return true;
});
ipcMain.handle('notify', (e, body) => { new Notification({ title: '블록 마을', body: String(body).slice(0, 300), icon: ICON }).show(); return null; });
ipcMain.handle('autostart', (e, op) => {
  if (op === 'enable') app.setLoginItemSettings({ openAtLogin: true });
  if (op === 'disable') app.setLoginItemSettings({ openAtLogin: false });
  return app.getLoginItemSettings().openAtLogin;
});
ipcMain.handle('appVersion', () => app.getVersion());
ipcMain.handle('open', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return null; });

app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
app.on('before-quit', () => { quitting = true; });
app.whenReady().then(() => createWindow(lastMode()));   // open straight in the last mode: no window that pops up and is then replaced
app.on('window-all-closed', () => { if (!tray) app.quit(); });

