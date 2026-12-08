// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/setup-flow.test.ts — ilk kullanım akışı

   Neden: v3'e kadar onboarding tek ekran "3 madde oku, Anladım" idi.
   Kullanıcı uygulamanın ne yaptığını görmeden kapatıyordu. v4.0 üç adım:
   tanışma → kamerayı bir kez dene → ilk ölçümü göster.

   Kamera reddedilirse akış KİLİTLENMEZ: saat modunda devam eder.
   ═══════════════════════════════════════════════════════════════════ */

import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraOutcome, setupStep } from "./setup-flow.ts";
import type { SetupState } from "./setup-flow.ts";

const fresh: SetupState = { onboarded: false, cameraTried: false, gotReading: false };

test("hiç başlanmamış: welcome", () => {
  assert.equal(setupStep(fresh), "welcome");
});

test("tanışma bitti, kamera denenmedi: camera", () => {
  assert.equal(setupStep({ ...fresh, welcomed: true }), "camera");
});

test("kamera denendi, ölçüm yok: first-read", () => {
  assert.equal(
    setupStep({ onboarded: false, welcomed: true, cameraTried: true, gotReading: false }),
    "first-read",
  );
});

test("ölçüm alındı: done", () => {
  assert.equal(
    setupStep({ onboarded: false, welcomed: true, cameraTried: true, gotReading: true }),
    "done",
  );
});

test("onboarded=true: akış hiç açılmaz", () => {
  assert.equal(setupStep({ onboarded: true, welcomed: true, cameraTried: true, gotReading: true }), "done");
});

test("kamera reddedildi: kilitlenmez, saat modu mesajı", () => {
  const r = cameraOutcome(false, null);
  assert.equal(r.ok, false);
  assert.match(r.message, /saat/i);
  assert.match(r.message, /devam/i);
});

test("kamera ölçüm verdi: ok + ölçüm cümlesi", () => {
  const r = cameraOutcome(true, [38, "dim"]);
  assert.equal(r.ok, true);
  assert.match(r.message, /%38/);
  assert.match(r.message, /loş|karanlık|orta|aydınlık/i);
});

test("kamera izni var ama kare yok: yine saat modu", () => {
  const r = cameraOutcome(true, null);
  assert.equal(r.ok, false);
  assert.match(r.message, /saat/i);
});

test("bozuk ölçüm değeri çökmez", () => {
  const r = cameraOutcome(true, [Number.NaN, "dim"]);
  assert.equal(r.ok, false);
  assert.equal(r.message.includes("NaN"), false);
});
