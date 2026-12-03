// Bill status for a month: was each recurring bill paid?
//
//  paid      – the bank shows the payment (imported transaction), or you added it in the app and
//              the bank data doesn't reach that far yet, or you marked it "paid from another account"
//  notInBank – you added it in the app, but the bank data covers that period and the payment isn't
//              there – most likely not paid (or paid from another account)
//  upcoming  – the due date hasn't come yet
//  unpaid    – the due date has passed, the bank data covers that day and no payment is there
//  unknown   – the due date has passed, but there is no bank data that far yet (import a fresh file)
//  skipped   – you chose "skip" for this month
import { dateInMonth } from "./recurringMath.js";
import { bankReach, checkDay, firstWord } from "./bankImport.js";

const DAY = 24 * 60 * 60 * 1000;
const EARLY_DAYS = 10; // a bill paid up to 10 days before the due date still counts (e.g. the 1st paid on the 25th)
const EARLY_DAYS_SAME_NAME = 20; // with the same name (e.g. entered by hand when the invoice came)
const GRACE_DAYS = 2; // the bank needs a day or two to book a payment
// A bill paid late: the bank payment may come in the first two weeks of the next month (but not so
// late that it would be next month's payment, i.e. before next month's bill could be paid early)
const LATE_DAYS = 14;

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

