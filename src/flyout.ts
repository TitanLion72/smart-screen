// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ════════════════════════════════════════════════════════════════════
   smart-screen — tray flyout kablosu (src/flyout.ts)
   ════════════════════════════════════════════════════════════════════
   BACKEND SÖZLEŞMESİ:
   - invoke("brightness_get") -> number | null (0-100; bilinmeyen sayılmaz)
   - invoke("brightness_set", { value: number })  value 0-100, Math.round
   - invoke("hdr_status") -> boolean (başarısızsa #fx-hdr gizli)
   - getVersion() -> string (gerçek sürüm; başarısızsa/boşsa boş)
   - invoke("flyout_hide") -> pencereyi backend gizler (UI kendini gizlemez)
   - emit("ss:action", { action })  action ∈ measure | pause-1h |
     day-off | lock | open-main | brightness-set
   - listen("ss:state") -> { brightness?, theme?, mode?, pausedUntil?,
     licensed?, hdr?, locked?, dayOff?, target? | targetPct?,
     camFresh?, camAgeMs?, lastCamError?, freezeReason? }
     brightness null/geçersiz = bilinmeyen; gerçek 0 korunur ve parlaklık
     kontrolleri yalnız bilinen değerle açılır (bayat varsayımla yazılmaz).
     Açık brightness alanı, bekleyen açılış okumasından önceliklidir.
     pausedUntil epoch ms; saniye (≤1e12) ve ISO string çözülür.
     locked/dayOff/target yoksa o alanlar güncellenmez.
     camFresh=false ise ölçüm yaşı, ölçüm yokluğu veya kamera hatası yazılır.
     freezeReason gerçek nedendir; flyout hem görünür metne hem
     .fx[data-freeze] etiketine yazar (none|paused|locked|game|app|fullscreen|browser).
     "game" yalnız tanınmış oyun/medya exe'si için; keyfi exe "oyun" sayılmaz.
     "browser" yalnız `browserVideo` kanıtı varken; "%100" yalnız
     `browserBoost100` (gerçek sahiplik+onay) ile söylenir.
   Slider sürüklenirken (document.activeElement === slider) ss:state
   yalnız yüzde metnini yazar; slider konumunu ezmez.
   ════════════════════════════════════════════════════════════════════ */

import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { emit, listen } from "@tauri-apps/api/event";
import { isBrowserVideoExe, isGenuineMediaApp } from "./engine";

type SsState = {
  brightness?: number | null;
  theme?: string | null;
  mode?: string | null;
  pausedUntil?: number | string | null;
  licensed?: boolean | null;
  hdr?: boolean | null;
  locked?: boolean | null;
  dayOff?: boolean | null;
  target?: number | null;
  targetPct?: number | null;
  camFresh?: boolean | null;
  camAgeMs?: number | null;
  lastCamError?: string | null;
  /** Gerçek dondurma nedeni: "uygulama: <exe>", "tam ekran (<exe>)", "ekran kilitli". */
  freezeReason?: string | null;
  /** Oyun/video parlaklığı (boost) kullanıcı tarafından açık mı? */
  gameBright?: boolean | null;
  /** 5.1.2: backend kanıtıyla oynayan tam ekran tarayıcı videosu var mı? */
  browserVideo?: boolean | null;
  /** 5.1.2: tarayıcı boost'unu GERÇEKTEN biz yazdık ve onaylandı mı? */
  browserBoost100?: boolean | null;
};

/** `.fx[data-freeze]` değerleri; "game" yalnız gerçek medya/oyun içindir.
 *  "browser" yalnız kanıtlı tarayıcı videosunda; kanıtsız F11 "fullscreen" kalır. */
type FreezeKind = "none" | "paused" | "locked" | "game" | "app" | "fullscreen" | "browser";

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`eksik id: #${id}`);
  return node as T;
}

