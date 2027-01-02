//! Writing files so that a save that fails leaves the old file whole. Only `std` here: `rustc --test` runs these tests
//! alone, on every system the app is built for, without building the app.

use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::{Component, Path, PathBuf};
use std::thread::sleep;
use std::time::Duration;

/// Writes `data` beside the real file and puts it in its place only when it is complete and on the disk.
/// On an error the old file is as it was, and nothing is left beside it; only `write_over` can do no better than before.
pub fn safe_write(path: &Path, data: &[u8]) -> io::Result<()> {
  write(path, data, &may_pass)
}

/// `passes` says which refusals are worth another try. It is `may_pass` for all but one test, which has no Windows.
fn write(path: &Path, data: &[u8], passes: &dyn Fn(&io::Error) -> bool) -> io::Result<()> {
  let target = real_path(path)?;
  let old = patient(passes, || match fs::metadata(&target) {
    // Opened for writing and closed again, untouched: a file that is locked or not ours refuses here, as it always
    // did. Only the folder has a say in a rename, so that alone would replace it.
    Ok(m) if m.is_file() => OpenOptions::new().write(true).open(&target).map(|_| Some(m)),
    Ok(_) => Ok(None),
    Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
    Err(e) => Err(e),
  })?;
  let (temp, file) = match patient(passes, || create_beside(&target)) {
    Err(e) if e.kind() == ErrorKind::PermissionDenied && old.is_some() => return write_over(&target, data),
    made => made?,
  };
  // `fill` closes the file: Windows neither renames nor deletes an open one.
  let done = fill(file, data, old.as_ref()).and_then(|()| patient(passes, || fs::rename(&temp, &target)));
  if done.is_err() {
    let _ = fs::remove_file(&temp);
  }
  done
}

fn fill(mut file: File, data: &[u8], old: Option<&Metadata>) -> io::Result<()> {
  // Before any data goes in. Some network drives and USB sticks have no permissions to set; that must not stop a save.
  if let Some(old) = old {
    let _ = file.set_permissions(old.permissions());
  }
  file.write_all(data)?;
  sync(&file)
}

/// For a folder that lets no new file in: straight into the old one, the only way left.
fn write_over(target: &Path, data: &[u8]) -> io::Result<()> {
  let mut file = OpenOptions::new().write(true).truncate(true).open(target)?;
  file.write_all(data).and_then(|()| sync(&file)).map_err(|e| {
    io::Error::new(e.kind(), format!("The file could not be written to the end, and what was in it before is gone. Save again now, in another folder. ({e})"))
  })
}

/// A new file in the same folder, so that the rename stays on one drive. A name that is taken is never reused: it is
/// another write going on right now, or left by one that was cut off.
fn create_beside(target: &Path) -> io::Result<(PathBuf, File)> {
  let name = target.file_name().ok_or(ErrorKind::InvalidFilename)?.to_string_lossy();
  let mut turn = 0;
  loop {
    let temp = target.with_file_name(temp_name(&name, turn));
    match OpenOptions::new().write(true).create_new(true).open(&temp) {
      Err(e) if e.kind() == ErrorKind::AlreadyExists && turn < 100 => turn += 1,
      made => return made.map(|file| (temp, file)),
    }
  }
}

/// `.<name>.<process id>.saving`, the name cut so that all of it stays under 200 bytes.
fn temp_name(name: &str, turn: u32) -> String {
  let id = std::process::id();
  let end = if turn == 0 { format!(".{id}.saving") } else { format!(".{id}-{turn}.saving") };
  format!(".{}{end}", &name[..name.floor_char_boundary(198 - end.len())])
}

/// Waits until the data is on the disk, so that the rename can't get there first. A full disk or a lost network drive
/// may only show here. Drives that can't do this say so, and that is no reason to refuse the save.
fn sync(file: &File) -> io::Result<()> {
  match file.sync_all() {
    Err(e) if cannot_sync(&e) => plain_sync(file),
    r => r,
  }
}

fn cannot_sync(e: &io::Error) -> bool {
  matches!(e.kind(), ErrorKind::Unsupported | ErrorKind::InvalidInput) || e.raw_os_error().is_some_and(|c| cannot_sync_codes(std::env::consts::OS).contains(&c))
}

