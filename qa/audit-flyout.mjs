// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ────────────────────────────────────────────────────────────────────
   qa/audit-flyout.mjs — tray flyout sözleşmesi (v5.1)

   v5'te şablon/palet sistemi kaldırıldı; bu araç artık gerçek flyout
   sözleşmesini denetler:

     1. 340×420'de 16 `fx-*` id'si var, yatay/dikey taşma yok.
     2. Bilinmeyen parlaklık "%-" + kontroller kapalı; gerçek 0 korunur.
     3. `ss:state` hedef/tazelik/HDR/kilit/duraklatma alanlarını işler.
     4. Kamera yaşı dürüst: "ölçüm N dk önce" / "kamera okunamadı".
     5. Slider/± gerçek yazma yapar; hata görünür (#fx-error).
     6. Escape flyout_hide çağırır.
     7. Freeze nedeni `data-freeze` ile dışa vurulur (U1 sözleşmesi:
        locked|paused|game|none). Bu alan yoksa ürün kusuru olarak FAIL.

   Kullanım: node audit-flyout.mjs   (önce `npm run build`)
   Kare:     qa/audit/fx-flyout.png
   ──────────────────────────────────────────────────────────────────── */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "dist");
const out = join(here, "audit");
await mkdir(out, { recursive: true });

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
};

const server = createServer(async (req, res) => {
  const p = (req.url || "/").split("?")[0];
  // Sabit köke çöz; ".." / mutlak yol kaçışını reddet (yol enjeksiyonu yok).
  const file = resolve(root, "." + (p === "/" ? "/index.html" : p));
  if (!file.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

// Flyout'un ihtiyaç duyduğu minimum backend + olay köprüsü.
const stub = () => {
  window.__calls = [];
  window.__emitted = [];
  window.__listeners = [];
  window.__callbacks = new Map();
  window.__failWrite = false;
  let seq = 0;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "flyout" }, currentWebview: { label: "flyout" } },
    transformCallback: (cb) => {
      seq += 1;
      window.__callbacks.set(seq, cb);
      return seq;
    },
    unregisterCallback: (id) => {
      window.__callbacks.delete(id);
    },
    invoke: async (cmd, args) => {
      window.__calls.push([cmd, args ?? null]);
      switch (cmd) {
        case "brightness_get":
          return 72;
        case "brightness_set":
          if (window.__failWrite) throw "sürücü reddetti (QA)";
          return args?.value ?? null;
        case "hdr_status":
          return false;
        case "flyout_hide":
          return null;
        case "plugin:event|listen": {
          const cb = args && args.handler ? window.__callbacks.get(args.handler) : null;
          const id = window.__listeners.length + 1;
          window.__listeners.push({ event: args ? args.event : "", cb: cb ?? null, id });
          return id;
        }
        case "plugin:event|unlisten":
          return null;
        case "plugin:event|emit": {
          const event = args ? args.event : "";
          const payload = args ? args.payload : null;
          window.__emitted.push({ event, payload });
          for (const l of window.__listeners) {
            if (l.event === event && l.cb) {
              try {
                l.cb({ event, id: l.id, payload });
              } catch {
                /* dinleyici hatası denetimi düşürmesin */
              }
            }
          }
          return null;
        }
        case "plugin:app|version":
        case "app_version":
          return "2.7.0";
        default:
          return null;
      }
    },
  };
  window.__emit = (event, payload) => {
    for (const l of window.__listeners) {
      if (l.event === event && l.cb) l.cb({ event, id: l.id, payload });
    }
  };
};

const problems = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 340, height: 420 } });
page.on("pageerror", (e) => problems.push(`pageerror: ${String(e)}`));
await page.addInitScript(stub);
await page.goto(`http://localhost:${port}/flyout.html`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);

const text = async (sel) => ((await page.locator(sel).textContent()) ?? "").trim();
const calls = async () => page.evaluate(() => window.__calls);
const emit = async (payload) => {
  await page.evaluate((p) => window.__emit("ss:state", p), payload);
  await page.waitForTimeout(50);
};

