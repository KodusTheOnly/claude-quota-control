// The seven day columns follow the larger part of the reset's weekday (weekOrigin in core.js): a late reset, or one
// before the day turns, puts that weekday at the end of the week, so its long last hours get a card and today always
// has one but in the short stretch left over. Runs in a time zone with daylight saving time.
process.env.TZ = "America/New_York";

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
const ev = (sb, expr) => JSON.parse(JSON.stringify(vm.runInContext(expr, sb) ?? null));
const at = (y, m, d, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const key = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const near = (a, b, msg = "", eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg} ${a} vs ${b}`);
const HOUR = 3600000;
const DAY_MS = 86400000;
const EVEN = [1, 1, 1, 1, 1, 1, 1];
const NIGHT_OWL = { start: 9, end: 1 }; // the day turns at 05:00
const OFFICE = { start: 9, end: 18 };
const J = JSON.stringify;

// The overview's numbers for a reading of `used`% (`start`% when the day began) at `now`
function overview(now, reset, settings, used = 40, start = used) {
  const dayStart = ev(load(now, settings), `startOfDay(${now})`);
  const data = { updatedAt: now, weekly: { used, resetsAt: reset }, fiveHour: null, dayStart: { day: ev(load(now, settings), `dayKey(${now})`), at: dayStart, used: start }, days: {} };
  const sb = load(now, { ...settings, manual: data });
  sb.__src = { kind: "manual", data };
  return ev(sb, "(() => { const m = compute(__src); const s = paceSeries(m); return { m: { budget: m.budget, limit: m.limit, usedStart: m.usedStart, used: m.w.used, week: m.week }, s }; })()");
}
const ahead = (m) => m.week.filter((d) => d.when !== "past").reduce((s, d) => s + (d.budget || 0), 0);

test("the columns start on the reset's day, unless the week holds more of that weekday at its end", () => {
  const sb = (a) => load(at(2026, 12, 2), { activeHours: a });
  const origin = (reset, a = null) => ev(sb(a), `weekOrigin(${reset - 7 * DAY_MS})`);
  // Without active hours: by the clock. Up to noon the reset's day keeps its column (a tie too)
  assert.equal(origin(at(2026, 12, 8, 8)), at(2026, 12, 1), "Tue 08:00: Tuesday is the first column");
  assert.equal(origin(at(2026, 12, 8, 12)), at(2026, 12, 1), "Tue 12:00: a tie keeps it");
  assert.equal(origin(at(2026, 12, 8, 13)), at(2026, 12, 2), "Tue 13:00: Wednesday is the first column");
  assert.equal(origin(at(2026, 12, 5, 23)), at(2026, 11, 29), "Sat 23:00: Sunday is the first column");
  // With active hours: by the active hours of each part
  assert.equal(origin(at(2026, 12, 8, 3), NIGHT_OWL), at(2026, 12, 1, 5), "Tue 03:00 is Monday's night: Tuesday 05:00 starts the columns");
  assert.equal(origin(at(2026, 12, 8, 8), NIGHT_OWL), at(2026, 12, 1, 5), "Tue 08:00: Tuesday keeps its column");
  assert.equal(origin(at(2026, 12, 8, 14), OFFICE), at(2026, 12, 2), "office hours, reset 14:00: 4 h after it, 5 h before the next one");
  assert.equal(origin(at(2026, 12, 8, 13), OFFICE), at(2026, 12, 1), "office hours, reset 13:00: 5 h after it, 4 h before");
});

test("a reset at 08:00 Tuesday keeps the layout it always had", () => {
  const { m, s } = overview(at(2026, 12, 4, 15), at(2026, 12, 8, 8), {});
  assert.equal(m.week[0].dow, 2, "Tuesday first");
  near(s.s0, 8 / 24, "the week starts at 08:00 of the first column");
  near(s.span, 7 + 8 / 24, "and ends 8 hours after the seventh");
  assert.equal(m.week.findIndex((d) => d.isToday), 3);
});

test("a late reset: Saturday 23:00 puts Saturday last, the cards hold what is left and the last day is a card", () => {
  const reset = at(2026, 12, 5, 23);
  const wed = overview(at(2026, 12, 2, 15), reset, {});
  assert.deepEqual(wed.m.week.map((d) => d.dow), [0, 1, 2, 3, 4, 5, 6]);
  near(ahead(wed.m), 60, "today and the days ahead hold the 60% left");
  near(wed.m.week[6].budget, wed.m.week[5].budget * (23 / 24), "Saturday's 23 hours");
  near(wed.s.s0, -1 / 24, "the hour after the reset is a narrow stretch before Sunday");
  near(wed.s.span, 6 + 23 / 24);
  near(wed.s.a0, wed.s.s0, "the axis starts at the reset");
  const sat = overview(at(2026, 12, 5, 15), reset, {}, 80, 78);
  assert.ok(sat.m.week[6].isToday, "on its last day the week has a today card");
  near(sat.m.budget, 22, "and it holds everything left");
  near(sat.m.limit, 100);
});

test("a reset before the day turns: Tuesday 03:00 with active hours to 01:00 puts the real last Monday in the cards", () => {
  const reset = at(2026, 12, 8, 3);
  const settings = { activeHours: NIGHT_OWL };
  const thu = overview(at(2026, 12, 3, 15), reset, settings);
  assert.deepEqual(thu.m.week.map((d) => d.dow), [2, 3, 4, 5, 6, 0, 1], "Tuesday to Monday");
  near(ahead(thu.m), 60, "the cards hold all that is left");
  const mon = overview(at(2026, 12, 7, 15), reset, settings);
  assert.ok(mon.m.week[6].isToday, "Monday is a card, and today");
  near(mon.m.budget, 60);
});

test("in the short stretch with no card, today still has its step on the chart and a frame", () => {
  const reset = at(2026, 12, 5, 23);
  // Sat 23:30, just after the reset, with 0.5% used: under the hour's budget (100 / 168), so the days ahead keep theirs
  const { m, s } = overview(at(2026, 12, 5, 23, 30) - 7 * DAY_MS, reset, {}, 0.5, 0);
  near(m.budget, 100 / 168);
  assert.equal(m.week.findIndex((d) => d.isToday), -1, "no card for the hour after the reset");
  assert.ok(m.week.every((d) => d.when === "future"));
  assert.equal(s.todayIdx, -1);
  const step = s.limits.find((l) => l.when === "today");
  assert.ok(step, "today's step");
  near(step.x0, s.s0);
  near(step.x1, 0);
  near(step.y, m.limit);
  near(m.budget + ahead(m), 100, "the hour and the seven days hold the whole week");
});

test("the chart's steps never go back and end at the reset, wherever the reset falls and whatever the window", () => {
  for (const activeHours of [null, NIGHT_OWL, OFFICE, { start: 22, end: 6 }]) {
    for (let h = 0; h < 24; h += 1) {
      const reset = at(2026, 12, 8, h, 30);
      for (const now of [reset - 7 * DAY_MS + 20 * 60000, reset - 4 * DAY_MS, reset - 3 * HOUR]) {
        const { m, s } = overview(now, reset, { activeHours }, 50, 45);
        const where = J({ activeHours, h, now: new Date(now).toString() });
        assert.ok(s.limits.length > 0, where);
        for (let i = 1; i < s.limits.length; i++) assert.ok(s.limits[i].y >= s.limits[i - 1].y - 1e-9, `steps go back: ${where}`);
        near(s.limits[s.limits.length - 1].x1, s.span, `the steps end at the reset: ${where}`);
        assert.ok(s.limits.some((l) => l.when === "today") === (m.limit !== null), `today's step: ${where}`);
        assert.ok(s.todayIdx >= Math.floor(s.s0) && s.todayIdx <= 7, where);
      }
    }
  }
});

