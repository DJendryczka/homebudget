import { useI18n } from "../i18n";
import { LOCALES, formatMoney, monthRange } from "../format";
import { usePlanData } from "../usePlanData";
import { billStatuses } from "../billsMath";
import { bankReach, notCheckedYet, notInBank, withBankNames } from "../bankImport";
import "../plan.css";

// Översikt: two key planning numbers and a way into the Planera tab.
function PlanSummary({ homeId, items, budgets, onOpenPlan, onOpenMonth, onCheckBank }) {
  const { lang, t } = useI18n();
  const { today, plan, forecast, sinking, recurring, home } = usePlanData(homeId, items, budgets);
  const balance = home?.balance || null;

  // Not paid – this month and last month (bills at the end of the month): recurring bills the bank
  // doesn't show, and every payment you added yourself that the bank statement doesn't show
  const monthKeyOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const lastMonth = monthKeyOf(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const months = [lastMonth, monthKeyOf(today)];
  const billRows = months.flatMap((key) =>
    billStatuses(recurring, items, key, today, balance).rows.filter((row) => row.status === "unpaid" || row.status === "notInBank")
  );
  const counted = new Set(billRows.filter((row) => row.manual).map((row) => row.manual.id));
  const missing = notInBank(withBankNames(items, recurring), balance);
  // Payments you added after the last statement – only a newer bank file can check them
  const unchecked = notCheckedYet(items, balance, today);
  const reach = bankReach(items, balance);
  const shortDate = (iso) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALES[lang], { day: "numeric", month: "short" });
  const unpaid = [
    ...billRows.map((row) => ({ name: row.entry.description, monthKey: row.due.slice(0, 7) })),
    ...items
      .filter(
        (item) =>
          missing.has(item.id) && !counted.has(item.id) && item.type !== "income" && months.includes(item.monthKey)
      )
      .map((item) => ({ name: item.description, monthKey: item.monthKey })),
  ];
  const kr = (value) => formatMoney(value, lang, { decimals: 0, currency: true });
  const monthName = today.toLocaleString(LOCALES[lang], { month: "long" });
  const left = forecast.left - sinking.totalMonthly;

  return (
    <div className="dash-card plan-summary">
      {unpaid.length > 0 ? (
        <button type="button" className="unpaid-alert" onClick={() => onOpenMonth(unpaid[0].monthKey)}>
          ⚠{" "}
          {t.unpaidAlert
            .replace("{n}", unpaid.length)
            .replace("{names}", unpaid.map((row) => row.name).join(", "))}{" "}
          →
        </button>
      ) : null}
      {unchecked.length > 0 && onCheckBank ? (
        <button type="button" className="unchecked-alert" onClick={onCheckBank}>
          <span>
            {t.uncheckedAlert
              .replace("{date}", shortDate(reach))
              .replace("{names}", unchecked.map((item) => item.description).join(", "))}
          </span>
          <strong>{t.checkBank} →</strong>
        </button>
      ) : null}
      <button type="button" className="plan-summary-part" onClick={onOpenPlan}>
        <span className="plan-label">{t.untilPayday}</span>
        {plan.balance ? (
          <>
            <strong className={`plan-big ${plan.amount < 0 ? "money-out" : "money-in"}`}>
              {plan.amount < 0 ? `${t.shortfall} ${kr(-plan.amount)}` : kr(plan.amount)}
            </strong>
            {plan.amount > 0 ? (
              <small>{t.perDay.replace("{amount}", kr(plan.perDay)).replace("{days}", plan.days)}</small>
            ) : null}
          </>
        ) : (
          <small>{t.enterBalanceShort}</small>
        )}
      </button>

      <button type="button" className="plan-summary-part" onClick={onOpenPlan}>
        <span className="plan-label">{t.forecastTitle.replace("{month}", monthName)}</span>
        {forecast.months.length > 0 ? (
          <>
            <strong className={`plan-big ${left < 0 ? "money-out" : "money-in"}`}>≈ {kr(left)}</strong>
            <small>
              {t.leftAtEnd}
              {sinking.totalMonthly > 0 ? `, ${t.afterSetAside.replace("{amount}", kr(sinking.totalMonthly))}` : ""}
            </small>
            {forecast.months.length < 2 ? (
              <small className="plan-thin">{t.forecastThin.replace("{months}", monthRange(forecast.months, lang))}</small>
            ) : null}
          </>
        ) : (
          <small>{t.noHistory}</small>
        )}
      </button>

      <button type="button" className="quiet plan-summary-more" onClick={onOpenPlan}>
        {t.moreInPlan} →
      </button>
    </div>
  );
}

export default PlanSummary;
