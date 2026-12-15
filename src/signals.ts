// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/signals.ts — yedek gözcünün beyni (saf, test edilebilir)

   Üç katmanlı uyanmanın ORTA katmanı:
     1. Win32 kancası (src-tauri/src/watch.rs)   ~30 ms, ön plan + kilit
     2. Bu gözcü (1 sn)                          ≤1 sn, HER şey
     3. 60 sn'lik tur                            taban

   Bu dosya DOM'a ve Tauri'ye dokunmaz; karar `signalChanged`'te.
   Neden gerekli: kanca bir gün sessizce ölürse (mesaj pompası bloklanır,
   politika engeller) ürün 60 saniyeye düşmemeli.
   ═══════════════════════════════════════════════════════════════════ */

/** Gözcü aralığı. Üç Win32 çağrısı toplam <1 ms; 1 sn CPU'ya ~%0.1. */
export const POLL_MS = 1000;

/** Olay kaynaklı iki tick arası en az bu kadar (Alt-Tab fırtınası sınırı).
 *
 * v3.8.1: 5 sn → 2,5 sn. Kullanıcı geri bildirimi: tam ekrana geçince
 * parlaklık "gecikmeli" artıyordu. Gözcü zaten 1 sn'de bir bakıyor; kapı
 * 5 sn olunca en kötü durum 1 + 5 = 6 sn gecikme oluyordu. 2,5 sn ile
 * en kötü 3,5 sn — hâlâ fırtına koruması (5 hızlı Alt-Tab ≈ 1 sn). */
export const MIN_EVENT_GAP_MS = 2500;

export interface Signal {
  /** Ön plandaki süreç adı, küçük harf. Bilinmiyorsa null. */
  exe: string | null;
  /** Ön planda gerçek tam ekran uygulama var mı. */
  fullscreen: boolean;
  /** Boştaki sürenin kovası (0/1/2) — saniye değeri değil, eşik geçişi. */
  idleBucket: number;
  /** Windows kilit ekranı önde mi. */
  locked: boolean;
  /** 5.1.2: aynı pencerede oynayan tarayıcı videosu kanıtı (backend probe).
   *  `undefined` = sorulmadı → `false` sayılır; değişim karşılaştırması
   *  normalize eder, böylece alan eklenmemiş eski sinyaller sahte tick üretmez. */
  browserVideo?: boolean;
}

/**
 * Boşta süresi → kova. Karar motoru 10 dk ve 30 dk eşiklerini kullanıyor
 * (`engine.idleDim`), bu yüzden kova da o eşiklerde değişir: her saniye
 * değişen bir sayı tick'i her saniye tetiklerdi.
 */
export function idleBucket(seconds: number): number {
  // NaN/negatif = bilinmiyor → 0 (yanlış alarm verme).
  // +Infinity = kesinlikle boşta → 2 (aksi hâlde "hiç boşta değil" derdi).
  if (Number.isNaN(seconds) || seconds < 0) return 0;
  if (seconds < 600) return 0;
  if (seconds < 1800) return 1;
  return 2;
}

/**
 * Olay kapısı: iki olay kaynaklı tick arasında en az `MIN_EVENT_GAP_MS`.
 *
 * Neden gerekli: kanca (30 ms) ve yedek gözcü (1 sn) AYNI değişimi
 * görebilir; hızlı Alt-Tab fırtınasında ikisi birden tick tetiklerse
 * karar yolu gereksiz yere tekrar koşar. Canlı testte 5 hızlı Alt-Tab
 * → 2 tick 1 sn arayla çıkmıştı; bu kapı onu keser.
 *
 * `lastMs <= 0` = daha önce hiç olay tick'i yok → geç.
 * Saat geri gittiyse (NTP düzeltmesi) ceza verme: geç.
 */
export function eventAllowed(lastMs: number, nowMs: number): boolean {
  if (!Number.isFinite(nowMs)) return false;
  if (!Number.isFinite(lastMs) || lastMs <= 0) return true;
  const delta = nowMs - lastMs;
  if (delta < 0) return true;
  return delta >= MIN_EVENT_GAP_MS;
}

/** Gözcünün taşıdığı durum: son görülen sinyal + son olay tick'i. */
export interface WatchState {
  lastSignal: Signal | null;
  lastTickMs: number;
}

/**
 * Gözcünün tek adımı (saf) — kapı reddederse **değişim kaybolmaz**.
 *
 * CANLI HATA (v3.8.0): `main.ts` kapıyı `lastSignal = next` satırından
 * SONRA uyguluyordu. Kullanıcı Alt-Tab yapıp hemen tam ekrana geçince
 * (5 sn içinde) kapı reddediyor, ama `lastSignal` çoktan güncellendiği için
 * o değişim bir daha ASLA denenmiyordu: tam ekran ancak bir sonraki 60 sn'lik
 * turda yakalanıyordu ("algılamıyor, gecikmeli artıyor").
 *
 * Kural:
 *   - ilk gözlem → yalnız kaydet, tick yok (açılış tick'i ayrıca var)
 *   - değişim yok → tick yok
 *   - değişim var + kapı açık → tick + kaydet
 *   - değişim var + kapı kapalı → **kaydetme** (bekliyor); sonraki adımda
 *     aynı değişim hâlâ görülür ve kapı açılınca uygulanır
 */
export function watchStep(
  state: WatchState,
  next: Signal,
  nowMs: number,
): { state: WatchState; tick: boolean } {
  if (!signalChanged(state.lastSignal, next)) {
    // Değişim yok (ya da ilk gözlem): sinyali tazele, tick atma.
    return { state: { lastSignal: next, lastTickMs: state.lastTickMs }, tick: false };
  }
  if (!eventAllowed(state.lastTickMs, nowMs)) {
    // Kapı kapalı: durumu DEĞİŞTİRME — değişim bekleyen olarak kalsın.
    return { state, tick: false };
  }
  return { state: { lastSignal: next, lastTickMs: nowMs }, tick: true };
}

/**
 * Anlamlı bir sinyal değişti mi? *
 * Nesne referansı DEĞİL, alanlar karşılaştırılır: her saniye yeni nesne
 * geliyor. İlk gözlem (`prev === null`) değişim sayılmaz — açılış tick'i
 * `main.ts`'te zaten var, ikinci bir tick gereksiz.
 */
export function signalChanged(prev: Signal | null, next: Signal): boolean {
  if (prev === null) return false;
  return (
    prev.exe !== next.exe ||
    prev.fullscreen !== next.fullscreen ||
    prev.idleBucket !== next.idleBucket ||
    prev.locked !== next.locked ||
    // Aynı exe/pencere içinde playing→stopped (ya da tersi) de tick ister;
    // undefined yanlışlıkla true'dan farklı SIFIR fark üretmesin diye normalize.
    (prev.browserVideo === true) !== (next.browserVideo === true)
  );
}
