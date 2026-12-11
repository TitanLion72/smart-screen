// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/**
 * store.ts saf kalan parçaları: tohum profilleri ve "geri getir" davranışı.
 *
 * `localStorage` yok — bu fonksiyonlar ona dokunmuyor, node'da doğrudan koşar.
 * Kritik iddia: geri getirme **var olan profili ezmez**, yalnız eksik olanı
 * ekler ve boş uygulama listesini doldurur.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_PROFILES,
  boundProfile,
  clearStoredPause,
  readPause,
  restoreSeedProfiles,
  savePause,
  seedProfiles,
  type Profile,
} from "./store.ts";

// Node'da localStorage yok: store'un kalıcı pause yolu gerçek bir Map üzerinde
// sınanır (silme/expiry temizliği dahil).
const mem = new Map<string, string>();
(globalThis as typeof globalThis & { localStorage: Storage }).localStorage = {
  get length() {
    return mem.size;
  },
  clear: () => mem.clear(),
  getItem: (key: string) => mem.get(key) ?? null,
  key: (index: number) => Array.from(mem.keys())[index] ?? null,
  removeItem: (key: string) => {
    mem.delete(key);
  },
  setItem: (key: string, value: string) => {
    mem.set(key, String(value));
  },
} as Storage;

const NOW = 1_800_000_000_000;

const make = (patch: Partial<Profile> = {}): Profile => ({
  id: "p1",
  name: "Özel",
  mode: "auto",
  source: "auto",
  theme: "ss-dusk",
  themeMode: "dark",
  offset: 0,
  autoLock: false,
  apps: [],
  ...patch,
});

test("tohum temaları kendi ailemizden (ss-*) ve bağlı uygulamalar dolu", () => {
  const seeds = seedProfiles();
  assert.equal(seeds.length, 2);
  for (const s of seeds) {
    assert.match(s.theme, /^ss-/, `tohum teması ss-* olmalı: ${s.theme}`);
  }
  const work = seeds.find((s) => s.name === "İş");
  assert.ok(work && work.apps.length >= 3, "İş profili bağlı uygulama taşımalı");
  assert.ok(work!.apps.includes("code.exe"), "code.exe bağlı olmalı");
});

test("boş listeye iki tohum profil eklenir", () => {
  const { profiles, added, appsRestored } = restoreSeedProfiles([]);
  assert.equal(added, 2);
  assert.equal(appsRestored, 0);
  assert.equal(profiles.length, 2);
});

test("var olan profil ezilmez, yalnız boş uygulama listesi doldurulur", () => {
  const custom = make({ name: "İş", theme: "zenburn", offset: 7, mode: "fixed" });
  const { profiles, added, appsRestored } = restoreSeedProfiles([custom]);
  assert.equal(added, 1, "yalnız Film eklenmeli");
  assert.equal(appsRestored, 1, "İş'in uygulama listesi geri gelmeli");
  const work = profiles.find((p) => p.name === "İş")!;
  assert.equal(work.theme, "zenburn", "kullanıcı teması korunmalı");
  assert.equal(work.offset, 7, "kullanıcı kaydırması korunmalı");
  assert.equal(work.mode, "fixed", "kullanıcı modu korunmalı");
  assert.ok(work.apps.includes("code.exe"));
  assert.equal(profiles.length, 2);
});

test("dolu uygulama listesine dokunulmaz", () => {
  const own = make({ name: "İş", apps: ["kendi.exe"] });
  const { profiles, appsRestored } = restoreSeedProfiles([own]);
  assert.equal(appsRestored, 0, "dolu liste değiştirilmemeli");
  assert.deepEqual(profiles.find((p) => p.name === "İş")!.apps, ["kendi.exe"]);
});

test("profil sınırı aşılmaz", () => {
  const full = Array.from({ length: MAX_PROFILES }, (_, i) => make({ id: `p${i}`, name: `P${i}` }));
  const { profiles, added, appsRestored } = restoreSeedProfiles(full);
  assert.equal(added, 0, "sınır doluyken ekleme yok");
  assert.equal(appsRestored, 0);
  assert.equal(profiles.length, MAX_PROFILES);
});

