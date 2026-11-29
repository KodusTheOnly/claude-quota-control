const test = require("node:test");
const assert = require("node:assert/strict");
const { MIN_GAP, FOCUS_GAP, TIMER_EVERY, TIMER_MAX_FAILS, timerVerdict, decide, createRefreshPolicy, normalizeAccelerator, autoReadEvery, autoReadDelay, autoReadSkip, IDLE_CHECK_MS, backFromIdle, inActiveHours } = require("../refresh-policy");

const MIN = 60 * 1000;
const NOW = 1_000_000_000_000;

test("what the user does on purpose always runs, even without an account", () => {
  for (const reason of ["button", "menu", "keyboard", "shortcut", "strip", "popup-button", "notification"]) {
    for (const connected of [true, false]) {
      assert.deepEqual(decide(reason, { connected, now: NOW, lastAttemptAt: NOW }), { run: true, auto: false }, reason);
    }
  }
});

test("automatic triggers need a connected account and stay silent", () => {
  for (const reason of ["open", "focus", "popup"]) {
    assert.deepEqual(decide(reason, { connected: false, now: NOW, lastAttemptAt: 0 }), { run: false, auto: true }, reason);
    assert.equal(decide(reason, { connected: true, now: NOW, lastAttemptAt: 0 }).auto, true, reason);
  }
});

test("opening the app reads right away, but not twice within a minute", () => {
  assert.equal(decide("open", { connected: true, now: NOW, lastAttemptAt: 0 }).run, true);
  assert.equal(decide("open", { connected: true, now: NOW, lastAttemptAt: NOW - (MIN_GAP - 1) }).run, false);
  assert.equal(decide("open", { connected: true, now: NOW, lastAttemptAt: NOW - MIN_GAP }).run, true);
});

test("gaining focus refreshes only after 5 minutes", () => {
  assert.equal(FOCUS_GAP, 5 * MIN);
  assert.equal(decide("focus", { connected: true, now: NOW, lastAttemptAt: NOW - (FOCUS_GAP - 1) }).run, false);
  assert.equal(decide("focus", { connected: true, now: NOW, lastAttemptAt: NOW - FOCUS_GAP }).run, true);
  assert.equal(decide("focus", { connected: true, now: NOW, lastAttemptAt: 0 }).run, true);
});

test("opening the tray card is held back for a minute only", () => {
  assert.equal(decide("popup", { connected: true, now: NOW, lastAttemptAt: NOW - 30 * 1000 }).run, false);
  assert.equal(decide("popup", { connected: true, now: NOW, lastAttemptAt: NOW - MIN_GAP }).run, true);
});

test("an unknown reason never runs", () => {
  assert.deepEqual(decide("whatever", { connected: true, now: NOW, lastAttemptAt: 0 }), { run: false, auto: false });
  assert.deepEqual(decide(undefined, { connected: true, now: NOW, lastAttemptAt: 0 }), { run: false, auto: false });
});

test("the policy remembers attempts, and a blocked request is not an attempt", () => {
  let clock = NOW;
  const policy = createRefreshPolicy({ now: () => clock });
  assert.equal(policy.request("open", true).run, true);
  clock += 2 * MIN;
  assert.equal(policy.request("focus", true).run, false, "2 minutes after opening");
  clock += 3 * MIN;
  assert.equal(policy.request("focus", true).run, true, "5 minutes after opening: the blocked one did not move the clock");
});

test("a manual refresh also counts, and so does one started from the window", () => {
  let clock = NOW;
  const policy = createRefreshPolicy({ now: () => clock });
  policy.request("shortcut", true);
  clock += 4 * MIN;
  assert.equal(policy.request("focus", true).run, false);
  policy.markAttempt(); // the button in the window goes straight to the sync, not through request()
  clock += 4 * MIN;
  assert.equal(policy.request("focus", true).run, false);
  clock += MIN;
  assert.equal(policy.request("focus", true).run, true);
});

