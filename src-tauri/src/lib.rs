mod safe_write;

use safe_write::{is_plain_name, message, percent_decode, real_path, safe_write};
use serde::Deserialize;
use std::borrow::Cow;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_fs::FsExt;

/// A header the web side sent through `encodeURIComponent`.
fn header(request: &Request<'_>, name: &str) -> Result<String, String> {
  let value = request.headers().get(name).and_then(|v| percent_decode(v.as_bytes()));
  value.ok_or_else(|| format!("The app did not say where to save (no readable “{name}”)."))
}

/// The bytes sent along. They come as a list of numbers where the webview refuses Tauri's faster way.
fn body<'a>(request: &'a Request<'_>) -> Result<Cow<'a, [u8]>, String> {
  match request.body() {
    InvokeBody::Raw(data) => Ok(Cow::Borrowed(data)),
    InvokeBody::Json(list) => Vec::<u8>::deserialize(list).map(Cow::Owned).map_err(|e| format!("The app sent nothing that can be saved ({e}).")),
  }
}

// Both commands are `(async)`: that runs them off the main thread, so a slow drive doesn't freeze the window.

/// Writes a file the GM picked, now or in an earlier session, and no other.
#[tauri::command(async)]
fn save_file<R: Runtime>(app: AppHandle<R>, request: Request<'_>) -> Result<(), String> {
  let path = header(&request, "path")?;
  // The same question the file plugin asks before it writes: the real path, with links followed, in the same list.
  let real = real_path(path.as_ref()).map_err(|e| message(&e))?;
  if !app.fs_scope().is_allowed(&real) {
    return Err("Map Maker may only write to files you chose yourself. Use Save as and choose the file again.".into());
  }
  safe_write(&real, &body(&request)?).map_err(|e| message(&e))
}

/// Writes one of the app's own files: settings, recent projects, the recovery copy.
#[tauri::command(async)]
fn save_app_data<R: Runtime>(app: AppHandle<R>, request: Request<'_>) -> Result<(), String> {
  let key = header(&request, "key")?;
  if !is_plain_name(&key) {
    return Err(format!("“{key}” is not a name for one of the app's own files."));
  }
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  std::fs::create_dir_all(&dir).and_then(|()| safe_write(&dir.join(key), &body(&request).map_err(std::io::Error::other)?)).map_err(|e| message(&e))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    // Remembers folders and files the user picked, so remembered art folders can be read after a restart.
    // Must come after the fs plugin: it restores into the fs plugin's scope.
    .plugin(tauri_plugin_persisted_scope::init())
    // Updates from GitHub releases (see docs/updates.md); process restarts the app after one installs.
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    // These two need no entry in capabilities/default.json: Tauri only asks for one once build.rs lists the app's own commands.
    .invoke_handler(tauri::generate_handler![save_file, save_app_data])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
