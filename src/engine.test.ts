// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/**
 * engine.ts testleri — `npm test` (= `node --test src/engine.test.ts`).
 * Kurallar PLAN-v3 §4.1'deki kabul maddelerinin regresyon karşılığıdır.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EXTERNAL_DELTA,
  LEARN_DELTA_MAX,
  MEASURE_GAP_MS,
  RESPECT_MS,
  THEME_DWELL_MS,
  applyLearnDelta,
  batteryPlan,
  boostEligible,
  boostRestoreAllowed,
  boostRestoreTarget,
  boostStartAllowed,
  breakInhibited,
  credibleBrightness,
  extendRespect,
  finalTarget,
  isExternalChange,
  isFresh,
  isIndependentTurn,
  isIntentTheme,
  idleDim,
  isGenuineMediaApp,
  isMediaApp,
  paletteForHour,
  palettePhaseLabel,
  parseSleepCap,
  pauseActive,
  isNewMeasurement,
  kelvinDecision,
  learnAllowed,
  learnDelta,
  medianTone,
  rampSteps,
  readableTarget,
  sampleAge,
  shouldSample,
  skipReason,
  sleepCapFor,
  themeGate,
  wakeGap,
  warmthToKelvin,
} from "./engine.ts";

const NOW = 1_800_000_000_000;

test("önbellekten dönen aynı kare yeni ölçüm sayılmaz", () => {
  assert.equal(isNewMeasurement(null, NOW), true);
  assert.equal(isNewMeasurement(NOW, NOW), false);
  assert.equal(isNewMeasurement(NOW, NOW + MEASURE_GAP_MS - 1), false);
  assert.equal(isNewMeasurement(NOW, NOW + MEASURE_GAP_MS), true);
  // Zaman geri gelirse (saat düzeltmesi) yeni ölçüm uydurmayız.
  assert.equal(isNewMeasurement(NOW, NOW - 1000), false);
});

test("kilit ve ekran kapanışı yazmayı durdurur", () => {
  assert.equal(skipReason({ locked: true, current: 50, desired: 60 }), "kilitli");
  const off = skipReason({ locked: false, current: 0, desired: 45 });
  assert.ok(off && off.includes("ekran kapalı"), "0 okuma ekran kapalı sayılmalı");
  // Gece penceresinde hedef de 0 ise yazılabilir.
  assert.equal(skipReason({ locked: false, current: 0, desired: 0 }), null);
  assert.equal(skipReason({ locked: false, current: 40, desired: 45 }), null);
});

test("dış müdahale yalnız yazımdan hemen sonraki büyük sapmada algılanır", () => {
  const written = { value: 50, at: NOW };
  assert.equal(isExternalChange(null, written, NOW + 1000), false);
  assert.equal(isExternalChange(50, null, NOW + 1000), false);
  // WMI'nin ±1 oynaması müdahale değildir.
  assert.equal(isExternalChange(50 + EXTERNAL_DELTA, written, NOW + 1000), false);
  assert.equal(isExternalChange(50 + EXTERNAL_DELTA + 1, written, NOW + 1000), true);
  // 90 sn sonra bizim adımımız normal sayılır; ani saygı penceresi açılmaz.
  assert.equal(isExternalChange(20, written, NOW + 91_000), false);
});

test("saygı penceresi kısalmaz, yalnız uzar", () => {
  assert.equal(extendRespect(0, NOW), NOW + RESPECT_MS);
  const late = NOW + RESPECT_MS * 2;
  assert.equal(extendRespect(late, NOW), late);
});

test("öğrenme mutlak değil delta olarak saklanır ve ±20 ile sınırlanır", () => {
  assert.equal(learnDelta(60, 40), 20);
  assert.equal(learnDelta(20, 40), -20);
  assert.equal(learnDelta(45, 40), 5);
  // Aşırı uçlar kelepçelenir, hedef yine tabana göre okunur.
  assert.equal(learnDelta(100, 10), LEARN_DELTA_MAX);
  assert.equal(learnDelta(0, 90), -LEARN_DELTA_MAX);
  assert.equal(learnDelta(null, 40), null);
});

test("öğrenilmiş delta tabana eklenir, eski ±10 kelepçesi yok", () => {
  assert.equal(applyLearnDelta(40, 18), 58);
  assert.equal(applyLearnDelta(40, -18), 22);
  assert.equal(applyLearnDelta(40, null), 40);
  // Bozuk girdi tabanı bozmaz.
  assert.equal(applyLearnDelta(40, Number.NaN), 40);
});

