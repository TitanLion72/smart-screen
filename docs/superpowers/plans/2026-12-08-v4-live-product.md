# v4.0 "Canlı Ürün" — Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Uygulamayı "pasif araç"tan "benim için çalışan asistan"a çevirmek: yaptığını söyleyen bir ses, toparlanmış ve aranabilir ayarlar, gerçek bir ilk kullanım akışı, yeniden düşünülmüş profiller ve yüksek özelleştirilebilirlik.

**Architecture:** Beş bağımsız paket. Kararlar DOM'dan ayrı saf modüllerde (`src/voice.ts`, `src/settings-index.ts`, `src/density.ts`) tutulur ve birim test edilir; panel yalnız sonucu basar. Her paket kendi kapısıyla biter.

**Tech Stack:** Tauri v2, vanilla TS, mevcut CSS token sistemi. Yeni npm bağımlılığı yok.

**Spec:** Bu plan, 2026-12-08 tarihli sözlü kararın yazılı hâli (karakter A = "sakin asistan", sıra: ses → ayarlar → ilk kullanım → profiller → cila, + yüksek özelleştirilebilirlik).

## Global Constraints

- **Karakter A — sakin asistan.** Cümleler kısa, aktif, kullanıcının dilinde. Emoji yok. "Ben yaptım" der, "sistem" demez. Sayı uydurulmaz; bilinmiyorsa söylenmez.
- `el(id)` eksik id'de throw eder ve çağıranın `catch`i yutar → yeni id'ler `index.html` + `SOZLESME` bloğu + `qa/run.mjs` üçlüsüne birlikte eklenir.
- CSS katman sırası: `styles.css` → `templates.css`. Şablona özgü kural `templates.css` sonuna yazılır (AGENTS.md notu).
- `templates.css` içinde renk HEX'i yok; renk yalnız `var(--...)` veya `color-mix()`.
- Tüm yeni ayar anahtarları `ss:` önekiyle `localStorage`'a yazılır (yedekleme `collectSettings` ile otomatik kapsar).
- Bildirim gürültüsü yasak: aynı olay türü için 15 dakikada en fazla 1 sistem bildirimi; rutin dakikalık tur asla bildirim üretmez.
- Reduced-motion ve Ayarlar → Animasyonlar kapalıyken hareket yok.
- Her paket sonunda: `npm.cmd test`, `npm.cmd run build`, `cd qa && node run.mjs` PASS.

## Review Focus

1. **Bildirim fırtınası:** oyun aç/kapa 10 kez → 1'den fazla bildirim çıkmamalı. (Task 1, test)
2. **Ayar araması boş sonuç:** hiçbir kart eşleşmezse "bulunamadı" satırı çıkmalı, boş ekran değil. (Task 2, test)
3. **Kamera izni reddedildi:** ilk kullanım akışı kilitlenmemeli; "kamera olmadan da çalışır (saat modu)" deyip devam etmeli. (Task 3)
4. **Profil yok / tek profil:** liste boşken "Henüz profil yok" + "Yeni profil" düğmesi; editör açıkken liste kaybolmamalı. (Task 4)
5. **Yoğunluk sıkı + 760×600:** hiçbir kart taşmamalı; QA bütçe testi geçmeli. (Task 5 + her paket)

---

## Task 1: "Ne yaptım" sesi (`src/voice.ts`)

Pasiflik şikâyetinin asıl çözümü. Karar saf fonksiyonda, DOM ayrı.

