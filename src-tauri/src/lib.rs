//! Block Village desktop shell.
//!
//! The village itself is the web page in `../src`. This file only gives that page
//! what a browser cannot: reading the Recycle Bin's records, saving the village file,
//! running `whoami` / `curl.exe`, the screen's work area and the cursor position
//! (so the click-through overlay can tell when the pointer is over a villager).
//! Nothing here deletes or changes the user's files.

use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;
use std::time::UNIX_EPOCH;
use tauri::{Manager, WindowEvent};

/// `~/x` and `~\x` mean the user's home folder, as in the page's code.
fn expand(p: &str) -> PathBuf {
    let rest = p.strip_prefix("~/").or_else(|| p.strip_prefix("~\\"));
    if let Some(rest) = rest {
        if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(p)
}

#[derive(Serialize)]
struct DirEntry {
    name: String,
    #[serde(rename = "isFile")]
    is_file: bool,
    #[serde(rename = "isDirectory")]
    is_directory: bool,
}

#[derive(Serialize)]
struct Stat {
    size: u64,
    #[serde(rename = "mtimeMs")]
    mtime_ms: f64,
    #[serde(rename = "isFile")]
    is_file: bool,
    #[serde(rename = "isDirectory")]
    is_directory: bool,
}

#[derive(Serialize)]
struct CmdOut {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

#[tauri::command]
fn fs_readdir(path: String) -> Result<Vec<DirEntry>, String> {
    let rd = std::fs::read_dir(expand(&path)).map_err(|e| format!("ENOENT: {e}"))?;
    let mut out = Vec::new();
    for e in rd.flatten() {
        let ft = e.file_type().ok();
        out.push(DirEntry {
            name: e.file_name().to_string_lossy().into_owned(),
            is_file: ft.map(|t| t.is_file()).unwrap_or(false),
            is_directory: ft.map(|t| t.is_dir()).unwrap_or(false),
        });
    }
    Ok(out)
}

/// Reads a small file as bytes. Used only for the Recycle Bin's `$I` records (a few hundred bytes).
#[tauri::command]
fn fs_read_bytes(path: String) -> Result<Vec<u8>, String> {
    let p = expand(&path);
    let meta = std::fs::metadata(&p).map_err(|e| format!("ENOENT: {e}"))?;
    if meta.len() > 64 * 1024 {
        return Err("EFBIG: file too large".into());
    }
    std::fs::read(p).map_err(|e| format!("EIO: {e}"))
}

#[tauri::command]
fn fs_read_text(path: String) -> Result<String, String> {
    std::fs::read_to_string(expand(&path)).map_err(|e| format!("ENOENT: {e}"))
}

/// Writes text. The page uses it only for its own save file, `~/.block-village.json`.
#[tauri::command]
fn fs_write_text(path: String, data: String) -> Result<(), String> {
    let p = expand(&path);
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if name != ".block-village.json" {
        return Err("EPERM: only the village save file can be written".into());
    }
    std::fs::write(p, data).map_err(|e| format!("EIO: {e}"))
}

#[tauri::command]
fn fs_stat(path: String) -> Result<Stat, String> {
    let m = std::fs::metadata(expand(&path)).map_err(|e| format!("ENOENT: {e}"))?;
    let mtime_ms = m
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0);
    Ok(Stat { size: m.len(), mtime_ms, is_file: m.is_file(), is_directory: m.is_dir() })
}

#[tauri::command]
fn fs_exists(path: String) -> bool {
    expand(&path).exists()
}

fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: no console flashes when the app runs curl or whoami.
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

/// Runs one of the few programs the page needs, with arguments passed straight through (no shell).
#[tauri::command]
fn run_cmd(cmd: String, args: Vec<String>) -> Result<CmdOut, String> {
    let allowed = ["curl.exe", "curl", "whoami", "whoami.exe"];
    if !allowed.contains(&cmd.as_str()) {
        return Err("EPERM: command not allowed".into());
    }
    let out = quiet(Command::new(&cmd).args(&args)).output().map_err(|e| format!("ENOENT: {e}"))?;
    Ok(CmdOut {
        code: out.status.code(),
        stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
    })
}

/// The primary screen's work area (the screen minus the taskbar), in physical pixels: [x, y, width, height].
#[tauri::command]
fn work_area(window: tauri::WebviewWindow) -> Result<[i32; 4], String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETWORKAREA};
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        let ok = unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut r as *mut RECT as *mut _, 0) };
        if ok != 0 {
            return Ok([r.left, r.top, r.right - r.left, r.bottom - r.top]);
        }
    }
    let m = window
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
    let p = m.position();
    let s = m.size();
    Ok([p.x, p.y, s.width as i32, s.height as i32 - 48])
}

