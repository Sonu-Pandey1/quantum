import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Flame, AlertTriangle, Check, Play, Pause, RotateCcw,
  Timer, Search, Ban, SlidersHorizontal, Dumbbell, Apple,
  Droplets, Scale, Sparkles, ChevronRight, Award, X
} from 'lucide-react';
import {
  ARISE_EXERCISES,
  ARISE_PROGRAMS,
  ARISE_MEAL_SLOTS,
  DEFAULT_ARISE_PROFILE,
  buildAriseDailyQuest,
  calculateNutritionTargets,
  type AriseBodyProfile,
  type MuscleGroup,
} from '../lib/ariseData';
import { getHunterRankInfo } from '../lib/progression';
import { audio } from '../lib/audio';
import { getLocalDateString } from '../lib/utils';
import toast from 'react-hot-toast';

export type AriseSubTab = 'quest' | 'nutrition' | 'library';

interface AriseBodyModuleProps {
  subTab: AriseSubTab;
  uid: string;
  bodyLevel: number;
  streak: number;
  isRelaxMode: boolean;
  savedProfile?: Partial<AriseBodyProfile>;
  savedExcludedIds?: string[];
  savedQuestCount?: number;
  onSaveProfile: (profile: AriseBodyProfile, extra?: { excludedExerciseIds?: string[] }) => Promise<void>;
  onCompleteQuest: (payload: {
    questTitle: string;
    durationMins: number;
    setsCompleted: number;
    totalSets: number;
    xpAward: number;
  }) => Promise<void>;
  onLogNutritionCheck: (slotTitle: string, xpAward: number) => Promise<void>;
}