**Files:**
- Create: `src/voice.ts`, `src/voice.test.ts`
- Modify: `src/orchestr.ts` (olay noktalarında `void voice(...)`), `src/panels.ts` (hero'da aktivite satırı), `index.html` (satır + ayar kartı), `src/styles.css`, `package.json` (test listesi), `qa/run.mjs` (stub + assert)

**Interfaces:**
- Produces:
  - `type VoiceKind = "brightness" | "theme" | "freeze" | "resume" | "wake" | "monitor" | "warmth"`
  - `interface VoiceEvent { kind: VoiceKind; now: number; detail?: string; from?: number; to?: number }`
  - `shouldNotify(e: VoiceEvent, lastAt: Record<VoiceKind, number>, opts: { enabled: boolean; quiet: boolean }): boolean` — 15 dk kuralı + sessiz mod
  - `say(e: VoiceEvent): { title: string; body: string }` — insan dilinde tek satır
  - `activityLine(e: VoiceEvent): string` — hero için: `"12:04 · parlaklık %38 → %30"`
  - `NOTIFY_GAP_MS = 15 * 60_000`

- [ ] **Step 1: Write the failing test**

```ts
// src/voice.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { say, activityLine, shouldNotify, NOTIFY_GAP_MS } from "./voice.ts";

const none = { brightness: 0, theme: 0, freeze: 0, resume: 0, wake: 0, monitor: 0, warmth: 0 };

test("parlaklık: insan dili, iki yön", () => {
  const down = say({ kind: "brightness", now: 0, from: 38, to: 30 });
  assert.match(down.body, /%38/);
  assert.match(down.body, /%30/);
  assert.match(down.body, /düşürdüm|indirdim/);
  const up = say({ kind: "brightness", now: 0, from: 30, to: 55 });
  assert.match(up.body, /yükselttim|çıkardım/);
});

test("parlaklık: aynı değer için cümle kurmaz", () => {
  const same = say({ kind: "brightness", now: 0, from: 30, to: 30 });
  assert.equal(same.body, "");
});

test("dondurma: hangi uygulama olduğunu söyler", () => {
  const s = say({ kind: "freeze", now: 0, detail: "zen.exe" });
  assert.match(s.body, /zen\.exe/);
  assert.match(s.body, /dokunmuyorum|bıraktım/);
});

test("tema: yeni temayı söyler", () => {
  const s = say({ kind: "theme", now: 0, detail: "ss-dusk" });
  assert.match(s.body, /ss-dusk/);
});

test("boş detail ile çökmemeli", () => {
  for (const k of ["freeze", "theme", "monitor", "warmth"] as const) {
    const s = say({ kind: k, now: 0 });
    assert.ok(typeof s.body === "string");
    assert.equal(s.body.includes("undefined"), false);
  }
});

test("15 dakika kuralı: aynı tür ikinci kez geçmez", () => {
  const ev = { kind: "freeze" as const, now: NOTIFY_GAP_MS + 1000, detail: "zen.exe" };
  const last = { ...none, freeze: 1000 };
  assert.equal(shouldNotify(ev, none, { enabled: true, quiet: false }), true);
  assert.equal(shouldNotify(ev, last, { enabled: true, quiet: false }), false);
  assert.equal(shouldNotify({ ...ev, now: 1000 + NOTIFY_GAP_MS }, last, { enabled: true, quiet: false }), true);
});

test("kapalıyken ve sessizken hiç bildirim yok", () => {
  const ev = { kind: "freeze" as const, now: 99_999, detail: "x" };
  assert.equal(shouldNotify(ev, none, { enabled: false, quiet: false }), false);
  assert.equal(shouldNotify(ev, none, { enabled: true, quiet: true }), false);
});

test("aktivite satırı saat + özet taşır", () => {
  const line = activityLine({ kind: "brightness", now: 0, from: 38, to: 30 });
  assert.match(line, /parlaklık/i);
  assert.match(line, /%38/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/voice.test.ts`
Expected: FAIL — `Cannot find module .../src/voice.ts`

- [ ] **Step 3: Implement `src/voice.ts`**

Cümle kalıpları (karakter A, emoji yok):
- brightness ↓: `"Oda loşladı, parlaklığı %38'den %30'a indirdim."` ↑: `"Oda aydınlandı, parlaklığı %30'dan %55'e çıkardım."`
- theme: `"Tema değişti: ss-dusk."`
- freeze: `"zen.exe önde — ayarlara dokunmuyorum."`
- resume: `"zen.exe kapandı, ayarları geri aldım."`
- wake: `"Uykudan döndüm, ekranı yeniden ayarladım."`
- monitor: `"Monitör değişti: {detail}."`
- warmth: `"Sıcak ton %{detail} — ekran ısındı."`
`say` boş/aynı değerde `body: ""` döner (çağıran bildirim atmaz).

- [ ] **Step 4: Run test to verify it passes** → PASS (8 test)

- [ ] **Step 5: Wire — hero aktivite satırı + sistem bildirimi**

`index.html`: `#hero-explain` bloğunun altına `<div class="hero-activity" id="hero-activity" aria-live="polite"></div>`.
`panels.ts`: `renderActivity(e)` → `"12:04 · parlaklık %38 → %30"`; 8 sn sonra soluklaşır (CSS transition, prefers-reduced-motion'da anında).
`orchestr.ts`: parlaklık yazımı, tema değişimi, dondurma/çözülme, uyanma, monitör değişimi noktalarında `emitVoice({...})` → `S.lastVoice` + `panels.renderActivity` + (ayar açıksa) `sendNotification(say(e))`, `lastNotify[kind]=now`.
`index.html` ayarlar: yeni kart **"Bildirimler"** → `#notify-switch` ("Yaptıklarımı haber ver", varsayılan **açık**), `#notify-quiet` ("Sessiz mod — yalnız uygulamada göster", varsayılan **kapalı**).

- [ ] **Step 6: QA + commit**

`qa/run.mjs`: stub'a `"plugin:notification|is_permission_granted": true`, `"plugin:notification|notify": null` ekle; senaryo: `emitVoice` benzeri yol yerine gerçek tur — `brightness_set` sonrası `#hero-activity` boş olmamalı.
Run: `npm.cmd test && npm.cmd run build && cd qa && node run.mjs`

```bash
git add -A && git commit -m "feat(voice): ne yaptim sesi - hero aktivite satiri + akilli bildirim"
```

---

## Task 2: Ayarlar toparlama + arama (`src/settings-index.ts`)

**Files:** Create `src/settings-index.ts`, `src/settings-index.test.ts`; Modify `index.html` (12 kart → 5 grup), `src/panels.ts` (grup katlama + arama), `src/styles.css`, `package.json`, `qa/run.mjs`

**Interfaces:**
- Produces: `SETTING_GROUPS: {id, title, boxes: string[]}[]` (kutu id'leri), `matchSetting(query: string, texts: string[]): boolean`, `filterGroups(query, map: Record<string,string[]>): {group: string, visible: boolean[]}[]`

Gruplar: **Ekran** (mode-seg, warm-seg, read-btn) · **Otomasyon** (break, game-bright, auto-palette, apps) · **Görünüm** (appearance-box, theme-picker, anim) · **Sistem** (autostart, diag, update) · **Pro** (lic-box)

- [ ] **Step 1: failing test** — `matchSetting` büyük/küçük harf + Türkçe katlama (ı/i, ş/s), boş sorgu = tümü, eşleşme yoksa `visible: false` hepsi; `filterGroups` grup sırasını korur.
- [ ] **Step 2: fail** `node --test src/settings-index.test.ts`
- [ ] **Step 3: implement** — `query.trim()` boşsa hepsi görünür; aksi hâlde `toLocaleLowerCase("tr")` + diakritik normalizasyon (`normalize("NFD").replace(/\p{M}/gu,"")`).
- [ ] **Step 4: pass**
- [ ] **Step 5: wire** — `index.html`: her grup `<details class="settings-group" open>` + `<summary>`; `#settings-search` (`Ctrl+K` odak, `Esc` temizle) + `#settings-empty` ("Eşleşen ayar yok").
- [ ] **Step 6: QA** — arama senaryosu: "gece" yaz → yalnız Otomasyon görünür; "zzz" yaz → `#settings-empty` görünür; temizle → hepsi döner.
- [ ] **Step 7: commit** `feat(settings): bes grup + Ctrl+K arama`

---

## Task 3: İlk kullanım akışı (`src/setup-flow.ts`)

**Files:** Create `src/setup-flow.ts`, `src/setup-flow.test.ts`; Modify `index.html` (`#onboard` 3 adıma çıkar), `src/main.ts`, `src/styles.css`, `qa/run.mjs`

**Interfaces:** `setupStep(state): "welcome" | "camera" | "first-read" | "done"`; `cameraOutcome(granted: boolean, sample: [number,string] | null): {ok: boolean, message: string}`

- [ ] **Step 1: failing test** — `setupStep`: `onboarded=false` → welcome; kamera denenmedi → camera; ölçüm yok → first-read; ikisi de tamam → done. `cameraOutcome(false, null)` → `ok:false` + "Kamera olmadan da çalışır — saat modunda devam ederim."; `cameraOutcome(true,[20,"dim"])` → `ok:true` + ölçüm cümlesi.
- [ ] **Step 2: fail** · **Step 3: implement** · **Step 4: pass**
- [ ] **Step 5: wire** — 3 ekran: (1) "Merhaba — ekranını odanın ışığına uyduracağım" + [Başla], (2) "Kamerayı bir kez deneyeyim" + [İzin ver] / [Kamera olmadan devam], (3) canlı ölçüm sonucu + "Hazır — şu an %38. Kenara çekiliyorum." + [Tamam]. `ss:onboarded=1` yalnız 3. adımda yazılır.
- [ ] **Step 6: QA** — mevcut onboarding senaryosu 3 adıma güncellenir; "atla" yolu da test edilir.
- [ ] **Step 7: commit** `feat(onboarding): uc adimli kurulum - kamera, ilk olcum, hazir`

---

## Task 4: Profiller (`index.html` + `src/panels.ts`)

**Files:** Modify `index.html` (`#page-profiles`), `src/panels.ts` (`renderProfiles`), `src/styles.css`, `qa/run.mjs`

- [ ] **Step 1: wire** — Liste tam genişlik: her kart `ad · mod · kaynak · düzeltme · bağlı uygulama sayısı` + sağda **"Şu an geçerli"** rozeti (aktif profil) + `Düzenle` / `Uygula`. Editör ayrı görünüm: liste gizlenir, üstte "‹ Profillere dön" + kaydet/iptal. Boş liste: "Henüz profil yok" + `Yeni profil`.
- [ ] **Step 2: QA** — mevcut profil senaryoları yeni düzeni bulacak şekilde güncelle; "düzenle → geri" akışı ve boş liste assert'i eklenir.
- [ ] **Step 3: commit** `feat(profiles): tam genislik liste + ayri editor + gecerli rozeti`

---

## Task 5: Özelleştirme + cila (`src/density.ts`)

**Files:** Create `src/density.ts`, `src/density.test.ts`; Modify `index.html` (Görünüm grubuna 3 ayar), `src/panels.ts`, `src/styles.css`, `qa/run.mjs`

**Interfaces:** `densityVars(d: "comfortable" | "compact"): Record<string,string>` → `--sp-3/4/5`, `--panel-gap`; `heroMode(m: "full" | "calm"): {showCurve: boolean, showReadout: boolean}`

- [ ] Step 1 failing test · Step 2 fail · Step 3 implement · Step 4 pass
- [ ] Step 5 wire — **Yoğunluk** (Rahat/Sıkı, `ss:density`), **Ana kart** (Tam/Sade — Sade'de eğri ve okuma gizlenir, yalnız rakam + cümle), **Bildirimler** Task 1'den. Hepsi `document.documentElement.dataset.density/hero` ile CSS'e bağlanır.
- [ ] Step 6: boş durum metinleri tutarlı ("Henüz … yok" + bir eylem), düğme metinleri fiil (`Kaydet`, `Uygula`, `Dene`).
- [ ] Step 7: QA 760×600 sıkı yoğunluk taşma testi · commit `feat(ui): yogunluk, ana kart modu, mikro cila`

---

## Kabul ölçütleri

1. `npm.cmd test` — mevcut 77 + yeni ≥ 20 test, hepsi PASS.
2. `cd qa && node run.mjs` PASS (yeni bildirim/arama/onboarding/profil senaryoları dahil).
3. Oyun aç/kapa 10 kez → en fazla 1 sistem bildirimi (elle doğrulama, log ile).
4. Profiller ekranında 1440×900'de boş alan < %20; düzenle akışı geri dönülebilir.
5. Ayarlar'da `Ctrl+K` + "gece" → yalnız ilgili grup; `Esc` temizler.
6. `npm.cmd run verify` PASS.
