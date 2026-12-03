import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { LOCALES, formatMoney } from "../format";
import { averageByCategory, previousMonths } from "../history";
import { billStatuses } from "../billsMath";
import { findDuplicatePairs, notInBank, withBankNames } from "../bankImport";
import { flowOf, signOf } from "../txType";
import "../report.css";

// Printable report of one month: summary, expenses per category (with budget and the average of
// the 3 months before), bills, biggest expenses and every transaction.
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

  const monthItems = items.filter((item) => item.monthKey === monthKey).sort((a, b) => a.date.localeCompare(b.date));
  const sum = (list) => list.reduce((total, item) => total + item.amount, 0);
  const expenses = monthItems.filter((item) => item.type === "expense");
  const incomes = monthItems.filter((item) => item.type === "income");
  const transfers = monthItems.filter((item) => item.type === "transfer");
  const totalIncome = sum(incomes);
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

  const bills = billStatuses(recurring, items, monthKey, new Date(), home?.balance || null).rows;
  const missing = notInBank(withBankNames(items, recurring), home?.balance || null);
  const unconfirmed = monthItems.filter((item) => missing.has(item.id));
  const biggest = [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 10);
  // Payments counted twice (your entry + the bank's) – the totals above include both
  const doubles = findDuplicatePairs(withBankNames(items, recurring)).filter(
    ({ bank, manual }) => bank.monthKey === monthKey || manual.monthKey === monthKey
  );
  const doubleIds = new Set(doubles.map(({ manual }) => manual.id));
  const doubleSum = doubles.reduce((total, { manual }) => total + (manual.monthKey === monthKey ? manual.amount : 0), 0);

  const billLabel = (row) => {
    const income = row.entry.type === "income";
    if (row.status === "paid") return income ? t.billReceived : t.billPaid;
    if (row.status === "unpaid") return income ? t.billNotReceived : t.billUnpaid;
    if (row.status === "notInBank") return t.billNotInBank;
    if (row.status === "upcoming") return t.billUpcoming;
    if (row.status === "skipped") return t.billSkipped;
    return t.billUnknown;
  };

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

      <div className="report-columns">
        {incomes.length > 0 ? (
          <section>
            <h2>{t.income}</h2>
            <table>
              <tbody>
                {incomes.map((item) => (
                  <tr key={item.id}>
                    <td className="nowrap">{day(item.date)}</td>
                    <td>{item.description}</td>
                    <td className="num">{money(item.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}

        {biggest.length > 0 ? (
          <section>
            <h2>{t.reportBiggest}</h2>
            <table>
              <tbody>
                {biggest.map((item) => (
                  <tr key={item.id} className={doubleIds.has(item.id) ? "double" : ""}>
                    <td className="nowrap">{day(item.date)}</td>
                    <td>
                      {item.description}
                      {doubleIds.has(item.id) ? ` (${t.reportDoubleMark})` : ""}
                    </td>
                    <td className="num">{money(item.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </div>

      {bills.length > 0 ? (
        <section>
          <h2>{t.reportBills}</h2>
          <table>
            <thead>
              <tr>
                <th>{t.description}</th>
                <th>{t.reportDue}</th>
                <th>{t.reportStatus}</th>
                <th className="num">{t.amount}</th>
              </tr>
            </thead>
            <tbody>
              {bills.map((row) => (
                <tr key={row.entry.id} className={`bill-${row.status}`}>
                  <td>{row.entry.description}</td>
                  <td className="nowrap">{day(row.due)}</td>
                  <td>
                    {billLabel(row)}
                    {row.match ? ` · ${day(row.match.date)}` : ""}
                  </td>
                  <td className="num">{money(row.match ? row.match.amount : row.entry.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section className="report-all">
        <h2>
          {t.reportAll} ({monthItems.length})
        </h2>
        <table>
          <thead>
            <tr>
              <th>{t.date}</th>
              <th>{t.description}</th>
              <th>{t.category}</th>
              <th className="num">{t.amount}</th>
            </tr>
          </thead>
          <tbody>
            {monthItems.map((item) => (
              <tr key={item.id}>
                <td className="nowrap">{item.date}</td>
                <td>
                  {item.description}
                  {missing.has(item.id) ? " !" : ""}
                  {doubleIds.has(item.id) ? ` (${t.reportDoubleMark})` : ""}
                </td>
                <td>{category(item.category)}</td>
                <td className="num">
                  {signOf(item)}
                  {money(item.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>,
    document.body
  );
}

export default MonthReport;
