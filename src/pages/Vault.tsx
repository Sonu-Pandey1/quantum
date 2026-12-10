import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Briefcase, TrendingUp, DollarSign, Wallet, 
  BarChart3, PieChart, ShieldCheck, ArrowUpRight, 
  Zap, Lock, Plus, Trash2, X, ArrowDownRight
} from 'lucide-react';
import { useProgression, type Pillar } from '../hooks/useProgression';
import { audio } from '../lib/audio';
import toast from 'react-hot-toast';
import { getLocalDateString } from '../lib/utils';
import { supabase } from '../lib/supabaseClient';
import { syncHabitFromExternal, incrementMatchingTargetMilestone } from '../lib/autoSync';
import { computeBudget503020 } from '../lib/vaultMath';
import { computeVaultFinancials, type VaultEntryType } from '../lib/protocolRules';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';

export interface LedgerEntry {
  id: string;
  remoteId?: string;
  title: string;
  amount: number;
  type: VaultEntryType;
  spendKind?: 'need' | 'want';
  pillar: Pillar;
  date: string;
}

const LEGACY_VAULT_SEED_IDS = new Set(['v-1', 'v-2', 'v-3']);

export function Vault() {
  const { state, addXp, updateProfile } = useProgression();
  const { xp, level, displayName } = state;
  const uid = state.userId || displayName || 'operator';
  const [currency, setCurrency] = useState<'₹' | '$' | '€'>(() => {
    const saved = state.settings?.currencySymbol || localStorage.getItem(`quantum_currency_${uid}`);
    return saved === '$' || saved === '€' || saved === '₹' ? saved : '₹';
  });

  useEffect(() => {
    const s = state.settings?.currencySymbol;
    if (s === '$' || s === '€' || s === '₹') setCurrency(s);
  }, [state.settings?.currencySymbol]);

  const handleCurrencyChange = (nextCur: '₹' | '$' | '€') => {
    audio.playClick();
    setCurrency(nextCur);
    localStorage.setItem(`quantum_currency_${uid}`, nextCur);
    if (state.displayName) {
      void updateProfile({ settings: { currencySymbol: nextCur } });
    }
  };

  // ── Financial Ledger State (Zero Fake Entries — Synced with Supabase) ──
  const storageKey = `quantum_vault_ledger_${uid}`;
  const hydratedVaultKeyRef = useRef<string | null>(null);

  const stripSeeds = (arr: any[]): LedgerEntry[] =>
    (Array.isArray(arr) ? arr : []).filter((item: any) => item && item.id && !LEGACY_VAULT_SEED_IDS.has(String(item.id)));

  const mergeVaultEntries = (localList: any[], remoteList: any[]): LedgerEntry[] => {
    const byId = new Map<string, LedgerEntry>();
    for (const raw of [...(Array.isArray(remoteList) ? remoteList : []), ...localList]) {
      const cleaned = stripSeeds([raw]);
      if (cleaned.length > 0 && !byId.has(cleaned[0].id)) {
        byId.set(cleaned[0].id, cleaned[0]);
      }
    }
    return Array.from(byId.values()).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  };

  const readLocalVault = (targetUid: string): LedgerEntry[] => {
    const saved = localStorage.getItem(`quantum_vault_ledger_${targetUid}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return stripSeeds(parsed);
      } catch {}
    }
    const legacy = localStorage.getItem(`quantum_investments_${targetUid}`);
    if (legacy) {
      try {
        const parsed = JSON.parse(legacy);
        if (Array.isArray(parsed)) return stripSeeds(parsed);
      } catch {}
    }
    return [];
  };

  const [entries, setEntries] = useState<LedgerEntry[]>(() =>
    mergeVaultEntries(readLocalVault(uid), Array.isArray(state.settings?.vaultLedger) ? state.settings.vaultLedger : [])
  );

  // Safe async re-hydration when displayName or profile settings load
  useEffect(() => {
    const targetKey = `quantum_vault_ledger_${uid}`;
    if (hydratedVaultKeyRef.current !== targetKey || Array.isArray(state.settings?.vaultLedger)) {
      const merged = mergeVaultEntries(readLocalVault(uid), Array.isArray(state.settings?.vaultLedger) ? state.settings.vaultLedger : []);
      const nextSerialized = JSON.stringify(merged);
      hydratedVaultKeyRef.current = targetKey;
      localStorage.setItem(targetKey, nextSerialized);
      localStorage.setItem(`quantum_investments_${uid}`, nextSerialized);
      setEntries(prev => (JSON.stringify(prev) === nextSerialized ? prev : merged));
    }
  }, [uid, state.settings?.vaultLedger]);

  // Also hydrate investment entries from Supabase `investments` table on mount
  useEffect(() => {
    let active = true;
    const loadRemoteInvestments = async () => {
      if (!supabase) return;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) return;
        const { data, error } = await supabase
          .from('investments')
          .select('id, description, amount, created_at')
          .eq('user_id', session.user.id)
          .order('created_at', { ascending: false })
          .limit(200);
        if (!error && Array.isArray(data) && active && data.length > 0) {
          const mappedRemote: LedgerEntry[] = data.map((row: any) => {
            const rawDesc = String(row.description || '');
            let inferredType: VaultEntryType = 'investment';
            let cleanTitle = rawDesc;
            if (rawDesc.startsWith('[TRANSFER] ')) {
              inferredType = 'transfer';
              cleanTitle = rawDesc.slice('[TRANSFER] '.length);
            } else if (rawDesc.startsWith('[ASSET] ')) {
              inferredType = 'asset';
              cleanTitle = rawDesc.slice('[ASSET] '.length);
            }
            return {
              id: `db-${row.id}`,
              remoteId: String(row.id),
              title: cleanTitle,
              amount: Number(row.amount) || 0,
              type: inferredType,
              pillar: 'Finance',
              date: row.created_at ? getLocalDateString(new Date(row.created_at)) : getLocalDateString(),
            };
          });
          setEntries(prev => {
            const trackedRemoteIds = new Set(
              prev.flatMap(p => [p.remoteId, p.id.startsWith('db-') ? p.id.slice(3) : null].filter(Boolean))
            );
            const legacySignaturesWithoutRemoteId = new Set(
              prev
                .filter(p => !p.remoteId && !p.id.startsWith('db-'))
                .map(p => `${p.title.toLowerCase()}|${p.amount}|${p.date}`)
            );
            const freshFromDb = mappedRemote.filter(r => {
              if (trackedRemoteIds.has(r.remoteId || '')) return false;
              const sig = `${r.title.toLowerCase()}|${r.amount}|${r.date}`;
              if (legacySignaturesWithoutRemoteId.has(sig)) return false;
              return true;
            });
            if (freshFromDb.length === 0) return prev;
            return [...prev, ...freshFromDb].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
          });
        }
      } catch (err) {
        console.warn('[Vault] investments fetch warning:', err);
      }
    };
    void loadRemoteInvestments();
    return () => { active = false; };
  }, []);

  const persistVaultToProfile = (nextEntries: LedgerEntry[]) => {
    localStorage.setItem(storageKey, JSON.stringify(nextEntries));
    localStorage.setItem(`quantum_investments_${uid}`, JSON.stringify(nextEntries));
    if (state.displayName) {
      void updateProfile({
        settings: {
          vaultLedger: nextEntries,
        }
      }).catch(err => console.warn('[Vault] profile sync warning:', err));
    }
  };

  // Persist locally & notify LedgerCard once hydrated
  useEffect(() => {
    if (hydratedVaultKeyRef.current !== storageKey) return;
    localStorage.setItem(storageKey, JSON.stringify(entries));
    localStorage.setItem(`quantum_investments_${uid}`, JSON.stringify(entries));
    window.dispatchEvent(new CustomEvent('quantum_investments_updated', { detail: entries }));
  }, [entries, storageKey, uid]);

  useEffect(() => {
    const syncExternal = () => {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setEntries(parsed);
        }
      } catch {}
    };
    window.addEventListener('storage', syncExternal);
    return () => window.removeEventListener('storage', syncExternal);
  }, [storageKey]);

  // Compute live financial totals & real Monthly Cashflow Breakdown
  const financials = useMemo(() => {
    const core = computeVaultFinancials(entries);
    const byMonth: Record<string, { month: string; income: number; expense: number; invested: number }> = {};

    entries.forEach(e => {
      const amt = Number(e.amount) || 0;
      const monthKey = String(e.date || '').slice(0, 7) || getLocalDateString().slice(0, 7);
      if (!byMonth[monthKey]) {
        byMonth[monthKey] = { month: monthKey, income: 0, expense: 0, invested: 0 };
      }
      if (e.type === 'investment' || e.type === 'transfer') {
        byMonth[monthKey].invested += amt;
      } else if (e.type === 'income') {
        byMonth[monthKey].income += amt;
      } else if (e.type === 'expense') {
        byMonth[monthKey].expense += amt;
      } else if (e.type === 'asset') {
        byMonth[monthKey].invested += amt;
      }
    });

    const savingsRate = core.totalIncome > 0
      ? Math.max(0, Math.round(((core.totalIncome - core.totalExpenses) / core.totalIncome) * 100))
      : 0;
    const monthsTracked = Math.max(1, Object.keys(byMonth).length);
    const avgMonthlyExpense = core.totalExpenses > 0 ? Math.round(core.totalExpenses / monthsTracked) : 0;
    const runwayMonths = avgMonthlyExpense > 0
      ? Number(((Math.max(0, core.cashReserve) + core.totalAssets) / avgMonthlyExpense).toFixed(1))
      : 0;
    const expenseRatioPct = core.totalIncome > 0 ? Math.round((core.totalExpenses / core.totalIncome) * 100) : 0;
    const investRatioPct = core.totalIncome > 0 ? Math.round((core.totalInvestments / core.totalIncome) * 100) : 0;
    const monthlyBreakdown = Object.values(byMonth)
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6)
      .map(m => {
        const dt = new Date(`${m.month}-15T12:00:00`);
        return {
          ...m,
          label: isNaN(dt.getTime()) ? m.month : dt.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }),
        };
      });

    return {
      totalInvestments: core.totalInvestments,
      totalIncome: core.totalIncome,
      totalExpenses: core.totalExpenses,
      totalAssets: core.totalAssets,
      netWorth: core.netWorth,
      cashReserve: Math.max(0, core.cashReserve),
      savingsRate,
      avgMonthlyExpense,
      runwayMonths,
      expenseRatioPct,
      investRatioPct,
      monthlyBreakdown,
    };
  }, [entries]);

  // ── Modal State: Add Transaction ────────────────────────────────────
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [mTitle, setMTitle] = useState('');
  const [mAmount, setMAmount] = useState('');
  const [mType, setMType] = useState<VaultEntryType>('investment');
  const [mSpendKind, setMSpendKind] = useState<'need' | 'want'>('need');
  const [mPillar, setMPillar] = useState<Pillar>('Finance');

  const budget503020 = useMemo(() => computeBudget503020(entries), [entries]);

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(mAmount);
    if (!mTitle.trim() || isNaN(val) || val <= 0) {
      toast.error('Please enter a valid title and positive amount');
      return;
    }

    audio.playSuccess();
    const dateStr = getLocalDateString();

    const newEntry: LedgerEntry = {
      id: `v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: mTitle.trim(),
      amount: val,
      type: mType,
      ...(mType === 'expense' ? { spendKind: mSpendKind } : {}),
      pillar: mPillar,
      date: dateStr,
    };

    // Persist investments/transfers/assets to Supabase `investments` table and capture exact primary-key remoteId
    if ((mType === 'investment' || mType === 'asset' || mType === 'transfer') && supabase) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          const encodedDesc =
            mType === 'transfer'
              ? `[TRANSFER] ${newEntry.title}`
              : mType === 'asset'
                ? `[ASSET] ${newEntry.title}`
                : newEntry.title;
          const { data: insertedRow } = await supabase
            .from('investments')
            .insert({
              user_id: session.user.id,
              description: encodedDesc,
              amount: newEntry.amount,
              created_at: new Date().toISOString(),
            })
            .select('id')
            .single();
          if (insertedRow?.id) {
            newEntry.remoteId = String(insertedRow.id);
          }
        }
      } catch (err) {
        console.warn('[Vault] investments insert warning:', err);
      }
    }

    setEntries(prev => {
      const next = [newEntry, ...prev];
      persistVaultToProfile(next);
      return next;
    });

    // Auto-sync Finance habits & milestones
    const res = syncHabitFromExternal(uid, /ledger|cashflow|wealth|finance|audit|invest/i, dateStr, 'Finance', 'vault_entry');
    if (mType === 'investment' || mType === 'asset' || mType === 'transfer') {
      await incrementMatchingTargetMilestone('Finance', /portfolio|asset|monetizable|project/i, 1, state.settings, updateProfile, undefined, uid);
    }

    // Award Finance XP on wealth allocations/investments
    if (mType === 'investment' || mType === 'asset' || mType === 'transfer') {
      const xpGained = Math.min(100, Math.max(20, Math.round(val / 100)));
      await addXp(mPillar, `Vault: Logged ${mTitle.trim()}`, xpGained);
      toast.success(
        mType === 'transfer'
          ? `🔄 Cash → Investment Transfer Logged! +${xpGained} ${mPillar} XP${res.syncedHabitNames.length > 0 ? ` · Checked ${res.syncedHabitNames[0]}` : ''}`
          : `🎉 Asset Logged! +${xpGained} ${mPillar} XP${res.syncedHabitNames.length > 0 ? ` · Checked ${res.syncedHabitNames[0]}` : ''}`
      );
    } else {
      toast.success(`Transaction Recorded in Ledger${res.syncedHabitNames.length > 0 ? ` · Checked ${res.syncedHabitNames[0]}` : ''}`);
    }

    setMTitle('');
    setMAmount('');
    setIsModalOpen(false);
  };

  const handleDeleteEntry = (id: string) => {
    audio.playClick();
    setEntries(prev => {
      const targetEntry = prev.find(e => e.id === id);
      const next = prev.filter(e => e.id !== id);
      persistVaultToProfile(next);

      if (supabase && targetEntry) {
        void (async () => {
          try {
            const { data: { session } } = await supabase.auth.getSession();
            if (session?.user) {
              const targetRemoteId = targetEntry.remoteId || (id.startsWith('db-') ? id.slice(3) : null);
              if (targetRemoteId) {
                await supabase.from('investments').delete().eq('id', targetRemoteId).eq('user_id', session.user.id);
              }
            }
          } catch {}
        })();
      }
      return next;
    });
    toast.success('Entry removed');
  };

  const blueprints = [
    { id: 'tax', title: 'Tax Optimization Protocol', level: 5, icon: <ShieldCheck size={18} /> },
    { id: 'emergency', title: 'Emergency Reserve Setup', level: 2, icon: <ShieldCheck size={18} /> },
    { id: 'growth', title: 'Aggressive Growth Portfolio', level: 10, icon: <TrendingUp size={18} /> },
  ];

  const multiplier = (1 + (level.Finance * 0.1)).toFixed(1);

  return (
    <div className="flex-1 h-full flex flex-col p-3.5 sm:p-6 md:p-8 overflow-y-auto scrollbar-none bg-background/50 space-y-6 pb-32 md:pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <div className="p-3 rounded-2xl bg-yellow-500/10 border border-yellow-500/20 shadow-[0_0_20px_rgba(234,179,8,0.1)]">
            <Briefcase size={28} className="text-yellow-500" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-black text-textMain tracking-tighter">THE VAULT</h1>
            <p className="text-xs md:text-sm text-textMuted font-medium">Financial Command, Ledger & Wealth Architecture</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="flex items-center gap-1 bg-black/40 border border-white/10 p-1 rounded-xl">
            {(['₹', '$', '€'] as const).map(c => (
              <button
                key={c}
                type="button"
                onClick={() => handleCurrencyChange(c)}
                className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all ${
                  currency === c ? 'bg-yellow-500 text-black' : 'text-textMuted hover:text-white'
                }`}
                title={`Switch currency to ${c}`}
              >
                {c}
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              audio.playClick();
              setIsModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-yellow-500 text-black font-black text-xs uppercase tracking-wider hover:scale-105 transition-all shadow-[0_0_15px_rgba(234,179,8,0.3)]"
          >
            <Plus size={16} />
            <span>Log Transaction</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Stats Card */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel p-6 md:p-8 border border-yellow-500/20 rounded-3xl relative overflow-hidden group"
        >
          <div className="absolute top-0 right-0 p-6 opacity-5 group-hover:opacity-10 transition-opacity">
            <DollarSign size={120} className="text-yellow-500" />
          </div>
          <div className="relative z-10">
            <div className="flex items-center space-x-2 mb-4">
              <div className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
              <h2 className="text-xs font-black text-yellow-500 uppercase tracking-[0.2em]">Net Worth & Assets</h2>
            </div>
            <div className="flex items-baseline space-x-2">
              <span className="text-3xl md:text-5xl font-black text-textMain tracking-tighter">
                {currency}{financials.netWorth.toLocaleString()}
              </span>
            </div>
            <div className="mt-6 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-black text-textMuted uppercase tracking-widest mb-1">Finance Pillar</p>
                <p className="text-sm font-mono text-textMain">Lv.{level.Finance} <span className="text-textMuted text-xs">({xp.Finance} XP)</span></p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-black text-textMuted uppercase tracking-widest mb-1">Archetype Rank</p>
                <p className="text-xs font-bold text-yellow-500 uppercase">{level.Finance >= 10 ? 'Magnate' : level.Finance >= 5 ? 'Strategist' : 'Saver'}</p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Bento KPI Cards */}
        <div className="lg:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
          <motion.div 
            whileHover={{ scale: 1.01 }}
            className="glass-panel p-5 border border-white/5 bg-white/[0.02] rounded-2xl flex flex-col justify-between"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                <Wallet size={18} />
              </div>
              <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest">Liquid Reserves</span>
            </div>
            <div>
              <p className="text-2xl font-black text-textMain">{currency}{financials.cashReserve.toLocaleString()}</p>
              <p className="text-[10px] text-textMuted mt-1">Cash flow balance (Income - Expenses)</p>
            </div>
          </motion.div>

          <motion.div 
            whileHover={{ scale: 1.01 }}
            className="glass-panel p-5 border border-white/5 bg-white/[0.02] rounded-2xl flex flex-col justify-between"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400">
                <TrendingUp size={18} />
              </div>
              <span className="text-[10px] font-bold text-blue-400 uppercase tracking-widest">Invested Capital</span>
            </div>
            <div>
              <p className="text-2xl font-black text-textMain">{currency}{financials.totalInvestments.toLocaleString()}</p>
              <p className="text-[10px] text-textMuted mt-1">Cumulative skill & financial investments</p>
            </div>
          </motion.div>

          <motion.div 
            className="glass-panel p-5 border border-white/5 bg-white/[0.02] rounded-2xl md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2.5 rounded-xl bg-yellow-500/10 text-yellow-500 shrink-0">
                <BarChart3 size={20} />
              </div>
              <div>
                <h3 className="text-xs font-black text-textMain uppercase tracking-wider">Emergency Runway &amp; 50/30/20 Rule</h3>
                <p className="text-[10px] text-textMuted">
                  Needs: <span className="text-amber-300 font-bold">{budget503020.needsPct}%</span> (50%) · Wants: <span className="text-rose-300 font-bold">{budget503020.wantsPct}%</span> (30%) · Save: <span className="text-emerald-400 font-bold">{budget503020.savingsPct}%</span> (20%+)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <div>
                <span className="text-[9px] text-cyan-400 font-bold uppercase block">Runway</span>
                <span className="text-sm font-black text-cyan-300 font-mono">{financials.runwayMonths} Months</span>
              </div>
              <div>
                <span className="text-[9px] text-emerald-400 font-bold uppercase block">Income</span>
                <span className="text-sm font-black text-textMain">{currency}{financials.totalIncome.toLocaleString()}</span>
              </div>
              <div>
                <span className="text-[9px] text-red-400 font-bold uppercase block">Expenses</span>
                <span className="text-sm font-black text-textMain">{currency}{financials.totalExpenses.toLocaleString()}</span>
              </div>
              <div>
                <span className="text-[9px] text-blue-400 font-bold uppercase block">Assets</span>
                <span className="text-sm font-black text-textMain">{currency}{financials.totalAssets.toLocaleString()}</span>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Real Monthly Cashflow & Capital Velocity */}
        <div className="lg:col-span-2">
          <div className="glass-panel p-6 md:p-8 border border-white/5 bg-black/40 rounded-3xl relative overflow-hidden h-full flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-lg font-black text-textMain flex items-center">
                  <Zap size={18} className="mr-2 text-yellow-500" /> Monthly Cashflow & Capital Telemetry
                </h3>
                <p className="text-xs text-textMuted mt-0.5">Income vs Expenses & Invested Capital grouped from your live ledger</p>
              </div>
              <div className="flex items-center space-x-2 px-3 py-1 bg-emerald-500/10 rounded-full border border-emerald-500/20 self-start sm:self-auto">
                <ArrowUpRight size={14} className="text-emerald-400" />
                <span className="text-[10px] font-bold text-emerald-400 uppercase">{financials.savingsRate}% Savings Rate</span>
              </div>
            </div>

            {financials.monthlyBreakdown.length === 0 ? (
              <div className="h-44 flex items-center justify-center rounded-2xl border border-white/5 bg-white/[0.02] text-xs text-textMuted text-center px-4">
                No cashflow history logged yet. Record Income, Expenses, Assets, or Investments to visualize real monthly flows.
              </div>
            ) : (
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={financials.monthlyBreakdown} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                    <XAxis dataKey="label" stroke="#71717a" fontSize={10} tickLine={false} />
                    <YAxis stroke="#71717a" fontSize={10} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#121216',
                        border: '1px solid rgba(255,255,255,0.12)',
                        borderRadius: '12px',
                        fontSize: '11px',
                        color: '#fff',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '10px' }} />
                    <Bar dataKey="income" name={`Income (${currency})`} fill="#10b981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="invested" name={`Invested/Assets (${currency})`} fill="#eab308" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name={`Expenses (${currency})`} fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="mt-5 grid grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5 text-center">
                <div className="text-[9px] font-black text-textMuted uppercase mb-0.5">Liquid Cashflow</div>
                <div className="text-sm font-mono text-emerald-400 font-bold">{currency}{financials.cashReserve.toLocaleString()}</div>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5 text-center">
                <div className="text-[9px] font-black text-textMuted uppercase mb-0.5">Mastery Multiplier</div>
                <div className="text-sm font-mono text-textMain font-bold">x{multiplier}</div>
              </div>
              <div className="p-3 rounded-xl bg-white/[0.02] border border-white/5 text-center">
                <div className="text-[9px] font-black text-textMuted uppercase mb-0.5">15Y @ 12% Proj</div>
                <div className="text-sm font-mono text-yellow-500 font-bold">
                  {currency}{Math.round(financials.netWorth * Math.pow(1.12, 15)).toLocaleString()}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Financial Blueprints */}
        <div>
          <div className="glass-panel p-6 border border-white/5 bg-white/[0.01] rounded-3xl h-full flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center space-x-2">
                <PieChart size={18} className="text-textMuted" />
                <h3 className="text-xs font-black text-textMain uppercase tracking-widest">Financial Blueprints</h3>
              </div>
              <div className="space-y-2.5">
                {blueprints.map((bp) => {
                  const isLocked = level.Finance < bp.level;
                  return (
                    <div
                      key={bp.id}
                      className={`w-full p-3.5 rounded-2xl border transition-all text-left relative ${
                        isLocked 
                          ? 'bg-black/20 border-white/5 opacity-50' 
                          : 'bg-white/[0.03] border-white/10 hover:border-yellow-500/30'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2.5">
                          <div className={`p-1.5 rounded-lg ${isLocked ? 'bg-white/5 text-textMuted' : 'bg-yellow-500/10 text-yellow-500'}`}>
                            {isLocked ? <Lock size={14} /> : bp.icon}
                          </div>
                          <div>
                            <p className={`text-xs font-bold ${isLocked ? 'text-textMuted' : 'text-textMain'}`}>{bp.title}</p>
                            <p className="text-[8px] font-black text-textMuted uppercase tracking-widest">Requires Level {bp.level}</p>
                          </div>
                        </div>
                        {!isLocked && <span className="text-[9px] text-emerald-400 font-bold uppercase">Active</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            
            <div className="mt-4 p-3 rounded-2xl bg-yellow-500/5 border border-yellow-500/10 text-center">
              <p className="text-[9px] text-yellow-500/70 font-medium leading-relaxed italic">
                "Technical mastery is the ultimate hedge against inflation."
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Real Financial & Asset Ledger Table */}
      <div className="glass-panel p-6 border border-white/5 rounded-3xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-black text-textMain uppercase tracking-widest flex items-center gap-2">
            <Briefcase size={16} className="text-yellow-500" />
            <span>Financial Transaction Ledger ({entries.length})</span>
          </h3>
          <span className="text-[9px] font-bold text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 px-2.5 py-1 rounded-full uppercase">
            Live Synchronized
          </span>
        </div>

        {entries.length === 0 ? (
          <div className="p-8 text-center text-textMuted text-xs bg-background/40 rounded-2xl border border-white/5">
            No transactions logged yet. Click <span className="text-yellow-500 font-bold">"+ Log Transaction"</span> above to start tracking assets!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {entries.map((entry) => (
              <div key={entry.id} className="p-4 rounded-2xl bg-background/60 border border-white/5 space-y-2 hover:border-yellow-500/20 transition-all group">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-black uppercase text-yellow-500 tracking-wider">
                      {entry.pillar} • {entry.type === 'transfer' ? 'transfer (cash→invest)' : entry.type}{entry.type === 'expense' && entry.spendKind ? ` (${entry.spendKind})` : ''}
                    </span>
                    <button
                      onClick={() => handleDeleteEntry(entry.id)}
                      className="opacity-0 group-hover:opacity-100 text-textMuted hover:text-red-400 p-1 transition-opacity"
                      title="Delete Entry"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>

                  <h4 className="text-xs font-bold text-textMain truncate">{entry.title}</h4>

                  <div className="flex items-center justify-between pt-1 border-t border-white/5">
                    <span className={`text-sm font-mono font-black flex items-center gap-0.5 ${
                      entry.type === 'expense' ? 'text-red-400' : 'text-emerald-400'
                    }`}>
                      {entry.type === 'expense' ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />}
                      {currency}{entry.amount.toLocaleString()}
                    </span>
                    <span className="text-[9px] font-bold text-textMuted">{entry.date}</span>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Modal: Add Transaction */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#12141e] border border-white/20 rounded-3xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-white">Log Financial Entry</h3>
                <button onClick={() => setIsModalOpen(false)} className="text-textMuted hover:text-white">
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleAddEntry} className="space-y-3">
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Entry Title</label>
                  <input
                    type="text"
                    value={mTitle}
                    onChange={e => setMTitle(e.target.value)}
                    placeholder="e.g., SAP Cert Preparation / Freelance Milestone"
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-yellow-500"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Amount ({currency})</label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={mAmount}
                      onChange={e => setMAmount(e.target.value)}
                      placeholder="e.g. 5000"
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-yellow-500"
                      required
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Transaction Type</label>
                    <select
                      value={mType}
                      onChange={e => setMType(e.target.value as any)}
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none"
                    >
                      <option value="transfer">Transfer (Cash → Investment)</option>
                      <option value="investment">Investment (External)</option>
                      <option value="income">Income</option>
                      <option value="expense">Expense</option>
                      <option value="asset">Equity / Asset</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Target Pillar</label>
                  <select
                    value={mPillar}
                    onChange={e => setMPillar(e.target.value as Pillar)}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white outline-none"
                  >
                    <option value="Finance">Finance</option>
                    <option value="Study">Study</option>
                    <option value="Health">Health</option>
                    <option value="Mind">Mind</option>
                  </select>
                </div>

                {mType === 'expense' && (
                  <div>
                    <label className="text-[10px] font-black uppercase text-textMuted block mb-1">50/30/20 Bucket</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setMSpendKind('need')}
                        className={`py-2 rounded-xl border text-xs font-bold ${
                          mSpendKind === 'need'
                            ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                            : 'bg-white/5 border-white/10 text-textMuted'
                        }`}
                      >
                        Need (50% Fixed)
                      </button>
                      <button
                        type="button"
                        onClick={() => setMSpendKind('want')}
                        className={`py-2 rounded-xl border text-xs font-bold ${
                          mSpendKind === 'want'
                            ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                            : 'bg-white/5 border-white/10 text-textMuted'
                        }`}
                      >
                        Want (30% Lifestyle)
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMTitle('Monthly Fixed Essentials (Rent/Bills)');
                        setMSpendKind('need');
                      }}
                      className="mt-2 text-[10px] font-bold text-yellow-400 hover:underline"
                    >
                      + Fill Recurring Monthly Fixed Template
                    </button>
                  </div>
                )}

                <div className="flex gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 py-2.5 rounded-xl bg-white/5 text-textMuted text-xs font-bold uppercase"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-yellow-500 text-black text-xs font-black uppercase shadow-lg shadow-yellow-500/20"
                  >
                    Save Entry
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default Vault;
