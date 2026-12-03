// Week: "how is the week going, and what is the plan?"
// The pace chart with the hours and the seven days under it (each day is a button: click it to plan that day),
// and the week's total with its bar, up in the band.

const DAYS = []; // one entry per day button, built once
const PLAN_ORDER = [1, 0.5, 2, 0]; // Normal, Light, Heavy, Off

function dayLabel(ms) {
  const date = new Date(ms);
  const locale = I18N.locale();
  return { nm: shortWeekday(date), date: date.toLocaleDateString(locale, { month: "short", day: "numeric" }), dayNum: date.toLocaleDateString(locale, { day: "numeric" }) };
}

// The footer of the graph: seven columns, one per calendar day (the one that holds the reset narrower), each exactly under its part of the chart.
// A column has three rows: name and date, the day's % with its level shape and its tag, the budget bar.
// A day with no reading says why (no data, off, a plan other than Normal) between the % and the bar.
// A day ahead has nothing to measure yet: no %, no bar. It shows its budget and where the week should stand at its end.
// When today went past its own budget, the days ahead show the smaller budget that leaves them, and how much they lost.
// The week starts and ends mid-day, at the reset, so the reset's weekday is in it twice. The day column goes to its larger
// part (weekOrigin in core.js); the chart and the hours also run over the smaller one (the last hours before the reset,
// or the first ones after it), and the days leave that stretch empty.
function buildDays() {
  const box = $("days");
  if (box.firstChild) return;
  for (let i = 0; i < 7; i++) {
    const b = node("button", "day");
    b.type = "button";
    const nm = node("span", "nm");
    const nameB = node("b");
    const date = node("i", "dt");
    nm.append(nameB, date);
    const pr = node("span", "pr");
    const num = node("span", "nu");
    const lv = node("span", "lv lv-none");
    lv.append(node("span", "shp"), node("span", "lvn"));
    pr.append(num, lv);
    const sx = node("span", "sx");
    const bg = node("span", "bg");
    const bar = node("span", "sbar");
    const tr = node("div", "tr");
    tr.append(node("i", "fill"), node("i", "ov"));
    bar.append(tr, node("b", "tick"));
    const bud = node("span", "bd");
    bg.append(bar, bud);
    const wt = node("span", "wt");
    b.append(nm, pr, sx, bg, wt);
    // Days that already passed are a record, not a plan: only today and the days ahead open the plan menu
    b.addEventListener("click", () => {
      if (lastM && lastM.week[i].when !== "past") openPlanMenu(i, b);
    });
    box.appendChild(b);
    DAYS.push({ b, nameB, date, num, lv, pr, sx, bg, bar, bud, wt });
  }
}

// The plan in one line: "Normal ×5 · Light ×2"
function planSummary(m) {
  const counts = {};
  for (const d of m.week) counts[d.name] = (counts[d.name] || 0) + 1;
  return PLAN_ORDER.map((wt) => WEIGHT_NAME[wt]).filter((n) => counts[n]).map((n) => `${t(`plan.${n}`)} ×${counts[n]}`);
}

// The zones on the week bar: the reserve still held (from the plan's ceiling to the goal) and the part of the use
// that came from the reserve. A bar with no reserve has none.
function paintWeekZones(bar, m) {
  const goal = m.g.goal;
  const ceiling = Math.min(m.ceiling, goal);
  const fromReserve = m.g.reserve ? Math.max(Math.min(m.w.used, goal) - Math.max(ceiling, goal - m.g.reserve, 0), 0) : 0;
  const rfFrom = Math.min(m.w.used, goal) - fromReserve;
  bar.style.setProperty("--rz-l", `${clamp100(ceiling)}%`);
  bar.style.setProperty("--rz-w", `${clamp100(goal - ceiling)}%`);
  bar.style.setProperty("--rf-l", `${clamp100(rfFrom)}%`);
  bar.style.setProperty("--rf-w", `${clamp100(fromReserve)}%`);
}

