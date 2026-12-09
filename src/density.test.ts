// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/density.test.ts — yoğunluk + ana kart modu

   Neden: 760×600 gibi küçük pencerede "Rahat" boşluklar taşırıyor;
   geniş ekranda ise "Sıkı" gereksiz sıkışık duruyor. Kullanıcı seçsin.
   Ana kart: Sade modda eğri + okuma gizlenir, rakam kalır.
   ═══════════════════════════════════════════════════════════════════ */

import { test } from "node:test";
import assert from "node:assert/strict";
import { densityVars, heroMode } from "./density.ts";

test("rahat yoğunluk: geniş boşluklar", () => {
  const v = densityVars("comfortable");
  assert.equal(v["--sp-3"], "10px");
  assert.equal(v["--panel-gap"], "12px");
});

test("sıkı yoğunluk: dar boşluklar, her şey tanımlı", () => {
  const v = densityVars("compact");
  assert.ok(Number.parseInt(v["--sp-3"], 10) < 10, "sıkı --sp-3 rahattan küçük olmalı");
  for (const k of ["--sp-3", "--sp-4", "--sp-5", "--panel-gap"]) {
    assert.ok(/^\d+px$/.test(v[k]), `${k} geçersiz: ${v[k]}`);
  }
});

test("bilinmeyen yoğunluk: rahata düşer", () => {
  assert.deepEqual(densityVars("xyz" as never), densityVars("comfortable"));
});

test("ana kart tam: eğri + okuma görünür", () => {
  assert.deepEqual(heroMode("full"), { showCurve: true, showReadout: true });
});

test("ana kart sade: yalnız rakam + cümle", () => {
  assert.deepEqual(heroMode("calm"), { showCurve: false, showReadout: false });
});

test("bilinmeyen ana kart modu: tama düşer", () => {
  assert.deepEqual(heroMode("zzz" as never), heroMode("full"));
});
