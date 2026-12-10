// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
//! Monitor enumerasyonu ve monitor-basina parlaklik kontrolu.
//!
//! Zincir: EnumDisplayMonitors -> MONITORINFOEXW (szDevice = stabil kimlik,
//! "\\.\DISPLAY1" gibi) -> GetPhysicalMonitorsFromHMONITOR (DDC taniticisi +
//! dost adi). Dahili panel / harici monitor ayrimi QueryDisplayConfig ile
//! yapilir: GDI kaynak adi eslesen path'in outputTechnology'si INTERNAL ise
//! panel dahilidir ve parlaklik WMI uzerinden yazilir; degilse DDC/CI
//! kullanilir. DDC basarisiz olursa sessizce WMI'ya dusulmez — kullaniciya
//! net hata verilir (OSD'den kapali olabilir).

use std::collections::HashMap;

use serde::Serialize;
use windows::core::BOOL;
use windows::Win32::Devices::Display::{
    DestroyPhysicalMonitor, DisplayConfigGetDeviceInfo, GetMonitorBrightness,
    GetNumberOfPhysicalMonitorsFromHMONITOR, GetPhysicalMonitorsFromHMONITOR, QueryDisplayConfig,
    SetMonitorBrightness, DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_MODE_INFO,
    DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL,
    DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED,
    DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SOURCE_DEVICE_NAME, PHYSICAL_MONITOR,
    QDC_ONLY_ACTIVE_PATHS,
};
use windows::Win32::Foundation::{
    GetLastError, ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS, HANDLE, LPARAM, RECT,
};
use windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW,
};

/// On yuze giden monitor kaydi. `id` szDevice yoludur: HMONITOR oturum
/// boyunca degisebilir, szDevice daha kararli bir anahtardir.
#[derive(Clone, Debug, Serialize)]
pub struct MonitorInfo {
    pub id: String,
    pub name: String,
    pub is_internal: bool,
    /// "wmi" (dahili panel) | "ddc" (harici monitor).
    pub api: String,
}

/// Enumerasyon sirasinda tasinan ham kayit. Dost adi (DDC taniticisi acan
/// `friendly_name`) burada DEGIL yalnizca `list()` yolunda okunur.
struct RawMonitor {
    hmon: HMONITOR,
    device: String,
    is_internal: bool,
}

/// Tek turdan cikan enumerasyon sonucu: monitorlar + siniflandirma durumu.
/// Boylece yazma yolu tek taramayla isini bitirir (3-4 tarama degil).
struct Snapshot {
    monitors: Vec<RawMonitor>,
    /// QueryDisplayConfig siniflandirmasi alinabildi mi? (false = bilinmiyor)
    classified: bool,
}

/// Bagli monitorlerin listesi (dost adlar dahil; DDC taniticisi acar/kapatir).
pub fn list() -> Result<Vec<MonitorInfo>, String> {
    Ok(snapshot()?
        .monitors
        .into_iter()
        .map(|m| {
            let name = friendly_name(m.hmon).unwrap_or_else(|| m.device.clone());
            MonitorInfo {
                id: m.device,
                name,
                is_internal: m.is_internal,
                api: api_name(m.is_internal).to_string(),
            }
        })
        .collect())
}

/// Bagli monitorlerin GDI cihaz adlari (szDevice, or. "\\.\DISPLAY1").
/// Enumerasyon basarisizsa bos doner; sirasi EnumDisplayMonitors'in sirasidir.
pub fn device_ids() -> Vec<String> {
    snapshot()
        .map(|s| s.monitors.into_iter().map(|m| m.device).collect())
        .unwrap_or_default()
}

/// Tek monitorun parlakligini okur (yuzde 0-100).
pub fn get_brightness(id: &str) -> Result<u8, String> {
    let snap = snapshot()?;
    let m = find_monitor(&snap, id)?;
    if m.is_internal {
        return crate::brightness::get_brightness();
    }
    match ddc_get_brightness(m) {
        Ok(v) => Ok(v),
        Err(e) => {
            // Siniflandirma kaybolmus olabilir (QueryDisplayConfig basarisiz):
            // tek monitorlu kurulumda WMI yolu son sans. Cok monitorluyse
            // sessizce baska yola dusmeyiz.
            if snap.monitors.len() == 1 {
                crate::brightness::get_brightness().map_err(|_| e)
            } else {
                Err(e)
            }
        }
    }
}