test("öğrenme en az 3 gözlem ve 3 farklı gün ister", () => {
  assert.equal(learnAllowed(2, 9), false);
  assert.equal(learnAllowed(5, 2), false);
  assert.equal(learnAllowed(3, 3), true);
});

test("okunaksız kombinasyon kapısı", () => {
  assert.equal(readableTarget(40, "light"), 60);
  assert.equal(readableTarget(56, "light"), 56);
  assert.equal(readableTarget(85, "dark"), 80);
  assert.equal(readableTarget(70, "dark"), 70);
});

test("nihai hedef: delta + ofset, alt sınır, 95 tavanı", () => {
  assert.equal(finalTarget({ base: 40, learnDelta: 8, offset: 5, mode: "dark" }), 53);
  assert.equal(finalTarget({ base: 10, offset: 0, floor: 25, mode: "dark" }), 25);
  assert.equal(finalTarget({ base: 99, offset: 10, mode: "light" }), 95);
  // 95 tavanından sonra koyu tema kapısı 80'e indirir.
  assert.equal(finalTarget({ base: 99, mode: "dark" }), 80);
});

test("açık tema hedefi 60'ın altına inmez, gece tavanı bunu aşar", () => {
  assert.equal(finalTarget({ base: 30, mode: "light" }), 60);
  // Uyku tavanı açık niyettir: okunaksız kapı devreye girmez.
  assert.equal(finalTarget({ base: 30, mode: "light", cap: 15 }), 15);
  // Okuma kipi de öyle.
  assert.equal(finalTarget({ base: 70, mode: "light", cap: 45 }), 45);
});

test("tema değişimi dwell + bağımsız tur ister", () => {
  assert.deepEqual(themeGate({ now: NOW, lastAt: NOW - 5 * 60_000, turns: 9 }).reason, "dwell");
  assert.deepEqual(themeGate({ now: NOW, lastAt: null, turns: 2 }).reason, "turns");
  assert.deepEqual(themeGate({ now: NOW, lastAt: NOW - THEME_DWELL_MS, turns: 3 }).ok, true);
  // Pil modunda istenen tur sayısı düşürülebilir.
  assert.equal(themeGate({ now: NOW, lastAt: null, turns: 2, required: 2 }).ok, true);
});

test("ton medyanı tek gürültülü kareyi yutar", () => {
  assert.equal(medianTone([]), "neutral");
  assert.equal(medianTone(["warm"]), "warm");
  assert.equal(medianTone(["warm", "cool"]), "cool");
  // Üç örnek: bir aykırı değer medyanı çevirmez.
  assert.equal(medianTone(["warm", "warm", "cool"]), "warm");
  assert.equal(medianTone(["cool", "neutral", "cool"]), "cool");
  // Tanınmayan adlar yok sayılır.
  assert.equal(medianTone(["flas", "warm", "warm"]), "warm");
});

test("kamera yokken her tur bağımsız sayılır (kapı asılı kalmaz)", () => {
  // v2.11.1 regresyonu: kamera okunamayınca sayaç 1/3'te kilitleniyordu ve
  // otomatik tema hiç değişmiyordu (canlı log'da 9 dk boyunca aynı not).
  assert.equal(isIndependentTurn({ camAt: null, lastCountedAt: null }), true);
  assert.equal(isIndependentTurn({ camAt: null, lastCountedAt: NOW }), true);
  // Kamera varsa önbellek kuralı geçerli: aynı kare tur saymaz.
  assert.equal(isIndependentTurn({ camAt: NOW, lastCountedAt: NOW }), false);
  assert.equal(isIndependentTurn({ camAt: NOW, lastCountedAt: NOW - MEASURE_GAP_MS }), true);
  assert.equal(isIndependentTurn({ camAt: NOW, lastCountedAt: null }), true);
});

test("ısınma şiddeti monitör Kelvin'ine doğrusal eşlenir", () => {
  assert.equal(warmthToKelvin(0), 6500);
  assert.equal(warmthToKelvin(100), 3000);
  assert.equal(warmthToKelvin(50), 4800);
  // Sınır dışı girdiler kelepçelenir; NaN nötre düşer.
  assert.equal(warmthToKelvin(-20), 6500);
  assert.equal(warmthToKelvin(180), 3000);
  assert.equal(warmthToKelvin(Number.NaN), 6500);
  // Her adım 100 K: monitörler 100 K adım bildiriyor.
  for (let w = 0; w <= 100; w++) assert.equal(warmthToKelvin(w) % 100, 0);
});

