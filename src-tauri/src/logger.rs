// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
//! Tur basina tek satir disk logu. Grafik ve gecmise bakis buradan okunur.
//!
//! Format (sabit, bozma): `yerel-iso | source=.. | level=.. | tone=..
//! | desired=.. [| read=..] [| written=..] | applied=.. | theme=.. | note=..`
//! `read` okunan, `written` bu turda yazilan degerdir; eski satirlarda yok.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

const MAX_LINES: usize = 500;

/// Yazma islemlerini (ekle + yeniden yaz) kilitleyen kilit: ayni andaki iki
/// log yazisi satiri kayip etmesin. Log semasi DEGISMEZ.
static LOCK: Mutex<()> = Mutex::new(());

fn guard() -> MutexGuard<'static, ()> {
    match LOCK.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    }
}

/// Gecici yazma dosyasinin adi: PID ekli ki paralel yazismalar cakismasin.
fn tmp_path(path: &Path) -> PathBuf {
    path.with_extension(format!("log.tmp-{}", std::process::id()))
}

/// Ayni dizinde gecici dosya + rename ile atomik yayin. Yazma ya da rename
/// basarisiz olursa gecici dosya temizlenir; hedef dosya yarim kalmaz.
fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("log dizini olusturulamadi: {e}"))?;
    }
    let tmp = tmp_path(path);
    if let Err(e) = fs::write(&tmp, text) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("log temp yazilamadi: {e}"));
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("log yeniden adlandirilamadi: {e}"));
    }
    Ok(())
}

fn render(lines: &[String]) -> String {
    let mut out = lines.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

fn trim_tail(lines: &mut Vec<String>, max: usize) {
    if lines.len() > max {
        let cut = lines.len() - max;
        lines.drain(..cut);
    }
}

/// Tek kullanimlik geri alma yuvasi. Sinirli: yalnizca en son temizlemenin
/// (en fazla 500 satir) snapshot'i tutulur; yeni temizleme eski anahtari
/// gecersiz kilar. Anahtar monoton artan `generation`dir.
#[derive(Default)]
struct UndoState {
    generation: u64,
    latest: Option<UndoEntry>,
}

struct UndoEntry {
    token: u64,
    lines: Vec<String>,
}

static UNDO: Mutex<UndoState> = Mutex::new(UndoState {
    generation: 0,
    latest: None,
});

fn undo_guard() -> MutexGuard<'static, UndoState> {
    match UNDO.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    }
}

/// Log'un en yeni `MAX_LINES` satirini dondurur (kronolojik).
#[allow(dead_code)] // test/tanı aracı: Tauri komutu değil, lib içinde kullanılmıyor.
pub fn snapshot_lines() -> Result<Vec<String>, String> {
    let _guard = guard();
    snapshot_at(&log_path()?)
}

#[allow(dead_code)] // test/tanı aracı: Tauri komutu değil, lib içinde kullanılmıyor.
fn snapshot_at(path: &Path) -> Result<Vec<String>, String> {
    read_tail(path, MAX_LINES)
}

/// Snapshot'i dosyaya yazar. `keep_new` ise arada eklenen satirlar korunur;
/// her durumda en yeni `MAX_LINES` satir tutulur ve sira kronolojiktir.
/// Tauri komutu DEGILDIR: kullanici girdisiyle rastgele satir yazilamaz.
#[allow(dead_code)] // test/tanı aracı: IPC'ye açılmaz (rastgele satır girişi yok).
pub fn restore_lines(lines: &[String], keep_new: bool) -> Result<(), String> {
    let _guard = guard();
    restore_lines_at(&log_path()?, lines, keep_new)
}

fn restore_lines_at(path: &Path, lines: &[String], keep_new: bool) -> Result<(), String> {
    let mut merged: Vec<String> = lines.iter().filter(|l| !l.is_empty()).cloned().collect();
    trim_tail(&mut merged, MAX_LINES);
    if keep_new {
        merged.extend(read_tail(path, MAX_LINES)?);
        trim_tail(&mut merged, MAX_LINES);
    }
    write_atomic(path, &render(&merged))
}

