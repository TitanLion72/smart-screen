// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/**
 * main.ts — boot + kablolama.
 *
 * Katman düzeni: `panels → orchestr ← main`. Burada yalnız DOM olaylarını
 * `orchestr` işlevlerine bağlama, açılış sırası ve zamanlayıcılar var;
 * karar mantığı `orchestr.ts`, render `panels.ts` içindedir.
 */

import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import type { Update } from "@tauri-apps/plugin-updater";
import * as O from "./orchestr";
import * as P from "./panels";
import { getSetting, setSetting } from "./store";
import { cameraOutcome } from "./setup-flow";
import { POLL_MS, eventAllowed, idleBucket, watchStep } from "./signals";
import { isBrowserVideoExe } from "./engine";
import type { Signal } from "./signals";
import type { VoiceEvent } from "./voice";
import { toast } from "./toast";
import { PURCHASE_URL } from "./catalog";

const WATCH_MS = O.TICK_MS;

/**
 * Olay kaynaklı son tick zamanı. MODÜL düzeyinde: kanca (`ss:signal`) ve
 * yedek gözcü (1 sn) aynı kapıyı paylaşır.
 *
 * Neden paylaşılıyor: ilk hâlde her ikisinin kendi sayacı vardı; kullanıcı
 * hızlı 5 Alt-Tab yaptığında ikisi ayrı ayrı "ilk olay" sayıp iki tick
 * koşuyordu (canlı testte 2 sn arayla). Tek sayaç bunu keser.
 */
let lastEventTickMs = 0;
/** Canlı saat + gün şeridi imleci: tur dışında hafif tazeleme. */
const CLOCK_MS = 30 * 1000;
/** İlk güncelleme kontrolü açılıştan 10 sn sonra, sonra 24 saatte bir. */
const UPDATE_FIRST_MS = 10 * 1000;
const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const UPDATE_SNOOZE_KEY = "ss:updateSnoozeUntil";
const SOURCE_URL = "https://github.com/TitanLion72/smart-screen";

function el(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error("eksik element: " + id);
  return node;
}

function inputEl(id: string): HTMLInputElement {
  return el(id) as HTMLInputElement;
}

function btnEl(id: string): HTMLButtonElement {
  return el(id) as HTMLButtonElement;
}

// ---------- güncelleme akışı ----------

function readSnooze(): number {
  try {
    return Number(localStorage.getItem(UPDATE_SNOOZE_KEY) ?? "0") || 0;
  } catch {
    return 0;
  }
}

function writeSnooze(until: number): void {
  try {
    localStorage.setItem(UPDATE_SNOOZE_KEY, String(until));
  } catch {
    /* storage yoksa erteleme yalnız bu oturumda geçerli kalır */
  }
}

let pendingUpdate: Update | null = null;
let updateBusy = false;
const UPDATE_LAST_KEY = "ss:updateLastCheck";

function writeLastCheck(at: number): void {
  try {
    localStorage.setItem(UPDATE_LAST_KEY, String(at));
  } catch {
    /* storage yoksa yalnız bu oturumda görünür */
  }
}

function readLastCheck(): number {
  try {
    return Number(localStorage.getItem(UPDATE_LAST_KEY) ?? "0") || 0;
  } catch {
    return 0;
  }
}

