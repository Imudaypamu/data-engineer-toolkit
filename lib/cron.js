/* Cron engine (Unix, Quartz, AWS EventBridge cron() / rate()). */
(function (root) {
  'use strict';
/**
 * Cron engine: Unix (5 fields), Quartz / Spring (6-7 fields with seconds, ?, L, W, #),
 * AWS EventBridge `cron(m h dom mon dow yr)` and `rate(n unit)`, plus @macros.
 * parse() -> { kind, fields, describe, next(n, from, tz) }
 */

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MACROS = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' };
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

class CronError extends Error {}

function parseField(src, min, max, names, opts = {}) {
  const f = { src, any: src === '*' || src === '?', values: new Set(), last: false, lastOffset: 0, weekday: null, nth: null, lastDow: null, lastWeekday: false };
  if (src === '?') { if (!opts.allowQ) throw new CronError(`'?' is only allowed in day-of-month / day-of-week`); f.question = true; return f; }
  for (const part of src.split(',')) {
    if (!part) throw new CronError(`Empty list item in "${src}"`);
    let m;
    if (opts.dom && (m = part.match(/^L(-(\d+))?$/))) { f.last = true; f.lastOffset = m[2] ? +m[2] : 0; continue; }
    if (opts.dom && part === 'LW') { f.lastWeekday = true; continue; }
    if (opts.dom && (m = part.match(/^(\d+)W$/))) { f.weekday = +m[1]; if (f.weekday < 1 || f.weekday > 31) throw new CronError(`Invalid day ${m[1]}W`); continue; }
    if (opts.dow && (m = part.match(/^([0-7A-Z]+)#([1-5])$/i))) { f.nth = { day: num(m[1], names, opts) % 7, n: +m[2] }; continue; }
    if (opts.dow && (m = part.match(/^([0-7A-Z]+)L$/i))) { f.lastDow = num(m[1], names, opts) % 7; continue; }
    if (opts.dow && part === 'L') { f.values.add(6); continue; }
    const [range, stepS] = part.split('/');
    const step = stepS === undefined ? 1 : +stepS;
    if (!Number.isInteger(step) || step < 1) throw new CronError(`Invalid step "/${stepS}"`);
    let lo; let hi;
    if (range === '*') { lo = min; hi = max; }
    else if (range.includes('-')) { const [a, b] = range.split('-'); lo = num(a, names, opts); hi = num(b, names, opts); }
    else { lo = num(range, names, opts); hi = stepS !== undefined ? max : lo; }
    if (lo < min || hi > max || lo > hi && !opts.dow) throw new CronError(`Value out of range in "${part}" (allowed ${min}-${max})`);
    if (lo > hi) { for (let v = lo; v <= max; v += step) f.values.add(v); for (let v = min; v <= hi; v += step) f.values.add(v); }
    else for (let v = lo; v <= hi; v += step) f.values.add(opts.dow ? v % 7 : v);
  }
  if (f.values.size === max - min + 1 || (opts.dow && f.values.size === 7)) f.any = f.any || src.startsWith('*');
  return f;
}

function num(s, names, opts) {
  const u = String(s).toUpperCase();
  if (names) { const i = names.indexOf(u); if (i >= 0) return i + (opts.namesBase || 0) - (opts.dowOffset || 0); }
  if (!/^\d+$/.test(u)) throw new CronError(`Invalid value "${s}"`);
  let v = +u;
  if (opts.dowOffset) v -= opts.dowOffset; // Quartz/AWS: 1=SUN
  return v;
}

/** Detect dialect and parse. */
function parse(expr, opts = {}) {
  let src = String(expr || '').trim();
  if (!src) throw new CronError('Empty expression');
  let kind = opts.dialect || 'auto';
  let m = src.match(/^rate\(\s*(\d+)\s+(minutes?|hours?|days?)\s*\)$/i);
  if (m) return rateSchedule(+m[1], m[2].toLowerCase(), src);
  if ((m = src.match(/^cron\((.*)\)$/i))) { src = m[1].trim(); kind = 'eventbridge'; }
  if (MACROS[src.toLowerCase()]) { src = MACROS[src.toLowerCase()]; kind = 'unix'; }
  const parts = src.split(/\s+/);
  if (kind === 'auto') {
    if (parts.length === 5) kind = 'unix';
    else if (parts.length === 6 && parts[3] !== '?' && parts[5] !== '?' && (parts[2] === '?' || parts[4] === '?')) kind = 'eventbridge';
    else kind = 'quartz';
  }
  let sec = '0'; let min; let hour; let dom; let mon; let dow; let year = '*';
  if (kind === 'unix') { if (parts.length !== 5) throw new CronError(`Unix cron needs 5 fields (minute hour day month weekday), got ${parts.length}`); [min, hour, dom, mon, dow] = parts; }
  else if (kind === 'eventbridge') {
    if (parts.length !== 6) throw new CronError(`EventBridge cron needs 6 fields (minutes hours day-of-month month day-of-week year), got ${parts.length}`);
    [min, hour, dom, mon, dow, year] = parts;
    if (!(dom === '?' || dow === '?')) throw new CronError('EventBridge: one of day-of-month or day-of-week must be "?"');
  } else {
    if (parts.length < 6 || parts.length > 7) throw new CronError(`Quartz cron needs 6 or 7 fields (second minute hour day month weekday [year]), got ${parts.length}`);
    [sec, min, hour, dom, mon, dow] = parts; if (parts[6]) year = parts[6];
    if (dom !== '?' && dow !== '?' && !(dom === '*' && dow === '*')) throw new CronError('Quartz: one of day-of-month or day-of-week must be "?"');
  }
  const dowOpts = kind === 'unix' ? { dow: true } : { dow: true, dowOffset: 1, namesBase: 1 };
  const fields = {
    second: parseField(sec, 0, 59),
    minute: parseField(min, 0, 59),
    hour: parseField(hour, 0, 23),
    dom: parseField(dom, 1, 31, null, { dom: true, allowQ: kind !== 'unix' }),
    month: parseField(mon, 1, 12, MONTHS, { namesBase: 1 }),
    dow: parseField(dow, 0, kind === 'unix' ? 7 : 6, DAYS, { ...dowOpts, allowQ: kind !== 'unix' }),
    year: parseField(year, 1970, 2199)
  };
  const sched = { kind, expr: String(expr).trim(), fields, parts: { sec, min, hour, dom, mon, dow, year } };
  sched.describe = () => describe(sched);
  sched.next = (n, from, tz) => nextRuns(sched, n, from, tz);
  sched.matches = (d, tz) => matches(sched, wallParts(d, tz));
  return sched;
}

function rateSchedule(n, unit, src) {
  if (n < 1) throw new CronError('rate() value must be >= 1');
  if (n === 1 && /s$/.test(unit)) throw new CronError(`Use singular unit for rate(1 ${unit.replace(/s$/, '')})`);
  if (n > 1 && !/s$/.test(unit)) throw new CronError(`Use plural unit: rate(${n} ${unit}s)`);
  const ms = n * ({ minute: 60e3, hour: 3600e3, day: 86400e3 })[unit.replace(/s$/, '')];
  return { kind: 'rate', expr: src, intervalMs: ms, describe: () => `Every ${n === 1 ? '' : n + ' '}${unit.replace(/s$/, '')}${n === 1 ? '' : 's'} (from when the rule is created)`, next: (k, from) => { const out = []; let t = Math.ceil((from ? +new Date(from) : Date.now()) / 60000) * 60000; for (let i = 0; i < k; i++) { t += i ? ms : 0; out.push(new Date(t)); } return out; }, matches: () => true };
}

// ---------------------------------------------------------------- time zones
const dtfCache = new Map();
function wallParts(date, tz) {
  if (!tz || tz === 'UTC') { const d = new Date(date); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), dow: d.getUTCDay() }; }
  if (tz === 'local') { const d = new Date(date); return { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), s: d.getSeconds(), dow: d.getDay() }; }
  let f = dtfCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' }); dtfCache.set(tz, f); }
  const o = {}; for (const p of f.formatToParts(new Date(date))) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second, dow: DAYS.indexOf(o.weekday.toUpperCase().slice(0, 3)) };
}
function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
function dowOf(y, m, d) { return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }

function domMatch(f, w) {
  const dim = daysInMonth(w.y, w.mo);
  if (f.last && w.d === dim - f.lastOffset) return true;
  if (f.lastWeekday) { let d = dim; while ([0, 6].includes(dowOf(w.y, w.mo, d))) d--; if (w.d === d) return true; }
  if (f.weekday) {
    let t = Math.min(f.weekday, dim); const dw = dowOf(w.y, w.mo, t);
    if (dw === 6) t = t === 1 ? 3 : t - 1; else if (dw === 0) t = t === dim ? t - 2 : t + 1;
    if (w.d === t) return true;
  }
  return f.values.has(w.d);
}
function dowMatch(f, w) {
  if (f.nth && w.dow === f.nth.day && Math.ceil(w.d / 7) === f.nth.n) return true;
  if (f.lastDow !== null && w.dow === f.lastDow && w.d + 7 > daysInMonth(w.y, w.mo)) return true;
  return f.values.has(w.dow);
}
function dayMatch(s, w) {
  const { dom, dow } = s.fields;
  if (dom.question) return dowMatch(dow, w);
  if (dow.question) return domMatch(dom, w);
  const domStar = dom.src === '*'; const dowStar = dow.src === '*';
  if (s.kind === 'unix' && !domStar && !dowStar) return domMatch(dom, w) || dowMatch(dow, w); // Vixie cron OR semantics
  return (domStar || domMatch(dom, w)) && (dowStar || dowMatch(dow, w));
}
function matches(s, w) {
  const F = s.fields;
  return F.second.values.has(w.s) && F.minute.values.has(w.mi) && F.hour.values.has(w.h) && F.month.values.has(w.mo) && (F.year.any || F.year.values.has(w.y)) && dayMatch(s, w);
}

/** Next n run times (Date objects, absolute instants) in tz ('UTC', 'local' or IANA). */
function nextRuns(s, n = 10, from, tz = 'UTC') {
  const out = [];
  const hasSec = !(s.fields.second.values.size === 1 && s.fields.second.values.has(0));
  const step = hasSec ? 1000 : 60000;
  let t = Math.floor(((from ? +new Date(from) : Date.now()) + step) / step) * step;
  const limit = t + 1000 * 86400e3 * 5; // 5000 days
  let guard = 0;
  while (out.length < n && t < limit && guard++ < 3e6) {
    const w = wallParts(t, tz);
    if (!s.fields.month.values.has(w.mo) || !(s.fields.year.any || s.fields.year.values.has(w.y)) || !dayMatch(s, w)) {
      // jump to next local midnight (approx: +1h steps keep DST-safe)
      t += (24 - w.h) * 3600e3 - w.mi * 60e3 - w.s * 1000; continue;
    }
    if (!s.fields.hour.values.has(w.h)) { t += 3600e3 - w.mi * 60e3 - w.s * 1000; continue; }
    if (!s.fields.minute.values.has(w.mi)) { t += 60e3 - w.s * 1000; continue; }
    if (matches(s, w)) out.push(new Date(t));
    t += step;
  }
  return out;
}

// ---------------------------------------------------------------- English description
function listText(f, names, fmt) {
  const v = [...f.values].sort((a, b) => a - b);
  return v.map((x) => (names ? names[x] : fmt ? fmt(x) : x)).join(', ').replace(/, ([^,]*)$/, ' and $1');
}
function stepOf(src) { const m = String(src).match(/^(\*|\d+)\/(\d+)$/); return m ? { start: m[1] === '*' ? 0 : +m[1], step: +m[2] } : null; }
function pad(n) { return String(n).padStart(2, '0'); }

function describe(s) {
  const F = s.fields; const P = s.parts; const bits = [];
  const secAll = F.second.values.size === 60;
  const minAll = F.minute.values.size === 60; const hourAll = F.hour.values.size === 24;
  if (s.kind === 'quartz' && P.sec !== '0') bits.push(secAll ? 'every second' : stepOf(P.sec) ? `every ${stepOf(P.sec).step} seconds` : `at second ${listText(F.second)}`);
  if (F.minute.values.size === 1 && F.hour.values.size <= 6 && !stepOf(P.hour) && !hourAll) {
    const m = [...F.minute.values][0];
    bits.push('at ' + [...F.hour.values].sort((a, b) => a - b).map((hh) => `${pad(hh)}:${pad(m)}`).join(', ').replace(/, ([^,]*)$/, ' and $1'));
  } else {
    if (minAll) bits.push('every minute');
    else if (stepOf(P.min)) bits.push(`every ${stepOf(P.min).step} minutes${stepOf(P.min).start ? ' starting at minute ' + stepOf(P.min).start : ''}`);
    else if (F.minute.values.size === 1 && hourAll) bits.push(`at minute ${[...F.minute.values][0]} past every hour`);
    else bits.push(`at minute ${listText(F.minute)}`);
    if (!hourAll && !(F.minute.values.size === 1 && hourAll)) {
      const hs = [...F.hour.values].sort((a, b) => a - b);
      if (stepOf(P.hour)) bits.push(`every ${stepOf(P.hour).step} hours`);
      else if (/^\d+-\d+$/.test(P.hour)) bits.push(`between ${pad(hs[0])}:00 and ${pad(hs[hs.length - 1])}:59`);
      else bits.push(`past hour ${listText(F.hour, null, pad)}`);
    }
  }
  const domS = P.dom; const dowS = P.dow;
  if (F.dom.last) bits.push(F.dom.lastOffset ? `${F.dom.lastOffset} days before the last day of the month` : 'on the last day of the month');
  else if (F.dom.lastWeekday) bits.push('on the last weekday of the month');
  else if (F.dom.weekday) bits.push(`on the weekday nearest day ${F.dom.weekday}`);
  else if (domS !== '*' && domS !== '?') bits.push(stepOf(domS) ? `every ${stepOf(domS).step} days` : `on day ${listText(F.dom)} of the month`);
  if (F.dow.nth) bits.push(`on the ${['first', 'second', 'third', 'fourth', 'fifth'][F.dow.nth.n - 1]} ${DAY_NAMES[F.dow.nth.day]}`);
  else if (F.dow.lastDow !== null) bits.push(`on the last ${DAY_NAMES[F.dow.lastDow]}`);
  else if (dowS !== '*' && dowS !== '?') {
    const v = [...F.dow.values].sort((a, b) => a - b);
    bits.push(v.join() === '1,2,3,4,5' ? 'on weekdays' : v.join() === '0,6' ? 'on weekends' : `${domS !== '*' && domS !== '?' && s.kind === 'unix' ? 'or ' : ''}on ${listText(F.dow, DAY_NAMES)}`);
  }
  if (P.mon !== '*') bits.push(`in ${listText(F.month, [null].concat(MONTH_NAMES))}`);
  if (P.year && P.year !== '*') bits.push(`in ${listText(F.year)}`);
  const txt = bits.join(', ');
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

/** Translate to other dialects. */
function convert(s) {
  if (s.kind === 'rate') return { eventbridge: s.expr };
  const P = s.parts;
  const toQ = (v) => v.replace(/\d+/g, (d) => String((+d % 7) + 1)); // unix dow 0-6 -> quartz 1-7
  const toU = (v) => v.replace(/\d+/g, (d) => String((+d - 1) % 7));
  const dowQ = s.kind === 'unix' ? (P.dow === '*' ? '?' : toQ(P.dow)) : P.dow;
  const domQ = s.kind === 'unix' ? (P.dow !== '*' && P.dom === '*' ? '?' : P.dom) : P.dom;
  const fixQ = (dom, dow) => (dom !== '?' && dow !== '?') ? [dom, '?'] : [dom, dow];
  const [qd, qw] = fixQ(domQ, dowQ);
  const unixDow = s.kind === 'unix' ? P.dow : P.dow === '?' ? '*' : /[#L]/.test(P.dow) ? null : toU(P.dow);
  const unixDom = P.dom === '?' ? '*' : /[LW]/.test(P.dom) ? null : P.dom;
  return {
    unix: unixDow !== null && unixDom !== null && (P.sec === '0' || P.sec === undefined) ? `${P.min} ${P.hour} ${unixDom} ${P.mon} ${unixDow}` : null,
    quartz: `${P.sec || '0'} ${P.min} ${P.hour} ${qd} ${P.mon} ${qw}${P.year && P.year !== '*' ? ' ' + P.year : ''}`,
    eventbridge: P.sec === '0' || !P.sec ? `cron(${P.min} ${P.hour} ${qd} ${P.mon} ${qw} ${P.year || '*'})` : null
  };
}

/** Lint: risky or surprising schedules. */
function lint(s) {
  const out = [];
  if (s.kind === 'rate') { if (s.intervalMs < 5 * 60e3) out.push({ severity: 'warning', title: 'Very frequent rate', detail: 'Runs more than 12 times an hour; check downstream cost and concurrency.' }); return out; }
  const P = s.parts; const F = s.fields;
  if (F.minute.values.size === 60 && F.hour.values.size === 24) out.push({ severity: 'serious', title: 'Runs every minute', detail: 'Likely a mistake: "* * * * *" fires 1,440 times a day.' });
  if (s.kind === 'unix' && P.dom !== '*' && P.dow !== '*') out.push({ severity: 'warning', title: 'Day-of-month OR day-of-week', detail: 'In Unix cron, when both are set the job runs when EITHER matches, not both.' });
  if (P.min === '0' && P.hour !== '*' && !stepOf(P.hour) && F.hour.values.size === 1 && [...F.hour.values][0] === 0) out.push({ severity: 'info', title: 'Midnight pile-up', detail: 'Many jobs run at 00:00; offset by a few minutes to avoid contention.' });
  if (F.dom.values.size && [...F.dom.values].some((d) => d > 28) && !F.dom.last) out.push({ severity: 'warning', title: 'Skips short months', detail: `Days ${[...F.dom.values].filter((d) => d > 28).join(', ')} do not exist in every month; use L for "last day".` });
  if (F.hour.values.size === 1 && [1, 2].includes([...F.hour.values][0])) out.push({ severity: 'info', title: 'DST-sensitive hour', detail: 'Between 01:00 and 03:00 local time, DST changes can skip or repeat runs. EventBridge cron is always UTC.' });
  if (s.kind === 'eventbridge' && F.minute.values.size === 60) out.push({ severity: 'warning', title: 'Every minute in EventBridge', detail: 'Consider rate(1 minute) or a larger interval.' });
  return out;
}

  const api = { parse, describe, convert, lint, nextRuns, wallParts, CronError, MONTHS, DAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cron = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
