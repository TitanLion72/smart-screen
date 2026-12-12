// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/**
 * panels.ts — render katmanı: DOM'a YALNIZ burası dokunur.
 *
 * Bağımlılık tek yönlü: `panels → orchestr`. Buradaki işlevler durumu
 * `orchestr`'ten okur, DOM'u yazar; karar vermez. Etkileşim geri çağrıları
 * `orchestr` işlevlerini çağırır (tek yön korunur).
 *
 * index.html'in üstündeki SÖZLEŞME bloğu sınıf/id sözleşmesinin kaynağıdır.
 */

import {
  MODE_LABEL,
  MODE_OPTIONS,
  SOURCE_LABEL,
  SOURCE_OPTIONS,
  THEMES,
} from "./catalog";
import type { Mode, Source, ThemeEntry } from "./catalog";
import { invoke } from "@tauri-apps/api/core";
import { warmthToKelvin } from "./engine";
import {
  deltaDirection,
  explainNow,
  freshnessText,
  shouldPulse,
} from "./explain";
import { barGeometry, todayLine } from "./summary";
import { activityLine } from "./voice";
import type { VoiceEvent } from "./voice";
import { SETTING_GROUPS, foldTr, matchSetting } from "./settings-index";
import { densityVars } from "./density";
import type { Density } from "./density";
import {
  FREE_MAX_PROFILES,
  MAX_PROFILES,
  applySettings,
  clearSettings,
  collectSettings,
  getSetting,
  setSetting,
} from "./store";
import { toast } from "./toast";
import { bindSwitch, buildSeg, buildTagEditor } from "./widgets";
import type { SwitchHandle, TagHandle } from "./widgets";
import {
  S,
  WARM_OPTIONS,
  ackBreak,
  activateLicense,
  addProfile,
  applyKelvin,
  applyMonitorBrightness,
  applyProfile,
  autostartEnabled,
  deactivateLicense,
  deleteDraft,
  duplicateDraft,
  fixRisk,
  loadAudit,
  loadHistory,
  openLogFile,
  pauseRemainingText,
  pickTheme,
  restoreDefaultLists,
  restoreSeeds,
  saveDraft,
  selectForEdit,
  selectMonitor,
  setAllowList,
  setAnimations,
  setAutostart,
  setBlockList,
  setBreakEnabled,
  closeEditor,
  setGameBright,
  setGate,
  runDiagnostics,
  diagReportText,
  setMode,
  setSource,
  log,
  setWarmMode,
  setWarmPercent,
  snoozeBreak,
  toggleDayOff,
  toggleLock,
  toggleReading,
  undo,
  updateDraft,
} from "./orchestr";
import type { DiagReport, StatsSummary } from "./orchestr";

// ---------- yardımcılar ----------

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

function setDot(id: string, cls: string): void {
  el(id).className = "dot " + cls;
}

const MODE_DESC: Record<Mode, string> = {
  auto: "ışığı ölçer, kendisi karar verir",
  time: "saate göre",
  light: "ışığa göre",
  // Bağlı profil öndeyse mod profilden okunur; "dokunma" mutlak değildir.
  fixed: "dokunma (bağlı profili izler)",
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function hhmm(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function pausedNow(): boolean {
  return S.pauseUntil !== null && Date.now() < S.pauseUntil;
}

// ---------- sekmeler ----------

export function switchTab(name: string): void {
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((t) => {
    const on = t.dataset.tab === name;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", on ? "true" : "false");
    // v2.3 (reviewer #3): roving tabindex — sekme grubunda Tab bir kez durur,
    // sekmeler arası geçiş ok tuşlarıyla yapılır (WAI-ARIA tabs deseni).
    t.tabIndex = on ? 0 : -1;
  });
  for (const page of ["panel", "profiles", "settings", "history"]) {
    el(`page-${page}`).hidden = page !== name;
  }
  if (name === "history") void loadHistory();
  if (name === "settings") void loadAppThemes();
  // v4.0: Ayarlar açılınca arama kutusu hazır olsun (Ctrl+K, Esc).
  if (name === "settings") wireSettingsSearch();
}

/**
 * Arama kablosunu erkenden kur (boot'ta). `switchTab("settings")` de çağırır;
 * iki kez bağlanmayı `settingsSearchWired` engeller. Neden boot'ta: QA ve
 * kullanıcı doğrudan `#settings-search`'e yazabilsin (sekme geçişini
 * beklemeden), ayrıca ilk açılışta da hazır olsun.
 */
export function initSettingsSearch(): void {
  wireSettingsSearch();
}

/**
 * Ayarlarda arama (v4.0). Karar `settings-index.ts`'te (saf, testli);
 * burada yalnız DOM: eşleşmeyen grupları gizle, boş sonuç satırını göster.
 *
 * `Ctrl+K` kutuyu odaklar, `Esc` temizler. Bağlama bir kez yapılır.
 */
let settingsSearchWired = false;

/**
 * Arama eş anlamlıları. Kullanıcı eski sözlükteki bir sözcüğü de yazabilir
 * ("sıcak ton" → artık "Ekranı sarılaştırma"). Grup/kutu metni bir gruptaki
 * herhangi bir terimi içeriyorsa o grubun tüm terimleri aranabilir metne
 * eklenir; böylece iki yönlü eşleşir. `settings-index` saf/testli kalır.
 */
const SEARCH_WORDS: readonly string[][] = [
  ["sicak", "sarilastir", "kelvin", "sıcaklık", "ton"],
  ["isik", "kaynak", "varsayim", "ortam"],
  ["parlaklik", "parlak"],
  ["gece", "uyku", "sleep", "koruma"],
  ["mola", "20-20-20", "break", "araya"],
  ["oyun", "video", "tam ekran", "film", "pdf"],
  ["bildirim", "voice", "haber", "sessiz"],
  ["tema", "gorunum", "windows", "arayuz", "uygulama temalari"],
  ["kontrast", "okunak", "audit", "denetim"],
  ["lisans", "satin alma", "anahtar", "etkinlestir"],
  ["yedek", "yedekle", "geri yukle", "sifirla"],
  ["uygulama", "baglanti", "exe", "on plan"],
  ["profil", "hazir profil"],
  ["kamera", "olcum", "ornek", "isik olcumu"],
  ["hdr", "gece isigi", "night"],
  ["acilis", "otomatik baslat", "autostart"],
  ["animasyon", "hareket"],
  // "ekran"/"monitor" BİLİNÇLİ olarak burada yok: neredeyse her kartta geçtiği
  // için "harici" aramasını sıcak ton kutusuna köprüleyip gürültü üretiyordu.
  // "harici"/"dahili" doğrudan metinde geçiyorsa zaten eşleşir.
  ["harici", "dahili"],
];

/** `texts` içine, içerdikleri sözcük gruplarının tüm eş anlamlılarını ekler. */
function withSynonyms(texts: readonly string[]): string[] {
  const folded = texts.map((t) => foldTr(t));
  const extra: string[] = [];
  for (const group of SEARCH_WORDS) {
    // Terimleri de katla: "sıcaklık" gibi Türkçe harfli girdiler NFD'li
    // metinle eşleşmeli; aksi halde grup eş anlamlıları hiç eklenmiyordu.
    const terms = group.map((word) => foldTr(word));
    const hit = terms.some((word) => folded.some((t) => t.includes(word)));
    if (hit) extra.push(...terms);
  }
  return extra.length ? [...texts, ...extra] : [...texts];
}

/**
 * Ayarlara özgü grup gezinme çubuğunu aramaya göre senkronlar: gizlenen
 * grubun düğmesi de gizlenir, görünür ilk grup etkin kalır.
 */
function syncSettingsNav(): void {
  const nav = document.getElementById("settings-nav");
  if (!nav) return;
  const buttons = Array.from(
    nav.querySelectorAll<HTMLButtonElement>(".settings-nav-item"),
  );
  const visibleButtons: HTMLButtonElement[] = [];
  for (const btn of buttons) {
    const target = btn.dataset.settingsTarget;
    const root = target ? document.getElementById(target) : null;
    const visible = root ? !root.hidden : true;
    btn.hidden = !visible;
    btn.classList.remove("active");
    btn.setAttribute("aria-current", "false");
    if (visible) visibleButtons.push(btn);
  }
  const first = visibleButtons[0];
  if (first) {
    first.classList.add("active");
    first.setAttribute("aria-current", "true");
  }
}

/** Çok sözcüklü sorgu: her sözcük ayrı ayrı eşleşmeli ("sıcak ton"). */
function matchesQuery(query: string, texts: readonly string[]): boolean {
  const q = foldTr(query);
  if (q === "") return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  return tokens.every((token) => matchSetting(token, texts));
}

function applySettingsSearch(query: string): void {
  const q = foldTr(query);
  // Sözcük bazlı sonuç: `filterGroups` tek parça sorguya bakar; "sıcak ton"
  // gibi iki sözcüklü aramalarda kart düzeyi sonucu burada belirlenir.
  let anyVisible = false;
  let visibleGroupCount = 0;
  for (const g of SETTING_GROUPS) {
    const root = document.getElementById(`grp-${g.id}`);
    if (!root) continue;
    // Kutu düzeyi: grup eşleşse bile yalnız eşleşen kartlar görünür. Böylece
    // "20-20-20" arayan kullanıcı Gece koruması/Uygulamalar arasında aramaz.
    root.querySelectorAll<HTMLElement>(".panel-box").forEach((box) => {
      if (q === "") {
        box.hidden = false;
        return;
      }
      const texts: string[] = [];
      box.querySelectorAll(".box-title, .field-label, .switch-line > span, .hint, button, label").forEach((n) => {
        const t = (n.textContent || "").trim();
        if (t) texts.push(t);
      });
      box.hidden = !matchesQuery(query, withSynonyms(texts));
    });
    // Grup içinde görünür kart kaldı mı? (detaylar kapalıysa da sayılır)
    const visibleBoxes = [...root.querySelectorAll<HTMLElement>(".panel-box")].filter((b) => !b.hidden);
    root.hidden = q !== "" && visibleBoxes.length === 0;
    if (!root.hidden) {
      anyVisible = true;
      visibleGroupCount += 1;
      // Arama varken grupları aç: kullanıcı sonucu görmek istiyor.
      if (q !== "") (root as HTMLDetailsElement).open = true;
    }
  }
  const empty = document.getElementById("settings-empty");
  if (empty) empty.hidden = anyVisible;
  const hint = document.getElementById("settings-hint");
  if (hint) {
    hint.textContent =
      q === "" ? "" : anyVisible ? `${visibleGroupCount} grup` : "";
  }
  syncSettingsNav();
}

/** Grup gezinme çubuğu: düğme grubu açar ve görünür alana getirir. */
function wireSettingsNav(): void {
  const nav = document.getElementById("settings-nav");
  if (!nav) return;
  nav.querySelectorAll<HTMLButtonElement>(".settings-nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.settingsTarget;
      const root = target ? document.getElementById(target) : null;
      if (root) {
        if (root instanceof HTMLDetailsElement) root.open = true;
        root.scrollIntoView({ block: "start", behavior: "smooth" });
      }
      nav.querySelectorAll<HTMLButtonElement>(".settings-nav-item").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("active", on);
        b.setAttribute("aria-current", on ? "true" : "false");
      });
    });
  });
}

function wireSettingsSearch(): void {
  const input = document.getElementById("settings-search") as HTMLInputElement | null;
  if (!input) return;
  if (!settingsSearchWired) {
    settingsSearchWired = true;
    wireSettingsNav();
    input.addEventListener("input", () => applySettingsSearch(input.value));
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        input.value = "";
        applySettingsSearch("");
        input.blur();
      }
    });
    window.addEventListener("keydown", (ev) => {
      // Ctrl+K yalnız Ayarlar açıkken ve modal açık değilken.
      if (!(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== "k") return;
      if (el("page-settings").hidden) return;
      if (!el("onboard").hidden) return;
      ev.preventDefault();
      input.focus();
      input.select();
    });
  }
  applySettingsSearch(input.value);
}

// ---------- olay akışı ----------

/** `orchestr`'ün log kanalı: satırı #log içine yazar (en fazla 100 satır). */
export function appendLog(msg: string, level: "info" | "ok" | "warn" | "bad" = "info"): void {
  const box = el("log");
  box.querySelector(".log-empty")?.remove();
  const row = document.createElement("div");
  row.className = "log-row";
  const dot = document.createElement("span");
  dot.className = "dot " + (level === "ok" ? "ok" : level === "warn" ? "warn" : level === "bad" ? "bad" : "");
  const text = document.createElement("span");
  text.textContent = msg;
  const time = document.createElement("span");
  time.className = "log-time";
  time.textContent = new Date().toLocaleTimeString("tr-TR");
  row.append(dot, text, time);
  box.prepend(row);
  while (box.children.length > 100) box.lastChild?.remove();
}

// ---------- tema çipleri ----------

/** Tema çipi: isim + zemin/metin/vurgu renkli önizleme şeridi. */
function makeThemeChip(t: ThemeEntry, active: boolean, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "chip swatched" + (active ? " active" : "");
  b.title = `${t.name} — ${t.note}`;
  b.dataset.name = t.name;
  b.dataset.mode = t.mode;
  const label = document.createElement("span");
  label.className = "chip-label";
  label.textContent = t.name;
  b.append(label);
  if (t.swatch) {
    const strip = document.createElement("span");
    strip.className = "swatch-strip";
    strip.style.setProperty("--a", t.swatch.bg);
    strip.style.setProperty("--b", t.swatch.text);
    strip.style.setProperty("--c", t.swatch.accent);
    b.append(strip);
  }
  b.addEventListener("click", onClick);
  return b;
}

function renderThemePicker(): void {
  const host = el("theme-picker");
  host.replaceChildren();
  for (const t of THEMES) {
    host.append(
      makeThemeChip(t, false, () => {
        void pickTheme(t.name, t.mode);
      }),
    );
  }
  syncThemeChips();
}

function syncThemeChips(): void {
  document.querySelectorAll<HTMLButtonElement>("#theme-picker .chip").forEach((b) => {
    b.classList.toggle("active", S.appliedKey === `${b.dataset.name}|${b.dataset.mode}`);
  });
}