const brightEl = el<HTMLElement>("fx-bright");
const brightSub = el<HTMLElement>("fx-bright-sub");
const slider = el<HTMLInputElement>("fx-slider");
const modeBadge = el<HTMLElement>("fx-mode");
const dotEl = el<HTMLElement>("fx-dot");
const pauseBtn = el<HTMLButtonElement>("fx-pause");
const dayOffBtn = el<HTMLButtonElement>("fx-dayoff");
const lockBtn = el<HTMLButtonElement>("fx-lock");
const hdrEl = el<HTMLElement>("fx-hdr");
const versionEl = el<HTMLElement>("fx-version");
const errorEl = el<HTMLElement>("fx-error");
const freezeEl = el<HTMLElement>("freeze-note");
const minusBtn = el<HTMLButtonElement>("fx-minus");
const plusBtn = el<HTMLButtonElement>("fx-plus");
const shellNode = document.querySelector<HTMLElement>(".fx");
if (!shellNode) throw new Error("eksik .fx");
const shell: HTMLElement = shellNode;

let committed = 0; // son BAŞARILI brightness_set değeri (geri dönüş tabanı)
let brightKnown = false; // gerçek okuma geldi mi? bilinmeyen 0 sayılmaz
let receivedBrightnessState = false;
let targetPct: number | null = null; // ss:state hedefi; yoksa null
let freshSuffix = ""; // kısa tazelik notu ("ölçüm 6 dk önce")
let freshTitle = "";
let pausedUntil = 0; // epoch ms; 0 = duraklatma yok
let dayOffNow = false; // "Bugün" duraklatması (gece yarısına kadar)
let lockedNow = false;
let freezeReason: string | null = null;
let gameBright = false; // oyun/video %100 boost seçeneği açık mı?
let browserVideoNow = false; // 5.1.2: kanıtlı tarayıcı videosu var mı?
let browserBoost100Now = false; // 5.1.2: %100 gerçekten bizden mi (sahiplik+onay)?
let lastErr = "";
let errTimer = 0;

const UNKNOWN_BRIGHTNESS = "%-";
const NO_TARGET = "ulaşılmak istenen değer yok";

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

const pctText = (v: number): string => `%${Math.round(v)}`;

function upperFirst(s: string): string {
  return s ? s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1) : s;
}

/** `"uygulama: <exe>"` → `<exe>`; başka nedenlerde null. */
function reasonExe(reason: string): string | null {
  const p = "uygulama: ";
  return reason.toLowerCase().startsWith(p)
    ? reason.slice(p.length).trim() || null
    : null;
}

/** `"tam ekran (<exe>)"` → `<exe>`; exe yoksa null. */
function fullscreenExe(reason: string): string | null {
  const m = /^tam ekran\s*\(([^)]+)\)/i.exec(reason.trim());
  return m?.[1]?.trim() || null;
}

/** Dondurma nedenindeki exe (uygulama ya da tam ekran biçimi). */
function freezeExe(reason: string): string | null {
  return reasonExe(reason) ?? fullscreenExe(reason);
}

/**
 * Oyun/video boost'u bu dondurma sırasında gerçekten yazabilir mi?
 * Yalnız kullanıcı açtıysa ve öndeki exe tanınmış medya/oyunsa. Bu durumda
 * "%100'e ayarlanabilir" deriz; "dokunmuyor" gibi yanlış bir söz vermeyiz.
 */
function boostMayWrite(kind: FreezeKind): boolean {
  if (!gameBright || (kind !== "game" && kind !== "fullscreen")) return false;
  const exe = freezeExe(freezeReason ?? "");
  return exe !== null && isGenuineMediaApp(exe);
}

/**
 * Gerçek turdaki kapı sırası: duraklatma → kullanıcı kilidi → dondurma
 * (OS kilidi / korunan uygulama / tam ekran). `freezeReason` metni tek başına
 * "game" demek için yetmez: keyfi bir engelli exe (PDF okuyucu, zen.exe) oyun
 * değildir. `game` yalnız `isGenuineMediaApp` doğrularsa kullanılır.
 */
function classifyFreeze(): FreezeKind {
  if (pausedUntil > Date.now()) return "paused";
  if (lockedNow) return "locked";
  const reason = (freezeReason ?? "").trim();
  if (!reason) return "none";
  const lower = reason.toLowerCase();
  if (lower.startsWith("ekran kilitli")) return "locked";
  // 5.1.2: kanıtlı tarayıcı videosu kendi etiketi; kanıtsız F11/engelli
  // tarayıcı aşağıdaki app/fullscreen sınıflarına düşer (oyun sayılmaz).
  const anyExe = freezeExe(reason);
  if (anyExe && isBrowserVideoExe(anyExe) && browserVideoNow) return "browser";
  if (lower.startsWith("tam ekran")) return "fullscreen";
  const exe = reasonExe(reason);
  if (exe) return isGenuineMediaApp(exe) ? "game" : "app";
  return "app";
}