test("the reset's weekday that has no card is always its smaller part", () => {
  for (const activeHours of [null, NIGHT_OWL, OFFICE, { start: 22, end: 6 }, { start: 7, end: 23 }]) {
    const sb = load(at(2026, 12, 1), { activeHours });
    for (let h = 0; h < 24; h += 0.5) {
      const reset = at(2026, 12, 8) + h * HOUR;
      const r = ev(sb, `(() => { const ws = ${reset} - WEEK; const first = weekOrigin(ws); const head = activeHoursBetween(ws, dayStartAfter(ws)); const tail = activeHoursBetween(startOfDay(${reset}), ${reset}); return { shifted: first > ws, head, tail }; })()`);
      const [carded, left] = r.shifted ? [r.tail, r.head] : [r.head, r.tail];
      assert.ok(left <= carded + 1e-9, J({ activeHours, h, r }));
    }
  }
});

test("the week's last hours after the seventh day stop at the plan's ceiling when the reserve is never released", () => {
  const reset = at(2026, 12, 6, 10); // Sunday 10:00: Sunday is the first column, its last 10 hours have none
  const never = overview(at(2026, 12, 2, 15), reset, { reserve: 10, reserveRelease: 0 });
  assert.equal(never.s.limits[never.s.limits.length - 1].y, 90);
  const released = overview(at(2026, 12, 2, 15), reset, { reserve: 10, reserveRelease: 48 });
  assert.equal(released.s.limits[released.s.limits.length - 1].y, 100);
  // Already past the ceiling: the last step does not drop under the step before it
  const over = overview(at(2026, 12, 2, 15), reset, { reserve: 10, reserveRelease: 0 }, 95, 95);
  const ys = over.s.limits.map((l) => l.y);
  assert.ok(ys[ys.length - 1] >= ys[ys.length - 2] - 1e-9, J(ys));
});

