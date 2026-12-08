// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/settings-index.test.ts — ayar araması

   Neden: Ayarlar 12 kart / 307 satır tek sütun; kullanıcı "gece koruması
   nerede" diye arıyor. Gruplama + arama, planın 2. paketi.

   Arama Türkçe'ye duyarlı olmalı: "isik" yazınca "ışık" bulunmalı.
   Test önce yazıldı.
   ═══════════════════════════════════════════════════════════════════ */

import { test } from "node:test";
import assert from "node:assert/strict";
import { SETTING_GROUPS, matchSetting, filterGroups, foldTr } from "./settings-index.ts";

test("gruplar: dört bölüm, kutu id'leri dolu", () => {
  assert.equal(SETTING_GROUPS.length, 4);
  const ids = SETTING_GROUPS.map((g) => g.id);
  assert.deepEqual(ids, ["screen", "automation", "look", "system"]);
  for (const g of SETTING_GROUPS) {
    assert.ok(g.title.length > 2, `${g.id} başlıksız`);
    assert.ok(Array.isArray(g.boxes), `${g.id} boxes yok`);
  }
});

test("her bilinen kutu bir grupta (kayıp yok)", () => {
  const all = SETTING_GROUPS.flatMap((g) => g.boxes);
  for (const id of ["voice-box", "appearance-box", "diag-box", "advanced"]) {
    assert.ok(all.includes(id), `${id} hiçbir grupta değil`);
  }
});

test("foldTr: Türkçe diakritik ve büyük harf katlanır", () => {
  assert.equal(foldTr("Işık"), foldTr("isik"));
  assert.equal(foldTr("Gece Koruması"), foldTr("gece korumasi"));
  assert.equal(foldTr("ÖĞÜN"), foldTr("ogun"));
});

test("matchSetting: boş sorgu her şeyi eşler", () => {
  assert.equal(matchSetting("", ["Par laklık"]), true);
  assert.equal(matchSetting("   ", ["x"]), true);
});

test("matchSetting: kısmi ve Türkçe duyarsız", () => {
  assert.equal(matchSetting("gece", ["Gece koruması", "20-20-20"]), true);
  assert.equal(matchSetting("isik", ["Işık varsayımı"]), true);
  assert.equal(matchSetting("zzz", ["Işık", "Tema"]), false);
});

test("filterGroups: eşleşen grup ve kutu görünür, diğerleri gizlenir", () => {
  const map = {
    screen: ["Parlaklık", "Sıcak ton"],
    automation: ["Gece koruması", "20-20-20"],
    look: ["Tema", "Düzen"],
    system: ["Güncelleme"],
    pro: ["Lisans"],
  };
  const res = filterGroups("gece", map);
  assert.equal(res.find((r) => r.id === "automation")?.any, true);
  assert.equal(res.find((r) => r.id === "look")?.any, false);
  // sıra korunur
  assert.deepEqual(res.map((r) => r.id), ["screen", "automation", "look", "system"]);
});

test("filterGroups: hiç eşleşme yoksa hepsi kapalı", () => {
  const res = filterGroups("zzz", { screen: ["A"], automation: ["B"] });
  assert.equal(res.every((r) => !r.any), true);
});

test("filterGroups: boş sorgu hepsini açar", () => {
  const res = filterGroups("", { screen: ["A"], automation: ["B"] });
  assert.equal(res.every((r) => r.any), true);
});
