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
  calls: string[];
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
  const state: MockState = { theme: [], themeGet: [], clear: [], restore: [], calls: [] };
  const byId = ((globalThis as any).__ssInvokeById ??= {});
  byId[id] = (cmd: string, args: unknown): Promise<unknown> => {
    state.calls.push(cmd);
    if (cmd === "theme_set") {
      return new Promise((resolve, reject) => state.theme.push({ args, resolve, reject }));
    }
    if (cmd === "theme_get") {
      return new Promise((resolve, reject) => state.themeGet.push({ args, resolve, reject }));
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