/** Dondurma nedenini kısa, dürüst Türkçe metne çevirir; yoksa boş. */
function freezeText(kind: FreezeKind): string {
  if (kind === "paused") {
    if (dayOffNow) return "Bugün kapatıldı — gece yarısına kadar ayar yapılmıyor.";
    const mins = Math.max(1, Math.ceil((pausedUntil - Date.now()) / 60_000));
    return `Duraklatıldı — ${mins} dk kaldı; otomatik ayar beklemede.`;
  }
  if (kind === "locked") {
    return /^ekran kilitli/i.test((freezeReason ?? "").trim())
      ? "Ekran kilitli — ayar yapılmıyor."
      : "Kilitli — ayar yapılmıyor.";
  }
  if (kind === "browser") {
    const exe = freezeExe(freezeReason ?? "") ?? "Tarayıcı";
    // %100 yalnız gerçek sahiplik/onay ile söylenir; kanıt tek başına
    // "algılandı" der, yazılmamış parlaklığı yazılmış gibi göstermez.
    if (browserBoost100Now) return `${exe} — tarayıcı videosu; parlaklık %100'e çıkarıldı.`;
    return gameBright
      ? `${exe} — tarayıcı videosu algılandı; parlaklık %100'e ayarlanabilir.`
      : `${exe} — tarayıcı videosu algılandı; ayar yapılmıyor.`;
  }
  if (kind === "game") {
    const exe = reasonExe(freezeReason ?? "") ?? "Oyun/video";
    return boostMayWrite(kind)
      ? `${exe} önde — oyun/video; parlaklık %100'e ayarlanabilir.`
      : `${exe} önde — oyun/video sırasında dokunmuyor.`;
  }
  if (kind === "app") {
    const exe = reasonExe(freezeReason ?? "");
    return exe
      ? `${exe} önde — ayar yapılmıyor.`
      : "Korunan uygulama önde — ayar yapılmıyor.";
  }
  if (kind === "fullscreen") {
    const reason = (freezeReason ?? "").trim() || "tam ekran";
    return boostMayWrite(kind)
      ? `${upperFirst(reason)} — oyun/video; parlaklık %100'e ayarlanabilir.`
      : `${upperFirst(reason)} — ayar yapılmıyor.`;
  }
  return "";
}

/** Etiket + görünür metin aynı sınıflandırmadan yazılır; ikisi ayrışmaz. */
function updateFreeze(): void {
  const kind = classifyFreeze();
  shell.dataset.freeze = kind;
  const msg = freezeText(kind);
  freezeEl.textContent = msg;
  freezeEl.hidden = msg === "";
  if (msg) freezeEl.title = msg;
  else freezeEl.removeAttribute("title");
}

function setBrightText(v: number | null): void {
  brightEl.textContent = v === null ? UNKNOWN_BRIGHTNESS : pctText(v);
}

/** Parlaklık bilinmiyorsa hiçbir adım/slider yazmaz (bayat varsayım yok). */
function setBrightAvailable(known: boolean): void {
  brightKnown = known;
  slider.disabled = !known;
  minusBtn.disabled = !known;
  plusBtn.disabled = !known;
  if (!known) setBrightText(null);
}

function renderBrightSub(): void {
  const targetText =
    targetPct === null ? NO_TARGET : `ulaşılmak istenen ${pctText(targetPct)}`;
  brightSub.textContent = freshSuffix ? `${targetText} · ${freshSuffix}` : targetText;
  brightSub.title = freshTitle;
}

/** Aynı hata kısa süre içinde tekrar basılmaz. */
function showError(msg: string, summary = "Ayar yazılamadı"): void {
  const detail = msg.trim();
  const text = detail ? `${summary}: ${detail}` : summary;
  if (text === lastErr && errTimer) return;
  lastErr = text;
  if (errTimer) window.clearTimeout(errTimer);
  errorEl.textContent = text;
  errorEl.hidden = false;
  errTimer = window.setTimeout(() => {
    errTimer = 0;
    lastErr = "";
    errorEl.hidden = true;
    errorEl.textContent = "";
  }, 3000);
}

