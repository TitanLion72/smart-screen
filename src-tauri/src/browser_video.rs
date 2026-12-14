// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
//! Chrome/Zen tarayicisinda on planda video oynatilip oynatilmadigi.
//!
//! Karar uc kaynagin birlikte dogrulanmasini ister: on plan penceresi
//! (dogru exe + monitoru kaplayan pencere + bos olmayan sekme basligi),
//! GSMTC oturumu (oynatiliyor durumda, tarayiciya eslesene AUMID) ve ayni
//! basligin hem sekmede hem medya basliginda gorunmesi. Tek basina tam
//! ekran (F11), tek basina baslik ya da tek basina oturum yeterli degildir;
//! hicbir hata `true` uretmez (fail-closed). Eslesme disinda hicbir baslik
//! geri dondurulmez, gunluge dusulmez; basliklar yalniz bellekte karsilastirilir.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use windows::core::HSTRING;
use windows::Media::MediaPlaybackType;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PROPVARIANT};
use windows::Win32::System::Variant::{VT_BSTR, VT_LPWSTR};
use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetSystemMetrics, GetWindowRect, GetWindowTextW, SM_CXSCREEN, SM_CYSCREEN,
};

/// Desteklenen tarayicilar: yalniz tam `chrome.exe` / `zen.exe` adi (kucuk
/// harf, yol kismina bakilmaz). Baska hicbir exe on plan sayilmaz.
const CHROME_EXE: &str = "chrome.exe";
const ZEN_EXE: &str = "zen.exe";
/// Chrome'un GSMTC oturumlarinda bildirdigi AppUserModelId.
const CHROME_AUMID: &str = "Chrome";
/// Tek probun toplam suresi: GSMTC IPC beklemesi bunu asmiyor.
const PROBE_TIMEOUT: Duration = Duration::from_secs(2);
/// Oturum toplama ust siniri (kotu niyetli/bozuk dokumantasyon kilitlenmesin).
const MAX_SESSIONS: u32 = 32;
/// IAsyncOperation bekleme adimi.
const POLL_STEP: Duration = Duration::from_millis(10);

/// Atomik olarak tek cagiran: spawn oncesi alinir, cagiran zaman asimina
/// ugrayinca ya da cikinca birakilir. Ikinci cagri is kuyruga girmeden
/// `false` doner.
static PROBE_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

/// Spawn oncesi rezerve edilen isci izinlerinin ust siniri: tuk takilan
/// bir iscinin yetim kalmasina izin verir ama ucuncu isciyi dogurmaz.
const MAX_WORKERS: usize = 2;
static WORKERS: AtomicUsize = AtomicUsize::new(0);

/// Cagiran korumasi: dususte birakilir (zaman asimi cikisi dahil).
struct CallerGuard;

impl Drop for CallerGuard {
    fn drop(&mut self) {
        PROBE_IN_FLIGHT.store(false, Ordering::Release);
    }
}

/// Isci izni: isci gercekten donene kadar sayaci tutar (zaman asimi sonrasi
/// yetim kalan isci dahil), dususte sayaci azaltir.
struct WorkerPermit<'a> {
    count: &'a AtomicUsize,
}

impl Drop for WorkerPermit<'_> {
    fn drop(&mut self) {
        self.count.fetch_sub(1, Ordering::AcqRel);
    }
}

/// Sayac `MAX_WORKERS` altindaysa atomik rezerve eder; degilse `None`.
fn try_reserve_worker(count: &AtomicUsize) -> Option<WorkerPermit<'_>> {
    let mut current = count.load(Ordering::Acquire);
    loop {
        if current >= MAX_WORKERS {
            return None;
        }
        match count.compare_exchange_weak(current, current + 1, Ordering::AcqRel, Ordering::Acquire)
        {
            Ok(_) => return Some(WorkerPermit { count }),
            Err(actual) => current = actual,
        }
    }
}

/// WinRT/MTA baslatmasi; dususte dengelenir (her `RoInitialize` bir
/// `RoUninitialize` ile kapanir, havuz parcacigi kirli kalmaz).
struct RoGuard;

impl RoGuard {
    fn new() -> Option<Self> {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }
            .is_ok()
            .then_some(Self)
    }
}

impl Drop for RoGuard {
    fn drop(&mut self) {
        unsafe { RoUninitialize() }
    }
}

