// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/**
 * orchestr gerçek invoke yolları — Task 6 fix round 1.
 *
 * Vite SSR ile `orchestr.ts` gerçek modülü yüklenir; Tauri `invoke` ve `toast`
 * Temp altındaki sahte modüllerle değiştirilir. Amaç yalnız saf karar değil,
 * IPC çağrılarının gerçek sırası ve hata sonrası durum:
 *   - tema yazımları gerçekten FIFO mu (tutulan invoke ile),
 *   - bir reddetme sonraki yazımı bozuyor mu,
 *   - başarısız restore anahtarı koruyup yeniden denenebiliyor mu,
 *   - başarısız temizleme önceki geçerli anahtarı düşürüyor mu.
 */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { createServer } from "vite";
import type { Plugin } from "vite";

interface Pending {
  args: unknown;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

interface MockState {
  theme: Pending[];
  themeGet: Pending[];
  clear: Pending[];
  restore: Pending[];
  brightGetPending: Pending[];
  calls: string[];
  /** true: brightness_get yanıtı test tarafından çözülene kadar asılı kalır. */
  holdBrightGet: boolean;
  /** Tanımlıysa brightness_get bu değeri döndürür (null dahil). */
  brightGetValue?: unknown;
  /** Tanımlıysa brightness_set bu değeri döndürür (0 gerçek okuma). */
  brightSetValue?: unknown;
  /** Son brightness_set çağrısının argümanı (yazılan değeri doğrulamak için). */
  lastBrightSet?: unknown;
  /** true: theme_get hemen çözülür (tick gibi uzun turlar asılı kalmasın). */
  autoThemeGet: boolean;
  /** true: decide_brightness yanıtı test tarafından çözülene kadar asılı kalır. */
  holdDecide: boolean;
  decidePending: Pending[];
  // --- tarayıcı videosu (mutable mock) ---
  foreExe: string | null;
  fullscreen: boolean;
  browserValue: unknown;
  browserThrows: boolean;
  browserHold: boolean;
  browserPending: Pending[];
  browserCalls: number;
  browserActive: number;
  browserMaxActive: number;
  brightSets: number[];
}

function mockPlugin(dir: string): Plugin {
  const core = join(dir, "core.js");
  const event = join(dir, "event.js");
  const notify = join(dir, "notify.js");
  const toast = join(dir, "toast.js");
  return {
    name: "ss-orchestr-mock",
    enforce: "pre",
    resolveId(source, importer) {
      if (source === "@tauri-apps/api/core") return core;
      if (source === "@tauri-apps/api/event") return event;
      if (source === "@tauri-apps/plugin-notification") return notify;
      if (source === "./toast" && importer?.endsWith("orchestr.ts")) return toast;
      return null;
    },
  };
}

const DEFAULTS: Record<string, unknown> = {
  brightness_get: 50,
  brightness_set: 50,
  theme_get: ["ss-dusk", "dark"],
  log_lines: [],
  stats_summary: null,
  foreground_exe: null,
  is_fullscreen: false,
  idle_seconds: 0,
  battery_status: [100, true],
  nightlight_status: false,
  decide_target: ["auto", "auto", 50],
  decide_level: "normal",
  gamma_verify_warmth: [0, 0],
  pref_get_bright: null,
  monitor_list: [],
};

async function loadOrchestr(): Promise<{
  server: Awaited<ReturnType<typeof createServer>>;
  mod: Record<string, any>;
  state: MockState;
}> {
  const dir = mkdtempSync(join(tmpdir(), "ss-orchestr-"));
  const id = Math.random().toString(36).slice(2);
  writeFileSync(
    join(dir, "core.js"),
    `const id = ${JSON.stringify(id)};
export const invoke = (cmd, args) => globalThis.__ssInvokeById[id](cmd, args);\n`,
  );
  writeFileSync(join(dir, "event.js"), `export const emit = async () => {};\n`);
  writeFileSync(
    join(dir, "notify.js"),
    `export const sendNotification = async () => {};\n`,
  );
  writeFileSync(
    join(dir, "toast.js"),
    `export const toast = {
      ok() {}, info() {}, err() {}, action() {},
      busy() { return { done() {} }; },
    };\n`,
  );

  // Ölçüm yolları `scheduleStateEmit` üzerinden pencere zamanlayıcısı kullanır.
  (globalThis as any).window ??= {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (handle: number) => clearTimeout(handle),
  };
  (globalThis as any).document ??= { documentElement: { dataset: {} } };
  const state: MockState = {
    theme: [],
    themeGet: [],
    clear: [],
    restore: [],
    brightGetPending: [],
    calls: [],
    holdBrightGet: false,
    autoThemeGet: false,
    holdDecide: false,
    decidePending: [],
    foreExe: null,
    fullscreen: false,
    browserValue: false,
    browserThrows: false,
    browserHold: false,
    browserPending: [],
    browserCalls: 0,
    browserActive: 0,
    browserMaxActive: 0,
    brightSets: [],
  };
  const byId = ((globalThis as any).__ssInvokeById ??= {});
  byId[id] = (cmd: string, args: unknown): Promise<unknown> => {
    state.calls.push(cmd);
    if (cmd === "theme_set") {
      return new Promise((resolve, reject) => state.theme.push({ args, resolve, reject }));
    }
    if (cmd === "theme_get") {
      if (state.autoThemeGet) return Promise.resolve(DEFAULTS.theme_get);
      return new Promise((resolve, reject) => state.themeGet.push({ args, resolve, reject }));
    }
    if (cmd === "decide_brightness") {
      if (state.holdDecide) {
        return new Promise((resolve, reject) => state.decidePending.push({ args, resolve, reject }));
      }
      return Promise.resolve(45);
    }
    if (cmd === "brightness_get") {
      if (state.holdBrightGet) {
        return new Promise((resolve, reject) =>
          state.brightGetPending.push({ args, resolve, reject }),
        );
      }
      return Promise.resolve(
        state.brightGetValue !== undefined ? state.brightGetValue : DEFAULTS.brightness_get,
      );
    }
    if (cmd === "browser_video_active") {
      state.browserCalls += 1;
      state.browserActive += 1;
      state.browserMaxActive = Math.max(state.browserMaxActive, state.browserActive);
      const done = (v: unknown) => {
        state.browserActive -= 1;
        return v;
      };
      if (state.browserHold) {
        return new Promise((resolve, reject) =>
          state.browserPending.push({
            args,
            resolve: (v) => resolve(done(v)),
            reject: (e) => {
              state.browserActive -= 1;
              reject(e);
            },
          }),
        );
      }
      return state.browserThrows
        ? Promise.reject(new Error("probe yok (QA)")).finally(() => {
            state.browserActive -= 1;
          })
        : Promise.resolve(done(state.browserValue));
    }
    if (cmd === "foreground_exe") return Promise.resolve(state.foreExe);
    if (cmd === "is_fullscreen") return Promise.resolve(state.fullscreen);
    if (cmd === "brightness_set") {
      state.lastBrightSet = (args as any)?.value;
      state.brightSets.push((args as any)?.value);
      return Promise.resolve(
        state.brightSetValue !== undefined
          ? state.brightSetValue
          : (args as any)?.value ?? DEFAULTS.brightness_set,
      );
    }
    if (cmd === "log_clear_with_undo") {
      return new Promise((resolve, reject) => state.clear.push({ args, resolve, reject }));
    }
    if (cmd === "log_restore_undo") {
      return new Promise((resolve, reject) => state.restore.push({ args, resolve, reject }));
    }
    return Promise.resolve(DEFAULTS[cmd]);
  };

  const server = await createServer({
    root: process.cwd(),
    logLevel: "silent",
    appType: "custom",
    configFile: false,
    // Test yalnız ssrLoadModule kullanır; repo geneli watcher (target/ dahil)
    // tam paketi yavaşlatıyordu — izleyici kapalı.
    server: { middlewareMode: true, watch: null },
    ssr: { noExternal: true },
    plugins: [mockPlugin(dir)],
  });
  const mod = (await server.ssrLoadModule("/src/orchestr.ts")) as Record<string, any>;
  mod.setHooks({
    log: () => undefined,
    render: () => undefined,
    renderEditor: () => undefined,
    syncLists: () => undefined,
  });
  return { server, mod, state };
}

async function until(check: () => boolean, tries = 200): Promise<void> {
  for (let i = 0; i < tries; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error("beklenen koşul zamanında oluşmadı");
}

function profile(theme: string, id = "a"): Record<string, unknown> {
  return {
    id,
    name: id === "a" ? "A" : "B",
    mode: "auto",
    source: "auto",
    theme,
    themeMode: "dark",
    offset: 0,
    autoLock: false,
    apps: [],
  };
}

test("gerçek theme_set invoke'ları FIFO: ikinci yazım ilki bitmeden gitmez", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    mod.S.activeId = "a";
    mod.S.draft = profile("ss-paper");
    mod.S.appliedKey = "eski|dark";
    mod.saveDraft("A", []);
    await until(() => state.theme.length === 1);
    assert.equal((state.theme[0].args as any).name, "ss-paper");
    assert.equal(mod.S.appliedKey, "eski|dark", "onay öncesi appliedKey değişmez");

    mod.S.draft = profile("ss-night");
    mod.saveDraft("A", []);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(state.theme.length, 1, "ilk yazım tutulurken ikinci gitmemeli");

    state.theme[0].resolve(undefined);
    await until(() => state.theme.length === 2);
    assert.equal((state.theme[1].args as any).name, "ss-night", "ikinci yazım sırayla gider");
    assert.equal(mod.S.appliedKey, "ss-paper|dark", "ilk onay kendi anahtarını yazar");

    state.theme[1].resolve(undefined);
    await until(() => mod.S.appliedKey === "ss-night|dark");
  } finally {
    await server.close();
  }
});

