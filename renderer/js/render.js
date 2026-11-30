// Full render

let overviewBehind = false; // a render ran while the window was hidden, so the Overview is not drawn up to date
let behindFresh = false; // and one of them brought a new reading
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && overviewBehind) render({ fresh: behindFresh });
});

function render(opts = {}) {
  const src = pickSource();
  const banner = $("banner");
  banner.classList.add("hidden");
  const st = renderChrome(src);
  renderDataMsg(st);
  $("anchorForm").classList.toggle("hidden", !needsAnchorForm(state.settings)); // connecting, a reading or disconnecting can change it

  if (!src) {
    $("setup").classList.remove("hidden");
    $("dash").classList.add("hidden");
    placeOvKeys();
    const anchor = state.settings.manual && state.settings.manual.anchor;
    if (anchor && !$("sReset").value) $("sReset").value = toLocalInput(nextReset(anchor));
    updateTray(null);
    publishSummary(null);
    if (state.view === "history") renderHistory();
    return;
  }

  $("setup").classList.add("hidden");
  const m = compute(src);

  // Hidden (in the tray, minimized, covered): only what reaches outside the window is kept up to date (the plan when
  // it follows the usual week, the tray icon, the card and the strip, the alerts, the auto read hint). The Overview
  // is drawn again when it shows, with a new reading's motion if one came meanwhile.
  if (document.hidden) {
    overviewBehind = true;
    behindFresh = behindFresh || Boolean(opts.fresh);
    lastM = m; // what a click opens right after the window shows (Type it in) starts from the current numbers
    applyAutoWeights(m);
    updateTray(m);
    publishSummary(m, src);
    checkAlerts(m, opts.fresh, src);
    sendAutoReadHint(m);
    return;
  }
  overviewBehind = false;
  behindFresh = false;
  if (m.rolled) {
    banner.textContent = t("banner.rolled", { when: fmtWhen(m.rolled, m.now) });
    banner.classList.remove("hidden");
  }

  $("dash").classList.remove("hidden");
  $("dash").classList.toggle("is-stale", st === "stale");
  $("dash").classList.toggle("is-offline", st === "offline");
  $("dash").classList.toggle("is-reading", st === "updating");
  const motion = dashMotionPlan(Boolean(opts.fresh));
  barGrow = motion === "grow";
  renderOverview(m, Boolean(opts.fresh));
  barGrow = false;
  tipRefresh();
  placeOvKeys();
  if (state.view === "history") renderHistory();
  updateTray(m);
  publishSummary(m, src);
  checkAlerts(m, opts.fresh, src);
  sendAutoReadHint(m);
  dashMotion(motion);
}

// The Overview's own motion (overview.css, "Motion kit"): the screens power on the first time it shows. After a new
// reading, the bars light up again from zero only when the one before it is old (CASCADE_GAP); a reading close to the
// last one keeps the bars still and lights only the part it added (setBar in ui.js). Settings > Display > Motion
// decides how much plays.
const CASCADE_GAP = 30 * MIN;
let dashPowered = false;
let dashSeenAt = 0; // the reading time the Overview last drew
function dashMotionPlan(fresh) {
  const at = lastUpdate();
  const gap = at - dashSeenAt;
  dashSeenAt = at;
  if (!dashPowered) return document.hidden || state.view !== "panel" ? null : "power-on";
  if (!fresh || motionLevel() === "off") return null;
  return gap >= CASCADE_GAP ? "cascade" : "grow";
}
const dashTimers = {};
function dashPlay(cls, ms) {
  if (motionLevel() === "off") return;
  const d = $("dash");
  d.classList.remove(cls);
  void d.offsetWidth; // restart
  d.classList.add(cls);
  clearTimeout(dashTimers[cls]);
  dashTimers[cls] = setTimeout(() => d.classList.remove(cls), ms);
}
function dashMotion(plan) {
  if (plan === "power-on") {
    dashPowered = true;
    dashPlay("power-on", 2200);
  } else if (plan === "cascade") dashPlay("cascade", 1200);
}
document.addEventListener("visibilitychange", () => !document.hidden && !dashPowered && pickSource() && dashMotion(dashMotionPlan(false)));

// Smart auto read (Settings, Danger zone) reads more often while a session runs or the week is Tight or Pause.
// The main process does not compute levels, so the window tells it, only when it changes.
let autoReadHot = null;
function sendAutoReadHint(m) {
  const f = m.five;
  const hot = Boolean((f && f.used > 0 && f.resetsAt && f.resetsAt > m.now) || (m.head && m.head.level >= 2));
  if (hot === autoReadHot || !api || !api.autoReadHint) return;
  autoReadHot = hot;
  api.autoReadHint(hot);
}

// Navigation

function go(view) {
  const changed = state.view !== view;
  state.view = view;
  if (view === "panel") faceResume();
  else faceStop(); // the verdict's face only plays on the Overview
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== `view-${view}`));
  renderChrome(pickSource());
  placeOvKeys();
  if (view === "panel" && !dashPowered && pickSource()) dashMotion(dashMotionPlan(false)); // the power on waits for the Overview
  if (view === "history") renderHistory();
  if (view === "about") renderAbout();
  if (view === "help") {
    renderHelpCalc();
    renderHelpTiles();
  }
  if (view === "settings") {
    refreshCollector();
    bindSettings();
  }
  if (changed) document.querySelector(".content").scrollTop = 0; // every screen starts at its top
}

function focusUpdate() {
  go("panel");
  if (pickSource()) {
    openTypeIn();
  } else {
    $("sUsed").focus();
    $("sUsed").select();
  }
}
