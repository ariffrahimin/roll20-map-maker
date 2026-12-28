mod safe_write;

use safe_write::{is_plain_name, list_files, message, own_message, percent_decode, real_path, remove, safe_write};
use serde::Deserialize;
use std::borrow::Cow;
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request};
use tauri::menu::{Menu, MenuItem, MenuItemKind};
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

// All commands are `(async)`: that runs them off the main thread, so a slow drive doesn't freeze the window.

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

/// The app's own folder, and the place in it of one of the app's own files.
fn own_file<R: Runtime>(app: &AppHandle<R>, key: &str) -> Result<(PathBuf, PathBuf), String> {
  if !is_plain_name(key) {
    return Err(format!("“{key}” is not a name for one of the app's own files."));
  }
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  let file = dir.join(key);
  Ok((dir, file))
}

/// Writes one of the app's own files: settings, recent projects, the recovery copy, saved rooms.
#[tauri::command(async)]
fn save_app_data<R: Runtime>(app: AppHandle<R>, request: Request<'_>) -> Result<(), String> {
  let key = header(&request, "key")?;
  let (dir, file) = own_file(&app, &key)?;
  std::fs::create_dir_all(dir).and_then(|()| safe_write(&file, &body(&request).map_err(std::io::Error::other)?)).map_err(|e| own_message(&e))
}

/// Names of the app's own files that start with `prefix`.
#[tauri::command(async)]
fn list_app_data<R: Runtime>(app: AppHandle<R>, prefix: String) -> Result<Vec<String>, String> {
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
  list_files(&dir, &prefix).map_err(|e| own_message(&e))
}

/// Deletes one of the app's own files.
#[tauri::command(async)]
fn delete_app_data<R: Runtime>(app: AppHandle<R>, key: String) -> Result<(), String> {
  remove(&own_file(&app, &key)?.1).map_err(|e| own_message(&e))
}

/// Shows the window, also when it is minimised or behind others.
fn to_front<R: Runtime>(app: &AppHandle<R>) {
  if let Some(window) = app.get_webview_window("main") {
    let _ = window.show().and_then(|()| window.unminimize()).and_then(|()| window.set_focus());
  }
}

/// Tauri's own menu for a Mac, but with a Quit that asks. The system's Quit, last in the first menu, ends the app past the
/// question about unsaved work. Compiled on every system, so that a build on any of them checks it.
fn mac_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
  let menu = Menu::default(app)?;
  if let Some(MenuItemKind::Submenu(first)) = menu.items()?.first() {
    first.remove_at(first.items()?.len().saturating_sub(1))?;
    first.append(&MenuItem::with_id(app, "quit", "Quit Map Maker", true, Some("Cmd+Q"))?)?;
  }
  Ok(menu)
}

/// Closes the window as its close button does, so the web side asks first (guardClose in src/platform/tauri.ts).
/// The question is part of the page, so the window comes forward: minimised, it would ask unseen.
fn quit<R: Runtime>(app: &AppHandle<R>) {
  to_front(app);
  if let Some(window) = app.get_webview_window("main") {
    let _ = window.close();
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let mut builder = tauri::Builder::default();
  if cfg!(target_os = "macos") {
    builder = builder.menu(mac_menu).on_menu_event(|app, event| if event.id() == "quit" { quit(app) });
  }
  builder
    // First, so that a second copy ends before it touches anything. The copy already open comes to the front instead.
    .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| to_front(app)))
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    // Remembers folders and files the user picked, so remembered art folders can be read after a restart.
    // Must come after the fs plugin: it restores into the fs plugin's scope.
    .plugin(tauri_plugin_persisted_scope::init())
    // Updates through the website, or straight from GitHub's releases (see docs/updates.md); process restarts the app after one installs.
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    // Opens the website's pages in the browser. Links in the app's own page stay as they are.
    .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
    // These need no entry in capabilities/default.json: Tauri only asks for one once build.rs lists the app's own commands.
    .invoke_handler(tauri::generate_handler![save_file, save_app_data, list_app_data, delete_app_data])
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
