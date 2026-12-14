// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 TitanLion72

import { minuteOfDay, nowReading } from "./curve.js";

const controls = document.getElementById("sim-controls");
const slider = document.getElementById("sim-time");
const reset = document.getElementById("sim-reset");
const time = document.getElementById("now-time");
const warmth = document.getElementById("now-warmth");
const kelvin = document.getElementById("now-kelvin");
const dot = document.getElementById("stops-dot");
const turkish = document.documentElement.lang === "tr";
let followsClock = true;

function showMinute(minute) {
  const { applied, kelvin: temperature } = nowReading(minute);
  const hour = String(Math.floor(minute / 60)).padStart(2, "0");
  const mins = String(minute % 60).padStart(2, "0");
  const clock = `${hour}:${mins}`;

  slider.value = String(minute);
  slider.setAttribute("aria-valuetext", clock);
  time.textContent = clock;
  warmth.textContent = turkish ? `%${applied}` : `${applied}%`;
  kelvin.textContent = `${temperature} K`;
  dot.setAttribute("cx", String(minute / 1440 * 1200));
  dot.setAttribute("cy", String(120 - applied / 100 * 112));
}

function showLocalTime() {
  const now = new Date();
  showMinute(minuteOfDay(now.getHours(), now.getMinutes()));
}

slider.addEventListener("input", () => {
  followsClock = false;
  showMinute(slider.valueAsNumber);
});

reset.addEventListener("click", () => {
  followsClock = true;
  showLocalTime();
  slider.focus();
});

showLocalTime();
controls.hidden = false;
window.setInterval(() => {
  if (followsClock) showLocalTime();
}, 60_000);
