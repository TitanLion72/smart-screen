// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/**
 * orchestr.ts — durum + tur/karar motoru (DOM yok).
 *
 * Bağımlılık tek yönlü: `panels → orchestr ← main`. Bu katman yalnız
 * `@tauri-apps` + `catalog` + `store` kullanır; DOM'a dokunmaz. Arayüz
 * güncellemeleri `setHooks` ile bağlanan `render()` / `log()` /
 * `renderEditor()` geri çağrılarına bırakılır.
 *
 * "stabilite:" yorumları denetim bulgularından gelen düzeltmeleri işaretler:
 *   (a) tick yeniden giriş koruması  (d) autoWarmth hatada 0 değil
 *   (b) erken dönüşte pending sıfırlama  (e) kamera hatası gizlenmez
 *   (c) elle tema kalibrasyonu kirletmez  (f) pil hatası sessiz [100,true] değil
 *   (g) duraklatma zamana bağlı (pauseUntil)
 */

import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { MODE_LABEL, SOURCE_LABEL } from "./catalog";
import type { Mode, Source } from "./catalog";
import {
  batteryPlan,
  boostEligible,
  browserBoostEligible,
  isBrowserVideoExe,
  boostRestoreAllowed,
  boostRestoreTarget,
  boostStartAllowed,
  breakInhibited,
  credibleBrightness,
  extendRespect,
  finalTarget,
  idleDim,
  isExternalChange,
  isFresh,
  isGenuineMediaApp,
  isIndependentTurn,
  isIntentTheme,
  isMediaApp,
  kelvinDecision,
  learnAllowed,
  learnDelta,
  lightKey,
  medianTone,
  parseSleepCap,
  pauseActive,
  rampSteps,
  sampleAge,
  shouldSample,
  skipReason,
  sleepCapFor,
  themeGate,
  wakeGap,
  warmthToKelvin,
} from "./engine";
import type { KelvinOutcome, LightLevel, Tone, WriteRecord } from "./engine";
import { toast } from "./toast";
import { say, shouldNotify } from "./voice";
import type { VoiceEvent, VoiceKind } from "./voice";
import {
  FREE_MAX_PROFILES,
  MAX_PROFILES,
  boundProfile,
  clearStoredPause,
  createProfile,
  duplicateProfile,
  getSetting,
  loadActiveId,
  loadProfiles,
  readPause,
  restoreSeedProfiles,
  saveActiveId,
  savePause,
  saveProfiles,
  setSetting,
  upsertProfile,
} from "./store";
import type { Profile } from "./store";

// ---------- tipler ----------

export type Level = "info" | "ok" | "warn" | "bad";
/** Sıcak ton kipi: auto = saate/ışığa göre, fixed = sabit şiddet, off = kapalı. */
export type WarmMode = "auto" | "fixed" | "off";
export type BreakState = "waiting" | "alerting";

export interface Bucket {
  hoursAgo: number;
  appliedAvg: number;
  desiredAvg: number;
  samples: number;
}

export interface StatsSummary {
  buckets: Bucket[];
  themeChangesToday: number;
  avgAppliedToday: number;
  frozenTicksToday: number;
  ticksToday: number;
}

/** Sistem tanılaması tek kontrol (backend `diagnose::Check`). */
export interface DiagCheck {
  id: string;
  label: string;
  status: "ok" | "warn" | "bad";
  detail: string;
  hint: string;
}

/** Tanılama raporu (backend `diagnose::Report`). */
export interface DiagReport {
  version: string;
  os: string;
  checks: DiagCheck[];
}

/** WCAG denetim raporu (backend `contrast::Report`). */
export interface AuditReport {
  name: string;
  mode: string;
  text_on_bg: number;
  muted_on_bg: number;
  /** Sözdizimi + geri bildirim renklerinin en kötü oranı. */
  syntax_min: number;
  verdict: string;
}

/** Bağlı monitör kaydı (backend `monitor::MonitorInfo`). */export interface MonitorInfo {
  id: string;
  name: string;
  is_internal: boolean;
  /** "wmi" (dahili panel) | "ddc" (harici monitör). */
  api: string;
}

/** Monitör başına HDR durumu (backend `hdr_status_all`). */
export interface HdrStatus {
  device: string;
  hdr: boolean;
}

/** Monitör başına donanımsal sıcaklık desteği (backend `monitor_color_temp_info`). */
export interface ColorTempInfo {
  device: string;
  supported: boolean;
  /** duzeltme (md.12): backend anlık K gönderiyorsa dolu gelir. */
  kelvin?: number;
  increment: number;
}

/** Lisans durumu (backend `license_status`); kayıt backend'de tutulur. */
export interface LicenseStatus {
  pro: boolean;
  email: string | null;
  issued: string | null;
}

export interface CamSample {
  lum: number;
  level: string;
  tone: string;
  at: number;
}

export interface UndoEntry {
  name: string;
  mode: string;
  value: number;
}

/** Monitör satırının alan verisi; DOM panels'ta çizilir. */
export interface MonitorRowState {
  info: MonitorInfo;
  value: number | null;
  error: string | null;
  /** Monitörde HDR açık mı (rozet + soluk satır)? */
  hdr: boolean;
  /** Donanımsal sıcaklık desteği; null = bilinmiyor. */
  ctSupported: boolean | null;
}

/** Hero/Işık kartına düşen son tur görünüm verisi. */
export interface LightCard {
  text: string;
  title: string;
  sub: string;
  dot: string;
}

// ---------- sabitler ----------

/**
 * Bir turun nominal aralığı. `main.ts` zamanlayıcısı da bunu kullanır
 * (tek kaynak) — uyanma tespiti bu değere dayanıyor.
 */
export const TICK_MS = 60 * 1000;

/** Boşta dönüş rampasının adım aralığı (5 adım ≈ 3,5 sn). */
const IDLE_RAMP_MS = 700;

export const AUTO_CAM_MS = 300_000;
/** `decide_level` çıktısını doğrulamak için (Rust `Level::as_str`). */
const LEVEL_NAMES: LightLevel[] = ["dark", "dim", "normal", "bright"];
export const BREAK_MS = 20 * 60 * 1000;
export const SNOOZE_MS = 5 * 60 * 1000;
const UNDO_DEPTH = 5;
export const HOUR_MS = 60 * 60 * 1000;

export const DEFAULT_BLOCKLIST =
  "vlc.exe,mpv.exe,mpc-hc64.exe,mpc-hc.exe,mpc-be.exe,potplayer.exe,kodi.exe,plex.exe,wmplayer.exe,sumatrapdf.exe,acrobat.exe,acrord32.exe,foxitreader.exe";
export const DEFAULT_ALLOWLIST =
  "windowsterminal.exe,wezterm-gui.exe,alacritty.exe,code.exe,notepad++.exe,ghostty.exe";

export const WARM_MODE_LABEL: Record<WarmMode, string> = {
  auto: "Otomatik",
  fixed: "Sabit",
  off: "Kapalı",
};

export const WARM_OPTIONS = (Object.keys(WARM_MODE_LABEL) as WarmMode[]).map((value) => ({
  value,
  label: WARM_MODE_LABEL[value],
}));

/**
 * `warmth_auto` (src-tauri/src/decide.rs) çapa noktaları — dakika, şiddet.
 * Yalnız "sonraki değişim" saatini hesaplamak için kullanılır; asıl eğri
 * backend'dedir, burada uygulanmaz.
 */
const WARM_ANCHORS: Array<[number, number]> = [
  [0, 88],
  [300, 88],
  [360, 56],
  [420, 22],
  [480, 0],
  [900, 0],
  [1020, 22],
  [1140, 56],
  [1260, 78],
  [1380, 88],
  [1440, 88],
];

// ---------- durum ----------

/** Tur nedeni. Yalnız `manuel` / `flyout` taze kamera denemesi zorlar. */
export type TickReason =
  | "tur"
  | "manuel"
  | "odak"
  | "açılış"
  | "flyout"
  | "olay"
  | "profil"
  | "bildirim";

export interface AppState {
  mode: Mode;
  source: Source;
  locked: boolean;
  /** stabilite (g): duraklatma zamanlı — null = duraklatılmadı, sayı = bitiş anı. */
  pauseUntil: number | null;
  /** Hangi düğme duraklattı (durum kartı + .active için). */
  pauseKind: "hour" | "day" | null;
  /** duzeltme v2.2 (madde 12): otomatik kilidi tetikleyen engelli exe; kilit
   *  yalnız bu exe önden gitince kendiliğinden çözülür (manuel kilidi etkilemez). */
  autoLockExe: string | null;
  offset: number;
  breakEnabled: boolean;
  breakDueAt: number;
  breakState: BreakState;
  breakVisible: boolean;
  sleepStart: number;
  sleepEnd: number;
  sleepCap: number;
  blockItems: string[];
  allowItems: string[];
  warmMode: WarmMode;
  warmPercent: number;
  /** duzeltme v2.2 (E): Kelvin arayüzünün son değeri (2500–6500). */
  warmKelvin: number;
  /** Son Kelvin uygulaması monitörün kendi ayarıyla mı yapıldı? */
  warmKelvinHw: boolean;
  /** Son uygulanan sıcak ton şiddeti (stabilite d). */
  lastWarmApplied: number | null;
  /**
   * v2.5: yazımdan sonraki geri okuma farkı (beklenen − okunan mavi %).
   * null = ölçülmedi; |fark| > 4 ise sürücü rampayı reddediyordur.
   */
  warmthDrift: number | null;
  readingMode: boolean;
  /** Okuma profili açılmadan önceki tema/sarılık/animasyon (geri yükleme için). */
  readingPrev: { warm: WarmMode; themeKey: string | null; animations: boolean } | null;
  animations: boolean;
  profiles: Profile[];
  activeId: string;
  draft: Profile;
  editorDirty: boolean;
  /** Profil düzenleyici açık mı (v4.0: liste gizlenir). */
  editorOpen: boolean;
  pendingKey: string | null;
  pendingCount: number;
  appliedKey: string | null;
  /** Son otomatik tema değişiminin zamanı (dwell kapısı). */
  lastThemeAt: number | null;
  /** Son "bekliyor" notunun anahtarı: aynı not her turda loglanmaz. */
  lastPendingNote: string | null;
  /** Kendi yazdığımız parlaklık ve zamanı (dış müdahaleyi ayırt eder). */
  lastWritten: WriteRecord | null;
  /** Dış müdahale sonrası dokunmama penceresinin bitişi. */
  respectUntil: number;
  /** Ekran kapalı uyarısı bir kez loglanır. */
  screenOffLogged: boolean;
  /** Histerezli (Rust `decide_level`) ışık seviyesi ve medyan tonu. */
  camLevel: LightLevel;
  camTone: Tone;
  /** Son 5 ölçümün tonu (medyan için). */
  camHistory: Array<{ tone: string; at: number }>;
  /** Tema turu sayılan son ölçümün zamanı (önbellek karesi sayılmaz). */
  lastCountedCamAt: number | null;
  lastAct: number;
  lastAppliedBright: number;
  /** `lastAppliedBright` gerçek bir okuma/yazımdan mı geldi? Açılış 0'ı
   * "gerçek %0" gibi göstermemek için tray/flyout bu kapıyı kullanır. */
  brightKnown: boolean;
  lastMeasureAt: number | null;
  /** Son kamera örneği. Bayat kalırsa yalnız eski veri; karara girmez. */
  lastCam: CamSample | null;
  /** `lastCam` şu anki kamera kadansı içinde taze ve hata sonrası geçerli mi? */
  camFresh: boolean;
  /** Son kamera örneğinin yaşı (ms); örnek yoksa 0, negatif yaş 0'a kelepçeli. */
  camAgeMs: number;
  /** Son kamera denemesinin hata mesajı; son başarılı örnek silinmez. */
  lastCamError: string | null;
  /** Son başarısız kamera denemesinin zamanı (ms); hiç hata yoksa 0. */
  lastCamFailedAt: number;
  undoStack: UndoEntry[];
  boundName: string | null;
  boundExe: string | null;
  lastBoundExe: string | null;
  /** Donma nedeni ("uygulama: vlc.exe" / "tam ekran (x.exe)"); null = akıyor. */
  freezeReason: string | null;
  /** v2.8: oyun/video sırasında %100 parlaklık açık mı (Ayarlar anahtarı). */
  gameBright: boolean;
  /** v5.1/F2: boost'u gerçekten biz mi yazdık? (sahiplik kanıtı) */
  boostWrote: boolean;
  /** Boost öncesi değer — yalnız sahiplenilmiş yazımda geri dönüş hedefi. */
  boostPrev: number | null;
  /** Boost'ta son yazdığımız değer; readback toleransı bununla ölçülür. */
  lastWrittenBrightness: number | null;
  /** Boost'un yazıldığı tanınmış medya/oyun exe'si (kendi dondurmamızı ayırt eder). */
  boostExe: string | null;
  /** Kilit/duraklatma/dondurma yüzünden geri dönüş ertelendi mi? */
  boostRestorePending: boolean;
  /** 5.1.2: son turda taze backend kanıtı oynayan tam ekran tarayıcı videosu
   *  gösterdi mi? Flyout yalnız bu alanla dürüst "tarayıcı videosu" etiketi
   *  basar; boost sahipliği ayrıdır (`boostWrote` + `boostExe`). */
  browserVideo: boolean;
  /** v2.10: son sistem tanılaması (Ayarlar → Kontrol). null = hiç koşmadı. */
  diag: DiagReport | null;
  audits: AuditReport[];
  auditGate: boolean;
  lastGateWarn: string;
  risk: { name: string; text: string; fixLabel: string } | null;
  licensePro: boolean;
  /** Windows gece ışığı: true açık, false kapalı, null bilinmiyor (v3.0). */
  nightLightOn: boolean | null;
  licenseStatus: LicenseStatus | null;
  licenseError: string | null;
  monitors: MonitorRowState[];
  monitorSel: string | null;
  monitorCtrlEnabled: boolean;
  lastAppliedByMonitor: Record<string, number | undefined>;
  monitorFailed: string[];
  /** Herhangi bir bağlı monitörde HDR açık mı (flyout + why-line + not)? */
  hdrOn: boolean;
  light: LightCard;
  /** Son turun hedef yüzdesi (ofset dahil) ve taban değeri. */
  targetPct: number | null;
  desiredBase: number | null;
  lowPower: boolean;
  /// v3.5: bosta dusurme su an uygulaniyor mu (log spamini onler).
  idleDimmed: boolean;
  /// v3.5: son turda on plandaki exe (medya tespiti icin).
  lastForegroundExe: string | null;
  calibHint: string;
  histLines: string[];
  /**
   * v5.1/F4: sunucu tarafı tek kullanımlık log geri alma anahtarı. Satırlar
   * renderer'da tutulmaz; restore Rust'ta atomik snapshot'tan gelir.
   */
  logUndo: { token: number; at: number } | null;
  /** Temizle/geri al aynı anda işletilmesin (çift tık güvenliği). */
  logClearing: boolean;
  stats: StatsSummary | null;
  notifyReady: boolean;
}

function loadNumber(key: string, fallback: number): number {
  const raw = getSetting(key, "").trim();
  if (raw === "") return fallback;
  const n = Number(raw);
  return Number.isNaN(n) ? fallback : n;
}

function loadWarmMode(): WarmMode {
  const saved = getSetting("warmMode", "");
  if (saved === "auto" || saved === "fixed" || saved === "off") return saved;
  // Eski kayıt: sıcak ton anahtarlıydı. Açık mıydı diye bak, yoksa otomatik.
  return getSetting("warmEnabled", "0") === "1" ? "fixed" : "auto";
}

/**
 * v2.5: sıcak ton ölçeği 0-45'ten 0-100'e taşındı ve `warmPercent` artık
 * tavan değil şiddet. Eski varsayılan (35) yeni ölçekte çok kısık kalıyordu;
 * bir kez 70'e taşınır. Kullanıcı sonradan kendisi değiştirdiyse dokunulmaz.
 */
function loadWarmPercent(): number {
  const raw = Math.max(0, Math.min(100, Math.round(loadNumber("warmPercent", 70))));
  if (getSetting("warmScale", "") === "2") return raw;
  const migrated = raw <= 40 ? 70 : raw;
  setSetting("warmPercent", String(migrated));
  setSetting("warmScale", "2");
  return migrated;
}

function splitList(s: string): string[] {
  return s
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x.length > 0);
}

const initialProfiles = loadProfiles();
const initialPause = readPause(Date.now());
const initialActive = ((): string => {
  const saved = loadActiveId();
  if (saved && initialProfiles.some((p) => p.id === saved)) return saved;
  const fallback = initialProfiles[0]?.id ?? "";
  saveActiveId(fallback);
  return fallback;
})();

export const S: AppState = {
  mode: getSetting("mode", "auto") as Mode,
  source: getSetting("source", "auto") as Source,
  locked: getSetting("locked", "0") === "1",
  pauseUntil: initialPause.until,
  pauseKind: initialPause.kind,
  autoLockExe: null,
  offset: Math.round(Number(getSetting("brightOffset", "0")) || 0),
  breakEnabled: getSetting("breakEnabled", "1") === "1",
  breakDueAt: Date.now() + BREAK_MS,
  breakState: "waiting",
  breakVisible: false,
  sleepStart: loadNumber("sleepStart", 1),
  sleepEnd: loadNumber("sleepEnd", 7),
  // Boş/bozuk eski kayıt 15'e düşer; açıkça yazılmış 0 korunur (pencere dışı
  // yazımda `sleepCapFor` 0'ı 1'e çeker).
  sleepCap: parseSleepCap(getSetting("sleepCap", ""), null),
  blockItems: splitList(getSetting("blocklist", DEFAULT_BLOCKLIST)),
  allowItems: splitList(getSetting("allowlist", DEFAULT_ALLOWLIST)),
  warmMode: loadWarmMode(),
  warmPercent: loadWarmPercent(),
  warmKelvin: Math.max(2500, Math.min(6500, Math.round(loadNumber("warmKelvin", 6500)))),
  warmKelvinHw: false,
  lastWarmApplied: null,
  warmthDrift: null,
  readingMode: getSetting("readingMode", "0") === "1",
  readingPrev: null,
  animations: getSetting("animations", "1") === "1",
  profiles: initialProfiles,
  activeId: initialActive,
  draft: {
    ...(initialProfiles.find((p) => p.id === initialActive) ?? createProfile("Profil")),
  },
  editorDirty: false,
  editorOpen: false,
  pendingKey: null,
  pendingCount: 0,
  appliedKey: null,
  lastThemeAt: null,
  lastPendingNote: null,
  lastWritten: null,
  respectUntil: 0,
  screenOffLogged: false,
  camLevel: "normal",
  camTone: "neutral",
  camHistory: [],
  lastCountedCamAt: null,
  lastAct: 0,
  lastAppliedBright: 0,
  brightKnown: false,
  lastMeasureAt: null,
  lastCam: null,
  camFresh: false,
  camAgeMs: 0,
  lastCamError: null,
  lastCamFailedAt: 0,
  undoStack: [],
  boundName: null,
  boundExe: null,
  lastBoundExe: null,
  freezeReason: null,
  gameBright: getSetting("gameBright", "0") === "1",
  // v5.1/F2: boost artık varsayılan KAPALI (fallback "0"). Kullanıcı daha
  // önce açtıysa "1" kaydı korunur; yeni kurulumda hiçbir otomatik boost
  // yazılmaz.
  boostWrote: false,
  boostPrev: null,
  lastWrittenBrightness: null,
  boostExe: null,
  boostRestorePending: false,
  browserVideo: false,
  diag: null,
  audits: [],
  auditGate: getSetting("auditGate", "1") === "1",
  lastGateWarn: "",
  risk: null,
  licensePro: false,
  nightLightOn: null,
  licenseStatus: null,
  licenseError: null,
  monitors: [],
  monitorSel: null,
  monitorCtrlEnabled: false,
  lastAppliedByMonitor: {},
  monitorFailed: [],
  hdrOn: false,
  light: { text: "-", title: "", sub: "-", dot: "" },
  targetPct: null,
  desiredBase: null,
  lowPower: false,
  idleDimmed: false,
  lastForegroundExe: null,
  calibHint: "Öğrenilen tercih: henüz gözlem yok",
  histLines: [],
  logUndo: null,
  logClearing: false,
  stats: null,
  notifyReady: false,
};

// ---------- view kancaları ----------

export interface ViewHooks {
  log(msg: string, level: Level): void;
  render(): void;
  /** Profil editörü yalnız açıkça yeniden çizilir (yazmayı silmemek için). */
  renderEditor(): void;
  /**
   * Uygulama listeleri (engelli/izinli) yalnız kurulumda çiziliyordu; kod
   * onları programatik değiştirdiğinde ekranda eski etiketler kalıyordu
   * ("geri getir" listeyi diske yazsa da boş görünüyordu). Bu kanca ikisini
   * de S'ten tazeler.
   */
  syncLists(): void;
}

const defaultHooks: ViewHooks = {
  log: (msg, level) => console.log(`[log/${level}] ${msg}`),
  render: () => undefined,
  renderEditor: () => undefined,
  syncLists: () => undefined,
};

let hooks: ViewHooks = defaultHooks;

export function setHooks(next: Partial<ViewHooks>): void {
  hooks = { ...hooks, ...next };
}

export function log(msg: string, level: Level = "info"): void {
  hooks.log(msg, level);
}

function render(): void {
  syncCamState();
  hooks.render();
  scheduleStateEmit();
}

