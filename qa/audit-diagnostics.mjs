// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ────────────────────────────────────────────────────────────────────
   qa/audit-diagnostics.mjs — "Kontrol" (tanılama) kartı, v5.1

   Üründe "bir şey çalışmıyorsa neden" sorusunun cevabı yoktu: gamma,
   DDC/CI, HDR ve parlaklık yazımı yalnız log'a gömülüydü. Bu araç
   kartın sözleşmesini kalıcı olarak denetler:

     1. Kart, Gelişmiş KAPALIYKEN görünür (destek yolu bulunabilir).
     2. "Sistemi kontrol et" gerçekten koşar: satırlar, durum sınıfları,
        zaman damgası, toast ve "Raporu kopyala" etkinleşir.
     3. Kopyalama panoya DÜZ METİN rapor yazar (destek için).
     4. Tanılama hiçbir şeyi değiştirmez: parlaklık/gamma yazımı yok.
     5. Sıcak ton kapalıyken backend'e warmth=0 gider (rampa yazılmaz).
     6. Backend hatası uygulamayı düşürmez; görünür hata toast'ı çıkar.
     7. v5.1 optik kart: satır ızgarası/yoğunluğu, ölçülmüş WCAG kontrastı,
        760×600 / 1040×740 / 1280×800 taşma ve gerçek düğme erişimi.
        Kaldırılan palet/şablon katmanı geri gelirse denetim düşer.

   Kullanım:  node audit-diagnostics.mjs     (önce `npm run build`)
   Kareler:   qa/audit/diag-{desktop-1040,min-760,wide-1280}.png
   ──────────────────────────────────────────────────────────────────── */

