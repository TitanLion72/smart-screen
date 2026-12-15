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
     7. Freeze nedeni hem görünür metinde hem `.fx[data-freeze]` etiketinde:
        none|paused|locked|game|app|fullscreen. "game" yalnız tanınmış
        oyun/medya exe'si; keyfi exe/PDF "app", tam ekran "fullscreen" olur.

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
  // HDR + hata + gerçek dondurma aynı 340×420 karede: üçü de görünür,
  // hiçbiri kırpılmaz, pencere kaymaz.
  // Uzun neden + HDR + hata: dar kipte neden GERÇEK tek satır nowrap ellipsis
  // olmalı; alt satırdan parça sızmaz, tam metin title'da kalır.
  const denseReason = `tam ekran (${"cok-uzun-uygulama-adi-".repeat(8)}.exe)`;
  await emit({ hdr: true, freezeReason: denseReason, gameBright: false });
  const triple = await page.evaluate(() => {
    const fx = document.querySelector(".fx");
    const note = document.getElementById("freeze-note");
    const cs = note ? getComputedStyle(note) : null;
    const box = note ? note.getBoundingClientRect() : null;
    return {
      overX: Math.round(fx.scrollWidth - fx.clientWidth),
      overY: Math.round(fx.scrollHeight - fx.clientHeight),
      hdr: !document.getElementById("fx-hdr").hidden,
      err: !document.getElementById("fx-error").hidden,
      note: note ? !note.hidden : false,
      bright: !document.getElementById("fx-bright").hidden,
      noteHeight: box ? Math.round(box.height) : -1,
      lineHeight: cs ? parseFloat(cs.lineHeight) : -1,
      whiteSpace: cs ? cs.whiteSpace : "",
      textOverflow: cs ? cs.textOverflow : "",
      title: note ? (note.getAttribute("title") ?? "") : "",
    };
  });
  if (triple.overX > 0 || triple.overY > 0) {
    problems.push(`HDR+hata+freeze taşma +${triple.overX}x/+${triple.overY}y`);
  }
  if (!triple.hdr || !triple.err || !triple.note) {
    problems.push("HDR+hata+freeze: uyarılardan biri görünmüyor");
  }
  if (!triple.bright) problems.push("HDR+hata+freeze: parlaklık değeri kayboldu");
  if (triple.noteHeight > triple.lineHeight + 14) {
    problems.push(
      `HDR+hata+freeze: neden ${triple.noteHeight}px (tek satır ~${triple.lineHeight}px) — alt satır sızıyor`,
    );
  }
  if (triple.whiteSpace !== "nowrap" || triple.textOverflow !== "ellipsis") {
    problems.push(
      `HDR+hata+freeze: neden "${triple.whiteSpace}/${triple.textOverflow}" (nowrap/ellipsis beklenir)`,
    );
  }
  const denseExe = denseReason.match(/\((.+)\)/)?.[1] ?? "";
  if (!triple.title.includes(denseExe)) {
    problems.push("HDR+hata+freeze: tam neden title'da yok");
  }
  await page.screenshot({ path: join(out, "fx-hdr-error.png") });
  await emit({ hdr: false, freezeReason: null });
  await page.evaluate(() => {
    window.__failWrite = false;
  });

  const hidesBefore = (await calls()).filter(([c]) => c === "flyout_hide").length;
  await page.keyboard.press("Escape");
  await page.waitForTimeout(120);
  const hidesAfter = (await calls()).filter(([c]) => c === "flyout_hide").length;
  if (hidesAfter <= hidesBefore) problems.push("Escape flyout_hide çağırmadı");
}

