// Numbers behind the overview

function compute(src) {
  const now = Date.now();
  const today = dayKey(now);
  let { weekly: w, fiveHour: f, dayStart: ds } = src.data;
  let rolled = false;

  // The week rolled over after the last reading: assume 0% since the reset
  if (w.resetsAt <= now) {
    const resetsAt = nextReset(w.resetsAt, now);
    const lastReset = resetsAt - WEEK;
    w = { used: 0, resetsAt };
    ds = { day: today, at: Math.max(lastReset, startOfDay(now)), used: 0 };
    f = null;
    rolled = lastReset;
  } else if (w.resetsAt - now > WEEK) {
    // A reset more than a week away cannot be this week's: it is the same weekly cycle, some weeks ahead
    w = { ...w, resetsAt: nextReset(w.resetsAt, now) };
  }

  const days = mergedDays();
  const entry = !rolled && days[today];
  const g = goalSettings();
  // Where the week stood when today began. Without a reading yet today, the budget starts from what is left now.
  const dsToday = Boolean(ds && ds.day === today);
  let usedStart = dsToday ? ds.used : w.used;
  const spent = dsToday ? (entry ? entry.spent : Math.max(w.used - ds.used, 0)) : 0;
  // The week went down without a reset (Claude gave part of it back): today's use counts from the lower number,
  // as if the give-back came first. saveManual keeps dayStart that way; this covers a record saved before it did.
  if (dsToday && w.used + 0.5 < usedStart) usedStart = Math.max(w.used - spent, 0);
  // The budget uses the current weights, goal and reserve; spend comes from the day record
  const budget = planBudget(usedStart, w.resetsAt, now, g);
  const leftAtDayStart = 100 - usedStart;
  // Above the plan's ceiling the use comes from the emergency reserve: the reserve mode, until the goal
  const ceiling = planCeiling(now, w.resetsAt, g);
  const reserveMode = g.reserve > 0 && asShownPct(w.used) > asShownPct(ceiling) && asShownPct(w.used) < g.goal;
  // An Off day has no budget, so no ratio: it is not rated, whatever was used. Nor is a day on the reserve:
  // its plan is spent, so it shows what came from the reserve instead.
  // Nor are the hours after a reset that falls past the end of the active hours (dayIdle): no plan time today
  const idle = dayIdle(now, w.resetsAt);
  const dayOff = isDayOff(now) || idle;
  const todayRatio = dayOff || reserveMode ? 0 : budget > 0 ? spent / budget : spent > 0 ? 2 : 0;
  const perDay = perNormalDay(100 - w.used, w.resetsAt, now);

  let five = null;
  if (f) {
    const valid = f.resetsAt ? f.resetsAt > now : now - (f.at || src.data.updatedAt) < 5 * HOUR;
    if (valid) five = f;
  }
  const pace = sessionPace(five, now);
  // What the past weeks taught (learn.js) and where this week ends with it
  const learn = learnProfile(days, w.resetsAt);
  const drops = rolled ? [] : weekDrops((state.settings && state.settings.readings) || [], w.resetsAt - WEEK, now);
  // What Claude gave back this week: it still counts toward the pace, since it was used
  const given = drops.reduce((s, d) => s + d.from - d.to, 0);
  // While the session is at its limit (and no extra usage carries on) the week cannot move until the session resets:
  // the projection waits for that
  const extra = state.settings && state.settings.extra;
  const lockedUntil = five && five.resetsAt > now && asShownPct(five.used) >= 100 && !extraCoversLimit(extra) ? five.resetsAt : null;
  const proj = learnedProjection(w.used, w.resetsAt, now, weights(), learn, given, lockedUntil || now);
  const forecast = forecastWeek(w, now, proj);
  const m = { now, today, g, usedStart, ceiling, reserveMode, budget, spent, dayOff, idle, todayRatio, leftAtDayStart, w, perDay, five, pace, days, rolled, forecast, learn, proj, drops, given };
  // Today's own share of the plan; the rest of today's budget was carried over from earlier days
  m.planToday = planDayShare(now, w.resetsAt, weights(), g);
  m.lv = computeLevels(m);
  m.head = headroom(m);
  // Early in a week with history (usualPaceOnly) the projection is only an early guess from the past weeks: the
  // week's color follows the verdict (Tight at most), and nothing on the screen warns of the limit from that guess
  // (no limit chips, no broken bar, no time locked out on the chart). Today's own warnings stay.
  m.guess = usualPaceOnly(m) && !weekAtPause(w.used, hoursToReset(m));
  if (m.guess) m.lv.week = Math.min(m.head.level, 2);
  // The last day with room to spend: the risk is leaving it unused, not running out, so the week takes the accent
  m.endRoom = Boolean(m.lv.weekRoom) && w.resetsAt - now <= DAY;
  // Where the week can go today, and whether today's pace lasts until the end of the day
  m.limit = todayLimit(m);
  m.dayEnd = todayEnd(now, w.resetsAt);
  const activeUse = m.limit === null || rolled ? null : todayActiveUse((state.settings && state.settings.readings) || [], now);
  m.todayPace = activeUse ? todayPace(activeUse.spent, m.limit - w.used, activeUse.start, now, m.dayEnd) : null;
  m.math = mathRows(m);
  m.week = weekPlan(m);
  return m;
}

// Forecast from the projection p (learnedProjection in learn.js). With no past week to learn from it waits for
// 1% used, since a pace of nothing says nothing; with past weeks the usual pace answers from the start.
// Where the week's use went down without a reset (Claude gave part of the week back), from the readings log
// (core.js): [{ at, from, to }], at being the reading that first showed the lower number. A drop under one point is noise.
function weekDrops(readings, weekStart, now) {
  const out = [];
  let last = null;
  const list = (readings || []).filter((r) => r && Number.isFinite(r.at) && Number.isFinite(r.w) && r.at >= weekStart && r.at <= now);
  for (const r of list.sort((a, b) => a.at - b.at)) {
    if (last && r.w < last.w - 0.5) out.push({ at: r.at, from: last.w, to: r.w });
    last = r;
  }
  return out;
}

// Where the week can go today, in % of the week (where it stood when the day began plus today's budget), or null on a
// day that is not rated (a day off, no active hours left, the plan spent and the reserve in use)
function todayLimit(m) {
  if (m.dayOff || m.reserveMode) return null;
  return Math.min(m.usedStart + m.budget, m.g.goal);
}

// Today's use inside the active hours, for today's pace, from the readings: { spent, start }. Between two readings the
// rise is taken as spread evenly over that time, and only its part inside today and inside the active hours counts: a
// use early in the morning, before the window, does not make the pace look fast (it still lowers what is left).
// start is where the first stretch with such use began, never before the day began. null when there is none.
function todayActiveUse(readings, now) {
  const dayStart = startOfDay(now);
  const list = (readings || []).filter((r) => r && Number.isFinite(r.at) && Number.isFinite(r.w) && r.at <= now).sort((x, y) => x.at - y.at);
  let spent = 0;
  let start = null;
  let prev = null;
  for (const r of list) {
    const rise = prev ? r.w - prev.w : 0;
    if (rise > 0 && r.at > dayStart && r.at > prev.at) {
      const from = Math.max(prev.at, dayStart);
      const part = (activeHoursBetween(from, r.at) * HOUR) / (r.at - prev.at);
      if (part > 0) {
        spent += rise * part;
        if (start === null) start = from;
      }
    }
    prev = r;
  }
  return spent > 0 ? { spent, start } : null;
}

// Where the week can stand at the end of each day of weekPlan (m.week), for the days ahead (null for the others):
// today ending on its limit (or where the week already is, when that is more), then each day ahead spending its own
// budget. The day cards and the chart's steps both show it.
function dayEnds(m) {
  let to = Math.max(m.w.used, m.usedStart + (m.budget || 0));
  return m.week.map((d) => {
    if (d.when !== "future") return null;
    if (d.budget > 0) to = Math.min(to + d.budget, 100);
    return to;
  });
}

function forecastWeek(w, now, p) {
  if (w.used >= 100) return { kind: "out" };
  if (!p || (!p.weeks && w.used < 1)) return { kind: "early" };
  // Judged on the projection as shown (whole percent), the same number the levels rate
  if (asShownPct(p.projected) <= 100) return { kind: "fits", spare: Math.max(100 - p.projected, 0), perDay: p.rate };
  // The walk can run past the reset when the last day is short; fall back to the reset itself
  return { kind: "short", eta: paceReaches(100, w.used, p.rate, p.from ?? now, w.resetsAt, p.w) || w.resetsAt, perDay: p.rate };
}

// Status level

const LEVEL_KEYS = ["free", "moderate", "tight", "pause"];
const levelName = (i) => t(`level.${LEVEL_KEYS[i]}.name`);
const levelGuide = (i) => t(`level.${LEVEL_KEYS[i]}.guide`);

