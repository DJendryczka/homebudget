// Savings goals: "Holiday 15 000 kr by June" -> how much per month.
// Goal: { name, target, saved, deadline: "YYYY-MM" }

function monthIndex(key) {
  const [year, month] = key.split("-").map(Number);
  return year * 12 + (month - 1);
}

function currentKey(today) {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
}

/** Months to save in, including this month and the target month. At least 1. */
export function monthsUntil(deadline, today = new Date()) {
  return Math.max(1, monthIndex(deadline) - monthIndex(currentKey(today)) + 1);
}

export function goalStatus(goal, today = new Date()) {
  const remaining = Math.max(0, goal.target - (goal.saved || 0));
  const overdue = remaining > 0 && monthIndex(goal.deadline) < monthIndex(currentKey(today));
  const months = overdue ? 1 : monthsUntil(goal.deadline, today);
  return {
    ...goal,
    remaining,
    months,
    monthly: remaining > 0 ? remaining / months : 0,
    done: remaining === 0,
    overdue,
    progress: goal.target > 0 ? Math.min(1, (goal.saved || 0) / goal.target) : 0,
  };
}

/** All goals: status per goal (nearest deadline first) and the monthly total. */
export function goalsSummary(goals, today = new Date()) {
  const items = goals
    .map((goal) => goalStatus(goal, today))
    .sort((a, b) => Number(a.done) - Number(b.done) || a.deadline.localeCompare(b.deadline));
  return { items, totalMonthly: items.reduce((sum, item) => sum + item.monthly, 0) };
}