/// Each system's own numbers for it. The kinds alone don't do: Rust has none for some of these, and not in every version.
fn cannot_sync_codes(system: &str) -> &'static [i32] {
  match system {
    "windows" => &[1, 50], // incorrect function, not supported
    "macos" => &[22, 25, 45, 102], // 45 is what a shared Windows folder answers
    _ => &[22, 95],
  }
}

/// On a Mac `sync_all` asks for more than network drives can do; the ordinary call still tells of a failed write.
#[cfg(target_vendor = "apple")]
fn plain_sync(file: &File) -> io::Result<()> {
  use std::os::fd::AsRawFd;
  unsafe extern "C" {
    safe fn fsync(fd: std::ffi::c_int) -> std::ffi::c_int;
  }
  if fsync(file.as_raw_fd()) == 0 {
    return Ok(());
  }
  let e = io::Error::last_os_error();
  if cannot_sync(&e) { Ok(()) } else { Err(e) }
}

#[cfg(not(target_vendor = "apple"))]
fn plain_sync(_: &File) -> io::Result<()> {
  Ok(())
}

/// Virus scanners, indexing and cloud folders hold a file on Windows for a moment after it changes, so a refusal there
/// is tried again for half a second.
fn patient<T>(passes: &dyn Fn(&io::Error) -> bool, mut act: impl FnMut() -> io::Result<T>) -> io::Result<T> {
  for _ in 0..10 {
    match act() {
      Err(e) if passes(&e) => sleep(Duration::from_millis(50)),
      r => return r,
    }
  }
  act()
}

fn may_pass(e: &io::Error) -> bool {
  is_held(e) || (cfg!(windows) && e.kind() == ErrorKind::PermissionDenied)
}

/// Windows' own numbers for a file (32) or a part of it (33) that another program holds.
fn is_held(e: &io::Error) -> bool {
  cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33))
}

/// Where `path` really is: every link followed, also in the folders above, and also when the file is not there yet.
/// The file plugin checks this same path against what the GM picked.
pub fn real_path(path: &Path) -> io::Result<PathBuf> {
  resolve(path, 0)
}

fn resolve(path: &Path, links: u32) -> io::Result<PathBuf> {
  if let Ok(real) = fs::canonicalize(path) {
    return Ok(real);
  }
  if fs::symlink_metadata(path).is_ok_and(|m| m.is_symlink()) {
    if links == 40 {
      return Err(io::Error::other("This file is a link that leads back to itself. Save in another place."));
    }
    let to = fs::read_link(path)?;
    // `join` keeps only `to` when that is a whole path.
    return resolve(&path.parent().unwrap_or(Path::new("")).join(to), links + 1);
  }
  let mut parts = path.components();
  let last = parts.next_back();
  let above = parts.as_path();
  Ok(match last {
    Some(Component::Normal(name)) if !above.as_os_str().is_empty() => resolve(above, links)?.join(name),
    Some(Component::ParentDir) if !above.as_os_str().is_empty() => {
      let mut real = resolve(above, links)?;
      real.pop();
      real
    }
    _ => path.to_path_buf(),
  })
}

/// What a failed write means for the GM, with the system's own words after it for a bug report.
pub fn message(e: &io::Error) -> String {
  if e.get_ref().is_some() {
    return e.to_string(); // already our own words
  }
  let why = match e.kind() {
    _ if is_held(e) => "Another program is using this file. Close it there and try again, or save under another name.",
    ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "The disk is full. Make some room and try again, or save in another place.",
    ErrorKind::NotFound => "The folder is not there. Is the drive or USB stick still connected? You can also save in another place.",
    ErrorKind::PermissionDenied => "Writing here is not allowed. The file or folder may be locked, or another program may be using the file. Try again, or save in another place.",
    ErrorKind::ReadOnlyFilesystem => "This drive can only be read. Save in another place.",
    ErrorKind::IsADirectory => "There is a folder with that name. Save under another name.",
    ErrorKind::InvalidFilename => "This name can't be used here. Save under a shorter or simpler name.",
    _ => "The file could not be written. Is the drive still connected? You can also save in another place.",
  };
  format!("{why} ({e})")
}

