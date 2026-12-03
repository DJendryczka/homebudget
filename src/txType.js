// Transaction types:
//  expense  – money spent (counted in Expenses)
//  income   – money received (counted in Income)
//  transfer – money moved between your own accounts (Revolut top-up, loan payout
//             straight into a repayment…) – NOT counted in income or expenses.
//             `direction` ("in" / "out") says which way the money went on the account.
export const TYPES = ["expense", "income", "transfer"];

// Which way the money moved on the account – used e.g. for duplicate detection.
export function flowOf(item) {
  if (item.type === "income") return "in";
  if (item.type === "expense") return "out";
  return item.direction === "in" ? "in" : "out";
}

// "+", "−" or "⇄ " in front of the amount
export function signOf(item) {
  if (item.type === "income") return "+";
  if (item.type === "expense") return "−";
  return "⇄ ";
}

// CSS class for the amount's colour
export function amountClass(item) {
  if (item.type === "income") return "money-in";
  if (item.type === "expense") return "money-out";
  return "money-transfer";
}

export function typeLabel(type, t) {
  if (type === "income") return t.income;
  if (type === "transfer") return t.transfer;
  return t.expense;
}
