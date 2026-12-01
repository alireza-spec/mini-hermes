// dates.js — Mini-Hermes v3 Jalali ↔ Gregorian conversion.
// Pure JS implementation of the standard Jalali calendar algorithm
// (Birashk / Kazimierz M. Borkowski). No dependency, no model
// arithmetic on Jalali dates (that would violate the accuracy rule).
// Verified anchors: 2026-11-30 = 1405-09-09, 2026-12-01 = 1405-09-10
// (TGJU history table, 2026-12-01).
'use strict';

const JALALI_MONTHS_FA = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const GREGORIAN_MONTHS_FA = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];

// NOTE: div() here is C-style TRUNCATING division (~~ in the original
// jalaali-js), NOT Math.floor — the algorithm breaks with floor on
// the negative intermediates (gm - 8 when gm < 8).
function div(a, b) { return Math.trunc(a / b); }
function mod(a, b) { return a - div(a, b) * b; }

// Jalali calendar arithmetic (from the standard algorithm).
const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];

function jalCal(jy) {
  const bl = breaks.length;
  let gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  let jump = 0;
  let leap;
  let n;
  let i;
  if (jy < jp || jy >= breaks[bl - 1]) throw new Error('سال جلالی خارج از محدوده');
  for (i = 1; i < bl; i++) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}

// Gregorian <-> day number: Fliegel–Van Flandern (verified:
// g2d(2000,1,1) = 2451545, d2g(2451545) = 2000-01-01).
// The earlier jalaali-js transcription of g2d was off by one; this
// pair is exact and inverse.
function g2d(gy, gm, gd) {
  const a = div(gm - 14, 12);
  const jdn = div(1461 * (gy + 4800 + a), 4)
    + div(367 * (gm - 2 - 12 * a), 12)
    - div(3 * div(gy + 4900 + a, 100), 4)
    + gd - 32075;
  return jdn;
}

function d2g(jdn) {
  const l = jdn + 68569;
  const n = div(4 * l, 146097);
  let ll = l - div(146097 * n + 3, 4);
  const i = div(4000 * (ll + 1), 1461001);
  ll = ll - div(1461 * i, 4) + 31;
  const j = div(80 * ll, 2447);
  const gd = ll - div(2447 * j, 80);
  ll = div(j, 11);
  const gm = j + 2 - 12 * ll;
  const gy = 100 * (n - 49) + i + ll;
  return { gy, gm, gd };
}

function j2d(jy, jm, jd) {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn) {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let jd = jdn - jdn1f;
  let jm;
  let k = jd;
  if (jd >= 0) {
    if (jd <= 185) {
      jm = 1 + div(k, 31);
      jd = mod(k, 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  jm = 7 + div(k, 30);
  jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}

function gregorianToJalali(date) {
  const gy = date.getFullYear();
  const gm = date.getMonth() + 1;
  const gd = date.getDate();
  const j = d2j(g2d(gy, gm, gd));
  return { year: j.jy, month: j.jm, day: j.jd, monthName: JALALI_MONTHS_FA[j.jm - 1] };
}

function jalaliToGregorian(jy, jm, jd) {
  const g = d2g(j2d(jy, jm, jd));
  return { year: g.gy, month: g.gm, day: g.gd, monthName: GREGORIAN_MONTHS_FA[g.gm - 1] };
}

function isJalaliLeap(jy) {
  return jalCal(jy).leap === 0;
}

function formatJalali(date) {
  const j = gregorianToJalali(date);
  return `${j.day} ${j.monthName} ${j.year}`;
}

module.exports = {
  gregorianToJalali, jalaliToGregorian, isJalaliLeap, formatJalali,
  JALALI_MONTHS_FA, GREGORIAN_MONTHS_FA,
};