/// The same for the app's own files, which the GM didn't put anywhere: settings, saved rooms, art packs.
pub fn own_message(e: &io::Error) -> String {
  if e.get_ref().is_some() {
    return e.to_string();
  }
  let why = match e.kind() {
    _ if is_held(e) => "Another program is using this file. Close it there and try again.",
    ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "The disk is full. Make some room and try again.",
    ErrorKind::PermissionDenied => "Cartogrim is not allowed to change this file. It may be locked, or another program may be using it. Try again.",
    ErrorKind::ReadOnlyFilesystem => "This drive can only be read, so nothing on it can change.",
    _ => "Cartogrim's own folder on this computer could not be used. Close Cartogrim, start it again and try once more.",
  };
  format!("{why} ({e})")
}

/// Undoes the web side's `encodeURIComponent`; `None` when the text is damaged.
pub fn percent_decode(text: &[u8]) -> Option<String> {
  let mut out = Vec::with_capacity(text.len());
  let mut rest = text.iter();
  let hex = |c: Option<&u8>| c.and_then(|c| (*c as char).to_digit(16));
  while let Some(&c) = rest.next() {
    out.push(if c == b'%' { (hex(rest.next())? * 16 + hex(rest.next())?) as u8 } else { c });
  }
  String::from_utf8(out).ok()
}

/// Names of the files directly in `dir` that start with `prefix`. Folders and hidden files are left out, and a folder that
/// isn't there yet has none.
pub fn list_files(dir: &Path, prefix: &str) -> io::Result<Vec<String>> {
  let entries = match fs::read_dir(dir) {
    Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
    read => read?,
  };
  let mut names = Vec::new();
  for entry in entries {
    let entry = entry?;
    if let Ok(name) = entry.file_name().into_string() {
      if name.starts_with(prefix) && is_plain_name(&name) && entry.file_type()?.is_file() {
        names.push(name);
      }
    }
  }
  Ok(names)
}

/// Deletes a file; one that is gone already is fine.
pub fn remove(path: &Path) -> io::Result<()> {
  match patient(&may_pass, || fs::remove_file(path)) {
    Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
    done => done,
  }
}

/// Whether `name` can only be a file directly in the folder it is put in. Hidden names are refused too: the list of
/// files the GM let the app use is one.
pub fn is_plain_name(name: &str) -> bool {
  !name.is_empty() && !name.starts_with('.') && !name.contains(['/', '\\', ':', '\0'])
}

#[cfg(test)]
mod tests {
  use super::*;

  /// A folder of its own for each test, gone afterwards.
  struct Folder(PathBuf);
  impl Folder {
    fn new(name: &str) -> Self {
      let dir = std::env::temp_dir().join(format!("map-maker-{name}-{}", std::process::id()));
      let _ = fs::remove_dir_all(&dir);
      fs::create_dir_all(&dir).unwrap();
      Self(dir)
    }
    fn file(&self, name: &str) -> PathBuf {
      self.0.join(name)
    }
    fn names(&self) -> Vec<String> {
      let mut names: Vec<String> = fs::read_dir(&self.0).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
      names.sort();
      names
    }
  }
  impl Drop for Folder {
    fn drop(&mut self) {
      let _ = fs::remove_dir_all(&self.0);
    }
  }

  #[cfg(unix)]
  fn link(to: &Path, at: &Path) -> bool {
    std::os::unix::fs::symlink(to, at).unwrap();
    true
  }
  /// Windows lets only some accounts make links; without one there is nothing to test.
  #[cfg(windows)]
  fn link(to: &Path, at: &Path) -> bool {
    std::os::windows::fs::symlink_file(to, at).is_ok()
  }

  #[test]
  fn writes_a_new_file_and_leaves_nothing_else() {
    let dir = Folder::new("new");
    safe_write(&dir.file("Der König 100%.mapproject"), b"one").unwrap();
    assert_eq!(fs::read(dir.file("Der König 100%.mapproject")).unwrap(), b"one");
    assert_eq!(dir.names(), ["Der König 100%.mapproject"]);
  }

