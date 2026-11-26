// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
watch.rs — olay tabanlı uyanma (Win32 kancası)

NEDEN: karar turu 60 saniyede bir koşuyordu. Oyuna Alt-Tab atınca
ilk dakika ekrana dokunmaya devam ediyordu ("1 dk bekleme sinir
bozucu"). Kararı belirleyen sinyaller ucuz: ön plan penceresi ve
oturum kilidi. İşletim sistemi bunları bize İTEBİLİR.

ÜÇ KATMAN (bu dosya 1. katman):
  1. bu kanca        ~30 ms, ön plan + kilit
  2. yedek gözcü     ≤1 sn,  her şey   (src/signals.ts + main.ts)
  3. 60 sn'lik tur   taban             (main.ts)
Kanca kurulamazsa `spawn` false döner, uygulama düşmez; 2. katman
devralır. Hiçbir katman tek başına kritik değil.

TASARIM KARARLARI (implementer değil, plan verdi):
- Kanca thread'i ASLA bloklanmaz: içinde dosya/ağ/kilit yok.
- Gizli mesaj penceresi şart: WTS bildirimi HWND ister.
- `WINEVENT_OUTOFCONTEXT`: olay bizim thread'e mesaj olarak düşer,
  hedef sürece enjekte olmayız (DLL injection yok).
- Debounce: Alt-Tab fırtınasında saniyede onlarca olay gelir.
═══════════════════════════════════════════════════════════════════ */

use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::RemoteDesktop::{
    WTSRegisterSessionNotification, WTSUnRegisterSessionNotification,
};
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
    TranslateMessage, CS_HREDRAW, CS_VREDRAW, CW_USEDEFAULT, EVENT_SYSTEM_FOREGROUND, MSG,
    WINDOW_EX_STYLE, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS, WM_DESTROY,
    WM_WTSSESSION_CHANGE, WNDCLASSW, WS_OVERLAPPED,
};

/// Frontend'e gönderilen olay adı (`ss:action` ile aynı kanal ailesi).
pub const SIGNAL_EVENT: &str = "ss:signal";

/// Aynı sinyal için en kısa emit aralığı. Alt-Tab fırtınasında
/// saniyede onlarca olay gelir; hepsi tek bir tick'e dönüşmeli.
pub const DEBOUNCE_MS: u64 = 250;

/// Debounce kararı (saf, test edilebilir).
///
/// `None` → ilk olay, hemen gönder. Aksi hâlde son emit'ten `DEBOUNCE_MS`
/// geçmişse gönder.
pub fn should_emit(last: Option<Instant>, now: Instant) -> bool {
    match last {
        None => true,
        Some(t) => now.saturating_duration_since(t) >= Duration::from_millis(DEBOUNCE_MS),
    }
}

/// Global son-emit zamanı. Callback `extern "system"` olduğu için durum
/// globalde; tek kanca olduğundan yarış riski yok (Mutex yine de tutuluyor).
static LAST_EMIT: Mutex<Option<Instant>> = Mutex::new(None);

/// AppHandle'ı callback'e taşımak için (callback parametre alamıyor).
static APP: OnceLock<AppHandle> = OnceLock::new();

fn emit_signal(kind: &str) {
    let Some(app) = APP.get() else { return };

    let now = Instant::now();
    let mut guard = match LAST_EMIT.lock() {
        Ok(g) => g,
        // Zehirlenmiş kilit: panik yok, olayı yine de gönder.
        Err(p) => p.into_inner(),
    };
    if !should_emit(*guard, now) {
        return;
    }
    *guard = Some(now);
    drop(guard);

    // Hata yutulur: frontend kapalıysa emit başarısız olur, uygulama düşmez.
    let _ = app.emit(SIGNAL_EVENT, serde_json::json!({ "kind": kind }));
}

/// Ön plan penceresi değişti (`EVENT_SYSTEM_FOREGROUND`).
unsafe extern "system" fn on_foreground(
    _hook: HWINEVENTHOOK,
    _event: u32,
    _hwnd: HWND,
    _idobject: i32,
    _idchild: i32,
    _idthread: u32,
    _time: u32,
) {
    emit_signal("foreground");
}

/// Mesaj penceresi yordamı: oturum kilidi/açılması buraya düşer.
unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match msg {
        WM_WTSSESSION_CHANGE => {
            // w.0: WTS_SESSION_LOCK (7), WTS_SESSION_UNLOCK (8) ...
            emit_signal("session");
            LRESULT(0)
        }
        WM_DESTROY => {
            // Kanca ve bildirimi burada bırakmıyoruz: `spawn` içindeki
            // döngü WM_QUIT sonrası temizliği yapar (tek yer).
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, w, l),
    }
}

