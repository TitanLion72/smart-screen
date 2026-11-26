# Olay Tabanlı Uyanma — Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Parlaklık/tema kararı 60 saniyelik turu beklemesin: ön plan penceresi değişince ~30 ms'de, kanca çalışmazsa ≤1 sn'de, o da olmazsa 60 sn'de uygulanır.

**Architecture:** Üç katmanlı uyanma. (1) `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)` + `WTSRegisterSessionNotification` ayrı bir thread'in mesaj pompasında, olayı `ss:signal` olarak yayar. (2) 1 sn'lik yedek gözcü ucuz sinyalleri (exe, tam ekran, boşta eşiği, kilit) karşılaştırır. (3) Mevcut 60 sn'lik tur garantici taban olarak kalır. Hepsi aynı `tick("olay")` yoluna girer; karar mantığı değişmez.

**Tech Stack:** Rust (windows 0.62.2 crate, `Win32_UI_Accessibility` + `Win32_System_RemoteDesktop`), Tauri v2 `emit`, vanilla TS.

**Spec:** Bu plan, 2026-11-26 tarihli sözlü tasarımın yazıya geçmiş hâlidir (A+B üç katman kararı). Ayrı bir spec dosyası yok; karar gerekçeleri bu planın "Approaches" bölümünde.

## Approaches (neden bu)

| Yol | Gecikme | Kapsam | Reddedilme/Seçilme |
|---|---|---|---|
| Yalnız 60 sn tur (bugün) | ≤60 sn | her şey | Oyun açılınca ilk dakika dokunuyor — asıl şikâyet |
| Sadece hızlı gözcü (A) | ≤1 sn | her şey | Basit ama 30 ms bedava alınabiliyorken 1 sn'de kalmak gereksiz |
| Sadece Win32 kanca (B) | ~30 ms | **yalnız ön plan + kilit** | Boşta eşiği / tam ekran geçişi / monitör olaylarını kaçırır |
| **A + B + 60 sn taban (seçilen)** | 30 ms → 1 sn → 60 sn | her şey | Üç katman birbirinin yedeği; hiçbiri tek başına kritik değil |

## Global Constraints

- Karar mantığına (`decide.rs`, `orchestr.ts` karar yolu) **dokunulmaz**; yalnız *ne zaman* koşacağı değişir.
- Kilit/oyun/video dondurma kuralları aynen korunur — bunlar hızlanır, gevşemez.
- Kamera önbelleği (`CAM_MS`) ve "2 üst üste ölçüm" tema kapısı bozulmaz.
- `prefers-reduced-motion` / `animations` ayarı bu işi etkilemez (bu bir zamanlama değişikliği, görsel değil).
- Yeni npm bağımlılığı yok. Rust tarafında yalnız iki `windows` crate feature'ı eklenir.
- Kanca thread'i **asla bloklanmaz**: içinde ağır iş, kilit, dosya yazımı yok; yalnız `emit`.
- Kanca kurulumu başarısız olursa uygulama **düşmez**; yedek gözcü devralır ve bu loglanır.
- Her olay kaynaklı tick arasında en az `MIN_EVENT_GAP_MS = 5000`; aynı sinyal için `DEBOUNCE_MS = 250`.
- QA: yeni komut eklenirse `qa/*.mjs` stub'ı da güncellenir (bilinmeyen invoke throw eder).

## Review Focus

1. **Alt-Tab fırtınası:** kullanıcı hızla 10 pencere değiştirirse 10 tick koşmamalı — debounce + `MIN_EVENT_GAP_MS` sınırlar. (Task 3, test)
2. **Kanca kurulamazsa** (kısıtlı oturum, politika) ürün sessizce 60 sn'ye düşmemeli; yedek gözcü 1 sn'de devrede olmalı ve log satırı yazılmalı. (Task 2 + Task 4)
3. **Kilit ekranı:** kilitlenince tick kilidi *hemen* görmeli (parlaklık yazmamalı), açılınca parlaklık geri gelmeli. (Task 2, WTS olayı)
4. **Aynı pencerede tam ekran (oyunda Alt+Enter):** ön plan değişmez, kanca susar; yedek gözcü `is_fullscreen` değişimini yakalamalı. (Task 4, test)
5. **Uyku sonrası:** makine uyandığında kanca thread'i hâlâ ayakta mı, olay akmaya devam ediyor mu; `wakeGap` kurtarması bozulmamalı. (Task 5, elle doğrulama)

