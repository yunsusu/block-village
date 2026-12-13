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
#[tauri::command]
fn fg_fullscreen() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId};
        unsafe {
            let fg = GetForegroundWindow();
            if fg.is_null() {
                return false;
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(fg, &mut pid);
            if pid == std::process::id() {
                return false;
            }
            // the desktop and the taskbar are never "full screen apps"
            let mut buf = [0u16; 64];
            let n = GetClassNameW(fg, buf.as_mut_ptr(), 64);
            let class = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
            if class == "Progman" || class == "WorkerW" || class == "Shell_TrayWnd" {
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

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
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
            quit_app,
            fg_fullscreen
        ])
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