test("isIntentTheme: bağlı profil tema değişimini dwell'e takmaz", () => {
  // Otomatik tur: niyet yok, 10 dk + 3 tur kuralı işler.
  assert.equal(isIntentTheme({ reason: "tick", bound: false }), false);
  // "Şimdi uygula" ve açılış: niyet var.
  assert.equal(isIntentTheme({ reason: "manuel", bound: false }), true);
  assert.equal(isIntentTheme({ reason: "açılış", bound: false }), true);
  // Bağlı profil: uygulama ön plana geldiği turda devralır (AGENTS kuralı).
  // Bu olmadan bekleyen anahtar her alt-tab'da sıfırlanıp tema hiç uygulanmıyordu.
  assert.equal(isIntentTheme({ reason: "tick", bound: true }), true);
});

test("paletteForHour: her saat bir palet döner, gece açık palet yok", () => {
  const LIGHT = new Set(["fildisi", "kagit"]);
  for (let h = 0; h < 24; h += 1) {
    const p = paletteForHour(h);
    assert.equal(typeof p, "string");
    assert.ok(p.length > 0, `saat ${h} paletsiz`);
    // 20:00–07:00 arasında AÇIK palet seçilmemeli (gece göz yormasın).
    const night = h >= 20 || h < 7;
    if (night) assert.ok(!LIGHT.has(p), `saat ${h} gece açık palet seçti: ${p}`);
  }
  // Gündüz açık, akşam sıcak — sözleşme.
  assert.equal(paletteForHour(9), "fildisi");
  assert.equal(paletteForHour(13), "kagit");
  assert.equal(paletteForHour(18), "gunbatimi");
  assert.equal(paletteForHour(21), "obsidyen");
  assert.equal(paletteForHour(2), "gece");
});

test("palettePhaseLabel paletle çelişmez (aynı aralıklar)", () => {
  const expected: Record<string, string> = {
    fildisi: "sabah",
    kagit: "gündüz",
    gunbatimi: "akşam",
    obsidyen: "gece başı",
    gece: "gece",
  };
  for (let h = 0; h < 24; h += 1) {
    const p = paletteForHour(h);
    assert.equal(
      palettePhaseLabel(h),
      expected[p],
      `saat ${h}: palet ${p} ama etiket ${palettePhaseLabel(h)}`,
    );
  }
  // Sınırlar: 07:00 sabaha, 20:00 gece başına geçer.
  assert.equal(palettePhaseLabel(6), "gece");
  assert.equal(palettePhaseLabel(7), "sabah");
  assert.equal(palettePhaseLabel(19), "akşam");
  assert.equal(palettePhaseLabel(20), "gece başı");
  // Bozuk girdi çevrimsel kelepçelenir (23 → 23, 25 → 1, -1 → 23).
  assert.equal(palettePhaseLabel(-1), "gece");
  assert.equal(paletteForHour(25), paletteForHour(1));
});

// ---------- v3.5: akilli otomasyon ----------

test("idleDim kademeli esikler ve taban 20", () => {
  assert.equal(idleDim(80, 0), 80);
  assert.equal(idleDim(80, 599), 80);
  assert.equal(idleDim(80, 600), 65, "10 dk sonra -15");
  assert.equal(idleDim(80, 1799), 65);
  assert.equal(idleDim(80, 1800), 55, "30 dk sonra -25");
  assert.equal(idleDim(80, 99999), 55);
  // Taban: 20'nin altina inmez (okunabilirlik).
  assert.equal(idleDim(25, 3600), 20);
  // Açık tavan 20'nin altındaysa boşta YÜKSELTİLMEZ: kullanıcı niyeti korunur.
  assert.equal(idleDim(10, 3600), 10);
  assert.equal(idleDim(15, 1800), 15);
  assert.equal(idleDim(5, 1799), 5);
  assert.equal(idleDim(0, 99999), 0, "gece tavanı 0 boşta aydınlatılmaz");
  // Bozuk girdi: base aynen doner (ekrani karartma riski yok).
  assert.equal(idleDim(80, Number.NaN), 80);
});