function warnAt() {
  return Number(state.settings && state.settings.fiveHourThreshold) || 75;
}

// Hours from now to the week's reset
const hoursToReset = (m) => (m.w.resetsAt - m.now) / HOUR;

// The plan by the end of the day, ms -> % of the week. A day is a limit, not an hourly pace: every day expects its
// whole share from its start, so the value at any moment is where the plan stands at the end of that day (the reset,
// on the last one), and a little use early in the day is never "ahead of the plan". After a give-back it starts again
// from where the week fell to and walks to the goal at the reset with the plan's own shape, so it keeps meaning "on
// plan from here". The budget does not use this line.
function expectedLine(m, w = weights()) {
  const dayEnd = (ms) => Math.min(dayStartAfter(ms), m.w.resetsAt);
  let f = (ms) => expectedUsed(m.w.resetsAt, dayEnd(ms), w, m.g);
  for (const d of [...(m.drops || [])].sort((x, y) => x.at - y.at)) {
    const prev = f;
    const e0 = prev(d.at);
    const room = m.g.goal - e0;
    if (!(room > 0.5)) continue; // at the very end of the plan there is nothing left to start again
    const scale = (m.g.goal - d.to) / room;
    f = (ms) => (ms < d.at ? prev(ms) : d.to + (prev(ms) - e0) * scale);
  }
  return f;
}

// One level per module, from the cutoffs in core.js, plus the numbers behind them
function computeLevels(m) {
  const expected = expectedLine(m)(m.now);
  const weekRatio = expected > 0 ? m.w.used / expected : null;
  // Where the week ends (m.proj, from compute): null only while the week is too young and there is no past week
  const proj = m.proj;
  // As shown: the projection appears as a whole percent
  const projRatio = proj ? asShownPct(proj.projected) / 100 : null;
  // The same pace as the projection and the dashed line: when it reaches LOCK_AT and how long before the reset
  const lock = proj ? weekLockout(m.w.used, proj.rate, proj.from ?? m.now, m.w.resetsAt, proj.w, m.g.goal) : null;
  const lockLevel = lock ? levelFromLockout(lock.hours) : null;
  // The limit runs out on the last day before the reset (core.js LAST_DAY_HOURS), the day to spend. A week already at
  // its limit is a fact, not a forecast, so it never counts as one.
  const lastDay = Boolean(lock) && m.w.used < 100 && isLastDayLock(lock.at, m.w.resetsAt);
  // The week's level counts the hours locked out as core.js rates them: with active hours all of them, one step lighter
  // on the last day; without them only the hours before the last day. The projection keeps the real hours, so the
  // forecast still shows when the week runs out and for how long.
  const active = Boolean(activeHours());
  const rated = lock ? (m.w.used >= 100 ? lock.hours : ratedLockHours(lock, m.w.resetsAt)) : null;
  const ease = lastDay && active;
  const ratedLevel = lock ? easeLastDay(levelFromLockout(rated), ease) : null;
  const lv = {
    session: m.five ? sessionLevel(m.five.used, m.now, m.five.resetsAt) : null,
    week: weekLevel(m.w.used, rated, weekRatio, hoursToReset(m), ease), // the hours locked out, see core.js
    today: m.dayOff || m.reserveMode ? null : m.budget > 0 || m.spent > 0 ? levelFromRatio(m.todayRatio) : null,
    projection: m.w.used >= 100 ? 3 : lockLevel,
  };
  // How much to slow down: only once the hours that count reach Moderate
  const slow = ratedLevel >= 1 ? slowDownPct(m.w.used, proj.projected, m.g.goal) : null;
  // The pace the plan asks for (to end at the ceiling at the reset) and the pace so far, both in % per weighted day
  const need = proj && proj.left > 0.05 ? Math.max(m.ceiling - m.w.used, 0) / proj.left : null;
  const doing = proj ? proj.rate : null;
  // The week's room to spend, a forecast: no lockout ahead, and the pace ends well under the plan's ceiling (more than
  // ROOM_GAP points). The week bar and the chart show it; the verdict has its own room, today's (todayRoom).
  const weekRoom = !m.reserveMode && lockLevel === 0 && m.w.used < 100 && m.forecast.kind !== "early"
    && asShownPct(proj.projected) < asShownPct(m.ceiling) - ROOM_GAP;
  return { ...lv, expected, weekRatio, proj, projRatio, lock, lastDay, active, rated, slow, need, doing, weekRoom };
}

// Room to spend today, a fact: earlier days left part of their share unused and it came into today, so today's budget
// is well over the plan's own share of today (ROOM_TODAY times, by ROOM_TODAY_MIN points or more), and today is still Free
function todayRoom(m) {
  if (m.reserveMode || m.dayOff || m.lv.today !== 0 || !(m.planToday > 0)) return false;
  return m.budget >= ROOM_TODAY * m.planToday && asShownPct(m.budget - m.planToday) >= ROOM_TODAY_MIN;
}

// The projection rests on the past weeks alone: this week has under MIN_WEIGHTED_DAYS or under 1% of its own
const usualPaceOnly = (m) => Boolean(m.proj && m.proj.weeks > 0 && (m.proj.elapsed < MIN_WEIGHTED_DAYS || m.w.used < 1));

// The session is at its limit right now (and no extra usage carries on): nothing can be used until it resets
const sessionLocked = (m) => Boolean(m.five && m.five.resetsAt > m.now && asShownPct(m.five.used) >= 100 && !extraCoversLimit(state.settings && state.settings.extra));

// The answer to "what should I do now?" follows facts only, never the projection: today's use against today's budget
// (the budget already gives the rest of the week its share, so keeping to it keeps the week safe). Facts raise it: the
// week at the limit or at WEEK_PAUSE_AT or more (see weekAtPause), the session at its limit. Where the week is heading
// is the week bar's to say.
function headroom(m) {
  const signals = [];
  const add = (level, reason, until) => signals.push({ level, reason, until });

  // Early in a week with history the projection is mostly the past weeks and a few noisy hours, not this week: the
  // answer follows today's budget instead (Tight at most). The chips still show where the usual pace leads.
  const base = m.lv.today ?? 0;
  if (m.w.used >= 100) add(3, t("reason.weekAt", { pct: pct(m.w.used) }), m.w.resetsAt);
  else if (weekAtPause(m.w.used, hoursToReset(m))) add(3, t("reason.weekAt", { pct: pct(m.w.used) }), m.w.resetsAt);
  if (sessionLocked(m)) add(3, t("reason.sessionLocked", { when: fmtTime(m.five.resetsAt) }), m.five.resetsAt);
  if (base > 0) add(base, t("reason.todayOver", { pct: pct(m.todayRatio * 100) }), Math.min(dayStartAfter(m.now), m.w.resetsAt));

  const level = Math.max(base, ...signals.map((s) => s.level));
  const top = signals.filter((s) => s.level === level);
  // When the current level eases (its last signal fades) and which level it drops to
  const topUntils = top.filter((s) => s.until).map((s) => s.until);
  const nextLevel = signals.filter((s) => s.level < level).reduce((a, s) => Math.max(a, s.level), 0);
  const extra = state.settings && state.settings.extra;
  const credits = level === 3 && extra && extra.balance > 0
    ? ` ${t("reason.credits", { amount: fmtMoney(extra.balance, extra.currency, extra.symbol) })}`
    : "";
  return {
    level,
    room: level === 0 && todayRoom(m),
    reserve: m.reserveMode,
    name: levelName(level),
    guide: levelGuide(level),
    reason: (level === 0 ? freeReason(m) : top.map((s) => s.reason).join(" ")) + credits,
    until: level > 0 && topUntils.length ? Math.max(...topUntils) : null,
    next: nextLevel,
  };
}

function freeReason(m) {
  const parts = [];
  if (m.five) parts.push(t("reason.free.session", { pct: pct(m.five.used) }));
  parts.push(t("reason.free.week", { pct: pct(m.w.used) }));
  if (m.budget > 0) parts.push(t("reason.free.today", { pct: pct(m.todayRatio * 100) }));
  const text = parts.join(", ");
  const sentence = text.charAt(0).toUpperCase() + text.slice(1) + ".";
  // With room today, say how much more today has than its usual share: a fact, like the rest of the verdict
  if (todayRoom(m)) return `${sentence} ${t("reason.free.room", { pct: pct(m.budget - m.planToday) })}`;
  return sentence;
}

