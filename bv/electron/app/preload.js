// Gives the page the same small "window.__TAURI__" surface that web/platform.js uses in the Tauri app.
const { ipcRenderer } = require('electron');
const overlay = process.argv.includes('--bv-overlay=1');
window.__BV_INITIAL_OVERLAY__ = overlay;
if (overlay) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.background = 'transparent'; });

const call = (op, a) => ipcRenderer.invoke('win', op, a);
const winApi = {
  setDecorations: (v) => call('setDecorations', v),
  setShadow: (v) => call('setShadow', v),
  setResizable: (v) => call('setResizable', v),
  setAlwaysOnTop: (v) => call('setAlwaysOnTop', v),
  setSkipTaskbar: (v) => call('setSkipTaskbar', v),
  setIgnoreCursorEvents: (v) => call('setIgnoreCursorEvents', v),
  setSize: (s) => call('setSize', { width: s.width, height: s.height }),
  setPosition: (p) => call('setPosition', { x: p.x, y: p.y }),
  setBoundsAll: (b) => call('setBoundsAll', b),
  center: () => call('center'),
  show: () => call('show'),
  hide: () => call('hide'),
  setFocus: () => call('setFocus'),
  outerPosition: () => call('outerPosition'),
  outerSize: () => call('outerSize'),
  scaleFactor: () => call('scaleFactor'),
};
let trayItems = [];
ipcRenderer.on('tray-pick', (e, i) => { const it = trayItems[i]; if (it && it.action) it.action(); });
class LogicalPosition { constructor(x, y) { this.x = x; this.y = y; } }
class LogicalSize { constructor(width, height) { this.width = width; this.height = height; } }
const setTray = (menu) => { trayItems = (menu && menu.items) || []; return ipcRenderer.invoke('tray', trayItems.map((i) => i.text)); };

window.__TAURI__ = {
  core: {
    invoke: (cmd, args) => ipcRenderer.invoke('cmd', cmd, args).catch((e) => {
      throw new Error(String(e && e.message || e).replace(/^Error invoking remote method 'cmd': (Error: )?/, ''));
    }),
  },
  window: { getCurrentWindow: () => winApi },
  dpi: { LogicalPosition, LogicalSize },
  menu: { Menu: { new: async (o) => ({ items: o.items || [] }) } },
  tray: { TrayIcon: { new: async (o) => { await setTray(o.menu); return { setMenu: (m) => setTray(m) }; } } },
  app: { defaultWindowIcon: async () => null, getVersion: () => ipcRenderer.invoke('appVersion') },
  notification: {
    isPermissionGranted: async () => true,
    requestPermission: async () => 'granted',
    sendNotification: (o) => { ipcRenderer.invoke('notify', o.body); },
  },
  autostart: {
    isEnabled: () => ipcRenderer.invoke('autostart', 'state'),
    enable: () => ipcRenderer.invoke('autostart', 'enable'),
    disable: () => ipcRenderer.invoke('autostart', 'disable'),
  },
  opener: { openUrl: (u) => ipcRenderer.invoke('open', u) },
};
