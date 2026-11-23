// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/explain.test.ts — "şu an ne oluyor" cümlesi + canlılık eşikleri

   Bu mantık DOM'dan bağımsız saf fonksiyonlar olarak yaşar; panel yalnız
   sonucu basar. Test önce yazıldı: aşağıdaki davranışlar HENÜZ YOK.
   ═══════════════════════════════════════════════════════════════════ */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  explainNow,
  freshness,
  freshnessText,
  shouldPulse,
  deltaDirection,
  humanLevel,
  humanTone,
  humanSource,
} from "./explain.ts";

// ---------- jargon: ışık seviyesi ve ton ----------

test("ışık seviyesi insan diline çevrilir", () => {
  assert.equal(humanLevel("dark"), "karanlık");
  assert.equal(humanLevel("dim"), "loş");
  assert.equal(humanLevel("normal"), "normal");
  assert.equal(humanLevel("bright"), "parlak");
  // bilinmeyen değer uydurulmaz, olduğu gibi döner
  assert.equal(humanLevel("weird"), "weird");
});

test("ton insan diline çevrilir", () => {
  assert.equal(humanTone("cool"), "soğuk");
  assert.equal(humanTone("warm"), "sıcak");
  assert.equal(humanTone("neutral"), "nötr");
  assert.equal(humanTone("unknown"), "bilinmiyor");
});

test("kaynak insan diline çevrilir", () => {
  assert.equal(humanSource("auto"), "otomatik");
  assert.equal(humanSource("time"), "saat");
  assert.equal(humanSource("light"), "ışık");
  assert.equal(humanSource("fixed"), "sabit");
  assert.equal(humanSource("color"), "sabit");
});

// ---------- cümle: "şu an ne oluyor" ----------

test("otomatik ve ölçüm varsa: ışık + saat + eylem tek cümlede", () => {
  const s = explainNow({
    locked: false,
    paused: false,
    pausedInMin: null,
    freezeReason: null,
    bound: null,
    hdrOn: false,
    warmMode: "auto",
    level: "dim",
    tone: "neutral",
    hour: 21,
    minute: 0,
    target: 30,
    applied: 42,
  });
  assert.match(s, /loş/);
  assert.match(s, /21:00/);
  assert.match(s, /%42/);
  assert.match(s, /%30/);
});

test("kilitli: neden yazmadığını söyler, parlaklık iddiası yok", () => {
  const s = explainNow({
    locked: true,
    paused: false,
    pausedInMin: null,
    freezeReason: null,
    bound: null,
    hdrOn: false,
    warmMode: "auto",
    level: null,
    tone: null,
    hour: 21,
    minute: 0,
    target: null,
    applied: 42,
  });
  assert.match(s, /kilitli/i);
  assert.equal(s.includes("%30"), false);
});

test("duraklatma kalan süreyi yazar", () => {
  const s = explainNow({
    locked: false,
    paused: true,
    pausedInMin: 23,
    freezeReason: null,
    bound: null,
    hdrOn: false,
    warmMode: "auto",
    level: null,
    tone: null,
    hour: 21,
    minute: 0,
    target: null,
    applied: 42,
  });
  assert.match(s, /duraklat/i);
  assert.match(s, /23/);
});

test("dondurma: öndeki uygulamayı söyler", () => {
  const s = explainNow({
    locked: false,
    paused: false,
    pausedInMin: null,
    freezeReason: "uygulama: zen.exe",
    bound: null,
    hdrOn: false,
    warmMode: "auto",
    level: null,
    tone: null,
    hour: 21,
    minute: 0,
    target: null,
    applied: 42,
  });
  assert.match(s, /zen\.exe/);
  assert.match(s, /dokunmuyor/i);
});

test("bağlı profil devrede: profilin adını söyler", () => {
  const s = explainNow({
    locked: false,
    paused: false,
    pausedInMin: null,
    freezeReason: null,
    bound: "İş",
    hdrOn: false,
    warmMode: "auto",
    level: "dim",
    tone: "neutral",
    hour: 9,
    minute: 30,
    target: 60,
    applied: 58,
  });
  assert.match(s, /İş/);
});

test("ölçüm yokken uydurmaz: yalnız saati söyler", () => {
  const s = explainNow({
    locked: false,
    paused: false,
    pausedInMin: null,
    freezeReason: null,
    bound: null,
    hdrOn: false,
    warmMode: "auto",
    level: null,
    tone: null,
    hour: 14,
    minute: 5,
    target: 55,
    applied: 55,
  });
  assert.match(s, /14:05/);
  assert.equal(s.includes("karanlık"), false);
  assert.equal(s.includes("loş"), false);
});

test("hedef ile uygulanan aynıysa 'iniyor/çıkıyor' demez", () => {
  const s = explainNow({
    locked: false,
    paused: false,
    pausedInMin: null,
    freezeReason: null,
    bound: null,
    hdrOn: false,
    warmMode: "auto",
    level: "normal",
    tone: "neutral",
    hour: 12,
    minute: 0,
    target: 55,
    applied: 55,
  });
  assert.equal(/iniyor|çıkıyor/.test(s), false);
});

// ---------- canlılık: tazelik ----------

test("tazelik: 90 sn'ye kadar taze, sonrası bayat", () => {
  // 0 = "hiç ölçülmedi" sentinel'i (S.lastAct açılışta 0), epoch değil.
  assert.equal(freshness(0, 1000), "none");
  assert.equal(freshness(1000, 1000 + 30_000), "fresh");
  assert.equal(freshness(1000, 1000 + 89_000), "fresh");
  assert.equal(freshness(1000, 1000 + 91_000), "stale");
  assert.equal(freshness(null, 1000), "none");
  // İleri saat (NTP geri alma): bayat alarmı verme.
  assert.equal(freshness(1000, 500), "fresh");
});

test("tazelik metni: saniye, dakika, bilinmiyor", () => {
  const t0 = 1_000_000;
  assert.match(freshnessText(t0, t0 + 8_000), /8 sn/);
  assert.match(freshnessText(t0, t0 + 125_000), /2 dk/);
  assert.match(freshnessText(null, t0), /—/);
  // İleri saat (NTP geri alma): negatif saniye yazmaz.
  assert.match(freshnessText(t0, t0 - 5_000), /0 sn|—/);
});

// ---------- canlılık: nabız kararı ----------

test("nabız yalnız parlaklık GERÇEKTEN değişince atar", () => {
  assert.equal(shouldPulse(42, 42), false);
  assert.equal(shouldPulse(42, 43), true);
  assert.equal(shouldPulse(null, 42), false, "ilk ölçüm nabız değil");
  assert.equal(shouldPulse(42, null), false);
});

test("ilk gösterim animasyonsuz: '-' → %28 geçişi sayılmaz", () => {
  // Panel açılışta iki kez render ediliyor: ilk yazım "-" → "%28".
  // prevBrightShown null olduğu için yön/nabız "flat"/false dönmeli.
  assert.equal(deltaDirection(null, 28), "flat");
  assert.equal(shouldPulse(null, 28), false);
});

test("yön: artıyor / azalıyor / sabit", () => {
  assert.equal(deltaDirection(42, 50), "up");
  assert.equal(deltaDirection(50, 42), "down");
  assert.equal(deltaDirection(50, 50), "flat");
  assert.equal(deltaDirection(null, 50), "flat");
});