test("parseSleepCap boş/geçersizde geçerli önceki değeri, yoksa 15'i korur", () => {
  assert.equal(parseSleepCap("", null), 15);
  assert.equal(parseSleepCap("abc", 30), 30);
  assert.equal(parseSleepCap("", 30), 30);
  // Elle yazılan 0 geçerlidir (gece penceresinde kullanılır).
  assert.equal(parseSleepCap("0", 30), 0);
  assert.equal(parseSleepCap("20", null), 20);
  // Geçersiz önceki de varsayılana düşer.
  assert.equal(parseSleepCap("abc", Number.NaN), 15);
  assert.equal(parseSleepCap("-5", 12), 12);
});

test("sleepCapFor: 00:00–01:30 içinde 0 korunur, dışında yazılan hedef >0", () => {
  assert.equal(sleepCapFor(0, 12, 0), 1);
  assert.equal(sleepCapFor(0, 0, 0), 0);
  assert.equal(sleepCapFor(0, 1, 30), 0);
  assert.equal(sleepCapFor(0, 1, 31), 1);
  assert.equal(sleepCapFor(5, 12, 0), 5);
  assert.equal(sleepCapFor(20, 12, 0), 20);
  // Bozuk tavan 0'ı dışarıda yazdırmaz; varsayılan 15'e düşer.
  assert.equal(sleepCapFor(Number.NaN, 12, 0), 15);
  // Saat/dakika bozuk olsa bile 0 dışarıda 1'e çekilir.
  assert.equal(sleepCapFor(0, Number.NaN, 0), 1);
});

test("breakInhibited boşta veya kilitliyken molayı engeller", () => {
  assert.equal(breakInhibited(600, false), true);
  assert.equal(breakInhibited(0, true), true);
  assert.equal(breakInhibited(0, false), false);
  assert.equal(breakInhibited(599, false), false);
  assert.equal(breakInhibited(120, false, 120), true);
  assert.equal(breakInhibited(Number.NaN, false), false);
});

test("pauseActive yalnız gelecekteki geçerli bitişi etkin sayar", () => {
  assert.equal(pauseActive(NOW + 1000, NOW), true);
  assert.equal(pauseActive(NOW, NOW), false);
  assert.equal(pauseActive(NOW - 1000, NOW), false);
  assert.equal(pauseActive(null, NOW), false);
  assert.equal(pauseActive(Number.NaN, NOW), false);
  assert.equal(pauseActive(Number.POSITIVE_INFINITY, NOW), false);
});

test("batteryPlan esikleri", () => {
  assert.deepEqual(batteryPlan(80, false), { camEverySec: 300, stepLimit: 8 });
  assert.deepEqual(batteryPlan(30, false), { camEverySec: 300, stepLimit: 8 });
  assert.deepEqual(batteryPlan(29, false), { camEverySec: 600, stepLimit: 6 });
  assert.deepEqual(batteryPlan(20, false), { camEverySec: 600, stepLimit: 6 });
  assert.deepEqual(batteryPlan(19, false), { camEverySec: 1200, stepLimit: 4 });
  assert.deepEqual(batteryPlan(10, false), { camEverySec: 1200, stepLimit: 4 });
  assert.deepEqual(batteryPlan(9, false), { camEverySec: 1800, stepLimit: 3 });
  // Sarjdayken pil tasarrufu yok:
  assert.deepEqual(batteryPlan(5, true), { camEverySec: 300, stepLimit: 8 });
});

test("isMediaApp oynaticilari taniyor", () => {
  assert.equal(isMediaApp("vlc.exe"), true);
  assert.equal(isMediaApp("VLX".replace("X", "C") + ".EXE"), true, "buyuk harf kabul");
  assert.equal(isMediaApp("C:\\Program Files\\VideoLAN\\VLC\\vlc.exe"), true, "tam yol");
  assert.equal(isMediaApp("mpv.net"), false, "uzanti farkli - .exe aranir");
  assert.equal(isMediaApp("mpv.exe"), true);
  assert.equal(isMediaApp("chrome.exe"), false);
  assert.equal(isMediaApp(""), false);
  assert.equal(isMediaApp("   "), false);
});

// ---------- v5.1/F2: boost uygunlugu + guvenli geri donus ----------

const CLEAN_BOOST = {
  optedIn: true,
  frontIsGenuineMedia: true,
  locked: false,
  paused: false,
  dayOff: false,
  doNotTouch: false,
};