/// Temizler ve snapshot'i ayni kilit altinda geri alma yuvasina alir.
/// Donen anahtar yoksa (None) temizlenecek satir yoktu. Yazma basarisizsa
/// eski yuva oldugu gibi kalir; yeni anahtar yayinlanmaz.
pub fn clear_with_undo() -> Result<Option<u64>, String> {
    let _guard = guard();
    let path = log_path()?;
    let mut undo = undo_guard();
    clear_with_undo_at(&path, &mut undo)
}

fn clear_with_undo_at(path: &Path, undo: &mut UndoState) -> Result<Option<u64>, String> {
    let lines = read_tail(path, MAX_LINES)?;
    // Once dosyayi atomik olarak yayinla; basarisizsa yuva degismez.
    write_atomic(path, "")?;
    undo.generation = undo.generation.wrapping_add(1);
    let token = undo.generation;
    undo.latest = if lines.is_empty() {
        None
    } else {
        Some(UndoEntry { token, lines })
    };
    Ok(undo.latest.as_ref().map(|e| e.token))
}

/// Tek kullanimlik geri alma: snapshot ile temizlemeden sonra gelen yeni
/// satirlari birlestirir, en yeni 500'u tutar. Anahtar kullanilmis/eskiyse
/// hata doner; basarisiz yazimda anahtar tuketilmez (tekrar denenebilir).
pub fn restore_undo(token: u64) -> Result<(), String> {
    let _guard = guard();
    let path = log_path()?;
    let mut undo = undo_guard();
    restore_undo_at(&path, &mut undo, token)
}

fn restore_undo_at(path: &Path, undo: &mut UndoState, token: u64) -> Result<(), String> {
    let snapshot = match undo.latest.as_ref() {
        Some(entry) if entry.token == token => entry.lines.clone(),
        _ => return Err("geri alma anahtari gecersiz veya kullanilmis".to_string()),
    };
    restore_lines_at(path, &snapshot, true)?;
    undo.latest = None;
    undo.generation = undo.generation.wrapping_add(1);
    Ok(())
}

/// Log dosyasının tam yolu. `open_log` komutu bunu kullanıcıya açar; yol
/// uygulama tarafında hesaplanır (kullanıcı girdisi yok → yol geçişi yok).
pub fn log_path() -> Result<PathBuf, String> {
    let home = std::env::var("USERPROFILE").map_err(|e| format!("USERPROFILE yok: {e}"))?;
    Ok(PathBuf::from(home)
        .join(".config")
        .join("opencode")
        .join("smart-screen.log"))
}

pub fn log_tick(line: &str) {
    let _guard = guard();
    if let Ok(path) = log_path() {
        let _ = append_line(&path, line);
    }
}

