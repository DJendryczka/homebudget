import { useI18n } from "../i18n";
import { LOCALES, formatMoney, monthRange } from "../format";
import { usePlanData } from "../usePlanData";
import { billStatuses } from "../billsMath";
import "../plan.css";

// Översikt: two key planning numbers and a way into the Planera tab.
function PlanSummary({ homeId, items, budgets, onOpenPlan, onOpenMonth }) {
  const { lang, t } = useI18n();
  const { today, plan, forecast, sinking, recurring } = usePlanData(homeId, items, budgets);

  // Bills not paid – this month and last month (bills at the end of the month)
  const monthKeyOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const lastMonth = monthKeyOf(new Date(today.getFullYear(), today.getMonth() - 1, 1));
  const unpaid = [lastMonth, monthKeyOf(today)].flatMap((key) =>
    billStatuses(recurring, items, key, today).rows.filter((row) => row.status === "unpaid" || row.status === "notInBank")
  );
  const kr = (value) => formatMoney(value, lang, { decimals: 0, currency: true });
  const monthName = today.toLocaleString(LOCALES[lang], { month: "long" });
  const left = forecast.left - sinking.totalMonthly;

  return (
    <div className="dash-card plan-summary">
      {unpaid.length > 0 ? (
        <button type="button" className="unpaid-alert" onClick={onOpenMonth}>
          ⚠{" "}
          {t.unpaidAlert
            .replace("{n}", unpaid.length)
            .replace("{names}", unpaid.map((row) => row.entry.description).join(", "))}{" "}
          →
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
