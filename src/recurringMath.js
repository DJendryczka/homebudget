// Pure helpers for recurring transactions (no Firebase).

// "2026-02" + day 31 -> "2026-02-28" (the day is clamped to the month's length).
export function dateInMonth(monthKey, day) {
  const [year, month] = monthKey.split("-").map(Number);
  const last = new Date(year, month, 0).getDate();
  return `${monthKey}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

// Recurring items still waiting to be added in the given month.
// An item counts as done when the month has:
//  1. a transaction added from it (same recurringId), or
//  2. a transaction from the bank import / entered by hand with the same type and category
//     and a similar amount: ±25 % from 1 000 kr (a salary or an electricity bill that varies),
//     ±10 % for smaller amounts (so Netflix doesn't "match" another subscription).
//     Each transaction can only match one recurring item, the closest amount wins.
export function dueInMonth(recurring, items, monthKey) {
  const inMonth = items.filter((item) => item.monthKey === monthKey);
  const linked = new Set(inMonth.filter((item) => item.recurringId).map((item) => item.recurringId));
  const free = inMonth.filter((item) => !item.recurringId);
  const used = new Set();

  const open = recurring.filter(
    (entry) => entry.startMonth <= monthKey && !entry.skippedMonths.includes(monthKey) && !linked.has(entry.id)
  );

  // Larger amounts first, so that e.g. rent finds its payment before small items
  const matched = new Set();
  [...open]
    .sort((a, b) => b.amount - a.amount)
    .forEach((entry) => {
      const candidate = free
        .filter(
          (item) =>
            !used.has(item) &&
            item.type === entry.type &&
            item.category === entry.category &&
            Math.abs(item.amount - entry.amount) <= entry.amount * (entry.amount >= 1000 ? 0.25 : 0.1)
        )
        .sort((a, b) => Math.abs(a.amount - entry.amount) - Math.abs(b.amount - entry.amount))[0];
      if (candidate) {
        used.add(candidate);
        matched.add(entry.id);
      }
    });

  return open.filter((entry) => !matched.has(entry.id));
}