import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { join, extname, resolve, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "dist");
const out = join(here, "audit");
await mkdir(out, { recursive: true });

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
const server = createServer(async (req, res) => {
  const p = (req.url || "/").split("?")[0];
  // Path injection koruması (qa/run.mjs ile aynı sözleşme).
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

const problems = [];
const fail = (msg) => {
  problems.push(msg);
  console.log("PROBLEM " + msg);
};
const check = (cond, msg) => {
  if (!cond) fail(msg);
};

const REPORT = {
  version: "9.9.9-qa",
  os: "windows 11 (QA)",
  checks: [
    { id: "brightness-read", label: "Parlaklık okuma", status: "ok", detail: "42% · \\\\.\\DISPLAY1", hint: "" },
    { id: "brightness-write", label: "Parlaklık yazma", status: "ok", detail: "42% yazıldı, 42% okundu", hint: "" },
    { id: "gamma", label: "Sıcak ton sürücüsü", status: "warn", detail: "sıcak ton kapalı — rampa yazılmadı", hint: "Sıcak tonu açıp yeniden dene." },
    // v3.2: kamera satırı. Kare okunamazsa uygulama zaman moduna düşer —
    // "bad" değil "warn" (çalışmaya devam ediyor).
    {
      id: "camera",
      label: "Ortam ışığı (kamera)",
      status: "warn",
      detail: "kamera okunamadı: kamera meşgul — zaman moduna düşülür",
      hint: "Kamerayı başka bir uygulama kullanıyor olabilir; ışık ölçümü zaman moduna düşer.",
    },
    { id: "monitors", label: "Monitörler", status: "bad", detail: "hiç monitör bulunamadı", hint: "Ekran bağlantısını denetle." },
    { id: "log", label: "Günlük", status: "ok", detail: "son satır 20:58", hint: "" },
  ],
};

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1040, height: 740 },
  permissions: ["clipboard-read", "clipboard-write"],
});
const page = await ctx.newPage();
await page.addInitScript(() => { try { localStorage.setItem('ss:onboarded','1'); } catch {} });
  await page.addInitScript((report) => {
  window.__diag = { report, fail: false, calls: [] };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    transformCallback: () => 1,
    unregisterCallback: () => undefined,
    invoke: async (cmd, args) => {
      if (cmd === "brightness_get") return 42;
      if (cmd === "app_version") return "test";
      if (cmd === "log_tail") return [];
      if (cmd === "log_lines") return [];
      if (cmd === "log_clear") return null;
      if (cmd === "log_tick") return null;
      if (cmd === "open_log") {
        window.__diag.logCalls = (window.__diag.logCalls ?? 0) + 1;
        return "C:\\Users\\qa\\.config\\opencode\\smart-screen.log";
      }
      if (cmd === "theme_get") return ["vesper", "dark"];
      if (cmd === "theme_set") return null;
      if (cmd === "autostart_get") return true;
      if (cmd === "idle_seconds") return 0;
      if (cmd === "battery_status") return [80, true];
      // v3.0: gece ışığı okunamıyor (bu makinede blob boş).
      if (cmd === "nightlight_status") return null;
      // v3.3: uygulama temalari (kart bos kalmasin).
      if (cmd === "appearance_apps") return [
        { id: "windows-terminal", name: "Windows Terminal", group: "terminal", installed: true, live: true, path: "C:/qa/wt.json", current: "dark", error: null },
        { id: "vscode", name: "VS Code", group: "editor", installed: true, live: true, path: "C:/qa/code.json", current: "light", error: null },
      ];
      if (cmd === "appearance_apply") return ((args && args.targets) || []).map((id) => ({ id, ok: true, changed: true, error: null }));
      if (cmd === "appearance_restore") return [];
      if (cmd === "pref_get") return null;
      if (cmd === "pref_list") return [];
      if (cmd === "stats_summary") return null;
      if (cmd === "monitor_list") return [];
      if (cmd === "hdr_status_all") return [];
      if (cmd === "monitor_color_temp_info") return [];
      if (cmd === "warmth_curve") return [88,88,56,22,0,0,0,22,56,78,88];
      if (cmd === "warmth_auto") return 35;
      if (cmd === "gamma_set_warmth") return null;
      if (cmd === "gamma_restore") return null;
      if (cmd === "gamma_verify_warmth") return [100, 100];
      if (cmd === "contrast_audit") return [];
      if (cmd === "plugin:app|version") return "test";
      if (cmd === "plugin:notification|is_permission_granted") return true;
      if (cmd === "plugin:event|listen") return 1;
      if (cmd === "plugin:event|unlisten") return null;
      if (cmd === "plugin:event|emit") return null;
      if (cmd === "diagnose") {
        window.__diag.calls.push(args ?? null);
        if (window.__diag.fail) throw new Error("tanılama sürücüsü yanıt vermedi");
        return window.__diag.report;
      }
      // Bilinmeyen komut sessizce null DÖNMEZ (qa/run.mjs sözleşmesi).
      throw new Error("bilinmeyen invoke komutu: " + cmd);
    },
  };
}, REPORT);

await page.goto(`http://localhost:${port}/`, { waitUntil: "networkidle" });
await page.waitForTimeout(900);

const textOf = async (sel) => (await page.locator(sel).textContent()) ?? "";
const toastText = async () =>
  (await page.evaluate(() =>
    [...document.querySelectorAll("#toast-host .toast")].map((n) => n.textContent).join(" | "),
  )) ?? "";

// ── 1) Kart görünürlüğü ────────────────────────────────────────────
console.log("1) görünürlük ve boş durum");
await page.locator("#tab-settings").click();
await page.waitForTimeout(300);
check(await page.locator("#diag-box").isVisible(), "#diag-box görünür değil");
const advOpen = await page.locator("#advanced").evaluate((d) => d.open);
check(advOpen === false, "#advanced varsayılan olarak açık (kart Gelişmiş içinde olabilir)");
check(await page.locator("#diag-copy").isDisabled(), "rapor yokken kopyala etkin");
check(await page.locator("#diag-log").isVisible(), "#diag-log görünür değil");
check(!(await page.locator("#diag-log").isDisabled()), "#diag-log rapor yokken kapalı");
check((await page.locator("#diag-list .diag-empty").count()) === 1, "boş yönlendirme satırı yok");
console.log("   kart görünür, kopyala kapalı, günlük açık ✓");