test("boostEligible: yalniz opt-in + gercek medya + temiz durumda true", () => {
  assert.equal(boostEligible(CLEAN_BOOST), true);
  // Opt-in kapali: varsayilan boyle (gameBright "0").
  assert.equal(boostEligible({ ...CLEAN_BOOST, optedIn: false }), false);
  // Bilinen medya/oyun exe'si degil: tarayici, PDF, keyfi engel listesi ogesi.
  assert.equal(boostEligible({ ...CLEAN_BOOST, frontIsGenuineMedia: false }), false);
  // Kilit / duraklatma / gun kapali / dokunma.
  assert.equal(boostEligible({ ...CLEAN_BOOST, locked: true }), false);
  assert.equal(boostEligible({ ...CLEAN_BOOST, paused: true }), false);
  assert.equal(boostEligible({ ...CLEAN_BOOST, dayOff: true }), false);
  assert.equal(boostEligible({ ...CLEAN_BOOST, doNotTouch: true }), false);
});

test("isGenuineMediaApp: oynatici + oyun evet, PDF/tarayici hayir", () => {
  assert.equal(isGenuineMediaApp("vlc.exe"), true);
  assert.equal(isGenuineMediaApp("mpc-hc64.exe"), true);
  assert.equal(isGenuineMediaApp("mpc-be.exe"), true);
  assert.equal(isGenuineMediaApp("plex.exe"), true);
  assert.equal(isGenuineMediaApp("C:\\Games\\CS2\\cs2.exe"), true);
  assert.equal(isGenuineMediaApp("eldenring.exe"), true);
  assert.equal(isGenuineMediaApp("chrome.exe"), false, "tarayici medya sayilmaz");
  assert.equal(isGenuineMediaApp("msedge.exe"), false);
  assert.equal(isGenuineMediaApp("sumatrapdf.exe"), false, "PDF okuyucu boost almaz");
  assert.equal(isGenuineMediaApp("acrord32.exe"), false);
  assert.equal(isGenuineMediaApp(""), false);
});

test("boostRestoreAllowed: sahiplik + tolerans + kilit/duraklatma kapisi", () => {
  const base = { wrote: true, lastWritten: 100, current: 100, locked: false, paused: false };
  assert.equal(boostRestoreAllowed(base), true);
  // Biz yazmadiysak geri donecek bir sey yok.
  assert.equal(boostRestoreAllowed({ ...base, wrote: false }), false);
  // Kilit/duraklatma: geri yazim ertelenir.
  assert.equal(boostRestoreAllowed({ ...base, locked: true }), false);
  assert.equal(boostRestoreAllowed({ ...base, paused: true }), false);
  // Readback bizim yazdigimizdan uzak: kullanici/donanim degistirdi, dokunma.
  assert.equal(boostRestoreAllowed({ ...base, current: 96 }), false);
  assert.equal(boostRestoreAllowed({ ...base, current: 100 - 3 }), true, "sinirda tolerans");
  assert.equal(boostRestoreAllowed({ ...base, current: 100 - 4 }), false);
  // Kayit yoksa veya sayi gecersizse yazma.
  assert.equal(boostRestoreAllowed({ ...base, lastWritten: null }), false);
  assert.equal(boostRestoreAllowed({ ...base, current: Number.NaN }), false);
  assert.equal(boostRestoreAllowed({ ...base, tolerance: 5, current: 95 }), true, "ozel tolerans");
});

test("credibleBrightness: 0 gercek bir okumadir, maskelenmez; gecersiz null", () => {
  assert.equal(credibleBrightness(0), 0, "0 'yok' sayilmaz");
  assert.equal(credibleBrightness(100), 100);
  assert.equal(credibleBrightness(50.6), 51);
  assert.equal(credibleBrightness(null), null);
  assert.equal(credibleBrightness(Number.NaN), null);
  assert.equal(credibleBrightness(Number.POSITIVE_INFINITY), null);
  assert.equal(credibleBrightness(140), null, "0-100 disi gecersiz");
  assert.equal(credibleBrightness(-1), null);
});

test("boostStartAllowed: 0/bilinmeyen/sonuk baslangici boost etmez", () => {
  assert.equal(boostStartAllowed(0), false, "ekran kapali / gecersiz 0");
  assert.equal(boostStartAllowed(null), false);
  assert.equal(boostStartAllowed(Number.NaN), false);
  assert.equal(boostStartAllowed(100), false, "zaten hedefte");
  assert.equal(boostStartAllowed(99), false);
  assert.equal(boostStartAllowed(1), true);
  assert.equal(boostStartAllowed(50), true);
});