function renderEditor(): void {
  hooks.renderEditor();
}

/** Uygulama listesi editörlerini S'ten tazeler (programatik değişiklik sonrası). */
function syncLists(): void {
  hooks.syncLists();
}

// ---------- flyout durum köprüsü ----------

/** ss:state emit sıklığı: her render sonrası en fazla 1 sn'de bir. */
const STATE_EMIT_MS = 1000;
let stateEmitTimer: number | null = null;
let stateEmitAt = 0;

/**
 * Flyout'a giden durum özeti. Emit hatası yutulur: flyout kapalıyken
 * (pencere yok) hata normaldir, log şişmemesi gerekir.
 */
function scheduleStateEmit(): void {
  if (stateEmitTimer !== null) return;
  const wait = Math.max(0, stateEmitAt + STATE_EMIT_MS - Date.now());
  stateEmitTimer = window.setTimeout(() => {
    stateEmitTimer = null;
    stateEmitAt = Date.now();
    void emit("ss:state", {
      // Bilinmeyen parlaklık 0 olarak UYDURULMAZ: null = "henüz okunmadı".
      // Gerçek 0 (ör. ekran kapalı) korunur; ayrım `brightKnown` ile yapılır.
      brightness: S.brightKnown ? Math.round(S.lastAppliedBright) : null,
      target: S.targetPct !== null ? Math.round(S.targetPct) : null,
      theme: S.appliedKey ? S.appliedKey.split("|")[0] : null,
      mode: S.mode,
      pausedUntil: S.pauseUntil,
      licensed: S.licensePro,
      hdr: S.hdrOn,
      locked: S.locked,
      // Dondurma nedeni flyout'ta yalnız `data-freeze` etiketi değil, gerçek
      // metin olarak da görünür. "uygulama: <exe>" / "tam ekran (<exe>)" /
      // "ekran kilitli" ayrımını değiştirmeden taşırız; sınıflandırma flyout'ta
      // aynı `isGenuineMediaApp` kapısıyla yapılır (keyfi exe "oyun" sayılmaz).
      freezeReason: S.freezeReason,
      // Oyun/video parlaklığı açıksa flyout "dokunmuyor" gibi yanlış bir söz
      // vermez; yalnız seçenek açıkken "%100'e ayarlanabilir" der.
      gameBright: S.gameBright,
      // 5.1.2: kanıt ve %100 sahipliği ayrı alanlar. Flyout %100'ü yalnız
      // `browserBoost100` (bizim yazdığımız + doğrulanmış onay) ile söyler;
      // kanıt tek başına "videosu algılandı" demektir, %100 demez.
      browserVideo: S.browserVideo === true,
      browserBoost100:
        S.boostWrote &&
        isBrowserVideoExe(S.boostExe ?? "") &&
        S.lastWrittenBrightness === 100,
      dayOff: S.pauseKind === "day" && pauseActive(S.pauseUntil, Date.now()),
      // v3.4/C2: tepsi menüsündeki sarılaştırma işaretleri bu alanlardan
      // beslenir. Alan yoksa tepsi işarete dokunmaz — yalan söylemesin.
      warmMode: S.warmMode,
      warmPercent: S.warmPercent,
      // Tazelik: flyout yalnız kısa bir not basar; karar taze örneğe dayanır.
      camFresh: S.camFresh,
      camAgeMs: S.lastCam ? Math.max(0, Date.now() - S.lastCam.at) : null,
      lastCamError: S.lastCamError,
    }).catch(() => undefined);
  }, wait);
}

// ---------- küçük yardımcılar ----------

// duzeltme v2.2 (D): toast'a düşen hatalar 3 sn içinde aynı mesajla
// tekrar gelmez (spam koruması). Yalnız hata toast'larında kullanılır.
const errToastAt = new Map<string, number>();

function toastErrOnce(msg: string, detail?: string): void {
  const now = Date.now();
  const last = errToastAt.get(msg) ?? 0;
  if (now - last < 3000) return;
  errToastAt.set(msg, now);
  toast.err(msg, detail ? { detail } : undefined);
}

/**
 * duzeltme v2.2: busy toast'u hata durumunda "ok" görünmeden kapatmak için
 * toast.ts'in Esc sözleşmesini kullanır (Esc en üstteki görünür toast'u
 * kapatır). toast.ts değiştirilmeden tek yol bu.
 */
function closeTopToast(): void {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
}

/** Kamera seviyesi/ton etiketleri → insan dilinde (sözlük: bright/cool…). */
const LEVEL_TR: Record<string, string> = {
  bright: "parlak",
  dim: "loş",
  dark: "karanlık",
  normal: "normal",
  unknown: "bilinmiyor",
};
const TONE_TR: Record<string, string> = {
  cool: "soğuk",
  warm: "sıcak",
  neutral: "nötr",
  unknown: "bilinmiyor",
};

function levelTr(level: string): string {
  return LEVEL_TR[level] ?? level;
}

function toneTr(tone: string): string {
  return TONE_TR[tone] ?? tone;
}