export function AriseBodyModule({
  subTab,
  uid,
  bodyLevel,
  streak,
  isRelaxMode,
  savedProfile,
  savedExcludedIds = [],
  savedQuestCount = 0,
  onSaveProfile,
  onCompleteQuest,
  onLogNutritionCheck,
}: AriseBodyModuleProps) {
  const todayStr = getLocalDateString();
  const [profile, setProfile] = useState<AriseBodyProfile>({
    ...DEFAULT_ARISE_PROFILE,
    ...(savedProfile || {}),
  });

  useEffect(() => {
    if (savedProfile && Object.keys(savedProfile).length > 0) {
      setProfile(prev => ({ ...prev, ...savedProfile }));
    }
  }, [savedProfile]);

  const [excludedIds, setExcludedIds] = useState<string[]>(savedExcludedIds);
  useEffect(() => {
    setExcludedIds(savedExcludedIds);
  }, [savedExcludedIds]);

  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editDraft, setEditDraft] = useState<AriseBodyProfile>(profile);

  // Daily split index (defaults to cycle by day-of-year, overridable via program card)
  const [selectedProgramIdx, setSelectedProgramIdx] = useState<number>(() => new Date().getDay() % ARISE_PROGRAMS.length);

  const dailyQuest = useMemo(
    () => buildAriseDailyQuest(profile, bodyLevel, isRelaxMode, selectedProgramIdx, excludedIds),
    [profile, bodyLevel, isRelaxMode, selectedProgramIdx, excludedIds]
  );

  // Track sets checked off today per exercise (`{ [exId]: numberOfSetsDone }`)
  const setsKey = `quantum_arise_sets_${uid}_${todayStr}`;
  const mealsKey = `quantum_arise_meals_${uid}_${todayStr}`;
  const doneQuestKey = `quantum_arise_quest_done_${uid}_${todayStr}`;

  const [setsDone, setSetsDone] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(setsKey);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  });
  const [mealsDone, setMealsDone] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(mealsKey);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  });
  const [questClaimedToday, setQuestClaimedToday] = useState<boolean>(() => localStorage.getItem(doneQuestKey) === 'true');
  const [completingQuest, setCompletingQuest] = useState(false);

  useEffect(() => {
    try { localStorage.setItem(setsKey, JSON.stringify(setsDone)); } catch {}
  }, [setsDone, setsKey]);

  useEffect(() => {
    try { localStorage.setItem(mealsKey, JSON.stringify(mealsDone)); } catch {}
  }, [mealsDone, mealsKey]);

  // Built-in Rest Timer (45s / 60s / 90s)
  const [restDuration, setRestDuration] = useState(90);
  const [restRemaining, setRestRemaining] = useState(0);
  const [restRunning, setRestRunning] = useState(false);

  useEffect(() => {
    if (!restRunning) return;
    if (restRemaining <= 0) {
      setRestRunning(false);
      audio.playSuccess();
      toast.success('⏱️ Rest Complete — Start Next Set!');
      return;
    }
    const id = setInterval(() => {
      setRestRemaining(prev => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [restRunning, restRemaining]);

  const startRest = (secs = restDuration) => {
    setRestDuration(secs);
    setRestRemaining(secs);
    setRestRunning(true);
    audio.playClick();
  };

  // Exercise Library filters
  const [libSearch, setLibSearch] = useState('');
  const [libGroup, setLibGroup] = useState<MuscleGroup>('All');

  const totalTargetSets = dailyQuest.exercises.reduce((s, e) => s + e.sets, 0);
  const totalCompletedSets = dailyQuest.exercises.reduce((s, e) => s + Math.min(e.sets, setsDone[e.id] || 0), 0);
  const questProgressPct = totalTargetSets > 0 ? Math.round((totalCompletedSets / totalTargetSets) * 100) : 0;

  const nutrition = useMemo(() => calculateNutritionTargets(profile), [profile]);
  const hunterInfo = getHunterRankInfo(bodyLevel);

  const handleToggleExerciseSet = (exId: string, maxSets: number) => {
    audio.playClick();
    const cur = setsDone[exId] || 0;
    const next = cur >= maxSets ? 0 : cur + 1;
    setSetsDone(prev => ({ ...prev, [exId]: next }));
    if (next > cur && next < maxSets) {
      startRest(restDuration);
    }
  };

  const handleCompleteDailyQuest = async () => {
    if (questClaimedToday) {
      toast('Today’s Arise Quest is already completed!');
      return;
    }
    if (totalCompletedSets === 0) {
      toast.error('Complete at least 1 set before claiming Daily Quest XP.');
      return;
    }
    setCompletingQuest(true);
    try {
      const ratio = Math.min(1, totalCompletedSets / Math.max(1, totalTargetSets));
      const proportionalXp = Math.max(10, Math.round(dailyQuest.baseXp * ratio));
      const actualMins = Math.max(10, Math.round(dailyQuest.estimatedMinutes * ratio));
      await onCompleteQuest({
        questTitle: dailyQuest.questTitle,
        durationMins: actualMins,
        setsCompleted: totalCompletedSets,
        totalSets: totalTargetSets,
        xpAward: proportionalXp,
      });
      localStorage.setItem(doneQuestKey, 'true');
      setQuestClaimedToday(true);
    } finally {
      setCompletingQuest(false);
    }
  };

  const handleToggleMeal = async (slotId: string, slotLabel: string) => {
    if (mealsDone[slotId]) return;
    audio.playClick();
    setMealsDone(prev => ({ ...prev, [slotId]: true }));
    await onLogNutritionCheck(slotLabel, 10);
  };

  const handleToggleExclude = async (exId: string) => {
    audio.playClick();
    const exists = excludedIds.includes(exId);
    const next = exists ? excludedIds.filter(id => id !== exId) : [...excludedIds, exId];
    setExcludedIds(next);
    await onSaveProfile(profile, { excludedExerciseIds: next });
    toast.success(exists ? 'Restored exercise to active pool' : 'Excluded from generated workouts');
  };

  const filteredLibrary = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return ARISE_EXERCISES.filter(ex => {
      const isExcl = excludedIds.includes(ex.id);
      if (libGroup === 'Excluded') {
        if (!isExcl) return false;
      } else if (libGroup !== 'All') {
        if (ex.muscleGroup !== libGroup) return false;
      }
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.subTargets.toLowerCase().includes(q) ||
        ex.muscleGroup.toLowerCase().includes(q)
      );
    });
  }, [libSearch, libGroup, excludedIds]);

  const bmiTickPos = Math.min(100, Math.max(0, ((nutrition.bmi - 14) / 22) * 100));

  return (
    <div className="space-y-6">
      {/* Top Hunter Strip + Edit Biometrics Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white/[0.02] border border-white/10 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 border border-blue-400/40 flex items-center justify-center font-black text-lg text-blue-300 shadow-[0_0_20px_rgba(59,130,246,0.2)]">
            {hunterInfo.hunterGrade}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-textMain">{hunterInfo.hunterTitle}</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                <Flame size={10} /> {streak}d Streak
              </span>
            </div>
            <p className="text-[11px] text-textMuted mt-0.5">
              {profile.weightKg}kg → {profile.targetWeightKg}kg · {profile.goal} · {profile.equipment} ({savedQuestCount} quests logged)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => { setEditDraft(profile); setShowEditProfile(true); audio.playClick(); }}
          className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-primary/15 border border-white/10 hover:border-primary/30 text-xs font-bold text-textMain transition-all"
        >
          <SlidersHorizontal size={14} className="text-primary" />
          <span>Edit Hunter Profile</span>
        </button>
      </div>

      {/* ─── SUBTAB 1: DAILY QUEST & TRAINING SPLIT ─── */}
      {subTab === 'quest' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Solo Leveling Blue Quest Card */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="lg:col-span-2 rounded-3xl p-6 md:p-8 bg-gradient-to-b from-[#06132b] via-[#050b18] to-[#04070f] border-2 border-blue-500/50 shadow-[0_0_40px_rgba(59,130,246,0.18)] space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-400/20 pb-4">
              <div>
                <div className="flex items-center gap-2 text-blue-400 font-black uppercase tracking-[0.2em] text-xs">
                  <Sparkles size={15} />
                  <span>ARISE DAILY QUEST INFO</span>
                </div>
                <h2 className="text-xl md:text-2xl font-black text-white mt-1 underline decoration-blue-400/60 underline-offset-4">
                  {dailyQuest.questTitle}
                </h2>
                <p className="text-xs text-blue-200/70 mt-1">{dailyQuest.subtitle}</p>
              </div>
              <div className="text-right shrink-0">
                <div className="text-2xl font-black font-mono text-blue-300">{questProgressPct}%</div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-blue-200/60">
                  {totalCompletedSets}/{totalTargetSets} Sets Done
                </div>
              </div>
            </div>

            {/* Exercise Goal List */}
            <div className="space-y-3">
              {dailyQuest.exercises.map(ex => {
                const done = Math.min(ex.sets, setsDone[ex.id] || 0);
                const repsDone = done * ex.repsPerSet;
                const isComplete = done >= ex.sets;
                return (
                  <div
                    key={ex.id}
                    className={`p-4 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isComplete
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : 'bg-white/[0.03] border-white/10 hover:border-blue-400/40'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`font-black text-sm uppercase tracking-wide ${isComplete ? 'text-emerald-300 line-through' : 'text-white'}`}>
                          {ex.name}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 font-semibold">
                          {ex.subTargets}
                        </span>
                      </div>
                      <p className="text-[11px] text-white/60">{ex.cue}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-xs font-black text-blue-200">
                        [{repsDone}/{ex.totalTargetReps}] · {done}/{ex.sets} Sets
                      </span>
                      <button
                        type="button"
                        onClick={() => handleToggleExerciseSet(ex.id, ex.sets)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                          isComplete
                            ? 'bg-emerald-500 text-black'
                            : 'bg-blue-500/20 hover:bg-blue-500/35 text-blue-200 border border-blue-400/40'
                        }`}
                      >
                        <Check size={14} />
                        {isComplete ? 'Done' : '+1 Set'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Penalty Warning + Action Footer */}
            <div className="pt-2 space-y-4">
              {!questClaimedToday && (
                <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center gap-3">
                  <AlertTriangle size={18} className="text-red-400 shrink-0" />
                  <p className="text-xs text-red-200/90">
                    <span className="font-black text-red-400">WARNING — </span>
                    Failure to finish at least half your daily target risks losing your execution streak shield or incurring decay.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-mono text-blue-200/70">
                  Est. {dailyQuest.estimatedMinutes}m · Proportional Reward up to +{dailyQuest.baseXp} Body XP
                </span>
                <button
                  type="button"
                  disabled={questClaimedToday || completingQuest || totalCompletedSets === 0}
                  onClick={handleCompleteDailyQuest}
                  className={`px-5 py-3 rounded-2xl font-black text-xs uppercase tracking-widest transition-all flex items-center gap-2 ${
                    questClaimedToday
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 cursor-default'
                      : totalCompletedSets > 0
                        ? 'bg-blue-500 hover:bg-blue-400 text-black shadow-[0_0_25px_rgba(59,130,246,0.4)] cursor-pointer'
                        : 'bg-white/10 text-white/40 cursor-not-allowed'
                  }`}
                >
                  <Award size={16} />
                  {questClaimedToday ? 'Quest Cleared Today' : 'Complete Quest & Claim XP'}
                </button>
              </div>
            </div>
          </motion.div>

          {/* Right Column: Live Rest Timer + Rank Split Switcher */}
          <div className="space-y-6">
            {/* Rest Countdown Widget */}
            <div className="glass-panel p-6 rounded-3xl border border-white/10 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Timer size={18} className="text-cyan-400" />
                  <h3 className="text-sm font-black uppercase tracking-wider text-textMain">Set Rest Timer</h3>
                </div>
                <span className="text-[10px] font-mono text-textMuted">{restDuration}s Target</span>
              </div>

              <div className="text-center py-4 rounded-2xl bg-black/40 border border-white/10">
                <div className="text-4xl font-black font-mono text-cyan-300">
                  {String(Math.floor(restRemaining / 60)).padStart(2, '0')}:
                  {String(restRemaining % 60).padStart(2, '0')}
                </div>
                <p className="text-[10px] uppercase tracking-widest text-textMuted mt-1">
                  {restRunning ? 'Recovering ATP · Breathe Deep' : 'Tap a preset or +1 Set'}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {[45, 60, 90].map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => startRest(s)}
                    className={`py-2 rounded-xl text-xs font-bold border transition-all ${
                      restDuration === s && restRunning
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                        : 'bg-white/5 border-white/10 text-textMuted hover:text-white'
                    }`}
                  >
                    {s}s
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (restRemaining === 0) startRest(restDuration);
                    else setRestRunning(!restRunning);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/30 text-cyan-300 text-xs font-black uppercase flex items-center justify-center gap-1.5"
                >
                  {restRunning ? <Pause size={14} /> : <Play size={14} />}
                  {restRunning ? 'Pause' : 'Start'}
                </button>
                <button
                  type="button"
                  onClick={() => { setRestRunning(false); setRestRemaining(0); }}
                  className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-textMuted hover:text-white text-xs font-bold"
                  title="Reset timer"
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            </div>

            {/* Training Rank Split Picker */}
            <div className="glass-panel p-6 rounded-3xl border border-white/10 space-y-3">
              <div className="flex items-center gap-2">
                <Dumbbell size={17} className="text-emerald-400" />
                <h3 className="text-sm font-black uppercase tracking-wider text-textMain">Training Splits (E → S Rank)</h3>
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {ARISE_PROGRAMS.map((prog, idx) => {
                  const active = selectedProgramIdx === idx;
                  return (
                    <button
                      key={prog.id}
                      type="button"
                      onClick={() => { setSelectedProgramIdx(idx); audio.playClick(); }}
                      className={`w-full text-left p-3 rounded-2xl border transition-all flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-textMain'
                          : 'bg-white/[0.02] border-white/10 text-textMuted hover:border-white/25'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-white/10 text-primary">
                            {prog.rank}-RANK
                          </span>
                          <span className="text-xs font-bold text-textMain truncate">{prog.name}</span>
                        </div>
                        <p className="text-[10px] opacity-70 truncate mt-0.5">{prog.splitDesc}</p>
                      </div>
                      <ChevronRight size={14} className="shrink-0 opacity-60" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── SUBTAB 2: NUTRITION & BMI PLAN ─── */}
      {subTab === 'nutrition' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Calories + Macros */}
            <div className="glass-panel p-6 rounded-3xl border border-white/10 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Flame size={18} className="text-orange-400" />
                  <h3 className="text-sm font-black uppercase tracking-wider text-textMain">Daily Calorie & Macro Goal</h3>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                  {profile.goal}
                </span>
              </div>

              <div className="p-5 rounded-2xl bg-black/40 border border-white/10 text-center">
                <div className="text-3xl font-black text-white font-mono">
                  {nutrition.calories.toLocaleString()} kcal
                </div>
                <p className="text-[11px] text-textMuted mt-1">per day · tailored to {profile.weightKg}kg / {profile.activityLevel}</p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/20">
                  <div className="text-[10px] font-black text-red-300 uppercase">Protein</div>
                  <div className="text-lg font-black text-white font-mono mt-0.5">{nutrition.proteinG}g</div>
                </div>
                <div className="p-3 rounded-2xl bg-blue-500/10 border border-blue-500/20">
                  <div className="text-[10px] font-black text-blue-300 uppercase">Carbs</div>
                  <div className="text-lg font-black text-white font-mono mt-0.5">{nutrition.carbsG}g</div>
                </div>
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                  <div className="text-[10px] font-black text-amber-300 uppercase">Fats</div>
                  <div className="text-lg font-black text-white font-mono mt-0.5">{nutrition.fatG}g</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center gap-2.5">
                  <Droplets size={18} className="text-cyan-400 shrink-0" />
                  <div>
                    <div className="text-sm font-black text-white font-mono">{nutrition.waterCups} cups</div>
                    <div className="text-[10px] text-textMuted">{nutrition.waterLiters}L Water Goal</div>
                  </div>
                </div>
                <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center gap-2.5">
                  <Timer size={18} className="text-primary shrink-0" />
                  <div>
                    <div className="text-sm font-black text-white font-mono">{nutrition.workoutMins}m / {nutrition.restMinutes}m</div>
                    <div className="text-[10px] text-textMuted">Workout · Set Rest</div>
                  </div>
                </div>
              </div>
            </div>

            {/* BMI Index + Target Trajectory + System Advice */}
            <div className="glass-panel p-6 rounded-3xl border border-white/10 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Scale size={18} className="text-blue-400" />
                  <h3 className="text-sm font-black uppercase tracking-wider text-textMain">BMI & Weight Target</h3>
                </div>
                <span className={`text-xs font-black ${
                  nutrition.bmiCategory === 'Normal' ? 'text-emerald-400' : nutrition.bmiCategory === 'Overweight' ? 'text-amber-400' : 'text-red-400'
                }`}>
                  {nutrition.bmiCategory}
                </span>
              </div>

              <div>
                <div className="text-4xl font-black font-mono text-white">{nutrition.bmi}</div>
                <div className="relative mt-4 h-4 rounded-full bg-gradient-to-r from-sky-500 via-emerald-500 via-60% to-rose-500 overflow-hidden">
                  <div
                    className="absolute top-0 bottom-0 w-1.5 bg-white shadow-[0_0_8px_#fff]"
                    style={{ left: `calc(${bmiTickPos}% - 3px)` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] text-textMuted font-bold mt-1.5">
                  <span>Underweight (&lt;18.5)</span>
                  <span>Normal (18.5-24.9)</span>
                  <span>25+</span>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-black text-textMuted">Target Weight Delta</span>
                  <div className="text-base font-black text-white font-mono mt-0.5">
                    {profile.weightKg} kg → {profile.targetWeightKg} kg
                  </div>
                </div>
                <span className="text-xs font-black px-2.5 py-1 rounded-xl bg-primary/15 text-primary font-mono">
                  {(profile.targetWeightKg - profile.weightKg) > 0 ? '+' : ''}
                  {(profile.targetWeightKg - profile.weightKg).toFixed(1)} kg
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-emerald-500/[0.05] border border-emerald-500/20 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-black text-emerald-300 uppercase">
                  <Sparkles size={14} /> System Nutrition Advice
                </div>
                <p className="text-[11px] text-textMuted leading-relaxed">
                  Hit protein consistently ({nutrition.proteinG}g/day) to preserve lean mass while progressing compound lifts. Optional high-evidence support: Whey Protein, Creatine Monohydrate (5g/day), &amp; Electrolytes.
                </p>
              </div>
            </div>

            {/* Daily Structured Meal Plan Checklist */}
            <div className="glass-panel p-6 rounded-3xl border border-white/10 space-y-4">
              <div className="flex items-center gap-2">
                <Apple size={18} className="text-amber-400" />
                <h3 className="text-sm font-black uppercase tracking-wider text-textMain">Daily Meal Checklist</h3>
              </div>

              <div className="space-y-2.5">
                {ARISE_MEAL_SLOTS.map(meal => {
                  const checked = Boolean(mealsDone[meal.id]);
                  return (
                    <button
                      key={meal.id}
                      type="button"
                      onClick={() => handleToggleMeal(meal.id, meal.slot)}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                        checked
                          ? 'bg-emerald-500/10 border-emerald-500/35'
                          : 'bg-white/[0.02] border-white/10 hover:border-amber-400/35'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-black text-textMain">{meal.slot}</span>
                          <span className="text-[10px] font-mono text-amber-300/90">{meal.time}</span>
                        </div>
                        <p className="text-[10px] font-bold text-emerald-400 mt-0.5">{meal.proteinFocus}</p>
                        <p className="text-[11px] text-textMuted mt-0.5 leading-snug">{meal.suggestion}</p>
                      </div>
                      <span className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border ${
                        checked ? 'bg-emerald-500 border-emerald-400 text-black' : 'border-white/20 text-white/30'
                      }`}>
                        <Check size={14} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── SUBTAB 3: ARISE EXERCISE LIBRARY ─── */}
      {subTab === 'library' && (
        <div className="glass-panel p-6 rounded-3xl border border-white/10 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-black uppercase tracking-tight text-textMain">ARISE EXERCISE LIBRARY</h3>
              <p className="text-xs text-textMuted">Filter by muscle group or exclude exercises you want swapped out of workouts.</p>
            </div>
            <div className="relative w-full md:w-72">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-textMuted" />
              <input
                type="text"
                value={libSearch}
                onChange={e => setLibSearch(e.target.value)}
                placeholder="Search exercise..."
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain focus:border-primary outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(['All', 'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Abs', 'Excluded'] as MuscleGroup[]).map(g => (
              <button
                key={g}
                type="button"
                onClick={() => { setLibGroup(g); audio.playClick(); }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
                  libGroup === g
                    ? 'bg-white text-black'
                    : 'bg-white/5 text-textMuted hover:text-white border border-white/10'
                }`}
              >
                {g}{g === 'Excluded' ? ` (${excludedIds.length})` : ''}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[520px] overflow-y-auto pr-1">
            {filteredLibrary.map(ex => {
              const isExcl = excludedIds.includes(ex.id);
              return (
                <div
                  key={ex.id}
                  className={`p-4 rounded-2xl border flex items-start justify-between gap-3 ${
                    isExcl
                      ? 'bg-red-500/5 border-red-500/25 opacity-75'
                      : 'bg-white/[0.02] border-white/10'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-textMain">{ex.name}</span>
                      <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-white/10 text-textMuted">
                        {ex.equipment}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-blue-400">{ex.subTargets}</p>
                    <p className="text-[11px] text-textMuted leading-snug">{ex.cue}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleExclude(ex.id)}
                    title={isExcl ? 'Restore exercise' : 'Exclude from workouts'}
                    className={`p-2 rounded-xl border text-xs shrink-0 transition-all ${
                      isExcl
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-textMuted hover:text-red-400 hover:border-red-400/30'
                    }`}
                  >
                    <Ban size={14} />
                  </button>
                </div>
              );
            })}
            {filteredLibrary.length === 0 && (
              <div className="col-span-full text-center py-12 text-xs text-textMuted border border-dashed border-white/10 rounded-2xl">
                No exercises match this filter.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ─── EDIT HUNTER PROFILE MODAL ─── */}
      <AnimatePresence>
        {showEditProfile && (
          <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-lg bg-[#0d1018] border border-white/15 rounded-3xl p-6 space-y-5 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-lg font-black uppercase text-textMain">Edit Arise Body Profile</h3>
                <button type="button" onClick={() => setShowEditProfile(false)} className="p-1.5 rounded-lg bg-white/5 text-textMuted hover:text-white">
                  <X size={18} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Gender</label>
                  <select
                    value={editDraft.gender}
                    onChange={e => setEditDraft({ ...editDraft, gender: e.target.value as 'Male' | 'Female' })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Age</label>
                  <input
                    type="number"
                    value={editDraft.age}
                    onChange={e => setEditDraft({ ...editDraft, age: Number(e.target.value) || 26 })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Height (cm)</label>
                  <input
                    type="number"
                    value={editDraft.heightCm}
                    onChange={e => setEditDraft({ ...editDraft, heightCm: Number(e.target.value) || 175 })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Current Weight (kg)</label>
                  <input
                    type="number"
                    step={0.1}
                    value={editDraft.weightKg}
                    onChange={e => setEditDraft({ ...editDraft, weightKg: Number(e.target.value) || 75 })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Target Weight (kg)</label>
                  <input
                    type="number"
                    step={0.1}
                    value={editDraft.targetWeightKg}
                    onChange={e => setEditDraft({ ...editDraft, targetWeightKg: Number(e.target.value) || 70 })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Goal</label>
                  <select
                    value={editDraft.goal}
                    onChange={e => setEditDraft({ ...editDraft, goal: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain"
                  >
                    <option value="Build Muscle">Build Muscle</option>
                    <option value="Lose Fat">Lose Fat</option>
                    <option value="Recomp">Recomp</option>
                    <option value="Maintain">Maintain</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Equipment</label>
                  <select
                    value={editDraft.equipment}
                    onChange={e => setEditDraft({ ...editDraft, equipment: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain"
                  >
                    <option value="Full gym">Full gym</option>
                    <option value="Home / Dumbbells">Home / Dumbbells</option>
                    <option value="Bodyweight Only">Bodyweight Only</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Activity Level</label>
                  <select
                    value={editDraft.activityLevel}
                    onChange={e => setEditDraft({ ...editDraft, activityLevel: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-textMain"
                  >
                    <option value="Sedentary">Sedentary</option>
                    <option value="Lightly Active">Lightly Active</option>
                    <option value="Moderately Active">Moderately Active</option>
                    <option value="Very Active">Very Active</option>
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={async () => {
                  setProfile(editDraft);
                  await onSaveProfile(editDraft);
                  setShowEditProfile(false);
                  toast.success('Body Profile & Nutrition Plan updated!');
                }}
                className="w-full py-3 rounded-2xl bg-primary text-white text-xs font-black uppercase tracking-widest hover:scale-[1.01] transition-all"
              >
                Save & Recalculate Targets
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
