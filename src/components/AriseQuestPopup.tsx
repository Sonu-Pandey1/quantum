import React, { useMemo, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Dumbbell, Flame, X, Trophy, ArrowRight, Timer, TrendingUp, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { audio } from '../lib/audio';
import { getLocalDateString } from '../lib/utils';
import { MuscleDiagramBadge } from './MuscleDiagramBadge';
import {
  ARISE_EXERCISES,
  DEFAULT_ARISE_PROFILE,
  DEFAULT_EXCLUDED_EXERCISE_IDS,
  buildAriseDailyQuest,
  type AriseBodyProfile,
  type AriseProgramTemplate,
} from '../lib/ariseData';
import type { AriseDailyCloudState, AriseLastWeightEntry } from './AriseBodyModule';
import { useProgression } from '../hooks/useProgression';
import { syncHabitFromExternal, incrementMatchingTargetMilestone } from '../lib/autoSync';

/**
 * Identifies whether a timetable task / protocol block is a physical exercise / gym session.
 */
export function isWorkoutTimeBlock(title?: string, pillar?: string): boolean {
  const t = String(title || '').toLowerCase();
  if (/sleep|hydration|water|breakfast|meal|lunch|dinner|meditation|breath/.test(t) && !/workout|gym|arise|strength|mobility/.test(t)) {
    return false;
  }
  if (/(arise|workout|gym|strength|conditioning|exercise|training|calisthenics|cardio|pushup|mobility|run\b)/.test(t)) {
    return true;
  }
  return pillar === 'Health' && /(session|quest|fitness|body)/.test(t);
}

interface AriseQuestPopupProps {
  isOpen: boolean;
  triggerLabel?: string;
  onClose: () => void;
  onOpenFullArise?: () => void;
}

export const AriseQuestPopup: React.FC<AriseQuestPopupProps> = ({
  isOpen,
  triggerLabel = 'Scheduled Training Window Active',
  onClose,
  onOpenFullArise,
}) => {
  const { state, addXp, updateProfile, appendExecutionLog } = useProgression();
  const uid = state.userId || state.displayName || 'operator';
  const todayStr = getLocalDateString();
  const dailyStorageKey = `quantum_arise_daily_${uid}_${todayStr}`;

  const profile: AriseBodyProfile = useMemo(
    () => ({ ...DEFAULT_ARISE_PROFILE, ...(state.settings?.ariseProfile || {}) }),
    [state.settings?.ariseProfile]
  );

  const excludedIds: string[] = useMemo(
    () => (Array.isArray(state.settings?.ariseExcludedExercises) && state.settings.ariseExcludedExercises.length > 0
      ? state.settings.ariseExcludedExercises
      : DEFAULT_EXCLUDED_EXERCISE_IDS),
    [state.settings?.ariseExcludedExercises]
  );

  const customPrograms: AriseProgramTemplate[] = useMemo(
    () => (Array.isArray(state.settings?.ariseCustomPrograms) ? state.settings.ariseCustomPrograms : []),
    [state.settings?.ariseCustomPrograms]
  );

  const dayOfYearIndex = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    return Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  }, []);

  const isRelaxMode = localStorage.getItem(`quantum_pulse_energy_${uid}`) === 'survival';
  const bodyLevel = state.level?.Health || 1;

  const savedCloudDaily = state.settings?.ariseDailyState as AriseDailyCloudState | undefined;
  const [dailyState, setDailyState] = useState<AriseDailyCloudState>(() => {
    if (savedCloudDaily && savedCloudDaily.date === todayStr) return savedCloudDaily;
    try {
      const raw = localStorage.getItem(dailyStorageKey);
      if (raw) return { date: todayStr, setsDone: {}, setLogs: {}, mealsDone: {}, waterCupsDone: 0, questClaimed: false, ...JSON.parse(raw) };
    } catch {}
    return { date: todayStr, setsDone: {}, setLogs: {}, mealsDone: {}, waterCupsDone: 0, questClaimed: false };
  });

  useEffect(() => {
    if (savedCloudDaily && savedCloudDaily.date === todayStr) {
      setDailyState(savedCloudDaily);
    }
  }, [savedCloudDaily, todayStr]);

  const dailyQuest = useMemo(() => {
    const progId = dailyState.programId;
    if (progId) {
      const all = [...customPrograms];
      const hit = all.find(p => p.id === progId);
      if (hit) return buildAriseDailyQuest(profile, bodyLevel, isRelaxMode, 0, excludedIds, [hit]);
    }
    return buildAriseDailyQuest(profile, bodyLevel, isRelaxMode, dayOfYearIndex, excludedIds, customPrograms);
  }, [dailyState.programId, customPrograms, profile, bodyLevel, isRelaxMode, excludedIds, dayOfYearIndex]);

  const lastWeights: Record<string, AriseLastWeightEntry> = state.settings?.ariseLastWeights || {};
  const [restSecondsLeft, setRestSecondsLeft] = useState(0);

  useEffect(() => {
    if (restSecondsLeft <= 0) return;
    const id = window.setInterval(() => setRestSecondsLeft(s => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(id);
  }, [restSecondsLeft]);

  const totalSets = dailyQuest.exercises.reduce((sum, e) => sum + e.sets, 0);
  const completedSets = dailyQuest.exercises.reduce((sum, e) => {
    const arr = dailyState.setsDone[e.id] || [];
    return sum + arr.slice(0, e.sets).filter(Boolean).length;
  }, 0);
  const progressPct = totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0;

  const handleToggleSet = async (exId: string, exSets: number, idx: number, defaultReps: number) => {
    audio.playClick();
    const cur = [...(dailyState.setsDone[exId] || Array(exSets).fill(false))];
    while (cur.length < exSets) cur.push(false);
    const nextVal = !cur[idx];
    cur[idx] = nextVal;

    const meta = ARISE_EXERCISES.find(e => e.id === exId);
    const curLogs = [...(dailyState.setLogs[exId] || [])];
    const nextLastWeights = { ...lastWeights };
    if (nextVal) {
      const w = lastWeights[exId]?.weightKg ?? (meta?.equipment === 'home' ? 0 : 20);
      const r = lastWeights[exId]?.reps ?? defaultReps;
      curLogs[idx] = { weightKg: w, reps: r };
      nextLastWeights[exId] = { weightKg: w, reps: r, date: todayStr };
      setRestSecondsLeft(dailyQuest.restSeconds);
    }

    const nextDaily: AriseDailyCloudState = {
      ...dailyState,
      setsDone: { ...dailyState.setsDone, [exId]: cur },
      setLogs: { ...dailyState.setLogs, [exId]: curLogs },
    };
    setDailyState(nextDaily);
    localStorage.setItem(dailyStorageKey, JSON.stringify(nextDaily));
    await updateProfile({
      settings: {
        ariseDailyState: nextDaily,
        ariseLastWeights: nextLastWeights,
      },
    });
  };

  const handleClaimFromPopup = async () => {
    if (dailyState.questClaimed) {
      toast('Today’s Arise Quest is already claimed!');
      return;
    }
    if (completedSets < Math.ceil(totalSets * 0.5)) {
      toast.error('Complete at least 50% of sets first!');
      return;
    }
    audio.playSuccess();
    const ratio = completedSets / Math.max(1, totalSets);
    const xpAward = Math.round(dailyQuest.baseXp * Math.max(0.5, ratio));
    const prevStats = state.settings?.ariseStats || { totalAriseWorkouts: 0, totalVolumeKg: 0 };
    let sessionVol = 0;
    dailyQuest.exercises.forEach(ex => {
      (dailyState.setLogs[ex.id] || []).forEach(l => {
        sessionVol += (Number(l?.weightKg) || 0) * (Number(l?.reps) || 0);
      });
    });
    const completedDates: string[] = Array.isArray(state.settings?.ariseCompletedDates) ? state.settings.ariseCompletedDates : [];
    const nextCompletedDates = Array.from(new Set([...completedDates, todayStr])).slice(-90);
    const nextDaily: AriseDailyCloudState = { ...dailyState, questClaimed: true };

    setDailyState(nextDaily);
    localStorage.setItem(dailyStorageKey, JSON.stringify(nextDaily));

    await updateProfile({
      settings: {
        ariseDailyState: nextDaily,
        ariseCompletedDates: nextCompletedDates,
        ariseStats: {
          totalAriseWorkouts: Number(prevStats.totalAriseWorkouts || 0) + 1,
          totalVolumeKg: Number(prevStats.totalVolumeKg || 0) + Math.round(sessionVol),
        },
      },
    });
    await addXp('Health', `Arise Quest: ${dailyQuest.questTitle}`, xpAward);
    await appendExecutionLog({
      id: `arise-${todayStr}`,
      task_id: `arise-${todayStr}`,
      task_title: `Arise: ${dailyQuest.questTitle}`,
      title: `Arise: ${dailyQuest.questTitle} (${completedSets}/${totalSets} sets)`,
      pillar: 'Health',
      date: todayStr,
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
      duration_spent_mins: dailyQuest.estimatedMinutes,
      xp_earned: xpAward,
      status: 'completed',
    });
    syncHabitFromExternal(uid, /workout|arise|training|mobility|strength|exercise|quest/i, todayStr, 'Health', 'arise_workout');
    await incrementMatchingTargetMilestone('Health', /arise|workout|exercise|quest/i, 1, state.settings, updateProfile, undefined, uid);
    toast.success(`⚔️ ${dailyQuest.questTitle} Cleared! +${xpAward} Body XP`);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[220] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5">
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 14 }}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#0b101b] border border-sky-400/35 shadow-[0_0_50px_rgba(56,189,248,0.2)] p-5 sm:p-6 space-y-5"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-sky-500/20 border border-sky-400/40 text-sky-300 flex items-center gap-1">
                    <Dumbbell size={11} /> ARISE 2.0 QUEST
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center gap-1">
                    <Flame size={11} /> {triggerLabel}
                  </span>
                </div>
                <h3 className="text-xl font-black text-white">{dailyQuest.questTitle}</h3>
                <p className="text-xs text-textMuted">
                  {dailyQuest.subtitle} · ~{dailyQuest.estimatedMinutes}m · {completedSets}/{totalSets} sets ({progressPct}%)
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-textMuted hover:text-white"
                title="Minimize"
              >
                <X size={18} />
              </button>
            </div>

            {/* Rest countdown bar */}
            {restSecondsLeft > 0 && (
              <div className="p-3 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-between text-xs">
                <span className="font-bold text-purple-200 flex items-center gap-2">
                  <Timer size={14} className="text-purple-400 animate-pulse" />
                  Rest Timer Running
                </span>
                <span className="font-mono font-black text-purple-300 text-sm">
                  00:{String(restSecondsLeft).padStart(2, '0')}
                </span>
              </div>
            )}

            {/* Progress Bar */}
            <div className="h-2 bg-black/50 rounded-full overflow-hidden border border-white/5">
              <div
                className="h-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Exercise Checklist */}
            <div className="space-y-3">
              {dailyQuest.exercises.map(ex => {
                const arr = dailyState.setsDone[ex.id] || Array(ex.sets).fill(false);
                const doneCount = arr.slice(0, ex.sets).filter(Boolean).length;
                const allDone = doneCount >= ex.sets;
                const prev = lastWeights[ex.id];
                return (
                  <div
                    key={ex.id}
                    className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      allDone ? 'bg-emerald-500/10 border-emerald-500/35' : 'bg-white/[0.03] border-white/10'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <MuscleDiagramBadge muscleGroup={ex.muscleGroup} size={42} />
                      <div>
                        <h4 className={`text-sm font-black ${allDone ? 'text-emerald-300 line-through' : 'text-white'}`}>
                          {ex.name}
                        </h4>
                        <p className="text-[11px] text-sky-300 font-bold">
                          {ex.sets} sets × {ex.repsPerSet} reps · {ex.muscleGroup}
                        </p>
                        {prev && (
                          <p className="text-[10px] text-emerald-400 flex items-center gap-1 mt-0.5">
                            <TrendingUp size={10} /> Last: {prev.weightKg}kg × {prev.reps} reps
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {Array.from({ length: ex.sets }).map((_, idx) => {
                        const checked = !!arr[idx];
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleToggleSet(ex.id, ex.sets, idx, ex.repsPerSet)}
                            className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase border transition-all ${
                              checked
                                ? 'bg-emerald-500 text-black border-emerald-400'
                                : 'bg-white/5 hover:bg-sky-500/20 text-textMuted border-white/10 hover:border-sky-400'
                            }`}
                          >
                            {checked ? `S${idx + 1} ✓` : `S${idx + 1}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Actions */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={handleClaimFromPopup}
                disabled={dailyState.questClaimed}
                className={`flex-1 py-3 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 ${
                  dailyState.questClaimed
                    ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 cursor-default'
                    : 'bg-gradient-to-r from-sky-500 to-emerald-500 text-black shadow-lg shadow-sky-500/20'
                }`}
              >
                {dailyState.questClaimed ? (
                  <>
                    <ShieldCheck size={15} /> Quest Claimed Today
                  </>
                ) : (
                  <>
                    <Trophy size={15} /> Complete Quest (+{dailyQuest.baseXp} Body XP)
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onOpenFullArise) onOpenFullArise();
                  else {
                    window.location.hash = 'arise';
                    window.dispatchEvent(new CustomEvent('quantum_navigate', { detail: 'arise' }));
                  }
                }}
                className="px-4 py-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-black uppercase tracking-wider text-sky-300 flex items-center justify-center gap-1.5"
              >
                <span>Open Arise Forge</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
