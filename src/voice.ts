// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/voice.ts — "ne yaptım" sesi (saf, testli)

   Neden: uygulama ekranı değiştiriyor ama kullanıcıya söylemiyordu.
   Tüm kodda tek bildirim vardı (20-20-20). Bu, "pasif araç" hissinin
   en büyük kaynağıydı: kullanıcı bir şeyin olduğunu fark etmiyor.

   Karakter A — sakin asistan:
     - kısa, aktif, birinci tekil ("indirdim", "bıraktım")
     - emoji yok, ünlem yok, "sistem" yok
     - iki değeri de söyler (%38 → %30), çünkü kullanıcı farkı görmek ister
     - bilinmiyorsa susar (aynı değerde cümle kurmaz)

   Burada DOM yok: panel ve orchestr yalnız sonucu kullanır.
   ═══════════════════════════════════════════════════════════════════ */

/** Aynı tür olay için sistem bildirimi arası en az süre. */
export const NOTIFY_GAP_MS = 15 * 60_000;

export type VoiceKind =
  | "brightness"
  | "theme"
  | "freeze"
  | "resume"
  | "wake"
  | "monitor"
  | "warmth"
  | "break";

export interface VoiceEvent {
  kind: VoiceKind;
  /** epoch ms — yalnız 15 dk kuralı için. */
  now: number;
  /** Uygulama adı, tema adı, sıcak ton yüzdesi... */
  detail?: string;
  /** Parlaklık öncesi (0-100). */
  from?: number;
  /** Parlaklık sonrası (0-100). */
  to?: number;
}

export interface NotifyOptions {
  /** Ayarlar → "Yaptıklarımı haber ver". */
  enabled: boolean;
  /** Sessiz mod: yalnız uygulamada göster, sistem bildirimi yok. */
  quiet: boolean;
}

const TITLE = "smart-screen";

/**
 * Türkçe yönelme eki: ünlü uyumuna göre "-a/-e/-ya/-ye".
 *
 * "%52'ya" yanlıştı ("elli iki" → "-ye"). Sayıyı Türkçe okunuşunun son
 * ünlüsüne göre seçiyoruz: son sözcük "iki" → e, "bir" → e, "üç" → e,
 * "dört" → e, "beş" → e, "altı" → a, "yedi" → e, "sekiz" → e,
 * "dokuz" → a, "sıfır" → a, "yüz" → e.
 */
const ONES_TR = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS_TR = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
const VOWELS = "aeıioöuü";

/**
 * Sayının Türkçe okunuşunda SON SÖZCÜK (yönelme eki ondan gelir).
 * 52 → "iki", 40 → "kırk", 100 → "yüz".
 */
function lastWordTr(n: number): string {
  const v = Math.abs(Math.round(n)) % 100;
  if (v === 0) return Math.round(n) === 0 ? "sıfır" : "yüz";
  const ones = v % 10;
  if (ones === 0) return TENS_TR[Math.floor(v / 10)] || "sıfır";
  return ONES_TR[ones];
}

/**
 * Yönelme eki: son sözcüğün son ÜNLÜSü kalın ise "a", ince ise "e";
 * sözcük ünlüyle bitiyorsa araya "y" girer ("iki'ye", "kırk'a").
 */
function dativeSuffix(n: number): string {
  const word = lastWordTr(n);
  const lastChar = word.slice(-1);
  const endsWithVowel = VOWELS.includes(lastChar);
  let vowel = lastChar;
  if (!endsWithVowel) {
    for (let i = word.length - 1; i >= 0; i--) {
      if (VOWELS.includes(word[i])) {
        vowel = word[i];
        break;
      }
    }
  }
  const back = "aıou";
  const core = back.includes(vowel) ? "a" : "e";
  return `${endsWithVowel ? "'y" : "'"}${core}`;
}

function pct(v: number | undefined): string {
  return typeof v === "number" && Number.isFinite(v) ? `%${Math.round(v)}` : "%?";
}