function nextMonthKey(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(year, month, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function lastDayOfMonth(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return `${monthKey}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
}

function amountClose(item, entry) {
  return Math.abs(item.amount - entry.amount) <= entry.amount * (entry.amount >= 1000 ? 0.25 : 0.1);
}

// Same bill? Same type and
//  - the same first word in the description ("Kraftringen" = "53598793 Kraftringen Nät Ab"), or a
//    name the bank uses for this bill (learned at import: "santander" for "MG leasing"), and
//    a similar amount (bills that vary, e.g. electricity, or a leasing that changes now and then), or
//  - the same category and almost the same amount (±2 %) – two insurances of 149 and 159 kr
//    from different companies are not the same bill, or
//  - for a bank transaction from 1 000 kr: almost the same amount (±1 %) under any name
//    (a mortgage you call "Mortgage" is booked as "Xyz Bolån", a little less every month).
function looksLike(item, entry) {
  if (item.type !== entry.type) return false;
  const words = [firstWord(entry.description), ...(entry.bankNames || [])].filter(Boolean);
  if (words.includes(firstWord(item.description)) && amountClose(item, entry)) return true;
  if (item.category === entry.category && Math.abs(item.amount - entry.amount) <= Math.max(item.amount, entry.amount) * 0.02)
    return true;
  // ±1 %: a mortgage shrinks a little every month (13 054 → 13 041 → 13 028)
  return Boolean(item.importId) && entry.amount >= 1000 && Math.abs(item.amount - entry.amount) <= entry.amount * 0.01;
}

/** The newest date the bank data covers (newest imported transaction), or null. */
// How far the bank data reaches: the newest imported transaction, or the day the statement was
// exported (saved with the balance at import) – a file exported on 2 Dec shows that nothing
// happened on 1–2 Dec, even if its last transaction is from 30 Nov.
export function bankCoverage(items, balance) {
  return bankReach(items, balance);
}

// Matches the bills of one month against transactions; `used` = transactions already taken.
// Each bill gets the bank payment (imported) and your own entry (from the bill or by hand)
// separately – an entry in the app is not proof that the bill was paid.
function matchMonth(recurring, items, monthKey, used) {
  const monthEnd = lastDayOfMonth(monthKey);
  const results = {};

  // From 10 days before the due date (20 with the same name) until the end of the month;
  // the closest date wins, then the closest amount
  const closest = (entry, due, candidates, sameNameOnly, allowLate = false) => {
    const words = [firstWord(entry.description), ...(entry.bankNames || [])].filter(Boolean);
    const named = (item) => words.includes(firstWord(item.description));
    // Bank payments may also come late, early next month
    const lateTo = Math.min(
      dayNumber(monthEnd) + LATE_DAYS,
      dayNumber(dateInMonth(nextMonthKey(monthKey), entry.day)) - EARLY_DAYS - 1
    );
    const to = allowLate ? Math.max(dayNumber(monthEnd), lateTo) : dayNumber(monthEnd);
    return candidates
      .filter((item) => looksLike(item, entry))
      .filter((item) => !sameNameOnly || named(item))
      .filter((item) => {
        const early = named(item) ? EARLY_DAYS_SAME_NAME : EARLY_DAYS;
        return dayNumber(item.date) >= dayNumber(due) - early && dayNumber(item.date) <= to;
      })
      .sort(
        (a, b) =>
          Math.abs(dayNumber(a.date) - dayNumber(due)) - Math.abs(dayNumber(b.date) - dayNumber(due)) ||
          Math.abs(a.amount - entry.amount) - Math.abs(b.amount - entry.amount)
      )[0];
  };

  const active = recurring.filter((entry) => entry.startMonth <= monthKey).sort((a, b) => b.amount - a.amount);

  active.forEach((entry) => {
    results[entry.id] = { due: dateInMonth(monthKey, entry.day), bank: null, manual: null };
  });

  // 1. Bank payments first, for every bill – with the same name first ("Kraftringen" goes to
  //    the Kraftringen bill, not to another electricity bill of a similar amount), then the rest
  [true, false].forEach((sameNameOnly) =>
    active.forEach((entry) => {
      const result = results[entry.id];
      if (result.bank) return;
      const bank = closest(
        entry,
        result.due,
        items.filter((item) => item.importId && !used.has(item.id)),
        sameNameOnly,
        true
      );
      if (bank) {
        used.add(bank.id);
        result.bank = bank;
      }
    })
  );

  // 2. Your own entry: added from this bill in this month, or by hand
  active.forEach((entry) => {
    const { due } = results[entry.id];
    let manual = items.find(
      (item) => !used.has(item.id) && !item.importId && item.recurringId === entry.id && item.monthKey === monthKey
    );
    if (!manual) {
      manual = closest(
        entry,
        due,
        items.filter((item) => !item.importId && !item.recurringId && !used.has(item.id))
      );
    }
    if (manual) used.add(manual.id);
    results[entry.id].manual = manual || null;
  });

  return results;
}

/**
 * Status of every recurring item (bills and income) in a month.
 * Returns { rows, coverage, counts }.
 */
export function billStatuses(recurring, items, monthKey, today = new Date(), balance = null) {
  // The previous month gets its payments first, so that e.g. a payment on 30 Nov
  // isn't counted for both November and December.
  const used = new Set();
  matchMonth(recurring, items, previousMonthKey(monthKey), used);
  const matches = matchMonth(recurring, items, monthKey, used);

  const coverage = bankCoverage(items, balance);
  // The oldest imported transaction – before that day the bank data says nothing
  const coverageStart = items
    .filter((item) => item.importId)
    .reduce((min, item) => (!min || item.date < min ? item.date : min), null);
  const todayIso = isoToday(today);

  const rows = recurring
    .filter((entry) => entry.startMonth <= monthKey)
    .map((entry) => {
      const { due, bank, manual } = matches[entry.id];
      const match = bank || manual;
      // The bank data covers this payment if it reaches a couple of days past the due date
      // (or past the date of your entry, if that's later)
      const covered = (day) =>
        coverage && coverageStart <= day && dayNumber(coverage) >= dayNumber(day) + GRACE_DAYS;
      let status;
      if (entry.skippedMonths.includes(monthKey)) status = "skipped";
      else if (bank) status = "paid";
      else if (manual && (manual.paidElsewhere || !covered(checkDay(manual) > due ? checkDay(manual) : due))) status = "paid";
      else if (manual) status = "notInBank";
      else if (due > todayIso) status = "upcoming";
      else if (covered(due)) status = "unpaid";
      else status = "unknown";
      // Paid, but only after the month ended (e.g. the November bill paid on 3 December)
      const late = Boolean(match) && match.date > lastDayOfMonth(monthKey);
      return { entry, due, status, match, bank, manual, late };
    })
    .sort((a, b) => a.due.localeCompare(b.due) || b.entry.amount - a.entry.amount);

  const counts = rows.reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] || 0) + 1 }), {});
  return { rows, coverage, counts };
}

/**
 * New bank rows (not imported yet) that pay last month's bill late – e.g. a payment on 3 December
 * for a November bill that the bank never showed in November. Returns importId -> { monthKey, due,
 * entry }, so the import can count the payment in the bill's month.
 */
export function latePayments(recurring, items, rows, today = new Date()) {
  const fresh = rows
    .filter((row) => !row.duplicate)
    .map((row) => ({ ...row, id: `new:${row.importId}`, monthKey: row.date.slice(0, 7) }));
  const result = {};
  [...new Set(fresh.map((row) => previousMonthKey(row.monthKey)))].forEach((monthKey) => {
    billStatuses(recurring, [...items, ...fresh], monthKey, today).rows.forEach((row) => {
      if (row.late && row.bank && row.bank.id.startsWith("new:")) {
        result[row.bank.importId] = { monthKey, due: row.due, entry: row.entry };
      }
    });
  });
  return result;
}