/// Move and resize the window in one step (logical pixels). Two separate calls (move, then resize) show the
/// strip half-moved for a frame when a card makes the window grow upward, which looks like a flicker.
#[tauri::command]
fn set_bounds_all(window: tauri::WebviewWindow, x: f64, y: f64, width: f64, height: f64) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER,
        };
        let sf = window.scale_factor().map_err(|e| e.to_string())?;
        if let Ok(h) = window.hwnd() {
            let ok = unsafe {
                SetWindowPos(
                    h.0 as _,
                    std::ptr::null_mut(),
                    (x * sf).round() as i32,
                    (y * sf).round() as i32,
                    (width * sf).round() as i32,
                    (height * sf).round() as i32,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                )
            };
            if ok != 0 {
                return Ok(());
            }
        }
    }
    window
        .set_position(tauri::LogicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    window
        .set_size(tauri::LogicalSize::new(width, height))
        .map_err(|e| e.to_string())
}

/// Cursor position in physical screen pixels.
#[tauri::command]
fn cursor_pos(app: tauri::AppHandle) -> Result<[f64; 2], String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut p = POINT { x: 0, y: 0 };
        if unsafe { GetCursorPos(&mut p) } != 0 {
            return Ok([p.x as f64, p.y as f64]);
        }
    }
    let p = app.cursor_position().map_err(|e| e.to_string())?;
    Ok([p.x, p.y])
}

#[derive(Serialize)]
struct Disp {
    name: String,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    wx: i32,
    wy: i32,
    ww: u32,
    wh: u32,
    sf: f64,
    primary: bool,
}

/// Every monitor with its work area (the part not covered by the taskbar), in physical pixels.
#[tauri::command]
fn displays(window: tauri::WebviewWindow) -> Result<Vec<Disp>, String> {
    let primary = window.primary_monitor().map_err(|e| e.to_string())?.map(|m| *m.position());
    let list = window.available_monitors().map_err(|e| e.to_string())?;
    Ok(list
        .iter()
        .map(|m| {
            let p = m.position();
            let s = m.size();
            let wa = m.work_area();
            Disp {
                name: m.name().cloned().unwrap_or_default(),
                x: p.x,
                y: p.y,
                w: s.width,
                h: s.height,
                wx: wa.position.x,
                wy: wa.position.y,
                ww: wa.size.width,
                wh: wa.size.height,
                sf: m.scale_factor(),
                primary: Some(*p) == primary,
            }
        })
        .collect())
}

/// True when another app's window covers its whole monitor (a full-screen game or video), so the village can step aside.
/// A maximized window is not full screen even when it covers the monitor (with an auto-hidden taskbar it does),
/// and the desktop, the taskbars, Start/search and task view never count.
#[tauri::command]
fn fg_fullscreen() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, GWL_STYLE, WS_CAPTION, WS_THICKFRAME};
        unsafe {
            let fg = GetForegroundWindow();
            if fg.is_null() || IsWindowVisible(fg) == 0 || IsIconic(fg) != 0 {
                return false;
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(fg, &mut pid);
            if pid == std::process::id() {
                return false;
            }
            let mut buf = [0u16; 64];
            let n = GetClassNameW(fg, buf.as_mut_ptr(), 64);
            let class = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
            const SHELL: [&str; 9] = ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "MultitaskingViewFrame", "XamlExplorerHostIslandWindow", "Windows.UI.Core.CoreWindow", "ForegroundStaging", "TopLevelWindowForOverflowXamlIsland"];
            if SHELL.contains(&class.as_str()) {
                return false;
            }
            // screen capture tools (Win+Shift+S, Snipping Tool, ShareX…) cover the whole screen for a moment: not a full-screen app
            if capture_tool(pid) {
                return false;
            }
            // an ordinary maximized window (title bar and resizable frame) is not a full-screen app
            let style = GetWindowLongW(fg, GWL_STYLE) as u32;
            if IsZoomed(fg) != 0 && (style & WS_CAPTION) == WS_CAPTION {
                return false;
            }
            if (style & WS_CAPTION) == WS_CAPTION && (style & WS_THICKFRAME) != 0 {
                return false;
            }
            let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            if GetWindowRect(fg, &mut r) == 0 {
                return false;
            }
            let mon = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
            let mut mi: MONITORINFO = std::mem::zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            if GetMonitorInfoW(mon, &mut mi) == 0 {
                return false;
            }
            let m = mi.rcMonitor;
            return r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom;
        }
    }
    #[allow(unreachable_code)]
    false
}

/// True when the process is a screen capture tool, whose overlay covers the whole screen while you pick an area.
#[cfg(windows)]
fn capture_tool(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    const TOOLS: [&str; 11] = [
        "screenclippinghost.exe", "snippingtool.exe", "screensketch.exe", "sharex.exe", "greenshot.exe",
        "lightshot.exe", "picpick.exe", "snipaste.exe", "flameshot.exe", "gamebar.exe", "capture2text.exe",
    ];
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return false;
        }
        let mut buf = [0u16; 520];
        let mut len: u32 = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) != 0;
        CloseHandle(h);
        if !ok {
            return false;
        }
        let path = String::from_utf16_lossy(&buf[..len as usize]).to_lowercase();
        let name = path.rsplit(['\\', '/']).next().unwrap_or("");
        TOOLS.contains(&name)
    }
}