/** Yüzdeye yönelme ekiyle yazım: "%52'ye". */
function pctTo(v: number): string {
  return `${pct(v)}${dativeSuffix(v)}`;
}

/**
 * Olayı insan diline çevirir.
 *
 * `body` boş dönerse çağıran bildirim atmaz — "söyleyecek bir şey yok"
 * demektir (ör. parlaklık zaten aynı).
 */
export function say(e: VoiceEvent): { title: string; body: string } {
  const detail = typeof e.detail === "string" ? e.detail.trim() : "";

  switch (e.kind) {
    case "brightness": {
      const from = Number.isFinite(e.from) ? Math.round(e.from as number) : null;
      const to = Number.isFinite(e.to) ? Math.round(e.to as number) : null;
      if (from === null || to === null) return { title: TITLE, body: "" };
      if (from === to) return { title: TITLE, body: "" };
      const down = to < from;
      return {
        title: TITLE,
        body: down
          ? `Oda loşladı, parlaklığı ${pct(from)}'den ${pctTo(to)} indirdim.`
          : `Oda aydınlandı, parlaklığı ${pct(from)}'dan ${pctTo(to)} yükselttim.`,
      };
    }
    case "theme":
      return { title: TITLE, body: detail ? `Tema değişti: ${detail}.` : "Tema değişti." };
    case "freeze":
      return {
        title: TITLE,
        body: detail
          ? `${detail} önde — oyun ve video sırasında ayarlara dokunmuyorum.`
          : "Tam ekran uygulama önde — ayarlara dokunmuyorum.",
      };
    case "resume":
      return {
        title: TITLE,
        body: detail ? `${detail} kapandı, ayarları geri aldım.` : "Ayarları geri aldım.",
      };
    case "wake":
      return { title: TITLE, body: "Uykudan döndüm, ekranı yeniden ayarladım." };
    case "monitor":
      return { title: TITLE, body: detail ? `Monitör değişti: ${detail}.` : "Monitörler değişti." };
    case "warmth":
      return {
        title: TITLE,
        body: detail ? `Sıcak ton %${detail} — ekran ısındı.` : "Sıcak ton uygulandı.",
      };
    case "break":
      return {
        title: TITLE,
        body: "Gözlerini dinlendirmen için 20 saniyeliğine ekrandan uzaklaşmanı öneriyorum.",
      };
    default:
      return { title: TITLE, body: "" };
  }
}

/**
 * Sistem bildirimi atılmalı mı?
 *
 * Kurallar:
 *   - ayar kapalı ya da sessiz mod → hayır
 *   - söyleyecek söz yok (boş cümle) → hayır
 *   - aynı tür 15 dk içinde bildirildiyse → hayır
 *   - bozuk zaman damgası → yine de karar ver (NaN karşılaştırması false)
 */
export function shouldNotify(
  e: VoiceEvent,
  lastAt: Record<VoiceKind, number>,
  opts: NotifyOptions,
): boolean {
  if (!opts.enabled || opts.quiet) return false;
  if (say(e).body === "") return false;
  const now = e.now;
  if (!Number.isFinite(now)) return true; // zaman bilinmiyor: engellemek yerine gönder
  const last = lastAt[e.kind];
  if (!Number.isFinite(last) || last <= 0) return true;
  if (now < last) return true; // saat geri gitti (NTP)
  return now - last >= NOTIFY_GAP_MS;
}

/**
 * Hero'daki tek satır. Saat + özet; sistem bildirimiyle aynı olayı anlatır
 * ama daha kısa (ekran zaten açık).
 */
export function activityLine(e: VoiceEvent): string {
  const body = say(e).body;
  if (!body) return "";
  const d = new Date(Number.isFinite(e.now) ? e.now : Date.now());
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  // Cümlenin ilk harfini küçült: satır bir etiket, cümle değil.
  const short = body.charAt(0).toLocaleLowerCase("tr") + body.slice(1);
  return `${hh}:${mm} · ${short}`;
}