/// Harici yazma kapisinin kullaniciya gorunen mesaji. Mevcut metin korunur:
/// siniflandirilmis harici monitorde hata sozlesmesi degismesin.
const LICENSE_REQUIRED: &str = "harici monitör kontrolü Pro lisans gerektirir";

/// Yazma plani: gercek DDC yazmasi mi, yalniz WMI mi, yoksa kapi mi?
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum WritePlan {
    Wmi,
    Ddc,
    Denied,
}

/// Pro kapisini **yazma yoluna** gore uygular (SAF; lisans sorgusu yalniz
/// gercekten gerekliyse cagrilir).
///
/// - Dahili panel: her zaman WMI, lisans sorgulanmaz.
/// - Siniflandirilmis harici: DDC; Pro yoksa kapi.
/// - Tek monitor + siniflandirma yok: Pro'suz yalniz WMI (calisan laptopu
///   korur), Pro'lu DDC.
/// - Cok monitor + siniflandirma yok: Pro'suz temiz ret; Pro'lu DDC.
fn plan_write(
    is_internal: bool,
    classified: bool,
    monitor_count: usize,
    is_pro: impl FnOnce() -> bool,
) -> WritePlan {
    if is_internal {
        return WritePlan::Wmi;
    }
    if is_pro() {
        return WritePlan::Ddc;
    }
    // Pro yok: yalniz siniflandirilamamis TEK monitor WMI'ya duser (calisan
    // laptopu korur); digerleri temiz reddedilir. Gercek DDC yazmasi asla Pro'suz.
    if !classified && monitor_count == 1 {
        WritePlan::Wmi
    } else {
        WritePlan::Denied
    }
}

/// Tek monitorun parlakligini yazar (yuzde 0-100) ve kullanilan yolu
/// (`"wmi"` | `"ddc"`) dondurur. Harici gercek DDC yazmasi Pro lisans ister;
/// dahili panel her zaman serbesttir.
pub fn set_brightness_gated(
    id: &str,
    value: u8,
    is_pro: impl FnOnce() -> bool,
) -> Result<&'static str, String> {
    let snap = snapshot()?;
    let m = find_monitor(&snap, id)?;
    let plan = plan_write(m.is_internal, snap.classified, snap.monitors.len(), is_pro);
    match plan {
        WritePlan::Denied => Err(LICENSE_REQUIRED.to_string()),
        WritePlan::Wmi => crate::brightness::set_brightness(value)
            .map(|_| "wmi")
            .map_err(|e| with_hdr_hint(e, crate::hdr::is_hdr(&m.device))),
        WritePlan::Ddc => write_ddc_path(m, value, snap.monitors.len() == 1)
            .map_err(|e| with_hdr_hint(e, crate::hdr::is_hdr(&m.device))),
    }
}

/// Tek monitorun parlakligini yazar (yuzde 0-100). Harici monitor (DDC)
/// kontrolu Pro lisans ister; dahili panel her zaman serbesttir.
///
/// Tek tarama (snapshot) ile hem Pro kapisi hem yazma cozulur; `is_pro`
/// yalniz gercekten harici yazma gerekiyorsa cagrilir (lisans maliyeti
/// bosuna odenmez). Imza ve hata sozlesmesi v5.0 ile aynidir; yol bilgisi
/// isteyen cagiran `set_brightness_gated` kullanir.
pub fn set_brightness_checked(
    id: &str,
    value: u8,
    is_pro: impl FnOnce() -> bool,
) -> Result<(), String> {
    set_brightness_gated(id, value, is_pro).map(|_| ())
}

/// Hata metnine HDR bağlamı ekler.
///
/// Neden: HDR açıkken bazı monitörler DDC/CI parlaklık yazmayı reddeder
/// (Windows'ta bilinen davranış; twinkle-tray#97 altında 90+ yorum). Kullanıcı
/// yalnız "yazılamadı" görürse parlaklığın bozuk olduğunu sanıyor. Sebebi
/// söylemek, çözümü de söylemek demek: HDR'ı kapat ya da monitör OSD'sini kullan.
///
/// HDR kapalıyken metin **aynen** kalır — mevcut hata mesajlarına dokunmuyoruz.
fn with_hdr_hint(err: String, hdr: bool) -> String {
    if !hdr {
        return err;
    }
    format!("{err} (HDR açık: bu monitör DDC/CI parlaklığını reddedebilir)")
}