function modeLabel(mode: string | null | undefined): string {
  const m = (mode ?? "").trim().toLowerCase();
  if (m === "auto" || m === "smart" || m === "akıllı" || m === "akilli") return "Oto";
  if (m === "light" || m === "lux" || m === "ışık" || m === "isik") return "Işık";
  if (m === "time" || m === "clock" || m === "saat") return "Saat";
  if (m === "fixed" || m === "manual" || m === "sabit") return "Sabit";
  return m ? String(mode) : "Oto";
}

function toEpochMs(raw: number | string | null | undefined): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return raw > 1e12 ? raw : raw * 1000; // ≤1e12 → saniye kabul edilir
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function setToggle(btn: HTMLButtonElement, on: boolean): void {
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  btn.classList.toggle("active", on);
}

function updatePauseButton(): void {
  const leftMs = pausedUntil - Date.now();
  if (leftMs > 0) {
    const mins = Math.max(1, Math.ceil(leftMs / 60000));
    // duzeltme v2.2 (F): etkinken "Devam et", değilken "Duraklat (1 saat)".
    pauseBtn.textContent = `Devam et (${mins} dk)`;
    setToggle(pauseBtn, true);
  } else {
    pauseBtn.textContent = "Duraklat (1 saat)";
    setToggle(pauseBtn, false);
  }
}

/** Tek yazma yolu: görsel anında güncellenir, hata olursa eski değere dönülür. */
async function commitBrightness(value: number): Promise<void> {
  // Bilinmeyen değerden yazma: slider varsayılanı (0/50) gerçek sanılmasın.
  if (!brightKnown) return;
  const prev = committed;
  const next = clamp(Math.round(value), 0, 100);
  slider.value = String(next);
  setBrightText(next);
  try {
    await invoke("brightness_set", { value: next });
    committed = next;
    // duzeltme (md.9): ana pencereye de haber ver — sonraki ss:state/ini
    // render slider'ı (hem flyout hem ana durum) eski değere çekmesin.
    sendAction("brightness-set", next);
  } catch (err) {
    slider.value = String(prev);
    setBrightText(prev);
    showError(String(err));
  }
}

function sendAction(action: string, value?: number): void {
  const payload =
    typeof value === "number" ? { action, value: Math.round(value) } : { action };
  void emit("ss:action", payload).catch((err) => showError(String(err)));
}

function hideFlyout(): void {
  void invoke("flyout_hide").catch((err) => showError(String(err)));
}