// The hours locked out as the screen writes them: "12 h", or "2 d" above 48 h (see lockShown)
function lockDur(hours) {
  const s = lockShown(hours);
  return t(s.unit === "d" ? "dur.lockDays" : "dur.lockHours", { n: s.n });
}
// The cutoffs of the hours locked out ({ a: "0 h", b: "5 h", c: "24 h" }), read from LOCK_CUTS so the
// Math drawer and Help say what the code does
function lockCutoffs() {
  const [a, b, c] = LOCK_CUTS.map((h) => t("dur.lockHours", { n: h }));
  return { a, b, c };
}
// The same for the session's minutes without Claude ({ a: "0 min", b: "30 min", c: "90 min" }), from SESSION_LOCK_CUTS
function sessionCutoffs() {
  const [a, b, c] = SESSION_LOCK_CUTS.map((n) => t("dur.lockMin", { n }));
  return { a, b, c };
}

// "Show the math": for each module, the rows that explain its number and its level.
// Each row is [label key, value]; the screens translate the label.
function mathRows(m) {
  const f2 = (x) => (x === null || x === undefined ? "–" : fmtNum(x, 2, 2));
  const lvName = (i) => (i === null || i === undefined ? t("level.none.name") : levelName(i));
  const L = m.lv;
  const rows = {};
  // The session: where its pace so far ends, or % used in its first minutes (sessionLevel in core.js)
  const sLock = m.five ? sessionLockout(m.five.used, m.now, m.five.resetsAt) : null;
  const sPause = m.five && m.five.resetsAt
    && asShownPct(m.five.used) > SESSION_PAUSE_AT && (m.five.resetsAt - m.now) / MIN > SESSION_PAUSE_MIN;
  rows.session = m.five
    ? [
        ["math.used", pct(m.five.used)],
        ...(sLock
          ? [
              ["math.hitsLock", sLock.at === null ? t("math.notBeforeReset") : fmtWhen(sLock.at, m.now)],
              ["math.minutesLocked", t("dur.lockMin", { n: sLock.minutes })],
              ["math.cutoffsSessionPace", t("math.cutoffsSessionPaceValue", sessionCutoffs())],
            ]
          : [["math.cutoffsSession", t("math.cutoffsSessionValue")]]),
        ...(sPause ? [["math.sessionPause", t("math.sessionPauseValue", { pct: `${SESSION_PAUSE_AT}%` })]] : []),
        ["math.level", lvName(L.session)],
        ...(m.five.resetsAt ? [["math.resetsIn", fmtDur(m.five.resetsAt - m.now)]] : []),
      ]
    : [["math.noReading", "–"]];
  // When the pace reaches LOCK_AT, the hours that leaves without Claude, and how much to slow down
  const lockRows = L.lock
    ? [
        ["math.hitsLock", L.lock.at === null ? t("math.notBeforeReset") : fmtWhen(L.lock.at, m.now)],
        ["math.hoursLocked", lockDur(L.lock.hours)],
        // The last day before the reset weighs less (core.js LAST_DAY_HOURS): one level lighter with active hours,
        // and without them only the hours before it count
        ...(L.lastDay && L.active ? [["math.lastDay", t("math.lastDayEase")]] : []),
        ...(!L.active && L.lock.at !== null && m.w.used < 100 ? [["math.hoursCounted", lockDur(L.rated)]] : []),
        ["math.slowNeeded", L.slow === null ? "–" : `~${L.slow}%`],
      ]
    : [];
  // The plan days up to the end of today (the plan counts a day whole from its start: expectedLine)
  const elapsed = weightedDays(m.w.resetsAt - WEEK, Math.min(dayStartAfter(m.now), m.w.resetsAt));
  const total = weightedDays(m.w.resetsAt - WEEK, m.w.resetsAt);
  rows.week = [
    ["math.used", pct(m.w.used)],
    // After a give-back the line starts again from the drop, so the share of plan days no longer explains it
    ["math.expected", m.drops && m.drops.length ? pct(L.expected) : `${pct(L.expected)} (${fmtNum(elapsed)} / ${fmtNum(total)})`],
    ["math.usedOverExpected", f2(L.weekRatio)],
    // The reserve and the plan's ceiling now (100% minus the reserve still held)
    ...(m.g.reserve
      ? [
          ["math.reserve", t("math.reserveValue", { left: pct(reserveLeft(m.w.used, m.g)), size: pct(m.g.reserve) })],
          ["math.ceiling", pct(m.ceiling)],
        ]
      : []),
    ...(L.need !== null ? [["math.need", t("math.perDayValue", { pct: fmtNum(L.need, 0, 1) })], ["math.doing", t("math.perDayValue", { pct: fmtNum(L.doing, 0, 1) })]] : []),
    // The level: the hours locked out once there is a projection, used / expected before that (see weekLevel)
    ...(L.proj
      ? [
          ...lockRows,
          ["math.cutoffsProjection", t("math.cutoffsProjectionValue", lockCutoffs())],
        ]
      : [
          ["math.weekScale", t("math.weekScaleRatio")],
          ["math.cutoffsRatio", t("math.cutoffsRatioValue")],
        ]),
    ...(weekAtPause(m.w.used, hoursToReset(m)) ? [["math.weekPause", t("math.weekPauseValue", { pct: `${WEEK_PAUSE_AT}%` })]] : []),
    ["math.level", lvName(L.week)],
  ];
  // Past today's budget: what the days ahead give up for it, split by their weights (see weekPlan)
  const overBy = m.reserveMode ? 0 : m.w.used - (m.usedStart + m.budget);
  rows.today = [
    ["math.spentToday", pct(m.spent)],
    ["math.budgetToday", pct(m.budget)],
    ...(asShownPct(overBy) >= 1 ? [["math.overToday", t("math.overTodayValue", { pct: pct(overBy) })]] : []),
    ["math.usedOverBudget", f2(m.budget > 0 ? m.todayRatio : null)],
    ["math.cutoffsRatio", t("math.cutoffsRatioValue")],
    ["math.level", lvName(L.today)],
  ];
  rows.projection = L.proj
    ? [
        // With past weeks: this week's pace, the usual one, and the mix of the two the projection walks at
        ...(L.proj.weeks
          ? [
              ["math.paceOwn", L.proj.own === null ? "–" : t("math.paceValue", { rate: fmtNum(L.proj.own) })],
              ["math.paceUsual", t("math.paceUsualValue", { rate: fmtNum(L.proj.usual), n: L.proj.weeks })],
            ]
          : []),
        [L.proj.weeks ? "math.paceMixed" : "math.pace", t("math.paceValue", { rate: fmtNum(L.proj.rate) })],
        ["math.daysLeft", fmtNum(L.proj.left)],
        ["math.projected", pct(L.proj.projected)],
        ["math.range", rangeShown(L.proj).text],
        ...lockRows,
        ["math.cutoffsProjection", t("math.cutoffsProjectionValue", lockCutoffs())],
        ["math.level", lvName(L.projection)],
      ]
    : [["math.tooEarly", t("hero.ans.early")]];
  return rows;
}

// The seven days of the plan, starting on the day weekOrigin picks (the reset's day, or the next one when the reset's
// weekday has more of its hours at the end of the week). The part of the reset's weekday that is not one of the seven
// (a few hours at the start or at the end) has no card: its time still counts in every budget.
// Past days use what was recorded; today uses the live budget; days ahead split what was
// left at the start of today in proportion to their weights (the same rule as dayBudget).
// Once today goes past its budget the days ahead pay for it: they split what is really left now among
// themselves (what tomorrow's budget will be if nothing more is used today). planned keeps the morning's
// number, so the screen can say how much today took from each day (planned - budget).
function weekPlan(m, w = weights()) {
  const first = weekOrigin(m.w.resetsAt - WEEK);
  const todayIdx = Math.round((startOfDay(m.now) - first) / DAY);
  const from = Math.max(startOfDay(m.now), m.w.resetsAt - WEEK);
  const totalW = weightedDays(from, m.w.resetsAt, w);
  // Today's budget with these weights (m.budget, unless the plan menu is trying another plan)
  const overToday = m.w.used > m.usedStart + planBudget(m.usedStart, m.w.resetsAt, m.now, m.g, w) + 1e-9;
  const tomorrow = Math.min(dayStartAfter(m.now), m.w.resetsAt);
  const totalAhead = weightedDays(tomorrow, m.w.resetsAt, w);
  const out = [];
  for (let i = 0; i < 7; i++) {
    const ms = dayStartAfter(first, i);
    const dow = weekdayOf(ms);
    const wt = w[dow];
    const isToday = i === todayIdx;
    let when = i < todayIdx ? "past" : isToday ? "today" : "future";
    let budget = null;
    let planned = null;
    let spent = null;
    if (when === "today") {
      budget = m.budget;
      spent = m.spent;
    } else if (when === "past") {
      const rec = m.days[dayKey(ms)];
      if (rec) {
        budget = rec.budget;
        spent = rec.spent;
      }
    } else {
      // A day's share is its weight inside the week (the last day may end at the reset), of the plan left at the
      // start of today, plus the part of the reserve its hours release (see planBudget)
      const share = dayShare(ms, m.w.resetsAt, w);
      const planLeft = Math.max(m.g.goal - m.g.reserve - m.usedStart, 0);
      const end = Math.min(dayStartAfter(ms), m.w.resetsAt);
      planned = share > 0
        ? (planLeft * share) / Math.max(totalW, share) + reserveReleased(reserveLeft(m.usedStart, m.g), Math.max(ms, from), end, from, m.w.resetsAt, m.g, w)
        : 0;
      budget = planned;
      if (overToday && share > 0) {
        const leftNow = Math.max(m.g.goal - m.g.reserve - m.w.used, 0);
        const live = (leftNow * share) / Math.max(totalAhead, share) + reserveReleased(reserveLeft(m.w.used, m.g), Math.max(ms, tomorrow), end, tomorrow, m.w.resetsAt, m.g, w);
        budget = Math.min(planned, live);
      }
    }
    const known = spent !== null && budget !== null;
    const ratio = known ? (budget > 0 ? spent / budget : spent > 0 ? 2 : 0) : null;
    // A day off with nothing spent reads as off, whatever came before. Today off is always off, even
    // with use: it has no budget to rate it against (it shows what was used instead, see week.js)
    const off = (wt === 0 && (isToday || !(spent > 0))) || (isToday && Boolean(m.idle));
    const kind = off ? "off" : when;
    // Today on the reserve is not rated either: its plan is spent (see compute)
    const rated = (off && isToday) || (isToday && m.reserveMode) ? null : ratio;
    out.push({
      i, ms, dow, weight: wt, name: WEIGHT_NAME[wt] || "normal", kind, when, isToday, idle: isToday && Boolean(m.idle),
      budget, planned, spent, ratio: rated,
      level: kind === "past" || kind === "today" ? levelFromRatio(rated) : null,
      fill: rated === null ? 0 : Math.min(rated / 1.5, 1) * 100,
    });
  }
  return out;
}

