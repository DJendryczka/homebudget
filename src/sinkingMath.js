// Irregular expenses ("sinking funds"): costs that come once or a few times a year
// (vehicle tax, insurance, inspection, Christmas…). Works out how much to put aside
// each month so the money is there when the bill comes.
//
// Entry: { name, amount, category, dueMonth (1–12), every (12 | 6 | 3 months),
//          saved (already put aside), savedFor ("YYYY-MM" – the due month the saved amount is for) }

function keyOf(year, month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthIndex(key) {
  const [year, month] = key.split("-").map(Number);
  return year * 12 + (month - 1);
}

/** Next due month ("YYYY-MM") from today – this month counts if it's due this month. */
export function nextDue(entry, today = new Date()) {
  const year = today.getFullYear();
  const current = today.getMonth() + 1;
  const every = [3, 6, 12].includes(entry.every) ? entry.every : 12;
  const candidates = [];
  for (let k = 0; k < 12 / every; k += 1) {
    const month = ((entry.dueMonth - 1 + k * every) % 12) + 1;
    candidates.push(keyOf(month >= current ? year : year + 1, month));
  }
  return candidates.sort()[0];
}

/**
 * How many months are left to put money aside: from this month up to (not including)
 * the due month – the bill is paid during that month. At least 1.
 * November -> March = 4 (Nov, Dec, Jan, Feb).
 */
export function monthsLeft(dueKey, today = new Date()) {
  const now = keyOf(today.getFullYear(), today.getMonth() + 1);
  return Math.max(1, monthIndex(dueKey) - monthIndex(now));
}

/** Calculation for one entry. The saved amount only counts for the cycle it was entered for. */
export function sinkingStatus(entry, today = new Date()) {
  const dueKey = nextDue(entry, today);
  const saved = entry.savedFor === dueKey ? Number(entry.saved) || 0 : 0;
  const remaining = Math.max(0, entry.amount - saved);
  const left = monthsLeft(dueKey, today);
  const every = [3, 6, 12].includes(entry.every) ? entry.every : 12;
  return {
    ...entry,
    dueKey,
    saved,
    remaining,
    monthsLeft: left,
    // To be ready in time from now on
    monthly: remaining / left,
    // In the long run (amount spread over the whole cycle)
    steady: entry.amount / every,
    progress: entry.amount > 0 ? Math.min(1, saved / entry.amount) : 0,
  };
}

/** All entries: per-entry status, the monthly total and the ones due within 2 months. */
export function sinkingSummary(entries, today = new Date()) {
  const items = entries.map((entry) => sinkingStatus(entry, today)).sort((a, b) => a.dueKey.localeCompare(b.dueKey));
  const now = monthIndex(keyOf(today.getFullYear(), today.getMonth() + 1));
  return {
    items,
    totalMonthly: items.reduce((sum, item) => sum + item.monthly, 0),
    totalSteady: items.reduce((sum, item) => sum + item.steady, 0),
    upcoming: items.filter((item) => monthIndex(item.dueKey) - now <= 2 && item.remaining > 0),
  };
}
