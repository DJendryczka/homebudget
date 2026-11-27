import { useI18n } from "../i18n";
import { LOCALES, formatMoney } from "../format";
import { usePlanData } from "../usePlanData";
import "../plan.css";

// Översikt: two key planning numbers and a way into the Planera tab.
function PlanSummary({ homeId, items, budgets, onOpenPlan }) {
  const { lang, t } = useI18n();
  const { today, plan, forecast, sinking } = usePlanData(homeId, items, budgets);
  const kr = (value) => formatMoney(value, lang, { decimals: 0, currency: true });
  const monthName = today.toLocaleString(LOCALES[lang], { month: "long" });
  const left = forecast.left - sinking.totalMonthly;

  return (
    <div className="dash-card plan-summary">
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
            <small>{sinking.totalMonthly > 0 ? t.afterSetAside.replace("{amount}", kr(sinking.totalMonthly)) : t.leftAtEnd}</small>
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
