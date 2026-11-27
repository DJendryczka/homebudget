import { useRecurring } from "./useRecurring";
import { useHomeDoc } from "./useHomeDoc";
import { useSinking } from "./useSinking";
import { forecastMonth, safeToSpend } from "./plan";
import { sinkingSummary } from "./sinkingMath";

// All the planning numbers in one place – for the full card in Planera and the summary in Översikt.
export function usePlanData(homeId, items, budgets = {}) {
  const { recurring } = useRecurring(homeId);
  const home = useHomeDoc(homeId);
  const { entries: sinkingEntries } = useSinking(homeId);
  const today = new Date();

  return {
    today,
    recurring,
    home,
    plan: safeToSpend({ balance: home?.balance, recurring, items, today }),
    forecast: forecastMonth(items, today, budgets, recurring),
    sinking: sinkingSummary(sinkingEntries, today),
  };
}
