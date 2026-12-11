// The calendar week the Overview's chart runs on (calendarWeek and its helpers at the end of compute.js): where the
// week starts, where a time falls on it, how a line wraps around it, and which resets it holds. Runs in a time zone
// with daylight saving time.
process.env.TZ = "America/New_York"; // 2026: clocks go forward on Sun Mar 8 and back on Sun Nov 1

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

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
  sandbox.__settings = settings;
  vm.runInContext("state.settings = __settings;", sandbox);
  return sandbox;
}
// Calls a function of the renderer with these arguments; the answer comes back as plain data
const call = (sb, fn, ...args) => {
  sb.__args = args;
  return JSON.parse(JSON.stringify(vm.runInContext(`${fn}(...__args)`, sb) ?? null));
};
const at = (y, m, d, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const near = (a, b, msg = "", eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} vs ${b}`);
const HOUR = 3600000;
const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;
const NIGHT_OWL = { start: 9, end: 1 }; // the day turns at 05:00
const SUN = 0;
const MON = 1;
const h = (hh, mm = 0) => (hh + mm / 60) / 24; // a time of day as a fraction of a day

// The week of the approved mockup: Fri Dec 11 2026, a week that resets on Tuesdays at 07:59
const FRI = at(2026, 12, 11, 11, 39);
const TUE_RESET = at(2026, 12, 15, 7, 59);

test("the week starts on Sunday or Monday, as set, or as Windows has it", () => {
  const sb = load(FRI);
  assert.equal(call(sb, "weekStartDay", "sun", 1), SUN, "Sunday wins over a Monday from Windows");
  assert.equal(call(sb, "weekStartDay", "mon", 0), MON, "Monday wins over a Sunday from Windows");
  assert.equal(call(sb, "weekStartDay", "auto", 1), MON, "auto follows Windows: Monday");
  assert.equal(call(sb, "weekStartDay", "auto", 0), SUN, "auto follows Windows: Sunday");
  assert.equal(call(sb, "weekStartDay", "auto", 6), SUN, "a week that starts on Saturday is shown from Sunday");
  assert.equal(call(sb, "weekStartDay", "auto", 3), SUN, "any other first day is shown from Sunday");
  assert.equal(call(sb, "weekStartDay", "auto", null), SUN, "nothing from Windows: Sunday");
  assert.equal(call(sb, "weekStartDay", undefined, 1), MON, "no setting is auto");
  assert.equal(call(sb, "weekStartDay", "tuesday", 1), MON, "an unknown setting is auto");
  // Without arguments it reads the setting and what Windows said (state.osFirstDay)
  assert.equal(call(load(FRI, { weekStart: "mon" }), "weekStartDay"), MON);
  const os = load(FRI, { weekStart: "auto" });
  vm.runInContext("state.osFirstDay = 1;", os);
  assert.equal(call(os, "weekStartDay"), MON);
  assert.equal(call(load(FRI), "weekStartDay"), SUN, "nothing set and nothing from Windows: Sunday");
});

test("the calendar week begins on its first weekday, when the app's day turns", () => {
  const sb = load(FRI);
  const start = (ms, first, turn = 0) => call(sb, "calWeekStart", ms, first, turn);
  assert.equal(start(FRI, SUN), at(2026, 12, 6), "Friday: the Sunday before");
  assert.equal(start(at(2026, 12, 6), SUN), at(2026, 12, 6), "Sunday at midnight is its own week's start");
  assert.equal(start(at(2026, 12, 12, 23, 59), SUN), at(2026, 12, 6), "Saturday night is still the same week");
  assert.equal(start(FRI, MON), at(2026, 12, 7), "Friday: the Monday before");
  assert.equal(start(at(2026, 12, 13, 23), MON), at(2026, 12, 7), "Sunday is the last day of a week from Monday");
  assert.equal(start(at(2026, 12, 14), MON), at(2026, 12, 14), "Monday at midnight starts the next one");
  // With active hours past midnight the day turns at 05:00: so does the week, and 03:00 belongs to the day before
  assert.equal(start(FRI, SUN, 5), at(2026, 12, 6, 5));
  assert.equal(start(at(2026, 12, 13, 3), SUN, 5), at(2026, 12, 6, 5), "Sunday 03:00 is still Saturday");
  assert.equal(start(at(2026, 12, 14, 4), MON, 5), at(2026, 12, 7, 5), "Monday 04:00 is still Sunday");
  assert.equal(start(at(2026, 12, 14, 5), MON, 5), at(2026, 12, 14, 5));
});

test("a time's place on the week: one column per day, whatever the clock does", () => {
  const sb = load(FRI);
  const pos = (ms, cs, turn = 0) => call(sb, "calPos", ms, cs, turn);
  const time = (x, cs, turn = 0) => call(sb, "calTime", x, cs, turn);
  const cs = at(2026, 12, 6);
  near(pos(at(2026, 12, 8, 7, 59), cs), 2 + h(7, 59), "Tuesday 07:59");
  near(pos(at(2026, 12, 6), cs), 0, "the week's start");
  near(pos(at(2026, 12, 13), cs), 7, "the next week's start");
  near(pos(at(2026, 12, 5, 12), cs), -0.5, "a time in the week before is below 0");
  near(pos(at(2026, 12, 13, 6), cs), 7.25, "a time in the week after is 7 or more");
  for (const ms of [at(2026, 12, 8, 7, 59), at(2026, 12, 5, 12), at(2026, 12, 13, 6), FRI]) assert.equal(time(pos(ms, cs), cs), ms, "and back");

  // Sun Nov 1 has 25 hours: 12:30 is 13.5 hours into it; Monday still starts at 1
  const fall = at(2026, 11, 1);
  near(pos(at(2026, 11, 1, 12, 30), fall), 13.5 / 25, "the long day");
  near(pos(at(2026, 11, 2), fall), 1, "the day after the long one starts its own column");
  near(pos(at(2026, 11, 7, 12), fall), 6.5, "a normal day of that week");
  assert.equal(time(13.5 / 25, fall), at(2026, 11, 1, 12, 30));
  near(pos(at(2026, 11, 1, 12, 30), at(2026, 10, 25)), 7 + 13.5 / 25, "seen from the week before");
  // Sun Mar 8 has 23 hours: noon is 11 hours into it
  const spring = at(2026, 3, 8);
  near(pos(at(2026, 3, 8, 12), spring), 11 / 23, "the short day");
  near(pos(at(2026, 3, 9), spring), 1, "the day after the short one starts its own column");

  // When the day turns at 05:00, a column runs from 05:00 to 05:00
  const owl = at(2026, 12, 6, 5);
  near(pos(at(2026, 12, 8, 7, 59), owl, 5), 2 + h(2, 59), "Tuesday 07:59 is 2:59 into Tuesday");
  near(pos(at(2026, 12, 13, 3), owl, 5), 6 + h(22), "Sunday 03:00 is late on Saturday");
});

test("a line is cut at the week's edges and each piece moved into the week", () => {
  const sb = load(FRI);
  const wrap = (pts) => call(sb, "wrapLine", pts);
  assert.deepEqual(wrap([{ x: 5, y: 40 }, { x: 9, y: 60 }]), [
    { lap: 0, pts: [{ x: 5, y: 40 }, { x: 7, y: 50 }] },
    { lap: 1, pts: [{ x: 0, y: 50 }, { x: 2, y: 60 }] },
  ], "past the end: it carries on from the start");
  assert.deepEqual(wrap([{ x: -1, y: 0 }, { x: 1, y: 20 }]), [
    { lap: -1, pts: [{ x: 6, y: 0 }, { x: 7, y: 10 }] },
    { lap: 0, pts: [{ x: 0, y: 10 }, { x: 1, y: 20 }] },
  ], "from the week before: it starts at the end");
  assert.deepEqual(wrap([{ x: 6, y: 10 }, { x: 7, y: 20 }, { x: 8, y: 30 }]), [
    { lap: 0, pts: [{ x: 6, y: 10 }, { x: 7, y: 20 }] },
    { lap: 1, pts: [{ x: 0, y: 20 }, { x: 1, y: 30 }] },
  ], "a point right on the edge ends one piece and starts the next");
  assert.deepEqual(wrap([{ x: 6, y: 80 }, { x: 7, y: 90 }, { x: 7, y: 0 }, { x: 7.5, y: 5 }]), [
    { lap: 0, pts: [{ x: 6, y: 80 }, { x: 7, y: 90 }, { x: 7, y: 0 }] },
    { lap: 1, pts: [{ x: 0, y: 0 }, { x: 0.5, y: 5 }] },
  ], "a drop on the edge stays at the end of the piece it ends");
  assert.deepEqual(wrap([{ x: -1, y: 0 }, { x: 8, y: 90 }]).map((s) => [s.lap, s.pts]), [
    [-1, [{ x: 6, y: 0 }, { x: 7, y: 10 }]],
    [0, [{ x: 0, y: 10 }, { x: 7, y: 80 }]],
    [1, [{ x: 0, y: 80 }, { x: 1, y: 90 }]],
  ], "across both edges: three pieces");
  assert.deepEqual(wrap([{ x: 0, y: 0 }, { x: 7, y: 63 }]), [{ lap: 0, pts: [{ x: 0, y: 0 }, { x: 7, y: 63 }] }], "edge to edge: one piece");
  assert.deepEqual(wrap([{ x: 6.5, y: 1, est: true }, { x: 7.5, y: 3 }]), [
    { lap: 0, pts: [{ x: 6.5, y: 1, est: true }, { x: 7, y: 2 }] },
    { lap: 1, pts: [{ x: 0, y: 2 }, { x: 0.5, y: 3 }] },
  ], "other fields are kept");
  assert.deepEqual(wrap([{ x: 3, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 2 }]), [{ lap: 0, pts: [{ x: 3, y: 1 }, { x: 3, y: 1 }, { x: 4, y: 2 }] }]);
  assert.deepEqual(wrap([]), []);
  assert.deepEqual(wrap([{ x: 3, y: 1 }]), [], "one point draws nothing");
});

// calendarWeek with no readings, for a week that ends at reset and a week that starts on first
const week = (now, reset, first, settings = {}, readings = []) => call(load(now, settings), "calendarWeek", now, reset, { first, readings, turn: settings.activeHours ? 5 : 0 });

test("the reset passed this calendar week: the loop is the start of the week, up to it", () => {
  const w = week(FRI, TUE_RESET, SUN);
  assert.equal(w.cs, at(2026, 12, 6));
  assert.equal(w.ce, at(2026, 12, 13));
  assert.deepEqual(w.days.map((d) => d.dow), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(w.days.map((d) => d.ms), [6, 7, 8, 9, 10, 11, 12].map((d) => at(2026, 12, d)));
  assert.equal(w.days[6].end, at(2026, 12, 13));
  near(w.nowX, 5 + h(11, 39), "now");
  assert.equal(w.loop.side, "start");
  near(w.loop.x0, 0, "loop from the start");
  near(w.loop.x1, 2 + h(7, 59), "loop up to the reset");
  assert.equal(w.resets.length, 1, "the next reset is next week");
  assert.equal(w.resets[0].at, TUE_RESET - WEEK_MS);
  assert.equal(w.resets[0].kind, "reset");
  assert.equal(w.resets[0].past, true);
  near(w.resets[0].x, 2 + h(7, 59), "the marker");

  const m = week(FRI, TUE_RESET, MON);
  assert.equal(m.cs, at(2026, 12, 7));
  assert.deepEqual(m.days.map((d) => d.dow), [1, 2, 3, 4, 5, 6, 0]);
  near(m.loop.x1, 1 + h(7, 59), "Monday start: the reset is in the second column");
  near(m.resets[0].x, 1 + h(7, 59));
});

test("a reset late in the week: the loop covers most of it once the reset passes, little before", () => {
  const SAT_RESET = at(2026, 12, 19, 7, 59);
  // Saturday noon, just after this week began: six days and a third hold last week's end and next week's start
  const after = week(at(2026, 12, 12, 12), SAT_RESET, SUN);
  assert.equal(after.loop.side, "start");
  near(after.loop.x1, 6 + h(7, 59));
  // Monday: the reset is ahead, on Saturday. The loop is the rest of Saturday: this week's start, a week back
  const before = week(at(2026, 12, 14, 10), SAT_RESET, SUN);
  assert.equal(before.cs, at(2026, 12, 13));
  assert.equal(before.loop.side, "end");
  near(before.loop.x0, 6 + h(7, 59));
  near(before.loop.x1, 7);
  assert.equal(before.resets.length, 1, "last Saturday's reset was last week");
  assert.equal(before.resets[0].at, SAT_RESET);
  assert.equal(before.resets[0].past, false, "the reset ahead");
  assert.equal(before.resets[0].from, null, "no reading shows it yet");
  // From Monday: Saturday is the sixth column, and the loop takes Saturday after the reset and Sunday
  const mon = week(at(2026, 12, 14, 10), SAT_RESET, MON);
  assert.equal(mon.loop.side, "end");
  near(mon.loop.x0, 5 + h(7, 59));
  near(mon.resets[0].x, 5 + h(7, 59));
});

test("a reset on the week's first day, and one right at its start", () => {
  const WED = at(2026, 12, 9, 15);
  // Sundays at 10:00: from Sunday, only those ten hours hold two weeks
  const sun = week(WED, at(2026, 12, 13, 10), SUN);
  assert.equal(sun.loop.side, "start");
  near(sun.loop.x1, h(10));
  near(sun.resets[0].x, h(10));
  // From Monday it is the week's last day: the reset is ahead, and the loop is Sunday after it
  const mon = week(WED, at(2026, 12, 13, 10), MON);
  assert.equal(mon.loop.side, "end");
  near(mon.loop.x0, 6 + h(10));
  assert.equal(mon.resets[0].past, false);

  // Sundays at midnight from Sunday: the week Claude counts is the calendar week, no loop. Its start is a marker at 0;
  // the next one is the next week's
  const edge = week(WED, at(2026, 12, 13), SUN);
  assert.equal(edge.loop, null);
  assert.equal(edge.resets.length, 1);
  assert.equal(edge.resets[0].at, at(2026, 12, 6));
  near(edge.resets[0].x, 0);
  // From Monday the same reset starts the last column: all of Sunday is the loop
  const edgeMon = week(WED, at(2026, 12, 13), MON);
  near(edgeMon.loop.x0, 6);
  near(edgeMon.loop.x1, 7);
  near(edgeMon.resets[0].x, 6);
});

test("a clock change inside the week: the reset keeps its moment, so its time on the clock moves an hour", () => {
  // Weekly resets at 11:59 UTC: 07:59 before Nov 1, 06:59 after. Monday Nov 2, the reset ahead is Tuesday 06:59
  const reset = at(2026, 11, 3, 6, 59);
  assert.equal(reset - WEEK_MS, at(2026, 10, 27, 7, 59), "the one before was at 07:59");
  const w = week(at(2026, 11, 2, 12), reset, SUN);
  assert.equal(w.cs, at(2026, 11, 1));
  assert.equal(w.ce, at(2026, 11, 8));
  near(w.resets[0].x, 2 + h(6, 59), "the marker, at 06:59");
  assert.equal(w.loop.side, "end");
  near(w.loop.x0, 2 + h(7, 59), "this week began at 07:59, an hour after the marker on the clock");
  near(w.nowX, 1.5, "Monday noon, after the long Sunday");
});

test("with active hours past midnight the columns and the reset follow the day's turn at 05:00", () => {
  const w = week(FRI, TUE_RESET, SUN, { activeHours: NIGHT_OWL });
  assert.equal(w.cs, at(2026, 12, 6, 5));
  assert.equal(w.days[1].ms, at(2026, 12, 7, 5));
  near(w.loop.x1, 2 + h(2, 59), "Tuesday 07:59 is 2:59 into Tuesday");
  near(w.resets[0].x, 2 + h(2, 59));
});

test("two resets in one week: the weekly one and an early one (the week given back)", () => {
  // Old readings, without the weekly reset time: a fall to about 0 is a reset; on the weekly time it is that reset
  const old = [
    { at: at(2026, 12, 10, 16), w: 0, s: 0, sr: null },
    { at: at(2026, 12, 8, 7), w: 88, s: 10, sr: null },
    { at: at(2026, 12, 8, 9), w: 0, s: 2, sr: null },
    { at: at(2026, 12, 9, 12), w: 20, s: 30, sr: null },
    { at: at(2026, 12, 10, 14), w: 40, s: 50, sr: null, to: at(2026, 12, 10, 15) },
    { at: at(2026, 12, 11, 9), w: 3, s: 5, sr: null },
  ];
  const a = week(FRI, TUE_RESET, SUN, {}, old);
  assert.deepEqual(a.resets.map((r) => [r.at, r.kind, r.past, r.from, r.to]), [
    [at(2026, 12, 8, 7, 59), "reset", true, 88, 0],
    [at(2026, 12, 10, 16), "early", true, 40, 0],
  ], "the weekly reset at its time, the early one at the first reading that showed it");
  near(a.resets[1].x, 4 + h(16));
  assert.equal(a.loop.side, "start", "the week Claude counts did not move");
  near(a.loop.x1, 2 + h(7, 59));

  // New readings keep the weekly reset time (wr). The early reset moved the week: it now ends next Thursday 15:30,
  // so it began this Thursday 15:30, between the two readings
  const thu = at(2026, 12, 17, 15, 30);
  const withWr = [
    { at: at(2026, 12, 8, 7), w: 88, wr: at(2026, 12, 8, 7, 59) },
    { at: at(2026, 12, 8, 9), w: 0, wr: TUE_RESET },
    { at: at(2026, 12, 10, 14), w: 40, wr: TUE_RESET },
    { at: at(2026, 12, 10, 16), w: 0, wr: thu },
    { at: at(2026, 12, 11, 9), w: 2, wr: thu },
  ];
  const b = week(FRI, thu, SUN, {}, withWr);
  assert.deepEqual(b.resets.map((r) => [r.at, r.kind]), [
    [at(2026, 12, 8, 7, 59), "reset"],
    [at(2026, 12, 10, 15, 30), "early"],
  ], "the reset each reading waited for, and where the moved week began");
  near(b.loop.x1, 4 + h(15, 30), "the loop runs up to where this week began");
});

test("what is and is not a reset in the readings", () => {
  const resets = (readings, reset = TUE_RESET) => week(FRI, reset, SUN, {}, readings).resets.map((r) => [r.at, r.kind]);
  const weekly = [at(2026, 12, 8, 7, 59), "reset"];
  // A small give-back is not a reset, nor is a fall from a low number
  assert.deepEqual(resets([{ at: at(2026, 12, 9), w: 40 }, { at: at(2026, 12, 10), w: 30 }]), [weekly]);
  assert.deepEqual(resets([{ at: at(2026, 12, 9), w: 4 }, { at: at(2026, 12, 10), w: 0 }]), [weekly]);
  // A fall that stays above 1% is not one either
  assert.deepEqual(resets([{ at: at(2026, 12, 9), w: 40 }, { at: at(2026, 12, 10), w: 2 }]), [weekly]);
  // With reset times, a move to another weekly cycle as the number goes down is one, even from a low number
  const thu = at(2026, 12, 17, 15, 30);
  assert.deepEqual(resets([{ at: at(2026, 12, 10, 14), w: 4, wr: TUE_RESET }, { at: at(2026, 12, 10, 16), w: 0, wr: thu }], thu), [[at(2026, 12, 10, 15, 30), "early"]]);
  // ...but not when the number went up: Claude moved the time without giving anything back
  assert.deepEqual(resets([{ at: at(2026, 12, 10, 14), w: 30, wr: TUE_RESET }, { at: at(2026, 12, 10, 16), w: 31, wr: thu }], thu), [[at(2026, 12, 10, 15, 30), "reset"]]);
  // A reset before the calendar week began is not in it, even when the first reading after it is (a week that resets
  // on Saturdays at 23:00: the one ahead is in it)
  const sat = at(2026, 12, 12, 23);
  assert.deepEqual(resets([{ at: at(2026, 12, 5, 20), w: 70 }, { at: at(2026, 12, 6, 9), w: 0 }], sat), [[sat, "reset"]]);
  // Nor is a reading from after now
  assert.deepEqual(resets([{ at: at(2026, 12, 11, 9), w: 40 }, { at: at(2026, 12, 11, 20), w: 0 }]), [weekly]);
  // The weekly reset seen in the readings is not listed twice
  assert.deepEqual(resets([{ at: at(2026, 12, 8, 7), w: 88 }, { at: at(2026, 12, 8, 7, 59), w: 0 }]), [weekly]);
  // With no reading after the weekly reset, it is still there, with no numbers
  const plain = week(FRI, TUE_RESET, SUN).resets;
  assert.equal(plain[0].from, null);
  assert.equal(plain[0].to, null);
});

test("calendarWeek reads the week start and the readings from the settings when not given them", () => {
  const readings = [{ at: at(2026, 12, 10, 14), w: 40 }, { at: at(2026, 12, 10, 16), w: 0 }];
  const sb = load(FRI, { weekStart: "mon", readings });
  const w = call(sb, "calendarWeek", FRI, TUE_RESET);
  assert.equal(w.first, MON);
  assert.equal(w.cs, at(2026, 12, 7));
  assert.equal(w.turn, 0);
  assert.deepEqual(w.resets.map((r) => r.kind), ["reset", "early"]);
});

test("a stretch of the week is cut at the edges like a line", () => {
  const sb = load(FRI);
  assert.deepEqual(call(sb, "wrapSpan", 5, 9), [{ x0: 5, x1: 7, lap: 0 }, { x0: 0, x1: 2, lap: 1 }]);
  assert.deepEqual(call(sb, "wrapSpan", -1, 1), [{ x0: 6, x1: 7, lap: -1 }, { x0: 0, x1: 1, lap: 0 }]);
  assert.deepEqual(call(sb, "wrapSpan", 2, 3), [{ x0: 2, x1: 3, lap: 0 }]);
});

test("last week's line runs from the left edge to the reset, only when this week began inside the calendar week", () => {
  const from = TUE_RESET - WEEK_MS;
  const readings = [
    { at: at(2026, 12, 5, 20), w: 78 },
    { at: at(2026, 12, 6, 10), w: 80 },
    { at: at(2026, 12, 7, 9), w: 84, to: at(2026, 12, 7, 20) },
    { at: at(2026, 12, 8, 9), w: 0 },
  ];
  const line = (now, reset, list, first = SUN) => {
    const sb = load(now);
    sb.__list = list;
    vm.runInContext(`__cal = calendarWeek(${now}, ${reset}, { first: ${first}, readings: __list, turn: 0 });`, sb);
    return JSON.parse(JSON.stringify(vm.runInContext(`prevWeekLine(__list, __cal, ${reset - WEEK_MS})`, sb)));
  };
  const pts = line(FRI, TUE_RESET, readings);
  assert.equal(pts.length, 5);
  assert.deepEqual(pts.map((p) => p.y), [78, 80, 84, 84, 84], "the standing reading, the week's readings, held to the reset");
  near(pts[0].x, 0);
  near(pts[1].x, h(10));
  near(pts[2].x, 1 + h(9));
  near(pts[3].x, 1 + h(20), "a repeated reading holds until its to time");
  near(pts[4].x, 2 + h(7, 59), "and the last number up to the reset");
  // A reading that was standing across the week's start comes in at the edge
  const across = line(FRI, TUE_RESET, [{ at: at(2026, 12, 5, 22), w: 79, to: at(2026, 12, 6, 8) }, { at: at(2026, 12, 7, 9), w: 83 }]);
  assert.deepEqual(across.map((p) => p.y), [79, 79, 83, 83]);
  near(across[0].x, 0);
  near(across[1].x, h(8));
  // Only a reading from before the week: flat at its number
  const flat = line(FRI, TUE_RESET, [{ at: at(2026, 12, 4, 20), w: 60 }]);
  assert.deepEqual(flat.map((p) => p.y), [60, 60]);
  assert.equal(line(FRI, TUE_RESET, []), null, "no reading, no line");
  assert.equal(line(at(2026, 12, 14, 10), at(2026, 12, 19, 7, 59), readings), null, "the reset ahead: last week is not in this calendar week");
  assert.ok(from < TUE_RESET);
});

test("each day card shows its weekday's day of the plan, and what its own date holds when that day is a week away", () => {
  // A plan of seven days from Tuesday Dec 8 (a week that resets on Tuesdays at 07:59)
  const plan = (first) => Array.from({ length: 7 }, (_, k) => ({ ms: at(2026, 12, first + k), dow: new Date(at(2026, 12, first + k)).getDay() }));
  const cards = (now, reset, first, week, days = {}, w = [1, 1, 1, 1, 1, 1, 1]) => {
    const sb = load(now);
    sb.__m = { week, days };
    sb.__w = w;
    vm.runInContext(`__cal = calendarWeek(${now}, ${reset}, { first: ${first}, readings: [], turn: 0 });`, sb);
    return JSON.parse(JSON.stringify(vm.runInContext("calendarDays(__m, __cal, __w)", sb)));
  };
  const a = cards(FRI, TUE_RESET, SUN, plan(8), { "2026-12-06": { spent: 6, budget: 12 } });
  assert.deepEqual(a.map((c) => [c.dow, c.i, c.lap]), [[0, 5, 1], [1, 6, 1], [2, 0, 0], [3, 1, 0], [4, 2, 0], [5, 3, 0], [6, 4, 0]]);
  assert.deepEqual(a[0].other, { kind: "prev", spent: 6, budget: 12, level: 0 }, "Sunday Dec 6 was last week's");
  assert.deepEqual(a[1].other, { kind: "prev", spent: null, budget: null, level: null }, "no record");
  near(a[2].reset.f, h(7, 59), "Tuesday holds the reset");
  assert.equal(a[2].reset.kind, "reset");
  assert.equal(a[2].other, null);
  assert.equal(a[3].other, null);
  assert.equal(a[0].ms, at(2026, 12, 6));

  // The reset ahead, on Saturday at 07:59: the plan runs from Saturday Dec 12. From Monday, Sunday Dec 20 is next week's
  const SAT_RESET = at(2026, 12, 19, 7, 59);
  const MON14 = at(2026, 12, 14, 10);
  const b = cards(MON14, SAT_RESET, MON, plan(12), {}, [0, 1, 1, 1, 1, 1, 0.5]);
  assert.deepEqual(b.map((c) => [c.dow, c.lap]), [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, -1], [0, -1]]);
  assert.ok(b[5].reset, "Saturday holds the reset ahead");
  assert.deepEqual(b[5].other, { kind: "next", weight: 0.5 }, "and next week from it");
  assert.deepEqual(b[6].other, { kind: "next", weight: 0 }, "Sunday Dec 20: next week's, off in the plan");
  // From Sunday every card but Saturday is this week's own date
  const c = cards(MON14, SAT_RESET, SUN, plan(12));
  assert.deepEqual(c.map((x) => x.lap), [0, 0, 0, 0, 0, 0, -1]);
  assert.ok(c.slice(0, 6).every((x) => x.other === null));
  assert.equal(c[6].other.kind, "next", "Saturday after the reset is next week's");
});