  #[test]
  fn replaces_a_file_whole_and_leaves_nothing_else() {
    let dir = Folder::new("replace");
    let file = dir.file("a.mapproject");
    fs::write(&file, b"a much longer old file").unwrap();
    safe_write(&file, b"new").unwrap();
    assert_eq!(fs::read(&file).unwrap(), b"new");
    safe_write(&file, b"").unwrap();
    assert_eq!(fs::read(&file).unwrap(), b"");
    assert_eq!(dir.names(), ["a.mapproject"]);
  }

  /// Whoever has the old file open goes on seeing the old bytes: they were never emptied or written over.
  #[cfg(unix)]
  #[test]
  fn never_touches_the_old_bytes() {
    use std::io::Read;
    let dir = Folder::new("untouched");
    let file = dir.file("a.mapproject");
    fs::write(&file, b"old").unwrap();
    let mut open = File::open(&file).unwrap();
    safe_write(&file, b"new").unwrap();
    let mut seen = Vec::new();
    open.read_to_end(&mut seen).unwrap();
    assert_eq!(seen, b"old");
  }

  /// The file is complete beside the old one by the time the last step fails, so that step cleans up.
  #[test]
  fn a_failed_rename_is_an_error_and_leaves_nothing() {
    let dir = Folder::new("rename");
    fs::create_dir(dir.file("a.mapproject")).unwrap();
    fs::write(dir.file("a.mapproject").join("inside"), b"x").unwrap();
    assert!(safe_write(&dir.file("a.mapproject"), b"new").is_err());
    assert_eq!(dir.names(), ["a.mapproject"]);
    assert_eq!(fs::read(dir.file("a.mapproject").join("inside")).unwrap(), b"x");
  }

  #[test]
  fn a_missing_folder_is_an_error() {
    let dir = Folder::new("missing");
    let e = safe_write(&dir.file("gone").join("a.mapproject"), b"new").unwrap_err();
    assert_eq!(e.kind(), ErrorKind::NotFound);
    assert!(dir.names().is_empty());
  }

  #[test]
  fn a_link_stays_a_link_and_its_file_is_replaced() {
    let dir = Folder::new("link");
    fs::create_dir(dir.file("real")).unwrap();
    let real = dir.file("real").join("a.mapproject");
    fs::write(&real, b"old").unwrap();
    // A link to a link, the second one written relative to its folder.
    if !link(&Path::new("real").join("a.mapproject"), &dir.file("second")) || !link(&dir.file("second"), &dir.file("first")) {
      return;
    }
    safe_write(&dir.file("first"), b"new").unwrap();
    assert!(fs::symlink_metadata(dir.file("first")).unwrap().is_symlink());
    assert!(fs::symlink_metadata(dir.file("second")).unwrap().is_symlink());
    assert_eq!(fs::read(&real).unwrap(), b"new");
    assert_eq!(dir.names(), ["first", "real", "second"]);
    assert_eq!(fs::read_dir(dir.file("real")).unwrap().count(), 1);
  }

  #[test]
  fn real_path_follows_links_even_to_what_is_not_there_yet() {
    let dir = Folder::new("real");
    let base = fs::canonicalize(&dir.0).unwrap();
    assert_eq!(real_path(&dir.file("new")).unwrap(), base.join("new"));
    assert_eq!(real_path(&dir.file("no").join("..").join("new")).unwrap(), base.join("new"));
    if link(Path::new("missing"), &dir.file("to-missing")) {
      assert_eq!(real_path(&dir.file("to-missing")).unwrap(), base.join("missing"));
      assert!(link(Path::new("round-b"), &dir.file("round-a")) && link(Path::new("round-a"), &dir.file("round-b")));
      assert!(real_path(&dir.file("round-a")).is_err());
    }
  }

  #[test]
  fn a_name_of_255_bytes_saves() {
    let dir = Folder::new("long");
    let name = format!("{}.mapp", "é".repeat(125));
    assert_eq!(name.len(), 255);
    safe_write(&dir.file(&name), b"one").unwrap();
    safe_write(&dir.file(&name), b"two").unwrap();
    assert_eq!(fs::read(dir.file(&name)).unwrap(), b"two");
    assert_eq!(dir.names().len(), 1);
  }