// Where the week ends, on its bar. The projection is a dashed line like the chart's, from what is used to a dot where the
// week ends. Under the plan's ceiling, what would be left over is a dashed box at the end ("+9%"). Past the limit the bar
// still ends at 100%, and breaks there: its end cracks and burns, and sparks and glitched pieces fly out into a fixed room
// on its right. How badly it breaks says how far past the limit the pace leads (burstLevel); the time the limit comes is
// in its tooltip (the chips and the chart say it too). On the reserve, or with no projection yet, only the use shows.
const WEEK_OVER_MAX = 150;
const BURST_ROOM = "3.9rem"; // the room on the right of a broken bar, for what flies out of it
// 0 under the limit, then 1 (a crack, up to 110%), 2 (broken, up to 135%), 3 (blown open)
function burstLevel(end) {
  if (!(end > 100)) return 0;
  return end < 110 ? 1 : end < 135 ? 2 : 3;
}
// The broken end, drawn once: inside the bar its bitten edge, the burn and the cracks; outside it the arcs, the glitched
// pieces (each with a blue ghost) and the sparks. Each part has the levels it shows at (CSS: x1, x2, x3 only at that
// level, g2 from 2 up). data-d is when a piece flies out as the bar breaks.
const BURST_BREAK = `<svg viewBox="0 0 48 18" preserveAspectRatio="none">
<defs><linearGradient id="wScorch" x1="0" x2="1"><stop offset="0" stop-color="currentColor" stop-opacity="0"/><stop offset=".55" stop-color="currentColor" stop-opacity=".8"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></linearGradient></defs>
<rect class="sc x1" x="34" width="14" height="18"/><rect class="sc x2" x="22" width="26" height="18"/><rect class="sc x3" x="8" width="40" height="18"/>
<path class="ck x1" d="M44,6 L37,4"/><path class="ck g2" d="M43,5 L34,3 L27,5 M44,12 L36,14 L29,12"/><path class="ck x3" d="M38,9 L26,9 L16,7 M37,5 L30,1 M39,13 L31,17"/>
<polygon class="bite x1" points="48,0 46,0 43,5 47,9 44,13 46,18 48,18"/><polyline class="edge x1" points="46,0 43,5 47,9 44,13 46,18"/>
<polygon class="bite x2" points="48,0 44,0 40,4 46,8 41,12 45,18 48,18"/><polyline class="edge x2" points="44,0 40,4 46,8 41,12 45,18"/>
<polygon class="bite x3" points="48,0 41,0 36,5 44,8 37,12 43,18 48,18"/><polyline class="edge x3" points="41,0 36,5 44,8 37,12 43,18"/>
</svg>`;
const burstSlice = (cls, x, y, w, h, d) => `<g class="sl ${cls}" data-d="${d}"><rect class="g" x="${x + 3}" y="${y}" width="${w}" height="${h}"/><rect class="r" x="${x}" y="${y}" width="${w}" height="${h}"/></g>`;
const burstSpark = (cls, x, y, d) => `<path class="sp ${cls}" data-d="${d}" d="M${x - 2},${y - 2} L${x + 2},${y + 2} M${x + 2},${y - 2} L${x - 2},${y + 2}"/>`;
const BURST_OUT = `<svg viewBox="0 0 60 40">
<polyline class="arc x1" points="2,20 6,15 9,20 14,13"/><polyline class="arc g2" points="2,18 10,10 15,17 24,7"/><polyline class="arc x3" points="2,23 12,31 18,26 30,36"/>
${burstSlice("x2", 15, 22, 16, 3, 0.18)}${burstSlice("x2", 29, 13, 10, 3, 0.26)}
${burstSlice("x3", 9, 18, 22, 3, 0.12)}${burstSlice("x3", 34, 10, 14, 4, 0.2)}${burstSlice("x3", 36, 27, 12, 3, 0.28)}${burstSlice("x3", 52, 19, 8, 3, 0.36)}
${burstSpark("x1", 19, 10, 0.2)}${burstSpark("x2", 40, 5, 0.3)}${burstSpark("x3", 30, 3, 0.24)}${burstSpark("x3", 56, 33, 0.4)}${burstSpark("x3", 46, 8, 0.32)}
</svg>`;
function buildBurst() {
  const out = $("wBurst");
  if (out.firstChild) return;
  out.innerHTML = BURST_OUT;
  $("wBreak").innerHTML = BURST_BREAK;
  // The page allows no inline style attributes, so the delays are set here
  for (const el of out.querySelectorAll("[data-d]")) el.style.setProperty("--d", `${el.dataset.d}s`);
}

