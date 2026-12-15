// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/**
 * engine.ts — saf karar yardımcıları (DOM yok, invoke yok, `Date.now()` yok).
 *
 * Neden ayrı dosya: `orchestr.ts` her turda donanıma ve dosyaya dokunuyor;
 * "durduk yere kısıldı/parladı" şikâyetinin kuralları bu yüzden test
 * edilemiyordu. Buradaki fonksiyonlar yalnız sayı/nesne alır, sonuç döner —
 * `src/engine.test.ts` içinde `node --test` ile doğrulanır.
 *
 * Sayısal eğriler (seviye histerezi, sürekli parlaklık tabanı, adım kuralı,
 * sıcak ton eğrisi) Rust tarafındadır (`decide.rs`); burada onların
 * TÜKETİM kuralları var: ne zaman yazılır, ne zaman saygı gösterilir,
 * öğrenme nasıl uygulanır.
 */

/** Kamera ölçümünün seviyesi (Rust `decide::Level` ile aynı adlar). */
export type LightLevel = "dark" | "dim" | "normal" | "bright";
/** Ölçümün tonu. */
export type Tone = "cool" | "neutral" | "warm";

/** Bizim yazdığımız değer ve zamanı (dış müdahaleyi ayırt etmek için). */
export interface WriteRecord {
  value: number;
  at: number;
}

/** Plan §4.1/2: iki bağımsız ölçüm arası en az bu kadar süre olmalı. */
export const MEASURE_GAP_MS = 45_000;
/** Plan §4.1/5: dış müdahaleden sonra yazmama penceresi. */
export const RESPECT_MS = 15 * 60_000;
/** Okuma, bizim yazdığımızdan bu kadar saparsa "başkası yazdı" sayılır. */
export const EXTERNAL_DELTA = 6;
/** Bu süreden sonraki sapma normal adımla düzeltilir (ani sıçrama yok). */
export const EXTERNAL_WINDOW_MS = 90_000;
/** Plan §4.1/8: tema değişimi için en az bekleme. */
export const THEME_DWELL_MS = 10 * 60_000;
/** Plan §4.1/8: aynı karar için bağımsız tur sayısı. */
export const THEME_TURNS = 3;
/** Plan §4.1/7: öğrenilen delta sınırı (mutlak parlaklık değil). */
export const LEARN_DELTA_MAX = 20;
/** Plan §4.1/7: öğrenmenin uygulanması için en az farklı gün. */
export const LEARN_MIN_DAYS = 3;
/** Plan §4.1/7: en az gözlem. */
export const LEARN_MIN_OBS = 3;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Ölçüm gerçekten yeni mi? Kamera önbelleği (5/15 dk) aynı kareyi döndürür;
 * aynı kare "ikinci ölçüm" sayılırsa histerez boşa gider (PLAN-v3 §2/A2).
 */
export function isNewMeasurement(prevAt: number | null, at: number): boolean {
  if (prevAt === null) return true;
  if (!Number.isFinite(at) || !Number.isFinite(prevAt)) return false;
  return at > prevAt && at - prevAt >= MEASURE_GAP_MS;
}

/**
 * Turu tamamen atlatan durumlar. `current === 0` normalde kilit/ekran
 * kapanmasıdır (PLAN-v3 §2/A6); gece penceresinde 0 meşru olduğu için
 * yalnız hedef de sıfırsa yazmaya izin verilir.
 */
export function skipReason(p: {
  locked: boolean;
  current: number | null;
  desired: number;
}): string | null {
  if (p.locked) return "kilitli";
  if (p.current === 0 && p.desired > 0) return "ekran kapalı (okuma 0)";
  return null;
}

/**
 * Kayıtlı duraklatma hâlâ etkin mi? Saf: `Date.now()` çağırmaz, yalnız
 * karşılaştırır. Geçersiz/bitmiş/sonsuz bitiş duraklatma sayılmaz.
 */
export function pauseActive(until: number | null, now: number): boolean {
  if (until === null || !Number.isFinite(until) || !Number.isFinite(now)) return false;
  return until > now;
}

/**
 * Dış müdahale: son yazımızdan bu yana çok kısa süre geçmişken okuma
 * yazdığımızdan `EXTERNAL_DELTA`'dan fazla sapmışsa kullanıcı ya da başka
 * bir yazılım müdahale etmiştir. O zaman 15 dk yazmayız (PLAN-v3 §4.1/5).
 */