  #[test]
  fn the_name_beside_is_hidden_short_and_our_own() {
    let id = std::process::id();
    assert_eq!(temp_name("a.mapproject", 0), format!(".a.mapproject.{id}.saving"));
    assert_eq!(temp_name("a.mapproject", 2), format!(".a.mapproject.{id}-2.saving"));
    for name in ["é".repeat(127), format!("x{}", "é".repeat(127)), "🗺".repeat(63)] {
      let temp = temp_name(&name, 99);
      assert!(temp.len() < 200 && temp.len() > 190, "{} bytes", temp.len());
      assert!(temp.ends_with(&format!(".{id}-99.saving")));
    }
  }

  /// Left by a save that was cut off, by an app that had the same number: it neither stops a save nor is it ours to delete.
  #[test]
  fn a_leftover_file_is_no_hindrance() {
    let dir = Folder::new("leftover");
    let left = temp_name("a.mapproject", 0);
    fs::write(dir.file(&left), b"half").unwrap();
    safe_write(&dir.file("a.mapproject"), b"new").unwrap();
    assert_eq!(fs::read(dir.file("a.mapproject")).unwrap(), b"new");
    assert_eq!(fs::read(dir.file(&left)).unwrap(), b"half");
    assert_eq!(dir.names().len(), 2);
  }

  #[test]
  fn writes_to_one_file_at_the_same_time_leave_one_of_them_whole() {
    let dir = Folder::new("together");
    let file = dir.file("a.mapproject");
    let save = |n: u8| safe_write(&file, &vec![n; 200_000 + n as usize]);
    save(1).unwrap();
    std::thread::scope(|s| {
      for n in 1..=8u8 {
        s.spawn(move || {
          for _ in 0..10 {
            let r = save(n);
            // Windows can't always say where a file is while another thread puts a new one in its place. That write may
            // then fail, as long as nobody sees a half-written file and nothing is left behind.
            if !cfg!(windows) {
              r.unwrap();
            }
          }
        });
      }
      for _ in 0..200 {
        // On Windows the name can be busy for the moment it changes hands.
        let Ok(seen) = fs::read(&file) else { continue };
        assert!(seen.len() == 200_000 + seen[0] as usize && seen.iter().all(|b| *b == seen[0]), "a half-written file of {} bytes was seen", seen.len());
      }
    });
    assert_eq!(dir.names(), ["a.mapproject"]);
  }

  #[cfg(unix)]
  #[test]
  fn keeps_who_may_read_the_file() {
    use std::os::unix::fs::PermissionsExt;
    let dir = Folder::new("mode");
    let file = dir.file("a.mapproject");
    fs::write(&file, b"old").unwrap();
    fs::set_permissions(&file, fs::Permissions::from_mode(0o640)).unwrap();
    safe_write(&file, b"new").unwrap();
    assert_eq!(fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o640);
  }

  /// Root may write anywhere, so there these two have nothing to see.
  #[cfg(unix)]
  fn is_root(dir: &Folder) -> bool {
    use std::os::unix::fs::MetadataExt;
    fs::metadata(&dir.0).unwrap().uid() == 0
  }

  #[cfg(unix)]
  #[test]
  fn a_folder_that_takes_no_new_files_still_saves_the_one_there() {
    use std::os::unix::fs::PermissionsExt;
    let dir = Folder::new("closed");
    if is_root(&dir) {
      return;
    }
    fs::write(dir.file("a.mapproject"), b"a longer old file").unwrap();
    fs::set_permissions(&dir.0, fs::Permissions::from_mode(0o555)).unwrap();
    let (old, new) = (safe_write(&dir.file("a.mapproject"), b"new"), safe_write(&dir.file("b.mapproject"), b"new"));
    fs::set_permissions(&dir.0, fs::Permissions::from_mode(0o755)).unwrap();
    old.unwrap();
    assert_eq!(new.unwrap_err().kind(), ErrorKind::PermissionDenied);
    assert_eq!(fs::read(dir.file("a.mapproject")).unwrap(), b"new");
    assert_eq!(dir.names(), ["a.mapproject"]);
  }

