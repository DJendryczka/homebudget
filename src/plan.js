// Planning: next payday, current balance, bills before payday,
// "safe to spend until payday" and a forecast for the end of the month.
import { averageByCategory, previousMonths } from "./history.js";
import { dateInMonth, dueInMonth } from "./recurringMath.js";
import { flowOf } from "./txType.js";

const DAY = 24 * 60 * 60 * 1000;

export function isoDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthKeyOf(date) {
  return isoDate(date).slice(0, 7);
}

function fromIso(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function daysBetween(fromIsoDate, toIsoDate) {
  return Math.round((fromIso(toIsoDate) - fromIso(fromIsoDate)) / DAY);
}

// ---------- Payday ----------

/**
 * Which day of the month the salary comes:
 *  1. a recurring income in the Salary category,
 *  2. otherwise the day of the latest Salary income in the history,
 *  3. otherwise the 25th (the most common payday in Sweden).
 */
export function findPayDay(recurring, items) {
  const fromRecurring = recurring.find((entry) => entry.type === "income" && entry.category === "Salary");
  if (fromRecurring) return { day: fromRecurring.day, source: "recurring" };

  // The most frequent day among the last salaries (a single "23rd" because the 25th was
  // a Saturday shouldn't move the payday). On a tie the later day wins.
  const recent = items
    .filter((item) => item.type === "income" && item.category === "Salary")
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6)
    .map((item) => Number(item.date.slice(8, 10)));
  if (recent.length > 0) {
    const counts = {};
    recent.forEach((day) => {
      counts[day] = (counts[day] || 0) + 1;
    });
    const day = Number(
      Object.entries(counts).sort((a, b) => b[1] - a[1] || Number(b[0]) - Number(a[0]))[0][0]
    );
    return { day, source: "history" };
  }

  return { day: 25, source: "default" };
}

// Payday in a given month; on a Saturday/Sunday it comes on the Friday before (as in Sweden).
// Over Christmas (24–26 December are not banking days) it comes on the 23rd.
function paydayInMonth(year, monthIndex, day) {
  const last = new Date(year, monthIndex + 1, 0).getDate();
  const date = new Date(year, monthIndex, Math.min(day, last));
  if (date.getMonth() === 11 && date.getDate() >= 24 && date.getDate() <= 26) date.setDate(23);
  if (date.getDay() === 6) date.setDate(date.getDate() - 1);
  if (date.getDay() === 0) date.setDate(date.getDate() - 2);
  return date;
}

/** Next payday after today (if it's payday today, the next one counts). */
export function nextPayday(today, payDay) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  for (let offset = 0; offset < 3; offset += 1) {
    const candidate = paydayInMonth(start.getFullYear(), start.getMonth() + offset, payDay);
    if (candidate > start) return candidate;
  }
  return paydayInMonth(start.getFullYear(), start.getMonth() + 1, payDay);
}

// ---------- Balance ----------

/**
 * Balance on the account now: the saved balance (from the import or entered by hand)
 * adjusted by transactions dated AFTER that day and not imported from the bank
 * (they are not in the bank's balance yet).
 */
export function estimateBalance(balance, items) {
  if (!balance || typeof balance.amount !== "number" || !balance.date) return null;
  const after = items.filter((item) => item.date > balance.date && !item.importId);
  const change = after.reduce((sum, item) => sum + (flowOf(item) === "in" ? item.amount : -item.amount), 0);
  return { amount: balance.amount + change, base: balance.amount, date: balance.date, adjustments: after.length, source: balance.source };
}

// ---------- Bills until payday ----------

/**
 * Recurring expenses (and transfers out, e.g. monthly savings) that are not yet added
 * and fall from today up to (not including) payday.
 */