/* v5: şablon (bento/sahne/dergi/konsol) ve palet (7 renk) sistemi
   KALDIRILDI — tek kimlik "optik enstrüman". Renk anlam taşır:
   --live (canlı çıktı), --warm (ekran sıcaklığı), --ref (referans). */

// ---------- uygulama temaları (v3.3, C5) ----------

/** Rust `AppInfo` — okuma her zaman serbest (Pro kapısı yalnız yazmada). */
interface AppInfo {
  id: string;
  name: string;
  group: string;
  installed: boolean;
  live: boolean;
  path: string | null;
  current: "dark" | "light" | "system" | "custom" | "unknown" | null;
  error: string | null;
}

interface AppApplyResult {
  id: string;
  ok: boolean;
  changed: boolean;
  error: string | null;
}

type AppMode = "dark" | "light";

const APP_SYSTEM_KEY = "appThemeSystem";
const APP_TARGETS_KEY = "appThemeTargets";

let appItems: AppInfo[] = [];
let appListError: string | null = null;
let appRowsSig = "";
const appSwitches = new Map<string, SwitchHandle>();
let appSystemSwitch: SwitchHandle | null = null;
/** Son uygulanan tema modu: yalnız DEĞİŞTİĞİNDE uygulama yapılır. */
let lastAppMode: AppMode | null = null;

function errText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return String(e ?? "bilinmeyen hata");
}

/**
 * Uygulanan OpenCode temasının modu — kaynak `orchestr` state'i:
 * `S.appliedKey = "<tema>|<mod>"` (orchestr.ts:996,1456). Karar yoksa
 * `<html>` üzerindeki açık ipuçlarına bakılır; bulunamazsa null döner,
 * mod UYDURULMAZ (anahtarlar kapalı kalır).
 */
export function appliedThemeMode(): AppMode | null {
  const fromKey = (S.appliedKey ?? "").split("|")[1] ?? "";
  if (fromKey === "dark" || fromKey === "light") return fromKey;
  for (const hint of [document.documentElement.dataset.mode, document.documentElement.dataset.themeMode]) {
    if (hint === "dark" || hint === "light") return hint;
  }
  return null;
}

function appTargets(): string[] {
  return getSetting(APP_TARGETS_KEY, "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function setAppTargets(list: string[]): void {
  setSetting(APP_TARGETS_KEY, list.join(","));
}

function systemThemeOn(): boolean {
  return getSetting(APP_SYSTEM_KEY, "0") === "1";
}

/** O an yönetilen hedefler: sistem (ücretsiz) + seçili uygulamalar (Pro). */
function activeTargets(): string[] {
  return [...(systemThemeOn() ? ["system"] : []), ...appTargets()];
}

function appStateText(a: AppInfo): { text: string; warn: boolean } {
  if (a.error) return { text: a.error, warn: true };
  switch (a.current) {
    case "dark":
      return { text: "koyu", warn: false };
    case "light":
      return { text: "açık", warn: false };
    case "system":
      return { text: "sistemi takip ediyor", warn: false };
    case "unknown":
      return { text: "bilinmiyor", warn: true };
    case "custom":
      // Kullanıcının kendi (mağaza) teması: uyarı değil, bilgi. Yazarken
      // smart-screen bu temayı hatırlar ve moda dönünce geri getirir.
      return { text: "kendi teman", warn: false };
    default:
      // `current` null = dosya var ama değer çözülemedi; ya da dosya hiç yok.
      // İkisini ayırmak kullanıcıya "neden yazmıyor" sorusunun cevabını verir.
      return a.installed
        ? { text: a.path ? "değer okunamadı" : "ayar dosyası yok", warn: true }
        : { text: "kurulu değil", warn: true };
  }
}

/** Satır içi durum rozetini (ve yeniden başlat rozetini) tazeler. */
function paintAppRow(a: AppInfo, mode: AppMode | null, targets: string[]): void {
  const state = document.getElementById(`app-state-${a.id}`);
  if (state) {
    const info = appStateText(a);
    state.textContent = info.text;
    state.title = a.error ?? `${a.name}: ${info.text}`;
    state.className = "app-state" + (info.warn ? " warn" : " ok");
  }
  const restart = document.getElementById(`app-restart-${a.id}`);
  if (restart) restart.hidden = a.live;
  const sw = appSwitches.get(a.id);
  if (sw) sw.set(targets.includes(a.id));
  const btn = document.getElementById(`app-sw-${a.id}`);
  if (btn instanceof HTMLButtonElement) btn.disabled = !S.licensePro || mode === null;
}

function rebuildAppRows(): void {
  const host = el("app-list");
  host.replaceChildren();
  appSwitches.clear();
  if (appListError) {
    const err = document.createElement("div");
    err.className = "hint";
    err.textContent = `Uygulamalar okunamadı: ${appListError}`;
    err.title = appListError;
    host.append(err);
    return;
  }
  if (appItems.length === 0) {
    const empty = document.createElement("div");
    empty.className = "hint";
    empty.textContent = "Algılanan uygulama yok";
    host.append(empty);
    return;
  }
  // PLAN-v3.4/C2: düz liste yerine grup başlıkları. Sıra sabit (terminal →
  // editörler → notlar → diğer); grup içi sıra backend'den geldiği gibi kalır.
  // Neden: 10+ uygulama tek blokta taranamıyordu.
  const groups: Array<[string, string]> = [
    ["terminal", "Terminaller"],
    ["editor", "Editörler"],
    ["chat", "Sohbet"],
    ["notes", "Notlar"],
  ];
  const known = new Set(groups.map(([key]) => key));
  for (const [key, label] of groups) {
    appendAppGroup(host, label, appItems.filter((a) => a.group === key));
  }
  appendAppGroup(host, "Diğer", appItems.filter((a) => !known.has(a.group)));
}

/** Boş grup çizilmez; doluysa başlık + satırlar eklenir. */
function appendAppGroup(host: HTMLElement, label: string, items: AppInfo[]): void {
  if (items.length === 0) return;
  const head = document.createElement("div");
  head.className = "app-group";
  head.textContent = label;
  host.append(head);
  for (const a of items) host.append(createAppRow(a));
}

/** Tek uygulama satırı üretir; gruplama `rebuildAppRows`'ta yapılır. */
function createAppRow(a: AppInfo): HTMLDivElement {
  const row = document.createElement("div");
  row.className = "app-row";
  row.id = `app-row-${a.id}`;

  const main = document.createElement("div");
  main.className = "app-row-main";
  const sw = document.createElement("button");
  sw.type = "button";
  sw.className = "switch";
  sw.id = `app-sw-${a.id}`;
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-checked", "false");
  sw.setAttribute("aria-label", `${a.name} uygulama teması`);
  const knob = document.createElement("span");
  knob.className = "knob";
  sw.append(knob);

  const name = document.createElement("span");
  name.className = "app-name";
  name.textContent = a.name;
  name.title = a.path ?? a.name;

  if (!S.licensePro) {
    const pro = document.createElement("span");
    pro.className = "badge pro";
    pro.textContent = "Pro";
    main.append(sw, name, pro);
  } else {
    main.append(sw, name);
  }

  const state = document.createElement("span");
  state.className = "app-state";
  state.id = `app-state-${a.id}`;

  const restart = document.createElement("span");
  restart.className = "app-restart";
  restart.id = `app-restart-${a.id}`;
  restart.textContent = "yeniden başlat";
  restart.title = "Değişiklik uygulamanın yeniden açılmasıyla görünür";

  row.append(main, state, restart);

  const handle = bindSwitch(sw, false, (v) => toggleAppTarget(a.id, v));
  appSwitches.set(a.id, handle);
  return row;
}

/** Mod değişimine göre uygula — `main.ts` zamanlayıcısı çağırır. */
export function syncAppThemes(): void {
  const mode = appliedThemeMode();
  if (!mode) return;
  if (lastAppMode === mode) return;
  const first = lastAppMode === null;
  lastAppMode = mode;
  // İlk gözlem "değişim" değildir: açılışta kimse istemeden yazılmasın.
  if (first) return;
  const targets = activeTargets();
  if (targets.length > 0) void applyAppTheme(mode, targets);
}

async function applyAppTheme(mode: AppMode, targets: string[]): Promise<void> {
  if (targets.length === 0) return;
  try {
    const results = await invoke<AppApplyResult[]>("appearance_apply", { mode, targets });
    paintApplyResults(results, mode);
    void loadAppThemes();
  } catch (e) {
    const msg = errText(e);
    toast.err("Uygulama teması uygulanamadı", { detail: msg });
    if (msg.toLocaleLowerCase("tr").includes("pro")) el("app-pro-lock").hidden = false;
  }
}

/** "Geri al": adaptör yedeklerinden dosyaları eski hâline döndürür (Pro). */
async function restoreAppThemes(): Promise<void> {
  try {
    await invoke<AppApplyResult[]>("appearance_restore");
  } catch (e) {
    const msg = errText(e);
    toast.err("Geri alınamadı", { detail: msg });
    if (msg.toLocaleLowerCase("tr").includes("pro")) el("app-pro-lock").hidden = false;
    return;
  }
  // Geri al = "yönetmeyi bırak". Hedefleri açık bıraksaydık döngü bir sonraki
  // mod değişiminde dosyaları yeniden yazardı ve kullanıcı "geri aldım ama geri
  // geldi" derdi. Bu yüzden anahtarlar da kapanır.
  setSetting("appThemeTargets", "");
  setSetting("appThemeSystem", "0");
  lastAppMode = appliedThemeMode();
  toast.ok("Geri alındı", { detail: "Uygulama temaları kapatıldı; dosyalar eski hâlinde." });
  await loadAppThemes();
}

function paintApplyResults(results: AppApplyResult[], mode: AppMode): void {
  for (const r of results) {
    const item = appItems.find((a) => a.id === r.id);
    if (!item) continue;
    if (r.ok) {
      item.current = mode;
      item.error = null;
    } else {
      item.error = r.error ?? "yazılamadı";
    }
    paintAppRow(item, mode, activeTargets());
  }
}

function toggleAppTarget(id: string, on: boolean): void {
  const list = appTargets();
  const next = on ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id);
  setAppTargets(next);
  const mode = appliedThemeMode();
  if (!mode) {
    toast.info("Şu anki mod bilinmiyor — tema uygulanamadı");
    return;
  }
  lastAppMode = mode;
  const targets = activeTargets();
  if (targets.length > 0) void applyAppTheme(mode, targets);
}

/** Ayarlar → Görünüm kartı: listede yalnız durum/anahtar tazelenir. */
function renderAppThemes(): void {
  const mode = appliedThemeMode();
  const base =
    "Chrome, Firefox, Discord, Slack ve JetBrains sistemi takip eder — Windows teması açıkken kendiliğinden uyarlar.";
  el("app-theme-note").textContent = mode
    ? base
    : `${base} Şu anki mod bilinmiyor; anahtarlar kapalı.`;
  el("app-pro-lock").hidden = S.licensePro;

  const sig = appItems.map((a) => `${a.id}:${a.group}`).join("|") + "#" + String(appListError ?? "") + (S.licensePro ? "#pro" : "#free");
  if (sig !== appRowsSig) {
    appRowsSig = sig;
    rebuildAppRows();
  }

  const targets = appTargets();
  appSystemSwitch?.set(systemThemeOn());
  const sysBtn = document.getElementById("app-theme-system");
  if (sysBtn instanceof HTMLButtonElement) sysBtn.disabled = mode === null;
  for (const a of appItems) paintAppRow(a, mode, targets);

  // Yedek yalnız bir adaptör dosyaya yazdıysa oluşur; dosyası olan uygulama
  // varsa "Geri al" anlamlıdır (kesin bilgi backend'de; burada kapı muhafazakâr).
  // Pro kapısı YOK: geri alma kullanıcının kendi dosyasını kurtarmasıdır.
  btnEl("app-restore").disabled = !appItems.some((a) => a.installed && a.path !== null);
}

/** `appearance_apps()` — hata karta yazılır, kart çökmez. */
export async function loadAppThemes(): Promise<void> {
  try {
    const list = await invoke<AppInfo[]>("appearance_apps");
    appItems = Array.isArray(list) ? list : [];
    appListError = null;
  } catch (e) {
    appItems = [];
    appListError = errText(e);
  }
  appRowsSig = "";
  renderAppThemes();
}

// ---------- kontrast denetimi ----------

function badgeClass(verdict: string): string {
  return verdict === "FAIL" ? "bad" : verdict === "AAA" || verdict === "AA" ? "ok" : "warn";
}

/** duzeltme v2.2 (B): WCAG rozetleri insan dilinde — AAA/FAIL görünmez. */
const VERDICT_LABEL: Record<string, string> = {
  AAA: "çok iyi",
  AA: "iyi",
  "AA-large": "sınır",
  FAIL: "okunaksız",
  UNKNOWN: "bilinmiyor",
};

let auditSignature = "";

/** Hero'da gösterilen son parlaklık; animasyon yönü ve nabız kararı için. */
let prevBrightShown: number | null = null;

/**
 * İlk tur tamamlandı mı?
 *
 * `S.lastAppliedBright` açılışta 0'dır (henüz okunmadı), sonra gerçek değer
 * gelir. Bu 0→28 geçişi "parlaklık değişti" gibi görünüp açılışta nabız
 * attırıyor ve rakamı boşuna kaydırıyordu. Animasyon yalnız ilk karar
 * geldikten sonra anlamlı.
 */
let heroSettled = false;