export function isExternalChange(
  current: number | null,
  lastWritten: WriteRecord | null,
  now: number,
): boolean {
  if (current === null || lastWritten === null) return false;
  if (now - lastWritten.at > EXTERNAL_WINDOW_MS) return false;
  return Math.abs(current - lastWritten.value) > EXTERNAL_DELTA;
}

/** Saygı penceresini uzatır (var olanın altına inmez). */
export function extendRespect(until: number, now: number): number {
  return Math.max(until, now + RESPECT_MS);
}

/** Öğrenilecek değer: kullanıcının seçtiği parlaklık eksi o anki taban. */
export function learnDelta(current: number | null, base: number): number | null {
  if (current === null || !Number.isFinite(current)) return null;
  return clamp(Math.round(current - base), -LEARN_DELTA_MAX, LEARN_DELTA_MAX);
}

/** Öğrenilmiş delta tabana eklenir (eski ±10 kelepçesi kaldırıldı). */
export function applyLearnDelta(base: number, delta: number | null): number {
  if (delta === null || !Number.isFinite(delta)) return base;
  return base + clamp(delta, -LEARN_DELTA_MAX, LEARN_DELTA_MAX);
}

/** Öğrenme uygulanabilir mi? En az 3 gözlem + 3 farklı gün (PLAN-v3 §4.1/7). */
export function learnAllowed(count: number, days: number): boolean {
  return count >= LEARN_MIN_OBS && days >= LEARN_MIN_DAYS;
}

/**
 * Okunaksız kombinasyon kapısı (PLAN-v3 §4.1/6): açık temada çok kısık
 * parlaklık okunmaz, koyu temada çok parlak parlaklık göz yorar.
 */
export function readableTarget(target: number, mode: string): number {
  const t = clamp(target, 0, 100);
  if (mode === "light" && t < 55) return 60;
  if (mode === "dark" && t > 80) return 80;
  return t;
}

/**
 * Nihai hedef: taban + öğrenme deltası + kullanıcı ofseti, alt sınır, tavan
 * (gece/okuma), 95 tavanı ve okunaksız kapı.
 *
 * `cap` açıkça verilmişse (gece tavanı, okuma kipi) okunaksız kapı uygulanmaz:
 * kullanıcı bilerek kısmıştır, motor onu geri açmaz.
 */
export function finalTarget(p: {
  base: number;
  learnDelta?: number | null;
  offset?: number;
  floor?: number;
  cap?: number | null;
  mode: string;
}): number {
  let t = applyLearnDelta(p.base, p.learnDelta ?? null) + (p.offset ?? 0);
  let floor = p.floor ?? 0;
  // Tavan alt sınırı EZER: kullanıcı gece tavanını 15 yaptıysa "ekran okunur
  // kalsın" diye 25'e çıkarmak onun açık isteğini iptal eder. Alt sınır yalnız
  // tavanın ALTINDA kalabildiği sürece korur (v3.0.2).
  if (p.cap !== null && p.cap !== undefined) {
    t = Math.min(t, p.cap);
    floor = Math.min(floor, p.cap);
  }
  t = Math.max(t, floor);
  t = Math.min(t, 95);
  if (p.cap === null || p.cap === undefined) t = readableTarget(t, p.mode);
  return Math.round(clamp(t, 0, 100));
}

/**
 * Gece tavanı metnini güvenli sayıya çevirir.
 *
 * Boş/geçersiz girdi **önceki geçerli değeri** korur (kullanıcı alanı
 * temizledi diye tavan sıfırlanmasın), o da yoksa varsayılan 15'tir.
 * Açıkça yazılan `0` geçerlidir; yalnız 00:00–01:30 içinde yazılır
 * (`sleepCapFor`). Negatif/sonsuz/NaN "geçerli" değildir.
 */
export function parseSleepCap(raw: string, previous: number | null): number {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text !== "") {
    const n = Number(text);
    if (Number.isFinite(n) && n >= 0) return Math.min(100, Math.round(n));
  }
  const prev =
    previous !== null && Number.isFinite(previous) && previous >= 0
      ? Math.min(100, Math.round(previous))
      : null;
  return prev ?? 15;
}

/**
 * Gece tavanını yazılabilir hedefe çevirir.
 *
 * 00:00–01:30 **dahil** gece penceresinde `0` meşrudur (ekran tamamen
 * kısılabilir). Dışında otomatik yazımın `0` olması ekranı karartır; bu
 * yüzden `0` gerçek bir sonuca (`1`) çekilir. Pozitif tavanlara dokunulmaz
 * (Rust'ın parlaklık adımı aynı kalır). Bozuk tavan 15'e düşer.
 */
