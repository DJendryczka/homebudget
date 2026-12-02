// Bill status for a month: was each recurring bill paid?
//
//  paid      – a matching transaction exists (added from the bill, or from the bank import / by hand)
//  upcoming  – the due date hasn't come yet
//  unpaid    – the due date has passed, the bank data covers that day and no payment is there
//  unknown   – the due date has passed, but there is no bank data that far yet (import a fresh file)
//  skipped   – you chose "skip" for this month
import { dateInMonth } from "./recurringMath.js";
import { firstWord } from "./bankImport.js";

const DAY = 24 * 60 * 60 * 1000;
const EARLY_DAYS = 10; // a bill paid up to 10 days before the due date still counts (e.g. the 1st paid on the 25th)
const EARLY_DAYS_SAME_NAME = 20; // with the same name (e.g. entered by hand when the invoice came)
const GRACE_DAYS = 2; // the bank needs a day or two to book a payment

function dayNumber(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
}

function isoToday(today) {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function previousMonthKey(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(year, month - 2, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function lastDayOfMonth(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return `${monthKey}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
}

function amountClose(item, entry) {
  return Math.abs(item.amount - entry.amount) <= entry.amount * (entry.amount >= 1000 ? 0.25 : 0.1);
}

// Same bill? Same type and either the same category and a similar amount,
// or (if the category differs) almost the same amount and the same first word in the description.
function looksLike(item, entry) {
  if (item.type !== entry.type) return false;
  if (item.category === entry.category && amountClose(item, entry)) return true;
  const word = firstWord(entry.description);
  return (
    word !== "" &&
    Math.abs(item.amount - entry.amount) <= entry.amount * 0.03 &&
    firstWord(item.description) === word
  );
}

/** The newest date the bank data covers (newest imported transaction), or null. */
export function bankCoverage(items) {
  return items.filter((item) => item.importId).reduce((max, item) => (!max || item.date > max ? item.date : max), null);
}

// Matches the bills of one month against transactions; `used` = transactions already taken.
function matchMonth(recurring, items, monthKey, used) {
  const monthEnd = lastDayOfMonth(monthKey);
  const results = {};

  recurring
    .filter((entry) => entry.startMonth <= monthKey)
    .sort((a, b) => b.amount - a.amount)
    .forEach((entry) => {
      const due = dateInMonth(monthKey, entry.day);

      // 1. Added straight from this bill in this month
      let match = items.find((item) => !used.has(item.id) && item.recurringId === entry.id && item.monthKey === monthKey);

      // 2. From the bank / by hand: from 10 days before the due date (20 with the same name)
      //    until the end of the month; the closest date wins, then the closest amount
      if (!match) {
        const word = firstWord(entry.description);
        const to = dayNumber(monthEnd);
        match = items
          .filter((item) => !used.has(item.id) && !item.recurringId && looksLike(item, entry))
          .filter((item) => {
            const early = word !== "" && firstWord(item.description) === word ? EARLY_DAYS_SAME_NAME : EARLY_DAYS;
            return dayNumber(item.date) >= dayNumber(due) - early && dayNumber(item.date) <= to;
          })
          .sort(
            (a, b) =>
              Math.abs(dayNumber(a.date) - dayNumber(due)) - Math.abs(dayNumber(b.date) - dayNumber(due)) ||
              Math.abs(a.amount - entry.amount) - Math.abs(b.amount - entry.amount)
          )[0];
      }

      if (match) used.add(match.id);
      results[entry.id] = { due, match: match || null };
    });

  return results;
}

/**
 * Status of every recurring item (bills and income) in a month.
 * Returns { rows, coverage, counts }.
 */
export function billStatuses(recurring, items, monthKey, today = new Date()) {
  // The previous month gets its payments first, so that e.g. a payment on 30 Nov
  // isn't counted for both November and December.
  const used = new Set();
  matchMonth(recurring, items, previousMonthKey(monthKey), used);
  const matches = matchMonth(recurring, items, monthKey, used);

  const coverage = bankCoverage(items);
  const todayIso = isoToday(today);

  const rows = recurring
    .filter((entry) => entry.startMonth <= monthKey)
    .map((entry) => {
      const { due, match } = matches[entry.id];
      let status;
      if (entry.skippedMonths.includes(monthKey)) status = "skipped";
      else if (match) status = "paid";
      else if (due > todayIso) status = "upcoming";
      else if (coverage && dayNumber(coverage) >= dayNumber(due) + GRACE_DAYS) status = "unpaid";
      else status = "unknown";
      return { entry, due, status, match };
    })
    .sort((a, b) => a.due.localeCompare(b.due) || b.entry.amount - a.entry.amount);

  const counts = rows.reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] || 0) + 1 }), {});
  return { rows, coverage, counts };
}
