#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
//
// Sürüm tutarlılığı kapısı. Tek kaynak package.json'dır; diğer kayıtlar
// (npm lock kökü, Cargo manifest/kilit, Tauri yapılandırması, CHANGELOG başlığı)
// aynı sürümü göstermek zorundadır. Eksik ya da okunamayan alan "eşleşti"
// sayılmaz — kapı kapalı kalır.
//
// Kullanım:
//   node tools/check-version.mjs
//   node tools/check-version.mjs --expect 5.1.0
//   node tools/check-version.mjs --tag v5.1.0
//
// GitHub Actions'ta etiket denetimi yalnız GITHUB_REF_TYPE=tag olduğunda
// yapılır; dal adı (GITHUB_REF_NAME) asla etiket sanılmaz.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

function fail(message) {
  failures.push(message);
}

function read(relativePath) {
  try {
    return readFileSync(join(root, relativePath), "utf8");
  } catch (error) {
    fail(`${relativePath} okunamadı (${error.code ?? error.message})`);
    return null;
  }
}

function readJson(relativePath) {
  const text = read(relativePath);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`${relativePath} geçersiz JSON (${error.message})`);
    return null;
  }
}

const args = process.argv.slice(2);

function argValue(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    fail(`${name} için değer yok`);
    return "";
  }
  return value;
}

const packageJson = readJson("package.json");
const expectedRaw = argValue("--expect") || packageJson?.version;
const expected =
  typeof expectedRaw === "string" ? expectedRaw.replace(/^v/, "") : "";

if (!expected) {
  fail("beklenen sürüm yok (package.json sürümü okunamadı)");
}

function check(label, actual) {
  if (typeof actual !== "string" || actual.length === 0) {
    fail(`${label} sürüm alanı yok`);
    return;
  }
  if (actual !== expected) {
    fail(`${label} ${actual} != ${expected}`);
  }
}

if (packageJson) check("package.json", packageJson.version);

const packageLock = readJson("package-lock.json");
if (packageLock) {
  check('package-lock.json', packageLock.version);
  check('package-lock.json packages[""]', packageLock.packages?.[""]?.version);
}

function cargoTomlVersion(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === "[package]");
  if (start === -1) return null;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line.startsWith("[")) break;
    const match = line.match(/^version\s*=\s*"([^"]+)"/);
    if (match) return match[1];
  }
  return null;
}

function cargoLockVersion(text) {
  const match = text.match(
    /name\s*=\s*"smart-screen"\r?\nversion\s*=\s*"([^"]+)"/,
  );
  return match?.[1] ?? null;
}

const cargoToml = read("src-tauri/Cargo.toml");
if (cargoToml !== null) {
  check("src-tauri/Cargo.toml", cargoTomlVersion(cargoToml));
}

const cargoLock = read("src-tauri/Cargo.lock");
if (cargoLock !== null) {
  check("src-tauri/Cargo.lock", cargoLockVersion(cargoLock));
}

const tauriConfig = readJson("src-tauri/tauri.conf.json");
if (tauriConfig) check("src-tauri/tauri.conf.json", tauriConfig.version);

const changelog = read("CHANGELOG.md");
if (changelog !== null) {
  const headings = [...changelog.matchAll(/^##\s+\[([^\]]+)\]/gm)].map(
    (match) => match[1].trim(),
  );
  const latest = headings.find((heading) => heading.toLowerCase() !== "unreleased");
  check("CHANGELOG.md", latest);
}

let tag = argValue("--tag");
if (tag === null && process.env.GITHUB_REF_TYPE === "tag") {
  tag = process.env.GITHUB_REF_NAME ?? "";
}
if (tag) {
  const normalized = tag.replace(/^v/, "");
  if (normalized !== expected) {
    fail(`tag ${tag} != ${expected}`);
  }
}

if (failures.length > 0) {
  for (const message of failures) console.error(message);
  process.exit(1);
}

console.log(
  `sürüm ${expected} tutarlı: package.json, package-lock.json, Cargo.toml, ` +
    `Cargo.lock, tauri.conf.json, CHANGELOG.md${tag ? `, tag ${tag}` : ""}`,
);
