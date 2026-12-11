// HRS strip above the days: when in the week the usage happened.
// One cell per hour (per 3 hours when the window is narrow). Solid = placed from close readings,
// dim = an estimate, static (no signal) = in a gap where the week went up and nothing says whether it was this hour,
// empty = nothing used or not known. hourly.js does the placing; this file only draws.

let hoursCache = { activity: [], fetchedAt: 0, weekStart: 0 };
let hoursM = null;
let hoursMemo = null; // { m, activity, res } of the last hourlyUsage call
const NO_ACTIVITY = [];
const HOURS_REFRESH_MS = 60 * 1000;

function hourBlockStart(ms, step) {
  const d = new Date(ms);
  d.setMinutes(0, 0, 0);
  while (step > 1 && d.getHours() % step !== 0) d.setHours(d.getHours() - 1);
  return d.getTime();
}

// The placed usage of the week, computed once per render and shared by the strip and the chart's used line
function hoursUsageFor(m) {
  const activity = state.settings.codeLogs === false ? NO_ACTIVITY : hoursCache.activity;
  if (hoursMemo && hoursMemo.m === m && hoursMemo.activity === activity) return hoursMemo.res;
  const res = hourlyUsage({ readings: state.settings.readings || [], activity, weekStart: m.w.resetsAt - WEEK, now: m.now, active: (from, to) => activeHoursBetween(from, to) * HOUR });
  hoursMemo = { m, activity, res };
  return res;
}

function renderHours(m) {
  hoursM = m;
  drawHours();
  const weekStart = m.w.resetsAt - WEEK;
  const stale = Date.now() - hoursCache.fetchedAt > HOURS_REFRESH_MS || hoursCache.weekStart !== weekStart;
  if (!stale || state.settings.codeLogs === false || !api.activityHours) return;
  hoursCache = { ...hoursCache, fetchedAt: Date.now(), weekStart }; // set first, so a slow read is not asked twice
  api.activityHours(weekStart).then((res) => {
    hoursCache = { activity: (res && res.hours) || [], fetchedAt: Date.now(), weekStart };
    drawHours();
    renderPaceChart(hoursM); // the chart's used line follows the same hours
  }).catch(() => {});
}

// Last week's placed usage, for the strip's loop when this week began inside the calendar week (no Claude Code
// activity: it is fetched for this week only, so the hours follow the readings and the active hours)
let prevHoursMemo = null;
function prevHoursUsage(m) {
  if (prevHoursMemo && prevHoursMemo.m === m) return prevHoursMemo.res;
  const weekStart = m.w.resetsAt - WEEK;
  const res = hourlyUsage({ readings: state.settings.readings || [], activity: NO_ACTIVITY, weekStart: weekStart - WEEK, now: weekStart, active: (from, to) => activeHoursBetween(from, to) * HOUR });
  prevHoursMemo = { m, res };
  return res;
}