test("aynı girdi iki kez geri getirilirse ikinci kez değişiklik yok (idempotent)", () => {
  const first = restoreSeedProfiles([]);
  const second = restoreSeedProfiles(first.profiles);
  assert.equal(second.added, 0);
  assert.equal(second.appsRestored, 0);
  assert.deepEqual(
    second.profiles.map((p) => p.name),
    first.profiles.map((p) => p.name),
  );
});

test("girdi dizisi mutasyona uğramaz", () => {
  const input = [make({ name: "İş" })];
  const snapshot = JSON.stringify(input);
  restoreSeedProfiles(input);
  assert.equal(JSON.stringify(input), snapshot, "çağıranın dizisi değişmemeli");
});

// ---------- pause kalıcılığı ----------

test("pause alanları yazılır ve yeniden okunur", () => {
  clearStoredPause();
  const until = NOW + 30 * 60_000;
  savePause("hour", until);
  assert.deepEqual(readPause(NOW), { until, kind: "hour" });
  savePause("day", until);
  assert.deepEqual(readPause(NOW), { until, kind: "day" });
});

test("süresi geçmiş pause none'a temizlenir", () => {
  savePause("hour", NOW - 1);
  assert.deepEqual(readPause(NOW), { until: null, kind: null });
  assert.equal(localStorage.getItem("ss:pauseUntil"), "");
  assert.equal(localStorage.getItem("ss:pauseKind"), "");
});

test("legacy ss:pauseUntil yalnız bitiş taşıyorsa saatlik sayılır", () => {
  localStorage.removeItem("ss:pauseKind");
  localStorage.setItem("ss:pauseUntil", String(NOW + 60_000));
  assert.deepEqual(readPause(NOW), { until: NOW + 60_000, kind: "hour" });
});

test("bozuk/import pause verisi yok sayılır ve temizlenir", () => {
  localStorage.setItem("ss:pauseUntil", "yarın");
  localStorage.setItem("ss:pauseKind", "day");
  assert.deepEqual(readPause(NOW), { until: null, kind: null });
  assert.equal(localStorage.getItem("ss:pauseUntil"), "");
  assert.equal(localStorage.getItem("ss:pauseKind"), "");

  // Geçerli bitiş + tanınmayan tür: eski kayıt gibi saatlik kabul edilir.
  localStorage.setItem("ss:pauseUntil", String(NOW + 60_000));
  localStorage.setItem("ss:pauseKind", "belirsiz");
  assert.deepEqual(readPause(NOW), { until: NOW + 60_000, kind: "hour" });
});

// ---------- bagli profil runtime kapisi (v5.1/F4) ----------

test("bagli profil devralmasi Pro kapisina tabidir, kayitli listeler korunur", () => {
  const chrome = make({ id: "p1", name: "Tarayici", apps: ["chrome.exe"] });
  const code = make({ id: "p2", name: "Kod", apps: ["code.exe"] });
  const profiles = [chrome, code];
  const snapshot = JSON.stringify(profiles);

  assert.equal(boundProfile(false, profiles, "chrome.exe"), null, "free devralmaz");
  assert.equal(boundProfile(false, profiles, "code.exe"), null, "free devralmaz");
  assert.equal(boundProfile(true, profiles, "chrome.exe")?.id, "p1", "pro devralir");
  assert.equal(boundProfile(true, profiles, "code.exe")?.id, "p2");
  assert.equal(boundProfile(true, profiles, null), null);
  assert.equal(boundProfile(true, profiles, "notepad.exe"), null);
  assert.equal(JSON.stringify(profiles), snapshot, "listeler silinmez/degismez");
});

test("free kullanicinin eski fazla bagli uygulamalari silinmez", () => {
  const surplus = make({ apps: ["chrome.exe", "code.exe", "vlc.exe", "spotify.exe"] });
  const profiles = [surplus];
  assert.equal(boundProfile(false, profiles, "vlc.exe"), null);
  assert.deepEqual(profiles[0].apps, ["chrome.exe", "code.exe", "vlc.exe", "spotify.exe"]);
});