test("boostRestoreTarget: 0 yalniz gece penceresinde, onceki deger aynen korunur", () => {
  // Onceki 0: gunduz 0'a donus yazilmaz (ekran karartma riski).
  assert.equal(boostRestoreTarget(0, 12, 0), null);
  assert.equal(boostRestoreTarget(0, 1, 31), null);
  assert.equal(boostRestoreTarget(0, 2, 0), null);
  // 00:00-01:30 penceresinde mesru.
  assert.equal(boostRestoreTarget(0, 0, 0), 0);
  assert.equal(boostRestoreTarget(0, 1, 30), 0);
  // Gercek onceki deger aynen doner; yapay taban yok.
  assert.equal(boostRestoreTarget(5, 12, 0), 5);
  assert.equal(boostRestoreTarget(23, 12, 0), 23);
  assert.equal(boostRestoreTarget(100, 12, 0), 100);
  // Gecersiz girdi yazmaz.
  assert.equal(boostRestoreTarget(null, 12, 0), null);
  assert.equal(boostRestoreTarget(Number.NaN, 12, 0), null);
  assert.equal(boostRestoreTarget(140, 12, 0), null);
});


// ---------- v3.6: uyanma tespiti ----------

test("wakeGap normal turda tetiklemez", () => {
  assert.equal(wakeGap(1000, 1000 + 60_000, 60_000), false, "tek tur normal");
  // Yavaş tur (kamera + DDC) uyku sayılmamalı: pay 60 sn.
  assert.equal(
    wakeGap(1000, 1000 + 119_000, 60_000),
    false,
    "119 sn hâlâ normal",
  );
});

test("wakeGap uzun boşlukta tetikler", () => {
  assert.equal(wakeGap(1000, 1000 + 121_000, 60_000), true, "121 sn = uyku");
  // Sekiz saatlik gece uykusu (başlangıç 0 değil: 0 = "açılış" işareti).
  assert.equal(wakeGap(1000, 8 * 3600 * 1000, 60_000), true);
});

test("wakeGap saat geri giderse susar", () => {
  assert.equal(wakeGap(10_000, 5_000, 60_000), false, "NTP/manuel saat geri alma");
  assert.equal(wakeGap(10_000, 10_000, 60_000), false, "eşit zaman");
});

test("wakeGap açılışta (lastAct=0) susar", () => {
  // İlk turda `lastAct` 0: uyku değil. Yoksa her açılışta gereksiz kurtarma.
  assert.equal(wakeGap(0, Date.now(), 60_000), false);
  assert.equal(wakeGap(-1, 999_999, 60_000), false);
});

test("wakeGap bozuk girdide false", () => {
  assert.equal(wakeGap(Number.NaN, 999_999, 60_000), false);
  assert.equal(wakeGap(0, Number.NaN, 60_000), false);
  assert.equal(wakeGap(0, 999_999, Number.NaN), false);
});

// ---------- v3.6.1: boşta dönüş rampası ----------

test("rampSteps hedefe ulaşır ve monoton ilerler", () => {
  const up = rampSteps(58, 83);
  assert.equal(up.length, 5, "en fazla 5 adım");
  assert.equal(up.at(-1), 83, "son adım hedefin kendisi");
  assert.ok(up[0] > 58, "ilk adım yukarı");
  for (let i = 1; i < up.length; i++) assert.ok(up[i] > up[i - 1], "monoton artan");

  const down = rampSteps(80, 60);
  assert.equal(down.at(-1), 60);
  for (let i = 1; i < down.length; i++) assert.ok(down[i] < down[i - 1], "monoton azalan");
});

test("rampSteps küçük farkta tek adım", () => {
  // 2 puanlık fark için 5 ara değer üretmek anlamsız gürültü olurdu.
  assert.deepEqual(rampSteps(58, 60), [60]);
  assert.deepEqual(rampSteps(58, 59), [59]);
  assert.deepEqual(rampSteps(58, 58), [], "fark yoksa yazma yok");
});

test("rampSteps üst sınırı aşmaz ve 0-100 aralığında kalır", () => {
  const wide = rampSteps(0, 100);
  assert.equal(wide.length, 5);
  assert.equal(wide.at(-1), 100);
  assert.ok(wide.every((v) => v >= 0 && v <= 100));
  assert.deepEqual(rampSteps(10, 90, 1), [90], "maxSteps=1 tek adım");
});

