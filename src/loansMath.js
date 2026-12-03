// Loan payoff plan. A calculation, not advice.
// Loan: { name, balance (kr), rate (yearly interest in %), payment (kr/month incl. interest) }
//
// Strategies:
//  "current"   – every loan gets only its own payment (as today); a paid-off loan's payment stops
//  "avalanche" – the whole monthly sum stays the same; everything above the minimums goes to the
//                loan with the HIGHEST interest rate first (least interest in total)
//  "snowball"  – the same, but to the SMALLEST debt first (quick wins, fewer loans sooner)

const MAX_MONTHS = 600; // 50 years – beyond that we report "never"

export function simulate(loans, strategy = "current", extra = 0) {
  const active = loans
    .filter((loan) => loan.balance > 0)
    .map((loan) => ({ ...loan, left: loan.balance, paidOffMonth: null }));
  const budget = active.reduce((sum, loan) => sum + loan.payment, 0) + (strategy === "current" ? 0 : extra);
  let totalInterest = 0;
  let month = 0;

  while (active.some((loan) => loan.left > 0.005) && month < MAX_MONTHS) {
    month += 1;
    const open = active.filter((loan) => loan.left > 0.005);

    // 1. Interest for the month
    open.forEach((loan) => {
      const interest = (loan.left * loan.rate) / 100 / 12;
      loan.left += interest;
      totalInterest += interest;
    });

    // 2. Each loan's own payment
    let pool = budget;
    open.forEach((loan) => {
      const pay = Math.min(loan.payment, loan.left);
      loan.left -= pay;
      pool -= pay;
    });

    // 3. What's left of the monthly sum (extra + payments from loans already paid off)
    if (strategy !== "current" && pool > 0) {
      const order = open
        .filter((loan) => loan.left > 0.005)
        .sort((a, b) => (strategy === "avalanche" ? b.rate - a.rate || a.left - b.left : a.left - b.left || b.rate - a.rate));
      for (const loan of order) {
        if (pool <= 0) break;
        const pay = Math.min(pool, loan.left);
        loan.left -= pay;
        pool -= pay;
      }
    }

    open.forEach((loan) => {
      if (loan.left <= 0.005 && loan.paidOffMonth === null) loan.paidOffMonth = month;
    });
  }

  const never = active.some((loan) => loan.left > 0.005);
  return {
    strategy,
    months: never ? null : month,
    totalInterest,
    order: active
      .filter((loan) => loan.paidOffMonth !== null)
      .sort((a, b) => a.paidOffMonth - b.paidOffMonth)
      .map((loan) => ({ id: loan.id, name: loan.name, month: loan.paidOffMonth })),
    never,
  };
}

/** Loans whose payment doesn't even cover the monthly interest (they never get paid off on their own). */
export function notCovered(loans) {
  return loans.filter((loan) => loan.balance > 0 && loan.payment <= (loan.balance * loan.rate) / 100 / 12);
}

export function compareStrategies(loans, extra = 0) {
  return {
    current: simulate(loans, "current"),
    avalanche: simulate(loans, "avalanche", extra),
    snowball: simulate(loans, "snowball", extra),
  };
}

/** Month n from now as "YYYY-MM" (n = 1 -> next month). */
export function monthFromNow(n, today = new Date()) {
  const date = new Date(today.getFullYear(), today.getMonth() + n, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}