export function renderAudit(): void {
  // stabilite: veri değişmedikçe listeyi yeniden kurma — odak/kaydırma kaybı.
  const next = JSON.stringify(S.audits);
  if (next === auditSignature) return;
  auditSignature = next;
  const host = el("audit-list");
  host.replaceChildren();
  if (S.audits.length === 0) {
    const empty = document.createElement("div");
    empty.className = "hint";
    empty.textContent = "Ölçülecek tema dosyası yok (~/.config/opencode/themes).";
    host.append(empty);
    return;
  }
  for (const r of S.audits) {
    const row = document.createElement("div");
    row.className = "audit-row";
    const name = document.createElement("span");
    name.className = "audit-name";
    name.textContent = r.name;
    const modeEl = document.createElement("span");
    modeEl.className = "audit-mode";
    modeEl.textContent = r.mode;
    const ratio = document.createElement("span");
    ratio.className = "audit-ratio";
    ratio.textContent = `${r.text_on_bg}:1`;
    ratio.title = `metin/zemin ${r.text_on_bg}:1 • ikincil metin ${r.muted_on_bg}:1 • renk kodu ${r.syntax_min}:1`;
    const verdict = document.createElement("span");
    verdict.className = "badge " + badgeClass(r.verdict);
    verdict.textContent = VERDICT_LABEL[r.verdict] ?? r.verdict;
    const colors = document.createElement("span");
    colors.className = "audit-muted";
    colors.textContent = `renk ${r.syntax_min ?? 0}`;
    row.append(name, modeEl, ratio, verdict, colors);
    host.append(row);
  }
}

// ---------- sistem tanılaması (v2.10) ----------

const DIAG_ICON: Record<string, string> = { ok: "✓", warn: "!", bad: "×" };

/**
 * "Kontrol" kartı. Rapor yoksa tek satır yönlendirme; varsa her kontrol
 * kendi durum noktasıyla. `diagSignature` ile gereksiz DOM kurulumu yok.
 */
export function renderDiagnostics(): void {
  const host = el("diag-list");
  const copy = btnEl("diag-copy");
  const stamp = el("diag-stamp");
  const rep = S.diag;

  if (!rep) {
    // v2.10.1: hata sonrası imza sıfırlanmalı — aksi halde AYNI rapor yeniden
    // koşunca "değişmedi" sanılıp satırlar boş kalıyordu (damga dolu, liste boş).
    diagSignature = "";
    if (host.childElementCount === 1 && host.firstElementChild?.classList.contains("diag-empty")) {
      return;
    }
    host.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "diag-empty hint";
    empty.textContent = "Henüz kontrol yapılmadı. \"Sistemi kontrol et\" ile başla.";
    host.append(empty);
    copy.disabled = true;
    stamp.textContent = "";
    return;
  }

  const sig = JSON.stringify(rep.checks) + rep.version + rep.os;
  const rowsMatch = host.childElementCount === (rep.checks?.length ?? 0);
  if (sig === diagSignature && rowsMatch) {
    // Rapor aynı; yine de zaman damgası tazelenmeli (kontrol yeniden koştu).
    stamp.textContent = diagStampText(rep);
    copy.disabled = false;
    return;
  }
  diagSignature = sig;

  host.replaceChildren();
  for (const c of rep.checks ?? []) {
    const row = document.createElement("div");
    row.className = "diag-row";
    row.dataset.status = c.status;
    row.dataset.check = c.id;

    const dot = document.createElement("span");
    dot.className = "diag-dot";
    dot.setAttribute("aria-hidden", "true");
    dot.textContent = DIAG_ICON[c.status] ?? "?";

    const label = document.createElement("span");
    label.className = "diag-label";
    label.textContent = c.label;

    const detail = document.createElement("span");
    detail.className = "diag-detail";
    detail.textContent = c.detail;
    if (c.hint) detail.title = c.hint;

    const action = document.createElement("span");
    action.className = "diag-action";
    action.textContent = c.hint;

    row.append(dot, label, detail);
    // İpucu yalnız sorunlu satırda görünür; ok satırlar sade kalsın.
    if (c.hint && c.status !== "ok") row.append(action);
    host.append(row);
  }
  copy.disabled = false;
  stamp.textContent = diagStampText(rep);
}

function diagStampText(rep: DiagReport): string {
  const bad = rep.checks.filter((c) => c.status === "bad").length;
  const warn = rep.checks.filter((c) => c.status === "warn").length;
  const when = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  const verdict = bad > 0 ? `${bad} sorun` : warn > 0 ? `${warn} uyarı` : "sağlam";
  return `${rep.version} · ${rep.checks.length} kontrol · ${verdict} · ${when}`;
}

let diagSignature = "";

/** Panoya yaz: `navigator.clipboard` yoksa gizli textarea + execCommand. */
async function copyDiagReport(): Promise<void> {
  const text = diagReportText();
  if (!text) return;
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    /* izin yok / güvenli bağlam değil → yedek yol */
  }
  if (!copied) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    ta.remove();
  }
  if (copied) toast.ok("Rapor kopyalandı", { detail: "Destek için yapıştırabilirsin." });
  else toast.err("Kopyalanamadı", { detail: "Raporu elle seçip kopyala." });
}

// ---------- monitör satırları ----------

interface MonitorEls {
  row: HTMLButtonElement;
  val: HTMLElement;
  err: HTMLElement;
  ct: HTMLElement;
}

const monEls = new Map<string, MonitorEls>();
let monSig = "";

/**
 * Kullanıcıya gösterilecek monitör adı.
 * Backend `friendly_name` bulamazsa `\\.\DISPLAYn` gibi ham cihaz yolunu
 * döndürüyor; bu kullanıcıya gösterilmez (v2.4).
 */
function displayNameFor(info: { id: string; name: string; is_internal: boolean }): string {
  const raw = (info.name ?? "").trim();
  const isDevicePath = /^\\\\\.\\DISPLAY\d+$/i.test(raw) || raw.startsWith("\\\\");
  if (raw && !isDevicePath) return raw;
  const m = info.id.match(/DISPLAY(\d+)/i);
  const n = m ? m[1] : "1";
  return info.is_internal ? `Dahili ekran ${n}` : `Ekran ${n}`;
}

/** Monitör satırındaki sıcaklık rozeti: monitörün kendi ayarı / programla / HDR. */
function paintCtBadge(ct: HTMLElement, m: (typeof S.monitors)[number]): void {
  if (m.hdr) {
    ct.textContent = "HDR açık";
    ct.className = "ct-badge hdr";
    ct.title = "HDR açıkken ekran sarılaştırılamıyor";
    return;
  }
  if (m.ctSupported === true) {
    ct.textContent = "monitörün kendi ayarı";
    ct.className = "ct-badge";
    ct.title = "Renk sıcaklığı bu ekranda monitörün kendi ayarıyla değişir";
  } else {
    ct.textContent = "programla yapılıyor";
    ct.className = "ct-badge";
    ct.title = "Renk sıcaklığı programla ayarlanır";
  }
}

function rebuildMonitorRows(): void {
  const host = el("monitor-list");
  host.replaceChildren();
  monEls.clear();
  if (S.monitors.length === 0) {
    const empty = document.createElement("div");
    empty.className = "hint";
    empty.textContent = "Bağlı monitör bulunamadı.";
    host.append(empty);
    return;
  }
  for (const m of S.monitors) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "monitor-row";
    row.title = m.info.id;
    const name = document.createElement("span");
    name.className = "mon-name";
    // v2.4: backend ad bulamazsa ham cihaz yolunu (\\.\DISPLAY1) döndürüyor;
    // kullanıcıya asla gösterilmez. "Ekran 1" gibi okunur bir ad üret.
    name.textContent = displayNameFor(m.info);
    name.title = m.info.id;
    const kind = document.createElement("span");
    kind.className = "badge muted";
    // duzeltme v2.3: is_internal ile api iki ayrı rozet olarak aynı bilgiyi
    // yazıyordu ("dahili" + "dahili panel"). Harici/dahili ayrımı tek rozette;
    // api (wmi/ddc) kullanıcı için iç detay, gösterilmez.
    kind.textContent = m.info.is_internal ? "dahili panel" : "harici";
    const ct = document.createElement("span");
    ct.className = "ct-badge";
    const val = document.createElement("span");
    val.className = "mon-val";
    val.textContent = "%-";
    const err = document.createElement("span");
    err.className = "mon-err";
    // Hata metni kendi satırına geçer (aşağıdaki CSS): 1.1fr'lik sütunda
    // "DDC/CI bu monitorda çalışmıyor (OSD'den …" diye kırpılıyordu ve
    // kullanıcı ne olduğunu okuyamıyordu.
    row.append(name, kind, ct, val, err);
    row.addEventListener("click", () => void selectMonitor(m.info.id));
    host.append(row);
    monEls.set(m.info.id, { row, val, err, ct });
  }
}

function renderMonitors(): void {
  const sig = S.monitors.map((m) => m.info.id).join("|");
  if (sig !== monSig) {
    monSig = sig;
    rebuildMonitorRows();
  }
  for (const m of S.monitors) {
    const els = monEls.get(m.info.id);
    if (!els) continue;
    els.row.classList.toggle("active", m.info.id === S.monitorSel);
    els.row.classList.toggle("bad", m.error !== null);
    // Hata varsa satır iki satıra açılır (CSS): mesaj kırpılmaz.
    els.row.classList.toggle("has-err", m.error !== null);
    // HDR açık monitör satırı soluk: otomasyon oraya sıcak ton yazamaz.
    els.row.classList.toggle("hdr", m.hdr);
    els.row.title = m.error ?? m.info.id;
    els.val.textContent = m.value !== null ? `%${m.value}` : "%-";
    els.err.textContent = m.error ?? "";
    paintCtBadge(els.ct, m);
  }
  const sel = S.monitors.find((m) => m.info.id === S.monitorSel) ?? null;
  const ctrl = el("monitor-ctrl");
  ctrl.hidden = sel === null;
  const proLock = sel !== null && !sel.info.is_internal && !S.licensePro;
  el("monitor-pro-lock").hidden = !proLock;
  const enabled = S.monitorCtrlEnabled && !proLock;
  const slider = inputEl("monitor-bright");
  slider.disabled = !enabled;
  btnEl("monitor-minus").disabled = !enabled;
  btnEl("monitor-plus").disabled = !enabled;
  // "soluk" görünüm: Pro kilidinde slider karartılır.
  ctrl.classList.toggle("locked", proLock);
  if (sel && sel.value !== null && document.activeElement !== slider) {
    slider.value = String(sel.value);
    el("monitor-bright-val").textContent = `%${sel.value}`;
  } else if (!sel) {
    el("monitor-bright-val").textContent = "%-";
  }
}

// ---------- profil kartları ----------

let pfCardsSig = "";

function renderProfileCards(): void {
  const host = el("profile-cards");
  host.replaceChildren();
  for (const p of S.profiles) {
    // duzeltme v2.2 (madde 7): kart tıklaması YALNIZ düzenlemeye seçer;
    // uygulamak için kart üzerinde ayrı "Uygula" düğmesi var — yanlışlıkla
    // uygulama bitti.
    const card = document.createElement("div");
    card.className = "profile-card" + (p.id === S.activeId ? " active" : "");
    card.setAttribute("role", "button");
    card.tabIndex = 0;
    card.addEventListener("click", () => selectForEdit(p.id));
    card.addEventListener("keydown", (e) => {
      const key = (e as KeyboardEvent).key;
      if (key === "Enter" || key === " ") {
        e.preventDefault();
        selectForEdit(p.id);
      }
    });
    const name = document.createElement("div");
    name.className = "pc-name";
    name.textContent = p.name;
    // v4.0: aktif profil rozeti — "hangi profil şu an geçerli" tek bakışta.
    // Rozet ismin DIŞINDA: `.pc-name` yalnız adı taşır (test/seçim metni temiz).
    const head = document.createElement("div");
    head.className = "pc-head";
    head.append(name);
    if (p.id === S.activeId) {
      const badge = document.createElement("span");
      badge.className = "badge ok pc-active-badge";
      badge.textContent = "Şu an geçerli";
      head.append(badge);
    }
    const meta = document.createElement("div");
    meta.className = "pc-meta";
    meta.textContent = `${MODE_LABEL[p.mode]} • ${SOURCE_LABEL[p.source]} • ${p.theme}`;
    const meta2 = document.createElement("div");
    meta2.className = "pc-meta pc-meta-2";
    const appCount = (p.apps ?? []).length;
    const appAutoLock = p.autoLock ? " • otomatik kilit" : "";
    const appsText = appCount ? ` • ${appCount} uygulama` : "";
    meta2.textContent = `düzeltme ${p.offset >= 0 ? "+" : ""}${p.offset}${appAutoLock}${appsText}`;
    const t = THEMES.find((x) => x.name === p.theme && x.mode === p.themeMode);
    if (t?.swatch) {
      const strip = document.createElement("span");
      strip.className = "pc-strip";
      strip.style.setProperty("--a", t.swatch.bg);
      strip.style.setProperty("--b", t.swatch.text);
      strip.style.setProperty("--c", t.swatch.accent);
      strip.title = `${p.theme} — ${p.themeMode}`;
      card.append(strip);
    }
    card.append(head, meta, meta2);
    const actions = document.createElement("div");
    actions.className = "pc-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "chip pc-edit";
    edit.textContent = "Düzenle";
    edit.title = `${p.name} profilini düzenle`;
    edit.addEventListener("click", (e) => {
      e.stopPropagation();
      selectForEdit(p.id);
    });
    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "chip pc-apply";
    apply.textContent = "Uygula";
    apply.title = `${p.name} profilini uygula`;
    apply.addEventListener("click", (e) => {
      e.stopPropagation();
      applyProfile(p);
    });
    actions.append(edit, apply);
    card.append(actions);
    host.append(card);
  }
}