/// Where each taskbar window is right now: [left, top, right, bottom] in physical pixels.
/// An auto-hidden taskbar sits almost entirely off screen, so this tells whether it is showing.
#[tauri::command]
fn taskbar_rects() -> Vec<[i32; 4]> {
    #[allow(unused_mut)]
    let mut out: Vec<[i32; 4]> = Vec::new();
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowExW, GetWindowRect, IsWindowVisible};
        let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };
        for class in ["Shell_TrayWnd", "Shell_SecondaryTrayWnd"] {
            let c = wide(class);
            unsafe {
                let mut h = FindWindowExW(std::ptr::null_mut(), std::ptr::null_mut(), c.as_ptr(), std::ptr::null());
                let mut n = 0;
                while !h.is_null() && n < 8 {
                    let mut r: RECT = std::mem::zeroed();
                    if IsWindowVisible(h) != 0 && GetWindowRect(h, &mut r) != 0 {
                        out.push([r.left, r.top, r.right, r.bottom]);
                    }
                    h = FindWindowExW(std::ptr::null_mut(), h, c.as_ptr(), std::ptr::null());
                    n += 1;
                }
            }
        }
    }
    out
}

/// The primary taskbar: [auto-hide 0/1, edge (0 left, 1 top, 2 right, 3 bottom), left, top, right, bottom] in physical pixels.
#[tauri::command]
fn taskbar_info() -> [i32; 6] {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::{SHAppBarMessage, ABM_GETSTATE, ABM_GETTASKBARPOS, ABS_AUTOHIDE, APPBARDATA};
        unsafe {
            let mut d: APPBARDATA = std::mem::zeroed();
            d.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
            let state = SHAppBarMessage(ABM_GETSTATE, &mut d) as u32;
            let auto_hide = if state & ABS_AUTOHIDE != 0 { 1 } else { 0 };
            let mut p: APPBARDATA = std::mem::zeroed();
            p.cbSize = std::mem::size_of::<APPBARDATA>() as u32;
            if SHAppBarMessage(ABM_GETTASKBARPOS, &mut p) != 0 {
                return [auto_hide, p.uEdge as i32, p.rc.left, p.rc.top, p.rc.right, p.rc.bottom];
            }
            return [auto_hide, 3, 0, 0, 0, 0];
        }
    }
    #[allow(unreachable_code)]
    [0, 3, 0, 0, 0, 0]
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}


/* ---------- watchdog: if the page stops answering (out of memory, a crashed renderer, a hang), reload it ---------- */
static LAST_BEAT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// The village page calls this every 20 seconds while it is running normally.
#[tauri::command]
fn heartbeat() {
    LAST_BEAT.store(now_secs(), std::sync::atomic::Ordering::Relaxed);
}

/// Checks every 20 seconds. Only while the window is on screen (a hidden page may be slowed down by Windows),
/// only after the page has beaten at least once, and at most 3 reloads an hour so it can never loop.
fn watchdog(app: tauri::AppHandle) {
    use std::sync::atomic::Ordering;
    let mut reloads: Vec<u64> = Vec::new();
    let mut was_visible = false;
    loop {
        std::thread::sleep(std::time::Duration::from_secs(20));
        let Some(w) = app.get_webview_window("main") else { continue };
        let visible = w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false);
        let now = now_secs();
        if !visible {
            was_visible = false;
            continue;
        }
        if !was_visible {
            // just shown again: give the page a fresh minute to wake up
            was_visible = true;
            if LAST_BEAT.load(Ordering::Relaxed) != 0 {
                LAST_BEAT.store(now, Ordering::Relaxed);
            }
            continue;
        }
        let last = LAST_BEAT.load(Ordering::Relaxed);
        if last == 0 || now.saturating_sub(last) < 150 {
            continue;
        }
        reloads.retain(|t| now.saturating_sub(*t) < 3600);
        if reloads.len() >= 3 {
            continue;
        }
        reloads.push(now);
        LAST_BEAT.store(now, Ordering::Relaxed);
        let _ = w.reload();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .invoke_handler(tauri::generate_handler![
            fs_readdir,
            fs_read_bytes,
            fs_read_text,
            fs_write_text,
            fs_stat,
            fs_exists,
            run_cmd,
            work_area,
            displays,
            cursor_pos,
            set_bounds_all,
            quit_app,
            fg_fullscreen,
            taskbar_info,
            taskbar_rects,
            heartbeat
        ])
        .setup(|app| {
            let h = app.handle().clone();
            std::thread::spawn(move || watchdog(h));
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the village running in the tray; quit from the tray menu.
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Block Village");
}