// What a past day shows on its last line, "used / budget%": both as % of the weekly limit, whole numbers as on screen.
// Used is the recorded spend; when the record has none it is worked out from the day's ratio and its budget.
// The budget is the one recorded with the day (the rolling budget of its last reading), null when none was recorded.
// Returns null for a day with no reading at all. d is an entry of weekPlan().
function pastDayFigures(d) {
  const budget = Number.isFinite(d.budget) && d.budget > 0 ? d.budget : null;
  const spent = Number.isFinite(d.spent) ? d.spent : budget !== null && Number.isFinite(d.ratio) ? d.ratio * budget : null;
  if (spent === null) return null;
  return { used: Math.round(spent) || 0, budget: budget === null ? null : Math.round(budget) };
}

// The budget a day would have if its weight were wt, with every other day as it is now. Today's budget and the
// days ahead are worked out by the same functions compute() and weekPlan() use, so the plan menu's preview
// equals what the day shows once the option is chosen.
function previewBudget(m, i, wt) {
  const day = m.week[i];
  const w = weights();
  w[day.dow] = wt;
  return day.when === "today" ? planBudget(m.usedStart, m.w.resetsAt, m.now, m.g, w) : weekPlan(m, w)[i].budget;
}

// The hard limit that would block you first, before the reset: { kind: "session" | "week", ms } or null.
// The session counts when its pace fills it before its own reset; the week when the projection runs past 100%.
// Today's budget is a goal, not a block, so it is not a candidate. While the week has no projection yet, only the session counts.
function limitsFirst(m) {
  const found = [];
  const p = m.pace;
  if (m.five && m.five.resetsAt && p && p.known && p.fullAt && p.fullAt > m.now && p.fullAt < m.five.resetsAt) found.push({ kind: "session", ms: p.fullAt });
  const f = m.forecast;
  if (f && f.kind === "short" && f.eta > m.now && f.eta < m.w.resetsAt) found.push({ kind: "week", ms: f.eta });
  found.sort((a, b) => a.ms - b.ms);
  return found[0] || null;
}

