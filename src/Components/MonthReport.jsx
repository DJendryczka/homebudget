import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { LOCALES, formatMoney } from "../format";
import { averageByCategory, previousMonths } from "../history";
import { findDuplicatePairs, notInBank, withBankNames } from "../bankImport";
import { flowOf } from "../txType";
import "../report.css";

// Fired by the "Print report" button; the month list prints the month it shows
export const PRINT_REPORT_EVENT = "homebudget:print-report";

// Printable one-page report of a month: summary, warnings (counted twice, not in the bank) and
// expenses per category with budget and the average of the months before.
// Rendered outside the app (portal) only while printing; the browser's print dialog can also
// save it as a PDF. onDone is called when the dialog closes.
function MonthReport({ items, monthKey, budgets = {}, recurring = [], home = null, onDone }) {
  const { lang, t } = useI18n();

  useEffect(() => {
    document.body.classList.add("printing-report");
    const done = () => {
      document.body.classList.remove("printing-report");
      onDone();
    };
    window.addEventListener("afterprint", done);
    // Let the report render before the dialog opens
    const timer = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", done);
      document.body.classList.remove("printing-report");
    };
  }, [onDone]);

  const money = (value) => formatMoney(value, lang, { currency: true });
  const [year, month] = monthKey.split("-").map(Number);
  const monthName = new Date(year, month - 1, 1).toLocaleDateString(LOCALES[lang], { month: "long", year: "numeric" });
  const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALES[lang], { day: "numeric", month: "short" });
  const category = (key) => t.categories[key] || key;

  const monthItems = items.filter((item) => item.monthKey === monthKey);
  const sum = (list) => list.reduce((total, item) => total + item.amount, 0);
  const expenses = monthItems.filter((item) => item.type === "expense");
  const totalIncome = sum(monthItems.filter((item) => item.type === "income"));
  const transfers = monthItems.filter((item) => item.type === "transfer");
  const totalExpense = sum(expenses);
  const transfersOut = sum(transfers.filter((item) => flowOf(item) === "out"));
  const transfersIn = sum(transfers.filter((item) => flowOf(item) === "in"));

  // Expenses per category, with budget and the average of the 3 months before
  const history = averageByCategory(items, previousMonths(monthKey));
  const perCategory = {};
  expenses.forEach((item) => {
    perCategory[item.category] = (perCategory[item.category] || 0) + item.amount;
  });
  const categoryRows = [...new Set([...Object.keys(perCategory), ...Object.keys(budgets).filter((key) => budgets[key] > 0)])]
    .map((key) => ({ key, amount: perCategory[key] || 0, budget: budgets[key] || 0, average: history.averages[key] || 0 }))
    .sort((a, b) => b.amount - a.amount);
  const totalBudget = categoryRows.reduce((total, row) => total + row.budget, 0);
  // "Left" in total: only the categories that have a budget
  const spentInBudgeted = categoryRows.filter((row) => row.budget > 0).reduce((total, row) => total + row.amount, 0);

  const missing = notInBank(withBankNames(items, recurring), home?.balance || null);
  const unconfirmed = monthItems.filter((item) => missing.has(item.id));
  // Payments counted twice (your entry + the bank's) – the totals above include both
  const doubles = findDuplicatePairs(withBankNames(items, recurring)).filter(
    ({ bank, manual }) => bank.monthKey === monthKey || manual.monthKey === monthKey
  );
  const doubleSum = doubles.reduce((total, { manual }) => total + (manual.monthKey === monthKey ? manual.amount : 0), 0);

  const bankBalance = home?.balance && home.balance.date >= `${monthKey}-01` ? home.balance : null;

  return createPortal(
    <div className="print-report">
      <header className="report-head">
        <div>
          <p className="report-kicker">HomeBudget{home?.name ? ` · ${home.name}` : ""}</p>
          <h1>
            {t.reportTitle} – {monthName}
          </h1>
        </div>
        <p className="report-printed">
          {t.reportPrinted} {new Date().toLocaleDateString(LOCALES[lang], { day: "numeric", month: "long", year: "numeric" })}
        </p>
      </header>

      <section className="report-summary">
        <div>
          <span>{t.income}</span>
          <strong>{money(totalIncome)}</strong>
        </div>
        <div>
          <span>{t.expenses}</span>
          <strong>{money(totalExpense)}</strong>
        </div>
        <div className={totalIncome - totalExpense < 0 ? "minus" : ""}>
          <span>{t.balance}</span>
          <strong>{money(totalIncome - totalExpense)}</strong>
        </div>
        {transfersOut > 0 || transfersIn > 0 ? (
          <div>
            <span>{t.reportTransfers}</span>
            <strong>
              {transfersOut > 0 ? `−${money(transfersOut)}` : ""}
              {transfersOut > 0 && transfersIn > 0 ? " / " : ""}
              {transfersIn > 0 ? `+${money(transfersIn)}` : ""}
            </strong>
          </div>
        ) : null}
        {bankBalance ? (
          <div>
            <span>{t.reportBankBalance.replace("{date}", day(bankBalance.date))}</span>
            <strong>{money(bankBalance.amount)}</strong>
          </div>
        ) : null}
      </section>

      {doubles.length > 0 ? (
        <p className="report-warning report-doubles">
          ! {t.reportDoubles.replace("{amount}", money(doubleSum))}{" "}
          {doubles.map(({ bank, manual }) => `${manual.description} = ${bank.description} (${money(bank.amount)})`).join(", ")}
        </p>
      ) : null}

      {unconfirmed.length > 0 ? (
        <p className="report-warning">
          ! {t.notInBankBanner} {unconfirmed.map((item) => `${item.description} (${money(item.amount)})`).join(", ")}
        </p>
      ) : null}

      <section>
        <h2>{t.reportByCategory}</h2>
        <table>
          <thead>
            <tr>
              <th>{t.category}</th>
              <th className="num">{t.amount}</th>
              <th className="num">{t.reportShare}</th>
              <th className="num">{t.reportBudget}</th>
              <th className="num">{t.reportLeft}</th>
              <th className="num">
                {t.reportAverage}
                {history.months.length > 0 ? ` (${history.months.length})` : ""}
              </th>
            </tr>
          </thead>
          <tbody>
            {categoryRows.map((row) => (
              <tr key={row.key}>
                <td>{category(row.key)}</td>
                <td className="num">{money(row.amount)}</td>
                <td className="num">{totalExpense > 0 ? `${Math.round((row.amount / totalExpense) * 100)} %` : "–"}</td>
                <td className="num">{row.budget > 0 ? money(row.budget) : "–"}</td>
                <td className={`num ${row.budget > 0 && row.amount > row.budget ? "minus" : ""}`}>
                  {row.budget > 0 ? money(row.budget - row.amount) : "–"}
                </td>
                <td className="num">{row.average > 0 ? money(row.average) : "–"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>{t.reportTotal}</td>
              <td className="num">{money(totalExpense)}</td>
              <td className="num">100 %</td>
              <td className="num">{totalBudget > 0 ? money(totalBudget) : "–"}</td>
              <td className={`num ${totalBudget > 0 && spentInBudgeted > totalBudget ? "minus" : ""}`}>
                {totalBudget > 0 ? money(totalBudget - spentInBudgeted) : "–"}
              </td>
              <td className="num">{history.total > 0 ? money(history.total) : "–"}</td>
            </tr>
          </tfoot>
        </table>
      </section>

    </div>,
    document.body
  );
}

export default MonthReport;