test("a shortcut becomes a canonical accelerator", () => {
  const ok = {
    "Ctrl+Alt+R": "Ctrl+Alt+R",
    "ctrl+alt+r": "Ctrl+Alt+R",
    "Control+Option+r": "Ctrl+Alt+R",
    "Shift+Ctrl+R": "Ctrl+Shift+R",
    "Alt+F5": "Alt+F5",
    "alt+f24": "Alt+F24",
    "Ctrl+Space": "Ctrl+Space",
    "Ctrl+Alt+pageup": "Ctrl+Alt+PageUp",
    "Ctrl+Alt+1": "Ctrl+Alt+1",
    " Ctrl + Alt + R ": "Ctrl+Alt+R",
  };
  for (const [input, expected] of Object.entries(ok)) assert.equal(normalizeAccelerator(input), expected, input);
});

test("anything that would hijack typing or is not a combination is refused", () => {
  const bad = ["", "R", "Shift+R", "Ctrl", "Ctrl+Alt", "Ctrl+A+B", "Win+R", "Super+R", "Ctrl+F25", "Ctrl+F0", "Ctrl+Esc", "Ctrl+??", "Ctrl+", "+", null, undefined, 42];
  for (const input of bad) assert.equal(normalizeAccelerator(input), null, String(input));
});

test("the timer reason is automatic: needs a connection and the one minute gap", () => {
  assert.deepEqual(decide("timer", { connected: false, now: NOW, lastAttemptAt: 0 }), { run: false, auto: true });
  assert.deepEqual(decide("timer", { connected: true, now: NOW, lastAttemptAt: NOW - 10 * 1000 }), { run: false, auto: true });
  assert.deepEqual(decide("timer", { connected: true, now: NOW, lastAttemptAt: NOW - TIMER_EVERY }), { run: true, auto: true });
});

test("the timer stops on a login or challenge page, and after 3 failures in a row", () => {
  assert.deepEqual(timerVerdict(null, 2), { stop: false, fails: 0 });
  assert.equal(timerVerdict("challenge", 0).stop, true);
  assert.equal(timerVerdict("need-login", 0).stop, true);
  assert.deepEqual(timerVerdict("offline", 2), { stop: false, fails: 2 });
  assert.deepEqual(timerVerdict("format", 0), { stop: false, fails: 1 });
  assert.equal(timerVerdict("fail", TIMER_MAX_FAILS - 1).stop, true);
});

test("auto read: the choice, and an older settings file's switch still means every 5 minutes", () => {
  assert.equal(autoReadEvery({}), 0);
  assert.equal(autoReadEvery(null), 0);
  assert.equal(autoReadEvery({ autoRead: true }), 5);
  assert.equal(autoReadEvery({ autoRead: true, autoReadEvery: 0 }), 0, "a choice made since wins");
  for (const v of [1, 3, 10, 60, "smart"]) assert.equal(autoReadEvery({ autoReadEvery: v }), v);
  for (const v of [2, -1, "5", "fast", 1.5]) assert.equal(autoReadEvery({ autoReadEvery: v }), 0, String(v));
});

test("auto read: how long until the next reading", () => {
  assert.equal(autoReadDelay({ every: 0 }), null);
  assert.equal(autoReadDelay({ every: 1 }), MIN);
  assert.equal(autoReadDelay({ every: 30, hot: true, inActive: false }), 30 * MIN, "a fixed choice ignores the rest");
  assert.equal(autoReadDelay({ every: "smart", hot: true }), 5 * MIN);
  assert.equal(autoReadDelay({ every: "smart", hot: false }), 15 * MIN);
  assert.equal(autoReadDelay({ every: "smart", hot: true, inActive: false }), 60 * MIN);
});

test("auto read: a due reading is skipped outside the active hours and while the PC is idle, when asked", () => {
  assert.equal(autoReadSkip({}), null);
  assert.equal(autoReadSkip({ inActive: false }), "hours");
  assert.equal(autoReadSkip({ inActive: false, activeOnly: false }), null);
  assert.equal(autoReadSkip({ idleState: "idle" }), "idle");
  assert.equal(autoReadSkip({ idleState: "locked" }), "idle");
  assert.equal(autoReadSkip({ idleState: "locked", idlePause: false }), null);
  assert.equal(autoReadSkip({ idleState: "unknown" }), null);
});

