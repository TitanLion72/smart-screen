// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/density.ts — yoğunluk ve ana kart modu (saf, testli)

   Yoğunluk `--sp-3/4/5`, `--panel-gap` boşluklarını belirler.
   Kadran görünümünü `styles.css`, panels'in yazdığı `html[data-hero]`
   ile ayarlar: Sade'de uygulanan değer ve kısa durum kalır.
   ═══════════════════════════════════════════════════════════════════ */

export type Density = "comfortable" | "compact";
export type HeroMode = "full" | "calm";

/**
 * Yoğunluğa göre boşluk değişkenleri.
 *
 * "Rahat" mevcut değerlerle aynı: ayarı hiç açmamış kullanıcı fark görmez.
 * "Sıkı" 760×600 gibi küçük pencerede taşmayı bitirir.
 */
export function densityVars(d: Density): Record<string, string> {
  if (d === "compact") {
    return {
      "--sp-3": "7px",
      "--sp-4": "9px",
      "--sp-5": "12px",
      "--panel-gap": "8px",
    };
  }
  return {
    "--sp-3": "10px",
    "--sp-4": "14px",
    "--sp-5": "20px",
    "--panel-gap": "12px",
  };
}

export interface HeroVisibility {
  showCurve: boolean;
  showReadout: boolean;
}

/**
 * Eski ana kartın ayrıntı bayrakları; kadranın görünürlüğünü CSS yönetir.
 */
export function heroMode(m: HeroMode): HeroVisibility {
  if (m === "calm") return { showCurve: false, showReadout: false };
  return { showCurve: true, showReadout: true };
}
