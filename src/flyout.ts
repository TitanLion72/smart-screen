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
     camFresh?, camAgeMs?, lastCamError? }
     brightness null/geçersiz = bilinmeyen; gerçek 0 korunur ve parlaklık
     kontrolleri yalnız bilinen değerle açılır (bayat varsayımla yazılmaz).
     Açık brightness alanı, bekleyen açılış okumasından önceliklidir.
     pausedUntil epoch ms; saniye (≤1e12) ve ISO string çözülür.
     locked/dayOff/target yoksa o alanlar güncellenmez.
     camFresh=false ise ölçüm yaşı, ölçüm yokluğu veya kamera hatası yazılır.
   Slider sürüklenirken (document.activeElement === slider) ss:state
   yalnız yüzde metnini yazar; slider konumunu ezmez.
   ════════════════════════════════════════════════════════════════════ */

import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { emit, listen } from "@tauri-apps/api/event";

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
};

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
const minusBtn = el<HTMLButtonElement>("fx-minus");
const plusBtn = el<HTMLButtonElement>("fx-plus");

let committed = 0; // son BAŞARILI brightness_set değeri (geri dönüş tabanı)
let brightKnown = false; // gerçek okuma geldi mi? bilinmeyen 0 sayılmaz
let receivedBrightnessState = false;
let targetPct: number | null = null; // ss:state hedefi; yoksa null
let freshSuffix = ""; // kısa tazelik notu ("ölçüm 6 dk önce")
let freshTitle = "";
let pausedUntil = 0; // epoch ms; 0 = duraklatma yok
let lastErr = "";
let errTimer = 0;

const UNKNOWN_BRIGHTNESS = "%-";
const NO_TARGET = "ulaşılmak istenen değer yok";

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

const pctText = (v: number): string => `%${Math.round(v)}`;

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
  if (typeof s.locked === "boolean") setToggle(lockBtn, s.locked);
  if (typeof s.dayOff === "boolean") setToggle(dayOffBtn, s.dayOff);
  if (typeof s.hdr === "boolean") hdrEl.hidden = !s.hdr;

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
void boot();
window.setInterval(updatePauseButton, 30_000); // kalan dakika etiketi tazelenir