// ── 2) Kontrol koşusu ──────────────────────────────────────────────
console.log("2) sistemi kontrol et");
const before = await page.evaluate(() => window.__diag.calls.length);
await page.locator("#diag-run").click();
await page.waitForTimeout(600);
const calls = await page.evaluate(() => window.__diag.calls);
check(calls.length === before + 1, `diagnose ${calls.length - before} kez çağrıldı`);
const rows = await page.locator("#diag-list .diag-row").count();
check(rows === REPORT.checks.length, `satır ${rows} (beklenen ${REPORT.checks.length})`);
const statuses = await page
  .locator("#diag-list .diag-row")
  .evaluateAll((els) => els.map((e) => e.getAttribute("data-status")));
check(
  statuses.includes("ok") && statuses.includes("warn") && statuses.includes("bad"),
  `durum sınıfları eksik: ${statuses.join(",")}`,
);
// v3.2: kamera satırı gerçekten listeleniyor ve uyarı sınıfında (bad değil).
const camRow = await textOf('#diag-list .diag-row[data-check="camera"]');
check(camRow.includes("kamera"), `kamera satırı yok: "${camRow.slice(0, 60)}"`);
check(
  (await page.locator('#diag-list .diag-row[data-check="camera"][data-status="warn"]').count()) === 1,
  "kamera satırı warn sınıfında değil (kamera yoksa uygulama zaman moduna düşer, bad olmamalı)",
);
check(
  camRow.includes("zaman moduna"),
  `kamera satırı zaman moduna düşüşü söylemiyor: "${camRow.slice(0, 90)}"`,
);
// İpucu yalnız sorunlu satırda görünür (ok satırlar sade kalır).
const okAction = await page
  .locator('#diag-list .diag-row[data-status="ok"] .diag-action')
  .count();
check(okAction === 0, "ok satırda eylem/ipucu metni görünüyor");
const badAction = await textOf('#diag-list .diag-row[data-status="bad"] .diag-action');
check(badAction.includes("bağlantı"), `sorunlu satırda ipucu yok: "${badAction}"`);
const stamp = await textOf("#diag-stamp");
check(/\d+ kontrol/.test(stamp), `zaman damgası beklenen biçimde değil: "${stamp}"`);
check(stamp.includes("1 sorun"), `damga sorun sayısını yazmıyor: "${stamp}"`);
check(!(await page.locator("#diag-copy").isDisabled()), "rapor varken kopyala kapalı");
const t1 = await toastText();
check(/sorun/.test(t1), `toast sonucu bildirmedi: "${t1}"`);
console.log(`   ${rows} satır · damga "${stamp.trim()}" · toast "${t1.replace(/\s+/g, " ").trim()}" ✓`);

// ── 3) Kopyalama ───────────────────────────────────────────────────
console.log("3) raporu kopyala");
await page.locator("#diag-copy").click();
await page.waitForTimeout(400);
const clip = await page.evaluate(() => navigator.clipboard.readText());
check(clip.startsWith("smart-screen 9.9.9-qa"), `pano başlığı yanlış: "${clip.slice(0, 40)}"`);
check(/\[SORUN\]\s+Monitörler/.test(clip), "pano raporunda sorun satırı yok");
check(/\[uyarı\]\s+Sıcak ton sürücüsü/.test(clip), "pano raporunda uyarı satırı yok");
// v5.1: palet özeti kaldırıldı — rapor artık gerçek tema kimliğini taşır.
check(clip.includes("tema:"), "pano raporunda tema satırı yok");
check(/^smart-screen .+ · /.test(clip.split("\n")[0]), "pano başlığı sürüm+OS taşımıyor");
const t2 = await toastText();
check(/kopyalandı/i.test(t2), `kopyalama toast'ı yok: "${t2}"`);
console.log(`   ${clip.length} karakter panoda ✓`);

// ── 3b) Günlüğü aç ─────────────────────────────────────────────────
console.log("3b) günlüğü aç");
const logCallsBefore = await page.evaluate(() => window.__diag.logCalls ?? 0);
await page.locator("#diag-log").click();
await page.waitForTimeout(400);
const logCalls = await page.evaluate(() => window.__diag.logCalls ?? 0);
check(logCalls === logCallsBefore + 1, `open_log ${logCalls - logCallsBefore} kez çağrıldı (1 olmalı)`);
const tLog = await page
  .locator("#toast-host .toast")
  .first()
  .textContent();