/// Harici monitor DDC'ye yazar; DDC hatasinda tek monitörlü kurulumda son
/// sans olarak WMI'ya duser. Basarida gercekten kullanilan yolu dondurur.
///
/// v3.6: DDC hatasi **bir kez** yeniden denenir. Neden: monitör uyanırken,
/// HDR geçişinde veya sürücü meşgulken DDC geçici olarak cevap vermiyor
/// (twinkle-tray#1187, 342 açık issue). Tek denemede vazgeçmek o turun
/// parlaklığını kaybettiriyordu.
fn write_ddc_path(m: &RawMonitor, value: u8, single: bool) -> Result<&'static str, String> {
    let ddc = match ddc_set_brightness(m, value) {
        Ok(()) => return Ok("ddc"),
        Err(e) if should_retry(&e) => {
            std::thread::sleep(std::time::Duration::from_millis(120));
            ddc_set_brightness(m, value)
        }
        Err(e) => Err(e),
    };
    match ddc {
        Ok(()) => Ok("ddc"),
        Err(e) => {
            // Tek monitörlü kurulumda WMI son şans (dahili panel sanılmış olabilir).
            if single {
                crate::brightness::set_brightness(value)
                    .map(|_| "wmi")
                    .map_err(|_| e)
            } else {
                Err(e)
            }
        }
    }
}

/// DDC yazımı yeniden denenmeli mi?
///
/// Geçici hatalar (meşgul, uyanıyor, zaman aşımı) denenir; kalıcı olanlar
/// (fiziksel tanıtıcı yok, Pro kapısı) denenmez — ikinci deneme sonucu
/// değiştirmez, yalnız turu yavaşlatır.
fn should_retry(err: &str) -> bool {
    !(err.contains("tanıtıcı") || err.contains("Pro lisans"))
}

fn api_name(is_internal: bool) -> &'static str {
    if is_internal {
        "wmi"
    } else {
        "ddc"
    }
}

fn find_monitor<'a>(snap: &'a Snapshot, id: &str) -> Result<&'a RawMonitor, String> {
    snap.monitors
        .iter()
        .find(|m| m.device == id)
        .ok_or_else(|| format!("monitör bulunamadı: {id}"))
}

/// Tek EnumDisplayMonitors + QueryDisplayConfig turu: monitorlar ve
/// siniflandirma durumu birlikte cikar (yazma yolu tekrar tekrar taramaz).
fn snapshot() -> Result<Snapshot, String> {
    let internals = internal_sources();
    let mut monitors = Vec::new();
    for hmon in monitor_handles()? {
        // Tek bir monitorun adi okunamazsa tum listeyi dusurmeyelim.
        let Ok(device) = device_name(hmon) else {
            continue;
        };
        let is_internal = internals
            .as_ref()
            .and_then(|m| m.get(&device).copied())
            .unwrap_or(false);
        monitors.push(RawMonitor {
            hmon,
            device,
            is_internal,
        });
    }
    Ok(Snapshot {
        monitors,
        classified: internals.is_some(),
    })
}

/// EnumDisplayMonitors ile HMONITOR listesini toplar.
fn monitor_handles() -> Result<Vec<HMONITOR>, String> {
    let mut handles: Vec<HMONITOR> = Vec::new();
    // Guvenli: LPARAM, asagidaki yigin uzerindeki Vec'e isaret ediyor;
    // EnumDisplayMonitors senkron calisir, ayni Vec'e baska erisim yok.
    let list: *mut Vec<HMONITOR> = &mut handles;
    let ok =
        unsafe { EnumDisplayMonitors(None, None, Some(monitor_enum_proc), LPARAM(list as isize)) };
    if !ok.as_bool() {
        return Err("monitor listesi alınamadı (EnumDisplayMonitors)".into());
    }
    Ok(handles)
}