export function sleepCapFor(cap: number, hour: number, minute: number): number {
  const c =
    Number.isFinite(cap) && cap >= 0 ? Math.min(100, Math.round(cap)) : 15;
  const h = Number.isFinite(hour) ? Math.floor(hour) : -1;
  const m = Number.isFinite(minute) ? Math.floor(minute) : -1;
  const night = h === 0 || (h === 1 && m >= 0 && m <= 30);
  if (night) return c;
  return c > 0 ? c : 1;
}

/**
 * Saat dilimine göre önerilen palet ("Günün rengi").
 *
 * v3.1: motorun parçası (saf) — önceden orchestr.ts'teydi, orada Tauri importu
 * olduğu için test edilemiyordu. Artık `npm test` saat aralıklarını doğruluyor.
 */
export function paletteForHour(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 7 && h < 11) return "fildisi"; // sabah: aydınlık kâğıt
  if (h >= 11 && h < 17) return "kagit"; // gündüz: nötr açık
  if (h >= 17 && h < 20) return "gunbatimi"; // akşam: sıcak amber
  if (h >= 20 && h < 23) return "obsidyen"; // gece başı: sıcak kömür
  return "gece"; // gece: derin lacivert
}

/**
 * Paletin kısa adı (UI'da "şu an akşam · otomatik palet: gunbatimi" için).
 * `paletteForHour` ile AYNI aralıkları kullanmalı — test ikisini birlikte
 * doğruluyor (etiket ile palet çelişirse kullanıcıya yanlış bilgi gider).
 */
export function palettePhaseLabel(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 7 && h < 11) return "sabah";
  if (h >= 11 && h < 17) return "gündüz";
  if (h >= 17 && h < 20) return "akşam";
  if (h >= 20 && h < 23) return "gece başı";
  return "gece";
}

/**
 * Tema değişim kapısı: son değişimden `THEME_DWELL_MS` geçmeli ve aynı karar
 * en az `required` bağımsız turda görülmeli (PLAN-v3 §4.1/8). Elle seçim
 * bu kapıyı kullanmaz — kullanıcı niyeti her zaman öndedir.
 */
export function themeGate(p: {
  now: number;
  lastAt: number | null;
  turns: number;
  required?: number;
}): { ok: boolean; reason: "ok" | "dwell" | "turns" } {
  if (p.lastAt !== null && p.now - p.lastAt < THEME_DWELL_MS) {
    return { ok: false, reason: "dwell" };
  }
  if (p.turns < (p.required ?? THEME_TURNS)) return { ok: false, reason: "turns" };
  return { ok: true, reason: "ok" };
}

const TONE_ORDER: Tone[] = ["cool", "neutral", "warm"];

/**
 * Tema değişimi **kullanıcı niyeti** mi, yoksa otomatik turun kararı mı?
 *
 * Niyet varsa dwell ve tur sayısı beklenmez; yoksa 10 dk + 3 tur kuralı işler.
 * Niyet kaynakları: "Şimdi uygula" düğmesi, açılış, ve **uygulamaya bağlı
 * profil**. Sonuncusu kritik: bağlı profil, o uygulama ön plana geldiği turda
 * devralır (AGENTS kuralı). Dwell beklenirse alt-tab eden kullanıcıda bekleyen
 * anahtar her turda değişir, sayaç sıfırlanır ve profil teması hiç uygulanmaz
 * (canlı log: 40 tur boyunca `want=` gidip geliyor, `applied` sabit kalıyordu).
 */
export function isIntentTheme(p: { reason: string; bound: boolean }): boolean {
  return p.bound || p.reason === "manuel" || p.reason === "açılış";
}

/**
 * Ton için son üç örneğin medyanı (PLAN-v3 §4.1/1). Üçten az örnek varsa son
 * örnek kullanılır; tanınmayan ton `neutral` sayılır. Tek bir gürültülü kare
 * tonu oynatamaz.
 */
export function medianTone(tones: string[]): Tone {
  const known = tones
    .filter((t): t is Tone => (TONE_ORDER as string[]).includes(t))
    .slice(-3);
  if (known.length === 0) return "neutral";
  if (known.length < 3) return known[known.length - 1];
  return [...known].sort((a, b) => TONE_ORDER.indexOf(a) - TONE_ORDER.indexOf(b))[1];
}