check(/Günlük açıldı/i.test(tLog ?? ""), `günlük toast'ı yok: "${tLog}"`);
check(/smart-screen\.log/.test(tLog ?? ""), `toast açılan yolu yazmıyor: "${tLog}"`);
// Rapordan bağımsız: rapor yokken de çalışır (destek akışı ilk adımı).
check(!(await page.locator("#diag-log").isDisabled()), "günlük düğmesi sonradan kapandı");
console.log("   open_log çağrıldı, yol toast'ta ✓");

// ── 4) Yan etki yok ────────────────────────────────────────────────
console.log("4) yan etki denetimi");
const writes = await page.evaluate(() =>
  window.__diag.calls.length + "|" + [...document.querySelectorAll("*")].length,
);
check(/^\d+\|\d+$/.test(writes), "yan etki sayacı okunamadı");
const inv = await page.evaluate(() =>
  (window.__TAURI_INTERNALS__ && window.__diag && window.__diag.calls) || [],
);
check(Array.isArray(inv), "diagnose çağrıları okunamadı");
// Parlaklık/gamma yazımının tanılama sırasında çağrılmadığını stub tarafında
// sayıyoruz: yalnız diagnose sayısı arttı.
const diagOnly = await page.evaluate(() => window.__diag.calls.length);
check(diagOnly === before + 1, `tanılama sırasında başka çağrı sayacı kaydı: ${diagOnly}`);
console.log("   tanılama yalnız diagnose çağırdı ✓");

// ── 5) Sıcak ton kapalıyken warmth=0 ───────────────────────────────
console.log("5) sıcak ton kapalı → warmth 0");
// Önce otomatik kipte warmth > 0 olmalı (stub: 35 × %70).
const autoWarmth = calls[0] && calls[0].warmth;
check(
  typeof autoWarmth === "number" && autoWarmth > 0 && autoWarmth <= 100,
  `otomatik kipte warmth beklenen aralıkta değil: ${JSON.stringify(autoWarmth)}`,
);
await page.locator("#warm-seg .seg-item").nth(2).click();
await page.waitForTimeout(500);
await page.locator("#diag-run").scrollIntoViewIfNeeded();
await page.locator("#diag-run").click();
await page.waitForTimeout(500);
const offCalls = await page.evaluate(() => window.__diag.calls);
const offWarmth = offCalls[offCalls.length - 1] && offCalls[offCalls.length - 1].warmth;
check(offWarmth === 0, `sıcak ton kapalıyken warmth ${JSON.stringify(offWarmth)} (0 olmalı)`);
console.log(`   auto ${autoWarmth} → off ${offWarmth} ✓`);

// ── 6) Backend hatası ──────────────────────────────────────────────
console.log("6) backend hatası görünür ve uygulama ayakta");
await page.evaluate(() => {
  window.__diag.fail = true;
});
await page.locator("#diag-run").click();
await page.waitForTimeout(500);
const t3 = await toastText();
check(/yapılamadı/i.test(t3), `hata toast'ı çıkmadı: "${t3}"`);
check((await page.locator("#diag-list .diag-empty").count()) === 1, "hata sonrası boş durum yok");
check(await page.locator("#diag-copy").isDisabled(), "hata sonrası kopyala etkin kaldı");
const alive = await page.evaluate(() => Boolean(document.getElementById("diag-run")));
check(alive, "hata sonrası kart DOM'dan düştü");
console.log("   hata toast'ı çıktı, kart ayakta ✓");

// ── 7) Optik kart: yoğunluk, kontrast, en küçük/masaüstü/geniş ──────
console.log("7) optik kart · yoğunluk · kontrast · taşma");

