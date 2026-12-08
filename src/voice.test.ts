// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/voice.test.ts — "ne yaptım" sesi

   Neden: uygulama ekranı değiştiriyor ama kullanıcıya söylemiyordu.
   Tüm kodda tek bildirim vardı (20-20-20). Bu modül kararı verir:
   ne söylenecek, ne zaman söylenecek, ne zaman susulacak.

   Karakter: sakin asistan — kısa, aktif, emoji yok, uydurma yok.
   Test önce yazıldı.
   ═══════════════════════════════════════════════════════════════════ */

import { test } from "node:test";
import assert from "node:assert/strict";
import { say, activityLine, shouldNotify, NOTIFY_GAP_MS } from "./voice.ts";

const none = {
  brightness: 0,
  theme: 0,
  freeze: 0,
  resume: 0,
  wake: 0,
  monitor: 0,
  warmth: 0,
};

// ---------- cümleler ----------

test("parlaklık düşünce: iki değeri de söyler", () => {
  const s = say({ kind: "brightness", now: 0, from: 38, to: 30 });
  assert.match(s.body, /%38/);
  assert.match(s.body, /%30/);
  assert.match(s.body, /indirdim|düşürdüm/);
});

test("parlaklık artınca: yükselttiğini söyler", () => {
  const s = say({ kind: "brightness", now: 0, from: 30, to: 55 });
  assert.match(s.body, /yükselttim|çıkardım/);
  assert.match(s.body, /%55/);
});

test("parlaklık değişmediyse cümle kurmaz", () => {
  const s = say({ kind: "brightness", now: 0, from: 30, to: 30 });
  assert.equal(s.body, "");
});

test("dondurma: hangi uygulama olduğunu söyler", () => {
  const s = say({ kind: "freeze", now: 0, detail: "zen.exe" });
  assert.match(s.body, /zen\.exe/);
  assert.match(s.body, /dokunmuyorum|bıraktım/);
});

test("çözülme: geri aldığını söyler", () => {
  const s = say({ kind: "resume", now: 0, detail: "zen.exe" });
  assert.match(s.body, /geri/);
});

test("tema: yeni temayı söyler", () => {
  const s = say({ kind: "theme", now: 0, detail: "ss-dusk" });
  assert.match(s.body, /ss-dusk/);
});

test("uyanma ve monitör cümleleri", () => {
  assert.match(say({ kind: "wake", now: 0 }).body, /uyku|yeniden/i);
  assert.match(say({ kind: "monitor", now: 0, detail: "Dell U2415" }).body, /Dell U2415/);
});

test("sıcak ton: yüzdeyi söyler", () => {
  assert.match(say({ kind: "warmth", now: 0, detail: "39" }).body, /39/);
});

test("detail yoksa 'undefined' sızmaz", () => {
  for (const kind of ["freeze", "theme", "monitor", "warmth"] as const) {
    const s = say({ kind, now: 0 });
    assert.equal(String(s.body).includes("undefined"), false, `${kind} undefined sızdırdı`);
    assert.ok(s.body.length > 0, `${kind} boş cümle`);
  }
});

test("her cümlede emoji yok (karakter A)", () => {
  const kinds = ["brightness", "theme", "freeze", "resume", "wake", "monitor", "warmth"] as const;
  for (const kind of kinds) {
    const s = say({ kind, now: 0, from: 30, to: 20, detail: "x.exe" });
    assert.equal(/\p{Extended_Pictographic}/u.test(s.title + s.body), false, `${kind} emoji içeriyor`);
  }
});

// ---------- 15 dakika kuralı ----------

test("15 dk kuralı: aynı tür ikinci kez geçmez", () => {
  const last = { ...none, freeze: 1000 };
  // 1 sn sonra: engellenir
  assert.equal(
    shouldNotify({ kind: "freeze", now: 2000, detail: "zen.exe" }, last, { enabled: true, quiet: false }),
    false,
  );
  // tam 15 dk sonra: geçer (sınır dahil)
  assert.equal(
    shouldNotify({ kind: "freeze", now: 1000 + NOTIFY_GAP_MS, detail: "zen.exe" }, last, {
      enabled: true,
      quiet: false,
    }),
    true,
    "tam 15 dk sonra geçer",
  );
  // hiç bildirilmemiş tür: geçer
  assert.equal(
    shouldNotify({ kind: "freeze", now: NOTIFY_GAP_MS + 1000, detail: "zen.exe" }, none, {
      enabled: true,
      quiet: false,
    }),
    true,
  );
});

test("türler birbirini engellemez", () => {
  const last = { ...none, freeze: 1000 };
  const ev = { kind: "theme" as const, now: 2000, detail: "x" };
  assert.equal(shouldNotify(ev, last, { enabled: true, quiet: false }), true);
});

test("kapalıyken ve sessizken bildirim yok", () => {
  const ev = { kind: "freeze" as const, now: 99_999, detail: "x" };
  assert.equal(shouldNotify(ev, none, { enabled: false, quiet: false }), false);
  assert.equal(shouldNotify(ev, none, { enabled: true, quiet: true }), false);
});

test("boş cümle bildirim üretmez (aynı değer)", () => {
  const ev = { kind: "brightness" as const, now: 99_999, from: 30, to: 30 };
  assert.equal(shouldNotify(ev, none, { enabled: true, quiet: false }), false);
});

test("bozuk zaman damgası çökmemeli", () => {
  const ev = { kind: "freeze" as const, now: Number.NaN, detail: "x" };
  assert.equal(typeof shouldNotify(ev, none, { enabled: true, quiet: false }), "boolean");
});

// ---------- hero aktivite satırı ----------

test("Türkçe yönelme eki ünlü uyumuna uyar", () => {
  // Canlı hatadan: "%52'ya" yanlıştı ("elli iki" → -ye).
  assert.match(say({ kind: "brightness", now: 0, from: 30, to: 52 }).body, /%52'ye/);
  assert.match(say({ kind: "brightness", now: 0, from: 80, to: 26 }).body, /%26'ya/);
  assert.match(say({ kind: "brightness", now: 0, from: 80, to: 31 }).body, /%31'e/);
  assert.match(say({ kind: "brightness", now: 0, from: 80, to: 40 }).body, /%40'a/);
  assert.match(say({ kind: "brightness", now: 0, from: 80, to: 100 }).body, /%100'e/);
});

test("aktivite satırı saati ve özeti taşır", () => {
  const line = activityLine({ kind: "brightness", now: 0, from: 38, to: 30 });
  // Türkçe ünsüz yumuşaması: "parlaklık" → "parlaklığı" (k→ğ).
  assert.match(line, /parlaklı/i);
  assert.match(line, /%38/);
  assert.match(line, /%30/);
});

test("aktivite satırı: değişmeyen değerde boş", () => {
  assert.equal(activityLine({ kind: "brightness", now: 0, from: 30, to: 30 }), "");
});