/// WinRT `IAsyncOperation` sonucunu son tarihe kadar yoklar. Tip adini
/// anmadan calismak icin makro: `Status` degeri `Started == 0` (WinRT
/// `AsyncStatus` sirasi). Sure dolarsa ya da islem hata verirse `None`.
macro_rules! await_op {
    ($op:expr, $deadline:expr) => {{
        let op = $op;
        let mut result = None;
        loop {
            match op.Status() {
                Ok(status) if status.0 == 0 => {
                    if Instant::now() >= $deadline {
                        break;
                    }
                    std::thread::sleep(POLL_STEP);
                }
                Ok(_) => {
                    result = op.GetResults().ok();
                    break;
                }
                Err(_) => break,
            }
        }
        result
    }};
}

/// Oynatim turu (saf karar icin). GSMTC'nin iki ayri `PlaybackType`
/// alanindan cozumludur: biri `Music` diyorsa karar `Music`tir.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum PlaybackKind {
    Video,
    Music,
    Unknown,
}

/// GSMTC oturumunun karar icin gereken ozeti (baslik yalniz bellekte).
#[derive(Clone, Debug)]
struct SessionSnapshot {
    aumid: String,
    title: String,
    playing: bool,
    kind: PlaybackKind,
}

/// Saf karar girdisi. Canli toplama bunu doldurur; testler dogrudan kurar.
#[derive(Clone)]
struct DecideInput {
    requested_exe: String,
    foreground_exe: Option<String>,
    covering: bool,
    tab_title: Option<String>,
    window_aumid: Option<String>,
    sessions: Vec<SessionSnapshot>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum BrowserKind {
    Chrome,
    Zen,
}

/// Exe adini kucuk harfe cevirip yol kismini atar (`chrome.exe` kalir).
fn normalize_exe(exe: &str) -> String {
    let lower = exe.trim().trim_matches('"').to_lowercase();
    lower
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(&lower)
        .to_string()
}

/// Yalniz tam `chrome.exe` / `zen.exe` desteklenir; baska her sey `None`.
fn supported_browser(normalized_exe: &str) -> Option<BrowserKind> {
    match normalized_exe {
        CHROME_EXE => Some(BrowserKind::Chrome),
        ZEN_EXE => Some(BrowserKind::Zen),
        _ => None,
    }
}

/// Iki GSMTC `PlaybackType` alanini tek turde cozümler. Celiski varsa
/// guvenli taraf (`Music`) kazanir; ikisi de yoksa/bilinmiyorsa `Unknown`.
fn resolve_playback_kind(
    info: Option<MediaPlaybackType>,
    properties: Option<MediaPlaybackType>,
) -> PlaybackKind {
    let kind = |t: MediaPlaybackType| {
        if t == MediaPlaybackType::Music {
            PlaybackKind::Music
        } else if t == MediaPlaybackType::Video {
            PlaybackKind::Video
        } else {
            PlaybackKind::Unknown
        }
    };
    let a = info.map(kind);
    let b = properties.map(kind);
    if a == Some(PlaybackKind::Music) || b == Some(PlaybackKind::Music) {
        PlaybackKind::Music
    } else if a == Some(PlaybackKind::Video) || b == Some(PlaybackKind::Video) {
        PlaybackKind::Video
    } else {
        PlaybackKind::Unknown
    }
}

/// Basligi karsilastirma icin normalize eder: kucuk harf, tek bosluk.
fn normalize_title(title: &str) -> String {
    title
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Baslangictaki `(123)` bicimli okunmamis-sayi onekini soyar (YouTube
/// sekme basliklarinda gorulur). Rakam disi icerik dokunulmadan kalir.
fn strip_unread_count_prefix(title: &str) -> String {
    let mut rest = title;
    while let Some(inner) = rest.strip_prefix('(') {
        let Some(end) = inner.find(')') else {
            break;
        };
        let digits = &inner[..end];
        if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
            break;
        }
        let after = inner[end + 1..].trim_start();
        if after.is_empty() {
            break;
        }
        rest = after;
    }
    rest.to_string()
}

/// Baslik sonundaki site/tarayici eklerini soyar (`... - YouTube -
/// Google Chrome` -> `...`). Bilinmeyen ekler soyulmaz.
fn title_candidates(title: &str) -> Vec<String> {
    const SEPARATORS: [&str; 4] = [" - ", " — ", " – ", " | "];
    const SUFFIXES: [&str; 18] = [
        "google chrome",
        "chrome",
        "mozilla firefox",
        "firefox",
        "zen browser",
        "little zen",
        "zen",
        "youtube",
        "netflix",
        "vimeo",
        "twitch",
        "hulu",
        "disney+",
        "prime video",
        "hbo max",
        "max",
        "dailymotion",
        "bilibili",
    ];
    let full = normalize_title(title);
    if full.is_empty() {
        return Vec::new();
    }
    let mut out = vec![full.clone()];
    let mut current = strip_unread_count_prefix(&full);
    if current != full {
        out.push(current.clone());
    }
    for _ in 0..4 {
        let mut stripped: Option<String> = None;
        for sep in SEPARATORS {
            if let Some(idx) = current.rfind(sep) {
                let suffix = &current[idx + sep.len()..];
                if SUFFIXES.contains(&suffix.trim()) {
                    stripped = Some(current[..idx].trim().to_string());
                    break;
                }
            }
        }
        match stripped {
            Some(s) if !s.is_empty() && s != current => {
                current = s.clone();
                out.push(s);
            }
            _ => break,
        }
    }
    out
}

/// Medya basligi ile sekme basligi eslesiyor mu? Yalniz normalize edilmis
/// (ekler/oneksiz) adaylar arasinda birebir esitlik kabul edilir; altsicim
/// icerme kabul edilmez. Bos baslik hicbir zaman eslesmez.
fn titles_match(media_title: &str, tab_title: &str) -> bool {
    let tab = title_candidates(tab_title);
    title_candidates(media_title)
        .iter()
        .any(|m| !m.is_empty() && tab.iter().any(|t| t == m))
}

fn is_youtube_music(title: &str) -> bool {
    let n = normalize_title(title);
    n.contains("youtube music") || n.contains("music.youtube")
}

/// Siki video-sitesi korroborasyonu: baslik ayrac bolumlerine ayrilir ve
/// bolumlerden biri tam olarak `youtube`, `netflix`, `vimeo` ya da
/// `twitch` olmalidir (gevsek
/// altsicim gecmez: "YouTube hakkinda" basligi yetmez). Baslik tek basina
/// hicbir zaman yeterli degildir; cagiran tarafindan oynayan/eslesen oturum
/// zaten istenmis olmalidir.
fn has_known_video_site(title: &str) -> bool {
    const SITES: [&str; 4] = ["youtube", "netflix", "vimeo", "twitch"];
    let n = normalize_title(title);
    n.split(['-', '—', '–', '|'])
        .map(str::trim)
        .any(|segment| SITES.contains(&segment))
}

/// Oturum AUMID'i istenen tarayiciya uyuyor mu?
///
/// Pencere AUMID'i okunabiliyorsa birebir eslesme sart (Zen'in 16-hex
/// karmasik degeri asla elle yazilmaz, pencereden okunur). Tek istisna
/// Chrome'un gozlenen cifti: oturum tam `Chrome`, pencere `Chrome` ya da
/// `Chrome.<profil>` olabilir. Pencere kimligi yoksa Zen fail-closed
/// kapanir; Chrome yalniz tam `Chrome` oturumuyla gecer.
fn aumid_matches(kind: BrowserKind, session_aumid: &str, window_aumid: Option<&str>) -> bool {
    let session = session_aumid.trim();
    if session.is_empty() {
        return false;
    }
    let window = window_aumid.map(str::trim).filter(|w| !w.is_empty());
    if let Some(w) = window {
        if session.eq_ignore_ascii_case(w) {
            return true;
        }
    }
    match kind {
        BrowserKind::Chrome => {
            session.eq_ignore_ascii_case(CHROME_AUMID)
                && window.is_none_or(|w| {
                    w.eq_ignore_ascii_case(CHROME_AUMID) || w.to_lowercase().starts_with("chrome.")
                })
        }
        // Pencere kimligi olmadan Zen oturumu kanitlanamaz.
        BrowserKind::Zen => false,
    }
}

/// Saf karar: on plan + kaplama + baslik + oynayan eslesen GSMTC oturumu.
/// Chrome sahada gercek videoda bile `Music` turu bildirdiginden (2026-12-15
/// canli olcum) `Music` ve `Unknown` turler yalniz siki video-sitesi
/// korroborasyonuyla gecer; YouTube Music her durumda reddedilir.
fn decide_browser_video_active(input: &DecideInput) -> bool {
    let requested = normalize_exe(&input.requested_exe);
    let Some(kind) = supported_browser(&requested) else {
        return false;
    };
    let foreground = input
        .foreground_exe
        .as_deref()
        .map(normalize_exe)
        .unwrap_or_default();
    if foreground != requested {
        return false;
    }
    if !input.covering {
        return false;
    }
    let Some(tab_title) = input
        .tab_title
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    else {
        return false;
    };
    if is_youtube_music(tab_title) {
        return false;
    }
    input.sessions.iter().any(|s| {
        if !s.playing || s.title.trim().is_empty() {
            return false;
        }
        if is_youtube_music(&s.title) {
            return false;
        }
        if !aumid_matches(kind, &s.aumid, input.window_aumid.as_deref()) {
            return false;
        }
        if !titles_match(&s.title, tab_title) {
            return false;
        }
        match s.kind {
            PlaybackKind::Video => true,
            PlaybackKind::Music | PlaybackKind::Unknown => {
                has_known_video_site(tab_title) || has_known_video_site(&s.title)
            }
        }
    })
}

fn hstring_to_string(value: &HSTRING) -> String {
    value.to_string()
}

/// On plan penceresinin ozeti (HWND + exe + kaplama + baslik + AUMID).
struct Foreground {
    hwnd: isize,
    exe: Option<String>,
    covering: bool,
    tab_title: Option<String>,
    window_aumid: Option<String>,
}

/// Pencere bulundugu monitorun dikdortgenini tamamen kapliyor mu?
fn window_covers_monitor(hwnd: HWND) -> bool {
    unsafe {
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return false;
        }
        let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut info).as_bool() {
            let m = info.rcMonitor;
            return m.right > m.left
                && m.bottom > m.top
                && rect.left <= m.left
                && rect.top <= m.top
                && rect.right >= m.right
                && rect.bottom >= m.bottom;
        }
        let sw = GetSystemMetrics(SM_CXSCREEN);
        let sh = GetSystemMetrics(SM_CYSCREEN);
        sw > 0 && sh > 0 && rect.left <= 0 && rect.top <= 0 && rect.right >= sw && rect.bottom >= sh
    }
}

