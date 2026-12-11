// Fake usage data for the layout tests. Time is frozen at Wednesday 2026-10-28 18:00 (the tests run in
// the America/Sao_Paulo time zone) and the weekly limit resets on Monday 2026-11-02 at 15:00. Monday has more of its
// hours before that reset than after it, so the day columns run Tuesday to Monday and the 9 hours after the reset are
// the narrow stretch with no card (weekOrigin); morningreset has the other layout.
// Nothing here is real usage data.

const HOUR = 3600000;
const DAY = 86400000;
const NOW = new Date(2026, 9, 28, 18, 0, 0).getTime();
const RESETS_AT = new Date(2026, 10, 2, 15, 0, 0).getTime();
const key = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const TODAY = new Date(2026, 9, 28).getTime();

// The week started Monday 15:00, so 2.125 plan days have passed and 4.875 are left. The level counts the hours the
// pace so far would leave without Claude before the reset (it reaches 100% at T, hours = reset - T): 0 h Free, up to
// 5 h Moderate, up to 24 h Tight, above that Pause. With no active hours (as here) the last 24 h before the reset are the
// day to spend and only the hours before them count. The base week is at 31%: T is about 3 h before the reset, on the
// last day, so the week reads Free. The verdict reads today instead: today's use over today's budget (0.7 Moderate, 1.0 Tight, 1.4 Pause), and 95% used
// is Pause. Each level scenario is built so both read the same level.
// LEVEL_OF says which level each level scenario must read; the layout run checks it on the page.
function base() {
  return {
    language: "en",
    claudeConnected: true,
    notifyAll: false,
    showExtra: true,
    weights: [1, 1, 1, 1, 1, 1, 1],
    manual: {
      anchor: RESETS_AT,
      updatedAt: NOW - 2 * 60000,
      via: "sync",
      weekly: { used: 31, resetsAt: RESETS_AT },
      fiveHour: { used: 58, resetsAt: NOW + 2 * HOUR + 10 * 60000, at: NOW - 2 * 60000 },
      dayStart: { day: key(NOW), at: NOW - 9 * HOUR, used: 19 },
      days: {
        [key(TODAY - 2 * DAY)]: { spent: 8, budget: 14.3, endUsed: 8 },
        [key(TODAY - 1 * DAY)]: { spent: 11, budget: 13.9, endUsed: 19 },
        [key(TODAY)]: { spent: 12, budget: 14, endUsed: 31 },
      },
    },
    readings: [],
    sessions: [],
    extra: { limit: 20, spent: 4.2, balance: 15.8, currency: "USD", autoReload: false, at: NOW - 3600000 },
    // History, This week from Claude: a long product name too, to see it fit
    products: {
      rows: [
        { key: "code", name: "Claude Code", pct: 22 },
        { key: "chat", name: "Chat", pct: 7 },
        { key: "long", name: "A product with a rather long name for its row", pct: 2 },
      ],
      at: NOW - 2 * 60000,
      resetsAt: RESETS_AT,
    },
    resets: { left: 1, total: 2, endsAt: RESETS_AT + DAY, usableNow: true, at: NOW - 2 * 60000 },
  };
}

