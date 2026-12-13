/* Block Village desktop platform.
 *
 * The village page was first written to run inside Claude, where it asks for
 * `claude.use('desktop' | 'db' | 'user')`. This file gives it the same small API
 * in the standalone Windows app:
 *   desktop -> Tauri (window, tray, notifications) + the Rust commands in src-tauri/src/lib.rs
 *   db/user -> Supabase (tables `villages` and `cheers`, anonymous sign-in)
 * so the page's own code stays the same in both places.
 */
(() => {
  const T = window.__TAURI__;
  const cfg = window.BV_CONFIG || {};
  const inv = (cmd, args) => T.core.invoke(cmd, args);
  const asErr = (e) => (e instanceof Error ? e : new Error(String(e)));
  const win = T ? T.window.getCurrentWindow() : null;
  const LP = (x, y) => new T.dpi.LogicalPosition(Math.round(x), Math.round(y));
  const LS = (w, h) => new T.dpi.LogicalSize(Math.round(w), Math.round(h));

  /* ---------- files and commands ---------- */
  const fs = {
    readFile: async (path, enc) => {
      if (enc === 'utf8') return inv('fs_read_text', { path }).catch((e) => { throw asErr(e); });
      const bytes = await inv('fs_read_bytes', { path }).catch((e) => { throw asErr(e); });
      return new Uint8Array(bytes);
    },
    writeFile: (path, data) => inv('fs_write_text', { path, data: String(data) }).catch((e) => { throw asErr(e); }),
    readdir: (path) => inv('fs_readdir', { path }).catch((e) => { throw asErr(e); }),
    stat: (path) => inv('fs_stat', { path }).catch((e) => { throw asErr(e); }),
    lstat: (path) => inv('fs_stat', { path }).catch((e) => { throw asErr(e); }),
    exists: (path) => inv('fs_exists', { path }),
  };
  const splitArgs = (s) => (s.match(/"[^"]*"|\S+/g) || []).map((x) => x.replace(/^"|"$/g, ''));
  const childProcess = {
    exec: async (command) => {
      const [cmd, ...args] = splitArgs(command);
      const r = await inv('run_cmd', { cmd, args }).catch((e) => { throw asErr(e); });
      return { stdout: r.stdout, stderr: r.stderr, code: r.code, signal: null, truncated: false };
    },
    spawn: (cmd, args) => {
      const L = { data: [], close: [], exit: [], error: [] };
      const proc = {
        pid: Promise.resolve(null),
        stdout: { on: (ev, f) => { if (ev === 'data') L.data.push(f); } },
        stderr: { on() {} },
        stdin: { write: async () => {}, end: async () => {} },
        on: (ev, f) => { (L[ev] || (L[ev] = [])).push(f); },
        kill: async () => {},
      };
      inv('run_cmd', { cmd, args: args || [] }).then(
        (r) => { L.data.forEach((f) => f(r.stdout)); L.exit.forEach((f) => f(r.code, null)); L.close.forEach((f) => f(r.code, null)); },
        (e) => L.error.forEach((f) => f(asErr(e)))
      );
      return proc;
    },
  };

  /* ---------- window: normal window or click-through strip above the taskbar ---------- */
  let overlay = !!window.__BV_INITIAL_OVERLAY__, ignoring = false, pollT = 0, geo = null, geoAt = 0, lastH = 800;
  async function geometry() {
    if (!geo || Date.now() - geoAt > 1000) {
      const [pos, sf] = await Promise.all([win.outerPosition(), win.scaleFactor()]);
      geo = { x: pos.x, y: pos.y, sf }; geoAt = Date.now();
    }
    return geo;
  }
  /* While the window ignores the mouse, Windows sends it no events. So ask where the cursor is,
     and hand the page a mousemove at that spot: the page then decides to catch the mouse
     (over a villager, a building or its buttons) or keep letting clicks through. */
  async function pollCursor() {
    if (!ignoring) return;
    try {
      const [[cx, cy], g] = await Promise.all([inv('cursor_pos'), geometry()]);
      const x = (cx - g.x) / g.sf, y = (cy - g.y) / g.sf;
      if (x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight) {
        const el = document.elementFromPoint(x, y);
        if (el) el.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }));
      }
    } catch (e) { /* the window may be hidden */ }
    if (ignoring) pollT = setTimeout(pollCursor, 60);
  }
  const windowApi = {
    getOptions: async () => ({ options: {}, applied: { transparent: overlay } }),
    setOptions: async (o) => {
      overlay = !!o.transparent;
      if (overlay) {
        document.documentElement.style.background = 'transparent';
        await win.setDecorations(false);
        await win.setShadow(false).catch(() => {});
        await win.setResizable(false);
        await win.setAlwaysOnTop(true);
        await win.setSkipTaskbar(true);
      } else {
        ignoring = false; clearTimeout(pollT);
        await win.setIgnoreCursorEvents(false);
        await win.setAlwaysOnTop(false);
        await win.setSkipTaskbar(false);
        await win.setDecorations(true);
        await win.setResizable(true);
        await win.setSize(LS(o.width || 1080, o.height || 800));
        await win.center();
        document.documentElement.style.background = '';
      }
      geo = null;
      return { applied: 'now', reloading: false, options: o };
    },
    place: async () => ({}),
    show: async () => { await win.show(); await win.setFocus(); },
    hide: () => win.hide(),
    getBounds: async () => {
      const [p, s, sf] = await Promise.all([win.outerPosition(), win.outerSize(), win.scaleFactor()]);
      return { x: p.x / sf, y: p.y / sf, width: s.width / sf, height: s.height / sf };
    },
    setBounds: async (b) => {
      const all = b.x != null && b.y != null && b.width != null && b.height != null;
      if (all && win.setBoundsAll) {
        await win.setBoundsAll({ x: b.x, y: b.y, width: b.width, height: b.height });   // one step, no flicker
      } else if (all && b.height > lastH) {
        await win.setPosition(LP(b.x, b.y)); await win.setSize(LS(b.width, b.height)); // growing up: move first
      } else {
        if (b.width != null && b.height != null) await win.setSize(LS(b.width, b.height));
        if (b.x != null && b.y != null) await win.setPosition(LP(b.x, b.y));
      }
      if (b.height != null) lastH = b.height;
      geo = null;
    },
    setIgnoreMouseEvents: async (ignore) => {
      ignoring = !!ignore;
      await win.setIgnoreCursorEvents(ignoring);
      clearTimeout(pollT);
      if (ignoring) pollT = setTimeout(pollCursor, 60);
    },
    setVisibleOnAllWorkspaces: async () => {},
    setAlwaysOnTop: (v) => win.setAlwaysOnTop(!!v),
    print: async () => false,
  };
  const screen = {
    getAllDisplays: async () => {
      const sf0 = await win.scaleFactor();
      try {
        const ds = await inv('displays');
        if (Array.isArray(ds) && ds.length) {
          return ds.map((d, i) => ({
            id: i, label: d.name || '모니터 ' + (i + 1), primary: !!d.primary, scaleFactor: d.sf,
            bounds: { x: d.x / sf0, y: d.y / sf0, width: d.w / sf0, height: d.h / sf0 },
            workArea: { x: d.wx / sf0, y: d.wy / sf0, width: d.ww / sf0, height: d.wh / sf0 },
          }));
        }
      } catch (e) { /* fall back to the primary screen */ }
      const [[x, y, w, h], sf] = await Promise.all([inv('work_area'), win.scaleFactor()]);
      const wa = { x: x / sf, y: y / sf, width: w / sf, height: h / sf };
      return [{ id: 1, label: 'primary', bounds: { x: 0, y: 0, width: wa.width, height: wa.height }, workArea: wa, scaleFactor: sf }];
    },
    getCursorScreenPoint: async () => { const [x, y] = await inv('cursor_pos'); return { x, y }; },
    fgFullscreen: () => inv('fg_fullscreen').then((v) => !!v).catch(() => false),
  };

  /* ---------- tray, notifications ---------- */
  let tray = null;
  async function setTray(o) {
    const items = (o.menu || []).map((m, i) => ({ id: 'm' + i, text: m.label, action: () => m.click && m.click({}) }));
    items.push({ id: 'quit', text: '테스트마을 끝내기', action: () => inv('quit_app') });
    const menu = await T.menu.Menu.new({ items });
    if (!tray) {
      const icon = await T.app.defaultWindowIcon();
      tray = await T.tray.TrayIcon.new({ id: 'block-village', icon, menu, tooltip: '테스트마을' });
    } else {
      await tray.setMenu(menu);
    }
    return true;
  }
  const notification = {
    show: async ({ body }) => {
      const n = T.notification;
      let ok = await n.isPermissionGranted();
      if (!ok) ok = (await n.requestPermission()) === 'granted';
      if (ok) n.sendNotification({ title: '테스트마을', body: String(body).slice(0, 300) });
    },
  };
  const allGranted = { 'full-access': 'granted', overlay: 'granted', shortcuts: 'granted', notifications: 'granted', 'menu-bar': 'granted' };
  const desktop = Object.freeze({
    install: { state: async () => 'unavailable', request: async () => 'unavailable' },
    permissions: {
      state: async (name) => (name ? allGranted[name] || 'unavailable' : { ...allGranted }),
      request: async () => ({ ...allGranted }),
      manage: async () => {},
    },
    window: windowApi,
    Menu: { setApplicationMenu: async () => {}, popup: async () => {} },
    app: { dock: { setIcon: async () => ({ written: false }), setBadge: async () => false, setProgress: async () => false, setMenu: async () => false } },
    fs,
    childProcess,
    os: { platform: async () => 'win32', arch: async () => 'x64' },
    shell: {},
    screen,
    globalShortcut: { register: async () => false, unregister: async () => {}, unregisterAll: async () => {} },
    notification,
    tray: { set: setTray, remove: async () => {} },
  });

  /* links to websites open in the user's browser instead of replacing the village window */
  if (T && T.opener) {
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href)) { e.preventDefault(); T.opener.openUrl(href).catch(() => {}); }
    }, true);
  }

  /* start with Windows (settings button in the page) */
  if (T && T.autostart) {
    window.BV_AUTOSTART = { isEnabled: () => T.autostart.isEnabled(), enable: () => T.autostart.enable(), disable: () => T.autostart.disable() };
  }

  /* ---------- gallery: Supabase, signed in anonymously so each install owns its own rows ---------- */
  let sb = null, uid = '';
  const ready = (async () => {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) return;
    const client = window.supabase.createClient(String(cfg.supabaseUrl).trim().replace(/\/+$/, ''), String(cfg.supabaseAnonKey).trim(), { auth: { persistSession: true, autoRefreshToken: true } });
    let { data: { session } } = await client.auth.getSession();
    if (!session) {
      const r = await client.auth.signInAnonymously();
      if (r.error) throw r.error;
      session = r.data.session;
    }
    uid = session.user.id;
    sb = client;
  })().catch((e) => { console.warn('gallery offline:', e); sb = null; });

  const TABLES = { villages: 1, cheers: 1, visits: 1 };
  const reloaders = {};
  const db = Object.freeze({
    collection: (name) => ({
      onSnapshot(cb, onErr) {
        if (!TABLES[name]) return () => {};
        let stop = false;
        const load = async () => {
          const { data, error } = await sb.from(name).select('id,data').limit(5000);
          if (stop) return;
          if (error) { if (onErr) onErr(error); return; }
          cb({ docs: (data || []).map((r) => ({ id: r.id, data: () => r.data || {} })), metadata: { fromCache: false } });
        };
        load();
        const t = setInterval(() => { if (!document.hidden) load(); }, 45000);
        reloaders[name] = load;
        return () => { stop = true; clearInterval(t); };
      },
    }),
    doc: (path) => {
      const [name, id] = path.split('/');
      return {
        set: async (data) => {
          if (!TABLES[name] || id !== uid) throw new Error('EPERM');
          const { error } = await sb.from(name).upsert({ id, data, updated_at: new Date().toISOString() });
          if (error) throw new Error(error.message);
          if (reloaders[name]) reloaders[name]();
        },
        delete: async () => {
          if (!TABLES[name] || id !== uid) throw new Error('EPERM');
          const { error } = await sb.from(name).delete().eq('id', id);
          if (error) throw new Error(error.message);
          if (reloaders[name]) reloaders[name]();
        },
      };
    },
  });
  const user = Object.freeze({ id: async () => uid, isOwner: async () => false });

  window.claude = Object.freeze({
    use: async (name) => {
      if (name === 'desktop') return T ? desktop : null;
      if (name === 'db') { await ready; return sb ? db : null; }
      if (name === 'user') { await ready; return sb ? user : null; }
      return null;
    },
  });
})();
