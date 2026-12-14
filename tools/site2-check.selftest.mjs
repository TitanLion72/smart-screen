// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
// tools/site2-check.selftest.mjs — denetleyicinin "her şeye geçti" demediğini kanıtlar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectHtml, contrast, relativeLuminance, PAGE_BUDGETS } from "./site2-check.mjs";
import * as checker from "./site2-check.mjs";

const good = `<html lang="tr"><head>
<link rel="alternate" hreflang="tr" href="./"><link rel="alternate" hreflang="en" href="./en/">
<link rel="alternate" hreflang="x-default" href="./"><link rel="canonical" href="https://x.invalid/">
</head><body>
<header class="topbar"></header>
<section class="hero"><div class="stage"><div class="screen"></div></div></section>
<ol class="stop-list"></ol><div class="shot-grid"><figure class="shot"></figure></div>
<div class="bound-cols"></div><ul class="feature-list"></ul><div class="fact-row"></div>
<div class="plan-cols"></div><details class="qa"></details><section class="closing"></section>
<footer class="foot"></footer>
<img alt="bir monitör" src="./assets/x.webp" width="10" height="10">
</body></html>`;

test("temiz taban geçer", () => assert.deepEqual(inspectHtml(good, "tr"), []));

test("mutlak yol yakalanır", () => {
  const bad = good.replace("./assets/x.webp", "/assets/x.webp");
  assert.ok(inspectHtml(bad, "tr").some((m) => m.includes("mutlak yol")));
});

test("alt ve boyutsuz görsel yakalanır", () => {
  assert.ok(inspectHtml(good.replace(' alt="bir monitör"', ""), "tr").some((m) => m.includes("alt")));
  assert.ok(inspectHtml(good.replace(' width="10"', ""), "tr").some((m) => m.includes("boyut")));
});

test("v1 estetik izleri geri sızarsa yakalanır", () => {
  assert.ok(inspectHtml(good.replace('class="topbar"', 'class="topbar eyebrow"'), "tr").some((m) => m.includes("eyebrow")));
  assert.ok(inspectHtml(good.replace('class="foot"', 'class="foot mono"'), "tr").some((m) => m.includes("mono")));
  assert.ok(
    inspectHtml(good.replace("</head>", "<style>b{text-transform:uppercase}</style></head>"), "tr").some((m) => m.includes("ALL-CAPS")),
  );
});

test("yasak desen ve http bağlantısı yakalanır", () => {
  const bad = good.replace("x.invalid", "example.com").replace("https://", "http://");
  const msgs = inspectHtml(bad, "tr");
  assert.ok(msgs.some((m) => m.includes("yasak desen")));
  assert.ok(msgs.some((m) => m.includes("https")));
});

test("eksik hreflang/canonical ve sınıf yakalanır", () => {
  const bad = good.replace(' hreflang="en"', "").replace('rel="canonical"', 'rel="no"').replace('class="plan-cols"', 'class="q"');
  const msgs = inspectHtml(bad, "tr");
  assert.ok(msgs.some((m) => m.includes("hreflang: en")));
  assert.ok(msgs.some((m) => m.includes("canonical")));
  assert.ok(msgs.some((m) => m.includes("sınıf: plan-cols")));
});

test("EN sayfada Türkçe karakter yakalanır (dil etiketi hariç)", () => {
  const bad = `<html lang="en"><body>düğme</body></html>`;
  assert.ok(inspectHtml(bad, "en").some((m) => m.includes("Türkçe karakter")));
  const onlyLabel = `<html lang="en"><body><a class="lang" href="../">Türkçe</a>ok</body></html>`;
  assert.equal(inspectHtml(onlyLabel, "en").some((m) => m.includes("Türkçe karakter")), false);
});

test("kontrast WCAG formülü doğru", () => {
  assert.equal(contrast("#ffffff", "#000000"), 21);
  assert.ok(Math.abs(relativeLuminance("#ffffff") - 1) < 1e-9);
  assert.throws(() => contrast("red", "#000"));
});

const latest = "https://github.com/TitanLion72/smart-screen/releases/latest";
const downloads = {
  topbar: [{ href: latest, text: "Download 5.1.0" }],
  hero: [{ href: latest, text: "Download for Windows · 5.1.0" }],
  closing: [{ href: latest, text: "Download for Windows" }],
  releases: [{ href: "https://github.com/TitanLion72/smart-screen/releases", text: "All releases" }],
};

test("görünen indirme sürümleri pakete uyar; sürümsüz düğme geçer", () => {
  assert.deepEqual(checker.inspectDownloads(downloads, "5.1.0"), []);
  const stale = { ...downloads, hero: [{ href: latest, text: "Windows için indir · v3.9.1" }] };
  assert.match(checker.inspectDownloads(stale, "5.1.0").join("\n"), /hero:.*3\.9\.1.*5\.1\.0/);
});

test("sürüm yalnız görsel altında da geçerli; eski açıklama doğru düğmeyle gizlenmez", () => {
  const plain = Object.fromEntries(Object.entries(downloads).map(([key, links]) =>
    [key, links.map(({ href }) => ({ href, text: "İndir" }))]));
  assert.deepEqual(checker.inspectDownloads(plain, "5.1.0", "Durum · v5.1.0"), []);
  assert.match(checker.inspectDownloads(downloads, "5.1.0", "Status · v3.9.1").join("\n"), /3\.9\.1/);
});

test("indirme ve arşiv resmi GitHub yollarına gitmeli", () => {
  const wrong = {
    ...downloads,
    topbar: [{ href: latest.replace("github.com", "github.com.invalid"), text: "Download 5.1.0" }],
    hero: [{ href: latest.replace("TitanLion72", "someone"), text: "Download 5.1.0" }],
    releases: [{ href: latest, text: "All releases" }],
  };
  const errors = checker.inspectDownloads(wrong, "5.1.0");
  for (const slot of ["topbar", "hero", "releases"]) {
    assert.ok(errors.some((error) => error.startsWith(`${slot}:`) && error.includes("https://github.com/")));
  }
});

test("hesaplanmış renkler karşılaştırılır; eksik veya saydam renk geçmez", () => {
  const palette = {
    text: "rgb(255, 255, 255)", graphite: "rgb(0, 0, 0)", panel: "rgb(20, 20, 20)",
    muted: "rgb(160, 160, 160)", amber: "rgb(255, 221, 100)", mint: "rgb(155, 230, 200)",
  };
  assert.deepEqual(checker.inspectPalette(palette).errors, []);
  const drift = { ...palette, amber: "rgb(128, 128, 128)" };
  assert.match(checker.inspectPalette(drift).errors.join("\n"), /vurgu\/duvar.*< 7/);
  const missing = { ...palette, muted: "", panel: "rgba(20, 20, 20, 0.5)" };
  const errors = checker.inspectPalette(missing).errors.join("\n");
  assert.match(errors, /--muted/);
  assert.match(errors, /--panel/);
});

test("bütçe sabitleri spec ile aynı", () => {
  assert.deepEqual(PAGE_BUDGETS, {
    initial: 150 * 1024,
    initialGzip: 45 * 1024,
    font: 85 * 1024,
    shot: 130 * 1024,
    js: 13 * 1024,
    css: 24 * 1024,
    dist: 1200 * 1024,
  });
});