fn window_title(hwnd: HWND) -> Option<String> {
    let mut buf = [0u16; 2048];
    let len = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if len <= 0 {
        return None;
    }
    let len = (len as usize).min(buf.len());
    let title = String::from_utf16_lossy(&buf[..len]).trim().to_string();
    (!title.is_empty()).then_some(title)
}

/// Pencereden AppUserModelId'yi okur (IPropertyStore). Okunamazsa `None`;
/// cagiran bunun yerine tarayiciya ozgu yedege duser ya da kapali tutar.
fn window_app_user_model_id(hwnd: HWND) -> Option<String> {
    unsafe {
        let store: IPropertyStore = SHGetPropertyStoreForWindow(hwnd).ok()?;
        let mut variant: PROPVARIANT = store.GetValue(&PKEY_AppUserModel_ID).ok()?;
        let inner = &*variant.Anonymous.Anonymous;
        let result = if inner.vt == VT_LPWSTR {
            let ptr = inner.Anonymous.pwszVal;
            if ptr.0.is_null() {
                None
            } else {
                ptr.to_string().ok()
            }
        } else if inner.vt == VT_BSTR {
            Some(inner.Anonymous.bstrVal.to_string())
        } else {
            None
        };
        let _ = PropVariantClear(&mut variant);
        result.filter(|s| !s.trim().is_empty())
    }
}

