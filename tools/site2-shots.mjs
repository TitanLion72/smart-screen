// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
// Önce npm.cmd run build; ardından npm.cmd run site:shots.
// Gerçek dist/ arayüzü; yalnız Tauri yanıtları ve kullanıcı tercihleri örnektir.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const out = join(root, "site/v2/assets/shots");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
assert(existsSync(join(dist, "index.html")), "dist/ yok — önce npm.cmd run build");
const { chromium } = createRequire(join(root, "qa/package.json"))("playwright");

// qa/run.mjs ile aynı Tauri sözleşmesi; site için sabit bir akşam ölçümü.
function fixture(version) {
  const monitors = [
    { id: "\\\\.\\DISPLAY1", name: "Dizüstü ekranı", is_internal: true, api: "wmi" },
    { id: "\\\\.\\DISPLAY2", name: "Dell U2415", is_internal: false, api: "ddc" },
    { id: "\\\\.\\DISPLAY3", name: "ASUS VA24E", is_internal: false, api: "ddc" },
  ];
  const ddcError = "DDC/CI yanıt vermiyor. Monitör menüsünde DDC/CI ayarını kontrol et.";
  const logs = [
    "2026-12-10T15:18:00+03:00 | level=bright | desired=73 | applied=70 | theme=ss-paper|light | note=izle",
    "2026-12-10T16:26:00+03:00 | level=normal | desired=65 | applied=65 | theme=ss-paper|light | note=izle",
    "2026-12-10T17:42:00+03:00 | level=dim | desired=60 | applied=60 | theme=ss-paper|light | note=donduruldu tam ekran",
    "2026-12-10T18:08:00+03:00 | level=dim | desired=55 | applied=52 | theme=ss-dusk|dark | note=profil Çalışma",
    "2026-12-10T18:58:00+03:00 | level=dim | desired=54 | applied=48 | theme=ss-dusk|dark | note=izle",
  ];
  const profiles = [
    { id: "work", name: "Çalışma", mode: "auto", source: "auto", theme: "ss-dusk", themeMode: "dark", offset: 0, apps: [], autoLock: false },
    { id: "read", name: "Okuma", mode: "light", source: "day", theme: "ss-paper", themeMode: "light", offset: 6, apps: [], autoLock: false },
    { id: "night", name: "Gece", mode: "time", source: "night", theme: "ss-night", themeMode: "dark", offset: -10, apps: [], autoLock: false },
  ];
  for (const [key, value] of Object.entries({
    onboarded: "1",
    warmMode: "auto",
    warmPercent: "70",
    profiles: JSON.stringify(profiles),
    activeProfile: "work",
  })) localStorage.setItem(`ss:${key}`, value);

  const audit = [
    { name: "ss-paper", mode: "light", text_on_bg: 11.4, muted_on_bg: 6.2, syntax_min: 5.1, verdict: "AAA" },
    { name: "ss-dusk", mode: "dark", text_on_bg: 8.9, muted_on_bg: 5.4, syntax_min: 4.6, verdict: "AA" },
    { name: "soluk-tema", mode: "dark", text_on_bg: 2.3, muted_on_bg: 1.2, syntax_min: 1.1, verdict: "FAIL" },
  ];
  const buckets = [51, 48, 56, 65, 70, 66, 72, 65, 58, 52, 44, 39].map((appliedAvg, hoursAgo) => ({
    hoursAgo,
    appliedAvg,
    desiredAvg: appliedAvg + 3,
    samples: 2,
  }));
  const callbacks = new Map();
  const listeners = new Map();
  let callbackId = 0;
  let listenerId = 0;
  let brightness = 48;
  let warmth = 0;
  let theme = ["ss-dusk", "dark"];

  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    transformCallback(cb) {
      callbacks.set(++callbackId, cb);
      return callbackId;
    },
    unregisterCallback(id) {
      callbacks.delete(id);
    },
    async invoke(cmd, args) {
      switch (cmd) {
        case "plugin:event|listen":
          listeners.set(++listenerId, args);
          return listenerId;
        case "plugin:event|unlisten":
          listeners.delete(args.eventId);
          return null;
        case "plugin:event|emit":
          for (const [id, listener] of listeners) {
            if (listener.event === args.event) {
              callbacks.get(listener.handler)?.({ id, event: args.event, payload: args.payload });
            }
          }
          return null;
        case "plugin:app|version": return version;
        case "plugin:notification|is_permission_granted": return true;
        case "plugin:notification|notify":
        case "plugin:updater|check":
        case "nightlight_status":
        case "pref_get":
        case "pref_get_bright":
        case "pref_learn":
        case "animations_set": return null;
        case "pref_list":
        case "appearance_apps": return [];
        case "autostart_get": return true;
        case "license_status": return { pro: false, email: null, issued: null };
        case "is_fullscreen":
        case "hdr_status": return false;
        case "foreground_exe": return "windowsterminal.exe";
        case "idle_seconds": return 0;
        case "battery_status": return [85, true];
        case "theme_get": return theme;
        case "theme_set":
          theme = [args.name, args.mode ?? theme[1]];
          return null;
        case "light_sample": return [62, 1, "dim", "neutral"];
        case "decide_level": return "dim";
        case "decide_target": return ["ss-dusk", "dark", 54];
        case "brightness_floor": return 25;
        case "brightness_get": return brightness;
        case "brightness_set":
          brightness = args.value;
          return brightness;
        case "decide_brightness": {
          const gap = args.desired - args.current;
          const step = Math.min(Math.abs(gap), Math.max(3, Math.min(8, Math.floor(Math.abs(gap) / 3))));
          return Math.abs(gap) < 2 ? args.current : args.current + Math.sign(gap) * step;
        }
        case "monitor_list": return monitors;
        case "hdr_status_all": return monitors.map(({ id }) => ({ device: id, hdr: false }));
        case "monitor_color_temp_info":
          return monitors.map(({ id }) => ({ device: id, supported: id === monitors[1].id, increment: 100 }));
        case "brightness_get_monitor":
          if (args.id === monitors[2].id) throw ddcError;
          return args.id === monitors[0].id ? brightness : 64;
        case "warmth_auto": return 55;
        case "warmth_curve": {
          const anchors = [88, 88, 56, 22, 0, 0, 22, 56, 78, 88, 88];
          const minutes = [0, 300, 360, 420, 480, 900, 1020, 1140, 1260, 1380, 1440];
          return Array.from({ length: 97 }, (_, i) => {
            const minute = i * 15;
            const end = minutes.findIndex((m, j) => j > 0 && minute <= m);
            const t = (minute - minutes[end - 1]) / (minutes[end] - minutes[end - 1]);
            return Math.round(anchors[end - 1] + (anchors[end] - anchors[end - 1]) * t * t * (3 - 2 * t));
          });
        }
        case "gamma_set_warmth":
          warmth = args.percent;
          return null;
        case "gamma_verify_warmth": {
          const blue = (percent) => Math.round(100 - percent * 0.24);
          return [blue(args.percent), blue(warmth)];
        }
        case "stats_summary":
          return { ticksToday: 24, themeChangesToday: 2, avgAppliedToday: 59, frozenTicksToday: 1, buckets };
        case "log_tick":
          logs.push(args.line);
          return null;
        case "log_lines": return logs.slice(-args.max);
        case "contrast_audit": return audit;
        case "diagnose":
          return {
            version,
            os: "Windows 11",
            checks: [
              { id: "bright_read", label: "Parlaklık okuma", status: "ok", detail: `şu an %${brightness}`, hint: "" },
              { id: "bright_write", label: "Parlaklık yazma", status: "ok", detail: "sürücü yazımı kabul ediyor", hint: "" },
              { id: "gamma", label: "Sıcak ton (sürücü)", status: "ok", detail: "gamma rampası doğrulandı", hint: "" },
              { id: "camera", label: "Ortam ışığı (kamera)", status: "ok", detail: "kamera tek kare okuyabiliyor", hint: "" },
              { id: "hdr", label: "HDR", status: "ok", detail: "tüm ekranlarda kapalı", hint: "" },
              { id: "monitors", label: "Monitörler", status: "warn", detail: "3 ekran bağlı, bir harici ekran yanıt vermiyor", hint: "Monitör menüsünde DDC/CI ayarını kontrol et." },
              { id: "theme", label: "OpenCode teması", status: "ok", detail: theme[0], hint: "" },
            ],
          };
        default:
          console.error(`Ekran görüntüsü fixture'ında eksik Tauri komutu: ${cmd}`);
          throw new Error(`Bilinmeyen Tauri komutu: ${cmd}`);
      }
    },
  };
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const file = resolve(dist, "." + (path === "/" ? "/index.html" : path));
  if (!file.startsWith(dist + sep)) return res.writeHead(403).end();
  try {
    const body = readFileSync(file);
    res.writeHead(200, { "content-type": mime[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});

async function openAdvanced(page) {
  await page.locator("#advanced:not([open]) > summary").click();
}

const shots = [
  { file: "overview.webp", viewport: [1280, 1120] },
  {
    file: "hero.webp",
    viewport: [1440, 850],
    targets: ".durum-kadran .dial, .hero-strip > :not(#hero-activity), #hero-activity.on",
    fourByThree: true,
    ready: '#hero-status[data-bright-known="true"]',
  },
  { file: "monitors.webp", targets: "#monitor-box" },
  { file: "warmth.webp", tab: "settings", targets: "#warm-box", ready: '#wc-path[d]:not([d=""])' },
  {
    file: "contrast.webp",
    tab: "settings",
    targets: '#advanced .box-title:text-is("Kontrast denetimi"), #audit-list, #audit-list + .toolbar',
    prepare: openAdvanced,
    ready: "#audit-list .audit-row:last-child .badge",
  },
  { file: "profiles.webp", tab: "profiles", targets: "#pf-list-view > .toolbar, #profile-cards", ready: "#profile-cards .profile-card:nth-child(3)" },
  {
    file: "themes.webp",
    tab: "settings",
    targets: '#advanced .box-title:text-is("Tema ve güvenlik"), #theme-picker, #theme-picker + .hint',
    prepare: openAdvanced,
    ready: "#theme-picker .chip.active .swatch-strip",
  },
  { file: "history.webp", viewport: [1040, 900], tab: "history", targets: "#page-history > .sum-strip, #page-history > .asym", ready: "#hist-panel > div:nth-child(4)" },
  {
    file: "diagnostics.webp",
    tab: "settings",
    targets: "#diag-box",
    prepare: (page) => page.locator("#diag-run").click(),
    ready: '#diag-list .diag-row[data-status="warn"]',
  },
];

async function crop(page, shot) {
  const targets = page.locator(shot.targets);
  await targets.first().waitFor({ state: "visible" });
  const anchor = targets.first();
  if (!shot.fourByThree) {
    await anchor.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  }
  const bounds = await targets.evaluateAll((elements) => elements.map((el) => {
    const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  }).filter(({ width, height }) => width > 0 && height > 0));
  const frame = shot.fourByThree
    ? await page.locator(".durum-kadran").boundingBox()
    : await page.locator(".page:not([hidden])").boundingBox();
  const view = page.viewportSize();
  assert(bounds.length && frame, "Kırpma hedefi görünmüyor");
  const left = Math.floor(Math.min(...bounds.map((b) => b.left)));
  const top = Math.floor(Math.min(...bounds.map((b) => b.top)));
  const right = Math.ceil(Math.max(...bounds.map((b) => b.right)));
  const bottom = Math.ceil(Math.max(...bounds.map((b) => b.bottom)));
  const minX = Math.max(0, Math.floor(frame.x));
  const minY = Math.max(0, Math.floor(frame.y));
  const maxX = Math.min(view.width, Math.ceil(frame.x + frame.width));
  const maxY = Math.min(view.height, Math.ceil(frame.y + frame.height));
  assert(left >= minX && top >= minY && right <= maxX && bottom <= maxY, "Kırpma hedefi görünür alanın dışında");

  if (shot.fourByThree) {
    const unit = Math.ceil(Math.max((right - left + 24) / 4, (bottom - top + 16) / 3));
    const width = 4 * unit;
    const height = 3 * unit;
    // Dikey dolgu kadranın altındaki boşluğa da yayılabilir; yan kartı alma.
    const pageBottom = Math.min(view.height, Math.floor(await page.locator("#page-panel").evaluate((el) => el.getBoundingClientRect().bottom)));
    const x = Math.max(minX, Math.min(Math.round((left + right - width) / 2), maxX - width));
    const y = Math.max(minY, Math.min(Math.round((top + bottom - height) / 2), pageBottom - height));
    assert(x <= left && x + width >= right && x + width <= maxX && y <= top && y + height >= bottom && y + height <= pageBottom,
      "Kadran ve durum şeridi 4:3 kareye sığmıyor");
    return { x, y, width, height };
  }

  const x = Math.max(minX, left - 8);
  const y = Math.max(minY, top - 6);
  return { x, y, width: Math.min(maxX, right + 8) - x, height: Math.min(maxY, bottom + 6) - y };
}

async function capture(browser, base, shot) {
  const [width, height] = shot.viewport ?? [820, 1000];
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
    colorScheme: "dark",
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    await page.clock.setFixedTime(new Date("2026-12-10T19:10:00+03:00"));
    await page.addInitScript(fixture, version);
    await page.goto(base);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.waitForFunction(() => /^\d{2}:\d{2}$/.test(document.querySelector("#last-measure")?.textContent ?? ""));
    await page.locator("#monitor-list .monitor-row.has-err .mon-err").waitFor({ state: "visible" });
    assert.equal(await page.locator("#app-ver").textContent(), version);
    assert(await page.locator("#onboard").isHidden(), "Tanıtım ekranı açık");
    if (shot.tab) await page.locator(`#tab-${shot.tab}`).click();
    if (shot.prepare) await shot.prepare(page);
    if (shot.ready) await page.locator(shot.ready).waitFor({ state: "visible" });

    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur());
    const toast = page.locator("#toast-host .toast");
    for (let i = 0; i < 4 && await toast.count(); i++) await page.keyboard.press("Escape");
    await toast.first().waitFor({ state: "hidden" });

    let clip;
    if (shot.targets) {
      clip = await crop(page, shot);
    } else {
      // Durum kendi içinde kayıyor; gerçek pencereyi içeriğin tamamı sığana
      // kadar uzat. Böylece monitörler, olay akışı, başlık ve altlık görünür.
      const panel = page.locator("#page-panel");
      const overflow = () => panel.evaluate((el) => el.scrollHeight - el.clientHeight);
      for (let i = 0; i < 4; i++) {
        const extra = await overflow();
        if (extra <= 0) break;
        await page.setViewportSize({ width, height: page.viewportSize().height + extra + 8 });
      }
      assert(await overflow() <= 0, "Durum sayfasının tamamı görünmüyor");
    }

    const options = { type: "webp", quality: 82, animations: "disabled", caret: "hide", clip };
    let bytes = await page.screenshot(options);
    const budget = 120 * 1024;
    if (bytes.length > budget) bytes = await page.screenshot({ ...options, quality: 70 });
    assert(bytes.length <= budget, `${Math.round(bytes.length / 1024)} KB > 120 KB`);
    assert(!errors.length, errors.join(" | "));

    const { w, h } = await page.evaluate(async (encoded) => {
      const img = new Image();
      img.src = `data:image/webp;base64,${encoded}`;
      await img.decode();
      return { w: img.naturalWidth, h: img.naturalHeight };
    }, bytes.toString("base64"));
    if (shot.fourByThree) assert.equal(w * 3, h * 4, "Kadran karesi 4:3 değil");
    return { file: shot.file, w, h, bytes };
  } finally {
    await context.close();
  }
}

await new Promise((done) => server.listen(0, "127.0.0.1", done));
let browser;
try {
  browser = await chromium.launch();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const images = [];
  for (const shot of shots) {
    try {
      images.push(await capture(browser, base, shot));
    } catch (err) {
      throw new Error(`${shot.file}: ${err.message}`, { cause: err });
    }
  }
  // Başarısız bir kare, önceki takımın yalnız bir kısmını değiştirmesin.
  mkdirSync(out, { recursive: true });
  const manifest = images.map(({ bytes, ...entry }) => {
    writeFileSync(join(out, entry.file), bytes);
    console.log(`yazıldı: ${entry.file} (${entry.w}×${entry.h}, ${Math.round(bytes.length / 1024)} KB)`);
    return entry;
  });
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
  console.log(`\nSONUÇ: PASS (${manifest.length} kare)`);
} finally {
  try {
    await browser?.close();
  } finally {
    server.close();
  }
}