// The lines of the week's pace chart. x is measured in days from the start of the plan's first day (weekOrigin), so
// the seven day columns are [0,1], [1,2] ... [6,7]. The week itself runs from s0 (the time of the reset: a fraction of
// that first day, or below 0 when the columns start the day after the reset) to span (the next reset, a week later:
// past 7, or under it when the reset's weekday is the seventh column). The chart moves it all onto the calendar week
// (calSeries). y is % of the weekly limit.
//   limits    each day's limit, a flat step across its column: [{ x0, x1, y, when }] (when: past, today or future). A past
//             day's is where it began plus its recorded budget; today's is todayLimit; the days ahead follow dayEnds,
//             as the day cards do (what today leaves over or takes moves them)
//   today     today's pace from now: { pts, short, at, end } (short: the rest of the day along the limit once the pace
//             reaches it), null while there is none (todayPace)
//   used      what was used: the end of each past day (recorded), then now. With the hours' cells (hourly.js) each day is a
//             set of steps instead of a straight piece; a point with est: true ends a piece placed by estimated cells
//   starts    when 5-hour sessions started so far this week: [{ ms, x }]
//   sessionLocks  the 5-hour limits hit so far this week (sessionLocks in core.js), each with x (when), xFrom (the
//             last moment seen under the limit), xUntil (the session's reset, at most the week's) and y (the used line then)
//   over      the parts of the used line that went past the day's budget (that spend is "borrowed" from other days)
//   proj      where the pace so far leads: until the reset, or until T when the level counts hours locked out (it reaches 100%)
//   lock      from T to the reset along the 100% line, the time without Claude (null when there is none)
//   band      the likely range at the reset, a fan from now (null when there is none)
//   wait      while the session is at its limit, the flat start of the projection up to its reset: { x0, x1 } (null otherwise)
//   gaps      stretches with no reading in which the week went up (readingGaps in hourly.js): [{ x0, x1, y0, y1, from, to }]
//   end       what the projection says at its end: { kind: "reset", pct }, { kind: "lock", ms } (T) or { kind: "limit", ms }
//   room      what is still free before the reset: a box from now to the reset, from what is used to the plan's
//             ceiling at the reset ({ x0, x1, y0, y1 }), null when nothing is left or on the reserve. With a projection that
//             ends inside it, mid is where it ends (the pace so far uses the box up to there) and spend is what is left
//             above it, the same number as the band's "to spend" chip; otherwise (no projection yet, or a pace that reaches the
//             goal) mid is null and spend is 0: nothing extra to spend
function paceSeries(m, cells = null, starts = [], locks = [], gaps = []) {
  const w = weights();
  const weekStart = m.w.resetsAt - WEEK;
  const first = weekOrigin(weekStart);
  const dayIdx = (ms) => Math.round((startOfDay(ms) - first) / DAY);
  const toX = (ms) => dayIdx(ms) + (ms - startOfDay(ms)) / DAY;
  const midnight = (k) => dayStartAfter(first, k); // when day k begins (its turn: dayTurn in core.js)
  // The day that holds the reset: 0, or -1 when the columns start the next day (its hours are then a stretch with no card)
  const firstIdx = dayIdx(weekStart);
  const s0 = toX(weekStart);
  const span = toX(m.w.resetsAt);
  const nowX = Math.min(toX(m.now), span);

  // Wherever the plan's slope changes: every midnight and, with active hours, every edge of the window (the reserve's
  // release follows them)
  const bends = new Set();
  for (const p of weightPieces(weekStart, m.w.resetsAt, w)) bends.add(p.from).add(p.to);
  for (let k = firstIdx + 1; k <= 8; k++) bends.add(midnight(k));
  // The hours outside the active window (none without one), inside the week: [{ x0, x1 }]
  const rest = [];
  const a = activeHours();
  for (let k = firstIdx; a && k <= 7; k++) {
    let cur = Math.max(midnight(k), weekStart);
    const dayEnd = Math.min(midnight(k + 1), m.w.resetsAt);
    for (const [x, y] of [...activeSpans(midnight(k), a), [dayEnd, dayEnd]]) {
      const to = Math.min(x, dayEnd);
      if (to > cur) {
        const piece = { x0: toX(cur), x1: to >= m.w.resetsAt ? span : toX(to) };
        // A night split by the day's turn (dayTurn) is one resting piece
        const last = rest[rest.length - 1];
        if (last && Math.abs(last.x1 - piece.x0) < 1e-9) last.x1 = piece.x1;
        else rest.push(piece);
      }
      cur = Math.max(cur, y);
    }
  }
  // The released reserve bends the line in its last hours: a point where the release starts
  const rw = reserveWindow(m.w.resetsAt, m.g, w);
  const relStart = rw ? rw.from : null;
  // The reserve, between the plan's ceiling and the goal: its lower edge rises while it is released, following the
  // plan (a point wherever the slope changes)
  const relBends = relStart === null ? [] : [...bends].filter((ms) => ms > relStart && ms < m.w.resetsAt).sort((x, y) => x - y);
  const reserve = m.g.reserve
    ? [
        { x: s0, y: m.g.goal - m.g.reserve },
        ...(relStart !== null && relStart > weekStart ? [{ x: toX(relStart), y: m.g.goal - m.g.reserve }] : []),
        ...relBends.map((ms) => ({ x: toX(ms), y: planCeiling(ms, m.w.resetsAt, m.g, w) })),
        { x: span, y: planCeiling(m.w.resetsAt, m.w.resetsAt, m.g, w) },
      ]
    : null;

  // Past days, from what was recorded. A day without a record keeps the line flat.
  const todayIdx = dayIdx(m.now);
  const used = [{ x: s0, y: 0 }];
  const over = [];
  const addOver = (x0, x1, y0, spent, budget, steps = null) => {
    if (budget === null || spent === null || spent <= budget + 1e-6 || spent <= 0) return;
    if (steps) {
      const above = lineAbove(steps, y0 + budget);
      if (above) over.push(above);
      return;
    }
    const f = budget / spent;
    over.push([{ x: x0 + f * (x1 - x0), y: y0 + budget }, { x: x1, y: y0 + spent }]);
  };
  // The day's piece of the line as steps, or null when the hours cannot place it (then it stays straight)
  const stepsFor = (fromMs, toMs, y0, y1) => {
    const steps = cells ? hourlySteps({ cells, from: fromMs, to: toMs, y0, y1 }) : null;
    return steps && steps.map((p) => (p.est ? { x: toX(p.ms), y: p.y, est: true } : { x: toX(p.ms), y: p.y }));
  };
  // A stretch with drops in it (m.drops): it rises to the number before each drop, falls straight down to the one
  // after, and goes on from there to y1. Returns its points after the first, and pre: the line up to the first drop
  // (the part that can go over the day's budget; after a give-back the day is judged from the lower number).
  const dropsIn = (fromMs, toMs) => (m.drops || []).filter((d) => d.at > fromMs && d.at <= toMs);
  const withDrops = (fromMs, toMs, x0, y0, y1, ds) => {
    const pts = [];
    let y = y0;
    let a = fromMs;
    let pre = null;
    const piece = (b, ya, yb) => {
      const st = stepsFor(a, b, ya, yb);
      return st ? st.slice(1) : [{ x: toX(b), y: yb }];
    };
    for (const d of ds) {
      const top = Math.max(y, d.from);
      pts.push(...piece(d.at, y, top));
      if (!pre) pre = [{ x: x0, y: y0 }, ...pts];
      y = Math.min(d.to, top);
      a = d.at;
      pts.push({ x: toX(a), y });
    }
    pts.push(...piece(toMs, y, Math.max(y, y1)));
    return { pts, pre };
  };
  let end = 0;
  // Each day's limit: a flat step across its column (see limits below). A past day's is where it began plus the budget
  // it had, as recorded.
  const limits = [];
  // The hours after a reset that is not the first column (day -1) share their date with the week before's last day. That
  // date's record is this week's only when it does not end above where the week stood when the next day began; otherwise
  // the line stays flat there and the next day's record carries their use.
  const day0 = m.days[dayKey(midnight(0))];
  const day0Start = todayIdx === 0 ? 100 - m.leftAtDayStart : day0 && typeof day0.endUsed === "number" ? day0.endUsed - (day0.spent || 0) : m.w.used;
  const recordOf = (i) => {
    const rec = m.days[dayKey(midnight(i))];
    if (i >= 0) return rec;
    return rec && typeof rec.endUsed === "number" && rec.endUsed <= day0Start + 0.5 ? rec : null;
  };
  for (let i = firstIdx; i < Math.min(todayIdx, 7); i++) {
    const rec = recordOf(i);
    const x0 = Math.max(i, s0);
    const y0 = end;
    if (rec && rec.budget > 0) limits.push({ x0, x1: i + 1, y: Math.min(y0 + rec.budget, 100), when: "past" });
    const ds = rec && typeof rec.endUsed === "number" ? dropsIn(Math.max(midnight(i), weekStart), midnight(i + 1)) : [];
    if (ds.length) {
      end = Math.max(rec.endUsed, 0);
      const d = withDrops(Math.max(midnight(i), weekStart), midnight(i + 1), x0, y0, end, ds);
      d.pts[d.pts.length - 1].x = i + 1;
      used.push(...d.pts);
      addOver(x0, i + 1, y0, rec.spent, rec.budget, d.pre);
      continue;
    }
    if (rec) end = typeof rec.endUsed === "number" ? Math.max(rec.endUsed, end) : end + rec.spent;
    const steps = stepsFor(Math.max(midnight(i), weekStart), midnight(i + 1), y0, end);
    if (steps) used.push(...steps.slice(1));
    else used.push({ x: i + 1, y: end });
    if (rec) addOver(x0, i + 1, y0, rec.spent, rec.budget, steps);
  }
  // Today: from what was used when the day started to what is used now
  const startToday = 100 - m.leftAtDayStart;
  if (todayIdx >= firstIdx && nowX >= s0) {
    if (startToday > end || used.length === 1) used.push({ x: Math.max(todayIdx, s0), y: Math.max(startToday, end) });
    const y0 = Math.max(startToday, end);
    const todayFrom = Math.max(midnight(todayIdx), weekStart);
    const ds = dropsIn(todayFrom, m.now);
    const dropped = ds.length ? withDrops(todayFrom, m.now, Math.max(todayIdx, s0), y0, m.w.used, ds) : null;
    const steps = dropped ? null : stepsFor(todayFrom, m.now, y0, m.w.used);
    if (dropped) {
      dropped.pts[dropped.pts.length - 1].x = nowX;
      used.push(...dropped.pts);
    } else if (steps) {
      steps[steps.length - 1].x = nowX; // the line ends at the NOW marker, exactly
      used.push(...steps.slice(1));
    } else {
      used.push({ x: nowX, y: m.w.used });
    }
    // An Off day has no budget, so nothing it uses is "over" it
    if (!m.dayOff && !m.reserveMode) addOver(Math.max(todayIdx, s0), nowX, y0, m.spent, m.budget, dropped ? dropped.pre : steps);
  }

  // Today's limit and the days ahead, the same numbers as the day cards (dayEnds). Today's step is drawn wherever today
  // is, also in a stretch with no card (the hours after the reset, or the week's last hours after the seventh day).
  if (m.limit !== null && todayIdx >= firstIdx) limits.push({ x0: Math.max(todayIdx, s0), x1: Math.min(todayIdx + 1, span), y: m.limit, when: "today" });
  const ends = dayEnds(m);
  for (let i = Math.max(todayIdx + 1, 0); i < 7; i++) {
    if (ends[i] !== null && i < span) limits.push({ x0: Math.max(i, s0), x1: Math.min(i + 1, span), y: ends[i], when: "future" });
  }
  // The week's last hours after the seventh day take the rest of the plan: up to its ceiling at the reset (the goal,
  // or under it when the reserve is never released), and never under the step before them
  if (span > 7 + 1e-6 && todayIdx < 7) {
    const before = limits.length ? limits[limits.length - 1].y : m.w.used;
    limits.push({ x0: Math.max(7, s0), x1: span, y: Math.max(planCeiling(m.w.resetsAt, m.w.resetsAt, m.g, w), before), when: "future" });
  }

  // Today's pace (m.todayPace) from now: up to today's limit when it gets there (short is the rest of the day, along the
  // limit), or to the end of the day. Outside the active hours it stays flat.
  let today = null;
  const tp = m.todayPace;
  if (tp && nowX < span) {
    const stop = tp.at ?? m.dayEnd;
    const pts = [{ x: nowX, y: m.w.used }];
    let y = m.w.used;
    for (const p of weightPieces(m.now, stop, [1, 1, 1, 1, 1, 1, 1])) {
      if (toX(p.from) > pts[pts.length - 1].x + 1e-9) pts.push({ x: toX(p.from), y });
      y += (tp.rate * (p.to - p.from)) / HOUR;
      pts.push({ x: toX(p.to), y });
    }
    if (tp.at !== null) pts[pts.length - 1].y = m.limit;
    else if (toX(stop) > pts[pts.length - 1].x + 1e-9) pts.push({ x: toX(stop), y });
    const short = tp.at !== null && m.dayEnd > tp.at ? [{ x: toX(tp.at), y: m.limit }, { x: toX(m.dayEnd), y: m.limit }] : null;
    today = { pts, short, at: tp.at, end: m.dayEnd };
  }

  // Where the pace so far leads: walk forward piece by piece (weightPieces), since the slope changes at every
  // midnight and at the edges of the active hours. Between two pieces (outside the window) the line stays flat.
  let proj = null;
  let lock = null;
  let endLabel = null;
  // T, the same one the level counts (core.js weekLockout), once it leaves hours locked out
  const lockAt = !m.guess && m.lv.lock && m.lv.lock.at !== null && m.lv.projection >= 1 ? m.lv.lock.at : null;
  if (m.w.used >= 100) {
    endLabel = { kind: "out" };
  } else if (m.lv.proj) {
    const rate = m.lv.proj.rate;
    proj = [{ x: nowX, y: m.w.used }];
    let y = m.w.used;
    const xOf = (ms) => (ms >= m.w.resetsAt ? span : toX(ms));
    // While the session is at its limit the line stays flat until it resets (proj.from), then walks on
    const from = Math.max(m.lv.proj.from ?? m.now, m.now);
    if (from > m.now) proj.push({ x: xOf(from), y });
    // The projection walks on its own weights (the plan's, pulled toward the past weeks: learn.js)
    const pieces = from < m.w.resetsAt ? weightPieces(from, m.w.resetsAt, m.lv.proj.w) : [];
    // Lockout at or before the first piece starts (it sits at its start, or now)
    if (lockAt !== null && (!pieces.length || lockAt <= pieces[0].from)) {
      if (lockAt > m.now) proj.push({ x: toX(lockAt), y: m.g.goal });
      lock = [{ x: lockAt > m.now ? toX(lockAt) : nowX, y: m.g.goal }, { x: span, y: m.g.goal }];
      endLabel = { kind: "lock", ms: lockAt };
    }
    for (const p of endLabel ? [] : pieces) {
      if (p.from > m.now && xOf(p.from) > proj[proj.length - 1].x) proj.push({ x: xOf(p.from), y });
      if (lockAt !== null && p.to >= lockAt) {
        if (lockAt > m.now) proj.push({ x: toX(lockAt), y: m.g.goal });
        lock = [{ x: lockAt > m.now ? toX(lockAt) : nowX, y: m.g.goal }, { x: span, y: m.g.goal }];
        endLabel = { kind: "lock", ms: lockAt };
        break;
      }
      const dy = rate * pieceDays(p);
      if (dy > 0 && y + dy >= 100) {
        const ms = p.from + ((100 - y) / dy) * (p.to - p.from);
        proj.push({ x: toX(ms), y: 100 });
        endLabel = { kind: "limit", ms };
        break;
      }
      y += dy;
      proj.push({ x: xOf(p.to), y });
    }
    if (!endLabel) {
      // Flat to the reset when the window closes before it
      if (proj[proj.length - 1].x < span) proj.push({ x: span, y });
      endLabel = { kind: "reset", pct: y };
    }
  }
  const startsOut = starts.filter((ms) => ms >= weekStart && ms <= m.now && toX(ms) <= span).map((ms) => ({ ms, x: toX(ms) }));
  // The 5-hour limits hit this week, where the used line stood then (sessionLocks in core.js)
  const usedAt = (x) => {
    for (let i = 1; i < used.length; i++) {
      if (x <= used[i].x) return used[i].x === used[i - 1].x ? used[i].y : used[i - 1].y + ((x - used[i - 1].x) / (used[i].x - used[i - 1].x)) * (used[i].y - used[i - 1].y);
    }
    return used[used.length - 1].y;
  };
  const sessionLocksOut = locks
    .filter((l) => l.at >= weekStart && l.at <= m.now)
    .map((l) => {
      const x = toX(l.at);
      return { ...l, x, xFrom: toX(Math.max(l.from, weekStart)), xUntil: l.until >= m.w.resetsAt ? span : toX(l.until), y: usedAt(Math.min(x, nowX)) };
    });
  if (proj && proj.length < 2) proj = null; // already past 100%: nothing left to project
  const top = planCeiling(m.w.resetsAt, m.w.resetsAt, m.g);
  let room = null;
  if (!m.reserveMode && m.w.used < top && nowX < span) {
    const pEnd = endLabel && endLabel.kind === "reset" ? endLabel.pct : null;
    // Not from an early guess: what is left to spend would rest on the past weeks alone
    const mid = !m.guess && pEnd !== null && pEnd > m.w.used && pEnd < top ? pEnd : null;
    const spend = mid !== null ? asShownPct(m.ceiling) - asShownPct(m.lv.proj.projected) : 0;
    room = { x0: nowX, x1: span, y0: m.w.used, y1: top, mid, spend: Math.max(spend, 0) };
  }
  // Where the projection waits for the session's reset: { x0, x1 } (null when it does not wait)
  const waitTo = m.lv.proj && m.lv.proj.from > m.now ? Math.min(toX(m.lv.proj.from), span) : null;
  const wait = waitTo !== null && waitTo > nowX ? { x0: nowX, x1: waitTo } : null;
  // The likely range at the reset, as a fan from now (from the session's reset while it waits for it):
  // { x0, x1, y0, low, high } (null with no projection or no width)
  let band = null;
  if (m.lv.proj && m.w.used < 100 && nowX < span) {
    const low = Math.min(m.lv.proj.low, 100);
    const high = Math.min(m.lv.proj.high, 100);
    if (high - low >= 1) band = { x0: wait ? wait.x1 : nowX, x1: span, y0: m.w.used, low, high };
  }
  const gapsOut = gaps
    .filter((g) => g.to > weekStart && g.from < m.now)
    .map((g) => ({ ...g, x0: toX(Math.max(g.from, weekStart)), x1: Math.min(toX(Math.min(g.to, m.now)), nowX), y0: g.w0, y1: g.w1 }));
  return { s0, span, nowX, todayIdx, rest, limits, today, used, over, proj, lock, band, reserve, room, goal: m.g.goal, end: endLabel, usedNow: m.w.used, starts: startsOut, sessionLocks: sessionLocksOut, wait, gaps: gapsOut };
}