/** "son kontrol: 14:32" / "güncelleme var" / "güncel" metni. */
function paintUpdateStatus(state: "idle" | "checking" | "current" | "found" | "error"): void {
  const node = document.getElementById("about-update-status");
  if (!node) return;
  const at = readLastCheck();
  const when = at
    ? new Date(at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
    : "-";
  node.textContent =
    state === "checking"
      ? "denetleniyor…"
      : state === "current"
        ? `güncel — son kontrol ${when}`
        : state === "found"
          ? `yeni sürüm var — son kontrol ${when}`
          : state === "error"
            ? `denetlenemedi — son kontrol ${when}`
            : `son kontrol: ${when}`;
}

/**
 * Elle güncelleme denetimi (Hakkında → "Güncellemeyi denetle").
 *
 * Neden ayrı: zamanlanmış kontrol 24 saatte bir ve 10 sn gecikmeyle çalışıyor;
 * "yeni sürüm çıktı mı?" diye bakmak isteyen kullanıcının bekleyecek yolu
 * yoktu, uygulamayı yeniden başlatmak gerekiyordu. Elle kontrol ertelemeyi
 * (snooze) YOK SAYAR: kullanıcı açıkça istedi.
 */
async function manualUpdateCheck(): Promise<void> {
  const btn = btnEl("about-check-update");
  btn.disabled = true;
  paintUpdateStatus("checking");
  const busy = toast.busy("Güncelleme denetleniyor…");
  try {
    const update = await check();
    writeLastCheck(Date.now());
    if (update) {
      pendingUpdate = update;
      el("update-text").textContent = `v${update.version} hazır — şimdi kur?`;
      el("update-band").hidden = false;
      paintUpdateStatus("found");
      busy.done(`Yeni sürüm: v${update.version}`);
      O.log(`güncelleme bulundu: v${update.version}`, "ok");
    } else {
      paintUpdateStatus("current");
      busy.done("Güncel sürümü kullanıyorsun");
    }
  } catch (e) {
    paintUpdateStatus("error");
    busy.done("Güncelleme denetlenemedi");
    toast.err("Güncelleme denetlenemedi", { detail: String(e) });
    O.log("güncelleme kontrolü yapılamadı: " + String(e), "warn");
  } finally {
    btn.disabled = false;
  }
}

/** check() QA stub'ında null döner: güncelleme yok sayılır. */
async function runUpdateCheck(): Promise<void> {
  try {
    // duzeltme (md.4): kontrol zamanlayıcısı ertelemeden bağımsızdır — her
    // 24 saatte bir kontrol EDİLİR; snooze yalnız bandın gösterilmesini
    // bastırır. Eskiden snooze 24 sn + kontrol 24 sn iç içe olduğundan bant
    // ~48 saat sonra dönüyordu.
    const snoozed = Date.now() < readSnooze();
    let update: Update | null = null;
    try {
      update = await check();
      writeLastCheck(Date.now());
      paintUpdateStatus("idle");
    } catch (e) {
      // Başarısız kontrol sessiz spam yapmaz: tek satır log.
      O.log("güncelleme kontrolü yapılamadı: " + String(e), "warn");
      return;
    }
    if (!update) return;
    if (snoozed) {
      // duzeltme (md.4): erteleme aktifken bant gösterilmez; sonraki
      // zamanlanmış kontrol snooze bitişinden sonraysa değeri gösterir.
      pendingUpdate = update;
      return;
    }
    pendingUpdate = update;
    el("update-text").textContent = `v${update.version} hazır — şimdi kur?`;
    el("update-band").hidden = false;
  } finally {
    window.setTimeout(() => void runUpdateCheck(), UPDATE_INTERVAL_MS);
  }
}

function wireUpdater(): void {
  btnEl("update-install").addEventListener("click", () => {
    if (!pendingUpdate || updateBusy) return;
    updateBusy = true;
    const btn = btnEl("update-install");
    btn.disabled = true;
    btn.textContent = "Kuruluyor…";
    // duzeltme v2.2 (D): güncelleme kurulumu busy → ok/hata toast'uyla görünür.
    const busy = toast.busy("Güncelleme kuruluyor…");
    pendingUpdate
      .downloadAndInstall()
      .then(() => {
        busy.done("Güncelleme kuruldu — uygulama yeniden başlıyor");
        return relaunch();
      })
      .catch((e: unknown) => {
        // busy toast'unu ok'a çevirmeden kapat (Esc üstteki toast'u kapatır).
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        toast.err("Güncelleme kurulamadı", { detail: String(e) });
        O.log("güncelleme kurulamadı: " + String(e), "bad");
        el("update-text").textContent = "Güncelleme kurulamadı — başka bir zaman tekrar denenecek.";
        btn.disabled = false;
        btn.textContent = "Şimdi kur";
        updateBusy = false;
      });
  });
  btnEl("update-later").addEventListener("click", () => {
    el("update-band").hidden = true;
    writeSnooze(Date.now() + UPDATE_INTERVAL_MS);
  });
  btnEl("about-check-update").addEventListener("click", () => void manualUpdateCheck());
  paintUpdateStatus("idle");
  window.setTimeout(() => void runUpdateCheck(), UPDATE_FIRST_MS);
}

// ---------- ilk açılış tanıtımı (v3.2, C4) ----------

/**
 * İlk kullanım (v4.0): üç adım — tanışma → kamera → ilk ölçüm.
 *
 * Karar `setup-flow.ts`'te (saf, testli); burada yalnız DOM ve backend
 * çağrısı. Kamera reddedilirse akış KİLİTLENMEZ: saat modu cümlesiyle
 * ilk-ölçüm adımına geçer. `ss:onboarded` yalnız son adımda yazılır.
 *
 * Esc de kapatır: `aria-modal` bir katmanın klavyeyle kaçış yolu olmalı.
 */
/**
 * Tanıtım katmanı açık mı? Kısayollar bunu kontrol eder (modal açıkken
 * arka planda ölçüm başlatmak şaşırtıcı olurdu).
 */
function onboardOpen(): boolean {
  const node = document.getElementById("onboard");
  return node instanceof HTMLElement && !node.hidden;
}

function setupOnboarding(): void {
  const overlay = el("onboard");
  if (getSetting("onboarded", "0") === "1") {
    overlay.hidden = true;
    return;
  }

  const steps = Array.from(overlay.querySelectorAll<HTMLElement>(".onboard-step"));
  const dots = Array.from(overlay.querySelectorAll<HTMLElement>("[data-step-dot]"));
  const focusableSelector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");
  let returnFocus: HTMLElement | null = null;

  const setBackgroundInert = (inert: boolean): void => {
    for (const node of [document.querySelector(".app"), document.getElementById("toast-host")]) {
      if (!node) continue;
      if (inert) node.setAttribute("inert", "");
      else node.removeAttribute("inert");
    }
  };

  const visibleFocusables = (root: HTMLElement): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>(focusableSelector)).filter((node) => {
      if (node.hidden || node.hasAttribute("disabled")) return false;
      if (node.closest("[hidden], [inert]")) return false;
      return node.getClientRects().length > 0;
    });

  const show = (name: string): void => {
    const wasOpen = !overlay.hidden;
    if (!wasOpen) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      overlay.hidden = false;
      setBackgroundInert(true);
    }
    for (const s of steps) s.hidden = s.dataset.step !== name;
    for (const d of dots) d.classList.toggle("on", d.dataset.stepDot === name);
    const step = overlay.querySelector<HTMLElement>(`.onboard-step[data-step="${name}"]`);
    const focusTarget = step ? visibleFocusables(step)[0] : null;
    (focusTarget ?? visibleFocusables(overlay)[0])?.focus();
  };

  const close = (): void => {
    if (overlay.hidden) return;
    overlay.hidden = true;
    setBackgroundInert(false);
    const target = returnFocus;
    returnFocus = null;
    if (target?.isConnected) target.focus();
    else el("tab-panel").focus();
  };

  const finish = (): void => {
    setSetting("onboarded", "1");
    close();
  };

  // Şu anki adım: yeniden açılışta son kaldığı yerden değil, baştan başlar.
  show("welcome");

  btnEl("onboard-next").addEventListener("click", () => show("camera"));

  btnEl("onboard-skip").addEventListener("click", () => {
    show("first-read");
    el("onboard-read").textContent = cameraOutcome(false, null).message;
    el("onboard-ready").textContent = "Parlaklığı saat ve ışık eğrisine göre ayarlayacağım.";
  });

  btnEl("onboard-camera").addEventListener("click", () => {
    const note = el("onboard-cam-note");
    note.textContent = "Ölçüyorum…";
    void (async () => {
      let sample: [number, string] | null = null;
      let granted = false;
      try {
        const raw = await invoke<[number, number, string, string]>("light_sample");
        const lux = Number(raw?.[0]);
        const level = String(raw?.[2] ?? "");
        if (Number.isFinite(lux) && level !== "") {
          sample = [lux, level];
          granted = true;
        }
      } catch {
        granted = false;
      }
      const res = cameraOutcome(granted, sample);
      show("first-read");
      el("onboard-read").textContent = res.message;
      el("onboard-ready").textContent = res.ok
        ? "Bundan sonra kendim ölçer, kendim ayarlarım."
        : "Parlaklığı saat ve ışık eğrisine göre ayarlayacağım.";
    })();
  });

  btnEl("onboard-done").addEventListener("click", finish);

  document.addEventListener("keydown", (e) => {
    if (overlay.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(); // Escape kapatır; `ss:onboarded` yalnız Tamam eylemiyle yazılır.
      return;
    }
    if (e.key !== "Tab") return;
    // Odak tuzağı: hiçbir koşulda arka plana (inert) kaçış yok.
    e.preventDefault();
    const focusables = visibleFocusables(overlay);
    if (focusables.length === 0) {
      overlay.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const idx = active ? focusables.indexOf(active) : -1;
    if (e.shiftKey) {
      const next = idx <= 0 ? last : focusables[idx - 1];
      next.focus();
    } else {
      const next = idx < 0 || idx === focusables.length - 1 ? first : focusables[idx + 1];
      next.focus();
    }
  });
}

