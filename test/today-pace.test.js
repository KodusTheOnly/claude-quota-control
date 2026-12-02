const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Today's pace: whether the use of today, at the pace it has had since it began, lasts until the end of the day.
// core.js and compute.js are plain browser scripts that share one scope, so load both in a sandbox.
function load(nowMs, settings = {}) {
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [nowMs])); }
    static now() { return nowMs; }
  }
  const sandbox = {
    Date: FakeDate,
    document: { getElementById: () => ({}) },
    window: { quota: {} },
    I18N: { t: (k) => k, getLang: () => "en", locale: () => "en-US" },
  };
  vm.createContext(sandbox);
  for (const f of ["core.js", "learn.js", "compute.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "renderer", "js", f), "utf8"), sandbox);
  }
  vm.runInContext(`state.settings = ${JSON.stringify(settings)};`, sandbox);
  return sandbox;
}
const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const plain = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg || ""} ${a} vs ${b}`);
const ev = (sb, expr) => plain(vm.runInContext(expr, sb));
const HOUR = 3600000;
const NIGHT_OWL = { activeHours: { start: 9, end: 1 } }; // the day turns at 05:00, so the window runs to 01:00 inside it
const OFFICE = { activeHours: { start: 9, end: 18 } };
const RESET = at(2026, 12, 8, 8); // Tuesday 08:00

test("the day ends where today's active hours end, at midnight without them, and never past the reset", () => {
  const now = at(2026, 12, 3, 15);
  near(ev(load(now, OFFICE), `todayEnd(${now}, ${RESET})`), at(2026, 12, 3, 18));
  near(ev(load(now, NIGHT_OWL), `todayEnd(${now}, ${RESET})`), at(2026, 12, 4, 1), "the window runs to 01:00, inside today (the day turns at 05:00)");
  near(ev(load(now), `todayEnd(${now}, ${RESET})`), at(2026, 12, 4));
  near(ev(load(now), `todayEnd(${now}, ${at(2026, 12, 3, 20)})`), at(2026, 12, 3, 20));
});

test("a pace that reaches today's limit says when, and how much of the day that leaves", () => {
  // 11% since 09:00, at 15:00: 11/6 % per hour. 9% left lasts about 4.9 hours, until about 19:55; here the day ends at midnight
  const now = at(2026, 12, 3, 15);
  const p = ev(load(now, NIGHT_OWL), `todayPace(11, 9, ${at(2026, 12, 3, 9)}, ${now}, ${at(2026, 12, 4)})`);
  near(p.rate, 11 / 6);
  near(p.at, now + (9 / (11 / 6)) * HOUR);
  near(p.short, 24 - (15 + 9 / (11 / 6)));
  assert.equal(p.spare, 0);
  assert.equal(new Date(p.at).getHours(), 19);
});

test("a pace that lasts the day says what is left at its end", () => {
  const now = at(2026, 12, 3, 15);
  const p = ev(load(now, OFFICE), `todayPace(3, 9, ${at(2026, 12, 3, 9)}, ${now}, ${at(2026, 12, 3, 18)})`);
  near(p.rate, 0.5);
  assert.equal(p.at, null);
  near(p.spare, 9 - 0.5 * 3);
});

test("only the active hours count, before and after now", () => {
  // Office hours: a start at 07:00 counts from 09:00, and from 17:00 only one hour is left
  const now = at(2026, 12, 3, 17);
  const sb = load(now, OFFICE);
  const p = ev(sb, `todayPace(8, 3, ${at(2026, 12, 3, 7)}, ${now}, ${at(2026, 12, 3, 18)})`);
  near(p.rate, 1);
  near(p.spare, 2);
  // Outside the window (20:00) the day is over: nothing to say
  assert.equal(ev(sb, `todayPace(8, 3, ${at(2026, 12, 3, 9)}, ${at(2026, 12, 3, 20)}, ${at(2026, 12, 3, 18)})`), null);
});

test("today's pace waits for an hour of use, some use and something left", () => {
  const now = at(2026, 12, 3, 15);
  const sb = load(now, NIGHT_OWL);
  const end = at(2026, 12, 4);
  assert.equal(ev(sb, `todayPace(3, 9, ${at(2026, 12, 3, 14, 30)}, ${now}, ${end})`), null, "half an hour is too early");
  assert.equal(ev(sb, `todayPace(0, 9, ${at(2026, 12, 3, 9)}, ${now}, ${end})`), null, "nothing used");
  assert.equal(ev(sb, `todayPace(3, 0, ${at(2026, 12, 3, 9)}, ${now}, ${end})`), null, "the limit is reached");
  assert.equal(ev(sb, `todayPace(3, 9, null, ${now}, ${end})`), null, "no start");
});

test("today's pace counts only the use inside today and inside the active hours", () => {
  const now = at(2026, 12, 3, 15);
  const r = (h, w, d = 3) => ({ at: at(2026, 12, d, h), w });
  const list = (rs) => JSON.stringify(rs);
  // Readings at 09:00, 10:00 and 14:00: 2 + 8 points, all inside the window, from 09:00
  const sb = load(now, NIGHT_OWL);
  const u = ev(sb, `todayActiveUse(${list([r(22, 30, 2), r(9, 30), r(10, 32), r(14, 40)])}, ${now})`);
  near(u.spent, 10);
  near(u.start, at(2026, 12, 3, 9));
  // 6 points used at 07:00, between the 06:00 and 08:00 readings, before the window: none of it counts. From 08:00 to
  // 12:00, 3 of the 4 hours are in the window: 3 of the 4 points
  const early = ev(sb, `todayActiveUse(${list([r(6, 30), r(8, 36), r(12, 40)])}, ${now})`);
  near(early.spent, 3);
  near(early.start, at(2026, 12, 3, 8));
  // A rise across the day's start (05:00) only counts its part after it, and only inside the window
  near(ev(sb, `todayActiveUse(${list([r(23, 30, 2), r(11, 44)])}, ${now})`).spent, (14 * 2) / 12, "2 of the 12 hours are today's active ones");
  assert.equal(ev(sb, `todayActiveUse(${list([r(22, 30, 2), r(10, 30)])}, ${now})`), null, "no use yet");
  assert.equal(ev(sb, `todayActiveUse(${list([r(16, 35)])}, ${now})`), null, "a reading after now does not count");
});

test("the chart draws today's pace from now to today's limit, then red along it to the end of the day", () => {
  const now = at(2026, 12, 3, 15); // Thursday
  const readings = [{ at: at(2026, 12, 3, 9), w: 36 }, { at: at(2026, 12, 3, 12), w: 42 }, { at: now, w: 47 }];
  const data = { updatedAt: now, weekly: { used: 47, resetsAt: RESET }, fiveHour: null, dayStart: { day: "2026-12-03", at: at(2026, 12, 3), used: 36 }, days: {} };
  const sb = load(now, { ...NIGHT_OWL, readings, manual: data });
  sb.__src = { kind: "manual", data };
  const r = ev(sb, "(() => { const m = compute(__src); return { m: { limit: m.limit, pace: m.todayPace, end: m.dayEnd, used: m.w.used }, s: paceSeries(m) }; })()");
  const want = ev(sb, `todayPace(11, ${r.m.limit} - 47, ${at(2026, 12, 3, 9)}, ${now}, ${at(2026, 12, 4, 1)})`);
  assert.deepEqual(r.m.pace, want);
  assert.equal(r.m.end, at(2026, 12, 4, 1));
  const pts = r.s.today.pts;
  assert.deepEqual(pts[0], { x: r.s.nowX, y: 47 });
  if (want.at !== null) {
    near(pts[pts.length - 1].y, r.m.limit, "ends on today's limit");
    near(r.s.today.short[1].x, Math.floor(r.s.nowX) + 20 / 24, "red until 01:00, 20 hours into the day that began at 05:00");
  } else {
    assert.equal(r.s.today.short, null);
    near(pts[pts.length - 1].x, Math.floor(r.s.nowX) + 20 / 24, "to the end of the day");
  }
});
