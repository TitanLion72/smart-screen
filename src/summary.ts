// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/summary.ts — bugünün özeti (saf, testli)

   Neden var: "Otomatik ayar" ve "Durum" kartları içeriklerinden çok daha
   büyüktü (ölçüldü: 171px ve 216px boş). Oysa `stats_summary` zaten tur
   sayısını, tema değişimini, ortalama parlaklığı ve dondurma sayısını
   veriyor — hiçbiri gösterilmiyordu.

   Burada DOM yok: panel yalnız sonucu basar, karar burada ve test edilir.
   ═══════════════════════════════════════════════════════════════════ */

export interface StatsLike {
  ticksToday: number;
  themeChangesToday: number;
  avgAppliedToday: number;
  frozenTicksToday: number;
  buckets?: Array<{ hoursAgo: number; appliedAvg: number }>;
}

const HENUZ = "bugün henüz tur yok";

function safeInt(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.round(v) : 0;
}

/**
 * Tek satırlık günlük özet: "bugün 12 tur · 2 tema değişimi · ort. %44".
 *
 * Dondurma varsa sonuna eklenir — "neden değişmedi" sorusunun cevabı.
 * Veri yoksa UYDURMAZ: "bugün henüz tur yok" der.
 */
export function todayLine(stats: StatsLike | null): string {
  if (!stats) return HENUZ;
  const ticks = safeInt(stats.ticksToday);
  if (ticks <= 0) return HENUZ;

  const parts = [`bugün ${ticks} tur`];
  const themes = safeInt(stats.themeChangesToday);
  if (themes > 0) parts.push(`${themes} tema değişimi`);
  const avg = safeInt(stats.avgAppliedToday);
  if (avg > 0) parts.push(`ort. %${avg}`);
  const frozen = safeInt(stats.frozenTicksToday);
  if (frozen > 0) parts.push(`${frozen} dondurma`);

  return parts.join(" · ");
}

export interface SparkPoint {
  x: number;
  y: number;
}

/**
 * Saatlik ortalamalardan mini kıvılcım çizgisi.
 *
 * `buckets[i].hoursAgo = i` → 0 en YENİ. Grafikte solda eski olmalı, bu
 * yüzden ters çevrilir. Değer 0-100 aralığına kelepçelenir; bozuk değer
 * çizgiyi koparmaz, 0 sayılır (yanlış yükseklik göstermekten iyidir).
 */
export function sparkPoints(
  buckets: Array<{ hoursAgo: number; appliedAvg: number }> | null | undefined,
  width: number,
  height: number,
): SparkPoint[] {
  if (!Array.isArray(buckets) || buckets.length === 0) return [];
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return [];
  }

  const sorted = [...buckets].sort((a, b) => b.hoursAgo - a.hoursAgo); // eski → yeni
  const n = sorted.length;
  const step = n === 1 ? 0 : width / (n - 1);

  return sorted.map((b, i) => {
    const raw = typeof b.appliedAvg === "number" && Number.isFinite(b.appliedAvg) ? b.appliedAvg : 0;
    const v = Math.max(0, Math.min(100, raw));
    return {
      x: Math.round(i * step * 100) / 100,
      y: Math.round((height - (v / 100) * height) * 100) / 100,
    };
  });
}

/** Noktaları SVG `d` yoluna çevirir (düz çizgi; kıvılcım için yeterli). */
export function sparkPath(points: SparkPoint[]): string {
  if (points.length === 0) return "";
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
}

export interface BarRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Çubuk geometrisi: n çubuk, verilen kutuya SIĞAR.
 *
 * Neden ayrı fonksiyon: QA gerçek bir taşma yakaladı — son çubuk
 * `x = 160` + genişlik 11 → 171, SVG 160. Kırpılan öğe uyarısı veriyordu
 * ve çubuk sağ kenarda kesiliyordu. Burada x, `i * (width / count)` ile
 * hesaplanır (son çubuk `width - adım`'da başlar), genişlik `adım - gap`,
 * yani `x + w <= width` HER ZAMAN.
 *
 * `values` verilmezse tüm çubuklar tam yüksekliktedir (geometri testi için).
 * Değer 0-100'e kelepçelenir; bozuk değer 0 sayılır, en az 1px yükseklik
 * kalır (sıfır değer "hiç tur olmadı" demek değil, "o saatte %0").
 */
export function barGeometry(
  count: number,
  width: number,
  height: number,
  gap = 2,
  values?: Array<number | null | undefined>,
): BarRect[] {
  if (!Number.isFinite(count) || count <= 0) return [];
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return [];
  }

  const n = Math.floor(count);
  const step = width / n;
  // Çubuk genişliği: adımdan boşluk düşülür, ama en az 1px.
  const w = Math.max(1, step - Math.max(0, gap));

  const out: BarRect[] = [];
  for (let i = 0; i < n; i++) {
    const raw = values ? values[i] : 100;
    const v = typeof raw === "number" && Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
    const h = Math.max(1, (v / 100) * height);
    out.push({
      x: Math.round(i * step * 100) / 100,
      y: Math.round((height - h) * 100) / 100,
      w: Math.round(w * 100) / 100,
      h: Math.round(h * 100) / 100,
    });
  }
  return out;
}