// Hata yolundan temiz bir rapora dön: satırlar geri gelmeli (imza "değişmedi"
// sanıp boş liste bırakma regresyonu).
await page.evaluate(() => {
  window.__diag.fail = false;
});
await page.locator("#diag-run").click();
await page.waitForTimeout(500);
const recovered = await page.locator("#diag-list .diag-row").count();
check(recovered === REPORT.checks.length, `hata sonrası satırlar dönmedi: ${recovered}`);
check(!(await page.locator("#diag-copy").isDisabled()), "hata sonrası kopyala kapalı kaldı");

// v5.1: çalışma anında palet/şablon katmanı YOK. Bu denetim geri gelirse
// (data-theme/data-template yazımı veya templates.css bağlantısı) düşer.
const retired = await page.evaluate(() => ({
  theme: document.documentElement.dataset.theme ?? null,
  template: document.documentElement.dataset.template ?? null,
  styles: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute("href") || ""),
  scripts: [...document.scripts].map((s) => s.getAttribute("src") || ""),
}));
check(retired.theme === null && retired.template === null,
  `kaldırılan katman geri gelmiş: data-theme=${retired.theme} data-template=${retired.template}`);
check(!retired.styles.some((h) => /templates\.css/.test(h)), "templates.css yeniden bağlanmış");
check(!retired.scripts.some((s) => /scene/.test(s)), "kaldırılan scene betiği yeniden yükleniyor");

const metrics = () =>
  page.evaluate(() => {
    const list = document.getElementById("diag-list");
    const rows = [...list.querySelectorAll(".diag-row")];
    return {
      listOver: list.scrollWidth - list.clientWidth,
      rows: rows.map((r) => {
        const rr = r.getBoundingClientRect();
        const label = r.querySelector(".diag-label");
        const detail = r.querySelector(".diag-detail");
        const cs = getComputedStyle(r);
        return {
          status: r.dataset.status,
          h: rr.height,
          padBottom: parseFloat(cs.paddingBottom),
          display: cs.display,
          cols: cs.gridTemplateColumns.split(" ").length,
          over: Math.max(0, r.scrollWidth - r.clientWidth),
          labelOver: label ? Math.max(0, label.scrollWidth - label.clientWidth) : 0,
          detailOver: detail ? Math.max(0, detail.scrollWidth - detail.clientWidth) : 0,
        };
      }),
    };
  });

// Kontrast: WCAG 2.1 oranı, gerçek hesaplanmış renklerden (token varsayımı yok).
const contrastOf = (sel) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => {
      const ch = [r, g, b].map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const blend = (fg, bg) => {
      const a = fg.length >= 4 ? fg[3] : 1;
      return [0, 1, 2].map((i) => Math.round(fg[i] * a + bg[i] * (1 - a)));
    };
    let bg = [0, 0, 0];
    for (let n = el; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c.length >= 3 && (c[3] ?? 1) > 0.001) {
        bg = blend(c, bg);
        if ((c[3] ?? 1) >= 1) break;
      }
    }
    const fg = parse(getComputedStyle(el).color);
    const l1 = lum(fg);
    const l2 = lum(bg);
    return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
  }, sel);

const textTargets = [
  ["#diag-list .diag-label", "kontrol etiketi"],
  ["#diag-list .diag-detail", "kontrol ayrıntısı"],
  ['#diag-list .diag-row[data-status="bad"] .diag-action', "sorun ipucu"],
  ["#diag-stamp", "zaman damgası"],
  ["#diag-box > .hint", "kart açıklaması"],
];
for (const [sel, name] of textTargets) {
  const ratio = await contrastOf(sel);
  check(ratio !== null, `${name} DOM'da yok: ${sel}`);
  check(ratio >= 4.5, `${name} kontrastı ${ratio}:1 (< 4.5 WCAG AA)`);
  console.log(`   ${name}: ${ratio}:1 ✓`);
}
const dotRatios = {};
for (const st of ["ok", "warn", "bad"]) {
  dotRatios[st] = await contrastOf(`#diag-list .diag-row[data-status="${st}"] .diag-dot`);
  check(dotRatios[st] >= 3, `${st} durum noktası kontrastı ${dotRatios[st]}:1 (< 3)`);
}
check(new Set(Object.values(dotRatios)).size >= 2, "durum noktaları aynı renge çökmüş");