// Saving a reading (typed in or read from Claude)

async function saveManual({ weekly, session, sessionReset, sessionResetAt, anchor, via = "manual" }) {
  const now = Date.now();
  const today = dayKey(now);
  const prev = state.settings.manual || {};
  const anchorMs = anchor || prev.anchor;
  const resetsAt = nextReset(anchorMs, now);

  const prevW = prev.weekly;
  const sameWeek = prevW && Math.abs(nextReset(prevW.resetsAt, prevW.resetsAt - 1) - resetsAt) < HOUR;
  const delta = prevW ? (sameWeek ? Math.max(weekly - prevW.used, 0) : weekly) : 0;

  let dayStart = prev.dayStart;
  if (!prevW) {
    dayStart = { day: today, at: now, used: weekly };
  } else if (!sameWeek) {
    dayStart = { day: today, at: Math.max(resetsAt - WEEK, startOfDay(now)), used: 0 };
  } else if (!dayStart || dayStart.day !== today) {
    // First record of the day: whatever rose since the last reading counts for today
    dayStart = { day: today, at: now, used: prevW.used };
  }

  const days = { ...(prev.days || {}) };
  // New week mid-day: today's spend restarts along with the limit
  const entry = (sameWeek && days[today]) || {};
  days[today] = {
    spent: round2((entry.spent || 0) + delta),
    endUsed: weekly,
  };
  // The week went down without a reset (Claude gave part of it back): the day's start moves down by as much, so
  // what today used counts from the lower number. Normally weekly - spent is exactly where the day started.
  if (sameWeek && dayStart.used > weekly - days[today].spent + 0.5) dayStart = { ...dayStart, used: Math.max(round2(weekly - days[today].spent), 0) };
  days[today].budget = round2(planBudget(dayStart.used, resetsAt, now, goalSettings()));
  const cutoff = dayKey(now - 120 * DAY);
  for (const k of Object.keys(days)) if (k < cutoff) delete days[k];

  let fiveHour = prev.fiveHour || null;
  if (session !== null && session !== undefined) {
    let sr = sessionResetAt || null;
    if (!sr && sessionReset) {
      const [h, mi] = sessionReset.split(":").map(Number);
      const d = new Date(now);
      d.setHours(h, mi, 0, 0);
      sr = d.getTime();
      if (sr <= now) sr += DAY;
    }
    fiveHour = { used: session, resetsAt: sr, at: now };
  }

  // Where the reset time came from: "sync" when the account's reading brought it. Settings hides its own form then.
  const anchorVia = anchor ? via : prev.anchorVia;
  const manual = { anchor: anchorMs, anchorVia, updatedAt: now, via, weekly: { used: weekly, resetsAt }, fiveHour, dayStart, days };
  state.settings = await api.setSettings({ manual });
  await logReading({
    at: now,
    weekly,
    session: session ?? null,
    sessionResetsAt: fiveHour && session !== null && session !== undefined ? fiveHour.resetsAt : null,
    weeklyResetsAt: resetsAt,
  });
  render({ fresh: true });
}