function drawHours() {
  const m = hoursM;
  const box = $("hcells");
  if (!m || !box.clientWidth) return;
  const weekStart = m.w.resetsAt - WEEK;
  const { cells, left } = hoursUsageFor(m);
  // Same axis as the chart and the day cards: the calendar week, seven columns from its first day. This week's hours
  // that fall outside it wrap around into the loop (the chart's wrapX), where they are last week's dates (fainter).
  // When this week began inside the calendar week, the loop holds last week's own hours instead: this week's hours
  // there are still ahead and empty.
  const cal = chartInput && chartInput.m === m ? chartInput.cal : calendarWeek(m.now, m.w.resetsAt);
  const edge = cal.loop && cal.loop.side === "start" ? cal.ce : cal.cs; // where the week wraps, in time
  const pos = (ms) => wrapX(calPos(ms, cal.cs, cal.turn));
  // A block never straddles the wrap (blocks are cut there), so its width is the same on either side of it
  const place = (c, from, to) => {
    const x0 = pos(from);
    const x1 = x0 + calPos(to, cal.cs, cal.turn) - calPos(from, cal.cs, cal.turn);
    c.style.left = `${((x0 / 7) * 100).toFixed(3)}%`;
    c.style.width = `${(((x1 - x0) / 7) * 100).toFixed(3)}%`;
  };
  const step = box.clientWidth / (7 * 24) >= 4 ? 1 : 3;

  // The blocks of hours, cut where the week wraps (a 3-hour block can straddle it when the day turns at 05:00)
  const blockOf = (src, t0, from, to, prev) => {
    let v = 0;
    let exact = true;
    let covered = false;
    let blind = true;
    for (let k = 0; k < step; k++) {
      const c = src.get(t0 + k * HOUR);
      if (!c || !c.blind) blind = false;
      if (!c) continue;
      v += c.v;
      covered = covered || c.covered;
      if (c.v > 0 && !c.exact) exact = false;
    }
    return { t0, from, to, v, exact, covered, blind, prev };
  };
  const blocks = [];
  const walk = (src, start, end, prev, keep) => {
    for (let t0 = hourBlockStart(start, step); t0 < end; ) {
      const d = new Date(t0);
      d.setHours(d.getHours() + step);
      const t1 = d.getTime();
      const from = Math.max(t0, start);
      const to = Math.min(t1, end);
      for (const [a, b] of from < edge && edge < to ? [[from, edge], [edge, to]] : [[from, to]]) {
        if (b > a && keep(a)) blocks.push(blockOf(src, t0, a, b, prev));
      }
      t0 = t1;
    }
  };
  const loopStart = cal.loop && cal.loop.side === "start";
  walk(cells, weekStart, m.w.resetsAt, false, (a) => !loopStart || a < cal.ce);
  if (loopStart) walk(prevHoursUsage(m).cells, cal.cs, weekStart, true, () => true);
  const max = Math.max(...blocks.map((b) => b.v), 0.0001);
  // Each hour takes the color of its day's level, as the day's card under it (Free when the day is not rated)
  const dayLevel = new Map((m.week || []).map((d) => [dayKey(d.ms), d.level]));
  const nowBlock = hourBlockStart(m.now, step);
  // The hours a 5-hour limit kept you out of (red hatch, as the chart's band), the rest of the current lock included.
  // With extra usage on nothing stopped you, so none.
  const locks = extraCoversLimit(state.settings.extra) ? [] : sessionLocks(state.settings.readings, weekStart, m.now);
  const lockedAt = (mid) => locks.some((l) => mid > l.at && mid < l.until);

  box.replaceChildren(
    ...blocks.map((b) => {
      const c = node("i", "hc");
      place(c, b.from, b.to);
      const hour = new Date(b.from).getHours();
      if (hour % 6 === 0 && b.from === b.t0 && pos(b.from) > 1e-6) c.classList.add(hour === 0 ? "t0" : "t6");
      // Another week's dates: last week's own hours, or this week's that wrapped into the loop
      if (b.prev || b.from < cal.cs || b.from >= cal.ce) c.classList.add("ow");
      if (b.t0 > m.now) c.classList.add("fut");
      if (b.t0 === nowBlock && !b.prev) c.classList.add("nowh");
      // The day is the column right under it, so the tip only gives the hour: "14:00 · 2%"
      const when = fmtTime(b.t0);
      const shown = b.v >= 0.05 ? Math.round(b.v * 10) / 10 : 0;
      if (b.prev) {
        if (shown > 0) {
          c.classList.add(b.exact ? "m" : "e", "pw");
          c.style.setProperty("--a", (0.18 + 0.82 * (b.v / max)).toFixed(2));
        }
        setTip(c, "plain", shown > 0 ? t("hrs.tipPrev", { when, pct: fmtNum(shown, 0, 1) }) : t("hrs.tipPrevNone", { when }));
      } else if (lockedAt((b.from + b.to) / 2)) {
        c.classList.add("lk");
        setTip(c, "plain", t("hrs.tipLocked", { when }));
      } else if (shown > 0) {
        c.classList.add(b.exact ? "m" : "e", `lv-${lvKey(dayLevel.get(dayKey(b.t0)) ?? 0)}`);
        c.style.setProperty("--a", (0.18 + 0.82 * (b.v / max)).toFixed(2));
        setTip(c, "plain", t(b.exact ? "hrs.tipMeasured" : "hrs.tipEst", { when, pct: fmtNum(shown, 0, 1) }));
      } else if (b.blind && b.t0 < m.now) {
        // No signal: the week went up in a gap with no reading, and nothing says whether it was in this hour
        c.classList.add("ns");
        setTip(c, "plain", t("hrs.tipBlind", { when }));
      } else {
        setTip(c, "plain", t(b.covered ? "hrs.tipNone" : "hrs.tipUnknown", { when }));
      }
      return c;
    })
  );
  // Active hours (Settings > Plan): a thin bar along the bottom of the strip, over the whole calendar week
  const a = activeHours();
  if (a) {
    const tip = t("hrs.active", { from: `${pad(a.start)}:00`, to: `${pad(a.end)}:00` });
    for (let k = 0; k < 7; k++) {
      for (const [s0, s1] of activeSpans(cal.days[k].ms, a)) {
        const from = Math.max(s0, cal.cs);
        const to = Math.min(s1, cal.ce);
        if (to <= from) continue;
        const bar = node("i", "hact");
        const x0 = calPos(from, cal.cs, cal.turn);
        const x1 = to >= cal.ce ? 7 : calPos(to, cal.cs, cal.turn);
        bar.style.left = `${((x0 / 7) * 100).toFixed(3)}%`;
        bar.style.width = `${(((x1 - x0) / 7) * 100).toFixed(3)}%`;
        setTip(bar, "plain", tip);
        box.appendChild(bar);
      }
    }
  }
  // The whole strip says what it is; the note about what could not be placed follows when there is one
  setTip($("hrs"), "plain", [t("hrs.tip"), left > 0.05 ? t("hrs.left", { pct: Math.round(left * 10) / 10 }) : ""].filter(Boolean).join("\n"));
}

new ResizeObserver(() => drawHours()).observe($("hcells"));