// ── 1. Yapı ve taşma ────────────────────────────────────────────────
{
  const fxCount = await page.locator("[id^='fx-']").count();
  if (fxCount !== 16) problems.push(`fx-* id sayısı ${fxCount} (beklenen 16)`);
  const m = await page.evaluate(() => {
    const fx = document.querySelector(".fx");
    if (!fx) return null;
    return {
      over: Math.round(fx.scrollHeight - fx.clientHeight),
      docOverX: Math.round(document.documentElement.scrollWidth - window.innerWidth),
      docOverY: Math.round(document.documentElement.scrollHeight - window.innerHeight),
      bottom: Math.round(fx.getBoundingClientRect().bottom),
      buttons: [...document.querySelectorAll(".fx button")].filter(
        (b) => !((b.getAttribute("aria-label") ?? b.textContent ?? "").trim()),
      ).length,
    };
  });
  if (!m) {
    problems.push(".fx bulunamadı");
  } else {
    if (m.over > 0) problems.push(`.fx dikey taşma +${m.over}px`);
    if (m.docOverX > 0) problems.push(`belge yatay taşması +${m.docOverX}px`);
    if (m.docOverY > 0) problems.push(`belge dikey taşması +${m.docOverY}px`);
    if (m.bottom > 421) problems.push(`.fx alt kenarı ${m.bottom}px`);
    if (m.buttons > 0) problems.push(`${m.buttons} düğme etiketsiz`);
  }
  if ((await text("#fx-version")) !== "v2.7.0") {
    problems.push(`sürüm etiketi "${await text("#fx-version")}" (beklenen v2.7.0)`);
  }
  await page.screenshot({ path: join(out, "fx-flyout.png") });
}

// ── 2. Bilinmeyen parlaklık ve gerçek 0 ─────────────────────────────
{
  const boot = await text("#fx-bright");
  if (boot !== "%72") problems.push(`boot parlaklığı "${boot}" (beklenen %72)`);
  if (await page.locator("#fx-slider").isDisabled()) {
    problems.push("bilinen parlaklıkta slider kapalı");
  }

  await emit({ brightness: null });
  if ((await text("#fx-bright")) !== "%-") {
    problems.push(`bilinmeyen parlaklık "${await text("#fx-bright")}" (beklenen %-)`);
  }
  if (!(await page.locator("#fx-slider").isDisabled())) {
    problems.push("bilinmeyen parlaklıkta slider açık kaldı (bayat varsayım)");
  }
  if (!(await page.locator("#fx-plus").isDisabled())) {
    problems.push("bilinmeyen parlaklıkta + düğmesi açık kaldı");
  }

  await emit({ brightness: 0 });
  if ((await text("#fx-bright")) !== "%0") {
    problems.push(`gerçek 0 korunmadı: "${await text("#fx-bright")}"`);
  }
  if (await page.locator("#fx-slider").isDisabled()) {
    problems.push("gerçek 0'da slider kapalı kaldı");
  }
  if ((await page.locator("#fx-slider").inputValue()) !== "0") {
    problems.push(`slider 0'a çekilmedi: ${await page.locator("#fx-slider").inputValue()}`);
  }
}

// ── 3. Hedef, tazelik, HDR, kilit, duraklatma, lisans ──────────────
{
  await emit({ target: 35 });
  if (!(await text("#fx-bright-sub")).includes("ulaşılmak istenen %35")) {
    problems.push(`hedef alt satırı yok: "${await text("#fx-bright-sub")}"`);
  }
  await emit({ camFresh: true });
  if ((await text("#fx-bright-sub")).includes("ölçüm")) {
    problems.push("taze örnekte yaş notu basıldı (bayat sanıldı)");
  }
  await emit({ camFresh: false, camAgeMs: 6 * 60_000 });
  if (!(await text("#fx-bright-sub")).includes("ölçüm 6 dk önce")) {
    problems.push(`kamera yaşı dürüst değil: "${await text("#fx-bright-sub")}"`);
  }
  await emit({ camFresh: false, lastCamError: "kamera meşgul" });
  if (!(await text("#fx-bright-sub")).includes("kamera okunamadı")) {
    problems.push(`kamera hatası nota yazılmadı: "${await text("#fx-bright-sub")}"`);
  }

  await emit({ hdr: true });
  if (await page.locator("#fx-hdr").isHidden()) problems.push("HDR açıkken #fx-hdr gizli");
  await emit({ hdr: false });
  if (!(await page.locator("#fx-hdr").isHidden())) problems.push("HDR kapalıyken #fx-hdr görünür");

  const pausedUntil = Date.now() + 15 * 60_000;
  await emit({ pausedUntil });
  const pauseText = await text("#fx-pause");
  if (!pauseText.startsWith("Devam et")) problems.push(`duraklatma düğmesi "${pauseText}"`);
  if ((await page.locator("#fx-pause").getAttribute("aria-pressed")) !== "true") {
    problems.push("duraklatmada aria-pressed=true değil");
  }
  await emit({ pausedUntil: 0 });
  if (!(await text("#fx-pause")).startsWith("Duraklat")) {
    problems.push(`duraklatma bittiğinde düğme "${await text("#fx-pause")}"`);
  }

  await emit({ locked: true });
  if ((await page.locator("#fx-lock").getAttribute("aria-pressed")) !== "true") {
    problems.push("kilitli durumda aria-pressed=true değil");
  }
  await emit({ locked: false, dayOff: true });
  if ((await page.locator("#fx-dayoff").getAttribute("aria-pressed")) !== "true") {
    problems.push("bugün kapalı durumunda aria-pressed=true değil");
  }

  await emit({ licensed: false });
  const lic = await page.evaluate(() => document.documentElement.dataset.licensed);
  if (lic !== "0") problems.push(`lisans işareti "${lic}" (beklenen 0)`);
  await emit({ licensed: true });
  if ((await page.evaluate(() => document.documentElement.dataset.licensed)) !== "1") {
    problems.push("lisans işareti 1 olmadı");
  }
}