test("reddedilen tema yazımı kuyruğu bozmaz; sonraki yazım uygulanır", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    mod.S.activeId = "a";
    mod.S.appliedKey = "eski|dark";
    mod.S.draft = profile("ss-paper");
    mod.saveDraft("A", []);
    await until(() => state.theme.length === 1);
    state.theme[0].reject(new Error("cli.json yok"));

    mod.S.draft = profile("ss-night");
    mod.saveDraft("A", []);
    await until(() => state.theme.length === 2);
    state.theme[1].resolve(undefined);
    await until(() => mod.S.appliedKey === "ss-night|dark");
  } finally {
    await server.close();
  }
});

test("bayat theme_get okuması daha yeni onaylanmış yazımı ezmez", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    mod.S.activeId = "a";
    mod.S.appliedKey = "eski|dark";
    mod.S.draft = profile("ss-paper");
    mod.saveDraft("A", []);
    await until(() => state.theme.length === 1);

    const refreshing = mod.refresh();
    await until(() => state.themeGet.length === 1);
    state.theme[0].resolve(undefined);
    await until(() => mod.S.appliedKey === "ss-paper|dark");

    // Okuma yazımdan ÖNCEki temayı gördü; geç dönüşte uygulanmamalı.
    state.themeGet[0].resolve(["eski", "dark"]);
    await refreshing;
    assert.equal(mod.S.appliedKey, "ss-paper|dark");
  } finally {
    await server.close();
  }
});