/// EnumDisplayMonitors geri cagirisi: her monitoru LISTE'ye ekler.
///
/// Guvenli/invariant: lparam, cagiranin verdigi gecerli `*mut Vec<HMONITOR>`
/// isaretcisidir; cagri tek is parcaciginda senkron yurur. Her adimda TRUE
/// donerek tum monitorlar listelenir.
unsafe extern "system" fn monitor_enum_proc(
    hmon: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    let list = &mut *(lparam.0 as *mut Vec<HMONITOR>);
    list.push(hmon);
    BOOL(1)
}

/// HMONITOR'un GDI cihaz adi (szDevice), orn. "\\.\DISPLAY1".
fn device_name(hmon: HMONITOR) -> Result<String, String> {
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
    // Guvenli: MONITORINFOEXW, MONITORINFO ile ayni satirda baslar (repr C);
    // cbSize toplam yapi boyutunu icerir, API bunu ister.
    let ok = unsafe { GetMonitorInfoW(hmon, &mut info as *mut _ as *mut MONITORINFO) };
    if !ok.as_bool() {
        return Err("monitör bilgisi alınamadı (GetMonitorInfoW)".into());
    }
    Ok(utf16_to_string(&info.szDevice))
}

/// QueryDisplayConfig + GET_SOURCE_NAME ile "GDI kaynak adi -> dahili mi"
/// haritasini cikarir. Hicbir harita cikamazsa (QueryDisplayConfig basarisiz)
/// None doner: siniflandirma bilinmiyordur ve Pro kapisinin yanlis engelleme
/// yapmamasi icin `classification_failed` sorgulanir.
fn internal_sources() -> Option<HashMap<String, bool>> {
    let mut map = HashMap::new();
    for p in &active_paths()? {
        // Dahili panel yalnizca INTERNAL bildirmez: eDP cogu zaman
        // DISPLAYPORT_EMBEDDED, eski paneller LVDS/UDI_EMBEDDED dondurur.
        // Bu kume dahili sayilmazsa laptop paneli "harici" sanilir ve
        // kullanici kendi ekraninda DDC hatasi gorur.
        let tech = p.targetInfo.outputTechnology.0;
        let internal = tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL.0
            || tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED.0
            || tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED.0
            || tech == DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS.0;
        if let Some(name) = source_gdi_name(p) {
            map.insert(name, internal);
        }
    }
    Some(map)
}

/// QueryDisplayConfig ile etkin goruntuleme yollarini toplar. hdr.rs ve
/// siniflandirma buradan paylasir; hicbir yol cikaramazsa None doner.
pub(crate) fn active_paths() -> Option<Vec<DISPLAYCONFIG_PATH_INFO>> {
    let mut paths: Vec<DISPLAYCONFIG_PATH_INFO> = vec![DISPLAYCONFIG_PATH_INFO::default(); 16];
    let mut modes: Vec<DISPLAYCONFIG_MODE_INFO> = vec![DISPLAYCONFIG_MODE_INFO::default(); 32];
    for _ in 0..4 {
        let mut n_path = paths.len() as u32;
        let mut n_mode = modes.len() as u32;
        // Guvenli: sayilar dizilerin uzunluguyla es, isaretciler gecerli.
        let rc = unsafe {
            QueryDisplayConfig(
                QDC_ONLY_ACTIVE_PATHS,
                &mut n_path,
                paths.as_mut_ptr(),
                &mut n_mode,
                modes.as_mut_ptr(),
                None,
            )
        };
        if rc.0 == ERROR_INSUFFICIENT_BUFFER.0 {
            let need_path = n_path as usize;
            let need_mode = n_mode as usize;
            paths.resize(need_path, DISPLAYCONFIG_PATH_INFO::default());
            modes.resize(need_mode, DISPLAYCONFIG_MODE_INFO::default());
            continue;
        }
        if rc.0 != ERROR_SUCCESS.0 {
            return None;
        }
        paths.truncate(n_path as usize);
        return Some(paths);
    }
    None
}

