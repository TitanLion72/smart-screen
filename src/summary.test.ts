// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/summary.test.ts — bugünün özeti (boş kartları gerçek veriyle doldurur)

   Neden: "Otomatik ayar" 282px kutuda 111px içerik, "Durum" 469px kutuda
   253px içerik taşıyordu — yarısı boş. Oysa `stats_summary` zaten tur
   sayısını, tema değişimini, ortalama parlaklığı ve dondurma sayısını
   veriyor; hiçbiri gösterilmiyordu.

   Test önce yazıldı.
   ═══════════════════════════════════════════════════════════════════ */

import { test } from "node:test";
import assert from "node:assert/strict";
import { todayLine, sparkPoints, barGeometry } from "./summary.ts";

const stats = {
  ticksToday: 12,
  themeChangesToday: 2,
  avgAppliedToday: 44,
  frozenTicksToday: 1,
  buckets: [],
};

test("özet satırı: sayılar ve sıra sabit", () => {
  const line = todayLine(stats);
  assert.match(line, /12/);
  assert.match(line, /2/);
  assert.match(line, /%44/);
});

test("özet satırı: dondurma varsa anılır", () => {
  assert.match(todayLine({ ...stats, frozenTicksToday: 3 }), /3/);
});

test("özet satırı: veri yoksa uydurmaz", () => {
  assert.equal(todayLine(null), "bugün henüz tur yok");
  // 0 tur = henüz bir şey olmadı, "%0 ortalama" demek yanıltıcı olurdu.
  assert.equal(todayLine({ ...stats, ticksToday: 0 }), "bugün henüz tur yok");
});

test("özet satırı: bozuk sayı NaN sızdırmaz", () => {
  const line = todayLine({ ...stats, ticksToday: Number.NaN, avgAppliedToday: Number.NaN });
  assert.equal(line.includes("NaN"), false);
});

test("kıvılcım noktaları: en yeniden en eskiye sıralanır", () => {
  // buckets[i].hoursAgo = i (0 = en yeni). Grafik solda eski olmalı.
  const buckets = [
    { hoursAgo: 0, appliedAvg: 30 },
    { hoursAgo: 1, appliedAvg: 40 },
    { hoursAgo: 2, appliedAvg: 50 },
  ];
  const pts = sparkPoints(buckets, 100, 20);
  assert.equal(pts.length, 3);
  // İlk nokta (solda) en eski = 50 → y en küçük (yukarıda).
  assert.ok(pts[0].y < pts[2].y, "eski değer yukarıda olmalı");
  assert.ok(pts[0].x < pts[2].x, "x artmalı");
});

test("kıvılcım: boş/bozuk girdi çökmemeli", () => {
  assert.deepEqual(sparkPoints([], 100, 20), []);
  assert.deepEqual(sparkPoints(null, 100, 20), []);
  const pts = sparkPoints([{ hoursAgo: 0, appliedAvg: Number.NaN }], 100, 20);
  assert.equal(pts.length, 1);
  assert.ok(Number.isFinite(pts[0].y));
});

test("kıvılcım: değerler kutuya kelepçelenir", () => {
  const pts = sparkPoints(
    [
      { hoursAgo: 0, appliedAvg: 150 },
      { hoursAgo: 1, appliedAvg: -40 },
    ],
    100,
    20,
  );
  for (const p of pts) {
    assert.ok(p.y >= 0 && p.y <= 20, `y sınır dışı: ${p.y}`);
    assert.ok(p.x >= 0 && p.x <= 100, `x sınır dışı: ${p.x}`);
  }
});

// ---------- çubuk geometrisi (QA: çubuklar SVG'yi taşırdı) ----------

test("çubuk: hiçbir çubuk kutu dışına çıkmaz", () => {
  // QA gerçek hatası: son çubuk x=160 + genişlik 11 → 171, SVG 160.
  // Kırpılan öğe uyarısı veriyordu ve çubuk sağ kenarda kesiliyordu.
  for (const n of [2, 5, 12, 24, 40]) {
    const geo = barGeometry(n, 160, 36, 2);
    assert.equal(geo.length, n);
    for (const g of geo) {
      assert.ok(g.x >= 0, `x negatif: ${g.x}`);
      assert.ok(g.x + g.w <= 160.01, `taşma: x=${g.x} w=${g.w} (n=${n})`);
      assert.ok(g.y >= 0 && g.y + g.h <= 36.01, `dikey taşma: ${g.y}+${g.h}`);
    }
  }
});

test("çubuk: sıra korunur, genişlik pozitif", () => {
  const geo = barGeometry(6, 160, 36, 2);
  for (let i = 1; i < geo.length; i++) {
    assert.ok(geo[i].x > geo[i - 1].x, "x artmalı");
  }
  for (const g of geo) assert.ok(g.w >= 1, `genişlik çok küçük: ${g.w}`);
});

test("çubuk: değer yüksekliğe dönüşür, düşük değer kısa çubuk", () => {
  const geo = barGeometry(2, 100, 36, 2, [100, 0]);
  assert.ok(geo[0].h > geo[1].h, "yüksek değer uzun çubuk");
  assert.ok(geo[1].h >= 1, "sıfır değer görünmez olmasın");
});

test("çubuk: boş/bozuk girdi çökmemeli", () => {
  assert.deepEqual(barGeometry(0, 160, 36, 2), []);
  assert.deepEqual(barGeometry(-3, 160, 36, 2), []);
  const geo = barGeometry(2, 160, 36, 2, [Number.NaN, Number.POSITIVE_INFINITY]);
  assert.equal(geo.length, 2);
  for (const g of geo) assert.ok(Number.isFinite(g.h));
});
