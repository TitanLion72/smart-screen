// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/signals.test.ts — yedek gözcünün beyni

   Neden: 60 saniyelik tur, oyun açıldığında ilk dakika ekrana dokunmaya
   devam ediyordu. Kanca (watch.rs) bunu ~30 ms'ye indiriyor ama sessizce
   ölebilir; bu gözcü 1 sn'de bir ucuz sinyalleri karşılaştırıp aynı işi
   yapar. Test önce yazıldı.
   ═══════════════════════════════════════════════════════════════════ */

import { test } from "node:test";
import assert from "node:assert/strict";
import { idleBucket, signalChanged, eventAllowed, POLL_MS, MIN_EVENT_GAP_MS } from "./signals.ts";

const base = { exe: "zen.exe", fullscreen: false, idleBucket: 0, locked: false };

test("boşta kovası 600/1800 eşiklerinde artar", () => {
  assert.equal(idleBucket(0), 0);
  assert.equal(idleBucket(599), 0);
  assert.equal(idleBucket(600), 1);
  assert.equal(idleBucket(1799), 1);
  assert.equal(idleBucket(1800), 2);
  assert.equal(idleBucket(99999), 2);
});

test("bozuk girdi 0 döner (yanlış alarm yok)", () => {
  assert.equal(idleBucket(Number.NaN), 0);
  assert.equal(idleBucket(-5), 0);
  assert.equal(idleBucket(Number.POSITIVE_INFINITY), 2);
});

test("ilk sinyal değişim sayılmaz", () => {
  assert.equal(signalChanged(null, base), false);
});

test("aynı sinyal değişim değil", () => {
  assert.equal(signalChanged(base, { ...base }), false);
});

test("exe değişimi yakalanır (oyun/video/PDF geçişi)", () => {
  assert.equal(signalChanged(base, { ...base, exe: "vlc.exe" }), true);
  assert.equal(signalChanged(base, { ...base, exe: null }), true);
});

test("tam ekran değişimi yakalanır (oyunda Alt+Enter)", () => {
  assert.equal(signalChanged(base, { ...base, fullscreen: true }), true);
  assert.equal(signalChanged({ ...base, fullscreen: true }, base), true);
});

test("kilit değişimi yakalanır", () => {
  assert.equal(signalChanged(base, { ...base, locked: true }), true);
});

test("boşta kovası değişimi yakalanır", () => {
  assert.equal(signalChanged(base, { ...base, idleBucket: 1 }), true);
  assert.equal(signalChanged({ ...base, idleBucket: 1 }, { ...base, idleBucket: 2 }), true);
});

test("sabitler: 1 sn gözcü, 5 sn olay arası", () => {
  assert.equal(POLL_MS, 1000);
  assert.equal(MIN_EVENT_GAP_MS, 5000);
});

test("olay kapısı: ilk olay geçer, 5 sn içindeki ikinci geçmez", () => {
  // Alt-Tab fırtınası: kanca ve yedek gözcü AYNI anda farklı sinyal görürse
  // iki tick birden koşmamalı. (Canlı testte 5 hızlı Alt-Tab → 2 tick
  // 1 sn arayla çıkmıştı; bu kapı onu engeller.)
  assert.equal(eventAllowed(0, 1000), true, "ilk olay (lastEventTick=0) geçer");
  assert.equal(eventAllowed(1000, 2000), false, "1 sn sonra geçmez");
  assert.equal(eventAllowed(1000, 5999), false, "4.9 sn sonra geçmez");
  assert.equal(eventAllowed(1000, 6000), true, "5 sn sonra geçer");
  assert.equal(eventAllowed(1000, 500), true, "saat geri gittiyse (NTP) engelleme");
});
