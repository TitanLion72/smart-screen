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
import {
  idleBucket,
  signalChanged,
  eventAllowed,
  watchStep,
  POLL_MS,
  MIN_EVENT_GAP_MS,
} from "./signals.ts";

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

test("aynı pencerede tarayıcı videosu kanıtı değişimi yakalanır", () => {
  const playing = { ...base, exe: "chrome.exe", fullscreen: true, browserVideo: true };
  const stopped = { ...base, exe: "chrome.exe", fullscreen: true, browserVideo: false };
  assert.equal(signalChanged(playing, stopped), true, "playing→stopped aynı exe/tam ekranda tick");
  assert.equal(signalChanged(stopped, playing), true, "stopped→playing tick");
  assert.equal(signalChanged(stopped, { ...stopped }), false, "aynı kanıt tick değil");
  assert.equal(
    signalChanged({ ...stopped, browserVideo: undefined }, stopped),
    false,
    "undefined kanıt false sayılır (sahte değişim yok)",
  );
  assert.equal(signalChanged(playing, { ...playing, browserVideo: undefined }), true);
});

test("kilit değişimi yakalanır", () => {
  assert.equal(signalChanged(base, { ...base, locked: true }), true);
});

test("boşta kovası değişimi yakalanır", () => {
  assert.equal(signalChanged(base, { ...base, idleBucket: 1 }), true);
  assert.equal(signalChanged({ ...base, idleBucket: 1 }, { ...base, idleBucket: 2 }), true);
});

test("sabitler: 1 sn gözcü, 2,5 sn olay arası", () => {
  assert.equal(POLL_MS, 1000);
  // v3.8.1: 5 sn → 2,5 sn. Tam ekran/Alt-Tab geçişinde 6 sn'ye varan
  // gecikme kullanıcıyı rahatsız ediyordu; fırtına koruması hâlâ yeterli
  // (5 hızlı Alt-Tab ≈ 1 sn → tek tick).
  assert.equal(MIN_EVENT_GAP_MS, 2500);
});

test("olay kapısı: ilk olay geçer, 2,5 sn içindeki ikinci geçmez", () => {
  assert.equal(eventAllowed(0, 1000), true, "ilk olay (lastEventTick=0) geçer");
  assert.equal(eventAllowed(1000, 2000), false, "1 sn sonra geçmez");
  assert.equal(eventAllowed(1000, 3400), false, "2.4 sn sonra geçmez");
  assert.equal(eventAllowed(1000, 3500), true, "2.5 sn sonra geçer");
  assert.equal(eventAllowed(1000, 500), true, "saat geri gittiyse (NTP) engelleme");
});

// ---------- gözcü adımı: değişim kapıya takılırsa KAYBOLMAZ ----------

test("gözcü: ilk gözlem tick etmez", () => {
  const r = watchStep({ lastSignal: null, lastTickMs: 0 }, base, 1000);
  assert.equal(r.tick, false);
  assert.deepEqual(r.state.lastSignal, base);
});

test("gözcü: değişim yoksa tick etmez", () => {
  const r = watchStep({ lastSignal: base, lastTickMs: 0 }, { ...base }, 1000);
  assert.equal(r.tick, false);
});

test("gözcü: değişim + kapı açık → tick", () => {
  const r = watchStep({ lastSignal: base, lastTickMs: 0 }, { ...base, fullscreen: true }, 1000);
  assert.equal(r.tick, true);
  assert.equal(r.state.lastTickMs, 1000);
  assert.equal(r.state.lastSignal?.fullscreen, true);
});

test("REGRESYON: kapı reddederse değişim KAYBOLMAZ", () => {
  // Canlı hata: Alt-Tab tick attı (t=0). 1 sn sonra tam ekrana geçildi —
  // kapı reddetti. Eski kod `lastSignal`'i yine de güncelliyordu, bu yüzden
  // tam ekran bir daha ASLA denenmiyordu (bir sonraki 60 sn turuna kadar).
  const t0 = 1000;
  const blocked = watchStep({ lastSignal: base, lastTickMs: t0 }, { ...base, fullscreen: true }, 2000);
  assert.equal(blocked.tick, false, "kapı kapalıyken tick yok");
  assert.deepEqual(blocked.state.lastSignal, base, "değişim bekliyor: lastSignal güncellenmemeli");
  assert.equal(blocked.state.lastTickMs, t0, "son tick zamanı değişmemeli");

  // Kapı açılınca AYNI değişim hâlâ görülüyor → tick.
  const allowed = watchStep(blocked.state, { ...base, fullscreen: true }, t0 + MIN_EVENT_GAP_MS);
  assert.equal(allowed.tick, true, "kapı açılınca bekleyen değişim uygulanır");
  assert.equal(allowed.state.lastSignal?.fullscreen, true);
});