test("auto read: an idle pause ends as soon as the PC is active again, and only then", () => {
  assert.equal(backFromIdle("idle", "active"), true);
  assert.equal(backFromIdle("idle", "idle"), false);
  assert.equal(backFromIdle("idle", "locked"), false);
  assert.equal(backFromIdle("idle", "unknown"), false);
  for (const paused of [null, "hours", "session", "user"]) assert.equal(backFromIdle(paused, "active"), false, String(paused));
  assert.ok(IDLE_CHECK_MS >= 10 * 1000 && IDLE_CHECK_MS <= 60 * 1000);
});

test("auto read: active hours, also across midnight", () => {
  const at = (h) => new Date(2026, 10, 23, h, 30);
  assert.equal(inActiveHours(at(3), null), true);
  const day = { start: 9, end: 18 };
  assert.deepEqual([8, 9, 17, 18].map((h) => inActiveHours(at(h), day)), [false, true, true, false]);
  const night = { start: 9, end: 1 };
  assert.deepEqual([0, 1, 8, 9, 23].map((h) => inActiveHours(at(h), night)), [true, false, false, true, true]);
});

test("a session at its limit makes the timer wait for its reset, plus a minute", () => {
  const { sessionLockedUntil, LOCK_RESUME_AFTER } = require("../refresh-policy");
  const now = 1_000_000;
  const resetsAt = now + 3 * 3600000;
  assert.equal(sessionLockedUntil({ fiveHour: { used: 100, resetsAt } }, now), resetsAt + LOCK_RESUME_AFTER);
  assert.equal(sessionLockedUntil({ fiveHour: { used: 99.6, resetsAt } }, now), resetsAt + LOCK_RESUME_AFTER); // shown as 100%
  assert.equal(sessionLockedUntil({ fiveHour: { used: 99.4, resetsAt } }, now), null);
  assert.equal(sessionLockedUntil({ fiveHour: { used: 100, resetsAt: now - 1 } }, now), null); // already reset
  assert.equal(sessionLockedUntil({ fiveHour: null }, now), null);
  assert.equal(sessionLockedUntil({}, now), null);
  // Extra usage with money left: the limit does not stop you, so the timer keeps going
  assert.equal(sessionLockedUntil({ fiveHour: { used: 100, resetsAt }, extra: { balance: 3 } }, now), null);
  assert.equal(sessionLockedUntil({ fiveHour: { used: 100, resetsAt }, extra: { balance: 0, limit: 20, spent: 20 } }, now), resetsAt + LOCK_RESUME_AFTER);
});

test("the main process and the window agree on when extra usage covers the limit", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const sandbox = { document: { getElementById: () => ({}) }, window: { quota: {} }, I18N: { t: (k) => k, getLang: () => "en", locale: () => "en-US" } };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "renderer", "js", "core.js"), "utf8"), sandbox);
  const { extraCoversLimit } = require("../refresh-policy");
  const cases = [null, {}, { balance: 5 }, { balance: 0 }, { limit: 10, spent: 3 }, { limit: 10, spent: 10 }, { limit: 0, spent: 0 }, { balance: null, limit: 10, spent: null }];
  for (const e of cases) assert.equal(extraCoversLimit(e), sandbox.extraCoversLimit(e), JSON.stringify(e));
});

test("the no-reading reminder: Claude Code used since a reading at least 2 hours old, timer off, notifications on", () => {
  const { noReadingReminderDue, NO_READING_AFTER } = require("../refresh-policy");
  const now = 10 * NO_READING_AFTER;
  const base = { now, lastAt: now - NO_READING_AFTER, usedSince: true, autoEvery: 0, settings: {} };
  assert.equal(noReadingReminderDue(base), true);
  assert.equal(noReadingReminderDue({ ...base, lastAt: now - NO_READING_AFTER + 1 }), false); // not 2 hours yet
  assert.equal(noReadingReminderDue({ ...base, usedSince: false }), false); // nothing used since
  assert.equal(noReadingReminderDue({ ...base, autoEvery: 5 }), false); // the timer reads by itself
  assert.equal(noReadingReminderDue({ ...base, settings: { notifyAll: false } }), false);
  assert.equal(noReadingReminderDue({ ...base, settings: { notifyNoReading: false } }), false);
  assert.equal(noReadingReminderDue({ ...base, settings: { codeLogs: false } }), false);
  assert.equal(noReadingReminderDue({ ...base, settings: { claudeConnected: false } }), false);
  assert.equal(noReadingReminderDue({ ...base, lastAt: null }), false); // never read: nothing to remind of
});
