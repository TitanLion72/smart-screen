// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/settings-index.ts — ayar grupları + arama (saf, testli)

   Neden: Ayarlar 12 kart / 307 satır tek sütundu; kullanıcı "gece koruması
   nerede" diye kart kart geziyordu. Beş grup + arama bunu bitirir.

   Arama Türkçe'ye duyarlı: "isik" → "Işık", "gece" → "Gece". NFD
   ayrıştırma + birleşik işaret silme + Türkçe i/ı eşlemesi kullanılır.
   ═══════════════════════════════════════════════════════════════════ */

export interface SettingGroup {
  id: string;
  title: string;
  /** Gruba giren `panel-box` id'leri (sıra görsel sırayla aynı). */
  boxes: string[];
}

/**
 * Gruplar. Kutu id'leri `index.html`'deki gerçek id'lerdir; bir kutu
 * hiçbir grupta yoksa arama onu bulamaz (test bunu yakalar).
 *
 * NOT: `advanced` (details) yedekleme + lisans + hakkında'yı kendi içinde
 * taşır. Lisans'ı ayrı "Pro" grubuna çıkarmak advanced'ın yapısını
 * değiştirmek demek — ayrı bir iş; burada tekrar üretmemek için listeye
 * `advanced` yazılıyor.
 */
export const SETTING_GROUPS: readonly SettingGroup[] = Object.freeze([
  {
    id: "screen",
    title: "Ekran",
    boxes: ["mode-box", "warm-box", "read-box"],
  },
  {
    id: "automation",
    title: "Otomasyon",
    boxes: ["night-box", "apps-box", "break-box", "game-box", "voice-box"],
  },
  {
    id: "look",
    title: "Görünüm",
    boxes: ["appearance-box"],
  },
  {
    id: "system",
    title: "Sistem ve gelişmiş",
    boxes: ["diag-box", "advanced"],
  },
]);

/**
 * Türkçe-duyarlı katlama: küçük harf + diakritik silme + ı/i eşleme.
 *
 * `toLocaleLowerCase("tr")` "I" → "ı" yapar; sonra NFD ile "ş" → "s" + işaret
 * olur. İşaretleri silip `ı`'yı `i`'ye çevirince "Işık" ve "isik" eşleşir.
 */
export function foldTr(s: string): string {
  if (typeof s !== "string") return "";
  return s
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .trim();
}

/**
 * Sorgu, verilen metinlerden birine uyuyor mu?
 *
 * Boş sorgu her şeyi eşler (arama kapalı = tümü görünür).
 */
export function matchSetting(query: string, texts: readonly string[]): boolean {
  const q = foldTr(query);
  if (q === "") return true;
  return texts.some((t) => foldTr(t).includes(q));
}

export interface GroupFilterResult {
  id: string;
  /** Bu grupta eşleşen kutu var mı (grup açık kalmalı mı). */
  any: boolean;
}

/**
 * Sorguya göre hangi gruplar açık kalacak.
 *
 * `map`: grup id → o gruptaki kutuların aranabilir metinleri.
 * Sıra `SETTING_GROUPS` ile aynıdır; grup eksikse atlanır (bozuk veri
 * patlatmaz, o grubu "eşleşmedi" sayar).
 */
export function filterGroups(
  query: string,
  map: Record<string, readonly string[]>,
): GroupFilterResult[] {
  const q = foldTr(query);
  return SETTING_GROUPS.map((g) => {
    const texts = map[g.id];
    if (q === "") return { id: g.id, any: true };
    if (!Array.isArray(texts)) return { id: g.id, any: false };
    return { id: g.id, any: texts.some((t) => foldTr(t).includes(q)) };
  });
}