test("başarısız restore anahtarı korunur ve yeniden denemeyle tamamlanır", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    const cleared = mod.clearLogs();
    await until(() => state.clear.length === 1);
    state.clear[0].resolve(7);
    assert.equal(await cleared, "cleared");
    assert.equal(mod.S.logUndo?.token, 7);

    const first = mod.restoreLogs(7);
    await until(() => state.restore.length === 1);
    state.restore[0].reject(new Error("disk geçici olarak kilitli (I/O)"));
    assert.equal(await first, "retry");
    assert.equal(mod.S.logUndo?.token, 7, "geçici hatada anahtar korunur");

    const second = mod.restoreLogs(7);
    await until(() => state.restore.length === 2);
    state.restore[1].resolve(undefined);
    assert.equal(await second, "restored");
    assert.equal(mod.S.logUndo, null);
  } finally {
    await server.close();
  }
});

test("başarısız temizleme önceki geçerli geri alma anahtarını düşürmez", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    const first = mod.clearLogs();
    await until(() => state.clear.length === 1);
    state.clear[0].resolve(11);
    assert.equal(await first, "cleared");
    assert.equal(mod.S.logUndo?.token, 11);

    const failed = mod.clearLogs();
    await until(() => state.clear.length === 2);
    state.clear[1].reject(new Error("yazma hatası"));
    assert.equal(await failed, "failed");
    assert.equal(mod.S.logUndo?.token, 11, "Rust yuvayı değiştirmedi; anahtar kalmalı");

    const restored = mod.restoreLogs(11);
    await until(() => state.restore.length === 1);
    state.restore[0].resolve(undefined);
    assert.equal(await restored, "restored");
    assert.equal(mod.S.logUndo, null);
  } finally {
    await server.close();
  }
});

test("bekleyen eski brightness okuması daha yeni dış değeri ezmez", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.holdBrightGet = true;
    const refreshing = mod.refresh();
    await until(() => state.brightGetPending.length === 1);
    // Okuma uçuştayken kullanıcı flyout/kısayoldan parlaklığı değiştirdi.
    mod.noteExternalBrightness(88);
    state.brightGetPending[0].resolve(40);
    await until(() => state.themeGet.length === 1);
    state.themeGet[0].resolve(["ss-dusk", "dark"]);
    await refreshing;
    assert.equal(mod.S.lastAppliedBright, 88, "bayat okuma yeni dış değeri ezmemeli");
    assert.equal(mod.S.brightKnown, true);
  } finally {
    await server.close();
  }
});

test("tick öncesi alınan parlaklık anlık görüntüsü dış yazımı ezmez", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    mod.noteExternalBrightness(88);
    const refreshing = mod.refresh(40, 0); // anlık görüntü rev=0; yazım rev=1
    await until(() => state.themeGet.length === 1);
    state.themeGet[0].resolve(["ss-dusk", "dark"]);
    await refreshing;
    assert.equal(mod.S.lastAppliedBright, 88, "güncel rev kazanmalı");
  } finally {
    await server.close();
  }
});

test("tur sürerken parlaklık okuması beklerken dış yazım: bayat okuma yazmaz", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.autoThemeGet = true;
    state.holdBrightGet = true;
    const ticking = mod.tick("tur");
    await until(() => state.brightGetPending.length === 1);
    // Tur brightness_get beklerken kullanıcı flyout/kısayoldan yazdı.
    mod.noteExternalBrightness(88);
    state.holdBrightGet = false; // sonraki okumalar (doğrulama) asılı kalmasın
    state.brightGetPending[0].resolve(40);
    await ticking;
    assert.equal(mod.S.lastAppliedBright, 88, "yeni dış değer kazanmalı");
    assert.equal(
      state.calls.filter((c) => c === "brightness_set").length,
      0,
      "bayat okuma üzerine parlaklık yazılmamalı",
    );
    assert.equal(mod.S.brightKnown, true);
  } finally {
    await server.close();
  }
});