---

### Task 1: Saf sinyal karşılaştırıcı (`src/signals.ts`)

Yedek gözcünün beyni. DOM yok, saf; test edilebilir.

**Files:**
- Create: `src/signals.ts`
- Test: `src/signals.test.ts`
- Modify: `package.json` (`test` script'ine ekle)

**Interfaces:**
- Produces:
  - `export interface Signal { exe: string | null; fullscreen: boolean; idleBucket: number; locked: boolean }`
  - `export function idleBucket(seconds: number): number` — 600/1800 eşiklerinde 0→1→2
  - `export function signalChanged(prev: Signal | null, next: Signal): boolean`
  - `export const POLL_MS = 1000`
  - `export const MIN_EVENT_GAP_MS = 5000`

- [ ] **Step 1: Write the failing test**

```ts
// src/signals.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { idleBucket, signalChanged, POLL_MS, MIN_EVENT_GAP_MS } from "./signals.ts";

const base = { exe: "zen.exe", fullscreen: false, idleBucket: 0, locked: false };

test("boşta kovası 600/1800 eşiklerinde artar", () => {
  assert.equal(idleBucket(0), 0);
  assert.equal(idleBucket(599), 0);
  assert.equal(idleBucket(600), 1);
  assert.equal(idleBucket(1799), 1);
  assert.equal(idleBucket(1800), 2);
  assert.equal(idleBucket(99999), 2);
  assert.equal(idleBucket(Number.NaN), 0);
});

test("ilk sinyal değişim sayılmaz", () => {
  assert.equal(signalChanged(null, base), false);
});

test("aynı sinyal değişim değil", () => {
  assert.equal(signalChanged(base, { ...base }), false);
});

test("exe, tam ekran, kilit ve boşta kovası değişimi yakalanır", () => {
  assert.equal(signalChanged(base, { ...base, exe: "vlc.exe" }), true);
  assert.equal(signalChanged(base, { ...base, exe: null }), true);
  assert.equal(signalChanged(base, { ...base, fullscreen: true }), true);
  assert.equal(signalChanged(base, { ...base, locked: true }), true);
  assert.equal(signalChanged(base, { ...base, idleBucket: 1 }), true);
});

test("sabitler", () => {
  assert.equal(POLL_MS, 1000);
  assert.equal(MIN_EVENT_GAP_MS, 5000);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/signals.test.ts`
Expected: FAIL — `Cannot find module .../src/signals.ts`

- [ ] **Step 3: Implement `src/signals.ts`**

`idleBucket` = 0 (`<600`), 1 (`<1800`), 2 (üstü); NaN → 0. `signalChanged` alanları **tek tek** karşılaştırır (nesne referansı değil — yeni nesne her saniye geliyor). `prev === null` → `false` (ilk gözlem tick tetiklemez; açılış tick'i zaten var).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test src/signals.test.ts`
Expected: PASS (5 test)

- [ ] **Step 5: Wire into `npm test` and commit**

`package.json`: `"test": "node --test src/engine.test.ts src/store.test.ts src/explain.test.ts src/signals.test.ts"`

```bash
git add src/signals.ts src/signals.test.ts package.json
git commit -m "feat(signals): saf sinyal karsilastirici (yedek gozcu beyni)"
```

---

### Task 2: Win32 olay kancası (`src-tauri/src/watch.rs`)

**Files:**
- Create: `src-tauri/src/watch.rs`
- Modify: `src-tauri/src/main.rs` veya `lib.rs` (modül bildirimi — `lib.rs`'te `mod watch;`)
- Modify: `src-tauri/Cargo.toml` (iki feature)

**Interfaces:**
- Consumes: `tauri::AppHandle`
- Produces:
  - `pub fn spawn(app: AppHandle) -> bool` — kancayı kurar, thread başlatır; kurulum başarılıysa `true`
  - `pub const SIGNAL_EVENT: &str = "ss:signal"`
  - `pub const DEBOUNCE_MS: u64 = 250`
  - Payload: `{ "kind": "foreground" | "session" }`

- [ ] **Step 1: Cargo feature'ları ekle**

`src-tauri/Cargo.toml` içindeki `windows = { ... features = [...] }` listesine ekle:
`"Win32_UI_Accessibility"`, `"Win32_System_RemoteDesktop"`

Doğrula: `cd src-tauri && cargo check 2>&1 | Select-Object -Last 3` → `Finished`

- [ ] **Step 2: `watch.rs` yaz**

Zorunlu davranışlar (implementer'ın karar vermemesi gerekenler):
- Ayrı `std::thread`; içinde `GetMessageW`/`DispatchMessageW` döngüsü.
- `SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZEEND, None, Some(cb), 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS)`.
- `WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION)` — `WM_WTSSESSION_CHANGE` + `WTS_SESSION_LOCK`/`WTS_SESSION_UNLOCK` için.
- Bir `CreateWindowExW` ile gizli mesaj penceresi (WTS bildirimi için HWND şart).
- Debounce: `Instant` ile, olay geldiğinde son emit'ten `DEBOUNCE_MS` geçmediyse yut.
- `emit(SIGNAL_EVENT, json!({"kind": ...}))`.
- Çıkışta `UnhookWinEvent` + `WTSUnRegisterSessionNotification` — `WM_QUIT` üzerine.
- Hata yolu: kurulum başarısızsa `log_setup_error` benzeri bir log satırı + `false` dön (panik yok).

- [ ] **Step 3: Birim testi — debounce kararı saf fonksiyona çıkarılsın**

`watch.rs` içinde:
```rust
/// Debounce kararı: son emit'ten `DEBOUNCE_MS` geçtiyse `true`.
pub fn should_emit(last: Option<Instant>, now: Instant) -> bool
```
Test (aynı dosyada `#[cfg(test)]`): `should_emit(None, now) == true`; `should_emit(Some(now - 100ms), now) == false`; `should_emit(Some(now - 300ms), now) == true`.

- [ ] **Step 4: Testleri koş**

Run: `cd src-tauri && cargo test watch 2>&1 | Select-String "test result"`
Expected: 3 test PASS

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/watch.rs src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "feat(watch): Win32 olay kancasi (on plan + oturum kilidi)"
```

---

### Task 3: Frontend — olayı tick'e bağla (`src/main.ts`)

**Files:**
- Modify: `src/main.ts`

**Interfaces:**
- Consumes: `ss:signal` olayı (Task 2), `O.tick(reason)`, `MIN_EVENT_GAP_MS` (Task 1)
- Produces: olay başına en fazla bir tick; `reason === "olay"`

- [ ] **Step 1: Dinleyiciyi ekle**

`main.ts`'te mevcut `listen("ss:action", ...)` bloğunun yanına:

```ts
// v3.8: olay tabanlı uyanma. Ön plan penceresi ya da oturum kilidi değiştiğinde
// 60 sn'lik turu beklemeden karar ver.
let lastEventTick = 0;
void listen<{ kind: string }>("ss:signal", (ev) => {
  const now = Date.now();
  if (now - lastEventTick < MIN_EVENT_GAP_MS) return;
  lastEventTick = now;
  // Kilit KALKTIĞINDA parlaklık geri gelmeli; bu yüzden kilit/duraklatma
  // sırasında da tick koşar — karar yolunun kendisi zaten yazmayı engelliyor.
  void O.tick("olay");
  void O.refreshMonitorList();
  void ev.payload?.kind; // teşhis: hangi sinyal geldi (davranışı değiştirmez)
});
```

Not: `ev.payload?.kind` loglanır (teşhis için), davranış aynıdır.

- [ ] **Step 2: `MIN_EVENT_GAP_MS` import et** — `src/signals.ts`'ten.

- [ ] **Step 3: Derleme**

Run: `npm.cmd run build`
Expected: `✓ built in ...`, hata yok

- [ ] **Step 4: Commit**

```bash
git add src/main.ts
git commit -m "feat(ui): ss:signal olayini ticke bagla (>=5s ara)"
```

---

### Task 4: Yedek gözcü (1 sn) — `src/main.ts` + saf mantık

Kanca ölürse ya da hiç kurulamazsa ürün 60 sn'ye düşmesin.

**Files:**
- Modify: `src/main.ts`
- Modify: `qa/run.mjs` (yeni komut yoksa dokunma; `foreground_exe`/`is_fullscreen`/`idle_seconds` zaten var — doğrula)

**Interfaces:**
- Consumes: `signalChanged`, `idleBucket`, `POLL_MS` (Task 1)
- Produces: yedek gözcü; kanca varsa bile çalışır (kapanmaz)

- [ ] **Step 1: Gözcüyü ekle**

```ts
// v3.8 yedek gözcü: 1 sn'de bir üç ucuz çağrı. Kanca çalışsa bile durmaz —
// kanca sessizce ölürse ürün 60 sn'ye düşmesin.
let lastSignal: Signal | null = null;
window.setInterval(() => {
  void (async () => {
    const [exe, full, idle] = await Promise.all([
      invoke<string | null>("foreground_exe").catch(() => null),
      invoke<boolean>("is_fullscreen").catch(() => false),
      invoke<number>("idle_seconds").catch(() => 0),
    ]);
    const next: Signal = {
      exe: exe ?? null,
      fullscreen: full,
      idleBucket: idleBucket(idle),
      locked: (exe ?? "").toLowerCase() === "lockapp.exe",
    };
    if (signalChanged(lastSignal, next)) {
      void O.tick("olay");
      void O.refreshMonitorList();
    }
    lastSignal = next;
  })();
}, POLL_MS);
```

- [ ] **Step 2: QA stub'ını doğrula**

Run: `Select-String -Path qa/run.mjs -Pattern 'foreground_exe|is_fullscreen|idle_seconds'`
Expected: üçü de var (varsa dokunma)

- [ ] **Step 3: Derleme + davranış kanıtı**

Run: `npm.cmd run build` → PASS
Run: `cd qa && node run.mjs` → `SONUC: PASS`

- [ ] **Step 4: Commit**

```bash
git add src/main.ts
git commit -m "feat(ui): 1sn yedek gozcu - kanca olurse urun 60s'ye dusmez"
```

---

### Task 5: Kancayı başlat + logla + elle doğrula

**Files:**
- Modify: `src-tauri/src/lib.rs` (setup sonunda `watch::spawn`)
- Modify: `HANDOFF.md`, `CHANGELOG.md`, `ROADMAP.md`

- [ ] **Step 1: `setup` içinde başlat**

`register_brightness_shortcuts(app.handle());` satırından sonra:

```rust
// v3.8: olay tabanlı uyanma. Kanca kurulamazsa uygulama düşmez;
// frontend'teki 1 sn'lik yedek gözcü devralır.
if !watch::spawn(app.handle().clone()) {
    log_setup_error("olay kancası kurulamadı — yedek gözcü (1 sn) devrede");
}
```

- [ ] **Step 2: Derle ve testleri koş**

Run: `cd src-tauri && cargo test 2>&1 | Select-String "^test result"`
Expected: 331+ test PASS

Run: `cd src-tauri && cargo clippy --all-targets -- -D warnings 2>&1 | Select-Object -Last 2`
Expected: temiz

- [ ] **Step 3: Elle doğrulama (asıl kanıt)**

Uygulamayı `--remote-debugging-port` ile aç, sonra:
1. Alt-Tab ile başka pencereye geç → `smart-screen.log`'da o turda `note=...` satırı **60 sn beklemeden** düşmeli.
2. Oyuna/video oynatıcıya geç → dondurma satırı anında.
3. Ekranı kilitle (Win+L), aç → `ekran kilitli` ve dönüşte normal satır.
4. Ölçüm: iki log satırı arasındaki fark ≤2 sn olmalı (olay kaynaklı).

- [ ] **Step 4: Dokümanlar**

`CHANGELOG.md` `[3.8.0]`; `HANDOFF.md` yeni tur + dersler; `ROADMAP.md` maddesi.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/lib.rs HANDOFF.md CHANGELOG.md ROADMAP.md
git commit -m "feat: v3.8.0 - olay tabanli uyanma (30ms olay, 1sn yedek, 60sn taban)"
```

---

## Kabul ölçütleri

1. `node --test src/signals.test.ts` PASS; `npm test` toplam test sayısı artmış.
2. `cargo test` PASS (331+), clippy/fmt temiz.
3. `qa/run.mjs` PASS.
4. **Canlı kanıt:** Alt-Tab sonrası log satırı ≤2 sn içinde; kilit/unlock'ta tick anında.
5. Kanca devre dışı bırakıldığında (test amaçlı `spawn` false dönecek şekilde) yedek gözcü tick'i ≤1,5 sn'de tetikliyor.
6. Karar mantığı değişmedi: `decide.rs` ve `orchestr.ts` karar yolu diff'te yok.
