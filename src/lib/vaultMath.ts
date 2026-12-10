import type { VaultEntryType } from './protocolRules';

export interface BudgetEntryLike {
  amount: number;
  type: VaultEntryType;
  spendKind?: 'need' | 'want';
}

export interface Budget503020Summary {
  totalIncome: number;
  needsSpend: number;
  wantsSpend: number;
  untaggedExpense: number;
  savingsAndInvested: number;
  needsPct: number;
  wantsPct: number;
  savingsPct: number;
  status: 'balanced' | 'overspent' | 'empty';
}

/**
 * Computes real 50/30/20 (Needs / Wants / Savings+Assets) ratios from ledger entries.
 */
export function computeBudget503020(entries: BudgetEntryLike[]): Budget503020Summary {
  let totalIncome = 0;
  let needsSpend = 0;
  let wantsSpend = 0;
  let untaggedExpense = 0;
  let savingsAndInvested = 0;

  for (const e of entries) {
    const amt = Math.max(0, Number(e.amount) || 0);
    if (e.type === 'income') {
      totalIncome += amt;
    } else if (e.type === 'investment' || e.type === 'asset' || e.type === 'transfer') {
      savingsAndInvested += amt;
    } else if (e.type === 'expense') {
      if (e.spendKind === 'want') wantsSpend += amt;
      else if (e.spendKind === 'need') needsSpend += amt;
      else {
        needsSpend += amt;
        untaggedExpense += amt;
      }
    }
  }

  const totalExpense = needsSpend + wantsSpend;
  if (totalIncome <= 0) {
    return {
      totalIncome: 0,
      needsSpend,
      wantsSpend,
      untaggedExpense,
      savingsAndInvested,
      needsPct: 0,
      wantsPct: 0,
      savingsPct: 0,
      status: totalExpense === 0 && savingsAndInvested === 0 ? 'empty' : 'balanced',
    };
  }

  const impliedSavings = Math.max(0, totalIncome - totalExpense);
  const effectiveSavings = Math.max(impliedSavings, savingsAndInvested);
  const needsPct = Math.round((needsSpend / totalIncome) * 100);
  const wantsPct = Math.round((wantsSpend / totalIncome) * 100);
  const savingsPct = Math.round((effectiveSavings / totalIncome) * 100);

  return {
    totalIncome,
    needsSpend,
    wantsSpend,
    untaggedExpense,
    savingsAndInvested,
    needsPct,
    wantsPct,
    savingsPct,
    status: needsPct + wantsPct > 85 ? 'overspent' : 'balanced',
  };
}