function renderProfiles(): void {
  // İmza kartta GÖRÜNEN her alanı kapsamalı: mod/kaynak/tema/şerit/ofset/
  // bağlı uygulama sayısı. Yalnız id+ad olsaydı, kaydettikten sonra kart
  // "eski tema" gösterip ekranda bayat kalırdı ("diske yazdım ≠ ekranda göründü").
  const sig =
    S.profiles
      .map(
        (p) =>
          `${p.id}:${p.name}:${p.mode}:${p.source}:${p.theme}:${p.themeMode}:${p.offset}:${p.autoLock ? 1 : 0}:${(p.apps ?? []).length}`,
      )
      .join("|") + `@${S.activeId}`;
  if (sig !== pfCardsSig) {
    pfCardsSig = sig;
    renderProfileCards();
  }

  // v4.0: liste ↔ düzenleyici ayrı görünüm. Geniş pencerede ikisi yan yana
  // durur (liste solda kalır, düzenleme kaybolmaz); dar pencerede tek kolon.
  const split = S.editorOpen && window.matchMedia("(min-width: 1181px)").matches;
  el("page-profiles").classList.toggle("pf-split", split);
  el("pf-list-view").hidden = S.editorOpen && !split;
  el("profile-editor").hidden = !S.editorOpen;
  el("profile-cards").hidden = S.profiles.length === 0;
  el("profile-empty").hidden = S.profiles.length > 0;
  el("pf-count").textContent = `${S.profiles.length} profil`;
  if (S.editorOpen) {
    el("pf-editor-title").textContent = `Düzenleniyor: ${S.draft.name}`;
    // Düzenleyicide "Yeni/Geri getir" yok; kaydet çubuğu düzenleyiciyle gelir.
    el("pf-savebar").hidden = false;
  } else {
    el("pf-savebar").hidden = true;
  }
}

// ---------- profil editörü (yalnız açıkça çizilir) ----------

let pfAutolock: SwitchHandle | null = null;
let animSwitchRef: SwitchHandle | null = null;
let tagApps: TagHandle | null = null;

export function getAppsTag(): TagHandle | null {
  return tagApps;
}

export function paintEditor(): void {
  inputEl("pf-name").value = S.draft.name;
  el("pf-off-val").textContent = (S.draft.offset >= 0 ? "+" : "") + S.draft.offset;
  buildPfThemePicker();
  buildSeg(el("pf-mode"), MODE_OPTIONS, S.draft.mode, (v) => {
    updateDraft({ mode: v as Mode });
  });
  buildSeg(el("pf-source"), SOURCE_OPTIONS, S.draft.source, (v) => {
    updateDraft({ source: v as Source });
  });
  if (pfAutolock) pfAutolock.set(S.draft.autoLock);
  tagApps = buildTagEditor(el("pf-apps-editor"), S.draft.apps ?? [], (items) => {
    const prev = S.draft.apps ?? [];
    const removed = prev.filter((a) => !items.includes(a));
    updateDraft({ apps: items });
    el("pf-apps-count").textContent = `${items.length} uygulama`;
    // duzeltme v2.2 (D): uygulama bağlama/kaldırma toast ile görünür.
    // "×" tek tıkla siliyor; kazara silmeyi geri almak için eylem sunulur.
    if (removed.length > 0) {
      toast.action(
        removed.length === 1
          ? `"${removed[0]}" bağlantısı kaldırıldı`
          : `${removed.length} uygulama bağlantısı kaldırıldı`,
        {
          action: {
            label: "Geri al",
            onAct: () => {
              const restored = [...(S.draft.apps ?? []), ...removed.filter((a) => !(S.draft.apps ?? []).includes(a))];
              updateDraft({ apps: restored });
              el("pf-apps-count").textContent = `${restored.length} uygulama`;
            },
          },
        },
      );
    } else if (items.length > prev.length) {
      toast.ok("Uygulama profili bağlandı");
    }
  });
  el("pf-apps-count").textContent = `${(S.draft.apps ?? []).length} uygulama`;
  btnEl("pf-delete").disabled = S.profiles.length <= 1;
  applyProGates();
}

/** Profil editörü tema çipleri: seçili tema vurgulanır, tıklamak draft'a yazar. */
function buildPfThemePicker(): void {
  const host = el("pf-theme-picker");
  host.replaceChildren();
  for (const t of THEMES) {
    const active = t.name === S.draft.theme && t.mode === S.draft.themeMode;
    host.append(
      makeThemeChip(t, active, () => {
        updateDraft({ theme: t.name, themeMode: t.mode });
        buildPfThemePicker();
      }),
    );
  }
}

/** duzeltme v2.2 (madde 5): sınır dolunca küçük yan metin düğmenin yanında. */
let pfAddHintEl: HTMLElement | null = null;

function pfAddHint(): HTMLElement {
  if (!pfAddHintEl || !pfAddHintEl.isConnected) {
    pfAddHintEl = document.createElement("span");
    pfAddHintEl.className = "hint";
    pfAddHintEl.textContent = "Ücretsiz sürümde 3 profil — Pro ile 6";
    el("pf-add").after(pfAddHintEl);
  }
  return pfAddHintEl;
}

/**
 * Pro kapıları: ücretsizde en fazla `FREE_MAX_PROFILES` profil ve uygulama
 * bağlama kapalı. Mevcut kayıtlara dokunulmaz; yalnız yeni ekleme engellenir.
 */
export function applyProGates(): void {
  const limit = S.licensePro ? MAX_PROFILES : FREE_MAX_PROFILES;
  const add = btnEl("pf-add");
  const full = S.profiles.length >= limit;
  add.disabled = full;
  add.title = full ? "Ücretsiz sürümde 3 profil — Pro ile 6" : "";
  pfAddHint().hidden = !(full && !S.licensePro);
  const input = el("pf-apps-editor").querySelector<HTMLInputElement>(".tag-input");
  if (input) {
    input.disabled = !S.licensePro;
    input.placeholder = S.licensePro ? "ornek.exe + Enter" : "Pro gerekli";
  }
  el("pf-apps-pro").hidden = S.licensePro;
  btnEl("pf-bind-current").disabled = !S.licensePro;
}

// ---------- Hero + kartlar ----------

function whyText(): string {
  if (S.locked) return "kilitli — ayar yapılmıyor";
  if (pausedNow()) return `duraklatıldı — ${pauseRemainingText()} kaldı`;
  if (S.freezeReason) {
    return S.freezeReason.startsWith("uygulama: ")
      ? `${S.freezeReason.slice("uygulama: ".length)} önde — ayar yapılmıyor`
      : `${S.freezeReason} — ayar yapılmıyor`;
  }
  if (S.boundName && S.boundExe) return `${S.boundExe} önde — ${S.boundName} devraldı`;
  if (S.hdrOn && S.warmMode === "off") return "HDR açıkken ekran sarılaştırılamıyor";
  return "otomatik çalışıyor";
}

function effMode(): Mode {
  const bound = S.boundExe ? S.profiles.find((p) => (p.apps ?? []).includes(S.boundExe as string)) : null;
  return bound ? bound.mode : S.mode;
}

/**
 * Yoğunluk + ana kart modu (v4.0).
 *
 * Karar `density.ts`'te (saf, testli); burada iki iş var:
 * 1) özel CSS değişkenlerini `documentElement`'e yaz (--sp-*, --panel-gap)
 * 2) `data-hero="calm"` ile eğri/okuma satırını gizle (CSS halleder)
 *
 * Değişkenler `:root`'a inline yazılır; tek kimlik katmanı bunları tüketir.
 */
export function applyDensity(d: string): void {
  const vars = densityVars(d as Density);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.density = d === "compact" ? "compact" : "comfortable";
}

export function applyHeroMode(m: string): void {
  const mode = m === "calm" ? "calm" : "full";
  document.documentElement.dataset.hero = mode;
}

/** Segment çiftini (yoğunluk / ana kart) tek yerden bağla. */
function bindSegPair(
  rootId: string,
  attr: string,
  current: string,
  onPick: (v: string) => void,
): void {
  const root = document.getElementById(rootId);
  if (!root) return;
  root.querySelectorAll<HTMLButtonElement>(`.seg-item[data-${attr}]`).forEach((b) => {
    const v = b.dataset[attr] ?? "";
    b.setAttribute("aria-pressed", v === current ? "true" : "false");
    b.classList.toggle("active", v === current);
    b.addEventListener("click", () => {
      const next = b.dataset[attr] ?? "";
      onPick(next);
      root.querySelectorAll<HTMLButtonElement>(`.seg-item[data-${attr}]`).forEach((n) => {
        const on = n.dataset[attr] === next;
        n.setAttribute("aria-pressed", on ? "true" : "false");
        n.classList.toggle("active", on);
      });
    });
  });
}

function renderDensity(): void {
  bindSegPair("density-seg", "density", getSetting("density", "comfortable"), (v) => {
    setSetting("density", v);
    applyDensity(v);
    log(`yoğunluk: ${v === "compact" ? "sıkı" : "rahat"}`);
  });
  bindSegPair("hero-seg", "hero", getSetting("heroMode", "full"), (v) => {
    setSetting("heroMode", v);
    applyHeroMode(v);
    log(`ana kart: ${v === "calm" ? "sade" : "tam"}`);
  });
}


// ---------- kadran (optik enstrüman) ----------

const DIAL_CX = 170;
const DIAL_CY = 170;
const DIAL_R = 160;
const DIAL_START = -225; // derece
const DIAL_SWEEP = 270;
const DIAL_ARC_R = 128;
const DIAL_NS = "http://www.w3.org/2000/svg";

function dialPoint(deg: number, r: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [DIAL_CX + Math.cos(a) * r, DIAL_CY + Math.sin(a) * r];
}

