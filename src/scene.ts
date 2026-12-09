// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72
/* v5: WebGL sahne katmanı KALDIRILDI.
   Tek kimlik "optik enstrüman" — kadran SVG ile çizilir, kaplama/paralaks
   yok. Bu dosya, main.ts'teki import zincirini bozmamak için bırakıldı ve
   hiçbir şey yapmaz. */

export function initScene(_canvas?: HTMLCanvasElement): void {
  /* no-op: sahne katmanı yok */
}

export function sceneSuspended(): boolean {
  return true;
}