/// Path'in kaynak GDI adini (szDevice ile eslesir) sorar. hdr.rs de kullanir.
pub(crate) fn source_gdi_name(path: &DISPLAYCONFIG_PATH_INFO) -> Option<String> {
    let mut req = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
    req.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
    req.header.size = std::mem::size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
    req.header.adapterId = path.sourceInfo.adapterId;
    req.header.id = path.sourceInfo.id;
    // Guvenli: req yerel degisken, boyut alani yapi ile es.
    let rc = unsafe { DisplayConfigGetDeviceInfo(&mut req.header) };
    (rc == 0).then(|| utf16_to_string(&req.viewGdiDeviceName))
}

/// Monitorun dost adi (szPhysicalMonitorDescription); alinamazsa veya bossa
/// None doner, cagiran szDevice'a duser.
fn friendly_name(hmon: HMONITOR) -> Option<String> {
    let physical = physical_monitors(hmon).ok()?;
    let name = physical.first().map(|m| {
        // PHYSICAL_MONITOR packed(1): alana referans alinamaz (E0793),
        // once deger olarak kopyalariz.
        let desc = m.szPhysicalMonitorDescription;
        utf16_to_string(&desc).trim().to_string()
    });
    destroy_monitors(&physical);
    let name = name.unwrap_or_default();
    (!name.is_empty()).then_some(name)
}

/// HMONITOR'un fiziksel (DDC) monitor taniticilarini acar.
fn physical_monitors(hmon: HMONITOR) -> Result<Vec<PHYSICAL_MONITOR>, String> {
    let mut count = 0u32;
    // Guvenli: cikti gecerli yerel degiskene bagli.
    unsafe { GetNumberOfPhysicalMonitorsFromHMONITOR(hmon, &mut count) }
        .map_err(|e| format!("fiziksel monitör sayısı alınamadı: {e}"))?;
    if count == 0 {
        return Ok(Vec::new());
    }
    let mut buf = vec![PHYSICAL_MONITOR::default(); count as usize];
    // Guvenli: dilim uzunlugu GetNumberOfPhysicalMonitorsFromHMONITOR'in
    // bildirdigi sayiya esit (API sozlesmesi).
    let call = unsafe { GetPhysicalMonitorsFromHMONITOR(hmon, &mut buf) };
    // Kismin basarisizlikta API yine de bazi taniticilari yazabilir; bunlar
    // yok edilmezse sizar. Supheli durumda yazilanlari temizle, sonra hata don.
    let missing = buf.iter().any(|m| {
        let h = m.hPhysicalMonitor;
        h.0.is_null()
    });
    if call.is_err() || missing {
        destroy_monitors(&buf);
        return Err(match call {
            Err(e) => format!("fiziksel monitör açılamadı: {e}"),
            Ok(()) => "fiziksel monitör tanıtıcısı eksik döndü".to_string(),
        });
    }
    Ok(buf)
}

/// Acilan taniticilari kapatir; temizlik hatasi kritik degil.
fn destroy_monitors(physical: &[PHYSICAL_MONITOR]) {
    for m in physical {
        let _ = unsafe { DestroyPhysicalMonitor(m.hPhysicalMonitor) };
    }
}

fn ddc_get_brightness(m: &RawMonitor) -> Result<u8, String> {
    let physical = physical_monitors(m.hmon)?;
    let result = read_ddc(&physical);
    destroy_monitors(&physical);
    result
}

/// Monitör kimliği (szDevice) için fiziksel DDC tanıtıcılarını açar; VCP
/// işlemleri (renk sıcaklığı vb.) bu yolu kullanır. Tanıtıcıları kapatmak
/// çağıranın işidir (`close_handles`). Dahili panelde DDC yoksa boş liste
/// döner — çağıran Türkçe hata verir.
pub(crate) fn physical_handles(id: &str) -> Result<Vec<PHYSICAL_MONITOR>, String> {
    let snap = snapshot()?;
    let m = find_monitor(&snap, id)?;
    physical_monitors(m.hmon)
}

/// `physical_handles`'ın açtığı tanıtıcıları kapatır.
pub(crate) fn close_handles(physical: &[PHYSICAL_MONITOR]) {
    destroy_monitors(physical)
}

fn ddc_set_brightness(m: &RawMonitor, value: u8) -> Result<(), String> {
    let physical = physical_monitors(m.hmon)?;
    let result = write_ddc(&physical, value);
    destroy_monitors(&physical);
    result
}