// Past weeks (the "4 wk" key on the chart)
// The last n weeks before this one, as the history keeps them: where each week stood at the end of each of its days.
// x is in days from the start of that week's first day (weekOrigin), as in paceSeries, so the weeks line up with this one.
// A week's points are its seven day columns. When the reset's day is the first column, it may only have a reading from
// before its reset and still hold the week before's number: when it is higher than the next day's, it is dropped. When
// the reset's weekday is the seventh column, that date may hold the week after's number (a reading after the next reset
// starts it over): when it is lower than the day before's, it is dropped.
// A week with no day recorded is left out. end is where the week finished, fullDay the day it reached 100% (or null).
// gross is what the week really used, give-backs included, and gpts its line on the same axis (it can pass 100%):
// a day adds the rise of its end, or its own use when that is more (a day Claude gave part of the week back ends
// lower, but what it used still counts). A day at 100% only adds its rise, since nothing more can be used there.
function pastWeeks(days, resetsAt, n = 4) {
  const out = [];
  for (let k = 1; k <= n; k++) {
    const start = resetsAt - (k + 1) * WEEK;
    const first = weekOrigin(start);
    const raw = [];
    for (let i = 0; i < 7; i++) {
      const ms = dayStartAfter(first, i);
      const rec = days && days[dayKey(ms)];
      if (rec && typeof rec.endUsed === "number") raw.push({ i, ms, y: Math.min(Math.max(rec.endUsed, 0), 100), spent: Number.isFinite(rec.spent) ? rec.spent : 0 });
    }
    if (first <= start && raw.length > 1 && raw[0].i === 0 && raw[0].y > raw[1].y) raw.shift();
    if (first > start && raw.length > 1 && raw[raw.length - 1].i === 6 && raw[raw.length - 1].y < raw[raw.length - 2].y) raw.pop();
    if (!raw.length) continue;
    const pts = [{ x: (start - first) / DAY, y: 0 }];
    const gpts = [{ ...pts[0] }];
    let end = 0;
    let fullDay = null;
    let gross = 0;
    let prev = 0;
    for (const [j, r] of raw.entries()) {
      end = Math.max(end, r.y);
      pts.push({ x: r.i + 1, y: end });
      if (fullDay === null && end >= 100) fullDay = r.ms;
      // The first day's own use can hold hours from before the reset: it only adds its rise from 0
      const rise = r.y - prev;
      gross += j === 0 || r.y >= 100 ? Math.max(rise, 0) : Math.max(rise, r.spent, 0);
      prev = r.y;
      gpts.push({ x: r.i + 1, y: gross });
    }
    out.push({ start, end, fullDay, pts, gross, gpts });
  }
  return out;
}

// Where a past week stood at x (same axis as pastWeeks): along its line, or its last point after it
function pastWeekAt(week, x) {
  const p = week.pts;
  if (x <= p[0].x) return 0;
  for (let i = 1; i < p.length; i++) {
    if (x <= p[i].x) return p[i - 1].y + ((p[i].y - p[i - 1].y) * (x - p[i - 1].x)) / (p[i].x - p[i - 1].x);
  }
  return p[p.length - 1].y;
}

// Calendar week (the Overview's chart, hours and day cards)
// The chart shows the calendar week that holds now (Sunday to Saturday or Monday to Sunday, the same for everyone),
// with each reset as a marker inside it. The week Claude counts still runs from reset to reset and fills the seven
// columns, cut at the reset: the columns on the other side of the marker hold two weeks at once (the loop). Before
// the reset passes this calendar week, the loop is the start of the week, up to the marker: last week's end and next
// week's start. After it, the loop is the end of the week, from the marker: this week's start, a week back, and next
// week's first hours. Only the display: every budget still counts from reset to reset.

// The weekday the calendar week starts on: 0 (Sunday) or 1 (Monday). setting is "sun", "mon" or "auto" (or missing).
// Auto follows the first day of the week Windows uses (osFirst, from the main process: 0 Sunday to 6 Saturday, null
// when unknown). A week that starts on Saturday, or on any day but Monday, is shown from Sunday.
function weekStartDay(setting = state.settings && state.settings.weekStart, osFirst = state.osFirstDay) {
  if (setting === "sun") return 0;
  if (setting === "mon") return 1;
  return osFirst === 1 ? 1 : 0;
}

// When the calendar week that holds ms begins: the start (dayTurn) of the latest day on or before it that falls on
// the first weekday
function calWeekStart(ms, first = weekStartDay(), turn = dayTurn()) {
  return dayStartAfter(ms, -((weekdayOf(ms, turn) - first + 7) % 7), turn);
}

// Where ms falls on the calendar week that begins at cs, in days: day k of the week is [k, k + 1), measured over that
// day's own length (23 or 25 hours when the clock changes), so a column is always one whole day. Not wrapped: a time
// in the week before is below 0, one in the week after 7 or more.
function calPos(ms, cs, turn = dayTurn()) {
  const d0 = startOfDay(ms, turn);
  return Math.round((d0 - cs) / DAY) + (ms - d0) / (dayStartAfter(ms, 1, turn) - d0);
}

// The time at position x of the calendar week that begins at cs (calPos the other way round)
function calTime(x, cs, turn = dayTurn()) {
  const k = Math.floor(x);
  const d0 = dayStartAfter(cs, k, turn);
  return d0 + (x - k) * (dayStartAfter(cs, k + 1, turn) - d0);
}

// A line on the calendar week (points { x, y, ... } in calPos days, x never going back), cut wherever it crosses an
// edge of a week: [{ lap, pts }], each piece moved into [0, 7]. lap 0 is the part inside the week; -1 comes from the
// week before and 1 from the week after, drawn over the same columns (the loop). A cut point gets y on the straight
// line between its neighbours; a point right on an edge ends one piece and starts the next. Other fields are kept.
function wrapLine(pts) {
  const pieces = [];
  let cur = [];
  for (let i = 0; i < (pts || []).length; i++) {
    const p = pts[i];
    const q = pts[i - 1];
    if (q) {
      for (let e = Math.floor(q.x / 7) * 7 + 7; e < p.x; e += 7) {
        const cut = { x: e, y: q.y + ((p.y - q.y) * (e - q.x)) / (p.x - q.x) };
        cur.push(cut);
        pieces.push(cur);
        cur = [{ ...cut }];
      }
    }
    cur.push(p);
    const next = pts[i + 1];
    if (next && next.x > p.x && i > 0 && Math.abs(p.x / 7 - Math.round(p.x / 7)) < 1e-12) {
      pieces.push(cur);
      cur = [{ ...p }];
    }
  }
  if (cur.length) pieces.push(cur);
  return pieces
    .filter((s) => s.length > 1)
    .map((s) => {
      const lap = Math.floor((s[0].x + s[s.length - 1].x) / 2 / 7);
      return { lap, pts: s.map((p) => ({ ...p, x: p.x - 7 * lap })) };
    });
}

// The resets inside the calendar week from cs to ce, oldest first: [{ at, kind, past, from, to }]. Claude can reset a
// week early (the week given back), so a calendar week can hold more than one. They come from the readings log, where
// the weekly number falls to about 0 (from RESET_FALL_FROM% or more to RESET_FALL_TO% or less) or, in readings that
// keep the weekly reset time (wr), where it moves to another weekly cycle as the number goes down; and from the
// current week itself, where it began and where it ends (resetsAt). kind is "reset" for a reset on its weekly time
// and "early" for one before it. A reset found in the readings is placed at the reset time the reading before was
// waiting for, or at one on the current weekly cycle, when either falls between the two readings; else where the new
// week began (its reset time a week back, if it falls there too); else at the first reading that showed it. from and
// to are the weekly number in the readings around it (null for a reset no reading shows: one ahead, or one with no
// reading on each side).
const RESET_FALL_FROM = 5;
const RESET_FALL_TO = 1;
const SAME_RESET = 10 * MIN;
function weekResets(cs, ce, resetsAt, readings = [], now = Date.now()) {
  const out = [];
  const add = (at, kind, from = null, to = null) => {
    if (!isMoment(at) || at < cs || at >= ce || out.some((r) => Math.abs(r.at - at) < SAME_RESET)) return;
    out.push({ at, kind, past: at <= now, from, to });
  };
  const list = (readings || []).filter((r) => r && isMoment(r.at) && Number.isFinite(r.w) && r.at <= now).sort((a, b) => a.at - b.at);
  for (let i = 1; i < list.length; i++) {
    const q = list[i - 1];
    const r = list[i];
    if (r.at < cs) continue;
    const newCycle = isMoment(q.wr) && isMoment(r.wr) && Math.abs(r.wr - q.wr) > SAME_RESET;
    if (!((q.w >= RESET_FALL_FROM && r.w <= RESET_FALL_TO) || (newCycle && r.w < q.w))) continue;
    const qEnd = q.to || q.at;
    const between = (ms) => isMoment(ms) && ms > qEnd - SAME_RESET && ms <= r.at + SAME_RESET;
    const onCycle = isMoment(resetsAt) ? resetsAt - Math.ceil((resetsAt - r.at - SAME_RESET) / WEEK) * WEEK : null;
    if (between(q.wr)) add(q.wr, "reset", q.w, r.w);
    else if (!isMoment(q.wr) && between(onCycle)) add(onCycle, "reset", q.w, r.w);
    else if (isMoment(r.wr) && between(r.wr - WEEK)) add(r.wr - WEEK, "early", q.w, r.w);
    else add(r.at, "early", q.w, r.w);
  }
  if (isMoment(resetsAt)) {
    add(resetsAt - WEEK, "reset");
    add(resetsAt, "reset");
  }
  return out.sort((a, b) => a.at - b.at);
}