fn capture_foreground() -> Foreground {
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() {
        return Foreground {
            hwnd: 0,
            exe: None,
            covering: false,
            tab_title: None,
            window_aumid: None,
        };
    }
    Foreground {
        hwnd: hwnd.0 as isize,
        exe: crate::activity::foreground_exe(),
        covering: window_covers_monitor(hwnd),
        tab_title: window_title(hwnd),
        window_aumid: window_app_user_model_id(hwnd),
    }
}

/// GSMTC oturumlarini toplar. Her adimda hata ilgili oturumu/atlar;
/// hicbir baslik disari sizmaz, yalniz ozet donguye girer.
fn collect_sessions(
    kind: BrowserKind,
    window_aumid: Option<&str>,
    deadline: Instant,
) -> Vec<SessionSnapshot> {
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    let mut out = Vec::new();
    let Ok(op) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync() else {
        return out;
    };
    let Some(manager) = await_op!(op, deadline) else {
        return out;
    };
    let Ok(sessions) = manager.GetSessions() else {
        return out;
    };
    let Ok(count) = sessions.Size() else {
        return out;
    };
    for index in 0..count.min(MAX_SESSIONS) {
        if Instant::now() >= deadline {
            break;
        }
        let Ok(session) = sessions.GetAt(index) else {
            continue;
        };
        let Ok(aumid) = session.SourceAppUserModelId() else {
            continue;
        };
        let aumid = hstring_to_string(&aumid);
        if !aumid_matches(kind, &aumid, window_aumid) {
            continue;
        }
        let Ok(info) = session.GetPlaybackInfo() else {
            continue;
        };
        let Ok(status) = info.PlaybackStatus() else {
            continue;
        };
        if status != GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing {
            continue;
        }
        let info_type = info.PlaybackType().ok().and_then(|r| r.Value().ok());
        let Ok(props_op) = session.TryGetMediaPropertiesAsync() else {
            continue;
        };
        let Some(properties) = await_op!(props_op, deadline) else {
            continue;
        };
        let Ok(title) = properties.Title() else {
            continue;
        };
        let props_type = properties.PlaybackType().ok().and_then(|r| r.Value().ok());
        out.push(SessionSnapshot {
            aumid,
            title: hstring_to_string(&title),
            playing: true,
            kind: resolve_playback_kind(info_type, props_type),
        });
    }
    out
}