test("okuma sonrası karar beklerken dış yazım: otomatik yazım iptal", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.autoThemeGet = true;
    state.holdDecide = true;
    const ticking = mod.tick("tur");
    await until(() => state.decidePending.length === 1);
    // Okuma bitti, `decide_brightness` uçuşurken kullanıcı el attı.
    mod.noteExternalBrightness(88);
    state.decidePending[0].resolve(45);
    await ticking;
    assert.equal(
      state.calls.filter((c) => c === "brightness_set").length,
      0,
      "yazım anında rev değiştiyse otomatik yazım yapılmamalı",
    );
    assert.equal(mod.S.lastAppliedBright, 88, "kullanıcı değeri korunur");
  } finally {
    await server.close();
  }
});

test("otomatik yazım geçersiz onayı bilinen değer saymaz", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.autoThemeGet = true;
    state.brightGetValue = 40;
    state.brightSetValue = null; // onay okunamadı
    const before = { value: 40, at: Date.now() - 60_000 };
    mod.S.lastWritten = before;
    await mod.tick("tur");
    assert.equal(state.lastBrightSet, 45, "istenen değer gerçekten yazıldı");
    assert.deepEqual(mod.S.lastWritten, before, "doğrulanmayan onay kayda geçmez");
  } finally {
    await server.close();
  }
});

test("kısayol ilk okuması beklerken dış yazım: yeni değer korunur", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.holdBrightGet = true;
    const stepping = mod.stepBrightness(5);
    await until(() => state.brightGetPending.length === 1);
    mod.noteExternalBrightness(70);
    state.holdBrightGet = false;
    state.brightGetPending[0].resolve(40);
    await stepping;
    assert.equal(mod.S.lastAppliedBright, 70, "bayat ilk okuma yeni değeri ezmemeli");
    assert.equal(
      state.calls.filter((c) => c === "brightness_set").length,
      0,
      "bayat okumadan adım yazılmamalı",
    );
  } finally {
    await server.close();
  }
});

test("kısayol geçersiz onayda istenen değeri uydurmaz", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.brightGetValue = 50;
    state.brightSetValue = null; // onay okunamadı/geçersiz
    await mod.stepBrightness(5);
    assert.equal(mod.S.lastAppliedBright, 50, "uydurulmuş 55 kaydedilmemeli");
  } finally {
    await server.close();
  }
});

test("kısayol 0 koruması bekleyen okumadan sonraki saati kullanır", async () => {
  const { server, mod, state } = await loadOrchestr();
  const RealDate = globalThis.Date;
  let fakeHour = 0; // okuma başlarken gece penceresi (00:00–01:30)
  class FakeDate extends RealDate {
    constructor(...args: any[]) {
      if (args.length === 0) super(2026, 6, 1, fakeHour, 0, 0, 0);
      else super(...(args as [number, number, number, number, number, number, number]));
    }
  }
  try {
    (globalThis as any).Date = FakeDate;
    state.holdBrightGet = true;
    state.brightGetValue = 5;
    state.brightSetValue = 1;
    const stepping = mod.stepBrightness(-10);
    await until(() => state.brightGetPending.length === 1);
    fakeHour = 12; // okuma beklerken pencere kapandı
    state.holdBrightGet = false;
    state.brightGetPending[0].resolve(5);
    await stepping;
    assert.equal(state.lastBrightSet, 1, "0 yerine 1 yazılmalı (okuma sonrası saat)");
    assert.equal(mod.S.lastAppliedBright, 1);
  } finally {
    (globalThis as any).Date = RealDate;
    await server.close();
  }
});

test("parlaklık bilinmiyorken kısayol gerçek okuma olmadan yazmaz", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.brightGetValue = null;
    await mod.stepBrightness(5);
    const writes = state.calls.filter((c) => c === "brightness_set");
    assert.equal(writes.length, 0, "bilinmeyen değerden +5 yazılmamalı");
    assert.equal(mod.S.brightKnown, false);
  } finally {
    await server.close();
  }
});

test("kısayol bilinmeyen değeri gerçek okumayla çözer ve ondan adımlar", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.brightGetValue = 50;
    state.brightSetValue = 55;
    await mod.stepBrightness(5);
    assert.ok(state.calls.includes("brightness_set"));
    assert.equal(mod.S.lastAppliedBright, 55);
  } finally {
    await server.close();
  }
});

test("gerçek 0 geri okuması doğrulanan değer sayılır, istenen değere çevrilmez", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.brightGetValue = 10;
    state.brightSetValue = 0; // sürücü yazımı 0 olarak onayladı
    await mod.stepBrightness(5);
    assert.equal(mod.S.lastAppliedBright, 0, "verified 0 aynen durur");
    assert.equal(mod.S.brightKnown, true);
  } finally {
    await server.close();
  }
});

test("kısayol gece penceresi dışında 0 hedefi yazmaz", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.brightGetValue = 5;
    state.brightSetValue = 1;
    // 1 Temmuz 12:00 — gece penceresi (00:00–01:30) dışında.
    await mod.stepBrightness(-10, new Date(2026, 6, 1, 12, 0, 0));
    const write = state.calls.includes("brightness_set");
    assert.ok(write, "sıfıra inmek yerine en düşük güvenli değere yazılmalı");
    assert.equal(mod.S.lastAppliedBright, 1);
  } finally {
    await server.close();
  }
});