function dialArcPath(frac: number, r: number): string {
  const a1 = DIAL_START + DIAL_SWEEP * Math.min(1, Math.max(0, frac));
  const [x0, y0] = dialPoint(DIAL_START, r);
  const [x1, y1] = dialPoint(a1, r);
  const large = DIAL_SWEEP * frac > 180 ? 1 : 0;
  return `M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

/**
 * Kadranın sabit iskeleti: 3 eşmerkezli halka + 21 tik (her 5'te bir uzun).
 * Bir kez çizilir; değer değişince yalnız yay ve işaretçiler oynar.
 */
function initDial(): void {
  const rings = document.getElementById("dial-rings");
  const ticks = document.getElementById("dial-ticks");
  if (!rings || !ticks) return;
  if (rings.childElementCount > 0) return;

  for (let i = 1; i <= 3; i++) {
    const c = document.createElementNS(DIAL_NS, "circle");
    c.setAttribute("cx", String(DIAL_CX));
    c.setAttribute("cy", String(DIAL_CY));
    c.setAttribute("r", String(74 + i * 22));
    c.setAttribute("fill", "none");
    c.setAttribute("stroke", "#fff");
    c.setAttribute("stroke-opacity", (0.09 - i * 0.015).toFixed(3));
    rings.appendChild(c);
  }

  const N = 21;
  for (let i = 0; i < N; i++) {
    const deg = DIAL_START + (DIAL_SWEEP * i) / (N - 1);
    const major = i % 5 === 0;
    const r1 = DIAL_R - 3;
    const r2 = DIAL_R - (major ? 13 : 7);
    const [x1, y1] = dialPoint(deg, r1);
    const [x2, y2] = dialPoint(deg, r2);
    const l = document.createElementNS(DIAL_NS, "line");
    l.setAttribute("x1", x1.toFixed(1));
    l.setAttribute("y1", y1.toFixed(1));
    l.setAttribute("x2", x2.toFixed(1));
    l.setAttribute("y2", y2.toFixed(1));
    l.setAttribute("stroke", "#fff");
    l.setAttribute("stroke-opacity", major ? "0.34" : "0.14");
    l.setAttribute("stroke-width", major ? "1.5" : "1");
    l.setAttribute("stroke-linecap", "round");
    ticks.appendChild(l);
  }
}

/**
 * Uygulanan parlaklık (nane yay) + hedef (içi boş elmas) + şu an işaretçisi.
 * Hedef bilinmiyorsa elmas gizlenir — uydurma değer yazılmaz.
 */
function paintDial(applied: number | null, target: number | null): void {
  const arc = document.getElementById("dial-arc");
  const arcTarget = document.getElementById("dial-arc-target");
  const dot = document.getElementById("dial-dot");
  const halo = document.getElementById("dial-halo");
  const dia = document.getElementById("dial-target") as SVGRectElement | null;
  if (!arc || !dot) return;

  if (applied !== null) {
    const nowFrac = Math.min(1, Math.max(0, applied / 100));
    arc.setAttribute("d", dialArcPath(nowFrac, DIAL_ARC_R));
    const [nx, ny] = dialPoint(DIAL_START + DIAL_SWEEP * nowFrac, DIAL_ARC_R);
    for (const n of [dot, halo]) {
      if (!n) continue;
      n.setAttribute("cx", nx.toFixed(1));
      n.setAttribute("cy", ny.toFixed(1));
    }
  }

  if (target !== null && Number.isFinite(target)) {
    const tf = Math.min(1, Math.max(0, target / 100));
    if (arcTarget) arcTarget.setAttribute("d", dialArcPath(tf, DIAL_ARC_R));
    if (dia) {
      const [tx, ty] = dialPoint(DIAL_START + DIAL_SWEEP * tf, DIAL_ARC_R);
      dia.setAttribute("x", (tx - 4.5).toFixed(1));
      dia.setAttribute("y", (ty - 4.5).toFixed(1));
      dia.setAttribute("transform", `rotate(45 ${tx.toFixed(1)} ${ty.toFixed(1)})`);
      dia.style.display = "";
    }
  } else {
    if (arcTarget) arcTarget.setAttribute("d", "");
    if (dia) dia.style.display = "none";
  }
}

function renderHero(): void {
  const bright = S.brightKnown ? S.lastAppliedBright : null;
  const target = S.targetPct;
  const brightText = bright === null ? "—" : `%${bright}`;
  el("hero-status").dataset.brightKnown = String(bright !== null);

  // Rakam kayması: yalnız değer GERÇEKTEN değiştiyse eski değerden yeniye
  // kayar. İlk render'da animasyon yok (prevBrightShown null).
  const numbered = el("st-bright");
  if (numbered.textContent !== brightText) {
    // İlk okuma/karar ve bilinmeyen değerden geçiş animasyon başlatmaz.
    const animate = heroSettled;
    const dir = deltaDirection(prevBrightShown, bright);
    const pulse = shouldPulse(prevBrightShown, bright);
    numbered.textContent = brightText;
    if (animate && animationsOn() && dir !== "flat") {
      numbered.classList.remove("num-up", "num-down");
      // Aynı sınıf art arda eklenirse tarayıcı animasyonu yeniden başlatmaz;
      // reflow ile sıfırla.
      void numbered.offsetWidth;
      numbered.classList.add(dir === "up" ? "num-up" : "num-down");
    }
    if (animate && pulse && animationsOn()) pulseHero();
    prevBrightShown = bright;
  }
  if (bright !== null && target !== null) heroSettled = true;
  numbered.title = bright === null
    ? "Uygulanan parlaklık bilinmiyor."
    : `Şu an ${brightText} · ulaşılmak istenen ${target !== null ? `%${target}` : "—"}`;

  paintDial(bright, target);
  el("hero-sub").textContent = heroSubText(target);
  el("mode-pill").textContent = MODE_LABEL[effMode()];
  el("why-line").textContent = whyText();
  setDot("dot-bright", S.freezeReason || S.locked || pausedNow() ? "warn" : "accent");
  renderExplain();
  renderHeroCurve();
}

interface CamFreshness {
  state: "none" | "fresh" | "stale" | "error";
  text: string;
  title: string;
}

/**
 * Kamera tazeliği — motorun GERÇEK kararından (`S.camFresh`, `S.lastCamError`).
 * Sabit 90 sn eşiği kullanılmaz: kamera kadansı 5/15 dk olabilir; taze ölçüme
 * "bayat" demek yanlış alarm olurdu.
 */
function camFreshness(now: number): CamFreshness {
  const at = S.lastCam?.at ?? null;
  if (at === null || !Number.isFinite(at) || at <= 0) {
    return {
      state: "none",
      text: "ölçüm yok",
      title: S.lastCamError
        ? `Henüz taze kamera ölçümü yok. Son hata: ${S.lastCamError}`
        : "Henüz kamera ölçümü yok; karar saat eğrisiyle veriliyor.",
    };
  }
  if (S.camFresh) {
    return {
      state: "fresh",
      text: freshnessText(at, now),
      title: "Son ışık ölçümü — etkin kamera kadansı içinde taze.",
    };
  }
  const ageText = freshnessText(at, now);
  if (S.lastCamError) {
    return {
      state: "error",
      text: `${ageText} · kamera okunamadı`,
      title: `Son başarılı ölçüm ${ageText}. Kamera hatası: ${S.lastCamError}`,
    };
  }
  // Taze kamera yok: elle seçilen kip ile zaman yedeğini ayır.
  const mode = effMode();
  const fallback =
    mode === "light"
      ? "zaman yedeği"
      : mode === "time" || mode === "fixed"
        ? "elle seçilen kip"
        : "kadans dışı";
  const fallbackTitle =
    mode === "light"
      ? "ışık kipinde taze kamera yok; karar zaman yedeğiyle veriliyor"
      : mode === "time" || mode === "fixed"
        ? "elle seçilen kip kamera beklemiyor; son ölçüm yalnız bilgi"
        : "kamera kadansı dışında; karar taze ışıkla verilmiyor";
  return {
    state: "stale",
    text: `${ageText} · ${fallback}`,
    title: `Son ölçüm ${ageText}. ${fallbackTitle}.`,
  };
}

/**
 * "Şu an ne oluyor" cümlesi + ölçüm tazeliği.
 *
 * Cümlenin kendisi `explain.ts` içinde (saf, testli); burada yalnız DOM'a
 * yazılıyor. Tazelik motorun `camFresh` kararından gelir; bayat örnek
 * cümleye ışık iddiası olarak girmez.
 */
function renderExplain(): void {
  const line = document.getElementById("explain-line");
  if (!line) return;

  const now = new Date();
  const pausedInMin =
    S.pauseUntil !== null ? Math.ceil((S.pauseUntil - Date.now()) / 60_000) : null;
  const cam = S.camFresh ? S.lastCam : null;

  line.textContent = S.brightKnown
    ? explainNow({
        locked: S.locked,
        paused: pausedNow(),
        pausedInMin,
        freezeReason: S.freezeReason,
        bound: S.boundName,
        hdrOn: S.hdrOn,
        warmMode: S.warmMode,
        level: cam ? cam.level : null,
        tone: cam ? cam.tone : null,
        hour: now.getHours(),
        minute: now.getMinutes(),
        target: S.targetPct,
        applied: S.lastAppliedBright,
      })
    : "Uygulanan parlaklık bilinmiyor.";

  const fresh = document.getElementById("fresh-line");
  const dot = document.getElementById("dot-fresh");
  const state = camFreshness(Date.now());
  if (fresh) {
    fresh.textContent = state.text;
    fresh.classList.toggle("stale", state.state === "stale" || state.state === "error");
    fresh.title = state.title;
  }
  if (dot) {
    dot.classList.toggle("fresh", state.state === "fresh");
    dot.classList.toggle("stale", state.state === "stale" || state.state === "error");
  }
}

/**
 * Günlük özet + saatlik kıvılcım ("Otomatik ayar" kartının alt yarısı).
 *
 * Neden: kart içeriğinden çok büyüktü (282px kutu / 111px içerik) ve boş
 * görünüyordu. `stats_summary` zaten var ama YALNIZ `loadHistory`'de
 * okunuyordu — Geçmiş sekmesi açılmadıkça hiç gelmiyordu. Bu yüzden burada
 * da (en fazla 60 sn'de bir) tazeleme yapılıyor.
 *
 * Uydurma yok: tur yoksa "bugün henüz tur yok".
 */
let summaryLoadedAt = 0;
const SUMMARY_REFRESH_MS = 60_000;

/**
 * "Ne yaptım" satırını yazar (v4.0).
 *
 * Uygulama ekranı değiştirdiğinde kullanıcıya tek satırla söyler. Satır
 * 8 saniye canlı kalır, sonra soluklaşır; yeni olay gelince yeniden parlar.
 * Sistem bildirimi ayrı (orchestr kararı) — burada yalnız ekran.
 */
let activityTimer: number | null = null;

export function renderActivity(e: VoiceEvent): void {
  const node = document.getElementById("hero-activity");
  if (!node) return;
  const line = activityLine(e);
  if (!line) return;

  node.textContent = line;
  node.classList.remove("fade");
  node.classList.add("on");

  if (activityTimer !== null) window.clearTimeout(activityTimer);
  activityTimer = window.setTimeout(() => {
    node.classList.add("fade");
    activityTimer = null;
  }, 8000);
}

function renderDaySummary(): void {
  const line = document.getElementById("day-line");
  if (line) line.textContent = todayLine(S.stats);

  paintSpark(S.stats);

  // Veri hiç gelmediyse ya da eskidiyse tazele (tek istek, arka planda).
  const now = Date.now();
  if (now - summaryLoadedAt < SUMMARY_REFRESH_MS) return;
  summaryLoadedAt = now;
  invoke<StatsSummary>("stats_summary")
    .then((st) => {
      S.stats = st;
      const l = document.getElementById("day-line");
      if (l) l.textContent = todayLine(S.stats);
      paintSpark(st);
    })
    .catch(() => {
      /* pil/istatistik okunamadı: "bugün henüz tur yok" kalır — uydurma yok */
    });
}

/**
 * Saatlik ortalamaları çubuk dizisi olarak çizer.
 *
 * Neden çizgi değil: değerler 30-50 bandında kalınca 0-100 ölçeğinde çizgi
 * neredeyse düz çıkıyor ve "bozuk" görünüyordu. Çubuk aynı veriyi taban 0 ve
 * sabit ölçekle, yanıltmadan gösterir.
 */
function paintSpark(stats: StatsSummary | null): void {
  const g = document.getElementById("spark-bars");
  const svg = document.getElementById("spark");
  if (!g || !svg) return;

  const buckets = stats?.buckets ?? [];
  g.replaceChildren();

  if (!Array.isArray(buckets) || buckets.length < 2) {
    svg.style.display = "none";
    return;
  }
  svg.style.display = "";

  // Eski → yeni sırala; çubuk yüksekliği doğrudan parlaklık yüzdesi.
  const sorted = [...buckets].sort((a, b) => b.hoursAgo - a.hoursAgo);
  const geo = barGeometry(
    sorted.length,
    160,
    36,
    2,
    sorted.map((b) => b.appliedAvg),
  );

  for (const r of geo) {
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", String(r.x));
    rect.setAttribute("y", String(r.y));
    rect.setAttribute("width", String(r.w));
    rect.setAttribute("height", String(r.h));
    rect.setAttribute("rx", "1");
    g.append(rect);
  }
}

/** Hero nabzı: parlaklık gerçekten değiştiğinde tek kez. */
function pulseHero(): void {
  const hero = document.getElementById("hero-status");
  if (!hero) return;
  hero.classList.remove("pulse");
  void hero.offsetWidth;
  hero.classList.add("pulse");
  window.setTimeout(() => hero.classList.remove("pulse"), 800);
}

/** Hareket ayarı kapalıysa ve reduced-motion varsa hiçbir animasyon yok. */
function animationsOn(): boolean {
  return S.animations && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Kadranın alt etiketi: hedef parlaklık ve etkin kısıtlar. */
function heroSubText(target: number | null): string {
  const parts: string[] = [`Hedef ${target === null ? "—" : `%${target}`}`];
  if (S.lowPower) parts.push("pil modu");
  if (S.readingMode) parts.push("okuma profili");
  return parts.join(" · ");
}

/**
 * Hero eğrisi: gün boyunca ekran sarılığı (tek eğri).
 * Çapa noktaları `src-tauri/src/decide.rs::warmth_auto` ANCHORS ile BİREBİR
 * aynıdır — uydurma eğri çizmiyoruz, backend'in gerçek karar eğrisini
 * gösteriyoruz. Ölçek 0–100'dür (v3.0.2'ye kadar eski 0–45 ölçeği kalmıştı;
 * eğri gerçekte olduğundan çok daha düz görünüyordu ve `data-warm` yanlıştı).
 */
const WARM_ANCHORS: Array<[number, number]> = [
  [0, 88], [300, 88], [360, 56], [420, 22], [480, 0], [900, 0],
  [1020, 22], [1140, 56], [1260, 78], [1380, 88], [1440, 88],
];

function warmAt(minute: number): number {
  const t = Math.max(0, Math.min(1440, minute));
  for (let i = 0; i < WARM_ANCHORS.length - 1; i++) {
    const [t0, v0] = WARM_ANCHORS[i];
    const [t1, v1] = WARM_ANCHORS[i + 1];
    if (t >= t0 && t <= t1) {
      const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
      return v0 + (v1 - v0) * k;
    }
  }
  return WARM_ANCHORS[0][1];
}

function renderHeroCurve(): void {
  const svg = document.getElementById("hero-curve");
  if (!svg) return;
  const now = new Date();
  const minute = now.getHours() * 60 + now.getMinutes();
  const xOf = (m: number): number => (m / 1440) * 264;
  // Gerçek SVG geometrisi (index.html · #hero-curve): viewBox 264×84, eksen
  // y=82, üst sınır y=6. Değer 0–100 → y 82–8.
  const yOf = (v: number): number => 82 - (v / 100) * 74;

  // Eğri: her 10 dakikada bir örnekle (147 nokta, düzgün).
  const pts: string[] = [];
  for (let m = 0; m <= 1440; m += 10) {
    pts.push(`${xOf(m).toFixed(1)},${yOf(warmAt(m)).toFixed(1)}`);
  }
  document.getElementById("hc-warm-path")?.setAttribute("d", `M${pts.join(" L")}`);

  // "Şu an" çizgisi + nokta gerçek konumda.
  const x = xOf(minute).toFixed(1);
  const warm = S.warmMode === "off" ? 0 : warmAt(minute);
  const nowLine = document.getElementById("hc-now-line");
  if (nowLine) {
    nowLine.setAttribute("x1", x);
    nowLine.setAttribute("x2", x);
  }
  const dot = document.getElementById("hc-warm");
  if (dot) {
    dot.setAttribute("cx", x);
    dot.setAttribute("cy", yOf(warm).toFixed(1));
  }
  svg.dataset.now = String(minute);
  svg.dataset.warm = String(Math.round(warm));
}

function renderCards(): void {
  // Ölçüm gelmeden "-" göstermek kartı bozuk gibi gösteriyordu (v2.4.1).
  el("st-light").textContent = S.light.text === "-" ? "Henüz ölçülmedi" : S.light.text;
  el("st-light").title = S.light.title;
  el("sub-light").textContent = S.light.sub === "-" ? "kamera ilk turda okur" : S.light.sub;
  setDot("dot-light", S.light.dot);
  // Kamera ifşası (v3.2, C1): uygulama ortam ışığını webcam'den okuyor —
  // kullanıcı bunu bilmeli. Metin KISA tutulur: "Durum" karosu 1040×740'ta
  // 251px geniş; iki satıra taşınca kartın alt satırı kırpılıyordu. Uzun
  // cümle `title`da durur (fare ile tam okunur).
  const camEvery = S.lowPower ? "15 dk'da bir" : "5 dk'da bir";
  el("cam-note").textContent = `ışık: kamera, ${camEvery} tek kare · diske yazılmaz`;
  el("cam-note").title = `Işık ölçümü kameradan yapılır: ${
    S.lowPower ? "15 dakikada" : "5 dakikada"
  } bir tek kare okunur, görüntü diske yazılmaz.`;

  const [themeName, themeMode] = splitKey(S.appliedKey);
  const noTheme = !themeName || themeName === "-";
  el("st-theme").textContent = noTheme ? "Henüz uygulanmadı" : themeName;
  el("st-theme").title = noTheme ? "İlk ölçümden sonra tema uygulanır" : `${themeName} (${themeMode ?? "-"})`;
  el("sub-theme").textContent = noTheme
    ? "ilk ölçümde seçilir"
    : `biçim: ${themeMode ?? "-"}` + (S.pendingKey ? " · onay bekliyor (2. ölçüm)" : "");
  setDot("dot-theme", S.risk ? "bad" : S.pendingKey ? "warn" : "accent");

  // v3.9.1: sıcak ton satırı. Durum kartı içeriğinden 216px büyüktü
  // (ölçüldü); bu satır gerçek durumu gösterir — uydurma yok.
  const warmVal = el("st-warm");
  const warmSub = el("sub-warm");
  if (S.hdrOn) {
    warmVal.textContent = "Uygulanamıyor";
    warmSub.textContent = "HDR açık";
    setDot("dot-warm", "warn");
  } else if (S.warmMode === "off") {
    warmVal.textContent = "Kapalı";
    warmSub.textContent = "ekran normal";
    setDot("dot-warm", "accent");
  } else if (S.lastWarmApplied === null) {
    warmVal.textContent = "Henüz uygulanmadı";
    warmSub.textContent = S.warmMode === "auto" ? "otomatik · ilk turda" : "sabit · ilk turda";
    setDot("dot-warm", "accent");
  } else {
    const pct = Math.round(S.lastWarmApplied);
    warmVal.textContent = `%${pct}`;
    warmSub.textContent = `${warmthToKelvin(pct)} K · ${S.warmMode === "auto" ? "otomatik" : "sabit"}`;
    setDot("dot-warm", "ok");
  }

  const frozen = S.freezeReason;
  el("st-frozen").textContent = frozen
    ? "Dokunmuyor"
    : S.locked
      ? "Kilitli"
      : pausedNow()
        ? "Duraklatıldı"
        : "Otomatik çalışıyor";
  el("sub-frozen").textContent = frozen
    ? frozen.startsWith("uygulama: ")
      ? `${frozen.slice("uygulama: ".length)} önde`
      : frozen
    : S.locked
      ? "otomatik ayar kilitlendi"
      : pausedNow()
        ? `duraklatıldı • ${pauseRemainingText()} kaldı`
        : "ölçümlere göre akıyor";
  setDot("dot-frozen", frozen || S.locked || pausedNow() ? "warn" : "ok");
}

function splitKey(key: string | null): [string, string | null] {
  if (!key) return ["-", null];
  const [name, mode] = key.split("|");
  return [name, mode || null];
}

/**
 * Gece penceresi özeti (v3.2, C6): iki çıplak sayı kutusu yerine tek cümle.
 * Sarma (22 → 6) doğru hesaplanır; başlangıç = bitiş ise pencere kapalıdır.
 */
function sleepSummaryText(): string {
  const start = S.sleepStart;
  const end = S.sleepEnd;
  if (start === end) return "kapalı";
  const hours = end > start ? end - start : 24 - start + end;
  return `${pad2(start)}:00–${pad2(end)}:00 · ${hours} saat`;
}

function renderSleepSummary(): void {
  el("sleep-summary").textContent = sleepSummaryText();
}

function renderHeader(): void {
  const badge = el("mode-badge");
  const parts: string[] = [];
  if (S.locked) parts.push("Kilitli");
  else if (pausedNow()) parts.push("Duraklatıldı");
  if (parts.length === 0) parts.push("Otomatik çalışıyor");
  badge.textContent = parts.join(" • ");
  badge.className = "badge " + (S.locked || pausedNow() ? "warn" : "");
  const prof = S.profiles.find((p) => p.id === S.activeId) ?? null;
  el("profile-pill").textContent = S.boundName
    ? `${prof ? prof.name : "-"} → ${S.boundExe}`
    : prof
      ? prof.name
      : "Profil yok";
  el("profile-pill").title = S.boundName
    ? `${S.boundExe} bağlı uygulama yüzünden yönetiyor`
    : "aktif profil";
}

// ---------- 20-20-20 + hızlı çubuk ----------

function renderBreak(): void {
  el("break-band").hidden = !S.breakVisible;
  // duzeltme v2.2 (madde 4): mola bandının metni duruma göre güncellenir
  // (eskiden hiç yazılmıyordu, statik HTML kalıyordu).
  el("break-text").textContent =
    S.breakState === "alerting"
      ? "20 dakika doldu — 20 saniye uzaklara bak."
      : "Mola zamanı geldi.";
  const leftMin = Math.max(0, Math.ceil((S.breakDueAt - Date.now()) / 60000));
  const leftSec = Math.max(0, Math.ceil((S.breakDueAt - Date.now()) / 1000));
  el("break-countdown").textContent = !S.breakEnabled
    ? "mola hatırlatıcısı kapalı"
    : S.breakState === "alerting"
      ? "Mola zamanı"
      : `mola: ${leftMin} dk`;
  el("break-pill").textContent = !S.breakEnabled
    ? "kapalı"
    : S.breakState === "alerting"
      ? "mola"
      : `${leftMin} dk`;
  el("break-pill").className = "badge " + (S.breakState === "alerting" ? "warn" : S.breakEnabled ? "muted" : "info");
  el("break-next").textContent = !S.breakEnabled
    ? "sonraki mola: kapalı"
    : S.breakState === "alerting"
      ? "mola zamanı şimdi"
      : `sonraki mola: ${pad2(Math.floor(leftSec / 60))}:${pad2(leftSec % 60)}`;
}

function renderQuickbar(): void {
  // duzeltme v2.2 (madde 11): "1 saat" ve "Bugün" ayrı durumlardır; her düğme
  // yalnız kendi durumunu gösterir (aria-pressed + .active).
  const hourPaused = S.pauseKind === "hour" && pausedNow();
  const dayPaused = S.pauseKind === "day" && pausedNow();
  const autoOn = !pausedNow() && !S.locked;
  const onBtn = btnEl("auto-on");
  onBtn.classList.toggle("active", autoOn);
  onBtn.setAttribute("aria-pressed", autoOn ? "true" : "false");
  const hourBtn = btnEl("pause-btn");
  hourBtn.classList.toggle("active", hourPaused);
  hourBtn.setAttribute("aria-pressed", hourPaused ? "true" : "false");
  const dayBtn = btnEl("day-off-btn");
  dayBtn.classList.toggle("active", dayPaused);
  dayBtn.setAttribute("aria-pressed", dayPaused ? "true" : "false");
  const lockBtn = btnEl("lock-btn");
  lockBtn.classList.toggle("active", S.locked);
  lockBtn.setAttribute("aria-pressed", S.locked ? "true" : "false");
  btnEl("undo-btn").disabled = S.undoStack.length === 0;
  btnEl("read-btn").classList.toggle("active", S.readingMode);
  btnEl("read-btn").setAttribute("aria-pressed", S.readingMode ? "true" : "false");
  el("last-measure").textContent = S.lastMeasureAt
    ? hhmm(new Date(S.lastMeasureAt))
    : "-";
  renderDaySummary();
  el("clock").textContent = hhmm(new Date());
}

// ---------- sıcak ton bölümü ----------

const segSigs: Record<string, string> = { mode: "", source: "", warm: "" };

// v3.4: eğri TEK kaynaktan (`warmth_curve`) gelir — TS'te kopya yok. Bir kez
// çekilir: eğri saatin fonksiyonu, kullanıcı şiddeti yalnız tavanı ölçekler.
// Bu yüzden `warmPercent` değişince sadece tavan çizgisi yeniden çizilir.
let warmCurve: number[] | null = null;
let warmCurveFailed = false;
let warmCurveLoading = false;
let warmCurveDrawn = false;
let warmCapSig = -1;

function loadWarmCurve(): void {
  if (warmCurve !== null || warmCurveFailed || warmCurveLoading) return;
  warmCurveLoading = true;
  void invoke<number[]>("warmth_curve", { step: 15 })
    .then((list) => {
      if (Array.isArray(list) && list.length > 1) warmCurve = list;
      else warmCurveFailed = true;
    })
    .catch(() => {
      // Eğri süslemedir: hata kartı çökertmesin, yalnız SVG gizlenir.
      warmCurveFailed = true;
    })
    .finally(() => {
      warmCurveLoading = false;
      renderWarm();
    });
}

/** 0..100 değer → SVG y (üst 2, alt 26). */
function warmCurveY(v: number): number {
  const c = Math.max(0, Math.min(100, v));
  return 26 - (c / 100) * 24;
}

function paintWarmCap(): void {
  const cap = Math.round((88 * S.warmPercent) / 100);
  const y = warmCurveY(cap).toFixed(2);
  const line = el("wc-cap");
  line.setAttribute("y1", y);
  line.setAttribute("y2", y);
}

function syncWarmCurve(): void {
  const svg = el("warm-curve");
  if (warmCurve === null) {
    svg.hidden = warmCurveFailed;
    return;
  }
  svg.hidden = false;
  if (!warmCurveDrawn) {
    const last = warmCurve.length - 1;
    let d = "";
    warmCurve.forEach((v, i) => {
      const x = (i / last) * 96;
      d += `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${warmCurveY(v).toFixed(2)}`;
    });
    el("wc-path").setAttribute("d", d);
    warmCurveDrawn = true;
  }
  if (warmCapSig !== S.warmPercent) {
    warmCapSig = S.warmPercent;
    paintWarmCap();
  }
  // "Şu an" noktası her render'da tazelenir: değer turda değişebilir, saat de.
  const now = new Date();
  const frac = (now.getHours() * 60 + now.getMinutes()) / 1440;
  const dot = el("wc-now");
  // Nokta yarıçapı 2 birim; 0/96'ya tam oturursa SVG kenarından kırpılır
  // (audit-templates bunu "kırpılan circle#wc-now" diye yakaladı). 2..94
  // aralığına kelepçele: günün ilk/son dakikalarında da tam görünür.
  const cx = Math.max(2, Math.min(94, frac * 96));
  const cy = Math.max(4, Math.min(24, warmCurveY(S.lastWarmApplied ?? 0)));
  dot.setAttribute("cx", cx.toFixed(2));
  dot.setAttribute("cy", cy.toFixed(2));
  // HTML işaretçi: SVG yatayda esnerken daire elipse dönüşmesin diye nokta
  // yüzdeyle konumlanır; görünüm her genişlikte yuvarlak kalır.
  const marker = document.getElementById("wc-now-marker");
  if (marker) {
    marker.style.left = `${((cx / 96) * 100).toFixed(2)}%`;
    marker.style.top = `${((cy / 28) * 100).toFixed(2)}%`;
  }
}

/** Şu an ekranda ne var? Uydurma yok: uygulanmadıysa sıfır yazılmaz. */
function renderWarmNow(): void {
  const node = el("warm-now");
  if (S.hdrOn) {
    node.textContent = "HDR açık — uygulanamıyor";
    return;
  }
  if (S.warmMode === "off") {
    node.textContent = "kapalı — ekran normal";
    return;
  }
  if (S.lastWarmApplied === null) {
    node.textContent = "henüz uygulanmadı";
    return;
  }
  const pct = Math.round(S.lastWarmApplied);
  const mode = S.warmMode === "auto" ? "otomatik" : "sabit";
  node.textContent = `şu an %${pct} · ${warmthToKelvin(pct)} K · ${mode}`;
}

/** "%70"nin gerçek karşılığı: gece tepesi (88) bu oranla ölçeklenir. */
function renderWarmCeiling(): void {
  const cap = Math.round((88 * S.warmPercent) / 100);
  el("warm-ceiling").textContent =
    S.warmPercent === 100
      ? "tam şiddet · gece %88"
      : `gece en fazla %${cap} · şiddet %${S.warmPercent}`;
}

function renderWarm(): void {
  el("warm-val").textContent = String(S.warmPercent);
  const range = inputEl("warm-range");
  if (document.activeElement !== range) range.value = String(S.warmPercent);
  // v3.4: yüzde tavan DEĞİL çarpan — cümle bunu açıkça söyler (eski metin
  // "gün ışığında üst sınır" diyordu ve kullanıcı gerçek tavanı göremiyordu).
  el("warm-preview-note").textContent =
    `Sarılık şiddeti: %${S.warmPercent} — otomatik kipte saat ve ışık eğrisiyle çarpılır, sabit kipte doğrudan uygulanır, kapalı kipte etkisizdir.`;
  renderWarmNow();
  renderWarmCeiling();
  loadWarmCurve();
  syncWarmCurve();
  el("calib-hint").textContent = S.calibHint;
  // HDR açık monitörde sıcak ton etkisiz: not görünür, kontrol soluk kalır.
  const hdr = S.hdrOn;
  el("warm-hdr-note").hidden = !hdr;
  // duzeltme v2.2 (E): HDR açıkken kontrol disabled ama görünür (soluk).
  inputEl("warm-kelvin").disabled = hdr;
  el("warm-presets").querySelectorAll<HTMLButtonElement>(".chip").forEach((c) => {
    c.disabled = hdr;
  });
  // duzeltme v2.2 (E): teknik not — harici monitör kendi ayarını destekliyor mu?
  const ext = S.monitors.find((m) => !m.info.is_internal) ?? null;
  const hw = ext?.ctSupported === true;
  const note = el("warm-tech-note");
  const noteText = note.lastChild;
  if (noteText) {
    noteText.textContent = hw
      ? " Monitörün kendi ayarı kullanılıyor."
      : " Programla yapılıyor.";
  }
  const now = new Date();
  const pct = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
  el("day-now").style.left = `${pct.toFixed(2)}%`;

  if (segSigs.mode !== S.mode) {
    segSigs.mode = S.mode;
    buildModeCards();
  }
  if (segSigs.source !== S.source) {
    segSigs.source = S.source;
    buildSeg(el("source-seg"), SOURCE_OPTIONS, S.source, (v) => setSource(v as Source));
  }
  if (segSigs.warm !== S.warmMode) {
    segSigs.warm = S.warmMode;
    buildSeg(el("warm-seg"), WARM_OPTIONS, S.warmMode, (v) => setWarmMode(v as "auto" | "fixed" | "off"));
  }
}

/** Kip kartları: etiket + tek cümle açıklama (`.seg-desc`). */
function buildModeCards(): void {
  const host = el("mode-seg");
  host.replaceChildren();
  for (const o of MODE_OPTIONS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "seg-item" + (o.value === S.mode ? " active" : "");
    b.dataset.value = o.value;
    b.setAttribute("aria-pressed", o.value === S.mode ? "true" : "false");
    const label = document.createElement("span");
    label.textContent = o.label;
    const desc = document.createElement("small");
    desc.className = "seg-desc";
    desc.textContent = MODE_DESC[o.value as Mode] ?? "";
    b.append(label, desc);
    b.addEventListener("click", () => setMode(o.value as Mode));
    host.append(b);
  }
}

// ---------- lisans kartı ----------

function renderLicense(): void {
  const st = S.licenseStatus;
  const pro = S.licensePro;
  el("lic-status").textContent = pro
    ? `${st?.email ?? "?"} · ${st?.issued ?? "?"}`
    : "Ücretsiz sürüm — 3 profil, harici monitör kapalı";
  const badge = el("lic-badge");
  badge.textContent = pro ? "pro" : "ücretsiz";
  badge.className = "badge " + (pro ? "ok" : "muted");
  // Pro iken anahtar girişi ve "Pro'yu al" gizlenir: yapılacak iş kalmaz.
  el("lic-activate-row").hidden = pro;
  btnEl("lic-buy").hidden = pro;
  btnEl("lic-have").hidden = pro;
  el("lic-note").hidden = pro;
  btnEl("lic-deactivate").hidden = !pro;
  // Pro iken özellik listesi anlamsız (hepsi zaten açık) — kaldır.
  el("lic-features").hidden = pro;
  el("lic-err").textContent = S.licenseError ?? "";
  el("lic-err").hidden = !S.licenseError;
}

// ---------- geçmiş ----------

function drawChart(stats: StatsSummary | null): void {
  const svg = el("chart");
  if (!stats || stats.buckets.length === 0) {
    // Boş grafik "bozuk" görünüyordu; neden boş olduğunu yaz (v2.4.1).
    svg.innerHTML =
      `<text x="360" y="94" fill="var(--text-4)" font-size="13" text-anchor="middle">` +
      `Henüz grafik verisi yok — birkaç dakika içinde dolar</text>`;
    return;
  }
  const W = 720;
  const H = 180;
  const padL = 30;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const baseY = padT + innerH;
  // Backend `hoursAgo` 0 = en yeni. Soldan sağa Eski → Yeni çizilir; böylece
  // "şimdi" en sağda durur (12 saatlik eksen doğal okunur).
  const ordered = [...stats.buckets].sort((a, b) => b.hoursAgo - a.hoursAgo);
  const n = Math.max(1, ordered.length);
  const step = innerW / n;
  const barW = Math.max(5, Math.min(38, step - 6));
  const yOf = (v: number): number =>
    padT + (1 - Math.max(0, Math.min(100, v)) / 100) * innerH;
  const parts: string[] = [
    `<line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="rgba(255,255,255,0.12)" />`,
    // %50 referans çizgisi: çubuk yüksekliğini okuyabilmek için ölçek işareti.
    `<line x1="${padL}" y1="${yOf(50).toFixed(1)}" x2="${W - padR}" y2="${yOf(50).toFixed(1)}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="2 6" />`,
  ];
  const pts: string[] = [];
  ordered.forEach((b, i) => {
    const cx = padL + i * step + step / 2;
    const has = b.samples > 0;
    // Kayıt yoksa ÇUBUK SIFIR yükseklik değil, soluk taban çizgisi: "ölçüm
    // yok" ile "uygulanan %0" görsel olarak ayrı kalır.
    const y = yOf(has ? b.appliedAvg : 0);
    const h = Math.max(2, baseY - y);
    parts.push(
      `<rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="var(--accent)" opacity="${has ? 0.8 : 0.12}" />`,
    );
    // hedef ortalama yoksa (NaN) çizgiyi atla — SVG NaN kabul etmez
    const dv = Number(b.desiredAvg);
    if (has && Number.isFinite(dv)) pts.push(`${cx.toFixed(1)},${yOf(dv).toFixed(1)}`);
    const isLast = i === ordered.length - 1;
    if (isLast || i % 3 === 0) {
      const label = b.hoursAgo === 0 ? "şimdi" : `-${b.hoursAgo} sa`;
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${H - 8}" fill="var(--text-4)" font-size="10" text-anchor="middle">${label}</text>`,
      );
    }
  });
  if (pts.length > 1) {
    // Hedef = nötr referans (amber YALNIZ ekran sıcaklığına aittir).
    parts.push(
      `<polyline points="${pts.join(" ")}" fill="none" stroke="var(--ref)" stroke-opacity="0.6" stroke-width="1.5" stroke-dasharray="5 4" />`,
    );
  }
  svg.innerHTML = parts.join("");
}

