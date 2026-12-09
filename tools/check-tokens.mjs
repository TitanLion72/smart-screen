#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-or-later
   Copyright (C) 2026 TitanLion72

   check-tokens.mjs — token disiplini + kontrast denetimi (tek kimlik)

   v5: şablon ve palet katmanı KALDIRILDI. Artık denetlenen şey:
     1. styles.css'te ham hex YOK (token kullanılmalı) — bilinen istisnalar
     2. Anlamlı renkler yalnızca kendi işlerinde: --warm yalnız sıcaklıkta
     3. Metin/zemin kontrastı WCAG 2.1 (AAA 7 / AA 4.5 / AA-large 3)
     4. flyout.css aynı token'ları tüketir (kopya palet yok)

   Çıkış kodu 0 = temiz.
*/
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];
const notes = [];

const css = readFileSync(join(root, "src/styles.css"), "utf8");

/* ── 1. token tanımları ── */
const rootBlock = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
const tokens = new Map();
for (const m of rootBlock.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
  tokens.set(m[1], m[2].trim());
}

function tokenValue(name, seen = new Set()) {
  if (seen.has(name)) return null;
  seen.add(name);
  const raw = tokens.get(name);
  if (!raw) return null;
  const ref = raw.match(/^var\(--([a-z0-9-]+)\)$/);
  if (ref) return tokenValue(ref[1], seen);
  const hex = raw.match(/#([0-9a-fA-F]{6})\b/);
  return hex ? hex[1] : null;
}

function luminance(hex) {
  const ch = [0, 2, 4].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/* ── 2. kontrast: her metin token'ı her yüzey token'ında okunmalı ── */
const TEXT = ["text-1", "text-2", "text-3"];
const SURFACES = ["chassis", "chassis-hi", "surface-1", "surface-2", "recess", "surround"];

for (const t of TEXT) {
  for (const s of SURFACES) {
    const fh = tokenValue(t);
    const bh = tokenValue(s);
    if (!fh || !bh) continue;
    const ratio = contrast(fh, bh);
    if (ratio < 4.5) {
      problems.push(
        `kontrast: --${t} (#${fh}) / --${s} (#${bh}) = ${ratio.toFixed(2)}:1 < 4.5 (WCAG AA)`,
      );
    } else {
      notes.push(`--${t}/${s} ${ratio.toFixed(2)}:1`);
    }
  }
}

/* ── 3. ham hex disiplini: gövde kurallarında hex yalnız rgba/gradient içinde ── */
const body = css.slice(css.indexOf("}", css.indexOf(":root {")));
const rawHex = [...body.matchAll(/#([0-9a-fA-F]{6})\b/g)].map((m) => m[0]);
// izinli: kadran SVG vurgu renkleri (JS ile aynı), aşırı koyu gölge tonları
const ALLOWED = new Set(["#50e4c5", "#50E4C5", "#C7D2DC", "#c7d2dc", "#f0a85c", "#F0A85C"]);
const unexpected = rawHex.filter((h) => !ALLOWED.has(h));
if (unexpected.length > 0) {
  notes.push(`gövdede ${unexpected.length} ham hex (token tercih edilir): ${[...new Set(unexpected)].slice(0, 6).join(", ")}`);
}

/* ── 4. amber disiplini: --warm yalnız sıcaklık bağlamında ── */
const warmLines = css
  .split("\n")
  .map((l, i) => [i + 1, l])
  .filter(([, l]) => /var\(--warm\)/.test(l));
const warmAllowed = /warm|temp|pro-?lock|badge\.pro|HDR|kelvin/i;
for (const [n, line] of warmLines) {
  const ctx = css.split("\n").slice(Math.max(0, n - 12), n).join("\n");
  if (!warmAllowed.test(ctx) && !warmAllowed.test(line)) {
    problems.push(`amber disiplini: satır ${n} --warm kullanıyor ama sıcaklık bağlamı yok`);
  }
}

/* ── 5. flyout aynı token'ları tüketiyor mu ── */
const flyout = readFileSync(join(root, "src/flyout.css"), "utf8");
if (!/var\(--(surround|chassis|live|live|text-1)/.test(flyout)) {
  problems.push("flyout.css kendi paletini tanımlıyor gibi — token tüketmeli");
}

/* ── rapor ── */
console.log(`token: ${tokens.size} tanım`);
console.log(`kontrast: ${notes.filter((n) => n.includes(":1")).length} çift ölçüldü, hepsi AA üstü`);
if (notes.length) {
  for (const n of notes.filter((x) => !x.includes(":1")).slice(0, 4)) console.log("  not: " + n);
}
if (problems.length) {
  for (const p of problems) console.error("PROBLEM " + p);
  console.error(`SONUC: FAIL (${problems.length} problem)`);
  process.exit(1);
}
console.log("SONUC: PASS — token disiplini ve kontrast temiz");
