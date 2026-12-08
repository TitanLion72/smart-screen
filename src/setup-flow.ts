// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* ═══════════════════════════════════════════════════════════════════
   src/setup-flow.ts — ilk kullanım akışı (saf, testli)

   Üç adım: tanışma → kamerayı bir kez dene → ilk ölçümü göster.
   Kamera reddedilirse akış kilitlenmez; saat modunda devam eder.
   DOM yok — `panels` çizer, karar burada.
   ═══════════════════════════════════════════════════════════════════ */

export interface SetupState {
  /** `ss:onboarded` — 1 ise akış hiç açılmaz. */
  onboarded: boolean;
  /** Kullanıcı "Başla"ya bastı mı (1. ekran). */
  welcomed?: boolean;
  /** Kamera denendi mi (kabul ya da ret — ikisi de "denendi"). */
  cameraTried?: boolean;
  /** İlk ölçüm alındı mı. */
  gotReading?: boolean;
}

export type SetupStepName = "welcome" | "camera" | "first-read" | "done";

/**
 * Hangi ekran gösterilecek.
 *
 * `onboarded` her şeyi ezer: kurulum bir kez yapılır. Aksi hâlde sıra
 * welcome → camera → first-read → done.
 */
export function setupStep(s: SetupState): SetupStepName {
  if (s.onboarded) return "done";
  if (!s.welcomed) return "welcome";
  if (!s.cameraTried) return "camera";
  if (!s.gotReading) return "first-read";
  return "done";
}

export interface CameraResult {
  ok: boolean;
  message: string;
}

/** Işık düzeyi → gündelik dil. Uydurma sayı yok: backend'in verdiği düzey. */
const LEVEL_TR: Record<string, string> = {
  dark: "karanlık",
  dim: "loş",
  mid: "orta",
  bright: "aydınlık",
  unknown: "belirsiz",
};

/**
 * Kamera denemesinin sonucu.
 *
 * Reddedilirse ya da kare gelmezse `ok:false` + saat modu cümlesi: kullanıcı
 * "peki şimdi ne olacak" diye kalmaz. Değer bozuksa (NaN) çökmez.
 */
export function cameraOutcome(
  granted: boolean,
  sample: readonly [number, string] | null,
): CameraResult {
  if (granted && sample) {
    const [lux, level] = sample;
    if (Number.isFinite(lux) && typeof level === "string") {
      return {
        ok: true,
        message: `Oda ${LEVEL_TR[level] ?? "belirsiz"} — ışık %${Math.round(lux)}.`,
      };
    }
  }
  return {
    ok: false,
    message: "Kamera olmadan da çalışır — saat modunda devam ederim.",
  };
}