let histSig = "";

// ---------- geçmiş: ham log satırı → insan dili (duzeltme v2.2, madde 9 + B) ----------

interface ParsedTick {
  at: Date;
  note: string;
  theme: string;
  applied: number;
}

/** Göz konforu temalarının insan dilindeki adları (diğerleri "<ad> teması"). */
const THEME_TR: Record<string, string> = {
  "ss-paper": "gündüz teması",
  "ss-dusk": "akşam teması",
  "ss-night": "gece teması",
};

function themeTr(name: string): string {
  return THEME_TR[name] ?? `${name} teması`;
}

/**
 * `orchestr.ts`'in diskLog biçimi:
 * `<ISO> | source=… | level=… | tone=… | desired=… | applied=… | theme=… | note=…`
 * Çözülemeyen satır null döner ve gösterilmez (ham basılmaz).
 */
function parseTickLine(line: string): ParsedTick | null {
  const parts = line.split(" | ");
  if (parts.length < 2) return null;
  const at = new Date(parts[0].trim());
  if (Number.isNaN(at.getTime())) return null;
  const fields = new Map<string, string>();
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) fields.set(p.slice(0, eq).trim(), p.slice(eq + 1).trim());
  }
  const note = fields.get("note");
  if (note === undefined) return null;
  const applied = Number(fields.get("applied"));
  return {
    at,
    note,
    theme: fields.get("theme") ?? "",
    applied: Number.isFinite(applied) ? Math.round(applied) : Number.NaN,
  };
}