// Four past weeks with the reset at Saturday 23:00, so Sunday to Saturday are the columns. Ten points a day, Saturday 30.
function lateHistory() {
  const days = {};
  for (const sunday of [at(2026, 11, 1), at(2026, 11, 8), at(2026, 11, 15), at(2026, 11, 22)]) {
    const d0 = new Date(sunday);
    for (let i = 0; i < 7; i++) {
      const end = i < 6 ? 10 * (i + 1) : 90;
      days[key(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i).getTime())] = { spent: i < 6 ? 10 : 30, endUsed: end };
    }
  }
  return days;
}

test("with a late reset, the projection learns the reset's weekday from its last column, not from the hour after the reset", () => {
  const reset = at(2026, 12, 5, 23); // this week: Sat 11-28 23:00 to Sat 12-05 23:00
  const sb = load(at(2026, 12, 2, 15), { weights: EVEN, manual: { days: lateHistory() } });
  vm.runInContext(`var __L = learnProfile(__settings.manual.days, ${reset}); var __f = forecastWeights(${J(EVEN)}, __L, ${reset});`, sb);
  const L = ev(sb, "({ n: __L.n, avg: __L.avg })");
  assert.equal(L.n, 4);
  near(L.avg[6], 30, "Saturday, the last column, is learned at its 30 points");
  near(L.avg[0], 10, "Sunday at its 10");
  const slots = ev(sb, "__f.slots");
  // slot 0 is the hour after the reset (Saturday 23:00 to midnight): no record, only the plan's share
  near(slots[0], 1 / (L.n + 1), "the hour after the reset weighs a plain Normal hour");
  // slot 7 is the Saturday before the next reset, the column: what the weeks used on Saturday, per hour of it
  const learnedSat = (30 * 7) / 90;
  near(slots[7], (L.n * learnedSat + 23 / 24) / (L.n + 1) / (23 / 24), "Saturday's 23 hours carry what Saturdays used");
  assert.ok(slots[7] > slots[1], "a heavy Saturday weighs more than Sunday");
});

test("with a late reset, the hour after the reset does not count as a whole heavy day of the pace", () => {
  const reset = at(2026, 12, 5, 23);
  const sunday = at(2026, 11, 29); // the end of the hour after the reset
  const sb = load(sunday, { weights: EVEN, manual: { days: lateHistory() } });
  const p = ev(sb, `(() => { const L = learnProfile(__settings.manual.days, ${reset}); return learnedProjection(1, ${reset}, ${sunday}, weights(), L); })()`);
  assert.ok(p.elapsed < 0.05, `an hour of week: ${p.elapsed} plan days, not a Saturday's share`);
  assert.equal(p.weeks, 4);
  for (const k of ["rate", "projected", "low", "high"]) assert.ok(Number.isFinite(p[k]), k);
  assert.ok(p.low <= p.projected && p.projected <= p.high);
  // A week that goes like the past ones ends near where they did: 90% by Saturday 23:00
  const fri = at(2026, 12, 5); // Saturday 00:00: six days of ten points behind
  const sb2 = load(fri, { weights: EVEN, manual: { days: lateHistory() } });
  const q = ev(sb2, `(() => { const L = learnProfile(__settings.manual.days, ${reset}); return learnedProjection(60, ${reset}, ${fri}, weights(), L); })()`);
  assert.ok(q.projected > 80 && q.projected < 100, `a usual week ends near 90%: ${q.projected}`);
});

test("past weeks line up with a week whose columns start the day after the reset", () => {
  const reset = at(2026, 12, 5, 23); // this week: Sat 11-28 23:00 to Sat 12-05 23:00
  const days = {};
  // The week before: Sat 11-21 23:00 to Sat 11-28 23:00, ten points a day from Sunday on
  for (let i = 0; i < 7; i++) days[key(at(2026, 11, 22 + i))] = { spent: 10, endUsed: 10 * (i + 1) };
  const sb = load(at(2026, 12, 2, 15), { manual: { days } });
  const wk = ev(sb, `pastWeeks(__settings.manual.days, ${reset}, 1)[0]`);
  near(wk.pts[0].x, -1 / 24, "it starts at its reset, an hour before Sunday");
  assert.deepEqual(wk.pts.slice(1).map((p) => [p.x, p.y]), [[1, 10], [2, 20], [3, 30], [4, 40], [5, 50], [6, 60], [7, 70]], "Sunday is the first column, as this week");
  // A reading after the next reset (Sat 23:30) started that Saturday over at 1%: that date belongs to the week after
  days[key(at(2026, 11, 28))] = { spent: 1, endUsed: 1 };
  const sb2 = load(at(2026, 12, 2, 15), { manual: { days } });
  const wk2 = ev(sb2, `pastWeeks(__settings.manual.days, ${reset}, 1)[0]`);
  assert.equal(wk2.pts[wk2.pts.length - 1].x, 6, "the Saturday that holds the week after's number is dropped");
  assert.equal(wk2.end, 60);
});