export function upcomingBills(recurring, items, today, payday) {
  const todayIso = isoDate(today);
  const paydayIso = isoDate(payday);
  const months = [...new Set([monthKeyOf(today), monthKeyOf(payday)])];

  return months
    .flatMap((monthKey) =>
      dueInMonth(recurring, items, monthKey)
        .filter((entry) => entry.type !== "income")
        .map((entry) => ({ ...entry, date: dateInMonth(monthKey, entry.day) }))
    )
    .filter((bill) => bill.date >= todayIso && bill.date < paydayIso)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** How much you can spend until payday: balance − bills before payday. */
export function safeToSpend({ balance, recurring, items, today = new Date() }) {
  const pay = findPayDay(recurring, items);
  const payday = nextPayday(today, pay.day);
  const current = estimateBalance(balance, items);
  const bills = upcomingBills(recurring, items, today, payday);
  const billsTotal = bills.reduce((sum, bill) => sum + bill.amount, 0);
  const days = Math.max(1, daysBetween(isoDate(today), isoDate(payday)));
  const amount = current ? current.amount - billsTotal : null;

  return {
    payday: isoDate(payday),
    payDay: pay.day,
    payDaySource: pay.source,
    days,
    balance: current,
    bills,
    billsTotal,
    amount,
    perDay: amount !== null ? amount / days : null,
  };
}

// ---------- End-of-month forecast ----------

/**
 * Forecast for the current month: what has happened so far + what usually comes
 * in the rest of the month according to the last 3 full months
 * (average for the whole month − average up to the same day).
 * Includes bills that usually come later in the month (rent, loans…).
 * Recurring items still due this month are used when they add up to more than the history.
 */
export function forecastMonth(items, today = new Date(), budgets = {}, recurring = []) {
  const monthKey = monthKeyOf(today);
  const day = today.getDate();
  const months = previousMonths(monthKey);

  const soFar = (type) => {
    const byCategory = {};
    items
      .filter((item) => item.type === type && item.monthKey === monthKey && Number(item.date.slice(8, 10)) <= day)
      .forEach((item) => {
        byCategory[item.category] = (byCategory[item.category] || 0) + item.amount;
      });
    return byCategory;
  };

  const rest = (type) => {
    const full = averageByCategory(items, months, null, type);
    const part = averageByCategory(items, months, day, type);
    const byCategory = {};
    Object.keys(full.averages).forEach((key) => {
      const remaining = full.averages[key] - (part.averages[key] || 0);
      if (remaining > 0) byCategory[key] = remaining;
    });
    return { byCategory, months: full.months };
  };

  const expenseSoFar = soFar("expense");
  const incomeSoFar = soFar("income");
  const expenseRest = rest("expense");
  const incomeRest = rest("income");
  const sum = (obj) => Object.values(obj).reduce((total, value) => total + value, 0);

  const categories = [...new Set([...Object.keys(expenseSoFar), ...Object.keys(expenseRest.byCategory)])].map((key) => {
    const now = expenseSoFar[key] || 0;
    const expected = expenseRest.byCategory[key] || 0;
    const limit = Number(budgets[key]) || 0;
    return { key, now, expected, projected: now + expected, budget: limit };
  });

  // Recurring items still due this month (e.g. a salary that hasn't come yet).
  // The history usually covers them already, so we take the larger of the two – never both.
  const due = dueInMonth(recurring, items, monthKey);
  const dueSum = (type) => due.filter((entry) => entry.type === type).reduce((total, entry) => total + entry.amount, 0);

  const expense = { soFar: sum(expenseSoFar), rest: Math.max(sum(expenseRest.byCategory), dueSum("expense")) };
  const income = { soFar: sum(incomeSoFar), rest: Math.max(sum(incomeRest.byCategory), dueSum("income")) };

  return {
    monthKey,
    day,
    months: expenseRest.months,
    expense: { ...expense, projected: expense.soFar + expense.rest },
    income: { ...income, projected: income.soFar + income.rest },
    left: income.soFar + income.rest - (expense.soFar + expense.rest),
    // The biggest expected payments in the rest of the month
    comingUp: categories.filter((row) => row.expected >= 100).sort((a, b) => b.expected - a.expected),
    // Categories expected to end up over budget
    overBudget: categories
      .filter((row) => row.budget > 0 && row.projected > row.budget)
      .sort((a, b) => b.projected - b.budget - (a.projected - a.budget)),
  };
}