/// Senkron prob (arka plan parcaciginda): on plan ozeti -> GSMTC ->
/// ayni ozetin tekrar dogrulanmasi (HWND/exe/kaplama/baslik) -> saf karar.
fn probe_blocking(requested_exe: &str) -> bool {
    let requested = normalize_exe(requested_exe);
    let Some(kind) = supported_browser(&requested) else {
        return false;
    };
    // Bu parcacik GSMTC + property store icin WinRT/MTA ister; koruma
    // prob boyunca tutulur ve dususte dengelenir.
    let Some(_ro) = RoGuard::new() else {
        return false;
    };
    let deadline = Instant::now() + PROBE_TIMEOUT;
    let before = capture_foreground();
    if before.hwnd == 0
        || before.exe.as_deref().map(normalize_exe).as_deref() != Some(requested.as_str())
        || !before.covering
        || before
            .tab_title
            .as_deref()
            .is_none_or(|t| t.trim().is_empty())
    {
        return false;
    }
    let sessions = collect_sessions(kind, before.window_aumid.as_deref(), deadline);
    let after = capture_foreground();
    // IPC beklemesi sirasinda on plan degistiyse karar bayattir.
    if after.hwnd != before.hwnd
        || after.exe != before.exe
        || !after.covering
        || after.tab_title != before.tab_title
    {
        return false;
    }
    decide_browser_video_active(&DecideInput {
        requested_exe: requested,
        foreground_exe: before.exe,
        covering: before.covering,
        tab_title: before.tab_title,
        window_aumid: before.window_aumid,
        sessions,
    })
}