/** Seviye için pref anahtarı: `dim/warm`. */
export function lightKey(level: string, tone: string): string {
  return `${level}/${tone}`;
}

/**
 * Yazılan değer hedeften bu kadar uzaksa tur "tutmadı" sayılır ve tekrar
 * denenir; yakınsa yazım başarılı kabul edilir (WMI ±1 oynayabilir).
 */
export const WRITE_TOLERANCE = 3;

/**
 * "Bağımsız tur" sayacı: tema kapısı aynı kararın kaç ayrı turda görüldüğünü
 * sayar (PLAN-v3 §4.1/8). Önbellekten dönen kamera karesi tur saymaz.
 *
 * v2.11.1 — **kamera yoksa tur sayılır.**
 * Kural `cam !== null && isNewMeasurement(...)` idi; kamera okunamayınca
 * (zaman moduna düşüldüğünde) sayaç hiç ilerlemiyordu ve tema kapısı kalıcı
 * olarak 1/3'te asılı kalıyordu. Canlı log'da dokuz dakika boyunca
 * `note=bekliyor 1/3` görüldü: parlaklık uygulanıyor, tema hiç değişmiyordu.
 * Kameranın olmadığı durumda karar zamana dayanır ve her tur kendi
 * gözlemidir — önbellek diye bir şey yok.
 */
export function isIndependentTurn(p: {
  camAt: number | null;
  lastCountedAt: number | null;
}): boolean {
  if (p.camAt === null) return true;
  return isNewMeasurement(p.lastCountedAt, p.camAt);
}

/**
 * Isınma şiddeti (0-100) → harici monitörün DDC/CI renk sıcaklığı (Kelvin).
 *
 * v3.0: sıcak ton iki katmanda çalışır — yazılımsal gamma (her ekran) ve
 * monitörün kendi VCP 0x0C ayarı (harici, Pro). İkisinin aynı dili konuşması
 * için tek eşleme: 0 → 6500 K (nötr), 100 → 3000 K (belirgin sıcak).
 * Ara değerler doğrusal; 100 K'a yuvarlanır (monitörler 100 K adım bildirir).
 */
export function warmthToKelvin(warmth: number): number {
  if (!Number.isFinite(warmth)) return 6500;
  const w = Math.max(0, Math.min(100, Math.round(warmth)));
  const k = 6500 - ((6500 - 3000) * w) / 100;
  return Math.round(k / 100) * 100;
}
// ---------- v3.5: akilli otomasyon (saf) ----------

/**
 * Bosta kalinca hedef parlakligi dusurur.
 *
 * Neden: kullanici 10 dakikadir bilgisayara dokunmuyorsa tam parlaklik
 * gereksiz (goz yorgunlugu + guc). Esikler kademeli: 10 dk -> -15, 30 dk -> -25.
 * Taban 20: okunabilirligin altina inilmez.
 */
export function idleDim(base: number, idleSeconds: number): number {
  if (!Number.isFinite(base) || !Number.isFinite(idleSeconds)) return base;
  const b = Math.max(0, Math.min(100, Math.round(base)));
  const cut = idleSeconds < 600 ? 0 : idleSeconds < 1800 ? 15 : 25;
  // 20 tabanı yalnız okunabilirlik içindir; kullanıcı tavanı 0/düşük pozitif
  // yaptıysa boşta bunu **yükseltmez**. Aksi halde gece tavanı 0 iken boşta
  // 20'ye çıkıp açık niyeti ezip ekranı aydınlatıyordu.
  return Math.min(b, Math.max(20, b - cut));
}

/** 20-20-20 uyarısını bastıran boşta süresi (10 dk). */
export const BREAK_IDLE_SEC = 600;

/**
 * 20-20-20 uyarısı bu turda basılmalı mı?
 *
 * Kullanıcı zaten ekrandan uzaktaysa (boşta) ya da oturum kilitliyse mola
 * uyarısı anlamsız/görünmez. Kilit sinyali şimdilik ön plan `lockapp.exe`
 * yedeğinden gelir; WTS oturum ayrımı için ayrı bir API uydurulmaz.
 */
export function breakInhibited(
  idleSec: number,
  locked: boolean,
  idleThresholdSec: number = BREAK_IDLE_SEC,
): boolean {
  if (locked) return true;
  if (!Number.isFinite(idleSec)) return false;
  const threshold = Number.isFinite(idleThresholdSec) ? idleThresholdSec : BREAK_IDLE_SEC;
  return idleSec >= threshold;
}