// ---------- klavye kısayolları (v3.2, C5) ----------

/**
 * Ctrl+Alt+M ölç · Ctrl+Alt+P duraklat · Ctrl+Alt+L kilit.
 *
 * Form alanında yazarken susar (kısayol metni bozmasın) ve tanıtım açıkken
 * de susar: kullanıcı henüz "başlayalım" demeden arka planda ölçüm başlatmak
 * şaşırtıcı olurdu.
 */
function wireShortcuts(): void {
  document.addEventListener("keydown", (e) => {
    if (!e.altKey || !e.ctrlKey) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const tag = target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;
    if (onboardOpen()) return;
    if (e.code === "KeyM") {
      e.preventDefault();
      void O.tick("manuel");
    } else if (e.code === "KeyP") {
      e.preventDefault();
      O.togglePauseHour();
    } else if (e.code === "KeyL") {
      e.preventDefault();
      O.toggleLock();
    }
  });
}

// ---------- flyout olay köprüsü ----------

function wireFlyoutBridge(): void {
  const mainWin = getCurrentWindow();

  // v3.8: olay tabanlı uyanma — Win32 kancası (src-tauri/src/watch.rs) ön plan
  // penceresi ya da oturum kilidi değişince `ss:signal` yayar. 60 sn'lik turu
  // beklemeden karar verilir; oyuna Alt-Tab atınca dondurma anında devreye girer.
  //
  // Kilit/duraklatma sırasında da tick koşar: kilit KALKTIĞINDA parlaklık geri
  // gelmeli. Yazmayı engelleyen kural karar yolunun kendisinde (orchestr).
  void listen<{ kind?: string }>("ss:signal", () => {
    const now = Date.now();
    // Alt-Tab fırtınası: saniyede onlarca olay → en fazla 5 sn'de bir tick.
    // Sayaç MODÜL düzeyinde: kanca ve yedek gözcü aynı kapıyı paylaşmalı,
    // yoksa ikisi ayrı ayrı "ilk olay" sayıp iki tick koşar (canlı testte
    // 5 Alt-Tab → 2 tick 2 sn arayla çıkmıştı).
    if (!eventAllowed(lastEventTickMs, now)) return;
    lastEventTickMs = now;
    void O.tick("olay");
    void O.refreshMonitorList();
  });

  // v4.0: "ne yaptım" satırı. Orchestr olayı yayar, panel basar.
  // Dinleyici burada çünkü `panels` DOM'un tek sahibi, `orchestr` DOM'suz.
  void listen<VoiceEvent>("ss:activity", (ev) => {
    if (ev.payload) P.renderActivity(ev.payload);
  });

  void listen<{ action: string; value?: number; arg?: string }>("ss:action", (ev) => {
    const action = ev.payload?.action;
    if (action === "measure") {
      void O.tick("flyout");
    } else if (action === "pause-1h") {
      O.togglePauseHour();
    } else if (action === "pause-30m") {
      // PLAN-v3.4/C4: tepsinin süreli duraklatması; süre frontend'te uygulanır.
      O.pauseFor(30);
    } else if (action === "resume") {
      O.resume();
    } else if (action === "day-off") {
      O.toggleDayOff();
    } else if (action === "lock") {
      O.toggleLock();
    } else if (action === "lock-toggle") {
      O.toggleLock();
    } else if (action === "warm-mode") {
      // Menü `arg` (string) gönderir: "auto" | "fixed" | "off".
      const arg = ev.payload?.arg;
      if (arg === "auto" || arg === "fixed" || arg === "off") O.setWarmMode(arg);
    } else if (action === "warm-step") {
      // value = +5 / −5; yoksa +5 varsayılır (menü "Artır").
      O.setWarmPercent(O.S.warmPercent + (ev.payload?.value ?? 5));
    } else if (action === "brightness-set") {
      // duzeltme (md.9): flyout slider'ının yazdığı değer ana duruma işlenir;
      // bir sonraki ss:state/ini render slider'ı eski değere geri çekmesin.
      if (typeof ev.payload?.value === "number") {
        O.noteExternalBrightness(ev.payload.value);
      }
    } else if (action === "bright-step") {
      // Global kısayol (Ctrl+Alt+↑/↓): ±5. Otomatik kontrolü kapatmaz,
      // öğrenilen ofseti de değiştirmez — yalnız o anki değeri kaydırır.
      if (typeof ev.payload?.value === "number") {
        void O.stepBrightness(ev.payload.value);
      }
    } else if (action === "open-main") {
      void mainWin
        .show()
        .then(() => mainWin.setFocus())
        .catch((e: unknown) => O.log("ana pencere açılamadı: " + String(e), "bad"));
    }
  }).catch((e: unknown) => {
    O.log("ss:action dinleyicisi kurulamadı: " + String(e), "warn");
  });
}