/// Log satırı için **yerel** RFC3339 damga (saniye duyarlığı).
///
/// v2.9: üç Rust yazıcı (`colortemp`, `hdr`, `lib` setup) `Utc::now()` ile
/// nanosecond'lu UTC yazıyordu; JS tarafı ise yerel saat yazıyordu. Aynı
/// dosyada iki zaman dilimi = satırlar sıralanamaz, "ne zaman oldu" sorusu
/// cevapsız kalıyordu (canlı log'da görüldü: 01:07 yerel ile 22:07Z yan yana).
/// Tek biçim: `2026-10-29T01:07:15+03:00` — `orchestr.localIso` ile birebir.
pub fn now_local() -> String {
    chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

pub fn read_lines(max: usize) -> Result<Vec<String>, String> {
    let _guard = guard();
    read_tail(&log_path()?, max)
}

pub fn clear_log() -> Result<(), String> {
    let _guard = guard();
    let path = log_path()?;
    write_atomic(&path, "")?;
    // Eski snapshot artik bu dosyayi tarif etmiyor: anahtari gecersiz kil.
    let mut undo = undo_guard();
    undo.generation = undo.generation.wrapping_add(1);
    undo.latest = None;
    Ok(())
}

fn append_line(path: &Path, line: &str) -> Result<(), String> {
    let mut lines = read_tail(path, usize::MAX)?;
    lines.push(line.to_string());
    trim_tail(&mut lines, MAX_LINES);
    write_atomic(path, &render(&lines))
}

fn read_tail(path: &Path, max: usize) -> Result<Vec<String>, String> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let text = fs::read_to_string(path).map_err(|e| format!("log okunamadi: {e}"))?;
    let mut lines: Vec<String> = text
        .lines()
        .filter(|l| !l.is_empty())
        .map(String::from)
        .collect();
    trim_tail(&mut lines, max);
    Ok(lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ss-log-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir.join(format!("{name}.log"))
    }

    #[test]
    fn appends_and_reads() {
        let p = tmp("append");
        append_line(&p, "a").unwrap();
        append_line(&p, "b").unwrap();
        assert_eq!(read_tail(&p, 10).unwrap(), vec!["a", "b"]);
        fs::remove_file(&p).ok();
    }

    #[test]
    fn read_tail_limits_to_last() {
        let p = tmp("tail");
        for i in 0..5 {
            append_line(&p, &format!("l{i}")).unwrap();
        }
        assert_eq!(read_tail(&p, 2).unwrap(), vec!["l3", "l4"]);
        fs::remove_file(&p).ok();
    }

    #[test]
    fn rotates_at_500() {
        let p = tmp("rotate");
        for i in 0..600 {
            append_line(&p, &format!("l{i}")).unwrap();
        }
        let lines = read_tail(&p, usize::MAX).unwrap();
        assert_eq!(lines.len(), 500);
        assert_eq!(lines.first().unwrap(), "l100");
        fs::remove_file(&p).ok();
    }

    #[test]
    fn missing_file_is_empty() {
        let p = std::env::temp_dir().join("ss-yok-bir-log.tmp");
        assert!(read_tail(&p, 5).unwrap().is_empty());
    }

    #[test]
    fn clear_empties() {
        let p = tmp("clear");
        append_line(&p, "x").unwrap();
        fs::write(&p, "").unwrap();
        assert!(read_tail(&p, 5).unwrap().is_empty());
        fs::remove_file(&p).ok();
    }

    #[test]
    fn append_creates_missing_parent_dirs() {
        let root = std::env::temp_dir().join(format!("ss-log-{}-nested", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let p = root.join("a").join("b").join("c.log");
        append_line(&p, "x").unwrap();
        assert_eq!(read_tail(&p, 5).unwrap(), vec!["x"]);
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn snapshot_returns_newest_500_in_order() {
        let p = tmp("snapshot");
        let lines: Vec<String> = (0..600).map(|i| format!("l{i}")).collect();
        restore_lines_at(&p, &lines, false).unwrap();
        let snap = snapshot_at(&p).unwrap();
        assert_eq!(snap.len(), MAX_LINES);
        assert_eq!(snap.first().unwrap(), "l100");
        assert_eq!(snap.last().unwrap(), "l599");
        fs::remove_file(&p).ok();
    }

    #[test]
    fn restore_keep_new_merges_new_rows_and_trims_oldest() {
        let p = tmp("restore-new");
        let snapshot: Vec<String> = (0..495).map(|i| format!("s{i}")).collect();
        restore_lines_at(&p, &snapshot, false).unwrap();
        for i in 0..10 {
            append_line(&p, &format!("n{i}")).unwrap();
        }
        restore_lines_at(&p, &snapshot, true).unwrap();
        let lines = read_tail(&p, usize::MAX).unwrap();
        assert_eq!(lines.len(), MAX_LINES);
        // 505 satirin en eski 5'i dustu; yeni satirlar sonda ve sirali.
        assert_eq!(lines.first().unwrap(), "s5");
        let expected_new: Vec<String> = (0..10).map(|i| format!("n{i}")).collect();
        assert_eq!(&lines[lines.len() - 10..], expected_new.as_slice());
        fs::remove_file(&p).ok();
    }

    #[test]
    fn restore_without_keep_new_replaces_and_truncates() {
        let p = tmp("restore-replace");
        restore_lines_at(&p, &["old1".into(), "old2".into()], false).unwrap();
        let snapshot: Vec<String> = (0..600).map(|i| format!("l{i}")).collect();
        restore_lines_at(&p, &snapshot, false).unwrap();
        let lines = read_tail(&p, usize::MAX).unwrap();
        assert_eq!(lines.len(), MAX_LINES);
        assert_eq!(lines.first().unwrap(), "l100");
        assert_eq!(lines.last().unwrap(), "l599");
        fs::remove_file(&p).ok();
    }

    #[test]
    fn clear_with_undo_restores_snapshot_plus_rows_arrived_meanwhile() {
        let p = tmp("undo-new-rows");
        let snapshot: Vec<String> = (0..10).map(|i| format!("s{i}")).collect();
        restore_lines_at(&p, &snapshot, false).unwrap();
        let mut undo = UndoState::default();
        let token = clear_with_undo_at(&p, &mut undo).unwrap().unwrap();
        assert!(read_tail(&p, MAX_LINES).unwrap().is_empty());
        append_line(&p, "yeni1").unwrap();
        append_line(&p, "yeni2").unwrap();
        restore_undo_at(&p, &mut undo, token).unwrap();
        let lines = read_tail(&p, MAX_LINES).unwrap();
        assert_eq!(lines.len(), 12);
        assert_eq!(lines.first().unwrap(), "s0");
        assert_eq!(lines.last().unwrap(), "yeni2");
        fs::remove_file(&p).ok();
    }

    #[test]
    fn undo_token_is_single_use_and_superseded_by_new_clear() {
        let p = tmp("undo-stale");
        restore_lines_at(&p, &["a".into()], false).unwrap();
        let mut undo = UndoState::default();
        let token1 = clear_with_undo_at(&p, &mut undo).unwrap().unwrap();
        restore_undo_at(&p, &mut undo, token1).unwrap();
        // Ayni anahtar ikinci kez kullanilamaz.
        assert!(restore_undo_at(&p, &mut undo, token1).is_err());

        append_line(&p, "b").unwrap();
        let token2 = clear_with_undo_at(&p, &mut undo).unwrap().unwrap();
        // Yeni temizleme eski anahtari gecersiz kilar.
        assert!(restore_undo_at(&p, &mut undo, token1).is_err());
        restore_undo_at(&p, &mut undo, token2).unwrap();
        // Ikinci temizleme aninda dosyada hem a hem b vardi.
        assert_eq!(read_tail(&p, MAX_LINES).unwrap(), vec!["a", "b"]);
        fs::remove_file(&p).ok();
    }

    #[test]
    fn clear_on_empty_log_yields_no_token() {
        let p = tmp("undo-empty");
        let _ = fs::remove_file(&p);
        let mut undo = UndoState::default();
        assert_eq!(clear_with_undo_at(&p, &mut undo).unwrap(), None);
        assert!(undo.latest.is_none());
        assert!(restore_undo_at(&p, &mut undo, 1).is_err());
    }

    #[test]
    fn failed_clear_write_is_atomic_and_publishes_no_undo() {
        let p = tmp("undo-clear-fail");
        let original = vec!["a".to_string(), "b".to_string()];
        restore_lines_at(&p, &original, false).unwrap();
        // Gecici dosya yolunu dizin yap: temp yazimi basarisiz olsun.
        let blocker = tmp_path(&p);
        fs::create_dir_all(&blocker).unwrap();
        let mut undo = UndoState::default();
        let err = clear_with_undo_at(&p, &mut undo).unwrap_err();
        assert!(err.contains("temp"), "beklenmeyen hata: {err}");
        assert!(
            undo.latest.is_none(),
            "basarisiz temizleme anahtar yayinladi"
        );
        assert_eq!(read_tail(&p, MAX_LINES).unwrap(), original);
        fs::remove_dir_all(&blocker).ok();
        // Engel kalkinca ayni dosya temizlenebilir.
        assert!(clear_with_undo_at(&p, &mut undo).unwrap().is_some());
        fs::remove_file(&p).ok();
    }

    #[test]
    fn failed_restore_keeps_token_for_retry() {
        let p = tmp("undo-restore-fail");
        restore_lines_at(&p, &["a".into(), "b".into()], false).unwrap();
        let mut undo = UndoState::default();
        let token = clear_with_undo_at(&p, &mut undo).unwrap().unwrap();
        let blocker = tmp_path(&p);
        fs::create_dir_all(&blocker).unwrap();
        assert!(restore_undo_at(&p, &mut undo, token).is_err());
        assert!(undo.latest.as_ref().is_some_and(|e| e.token == token));
        fs::remove_dir_all(&blocker).ok();
        restore_undo_at(&p, &mut undo, token).unwrap();
        assert_eq!(read_tail(&p, MAX_LINES).unwrap(), vec!["a", "b"]);
        fs::remove_file(&p).ok();
    }
}