// ── 4. Gerçek yazma + hata + Escape ────────────────────────────────
{
  await emit({ brightness: 60 });
  await page.locator("#fx-slider").evaluate((el) => {
    el.value = "65";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForTimeout(120);
  const write = (await calls()).filter(([c]) => c === "brightness_set").at(-1);
  if (!write || write[1]?.value !== 65) {
    problems.push(`slider brightness_set=${JSON.stringify(write?.[1] ?? null)} (beklenen 65)`);
  }
  const action = await page.evaluate(() =>
    window.__emitted.filter((e) => e.event === "ss:action").at(-1),
  );
  if (!action || action.payload?.action !== "brightness-set" || action.payload?.value !== 65) {
    problems.push(`slider ss:action yaymadı: ${JSON.stringify(action?.payload ?? null)}`);
  }

  await page.locator("#fx-plus").click();
  await page.waitForTimeout(120);
  const plus = (await calls()).filter(([c]) => c === "brightness_set").at(-1);
  if (!plus || plus[1]?.value !== 75) {
    problems.push(`+ düğmesi brightness_set=${JSON.stringify(plus?.[1] ?? null)} (beklenen 75)`);
  }

  await page.evaluate(() => {
    window.__failWrite = true;
  });
  await page.locator("#fx-plus").click();
  await page.waitForTimeout(150);
  if (await page.locator("#fx-error").isHidden()) {
    problems.push("yazma hatası #fx-error'da görünmedi");
  }
  await page.evaluate(() => {
    window.__failWrite = false;
  });

  const hidesBefore = (await calls()).filter(([c]) => c === "flyout_hide").length;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(120);
  const hidesAfter = (await calls()).filter(([c]) => c === "flyout_hide").length;
  if (hidesAfter <= hidesBefore) problems.push("Escape flyout_hide çağırmadı");
}

// ── 5. Freeze sözleşmesi (U1: data-freeze) ─────────────────────────
// `ss:state` freeze nedenini taşır; flyout kökü `data-freeze` ile dışa
// vurur (locked|paused|game|none). Alan yoksa ürün sözleşmesi eksiktir:
// bu bir görünüm kusuru değil, gerçek eksik özelliktir — gizlenmez.
{
  const attr = async () => page.locator(".fx").getAttribute("data-freeze");
  await emit({ freezeReason: "uygulama: zen.exe" });
  const game = await attr();
  if (game !== "game") {
    problems.push(
      `freeze: .fx[data-freeze]="${game}" (beklenen "game"); ` +
        `ss:state payload'ı freezeReason taşımalı ve flyout bunu data-freeze'a yazmalı`,
    );
  }
  await emit({ freezeReason: null, locked: true });
  if ((await attr()) !== "locked") {
    problems.push(`freeze: kilitli durumda data-freeze="${await attr()}" (beklenen "locked")`);
  }
  await emit({ locked: false, pausedUntil: Date.now() + 60_000 });
  if ((await attr()) !== "paused") {
    problems.push(`freeze: duraklatılmış data-freeze="${await attr()}" (beklenen "paused")`);
  }
  await emit({ pausedUntil: 0 });
  if ((await attr()) !== "none") {
    problems.push(`freeze: boşta data-freeze="${await attr()}" (beklenen "none")`);
  }
}

await page.close();
await browser.close();
server.close();

if (problems.length) {
  for (const p of problems) console.log("PROBLEM " + p);
  console.log(`SONUC: FAIL (${problems.length})`);
  process.exit(1);
}
console.log("SONUC: PASS — flyout sözleşmesi (16 fx id, sıfır taşma, gerçek yazma, freeze)");