// The bar breaks with a bang when it gets worse (a new level, or the first time it shows broken): it shakes, flashes,
// cracks and throws its pieces out. Then, like a real short circuit, the broken end sparks for a few seconds (.live:
// the arcs flicker, the pieces glitch, the sparks pop), goes quiet for a few seconds with only the burnt hole, and
// sparks again, never quite on the same beat. Full motion only, and only while the window can be seen; with less motion
// the pieces simply stay out, still (CSS).
let burstShown = 0;
let burstTimer = null;
function burstChanged(bar, level) {
  const prev = burstShown;
  burstShown = level;
  if (level > prev && motionLevel() !== "off") {
    const wait = document.querySelector(".dash.power-on") ? 700 : 0; // after the screens power on
    setTimeout(() => burstShown && burstPlay(bar, "rupt", 1400), wait);
  }
  if (!level) bar.classList.remove("live");
  burstCycle(bar, level > prev ? 2600 : 1500);
}
function burstPlay(bar, cls, ms) {
  bar.classList.remove("rupt", "live");
  void bar.offsetWidth;
  bar.classList.add(cls);
  clearTimeout(bar._burstEnd);
  bar._burstEnd = setTimeout(() => bar.classList.remove(cls), ms);
}
function burstCycle(bar, wait) {
  if (burstTimer || !burstShown) return;
  burstTimer = setTimeout(() => {
    burstTimer = null;
    if (!burstShown) return;
    // Nobody sees it (or it should not move): look again later, without sparking
    if (document.hidden || motionLevel() !== "full" || bar.classList.contains("rupt")) return burstCycle(bar, 3000);
    const live = 2000 + Math.random() * 1500;
    burstPlay(bar, "live", live);
    burstCycle(bar, live + 2500 + Math.random() * 2500); // the sparks, then the quiet
  }, wait);
}

function paintWeekEnd(bar, m) {
  // No projection on the bar from an early guess (m.guess): no end, no spare room, no broken end
  const proj = m.lv.proj && !m.reserveMode && !m.guess ? m.lv.proj.projected : null;
  const used = clamp100(m.w.used);
  const end = proj === null ? null : Math.min(proj, WEEK_OVER_MAX);
  // Running out on the last day (m.lv.lastDay) is no break: the bar ends at 100% with its dot, and under it the same
  // forecast in the week's color, with no burst and no sparks
  const calm = Boolean(m.lv.lastDay);
  const pastLimit = burstLevel(end) > 0;
  const level = calm ? 0 : burstLevel(end);
  const over = level > 0;
  bar.parentElement.style.setProperty("--bw", over ? `calc(100% - ${BURST_ROOM})` : "100%");
  bar.style.setProperty("--pj-l", `${used}%`);
  bar.style.setProperty("--pj-w", end === null ? "0%" : `${Math.max(Math.min(end, 100) - used, 0)}%`);
  bar.classList.toggle("has-pj", end !== null);
  bar.classList.toggle("pj-over", over);

  const shown = proj === null ? null : asShownPct(proj);
  const ceil = asShownPct(m.ceiling);
  const spare = shown !== null && shown < ceil ? ceil - shown : 0;
  const gh = $("wGhost");
  gh.classList.toggle("hidden", !(spare >= 1));
  gh.style.setProperty("--gh-l", `${clamp100(proj ?? 0)}%`);
  gh.style.setProperty("--gh-w", `${Math.max(clamp100(m.ceiling) - clamp100(proj ?? 0), 0)}%`);
  $("wGhostTx").textContent = `+${spare}%`;
  setTip(gh, "ghost", `+${spare}%`);
  setTip(bar.querySelector(".pj"), "pj", end === null ? "" : `+${r0(Math.max(Math.min(end, 100) - used, 0))}% → ~${r0(Math.min(proj, 100))}%`, over);

  buildBurst();
  const bu = $("wBurst");
  const bk = $("wBreak");
  const ov = $("wOver"); // under the broken end, how far past the limit the pace leads: "+34%"
  for (const el of [bu, bk]) el.classList.toggle("hidden", !over);
  ov.classList.toggle("hidden", !pastLimit);
  const overBy = pastLimit ? Math.max(asShownPct(proj) - 100, 1) : 0;
  bar.dataset.burst = String(level);
  // The break says when the week hits 100% and for how long Claude stops; the number, where the pace would end and by how
  // much it runs over. Under the break the forecast says it too, marked as one (~): "~ limit Sat 20:24 · locked 28 h · +20%".
  // The verdict says only what to do now, so this is the one place the screen says when the week runs out.
  const lock = m.lv.lock;
  const at = (ms) => `${shortWeekday(new Date(ms))} ${fmtTime(ms)}`;
  // When the color counts other hours than the real ones (core.js LAST_DAY_HOURS), the line says so: "last day", or
  // without active hours "10 h before the last day"
  const counted = !lock || lock.at === null ? [] : calm ? [t("chip.lastDay")] : !m.lv.active && m.lv.rated !== lock.hours ? [t("chip.beforeLast", { dur: lockDur(m.lv.rated) })] : [];
  const when = pastLimit && lock && lock.at !== null ? [`${t("chip.goal")} ${at(lock.at)}`, `${t("chip.locked")} ${lockDur(lock.hours)}`, ...counted] : [];
  ov.textContent = pastLimit ? `~ ${[...when, `+${overBy}%`].join(" · ")}` : "";
  const breakV = over && lock && lock.at !== null ? t("tip.burstV", { when: at(lock.at), dur: lockDur(lock.hours), reset: at(m.w.resetsAt) }) : "";
  for (const el of [bu, bk]) setTip(el, "burst", breakV, true);
  const overV = pastLimit ? t("tip.overV", { pct: asShownPct(proj), over: `${overBy}%` }) : "";
  const lastDayTip = m.lv.active ? t("tip.lastDay") : t("tip.lastDayFree");
  setTip(ov, "over", overV && (calm || counted.length) ? `${overV}\n${lastDayTip}` : overV, !calm);
  burstChanged(bar, level);
  fitWeekEnd();
}