/// Async giris: UI parcacigini bloklamaz. Tum islem (senkron COM/properti
/// cagrilari dahil) `PROBE_TIMEOUT` ile sinirlidir. Cagiran korumasi spawn
/// oncesi atomik alinir ve cagiran donunce/zaman asiminda birakilir; isci
/// izni de spawn oncesi rezerve edilir ve isci gercekten donene kadar
/// tutulur. Boylece bir yetim isci sonrasi bir prob daha denenebilir ama
/// ayni anda en fazla iki isci calisir; ucuncusu hic dogmaz. Hata -> `false`.
pub async fn active(exe: String) -> bool {
    if supported_browser(&normalize_exe(&exe)).is_none() {
        return false;
    }
    if PROBE_IN_FLIGHT.swap(true, Ordering::AcqRel) {
        return false;
    }
    let _caller = CallerGuard;
    let Some(permit) = try_reserve_worker(&WORKERS) else {
        return false;
    };
    let worker = tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        probe_blocking(&exe)
    });
    match tokio::time::timeout(PROBE_TIMEOUT, worker).await {
        Ok(Ok(value)) => value,
        Ok(Err(_)) | Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(aumid: &str, title: &str, playing: bool, kind: PlaybackKind) -> SessionSnapshot {
        SessionSnapshot {
            aumid: aumid.to_string(),
            title: title.to_string(),
            playing,
            kind,
        }
    }

    /// Uydurma (sinetik) girdiler: hicbiri gercek kullanici verisi degildir.
    fn chrome_input() -> DecideInput {
        DecideInput {
            requested_exe: CHROME_EXE.to_string(),
            foreground_exe: Some(CHROME_EXE.to_string()),
            covering: true,
            tab_title: Some("Ornek Video Basligi - YouTube".to_string()),
            window_aumid: Some(CHROME_AUMID.to_string()),
            sessions: vec![session(
                CHROME_AUMID,
                "Ornek Video Basligi",
                true,
                PlaybackKind::Video,
            )],
        }
    }

    #[test]
    fn chrome_playing_matching_video_is_active() {
        assert!(decide_browser_video_active(&chrome_input()));
    }

    #[test]
    fn zen_matches_window_aumid_without_hardcoded_hash() {
        // Sinetik 16-hex deger: gercek makine karmasi degil, pencere
        // degeriyle birebir eslesme aranir.
        let mut input = chrome_input();
        input.requested_exe = ZEN_EXE.to_string();
        input.foreground_exe = Some(ZEN_EXE.to_string());
        input.window_aumid = Some("0123456789ABCDEF".to_string());
        input.sessions = vec![session(
            "0123456789ABCDEF",
            "Ornek Video Basligi",
            true,
            PlaybackKind::Video,
        )];
        assert!(decide_browser_video_active(&input));
    }

    #[test]
    fn zen_rejects_other_aumid_than_window() {
        let mut input = chrome_input();
        input.requested_exe = ZEN_EXE.to_string();
        input.foreground_exe = Some(ZEN_EXE.to_string());
        input.window_aumid = Some("0123456789ABCDEF".to_string());
        input.sessions = vec![session(
            "FEDCBA9876543210",
            "Ornek Video Basligi",
            true,
            PlaybackKind::Video,
        )];
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn zen_without_window_aumid_fails_closed() {
        // Pencere kimligi yoksa hicbir Zen oturumu kanitlanamaz: ad
        // eslesmesi de 16-hex bicimi de artik yeterli degil.
        let mut input = chrome_input();
        input.requested_exe = ZEN_EXE.to_string();
        input.foreground_exe = Some(ZEN_EXE.to_string());
        input.window_aumid = None;
        for aumid in ["Zen", "Firefox", "0123456789ABCDEF"] {
            input.sessions = vec![session(
                aumid,
                "Ornek Video Basligi",
                true,
                PlaybackKind::Video,
            )];
            assert!(
                !decide_browser_video_active(&input),
                "{aumid} pencere kimligisiz kabul edilmemeli"
            );
        }
    }

    #[test]
    fn chrome_profile_window_pairs_with_exact_chrome_session() {
        // Gozlenen cift: pencere `Chrome.<profil>`, oturum tam `Chrome`.
        let mut input = chrome_input();
        input.window_aumid = Some("Chrome.SyntheticProfile".to_string());
        assert!(decide_browser_video_active(&input));

        // Noktasiz onek ayni cift sayilmaz.
        input.window_aumid = Some("ChromeSynthetic".to_string());
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn exact_exe_only_and_foreground_must_match_requested() {
        for exe in [
            "chrome",
            "mychrome.exe",
            "chrome.exe.tmp",
            "firefox.exe",
            "",
        ] {
            let mut input = chrome_input();
            input.requested_exe = exe.to_string();
            assert!(
                !decide_browser_video_active(&input),
                "{exe} kabul edilmemeli"
            );
        }
        // Istenen exe Chrome ama on plan Zen: baska tarayici sayilmaz.
        let mut input = chrome_input();
        input.foreground_exe = Some(ZEN_EXE.to_string());
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn fullscreen_alone_is_not_enough() {
        // F11 tek basina (oturum yok) asla yeterli degildir.
        let mut input = chrome_input();
        input.sessions.clear();
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn windowed_browser_is_not_active() {
        let mut input = chrome_input();
        input.covering = false;
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn paused_session_is_not_active() {
        let mut input = chrome_input();
        input.sessions[0].playing = false;
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn chrome_music_type_with_strict_youtube_title_is_active() {
        // Regresyon: Chrome gercek videoda bile GSMTC turunu `Music`
        // bildiriyor (canli olcum). Siki site korroborasyonu varken gecer.
        let mut input = chrome_input();
        input.sessions[0].kind = PlaybackKind::Music;
        assert!(decide_browser_video_active(&input));
    }

    #[test]
    fn music_type_without_strict_video_site_is_rejected() {
        // Site korroborasyonsuz `Music` (orn. medya oynatici) reddedilir.
        let mut input = chrome_input();
        input.tab_title = Some("Ornek Video Basligi".to_string());
        input.sessions[0].kind = PlaybackKind::Music;
        assert!(!decide_browser_video_active(&input));

        // Gevsek altsicim yetmez: bolum tam `youtube` olmali.
        input.tab_title = Some("YouTube hakkinda her sey".to_string());
        input.sessions[0].title = "YouTube hakkinda her sey".to_string();
        assert!(!decide_browser_video_active(&input));
        input.sessions[0].kind = PlaybackKind::Unknown;
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn music_type_with_strict_netflix_title_is_active() {
        let mut input = chrome_input();
        input.tab_title = Some("Ornek Dizi Bolumu - Netflix".to_string());
        input.sessions = vec![session(
            CHROME_AUMID,
            "Ornek Dizi Bolumu",
            true,
            PlaybackKind::Music,
        )];
        assert!(decide_browser_video_active(&input));
    }

    #[test]
    fn other_app_session_is_rejected() {
        let mut input = chrome_input();
        input.window_aumid = None;
        input.sessions = vec![session(
            "SpotifyAB.SpotifyMusic",
            "Ornek Video Basligi",
            true,
            PlaybackKind::Video,
        )];
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn background_tab_title_mismatch_is_rejected() {
        // Oynayan oturum arkadaki sekmenin; on plan basligi farkli.
        let mut input = chrome_input();
        input.tab_title = Some("Baska Bir Sayfa - YouTube".to_string());
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn empty_titles_are_rejected() {
        let mut input = chrome_input();
        input.tab_title = Some("   ".to_string());
        assert!(!decide_browser_video_active(&input));

        let mut input = chrome_input();
        input.sessions[0].title = String::new();
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn unknown_type_needs_known_video_site() {
        let mut input = chrome_input();
        input.sessions[0].kind = PlaybackKind::Unknown;
        // Sekme basliginda YouTube var -> gecer.
        assert!(decide_browser_video_active(&input));

        // Site adi yok -> baslik tek basina yeterli degil.
        input.tab_title = Some("Ornek Video Basligi".to_string());
        input.sessions[0].title = "Ornek Video Basligi".to_string();
        assert!(!decide_browser_video_active(&input));

        // Netflix korroborasyonu da gecer.
        input.tab_title = Some("Ornek Dizi Bolumu - Netflix".to_string());
        input.sessions[0].title = "Ornek Dizi Bolumu".to_string();
        assert!(decide_browser_video_active(&input));
    }

    #[test]
    fn youtube_music_is_rejected() {
        // Unknown tur + YouTube Music basligi.
        let mut input = chrome_input();
        input.tab_title = Some("Ornek Sarki - YouTube Music".to_string());
        input.sessions = vec![session(
            CHROME_AUMID,
            "Ornek Sarki",
            true,
            PlaybackKind::Unknown,
        )];
        assert!(!decide_browser_video_active(&input));

        // Acik Video turunde bile YouTube Music reddedilir.
        input.sessions[0].kind = PlaybackKind::Video;
        assert!(!decide_browser_video_active(&input));
    }

    #[test]
    fn browser_suffixes_are_stripped_for_matching() {
        let mut input = chrome_input();
        input.tab_title = Some("Ornek Video Basligi - YouTube - Google Chrome".to_string());
        assert!(decide_browser_video_active(&input));

        let mut input = chrome_input();
        input.requested_exe = ZEN_EXE.to_string();
        input.foreground_exe = Some(ZEN_EXE.to_string());
        input.window_aumid = Some("0123456789ABCDEF".to_string());
        input.tab_title = Some("Ornek Video Basligi - Little Zen".to_string());
        input.sessions = vec![session(
            "0123456789ABCDEF",
            "Ornek Video Basligi",
            true,
            PlaybackKind::Video,
        )];
        assert!(decide_browser_video_active(&input));
    }

    #[test]
    fn zen_music_type_with_strict_sites_is_active() {
        // Zen de gercek videoda `Music` bildiriyor: siki YouTube ve
        // Netflix bolumu ikisinde de gecer, ikisi de pencere AUMID'i ister.
        for tab in [
            "Ornek Video Basligi - YouTube - Little Zen",
            "Ornek Video Basligi - Netflix - Little Zen",
        ] {
            let mut input = chrome_input();
            input.requested_exe = ZEN_EXE.to_string();
            input.foreground_exe = Some(ZEN_EXE.to_string());
            input.window_aumid = Some("0123456789ABCDEF".to_string());
            input.tab_title = Some(tab.to_string());
            input.sessions = vec![session(
                "0123456789ABCDEF",
                "Ornek Video Basligi",
                true,
                PlaybackKind::Music,
            )];
            assert!(decide_browser_video_active(&input), "{tab}");
        }
    }

    #[test]
    fn title_matching_is_equality_only() {
        assert!(!titles_match("", "Ornek Video"));
        assert!(!titles_match("Ornek Video", ""));
        assert!(!titles_match("ab", "xyzabq"));
        // Altsicim artik gecmez: ayni parca farkli baslikta reddedilir.
        assert!(!titles_match("Ornek Video", "Bambaska Ornek Video Baslik"));
        assert!(!titles_match("Ornek Video Baslik", "Ornek"));
        assert!(titles_match("Ornek Video", "Ornek Video - YouTube"));
        // (123) okunmamis-sayi onezi esitligi bozmaz.
        assert!(titles_match("Ornek Video", "(123) Ornek Video - YouTube"));
        assert!(titles_match("(42) Ornek Video", "Ornek Video"));
    }

    #[test]
    fn resolve_kind_music_wins_and_video_beats_unknown() {
        let music = MediaPlaybackType::Music;
        let video = MediaPlaybackType::Video;
        let unknown = MediaPlaybackType::Unknown;
        assert_eq!(
            resolve_playback_kind(Some(music), Some(video)),
            PlaybackKind::Music
        );
        assert_eq!(
            resolve_playback_kind(Some(video), Some(music)),
            PlaybackKind::Music
        );
        assert_eq!(
            resolve_playback_kind(None, Some(video)),
            PlaybackKind::Video
        );
        assert_eq!(
            resolve_playback_kind(Some(unknown), None),
            PlaybackKind::Unknown
        );
        assert_eq!(resolve_playback_kind(None, None), PlaybackKind::Unknown);
    }

    #[test]
    fn supported_browser_is_exact() {
        assert_eq!(supported_browser(CHROME_EXE), Some(BrowserKind::Chrome));
        assert_eq!(supported_browser(ZEN_EXE), Some(BrowserKind::Zen));
        assert_eq!(
            normalize_exe("C:\\Program Files\\Chrome\\Chrome.EXE"),
            CHROME_EXE
        );
        assert_eq!(supported_browser("chrome"), None);
        assert_eq!(supported_browser("zen.exe.bak"), None);
    }

    #[test]
    fn worker_permit_allows_one_orphan_but_never_third() {
        // Global duruma dokunmadan yerel sayacla: iki izin gecer (biri
        // yetim kalsa bile), ucuncusu asla; biri birakilinca yeniden dener.
        let count = AtomicUsize::new(0);
        let first = try_reserve_worker(&count);
        assert!(first.is_some());
        let second = try_reserve_worker(&count);
        assert!(second.is_some());
        assert!(try_reserve_worker(&count).is_none());

        drop(first);
        let third = try_reserve_worker(&count);
        assert!(third.is_some());
        assert!(try_reserve_worker(&count).is_none());
    }

    #[test]
    fn music_type_accepts_strict_vimeo_and_twitch_segments() {
        for tab in ["Ornek Video - Vimeo", "Ornek Yayin - Twitch"] {
            let mut input = chrome_input();
            input.tab_title = Some(tab.to_string());
            input.sessions = vec![session(
                CHROME_AUMID,
                tab.split(" - ").next().unwrap_or(tab),
                true,
                PlaybackKind::Music,
            )];
            assert!(decide_browser_video_active(&input), "{tab}");
        }
        // Gevsek gecis yok: site adi bolumun tamami olmali.
        assert!(has_known_video_site("Ornek - Vimeo"));
        assert!(has_known_video_site("Ornek - Twitch"));
        assert!(!has_known_video_site("Vimeoda ornek video"));
        assert!(!has_known_video_site("Twitchde ornek yayin"));
    }

    /// Opsiyonel canli prob: yalniz boolean raporlar, hicbir sey acmaz.
    /// Calistirma (src-tauri icinden):
    /// `cargo test live_probe -- --ignored --nocapture`
    #[test]
    #[ignore = "canli prob: tarayicida tam ekran video oynarken elle calistirin"]
    fn live_probe_prints_only_boolean() {
        for exe in [CHROME_EXE, ZEN_EXE] {
            let result = probe_blocking(exe);
            eprintln!("browser_video_active({exe})={result}");
        }
    }
}