/** Tek satırın insan dilindeki karşılığı; null = satır atlanır. */
function humanizeTick(f: ParsedTick, prev: ParsedTick | null): string | null {
  const note = f.note;
  const pct = Number.isFinite(f.applied) ? `%${f.applied}` : "";
  if (note.startsWith("donduruldu uygulama ")) {
    return `${note.slice("donduruldu uygulama ".length)} açık — ayar yapılmadı`;
  }
  if (note.startsWith("donduruldu tam ekran")) {
    return "tam ekran açık — ayar yapılmadı";
  }
  if (note.startsWith("film otomatik kilit ")) {
    return `otomatik ayar kilitlendi (${note.slice("film otomatik kilit ".length)})`;
  }
  if (note.startsWith("kilitli/sabit")) {
    return "kilitli ya da sabit kipte — ayar yapılmadı";
  }
  if (note.startsWith("bağlı profil ")) {
    // "bağlı profil vlc.exe -> Film"
    const m = note.match(/^bağlı profil (.+) -> (.+)$/);
    return m ? `${m[2]} profili devraldı (${m[1]})` : "bağlı profil devraldı";
  }
  if (note.startsWith("reddedildi")) {
    return "tema otomatik seçimde uygulanmadı — okunaksız";
  }
  if (note.startsWith("bekliyor")) {
    return "tema değişecek · onay bekliyor (2. ölçüm)";
  }
  if (note === "pil modu") {
    return "pil modunda ayar kısıldı";
  }
  if (note === "ogrenilmis parlaklik" || note === "ogrenilmis tercih") {
    return "öğrenilen tercihe göre ayarlandı";
  }
  if (note.startsWith("profil ")) {
    return `${note.slice("profil ".length)} profili uygulandı`;
  }
  // Normal tur: önceki satıra göre ne değiştiyse onu anlat.
  const themeChanged = prev !== null && f.theme !== "" && f.theme !== prev.theme;
  if (themeChanged) {
    return `${themeTr(f.theme.split("/")[0])}na geçildi${pct ? ` · ${pct}` : ""}`;
  }
  const brightChanged = prev !== null && Number.isFinite(f.applied) && f.applied !== prev.applied;
  if (brightChanged) {
    return `parlaklık %${prev.applied} → ${pct}`;
  }
  return Number.isFinite(f.applied) ? `ölçüm yapıldı · ${pct}` : null;
}

function renderHistory(): void {
  const sig = `${S.histLines.length}|${S.histLines[0] ?? ""}|${S.stats ? S.stats.ticksToday : "-"}`;
  if (sig !== histSig) {
    histSig = sig;
    const host = el("hist-panel");
    host.replaceChildren();
    if (S.histLines.length === 0) {
      const row = document.createElement("div");
      row.textContent = "Henüz kayıt yok — birkaç dakika içinde ilk ölçüm gelir.";
      host.append(row);
    } else {
      // Değişim algılama kronolojik akış ister; satırlar yeniden eskiye gelir.
      const chrono = S.histLines.slice().reverse();
      const out: string[] = [];
      let prev: ParsedTick | null = null;
      for (const line of chrono) {
        const f = parseTickLine(line);
        if (!f) continue;
        const msg = humanizeTick(f, prev);
        if (msg !== null) out.push(`${hhmm(f.at)} · ${msg}`);
        prev = f;
      }
      for (const text of out.reverse()) {
        const row = document.createElement("div");
        row.textContent = text;
        host.append(row);
      }
    }
    drawChart(S.stats);
    // Veri yokken üç hücreye farklı metin ("—", "henüz yok") koymak tutarsız
    // duruyordu; artık üçü de "—" ve altında tek açıklama satırı var (v2.4.2).
    const ticks = S.stats?.ticksToday ?? 0;
    el("sum-changes").textContent = ticks > 0 ? String(S.stats?.themeChangesToday ?? 0) : "—";
    el("sum-avg").textContent = ticks > 0 ? `%${S.stats?.avgAppliedToday ?? 0}` : "—";
    el("sum-frozen").textContent = ticks > 0 ? String(S.stats?.frozenTicksToday ?? 0) : "—";
    el("sum-hint").hidden = ticks > 0;
  }
}

// ---------- ana render ----------

export function renderAll(): void {
  document.documentElement.dataset.anim = S.animations ? "on" : "off";
  // v2.4 (inceleme #1): animasyon anahtarı gerçek durumla eşitlenir.
  animSwitchRef?.set(S.animations);
  renderHeader();
  renderHero();
  renderCards();
  renderQuickbar();
  renderSleepSummary();
  renderBreak();
  renderWarm();
  renderMonitors();
  renderRisk();
  renderLicense();
  renderProfiles();
  renderHistory();
  syncThemeChips();
  renderAppThemes();
  renderAudit();
  renderDiagnostics();
  // Editörün yalnız metin etiketleri güncellenir; input değeri çizilmez.
  el("pf-off-val").textContent = (S.draft.offset >= 0 ? "+" : "") + S.draft.offset;
  el("pf-apps-count").textContent = `${(S.draft.apps ?? []).length} uygulama`;
  // duzeltme v2.2 (madde 8): taslak kirliyse "Kaydedilmedi" görünür.
  el("pf-dirty").hidden = !S.editorDirty;
  applyProGates();
}

/** Kontrast uyarı bandı: FAIL tema görünürse açılır, düzeltme önerisiyle. */
function renderRisk(): void {
  el("risk-band").hidden = !S.risk;
  if (S.risk) {
    el("risk-text").textContent = S.risk.text;
    btnEl("risk-fix-btn").textContent = S.risk.fixLabel;
  }
}

// ---------- dinamik kontrol kurulumu ----------

let tagBlock: TagHandle | null = null;
let tagAllow: TagHandle | null = null;

/** Uygulama listesi editörlerini S'ten tazeler (orchestr "geri getir" sonrası). */
export function syncListEditors(): void {
  tagBlock?.set(S.blockItems);
  tagAllow?.set(S.allowItems);
}

export function bootWidgets(): void {
  initDial();
  renderThemePicker();
  renderAudit();
  // v4.0: ayar araması ilk açılışta hazır (sekme geçişini beklemez).
  wireSettingsSearch();
  // v4.0: görünüm ayarları ilk açılışta uygulanır (yoğunluk + ana kart).
  applyDensity(getSetting("density", "comfortable"));
  applyHeroMode(getSetting("heroMode", "full"));
  renderDensity();
  renderDiagnostics();
  buildModeCards();
  syncThemeChips();

  tagBlock = buildTagEditor(el("block-editor"), S.blockItems, (items) => setBlockList(items));
  tagAllow = buildTagEditor(el("allow-editor"), S.allowItems, (items) => setAllowList(items));

  pfAutolock = bindSwitch(btnEl("pf-autolock"), S.draft.autoLock, (v) => updateDraft({ autoLock: v }));
  const animSwitch = bindSwitch(btnEl("anim-switch"), S.animations, (v) => void setAnimations(v));  // duzeltme v2.4 (inceleme #1): anahtar bir kez bağlanıyordu, renderAll onu
  // tazelemiyordu → okuma profili kapanınca S.animations=false oluyor ama düğme
  // "açık" görünüyordu. Artık render döngüsünde gerçek durumla eşitleniyor.
  animSwitchRef = animSwitch;
  // v4.0: bildirim ayarları. Anahtarlar doğrudan localStorage'a yazar;
  // orchestr her olayda okur (tek kaynak, ekstra durum yok).
  bindSwitch(btnEl("voice-switch"), getSetting("voiceNotify", "1") === "1", (v) => {
    setSetting("voiceNotify", v ? "1" : "0");
  });
  bindSwitch(btnEl("voice-quiet"), getSetting("voiceQuiet", "0") === "1", (v) => {
    setSetting("voiceQuiet", v ? "1" : "0");
  });
  // duzeltme v2.2 (madde 6): mola hatırlatıcısı aç/kapa artık toast ile de görünür.
  bindSwitch(btnEl("break-switch"), S.breakEnabled, (v) => {
    setBreakEnabled(v);
    toast.info(v ? "Mola hatırlatıcısı açıldı" : "Mola hatırlatıcısı kapatıldı");
  });
  bindSwitch(btnEl("gate-switch"), S.auditGate, (v) => setGate(v));
  bindSwitch(btnEl("game-bright"), S.gameBright, (v) => setGameBright(v));
  appSystemSwitch = bindSwitch(btnEl("app-theme-system"), systemThemeOn(), (on) => {
    setSetting(APP_SYSTEM_KEY, on ? "1" : "0");
    // Kapatmak yalnız "biz yönetmeyi bırakırız": Windows teması geri yazılmaz.
    if (!on) return;
    const mode = appliedThemeMode();
    if (!mode) {
      toast.info("Şu anki mod bilinmiyor — Windows teması uygulanamadı");
      return;
    }
    lastAppMode = mode;
    void applyAppTheme(mode, ["system"]);
  });
  void autostartEnabled().then((on) => {
    bindSwitch(btnEl("auto-switch"), on, (v) => void setAutostart(v));
  });

  paintEditor();
  void loadAppThemes();
  renderAll();
}