// The figure in the dashed box only shows when it fits inside it
function fitWeekEnd() {
  const box = $("wGhost");
  const tx = box.firstElementChild;
  tx.classList.remove("hidden");
  if (!box.classList.contains("hidden") && tx.offsetWidth > box.clientWidth - 4) tx.classList.add("hidden");
}

function renderWeek(m, fresh = false) {
  buildDays();
  const level = verdictLevel(m);
  setNum($("wUsed"), `${r0(m.w.used)}%`);
  setTip($("wUsed"), "wused", `${r0(m.w.used)}%`);
  paintLevel($("wLevel"), level);
  const wBar = $("wBar");
  // The bar and the chart's projection take the week's level, or the accent on the last day with room (the used line
  // takes each day's level)
  if (m.endRoom) {
    wBar.classList.remove(...LEVEL_CLASSES);
    wBar.classList.add("lv-room");
  } else setLevelClass(wBar, m.lv.week);
  paintWeekZones(wBar, m);
  setBar(wBar, { fill: m.w.used });
  paintTodayMark(wBar, m);
  paintStep(wBar, shownStep(m).week, fresh);
  wBar.setAttribute("aria-label", m.reserveMode
    ? t("week.barAriaReserve", { used: r0(m.w.used), left: r0(reserveLeft(m.w.used, m.g)) })
    : m.limit === null ? t("week.barAriaPlain", { used: r0(m.w.used) }) : t("week.barAria", { used: r0(m.w.used), limit: r0(m.limit) }));
  paintWeekEnd(wBar, m);
  renderPaceGauge(m);

  renderPaceChart(m);
  const s = chartInput.series;
  // The axis runs from a0 (the reset, or earlier when it is late in the day) to the next reset, in days. The seven days
  // cover x 0 to 7 of it, cut to the axis: the first column holds only its part on the axis, and the last one ends at the
  // reset when the reset's weekday is the seventh column (weekOrigin). The stretch of the axis with no day, before the
  // first column or after the seventh, stays empty, as in the chart, and says where the reset is.
  const gridBox = $("days").parentElement;
  const c0 = Math.max(s.a0, 0);
  const c1 = Math.min(s.span, 7);
  const ax = Math.max(s.span - s.a0, 1);
  const lead = c0 - s.a0 > 1e-6;
  gridBox.style.setProperty("--ax", ax.toFixed(3));
  gridBox.style.setProperty("--dl", (c0 - s.a0).toFixed(3));
  gridBox.style.setProperty("--dw", (c1 - c0).toFixed(3));
  gridBox.style.setProperty("--ew", (lead ? c0 - s.a0 : Math.max(ax - (c1 - s.a0), 0)).toFixed(3));
  $("daysEnd").classList.toggle("atstart", lead);
  $("days").style.gridTemplateColumns = `minmax(0, ${(1 - c0).toFixed(3)}fr) repeat(5, minmax(0, 1fr)) minmax(0, ${(c1 - 6).toFixed(3)}fr)`;
  // The legend only explains what the chart shows this week and does not name on its own: the used, daily limit and
  // projection lines carry their names, and the goal is the top of the scale (100%)
  const weekColor = m.endRoom ? cssVar("--crt-accent") : cssVar(`--${["free", "moderate", "tight", "pause"][m.lv.week ?? 0]}`);
  const legMuted = cssVar("--sm") || CHART_MUTED;
  const legRed = cssVar("--pause") || CHART_RED;
  const lockLeg = (s.sessionLocks || []).length
    ? extraCoversLimit(state.settings.extra)
      ? [["chart.legLimitExtra", cssVar("--moderate"), "dot"]]
      : [["chart.legLimit", legRed, "dot"], ["chart.legLocked", legRed, "hatch"]]
    : [];
  const gapLeg = (s.gaps || []).length ? [["chart.legGap", cssVar("--crt-accent"), "dots"], ["chart.legGapBars", weekColor, "bars"]] : [];
  const legend = [
    ...lockLeg,
    ...gapLeg,
    ...(s.over.length ? [["chart.legOver", legRed, ""]] : []),
    ...(s.used.some((p) => p.est) ? [["chart.legEst", weekColor, "dotted"]] : []),
    ...(s.band ? [["chart.legRange", weekColor, "range"]] : []),
    ...(s.reserve ? [["chart.legReserve", cssVar("--crt-accent"), ""]] : []),
    ...(s.starts.length ? [["chart.legStart", legMuted, "tick"]] : []),
    ...(activeHours() ? [["chart.legActive", cssVar("--crt-accent"), "active"]] : []),
  ];
  $("paceLeg").replaceChildren(
    ...legend.map(([key, color, style]) => {
      const item = node("span");
      const line = node("i");
      line.style.borderTopColor = color;
      if (style === "tick") Object.assign(line.style, { width: "0", height: "1em", borderTop: "0", borderLeft: `2px solid ${legMuted}`, marginRight: ".7em" }); // a short vertical tick, as on the chart
      else if (style === "range") Object.assign(line.style, { borderTopWidth: "7px", opacity: ".35" }); // the fan's fill
      else if (style === "active") Object.assign(line.style, { borderTopWidth: "3px", opacity: ".75" }); // the bar under the HRS strip
      else if (style === "dots") Object.assign(line.style, { height: ".8em", borderTop: "0", background: `radial-gradient(${color} 1px, transparent 1.5px) 0 0 / 4px 4px`, opacity: ".8" }); // the no-reading dots
      else if (style === "bars") Object.assign(line.style, { width: ".5em", height: "1em", borderTop: "0", borderLeft: "0", background: `linear-gradient(${color}, ${color}) center / 2px 100% no-repeat, linear-gradient(${color}, ${color}) top / 100% 1.5px no-repeat, linear-gradient(${color}, ${color}) bottom / 100% 1.5px no-repeat`, opacity: ".7", marginRight: ".6em" }); // a bar of where the line could be
      else if (style === "dot") Object.assign(line.style, { width: ".8em", height: ".8em", borderTop: "0", borderRadius: "50%", background: color }); // the padlock's circle
      else if (style === "hatch") Object.assign(line.style, { height: ".8em", borderTop: "0", background: `repeating-linear-gradient(45deg, ${color} 0 2px, transparent 2px 5px)`, opacity: ".75" }); // the locked band
      else if (style) line.style.borderTopStyle = style;
      item.append(line, t(key));
      return item;
    })
  );
  $("planSum").textContent = planSummary(m).join(" · ");
  setTip($("planSum"), "plain", t("plan.label"));
  $("daysEndText").textContent = `${shortWeekday(new Date(m.w.resetsAt))} ${fmtTime(m.w.resetsAt)}`;
  $("wResets").textContent = t("chart.resets", { when: `${shortWeekday(new Date(m.w.resetsAt))} ${fmtTime(m.w.resetsAt)}` });

  // Where the week should stand at the end of each day ahead (dayEnds): the chart draws the same steps
  const ends = dayEnds(m);
  const resetDow = weekdayOf(m.w.resetsAt); // the day column of the reset's weekday says when the reset is
  m.week.forEach((d, i) => {
    const r = DAYS[i];
    const { nm, date, dayNum } = dayLabel(d.ms);
    const ahead = d.when === "future";
    const known = d.ratio !== null && (d.kind === "past" || d.kind === "today");
    // A day with a reading shows its level color; a planned or off day is dimmer
    // A day ahead on the Normal plan shows only its bar: the footer already says "Normal ×N"
    const plain = !known && !d.isToday && d.kind === "future" && d.name === "normal";
    r.b.className = `day ${known ? "live" : "idle"}${d.isToday ? " today" : ""}${d.when === "past" ? " locked" : ""}${plain ? " plain" : ""}${ahead ? " ahead" : ""}`;
    setLevelClass(r.b, known ? d.level : null);
    r.nameB.textContent = nm;
    r.date.textContent = ahead ? dayNum : date; // the month is already on the days before it
    // The reset is the chart's left edge now, so the first day needs no tag for it (its title and label still say it)
    // Today has no tag (the column is lit from the chart down); its budget sits on the % line instead of under the bar
    (d.isToday ? r.pr : r.bg).append(r.bud);
    // Today off: no ratio, so the number is what was used (a share of the week); other days off keep the dash
    const onReserve = d.isToday && m.reserveMode; // today on the reserve: what was used, as on an Off day
    const shownNum = known ? `${r0(d.ratio * 100)}%` : (d.kind === "off" || onReserve) && d.isToday ? offDayNumber(d.spent) : "–";
    r.num.textContent = shownNum;
    // The level shape next to the %, or why there is none
    const stateKey = onReserve ? "day.reserve" : d.idle ? "day.idle" : d.kind === "off" ? "day.off" : d.kind === "future" ? `plan.${d.name}` : "day.noData";
    r.lv.classList.toggle("hidden", !known);
    if (known) paintLevel(r.lv, d.level);
    // A plain Normal day ahead hides its word: the footer says "Normal ×N"
    r.sx.textContent = known ? "" : t(stateKey);
    r.sx.classList.toggle("hidden", known || plain);
    // The day's budget bar (the white mark is the budget). A past day's figures, "9% of 17%", are only in its title and
    // label: the % and the bar already show them. Today and a planned day say the budget they have, "▲14%" (the wide
    // week adds the word "budget"); a plain Normal day ahead says nothing. All are % of the week.
    const fig = d.when === "past" ? pastDayFigures(d) : null;
    let figPhrase = "";
    r.bg.classList.toggle("hidden", fig ? false : !d.budget);
    r.bar.classList.toggle("hidden", Boolean(fig) && fig.budget === null); // no budget recorded: nothing to measure the bar against
    setLevelClass(r.bar, known ? d.level : null);
    budgetBar(r.bar, known ? d.ratio : 0);
    if (fig) {
      figPhrase = fig.budget === null ? t("day.usedOnlyAria", { used: fig.used }) : t("day.budgetUsedAria", { budget: fig.budget, used: fig.used });
      r.bud.replaceChildren();
    } else {
      r.bud.replaceChildren();
      if (d.budget) r.bud.append("▲", node("i", "bdw", ` ${t("day.budgetWord")} `), `${r0(d.budget)}%`);
    }
    // A day ahead that today's use made smaller says by how much: "▲12% ▼2" (whole points, as shown)
    const lost = ahead && d.planned !== null ? r0(d.planned) - r0(d.budget) : 0;
    if (lost >= 1) r.bud.append(node("i", "bdl", ` ▼${lost}`));
    const lostPhrase = lost >= 1 ? `, ${t("day.lostAria", { pct: lost })}` : "";
    let weekPhrase = "";
    if (ahead && d.budget > 0) {
      r.wt.replaceChildren(node("i", "wtw", `${t("day.weekWord")} `), `→ ${r0(ends[i])}%`);
      weekPhrase = `, ${t("day.weekToAria", { pct: r0(ends[i]) })}`;
    } else r.wt.replaceChildren();
    r.wt.classList.toggle("hidden", !weekPhrase);
    if (d.when === "past") {
      r.b.setAttribute("aria-disabled", "true");
      r.b.removeAttribute("aria-haspopup");
    } else {
      r.b.removeAttribute("aria-disabled");
      r.b.setAttribute("aria-haspopup", "dialog");
    }
    const status = known ? `${lvName(d.level)}, ${t(isOverBudget(d.ratio) ? "day.over" : "day.within")}` : d.idle ? t("day.idle") : d.kind === "off" ? t("day.off") : d.kind === "future" ? t(`plan.${d.name}`) : t("day.noData");
    r.b.setAttribute("aria-label", `${nm} ${date}, ${t(`plan.${d.name}`)}, ${shownNum}, ${status}${d.dow === resetDow ? `, ${t("day.reset")} ${fmtTime(m.w.resetsAt)}` : ""}${fig ? `, ${figPhrase}` : d.budget ? `, ${t("day.budgetAria", { pct: r0(d.budget) })}` : ""}${lostPhrase}${weekPhrase}${d.isToday ? `, ${t("day.today")}` : ""}`);
    setTip(r.b, "plain", r.b.getAttribute("aria-label")); // the narrow columns hide the date and the level word; hover shows them
  });

  // The frame around today runs from the top of the chart down through the hours and the day column. Today can also be
  // in the stretch with no day column (the hours after the reset, or the week's last hours): the frame marks it there too.
  const tl = Math.max(s.todayIdx, s.a0);
  const tr = Math.min(s.todayIdx + 1, s.span);
  $("todayBox").classList.toggle("hidden", !(tr > tl));
  if (tr > tl) {
    // Where today's column starts on the axis and how wide it is, in days (the first day starts where the axis does)
    $("todayBox").style.setProperty("--tl", (tl - s.a0).toFixed(3));
    $("todayBox").style.setProperty("--tw", (tr - tl).toFixed(3));
  }
}