fn first_handle(physical: &[PHYSICAL_MONITOR]) -> Result<HANDLE, String> {
    physical
        .first()
        .map(|m| m.hPhysicalMonitor)
        .ok_or_else(|| "monitörde fiziksel DDC tanıtıcısı yok".into())
}

/// DDC ham araligini ve anlik degeri okur: (min, current, max).
fn ddc_raw(handle: HANDLE) -> Result<(u32, u32, u32), String> {
    let (mut min, mut cur, mut max) = (0u32, 0u32, 0u32);
    // Guvenli: uc cikis da gecerli yerel degiskene bagli.
    let ok = unsafe { GetMonitorBrightness(handle, &mut min, &mut cur, &mut max) };
    if ok == 0 {
        // 31 = ERROR_GEN_FAILURE: monitor DDC/CI'ye yanit vermiyor.
        return Err(ddc_failure("okunamadı", unsafe { GetLastError() }.0));
    }
    Ok((min, cur, max))
}

fn read_ddc(physical: &[PHYSICAL_MONITOR]) -> Result<u8, String> {
    let handle = first_handle(physical)?;
    let (min, cur, max) = ddc_raw(handle)?;
    normalize(cur, min, max)
}

fn write_ddc(physical: &[PHYSICAL_MONITOR], value: u8) -> Result<(), String> {
    let handle = first_handle(physical)?;
    let (min, _cur, max) = ddc_raw(handle)?;
    let raw = denormalize(value, min, max)?;
    // Guvenli: raw, az once okunan min/max araliginin icinde.
    let ok = unsafe { SetMonitorBrightness(handle, raw) };
    if ok == 0 {
        return Err(ddc_failure("yazılamadı", unsafe { GetLastError() }.0));
    }
    Ok(())
}

/// DDC/CI hatasinin net mesaji: sessizce WMI'ya dusulmez.
fn ddc_failure(what: &str, code: u32) -> String {
    format!(
        "DDC/CI bu monitörde çalışmıyor (muhtemelen OSD'den kapalı ya da desteklenmiyor) \
         — parlaklık {what} (kod {code})"
    )
}

/// DDC ham degerini yuzdeye cevirir (0-100, tam sayi).
fn normalize(current: u32, min: u32, max: u32) -> Result<u8, String> {
    if max <= min {
        return Err(format!(
            "monitör parlaklık aralığı geçersiz (min={min}, max={max})"
        ));
    }
    let percent = (current.saturating_sub(min)) as u64 * 100 / ((max - min) as u64);
    Ok((percent.min(100)) as u8)
}

/// Yuzdeyi (0-100) DDC ham degerine cevirir.
fn denormalize(percent: u8, min: u32, max: u32) -> Result<u32, String> {
    if max <= min {
        return Err(format!(
            "monitör parlaklık aralığı geçersiz (min={min}, max={max})"
        ));
    }
    let p = percent.min(100) as u64;
    Ok((min as u64 + (max - min) as u64 * p / 100) as u32)
}

