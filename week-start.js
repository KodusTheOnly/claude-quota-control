// The first day of the week Windows uses, for Settings > Display > Week starts: Match Windows. Days are given as
// JavaScript numbers them (0 Sunday to 6 Saturday), null when unknown.

// What `reg query "HKCU\Control Panel\International" /v iFirstDayOfWeek` printed. Windows numbers the days from
// Monday (0 Monday to 6 Sunday): the day the user picked in Windows' region settings, or the region's own.
function firstDayFromReg(stdout) {
  const m = /iFirstDayOfWeek\s+REG_SZ\s+([0-6])\s*$/im.exec(String(stdout || ""));
  return m ? (Number(m[1]) + 1) % 7 : null;
}

// The first day of the week of a locale ("pt-BR", "en-GB"), from the browser's region data, which numbers the days
// from Monday (1 Monday to 7 Sunday)
function firstDayFromLocale(locale) {
  try {
    const l = new Intl.Locale(locale);
    const info = typeof l.getWeekInfo === "function" ? l.getWeekInfo() : l.weekInfo;
    const d = info && info.firstDay;
    return Number.isInteger(d) && d >= 1 && d <= 7 ? d % 7 : null;
  } catch {
    return null;
  }
}

module.exports = { firstDayFromReg, firstDayFromLocale };