// The pace: what the week is doing per day against what still fits, in three zones. Slow under 85% of what fits, on pace
// up to 110%, fast above. Nine LEDs at the end of today's line, three per zone: the lit zone says where the pace is, the white LED where
// in that zone; the words and the numbers are in the tooltip.
const PACE_ZONES = ["pace.slow", "pace.ok", "pace.fast"];
// The zone the pace is in (0 slow, 1 on pace, 2 fast), or null when there is no pace to show. The verdict's face takes
// its energy from it.
function paceZone(m) {
  const need = m.lv.need;
  const doing = m.lv.doing;
  if (!(need !== null && need > 0 && doing !== null && !m.reserveMode)) return null;
  const r = doing / need;
  return r < 0.85 ? 0 : r < 1.1 ? 1 : 2;
}
function renderPaceGauge(m) {
  const g = $("pGauge");
  const zone = paceZone(m);
  const leds = [...g.children];
  g.classList.toggle("end", Boolean(m.endRoom));
  $("pWord").textContent = zone === null ? "" : t(PACE_ZONES[zone]); // the zone in words next to the LEDs
  if (zone === null) {
    leds.forEach((l) => l.classList.remove("on", "at"));
    setTip(g, "pace", t("pace.none"));
    g.setAttribute("aria-label", `${t("pace.label")}: ${t("pace.none")}`);
    return;
  }
  const need = m.lv.need;
  const doing = m.lv.doing;
  const r = doing / need;
  const f = zone === 0 ? r / 0.85 : zone === 1 ? (r - 0.85) / 0.25 : Math.min((r - 1.1) / 0.9, 1);
  const at = zone * 3 + Math.min(Math.max(Math.floor(f * 3), 0), 2);
  leds.forEach((l, i) => {
    l.classList.toggle("on", Math.floor(i / 3) === zone);
    l.classList.toggle("at", i === at);
  });
  const paceNow = t("pace.title", { doing: r0(doing), need: r0(need) });
  setTip(g, "pace", `${t(PACE_ZONES[zone])} · ${paceNow}`);
  g.setAttribute("aria-label", `${t("pace.label")}: ${t(PACE_ZONES[zone])}. ${paceNow}`);
}
new ResizeObserver(() => fitWeekEnd()).observe($("wScr"));