/** Pil seviyesine gore olcum araligi (sn) ve parlaklik adim kisiti. */
export function batteryPlan(
  pct: number,
  charging: boolean,
): { camEverySec: number; stepLimit: number } {
  // Sarjdayken pil tasarrufu anlamsiz: tam cozunurlukte kal.
  if (charging || !Number.isFinite(pct)) return { camEverySec: 300, stepLimit: 8 };
  if (pct >= 30) return { camEverySec: 300, stepLimit: 8 };
  if (pct >= 20) return { camEverySec: 600, stepLimit: 6 };
  if (pct >= 10) return { camEverySec: 1200, stepLimit: 4 };
  return { camEverySec: 1800, stepLimit: 3 };
}

/** Medya oynaticisi exe adlari (kucuk harf, .exe ile). */
const MEDIA_APPS = new Set([
  "vlc.exe",
  "mpv.exe",
  "mpvnet.exe",
  "mpc-hc.exe",
  "mpc-hc64.exe",
  "mpc-be.exe",
  "mpc-be64.exe",
  "potplayer.exe",
  "potplayermini.exe",
  "potplayermini64.exe",
  "wmplayer.exe",
  "kodi.exe",
  "plex.exe",
  "plexmediaplayer.exe",
]);

/**
 * On plandaki uygulama medya oynaticisi mi?
 *
 * Neden: video izlerken renk sadakati onemli; ekrani sarartmak sahneyi bozar.
 * Tam ekran sart degil - pencere icinde oynatirken de ayni sorun var.
 */
export function isMediaApp(exe: string): boolean {
  if (typeof exe !== "string") return false;
  const name = exe.trim().toLowerCase().split(/[\\/]/).pop() ?? "";
  return MEDIA_APPS.has(name);
}

/**
 * Tanınmış masaüstü oyun exe'leri (dosya adı, tam yol değil).
 *
 * Boost yalnız burada adı geçen oyunlara ve `MEDIA_APPS` oynatıcılarına
 * açılabilir. Tarayıcı, PDF okuyucu ya da kullanıcının engel listesine
 * eklediği keyfi bir uygulama "gerçek medya" sayılmaz — tam ekran olması
 * tek başına yetmez (v5.1/F2).
 */
const GAME_APPS = new Set([
  "cs2.exe",
  "csgo.exe",
  "dota2.exe",
  "valorant-win64-shipping.exe",
  "league of legends.exe",
  "rocketleague.exe",
  "fortniteclient-win64-shipping.exe",
  "gta5.exe",
  "rdr2.exe",
  "eldenring.exe",
  "witcher3.exe",
  "cyberpunk2077.exe",
  "overwatch.exe",
  "destiny2.exe",
  "r5apex.exe",
  "rainbowsix.exe",
  "rainbowsix_dx11.exe",
  "tslgame.exe",
  "bg3.exe",
  "bg3_dx11.exe",
  "sc2.exe",
  "wow.exe",
  "hearthstone.exe",
  "ffxiv.exe",
  "ffxiv_dx11.exe",
  "osu!.exe",
  "minecraft.windows.exe",
]);

/**
 * Ön plandaki exe gerçek bir video oynatıcısı ya da tanınmış oyun mu?
 *
 * `frontIsGenuineMedia` yalnız buradan beslenir. `allowItems` / engel listesi
 * bu kapıya girmez: listede olmak uygulamayı medya yapmaz.
 */
export function isGenuineMediaApp(exe: string): boolean {
  if (typeof exe !== "string") return false;
  const name = exe.trim().toLowerCase().split(/[\\/]/).pop() ?? "";
  return MEDIA_APPS.has(name) || GAME_APPS.has(name);
}

// ---------- 5.1.2: tarayıcı tam ekran videosu (saf) ----------

/**
 * Boost'a aday tarayıcı exe'leri (dosya adı, küçük harf). Bilerek
 * `isGenuineMediaApp`'e GİRMEZLER: tarayıcı genel medya sayılmaz; yalnız
 * backend'in taze GSMTC kanıtı (`browser_video_active === true`) ile
 * tam ekrandayken boost alabilirler. Sıradan F11 boost almaz.
 */
const BROWSER_VIDEO_APPS = new Set(["chrome.exe", "zen.exe"]);

/** Exe tam olarak chrome.exe / zen.exe mi? (yol öneki kırpılır, kayıt duyarsız) */
export function isBrowserVideoExe(exe: string): boolean {
  if (typeof exe !== "string") return false;
  const name = exe.trim().toLowerCase().split(/[\\/]/).pop() ?? "";
  return BROWSER_VIDEO_APPS.has(name);
}