// The calendar week that holds now, for the week ending at resetsAt:
//   cs, ce    when it begins and ends; first its first weekday (weekStartDay), turn the hour the day turns (dayTurn)
//   days      its seven columns: [{ i, ms, end, dow }]
//   x         where a time falls on it (calPos), nowX where now does
//   loop      the columns that hold two weeks, where this week's line wraps: { x0, x1, side }. side "start": the week
//             began after the calendar week did, so its last days wrap to the start, up to the reset, over last week's
//             end. side "end": it began in the calendar week before, so its first days wrap to the end, from the reset
//             ahead, over next week's first hours. null when it runs from one edge to the other. Across a clock change
//             the wrapped end can sit up to an hour from the marker: the reset keeps its time, the clock moves.
//   resets    weekResets, each with its x
function calendarWeek(now, resetsAt, { first = weekStartDay(), turn = dayTurn(), readings = (state.settings && state.settings.readings) || [] } = {}) {
  const cs = calWeekStart(now, first, turn);
  const ce = dayStartAfter(cs, 7, turn);
  const x = (ms) => calPos(ms, cs, turn);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const ms = dayStartAfter(cs, i, turn);
    days.push({ i, ms, end: dayStartAfter(cs, i + 1, turn), dow: weekdayOf(ms, turn) });
  }
  const xFrom = x(resetsAt - WEEK);
  const xTo = x(resetsAt);
  let loop = null;
  if (xTo > 7 + 1e-9) loop = { x0: 0, x1: xTo - 7, side: "start" };
  else if (xFrom < -1e-9) loop = { x0: xFrom + 7, x1: 7, side: "end" };
  const resets = weekResets(cs, ce, resetsAt, readings, now).map((r) => ({ ...r, x: x(r.at) }));
  return { cs, ce, first, turn, days, x, nowX: x(now), loop, resets };
}

// A stretch of the week (x0 to x1, in calPos days) on the calendar week: [{ x0, x1, lap }], cut at its edges and each
// piece moved into it, as wrapLine does for a line
function wrapSpan(x0, x1) {
  return wrapLine([{ x: x0, y: 0 }, { x: x1, y: 0 }]).map((p) => ({ x0: p.pts[0].x, x1: p.pts[p.pts.length - 1].x, lap: p.lap }));
}

// Last week's line on the calendar week, when this week began inside it (loop on the "start" side): from the left edge
// to the reset at from, from the readings log. [{ x, y }] in calPos days, or null when there is none. It comes in at the
// left edge with the reading that was standing then, and holds its last number up to the reset.
function prevWeekLine(readings, cal, from) {
  if (!cal.loop || cal.loop.side !== "start") return null;
  const list = (readings || []).filter((r) => r && isMoment(r.at) && Number.isFinite(r.w) && r.at < from).sort((a, b) => a.at - b.at);
  const pts = [];
  let standing = null;
  for (const r of list) {
    const end = isMoment(r.to) && r.to > r.at ? Math.min(r.to, from) : null;
    if ((end ?? r.at) < cal.cs) {
      standing = r;
      continue;
    }
    if (!pts.length && r.at > cal.cs && standing) pts.push({ x: 0, y: standing.w });
    pts.push({ x: r.at < cal.cs ? 0 : cal.x(r.at), y: r.w });
    if (end !== null) pts.push({ x: cal.x(end), y: r.w });
  }
  if (!pts.length && standing) pts.push({ x: 0, y: standing.w });
  const xFrom = cal.x(from);
  if (pts.length && pts[pts.length - 1].x < xFrom) pts.push({ x: xFrom, y: pts[pts.length - 1].y });
  return pts.length > 1 ? pts : null;
}

// The seven day cards of the calendar week (calendarWeek), in order: [{ c, ms, end, dow, i, lap, other, reset }].
// Every weekday is in the week's plan (m.week) once, so each card shows its weekday's day of the plan (i). lap is 0 when
// that day is the card's own date; 1 when it is next week's (a card at the start of the calendar week, before the reset
// that began this week) and -1 when it is last week's (a card at the end, after the reset ahead). Then the card's own
// date is another week's: other is { kind: "prev", spent, budget, level } (the week before, from its record: null
// figures when it has none) or { kind: "next", weight } (the week after: only its plan). reset is the first reset in the
// card's day, { at, f, kind } (f: how far into the day it falls, 0 to 1), or null.
function calendarDays(m, cal, w = weights()) {
  const byDow = new Map((m.week || []).map((d, i) => [d.dow, i]));
  return cal.days.map((c) => {
    const i = byDow.has(c.dow) ? byDow.get(c.dow) : null;
    const d = i === null ? null : m.week[i];
    const lap = d ? Math.round((startOfDay(d.ms) - c.ms) / WEEK) : 0;
    const r = cal.resets.find((x) => x.at >= c.ms && x.at < c.end);
    const reset = r ? { at: r.at, f: (r.at - c.ms) / (c.end - c.ms), kind: r.kind } : null;
    let other = null;
    if (lap === 1) {
      const rec = m.days && m.days[dayKey(c.ms)];
      const spent = rec && Number.isFinite(rec.spent) ? rec.spent : null;
      const budget = rec && Number.isFinite(rec.budget) ? rec.budget : null;
      const ratio = spent === null || budget === null ? null : budget > 0 ? spent / budget : spent > 0 ? 2 : 0;
      other = { kind: "prev", spent, budget, level: ratio === null ? null : levelFromRatio(ratio) };
    } else if (lap === -1) other = { kind: "next", weight: w[c.dow] };
    return { c: c.i, ms: c.ms, end: c.end, dow: c.dow, i, lap, other, reset };
  });
}

// One point of the week's line on the calendar week: x moved by a week into the columns when it falls past them
function wrapX(x) {
  return x > 7 + 1e-9 ? x - 7 : x < -1e-9 ? x + 7 : x;
}

// From the plan's x (days from the first day of this week's plan, weekOrigin: paceSeries) to the calendar week's
// (calPos). Each day keeps its place in its column; a clock change moves the hours of that day by its own length.
function planToCal(first, cal) {
  const starts = new Map();
  return (x) => {
    const k = Math.floor(x);
    let d0 = starts.get(k);
    if (d0 === undefined) starts.set(k, (d0 = dayStartAfter(first, k, cal.turn)));
    return calPos(d0 + (x - k) * DAY, cal.cs, cal.turn);
  };
}

// The pace chart's lines (paceSeries) with every x on the calendar week (cx: planToCal), not yet cut at its edges.
// shift is how many columns the plan's days moved: the plan's day k is the calendar's column k + shift.
function calSeries(s, cx) {
  const pt = (p) => ({ ...p, x: cx(p.x) });
  const pts = (a) => a && a.map(pt);
  const span = (o) => o && { ...o, x0: cx(o.x0), x1: cx(o.x1) };
  return {
    ...s,
    shift: Math.round(cx(0)),
    s0: cx(s.s0),
    span: cx(s.span),
    nowX: cx(s.nowX),
    rest: s.rest.map(span),
    limits: s.limits.map(span),
    today: s.today && { ...s.today, pts: pts(s.today.pts), short: pts(s.today.short) },
    used: pts(s.used),
    over: s.over.map(pts),
    proj: pts(s.proj),
    lock: pts(s.lock),
    band: span(s.band),
    reserve: pts(s.reserve),
    room: span(s.room),
    starts: s.starts.map(pt),
    sessionLocks: (s.sessionLocks || []).map((l) => ({ ...l, x: cx(l.x), xFrom: cx(l.xFrom), xUntil: cx(l.xUntil) })),
    wait: span(s.wait),
    gaps: (s.gaps || []).map(span),
  };
}