window.addEventListener("DOMContentLoaded", () => {
  // DOM'un tek yazıcısı panels; karar motoru yalnız bu kanallardan görünür.
  O.setHooks({ log: P.appendLog, render: P.renderAll, renderEditor: P.paintEditor, syncLists: P.syncListEditors });

  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((t) => {
    t.addEventListener("click", () => P.switchTab(t.dataset.tab ?? "panel"));
  });

  P.bootWidgets();
  P.wireButtons();
  // v3.2: tanıtım ve kısayollar ERKEN bağlanır. Boot'un ileriki adımları
  // (flyout köprüsü, güncelleme) hata verirse ilk açılış tanıtımı ve klavye
  // sessizce ölmüş olmasın — aynı ders v2.9'da autoPalette için alınmıştı.
  setupOnboarding();
  wireShortcuts();

  // Boş log için yönlendirme (appendLog ilk satırda bu elemanı kaldırır).
  const logEmpty = document.createElement("div");
  logEmpty.className = "log-empty";
  logEmpty.textContent = "Birkaç dakika içinde ilk ölçüm gelir.";
  el("log").append(logEmpty);

  // ---------- hızlı eylem çubuğu ----------
  el("now-btn").addEventListener("click", () => void O.tick("manuel"));
  el("pause-btn").addEventListener("click", () => O.togglePauseHour());
  // duzeltme v2.2 (madde 11): "Açık" duraklatma VE kilidi kaldırır —
  // "otomatik"e alma toast ile görünür.
  el("auto-on").addEventListener("click", () => {
    let changed = false;
    if (O.S.pauseUntil !== null) {
      O.clearPause("otomatik moda dönüldü");
      changed = true;
    }
    if (O.S.locked) {
      O.toggleLock();
      changed = true;
    }
    if (changed) toast.info("Otomatik moda alındı");
  });
  el("night-btn").addEventListener("click", () => {
    openUrl("ms-settings:nightlight").catch((e: unknown) => {
      O.log("gece ışığı açılamadı: " + String(e), "bad");
    });
  });
  // HDR notundaki bağlantı HDR bölümünü açmalı. Eskiden gece ışığı sayfasını
  // açıyordu: kullanıcı "HDR'ı kapat" tavsiyesine tıklayıp yanlış sayfaya
  // düşüyordu (v3.0.2).
  el("warm-hdr-link").addEventListener("click", (e) => {
    e.preventDefault();
    openUrl("ms-settings:display-advanced").catch((err: unknown) => {
      O.log("HDR ayar sayfası açılamadı: " + String(err), "bad");
    });
  });

  // ---------- Ritim: gece koruması ----------
  for (const [id, key] of [
    ["sleep-start", "sleepStart"],
    ["sleep-end", "sleepEnd"],
    ["sleep-cap", "sleepCap"],
  ] as const) {
    inputEl(id).addEventListener("change", (e) => {
      // Boş geçersiz girişte tavan/saat uydurma: orchestr'ın güvenli ayrıştırıcısı
      // (sleepCap için önceki geçerli değer, yoksa 15) karar verir.
      O.setSleep(key, (e.target as HTMLInputElement).value);
    });
  }

  // ---------- uygulama listeleri ----------
  el("add-current-btn").addEventListener("click", async () => {
    const exe = await O.foregroundExe();
    if (!exe) {
      O.log("ön plandaki uygulama okunamadı", "warn");
      return;
    }
    P.addBlockedExe(exe);
    O.log(`eklendi: ${exe}`, "ok");
  });
  el("pf-bind-current").addEventListener("click", async () => {
    // v5.1/F4: olay programatik de olsa ücretsizde bağlama eklenmez.
    // Kayıtlı listeler silinmez; yalnız yeni bağ eklenmesi engellenir.
    if (!O.S.licensePro) {
      O.log("uygulamaya bağlama Pro özelliği", "warn");
      toast.info("Uygulamaya bağlama Pro özelliği");
      return;
    }
    const exe = await O.foregroundExe();
    if (!exe) {
      O.log("ön plandaki uygulama okunamadı", "warn");
      return;
    }
    P.addAppExe(exe);
    O.log(`bağlandı: ${exe} → ${O.S.draft.name} (Kaydet ile kalıcı olur)`, "ok");
    // duzeltme v2.2 (D): uygulama bağlama toast ile de görünür.
    toast.ok(`${exe} → ${O.S.draft.name} profiline bağlandı`);
  });

  // ---------- Geçmiş ----------
  el("hist-refresh").addEventListener("click", () => void O.loadHistory());
  el("log-clear-btn").addEventListener("click", () => {
    // Geçici I/O hatasında anahtar korunur: tek atımlık toast kapansa da
    // yeniden deneme toast'ı yeniden kurulur (erişilebilir yüzey kalır).
    const runRestore = (token: number): void => {
      void O.restoreLogs(token).then((result) => {
        if (result === "restored") {
          toast.ok("Kayıtlar geri getirildi");
        } else if (result === "retry") {
          toast.action("Kayıtlar geri getirilemedi", {
            action: { label: "Yeniden dene", onAct: () => runRestore(token) },
          });
        } else if (result === "stale") {
          toast.info("Geri alma artık geçerli değil");
        }
        // "busy": başka işlem sürüyor; sessizce bekle.
      });
    };
    // v5.1/F4: temizleme + snapshot Rust'ta atomik. Geri al yalnız sunucunun
    // tek kullanımlık anahtarıyla; renderer satır kopyalayıp yeniden yazmaz.
    void O.clearLogs().then((result) => {
      if (result === "cleared") {
        const token = O.S.logUndo?.token;
        if (typeof token !== "number") return; // anahtar yoksa Geri al sunma
        toast.action("Kayıtlar temizlendi", {
          action: {
            label: "Geri al",
            onAct: () => runRestore(token),
          },
        });
      } else if (result === "empty") {
        toast.info("Kayıtlar zaten boş");
      }
      // "failed"/"busy": orchestr logladı; ikinci istek sessizce yok sayıldı.
    });
  });

  // ---------- ilk çizim ----------
  // v2.3: render hatası pencereyi düşürmesin. el() bilinçli olarak throw eder;
  // bir renderX patlarsa kullanıcı boş pencereyle kalıyordu (v2.3.0'daki
  // "api is not defined" çökmesinin sınıfı). Sarmala + logla, uygulama ayakta kalsın.
  const safeRender = (): void => {
    try {
      P.renderAll();
    } catch (err) {
      console.error("[smart-screen] render hatası:", err);
      try {
        P.appendLog(`arayüz hatası: ${String(err)}`, "bad");
      } catch {
        /* log kutusu da bozuksa sessiz geç */
      }
    }
  };
  P.switchTab("panel");
  safeRender();

  getVersion()
    .then((v) => {
      el("app-ver").textContent = v;
      el("about-version").textContent = v;
    })
    .catch(() => undefined);

  el("about-source").addEventListener("click", () => {
    openUrl(SOURCE_URL).catch((e: unknown) => {
      O.log("kaynak kodu sayfası açılamadı: " + String(e), "bad");
    });
  });

  // ---------- Pro satın alma akışı ----------
  // Lisans offline (Ed25519); uygulama yalnız satın alma sayfasını açar ve
  // gelen anahtarı doğrular. Sunucu, hesap, makine bağı yok.
  el("lic-buy").addEventListener("click", () => {
    openUrl(PURCHASE_URL)
      .then(() => O.log("satın alma sayfası açıldı", "ok"))
      .catch((e: unknown) => {
        O.log("satın alma sayfası açılamadı: " + String(e), "bad");
        toast.err("Sayfa açılamadı", { detail: PURCHASE_URL });
      });
  });
  // "Anahtarım var" → girişe odaklan (satın alma sonrası en sık yol).
  el("lic-have").addEventListener("click", () => {
    const input = inputEl("lic-key");
    input.scrollIntoView({ block: "center", behavior: "smooth" });
    input.focus();
  });  // Enter ile etkinleştir (yapıştır → Enter en doğal akış).
  inputEl("lic-key").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void O.activateLicense(inputEl("lic-key").value);
    }
  });

  wireUpdater();
  wireFlyoutBridge();

  isPermissionGranted()
    .then(async (granted) => granted || (await requestPermission()) === "granted")
    .then((ok) => {
      O.S.notifyReady = ok;
    })
    .catch(() => {
      O.S.notifyReady = false;
    });

  // ---------- açılış sırası ----------
  void O.loadAudit();
  void O.showCalibration();
  // Otomatik sıcak ton açılışta BURADA yazılmaz: ilk güvenli tur (tick) tek
  // atımlık kurtarmayı uygular. Böylece açılışta kayıtlı duraklatma/kilit
  // varken gamma/DDC'ye dokunulmaz. Elle sıcak ton kontrolleri korunur.
  void O.initMonitors().then(() => {
    void O.refreshMonitorList();
  });
  void O.refreshLicense().finally(() => {
    // Ilk tur lisans durumundan SONRA kossun: Pro kullanicinin ilk turda
    // harici monitör yazmasi atlanmasin.
    void O.tick("açılış");
  });

  // ---------- zamanlayıcılar ----------
  // Çalışma anında otomatik palet turu YOK (v5.1/U2): tema yalnız kullanıcı
  // seçimi/karar motoruyla değişir. Eski `ss:autoPalette` anahtarı inert kalır.
  // v3.3: uygulama temaları yalnız karar modu DEĞİŞTİĞİNDE uygulanır
  // (her turda değil) — döngü `orchestr`'de değil, bu hafif nabızda.
  window.setInterval(() => P.syncAppThemes(), CLOCK_MS);
  window.setInterval(() => {
    void O.tickBreak();
    void O.refreshMonitorList();
    void O.tick("tur");
  }, WATCH_MS);

  // v3.8 yedek gözcü: kanca (watch.rs) çalışsa bile DURMAZ. Kanca sessizce
  // ölürse (mesaj pompası bloklanır, politika engeller) ürün 60 saniyeye
  // düşmesin. Üç çağrı toplam <1 ms; saniyede bir CPU'ya ~%0.1.
  let lastSignal: Signal | null = null;
  // Üst üste binen async poll'lar: önceki tur bitmeden yenisi başlamaz.
  // Atlanan saniye kayıp değildir — bir sonraki poll taze kanıtı yeniden
  // sorar (özellikle probe serileştirildiği için bayat sonuç uygulanmaz).
  let pollBusy = false;
  window.setInterval(() => {
    if (pollBusy) return;
    pollBusy = true;
    void (async () => {
      try {
      const [exe, full, idle] = await Promise.all([
        invoke<string | null>("foreground_exe").catch(() => null),
        invoke<boolean>("is_fullscreen").catch(() => false),
        invoke<number>("idle_seconds").catch(() => 0),
      ]);
      // 5.1.2: pahalı medya probe'u yalnız opt-in + tam chrome/zen + tam
      // ekran + allowlist dışı + kilit/duraklatma/sabit yokken sorulur.
      // Probe `orchestr` üzerinden SERİdir (backend eşzamanlı fail-closed);
      // hata/sıkı-olmayan true `false` sayılır (orchestr içinde).
      const exeNorm = (exe ?? "").trim().toLowerCase();
      const browserVideo =
        O.S.gameBright &&
        !O.S.locked &&
        !O.isPaused() &&
        O.S.mode !== "fixed" &&
        full === true &&
        isBrowserVideoExe(exeNorm) &&
        !O.S.allowItems.includes(exeNorm)
          ? await O.probeBrowserVideo(exeNorm)
          : false;
      const next: Signal = {
        exe: exe ?? null,
        fullscreen: full,
        idleBucket: idleBucket(idle),
        // Kilit ekranı ön planda `lockapp.exe` olarak görünür (orchestr de
        // aynı sinyali kullanıyor).
        locked: (exe ?? "").toLowerCase() === "lockapp.exe",
        browserVideo: browserVideo === true,
      };
      // v3.8.1: `watchStep` kapı reddederse değişimi BEKLETİR (kaybetmez).
      // Eski kod `lastSignal = next` satırını kapıdan önce çalıştırıyordu:
      // Alt-Tab tick'inden sonraki 5 sn içinde tam ekrana geçilirse o değişim
      // bir daha asla denenmiyor, tam ekran ancak 60 sn'lik turda yakalanıyordu.
      const step = watchStep(
        { lastSignal, lastTickMs: lastEventTickMs },
        next,
        Date.now(),
      );
      lastSignal = step.state.lastSignal;
      lastEventTickMs = step.state.lastTickMs;
      if (!step.tick) return;
      void O.tick("olay");
      void O.refreshMonitorList();
      } finally {
        pollBusy = false;
      }
    })();
  }, POLL_MS);
  window.setInterval(() => safeRender(), CLOCK_MS);
  window.addEventListener("focus", () => {
    void O.refreshMonitorList();
    if (Date.now() - O.S.lastAct > WATCH_MS) void O.tick("odak");
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - O.S.lastAct > WATCH_MS) void O.tick("odak");
  });

  // ---------- 3B paralaks (hero katmanları) ----------
  // v2.3 (reviewer #8): --mx/--my CSS'te tanımlıydı ama hiç yazılmıyordu.
  // rAF + 30fps sınırı: sürekli açık uygulamada GPU'yu boşa yormayalım.
  // prefers-reduced-motion: reduce ise hiç bağlanmaz.
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let lastParallax = 0;
  let pending: { x: number; y: number } | null = null;
  const applyParallax = (): void => {
    pending = null;
    const now = performance.now();
    if (now - lastParallax < 33) return; // ~30fps
    lastParallax = now;
    if (!pointer) return;
    document.documentElement.style.setProperty("--mx", pointer.x.toFixed(3));
    document.documentElement.style.setProperty("--my", pointer.y.toFixed(3));
  };
  let pointer: { x: number; y: number } | null = null;
  const onMove = (e: PointerEvent): void => {
    if (reduceMotion.matches) return;
    // -1..1 normalize: sahne merkezine göre
    pointer = {
      x: (e.clientX / window.innerWidth) * 2 - 1,
      y: (e.clientY / window.innerHeight) * 2 - 1,
    };
    if (pending === null) {
      pending = pointer;
      requestAnimationFrame(applyParallax);
    }
  };
  const onLeave = (): void => {
    pointer = null;
    document.documentElement.style.setProperty("--mx", "0");
    document.documentElement.style.setProperty("--my", "0");
  };
  // Dinleyiciler bir kez bağlanır; reduced-motion durumu her olayda okunur
  // (v2.3.1: kullanıcı ayarı sonradan değiştirirse restart gerekmiyordu).
  document.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerleave", onLeave);
  reduceMotion.addEventListener("change", () => {
    if (reduceMotion.matches) onLeave();
  });
});