export interface BrowserBoostInput {
  optedIn: boolean;
  /** Backend kanıtı; yalnız sıkı `true` sayılır (hata/truthy string değil). */
  evidence: unknown;
  exe: string | null;
  fullscreen: boolean;
  allowlisted: boolean;
  locked: boolean;
  paused: boolean;
  fixed: boolean;
  doNotTouch: boolean;
}

/**
 * Tarayıcı videosu boost kapısı (saf). Hepsi aynı anda gerekli:
 * opt-in + sıkı kanıt + tam olarak chrome/zen + tam ekran + allowlist'te
 * değil + kilit/duraklatma/sabit yok + saygı penceresi kapalı değil.
 */
export function browserBoostEligible(i: BrowserBoostInput): boolean {
  return (
    i.optedIn &&
    i.evidence === true &&
    isBrowserVideoExe(i.exe ?? "") &&
    i.fullscreen &&
    !i.allowlisted &&
    !i.locked &&
    !i.paused &&
    !i.fixed &&
    !i.doNotTouch
  );
}

// ---------- v5.1/F2: boost uygunlugu + guvenli geri donus ----------

/**
 * Oyun/video sirasinda %100 boost'un bu turda yazilip yazilmayacagi.
 *
 * `allowlist` bilerek yoktur: izin listesi dondurma kararini etkiler, boost
 * uygunlugunu degil. `frontIsGenuineMedia` çağıran tarafından yalnız
 * `isGenuineMediaApp` ile doldurulur. Varsayilan `gameBright` kapalidir;
 * opt-in olmadan hicbir boost yazilmaz.
 */
export interface BoostInput {
  optedIn: boolean;
  frontIsGenuineMedia: boolean;
  locked: boolean;
  paused: boolean;
  dayOff: boolean;
  doNotTouch: boolean;
}

export function boostEligible(i: BoostInput): boolean {
  return (
    i.optedIn &&
    i.frontIsGenuineMedia &&
    !i.locked &&
    !i.paused &&
    !i.dayOff &&
    !i.doNotTouch
  );
}

/**
 * Boost'u geri yazmak guvenli mi?
 *
 * - `wrote`: yalniz bizim gercekten yazdigimiz bir boost geri alinir.
 * - Kilit/duraklatma: yazim ertelenir (cagiran `boostRestorePending` tutar).
 * - `lastWritten` ile okunan deger arasindaki fark `tolerance`i asarsa
 *   kullanici ya da baska donanim mudahale etmistir; dokunmayiz.
 */
export function boostRestoreAllowed(p: {
  wrote: boolean;
  lastWritten: number | null;
  current: number;
  locked: boolean;
  paused: boolean;
  tolerance?: number;
}): boolean {
  if (!p.wrote) return false;
  if (p.locked || p.paused) return false;
  if (p.lastWritten === null || !Number.isFinite(p.lastWritten)) return false;
  if (!Number.isFinite(p.current)) return false;
  const tolerance = p.tolerance ?? WRITE_TOLERANCE;
  return Math.abs(p.current - p.lastWritten) <= tolerance;
}

/**
 * Okunan/yazılan parlaklığı güvenilir bir sayıya çevirir.
 *
 * 0 **geçerli** bir okumadır (ekran kapalı olabilir); `verified || 100`
 * kalıbı 0'ı gizleyip sahte sahiplik üretmemeli. Geçersiz/aralık dışı
 * girdide `null` döner — çağıran yazmaz, sahiplik iddia etmez.
 */
export function credibleBrightness(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const v = Math.round(value);
  if (v < 0 || v > 100) return null;
  return v;
}

/**
 * Bu okumadan yola çıkıp boost yazılır mı?
 *
 * 0 = ekran kapalı (ya da geçici geçersiz okuma): dokunma. 100'e yakın
 * değer zaten hedefte: yazma, geri dönülecek fark da yok. Bozuk girdi
 * false. Böylece boost hiçbir zaman 0'ı "önceki değer" diye saklamaz.
 */
export function boostStartAllowed(current: number | null): boolean {
  const v = credibleBrightness(current);
  return v !== null && v > 0 && v < 99;
}

