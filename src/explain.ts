// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/explain.ts — "şu an ne oluyor" cümlesi + canlılık eşikleri

   Neden ayrı dosya: bu mantık DOM'dan bağımsız, test edilebilir olmalı.
   Panel yalnız sonucu basar. Karar kuralları burada, tek yerde.

   İlke: UYDURMA. Ölçüm yoksa ışık seviyesi söylenmez; hedef bilinmiyorsa
   "iniyor/çıkıyor" denmez. Bilinmeyen enum değeri olduğu gibi döner.
   ═══════════════════════════════════════════════════════════════════ */

/** Tazelik eşiği: bu süreden eski ölçüm "bayat" sayılır (amber). */
export const STALE_MS = 90_000;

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

const SOURCE_TR: Record<string, string> = {
  auto: "otomatik",
  time: "saat",
  light: "ışık",
  fixed: "sabit",
  // "color" eski bir kaynak adı; kullanıcı için aynı şey: sabit.
  color: "sabit",
};

export function humanLevel(level: string): string {
  return LEVEL_TR[level] ?? level;
}

export function humanTone(tone: string): string {
  return TONE_TR[tone] ?? tone;
}

export function humanSource(source: string): string {
  return SOURCE_TR[source] ?? source;
}

/** Saat:dkika → "21:00" (her zaman iki hane). */
function hhmm(hour: number, minute: number): string {
  const h = Number.isFinite(hour) ? ((Math.trunc(hour) % 24) + 24) % 24 : 0;
  const m = Number.isFinite(minute) ? ((Math.trunc(minute) % 60) + 60) % 60 : 0;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export interface ExplainInput {
  locked: boolean;
  paused: boolean;
  /** Duraklatma bitişine kalan dakika (yukarı yuvarlanmış). */
  pausedInMin: number | null;
  /** Dondurma nedeni; "uygulama: <exe>" biçiminde gelebilir. */
  freezeReason: string | null;
  /** Bağlı profilin adı (varsa). */
  bound: string | null;
  hdrOn: boolean;
  warmMode: string;
  /** Kamera seviyesi; ölçüm yoksa null. */
  level: string | null;
  tone: string | null;
  hour: number;
  minute: number;
  target: number | null;
  applied: number;
}

/**
 * Hero'nun altındaki tek cümle: "şu an ne oluyor, neden".
 *
 * Öncelik sırası, uygulamanın gerçek davranışıyla aynı: kilit → duraklatma →
 * dondurma → bağlı profil → normal akış. Kilit/duraklatma/dondurma varsa
 * parlaklık iddiası YAZILMAZ: o an hiçbir şey yazılmıyor.
 */
export function explainNow(i: ExplainInput): string {
  if (i.locked) {
    return "Ekran kilitli — bu sırada ayar yapılmıyor.";
  }
  if (i.paused) {
    const kalan =
      i.pausedInMin !== null && Number.isFinite(i.pausedInMin)
        ? ` ${Math.max(0, Math.round(i.pausedInMin))} dk kaldı.`
        : "";
    return `Duraklatıldı — otomatik ayar beklemede.${kalan}`;
  }
  if (i.freezeReason) {
    const raw = i.freezeReason;
    const exe = raw.startsWith("uygulama: ") ? raw.slice("uygulama: ".length) : null;
    return exe
      ? `${exe} önde — oyun/video sırasında dokunmuyor.`
      : `${raw} — dokunmuyor.`;
  }

  const saat = hhmm(i.hour, i.minute);
  const hedef = i.target !== null ? `Hedef %${i.target}` : null;
  const simdi = `%${i.applied}`;

  // Ölçüm varsa ışık + ton cümleye girer; yoksa yalnız saat.
  const isik =
    i.level !== null
      ? `Oda ${humanLevel(i.level)}${i.tone ? `, ton ${humanTone(i.tone)}` : ""}`
      : null;

  // Yön: yalnız iki değer de biliniyorsa ve gerçekten farklıysa.
  let yon = "";
  if (i.target !== null && Number.isFinite(i.target)) {
    if (i.target > i.applied) yon = " — parlaklık çıkıyor";
    else if (i.target < i.applied) yon = " — parlaklık iniyor";
  }

  const parca: string[] = [];
  if (isik) parca.push(`${isik}, saat ${saat}`);
  else parca.push(`Saat ${saat}`);

  if (i.bound) parca.push(`"${i.bound}" profili geçerli`);

  const govde = `${parca.join(" · ")}. Şu an ${simdi}${yon}.`;
  return hedef ? `${govde} ${hedef}.` : govde;
}

// ---------- canlılık ----------

/** Ölçüm tazeliği: renk kararı için. */
export function freshness(lastAt: number | null, now: number): "none" | "fresh" | "stale" {
  if (lastAt === null || !Number.isFinite(lastAt) || lastAt <= 0) return "none";
  const yas = now - lastAt;
  // Saat geri alındıysa (NTP) "taze" say: bayat demek yanlış alarm olurdu.
  if (yas < 0) return "fresh";
  return yas > STALE_MS ? "stale" : "fresh";
}

/** Ölçüm yaşı: "8 sn önce" / "2 dk önce" / "—". */
export function freshnessText(lastAt: number | null, now: number): string {
  if (lastAt === null || !Number.isFinite(lastAt) || lastAt <= 0) return "—";
  const yas = Math.max(0, now - lastAt);
  const sn = Math.round(yas / 1000);
  if (sn < 60) return `${sn} sn önce`;
  const dk = Math.round(sn / 60);
  return `${dk} dk önce`;
}

/**
 * Nabız kararı: yalnız parlaklık GERÇEKTEN değiştiyse.
 * Her turda nabız atmak gürültü olur; ilk ölçüm de "değişim" değildir.
 */
export function shouldPulse(prev: number | null, next: number | null): boolean {
  if (prev === null || next === null) return false;
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return false;
  return Math.round(prev) !== Math.round(next);
}

/** Yön: rakamın nasıl kayacağını belirler. */
export function deltaDirection(prev: number | null, next: number | null): "up" | "down" | "flat" {
  if (prev === null || next === null) return "flat";
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return "flat";
  if (Math.round(next) > Math.round(prev)) return "up";
  if (Math.round(next) < Math.round(prev)) return "down";
  return "flat";
}
