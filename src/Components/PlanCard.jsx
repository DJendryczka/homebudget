import { useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { useI18n } from "../i18n";
import { useRecurring } from "../useRecurring";
import { useHomeDoc } from "../useHomeDoc";
import { LOCALES, formatMoney, monthRange } from "../format";
import { forecastMonth, isoDate, safeToSpend } from "../plan";
import { useSinking } from "../useSinking";
import { sinkingSummary } from "../sinkingMath";
import "../plan.css";

function fill(text, values) {
  return Object.entries(values).reduce((out, [key, value]) => out.replace(`{${key}}`, value), text);
}

// The balance can be 0 or negative: "-1 234,50", "−200", "0", "9123.77"
function parseBalance(text) {
  const clean = String(text).replace(/\s/g, "").replace("\u2212", "-").replace(",", ".");
  if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Number(clean);
}

// Overview: "Left to spend until payday" + "Forecast for the month".
function PlanCard({ homeId, items, budgets = {} }) {
  const { lang, t } = useI18n();
  const { recurring } = useRecurring(homeId);
  const home = useHomeDoc(homeId);
  const { entries: sinkingEntries } = useSinking(homeId);
  const [editing, setEditing] = useState(false);
  const [balanceText, setBalanceText] = useState("");
  const [invalid, setInvalid] = useState(false);

  const today = new Date();
  const kr = (value) => formatMoney(value, lang, { decimals: 0, currency: true });
  const shortDate = (iso) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALES[lang], { day: "numeric", month: "short" });

  const plan = safeToSpend({ balance: home?.balance, recurring, items, today });
  const forecast = forecastMonth(items, today, budgets, recurring);
  const monthName = today.toLocaleString(LOCALES[lang], { month: "long" });
  const sinking = sinkingSummary(sinkingEntries, today);
  const dueLabel = (key) => {
    const [year, month] = key.split("-").map(Number);
    return new Date(year, month - 1, 1).toLocaleString(LOCALES[lang], { month: "short", year: "numeric" });
  };

  const saveBalance = (event) => {
    event.preventDefault();
    const amount = parseBalance(balanceText);
    if (amount === null) {
      setInvalid(true);
      return;
    }
    // Not awaited – works offline too
    setDoc(
      doc(db, "homes", homeId),
      { balance: { amount, date: isoDate(today), source: "manual" } },
      { merge: true }
    ).catch((err) => console.error("Could not save balance:", err));
    setEditing(false);
    setBalanceText("");
  };

  const balanceForm = (
    <form className="plan-balance-form" onSubmit={saveBalance}>
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={t.balanceLabel}
        aria-label={t.balanceLabel}
        aria-invalid={invalid}
        value={balanceText}
        onChange={(event) => {
          setBalanceText(event.target.value);
          setInvalid(false);
        }}
      />
      <button type="submit" className="primary">
        {t.save}
      </button>
      {plan.balance ? (
        <button type="button" className="quiet" onClick={() => setEditing(false)}>
          {t.cancel}
        </button>
      ) : null}
    </form>
  );

  const paydayNote =
    plan.payDaySource === "recurring"
      ? t.paydayRecurring
      : plan.payDaySource === "history"
        ? t.paydayHistory
        : t.paydayDefault;

  return (
    <div className="dash-card plan-card">
      <h3>{t.planTitle}</h3>

      <div className="plan-grid">
        {/* ---------- Until payday ---------- */}
        <section className="plan-part">
          <div className="plan-head">
            <span>{t.untilPayday}</span>
            <small>{fill(t.paydayOn, { date: shortDate(plan.payday) })}</small>
          </div>

          {!plan.balance || editing ? (
            <>
              {!plan.balance ? <p className="plan-hint">{t.enterBalance}</p> : null}
              {balanceForm}
            </>
          ) : (
            <>
              <strong className={`plan-big ${plan.amount < 0 ? "money-out" : "money-in"}`}>
                {plan.amount < 0 ? `${t.shortfall} ${kr(-plan.amount)}` : kr(plan.amount)}
              </strong>
              {plan.amount > 0 ? (
                <p className="plan-sub">{fill(t.perDay, { amount: kr(plan.perDay), days: plan.days })}</p>
              ) : null}

              <ul className="plan-lines">
                <li>
                  <span>
                    {t.balanceLabel}{" "}
                    <small>
                      (
                      {fill(plan.balance.source === "import" ? t.balanceFromImport : t.balanceManual, {
                        date: shortDate(plan.balance.date),
                      })}
                      {plan.balance.adjustments > 0 ? `, ${fill(t.balanceAfter, { n: plan.balance.adjustments })}` : ""})
                    </small>
                  </span>
                  <strong>{kr(plan.balance.amount)}</strong>
                </li>
                <li>
                  <span>{t.billsBefore}</span>
                  <strong className="money-out">−{kr(plan.billsTotal)}</strong>
                </li>
                {plan.bills.slice(0, 6).map((bill) => (
                  <li key={`${bill.id}-${bill.date}`} className="plan-bill">
                    <span>
                      {shortDate(bill.date)} · {bill.description}
                    </span>
                    <span>{kr(bill.amount)}</span>
                  </li>
                ))}
              </ul>

              {plan.bills.length === 0 ? (
                <p className="plan-hint">{recurring.length === 0 ? t.addRecurringHint : t.noBills}</p>
              ) : null}

              <button type="button" className="quiet plan-update" onClick={() => setEditing(true)}>
                {t.updateBalance}
              </button>
            </>
          )}
          <p className="plan-foot">{fill(paydayNote, { day: plan.payDay })}</p>
        </section>

        {/* ---------- Month forecast ---------- */}
        <section className="plan-part">
          <div className="plan-head">
            <span>{fill(t.forecastTitle, { month: monthName })}</span>
          </div>

          {forecast.months.length === 0 ? (
            <p className="plan-hint">{t.noHistory}</p>
          ) : (
            <>
              <span className="plan-label">{t.leftAtEnd}</span>
              <strong className={`plan-big ${forecast.left < 0 ? "money-out" : "money-in"}`}>≈ {kr(forecast.left)}</strong>
              {sinking.totalMonthly > 0 ? (
                <p className={`plan-sub ${forecast.left - sinking.totalMonthly < 0 ? "money-out" : ""}`}>
                  ≈ {kr(forecast.left - sinking.totalMonthly)}{" "}
                  {t.afterSetAside.replace("{amount}", kr(sinking.totalMonthly))}
                </p>
              ) : null}

              <ul className="plan-lines">
                <li>
                  <span>
                    {t.income}{" "}
                    <small>
                      ({t.soFarLabel} {kr(forecast.income.soFar)} + {t.expectedLabel} {kr(forecast.income.rest)})
                    </small>
                  </span>
                  <strong className="money-in">{kr(forecast.income.projected)}</strong>
                </li>
                <li>
                  <span>
                    {t.expenses}{" "}
                    <small>
                      ({t.soFarLabel} {kr(forecast.expense.soFar)} + {t.expectedLabel} {kr(forecast.expense.rest)})
                    </small>
                  </span>
                  <strong className="money-out">{kr(forecast.expense.projected)}</strong>
                </li>
              </ul>

              {forecast.comingUp.length > 0 ? (
                <>
                  <p className="plan-label">{t.comingUpTitle}</p>
                  <ul className="plan-chips">
                    {forecast.comingUp.slice(0, 5).map((row) => (
                      <li key={row.key}>
                        {t.categories[row.key] || row.key} <strong>{kr(row.expected)}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}

              {forecast.overBudget.length > 0 ? (
                <ul className="plan-warnings">
                  {forecast.overBudget.slice(0, 4).map((row) => (
                    <li key={row.key}>
                      ⚠{" "}
                      {fill(t.overBudgetLine, {
                        category: t.categories[row.key] || row.key,
                        projected: kr(row.projected),
                        budget: kr(row.budget),
                      })}
                    </li>
                  ))}
                </ul>
              ) : null}

              {sinking.items.length > 0 ? (
                <>
                  <p className="plan-label">
                    {t.sinkingTitle} · {t.sinkingTotal.toLowerCase()} {kr(sinking.totalMonthly)}
                  </p>
                  {sinking.upcoming.length > 0 ? (
                    <ul className="plan-lines plan-sinking">
                      {sinking.upcoming.map((entry) => (
                        <li key={entry.id}>
                          <span>
                            {t.sinkingUpcoming}: {entry.name} <small>({dueLabel(entry.dueKey)})</small>
                          </span>
                          <strong>{t.sinkingPerMonth.replace("{amount}", kr(entry.monthly))}</strong>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : null}

              <p className="plan-foot">{fill(t.forecastBasis, { months: monthRange(forecast.months, lang) })}</p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export default PlanCard;