// ── 5. Freeze sözleşmesi: görünür gerçek neden + dürüst data-freeze ─
// `ss:state` gerçek freezeReason taşır. Flyout hem görünür metne hem
// `.fx[data-freeze]` etiketine yazar. Sınıflandırma uydurma değildir:
// "game" yalnız tanınmış oyun/medya exe'si; keyfi engelli exe/PDF "app",
// tam ekran "fullscreen", OS kilidi/kullanıcı kilidi "locked".
{
  const attr = async () => page.locator(".fx").getAttribute("data-freeze");
  const why = async () => text("#freeze-note");
  const whyHidden = async () => page.locator("#freeze-note").isHidden();
  const check = async (label, payload, kind, parts, absent = []) => {
    await emit(payload);
    const a = await attr();
    if (a !== kind) {
      problems.push(`freeze ${label}: data-freeze="${a}" (beklenen "${kind}")`);
    }
    if (await whyHidden()) {
      problems.push(`freeze ${label}: görünür neden yok (yalnız data attr yetmez)`);
      return;
    }
    const t = await why();
    for (const p of parts) {
      if (!t.includes(p)) problems.push(`freeze ${label}: metin "${t}" içinde "${p}" yok`);
    }
    for (const p of absent) {
      if (t.includes(p)) problems.push(`freeze ${label}: metin "${t}" yanlış "${p}" diyor`);
    }
  };

  // Önceki bölümden kalan "Bugün" işaretini temizle; freeze metni buna bağlı.
  await emit({ dayOff: false });

  // Gerçek oyun/medya → game; keyfi zen.exe ve PDF okuyucu → app (oyun değil).
  await check(
    "oyun",
    { freezeReason: "uygulama: cs2.exe", locked: false, pausedUntil: 0, gameBright: false },
    "game",
    ["cs2.exe", "oyun/video"],
  );
  // Boost açıkken "dokunmuyor" demek yalan olur: %100 yazılabilir.
  await check(
    "oyun boost açık",
    { freezeReason: "uygulama: cs2.exe", gameBright: true },
    "game",
    ["cs2.exe", "%100", "ayarlanabilir"],
    ["dokunmuyor"],
  );

  await check(
    "oyun boost kapalı",
    { freezeReason: "uygulama: cs2.exe", gameBright: false },
    "game",
    ["dokunmuyor"],
    ["%100"],
  );
  await check(
    "keyfi exe",
    { freezeReason: "uygulama: zen.exe" },
    "app",
    ["zen.exe", "ayar yapılmıyor"],
    ["oyun/video"],
  );
  await check(
    "PDF",
    { freezeReason: "uygulama: sumatrapdf.exe" },
    "app",
    ["sumatrapdf.exe"],
    ["oyun/video"],
  );
  await check(
    "tam ekran",
    { freezeReason: "tam ekran (chrome.exe)", browserVideo: false, browserBoost100: false },
    "fullscreen",
    ["Tam ekran (chrome.exe)"],
    ["tarayıcı videosu"],
  );
  // 5.1.2 tarayıcı videosu: kanıt etiketi değiştirir; %100 yalnız sahiplikle.
  await check(
    "tarayıcı videosu kanıtı (boost yok)",
    { freezeReason: "tam ekran (chrome.exe)", browserVideo: true, browserBoost100: false, gameBright: false },
    "browser",
    ["chrome.exe", "tarayıcı videosu algılandı"],
    ["%100'e çıkarıldı", "oyun/video"],
  );
  await check(
    "tarayıcı videosu boost açık ama onay yok",
    { freezeReason: "tam ekran (chrome.exe)", browserVideo: true, browserBoost100: false, gameBright: true },
    "browser",
    ["tarayıcı videosu algılandı", "ayarlanabilir"],
    ["çıkarıldı"],
  );
  await check(
    "tarayıcı videosu %100 sahiplik",
    { freezeReason: "tam ekran (chrome.exe)", browserVideo: true, browserBoost100: true, gameBright: true },
    "browser",
    ["chrome.exe", "%100'e çıkarıldı"],
    ["oyun/video"],
  );
  await check(
    "tarayıcı videosu blocklist biçimi",
    { freezeReason: "uygulama: zen.exe", browserVideo: true, browserBoost100: false, gameBright: true, locked: false, pausedUntil: 0 },
    "browser",
    ["zen.exe", "tarayıcı videosu"],
    ["oyun/video"],
  );
  // Kanıt düşerse etiket dürüstçe fullscreen'e döner; eski %100 metni kalmaz.
  await check(
    "tarayıcı kanıtı düştü",
    { freezeReason: "tam ekran (chrome.exe)", browserVideo: false, browserBoost100: false, gameBright: true },
    "fullscreen",
    ["Tam ekran (chrome.exe)"],
    ["tarayıcı videosu", "çıkarıldı"],
  );
  await check("OS kilidi", { freezeReason: "ekran kilitli" }, "locked", ["Ekran kilitli"]);
  await check(
    "kullanıcı kilidi",
    { freezeReason: null, locked: true, pausedUntil: 0 },
    "locked",
    ["Kilitli"],
  );

  // Öncelik: kilit, dondurmadan önce; duraklatma gerçek turdaki ilk kapı.
  await check(
    "kilit > dondurma",
    { freezeReason: "uygulama: zen.exe", locked: true },
    "locked",
    ["Kilitli"],
    ["zen.exe"],
  );
  await check(
    "duraklatma > kilit",
    {
      freezeReason: "uygulama: cs2.exe",
      locked: true,
      pausedUntil: Date.now() + 15 * 60_000,
      dayOff: false,
    },
    "paused",
    ["Duraklatıldı"],
    ["cs2.exe"],
  );
  // "Bugün" ayrı bir duraklatma türüdür: kalan dakika değil gece yarısı denir.
  await check(
    "bugün kapatma",
    {
      freezeReason: null,
      locked: false,
      pausedUntil: Date.now() + 6 * 60 * 60_000,
      dayOff: true,
      gameBright: false,
    },
    "paused",
    ["Bugün", "gece yarısına kadar"],
    ["Duraklatıldı"],
  );
  await emit({ dayOff: false });

  // Güncelleme ve temizleme: neden değişince metin de etiket de değişir.
  await check(
    "güncelleme",
    { freezeReason: "uygulama: vlc.exe", locked: false, pausedUntil: 0 },
    "game",
    ["vlc.exe"],
    ["zen.exe"],
  );
  await emit({ freezeReason: null, locked: false, pausedUntil: 0 });
  if ((await attr()) !== "none") {
    problems.push(`freeze temizleme: data-freeze="${await attr()}" (beklenen "none")`);
  }
  if (!(await whyHidden())) problems.push("freeze temizleme: görünür neden gizlenmedi");

  // Uzun neden + HDR aynı 340×420 karede: neden dar kipte TEK satır nowrap
  // ellipsis; kutu .fx içinde kalır, belge taşmaz, tam metin title'da durur.
  const longReason = `tam ekran (${"cok-uzun-uygulama-adi-".repeat(8)}.exe)`;
  await emit({ hdr: true, freezeReason: longReason });
  const long = await page.evaluate(() => {
    const fx = document.querySelector(".fx");
    const row = document.getElementById("freeze-note");
    const fxBox = fx.getBoundingClientRect();
    const rowBox = row ? row.getBoundingClientRect() : null;
    const cs = row ? getComputedStyle(row) : null;
    return {
      overX: Math.round(fx.scrollWidth - fx.clientWidth),
      overY: Math.round(fx.scrollHeight - fx.clientHeight),
      docOverX: Math.round(document.documentElement.scrollWidth - window.innerWidth),
      docOverY: Math.round(document.documentElement.scrollHeight - window.innerHeight),
      bottom: Math.round(fxBox.bottom),
      fxWidth: Math.round(fxBox.width),
      rowWidth: rowBox ? Math.round(rowBox.width) : -1,
      rowOverX: row ? Math.round(row.scrollWidth - row.clientWidth) : -1,
      rowInside: rowBox ? rowBox.bottom <= fxBox.bottom + 0.5 : false,
      rowHeight: rowBox ? Math.round(rowBox.height) : -1,
      whiteSpace: cs ? cs.whiteSpace : "",
      textOverflow: cs ? cs.textOverflow : "",
      title: row ? (row.getAttribute("title") ?? "") : "",
      shown: row ? !row.hidden : false,
    };
  });
  if (!long.shown) problems.push("freeze uzun neden: satır görünmedi");
  if (long.overX > 0) problems.push(`freeze uzun neden: .fx yatay taşma +${long.overX}px`);
  if (long.overY > 0) problems.push(`freeze uzun neden: .fx dikey taşma +${long.overY}px`);
  if (long.docOverX > 0) problems.push(`freeze uzun neden: belge yatay taşma +${long.docOverX}px`);
  if (long.docOverY > 0) problems.push(`freeze uzun neden: belge dikey taşma +${long.docOverY}px`);
  if (long.bottom > 421) problems.push(`freeze uzun neden: .fx alt kenarı ${long.bottom}px`);
  // nowrap + ellipsis'te scrollWidth > clientWidth beklenir; önemli olan
  // satırın KUTUSUNUN pencere içinde kalması ve kırpmanın "…" ile olması.
  if (long.whiteSpace === "nowrap") {
    if (long.rowWidth > long.fxWidth + 0.5) {
      problems.push(`freeze uzun neden: satır ${long.rowWidth}px > .fx ${long.fxWidth}px`);
    }
    if (long.textOverflow !== "ellipsis") {
      problems.push("freeze uzun neden: nowrap ama ellipsis yok");
    }
  } else if (long.rowOverX > 0) {
    problems.push(`freeze uzun neden: satır yatay taşma +${long.rowOverX}px`);
  }
  if (!long.rowInside) problems.push("freeze uzun neden: satır .fx kutusunun dışına taşıyor");
  if (long.rowHeight > 48) problems.push(`freeze uzun neden: satır ${long.rowHeight}px (iki satırı aşıyor)`);
  const longExe = longReason.match(/\((.+)\)/)?.[1] ?? "";
  if (!long.title.includes(longExe)) {
    problems.push("freeze uzun neden: tam metin title'da yok (kırpılan kısım okunamaz)");
  }
  if (await page.locator("#fx-hdr").isHidden()) {
    problems.push("freeze uzun neden: HDR satırı kayboldu");
  }
  await page.screenshot({ path: join(out, "fx-freeze.png") });
  await emit({ hdr: false, freezeReason: null });
  if (!(await page.locator("#fx-hdr").isHidden())) {
    problems.push("freeze temizleme: HDR satırı gizlenmedi");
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
console.log("SONUC: PASS — flyout sözleşmesi (16 fx id, sıfır taşma, gerçek yazma, dürüst freeze nedeni)");
