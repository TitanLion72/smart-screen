// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
// site/v2/content.test.mjs — iki dilin yapısal olarak ayrışmadığını kanıtlar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTENT, LANGS, SHOT_FILES } from "./content.mjs";
import { renderPage } from "./template.mjs";

const keys = (o) => Object.keys(o).sort();

test("iki dil var", () => assert.deepEqual(LANGS, ["tr", "en"]));

test("iki dil aynı üst anahtarları taşır", () => {
  assert.deepEqual(keys(CONTENT.tr), keys(CONTENT.en));
});

test("galeri sekiz kare, sıra sabit", () => {
  for (const lang of LANGS) {
    const items = CONTENT[lang].gallery.items;
    assert.equal(items.length, 8);
    assert.deepEqual(items.map((i) => i.file), SHOT_FILES);
    for (const it of items) {
      assert.ok(it.caption.length > 10, `${lang} ${it.file}: caption kısa`);
      assert.ok(it.alt.length > 20, `${lang} ${it.file}: alt kısa`);
    }
  }
});

test("dört durak, saatler sabit", () => {
  for (const lang of LANGS) {
    const s = CONTENT[lang].stops.items;
    assert.equal(s.length, 4);
    assert.deepEqual(s.map((x) => x.hour), ["06:00", "12:00", "18:00", "23:00"]);
  }
});

test("özellik 8, SSS 7, gerçek 6, dokunmaz 5", () => {
  for (const lang of LANGS) {
    const c = CONTENT[lang];
    assert.equal(c.features.items.length, 8);
    assert.equal(c.faq.items.length, 7);
    assert.equal(c.facts.rows.length, 6);
    assert.equal(c.bounds.untouch.length, 5);
    assert.equal(c.bounds.touch.length, 3);
    assert.equal(c.hero.trust.length, 4);
  }
});

test("boş metin yok, bağlantılar https", () => {
  const walk = (v, path) => {
    if (typeof v === "string") {
      assert.ok(v.trim().length > 0, `boş: ${path}`);
      if (/^https?:/.test(v)) assert.ok(v.startsWith("https://"), `http: ${path}`);
      return;
    }
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`));
    if (v && typeof v === "object") {
      return Object.entries(v).forEach(([k, x]) => walk(x, `${path}.${k}`));
    }
  };
  for (const lang of LANGS) walk(CONTENT[lang], lang);
});

test("EN metin Türkçe karakter taşımaz (tek istisna: dil etiketi)", () => {
  // `nav.langSwitch` bilerek "Türkçe": dil değiştirme etiketi hedef dilin
  // kendi adıyla yazılır. Diğer her yerde Türkçe karakter sızması yasak.
  const copy = structuredClone(CONTENT.en);
  copy.nav.langSwitch = "";
  assert.equal(/[çğıöşüÇĞİÖŞÜ]/.test(JSON.stringify(copy)), false);
  assert.equal(CONTENT.en.nav.langSwitch, "Türkçe");
});

test("fiyat uydurulmaz", () => {
  for (const lang of LANGS) {
    assert.equal(/[$₺€]\s?\d|\d+\s?(USD|EUR|TRY|TL)/i.test(CONTENT[lang].plans.note), false);
  }
});

test("indirme güncel GitHub sürümüne gider; önizleme sürümü derlemeden gelir", () => {
  for (const lang of LANGS) {
    const html = renderPage(lang, { version: "9.8.7" });
    const releases = [...html.matchAll(/href="https:\/\/github\.com\/TitanLion72\/smart-screen\/releases\/latest"/g)];
    assert.equal(releases.length, 3);
    assert.match(html, /class="screen-note">[^<]*v9\.8\.7/);
    assert.match(html, /"softwareVersion":"9\.8\.7"/);
  }
});

test("sıcak ton örneği kahraman görselinden ayrı ve JS olmadan okunabilir", () => {
  for (const lang of LANGS) {
    const html = renderPage(lang, { version: "9.8.7" });
    const hero = html.match(/<section class="hero".*?<\/section>/s)[0];
    const simulator = html.match(/<section class="wrap stops".*?<\/section>/s)[0];
    assert.doesNotMatch(hero, /id="now-|data-brightness=/);
    assert.match(hero, /hero\.webp".*width="1600" height="1200"/);
    assert.match(simulator, /id="sim-time" type="range" min="0" max="1439"/);
    assert.match(simulator, /id="now-time">21:04</);
    assert.match(simulator, lang === "tr" ? /id="now-warmth">%55</ : /id="now-warmth">55%</);
    assert.match(simulator, lang === "tr" ? /23:00[\s\S]*%62/ : /23:00[\s\S]*62%/);
  }
});

test("pazarlama sıfatı yok", () => {
  const banned = ["devrim", "mükemmel", "kusursuz", "en iyi", "sezgisel", "revolutionary", "seamless", "best-in-class"];
  for (const lang of LANGS) {
    const flat = JSON.stringify(CONTENT[lang]).toLowerCase();
    for (const w of banned) assert.equal(flat.includes(w), false, `${lang}: "${w}"`);
  }
});