test("rampSteps bozuk girdide boş dizi", () => {
  assert.deepEqual(rampSteps(Number.NaN, 60), []);
  assert.deepEqual(rampSteps(50, Number.POSITIVE_INFINITY), []);
});

// ---------- kamera tazeliği + ortak kadans ----------

test("isFresh: age <= cadence true, age == cadence+1 false", () => {
  const t = NOW;
  const cadence = 300_000;
  assert.equal(isFresh(t, t + cadence, cadence), true);
  assert.equal(isFresh(t, t + cadence + 1, cadence), false);
  assert.equal(isFresh(t, t + 1, cadence), true);
  assert.equal(isFresh(0, t, cadence), false);
});

test("sampleAge negatifi 0'a kelepçeler", () => {
  assert.equal(sampleAge(NOW, NOW - 1000), 0);
  assert.equal(sampleAge(NOW, NOW), 0);
  assert.equal(sampleAge(NOW, NOW + 1000), 1000);
  assert.equal(sampleAge(NOW - 5000, NOW), 5000);
});

test("shouldSample: force bypass; kadans + başarısız deneme koruması", () => {
  const t = NOW;
  const cadence = 300_000;
  // Yalnız çağıran explicit measure yolları `force=true` verir.
  assert.equal(shouldSample(true, t - 1000, 0, t, cadence), true);
  assert.equal(shouldSample(true, 0, t - 1000, t, cadence), true);
  // Taze önbellek: yeni deneme yok.
  assert.equal(shouldSample(false, t - 1000, 0, t, cadence), false);
  // Kadans dolmadı.
  assert.equal(shouldSample(false, t - 1000, 0, t, 300_000), false);
  // Kadans doldu.
  assert.equal(shouldSample(false, t - 300_001, 0, t, 300_000), true);
  // Başarısız deneme koruması (en fazla 30 sn'de bir).
  assert.equal(shouldSample(false, 0, t - 31000, t, cadence), true);
  assert.equal(shouldSample(false, 0, t - 1000, t, cadence), false);
});

// ---------- monitör Kelvin sonuç dallanması (v5.1/F4) ----------

test("Kelvin written: istenen değer önbelleğe alınır (readback iddiası yok)", () => {
  const d = kelvinDecision({ status: "written", kelvin: 4300 }, 4200, false);
  assert.equal(d.hw, true);
  assert.equal(d.fallback, false);
  assert.equal(d.cache, 4200, "komut edilen hedef önbelleğe alınır");
  assert.match(d.note, /readback yok/);
});

test("Kelvin unchanged: gerçek son K bildirilir, sahte yazım sayılmaz", () => {
  const d = kelvinDecision(
    { status: "unchanged", kelvin: 4200, last_kelvin: 4100, reason: "fark küçük" },
    4200,
    false,
  );
  assert.equal(d.hw, true, "monitör zaten hedefte sayılır");
  assert.equal(d.cache, 4200, "aynı istek her turda tekrarlanmaz");
  assert.match(d.note, /4100/);
});

test("Kelvin deferred: otomatikte önbellek yok, elle yazılımsal yola düşer", () => {
  const auto = kelvinDecision({ status: "deferred", reason: "hız sınırı" }, 4200, false);
  assert.equal(auto.cache, null);
  assert.equal(auto.hw, false);
  assert.equal(auto.fallback, false, "otomatik kendi kadansında yeniden dener");
  const manual = kelvinDecision({ status: "deferred", reason: "hız sınırı" }, 4200, true);
  assert.equal(manual.cache, null);
  assert.equal(manual.fallback, true);
  assert.match(manual.note, /yazılımsal/);
});

test("Kelvin unsupported/failed: elle yazılımsal yedek, otomatikte sessiz", () => {
  for (const outcome of [
    { status: "unsupported" as const, reason: "VCP yok" },
    { status: "failed" as const, reason: "DDC hatası" },
  ]) {
    const auto = kelvinDecision(outcome, 4200, false);
    assert.equal(auto.cache, null);
    assert.equal(auto.hw, false);
    assert.equal(auto.fallback, false);
    assert.notEqual(auto.tone, "ok");
    const manual = kelvinDecision(outcome, 4200, true);
    assert.equal(manual.hw, false);
    assert.equal(manual.fallback, true);
  }
});