const SCENARIOS = {
  // 36% used, 12 of it today (under its budget of 14, Moderate): the pace reaches 100% about 27 h before the reset,
  // 3 h before the last day
  moderate: (s) => {
    s.manual.weekly.used = 36;
    s.manual.dayStart.used = 24;
    s.manual.days[key(TODAY - DAY)] = { spent: 16, budget: 13.9, endUsed: 24 };
    s.manual.days[key(TODAY)] = { spent: 12, budget: 14, endUsed: 36 };
    return s;
  },
  // 5% used, all of it today: the pace never reaches 100% before the reset, and the two quiet days before left their share
  // to today (17.8%, 1.24 times its own 14.3%), so the verdict has Room
  free: (s) => {
    s.manual.weekly.used = 5;
    s.manual.dayStart.used = 0;
    s.manual.days[key(TODAY)] = { spent: 5, budget: 17.8, endUsed: 5 };
    s.manual.days[key(TODAY - DAY)] = { spent: 0, budget: 14, endUsed: 0 };
    s.manual.days[key(TODAY - 2 * DAY)] = { spent: 0, budget: 14, endUsed: 0 };
    s.manual.fiveHour.used = 22;
    return s;
  },
  // 39% used, and today went past its budget (Tight): the pace reaches 100% about 36 h before the reset, 12 h before
  // the last day
  tight: (s) => {
    s.manual.weekly.used = 39;
    s.manual.dayStart.used = 21;
    s.manual.days[key(TODAY - DAY)] = { spent: 15, budget: 13.9, endUsed: 21 };
    s.manual.days[key(TODAY - 2 * DAY)] = { spent: 6, budget: 14.3, endUsed: 6 };
    s.manual.days[key(TODAY)] = { spent: 18, budget: 15.7, endUsed: 39 };
    s.manual.fiveHour.used = 81;
    return s;
  },
  // The week is almost used up: 96% reads Pause on its own (95% or more)
  pause: (s) => {
    s.manual.weekly.used = 96;
    s.manual.dayStart.used = 70;
    s.manual.days[key(TODAY - DAY)] = { spent: 40, budget: 13.9, endUsed: 70 };
    s.manual.days[key(TODAY - 2 * DAY)] = { spent: 30, budget: 14.3, endUsed: 30 };
    s.manual.days[key(TODAY)] = { spent: 26, budget: 6, endUsed: 96 };
    s.manual.fiveHour.used = 93;
    return s;
  },
  // The last day: the reset is 20 h away and the pace ends far under the goal, so the week turns to the accent
  lastday: (s) => {
    const resetsAt = NOW + 20 * HOUR;
    s.manual.anchor = resetsAt;
    s.manual.weekly = { used: 70, resetsAt };
    s.manual.dayStart.used = 62;
    s.manual.days = {};
    [10, 22, 34, 41, 50, 58, 62].forEach((end, i, all) => {
      s.manual.days[key(TODAY - (7 - i) * DAY)] = { spent: end - (all[i - 1] || 0), budget: 14, endUsed: end };
    });
    s.manual.days[key(TODAY)] = { spent: 8, budget: 30, endUsed: 70 };
    return s;
  },
  // A reset early in the day (Tuesday 08:00): the reset's day is the first column and the week's last 8 hours, after
  // the seventh day, are the stretch with no card
  morningreset: (s) => {
    const resetsAt = new Date(2026, 10, 3, 8).getTime();
    s.manual.anchor = resetsAt;
    s.manual.weekly = { used: 24, resetsAt };
    s.manual.dayStart.used = 12;
    s.manual.days = { [key(TODAY - DAY)]: { spent: 12, budget: 15.8, endUsed: 12 }, [key(TODAY)]: { spent: 12, budget: 15, endUsed: 24 } };
    return s;
  },
  // The reset still ahead in the calendar week (Friday 15:00, Sunday to Saturday): the week began last Friday, so its
  // first days wrap around into the loop after the reset, each card there with next week's day under it
  resetahead: (s) => {
    const resetsAt = new Date(2026, 9, 30, 15).getTime();
    s.manual.anchor = resetsAt;
    s.manual.weekly = { used: 56, resetsAt };
    s.manual.dayStart.used = 44;
    s.manual.days = {
      [key(TODAY - 5 * DAY)]: { spent: 4, budget: 6, endUsed: 4 },
      [key(TODAY - 4 * DAY)]: { spent: 10, budget: 14, endUsed: 14 },
      [key(TODAY - 3 * DAY)]: { spent: 8, budget: 14, endUsed: 22 },
      [key(TODAY - 2 * DAY)]: { spent: 12, budget: 14, endUsed: 34 },
      [key(TODAY - DAY)]: { spent: 10, budget: 13.5, endUsed: 44 },
      [key(TODAY)]: { spent: 12, budget: 14, endUsed: 56 },
    };
    s.products.resetsAt = resetsAt;
    return s;
  },
  // Last week's readings, with the reset each one waited for: its line runs from Sunday to the reset on Monday and drops
  // to where this week starts
  lastweek: (s) => {
    const prev = RESETS_AT - 7 * DAY;
    s.readings = [[-90, 70, prev], [-78, 74, prev], [-68, 79, prev], [-56, 83, prev], [-50, 2, RESETS_AT], [-30, 14, RESETS_AT], [-6, 22, RESETS_AT], [0, 31, RESETS_AT]]
      .map(([h, w, wr]) => ({ at: NOW + h * HOUR, w, s: 40, sr: null, wr }));
    return s;
  },
  // No session reading: the session cannot be rated
  notrated: (s) => {
    s.manual.fiveHour = null;
    return s;
  },
  // The session resets in 12 minutes: its reset line turns into the warning
  sessionsoon: (s) => {
    s.manual.fiveHour = { used: 74, resetsAt: NOW + 12 * 60000, at: NOW - 2 * 60000 };
    return s;
  },
  // The reading is over an hour old
  stale: (s) => {
    s.manual.updatedAt = NOW - (1 * HOUR + 12 * 60000);
    return s;
  },
  // No internet connection (the page is told it is offline)
  offline: (s) => {
    s.manual.updatedAt = NOW - 18 * 60000;
    return s;
  },
  // Today is a day off in the plan: nothing to rate or spend
  dayoff: (s) => {
    s.weights = [1, 1, 1, 0, 1, 1, 1]; // Wednesday
    s.manual.weekly.used = 19;
    s.manual.days[key(TODAY)] = { spent: 0, budget: 0, endUsed: 19 };
    return s;
  },
  // Three months of readings with gaps, and sessions that mostly start in the morning: every part of History is filled
  history: (s) => {
    // Each week's end of day adds up its days from the reset day (a day without a reading still used its share)
    let end = 0;
    for (let i = 99; i >= 3; i--) {
      const spent = [6, 9, 12, 8, 14, 10, 7, 13, 5, 11][i % 10];
      const ms = TODAY - i * DAY;
      end = new Date(ms).getDay() === new Date(RESETS_AT).getDay() ? spent : Math.min(end + spent, 100);
      if (i % 7 === 3 || i % 11 === 5) continue; // days without a reading
      s.manual.days[key(ms)] = { spent, budget: 14, endUsed: end };
    }
    const starts = [8, 8, 9, 9, 10, 14, 15, 8, 9, 19];
    s.sessions = Array.from({ length: 30 }, (_, i) => ({ sr: TODAY - (i + 1) * DAY + (starts[i % 10] + 5) * HOUR, peak: 20 + i }));
    return s;
  },
  // No readings in the last 90 days and no sessions: the empty states of History
  histempty: (s) => {
    s.manual.days = {};
    return s;
  },
  // A refresh is running
  updating: (s) => s,
  // Extra usage turned off in Settings
  noextra: (s) => {
    s.showExtra = false;
    return s;
  },
  // Extra usage is on in Settings but the account has none: the block shows its empty state
  extraempty: (s) => {
    delete s.extra;
    return s;
  },
  // Active hours from 09:00 to 01:00: the chart shades the nights and the plan stands still in them
  active: (s) => {
    s.activeHours = { start: 9, end: 1 };
    return s;
  },
  // Active hours, and the pace runs out on the last day (Sunday 21:56, about 9 active hours before the reset): Tight eased
  // to Moderate, the week bar ends calm at 100% with "last day" under it
  outlastday: (s) => {
    s.activeHours = { start: 9, end: 1 };
    s.manual.weekly.used = 34;
    s.manual.days[key(TODAY)] = { spent: 15, budget: 14, endUsed: 34 };
    return s;
  },
  // Not signed in to Claude: the header offers to connect. Active hours are on, so Settings shows its longest form.
  noaccount: (s) => {
    s.claudeConnected = false;
    s.manual.via = "manual";
    s.activeHours = { start: 9, end: 1 };
    return s;
  },
  // The "4 wk" key on, with four past weeks recorded (one reached 100% on its sixth day), and a session earlier today:
  // the past weeks are dashed lines in the chart
  pastweeks: (s) => {
    s.pastWeeks = true;
    const ends = [[12, 25, 38, 48, 52, 66, 71], [18, 33, 52, 61, 64, 80, 88], [25, 47, 63, 74, 78, 94, 97], [28, 52, 70, 86, 91, 100, 100]];
    ends.forEach((week, k) => {
      const first = new Date(2026, 9, 26 - 7 * (k + 1)).getTime();
      week.forEach((endUsed, i) => {
        s.manual.days[key(first + i * DAY + 12 * HOUR)] = { spent: 5, budget: 14, endUsed };
      });
    });
    s.sessions = [{ sr: NOW - 3 * HOUR, peak: 71 }];
    // Close readings today (15 min apart), so Today by hour has measured bars: 10:00, 11:00, 13:00 and 16:00
    const s1 = NOW - 3 * HOUR;
    const s2 = s.manual.fiveHour.resetsAt;
    s.readings = [[-8, 19, s1], [-7.75, 21, s1], [-7, 21, s1], [-6.75, 23.5, s1], [-5, 23.5, s1], [-4.75, 26, s1], [-2, 26, s2], [-1.75, 29, s2], [-0.25, 29, s2], [0, 31, s2]]
      .map(([h, w, sr]) => ({ at: NOW + h * HOUR, w, s: 40, sr }));
    return s;
  },
  // The 5-hour limit was hit at 16:35 today (readings a few minutes apart: an exact padlock) and Claude is back at 19:10,
  // and yesterday's at 15:30 came after a long gap (a hollow padlock). No extra usage, so both lock their hours.
  sessionlock: (s) => {
    delete s.extra;
    const sr = NOW + 1 * HOUR + 10 * 60000;
    const srY = TODAY - DAY + 17 * HOUR;
    s.manual.fiveHour = { used: 100, resetsAt: sr, at: NOW - 2 * 60000 };
    s.readings = [
      { at: srY - 4 * HOUR, w: 12, s: 50, sr: srY },
      { at: srY - 1.5 * HOUR, w: 15, s: 100, sr: srY },
      { at: NOW - 3 * HOUR, w: 22, s: 30, sr },
      { at: NOW - 1.5 * HOUR, w: 29, s: 96, sr },
      { at: NOW - 85 * 60000, w: 31, s: 100, sr },
      { at: NOW - 2 * 60000, w: 31, s: 100, sr },
    ];
    return s;
  },
  // No reading from Tuesday 20:00 to Wednesday 15:30, while the week went from 19% to 29%: the gap gets its dots, its
  // ruler and its bars, and the hours nothing says anything about get static on the HRS strip. Active hours 08:00 to 24:00.
  gap: (s) => {
    const sr = s.manual.fiveHour.resetsAt;
    const srY = TODAY - DAY + 21 * HOUR;
    s.activeHours = { start: 8, end: 0 };
    s.readings = [
      { at: TODAY - DAY + 19 * HOUR, w: 17, s: 40, sr: srY },
      { at: TODAY - DAY + 20 * HOUR, w: 19, s: 55, sr: srY },
      { at: TODAY + 15.5 * HOUR, w: 29, s: 30, sr },
      { at: NOW - 2 * 60000, w: 31, s: 58, sr },
    ];
    return s;
  },
  // The same limits with extra usage set up: nothing was blocked, so amber marks and no locked band
  lockextra: (s) => {
    const extra = s.extra;
    s = SCENARIOS.sessionlock(s);
    s.extra = extra;
    return s;
  },
  // The past weeks of "pastweeks" with "Follow my usual week" on (Settings > Plan): the plan takes the suggested weights
  autoplan: (s) => {
    s = SCENARIOS.pastweeks(s);
    s.autoWeights = true;
    return s;
  },
  // Nothing read yet (first run): the Overview asks for a first reading
  nodata: (s) => {
    s.claudeConnected = false;
    delete s.manual;
    return s;
  },
};

function settingsFor(name, language = "en") {
  const s = SCENARIOS[name](base());
  s.language = language;
  return s;
}

// The level the verdict must read in each level scenario (the week's level, from the hours locked out).
// Free with room to spend lights the Room mark of the ruler instead of Free.
const LEVEL_OF = { free: "room", moderate: "moderate", tight: "tight", pause: "pause" };

module.exports = { NOW, SCENARIOS: Object.keys(SCENARIOS), LEVEL_OF, settingsFor };