/** "Ön plandakini ekle" — engelli listesine yazar. */
export function addBlockedExe(exe: string): void {
  const items = tagBlock?.get() ?? S.blockItems;
  if (!items.includes(exe)) tagBlock?.set([...items, exe]);
  setBlockList(tagBlock?.get() ?? items);
}

/** "Ön plandakini bağla" — profilin bağlı uygulamalarına yazar. */
export function addAppExe(exe: string): void {
  const items = tagApps?.get() ?? S.draft.apps ?? [];
  if (!items.includes(exe)) tagApps?.set([...items, exe]);
  const next = tagApps?.get() ?? items;
  updateDraft({ apps: next });
  el("pf-apps-count").textContent = `${next.length} uygulama`;
}

/** `#pf-name` girişini okur (yalnız kaydetmede). */
export function readDraftName(): string {
  return inputEl("pf-name").value;
}

// ---------- ayar yedeği (v3.2, C2) ----------

/**
 * Diyalogdan vazgeçmek hata değil: Rust `Err("iptal edildi")` döner.
 * Bunu kırmızı toast yapmak, "Yedek al"a basıp vazgeçen kullanıcıya hata
 * göstermek olurdu — sessiz geç.
 */
function userCancelled(e: unknown): boolean {
  const msg = typeof e === "string" ? e : e instanceof Error ? e.message : String(e ?? "");
  return msg.toLocaleLowerCase("tr").includes("iptal");
}

/** Tüm `ss:` anahtarları tek JSON dosyasına. Yol Rust diyaloğundan gelir. */
async function exportSettings(): Promise<void> {
  const payload = {
    app: "smart-screen",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: collectSettings(),
  };
  try {
    const path = await invoke<string>("settings_export", { json: JSON.stringify(payload, null, 2) });
    toast.ok("Yedek alındı", { detail: path });
  } catch (e) {
    if (userCancelled(e)) return;
    toast.err("Yedek alınamadı", { detail: String(e) });
  }
}

/**
 * Yedeği geri yükler. Doğrulama yazmadan ÖNCE: yanlış dosya seçildiğinde
 * ayarların yarısı bozulmuş kalmasın.
 */
async function importSettings(): Promise<void> {
  let raw: string;
  try {
    raw = await invoke<string>("settings_import");
  } catch (e) {
    if (!userCancelled(e)) toast.err("Yedek açılamadı", { detail: String(e) });
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    toast.err("Bu dosya smart-screen yedeği değil");
    return;
  }
  const obj = parsed as { app?: unknown; version?: unknown; settings?: unknown } | null;
  const settings = obj?.settings;
  if (obj?.app !== "smart-screen" || obj?.version !== 1 || !settings || typeof settings !== "object" || Array.isArray(settings)) {
    toast.err("Bu dosya smart-screen yedeği değil");
    return;
  }
  applySettings(settings as Record<string, unknown>);
  toast.ok("Yedek geri yüklendi", { detail: "Ayarlar birazdan yeniden yüklenecek" });
  window.setTimeout(() => location.reload(), 800);
}

/** Sıfırlama: geri alınamaz, bu yüzden iki aşamalı (pf-delete ile aynı desen). */
function wireSettingsReset(): void {
  const btn = btnEl("settings-reset");
  const label = "Ayarları sıfırla";
  let armed = false;
  let timer = 0;
  btn.addEventListener("click", () => {
    if (!armed) {
      armed = true;
      btn.textContent = "Emin misin? Sıfırla";
      timer = window.setTimeout(() => {
        armed = false;
        btn.textContent = label;
      }, 3000);
      return;
    }
    if (timer) window.clearTimeout(timer);
    armed = false;
    btn.textContent = label;
    clearSettings();
    toast.ok("Ayarlar sıfırlandı", { detail: "Profiller varsayılana döndü" });
    window.setTimeout(() => location.reload(), 400);
  });
}

// ---------- düğme eylemleri (main'in çağırdığı kısa yollar) ----------

export function wireButtons(): void {
  btnEl("break-done").addEventListener("click", () => ackBreak());
  btnEl("break-snooze").addEventListener("click", () => snoozeBreak());
  btnEl("risk-fix-btn").addEventListener("click", () => void fixRisk());
  btnEl("audit-refresh").addEventListener("click", () => void loadAudit());
  btnEl("diag-run").addEventListener("click", () => void runDiagnostics());
  btnEl("diag-copy").addEventListener("click", () => void copyDiagReport());
  btnEl("diag-log").addEventListener("click", () => void openLogFile());
  btnEl("settings-export").addEventListener("click", () => void exportSettings());
  btnEl("settings-import").addEventListener("click", () => void importSettings());
  wireSettingsReset();
  btnEl("lic-activate").addEventListener("click", () => {
    void activateLicense(inputEl("lic-key").value).then(() => {
      if (S.licensePro) inputEl("lic-key").value = "";
    });
  });
  btnEl("lic-deactivate").addEventListener("click", () => void deactivateLicense());
  inputEl("lic-key").addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key !== "Enter") return;
    e.preventDefault();
    void activateLicense(inputEl("lic-key").value).then(() => {
      if (S.licensePro) inputEl("lic-key").value = "";
    });
  });

    btnEl("pf-add").addEventListener("click", () => addProfile());
  // v4.0: boş listede "İlk profili oluştur" — aynı eylem, listenin kendi düğmesi.
  btnEl("pf-empty-add").addEventListener("click", () => addProfile());
  btnEl("pf-back").addEventListener("click", () => closeEditor());
  btnEl("pf-duplicate").addEventListener("click", () => duplicateDraft());
  btnEl("pf-restore").addEventListener("click", () => restoreSeeds());
  btnEl("lists-restore").addEventListener("click", () => restoreDefaultLists());
  btnEl("pf-save").addEventListener("click", () => {
    const apps = tagApps?.get() ?? S.draft.apps ?? [];
    saveDraft(readDraftName(), apps);
  });
  inputEl("pf-name").addEventListener("input", () => {
    S.editorDirty = true;
  });
  // Silme iki aşamalı: yanlışlıkla tek tık silmesin, 3 sn içinde tekrar basılınca sil.
  let deleteArmed = false;
  let deleteTimer = 0;
  btnEl("pf-delete").addEventListener("click", () => {
    const btn = btnEl("pf-delete");
    if (S.profiles.length <= 1) return;
    if (!deleteArmed) {
      deleteArmed = true;
      btn.textContent = "Emin misin? Sil";
      deleteTimer = window.setTimeout(() => {
        deleteArmed = false;
        btn.textContent = "Sil";
      }, 3000);
      return;
    }
    if (deleteTimer) window.clearTimeout(deleteTimer);
    deleteArmed = false;
    btn.textContent = "Sil";
    deleteDraft();
  });

  // Genişlik değişince liste/düzenleyici yerleşimi tazelenir.
  let pfResizeTimer = 0;
  window.addEventListener("resize", () => {
    if (pfResizeTimer) window.clearTimeout(pfResizeTimer);
    pfResizeTimer = window.setTimeout(() => renderProfiles(), 150);
  });

  // Geri alma iki aşamalı: yedeklerden dosya döndürmek de geri alınamaz bir
  // işlem sayılır (pf-delete ile aynı desen — tek tıkla olmasın).
  let restoreArmed = false;
  let restoreTimer = 0;
  btnEl("app-restore").addEventListener("click", () => {
    const btn = btnEl("app-restore");
    if (btn.disabled) return;
    if (!restoreArmed) {
      restoreArmed = true;
      btn.textContent = "Emin misin? Geri al";
      restoreTimer = window.setTimeout(() => {
        restoreArmed = false;
        btn.textContent = "Geri al";
      }, 3000);
      return;
    }
    if (restoreTimer) window.clearTimeout(restoreTimer);
    restoreArmed = false;
    btn.textContent = "Geri al";
    void restoreAppThemes();
  });

  btnEl("pf-off-minus").addEventListener("click", () => {
    updateDraft({ offset: Math.max(-20, S.draft.offset - 5) });
  });
  btnEl("pf-off-plus").addEventListener("click", () => {
    updateDraft({ offset: Math.min(20, S.draft.offset + 5) });
  });

  // v2.4 (inceleme #3): setWarmPercent zaten applyWarmth çağırıyor; buradaki
  // ikinci çağrı her olayda gamma'yı iki kez yazıyordu.
  btnEl("warm-minus").addEventListener("click", () => {
    setWarmPercent(S.warmPercent - 5);
  });
  btnEl("warm-plus").addEventListener("click", () => {
    setWarmPercent(S.warmPercent + 5);
  });
  inputEl("warm-range").addEventListener("input", () => {
    setWarmPercent(Number(inputEl("warm-range").value));
  });

  el("day-off-btn").addEventListener("click", () => toggleDayOff());
  btnEl("lock-btn").addEventListener("click", () => toggleLock());
  btnEl("undo-btn").addEventListener("click", () => void undo());
  btnEl("read-btn").addEventListener("click", () => void toggleReading());
  btnEl("log-all-link").addEventListener("click", () => switchTab("history"));

  // Monitör elle kontrol: slider label anında, yazma change'de gelir.
  const monSlider = inputEl("monitor-bright");
  monSlider.addEventListener("input", () => {
    el("monitor-bright-val").textContent = `%${monSlider.value}`;
  });
  monSlider.addEventListener("change", () => {
    void applyMonitorBrightness(Number(monSlider.value));
  });
  btnEl("monitor-minus").addEventListener("click", () => {
    void applyMonitorBrightness(Number(monSlider.value) - 10);
  });
  btnEl("monitor-plus").addEventListener("click", () => {
    void applyMonitorBrightness(Number(monSlider.value) + 10);
  });

  wireKelvin();
}

// ---------- Kelvin arayüzü (duzeltme v2.2, madde E) ----------

function kelvinName(k: number): string {
  if (k <= 2650) return "Mum";
  if (k <= 3050) return "Ampul";
  if (k <= 3800) return "Halojen";
  if (k <= 4800) return "Florasan";
  if (k <= 5800) return "Gündüz";
  return "Berrak";
}

function paintKelvin(k: number): void {
  inputEl("warm-kelvin").value = String(k);
  el("warm-kelvin-val").textContent = `${k} K`;
  el("warm-kelvin-name").textContent = kelvinName(k);
  el("warm-presets").querySelectorAll<HTMLButtonElement>(".chip").forEach((c) => {
    c.classList.toggle("active", c.dataset.k === String(k));
  });
}

let kelvinTimer = 0;
/** Sürükleme/ok tuşu oturumunun başlangıç değeri (Esc geri dönüşü için). */
let kelvinDragStart: number | null = null;

function commitKelvin(k: number): void {
  paintKelvin(k);
  void applyKelvin(k);
}

function wireKelvin(): void {
  const slider = inputEl("warm-kelvin");
  paintKelvin(S.warmKelvin);
  slider.addEventListener("pointerdown", () => {
    kelvinDragStart = Number(slider.value);
  });
  slider.addEventListener("keydown", (e) => {
    if (!(e as KeyboardEvent).key.startsWith("Arrow")) return;
    if (kelvinDragStart === null) kelvinDragStart = Number(slider.value);
  });
  slider.addEventListener("blur", () => {
    kelvinDragStart = null;
  });
  // input: etiket anında, uygulama 150 ms debounce ile.
  slider.addEventListener("input", () => {
    const k = Number(slider.value);
    paintKelvin(k);
    if (kelvinTimer) window.clearTimeout(kelvinTimer);
    kelvinTimer = window.setTimeout(() => {
      kelvinTimer = 0;
      void applyKelvin(k);
    }, 150);
  });
  // change: debounce beklenmeden kesinleşir.
  slider.addEventListener("change", () => {
    if (kelvinTimer) {
      window.clearTimeout(kelvinTimer);
      kelvinTimer = 0;
    }
    commitKelvin(Number(slider.value));
  });
  el("warm-presets").querySelectorAll<HTMLButtonElement>(".chip").forEach((c) => {
    c.addEventListener("click", () => {
      kelvinDragStart = null;
      commitKelvin(Number(c.dataset.k));
    });
  });
  el("warm-reset").addEventListener("click", () => {
    kelvinDragStart = null;
    commitKelvin(6500);
  });
  // Esc: sıcaklık kaydırıcısı odaktayken oturum başındaki değere döner.
  document.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key !== "Escape") return;
    if (document.activeElement !== slider || kelvinDragStart === null) return;
    const k = kelvinDragStart;
    kelvinDragStart = null;
    if (kelvinTimer) {
      window.clearTimeout(kelvinTimer);
      kelvinTimer = 0;
    }
    commitKelvin(k);
  });

  // v2.3 (reviewer #3): dock sekmeleri arasında ok tuşlarıyla gezinme
  // (roving tabindex'in tamamlayıcısı — WAI-ARIA tabs deseni).
  el("tab-panel").parentElement?.addEventListener("keydown", (e) => {
    const key = (e as KeyboardEvent).key;
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(key)) return;
    const tabs = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="tablist"] .tab'),
    );
    const idx = tabs.findIndex((t) => t.classList.contains("active"));
    if (idx < 0) return;
    let next = idx;
    if (key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (key === "Home") next = 0;
    else next = tabs.length - 1;
    const target = tabs[next];
    const name = target.dataset.tab;
    if (!name) return;
    e.preventDefault();
    switchTab(name);
    target.focus();
  });
}