/// Kancanın hangi katmanları ayağa kalktı. Tanılama için: WTS sessizce
/// başarısız olabilir (kısıtlı oturum) ve kilit olayı o zaman gelmez —
/// yedek gözcü yine yakalar ama bunu bilmek isteriz.
#[derive(Debug, Clone, Copy, Default)]
pub struct WatchUp {
    pub foreground: bool,
    pub session: bool,
}

impl WatchUp {
    pub fn any(&self) -> bool {
        self.foreground || self.session
    }
}

/// Kancayı kurar ve mesaj pompasını ayrı thread'de çalıştırır.
///
/// Dönen değer: hangi katmanların kurulduğu. Hiçbiri kurulamazsa
/// `any() == false` → frontend'in 1 sn'lik yedek gözcüsü devralır
/// (uygulama çalışmaya devam eder).
pub fn spawn(app: AppHandle) -> WatchUp {
    if APP.set(app).is_err() {
        // İkinci çağrı: zaten kurulu.
        return WatchUp {
            foreground: true,
            session: true,
        };
    }

    // Kanca ve pencere kurulumunu bu thread'de yapıp pompayı da burada
    // döndürmek gerekiyor: `GetMessageW` çağıran thread'in mesaj kuyruğunu
    // okur, dolayısıyla pencere ve kanca aynı thread'de olmalı.
    let (tx, rx) = std::sync::mpsc::channel::<WatchUp>();

    std::thread::Builder::new()
        .name("ss-watch".into())
        .spawn(move || unsafe {
            run_pump(&tx);
        })
        .ok()
        .and_then(|_| rx.recv_timeout(Duration::from_secs(2)).ok())
        .unwrap_or_default()
}

/// Mesaj pompası. Kurulum sonucunu `tx` ile bildirir.
unsafe fn run_pump(tx: &std::sync::mpsc::Sender<WatchUp>) {
    let hinstance = match GetModuleHandleW(None) {
        Ok(h) => h,
        Err(_) => {
            let _ = tx.send(WatchUp::default());
            return;
        }
    };

    // Gizli mesaj penceresi: WTS bildirimi bir HWND ister.
    let class_name = windows::core::w!("SmartScreenWatch");
    let wc = WNDCLASSW {
        style: CS_HREDRAW | CS_VREDRAW,
        lpfnWndProc: Some(wndproc),
        hInstance: hinstance.into(),
        lpszClassName: class_name,
        ..Default::default()
    };
    RegisterClassW(&wc);

    let hwnd = match CreateWindowExW(
        WINDOW_EX_STYLE(0),
        class_name,
        windows::core::w!(""),
        WS_OVERLAPPED,
        CW_USEDEFAULT,
        CW_USEDEFAULT,
        CW_USEDEFAULT,
        CW_USEDEFAULT,
        None,
        None,
        Some(hinstance.into()),
        None,
    ) {
        Ok(h) => h,
        Err(_) => {
            let _ = tx.send(WatchUp::default());
            return;
        }
    };

    let hook = SetWinEventHook(
        EVENT_SYSTEM_FOREGROUND,
        EVENT_SYSTEM_FOREGROUND,
        None,
        Some(on_foreground),
        0,
        0,
        WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
    );

    let wts_ok = WTSRegisterSessionNotification(hwnd, 0).is_ok();
    let up = WatchUp {
        foreground: !hook.is_invalid(),
        session: wts_ok,
    };

    // Hiçbiri kurulamadıysa pompayı boşuna döndürme.
    if !up.any() {
        let _ = tx.send(up);
        return;
    }

    let _ = tx.send(up);

    let mut msg = MSG::default();
    while GetMessageW(&mut msg, None, 0, 0).as_bool() {
        let _ = TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    // Temizlik: tek yer.
    if !hook.is_invalid() {
        let _ = UnhookWinEvent(hook);
    }
    if wts_ok {
        let _ = WTSUnRegisterSessionNotification(hwnd);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debounce_first_event_passes() {
        assert!(should_emit(None, Instant::now()));
    }

    #[test]
    fn debounce_blocks_within_window() {
        let now = Instant::now();
        assert!(!should_emit(Some(now), now + Duration::from_millis(100)));
        assert!(!should_emit(Some(now), now + Duration::from_millis(249)));
    }

    #[test]
    fn debounce_passes_after_window() {
        let now = Instant::now();
        assert!(should_emit(Some(now), now + Duration::from_millis(250)));
        assert!(should_emit(Some(now), now + Duration::from_secs(5)));
    }
}