/**
 * Boost geri dönüşünün yazacağı hedef; `null` = yazma.
 *
 * Kurallar:
 * - Önceki değer **aynen** döner; yapay bir taban (20 vb.) yükseltilmez.
 * - 0 yalnız gece penceresinde (00:00–01:30) meşrudur; dışında 0'a dönüş
 *   ekranı karartır, bu yüzden yazılmaz.
 * - Geçersiz/aralık dışı girdi `null`.
 */
export function boostRestoreTarget(
  prev: number | null,
  hour: number,
  minute: number,
): number | null {
  const v = credibleBrightness(prev);
  if (v === null) return null;
  if (v === 0) {
    const h = Number.isFinite(hour) ? hour : -1;
    const m = Number.isFinite(minute) ? minute : -1;
    const nightWindow = h === 0 || (h === 1 && m >= 0 && m <= 30);
    if (!nightWindow) return null;
  }
  return v;
}

/**
 * İki tur arasındaki boşluk "normalden uzun" mu? Yani sistem uyudu mu?
 *
 * Neden gerekli: uyku sırasında zamanlayıcılar durur. Uyanınca ilk tur
 * normalden çok sonra gelir — bu, sürücünün gamma rampasını/parlaklığı
 * sıfırlamış olabileceğinin tek güvenilir işaretidir (Tauri'de güç olayı
 * dinleme API'si yok). Bozuk girdide `false`: yanlış kurtarma yapmaktansa
 * hiç yapmamak yeğdir.
 */
export function wakeGap(prevMs: number, nowMs: number, tickMs: number): boolean {
  if (!Number.isFinite(prevMs) || !Number.isFinite(nowMs) || !Number.isFinite(tickMs)) {
    return false;
  }
  // Açılışta `lastAct` henüz 0'dır: ilk tur "uykudan dönüş" değildir.
  if (prevMs <= 0) return false;
  // Saat geri alındıysa (NTP düzeltmesi) uyku sayma.
  if (nowMs <= prevMs) return false;
  // Bir tur + 60 sn pay: yavaş bir tur (kamera, DDC) tek başına tetiklemesin.
  return nowMs - prevMs > tickMs + 60_000;
}

/**
 * Boşta dönüşünde hedefe kaç adımda gidileceğini hesaplar.
 *
 * Neden: dakikalık tur tek adım (≤8) atıyor; boşta −25'lik düşüşten sonra
 * kullanıcı ekrana döndüğünde ekran **dakikalarca** karanlık kalıyordu.
 * Ani sıçrama da istenmiyor ("ekran bir anda parladı"): 3–4 saniyelik
 * yumuşak rampa en iyisi. `maxSteps` tur süresini kısıtlar
 * (5 × 700 ms ≈ 3,5 sn).
 *
 * Kural: 2 puandan küçük fark için tek adım (gereksiz ara değer yok);
 * dönüş değeri her zaman `to` ile biter. Bozuk girdi → boş dizi
 * (yanlış yazmaktansa hiç yazmamak yeğdir).
 */
export function rampSteps(from: number, to: number, maxSteps = 5): number[] {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
  const a = Math.max(0, Math.min(100, Math.round(from)));
  const b = Math.max(0, Math.min(100, Math.round(to)));
  if (a === b) return [];
  const gap = Math.abs(b - a);
  const steps = Math.max(1, Math.min(maxSteps, Math.ceil(gap / 2)));
  const out: number[] = [];
  for (let i = 1; i <= steps; i++) out.push(Math.round(a + ((b - a) * i) / steps));
  return out;
}

// ---------- kamera tazeliği + ortak kadans (saf) ----------

/** Başarısız kamera denemesinden sonra otomatik yeniden deneme payı. */
export const CAM_FAILED_RETRY_MS = 30_000;

/** Örnek `at`, `now` anında `cadenceMs` penceresinde taze mi? (`age <= cadence`). */
export function isFresh(at: number, now: number, cadenceMs: number): boolean {
  if (!Number.isFinite(at) || !Number.isFinite(now) || !Number.isFinite(cadenceMs)) return false;
  return sampleAge(at, now) <= cadenceMs;
}

/** Örnek yaşı milisaniye; gelecek/negatif yaş 0'a kelepçelenir. */
export function sampleAge(at: number, now: number): number {
  if (!Number.isFinite(at) || !Number.isFinite(now)) return 0;
  return Math.max(0, now - at);
}

/**
 * Kamera denemesi şimdi yapılmalı mı?
 *
 * - `force`: yalnız explicit measure yolları (`manuel`/`flyout`) verir.
 * - Otomatik akış: taze önbellek yoksa kadans dolmuşsa dener; başarısız
 *   denemeler 30 sn içinde yeniden denenmez. Kadansın kendisi dışarıdan verilir.
 */
