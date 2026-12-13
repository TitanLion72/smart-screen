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
    if (cmd === "brightness_set") {
      state.lastBrightSet = (args as any)?.value;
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
    server: { middlewareMode: true },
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
