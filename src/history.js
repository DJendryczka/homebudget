// Calculations on past months: average per category, budget suggestions
// and "this month vs average".
// Only expenses count (income and transfers are skipped).

const HISTORY_MONTHS = 3;

// "2026-11" -> ["2026-10", "2026-09", "2026-08"]
export function previousMonths(monthKey, count = HISTORY_MONTHS) {
  const [year, month] = monthKey.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(year, month - 2 - index, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  });
}

// Months that actually have data. The months before you started using the app don't count,
// and neither does the very first month if it starts later than the 7th (e.g. a bank file
// that begins on the 20th) – a half month would pull the average down.
function monthsWithData(items, months) {
  const present = new Set(items.map((item) => item.monthKey));
  const first = items.reduce((min, item) => (!min || item.date < min ? item.date : min), "");
  const partialFirst = first && Number(first.slice(8, 10)) > 7 ? first.slice(0, 7) : null;
  return months.filter((key) => present.has(key) && key !== partialFirst);
}

/**
 * Average expense per category over the given months.
 * cutoffDay: only count days 1..cutoffDay of each month (to compare "so far this month").
 * type: "expense" (default) or "income".
 */
export function averageByCategory(items, months, cutoffDay = null, type = "expense") {
  const used = monthsWithData(items, months);
  if (used.length === 0) return { averages: {}, total: 0, months: [] };

  const sums = {};
  let total = 0;
  items
    .filter((item) => item.type === type && used.includes(item.monthKey))
    .filter((item) => cutoffDay === null || Number(item.date.slice(8, 10)) <= cutoffDay)
    .forEach((item) => {
      sums[item.category] = (sums[item.category] || 0) + item.amount;
      total += item.amount;
    });

  const averages = Object.fromEntries(Object.entries(sums).map(([key, sum]) => [key, sum / used.length]));
  return { averages, total: total / used.length, months: used };
}

/**
 * Budget suggestions: average of the last 3 complete months per category,
 * rounded up to the nearest hundred. Categories under 50 kr/month are skipped.
 */
export function suggestBudgets(items, currentMonthKey, keys) {
  const { averages, months } = averageByCategory(items, previousMonths(currentMonthKey));
  const suggestions = {};
  keys.forEach((key) => {
    const average = averages[key] || 0;
    if (average >= 50) suggestions[key] = Math.ceil(average / 100) * 100;
  });
  return { suggestions, months };
}

/**
 * Month compared with the average of the 3 months before it.
 * For the current month only days 1..today count, both now and in the history,
 * so that the 20th isn't compared with whole months.
 */
export function compareWithAverage(items, monthKey, today = new Date()) {
  const nowKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const cutoffDay = monthKey === nowKey ? today.getDate() : null;

  const history = averageByCategory(items, previousMonths(monthKey), cutoffDay);
  const current = {};
  let currentTotal = 0;
  items
    .filter((item) => item.type === "expense" && item.monthKey === monthKey)
    .filter((item) => cutoffDay === null || Number(item.date.slice(8, 10)) <= cutoffDay)
    .forEach((item) => {
      current[item.category] = (current[item.category] || 0) + item.amount;
      currentTotal += item.amount;
    });

  const rows = [...new Set([...Object.keys(current), ...Object.keys(history.averages)])]
    .map((key) => {
      const now = current[key] || 0;
      const average = history.averages[key] || 0;
      const diff = now - average;
      return { key, now, average, diff, percent: average > 0 ? Math.round((diff / average) * 100) : null };
    })
    // Only noticeable differences: at least 100 kr and at least 15 % (or a new category)
    .filter((row) => Math.abs(row.diff) >= 100 && (row.percent === null || Math.abs(row.percent) >= 15))
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  return {
    rows,
    total: currentTotal,
    averageTotal: history.total,
    months: history.months,
    cutoffDay,
  };
}
