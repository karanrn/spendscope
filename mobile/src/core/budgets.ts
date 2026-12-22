/** Budget resolution, as the dashboard's budgetsFor/budgetStatus (spendscope/templates/dashboard.html). */

export interface Budget {
  label: string;
  month: string; // yyyy-mm, or '' for every month
  amount: number;
}

export interface BudgetLine {
  label: string;
  amount: number;
  only: boolean; // set for this month only
  spent: number;
  diff: number;
  ratio: number;
}

/** The budget in force per Label (lower-cased) for month `m`: its own month's entry beats ''. */
export function budgetsFor(budgets: Budget[], m: string): Map<string, { label: string; amount: number; only: boolean }> {
  const eff = new Map<string, { label: string; amount: number; only: boolean }>();
  for (const { label, month, amount } of budgets) {
    const k = label.toLowerCase();
    if (month === m || (month === '' && !eff.has(k))) eff.set(k, { label, amount, only: month === m });
  }
  return eff;
}

/** Spending against budget for month `m`, worst first, plus Labels with spending but no budget. */
export function budgetStatus(budgets: Budget[], spentByLabel: Map<string, number>, m: string) {
  const spent = new Map<string, [string, number]>();
  for (const [label, amount] of spentByLabel) {
    const k = label.toLowerCase();
    const cur = spent.get(k) ?? [label, 0];
    cur[1] += amount;
    spent.set(k, cur);
  }
  const eff = budgetsFor(budgets, m);
  const rows: BudgetLine[] = [...eff].map(([k, b]) => {
    const s = spent.get(k)?.[1] ?? 0;
    return { ...b, spent: s, diff: s - b.amount, ratio: s / b.amount };
  }).sort((a, b) => b.ratio - a.ratio);
  const unset = [...spent.entries()].filter(([k]) => !eff.has(k)).map(([, v]) => v).sort((a, b) => b[1] - a[1]);
  return { rows, unset };
}