test("log geri alma anahtarı genel tema geri almasını gölgelemez", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    const cleared = mod.clearLogs();
    await until(() => state.clear.length === 1);
    state.clear[0].resolve(31);
    assert.equal(await cleared, "cleared");
    assert.equal(mod.S.logUndo?.token, 31);

    mod.S.undoStack.push({ name: "eski", mode: "dark", value: 60 });
    const undoing = mod.undo();
    await until(() => state.theme.length === 1);
    assert.equal((state.theme[0].args as any).name, "eski", "tema geri alınmalı");
    state.theme[0].resolve(undefined);
    await until(() => state.themeGet.length === 1);
    state.themeGet[0].resolve(["eski", "dark"]);
    await undoing;
    assert.equal(
      state.calls.filter((c) => c === "log_restore_undo").length,
      0,
      "genel geri al log snapshot'ını tüketmemeli",
    );
    assert.equal(mod.S.logUndo?.token, 31, "log anahtarı toast için korunur");
  } finally {
    await server.close();
  }
});

test("açıkça geçersiz/tekrar kullanılmış anahtar düşürülür", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    const cleared = mod.clearLogs();
    await until(() => state.clear.length === 1);
    state.clear[0].resolve(21);
    assert.equal(await cleared, "cleared");

    const stale = mod.restoreLogs(21);
    await until(() => state.restore.length === 1);
    state.restore[0].reject(new Error("geri alma anahtari gecersiz veya kullanilmis"));
    assert.equal(await stale, "stale");
    assert.equal(mod.S.logUndo, null);
  } finally {
    await server.close();
  }
});