function isFinitePct(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function applyState(s: SsState): void {
  if (s.brightness !== undefined) {
    receivedBrightnessState = true;
    if (isFinitePct(s.brightness)) {
      const v = clamp(Math.round(s.brightness), 0, 100);
      setBrightAvailable(true);
      if (document.activeElement === slider) {
        // kullanıcı sürüklerken yalnız yüzde metni; slider konumu ezilmez
        setBrightText(v);
      } else {
        slider.value = String(v);
        committed = v;
        setBrightText(v);
      }
    } else {
      // Açıkça bilinmeyen brightness eski sayıyı göstermek için korunmaz;
      // slider/adım kontrolleri de kapanır — bayat değerden yazılmaz.
      setBrightAvailable(false);
    }
  }
  if (s.theme !== undefined) dotEl.title = s.theme ?? "";
  if (s.mode !== undefined && s.mode !== null) {
    modeBadge.textContent = modeLabel(s.mode);
  }
  if (s.pausedUntil !== undefined) {
    pausedUntil = toEpochMs(s.pausedUntil);
    updatePauseButton();
  }
  if (typeof s.locked === "boolean") {
    lockedNow = s.locked;
    setToggle(lockBtn, s.locked);
  }
  if (typeof s.dayOff === "boolean") {
    dayOffNow = s.dayOff;
    setToggle(dayOffBtn, s.dayOff);
  }
  if (typeof s.gameBright === "boolean") gameBright = s.gameBright;
  if (typeof s.browserVideo === "boolean") browserVideoNow = s.browserVideo;
  if (typeof s.browserBoost100 === "boolean") browserBoost100Now = s.browserBoost100;
  if (typeof s.hdr === "boolean") hdrEl.hidden = !s.hdr;
  // Alan yoksa eski neden korunur; açıkça null gelirse dondurma bitti demektir.
  if (s.freezeReason !== undefined) {
    freezeReason =
      typeof s.freezeReason === "string" && s.freezeReason.trim()
        ? s.freezeReason.trim()
        : null;
  }

  if (s.target !== undefined || s.targetPct !== undefined) {
    targetPct = isFinitePct(s.target)
      ? s.target
      : isFinitePct(s.targetPct)
        ? s.targetPct
        : null;
  }

  // Kısa tazelik notu: motorun gerçek kamera kararından. "bayat" demeyiz;
  // kadans 5/15 dk olabildiği için yalnız yaş + hata/hazır bilgisi verilir.
  if (typeof s.camFresh === "boolean") {
    if (s.camFresh) {
      freshSuffix = "";
      freshTitle = "Işık ölçümü taze.";
    } else if (typeof s.lastCamError === "string" && s.lastCamError.trim()) {
      freshSuffix = "kamera okunamadı";
      freshTitle = `Son kamera hatası: ${s.lastCamError.trim()}`;
    } else if (isFinitePct(s.camAgeMs) && s.camAgeMs >= 0) {
      const min = Math.round(s.camAgeMs / 60_000);
      freshSuffix = min > 0 ? `ölçüm ${min} dk önce` : "ölçüm az önce";
      freshTitle = "Karar taze kamera ölçümüyle verilmiyor.";
    } else {
      freshSuffix = "ölçüm yok";
      freshTitle = "Henüz kamera ölçümü yok.";
    }
  }
  renderBrightSub();
  updateFreeze();

  if (typeof s.licensed === "boolean") {
    document.documentElement.dataset.licensed = s.licensed ? "1" : "0";
  }
}

/* ═══════════════ Kablolama ═══════════════ */

slider.addEventListener("input", () => setBrightText(Number(slider.value)));
slider.addEventListener("change", () => void commitBrightness(Number(slider.value)));

minusBtn.addEventListener("click", () =>
  void commitBrightness(Number(slider.value) - 10),
);
plusBtn.addEventListener("click", () =>
  void commitBrightness(Number(slider.value) + 10),
);

el<HTMLButtonElement>("fx-measure").addEventListener("click", () => {
  sendAction("measure");
  hideFlyout();
});
pauseBtn.addEventListener("click", () => sendAction("pause-1h"));
dayOffBtn.addEventListener("click", () => sendAction("day-off"));
lockBtn.addEventListener("click", () => sendAction("lock"));

el<HTMLButtonElement>("fx-settings").addEventListener("click", () => {
  sendAction("open-main");
  hideFlyout();
});
el<HTMLButtonElement>("fx-close").addEventListener("click", hideFlyout);

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") {
    ev.preventDefault();
    hideFlyout();
  }
});

/* ═══════════════ Açılış ═══════════════ */

async function boot(): Promise<void> {
  try {
    const v = await invoke<number | null>("brightness_get");
    if (receivedBrightnessState) return;
    if (isFinitePct(v)) {
      committed = clamp(Math.round(v), 0, 100);
      slider.value = String(committed);
      setBrightAvailable(true);
      setBrightText(committed); // gerçek 0 dahil; bilinmeyen sayı üretilmez
    } else {
      setBrightAvailable(false);
    }
  } catch (err) {
    if (receivedBrightnessState) return;
    setBrightAvailable(false);
    showError(String(err), "Parlaklık okunamadı");
  }
}

// HDR: başarısızsa sessizce gizli kalır (sözleşme gereği hata gösterilmez)
void invoke<boolean>("hdr_status")
  .then((on) => {
    hdrEl.hidden = on !== true;
  })
  .catch(() => {
    hdrEl.hidden = true;
  });

// Sürüm: yalnız gerçek getVersion() çıktısı; bilinmiyorsa boş bırak.
void getVersion()
  .then((v) => {
    const s = String(v ?? "").trim();
    versionEl.textContent = s ? (s.startsWith("v") ? s : `v${s}`) : "";
  })
  .catch(() => {
    versionEl.textContent = "";
  });

void listen<SsState>("ss:state", (ev) => applyState(ev.payload)).catch((err) =>
  showError(String(err)),
);

setBrightAvailable(false); // ilk gerçek okuma gelene kadar yazma kapalı
updatePauseButton();
updateFreeze(); // ilk ss:state gelene kadar dürüst "none"
void boot();
window.setInterval(() => {
  // Kalan dakika + duraklatma süresi dolunca etiketin "none"a dönmesi.
  updatePauseButton();
  updateFreeze();
}, 30_000);
