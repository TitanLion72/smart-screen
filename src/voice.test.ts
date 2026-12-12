// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/voice.test.ts — "ne yaptım" sesi

   Neden: uygulama ekranı değiştiriyor ama kullanıcıya söylemiyordu.
   Tüm kodda tek bildirim vardı (20-20-20). Bu modül kararı verir:
   ne söylenecek, ne zaman söylenecek, ne zaman susulacak.

   Karakter: sakin asistan — kısa, aktif, emoji yok, uydurma yok.
   Test önce yazıldı.
   ═══════════════════════════════════════════════════════════════════ */

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { say, activityLine, shouldNotify, NOTIFY_GAP_MS } from "./voice.ts";

const none = {
  brightness: 0,
  theme: 0,
  freeze: 0,
  resume: 0,
  wake: 0,
  monitor: 0,
  warmth: 0,
  break: 0,
};

// ---------- cümleler ----------

test("parlaklık düşünce: iki değeri de söyler", () => {
  const s = say({ kind: "brightness", now: 0, from: 38, to: 30 });
  assert.match(s.body, /%38/);
  assert.match(s.body, /%30/);
  assert.match(s.body, /indirdim|düşürdüm/);
});

test("parlaklık artınca: yükselttiğini söyler", () => {
  const s = say({ kind: "brightness", now: 0, from: 30, to: 55 });
  assert.match(s.body, /yükselttim|çıkardım/);
  assert.match(s.body, /%55/);
});

test("parlaklık değişmediyse cümle kurmaz", () => {
  const s = say({ kind: "brightness", now: 0, from: 30, to: 30 });
  assert.equal(s.body, "");
});

test("dondurma: hangi uygulama olduğunu söyler", () => {
  const s = say({ kind: "freeze", now: 0, detail: "zen.exe" });
  assert.match(s.body, /zen\.exe/);
  assert.match(s.body, /dokunmuyorum|bıraktım/);
});

test("çözülme: geri aldığını söyler", () => {
  const s = say({ kind: "resume", now: 0, detail: "zen.exe" });
  assert.match(s.body, /geri/);
});

test("tema: yeni temayı söyler", () => {
  const s = say({ kind: "theme", now: 0, detail: "ss-dusk" });
  assert.match(s.body, /ss-dusk/);
});

test("uyanma ve monitör cümleleri", () => {
  assert.match(say({ kind: "wake", now: 0 }).body, /uyku|yeniden/i);
  assert.match(say({ kind: "monitor", now: 0, detail: "Dell U2415" }).body, /Dell U2415/);
});

test("sıcak ton: yüzdeyi söyler", () => {
  assert.match(say({ kind: "warmth", now: 0, detail: "39" }).body, /39/);
});

test("detail yoksa 'undefined' sızmaz", () => {
  for (const kind of ["freeze", "theme", "monitor", "warmth"] as const) {
    const s = say({ kind, now: 0 });
    assert.equal(String(s.body).includes("undefined"), false, `${kind} undefined sızdırdı`);
    assert.ok(s.body.length > 0, `${kind} boş cümle`);
  }
});

test("her cümlede emoji yok (karakter A)", () => {
  const kinds = ["brightness", "theme", "freeze", "resume", "wake", "monitor", "warmth"] as const;
  for (const kind of kinds) {
    const s = say({ kind, now: 0, from: 30, to: 20, detail: "x.exe" });
    assert.equal(/\p{Extended_Pictographic}/u.test(s.title + s.body), false, `${kind} emoji içeriyor`);
  }
});

// ---------- 15 dakika kuralı ----------

test("15 dk kuralı: aynı tür ikinci kez geçmez", () => {
  const last = { ...none, freeze: 1000 };
  // 1 sn sonra: engellenir
  assert.equal(
    shouldNotify({ kind: "freeze", now: 2000, detail: "zen.exe" }, last, { enabled: true, quiet: false }),
    false,
  );
  // tam 15 dk sonra: geçer (sınır dahil)
  assert.equal(
    shouldNotify({ kind: "freeze", now: 1000 + NOTIFY_GAP_MS, detail: "zen.exe" }, last, {
      enabled: true,
      quiet: false,
    }),
    true,
    "tam 15 dk sonra geçer",
  );
  // hiç bildirilmemiş tür: geçer
  assert.equal(
    shouldNotify({ kind: "freeze", now: NOTIFY_GAP_MS + 1000, detail: "zen.exe" }, none, {
      enabled: true,
      quiet: false,
    }),
    true,
  );
});