export function shouldSample(
  force: boolean,
  lastAt: number,
  lastFailedAt: number,
  now: number,
  cadenceMs: number,
): boolean {
  if (force) return true;
  const at = Number.isFinite(lastAt) ? lastAt : 0;
  const failedAt = Number.isFinite(lastFailedAt) ? lastFailedAt : 0;
  const invalidatedByFailure = failedAt > 0 && failedAt >= at;
  const sampleValid = isFresh(at, now, cadenceMs) && !invalidatedByFailure;
  if (sampleValid) return false;
  const failedRecently = failedAt > 0 && now - failedAt < CAM_FAILED_RETRY_MS;
  return !failedRecently;
}

// ---------- monitör Kelvin sonucu (v5.1/F4, saf) ----------

/**
 * Rust `monitor_set_color_temp` dönüşü. `written.kelvin` **komut edilen**
 * değerdir; DDC readback yapılmadığı için doğrulanmış okuma değildir.
 */
export type KelvinOutcome =
  | { status: "written"; kelvin: number }
  | { status: "deferred"; reason: string }
  | { status: "unchanged"; kelvin: number; last_kelvin: number; reason: string }
  | { status: "unsupported"; reason: string }
  | { status: "failed"; reason: string };

export interface KelvinDecision {
  /** Bu istek "oturdu" sayılıyorsa önbelleğe yazılacak değer; yoksa null. */
  cache: number | null;
  /** Donanım yolu gerçekten uygulandı/uygulanmış sayıldı mı? */
  hw: boolean;
  /** Elle seçimde yazılımsal gamma yedeğine düşülmeli mi? */
  fallback: boolean;
  /** Sakin kullanıcı metni. */
  note: string;
  tone: "ok" | "warn" | "info";
}

/**
 * Kelvin sonucunu iki yolun (otomatik tur + elle seçim) ortak kararına çevirir.
 *
 * - `written`: istenen (komut edilen) değer önbelleğe alınır. Gerçekleşen
 *   (quantize edilmiş) değer önbelleğe alınsaydı aynı istek her turda yeniden
 *   gönderilir, imkânsız istek döngüsü doğardı.
 * - `unchanged`: monitör zaten hedefte; önbellek istenen değere çekilir, not
 *   gerçek son K'yı söyler.
 * - `deferred`: önbellek yok → doğal kadansla yeniden denenir. Elle seçimde
 *   kullanıcı sonuç beklediği için yazılımsal gamma yedeği işaretlenir.
 * - `unsupported`/`failed`: önbellek yok; elle seçimde yazılımsal yedeğe düş.
 */
export function kelvinDecision(
  outcome: KelvinOutcome,
  requested: number,
  manual: boolean,
): KelvinDecision {
  switch (outcome.status) {
    case "written":
      return {
        cache: requested,
        hw: true,
        fallback: false,
        note: `monitör renk sıcaklığı ${outcome.kelvin} K yazıldı (sürücü kabulü; readback yok)`,
        tone: "ok",
      };
    case "unchanged":
      return {
        cache: requested,
        hw: true,
        fallback: false,
        note: `monitör zaten ${outcome.last_kelvin} K'de; yazma gerekmedi`,
        tone: "ok",
      };
    case "deferred":
      return {
        cache: null,
        hw: false,
        fallback: manual,
        note: manual
          ? `monitör renk sıcaklığı ertelendi (${outcome.reason}); yazılımsal sıcak ton kullanıldı`
          : `monitör renk sıcaklığı ertelendi (${outcome.reason}); sonraki turda yeniden denenecek`,
        tone: manual ? "warn" : "info",
      };
    case "unsupported":
      return {
        cache: null,
        hw: false,
        fallback: manual,
        note: manual
          ? `monitör renk sıcaklığını desteklemiyor (${outcome.reason}); yazılımsal sıcak ton kullanıldı`
          : `monitör renk sıcaklığını desteklemiyor (${outcome.reason})`,
        tone: "warn",
      };
    case "failed":
      return {
        cache: null,
        hw: false,
        fallback: manual,
        note: manual
          ? `monitör renk sıcaklığı yazılamadı (${outcome.reason}); yazılımsal sıcak ton kullanıldı`
          : `monitör renk sıcaklığı yazılamadı (${outcome.reason})`,
        tone: "warn",
      };
  }
}