/** Saat:dkika → "21:04" (her zaman iki hane; jargon metinlerinde kullanılır). */
function hhmm(hour: number, minute: number): string {
  const h = Number.isFinite(hour) ? ((Math.trunc(hour) % 24) + 24) % 24 : 0;
  const m = Number.isFinite(minute) ? ((Math.trunc(minute) % 60) + 60) % 60 : 0;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function activeProfile(): Profile | null {
  return S.profiles.find((p) => p.id === S.activeId) ?? null;
}

/** Yerel saat + ofset (`2026-10-27T14:32:05+03:00`) — UTC damga teşhisi
 *  zorlaştırıyordu (PLAN-v3 §2/A7). RFC3339, `stats.rs` aynı şekilde okur. */
function localIso(d: Date): string {
  const pad = (n: number): string => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`
  );
}

async function diskLog(
  note: string,
  desired: number,
  applied: number,
  theme: string,
  level = "-",
  tone = "-",
  read: number | null = null,
  written: number | null = null,
  /** v2.9: karar verilen ama HENÜZ uygulanmamış tema (`theme` = uygulanmış).
   *  Eskiden iki farklı şey aynı `theme=` alanına yazılıyordu: normal turda
   *  "karar", donmuş turda "uygulanmış". 21:33'te `catppuccin` yazıp 21:34'te
   *  `zenburn` yazması teşhisi imkânsız kılıyordu (dwell dolmadığı için
   *  uygulanmamıştı). Artık: `theme=` daima uygulanmış, `want=` karar. */
  want: string | null = null,
): Promise<void> {
  const extra =
    (read === null ? "" : ` | read=${read}`) +
    (written === null ? "" : ` | written=${written}`) +
    (want === null ? "" : ` | want=${want}`);
  const line = `${localIso(new Date())} | source=${S.mode}/${S.source} | level=${level} | tone=${tone} | desired=${desired}${extra} | applied=${applied} | theme=${theme} | note=${note}`;
  await invoke("log_tick", { line }).catch((e) => console.warn("diskLog:", e));
}

export async function foregroundExe(): Promise<string | null> {
  return await invoke<string | null>("foreground_exe").catch(() => null);
}

// ---------- stabilite (g): zamana bağlı duraklatma ----------

export function isPaused(): boolean {
  if (S.pauseUntil === null) return false;
  if (!pauseActive(S.pauseUntil, Date.now())) {
    // Süre dolduysa duraklatma kendiliğinden biter ve kalıcı kayıt temizlenir.
    S.pauseUntil = null;
    S.pauseKind = null;
    clearStoredPause();
    render();
    return false;
  }
  return true;
}

export function pauseRemainingMs(): number {
  return S.pauseUntil === null ? 0 : Math.max(0, S.pauseUntil - Date.now());
}

/** "47 dk" / "3 sa 12 dk" gibi kalan süre metni. */
export function pauseRemainingText(): string {
  const totalMin = Math.max(1, Math.round(pauseRemainingMs() / 60000));
  if (totalMin < 60) return `${totalMin} dk`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} sa` : `${h} sa ${m} dk`;
}

/**
 * "1 saat" düğmesi: yalnız saatlik duraklatmayı açar/kapar.
 * duzeltme v2.2 (madde 11): "Bugün" duraklatması etkinken bu düğme onu
 * iptal ETMEZ — ikisi ayrı durumlardır, yalnız kendi durumunu değiştirir.
 */
export function togglePauseHour(): void {
  const now = Date.now();
  if (S.pauseKind === "day" && pauseActive(S.pauseUntil, now)) {
    log("bugün kapatma etkin — saatlik duraklatma yok sayıldı", "warn");
    return;
  }
  if (S.pauseKind === "hour" && pauseActive(S.pauseUntil, now)) {
    clearPause("duraklatma bitti");
    return;
  }
  const until = now + HOUR_MS;
  S.pauseUntil = until;
  S.pauseKind = "hour";
  savePause("hour", until);
  log("1 saat duraklatıldı", "warn");
  // v2.8: duraklatma sessiz kalmasın — kullanıcı "neden dokunmuyor" diye
  // bakıyor. Geri alma düğmeli toast: tek tıkla geri dönüş.
  toast.action("Otomatik ayar 1 saat duraklatıldı", {
    action: { label: "Geri al", onAct: () => clearPause("duraklatma geri alındı") },
  });
  render();
}

/**
 * "Bugün" düğmesi: gece yarısına kadar duraklatır.
 * duzeltme v2.2 (madde 11): saatlik duraklatma etkinken bu düğme onu
 * iptal ETMEZ; kendi durumunu değiştirir.
 */
export function toggleDayOff(): void {
  const nowMs = Date.now();
  if (S.pauseKind === "hour" && pauseActive(S.pauseUntil, nowMs)) {
    log("saatlik duraklatma etkin — bugün kapatma yok sayıldı", "warn");
    return;
  }
  if (S.pauseKind === "day" && pauseActive(S.pauseUntil, nowMs)) {
    clearPause("bugün kapatma iptal edildi");
    return;
  }
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  S.pauseUntil = midnight.getTime();
  S.pauseKind = "day";
  savePause("day", S.pauseUntil);
  log("bugün kapatıldı — gece yarısına kadar dokunulmayacak", "warn");
  toast.action("Bugün için otomatik ayar kapalı", {
    detail: "Gece yarısına kadar dokunulmaz.",
    action: { label: "Geri al", onAct: () => clearPause("bugün kapatma geri alındı") },
  });
  render();
}

/**
 * Tepsi menüsünden süreli duraklatma ("30 dk").
 * Neden ayrı: `togglePauseHour` sabit 1 saate kilitli; menüde kullanıcının
 * seçtiği süre (30 dk vb.) geçerli olsun diye bitiş anı dışarıdan gelir.
 */
export function pauseFor(minutes: number): void {
  const mins = Math.max(1, Math.round(minutes));
  const until = Date.now() + mins * 60_000;
  S.pauseUntil = until;
  S.pauseKind = "hour";
  savePause("hour", until);
  log(`${mins} dk duraklatıldı`, "warn");
  toast.action(`Otomatik ayar ${mins} dk duraklatıldı`, {
    action: { label: "Geri al", onAct: () => resume() },
  });
  // Donanım yazımı burada yok: duraklatma "dokunma" demektir. Sıcak ton
  // kurtarma/yenileme bir sonraki güvenli turda yapılır.
  render();
}

/** Tepsi "Devam et": hem saatlik hem günlük duraklatmayı iptal eder. */
export function resume(): void {
  S.pauseKind = null;
  S.pauseUntil = null;
  clearStoredPause();
  log("duraklatma iptal edildi — otomatik ayar devam ediyor", "ok");
  // Pause kalkınca sıcak ton/parlaklık bir sonraki güvenli turda geri gelir.
  render();
}

export function clearPause(note: string): void {
  S.pauseUntil = null;
  S.pauseKind = null;
  clearStoredPause();
  log(note, "ok");
  render();
}

// ---------- sıcak ton ----------

/** Çapa tablosunda (ışık kaydırması olmadan) o dakikadaki şiddet. */
function warmBaseAt(minute: number): number {
  const t = Math.max(0, Math.min(1440, minute));
  for (let i = 0; i < WARM_ANCHORS.length - 1; i++) {
    const [m0, v0] = WARM_ANCHORS[i];
    const [m1, v1] = WARM_ANCHORS[i + 1];
    if (t >= m0 && t <= m1) {
      const ratio = (t - m0) / (m1 - m0);
      return v0 + ratio * (v1 - v0);
    }
  }
  return 0;
}

/**
 * Sıcak ton eğrisindeki bir sonraki "değer değişim" saati; bilinmiyorsa null.
 * panels bunu `#next-change` için "sonraki değişim: HH:MM" diye yazar.
 */
export function nextWarmthChange(now: Date = new Date()): Date | null {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const current = warmBaseAt(nowMin);
  for (const [m] of WARM_ANCHORS) {
    if (m <= nowMin) continue;
    if (Math.abs(warmBaseAt(m) - current) < 0.5) continue;
    const d = new Date(now);
    d.setHours(Math.floor(m / 60) % 24, m % 60, 0, 0);
    if (m >= 1440) d.setDate(d.getDate() + 1);
    return d;
  }
  return null;
}

/**
 * Saat + ışık seviyesine göre otomatik şiddet; `warmPercent` artık **tavan
 * değil şiddet** (PLAN-v3 §4.2/2): eğri ile çarpılır ve 3 puandan küçük
 * değişim gamma'ya yazılmaz (yazım disiplini, §4.2/4).
 * Hata durumunda sessizce 0 dönmez — null döner, çağıran mevcut şiddeti
 * korur ve hatayı bir kez loglar.
 */
let warmWarned = "";

async function autoWarmth(): Promise<number | null> {
  const now = new Date();
  try {
    // Bayat/sahte kamera verisi sıcak tona girmez. Taze örnek yoksa backend
    // `unknown` + `neutral` ile saat eğrisine düşer.
    const cam = freshCam();
    const raw = await invoke<number>("warmth_auto", {
      hour: now.getHours(),
      minute: now.getMinutes(),
      lightLevel: cam ? cam.level : "unknown",
      // PLAN-v3.4/C1: sıcak ışıklı odada ekranı ayrıca sarartmak "portakal
      // çorbası" yapar; backend tonu denge için kullanır. Taze kamera yoksa
      // nötr + unknown zaman eğrisidir.
      tone: cam ? cam.tone : "neutral",
    });
    warmWarned = "";
    return Math.max(0, Math.min(100, Number(raw) || 0));
  } catch (e) {
    const msg = String(e);
    if (warmWarned !== msg) {
      warmWarned = msg;
      log("sarılaştırma düzeyi hesaplanamadı, mevcut düzey korunuyor: " + msg, "warn");
    }
    return null;
  }
}

/**
 * v3.0: sıcak tonu **tüm destekli harici monitörlerin** kendi renk sıcaklığına
 * da yazar (DDC/CI VCP 0x0C). Pro kapısı backend'de; burada yalnız "gerek var
 * mı" kararı verilir.
 *
 * - Yalnız Pro + destekli (`ctSupported === true`) + HDR kapalı monitörler.
 * - Aynı Kelvin'e ikinci kez yazılmaz (DDC yazması yavaş, monitör OSD'si titrer).
 * - 10 dakikalık hız sınırı backend'de (`colortemp`), burada ayrıca tutulmaz.
 * - Hata yutulur: desteksiz monitör döngüyü durdurmamalı, yazılımsal gamma
 *   zaten çalışıyor.
 */
const monCtLast = new Map<string, number>();

export async function applyMonitorColorTemp(warmth: number): Promise<void> {
  if (!S.licensePro) return;
  const kelvin = warmthToKelvin(warmth);
  for (const m of S.monitors) {
    if (m.info.is_internal || m.ctSupported !== true || m.hdr) continue;
    if (monCtLast.get(m.info.id) === kelvin) continue;
    try {
      const outcome = await invoke<KelvinOutcome>("monitor_set_color_temp", {
        device: m.info.id,
        kelvin,
      });
      const d = kelvinDecision(outcome, kelvin, false);
      // v5.1/F4: yalnız gerçekten yazılan/oturmuş sonuç önbelleğe girer.
      // Deferred/unsupported/failed önbelleklenmez → doğal kadansla yeniden
      // denenir. `cache` komut edilen hedeftir: quantize edilmiş gerçekleşen
      // değer yazılsaydı aynı istek her turda "imkânsız" diye tekrar giderdi.
      if (d.cache !== null) monCtLast.set(m.info.id, d.cache);
      if (d.hw) {
        log(`${d.note}: ${m.info.id}`, d.tone);
      } else {
        // Tek satır: monitör başına her turda değil, yalnız durum değişince.
        const key = `monCt:${m.info.id}:${outcome.status}`;
        if (S.lastGateWarn !== key) {
          S.lastGateWarn = key;
          log(`${d.note} (${m.info.id})`, d.tone);
        }
      }
    } catch (e) {
      // Beklenmeyen/katı ret: tek satır, monitör başına ilk hatada.
      const key = "monCtErr:" + m.info.id;
      if (S.lastGateWarn !== key) {
        S.lastGateWarn = key;
        log(`monitör renk sıcaklığı yazılamadı (${m.info.id}): ${String(e)}`, "warn");
      }
    }
  }
}

/**
 * Sıcak tonu uygular. Dönen değer: yazım yolu hatasız tamamlandı mı?
 * `false` yalnız beklenmedik hata demektir; "off"/gece ışığı/aynı değer gibi
 * bilinçli yazmama yolları `true` sayılır (tekrar denemek anlamsız).
 */
export async function applyWarmth(force = false): Promise<boolean> {
  try {
    syncCamState();
    if (S.warmMode === "off") {
      await invoke("gamma_restore");
      S.lastWarmApplied = 0;
      // Monitör de nötre dönsün; yoksa "kapattım ama ekran sarı" kalır.
      await applyMonitorColorTemp(0);
      return true;
    }
    // Windows gece ışığı açıksa kendi rampaımızı yazmayız: iki katman üst
    // üste binerse ekran iki kez sararır. Önce bizim rampayı geri al.
    if (S.nightLightOn === true) {
      if (S.lastWarmApplied !== 0) {
        await invoke("gamma_restore").catch(() => undefined);
        S.lastWarmApplied = 0;
        log(
          "gece ışığı açık — kendi sıcak tonumuz kapatıldı (çifte sararma olmasın)",
          "warn",
        );
      }
      return true;
    }
    let percent: number | null;
    if (S.warmMode === "fixed") {
      percent = S.warmPercent;
    } else {
      const auto = await autoWarmth();
      // İki eksen çarpımsal: eğri × kullanıcı şiddeti.
      percent = auto === null ? null : (auto * S.warmPercent) / 100;
      // v3.5 (A4): medya oynatılıyorsa sarılığı 7 puan düşür. Neden: video
      // izlerken renk sadakati önemli; sarartmak sahnenin beyaz dengesini
      // bozuyor. Yalnız otomatik kipte ve HDR kapalıyken.
      if (
        percent !== null &&
        !S.hdrOn &&
        getSetting("mediaWarmth", "1") === "1" &&
        isMediaApp(S.lastForegroundExe ?? "")
      ) {
        percent = Math.max(0, percent - 7);
      }
    }
    // stabilite (d): hesaplanamadıysa son uygulanan şiddet korunur.
    let value = Math.round(percent === null ? (S.lastWarmApplied ?? S.warmPercent) : percent);
    // PLAN-v3.4/C2 hız sınırı: otomatik kipte hedef tur başına en fazla 6
    // puan kayar. Neden: ton/ışık ölçümü değişince 20+ puanlık zıplama
    // gözle "ekran aniden sarardı" diye görülüyordu. İlk yazmada (null) sınır
    // yok; elle seçim yolları `force=true` ile anında uygular.
    if (S.warmMode === "auto" && !force && S.lastWarmApplied !== null) {
      const delta = Math.max(-6, Math.min(6, value - S.lastWarmApplied));
      value = S.lastWarmApplied + delta;
    }
    // Monitör katmanı gamma eşiğinden bağımsız: harici ekranın kendi ayarı
    // 3 puanlık yazılımsal farktan etkilenmesin (DDC yazması pahalı).
    await applyMonitorColorTemp(value);
    if (!force && S.lastWarmApplied !== null && Math.abs(value - S.lastWarmApplied) < 3) return true;
    await invoke("gamma_set_warmth", { percent: value });
    S.lastWarmApplied = value;
    // v2.5: sürücü rampayı sessizce reddedebiliyor (SetDeviceGammaRamp sezgisi).
    // Yazımdan hemen sonra geri okuruz; fark büyükse kullanıcıya görünür olsun.
    const check = await invoke<[number, number]>("gamma_verify_warmth", { percent: value })
      .catch(() => null);
    if (check) {
      const [want, got] = check;
      S.warmthDrift = want - got;
      if (Math.abs(want - got) > 4) {
        log(
          `sıcak ton sürücüde tutmadı: warmth=${value} beklenen mavi=%${want} okunan=%${got}`,
          "warn",
        );
      }
    }
    return true;
  } catch (e) {
    log("ekran sarılaştırılamadı: " + String(e), "bad");
    // duzeltme v2.2 (D): sıcaklık uygulanamadıysa hata toast'u — tek sefer.
    toastErrOnce("Ekran sarılaştırılamadı", String(e));
    return false;
  }
}

/** Kelvin → hızlı sarılık yüzdesi (6500 K = %0, 2500 K = %60). */
function kelvinToPercent(kelvin: number): number {
  return Math.max(0, Math.min(60, Math.round(((6500 - kelvin) / 4000) * 60)));
}

/**
 * duzeltme v2.2 (E): Kelvin uygula. Yalnız harici + destekli monitörde
 * monitörün kendi ayarıyla yazılır; hata/desteksizlikte sessizce yazılımsal
 * yola (hızlı sarılık) düşer.
 */
export async function applyKelvin(kelvin: number): Promise<void> {
  const k = Math.max(2500, Math.min(6500, Math.round(kelvin / 100) * 100));
  S.warmKelvin = k;
  setSetting("warmKelvin", String(k));
  const sel = S.monitorSel ? S.monitors.find((m) => m.info.id === S.monitorSel) : null;
  const target =
    (sel && !sel.info.is_internal && sel.ctSupported === true ? sel : null) ??
    S.monitors.find((m) => !m.info.is_internal && m.ctSupported === true) ??
    null;
  if (target && !S.hdrOn) {
    try {
      const outcome = await invoke<KelvinOutcome>("monitor_set_color_temp", {
        device: target.info.id,
        kelvin: k,
      });
      const d = kelvinDecision(outcome, k, true);
      if (d.cache !== null) monCtLast.set(target.info.id, d.cache);
      if (d.hw) {
        // v5.1/F4: "yazıldı/oturdu" ancak burada. Sürücü kabulü doğrulanmış
        // readback değildir; metin bunu iddia etmez. Soft skip (deferred)
        // buraya düşmez, yazılımsal yedeğe iner.
        S.warmKelvinHw = true;
        log(`${d.note}: ${target.info.id}`, d.tone);
        render();
        return;
      }
      log(`${d.note}: ${target.info.id}`, d.tone);
    } catch (e) {
      log(`monitör renk sıcaklığı yazılamadı (${target.info.id}): ${String(e)}; yazılımsal sıcak ton kullanıldı`, "warn");
    }
  }
  S.warmKelvinHw = false;
  setWarmPercent(kelvinToPercent(k));
}

export function setWarmMode(v: WarmMode): void {
  S.warmMode = v;
  setSetting("warmMode", v);
  log("ekranı sarılaştırma: " + WARM_MODE_LABEL[v]);
  // Elle seçim açık niyettir: bekleyen açılış/uyanış kurtarması tekrar yazmasın.
  warmthRecoveryPending = false;
  void applyWarmth(true);
  render();
}

export function setWarmPercent(v: number): void {
  S.warmPercent = Math.max(0, Math.min(100, Math.round(v)));
  setSetting("warmPercent", String(S.warmPercent));
  // Elle şiddet seçimi: bekleyen kurtarma aynı değeri tekrar yazmasın.
  warmthRecoveryPending = false;
  void applyWarmth(true);
  render();
}

// ---------- okuma / animasyon ----------

/** Okuma profili: sakin tema + düşük tavan + animasyon kapalı + sıcak ton. */
export async function toggleReading(): Promise<void> {
  S.readingMode = !S.readingMode;
  setSetting("readingMode", S.readingMode ? "1" : "0");
  try {
    if (S.readingMode) {
      // duzeltme v2.2 (madde 2): önceki tema/sarılık/animasyon saklanır;
      // kapanışta hepsi geri yüklenir (eskiden yalnız sarılık kipi dönüyordu).
      S.readingPrev = {
        warm: S.warmMode,
        themeKey: S.appliedKey,
        animations: S.animations,
      };
      S.warmMode = "fixed";
      setSetting("warmMode", "fixed");
      await applyWarmth();
      await pickTheme("ss-dusk", "dark", { learn: false });
      await setAnimations(false, true);
      log("okuma profili: sıcak sakin tema, düşük tavan, animasyon kapalı", "ok");
      toast.info("Okuma profili açıldı");
    } else {
      const prev = S.readingPrev;
      S.readingPrev = null;
      S.warmMode = prev?.warm ?? "auto";
      setSetting("warmMode", S.warmMode);
      await applyWarmth();
      if (prev?.themeKey) {
        const [name, mode] = prev.themeKey.split("|");
        if (name) await writeTheme(name, mode || null);
      }
      if (prev) await setAnimations(prev.animations, true);
      log("okuma profili kapandı", "ok");
      toast.info("Okuma profili kapandı");
    }
  } catch (e) {
    log("okuma profili değişmedi: " + String(e), "bad");
  }
  render();
}

export async function setAnimations(enabled: boolean, quiet = false): Promise<void> {
  S.animations = enabled;
  setSetting("animations", enabled ? "1" : "0");
  try {
    await invoke("animations_set", { enabled });
    if (!quiet) log(enabled ? "animasyonlar açık" : "animasyonlar kapalı", "ok");
  } catch (e) {
    log("animasyon ayarı değişmedi: " + String(e), "bad");
  }
  render();
}

// ---------- tema + risk + kontrast ----------

/**
 * v5.1/F4 fix: tema yazımları **gerçek invoke** sırasında FIFO'ya alınır.
 * Yalnız onay (`.then`) sırasını değil, diske giden yazımların sırasını da
 * garanti eder: `spawn_blocking` havuzu Rust kilidini FIFO almadığı için eski
 * bir yazım yeni seçimden sonra commit edebiliyordu.
 *
 * - Kuyruk reddedilen yazımdan sonra da yaşar; eski hata sonrakini bozmaz.
 * - `appliedKey`/`lastThemeAt` yalnız başarılı yazımdan sonra güncellenir.
 * - `themeAckSeq`, `refresh()`'in bayat `theme_get` okumasını ayırt eder.
 */
let themeQueue: Promise<unknown> = Promise.resolve();
let themeWriteSeq = 0;
let themeAckSeq = 0;

function writeTheme(name: string, mode: string | null): Promise<void> {
  const key = `${name}|${mode ?? ""}`;
  const seq = ++themeWriteSeq;
  const run = themeQueue.then(() => invoke("theme_set", { name, mode }));
  // Hata yutulur: kuyruk zinciri kopmaz, sonraki yazım yine sıraya girer.
  themeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run.then(() => {
    if (seq < themeAckSeq) return; // daha yeni onay zaten kazandı
    themeAckSeq = seq;
    S.appliedKey = key;
    S.lastThemeAt = Date.now();
  });
}

async function pushUndo(currentName: string, currentValue: number): Promise<void> {
  const [, tmode] = await invoke<[string, string | null]>("theme_get").catch(
    () => [currentName, ""] as [string, string],
  );
  S.undoStack.push({ name: currentName, mode: tmode ?? "", value: currentValue });
  if (S.undoStack.length > UNDO_DEPTH) S.undoStack.shift();
  render();
}

export async function pickTheme(
  name: string,
  themeMode: string,
  opts: { learn?: boolean } = {},
): Promise<void> {
  try {
    const current = await invoke<number>("brightness_get");
    // stabilite: appliedKey yoksa (soğuk açılış) geri alınacak tema yoktur -
    // pushUndo aynı temaya dönen anlamsız kayıt yazmasın.
    if (S.appliedKey) {
      await pushUndo(S.appliedKey.split("|")[0], current);
    }
    await writeTheme(name, themeMode);
    S.pendingKey = null;
    S.pendingCount = 0;
    S.lastPendingNote = null;
    // `learn: false` — okuma profili gibi geçici kip kullanıcı tema tercihi
    // DEĞİLDİR. Öğrenilirse akşam açılan okuma profili (`ss-dusk`) sonradan
    // `pref_get` ile sahnenin `ss-night` kararını ezip kalıcı hale gelirdi.
    if (opts.learn !== false) {
      const cam = freshCam();
      const light = cam ? lightKey(cam.level, cam.tone) : "unknown";
      await invoke("pref_learn", { hour: new Date().getHours(), light, name, mode: themeMode });
    }
    log(`elle tema: ${name} (${themeMode})`, "ok");
    // stabilite (c): elle tema seçimi parlaklık kalibrasyonunu KİRLETMEZ —
    // learnBrightness burada çağrılmaz; kalibrasyon yalnız bilinçli parlaklık
    // düzeltmelerinden (ofset düğmeleri) öğrenilir.
    await refresh();
  } catch (e) {
    log("tema değişmedi: " + String(e), "bad");
  }
}

export async function undo(): Promise<void> {
  // Log temizlemesinin geri alma anahtarı tema/sahne geçmişini GÖLGELemez.
  // Log geri alması kendi toast'ındaki tek kullanımlık token ile yürür
  // (`clearLogs` → `toast.action` → `restoreLogs(token)`; `main.ts` bağlar).
  // Böylece genel "Geri al" her zaman en son tema değişikliğini geri alır.
  const prev = S.undoStack.pop();
  render();
  if (!prev) {
    log("geri alınacak değişiklik yok", "warn");
    return;
  }
  try {
    await writeTheme(prev.name, prev.mode || null);
    await invoke("brightness_set", { value: Math.round(prev.value) });
    S.lastWritten = { value: Math.round(prev.value), at: Date.now() };
    S.pendingKey = null;
    S.pendingCount = 0;
    log(`geri alındı: ${prev.name}`, "ok");
    await refresh();
  } catch (e) {
    log("geri alınamadı: " + String(e), "bad");
  }
}

/** Temanin olculmus kontrast raporu; olcusulmemisse null. */
function findAudit(name: string, themeMode: string | null): AuditReport | null {
  const norm = name.toLowerCase();
  const mine = S.audits.filter((r) => r.name.toLowerCase() === norm);
  if (mine.length === 0) return null;
  const want = themeMode === "light" ? "light" : "dark";
  return mine.find((r) => r.mode === want) ?? mine[0];
}

/** Okunaksız çıkan tema otomatik seçimde uygulanmaz (anahtar açıkken). */
function gateReason(name: string, themeMode: string): string | null {
  if (!S.auditGate) return null;
  const rep = findAudit(name, themeMode);
  return rep && rep.verdict === "FAIL" ? `metin/zemin oranı ${rep.text_on_bg}:1 — okunaksız` : null;
}

export async function loadAudit(): Promise<void> {
  // v2.8.1: "Yeniden ölç" sessizdi — veri aynıysa render önbelleği listeyi
  // yeniden çizmiyor, kullanıcı "buton çalışmıyor" sanıyordu. Artık döner
  // simge + sonuç toast'ı var; ölçüm gerçekten diske gidip yeniden okur.
  const busy = toast.busy("Kontrast ölçülüyor");
  try {
    const rows = await invoke<AuditReport[]>("contrast_audit");
    S.audits = Array.isArray(rows) ? rows : [];
    const bad = S.audits.filter((r) => r.verdict === "FAIL").length;
    busy.done(
      S.audits.length === 0
        ? "Ölçülecek tema dosyası yok"
        : `${S.audits.length} tema ölçüldü${bad > 0 ? ` · ${bad} okunaksız` : " · hepsi okunur"}`,
    );
  } catch (e) {
    S.audits = [];
    log("kontrast denetimi okunamadı: " + String(e), "bad");
    toast.err("Kontrast ölçülemedi", { detail: String(e) });
    render();
    return;
  }
  render();
}

/**
 * v2.10: sistem tanılaması — "bir şey çalışmıyorsa neden".
 *
 * Sıcak ton şiddeti: uygulamanın ŞU AN kullandığı değer geçirilir ki test
 * görünür bir değişiklik yapmasın. `off` kipinde 0 geçilir; backend bu
 * durumda gamma rampası **yazmaz** (kalibrasyonu ezmemek için).
 */
export async function runDiagnostics(): Promise<void> {
  const busy = toast.busy("Sistem kontrol ediliyor");
  try {
    // `lastWarmApplied` açılışta null; ilk tur çalışmadan tanılama açılırsa
    // "sıcak ton kapalı" diyordu — oysa kip `auto` ve birazdan uygulanacak.
    // Burada **yazmadan** uygulanacak değeri hesaplıyoruz (tanılama kalibrasyonu
    // ezmemeli; kural: raporda görünen değer, uygulamanın kullanacağı değer).
    let warmth = 0;
    if (S.warmMode !== "off") {
      if (S.lastWarmApplied && S.lastWarmApplied > 0) {
        warmth = S.lastWarmApplied;
      } else if (S.warmMode === "fixed") {
        warmth = S.warmPercent;
      } else {
        const auto = await autoWarmth();
        warmth = Math.round(((auto ?? S.warmPercent) * S.warmPercent) / 100);
      }
    }
    warmth = Math.max(0, Math.min(100, Math.round(warmth)));
    const report = await invoke<DiagReport>("diagnose", { warmth });
    S.diag = report;
    const checks = report.checks ?? [];
    const bad = checks.filter((c) => c.status === "bad").length;
    const warn = checks.filter((c) => c.status === "warn").length;
    busy.done(
      bad > 0
        ? `${bad} sorun bulundu${warn > 0 ? ` · ${warn} uyarı` : ""}`
        : warn > 0
          ? `${warn} uyarı — çalışmayan yok`
          : `${checks.length} kontrolün hepsi sağlam`,
    );
    log(`sistem kontrolü: ${bad} sorun, ${warn} uyarı`, bad > 0 ? "bad" : "ok");
  } catch (e) {
    S.diag = null;
    log("sistem kontrolü yapılamadı: " + String(e), "bad");
    toast.err("Sistem kontrolü yapılamadı", { detail: String(e) });
    render();
    return;
  }
  render();
}

/** Tanılama raporunu düz metne çevirir (panoya kopyalanır, destek için). */
export function diagReportText(): string {
  if (!S.diag) return "";
  const icon = (s: string) => (s === "ok" ? "[ok]" : s === "warn" ? "[uyarı]" : "[SORUN]");
  const lines = [
    `smart-screen ${S.diag.version} · ${S.diag.os}`,
    `tarih: ${localIso(new Date())}`,
    "",
    ...S.diag.checks.map((c) =>
      `${icon(c.status)} ${c.label}: ${c.detail}${c.hint ? ` — ${c.hint}` : ""}`,
    ),
    "",
    `tema: ${S.appliedKey ?? "-"} · öğrenilen: ${S.calibHint || "-"}`,
  ];
  return lines.join("\n");
}

/**
 * v2.11: günlük dosyasını varsayılan editörde açar. "Raporu kopyala"nın
 * yanına konur: kullanıcı `~/.config/opencode` yolunu elle aramasın.
 * Backend dosya yoksa klasörü açar ve açtığı yolu döndürür.
 */
export async function openLogFile(): Promise<void> {
  try {
    const path = await invoke<string>("open_log");
    toast.ok("Günlük açıldı", { detail: path });
    log("günlük dosyası açıldı", "ok");
  } catch (e) {
    log("günlük dosyası açılamadı: " + String(e), "bad");
    toast.err("Günlük açılamadı", { detail: String(e) });
  }
}

export function setGate(v: boolean): void {
  S.auditGate = v;
  setSetting("auditGate", v ? "1" : "0");
  S.lastGateWarn = "";
  log(
    v
      ? "okunaksız temalar otomatik seçimde uygulanmaz"
      : "okunaksız temalar da otomatik seçime girebilir",
    "ok",
  );
  render();
}

/**
 * v2.8: oyun/video sırasında %100 parlaklık anahtarı.
 * Kapatınca boost geri alınır (oyun sürüyorsa bile) — anahtar "şu an"ı
 * değiştirir, sadece gelecek turları değil.
 *
 * v5.1/F2: geri yazım doğrudan `brightness_set` DEĞİL; `gameBoostOff` aynı
 * korunan yoldan geçer (kilit/duraklatma/dondurma → ertele, sonra mutabakat).
 */
export function setGameBright(v: boolean): void {
  S.gameBright = v;
  setSetting("gameBright", v ? "1" : "0");
  if (v) {
    // Yeniden açmak bekleyen "kapat" niyetini iptal eder: kullanıcı son
    // kararını verdi, eski geri yazım kuyruğu çalışmasın.
    boostUserIntent = false;
    S.boostRestorePending = false;
    log("oyun/video sırasında parlaklık %100'e çıkabilir (yalnız tanınmış medya/oyun)", "ok");
  } else {
    // Açık niyet: güvenliyse hemen geri al; kilit/duraklatma/başka korunan
    // uygulama varsa ertele (yazma yok).
    requestBoostRestore();
    log("oyun/video parlaklığı kapalı — açık boost güvenli olduğunda geri alınır", "ok");
  }
  render();
}

export async function updateRisk(name: string, themeMode: string | null): Promise<void> {
  const rep = findAudit(name, themeMode);
  const risky = rep ? rep.verdict === "FAIL" : isRiskyName(name);
  if (!risky) {
    S.risk = null;
    render();
    return;
  }
  let fixLabel = "Güvenli temaya dön";
  try {
    const [target] = await invoke<[string, string, number]>("decide_target", {
      hour: new Date().getHours(),
      source: S.source,
    });
    fixLabel = `Dön: ${target}`;
  } catch {
    /* düğme genel etiketle kalır */
  }
  S.risk = {
    name,
    text: rep
      ? `${name}: metin/zemin oranı ${rep.text_on_bg}:1 — okunaksız, gözü yorar.`
      : `${name} yüksek kontrastlı — gece göz yorar.`,
    fixLabel,
  };
  render();
}

/** Riskli dış tema adları (catalog.ts RISKY ile aynı aile). */
function isRiskyName(name: string): boolean {
  return ["synthwave84", "matrix", "nightowl", "cobalt2", "dracula", "aura"].includes(
    name.toLowerCase(),
  );
}

export async function fixRisk(): Promise<void> {
  try {
    const now = new Date();
    const cam = freshCam();
    const [n, m] = await invoke<[string, string]>("decide_target", {
      hour: now.getHours(),
      minute: now.getMinutes(),
      source: S.source,
      level: cam ? cam.level : "normal",
    });
    await pickTheme(n, m);
    S.risk = null;
    render();
  } catch (e) {
    log("güvenli temaya dönülemedi: " + String(e), "bad");
  }
}

// ---------- kalibrasyon ----------

/**
 * Bilinçli parlaklık düzeltmesi: öğrenme BURADAN çağrılır.
 * Elle tema seçimi bunu çağırmaz (stabilite c).
 *
 * v2.5: mutlak parlaklık değil, **hedefe göre delta** öğrenilir; aksi hâlde
 * öğrenilen ham değer yıllarca aynı kalıp sahne hedefini eziyordu
 * (PLAN-v3 §2/A4, §4.1/7).
 */
export async function learnBrightness(): Promise<void> {
  try {
    // Öğrenilen anahtar yalnız taze ölçümle kurulur; eski seviye/ton ya da
    // uydurma kamera verisi `pref_learn_bright`'e girmez.
    syncCamState();
    const cam = freshCam();
    if (cam === null) return;
    const current = await invoke<number>("brightness_get");
    const now = new Date();
    const hour = now.getHours();
    const light = lightKey(cam.level, cam.tone);
    const [, , base] = await invoke<[string, string, number]>("decide_target", {
      hour,
      minute: now.getMinutes(),
      source: S.source,
      level: cam.level,
    });
    const delta = learnDelta(current, base + S.offset);
    if (delta === null) return;
    await invoke("pref_learn_bright", { hour, light, delta });
    await showCalibration();
    // duzeltme v2.2 (D): kalibrasyon artık sessiz değil.
    toast.ok(`Parlaklık tercihi öğrenildi (${delta >= 0 ? "+" : ""}${delta})`);
  } catch {
    /* öğrenme sessizce atlanabilir */
  }
}

export async function showCalibration(): Promise<void> {
  try {
    syncCamState();
    const hour = new Date().getHours();
    const cam = freshCam();
    if (cam === null) {
      S.calibHint = "Öğrenilen tercih: taze ışık ölçümü yok";
      render();
      return;
    }
    const light = lightKey(cam.level, cam.tone);
    const got = await invoke<[number, number, number] | null>("pref_get_bright", { hour, light });
    S.calibHint = got
      ? `Öğrenilen tercih: ${got[0] >= 0 ? "+" : ""}${got[0]} puan (${got[1]} gözlem / ${got[2]} gün)${
          learnAllowed(got[1], got[2]) ? "" : " — 3 gün dolunca uygulanır"
        }`
      : "Öğrenilen tercih: henüz gözlem yok";
  } catch {
    /* gösterim atlanabilir */
  }
  render();
}

// ---------- ışık / pil / kamera ----------

function inSleepWindow(hour: number): boolean {
  return S.sleepStart <= S.sleepEnd
    ? hour >= S.sleepStart && hour < S.sleepEnd
    : hour >= S.sleepStart || hour < S.sleepEnd;
}

// duzeltme v2.2 (madde 3): gece tavanı (üst sınır) — istenen değer gece
// penceresinde bu sayının ÜSTÜNE çıkmaz. Okuma kipi de tavan koyar; ikisi
// birlikteyse düşük olan geçerlidir.
function comfortCap(hour: number, minute: number): number | null {
  const caps: number[] = [];
  if (inSleepWindow(hour)) {
    // 0 yalnız 00:00–01:30'da yazılabilir; dışında gerçek sonuç 1'e çekilir.
    caps.push(sleepCapFor(S.sleepCap, hour, minute));
  }
  if (S.readingMode) caps.push(45);
  return caps.length > 0 ? Math.min(...caps) : null;
}

/**
 * stabilite (e): kamera hatası yutulmaz. Başarısız deneme eski örneği taze
 * saymaz; eski `lastCam` yalnız görünür eski veri kalır. Kamera uyarısı
 * `light` dahil en fazla 10 dk'da bir satır üretir.
 */
let camWarnedAt: number | null = null;
const CAM_WARN_MS = 10 * 60_000;
/** Kamera `camLimit` kadansı; S.camFresh sync için son hesaplanan sınır. */
let activeCamLimitMs = AUTO_CAM_MS;

function warnCam(msg: string): void {
  const now = Date.now();
  if (camWarnedAt !== null && now - camWarnedAt < CAM_WARN_MS) return;
  camWarnedAt = now;
  log("kamera okunamadı: " + msg, "warn");
}

function syncCamState(now: number = Date.now(), cadenceMs: number = activeCamLimitMs): void {
  const at = S.lastCam?.at ?? null;
  S.camAgeMs = at === null ? 0 : sampleAge(at, now);
  if (at === null || !isFresh(at, now, cadenceMs)) S.camFresh = false;
}

function freshCam(now: number = Date.now()): CamSample | null {
  if (!S.camFresh || S.lastCam === null) return null;
  if (!isFresh(S.lastCam.at, now, activeCamLimitMs)) return null;
  return S.lastCam;
}

/** Parlaklık yazımı sürücü tarafından reddedilirse tek uyarı (spam yok). */
let brightWarned = "";

async function cameraSample(force: boolean, camLimit: number): Promise<CamSample | null> {
  const now = Date.now();
  const lastAt = S.lastCam?.at ?? 0;
  activeCamLimitMs = camLimit;

  // Sıradan akış paylaşılan kadansı kullanır; yalnız caller explicit measure
  // yolları `force=true` verir. Taze önbellek `expiry` / `failed attempt`
  // olana kadar geçerlidir. Başarısız denemeler ayrıca 30 sn korumalı.
  if (
    !force &&
    S.lastCam &&
    isFresh(lastAt, now, camLimit) &&
    (S.camFresh || S.lastCamFailedAt < lastAt)
  ) {
    S.camFresh = true;
    S.camAgeMs = sampleAge(lastAt, now);
    S.lastCamError = null;
    return S.lastCam;
  }

  if (!force && !shouldSample(false, lastAt, S.lastCamFailedAt, now, camLimit)) {
    S.camFresh = false;
    syncCamState(now, camLimit);
    return null;
  }

  try {
    const [lum, , rawLevel, rawTone] = await invoke<[number, number, string, string]>("light_sample");
    if (!Number.isFinite(lum)) throw new Error("kamera ölçümü sayısal değil");
    const at = Date.now();
    // Seviye histerezi Rust'ta: esik etrafındaki ±6 gürültü sahneyi oynatmaz.
    const level = await invoke<string>("decide_level", { prev: S.camLevel, lum }).catch(
      () => rawLevel,
    );
    S.camLevel = LEVEL_NAMES.includes(level as LightLevel) ? (level as LightLevel) : S.camLevel;
    S.camHistory.push({ tone: rawTone, at });
    if (S.camHistory.length > 5) S.camHistory.shift();
    // Ton: son üç örneğin medyanı — tek gürültülü kare tonu çevirmez.
    S.camTone = medianTone(S.camHistory.map((h) => h.tone));
    const sample: CamSample = { lum, level: S.camLevel, tone: S.camTone, at };
    S.lastCam = sample;
    S.camFresh = true;
    S.camAgeMs = 0;
    S.lastCamError = null;
    return sample;
  } catch (e) {
    const msg = String(e);
    // `lastCam.at`, eski örneğin zamanının değişmemesi için dokunulmaz.
    S.camFresh = false;
    S.lastCamError = msg;
    S.lastCamFailedAt = Date.now();
    syncCamState(Date.now(), camLimit);
    warnCam(msg);
    return null;
  }
}

/**
 * stabilite (f): `battery_status` hatası sessiz [100,true]'ya düşmez — pil
 * bilinmiyor kabul edilir, davranış muhafazakar kalır (kamera turu
 * kısaltılmaz, adım kısılmaz) ve hata bir kez loglanır.
 */
let batteryWarned = false;

async function readBattery(): Promise<{ pct: number; charging: boolean } | null> {
  try {
    const [pct, charging] = await invoke<[number, boolean]>("battery_status");
    batteryWarned = false;
    return { pct, charging };
  } catch (e) {
    if (!batteryWarned) {
      batteryWarned = true;
      log("pil bilgisi okunamadı — muhafazakar mod: " + String(e), "warn");
    }
    return null;
  }
}

// ---------- refresh + tick ----------

export async function refresh(
  current?: number | null,
  snapshotRev?: number,
): Promise<void> {
  try {
    // Revizyon: okuma uçuşurken kullanıcı yazdıysa bu sonuç bayattır.
    // - Okuma yoksa: `brightness_get` bitmeden `writeRev` değişirse uygulama.
    // - Tur öncesi anlık görüntü verildiyse (`snapshotRev`): yalnız o rev hâlâ
    //   güncelse uygula. Aksi halde daha yeni onaylanmış dış değer kazanır.
    const revBefore = writeRev;
    // null: tur okudu ama değer alamadı; eldeki varsayılanı ölçüm sayma.
    const bright = credibleBrightness(
      current === undefined ? await invoke<number | null>("brightness_get") : current,
    );
    const fresh =
      current === undefined
        ? writeRev === revBefore
        : snapshotRev !== undefined && snapshotRev === writeRev;
    if (bright !== null && fresh) {
      S.lastAppliedBright = bright;
      S.brightKnown = true;
    }
    // v5.1/F4 fix: okuma sırasında daha yeni bir yazım onaylandıysa bayat
    // `theme_get` sonucu `appliedKey`'i ezmez (disk ile UI çelişmesin).
    const ackBefore = themeAckSeq;
    const [name, themeMode] = await invoke<[string, string | null]>("theme_get");
    if (themeAckSeq === ackBefore) {
      S.appliedKey = `${name}|${themeMode ?? ""}`;
      void updateRisk(name, themeMode);
    }
  } catch (e) {
    console.error("refresh:", e);
    log("durum okunamadı: " + String(e), "bad");
  }
  render();
}

/**
 * duzeltme (md.9): flyout slider'ının yazdığı parlaklık ana duruma işlenir.
 * Böylece sonraki render/ss:state slider'ı eski değere geri çekmez; dakikalık
 * tur da yeni değeri taban alır. Aynı donanımı kullanan dahili panel için
 * ekstra okuma gerekmez.
 */
export function noteExternalBrightness(value: number): void {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  if (!Number.isFinite(v)) return;
  S.lastAppliedBright = v;
  S.brightKnown = true;
  // Flyout'tan gelen değişiklik BİZİM yazımımızdır: `lastWritten` güncellenmezse
  // döngü bunu "dış müdahale" sanıp 15 dk saygı penceresi açıyordu; kullanıcı
  // flyout'ta parlaklığı değiştirince otomasyon sessizce duruyordu.
  S.lastWritten = { value: v, at: Date.now() };
  // v5.1/F2: kullanıcı el attı — boost sahipliği biter, geri yazım iptal.
  // Aksi halde çıkışta onun değerini eski boost değeriyle ezerdik.
  writeRev += 1;
  // 5.1.2: tarayıcı videosu sürerken manuel müdahale, aynı medya oturumu
  // boyunca reboost'u bastırır (flash/iosyon yok). Oturum, kanıtın bitmesi /
  // tam ekrandan ya da tarayıcıdan çıkışla gerçek çıkışta temizlenir.
  // Bekleyen okuma sırasında gelirse de geçerli: `writeRev` yukarıda arttı,
  // uçuşan boost probe/writeRev kapısından zaten geçemez; bu bastırma bir
  // sonraki turda da korur.
  const foreNorm = (S.lastForegroundExe ?? "").trim().toLowerCase();
  // Pending probe hedefi ÖNCE gelir: ilk watch probe'u sırasında ön plan
  // hâlâ eski (ör. notepad.exe) görünebilir; bastırma, probe'un sorduğu
  // tarayıcıya yazılır — yoksa ilk tick o tarayıcıda manueli ezerdi.
  // Eski boost sahibi (boostExe) ve kanıtlı ön plan tarayıcısı yedeklerdir.
  const browserSessionExe =
    browserProbePendingExe !== null
      ? browserProbePendingExe
      : isBrowserVideoExe(S.boostExe ?? "")
        ? (S.boostExe as string)
        : S.browserVideo && isBrowserVideoExe(foreNorm)
          ? (S.lastForegroundExe as string)
          : null;
  if (browserSessionExe !== null) {
    browserBoostSuppressedExe = browserSessionExe.toLowerCase();
  }
  S.boostWrote = false;
  S.boostPrev = null;
  S.lastWrittenBrightness = null;
  S.boostExe = null;
  S.boostRestorePending = false;
  render();
}

/**
 * Global kısayoldan gelen parlaklık adımı (`Ctrl+Alt+↑/↓`, ±5).
 *
 * Neden: flyout penceresi kapalıyken parlaklığı değiştirmenin yolu yoktu.
 * Bu yol **öğrenilen tercihi (`S.offset`) değiştirmez** — kullanıcı bir
 * kısayola bastı diye kalibrasyon bozulmasın; yalnız o anki değer kaydırılır
 * ve `noteExternalBrightness` ile döngüye "bu bizim yazımız" bildirilir
 * (yoksa sonraki tur bunu dış müdahale sanıp 15 dk saygı penceresi açardı).
 */
export async function stepBrightness(delta: number, now?: Date): Promise<void> {
  const step = Math.round(delta);
  if (!Number.isFinite(step) || step === 0) return;
  // Açılışta `lastAppliedBright` 0'dır ama bu "ekran %0" demek değildir.
  // Bilinmeyen değerden adım atmayız: önce gerçek okuma; alamazsak yazma yok.
  if (!S.brightKnown) {
    // Revizyon okumadan ÖNCE: bekleyen okuma esnasında flyout/kısayol yazarsa
    // (`noteExternalBrightness`) bu sonuç bayattır; yeni değeri ezmez.
    const readRev = writeRev;
    const read = credibleBrightness(
      await invoke<number | null>("brightness_get").catch(() => null),
    );
    if (writeRev !== readRev) {
      log("kısayol: parlaklık okuması bayatladı — yazılmadı", "warn");
      return;
    }
    if (read === null) {
      log("kısayol: parlaklık okunamadı — yazılmadı", "warn");
      return;
    }
    S.lastAppliedBright = read;
    S.brightKnown = true;
  }
  const current = Math.round(S.lastAppliedBright);
  let next = Math.max(0, Math.min(100, current + step));
  // Gece penceresi (00:00–01:30) dışında 0'a inmek ekranı karartır; otomatik
  // yoldaki aynı kapı burada da geçerli. Saat, bekleyen okumadan SONRA okunur:
  // okuma sırasında pencere kapanmış olabilir.
  if (next === 0) {
    const at = now ?? new Date();
    const safe = sleepCapFor(0, at.getHours(), at.getMinutes());
    if (safe > 0) next = safe;
  }
  if (next === current) return;
  try {
    const writeRevBefore = writeRev;
    const verified = await invoke<number>("brightness_set", { value: next });
    // Onay beklerken daha yeni bir yazım olduysa bu onay bayattır.
    if (writeRev !== writeRevBefore) {
      log("kısayol: yazım onayı bayatladı — kayıt korundu", "warn");
      return;
    }
    // Geçersiz/eksik onayı "istenen değer" diye UYDURMA: 0 geçerli bir
    // onaydır, `null`/aralık dışı ise kayıt güncellenmez.
    const applied = credibleBrightness(verified);
    if (applied === null) {
      log("kısayol: parlaklık doğrulanamadı — kayıt güncellenmedi", "warn");
      return;
    }
    noteExternalBrightness(applied);
    log(`kısayol: parlaklık %${current} → %${applied}`, "ok");
  } catch (e) {
    log("kısayol parlaklığı yazılamadı: " + String(e), "bad");
  }
}

/**
 * Boşta dönüşü rampası: hedefe ~3,5 saniyede, 5 küçük adımla döner.
 *
 * Neden burada, `decide_brightness`'ta değil: tur dakikada bir çalışıyor.
 * Karar yoluna bırakılsa −25'lik boşta düşüşünden sonra kullanıcı ekrana
 * döndüğünde parlaklık dakikalarca düşük kalıyordu. Ani sıçrama da yok.
 *
 * Dönen değer son doğrulanan parlaklık; doğrulanan adım yoksa `null`.
 * Doğrulanan her adımda `lastWritten` güncellenir — dış müdahale sayılmaz.
 */
async function rampBrightnessTo(target: number, from: number): Promise<number | null> {
  const steps = rampSteps(from, target);
  if (steps.length === 0) return null;
  let last: number | null = null;
  for (let i = 0; i < steps.length; i++) {
    try {
      const verified = credibleBrightness(
        await invoke<number | null>("brightness_set", { value: steps[i] }),
      );
      if (verified === null) {
        log("boşta dönüş parlaklığı doğrulanamadı", "warn");
        return last;
      }
      last = verified;
      S.lastAppliedBright = last;
      S.brightKnown = true;
      S.lastWritten = { value: last, at: Date.now() };
      render();
    } catch (e) {
      log("boşta dönüş parlaklığı yazılamadı: " + String(e), "warn");
      return last;
    }
    if (i < steps.length - 1) {
      await new Promise((r) => setTimeout(r, IDLE_RAMP_MS));
    }
  }
  return last;
}

/**
 * stabilite (a): tur sürerken gelen istek tek "son istek" olarak kuyruğa
 * alınır; tur bitince bir kez koşar. Böylece iç içe turlar yarışmaz.
 */
let tickInFlight = false;
let tickQueued: TickReason | null = null;

export async function tick(reason: TickReason): Promise<void> {
  if (tickInFlight) {
    tickQueued = reason;
    return;
  }
  tickInFlight = true;
  try {
    await runTick(reason);
  } finally {
    tickInFlight = false;
    // Erken dönüşlerin kaçırdığı bekleyen kullanıcı niyeti burada tüketilir;
    // reconcile kapıları yazmadan erteler. Awaited: toggle tur sürerken
    // geldiyse tur bitmeden geri yazım tamamlanır (asılı %100 kalmaz).
    if (boostUserIntent && S.boostWrote && !boostBusy) {
      await consumeBoostIntent("anahtar kapandı");
    }
    if (tickQueued !== null) {
      const queued = tickQueued;
      tickQueued = null;
      void tick(queued);
    }
  }
}

/** stabilite (b): erken dönüşlerde birikmiş tema bekleme sayacı sıfırlanır. */
function resetPending(): void {
  S.pendingKey = null;
  S.pendingCount = 0;
  S.lastPendingNote = null;
}

/* ═══════════════ v2.8: oyun/video sırasında %100 ═══════════════
   Oyuna/videoya girerken ekran parlaklığı çoğu zaman yetmiyor; kullanıcı
   tam ekranı bırakıp parlaklık açmak zorunda kalıyordu. Burada donma
   kararı verilirken bir kez %100 yazılır, çıkışta ESKİ değere dönülür.

   v5.1/F2 — neden güvenli:
   - Varsayılan KAPALI; yalnız kullanıcı açıkça isterse (opt-in) yazılır.
   - Yalnız tanınmış video oynatıcı/oyun exe'sinde (`isGenuineMediaApp`).
     Tarayıcı, PDF ya da engel listesine eklenmiş keyfi bir uygulama tam
     ekran olsa bile boost almaz; allowlist boost uygunluğuna girmez.
   - Kilitli ekranda (lockapp.exe), uygulama kilidinde, duraklatmada ve
     dış müdahale saygı penceresinde ne boost ne geri yazım yapılır.
   - Geri yazım yalnız bizim yazdığımız değer readback toleransı içindeyse
     yapılır. Okuma geçici olarak başarısız olursa kurtarma verisi korunur.
   - `lastWritten` güncellenir; aksi halde kendi yazdığımız değeri "dış
     müdahale" sanıp 15 dk saygı penceresi açardık (v2.5 dersi).
   ═══════════════════════════════════════════════════════════════════ */

const GAME_BOOST_PCT = 100;

/** Geri dönüşün neden ertelendiğini bir kez loglamak için (spam yok). */
let boostDeferNote = "";
/** Boost yazım/geri yazımını sıraya sokan bayrak (tick + kullanıcı anahtarı). */
let boostBusy = false;
/** Kullanıcı anahtarı kapattı: sonraki güvenli noktada geri yazılsın. */
let boostUserIntent = false;
/** Kullanıcı el değiştirmesinin monoton sayacı (okuma yarışını yakalar). */
let writeRev = 0;
/** Tekrarlanan yazma hatasını 60 sn'de bir logla; toast bir kez. */
let boostFailAt = 0;
let boostFailToastShown = false;

/**
 * 5.1.2: manuel müdahale sonrası aynı tarayıcı medya oturumunda reboost
 * bastırması (exe, küçük harf). Gerçek çıkışta (kanıt bitti / tam ekran ya
 * da tarayıcı değişti) temizlenir — bkz. `freshBrowserEvidence` çağıranları.
 */
let browserBoostSuppressedExe: string | null = null;

/**
 * 5.1.2 regresyon kalkanı: bastırma gerçek çıkışla temizlenirken, çıkışın
 * İLK normal (pencere/serbest) turunda parlaklık YAZILMAZ — manuel değer
 * o turda korunur, sonraki turda otomasyon sorunsuz sürer (15 dk freeze
 * AÇILMAZ, saygı penceresi kullanılmaz). Yalnız aynı exe için bir tur.
 */
let browserExitGraceExe: string | null = null;

function clearBrowserSuppression(normExe: string): void {
  if (browserBoostSuppressedExe === normExe) {
    browserBoostSuppressedExe = null;
    browserExitGraceExe = normExe;
  }
}

/**
 * Backend `browser_video_active` probe'ları JS tarafında SERİdir: backend
 * eşzamanlı çağrılarda fail-closed davranır, bu yüzden kuyruk üst üste
 * binmeyi engeller. Her çağıranın sonucu kendi taze sonucudur (bayat paylaşım
 * yok); hata `false` sayılır, yalnız sıkı `true` kanıttır.
 */
let browserProbeChain: Promise<unknown> = Promise.resolve();

/**
 * Uçuşan probe'un hedef exe'si. Tur probe'u (`freshBrowserEvidence`) henüz
 * dönmeden `S.browserVideo` false kaldığı için manuel bastırma bunu da
 * görür: probe beklerken gelen `noteExternalBrightness` aynı oturumu
 * bastırır — kanıt sonra true dönse bile boost açılmaz. Hem tur hem watch
 * probe'u aynı `probeBrowserVideo`'dan geçtiği için ikisi de kapsanır.
 */
let browserProbePendingExe: string | null = null;
let browserProbeSeq = 0;

export function probeBrowserVideo(exe: string | null): Promise<boolean> {
  if (!isBrowserVideoExe(exe ?? "")) return Promise.resolve(false);
  const target = (exe as string).trim().toLowerCase().split(/[\\/]/).pop() ?? "";
  const mine = ++browserProbeSeq;
  browserProbePendingExe = target;
  const clearPending = (): void => {
    if (browserProbeSeq === mine) browserProbePendingExe = null;
  };
  const run = (): Promise<boolean> =>
    invoke<boolean>("browser_video_active", { exe: target })
      .then((v) => v === true)
      .catch(() => false);
  const p = browserProbeChain.then(run, run);
  browserProbeChain = p.then(clearPending, clearPending);
  return p;
}

/** Sabit-kip kapısı: global sabit kip ya da bağlı profilin sabit kipi boost açmaz. */
function browserFixedGate(bound: Profile | null): boolean {
  return (S.mode === "fixed" && bound === null) || (bound !== null && bound.mode === "fixed");
}

/**
 * Tur başında taze kanıt: yalnız opt-in + tam ekran + tam chrome/zen +
 * allowlist dışı + kilit/duraklatma/sabit yokken probe'a gidilir (pahalı
 * probe opt-out'ta atlanır). Kanıt `false` ise bastırma temizlenir — bu,
 * aynı tarayıcıda video bitmesinin gerçek çıkışıdır.
 */
async function freshBrowserEvidence(
  exe: string | null,
  fullscreen: boolean,
  bound: Profile | null,
): Promise<boolean> {
  const norm = (exe ?? "").trim().toLowerCase();
  if (
    !S.gameBright ||
    S.locked ||
    isPaused() ||
    browserFixedGate(bound) ||
    !fullscreen ||
    !isBrowserVideoExe(exe ?? "") ||
    S.allowItems.includes(norm)
  ) {
    S.browserVideo = false;
    return false;
  }
  // Probe öncesi revizyon: beklerken manuel yazım olduysa kanıt bayattır —
  // true dönse bile bu turda boost'a kanıt sayılmaz (bastırma ayrıca işler).
  const revBeforeProbe = writeRev;
  const ev = await probeBrowserVideo(exe);
  if (writeRev !== revBeforeProbe) {
    S.browserVideo = false;
    return false;
  }
  S.browserVideo = ev === true;
  if (ev !== true) clearBrowserSuppression(norm);
  return ev === true;
}

function browserBoostGate(
  exe: string | null,
  evidence: unknown,
  fullscreen: boolean,
  bound: Profile | null,
): boolean {
  const norm = (exe ?? "").trim().toLowerCase();
  return (
    browserBoostEligible({
      optedIn: S.gameBright,
      evidence,
      exe,
      fullscreen,
      allowlisted: S.allowItems.includes(norm),
      locked: S.locked || isLockApp(exe),
      paused: isPaused(),
      fixed: browserFixedGate(bound),
      doNotTouch: Date.now() < S.respectUntil,
    }) && browserBoostSuppressedExe !== norm
  );
}

function isLockApp(exe: string | null): boolean {
  return (exe ?? "").toLowerCase() === "lockapp.exe";
}

function boostOk(): void {
  boostFailAt = 0;
  boostFailToastShown = false;
  boostDeferNote = "";
}

function boostFail(msg: string, detail: string): void {
  const now = Date.now();
  if (now - boostFailAt >= 60_000) {
    boostFailAt = now;
    log(msg, "bad");
  }
  if (!boostFailToastShown) {
    boostFailToastShown = true;
    toastErrOnce("Parlaklık geri yazılamadı", detail);
  }
}

function dropBoostOwnership(): void {
  S.boostWrote = false;
  S.boostPrev = null;
  S.lastWrittenBrightness = null;
  S.boostExe = null;
  S.boostRestorePending = false;
  boostUserIntent = false;
  boostDeferNote = "";
}

function boostDefer(why: string): void {
  S.boostRestorePending = true;
  if (boostDeferNote === why) return;
  boostDeferNote = why;
  log(`oyun/video geri dönüşü ertelendi (${why})`, "warn");
}

/**
 * Boost yazımının tek kapısı. `exe` boş ya da tanınmıyorsa
 * `frontIsGenuineMedia` false kalır — tam ekran tek başına yeterli değil.
 */
function boostGate(exe: string | null): boolean {
  return boostEligible({
    optedIn: S.gameBright,
    frontIsGenuineMedia: isGenuineMediaApp(exe ?? ""),
    locked: S.locked || isLockApp(exe),
    paused: isPaused(),
    dayOff: S.pauseKind === "day" && pauseActive(S.pauseUntil, Date.now()),
    // Dış müdahale saygı penceresi "dokunma" politikasıdır. Ayrı bir
    // DND/Focus Assist sinyali bu sürümde yok; uydurulmuş bir kapı eklenmedi.
    doNotTouch: Date.now() < S.respectUntil,
  });
}

/** Oyun/video başladı: parlaklığı %100'e al, eski değeri sakla. */
async function gameBoostOn(tag: string, exe: string | null): Promise<void> {
  if (S.boostWrote || boostBusy) return;
  if (!boostGate(exe)) return;
  const rev = writeRev;
  let needRestore = false;
  boostBusy = true;
  try {
    const current = await invoke<number>("brightness_get").catch(() => null);
    // Okuma beklerken kullanıcı el attı / kapatmış / kilit gelmiş olabilir.
    if (S.boostWrote || writeRev !== rev || !boostGate(exe)) return;
    // 0/bilinmeyen/sonuk okuma: dokunma ve "önceki değer" diye saklama.
    if (!boostStartAllowed(current)) {
      if (credibleBrightness(current) === 0) {
        log("oyun/video: ekran kapalı (okuma 0) — parlaklığa dokunulmadı", "warn");
      }
      return;
    }
    const before = credibleBrightness(current) as number;
    try {
      const verified = await invoke<number>("brightness_set", { value: GAME_BOOST_PCT });
      const applied = credibleBrightness(verified);
      if (applied === null || applied <= 0) {
        // 0/geçersiz readback: gerçekte yazılmadı say — `|| 100` maskesi yok.
        boostFail(
          `oyun/video parlaklığı doğrulanamadı (okunan: ${String(verified)})`,
          "Parlaklık yazıldı doğrulanamadı; sahiplik kurulmadı.",
        );
        return;
      }
      if (writeRev !== rev) {
        // Kullanıcı yazım sırasında el attı: açık ayar kazanır, sahiplik yok.
        log("kullanıcı boost yazımı sırasında parlaklığı değiştirdi — sahiplik kurulmadı", "warn");
        return;
      }
      S.boostWrote = true;
      S.boostPrev = before;
      S.lastWrittenBrightness = applied;
      S.boostExe = exe ?? null;
      S.boostRestorePending = false;
      S.lastWritten = { value: applied, at: Date.now() };
      S.lastAppliedBright = applied;
      S.brightKnown = true;
      boostOk();
      log(`oyun/video: parlaklık %${before} → %${applied} (${tag})`, "ok");
      // Açık niyet yazım sırasında geldiyse hemen geri al (finally'de).
      needRestore = boostUserIntent || !S.gameBright;
    } catch (e) {
      // Yazamadıysak boost "uygulandı" sayılmaz: çıkışta geri yazmayalım.
      boostFail("oyun/video parlaklığı yazılamadı: " + String(e), String(e));
    }
  } finally {
    boostBusy = false;
    if (needRestore) await consumeBoostIntent("anahtar kapandı");
  }
}

/**
 * 5.1.2: tarayıcı videosu başladı — parlaklığı %100'e al, eski değeri sakla.
 * Native `gameBoostOn`'dan farkı yalnız kanıt tazeliği: tur başında sorulan
 * kanıt, `brightness_get` SONRASI bir kez daha sorulur; yazım anında kanıt
 * kaybolduysa (video durdu/sekme değişti) boost AÇILMAZ. Tüm kapılar ve
 * `writeRev` her await sonrası yeniden doğrulanır. Sahiplik alanları native
 * boost ile aynıdır; geri dönüş `reconcileBoostRestore`'dan geçer.
 */
async function browserBoostOn(
  tag: string,
  exe: string | null,
  evidence: boolean,
  bound: Profile | null,
): Promise<void> {
  if (boostBusy) return;
  if (S.boostWrote) {
    // Sahiplik aktarımı: boost'lu chrome'da video sürerken ön plan zen'e
    // geçtiyse ve zen de kanıtlı oynuyorsa sahiplik yeni tarayıcıya geçer;
    // orijinal değer aynı kalır, ikinci yazım yapılmaz. Aksi halde dönüş
    // `boostExe === exe` kapısına takılıp %100 asılı kalırdı.
    const owner = (S.boostExe ?? "").trim().toLowerCase();
    const target = (exe ?? "").trim().toLowerCase();
    if (
      owner !== target &&
      isBrowserVideoExe(owner) &&
      isBrowserVideoExe(target) &&
      browserBoostGate(exe, evidence, true, bound)
    ) {
      S.boostExe = exe ?? null;
      log(`tarayıcı videosu: sahiplik ${owner} → ${target} aktarıldı (değer aynı)`, "ok");
    }
    return;
  }
  if (!browserBoostGate(exe, evidence, true, bound)) return;
  const rev = writeRev;
  let needRestore = false;
  boostBusy = true;
  try {
    const current = await invoke<number>("brightness_get").catch(() => null);
    if (S.boostWrote || writeRev !== rev || !browserBoostGate(exe, evidence, true, bound)) return;
    if (!boostStartAllowed(current)) {
      if (credibleBrightness(current) === 0) {
        log("tarayıcı videosu: ekran kapalı (okuma 0) — parlaklığa dokunulmadı", "warn");
      }
      return;
    }
    // Taze kanıt + tam ekran, yazımdan HEMEN önce yeniden doğrulanır.
    const stillFull = await invoke<boolean>("is_fullscreen").catch(() => false);
    if (S.boostWrote || writeRev !== rev || !stillFull) return;
    const fresh = await probeBrowserVideo(exe);
    if (S.boostWrote || writeRev !== rev) return;
    if (!fresh || !browserBoostGate(exe, fresh, stillFull === true, bound)) {
      // Kanıt uçuşta kayboldu: bastırmayı da temizle (gerçek çıkış sayılır).
      const norm = (exe ?? "").trim().toLowerCase();
      clearBrowserSuppression(norm);
      S.browserVideo = false;
      return;
    }
    S.browserVideo = true;
    if (browserExitGraceExe === (exe ?? "").trim().toLowerCase()) browserExitGraceExe = null;
    const before = credibleBrightness(current) as number;
    try {
      const verified = await invoke<number>("brightness_set", { value: GAME_BOOST_PCT });
      const applied = credibleBrightness(verified);
      if (applied === null || applied <= 0) {
        boostFail(
          `tarayıcı videosu parlaklığı doğrulanamadı (okunan: ${String(verified)})`,
          "Parlaklık yazıldı doğrulanamadı; sahiplik kurulmadı.",
        );
        return;
      }
      if (writeRev !== rev) {
        log("kullanıcı tarayıcı boost yazımı sırasında parlaklığı değiştirdi — sahiplik kurulmadı", "warn");
        return;
      }
      S.boostWrote = true;
      S.boostPrev = before;
      S.lastWrittenBrightness = applied;
      S.boostExe = exe ?? null;
      S.boostRestorePending = false;
      S.lastWritten = { value: applied, at: Date.now() };
      S.lastAppliedBright = applied;
      S.brightKnown = true;
      boostOk();
      log(`tarayıcı videosu: parlaklık %${before} → %${applied} (${tag})`, "ok");
      needRestore = boostUserIntent || !S.gameBright;
    } catch (e) {
      boostFail("tarayıcı videosu parlaklığı yazılamadı: " + String(e), String(e));
    }
  } finally {
    boostBusy = false;
    if (needRestore) await consumeBoostIntent("anahtar kapandı");
  }
}

/**
 * Oyun/video bitti: saklanan değere dön. Doğrudan yazmaz; kilit/duraklatma/
 * dondurma varsa ERTELER ve `boostRestorePending` bırakır. Kullanıcı anahtarı
 * kapatınca açık niyet ayrıca `boostUserIntent` ile taşınır ve turun güvenli
 * noktasında tüketilir.
 */
async function gameBoostOff(reason: string, allowOwnFreeze = false): Promise<void> {
  if (!S.boostWrote) {
    S.boostRestorePending = false;
    return;
  }
  S.boostRestorePending = true;
  await reconcileBoostRestore(reason, false, allowOwnFreeze);
}

/**
 * Kullanıcının anahtar kapatması: açık niyet. Koşan tur/boot yazımı varsa
 * `boostUserIntent` ile ona devreder; turun güvenli noktası veya yazımın
 * finally'si `consumeBoostIntent` çağırır. Cihaz okuması kapılardan SONRA.
 */
function requestBoostRestore(): void {
  boostUserIntent = true;
  S.boostRestorePending = true;
  if (!S.boostWrote) {
    // Boost yazımı hâlâ uçuşta: onun finally'si tüketir.
    if (boostBusy) return;
    boostUserIntent = false;
    S.boostRestorePending = false;
    return;
  }
  if (tickInFlight || boostBusy) return;
  void consumeBoostIntent("anahtar kapandı");
}

/**
 * Bekleyen kullanıcı niyetini TEK güvenli yoldan tüketir. Erken medya/sabit
 * dönüşleri ve tur sonu buradan geçer; kilit/duraklatma/OS kilidi/korunan
 * uygulama varsa `reconcileBoostRestore` yazmadan erteler ve niyet kalır.
 */
async function consumeBoostIntent(reason: string): Promise<void> {
  if (!boostUserIntent) return;
  if (!S.boostWrote) {
    if (boostBusy) return;
    boostUserIntent = false;
    S.boostRestorePending = false;
    return;
  }
  await reconcileBoostRestore(reason, true);
  if (!S.boostWrote) {
    boostUserIntent = false;
    S.boostRestorePending = false;
  }
}

/**
 * Ertelenmiş boost geri dönüşünü güvenli biçimde dener.
 *
 * - Ucuz kapılar (kilit/duraklatma/OS kilidi/korunan uygulama) cihaz
 *   okumasından ÖNCE; okuma beklerken durum değişirse yazmadan önce tekrar.
 * - `explicit` yalnız kullanıcı anahtar kapatmasıdır: kendi yazdığımız
 *   medya dondurması geri yazımı sonsuza kadar engellemez, ama başka bir
 *   korunan uygulama / OS kilidi / duraklatma yine de erteler.
 * - Readback toleransı dışıysa kullanıcı/donanım değiştirdi: sahipliği bırak.
 * - 0 hedefi yalnız 00:00–01:30'da yazılır; önceki değer aynen korunur.
 * - Okuma/yazma hatasında kurtarma verisi korunur; log/toast throttle'lı.
 */
async function reconcileBoostRestore(
  reason: string,
  explicit: boolean,
  allowOwnFreeze = false,
): Promise<void> {
  if (!S.boostWrote) {
    S.boostRestorePending = false;
    return;
  }
  if (boostBusy) {
    S.boostRestorePending = true;
    return;
  }
  const ownFreeze =
    S.boostExe !== null &&
    (S.freezeReason ?? "").toLowerCase().includes(S.boostExe.toLowerCase());
  // 5.1.2: tarayıcı kanıtı bitip aynı tam ekran tarayıcı kalsa bile kendi
  // boost'umuz geri alınabilmeli (`allowOwnFreeze` yalnız çağıranın o
  // koşulu doğruladığı tarayıcı-video-bitti yolunda true'dur). Kilit/
  // duraklatma/OS kilidi/başka dondurma yine erteler.
  const freezeBlocks =
    S.freezeReason !== null && !((explicit || allowOwnFreeze) && ownFreeze);
  const pausedNow = isPaused();
  const osLockedNow = isLockApp(S.lastForegroundExe);
  if (S.locked || osLockedNow || pausedNow || freezeBlocks) {
    boostDefer(
      pausedNow
        ? "duraklatma"
        : S.locked
          ? "kilit"
          : osLockedNow
            ? "ekran kilidi"
            : ownFreeze
              ? "kendi medya dondurmamız (açık niyet bekleniyor)"
              : "dondurulmuş uygulama",
    );
    return;
  }
  const prev = S.boostPrev;
  const last = S.lastWrittenBrightness;
  if (prev === null || last === null) {
    log("oyun/video geri dönüşü için kayıt yok — dokunulmadı", "warn");
    dropBoostOwnership();
    return;
  }
  const now = new Date();
  const target = boostRestoreTarget(prev, now.getHours(), now.getMinutes());
  if (target === null) {
    log(
      `oyun/video geri dönüşü iptal: önceki %${prev} bu saatte güvenli değil`,
      "warn",
    );
    dropBoostOwnership();
    return;
  }
  boostBusy = true;
  try {
    const current = await invoke<number>("brightness_get").catch(() => null);
    // Okuma beklerken kullanıcı el attı ya da yeni boost kuruldu: karışma.
    if (!S.boostWrote || S.boostPrev !== prev || S.lastWrittenBrightness !== last) return;
    const pausedAfter = isPaused();
    const osLockedAfter = isLockApp(S.lastForegroundExe);
    const ownFreezeAfter =
      S.boostExe !== null &&
      (S.freezeReason ?? "").toLowerCase().includes(S.boostExe.toLowerCase());
    const freezeBlocksAfter =
      S.freezeReason !== null && !((explicit || allowOwnFreeze) && ownFreezeAfter);
    if (S.locked || osLockedAfter || pausedAfter || freezeBlocksAfter) {
      boostDefer(
        pausedAfter
          ? "duraklatma"
          : S.locked
            ? "kilit"
            : osLockedAfter
              ? "ekran kilidi"
              : ownFreezeAfter
                ? "kendi medya dondurmamız (açık niyet bekleniyor)"
                : "dondurulmuş uygulama",
      );
      return;
    }
    if (Date.now() < S.respectUntil) {
      boostDefer("dış müdahale saygı penceresi");
      return;
    }
    if (current === null) {
      // Geçici okuma hatası: kurtarma verisini kaybetme.
      S.boostRestorePending = true;
      boostFail(
        "oyun/video geri dönüşü ertelendi: parlaklık okunamadı",
        "Okuma başarısız; kurtarma verisi korundu.",
      );
      return;
    }
    if (current === 0) {
      // Ekran kapalı (ya da geçici 0): yazma, veriyi koru.
      boostDefer("ekran kapalı (okuma 0)");
      return;
    }
    if (
      !boostRestoreAllowed({
        wrote: true,
        lastWritten: last,
        current,
        locked: false,
        paused: false,
      })
    ) {
      log(
        `oyun/video geri dönüşü iptal: okunan %${current}, bizim yazdığımız %${last} değil`,
        "warn",
      );
      dropBoostOwnership();
      return;
    }
    try {
      const verified = await invoke<number>("brightness_set", { value: target });
      const applied = credibleBrightness(verified);
      if (applied === null || (target > 0 && applied === 0)) {
        S.boostRestorePending = true;
        boostFail(
          `parlaklık geri yazılamadı (okunan: ${String(verified)})`,
          "Geri yazım doğrulanamadı; kurtarma verisi korundu.",
        );
        return;
      }
      S.lastWritten = { value: applied, at: Date.now() };
      S.lastAppliedBright = applied;
      S.brightKnown = true;
      dropBoostOwnership();
      boostOk();
      log(`oyun/video bitti: parlaklık %${current} → %${applied} (${reason})`, "ok");
    } catch (e) {
      // Başarısız yazım: kurtarma verisi korunur, sonraki tur yeniden dener.
      S.boostRestorePending = true;
      boostFail("parlaklık geri yazılamadı: " + String(e), String(e));
    }
  } finally {
    boostBusy = false;
  }
}

/**
 * Uyku/restart sonrası sürücü gamma rampası sıfırlanmış olabilir. Kurtarma
 * **tek atımlıktır**: uyanışta ya da açılışta bir kez kurulur, ilk GÜVENLİ
 * turda tüketilir. Kilit/duraklatma/dondurma erken dönüşlerinde bayrak kalır,
 * böylece ilk güvenli turda (pause bitince, kilit açılınca) uygulanır.
 * Sabit/kapalı kip periyodik olarak yeniden yazılmaz — yalnız bu bayrak.
 */
let warmthRecoveryPending = true;

/**
 * Tek atımlık sıcak ton kurtarmasını tüketir (varsa). `safe` false ise
 * bayrak KALIR; bir sonraki güvenli turda aynı yardımcı yeniden dener.
 * Sabit/kapalı kipte periyodik yazma yoktur — yalnız bu bayrak. Başarısız
 * yazımda (`applyWarmth` false) bayrak korunur, başarılıysa temizlenir.
 */
async function consumeWarmthRecovery(safe: boolean): Promise<void> {
  if (!warmthRecoveryPending || !safe) return;
  const ok = await applyWarmth(true);
  if (ok) warmthRecoveryPending = false;
}

async function runTick(reason: TickReason): Promise<void> {
  const tickAt = Date.now();
  // Yalnız explicit measure yolları fresh sample bypass ister; diğer tüm
  // açılış/poll/focus/foreground/profile turları paylaşılan kadansta kalır.
  const explicitMeasure = reason === "manuel" || reason === "flyout";
  // v3.6: uyku sonrası ilk tur. Uyku sırasında zamanlayıcı durur; uyanınca
  // sürücü gamma rampasını ve monitör parlaklığını sıfırlamış olabilir.
  // Bu yüzden tazeleme kararlardan ÖNCE yapılır — yoksa tur, sürücünün
  // sıfırladığı değeri "mevcut" sanıp yanlış hesaplar.
  const woke = wakeGap(S.lastAct, tickAt, TICK_MS);
  if (woke) warmthRecoveryPending = true;
  S.lastAct = tickAt;
  syncCamState(tickAt);
  const paused = isPaused();
  if (woke) {
    log("sistem uykudan döndü — monitörler yeniden yükleniyor", "ok");
    void voiceEvent("wake");
    await refreshMonitorList();
    // Sarılık sıfırlanmış olabilir; kuvvetli yazım kararlardan sonra, gerçek
    // kilit/dondurma kapıları geçildikten sonra yapılır (aşağıda `woke`).
    // Kamera önbelleği saatler öncesine ait: bir sonraki ölçüm taze olsun.
    S.lastCam = null;
    S.camFresh = false;
    S.camAgeMs = 0;
  }
  // v4.0: dondurma bitişini yakalamak için önceki turun nedenini sakla.
  const prevFreeze = S.freezeReason;
  S.freezeReason = null;
  // 5.1.2: kanıt her tur yeniden sorulur; bu turda sorulmazsa (kilit/
  // duraklatma/sabit/pencere) flyout eski kanıtı güncel sanmasın.
  S.browserVideo = false;
  if (paused) {
    // Duraklatma donanım yazmaz: açılmış boost yalnız ERTELENİR, kilit/pause
    // kalkınca güvenli mutabakat yazılır. Explicit measure da yazmaz.
    if (!explicitMeasure) await gameBoostOff("duraklatma");
    await consumeBoostIntent("anahtar kapandı");
    resetPending();
    log("duraklatıldı, atlandı", "warn");
    await refresh();
    return;
  }
  // Kullanıcı kilidi de aynı kurala tabidir: kilitliyken parlaklık yazılmaz;
  // açık boost yalnız ertelenir. Explicit measure locked sırasında yazmaz.
  if (S.locked && !explicitMeasure) await gameBoostOff("kilit");
  // Uygulamaya bağlı profil: dondurma kuralları dışında bu turu yönetir.
  const exe = await foregroundExe();
  // v3.5 (A4): sarılık kararı da aynı turdaki exe'yi kullanır — her çağrıda
  // yeniden sormak tur başına fazladan bir invoke demekti.
  S.lastForegroundExe = exe;
  // v5.1/F4: devralma Pro kapısıdır. Ücretsizde kayıtlı `apps` listeleri
  // korunur ama ön plan profili uygulanmaz; bool kapı burada, her turda.
  const bound = boundProfile(S.licensePro, S.profiles, exe);
  S.boundName = bound ? bound.name : null;
  S.boundExe = bound ? exe : null;
  if (bound && S.lastBoundExe !== exe) {
    log(`uygulamaya bağlı profil: ${bound.name} (${exe})`, "ok");
    S.lastBoundExe = exe;
  } else if (!bound) {
    S.lastBoundExe = null;
  }
  // duzeltme v2.2 (madde 12): otomatik kilit iki yönlü — kilit, engelli bir
  // uygulama yüzünden atıldıysa ve o uygulama önden gittiyse kendiliğinden
  // çözülür. Manuel kilit (autoLockExe === null) buradan etkilenmez.
  // 5.1.2: ön plan bastırılmış exe'den FARKLI bir exe'ye geçtiyse oturum
  // gerçekten bitti (chrome→zen dahil) — bastırma + çıkış kalkanı temizlenir.
  if (exe) {
    const normExe = exe.trim().toLowerCase();
    if (browserBoostSuppressedExe !== null && browserBoostSuppressedExe !== normExe) {
      browserBoostSuppressedExe = null;
    }
    if (browserExitGraceExe !== null && browserExitGraceExe !== normExe) {
      browserExitGraceExe = null;
    }
  }
  if (S.autoLockExe !== null && exe !== S.autoLockExe) {
    S.autoLockExe = null;
    if (S.locked) {
      S.locked = false;
      setSetting("locked", "0");
      log("engelli uygulama kapandı — otomatik ayarın kilidi çözüldü", "ok");
    }
  }
  if (S.locked || (S.mode === "fixed" && !bound)) {
    // v5.1/F2: kilitli/sabit erken dönüşü sahipsiz %100 bırakmasın.
    // Donanım/ön plan güvenlik kapıları önce: kilitliyken yazma yok; sabit
    // kipte hâlâ korunan medya öndeyse ertele, medya bitince mutabakat et.
    if (S.locked) {
      if (!explicitMeasure) await gameBoostOff("kilit");
    } else if (!explicitMeasure && S.boostWrote) {
      const browserOwned =
        isBrowserVideoExe(S.boostExe ?? "") &&
        (S.boostExe ?? "").toLowerCase() === (exe ?? "").toLowerCase();
      let browserStillFull = false;
      if (browserOwned) {
        browserStillFull = await invoke<boolean>("is_fullscreen").catch(() => false);
        if (!browserStillFull) clearBrowserSuppression((exe ?? "").toLowerCase());
      }
      if (isGenuineMediaApp(exe ?? "") || (browserOwned && browserStillFull)) {
        // Sabit kipte yeni boost AÇILMAZ; açık tarayıcı boost'u yalnız aynı
        // tam ekran tarayıcı sürerken ertelenir, çıkışta aşağıda döner.
        S.boostRestorePending = true;
      } else {
        await gameBoostOff("sabit kip");
      }
    }
    // Sabit parlaklık kipi kamera/otomatik parlaklık/tema/boost AÇMAZ; yalnız
    // bekleyen tek atımlık sıcak ton kurtarması güvenliyse burada tüketilir
    // (kilit/pause/OS kilidi/engelli liste/tam ekran kapıları önce).
    if (warmthRecoveryPending) {
      const fullscreenBlocked =
        (await invoke<boolean>("is_fullscreen").catch(() => false)) &&
        (!exe || !S.allowItems.includes(exe));
      const safe =
        !S.locked &&
        !paused &&
        !isLockApp(exe) &&
        !(exe && S.blockItems.includes(exe)) &&
        !fullscreenBlocked;
      await consumeWarmthRecovery(safe);
    }
    resetPending();
    await diskLog(`kilitli/sabit ${reason}`, 0, S.lastAppliedBright, S.appliedKey ?? "-");
    log("kilitli ya da sabit kipte — ayar yapılmadı", "warn");
    await consumeBoostIntent("anahtar kapandı");
    await refresh();
    return;
  }
  // Windows kilit ekranı ön plan penceresidir: ayar turu tamamen atlanır.
  // Eskiden burada tema/parlaklık yazılıyor, kilitten sonra ekran 0 okunup
  // "durduk yere çok kısık" görünümü üretiyordu (PLAN-v3 §2/A6).
  if (exe === "lockapp.exe") {
    resetPending();
    S.freezeReason = "ekran kilitli";
    // v2.8/v5.1: kilit ekranında ne boost ne geri yazım yapılır; açık boost
    // ERTELENİR (kurtarma verisi korunur), kilit açılınca güvenli mutabakat.
    if (!explicitMeasure) await gameBoostOff("ekran kilidi");
    log("ekran kilitli — ayar yapılmadı", "warn");
    // v2.6: bu tur da diske yazılır. Eskiden yazılmıyordu ve "24 saat log"
    // kanıtı kilitli saatlerde tamamen kör kalıyordu (tur var, iz yok).
    // Yalnız dosya yazımı — parlaklık/tema/gamma'ya dokunulmaz.
    await diskLog("ekran kilitli", 0, S.lastAppliedBright, S.appliedKey ?? "-", "-", "-");
    await consumeBoostIntent("anahtar kapandı");
    await refresh();
    return;
  }
  try {
    const prof = activeProfile();
    if (exe && S.blockItems.includes(exe)) {
      if (prof?.autoLock) {
        S.locked = true;
        S.autoLockExe = exe;
        setSetting("locked", "1");
        // Kilitliyken parlaklık yazılmaz: kilit "dokunma" demektir.
        await diskLog(`film otomatik kilit ${exe}`, 0, S.lastAppliedBright, S.appliedKey ?? "-", "-", "-");
        log("otomatik ayar kilitlendi (" + exe + ")", "warn");
      } else if (isBrowserVideoExe(exe)) {
        // 5.1.2 blocklist yolu da kapılı: tarayıcı ancak tam ekran + taze
        // kanıtla boost alır; pencere/F11 donar ama boost almaz. Kanıt
        // bitince aynı tarayıcı boosted ise bu turda tek güvenli dönüş.
        const full = await invoke<boolean>("is_fullscreen").catch(() => false);
        if (!full) clearBrowserSuppression(exe.toLowerCase());
        const ev = full === true ? await freshBrowserEvidence(exe, true, bound) : false;
        if (ev) {
          await browserBoostOn(exe, exe, true, bound);
        } else if (
          S.boostWrote &&
          isBrowserVideoExe(S.boostExe ?? "") &&
          isBrowserVideoExe(exe)
        ) {
          await gameBoostOff("tarayıcı videosu bitti", true);
        }
        await diskLog(`donduruldu uygulama ${exe}`, 0, S.lastAppliedBright, S.appliedKey ?? "-", "-", "-");
        log("ayar yapılmadı: video/oyun uygulaması önde (" + exe + ")", "warn");
      } else {
        // v2.8: oyun/video önde — parlaklık %100, çıkışta eski değere döner.
        await gameBoostOn(exe, exe);
        await diskLog(`donduruldu uygulama ${exe}`, 0, S.lastAppliedBright, S.appliedKey ?? "-", "-", "-");
        log("ayar yapılmadı: video/oyun uygulaması önde (" + exe + ")", "warn");
      }
      S.freezeReason = "uygulama: " + exe;
      void voiceEvent("freeze", { detail: exe });
      resetPending();
      // Kullanıcı bu tur sırasında anahtarı kapattıysa medya açık olsa da
      // bekleyen niyet burada tüketilir (kendi dondurmamız engellemez).
      await consumeBoostIntent("anahtar kapandı");
      await refresh();
      return;
    }
    const foreFullscreen = await invoke<boolean>("is_fullscreen");
    if (foreFullscreen) {
      if (!exe || !S.allowItems.includes(exe)) {
        const why = "tam ekran" + (exe ? " (" + exe + ")" : "");
        if (exe && isBrowserVideoExe(exe)) {
          // 5.1.2: F11 tek başına boost değil — taze kanıt ister. Kanıt
          // bitmişse (aynı tam ekran tarayıcı kalsa da) kendi boost'umuz
          // bu turda tek kez geri alınır; restore sonrası bu yol `return`
          // ettiği için aynı turda başka yazım onu ezemez.
          const ev = await freshBrowserEvidence(exe, true, bound);
          if (ev) {
            await browserBoostOn(exe, exe, true, bound);
          } else if (
            S.boostWrote &&
            isBrowserVideoExe(S.boostExe ?? "") &&
            isBrowserVideoExe(exe)
          ) {
            await gameBoostOff("tarayıcı videosu bitti", true);
          }
        } else {
          // v2.8: tam ekran oyun/video — parlaklık %100.
          await gameBoostOn(exe ?? "tam ekran", exe);
        }
        await diskLog(`donduruldu ${why}`, 0, S.lastAppliedBright, S.appliedKey ?? "-", "-", "-");
        log("ayar yapılmadı: " + why, "warn");
        S.freezeReason = why;
        void voiceEvent("freeze", { detail: exe ?? undefined });
        resetPending();
        await consumeBoostIntent("anahtar kapandı");
        await refresh();
        return;
      }
    }
    // Buraya geldiysek oyun/video bitti: boost açıksa eski değere dön.
    // Tarayıcı sahipliği ÖNCE yakalanır: bu turda restore yazılsa da
    // ertelense de donanım uyumsuzluğu sahipliği düşürse de normal yazım
    // BU turda geri dönüşü ezemez (round-1 regresyonu: [100, 42, 38]).
    // Native medya davranışı değişmez — koruma yalnız tarayıcı sahipliğinde.
    const wasBrowserOwnedBoost =
      S.boostWrote && isBrowserVideoExe(S.boostExe ?? "");
    const wasBrowserBoostExe = (S.boostExe ?? "").toLowerCase();
    await gameBoostOff("dondurma bitti");
    // 5.1.2 regresyon kalkanı: aynı tarayıcı pencereli görünüme geçtiyse ve
    // bu oturumda manuel bastırma/çıkış kalkanı varsa, BU turun normal
    // parlaklık yazımı atlanır (manuel değer korunur). Sonraki turda
    // otomasyon sürer; saygı penceresi AÇILMAZ (15 dk freeze yok).
    let browserExitGrace = false;
    if (wasBrowserOwnedBoost) {
      browserExitGrace = true;
      clearBrowserSuppression(wasBrowserBoostExe);
      browserExitGraceExe = null;
      log("tarayıcı videosu bitti — geri dönüş bu turda korunuyor, normal yazım sonraki turda", "warn");
    } else if (
      exe &&
      isBrowserVideoExe(exe) &&
      !foreFullscreen &&
      (browserBoostSuppressedExe === exe.toLowerCase() ||
        browserExitGraceExe === exe.toLowerCase())
    ) {
      clearBrowserSuppression(exe.toLowerCase());
      browserExitGraceExe = null;
      browserExitGrace = true;
      log("tarayıcı pencereye döndü — elle ayarınız bu tur korunuyor, otomasyon sonra sürüyor", "warn");
    }
    if (prevFreeze && !S.freezeReason) {
      void voiceEvent("resume", { detail: prevFreeze.replace(/^uygulama: /, "").split(" (")[0] });
    }

    const now = new Date();
    const hour = now.getHours();
    const minute = now.getMinutes();
    // stabilite (f): pil bilinmiyorsa lowPower kapalı kalır.
    const battery = await readBattery();
    // v3.5: kademeli pil planı. Eski tek eşik (%20) yerine 4 kademe: her
    // kademe kamera turunu seyreltir ve parlaklık adımını kısar. Şarjdayken
    // hiçbir kısıt yok (pil tasarrufu anlamsız).
    const plan = battery
      ? batteryPlan(battery.pct, battery.charging)
      : { camEverySec: 300, stepLimit: 8 };
    const lowPower = plan.stepLimit <= 6;
    S.lowPower = lowPower;
    const camLimit = Math.max(AUTO_CAM_MS, plan.camEverySec * 1000);

    // Windows gece ışığı: yalnız okunur (programatik yazma desteklenmiyor).
    // `null` = bilinmiyor → davranış değişmez; tahmin etmeyiz.
    S.nightLightOn = await invoke<boolean | null>("nightlight_status").catch(() => null);

    // Bağlı profil gelirse onun ayarları bu turu yönetir; kilit ve dondurma
    // kuralları her durumda önde gelir.
    const effMode: Mode = bound ? bound.mode : S.mode;
    const effSource: Source = bound ? bound.source : S.source;
    const effOffset = bound ? bound.offset : S.offset;
    const effFixed = effMode === "fixed";

    let name: string;
    let themeMode: string;
    let desired: number;
    let level = "-";
    let tone = "-";

    const cam = await cameraSample(explicitMeasure, camLimit);
    if (cam) {
      level = cam.level;
      tone = cam.tone;
    }

    if (effMode === "light" && cam) {
      S.light = {
        text: `${levelTr(cam.level)} / ${toneTr(cam.tone)}`,
        title: `ışık: ${levelTr(cam.level)}/${toneTr(cam.tone)} (ölçüm ${cam.lum.toFixed(0)})`,
        sub: `ölçüm değeri: ${cam.lum.toFixed(0)}`,
        dot: cam.level === "dark" ? "" : cam.level === "dim" ? "warn" : "ok",
      };
      if (cam.level === "dark") {
        name = "ss-night";
        themeMode = "dark";
        desired = 30;
      } else if (cam.level === "dim") {
        name = "ss-dusk";
        themeMode = "dark";
        desired = 50;
      } else {
        name = "ss-paper";
        themeMode = "light";
        desired = cam.level === "bright" ? 85 : 70;
      }
    } else if (effMode === "light") {
      // Kamera taze örnek vermezse `light` de silent return etmez: karar
      // `decide_target` saat eğrisiyle üretilir; eski ölçüm yalnız eski veri.
      const [n, m, base] = await invoke<[string, string, number]>("decide_target", {
        hour,
        minute,
        source: effSource,
        level: "normal",
      });
      name = n;
      themeMode = m;
      desired = base;
      const oldSampleNote = S.lastCam ? "eski ölçüm yalnız veri; karar saat eğrisiyle" : "kamera yok";
      S.light = {
        text: "zaman",
        title: `zaman yedeği · saat ${hhmm(hour, minute)} · ${oldSampleNote}`,
        sub: S.lastCamError ? `kamera hatası: ${S.lastCamError}` : "taze kamera yok; saat eğrisi",
        dot: "accent",
      };
      warnCam(S.lastCamError ?? "taze kamera yok");
    } else {
      // Taze örnek yoksa `level=normal` + kaynak seçimiyle saat-only
      // `decide_target`; bayat `camLevel`, `camTone` ya da `lastCam.lum`
      // parlaklık/tema kararına karışmaz. `light_shift(Normal) == 0`.
      const [n, m, base] = await invoke<[string, string, number]>("decide_target", {
        hour,
        minute,
        source: effSource,
        level: cam ? cam.level : "normal",
      });
      name = n;
      themeMode = m;
      desired = base;
      if (effSource === "auto") {
        S.light = {
          text:
            effMode === "auto" && cam
              ? `saat ${hhmm(hour, minute)} · ışık ${levelTr(cam.level)} · ton ${toneTr(cam.tone)}`
              : "zaman",
          title: cam
            ? `saat ${hhmm(hour, minute)} · ışık ${levelTr(cam.level)} · ton ${toneTr(cam.tone)} (ölçüm ${cam.lum.toFixed(0)})`
            : `${SOURCE_LABEL[effSource]} · saat ${hhmm(hour, minute)}`,
          sub: `ışık varsayımı: ${SOURCE_LABEL[effSource]}`,
          dot: "accent",
        };
      } else {
        S.light = {
          text: `${SOURCE_LABEL[effSource]} · saat ${hhmm(hour, minute)}`,
          title: `${SOURCE_LABEL[effSource]} · saat ${hhmm(hour, minute)}`,
          sub: `ışık varsayımı: ${SOURCE_LABEL[effSource]}`,
          dot: "accent",
        };
      }
    }

    // Bağlı profil açık niyettir: öğrenilmiş tercih onu ezmez.
    // `light` anahtarı yalnız taze ölçümle kurulur; bayat/-/unknown anahtar
    // öğrenilmiş tercih (tema + parlaklık) sorgularına girmez.
    const light = cam ? lightKey(cam.level, cam.tone) : "unknown";
    const remembered =
      bound || cam === null
        ? null
        : await invoke<[string, string] | null>("pref_get", {
            hour,
            light,
            mode: themeMode,
          });
    if (remembered) {
      name = remembered[0];
      themeMode = remembered[1];
    }
    if (bound) {
      name = bound.theme;
      themeMode = bound.themeMode;
    }

    // Öğrenilmiş parlaklık: değer DELTA, en az 3 gözlem + 3 farklı gün
    // (PLAN-v3 §4.1/7). Eski ±10 kelepçesi kaldırıldı.
    let learnedDelta: number | null = null;
    let learnedText: string | null = null;
    if (!bound && cam !== null) {
      try {
        const got = await invoke<[number, number, number] | null>("pref_get_bright", {
          hour,
          light,
        });
        if (got) {
          const sign = got[0] >= 0 ? "+" : "";
          learnedText = `${sign}${got[0]}p ${got[1]}göz/${got[2]}gün`;
          if (learnAllowed(got[1], got[2])) learnedDelta = got[0];
        }
      } catch {
        learnedDelta = null;
      }
    }

    // Nihai hedef: taban + delta + ofset; gece/okuma tavanı ve okunaksız
    // kombinasyon kapısı motor kurallarıyla (engine.ts).
    const floorRaw = await invoke<number>("brightness_floor", { hour, minute }).catch(() => 0);
    const cap = comfortCap(hour, minute);
    // Alt sınır tavana göre kırpılır: Rust da aynı değeri almalı, yoksa
    // `next_brightness` hedefi yeniden 25'e çekip gece tavanını iptal ediyordu
    // (v3.0.2: kullanıcı 15 yazsa da ekran 25'te kalıyordu).
    const floor = cap === null ? floorRaw : Math.min(floorRaw, cap);
    let target = finalTarget({
      base: desired,
      learnDelta: learnedDelta,
      offset: effOffset,
      floor,
      cap,
      mode: themeMode,
    });
    if (lowPower) log("pil modu: ölçüm ve adım kısıldı", "warn");

    // ---- tema: dwell + bağımsız tur ----
    const key = `${name}|${themeMode}`;
    // Kapı yalnız otomatik seçim içindir: bağlı profil açık niyettir, onu
    // ölçüm veto etmez (elle tema seçimi de serbest).
    const gated = bound ? null : gateReason(name, themeMode);
    const sameKey = key === appliedKeySafe();
    // Önbellekten dönen kare bağımsız tur saymaz (PLAN-v3 §2/A2); kamera
    // yoksa (zaman modu) her tur bağımsızdır — v2.11.1, aksi halde kapı 1/3'te
    // asılı kalıyordu.
    const newMeasurement = isIndependentTurn({
      camAt: cam ? cam.at : null,
      lastCountedAt: S.lastCountedCamAt,
    });
    if (cam !== null && newMeasurement) S.lastCountedCamAt = cam.at;

    // Parlaklık tur başına tek okunur (PLAN-v3 §11: tur başına ≤ 1 okuma).
    // Revizyon okumadan ÖNCE alınır: okuma uçuşurken flyout/kısayol/boost
    // yazdıysa bu sonuç bayattır. Bayat okuma ne "bilinen" değer olur ne de
    // üzerine parlaklık yazılır; tur sonundaki `refresh` de onu uygulamaz.
    const readRev = writeRev;
    const current = await invoke<number>("brightness_get").catch(() => null);
    let staleRead = writeRev !== readRev;
    if (!staleRead && current !== null && Number.isFinite(current)) S.brightKnown = true;
    let appliedNow = staleRead ? S.lastAppliedBright : current ?? S.lastAppliedBright;
    // v3.5 (A1): boşta kalınca hedefi düşür. Yalnız otomatik modda ve
    // kilitli/dondurulmuş değilken — o durumlarda kullanıcı niyeti ya da
    // oyun/video kuralı öndedir. `skip` için ön okuma gerekiyor, o yüzden
    // parlaklık okumasından SONRA.
    // Boşta dönüşünde hedefe yumuşak rampa için (v3.6.1).
    let idleReturn: number | null = null;
    if (
      S.mode === "auto" &&
      !S.locked &&
      S.freezeReason === null &&
      getSetting("idleDim", "1") === "1"
    ) {
      const idleSec = await invoke<number>("idle_seconds").catch(() => 0);
      const dimmed = idleDim(target, idleSec);
      if (dimmed !== target) {
        if (!S.idleDimmed) {
          S.idleDimmed = true;
          log(`boşta ${Math.round(idleSec / 60)} dk — parlaklık hedefi %${dimmed}`, "warn");
        }
        target = dimmed;
      } else if (S.idleDimmed) {
        S.idleDimmed = false;
        idleReturn = target;
        log("kullanıcı döndü — parlaklık hedefi geri alındı", "ok");
      }
    }
    // Ekran kapalıyken (WMI 0) tema da değiştirilmez: kilit ekranında
    // cli.json yazıp durmak anlamsız (PLAN-v3 §2/A6).
    // Bayat okumayı "ekran kapalı" gibi yorumlamayız: tema/karar bu turda
    // eski değere göre kilitlenmesin.
    const skip = skipReason({
      locked: S.locked,
      current: staleRead ? null : current,
      desired: target,
    });
    const screenOff = skip !== null && skip !== "kilitli";

    let themeChanged = false;
    if (screenOff) {
      resetPending();
    } else if (gated) {
      if (S.lastGateWarn !== name) {
        log(`otomatik seçimde uygulanmadı: ${name} — ${gated}`, "warn");
        S.lastGateWarn = name;
      }
      resetPending();
    } else if (sameKey) {
      resetPending();
    } else if (key === S.pendingKey) {
      if (newMeasurement) S.pendingCount += 1;
    } else {
      S.pendingKey = key;
      S.pendingCount = 1;
    }

    if (!screenOff && !gated && !sameKey && key === S.pendingKey) {
      // "Şimdi uygula", açılış ve **bağlı profil** kullanıcı niyetidir: 10 dk
      // dwell beklemez (QA ve kullanıcı "bastım ama hiçbir şey olmadı" demesin).
      // Niyet tanımı `engine.isIntentTheme` içinde ve testli.
      const manualTheme = isIntentTheme({ reason, bound: bound !== null });
      const gate = manualTheme
        ? { ok: true, reason: "ok" as const }
        : themeGate({
            now: Date.now(),
            lastAt: S.lastThemeAt,
            turns: S.pendingCount,
            required: lowPower ? 2 : undefined,
          });
      if (gate.ok) {
        if (S.appliedKey) await pushUndo(S.appliedKey.split("|")[0], appliedNow);
        await writeTheme(name, themeMode);
        S.lastGateWarn = "";
        S.lastPendingNote = null;
        resetPending();
        log(`tema değişti: ${name}`, "ok");
        void voiceEvent("theme", { detail: name });
        themeChanged = true;
      } else if (S.lastPendingNote !== key) {
        S.lastPendingNote = key;
        log(
          gate.reason === "dwell"
            ? `tema değişecek: ${name} (10 dk dolmadı)`
            : `tema değişecek: ${name} (${S.pendingCount}/${
                lowPower ? 2 : 3
              } bağımsız tur)`,
        );
      }
    }

    // ---- parlaklık: yumuşak adım, dış müdahale ve ekran kapalı koruması ----
    let wroteBright = false;
    let respected = false;
    if (!effFixed && !skip && !staleRead && !browserExitGrace) {
      if (Date.now() < S.respectUntil) {
        // Dış müdahale saygı penceresi: yazma yok, sadece bekle.
        respected = true;
      } else if (isExternalChange(current, S.lastWritten, Date.now())) {
        // WMI bazen yazdığımızı bir tur gecikmeli yansıtır: kısa bir
        // doğrulama okuması olmadan 15 dk'lık saygı penceresi yanlış açılır.
        await new Promise((r) => setTimeout(r, 250));
        const confirm = await invoke<number>("brightness_get").catch(() => current);
        if (isExternalChange(confirm, S.lastWritten, Date.now())) {
          S.respectUntil = extendRespect(S.respectUntil, Date.now());
          respected = true;
          log("parlaklık dışarıdan değişti — 15 dk dokunulmuyor", "warn");
        }
      } else if (current !== null) {
        S.screenOffLogged = false;
        let next = await invoke<number>("decide_brightness", {
          current,
          desired: target,
          hour,
          minute,
          // Rust `min_brightness`'ı kendi hesaplarsa gece tavanını yeniden
          // yükseltir; tavan-kırpılmış alt sınırı açıkça geçiyoruz.
          floor,
        });
        if (lowPower) next = Math.round(current + (next - current) / 2);
        // 00:00–01:30 dışında otomatik %0 yasaktır. Tur başında pencere
        // açıkken (01:30) yazım anında kapanmış olabilir: otomatik 0
        // yazımından hemen önce GERÇEK saati yeniden doğrula.
        if (Math.round(next) === 0) {
          const w = new Date();
          if (sleepCapFor(0, w.getHours(), w.getMinutes()) > 0) {
            next = 1;
            log("saat 01:30'u geçti — otomatik %0 yazılmadı", "warn");
          }
        }
        if (next !== current) {
          // Okuma ile yazım arasındaki await'lar (boşta, tema, `decide_brightness`)
          // sürerken daha yeni bir yazım onaylanmış olabilir. O zaman bu turun
          // `current` tabanı bayattır: üzerine yazma, kullanıcı değeri kalsın.
          if (writeRev !== readRev) {
            staleRead = true;
            log("parlaklık okuması bayatladı — bu tur yazılmadı", "warn");
          } else {
            try {
              const verified = await invoke<number>("brightness_set", { value: Math.round(next) });
              brightWarned = "";
              // Onay okunamaz/aralık dışıysa değeri "bilinen" sayma; yalnız
              // gerçek readback (0 dahil) sahiplik/ilerleme kaydı yazar.
              const ack = credibleBrightness(verified);
              if (ack === null) {
                log(
                  `parlaklık yazıldı doğrulanamadı (okunan: ${String(verified)}) — kayıt güncellenmedi`,
                  "warn",
                );
              } else {
                S.lastWritten = { value: ack, at: Date.now() };
                appliedNow = ack;
                wroteBright = true;
                log(`parlaklık %${current} → %${appliedNow}`, "ok");
                void voiceEvent("brightness", { from: current, to: appliedNow });
              }
            } catch (e) {
              const msg = String(e);
              if (brightWarned !== msg) {
                brightWarned = msg;
                log("parlaklık yazılamadı: " + msg, "bad");
                toastErrOnce("Parlaklık yazılamadı", msg);
              }
            }
          }
        }
      }
    } else if (staleRead) {
      // Arada daha yeni bir yazım onaylandı: bu turun okuması bayat. Yazma
      // yok; bir sonraki tur / `refresh` güncel değeri taban alır.
      log("parlaklık okuması bayatladı — bu tur yazılmadı", "warn");
    } else if (skip && skip !== "kilitli") {
      if (!S.screenOffLogged) {
        S.screenOffLogged = true;
        log(`parlaklık yazılmadı: ${skip}`, "warn");
      }
    }
    // Harici monitörler yalnız yazma serbestken ve yazılan değerle beslenir;
    // hedefe sıçratmak dış ekranda ani parlaklık demekti.
    if (!effFixed && !skip && !respected && wroteBright) {
      // Harici monitörlere bu turun İLK adımı gider (sıçratma yok); dahili
      // panel ise aşağıdaki rampayla hedefe ~3,5 sn'de döner.
      const monitorStep = appliedNow;
      if (idleReturn !== null) {
        const final = await rampBrightnessTo(idleReturn, monitorStep);
        if (final !== null) {
          if (final !== monitorStep) {
            log(`boşta dönüşü: parlaklık %${monitorStep} → %${final}`, "ok");
          }
          appliedNow = final;
        }
      }
      await applyAutoMonitors(monitorStep).catch(() => undefined);
    }

    const note = bound
      ? `bağlı profil ${exe} -> ${bound.name}`
      : browserExitGrace
        ? "elle ayar korundu — tarayıcı çıkışı"
        : skip
        ? `${skip}`
        : respected
          ? "dış müdahale — saygı penceresi"
          : gated
            ? `reddedildi: ${gated}`
            : themeChanged
              ? "tema değişti"
              : S.pendingKey
                ? `bekliyor ${S.pendingCount}/${lowPower ? 2 : 3}`
                : learnedText
                  ? `öğrenilmiş delta ${learnedText}`
                  : remembered
                    ? "öğrenilmiş tercih"
                    : reason;
    // v2.9 log semantiği: `theme=` UYGULANMIŞ tema, `want=` karar verilen.
    // Aynıysa `want` yazılmaz (gürültü olmasın); farklıysa ikisi de görünür.
    const appliedTheme = S.appliedKey ?? "-";
    const wantedTheme = `${name}/${themeMode}`;
    await diskLog(
      note,
      target,
      appliedNow,
      appliedTheme,
      level,
      tone,
      current,
      wroteBright ? appliedNow : null,
      wantedTheme === appliedTheme ? null : wantedTheme,
    );

    // Otomatik kipte sıcak ton her turda saate göre yeniden hesaplanır.
    // Sabit/kapalı kip yalnız kullanıcı eylemi ya da tek atımlık kurtarma
    // (açılış/uyanış) ile yazılır — periyodik yeniden yazma yok.
    if (S.warmMode === "auto") {
      // Uykudan dönüş/açılış kurtarması hız sınırını atlar; auto zaten her
      // turda hesapladığı için bayrak başarısız olsa da tüketilir.
      await applyWarmth(warmthRecoveryPending || woke);
      warmthRecoveryPending = false;
    } else {
      // Sabit/kapalı: aynı tek atımlık yardımcı. Başarısızsa bayrak kalır.
      await consumeWarmthRecovery(true);
    }

    S.desiredBase = desired;
    S.targetPct = target;
    S.lastMeasureAt = Date.now();
    // Anahtar kapatma tur sürerken geldiyse burada yakala (açık niyet):
    // kendi medya dondurmamız geri yazımı engellemez, diğer kapılar erteler.
    // Tur sonu: anahtar kapatma tur sürerken geldiyse bekleyen niyet burada
    // tüketilir; kilit/duraklatma hâlâ geçerliyse reconcile yazmadan erteler.
    await consumeBoostIntent("anahtar kapandı");
    await refresh(current === null ? null : appliedNow, readRev);
  } catch (e) {
    log("hata: " + String(e), "bad");
    render();
  }
}

function appliedKeySafe(): string {
  return S.appliedKey ?? "";
}

// ---------- "ne yaptım" sesi (v4.0) ----------

/** Tür başına son sistem bildirimi zamanı — 15 dk kuralı için. */
const lastNotifyAt: Record<VoiceKind, number> = {
  brightness: 0,
  theme: 0,
  freeze: 0,
  resume: 0,
  wake: 0,
  monitor: 0,
  warmth: 0,
  break: 0,
};

/**
 * Uygulama bir şey yaptığında çağrılır: hero'da tek satır gösterir ve
 * (ayar açıksa, aynı tür 15 dk içinde bildirilmediyse) sistem bildirimi atar.
 *
 * Kural: rutin dakikalık tur buradan GEÇMEZ — yalnız gerçek olaylar
 * (değişim, dondurma, uyanma, monitör) buraya gelir. Yoksa her dakika
 * bildirim çıkardı.
 */
async function voiceEvent(kind: VoiceKind, opts: { detail?: string; from?: number; to?: number } = {}): Promise<void> {
  const e: VoiceEvent = { kind, now: Date.now(), ...opts };
  // Ekran satırı her zaman (bildirim ayarından bağımsız): kullanıcı zaten
  // uygulamanın içinde, gürültü değil.
  emit("ss:activity", e);
  const enabled = getSetting("voiceNotify", "1") === "1";
  const quiet = getSetting("voiceQuiet", "0") === "1";
  if (!shouldNotify(e, lastNotifyAt, { enabled, quiet })) return;
  const { title, body } = say(e);
  if (!body) return;
  lastNotifyAt[kind] = e.now;
  if (!S.notifyReady) return;
  try {
    await sendNotification({ title, body });
  } catch {
    /* bildirim kanalı yoksa sessizce geç: ekran satırı zaten gösterildi */
  }
}

// ---------- 20-20-20 ----------

/**
 * 20-20-20 sistem bildirimi.
 *
 * Hatırlatıcı kendi opt-in'iyle (`breakEnabled`) çalışır; "Yaptıklarımı haber
 * ver" (`voiceNotify`) ile karıştırılmaz. Sessiz mod yine de OS bildirimini
 * susturur. Aynı tür için 15 dk sınırı `shouldNotify` ile korunur: 5 dk
 * erteleme sonrası bant yine görünür ama sistem bildirimi tekrar etmez.
 */
async function notifyBreak(): Promise<void> {
  const e: VoiceEvent = { kind: "break", now: Date.now() };
  const quiet = getSetting("voiceQuiet", "0") === "1";
  if (!shouldNotify(e, lastNotifyAt, { enabled: S.breakEnabled, quiet })) return;
  const { title, body } = say(e);
  if (!body) return;
  // Bildirim hazır değilse damga vurulmaz: 15 dk penceresi boşa yanmasın,
  // hazır olduğunda ilk gerçek bildirim çıkabilsin.
  if (!S.notifyReady) return;
  lastNotifyAt.break = e.now;
  try {
    await sendNotification({ title, body });
  } catch {
    /* bildirim kanalı yoksa bant zaten görünür */
  }
}

/** Yeni döngü başlatır: uyarı bir kez çıkar, onaylanana kadar tekrar etmez. */
export function resetBreak(ms: number, note?: string): void {
  S.breakDueAt = Date.now() + ms;
  S.breakState = "waiting";
  S.breakVisible = false;
  if (note) log(note, "ok");
  render();
}

export function ackBreak(): void {
  resetBreak(BREAK_MS, "mola tamamlandı, 20 dk sonra yeni uyarı");
}

export function snoozeBreak(): void {
  resetBreak(SNOOZE_MS, "ertelendi, 5 dk sonra yeni uyarı");
}

export function setBreakEnabled(v: boolean): void {
  S.breakEnabled = v;
  setSetting("breakEnabled", v ? "1" : "0");
  if (!v) {
    S.breakState = "waiting";
    S.breakVisible = false;
    render();
  } else {
    resetBreak(BREAK_MS);
  }
}

/**
 * 20-20-20 turu.
 *
 * Kullanıcı boştaysa (ekrandan uzak) ya da oturum kilitliyse uyarı basılmaz;
 * ayrıca süresi geçmiş "borç" uyarısı kullanıcı geri döner dönmez patlamasın
 * diye döngü yeniden başlatılır. Kilit sinyali ön plan `lockapp.exe` yedeğidir;
 * WTS oturum ayrımı gerektiren gerçek bir API burada uydurulmaz.
 */
export async function tickBreak(): Promise<void> {
  if (!S.breakEnabled || S.breakState === "alerting") return;
  if (S.locked || isPaused()) return;
  if (Date.now() < S.breakDueAt) return;
  const h = new Date().getHours();
  if (h >= 0 && h < 7) return;
  const [idleSec, exe] = await Promise.all([
    invoke<number>("idle_seconds").catch(() => 0),
    foregroundExe(),
  ]);
  // I/O beklerken kullanıcı duraklattı/kilitledi, uyarı zaten çıktı ya da
  // döngü sıfırlandı (ack/snooze). Süresi geçmiş "borç" uyarısı patlamasın.
  if (!S.breakEnabled || (S.breakState as BreakState) === "alerting") return;
  if (S.locked || isPaused()) return;
  if (Date.now() < S.breakDueAt) return;
  if (breakInhibited(idleSec, isLockApp(exe))) {
    resetBreak(BREAK_MS);
    return;
  }
  S.breakState = "alerting";
  S.breakVisible = true;
  render();
  void notifyBreak();
}

// ---------- geçmiş ----------

export async function loadHistory(): Promise<void> {
  try {
    const lines = await invoke<string[]>("log_lines", { max: 50 });
    S.histLines = lines.slice().reverse();
  } catch (e) {
    S.histLines = [];
    log("log okunamadı: " + String(e), "bad");
  }
  try {
    S.stats = await invoke<StatsSummary>("stats_summary");
  } catch {
    S.stats = null;
  }
  render();
}

export type ClearLogsResult = "cleared" | "empty" | "failed" | "busy";

/**
 * v5.1/F4: temizleme + snapshot Rust'ta **tek** işlemdir. Renderer satır
 * kopyalamaz; geri alma yalnız sunucunun verdiği tek kullanımlık anahtarla
 * yapılır. Arada gelen yeni satırlar restore sırasında korunur.
 */
export async function clearLogs(): Promise<ClearLogsResult> {
  // Çift tık / eşzamanlı istek: ikinci çağrı yeni bir işlem başlatmaz.
  if (S.logClearing) return "busy";
  S.logClearing = true;
  try {
    const token = await invoke<number | null>("log_clear_with_undo");
    S.logUndo = token === null ? null : { token, at: Date.now() };
    await loadHistory();
    if (token === null) {
      log("kayıtlar zaten boş", "info");
      return "empty";
    }
    log("kayıtlar temizlendi", "ok");
    return "cleared";
  } catch (e) {
    // v5.1/F4 fix: Rust'ta başarısız temizleme önceki geri alma yuvasını
    // DEĞİŞTİRMEZ. Önceki geçerli anahtarı burada düşürmek onu erişilemez
    // kılardı; başarılı temizleme zaten `S.logUndo`'yu yenisiyle değiştirir.
    log("temizlenemedi: " + String(e), "bad");
    return "failed";
  } finally {
    S.logClearing = false;
  }
}

export type RestoreLogsResult = "restored" | "retry" | "stale" | "busy";

/**
 * Yalnız güncel (henüz tüketilmemiş) anahtarı geri alır. Eski/yeni temizleme
 * tarafından düşürülmüş anahtar "şu anki işlem" gibi sunulmaz.
 *
 * Rust sözleşmesi: geçersiz/kullanılmış anahtar hatası anahtarı zaten tüketmiş
 * sayılır; **geçici I/O hatasında anahtar korunur** ve tekrar denenebilir.
 * Bu yüzden yalnız açıkça geçersiz anahtar düşürülür.
 */
export async function restoreLogs(token: number): Promise<RestoreLogsResult> {
  if (S.logClearing) return "busy";
  if (!S.logUndo || S.logUndo.token !== token) return "stale";
  S.logClearing = true;
  try {
    await invoke("log_restore_undo", { token });
    if (S.logUndo?.token === token) S.logUndo = null;
    await loadHistory();
    log("kayıtlar geri getirildi", "ok");
    return "restored";
  } catch (e) {
    const msg = String(e);
    const text = msg.toLocaleLowerCase("tr");
    const invalid =
      text.includes("gecersiz") ||
      text.includes("geçersiz") ||
      text.includes("kullanilmis") ||
      text.includes("kullanılmış") ||
      text.includes("invalid") ||
      text.includes("already");
    if (invalid) {
      // Kesin: anahtar kullanılmış/başka temizlemeyle geçersizleşmiş.
      if (S.logUndo?.token === token) S.logUndo = null;
      log("kayıtlar geri getirilemedi (anahtar geçersiz): " + msg, "warn");
      return "stale";
    }
    // Geçici hata: anahtar korunur, kullanıcıya yeniden deneme sunulur.
    log("kayıtlar geri getirilemedi, yeniden denenecek: " + msg, "warn");
    return "retry";
  } finally {
    S.logClearing = false;
  }
}

// ---------- monitörler ----------

function monitorRow(id: string): MonitorRowState | null {
  return S.monitors.find((m) => m.info.id === id) ?? null;
}

/**
 * Seçim + değer tazeleme: liste değişince çağrılır. Seçim korunur; yoksa ilk
 * monitör (genelde dahili panel) seçilir ve tüm satırların yüzdesi okunur.
 */
function syncMonitors(): Promise<void> {
  if (S.monitors.length === 0) {
    S.monitorSel = null;
    S.monitorCtrlEnabled = false;
    render();
    return Promise.resolve();
  }
  const initial =
    S.monitorSel && S.monitors.some((m) => m.info.id === S.monitorSel)
      ? S.monitorSel
      : S.monitors[0].info.id;
  const jobs = S.monitors
    .filter((m) => m.info.id !== initial)
    .map((m) => refreshMonitorValue(m.info.id));
  return selectMonitor(initial).then(() => Promise.all(jobs)).then(() => undefined);
}

/** Açılışta bağlı monitörleri listeler; hata olursa boş listeyle devam edilir. */
export async function initMonitors(): Promise<void> {
  try {
    const list = await invoke<MonitorInfo[]>("monitor_list");
    S.monitors = (Array.isArray(list) ? list : []).map((info) => ({
      info,
      value: null,
      error: null,
      hdr: false,
      ctSupported: null,
    }));
  } catch (e) {
    S.monitors = [];
    log("monitörler okunamadı: " + String(e), "warn");
  }
  render();
  await refreshMonitorMeta();
  await syncMonitors();
}

/**
 * Monitör başına HDR ve donanımsal sıcaklık (MCCS) desteğini çeker. Hata
 * durumunda alanlar boş kalır ve komut başına yalnız bir kez log yazılır
 * (dakikalık turda spam yok).
 */
let hdrWarned = "";
let ctWarned = "";

async function refreshMonitorMeta(): Promise<void> {
  let hdrAll: HdrStatus[] = [];
  let ctInfo: ColorTempInfo[] = [];
  try {
    const raw = await invoke<HdrStatus[]>("hdr_status_all");
    hdrAll = Array.isArray(raw) ? raw : [];
    hdrWarned = "";
  } catch (e) {
    const msg = String(e);
    if (hdrWarned !== msg) {
      hdrWarned = msg;
      log("monitör HDR bilgisi okunamadı: " + msg, "warn");
    }
  }
  try {
    const raw = await invoke<ColorTempInfo[]>("monitor_color_temp_info");
    ctInfo = Array.isArray(raw) ? raw : [];
    ctWarned = "";
  } catch (e) {
    const msg = String(e);
    if (ctWarned !== msg) {
      ctWarned = msg;
      log("monitör sıcaklık desteği okunamadı: " + msg, "warn");
    }
  }
  const hdrMap = new Map(hdrAll.map((h) => [h.device, h.hdr === true]));
  const ctMap = new Map(ctInfo.map((c) => [c.device, c.supported === true]));
  for (const m of S.monitors) {
    m.hdr = hdrMap.get(m.info.id) ?? false;
    m.ctSupported = ctMap.has(m.info.id) ? (ctMap.get(m.info.id) ?? null) : null;
  }
  // duzeltme (md.6): HDR durumu bir önceki tura göre değiştiyse sıcak ton
  // yeniden uygulanır — kullanıcı HDR'ı sonradan açıp kapatınca ekran seçenek
  // değişene kadar sıcak (ya da soğuk) kalmasın. Duraklatma/kilit kuralı
  // burada da geçerlidir.
  const hdrChanged = S.hdrOn !== S.monitors.some((m) => m.hdr);
  S.hdrOn = S.monitors.some((m) => m.hdr);
  if (hdrChanged && !isPaused() && !S.locked) {
    void applyWarmth();
  }
  render();
}

/**
 * Hotplug: monitor_list tazeler. Yalnız id kümesi değiştiyse yeniden çizilir
 * (seçim korunur, yoksa ilk monitör); değişmediyse dokunulmaz — flicker yok.
 */
export async function refreshMonitorList(): Promise<void> {
  let list: MonitorInfo[] = [];
  try {
    list = await invoke<MonitorInfo[]>("monitor_list");
  } catch {
    return;
  }
  const next = Array.isArray(list) ? list : [];
  const ids = new Set(next.map((m) => m.id));
  const same = ids.size === S.monitors.length && S.monitors.every((m) => ids.has(m.info.id));
  if (same) {
    // Küme değişmese de HDR/sıcaklık desteği tazelenir (dışarıdan açılıp
    // kapatılabilir).
    await refreshMonitorMeta();
    return;
  }
  S.monitors = next.map((info) => {
    const prev = monitorRow(info.id);
    return prev ? { ...prev, info } : { info, value: null, error: null, hdr: false, ctSupported: null };
  });
  // Tak/çıkar sonrası hata ve yazma geçmişi çıkarılan monitörlere ait olabilir.
  S.monitorFailed = [];
  for (const key of Object.keys(S.lastAppliedByMonitor)) {
    if (!ids.has(key)) delete S.lastAppliedByMonitor[key];
  }
  log(`monitörler değişti: ${next.map((m) => m.name).join(", ") || "yok"}`, "ok");
  render();
  await refreshMonitorMeta();
  await syncMonitors();
}

/** Monitör seçimi: satır vurgulanır, değeri okununca slider dolar. */
export async function selectMonitor(id: string): Promise<void> {
  if (!monitorRow(id)) return;
  S.monitorSel = id;
  // Okuma donene kadar kontrol kapali: eski monitorun yuzdesiyle yeni
  // monitore yanlis deger yazilmasin.
  S.monitorCtrlEnabled = false;
  render();
  await refreshMonitorValue(id);
}

/** Tek monitörün parlaklığını okur: satır yüzdesini, seçiliyse slider'ı da günceller. */
export async function refreshMonitorValue(id: string): Promise<void> {
  const row = monitorRow(id);
  if (!row) return;
  try {
    const raw = await invoke<number>("brightness_get_monitor", { id });
    const pct = Math.max(0, Math.min(100, Math.round(raw)));
    row.value = pct;
    row.error = null;
    if (id === S.monitorSel) S.monitorCtrlEnabled = true;
  } catch (e) {
    row.value = null;
    row.error = String(e);
    log(`${row.info.name}: parlaklık okunamadı — ${String(e)}`, "bad");
    if (id === S.monitorSel) S.monitorCtrlEnabled = false;
  }
  render();
}

/** Seçili monitör harici mi ve Pro kilidi açık mı? (slider soluk + kilit kartı) */
export function monitorProLocked(): boolean {
  const sel = S.monitorSel ? monitorRow(S.monitorSel) : null;
  return !!sel && !sel.info.is_internal && !S.licensePro;
}

/** Seçili monitöre yazar; değer daima tam sayı (u8) ve 0-100 aralığında. */
export async function applyMonitorBrightness(value: number): Promise<void> {
  if (!S.monitorSel) return;
  const id = S.monitorSel;
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const row = monitorRow(id);
  const internal = row?.info.is_internal === true;
  if (monitorProLocked()) {
    log("harici monitör kontrolü Pro lisans gerektirir", "warn");
    render();
    return;
  }
  // Elle yazma hata durumunu sıfırlar: sonraki otomatik tur yine denesin.
  S.monitorFailed = S.monitorFailed.filter((x) => x !== id);
  monWriteChain = monWriteChain
    .then(async () => {
      await invoke("brightness_set_monitor", { id, value: pct });
      S.lastAppliedByMonitor[id] = pct;
      const r = monitorRow(id);
      if (r) {
        r.value = pct;
        r.error = null;
      }
      if (id === S.monitorSel) S.monitorCtrlEnabled = true;
      // Dahili panel ayni donanimi kullaniyor: otomatik turun tabanini
      // guncelle ki bir sonraki dakika elle secim hemen geri almasin.
      if (internal) {
        S.lastAppliedBright = pct;
        S.brightKnown = true;
      }
      log(`${row ? row.info.name : id}: parlaklık %${pct}`, "ok");
      render();
    })
    .catch((e) => {
      const msg = String(e);
      const r = monitorRow(id);
      if (r) r.error = msg;
      log(`${row ? row.info.name : id}: parlaklık yazılamadı — ${msg}`, "bad");
      // duzeltme v2.2 (D): monitör yazma hatası artık toast ile de görünür.
      toastErrOnce(`${row ? row.info.name : id}: parlaklık yazılamadı`, msg);
      render();
    });
  await monWriteChain;
}

/** Yazmalari siraya koyar: hizli +/− / slider DDC uzerinde yaris yaratmasin. */
let monWriteChain: Promise<void> = Promise.resolve();

/**
 * Otomatik karar uygulanınca harici monitörlere (is_internal === false) aynı
 * hedef değeri yazar. Yazmalar monWriteChain üzerinden sıraya girer; aynı değer
 * (fark < 3) tekrar yazılmaz, hata satırda görünür ve monitör başına bir kez
 * loglanır. Dahili paneli `brightness_set` (WMI) yönetir, burada dokunulmaz.
 */
export async function applyAutoMonitors(target: number): Promise<void> {
  const value = Math.max(0, Math.min(100, Math.round(target)));
  for (const m of S.monitors) {
    if (m.info.is_internal) continue;
    // Pro kapısı: ücretsiz sürümde harici monitörlere otomatik yazma denenmez —
    // backend zaten reddedecek, her turda hata logu şişmesin.
    if (!S.licensePro) continue;
    // 0 geçerli değerdir: undefined kontrolü falsy ile yapılmamalı.
    const prev = S.lastAppliedByMonitor[m.info.id];
    if (prev !== undefined && Math.abs(prev - value) < 3) continue;
    const id = m.info.id;
    const name = m.info.name;
    monWriteChain = monWriteChain
      .then(async () => {
        await invoke("brightness_set_monitor", { id, value });
        S.lastAppliedByMonitor[id] = value;
        S.monitorFailed = S.monitorFailed.filter((x) => x !== id);
        const r = monitorRow(id);
        if (r) {
          r.value = value;
          r.error = null;
        }
        render();
      })
      .catch((e) => {
        const msg = String(e);
        const r = monitorRow(id);
        if (r) r.error = msg;
        if (!S.monitorFailed.includes(id)) {
          S.monitorFailed = [...S.monitorFailed, id];
          log(`${name}: otomatik parlaklık yazılamadı — ${msg}`, "bad");
          // duzeltme v2.2 (D): otomatik yazma hatası da toast'a düşer (tek sefer).
          toastErrOnce(`${name}: parlaklık yazılamadı`, msg);
        }
        render();
      });
  }
  await monWriteChain;
}

// ---------- lisans ----------

/** Lisans durumunu çeker, kartı günceller ve monitör/profil kapılarını tazeler. */
export async function refreshLicense(): Promise<void> {
  try {
    const st = await invoke<LicenseStatus>("license_status");
    S.licenseStatus = st;
    S.licensePro = st?.pro === true;
    S.licenseError = null;
  } catch (e) {
    S.licenseStatus = null;
    S.licensePro = false;
    S.licenseError = "lisans durumu okunamadı: " + String(e);
  }
  render();
}

export async function activateLicense(key: string): Promise<void> {
  const trimmed = key.trim();
  if (!trimmed) {
    S.licenseError = "lisans anahtarı girin";
    render();
    return;
  }
  // duzeltme v2.2 (D): etkinleştirme busy → ok; hata yalnız #lic-err'de (inline).
  const busy = toast.busy("Lisans doğrulanıyor…");
  try {
    const st = await invoke<LicenseStatus>("license_activate", { key: trimmed });
    S.licenseStatus = st;
    S.licensePro = st?.pro === true;
    S.licenseError = null;
    if (S.licensePro) {
      busy.done("Lisans etkinleştirildi");
      log("Pro lisans etkinleştirildi", "ok");
      // Pro açılınca harici monitörler BİR SONRAKİ parlaklık değişimini
      // beklememeli: kullanıcı ödeme yaptı, ekranın o an uymasını bekler.
      // (Gerçek hata: gece tavanı hedefi sabitlediğinde hiç yazılmıyordu.)
      void applyAutoMonitors(S.lastAppliedBright ?? S.lastWarmApplied ?? 0);
    } else {
      closeTopToast();
      S.licenseError = "lisans geçerli değil";
      log("lisans geçerli değil", "warn");
    }
  } catch (e) {
    closeTopToast();
    S.licenseError = String(e);
    log("lisans etkinleştirilemedi: " + String(e), "bad");
  }
  render();
}

export async function deactivateLicense(): Promise<void> {
  try {
    const st = await invoke<LicenseStatus>("license_deactivate");
    S.licenseStatus = st;
    S.licensePro = st?.pro === true;
    S.licenseError = null;
    log("lisans kaldırıldı", "warn");
    toast.info("Lisans kaldırıldı");
  } catch (e) {
    S.licenseError = String(e);
    render();
    return;
  }
  render();
}

/** Ücretsiz sürümde profil sınırı doluysa true döner ve "Pro gerekli" yazar. */
function proProfileBlocked(): boolean {
  if (S.licensePro || S.profiles.length < FREE_MAX_PROFILES) return false;
  log(`Pro gerekli: ücretsiz sürümde en fazla ${FREE_MAX_PROFILES} profil`, "warn");
  return true;
}

// ---------- profiller ----------

export function selectForEdit(id: string): void {
  const p = S.profiles.find((x) => x.id === id);
  if (!p) return;
  S.draft = { ...p };
  S.editorDirty = false;
  // v4.0: düzenleyici ayrı görünüm — liste gizlenir (tam genişlik liste).
  S.editorOpen = true;
  renderEditor();
  render();
}

/**
 * Düzenleyiciden listeye dön (v4.0). Kaydedilmemiş değişiklik varsa
 * taslak atılır — kaydet/iptal aynı düğme değil, "Geri" bilinçli bir iptal.
 */
export function closeEditor(): void {
  S.editorOpen = false;
  S.editorDirty = false;
  const p = S.profiles.find((x) => x.id === S.activeId) ?? S.profiles[0];
  if (p) S.draft = { ...p };
  render();
}

export function updateDraft(patch: Partial<Profile>): void {
  S.draft = { ...S.draft, ...patch };
  S.editorDirty = true;
  renderEditor();
  render();
}

export function setMode(v: Mode): void {
  S.mode = v;
  setSetting("mode", v);
  resetPending();
  log("çalışma biçimi: " + MODE_LABEL[v]);
  render();
  void tick("tur");
}

export function setSource(v: Source): void {
  S.source = v;
  setSetting("source", v);
  resetPending();
  log("ışık varsayımı: " + SOURCE_LABEL[v]);
  render();
  void tick("tur");
}

export function setBlockList(items: string[]): void {
  S.blockItems = items;
  setSetting("blocklist", items.join(","));
  log("engelli liste güncellendi");
}

export function setAllowList(items: string[]): void {
  S.allowItems = items;
  setSetting("allowlist", items.join(","));
  log("izinli liste güncellendi");
}

/**
 * "Varsayılan listeleri geri getir" — iki uygulama listesini de fabrika
 * değerlerine döndürür. Tek tıkla silinen listeyi elle yeniden yazmak yerine
 * buraya basmak yeterli. Önceki hâl toast'ın "Geri al" eylemiyle döner.
 */
export function restoreDefaultLists(): void {
  const before = { block: S.blockItems.slice(), allow: S.allowItems.slice() };
  setBlockList(splitList(DEFAULT_BLOCKLIST));
  setAllowList(splitList(DEFAULT_ALLOWLIST));
  log("uygulama listeleri varsayılana döndü", "ok");
  toast.action("Uygulama listeleri varsayılana döndü", {
    action: {
      label: "Geri al",
      onAct: () => {
        setBlockList(before.block);
        setAllowList(before.allow);
        syncLists();
        render();
      },
    },
  });
  syncLists();
  render();
}

export function setSleep(
  key: "sleepStart" | "sleepEnd" | "sleepCap",
  value: number | string,
): void {
  let v: number;
  if (key === "sleepCap") {
    // Alan temizlenirse/bozulursa geçerli tavan korunur (varsayılan 15).
    v = parseSleepCap(String(value ?? ""), S.sleepCap);
    S.sleepCap = v;
  } else {
    const n = typeof value === "string" ? Number(value.trim()) : value;
    v = Number.isFinite(n) ? Math.round(n) : 0;
    if (key === "sleepStart") S.sleepStart = v;
    else S.sleepEnd = v;
  }
  setSetting(key, String(v));
  log("gece saatleri kaydedildi");
  // duzeltme v2.2 (D): gece koruması kaydı artık toast ile de görünür.
  toast.info("Gece saatleri kaydedildi");
  render();
}

export function toggleLock(): void {
  S.locked = !S.locked;
  setSetting("locked", S.locked ? "1" : "0");
  // duzeltme v2.2: manuel kilit çözülürken otomatik kilit kaydı da temizlenir.
  if (!S.locked) S.autoLockExe = null;
  log(
    S.locked ? "otomatik ayar kilitlendi" : "otomatik ayarın kilidi çözüldü",
    "warn",
  );
  render();
  void refresh();
}

export function applyProfile(p: Profile): void {
  S.activeId = p.id;
  saveActiveId(S.activeId);
  S.mode = p.mode;
  S.source = p.source;
  S.offset = p.offset;
  setSetting("mode", S.mode);
  setSetting("source", S.source);
  setSetting("brightOffset", String(S.offset));
  const key = `${p.theme}|${p.themeMode}`;
  // `appliedKey`, "uygulandı" logu ve toast YALNIZ yazma onaylanınca
  // güncellenir; yazımlar FIFO olduğu için geç biten eski istek yenisini
  // ezmez. `cli.json` yok/bozuksa arayüz uygulanmamış temayı göstermez.
  void writeTheme(p.theme, p.themeMode)
    .then(() => {
      void diskLog(`profil ${p.name}`, 0, S.lastAppliedBright, key);
      log(`profil uygulandı: ${p.name}`, "ok");
      // duzeltme v2.2 (D): başarı toast'ı da onaydan sonra.
      toast.ok(`${p.name} profili uygulandı`);
      render();
    })
    .catch((e) => {
      // Önceki `appliedKey` korunur: başarısız yazım "uygulandı" sayılmaz.
      log("tema değişmedi: " + String(e), "bad");
      toast.err(`"${p.name}" profil teması uygulanamadı`, { detail: String(e) });
      render();
    });
  resetPending();
  if (!S.editorDirty) {
    S.draft = { ...p };
    renderEditor();
  }
  render();
  void tick("profil");
}

export function saveDraft(name: string, apps: string[]): void {
  if (name.trim()) S.draft.name = name.trim();
  S.draft.apps = apps;
  S.profiles = upsertProfile(S.profiles, { ...S.draft });
  saveProfiles(S.profiles);
  S.editorDirty = false;
  // v4.0: kaydet listeye döner (düzenleyici ayrı görünüm).
  S.editorOpen = false;
  log(`profil kaydedildi: ${S.draft.name}`, "ok");
  // duzeltme v2.2 (D): profil kaydetme artık toast ile de görünür.
  toast.ok("Profil kaydedildi");
  // Aktif profil kaydedildiyse global state'i de ona göre senkronla.
  if (S.draft.id === S.activeId) {
    const offsetChanged = S.offset !== S.draft.offset;
    S.mode = S.draft.mode;
    S.source = S.draft.source;
    S.offset = S.draft.offset;
    setSetting("mode", S.mode);
    setSetting("source", S.source);
    setSetting("brightOffset", String(S.offset));
    const name = S.draft.name;
    void writeTheme(S.draft.theme, S.draft.themeMode)
      .then(() => render())
      .catch((e) => {
        // Önceki `appliedKey` korunur; kayıt başarısı tema yazımını garanti etmez.
        log("tema değişmedi: " + String(e), "bad");
        toast.err(`"${name}" profil teması uygulanamadı`, { detail: String(e) });
      });
    resetPending();
    // Kalibrasyon yalnız KAYDEDİLEN ve aktif olan ofsetten öğrenilir. Ofset
    // düğmeleri taslağı değiştiriyordu; orada `learnBrightness` çağrıldığında
    // gözlem yanlış tabana (S.offset) göre yazılıyordu — ~0 puanlık çöp veri.
    if (offsetChanged) void learnBrightness();
  }
  renderEditor();
  render();
}

export function addProfile(): void {
  if (proProfileBlocked()) return;
  if (S.profiles.length >= MAX_PROFILES) return;
  const p = createProfile(`Profil ${S.profiles.length + 1}`);
  S.profiles = upsertProfile(S.profiles, p);
  saveProfiles(S.profiles);
  S.draft = { ...p };
  S.editorDirty = false;
  S.editorOpen = true;
  renderEditor();
  render();
}

export function duplicateDraft(): void {
  if (proProfileBlocked()) return;
  if (S.profiles.length >= MAX_PROFILES) return;
  const p = duplicateProfile(S.draft);
  S.profiles = upsertProfile(S.profiles, p);
  saveProfiles(S.profiles);
  S.draft = { ...p };
  S.editorDirty = false;
  // duzeltme v2.2 (D): çoğaltma artık toast ile de görünür.
  toast.ok(`"${p.name}" profili çoğaltıldı`);
  renderEditor();
  render();
}

/** duzeltme v2.2 (D + madde 10): silinen profili Geri al ile eski yerine koyar. */
function restoreProfile(removed: Profile, idx: number): void {
  if (S.profiles.length >= MAX_PROFILES) return;
  if (S.profiles.some((p) => p.id === removed.id)) return;
  const next = S.profiles.slice();
  next.splice(Math.min(Math.max(idx, 0), next.length), 0, removed);
  S.profiles = next;
  saveProfiles(S.profiles);
  toast.ok(`"${removed.name}" profili geri getirildi`);
  render();
}

export function deleteDraft(): void {
  if (S.profiles.length <= 1) return;
  S.editorOpen = false;
  const removed = S.draft;
  const idx = S.profiles.findIndex((p) => p.id === removed.id);
  S.profiles = S.profiles.filter((p) => p.id !== removed.id);
  saveProfiles(S.profiles);
  if (S.activeId === removed.id) {
    S.activeId = S.profiles[0].id;
    saveActiveId(S.activeId);
    const next = S.profiles.find((p) => p.id === S.activeId);
    if (next) applyProfile(next);
  } else {
    saveActiveId(S.activeId);
    S.draft = { ...(S.profiles.find((p) => p.id === S.activeId) ?? S.profiles[0]) };
    S.editorDirty = false;
    renderEditor();
    render();
  }
  log("profil silindi", "warn");
  // duzeltme v2.2 (D): silme onaysız ama Geri al ile telafi edilebilir.
  toast.action(`"${removed.name}" profili silindi`, {
    action: { label: "Geri al", onAct: () => restoreProfile(removed, idx) },
  });
}

export function restoreSeeds(): void {
  // Geri getirme de yeni profil ekler: ücretsizde sınır doluysa Pro ister.
  if (proProfileBlocked()) return;
  const result = restoreSeedProfiles(S.profiles);
  S.profiles = result.profiles;
  saveProfiles(S.profiles);
  const parts: string[] = [];
  if (result.added > 0) parts.push(`+${result.added} profil`);
  if (result.appsRestored > 0) parts.push(`${result.appsRestored} uygulama listesi`);
  log(
    parts.length > 0 ? `hazır profiller geri getirildi (${parts.join(", ")})` : "hazır profiller zaten yerinde",
    parts.length > 0 ? "ok" : "warn",
  );
  if (parts.length > 0) {
    toast.ok(`Geri getirildi: ${parts.join(", ")}`);
  } else {
    toast.info("Hazır profiller ve uygulama listeleri zaten yerinde");
  }
  // Açık editör varsa taslağı tazele: aksi halde düğme listeyi diske yazarken
  // ekranda boş görünmeye devam ediyor ve "geri getirmedi" sanılıyordu.
  const draftProfile = S.profiles.find((p) => p.id === S.draft.id) ?? null;
  if (draftProfile) {
    S.draft = { ...draftProfile };
    S.editorDirty = false;
    renderEditor();
  }
  render();
}

// ---------- otomatik başlatma ----------

export async function autostartEnabled(): Promise<boolean> {
  try {
    return await invoke<boolean>("autostart_get");
  } catch {
    return false;
  }
}

export async function setAutostart(v: boolean): Promise<void> {
  try {
    await invoke("autostart_set", { enabled: v });
    // duzeltme v2.2 (D): açılışta başlatma değişimi toast ile görünür.
    toast.ok(v ? "Windows açılışında başlatma açıldı" : "Windows açılışında başlatma kapatıldı");
  } catch (e) {
    log("otomatik başlatma değiştirilemedi: " + String(e), "bad");
    toastErrOnce("Windows açılışında başlatma değiştirilemedi", String(e));
  }
}