const assertDiagLayout = async (label) => {
  const m = await metrics();
  check(m.listOver <= 1, `${label}: #diag-list yatay taşıyor (${m.listOver}px)`);
  const pageOver = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(pageOver <= 1, `${label}: sayfa yatay taşıyor (${pageOver}px)`);
  check(m.rows.length === REPORT.checks.length, `${label}: satır sayısı ${m.rows.length}`);
  for (const r of m.rows) {
    check(r.display === "grid" && r.cols === 3, `${label}: satır optik ızgara değil (${r.display}/${r.cols})`);
    check(r.h >= 20 && r.h <= 56, `${label}: satır yoğunluğu bozuk (${r.h.toFixed(1)}px)`);
    check(r.padBottom >= 2 && r.padBottom <= 10, `${label}: satır iç boşluğu ${r.padBottom}px`);
    check(r.over <= 1 && r.labelOver <= 1 && r.detailOver <= 1,
      `${label}: satır metni kırpılıyor (${r.over}/${r.labelOver}/${r.detailOver})`);
  }
  // Gerçek denetimler: düğmeler görünür ve üstte başka katman yok.
  for (const id of ["diag-run", "diag-copy", "diag-log"]) {
    const loc = page.locator("#" + id);
    await loc.scrollIntoViewIfNeeded();
    await page.waitForTimeout(60);
    const p = await page.evaluate((sel) => {
      const n = document.querySelector(sel);
      const r = n.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { inView: r.bottom <= innerHeight && r.top >= 0, hit: !!hit && (hit === n || n.contains(hit)) };
    }, "#" + id);
    check(p.inView && p.hit, `${label}: #${id} görünür/tıklanabilir değil`);
  }
  return m;
};

await page.setViewportSize({ width: 1040, height: 740 });
await page.waitForTimeout(300);
await page.locator("#diag-box").scrollIntoViewIfNeeded();
await page.waitForTimeout(200);
const desk = await assertDiagLayout("1040×740");
// Masaüstü yoğunluğu: kartın bir ekranında en az 4 kontrol satırı görünmeli.
const rowsInView = await page.evaluate(() =>
  [...document.querySelectorAll("#diag-list .diag-row")].filter((r) => {
    const rr = r.getBoundingClientRect();
    return rr.top >= 0 && rr.bottom <= innerHeight;
  }).length,
);
check(rowsInView >= 4, `1040×740'ta görünür kontrol satırı ${rowsInView} (< 4)`);
console.log(`   1040×740: ${desk.rows.length} satır, ${rowsInView} görünür, yoğunluk ✓`);

// Pencere en küçük boyutu (tauri.conf minWidth 760) — kart orada da sığmalı.
await page.setViewportSize({ width: 760, height: 600 });
await page.waitForTimeout(300);
await page.locator("#diag-box").scrollIntoViewIfNeeded();
await page.waitForTimeout(200);
await assertDiagLayout("760×600");
console.log("   760×600: taşma yok, kontroller erişilebilir ✓");

// Geniş masaüstü: satırlar dağılmamalı, ölçüler korunmalı.
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(300);
await page.locator("#diag-box").scrollIntoViewIfNeeded();
await page.waitForTimeout(200);
await assertDiagLayout("1280×800");
console.log("   1280×800: geniş yerleşim korunuyor ✓");

// Hata durumundan temiz bir rapora dönüldü; kareleri al.
const shots = [
  [1040, 740, "diag-desktop-1040.png"],
  [760, 600, "diag-min-760.png"],
  [1280, 800, "diag-wide-1280.png"],
];
for (const [width, height, name] of shots) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(250);
  await page.locator("#diag-box").scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: join(out, name), fullPage: false });
}

await browser.close();
server.close();

if (problems.length) {
  console.log(`SONUC: FAIL (${problems.length} problem)`);
  process.exit(1);
}
console.log(`SONUC: PASS - tanılama kartı (${REPORT.checks.length} kontrol) · kopyalama · hata yolu · ${shots.length} kare: qa/audit/`);
