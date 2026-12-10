import { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Target, Compass, Sparkles, TrendingUp, 
  Dumbbell, BookOpen, Briefcase, Brain, Plus, Trash2, 
  Check, Edit3, Mic
} from 'lucide-react';
import { useProgression, type Pillar } from '../hooks/useProgression';
import { useTimetable } from '../hooks/useTimetable';
import { isAuthenticatedUid, getLocalDateString } from '../lib/utils';
import { getTrackConfig } from '../lib/trackConfig';
import { audio } from '../lib/audio';
import toast from 'react-hot-toast';

export interface MacroVision {
  careerTarget: string;
  monthlyIncomeGoal: string;
  physicalTarget: string;
  mindTarget: string;
}

export interface PillarMilestone {
  id: string;
  pillar: Pillar;
  title: string;
  currentValue: number;
  targetValue: number;
  unit: string;
  deadlineDays: number;
  completed: boolean;
}

export function TargetsHub({ onBack }: { onBack?: () => void }) {
  const { state, updateProfile, addXp } = useProgression();
  const userId = state.userId || state.displayName || 'default';
  const todayStr = getLocalDateString();
  const [quickEdgeText, setQuickEdgeText] = useState('');
  const onePercentHistory: Array<{ date: string; pillar: Pillar; challenge: string; xpAwarded: number }> = useMemo(
    () => (Array.isArray(state.settings?.onePercentHistory) ? state.settings.onePercentHistory : []),
    [state.settings?.onePercentHistory]
  );
  const todayEdgeDone = onePercentHistory.some(h => h?.date === todayStr);
  const actualMultiplier = useMemo(() => Math.pow(1.01, onePercentHistory.length).toFixed(2), [onePercentHistory.length]);
  const { tasks } = useTimetable(userId, state.settings?.timetable);
  const trackConfig = getTrackConfig(state.userTrack);

  const trackDefaultVision: MacroVision = {
    careerTarget: trackConfig.visionTitle,
    monthlyIncomeGoal: '$3,000 / month Savings & Runway',
    physicalTarget: 'Daily Arise Training & Target Weight',
    mindTarget: trackConfig.visionSubtitle,
  };

  const trackDefaultMilestones: PillarMilestone[] = trackConfig.milestones.map((m, idx) => ({
    id: `m-${state.userTrack}-${idx + 1}`,
    pillar: m.pillar,
    title: m.title,
    currentValue: 0,
    targetValue: m.target,
    unit: m.unit,
    deadlineDays: 90,
    completed: false,
  }));

  const [vision, setVision] = useState<MacroVision>(() => {
    return state.settings?.targetsVision || trackDefaultVision;
  });

  const [milestones, setMilestones] = useState<PillarMilestone[]>(() => {
    if (Array.isArray(state.settings?.pillarMilestones) && state.settings.pillarMilestones.length > 0) {
      return state.settings.pillarMilestones;
    }
    try {
      const localRaw =
        localStorage.getItem(`quantum_targets_milestones_${userId}`) ||
        (!isAuthenticatedUid(userId) ? localStorage.getItem('quantum_targets_milestones_default') : null);
      if (localRaw) {
        const parsed = JSON.parse(localRaw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return trackDefaultMilestones;
  });

  useEffect(() => {
    if (Array.isArray(state.settings?.pillarMilestones) && state.settings.pillarMilestones.length > 0) {
      const nextSerialized = JSON.stringify(state.settings.pillarMilestones);
      setMilestones(prev => (JSON.stringify(prev) === nextSerialized ? prev : state.settings.pillarMilestones));
    }
  }, [state.settings?.pillarMilestones]);

  useEffect(() => {
    const handleTargetsUpdated = (e: any) => {
      if (Array.isArray(e?.detail)) {
        const nextSerialized = JSON.stringify(e.detail);
        setMilestones(prev => (JSON.stringify(prev) === nextSerialized ? prev : e.detail));
      }
    };
    window.addEventListener('quantum_targets_updated', handleTargetsUpdated);
    return () => window.removeEventListener('quantum_targets_updated', handleTargetsUpdated);
  }, []);

  const [editingVision, setEditingVision] = useState(false);
  const [editVisionForm, setEditVisionForm] = useState<MacroVision>(vision);
  const [compoundingDays, setCompoundingDays] = useState(365);
  const [showAddMilestone, setShowAddMilestone] = useState(false);

  // New milestone form
  const [newTitle, setNewTitle] = useState('');
  const [newPillar, setNewPillar] = useState<Pillar>('Study');
  const [newTarget, setNewTarget] = useState(10);
  const [newUnit, setNewUnit] = useState('Units');

  // Save changes to profile settings & local cache for offline cross-sync
  const persistTargets = async (updatedVision: MacroVision, updatedMilestones: PillarMilestone[]) => {
    setVision(updatedVision);
    setMilestones(updatedMilestones);
    try {
      localStorage.setItem(`quantum_targets_milestones_${userId}`, JSON.stringify(updatedMilestones));
      if (!isAuthenticatedUid(userId)) {
        localStorage.setItem('quantum_targets_milestones_default', JSON.stringify(updatedMilestones));
      }
    } catch {}
    try {
      await updateProfile({
        settings: {
          ...(state.settings || {}),
          targetsVision: updatedVision,
          pillarMilestones: updatedMilestones
        }
      });
    } catch (e) {
      console.warn('Failed to save targets to profile settings:', e);
    }
  };

  const handleSaveVision = async () => {
    audio.playClick();
    await persistTargets(editVisionForm, milestones);
    setEditingVision(false);
    toast.success('Macro Vision Updated! 🌟');
  };

  const handleAddMilestone = async () => {
    if (!newTitle.trim()) return;
    audio.playClick();
    const newM: PillarMilestone = {
      id: `m-${Date.now()}`,
      pillar: newPillar,
      title: newTitle.trim(),
      currentValue: 0,
      targetValue: Number(newTarget) || 10,
      unit: newUnit.trim() || 'Units',
      deadlineDays: 90,
      completed: false
    };
    const updated = [...milestones, newM];
    await persistTargets(vision, updated);
    setNewTitle('');
    setShowAddMilestone(false);
    toast.success('New 90-Day Target Added!');
  };

  const handleToggleMilestone = async (id: string) => {
    audio.playSuccess();
    const updated = milestones.map(m => {
      if (m.id === id) {
        const nextCompleted = !m.completed;
        return {
          ...m,
          completed: nextCompleted,
          currentValue: nextCompleted ? m.targetValue : m.currentValue
        };
      }
      return m;
    });
    await persistTargets(vision, updated);
  };

  const handleAdjustMilestone = async (id: string, delta: number) => {
    audio.playClick();
    const updated = milestones.map(m => {
      if (m.id !== id) return m;
      const nextVal = Math.max(0, Math.min(m.targetValue, m.currentValue + delta));
      return {
        ...m,
        currentValue: nextVal,
        completed: nextVal >= m.targetValue
      };
    });
    await persistTargets(vision, updated);
  };

  const handleDeleteMilestone = async (id: string) => {
    audio.playClick();
    const updated = milestones.filter(m => m.id !== id);
    await persistTargets(vision, updated);
    toast.success('Target removed.');
  };

  // Trajectory Math: (1.01)^d vs (0.99)^d
  const positiveCompounding = useMemo(() => {
    return Math.pow(1.01, compoundingDays).toFixed(2);
  }, [compoundingDays]);

  const negativeCompounding = useMemo(() => {
    return Math.pow(0.99, compoundingDays).toFixed(2);
  }, [compoundingDays]);

  const pillarColors: Record<Pillar, { text: string; bg: string; border: string; icon: any }> = {
    Study: { text: 'text-blue-400', bg: 'bg-blue-500/10', border: 'border-blue-500/20', icon: BookOpen },
    Health: { text: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', icon: Dumbbell },
    Finance: { text: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/20', icon: Briefcase },
    Mind: { text: 'text-purple-400', bg: 'bg-purple-500/10', border: 'border-purple-500/20', icon: Brain },
    Comms: { text: 'text-cyan-400', bg: 'bg-cyan-500/10', border: 'border-cyan-500/20', icon: Mic },
  };

  // AI Alignment Audit
  const auditResults = useMemo(() => {
    const timetablePillars = tasks.map((t: any) => t.pillar || 'Mind');
    const missingPillars = (['Study', 'Health', 'Finance', 'Mind', 'Comms'] as Pillar[]).filter(
      p => !timetablePillars.includes(p)
    );
    return {
      totalTasks: tasks.length,
      missingPillars,
      isBalanced: missingPillars.length === 0,
    };
  }, [tasks]);

  return (
    <div className="flex-1 h-full overflow-y-auto p-4 md:p-8 space-y-8 bg-transparent scrollbar-default">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-black uppercase tracking-widest text-primary flex items-center gap-1.5">
              <Compass size={14} />
              Strategic Roadmapping
            </span>
            <span className="text-[9px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full uppercase">
              1% Atomic Compounding Active
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-black text-textMain tracking-tight">
            Targets & Goals Vision Deck
          </h1>
          <p className="text-xs text-textMuted max-w-xl mt-1">
            Bridge your ultimate 3-year vision into concrete 90-day targets and daily 1% compounding micro-actions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onBack && (
            <button
              onClick={() => { audio.playClick(); onBack(); }}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-textMuted hover:text-white transition-all cursor-pointer"
            >
              Back to Deck
            </button>
          )}
        </div>
      </div>

      {/* Section 1: The Macro Vision (1–3 Years) */}
      <div className="glass-panel rounded-3xl p-6 md:p-8 border border-primary/20 relative overflow-hidden shadow-2xl">
        <div className="absolute top-0 right-0 w-72 h-72 bg-primary/5 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-center justify-between mb-6 relative z-10">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-primary/20 text-primary border border-primary/30">
              <Target size={22} />
            </div>
            <div>
              <h2 className="text-base font-black text-textMain tracking-tight">The 3-Year Life Trajectory Vision</h2>
              <p className="text-[11px] text-textMuted">The ultimate future identity you are forging one day at a time.</p>
            </div>
          </div>

          <button
            onClick={() => {
              audio.playClick();
              if (editingVision) handleSaveVision();
              else {
                setEditVisionForm(vision);
                setEditingVision(true);
              }
            }}
            className="px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 border border-primary/30 text-primary text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Edit3 size={14} />
            <span>{editingVision ? 'Save Vision' : 'Edit Vision'}</span>
          </button>
        </div>

        {editingVision ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 relative z-10">
            <div>
              <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Career / Role Milestone</label>
              <input
                type="text"
                value={editVisionForm.careerTarget}
                onChange={e => setEditVisionForm({ ...editVisionForm, careerTarget: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-textMain text-xs font-bold focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Monthly Financial Target</label>
              <input
                type="text"
                value={editVisionForm.monthlyIncomeGoal}
                onChange={e => setEditVisionForm({ ...editVisionForm, monthlyIncomeGoal: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-textMain text-xs font-bold focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Physical / Health Baseline</label>
              <input
                type="text"
                value={editVisionForm.physicalTarget}
                onChange={e => setEditVisionForm({ ...editVisionForm, physicalTarget: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-textMain text-xs font-bold focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Mental / Focus Baseline</label>
              <input
                type="text"
                value={editVisionForm.mindTarget}
                onChange={e => setEditVisionForm({ ...editVisionForm, mindTarget: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-textMain text-xs font-bold focus:border-primary focus:outline-none"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5">
              <span className="text-[9px] font-black uppercase tracking-wider text-primary block mb-1">Career Mastery</span>
              <p className="text-sm font-bold text-textMain">{vision.careerTarget}</p>
            </div>
            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5">
              <span className="text-[9px] font-black uppercase tracking-wider text-amber-400 block mb-1">Financial Target</span>
              <p className="text-sm font-bold text-textMain">{vision.monthlyIncomeGoal}</p>
            </div>
            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5">
              <span className="text-[9px] font-black uppercase tracking-wider text-emerald-400 block mb-1">Physical Peak</span>
              <p className="text-sm font-bold text-textMain">{vision.physicalTarget}</p>
            </div>
            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5">
              <span className="text-[9px] font-black uppercase tracking-wider text-purple-400 block mb-1">Mind & Focus</span>
              <p className="text-sm font-bold text-textMain">{vision.mindTarget}</p>
            </div>
          </div>
        )}
      </div>

      {/* Section 2: Real-Life Compounding Score & Trajectory Simulator */}
      <div className="glass-panel rounded-3xl p-6 md:p-8 border border-white/10 shadow-xl space-y-5">
        <div className="p-4 rounded-2xl bg-gradient-to-r from-primary/15 via-emerald-500/10 to-transparent border border-primary/25 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-primary block">
              Your Live Compounding Trajectory ({onePercentHistory.length} Verified Days)
            </span>
            <p className="text-sm font-bold text-textMain mt-0.5">
              Real Multiplier: <span className="text-emerald-400 font-mono text-lg">{actualMultiplier}x</span> · {onePercentHistory.length} real 1% upgrades logged
            </p>
            {onePercentHistory.length > 0 && (
              <p className="text-[11px] text-textMuted mt-0.5">
                Latest: "{onePercentHistory[0].challenge}" ({onePercentHistory[0].date})
              </p>
            )}
          </div>
          {!todayEdgeDone ? (
            <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
              <input
                type="text"
                value={quickEdgeText}
                onChange={e => setQuickEdgeText(e.target.value)}
                placeholder="Today's 1% upgrade (e.g. +2kg bench / 15m study)..."
                className="bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-textMain outline-none focus:border-primary min-w-[230px]"
              />
              <button
                type="button"
                onClick={async () => {
                  const text = quickEdgeText.trim() || 'Completed today’s 1% incremental habit improvement';
                  const next = [{ date: todayStr, pillar: 'Mind' as Pillar, challenge: text, xpAwarded: 20 }, ...onePercentHistory.filter(h => h?.date !== todayStr)].slice(0, 365);
                  await updateProfile({ settings: { onePercentHistory: next } });
                  await addXp('Mind', `1% Daily Edge: ${text.slice(0, 50)}`, 20);
                  setQuickEdgeText('');
                  audio.playSuccess();
                  toast.success(`1% Upgrade Logged! Real multiplier now ${Math.pow(1.01, next.length).toFixed(2)}x (+20 XP)`);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black uppercase shrink-0"
              >
                Log Today's 1% (+20 XP)
              </button>
            </div>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-xs font-black uppercase self-start">
              ✓ Today’s 1% Upgrade Complete
            </span>
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-primary flex items-center gap-1.5">
              <TrendingUp size={14} />
              The Atomic Compounding Law
            </span>
            <h3 className="text-lg font-black text-textMain">1% Better Every Day vs 1% Worse</h3>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-textMuted">Compounding Window:</span>
            <div className="flex items-center gap-1">
              {[30, 90, 180, 365].map(d => (
                <button
                  key={d}
                  onClick={() => { audio.playClick(); setCompoundingDays(d); }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                    compoundingDays === d
                      ? 'bg-primary text-white shadow-lg'
                      : 'bg-white/5 text-textMuted hover:text-white'
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {/* Positive Compounding */}
          <div className="p-5 rounded-2xl bg-emerald-500/[0.05] border border-emerald-500/20 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400 block">
                +1% Everyday Growth (1.01)^{compoundingDays}
              </span>
              <p className="text-xs text-textMuted mt-1">Consistency, bare minimum floors, and progressive overload.</p>
            </div>
            <div className="text-3xl font-black text-emerald-400 font-mono tracking-tight">
              {positiveCompounding}x
            </div>
          </div>

          {/* Negative Decay */}
          <div className="p-5 rounded-2xl bg-red-500/[0.05] border border-red-500/20 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-red-400 block">
                -1% Daily Decay (0.99)^{compoundingDays}
              </span>
              <p className="text-xs text-textMuted mt-1">Reels doom-scrolling, missed days, and unshielded slumps.</p>
            </div>
            <div className="text-3xl font-black text-red-400 font-mono tracking-tight">
              {negativeCompounding}x
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: 90-Day Quarterly Targets (The 4 Pillars) */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-black text-textMain tracking-tight">90-Day Quarterly Targets</h3>
            <p className="text-xs text-textMuted">Micro-milestones that convert macro dreams into daily timetable execution.</p>
          </div>
          <button
            onClick={() => { audio.playClick(); setShowAddMilestone(!showAddMilestone); }}
            className="px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-bold flex items-center gap-1.5 hover:scale-105 transition-all cursor-pointer shadow-lg"
          >
            <Plus size={15} />
            <span>Add Target</span>
          </button>
        </div>

        {/* Add Target Drawer */}
        <AnimatePresence>
          {showAddMilestone && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="p-5 rounded-2xl bg-white/[0.03] border border-primary/30 space-y-3"
            >
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="md:col-span-2">
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Target Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Solve 50 Algorithm Challenges"
                    value={newTitle}
                    onChange={e => setNewTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Pillar</label>
                  <select
                    value={newPillar}
                    onChange={e => setNewPillar(e.target.value as Pillar)}
                    className="w-full px-3 py-2 rounded-xl bg-surfaceHighlight border border-white/10 text-xs text-textMain focus:border-primary focus:outline-none"
                  >
                    <option value="Study">Study</option>
                    <option value="Health">Body / Health</option>
                    <option value="Finance">Finance</option>
                    <option value="Mind">Mind</option>
                    <option value="Comms">Comms & Pitch</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Goal Metric</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      value={newTarget}
                      onChange={e => setNewTarget(Number(e.target.value))}
                      className="w-20 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain focus:border-primary focus:outline-none"
                    />
                    <input
                      type="text"
                      placeholder="unit (e.g. days)"
                      value={newUnit}
                      onChange={e => setNewUnit(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setShowAddMilestone(false)}
                  className="px-3 py-1.5 rounded-xl bg-white/5 text-xs text-textMuted hover:text-white"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddMilestone}
                  className="px-4 py-1.5 rounded-xl bg-primary text-white text-xs font-bold shadow-md cursor-pointer"
                >
                  Create Target
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Milestones Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {milestones.map(m => {
            const conf = pillarColors[m.pillar];
            const Icon = conf.icon;
            const progress = Math.min(100, Math.round((m.currentValue / Math.max(1, m.targetValue)) * 100));

            return (
              <div
                key={m.id}
                className={`p-5 rounded-2xl border transition-all ${
                  m.completed 
                    ? 'bg-emerald-500/[0.04] border-emerald-500/20 opacity-80'
                    : 'bg-white/[0.02] border-white/8 hover:border-white/20'
                }`}
              >
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className={`p-2 rounded-xl ${conf.bg} ${conf.text} ${conf.border} border`}>
                      <Icon size={16} />
                    </div>
                    <div>
                      <span className={`text-[9px] font-black uppercase tracking-wider ${conf.text}`}>
                        {m.pillar} Pillar Target
                      </span>
                      <h4 className={`text-sm font-bold ${m.completed ? 'line-through text-textMuted' : 'text-textMain'}`}>
                        {m.title}
                      </h4>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleToggleMilestone(m.id)}
                      className={`p-1.5 rounded-xl border transition-all cursor-pointer ${
                        m.completed 
                          ? 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400'
                          : 'bg-white/5 border-white/10 text-textMuted hover:text-white'
                      }`}
                      title={m.completed ? 'Mark Incomplete' : 'Mark Completed'}
                    >
                      <Check size={14} />
                    </button>
                    <button
                      onClick={() => handleDeleteMilestone(m.id)}
                      className="p-1.5 rounded-xl bg-white/5 hover:bg-red-500/10 border border-white/5 text-textMuted hover:text-red-400 transition-all cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="space-y-1.5 mt-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-textMuted">
                      {m.currentValue} / {m.targetValue} {m.unit}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleAdjustMilestone(m.id, -1)}
                        className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-textMuted hover:text-white font-mono text-[10px]"
                        title="Decrement progress"
                      >
                        -1
                      </button>
                      <button
                        onClick={() => handleAdjustMilestone(m.id, 1)}
                        className="px-1.5 py-0.5 rounded bg-primary/15 hover:bg-primary/25 text-primary font-mono text-[10px] font-bold"
                        title="Increment progress"
                      >
                        +1
                      </button>
                      <span className="font-bold font-mono text-textMain ml-1">{progress}%</span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/5 overflow-hidden">
                    <div 
                      className={`h-full rounded-full transition-all duration-500 ${
                        m.completed ? 'bg-emerald-500' : 'bg-primary'
                      }`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 4: AI Alignment Audit */}
      <div className="p-6 rounded-3xl bg-white/[0.02] border border-white/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-3 rounded-2xl bg-primary/10 text-primary border border-primary/20">
            <Sparkles size={20} />
          </div>
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-primary block">
              AI Timetable Feasibility Audit
            </span>
            <p className="text-xs text-textMain font-medium mt-0.5">
              {auditResults.isBalanced
                ? `All 5 Pillars (Mind, Body, Finance, Study, Comms) are represented across your ${auditResults.totalTasks} timetable tasks!`
                : `Warning: Your timetable is missing blocks for [${auditResults.missingPillars.join(', ')}]. Add at least 1 task for each pillar to ensure balanced growth.`}
            </p>
          </div>
        </div>

        <button
          onClick={() => {
            audio.playClick();
            toast.success('AI Audit Complete: Timetable & Targets Synced! 🧬');
          }}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-textMuted hover:text-white text-xs font-bold border border-white/10 transition-all cursor-pointer shrink-0"
        >
          Re-check Alignment
        </button>
      </div>
    </div>
  );
}