/// UTF-16 tamponunu ilk NUL'e kadar String'e cevirir.
fn utf16_to_string(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf16_stops_at_nul() {
        assert_eq!(utf16_to_string(&[0x41, 0x42, 0, 0x43]), "AB");
    }

    #[test]
    fn utf16_without_nul_reads_all() {
        assert_eq!(utf16_to_string(&[0x41, 0x42]), "AB");
    }

    #[test]
    fn utf16_empty_is_empty() {
        assert_eq!(utf16_to_string(&[0]), "");
    }

    #[test]
    fn normalize_mid_range() {
        assert_eq!(normalize(50, 0, 100).unwrap(), 50);
        assert_eq!(normalize(60, 10, 110).unwrap(), 50);
    }

    #[test]
    fn normalize_edges() {
        assert_eq!(normalize(0, 0, 100).unwrap(), 0);
        assert_eq!(normalize(100, 0, 100).unwrap(), 100);
        assert_eq!(normalize(10, 10, 110).unwrap(), 0);
        assert_eq!(normalize(110, 10, 110).unwrap(), 100);
    }

    #[test]
    fn normalize_clamps_above_max() {
        assert_eq!(normalize(200, 0, 100).unwrap(), 100);
    }

    #[test]
    fn normalize_clamps_below_min() {
        assert_eq!(normalize(5, 10, 110).unwrap(), 0);
    }

    #[test]
    fn normalize_rejects_flat_range() {
        assert!(normalize(5, 50, 50).is_err());
        assert!(normalize(5, 60, 50).is_err());
    }

    #[test]
    fn denormalize_roundtrip() {
        for p in [0u8, 1, 33, 50, 99, 100] {
            let raw = denormalize(p, 10, 110).unwrap();
            assert_eq!(normalize(raw, 10, 110).unwrap(), p);
        }
    }

    #[test]
    fn denormalize_clamps_input() {
        assert_eq!(denormalize(150, 0, 100).unwrap(), 100);
    }

    #[test]
    fn denormalize_rejects_flat_range() {
        assert!(denormalize(5, 7, 7).is_err());
    }

    #[test]
    fn api_name_splits_on_internal() {
        assert_eq!(api_name(true), "wmi");
        assert_eq!(api_name(false), "ddc");
    }

    #[test]
    fn internal_write_never_queries_license() {
        let mut asked = false;
        let plan = plan_write(true, false, 2, || {
            asked = true;
            false
        });
        assert_eq!(plan, WritePlan::Wmi, "dahili panel WMI'ya yazmalı");
        assert!(!asked, "dahili panelde lisans hiç sorgulanmamalı");
    }

    #[test]
    fn classified_external_is_pro_gated() {
        assert_eq!(plan_write(false, true, 1, || false), WritePlan::Denied);
        assert_eq!(plan_write(false, true, 1, || true), WritePlan::Ddc);
    }

    #[test]
    fn unclassified_single_free_uses_wmi_only() {
        // Siniflandirma kaybi calisan laptopu engellememeli: Pro'suz yalniz
        // WMI denenir, DDC'ye (Pro gerektiren yola) girilmez.
        assert_eq!(plan_write(false, false, 1, || false), WritePlan::Wmi);
        assert_eq!(plan_write(false, false, 1, || true), WritePlan::Ddc);
    }

    #[test]
    fn unclassified_multi_free_is_denied_cleanly() {
        assert_eq!(plan_write(false, false, 2, || false), WritePlan::Denied);
        assert_eq!(plan_write(false, false, 2, || true), WritePlan::Ddc);
    }

    #[test]
    fn license_denial_keeps_existing_wording() {
        assert!(LICENSE_REQUIRED.contains("Pro lisans"));
    }

    #[test]
    fn hdr_hint_only_added_when_hdr_is_on() {
        let plain = "DDC/CI bu monitörde çalışmıyor - parlaklık yazılamadı (kod 31)".to_string();
        // HDR kapalı: metin AYNEN kalmalı (regression yok).
        assert_eq!(with_hdr_hint(plain.clone(), false), plain);
        // HDR açık: orijinal metin korunur + sebep eklenir.
        let hinted = with_hdr_hint(plain.clone(), true);
        assert!(hinted.starts_with(&plain), "orijinal metin kaybolmamalı");
        assert!(hinted.contains("HDR"), "sebep görünmeli: {hinted}");
        // Boş metin bozulmaz.
        assert!(with_hdr_hint(String::new(), true).contains("HDR"));
    }

    #[test]
    fn transient_ddc_errors_are_retried() {
        // Meşgul/uyanıyor/zaman aşımı: geçici → yeniden dene.
        assert!(should_retry(
            "DDC/CI bu monitörde çalışmıyor - parlaklık yazılamadı (kod 31)"
        ));
        assert!(should_retry("parlaklık okunamadı (kod 0)"));
        assert!(should_retry("monitör parlaklık aralığı geçersiz"));
    }

    #[test]
    fn permanent_ddc_errors_are_not_retried() {
        // Donanım yok / kapı: ikinci deneme sonucu değiştirmez.
        assert!(!should_retry("monitörde fiziksel DDC tanıtıcısı yok"));
        assert!(!should_retry(
            "harici monitör kontrolü Pro lisans gerektirir"
        ));
    }

    #[test]
    #[ignore = "canli donanim gerektirir"]
    fn live_monitor_list() {
        for m in list().expect("monitor listesi gelmeli") {
            println!(
                "{} | {} | internal={} api={}",
                m.id, m.name, m.is_internal, m.api
            );
        }
    }
}
