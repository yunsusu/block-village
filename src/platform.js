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
        document.documentElement.style.background = '';
        /* each step on its own: one refused step must not leave the window half switched */
        const step = (f) => Promise.resolve().then(f).catch(() => {});
        const W = o.width || 1080, H = o.height || 800;
        await step(() => win.setIgnoreCursorEvents(false));
        await step(() => win.setAlwaysOnTop(false));
        await step(() => win.setSkipTaskbar(false));
        await step(() => win.setDecorations(true));
        await step(() => win.setResizable(true));
        await step(() => win.setSize(LS(W, H)));
        await step(async () => {
          try { await win.center(); } catch (e) {   // older installs may not allow center: work it out from the work area
            const [[x, y, w, h], sf] = await Promise.all([inv('work_area'), win.scaleFactor()]);
            await win.setPosition(LP(x / sf + Math.max(0, (w / sf - W) / 2), y / sf + Math.max(0, (h / sf - H) / 2)));
          }
        });
        await step(() => win.setIgnoreCursorEvents(false));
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
      let done = false;
      if (all && win.setBoundsAll) {
        await win.setBoundsAll({ x: b.x, y: b.y, width: b.width, height: b.height });   // one step, no flicker
        done = true;
      } else if (all && inv) {
        try { await inv('set_bounds_all', { x: b.x, y: b.y, width: b.width, height: b.height }); done = true; } catch (e) { /* older app: two steps below */ }
      }
      if (done) {
        /* moved and sized together */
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
      ignoring = !!ignore && overlay;   // a normal window never lets clicks through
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
    taskbarRects: async () => {
      /* only taskbars on the monitor this window is on, so a monitor with another scale can't be mistaken for ours */
      const cm = T && T.window && typeof T.window.currentMonitor === 'function' ? T.window.currentMonitor().catch(() => null) : Promise.resolve(null);
      const [a, sf0, mon] = await Promise.all([inv('taskbar_rects'), win.scaleFactor(), cm]);
      if (!Array.isArray(a)) return null;
      let rs = a;
      if (mon && mon.position && mon.size) { const L = mon.position.x, Tp = mon.position.y, Rr = L + mon.size.width, Bt = Tp + mon.size.height; rs = a.filter((r) => r[0] < Rr - 2 && r[2] > L + 2 && r[1] < Bt + 2 && r[3] > Tp - 2); }
      return rs.map((r) => r.map((v) => v / sf0));
    },
    taskbar: () => inv('taskbar_info').then((a) => (Array.isArray(a) ? { autoHide: !!a[0], edge: a[1], rect: a.slice(2) } : null)).catch(() => null),
  };

  /* ---------- tray, notifications ---------- */
  let tray = null;
  async function setTray(o) {
    const items = (o.menu || []).map((m, i) => ({ id: 'm' + i, text: m.label, action: () => m.click && m.click({}) }));
    items.push({ id: 'quit', text: '블록 마을 끝내기', action: () => inv('quit_app') });
    const menu = await T.menu.Menu.new({ items });
    if (!tray) {
      const icon = await T.app.defaultWindowIcon();
      tray = await T.tray.TrayIcon.new({ id: 'block-village', icon, menu, tooltip: '블록 마을' });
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
      if (ok) n.sendNotification({ title: '블록 마을', body: String(body).slice(0, 300) });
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

  /* the app's own version, for the new-version notice */
  window.BV_VERSION = () => (T && T.app && T.app.getVersion ? T.app.getVersion() : Promise.resolve(null));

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
        /* Only rows changed since the last look are fetched (the server stamps updated_at, see sync.sql), with a 3 s
           overlap so a slow write is not missed. Every 30 min everything is fetched again, which also drops deleted rows.
           While the player is not looking at other villages (window.BV_FAST false) it checks every 150 s instead of 45 s. */
        let stop = false, busy = false, since = '', lastFull = 0, lastLoad = 0;
        const cache = new Map();
        const load = async (forceFull) => {
          if (busy || !sb) return;
          busy = true; lastLoad = Date.now();
          try {
            const full = forceFull === true || !since || Date.now() - lastFull > 30 * 60e3;
            let q = sb.from(name).select('id,data,updated_at');
            if (!full) q = q.gt('updated_at', new Date(Date.parse(since) - 3000).toISOString());
            const { data, error } = await q.order('updated_at', { ascending: true }).limit(5000);
            if (stop) return;
            if (error) { if (onErr) onErr(error); return; }
            let changed = full;
            if (full) { cache.clear(); lastFull = Date.now(); }
            for (const r of data || []) {
              const s = JSON.stringify(r.data || {});
              const old = cache.get(r.id);
              if (!old || old.s !== s) { cache.set(r.id, { s, d: r.data || {} }); changed = true; }
              if (r.updated_at && (!since || Date.parse(r.updated_at) > Date.parse(since))) since = r.updated_at;
            }
            if (!changed) return;
            cb({ docs: [...cache.entries()].map(([id, v]) => ({ id, data: () => v.d })), metadata: { fromCache: false } });
          } finally { busy = false; }
        };
        load(true);
        const t = setInterval(() => {
          if (document.hidden) return;
          const gap = window.BV_FAST ? 45000 : 150000;
          if (Date.now() - lastLoad >= gap) load();
        }, 5000);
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
  /* patch notes: one row per version in the `patch_notes` table, written from the Supabase dashboard. The app only reads. */
  /* tells the app the page is alive; if these stop while the window is on screen, the app reloads the page */
  window.BV_BEAT = () => inv('heartbeat').catch(() => {});
  window.BV_PATCHES = async () => {
    await ready;
    if (!sb) return null;
    const { data, error } = await sb.from('patch_notes').select('version,body,visible').limit(300);
    if (error) { console.warn('patch notes:', error.message); return null; }
    return data || [];
  };

  /* coin gifts written from the Supabase dashboard (coin_grants). Each village claims a row once (coin_claims). */
  window.BV_GRANTS = async () => {
    await ready;
    if (!sb || !uid) return null;
    const { data, error } = await sb.from('coin_grants').select('id,amount,note,target,active,expires_at,created_at').limit(200);
    if (error) { console.warn('coin grants:', error.message); return null; }
    const { data: cl } = await sb.from('coin_claims').select('grant_id').eq('uid', uid).limit(1000);
    const got = new Set((cl || []).map((c) => String(c.grant_id)));
    return (data || []).map((r) => ({ ...r, claimed: got.has(String(r.id)) }));
  };
  window.BV_CLAIM = async (id) => {
    await ready;
    if (!sb || !uid) return 'err';
    const { error } = await sb.from('coin_claims').insert({ grant_id: id, uid });
    if (!error) return 'ok';
    if (error.code === '23505') return 'dup';
    console.warn('coin claim:', error.message);
    return 'err';
  };

  /* shared themes (themes.sql): one theme per village. The list carries only names and small previews; the full
     picture set is fetched when someone imports a theme or walks into a village that uses it. */
  window.BV_THEMES = Object.freeze({
    me: () => uid,
    list: async () => {
      await ready;
      if (!sb) return null;
      const { data, error } = await sb.from('themes').select('id,name,author,preview,updated_at').order('updated_at', { ascending: false }).limit(120);
      if (error) { console.warn('themes:', error.message); return null; }
      return data || [];
    },
    get: async (id) => {
      await ready;
      if (!sb) return null;
      const { data, error } = await sb.from('themes').select('id,name,author,data,updated_at').eq('id', id).maybeSingle();
      if (error) { console.warn('theme:', error.message); return null; }
      return data;
    },
    publish: async (t) => {
      await ready;
      if (!sb || !uid) return 'err';
      const { error } = await sb.from('themes').upsert({ id: uid, name: t.name, author: t.author, preview: t.preview, data: t.data });
      if (error) { console.warn('theme publish:', error.message); return /size/.test(error.message) ? 'big' : 'err'; }
      return 'ok';
    },
    unpublish: async () => {
      await ready;
      if (!sb || !uid) return 'err';
      const { error } = await sb.from('themes').delete().eq('id', uid);
      return error ? 'err' : 'ok';
    },
    report: async (id) => {
      await ready;
      if (!sb || !uid) return 'err';
      const { error } = await sb.from('theme_reports').insert({ theme_id: id, uid });
      if (!error || error.code === '23505') return 'ok';
      console.warn('theme report:', error.message);
      return 'err';
    },
  });

  window.claude = Object.freeze({
    use: async (name) => {
      if (name === 'desktop') return T ? desktop : null;
      if (name === 'db') { await ready; return sb ? db : null; }
      if (name === 'user') { await ready; return sb ? user : null; }
      return null;
    },
  });
})();
