import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { TrendingUp, Plus, Wallet, Pencil, Check } from 'lucide-react';
import { audio } from '../lib/audio';
import { supabase } from '../lib/supabaseClient';
import { useProgression } from '../hooks/useProgression';
import { getLocalDateString, isAuthenticatedUid } from '../lib/utils';
import { syncHabitFromExternal } from '../lib/autoSync';

interface Investment {
  id: string;
  title: string;
  amount: number;
  type?: 'investment' | 'income' | 'expense' | 'asset';
  date?: string;
}

export function LedgerCard({ onClick }: { onClick?: () => void }) {
  const { state, addXp } = useProgression();
  const displayName = state.userId || state.displayName || 'operator';
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [userId, setUserId] = useState<string>('default');
  const [targetIncome, setTargetIncome] = useState<number>(() => {
    return Number(localStorage.getItem(`quantum_ledger_target_${displayName}`) || (!isAuthenticatedUid(displayName) ? localStorage.getItem('quantum_ledger_target_default') : null) || 0);
  });
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetDraft, setTargetDraft] = useState('');

  const currentIncome = investments.reduce((sum, item) => {
    if (item.type === 'expense') return sum;
    return sum + (Number(item.amount) || 0);
  }, 0);
  const progress = targetIncome > 0 ? Math.min(100, (currentIncome / targetIncome) * 100) : 0;

  // Build real cumulative trend SVG points from logged entries
  const trendSeries = (() => {
    if (investments.length === 0) return [];
    const chronological = [...investments].reverse();
    let cum = 0;
    const vals = chronological.map(inv => {
      const amt = Number(inv.amount) || 0;
      cum += inv.type === 'expense' ? -amt : amt;
      return Math.max(0, cum);
    });
    return vals.length === 1 ? [vals[0], vals[0]] : vals;
  })();
  const chartMin = trendSeries.length > 0 ? Math.min(...trendSeries, 0) : 0;
  const chartMax = trendSeries.length > 0 ? Math.max(...trendSeries, targetIncome || 1, 1) : 1;
  const svgPoints = trendSeries.map((val, idx) => {
    const x = (idx / Math.max(1, trendSeries.length - 1)) * 100;
    const y = 100 - ((val - chartMin) / Math.max(1, chartMax - chartMin)) * 90;
    return `${x},${Math.max(5, Math.min(98, y))}`;
  }).join(' ');

  useEffect(() => {
    const loadInvestments = async () => {
      let uid = 'default';
      if (supabase) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          uid = session.user.id;
          setUserId(uid);
        }

        try {
          const { data } = await supabase
            .from('investments')
            .select('*')
            .eq('user_id', uid)
            .order('created_at', { ascending: false });

          if (data && data.length > 0) {
            const userInvs = data.filter(d => (d as any).user_id === uid);
            if (userInvs.length > 0) {
              setInvestments(userInvs.map(d => ({
                id: d.id,
                title: d.description,
                amount: d.amount,
                date: getLocalDateString(new Date(d.created_at))
              })));
              return;
            }
          }
        } catch (e) {
          console.error("Supabase sync failed, falling back to local.");
        }
      }
      // Unified local load across Vault & Card
      try {
        const raw =
          localStorage.getItem(`quantum_vault_ledger_${displayName}`) ||
          localStorage.getItem(`quantum_investments_${displayName}`) ||
          localStorage.getItem(`quantum_investments_${uid}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setInvestments(parsed);
        }
      } catch {}
    };

    loadInvestments();
    window.addEventListener('quantum_investments_updated', loadInvestments);
    return () => window.removeEventListener('quantum_investments_updated', loadInvestments);
  }, [displayName]);

  const handleSaveTarget = () => {
    const val = parseFloat(targetDraft);
    if (isNaN(val) || val < 0) return;
    setTargetIncome(val);
    setEditingTarget(false);
    localStorage.setItem(`quantum_ledger_target_${userId}`, String(val));
    localStorage.setItem(`quantum_ledger_target_${displayName}`, String(val));
    if (!isAuthenticatedUid(userId) && !isAuthenticatedUid(displayName)) {
      localStorage.setItem('quantum_ledger_target_default', String(val));
    }
    audio.playSuccess();
  };

  const handleAddInvestment = async () => {
    const amt = Number(newAmount);
    if (!newTitle.trim() || isNaN(amt) || amt <= 0) return;
    audio.playSuccess();

    const todayStr = getLocalDateString();
    const investment: any = {
      id: `v-${Date.now()}`,
      title: newTitle.trim(),
      amount: amt,
      type: 'investment',
      pillar: 'Finance',
      date: todayStr,
    };

    const updated = [investment, ...investments];
    setInvestments(updated);

    localStorage.setItem(`quantum_investments_${userId}`, JSON.stringify(updated));
    localStorage.setItem(`quantum_investments_${displayName}`, JSON.stringify(updated));
    localStorage.setItem(`quantum_vault_ledger_${displayName}`, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('quantum_investments_updated', { detail: updated }));

    const xpAmt = Math.min(100, Math.max(15, Math.round(amt / 100)));
    await addXp('Finance', `Ledger Investment: ${investment.title}`, xpAmt);
    syncHabitFromExternal(displayName, /ledger|cashflow|wealth|finance|audit|invest/i, todayStr, 'Finance');

    // Supabase sync
    if (supabase && userId !== 'default') {
      try {
        const payload: any = {
          description: investment.title,
          amount: investment.amount,
          user_id: userId
        };
        await supabase.from('investments').insert([payload]);
      } catch (e) {
        console.error("Failed to sync investment.");
      }
    }

    setNewTitle('');
    setNewAmount('');
  };

  const formatCurrency = (num: number) => {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(num);
  };

  return (
    <div
      onClick={onClick}
      className={`h-full p-6 flex flex-col transition-colors group relative overflow-hidden ${onClick ? 'cursor-pointer' : ''}`}
    >

      {/* Background glow */}
      <div className="absolute -bottom-20 -right-20 w-64 h-64 bg-emerald-500/10 rounded-full blur-[80px] pointer-events-none" />

      <div className="flex justify-between items-start mb-6">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-emerald-500/10 rounded-lg">
            <Wallet className="text-emerald-500" size={20} />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-textMain">The Ledger</h2>
            <p className="text-xs text-textMuted mt-1">Financial Growth System</p>
          </div>
        </div>

        <div className="text-right" onClick={e => e.stopPropagation()}>
          <p className="text-sm text-textMuted mb-1">Target Capital</p>
          {editingTarget ? (
            <div className="flex items-center justify-end gap-1">
              <input
                type="number"
                value={targetDraft}
                onChange={e => setTargetDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleSaveTarget(); }}
                placeholder="₹ Target"
                className="w-24 bg-surface border border-emerald-500/40 rounded px-2 py-0.5 text-sm font-bold text-textMain outline-none"
                autoFocus
              />
              <button
                type="button"
                onClick={handleSaveTarget}
                className="p-1 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500 hover:text-white"
              >
                <Check size={14} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTargetDraft(targetIncome > 0 ? String(targetIncome) : '');
                setEditingTarget(true);
              }}
              className="text-lg font-bold text-textMain hover:text-emerald-400 transition-colors flex items-center justify-end gap-1.5 ml-auto"
              title="Edit Target Capital"
            >
              <span>{targetIncome > 0 ? formatCurrency(targetIncome) : 'Set Target'}</span>
              <Pencil size={12} className="opacity-60" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 flex-1">

        {/* Income Progress & Forecast */}
        <div className="flex flex-col justify-center">
          <h3 className="text-4xl font-bold text-textMain mb-2">{formatCurrency(currentIncome)}</h3>
          <p className="text-sm text-emerald-500 mb-4 flex items-center">
            <TrendingUp size={14} className="mr-1" /> Core Engine Active
          </p>

          <div className="w-full bg-surfaceHighlight rounded-full h-3 mb-2 overflow-hidden shadow-inner">
            <motion.div
              className="bg-emerald-500 h-3 rounded-full relative shadow-[0_0_10px_rgba(16,185,129,0.6)]"
              initial={{ width: 0 }}
              animate={{ width: `${progress}%` }}
              transition={{ duration: 1, ease: "easeOut" }}
            >
              <div className="absolute top-0 right-0 bottom-0 w-10 bg-gradient-to-r from-transparent to-white/40 animate-pulse" />
            </motion.div>
          </div>
          <div className="flex justify-between text-xs text-textMuted font-medium mb-6">
            <span>Current Base</span>
            <span>{Math.floor(progress)}% to Target</span>
          </div>

          {/* Real Cumulative Trajectory Chart */}
          <div className="mt-auto">
            <h4 className="text-xs font-semibold text-textMuted uppercase tracking-widest mb-2">Capital Trajectory ({investments.length} logs)</h4>
            {svgPoints ? (
              <div className="h-16 w-full relative flex items-end border-b border-l border-border/50 pb-1 pl-1">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full overflow-visible">
                  <defs>
                    <linearGradient id="wealthGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="rgba(16,185,129,0.4)" />
                      <stop offset="100%" stopColor="rgba(16,185,129,0)" />
                    </linearGradient>
                  </defs>
                  <polyline
                    fill="none"
                    stroke="rgb(16,185,129)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={svgPoints}
                    className="drop-shadow-[0_0_4px_rgba(16,185,129,0.8)]"
                  />
                  <polygon
                    fill="url(#wealthGrad)"
                    points={`0,100 ${svgPoints} 100,100`}
                  />
                </svg>
                <div className="absolute inset-0 flex justify-between items-end text-[9px] text-textMuted pt-1 pointer-events-none -bottom-4">
                  <span>Start</span>
                  <span>{targetIncome > 0 ? `Target (${formatCurrency(targetIncome)})` : formatCurrency(currentIncome)}</span>
                </div>
              </div>
            ) : (
              <div className="h-16 w-full flex items-center justify-center rounded-xl border border-border/50 bg-background/30 text-[10px] text-textMuted">
                Log transactions to render real trajectory
              </div>
            )}
          </div>
        </div>

        {/* Skill Investment Log */}
        <div className="flex flex-col border-l border-border pl-8">
          <h4 className="text-sm font-semibold text-textMain mb-3">Skill Investment Log</h4>

          <div className="flex space-x-2 mb-4">
            <input
              type="text"
              placeholder="Course / Tool"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="flex-1 bg-surface border border-border rounded-lg px-3 py-1.5 text-sm text-textMain focus:border-emerald-500 outline-none transition-colors"
            />
            <input
              type="number"
              placeholder="₹ Amount"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              className="w-24 bg-surface border border-border rounded-lg px-3 py-1.5 text-sm text-textMain focus:border-emerald-500 outline-none transition-colors"
            />
            <button
              onClick={handleAddInvestment}
              onMouseEnter={() => audio.playClick()}
              className="p-2 bg-emerald-500/20 text-emerald-500 hover:bg-emerald-500 hover:text-white rounded-lg transition-all shadow-[0_0_10px_rgba(16,185,129,0.1)] hover:shadow-[0_0_15px_rgba(16,185,129,0.4)]"
            >
              <Plus size={20} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overflow-x-hidden pr-2 space-y-2 max-h-24 scrollbar-thin scrollbar-thumb-surfaceHighlight scrollbar-track-transparent">
            {investments.length === 0 ? (
              <p className="text-xs text-textMuted italic">No investments logged yet. Invest in your growth.</p>
            ) : (
              investments.map((inv) => (
                <div key={inv.id} className="flex justify-between items-center p-2 rounded-md bg-surfaceHighlight/50 border border-border/50 text-sm">
                  <span className="text-textMain truncate mr-2">{inv.title}</span>
                  <span className="text-emerald-400 font-medium whitespace-nowrap">{formatCurrency(inv.amount)}</span>
                </div>
              ))
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