// ── Tarayıcı videosu (5.1.2): TÜM senaryolar TEK yüklemede, mutable mock ile ──
test("tarayıcı videosu: F11/oynuyor/manuel/kayıp kanıt/kilit/aralık senaryoları", async () => {
  const { server, mod, state } = await loadOrchestr();
  try {
    state.autoThemeGet = true;
    const reset = () => {
      mod.S.gameBright = true;
      mod.S.locked = false;
      mod.S.mode = "auto";
      mod.S.pauseUntil = null;
      mod.S.pauseKind = null;
      mod.S.blockItems = [];
      mod.S.allowItems = ["windowsterminal.exe"];
      mod.S.respectUntil = 0;
      mod.S.lastWritten = null;
      mod.S.freezeReason = null;
      mod.S.boostWrote = false;
      mod.S.boostPrev = null;
      mod.S.boostExe = null;
      mod.S.lastWrittenBrightness = null;
      mod.S.boostRestorePending = false;
      state.brightSets.length = 0;
      state.calls.length = 0;
      state.browserCalls = 0;
      state.browserThrows = false;
      state.brightGetValue = 50;
      state.brightSetValue = undefined;
      state.holdBrightGet = false;
      state.brightGetPending.length = 0;
    };
    const tick = async () => {
      state.brightSets.length = 0;
      await mod.tick("tur");
      return state.brightSets.slice();
    };

    // 1) Sıradan F11 (Chrome, kanıt yok): dondur, boost YOK.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = false;
    let sets = await tick();
    assert.deepEqual(sets, [], "F11 tek başına boost yazmaz");
    assert.equal(mod.S.freezeReason, "tam ekran (chrome.exe)", "olağan F11 dondurması korunur");
    assert.equal(mod.S.browserVideo, false);

    // 2) Oynuyor (Chrome): %100 bir kez, sahiplik+önceki değer saklanır; tekrar tick yazmaz.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    sets = await tick();
    assert.deepEqual(sets, [100], "Chrome tam ekran video %100 yazar");
    assert.equal(mod.S.boostWrote, true);
    assert.equal(mod.S.boostExe, "chrome.exe");
    assert.equal(mod.S.boostPrev, 50);
    assert.equal(mod.S.browserVideo, true);
    assert.ok(state.browserCalls >= 2, "kanıt tick'te ve brightness_get sonrası taze sorulur");
    sets = await tick();
    assert.deepEqual(sets, [], "zaten boost'tayken tekrar yazılmaz");

    // 3) Manuel değişiklik boost sırasında: sahiplik biter, aynı oturumda REBOOST yok.
    mod.noteExternalBrightness(70);
    state.brightGetValue = 70; // donanım manuel değeri okur (refresh ezmesin)
    assert.equal(mod.S.boostWrote, false, "manuel değer sahipliği bitirir");
    sets = await tick();
    assert.deepEqual(sets, [], "manuel sonrası aynı medya oturumunda flash yok");
    assert.equal(mod.S.lastAppliedBright, 70);

    // 4) Oynuyor→durdu (aynı tam ekran tarayıcı): bastırma temizlenir; Zen ile yeni oturum boost alır.
    state.browserValue = false;
    sets = await tick();
    assert.deepEqual(sets, [], "duran videoda yazım yok (sahiplik zaten manuelde bitti)");
    reset();
    state.foreExe = "zen.exe"; state.fullscreen = true; state.browserValue = true; state.brightGetValue = 40;
    sets = await tick();
    assert.deepEqual(sets, [100], "Zen tam ekran video da boost alır");
    assert.equal(mod.S.boostPrev, 40);

    // 5) Kanıt bitince (aynı tam ekran Zen) güvenli geri dönüş BİR KEZ, aynı turda başka yazım yok.
    state.browserValue = false;
    state.brightGetValue = 100; // donanım boost değerini okur
    sets = await tick();
    assert.deepEqual(sets, [40], "video bitince eski değer bir kez döner");
    assert.equal(mod.S.boostWrote, false);
    sets = await tick();
    assert.deepEqual(sets, [], "geri dönüş tekrarlanmaz (clobber yok)");

    // 6) Pencereli video: boost yok (probe kapısı tam ekran ister).
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = false; state.browserValue = true;
    sets = await tick();
    assert.ok(!sets.includes(100), "pencere içi video boost almaz");

    // 7) Allowlist: tam ekran + oynuyor ama izinli uygulama → boost yok.
    reset();
    mod.S.allowItems = ["chrome.exe"];
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    sets = await tick();
    assert.ok(!sets.includes(100), "allowlist boost almaz");

    // 8) Blocklist-only: pencereli engelli Chrome boost almaz; tam ekran olunca alır, bitince döner.
    reset();
    mod.S.blockItems = ["chrome.exe"];
    state.foreExe = "chrome.exe"; state.fullscreen = false; state.browserValue = true;
    sets = await tick();
    assert.deepEqual(sets, [], "blocklist + pencere: boost yok");
    state.fullscreen = true; state.brightGetValue = 55;
    sets = await tick();
    assert.deepEqual(sets, [100], "blocklist yolu da tam ekranda boost kapısına girer");
    state.browserValue = false;
    state.brightGetValue = 100;
    sets = await tick();
    assert.deepEqual(sets, [55], "blocklist yolunda biten video geri döner");

    // 9) Opt-out: gameBright kapalı → probe bile yapılmaz, boost yok.
    reset();
    mod.S.gameBright = false;
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    sets = await tick();
    assert.deepEqual(sets, []);
    assert.equal(state.browserCalls, 0, "opt-out'ta pahalı probe atlanır");

    // 10) Sabit kip asla boost açmaz (ve probe yapmaz).
    reset();
    mod.S.mode = "fixed";
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    sets = await tick();
    assert.deepEqual(sets, [], "fixed kipte boost açılmaz");
    assert.equal(state.browserCalls, 0, "fixed kipte probe yok");

    // 11) Sıkı true: truthy string ve hata → kanıt sayılmaz.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = "yes";
    sets = await tick();
    assert.deepEqual(sets, [], "yalnız sıkı true kanıttır");
    reset();
    state.foreExe = "zen.exe"; state.fullscreen = true; state.browserThrows = true;
    sets = await tick();
    assert.deepEqual(sets, [], "hata = false (fail-closed)");

    // 12) Kilit/duraklatma çıkışı: boost ertelenir (yazım yok), kanıt bitince güvenli dönüş.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    sets = await tick();
    assert.deepEqual(sets, [100]);
    mod.S.locked = true;
    sets = await tick();
    assert.deepEqual(sets, [], "kilitte geri dönüş ertelenir");
    assert.equal(mod.S.boostWrote, true, "kilit sahipliği korur");
    mod.S.locked = false;
    mod.S.pauseUntil = Date.now() + 60 * 60 * 1000; mod.S.pauseKind = "hour";
    sets = await tick();
    assert.deepEqual(sets, [], "duraklatmada geri dönüş ertelenir");
    assert.equal(mod.S.boostWrote, true);
    mod.S.pauseUntil = null; mod.S.pauseKind = null;
    state.browserValue = false;
    state.brightGetValue = 100;
    sets = await tick();
    assert.deepEqual(sets, [50], "kilit/duraklatma kalkıp video bitince tek geri dönüş");

    // 13) brightness_get beklerken kanıt kayboldu: yazım anında taze probe false → yazma yok.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.holdBrightGet = true;
    const lostTick = mod.tick("tur");
    await until(() => state.brightGetPending.length === 1);
    state.browserValue = false;
    state.holdBrightGet = false;
    state.brightGetPending[0].resolve(50);
    await lostTick;
    assert.deepEqual(state.brightSets, [], "yazımdan önce kanıt kaybolduysa boost yok");
    assert.equal(mod.S.boostWrote, false);

    // 14) Bekleyen okuma sırasında manuel müdahale: boost iptal + aynı oturumda reboost yok.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.holdBrightGet = true;
    const manualTick = mod.tick("tur");
    await until(() => state.brightGetPending.length === 1);
    mod.noteExternalBrightness(66);
    state.holdBrightGet = false;
    state.brightGetValue = 66;
    state.brightGetPending[0].resolve(50);
    await manualTick;
    assert.ok(!state.brightSets.includes(100), "bekleyen okumada manuel yazım boost'u iptal eder");
    assert.equal(mod.S.boostWrote, false);
    state.brightSets.length = 0;
    await mod.tick("tur");
    assert.ok(!state.brightSets.includes(100), "bekleyen okuma sonrası aynı oturumda reboost yok");

    // 14b) REGRESYON: boost sırasında manuel (67) → hâlâ oynarken korunur →
    // pencereye çıkış turunda normal otomasyon MANUELİ EZEMEZ (67→hedef yazımı yok),
    // saygı penceresi de açılmaz; sonraki turda otomasyon kaldığı yerden sürer.
    state.foreExe = "notepad.exe"; state.fullscreen = false; state.browserValue = false;
    await tick(); // genuin exe çıkışı: önceki senaryonun bastırması temizlenir
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    sets = await tick();
    assert.deepEqual(sets, [100], "regresyon kurulumu: boost yazıldı");
    mod.noteExternalBrightness(67);
    state.brightGetValue = 67; // donanım manuel değeri okur
    sets = await tick();
    assert.deepEqual(sets, [], "manuel değer oynarken korunur");
    assert.equal(mod.S.lastAppliedBright, 67);
    // Pencereye çıkış (aynı exe, video bitti): BU turda yazım yok, 15 dk freeze de yok.
    state.fullscreen = false; state.browserValue = false;
    sets = await tick();
    assert.deepEqual(sets, [], "çıkış turunda manuel değer ezilmez");
    assert.equal(mod.S.lastAppliedBright, 67);
    assert.ok(mod.S.respectUntil <= Date.now(), "çıkış turu 15 dk saygı/freeze açmaz");
    // Sonraki tur: otomasyon yeniden sürer (mock decide 45 yazar).
    sets = await tick();
    assert.deepEqual(sets, [45], "çıkış turundan sonra otomasyon kaldığı yerden sürer");
    // Genuin exe geçişi chrome→zen: bastırma chrome'da kuruluyken bile zen boost alır.
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 50;
    sets = await tick();
    assert.deepEqual(sets, [100], "kurulum: chrome yeniden boost alır");
    mod.noteExternalBrightness(67); // chrome oturumunda bastırma kurulur
    state.foreExe = "zen.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 40;
    sets = await tick();
    assert.deepEqual(sets, [100], "chrome→zen geçişi bastırmayı taşımaz; zen boost alır");

    // 14c) REGRESYON (round 1): DOĞRUDAN çıkış — manuel yok, duraklatma yok.
    // Tam ekran playback → pencere: geri dönüş (42) aynı turda normal hedefle
    // EZİLMEZ; sonraki turda otomasyon sürer. (Eski: [100, 42, 38])
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 42;
    sets = await tick();
    assert.deepEqual(sets, [100], "kurulum: doğrudan çıkış öncesi boost");
    assert.equal(mod.S.boostPrev, 42);
    state.fullscreen = false; state.browserValue = false;
    state.brightGetValue = 100; // donanım boost değerinde
    sets = await tick();
    assert.deepEqual(sets, [42], "doğrudan çıkış turunda yalnız geri dönüş; normal yazım ezmez");
    state.brightGetValue = 42; // donanım artık geri dönülmüş değeri okur
    sets = await tick();
    assert.deepEqual(sets, [45], "çıkış turundan sonra otomasyon sürer (mock hedefi)");

    // 14d) Donanım uyumsuzluğu: okunan değer bizim yazdığımız değilse geri
    // dönüş yazılmaz VE o turda normal yazım da yapılmaz; sonraki tur sürer.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 50;
    sets = await tick();
    assert.deepEqual(sets, [100]);
    state.fullscreen = false; state.browserValue = false;
    state.brightGetValue = 88; // bizim %100'ümüzle uyumsuz okuma
    sets = await tick();
    assert.deepEqual(sets, [], "uyumsuzluk turunda ne restore ne normal yazım");
    assert.equal(mod.S.boostWrote, false, "uyumsuzluk sahipliği düşürür");
    // Dış-değişim penceresi (90 sn) dışında: otomasyon yeniden sürer.
    mod.S.lastWritten = { value: 50, at: Date.now() - 120_000 };
    state.brightGetValue = 50;
    sets = await tick();
    assert.deepEqual(sets, [45], "uyumsuzluk turundan sonra otomasyon sürer");

    // 14e) Ertelenen geri dönüş (saygı penceresi): çıkış turunda normal yazım
    // yok, sahiplik korunur; pencere kalkınca tek geri dönüş.
    reset();
    state.foreExe = "zen.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 42;
    sets = await tick();
    assert.deepEqual(sets, [100]);
    state.fullscreen = false; state.browserValue = false;
    state.brightGetValue = 100;
    mod.S.respectUntil = Date.now() + 60_000;
    sets = await tick();
    assert.deepEqual(sets, [], "ertelenen restore turunda normal yazım yok");
    assert.equal(mod.S.boostWrote, true, "erteleme sahipliği korur");
    mod.S.respectUntil = 0;
    sets = await tick();
    assert.deepEqual(sets, [42], "saygı kalkınca tek geri dönüş, yine ezme yok");

    // 14f) REGRESYON: chrome→zen aktarımı boost sırasında. Sahiplik yeni
    // tarayıcıya geçer; zen durunca orijinal değer TEK kez döner.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 50;
    sets = await tick();
    assert.deepEqual(sets, [100]);
    assert.equal(mod.S.boostExe, "chrome.exe");
    state.foreExe = "zen.exe"; state.brightGetValue = 100;
    sets = await tick();
    assert.deepEqual(sets, [], "aktarımda ikinci yazım yok");
    assert.equal(mod.S.boostWrote, true);
    assert.equal(mod.S.boostExe, "zen.exe", "sahiplik öndeki tarayıcıya aktarılır");
    assert.equal(mod.S.boostPrev, 50, "orijinal değer korunur");
    state.browserValue = false; // zen tam ekranda durdu
    sets = await tick();
    assert.deepEqual(sets, [50], "zen durunca orijinal değer bir kez döner");
    assert.equal(mod.S.boostWrote, false);
    sets = await tick();
    assert.deepEqual(sets, [], "geri dönüş tekrarlanmaz");

    // 14f2) Chrome oynuyor → Zen tam ekran F11 (videosuz): yine güvenli dönüş.
    reset();
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 50;
    sets = await tick();
    assert.deepEqual(sets, [100]);
    state.foreExe = "zen.exe"; state.browserValue = false; state.brightGetValue = 100;
    sets = await tick();
    assert.deepEqual(sets, [50], "zen F11 videosuzken de boost geri alınır");
    assert.equal(mod.S.boostWrote, false);

    // 14g) REGRESYON: tur probe'u BEKLERKEN manuel müdahale. Kanıt true
    // dönse bile o turda ve sonraki aynı-oturum turlarında boost YOK.
    reset();
    state.browserPending.length = 0;
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 66; state.browserHold = true;
    const pendingTick = mod.tick("tur");
    await until(() => state.browserPending.length === 1);
    mod.noteExternalBrightness(66);
    state.browserHold = false;
    state.browserPending[0].resolve(true);
    await pendingTick;
    assert.deepEqual(state.brightSets, [], "bekleyen probe sırasında manuel: boost yazılmaz");
    assert.equal(mod.S.boostWrote, false);
    state.brightSets.length = 0;
    await mod.tick("tur");
    assert.ok(!state.brightSets.includes(100), "aynı oturumda reboost yok");
    state.browserValue = false;
    await tick(); // oturum bitti: bastırma temizlenir
    state.browserValue = true; state.brightGetValue = 50;
    sets = await tick();
    assert.deepEqual(sets, [100], "oturum bitince yeni oturum boost alır");

    // 14h) Watch probe'u beklerken manuel (aynı pending mekanizması):
    // probe true dönse de sonraki turda boost yok.
    reset();
    state.browserPending.length = 0;
    mod.S.lastForegroundExe = "chrome.exe";
    mod.S.browserVideo = false;
    state.browserHold = true;
    const watchProbe = mod.probeBrowserVideo("chrome.exe");
    await until(() => state.browserPending.length === 1);
    mod.noteExternalBrightness(66);
    state.browserHold = false;
    state.browserPending[0].resolve(true);
    assert.equal(await watchProbe, true);
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 66;
    sets = await tick();
    assert.deepEqual(sets, [], "watch probe sırasında manuel: bastırma sonraki turda da geçerli");
    assert.equal(mod.S.boostWrote, false);

    // 14i) REGRESYON FIRST_WATCH: ön plan BAYAT (notepad.exe) iken watch
    // chrome probe'u başlar; manuel 66 gelir, probe true döner; ilk tick
    // chrome oynuyor — %100 YAZILMAMALI (pending hedef bastırmalı).
    reset();
    state.browserPending.length = 0;
    mod.S.lastForegroundExe = "notepad.exe"; // bayat ön plan (watch henüz tick görmedi)
    mod.S.browserVideo = false;
    state.browserHold = true;
    const firstWatch = mod.probeBrowserVideo("chrome.exe");
    await until(() => state.browserPending.length === 1);
    mod.noteExternalBrightness(66);
    state.browserHold = false;
    state.browserPending[0].resolve(true);
    assert.equal(await firstWatch, true);
    state.foreExe = "chrome.exe"; state.fullscreen = true; state.browserValue = true;
    state.brightGetValue = 66;
    sets = await tick();
    assert.deepEqual(sets, [], "bayat ön plan + pending watch manueli: ilk tick boost yazmaz");
    assert.equal(mod.S.boostWrote, false);
    sets = await tick();
    assert.deepEqual(sets, [], "aynı oturumda reboost yok");
    state.browserValue = false;
    await tick(); // oturum bitti
    state.browserValue = true; state.brightGetValue = 50;
    sets = await tick();
    assert.deepEqual(sets, [100], "yeni oturumda boost yine alır");

    // 15) Probe serileştirme: iki eşzamanlı çağrı üst üste binmez, her biri taze sonuç alır.
    reset();
    state.browserPending.length = 0;
    state.browserHold = true;
    const p1 = mod.probeBrowserVideo("chrome.exe");
    const p2 = mod.probeBrowserVideo("chrome.exe");
    await until(() => state.browserPending.length === 1);
    assert.equal(state.browserMaxActive, 1, "probe'lar seridir (backend fail-closed yarışı yok)");
    state.browserPending[0].resolve(true);
    await until(() => state.browserPending.length === 2);
    state.browserPending[1].resolve(false);
    assert.equal(await p1, true);
    assert.equal(await p2, false, "ikinci çağrı bayat sonucu değil kendi taze sonucunu alır");
    state.browserHold = false;
  } finally {
    await server.close();
  }
});