  /// A virus scanner refuses for a moment only: giving up at once would mean the one way that empties the old file.
  #[cfg(unix)]
  #[test]
  fn a_folder_that_refuses_for_a_moment_still_leaves_the_old_bytes_alone() {
    use std::io::Read;
    use std::os::unix::fs::PermissionsExt;
    let dir = Folder::new("moment");
    if is_root(&dir) {
      return;
    }
    let file = dir.file("a.mapproject");
    fs::write(&file, b"old").unwrap();
    let mut open = File::open(&file).unwrap();
    fs::set_permissions(&dir.0, fs::Permissions::from_mode(0o555)).unwrap();
    // The folder lets files in again right after its first refusal.
    let passes = |e: &io::Error| e.kind() == ErrorKind::PermissionDenied && fs::set_permissions(&dir.0, fs::Permissions::from_mode(0o755)).is_ok();
    let r = write(&file, b"new", &passes);
    fs::set_permissions(&dir.0, fs::Permissions::from_mode(0o755)).unwrap();
    r.unwrap();
    let mut seen = Vec::new();
    open.read_to_end(&mut seen).unwrap();
    assert_eq!(seen, b"old");
    assert_eq!(fs::read(&file).unwrap(), b"new");
    assert_eq!(dir.names(), ["a.mapproject"]);
  }

  /// The numbers as the systems' own headers have them, checked on every system.
  #[test]
  fn each_system_says_in_its_own_numbers_that_a_drive_cannot_sync() {
    // Mac: EINVAL, ENOTTY, ENOTSUP (what a Windows share answers), EOPNOTSUPP; not EIO, ENOSPC, EDQUOT.
    for (system, cannot, real) in [("macos", &[22, 25, 45, 102][..], &[5, 28, 69][..]), ("windows", &[1, 50], &[5, 32, 39, 112]), ("linux", &[22, 95], &[5, 28, 122])] {
      for code in cannot {
        assert!(cannot_sync_codes(system).contains(code), "{system} {code}");
      }
      for code in real {
        assert!(!cannot_sync_codes(system).contains(code), "{system} {code}");
      }
    }
  }

  #[test]
  fn a_full_disk_is_never_taken_for_a_drive_that_cannot_sync() {
    let here = |code: i32| cannot_sync(&io::Error::from_raw_os_error(code));
    for code in cannot_sync_codes(std::env::consts::OS) {
      assert!(here(*code), "{code}");
    }
    assert!(!here(if cfg!(windows) { 112 } else { 28 }));
    assert!(!here(5));
  }

  /// All bytes went in and only the sync has no meaning there, as `/dev/null` answers on Linux: that is a save.
  #[cfg(target_os = "linux")]
  #[test]
  fn writing_over_a_file_that_cannot_sync_is_no_failure() {
    let null = Path::new("/dev/null");
    let file = OpenOptions::new().write(true).open(null).unwrap();
    assert!(cannot_sync(&file.sync_all().unwrap_err()));
    write_over(null, b"new").unwrap();
  }

  /// A new file could take its place all the same, but the GM locked it.
  #[test]
  fn a_read_only_file_stays_as_it_is() {
    let dir = Folder::new("locked");
    #[cfg(unix)]
    if is_root(&dir) {
      return;
    }
    let file = dir.file("a.mapproject");
    fs::write(&file, b"old").unwrap();
    let open = fs::metadata(&file).unwrap().permissions();
    let mut locked = open.clone();
    locked.set_readonly(true);
    fs::set_permissions(&file, locked).unwrap();
    let r = safe_write(&file, b"new");
    fs::set_permissions(&file, open).unwrap();
    assert_eq!(r.unwrap_err().kind(), ErrorKind::PermissionDenied);
    assert_eq!(fs::read(&file).unwrap(), b"old");
    assert_eq!(dir.names(), ["a.mapproject"]);
  }