test("türler birbirini engellemez", () => {
  const last = { ...none, freeze: 1000 };
  const ev = { kind: "theme" as const, now: 2000, detail: "x" };
  assert.equal(shouldNotify(ev, last, { enabled: true, quiet: false }), true);
});

test("kapalıyken ve sessizken bildirim yok", () => {
  const ev = { kind: "freeze" as const, now: 99_999, detail: "x" };
  assert.equal(shouldNotify(ev, none, { enabled: false, quiet: false }), false);
  assert.equal(shouldNotify(ev, none, { enabled: true, quiet: true }), false);
});

test("boş cümle bildirim üretmez (aynı değer)", () => {
  const ev = { kind: "brightness" as const, now: 99_999, from: 30, to: 30 };
  assert.equal(shouldNotify(ev, none, { enabled: true, quiet: false }), false);
});

test("bozuk zaman damgası çökmemeli", () => {
  const ev = { kind: "freeze" as const, now: Number.NaN, detail: "x" };
  assert.equal(typeof shouldNotify(ev, none, { enabled: true, quiet: false }), "boolean");
});

// ---------- hero aktivite satırı ----------

test("Türkçe yönelme eki ünlü uyumuna uyar", () => {
  // Canlı hatadan: "%52'ya" yanlıştı ("elli iki" → -ye).
  assert.match(say({ kind: "brightness", now: 0, from: 30, to: 52 }).body, /%52'ye/);
  assert.match(say({ kind: "brightness", now: 0, from: 80, to: 26 }).body, /%26'ya/);
  assert.match(say({ kind: "brightness", now: 0, from: 80, to: 31 }).body, /%31'e/);
  assert.match(say({ kind: "brightness", now: 0, from: 80, to: 40 }).body, /%40'a/);
  assert.match(say({ kind: "brightness", now: 0, from: 80, to: 100 }).body, /%100'e/);
});

test("aktivite satırı saati ve özeti taşır", () => {
  const line = activityLine({ kind: "brightness", now: 0, from: 38, to: 30 });
  // Türkçe ünsüz yumuşaması: "parlaklık" → "parlaklığı" (k→ğ).
  assert.match(line, /parlaklı/i);
  assert.match(line, /%38/);
  assert.match(line, /%30/);
});

test("aktivite satırı: değişmeyen değerde boş", () => {
  assert.equal(activityLine({ kind: "brightness", now: 0, from: 30, to: 30 }), "");
});

// ---------- 20-20-20 sistem bildirimi ----------

test("mola cümlesi sakin birinci tekil ve 20 saniyeyi söyler", () => {
  const s = say({ kind: "break", now: 0 });
  assert.match(s.body, /öneriyorum/);
  assert.match(s.body, /20 saniye/);
  assert.equal(/\p{Extended_Pictographic}/u.test(s.title + s.body), false);
});

test("mola bildirimi de 15 dk sınırına uyar", () => {
  const last = { ...none, break: 1000 };
  assert.equal(shouldNotify({ kind: "break", now: 2000 }, last, { enabled: true, quiet: false }), false);
  assert.equal(
    shouldNotify({ kind: "break", now: 1000 + NOTIFY_GAP_MS }, last, { enabled: true, quiet: false }),
    true,
  );
});

/**
 * Gerçek `tickBreak` yolu: 5 dk erteleme sonrası bant yeniden görünür ama
 * sistem bildirimi 15 dk dolmadan tekrar etmez. Hatırlatıcı opt-in'i
 * (`breakEnabled`) "Yaptıklarımı haber ver" (`voiceNotify`) anahtarından ayrıdır.
 */
async function loadBreakOrchestr(): Promise<{
  server: Awaited<ReturnType<typeof createServer>>;
  mod: Record<string, any>;
}> {
  const RealDate = Date;
  let now = new RealDate(2026, 11, 12, 12, 0, 0).getTime();
  class FakeDate extends RealDate {
    constructor(...args: any[]) {
      if (args.length === 0) super(now);
      else super(...(args as []));
    }
    static now(): number {
      return now;
    }
  }
  (globalThis as any).Date = FakeDate;
  (globalThis as any).__ssBreakAdvance = (ms: number) => {
    now += ms;
  };
  (globalThis as any).__ssBreakRestoreDate = () => {
    (globalThis as any).Date = RealDate;
  };

  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };

  const dir = mkdtempSync(join(tmpdir(), "ss-break-voice-"));
  const id = Math.random().toString(36).slice(2);
  writeFileSync(
    join(dir, "core.js"),
    `const id = ${JSON.stringify(id)};
export const invoke = (cmd, args) => globalThis.__ssInvokeById[id](cmd, args);\n`,
  );
  writeFileSync(join(dir, "event.js"), `export const emit = async () => {};\n`);
  writeFileSync(
    join(dir, "notify.js"),
    `export const sendNotification = async (n) => { globalThis.__ssNotifs.push(n); };\n`,
  );
  writeFileSync(
    join(dir, "toast.js"),
    `export const toast = { ok() {}, info() {}, err() {}, action() {}, busy() { return { done() {} }; } };\n`,
  );

  (globalThis as any).window ??= {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (handle: number) => clearTimeout(handle),
  };
  (globalThis as any).document ??= { documentElement: { dataset: {} } };
  (globalThis as any).__ssNotifs = [];
  const byId = ((globalThis as any).__ssInvokeById ??= {});
  byId[id] = async (cmd: string): Promise<unknown> => {
    if (cmd === "idle_seconds") return 0;
    if (cmd === "foreground_exe") return "explorer.exe";
    if (cmd === "is_fullscreen") return false;
    if (cmd === "theme_get") return ["ss-dusk", "dark"];
    if (cmd === "brightness_get" || cmd === "brightness_set") return 50;
    if (cmd === "log_lines") return [];
    if (cmd === "monitor_list") return [];
    if (cmd === "battery_status") return [100, true];
    if (cmd === "decide_target") return ["auto", "auto", 50];
    if (cmd === "decide_level") return "normal";
    if (cmd === "gamma_verify_warmth") return [0, 0];
    return null;
  };

  const server = await createServer({
    root: process.cwd(),
    logLevel: "silent",
    appType: "custom",
    configFile: false,
    server: { middlewareMode: true },
    ssr: { noExternal: true },
    plugins: [
      {
        name: "ss-break-voice-mock",
        enforce: "pre",
        resolveId(source: string, importer?: string) {
          if (source === "@tauri-apps/api/core") return join(dir, "core.js");
          if (source === "@tauri-apps/api/event") return join(dir, "event.js");
          if (source === "@tauri-apps/plugin-notification") return join(dir, "notify.js");
          if (source === "./toast" && importer?.endsWith("orchestr.ts")) return join(dir, "toast.js");
          return null;
        },
      },
    ],
  });
  const mod = (await server.ssrLoadModule("/src/orchestr.ts")) as Record<string, any>;
  mod.setHooks({ log() {}, render() {}, renderEditor() {}, syncLists() {} });
  mod.S.breakEnabled = true;
  mod.S.breakState = "waiting";
  mod.S.breakDueAt = now;
  mod.S.notifyReady = true;
  return { server, mod };
}

test("5 dk erteleme sonrası bant görünür ama OS bildirimi 15 dk sınırını aşmaz", async () => {
  const { server, mod } = await loadBreakOrchestr();
  try {
    (globalThis as any).localStorage.setItem("ss:voiceNotify", "0");
    await mod.tickBreak();
    assert.equal((globalThis as any).__ssNotifs.length, 1, "hatırlatıcı kendi opt-in'iyle bildirir");
    assert.equal(mod.S.breakVisible, true, "ilk uyarıda bant görünür");

    mod.snoozeBreak();
    (globalThis as any).__ssBreakAdvance(5 * 60_000);
    await mod.tickBreak();
    assert.equal((globalThis as any).__ssNotifs.length, 1, "15 dk dolmadan ikinci OS bildirimi yok");
    assert.equal(mod.S.breakVisible, true, "erteleme sonrası bant yine görünür");
    assert.equal(mod.S.breakState, "alerting", "uyarı yine tek seferlik alerting durumunda");
  } finally {
    (globalThis as any).__ssBreakRestoreDate();
    await server.close();
  }
});

test("sessiz modda mola OS bildirimi susar, bant görünür kalır", async () => {
  const { server, mod } = await loadBreakOrchestr();
  try {
    (globalThis as any).localStorage.setItem("ss:voiceQuiet", "1");
    await mod.tickBreak();
    assert.equal((globalThis as any).__ssNotifs.length, 0, "sessiz mod OS bildirimini susturur");
    assert.equal(mod.S.breakVisible, true, "uygulama içi bant sessiz moddan etkilenmez");
  } finally {
    (globalThis as any).__ssBreakRestoreDate();
    await server.close();
  }
});