  /// Another program may read and write the file, but doesn't let its name go: the last step fails.
  #[cfg(windows)]
  #[test]
  fn a_file_held_by_another_program_stays_whole() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = Folder::new("held");
    let file = dir.file("a.mapproject");
    fs::write(&file, b"old").unwrap();
    let held = OpenOptions::new().read(true).share_mode(3).open(&file).unwrap();
    let r = safe_write(&file, b"new");
    drop(held);
    assert!(message(&r.unwrap_err()).to_lowercase().contains("another program"));
    assert_eq!(fs::read(&file).unwrap(), b"old");
    assert_eq!(dir.names(), ["a.mapproject"]);
  }

  #[test]
  fn messages_are_plain_english_with_the_systems_words_after() {
    let says = |kind: ErrorKind| message(&kind.into());
    assert!(says(ErrorKind::StorageFull).starts_with("The disk is full."));
    assert!(says(ErrorKind::NotFound).contains("still connected"));
    assert!(says(ErrorKind::PermissionDenied).contains("another program"));
    assert!(says(ErrorKind::ReadOnlyFilesystem).contains("only be read"));
    assert!(says(ErrorKind::IsADirectory).contains("folder with that name"));
    assert!(says(ErrorKind::InvalidFilename).contains("shorter"));
    assert!(says(ErrorKind::BrokenPipe).contains(&format!("({})", io::Error::from(ErrorKind::BrokenPipe))));
    assert_eq!(message(&io::Error::other("Our own words.")), "Our own words.");
  }

  /// Nobody chose where the app's own files go, so nobody can put them elsewhere.
  #[test]
  fn messages_for_the_apps_own_files_never_talk_of_saving_elsewhere() {
    use ErrorKind::*;
    for kind in [StorageFull, QuotaExceeded, NotFound, PermissionDenied, ReadOnlyFilesystem, IsADirectory, InvalidFilename, BrokenPipe] {
      let e = io::Error::from(kind);
      let says = own_message(&e);
      assert!(!says.to_lowercase().contains("save"), "{says}");
      assert!(says.ends_with(&format!(". ({e})")), "{says}");
    }
    assert!(own_message(&StorageFull.into()).starts_with("The disk is full. Make some room and try again."));
    assert!(own_message(&PermissionDenied.into()).contains("another program"));
    assert!(own_message(&ReadOnlyFilesystem.into()).contains("only be read"));
    assert_eq!(own_message(&io::Error::other("Our own words.")), "Our own words.");
    #[cfg(windows)]
    assert!(own_message(&io::Error::from_raw_os_error(32)).starts_with("Another program is using this file. Close it there and try again."));
  }

  #[test]
  fn percent_decode_undoes_what_the_web_side_did() {
    assert_eq!(percent_decode(b"%2Fmaps%2FCaf%C3%A9%20100%25%2Fa.mapproject").as_deref(), Some("/maps/Café 100%/a.mapproject"));
    assert_eq!(percent_decode(b"C%3A%5CMaps%5C%f0%9f%97%ba.mapproject").as_deref(), Some("C:\\Maps\\🗺.mapproject"));
    assert_eq!(percent_decode(b"plain-name_1.json").as_deref(), Some("plain-name_1.json"));
    for bad in [&b"100%"[..], b"%2", b"%zz", b"%+1", b"%C3", b"\xff"] {
      assert_eq!(percent_decode(bad), None, "{bad:?}");
    }
  }

  #[test]
  fn only_plain_names_go_in_the_apps_own_folder() {
    for good in ["autosave.mapproject", "settings.json", "a b.json"] {
      assert!(is_plain_name(good), "{good}");
    }
    for bad in ["", ".", "..", ".persisted-scope", "../a", "a/b", "a\\b", "/a", "C:a", "a:stream", "a\0"] {
      assert!(!is_plain_name(bad), "{bad}");
    }
  }

  #[test]
  fn lists_plain_files_with_the_prefix() {
    let dir = Folder::new("list");
    for name in ["room-a.battlemap", "settings.json", ".room-b.battlemap"] {
      fs::write(dir.file(name), b"x").unwrap();
    }
    fs::create_dir(dir.file("room-c")).unwrap();
    assert_eq!(list_files(&dir.0, "room-").unwrap(), ["room-a.battlemap"]);
    assert!(list_files(&dir.file("gone"), "room-").unwrap().is_empty());
  }

  #[test]
  fn removing_a_file_that_is_gone_is_fine() {
    let dir = Folder::new("remove");
    fs::write(dir.file("room-a.battlemap"), b"x").unwrap();
    remove(&dir.file("room-a.battlemap")).unwrap();
    assert!(dir.names().is_empty());
    remove(&dir.file("room-a.battlemap")).unwrap();
  }
}
