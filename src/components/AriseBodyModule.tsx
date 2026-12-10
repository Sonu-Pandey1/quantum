import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Dumbbell, Flame, Trophy, Timer, Play, Pause, RotateCcw,
  CheckCircle2, Circle, Apple, Droplets, Scale,
  Search, Sliders, X, ShieldCheck, Plus,
  RefreshCw, TrendingUp, AlertTriangle, Calendar
} from 'lucide-react';
import toast from 'react-hot-toast';
import { audio } from '../lib/audio';
import { getLocalDateString } from '../lib/utils';
import { MuscleDiagramBadge } from './MuscleDiagramBadge';
import {
  ARISE_EXERCISES,
  ARISE_PROGRAMS,
  DEFAULT_ARISE_PROFILE,
  DEFAULT_EXCLUDED_EXERCISE_IDS,
  buildAriseDailyQuest,
  calculateNutritionTargets,
  getMealsForDiet,
  type AriseBodyProfile,
  type AriseProgramTemplate,
  type DietPreference,
  type MuscleGroup,
  type AriseWorkoutSessionRecord,
  type AriseWorkoutExerciseRecord,
  recalculateWorkoutSessionTotals,
} from '../lib/ariseData';

export interface AriseSetLogEntry {
  weightKg: number;
  reps: number;
}

export interface AriseDailyCloudState {
  date: string;
  setsDone: Record<string, boolean[]>;
  setLogs: Record<string, AriseSetLogEntry[]>;
  mealsDone: Record<string, boolean>;
  waterCupsDone: number;
  questClaimed: boolean;
  programId?: string;
}

export interface AriseLastWeightEntry {
  weightKg: number;
  reps: number;
  date: string;
}

interface AriseBodyModuleProps {
  subTab: 'quest' | 'nutrition' | 'library' | 'history';
  uid: string;
  bodyLevel: number;
  streak: number;
  isRelaxMode: boolean;
  savedProfile?: Partial<AriseBodyProfile>;
  savedExcludedIds?: string[];
  savedQuestCount?: number;
  savedDailyState?: AriseDailyCloudState;
  savedCompletedDates?: string[];
  savedLastWeights?: Record<string, AriseLastWeightEntry>;
  savedCustomPrograms?: AriseProgramTemplate[];
  savedAriseStats?: { totalAriseWorkouts?: number; totalVolumeKg?: number };
  savedBioWaterLiters?: number;
  savedWeightHistory?: { date: string; weightKg: number }[];
  savedWorkoutHistory?: AriseWorkoutSessionRecord[];
  onSyncAriseState?: (patch: {
    ariseDailyState?: AriseDailyCloudState;
    ariseCompletedDates?: string[];
    ariseLastWeights?: Record<string, AriseLastWeightEntry>;
    ariseCustomPrograms?: AriseProgramTemplate[];
    ariseExcludedExercises?: string[];
    ariseStats?: { totalAriseWorkouts: number; totalVolumeKg: number };
    ariseWorkoutHistory?: AriseWorkoutSessionRecord[];
  }) => Promise<void> | void;
  onSaveProfile: (profile: AriseBodyProfile, excludedIds?: string[]) => Promise<void> | void;
  onCompleteQuest: (payload: {
    questTitle: string;
    durationMins: number;
    setsCompleted: number;
    totalSets: number;
    totalVolumeKg?: number;
    xpAward: number;
  }) => Promise<void> | void;
  onLogNutritionCheck: (slotTitle: string, xpAward: number) => Promise<void> | void;
  onQuickWaterCup?: (litersAdded: number) => Promise<void> | void;
}

function getTrainingRankBadge(level: number): { rank: string; color: string; bg: string } {
  if (level >= 60) return { rank: 'S-RANK', color: 'text-amber-300', bg: 'bg-amber-500/20 border-amber-400/40' };
  if (level >= 40) return { rank: 'A-RANK', color: 'text-purple-300', bg: 'bg-purple-500/20 border-purple-400/40' };
  if (level >= 25) return { rank: 'B-RANK', color: 'text-sky-300', bg: 'bg-sky-500/20 border-sky-400/40' };
  if (level >= 15) return { rank: 'C-RANK', color: 'text-emerald-300', bg: 'bg-emerald-500/20 border-emerald-400/40' };
  if (level >= 7) return { rank: 'D-RANK', color: 'text-cyan-300', bg: 'bg-cyan-500/20 border-cyan-400/40' };
  return { rank: 'E-RANK', color: 'text-zinc-300', bg: 'bg-zinc-500/20 border-zinc-400/40' };
}

function formatCountdownToMidnight(): string {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(23, 59, 59, 999);
  const diffSec = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AriseBodyModule: React.FC<AriseBodyModuleProps> = ({
  subTab,
  uid,
  bodyLevel,
  streak,
  isRelaxMode,
  savedProfile,
  savedExcludedIds,
  savedQuestCount = 0,
  savedDailyState,
  savedCompletedDates = [],
  savedLastWeights = {},
  savedCustomPrograms = [],
  savedAriseStats,
  savedBioWaterLiters = 0,
  savedWeightHistory = [],
  savedWorkoutHistory = [],
  onSyncAriseState,
  onSaveProfile,
  onCompleteQuest,
  onLogNutritionCheck,
  onQuickWaterCup,
}) => {
  const todayStr = getLocalDateString();
  const dailyStorageKey = `quantum_arise_daily_${uid}_${todayStr}`;

  const profile: AriseBodyProfile = useMemo(
    () => ({ ...DEFAULT_ARISE_PROFILE, ...(savedProfile || {}) }),
    [savedProfile]
  );

  const effectiveExcludedIds = useMemo(
    () => (Array.isArray(savedExcludedIds) && savedExcludedIds.length > 0 ? savedExcludedIds : DEFAULT_EXCLUDED_EXERCISE_IDS),
    [savedExcludedIds]
  );

  // Build 7-day rolling calendar strip ending today
  const weekStrip = useMemo(() => {
    const days: { dateStr: string; dayNum: number; label: string; isToday: boolean; completed: boolean }[] = [];
    const doneSet = new Set(savedCompletedDates);
    const now = new Date();
    for (let offset = -6; offset <= 0; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const ds = getLocalDateString(d);
      days.push({
        dateStr: ds,
        dayNum: d.getDate(),
        label: d.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2),
        isToday: offset === 0,
        completed: doneSet.has(ds),
      });
    }
    return days;
  }, [savedCompletedDates]);

  const [countdown, setCountdown] = useState<string>(() => formatCountdownToMidnight());
  useEffect(() => {
    const id = window.setInterval(() => setCountdown(formatCountdownToMidnight()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const allPrograms = useMemo(
    () => [...ARISE_PROGRAMS, ...(Array.isArray(savedCustomPrograms) ? savedCustomPrograms : [])],
    [savedCustomPrograms]
  );

  const readInitialDaily = (): AriseDailyCloudState => {
    if (savedDailyState && savedDailyState.date === todayStr) {
      return {
        date: todayStr,
        setsDone: savedDailyState.setsDone || {},
        setLogs: savedDailyState.setLogs || {},
        mealsDone: savedDailyState.mealsDone || {},
        waterCupsDone: Number(savedDailyState.waterCupsDone) || 0,
        questClaimed: !!savedDailyState.questClaimed,
        programId: savedDailyState.programId,
      };
    }
    try {
      const raw = localStorage.getItem(dailyStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          date: todayStr,
          setsDone: parsed.setsDone || {},
          setLogs: parsed.setLogs || {},
          mealsDone: parsed.mealsDone || {},
          waterCupsDone: Number(parsed.waterCupsDone) || 0,
          questClaimed: !!parsed.questClaimed,
          programId: parsed.programId,
        };
      }
    } catch {}
    return {
      date: todayStr,
      setsDone: {},
      setLogs: {},
      mealsDone: {},
      waterCupsDone: 0,
      questClaimed: false,
    };
  };

  const [dailyState, setDailyState] = useState<AriseDailyCloudState>(readInitialDaily);
  const [lastWeights, setLastWeights] = useState<Record<string, AriseLastWeightEntry>>(savedLastWeights || {});

  useEffect(() => {
    if (savedDailyState && savedDailyState.date === todayStr) {
      const nextSerialized = JSON.stringify(savedDailyState);
      setDailyState(prev => (JSON.stringify(prev) === nextSerialized ? prev : { ...savedDailyState }));
      localStorage.setItem(dailyStorageKey, nextSerialized);
    }
  }, [savedDailyState, todayStr, dailyStorageKey]);

  useEffect(() => {
    if (savedLastWeights && Object.keys(savedLastWeights).length > 0) {
      setLastWeights(prev => ({ ...savedLastWeights, ...prev }));
    }
  }, [savedLastWeights]);

  const persistDailyState = (next: AriseDailyCloudState, extraPatch?: Partial<Parameters<NonNullable<AriseBodyModuleProps['onSyncAriseState']>>[0]>) => {
    setDailyState(next);
    localStorage.setItem(dailyStorageKey, JSON.stringify(next));
    onSyncAriseState?.({
      ariseDailyState: next,
      ...extraPatch,
    });
  };

  const dayOfYearIndex = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    return Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  }, []);

  const [regenSeed, setRegenSeed] = useState(0);

  const selectedProgramIndex = useMemo(() => {
    if (!dailyState.programId) return -1;
    return allPrograms.findIndex(p => p.id === dailyState.programId);
  }, [allPrograms, dailyState.programId]);

  const activeProgram = useMemo(() => {
    if (selectedProgramIndex >= 0) return allPrograms[selectedProgramIndex];
    const idx = ((dayOfYearIndex + regenSeed) % allPrograms.length + allPrograms.length) % allPrograms.length;
    return allPrograms[idx] || ARISE_PROGRAMS[0];
  }, [selectedProgramIndex, allPrograms, dayOfYearIndex, regenSeed]);

  const dailyQuest = useMemo(() => {
    if (dailyState.programId) {
      const targetIdx = allPrograms.findIndex(p => p.id === dailyState.programId);
      if (targetIdx >= 0) {
        // Put selected template first with index 0 so buildAriseDailyQuest selects it
        const customOrdered = [allPrograms[targetIdx]];
        return buildAriseDailyQuest(profile, bodyLevel, isRelaxMode, 0, effectiveExcludedIds, customOrdered);
      }
    }
    return buildAriseDailyQuest(
      profile,
      bodyLevel,
      isRelaxMode,
      dayOfYearIndex + regenSeed,
      effectiveExcludedIds,
      savedCustomPrograms
    );
  }, [profile, bodyLevel, isRelaxMode, dayOfYearIndex, regenSeed, effectiveExcludedIds, savedCustomPrograms, dailyState.programId, allPrograms]);

  const nutrition = useMemo(() => calculateNutritionTargets(profile), [profile]);
  const mealSlots = useMemo(() => getMealsForDiet(profile.dietPreference), [profile.dietPreference]);
  const rankBadge = getTrainingRankBadge(bodyLevel);

  const [restSecondsLeft, setRestSecondsLeft] = useState<number>(0);
  const [restEndAtMs, setRestEndAtMs] = useState<number | null>(null);
  const [restRunning, setRestRunning] = useState(false);

  const startRestCountdown = (seconds: number) => {
    const endAt = Date.now() + Math.max(1, seconds) * 1000;
    setRestEndAtMs(endAt);
    setRestSecondsLeft(Math.max(1, seconds));
    setRestRunning(true);
  };

  useEffect(() => {
    if (!restRunning || !restEndAtMs) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((restEndAtMs - Date.now()) / 1000));
      setRestSecondsLeft(rem);
      if (rem <= 0) {
        setRestRunning(false);
        setRestEndAtMs(null);
        audio.playSuccess();
        toast('Rest complete — next set ready!', { icon: '⚡' });
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [restRunning, restEndAtMs]);

  const [draftInputs, setDraftInputs] = useState<Record<string, { weightKg: string; reps: string }>>({});

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [profileDraft, setProfileDraft] = useState<AriseBodyProfile>(profile);
  useEffect(() => {
    setProfileDraft(profile);
  }, [profile]);

  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customMuscles, setCustomMuscles] = useState<Exclude<MuscleGroup, 'All' | 'Excluded'>[]>(['Chest', 'Triceps']);

  const [libSearch, setLibSearch] = useState('');
  const [libMuscle, setLibMuscle] = useState<string>('All');
  const [libEquip, setLibEquip] = useState<string>('All');
  const [excludedIds, setExcludedIds] = useState<string[]>(effectiveExcludedIds);
  useEffect(() => {
    setExcludedIds(effectiveExcludedIds);
  }, [effectiveExcludedIds]);

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editDraftSession, setEditDraftSession] = useState<AriseWorkoutSessionRecord | null>(null);

  const totalSets = dailyQuest.exercises.reduce((sum, e) => sum + e.sets, 0);
  const completedSets = dailyQuest.exercises.reduce((sum, e) => {
    const arr = dailyState.setsDone[e.id] || [];
    return sum + arr.slice(0, e.sets).filter(Boolean).length;
  }, 0);
  const questProgressPct = totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0;

  const sessionVolumeKg = useMemo(() => {
    let total = 0;
    dailyQuest.exercises.forEach(ex => {
      const logs = dailyState.setLogs[ex.id] || [];
      logs.forEach(l => {
        total += (Number(l?.weightKg) || 0) * (Number(l?.reps) || 0);
      });
    });
    return Math.round(total);
  }, [dailyQuest.exercises, dailyState.setLogs]);

  const handleToggleSet = (exId: string, totalExSets: number, setIdx: number, restSec: number, defaultReps: number) => {
    audio.playClick();
    const cur = [...(dailyState.setsDone[exId] || Array(totalExSets).fill(false))];
    while (cur.length < totalExSets) cur.push(false);
    const nextVal = !cur[setIdx];
    cur[setIdx] = nextVal;

    const curLogs = [...(dailyState.setLogs[exId] || [])];
    const nextLastWeights = { ...lastWeights };
    if (nextVal) {
      const draft = draftInputs[exId];
      const meta = ARISE_EXERCISES.find(e => e.id === exId);
      const fallbackWeight = lastWeights[exId]?.weightKg ?? (meta?.equipment === 'home' ? 0 : 20);
      const w = draft?.weightKg !== undefined && draft.weightKg !== '' ? Number(draft.weightKg) : fallbackWeight;
      const r = draft?.reps !== undefined && draft.reps !== '' ? Number(draft.reps) : (lastWeights[exId]?.reps ?? defaultReps);
      curLogs[setIdx] = { weightKg: Math.max(0, w), reps: Math.max(1, r) };
      if (w > 0 || r > 0) {
        nextLastWeights[exId] = { weightKg: Math.max(0, w), reps: Math.max(1, r), date: todayStr };
      }
      startRestCountdown(restSec);
    }

    setLastWeights(nextLastWeights);
    const prevStartedAt = (dailyState as any).startedAtMs;
    const nextDaily: AriseDailyCloudState = {
      ...dailyState,
      ...(prevStartedAt ? {} : { startedAtMs: Date.now() }),
      setsDone: { ...dailyState.setsDone, [exId]: cur },
      setLogs: { ...dailyState.setLogs, [exId]: curLogs },
    } as any;
    persistDailyState(nextDaily, { ariseLastWeights: nextLastWeights });
  };

  const handleFinishQuest = async () => {
    if (dailyState.questClaimed) {
      toast('Today’s Arise Quest is already claimed!');
      return;
    }
    if (completedSets < Math.ceil(totalSets * 0.5)) {
      toast.error('Complete at least 50% of your sets before claiming Quest Clear!');
      return;
    }
    audio.playSuccess();
    const completionRatio = completedSets / Math.max(1, totalSets);
    const isFullClear = completedSets >= totalSets;
    const xpAward = Math.round(dailyQuest.baseXp * Math.max(0.5, completionRatio));

    // Track real elapsed minutes since first set was logged (fallback conservative estimate if same-minute test)
    const startedMs = Number((dailyState as any).startedAtMs || 0);
    const actualElapsedMins = startedMs > 0
      ? Math.max(1, Math.min(180, Math.round((Date.now() - startedMs) / 60000)))
      : Math.max(5, Math.round((completedSets / Math.max(1, totalSets)) * dailyQuest.estimatedMinutes));

    const prevTotalWorkouts = Number(savedAriseStats?.totalAriseWorkouts || 0);
    const prevTotalVolume = Number(savedAriseStats?.totalVolumeKg || 0);
    const updatedCompletedDates = Array.from(new Set([...savedCompletedDates, todayStr])).slice(-90);
    const endedAtMs = Date.now();
    const exerciseRecords: AriseWorkoutExerciseRecord[] = dailyQuest.exercises.map(ex => {
      const doneArr = dailyState.setsDone[ex.id] || [];
      const logArr = dailyState.setLogs[ex.id] || [];
      const fallbackKg = lastWeights[ex.id]?.weightKg ?? 0;
      return {
        exerciseId: ex.id,
        name: ex.name,
        muscleGroup: ex.muscleGroup,
        sets: Array.from({ length: ex.sets }).map((_, idx) => ({
          setIndex: idx + 1,
          weightKg: Number(logArr[idx]?.weightKg ?? fallbackKg) || 0,
          reps: Number(logArr[idx]?.reps ?? ex.repsPerSet) || ex.repsPerSet,
          completed: !!doneArr[idx],
        })),
      };
    });
    const normalizedSession = recalculateWorkoutSessionTotals({
      sessionId: `ws-${endedAtMs}-${Math.random().toString(36).slice(2, 6)}`,
      date: todayStr,
      questTitle: isFullClear ? dailyQuest.questTitle : `${dailyQuest.questTitle} (${completedSets}/${totalSets} Sets)`,
      programId: activeProgram?.id,
      equipmentMode: profile.equipment,
      startedAtMs: startedMs || endedAtMs - actualElapsedMins * 60000,
      endedAtMs,
      durationMins: actualElapsedMins,
      setsCompleted: completedSets,
      totalSets,
      totalVolumeKg: sessionVolumeKg,
      xpAward,
      isPartial: !isFullClear,
      exercises: exerciseRecords,
    });
    const nextWorkoutHistory = [normalizedSession, ...(Array.isArray(savedWorkoutHistory) ? savedWorkoutHistory : [])].slice(0, 60);

    persistDailyState(
      { ...dailyState, questClaimed: true, claimedXp: xpAward, claimedDurationMins: actualElapsedMins } as any,
      {
        ariseCompletedDates: updatedCompletedDates,
        ariseWorkoutHistory: nextWorkoutHistory,
        ariseStats: {
          totalAriseWorkouts: prevTotalWorkouts + 1,
          totalVolumeKg: prevTotalVolume + normalizedSession.totalVolumeKg,
        },
      }
    );

    await onCompleteQuest({
      questTitle: isFullClear ? dailyQuest.questTitle : `${dailyQuest.questTitle} (${completedSets}/${totalSets} Sets)`,
      durationMins: actualElapsedMins,
      setsCompleted: completedSets,
      totalSets,
      totalVolumeKg: sessionVolumeKg,
      xpAward,
    });
  };

  const handleSurvivalFloorClaim = async () => {
    if (dailyState.questClaimed) return;
    audio.playSuccess();
    const updatedCompletedDates = Array.from(new Set([...savedCompletedDates, todayStr])).slice(-90);
    const prevTotalWorkouts = Number(savedAriseStats?.totalAriseWorkouts || 0);
    const prevTotalVolume = Number(savedAriseStats?.totalVolumeKg || 0);

    persistDailyState({ ...dailyState, questClaimed: true }, {
      ariseCompletedDates: updatedCompletedDates,
      ariseStats: {
        totalAriseWorkouts: prevTotalWorkouts + 1,
        totalVolumeKg: prevTotalVolume,
      },
    });

    await onCompleteQuest({
      questTitle: `${dailyQuest.questTitle} (5m Survival Floor)`,
      durationMins: 5,
      setsCompleted: 1,
      totalSets: 1,
      totalVolumeKg: 0,
      xpAward: 30,
    });
  };

  const handleToggleMeal = async (slotId: string, slotTitle: string) => {
    const nextVal = !dailyState.mealsDone[slotId];
    const nextMeals = { ...dailyState.mealsDone, [slotId]: nextVal };
    persistDailyState({ ...dailyState, mealsDone: nextMeals });
    if (nextVal) {
      audio.playClick();
      await onLogNutritionCheck(slotTitle, 15);
    }
  };

  const handleSwitchDietPref = async (pref: DietPreference) => {
    audio.playClick();
    const updatedProfile: AriseBodyProfile = { ...profile, dietPreference: pref };
    setProfileDraft(updatedProfile);
    await onSaveProfile(updatedProfile, excludedIds);
    toast.success(`Diet Plan switched to ${pref === 'veg' ? 'Vegetarian' : pref === 'eggetarian' ? 'Eggetarian' : 'Non-Veg'}`);
  };

  const handleQuickCupClick = async () => {
    audio.playClick();
    const nextCups = (dailyState.waterCupsDone || 0) + 1;
    persistDailyState({ ...dailyState, waterCupsDone: nextCups });
    await onQuickWaterCup?.(0.25);
  };

  const handleToggleExclude = (id: string) => {
    const exists = excludedIds.includes(id);
    const next = exists ? excludedIds.filter(x => x !== id) : [...excludedIds, id];
    setExcludedIds(next);
    onSyncAriseState?.({ ariseExcludedExercises: next });
    void onSaveProfile(profile, next);
    toast(exists ? 'Exercise restored to generator' : 'Exercise excluded from generator');
  };

  const handleCreateCustomProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim() || customMuscles.length === 0) {
      toast.error('Enter a split name and select at least 1 muscle group.');
      return;
    }
    const pickedIds = customMuscles
      .flatMap(m => ARISE_EXERCISES.filter(ex => ex.muscleGroup === m && !excludedIds.includes(ex.id)).slice(0, 2).map(ex => ex.id))
      .slice(0, 6);

    const newTpl: AriseProgramTemplate = {
      id: `custom-${Date.now()}`,
      rank: bodyLevel >= 25 ? 'B' : 'D',
      name: customTitle.trim(),
      splitDesc: `${customMuscles.join(' · ')} (${pickedIds.length} exercises)`,
      exerciseIds: pickedIds,
      isCustom: true,
    };
    const nextCustom = [...(savedCustomPrograms || []), newTpl];
    persistDailyState({ ...dailyState, programId: newTpl.id }, { ariseCustomPrograms: nextCustom });
    setCustomTitle('');
    setIsCustomModalOpen(false);
    toast.success(`Custom split "${newTpl.name}" activated!`);
  };

  const filteredLibrary = useMemo(() => {
    return ARISE_EXERCISES.filter(ex => {
      const matchSearch =
        !libSearch.trim() ||
        ex.name.toLowerCase().includes(libSearch.toLowerCase()) ||
        ex.subTargets.toLowerCase().includes(libSearch.toLowerCase()) ||
        ex.muscleGroup.toLowerCase().includes(libSearch.toLowerCase());
      const matchMuscle = libMuscle === 'All' || ex.muscleGroup === libMuscle;
      const matchEquip = libEquip === 'All' || ex.equipment === libEquip;
      return matchSearch && matchMuscle && matchEquip;
    });
  }, [libSearch, libMuscle, libEquip]);

  const weightCurvePoints = useMemo(() => {
    const historyPts = savedWeightHistory
      .filter(w => Number(w.weightKg) > 0)
      .slice(-6)
      .map(w => ({ label: w.date.slice(5), kg: Number(w.weightKg), isTarget: false }));
    if (historyPts.length === 0) {
      historyPts.push({ label: 'Now', kg: profile.weightKg, isTarget: false });
    }
    historyPts.push({ label: 'Goal', kg: profile.targetWeightKg, isTarget: true });
    return historyPts;
  }, [savedWeightHistory, profile.weightKg, profile.targetWeightKg]);

  const currentHour = new Date().getHours();
  const showSurvivalFloor = currentHour >= 19 && completedSets === 0 && !dailyState.questClaimed;
  const totalAriseSessions = Math.max(savedQuestCount, Number(savedAriseStats?.totalAriseWorkouts || 0));
  const cumulativeVolumeKg = Number(savedAriseStats?.totalVolumeKg || 0) + (dailyState.questClaimed ? 0 : sessionVolumeKg);

  return (
    <div className="space-y-6">
      {/* ─── HUNTER BODY HEADER BANNER ─── */}
      <div className="glass-panel p-5 sm:p-6 border border-sky-500/20 rounded-3xl bg-gradient-to-br from-sky-950/30 via-black/40 to-emerald-950/20 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest border ${rankBadge.bg} ${rankBadge.color}`}>
                {rankBadge.rank} HUNTER
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-amber-500/10 border border-amber-500/30 text-amber-300 flex items-center gap-1">
                <Flame size={11} /> {streak}d Streak
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                Body Lv.{bodyLevel}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black bg-sky-500/10 border border-sky-500/20 text-sky-300">
                ⏱ Reset {countdown}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-textMain tracking-tight flex items-center gap-2">
              <span>{profile.name}’s Arise Forge</span>
              <span className="text-xs font-bold text-textMuted">· {profile.goal}</span>
            </h2>
            <p className="text-xs text-textMuted">
              {profile.weightKg}kg → Target {profile.targetWeightKg}kg • {profile.equipment} • {totalAriseSessions} Quests • {cumulativeVolumeKg.toLocaleString()}kg Volume
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isRelaxMode && (
              <span className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-black uppercase">
                Relax Recovery Load
              </span>
            )}
            <button
              onClick={() => setIsProfileOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-black uppercase tracking-wider text-textMain flex items-center gap-1.5"
            >
              <Sliders size={14} className="text-sky-400" /> Edit Hunter Profile
            </button>
          </div>
        </div>

        {/* 7-Day Arise Quest Calendar Strip */}
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2 pt-2 border-t border-white/10">
          {weekStrip.map(d => (
            <div
              key={d.dateStr}
              className={`rounded-xl py-2 px-1 flex flex-col items-center justify-center border transition-all ${
                d.isToday
                  ? 'border-sky-400 bg-sky-500/15'
                  : d.completed
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-white/5 bg-black/25'
              }`}
            >
              <span className="text-[9px] font-black uppercase text-textMuted">{d.label}</span>
              <span className={`text-xs font-black ${d.isToday ? 'text-sky-300' : 'text-textMain'}`}>{d.dayNum}</span>
              <div className="mt-1">
                {d.completed || (d.isToday && dailyState.questClaimed) ? (
                  <CheckCircle2 size={12} className="text-emerald-400" />
                ) : (
                  <span className={`block w-2 h-2 rounded-full ${d.isToday ? 'bg-sky-400 animate-pulse' : 'bg-white/15'}`} />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ─── SUB-TAB 1: DAILY QUEST ─── */}
      {subTab === 'quest' && (
        <div className="space-y-6">
          {showSurvivalFloor && (
            <div className="p-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-black uppercase text-amber-300">Hunter Survival Floor Protocol</p>
                  <p className="text-[11px] text-textMuted">
                    Past 7 PM with 0 sets logged today — complete a 5-min mobility/pushup minimum to protect your Body momentum.
                  </p>
                </div>
              </div>
              <button
                onClick={handleSurvivalFloorClaim}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-black uppercase shrink-0"
              >
                Log 5m Floor (+30 XP)
              </button>
            </div>
          )}

          {/* E → S Rank Training Split Selector + Custom Split Button */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-black uppercase tracking-widest text-textMuted flex items-center gap-1.5">
                <Calendar size={13} className="text-sky-400" /> Select Training Program (E → S Rank)
              </h4>
              <button
                onClick={() => setIsCustomModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[10px] font-black uppercase flex items-center gap-1"
              >
                <Plus size={12} /> Add Custom Split
              </button>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1.5 no-scrollbar">
              {allPrograms.map(prog => {
                const isSelected = activeProgram.id === prog.id;
                return (
                  <button
                    key={prog.id}
                    type="button"
                    onClick={() => {
                      audio.playClick();
                      persistDailyState({ ...dailyState, programId: prog.id });
                    }}
                    className={`min-w-[185px] p-3 rounded-2xl border text-left transition-all shrink-0 ${
                      isSelected
                        ? 'bg-sky-500/20 border-sky-400 text-textMain shadow-lg shadow-sky-500/10'
                        : 'bg-black/40 border-white/10 text-textMuted hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-black uppercase mb-1">
                      <span className={isSelected ? 'text-sky-300' : 'text-textMuted'}>
                        {prog.isCustom ? 'CUSTOM' : `${prog.rank}-RANK`}
                      </span>
                      <span>{prog.exerciseIds.length} Ex</span>
                    </div>
                    <p className="text-xs font-black text-textMain truncate">{prog.name}</p>
                    <p className="text-[10px] text-textMuted truncate">{prog.splitDesc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              <div className="glass-panel p-5 border border-sky-500/20 rounded-3xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-sky-400">
                      [DAILY QUEST — {activeProgram.rank}-RANK PROTOCOL]
                    </span>
                    <h3 className="text-lg font-black text-textMain">{dailyQuest.questTitle}</h3>
                    <p className="text-xs text-textMuted">
                      {dailyQuest.subtitle} · ~{dailyQuest.estimatedMinutes} mins · Volume: {sessionVolumeKg.toLocaleString()} kg
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        audio.playClick();
                        persistDailyState({ ...dailyState, programId: undefined });
                        setRegenSeed(s => s + 1);
                        toast('Program exercises rotated!');
                      }}
                      className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-textMuted hover:text-textMain"
                      title="Rotate Daily Program"
                    >
                      <RefreshCw size={14} />
                    </button>
                    <div className="text-right">
                      <span className="text-2xl font-black font-mono text-sky-400">{questProgressPct}%</span>
                      <p className="text-[10px] font-bold text-textMuted uppercase">
                        {completedSets}/{totalSets} Sets
                      </p>
                    </div>
                  </div>
                </div>

                <div className="h-2.5 bg-black/50 rounded-full overflow-hidden border border-white/5">
                  <div
                    className="h-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-300"
                    style={{ width: `${questProgressPct}%` }}
                  />
                </div>

                <div className="space-y-3">
                  {dailyQuest.exercises.map(ex => {
                    const setsArr = dailyState.setsDone[ex.id] || Array(ex.sets).fill(false);
                    const doneCount = setsArr.slice(0, ex.sets).filter(Boolean).length;
                    const isAllDone = doneCount >= ex.sets;
                    const prevBest = lastWeights[ex.id];
                    const meta = ARISE_EXERCISES.find(e => e.id === ex.id);
                    const draft = draftInputs[ex.id] || {
                      weightKg: prevBest ? String(prevBest.weightKg) : meta?.equipment === 'home' ? '0' : '20',
                      reps: prevBest ? String(prevBest.reps) : String(ex.repsPerSet),
                    };

                    return (
                      <div
                        key={ex.id}
                        className={`p-4 rounded-2xl border transition-all space-y-3 ${
                          isAllDone
                            ? 'bg-emerald-500/10 border-emerald-500/30'
                            : 'bg-black/40 border-white/10'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <MuscleDiagramBadge muscleGroup={ex.muscleGroup} size={46} />
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className={`text-sm font-black ${isAllDone ? 'text-emerald-300 line-through' : 'text-textMain'}`}>
                                  {ex.name}
                                </h4>
                                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-white/10 text-textMuted">
                                  {ex.muscleGroup} · {meta?.equipment || 'gym'}
                                </span>
                              </div>
                              <p className="text-[11px] text-sky-300/80 mt-0.5">
                                {ex.sets} sets × {ex.repsPerSet} reps · Rest {dailyQuest.restSeconds}s
                              </p>
                              <p className="text-[10px] text-textMuted mt-0.5 italic">Target: {ex.subTargets} — {ex.cue}</p>
                              {prevBest && (
                                <p className="text-[10px] font-bold text-emerald-400/90 mt-1 flex items-center gap-1">
                                  <TrendingUp size={11} />
                                  Last: {prevBest.weightKg}kg × {prevBest.reps} → Aim {prevBest.weightKg + 2.5}kg or {prevBest.reps + 1} reps
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-col sm:items-end gap-2 shrink-0">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={draft.weightKg}
                                onChange={e =>
                                  setDraftInputs(p => ({ ...p, [ex.id]: { ...draft, weightKg: e.target.value } }))
                                }
                                aria-label={`${ex.name} weight kg`}
                                className="w-16 bg-black/50 border border-white/15 rounded-lg px-2 py-1 text-[11px] font-bold text-textMain text-center"
                              />
                              <span className="text-[10px] text-textMuted font-bold">kg ×</span>
                              <input
                                type="number"
                                min="1"
                                value={draft.reps}
                                onChange={e =>
                                  setDraftInputs(p => ({ ...p, [ex.id]: { ...draft, reps: e.target.value } }))
                                }
                                aria-label={`${ex.name} reps`}
                                className="w-14 bg-black/50 border border-white/15 rounded-lg px-2 py-1 text-[11px] font-bold text-textMain text-center"
                              />
                              <span className="text-[10px] text-textMuted font-bold">reps</span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {Array.from({ length: ex.sets }).map((_, idx) => {
                                const done = !!setsArr[idx];
                                return (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() => handleToggleSet(ex.id, ex.sets, idx, dailyQuest.restSeconds, ex.repsPerSet)}
                                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase border transition-all ${
                                      done
                                        ? 'bg-emerald-500 text-black border-emerald-400'
                                        : 'bg-white/5 hover:bg-sky-500/20 text-textMuted border-white/10 hover:border-sky-400/40'
                                    }`}
                                  >
                                    {done ? `S${idx + 1} ✓` : `S${idx + 1}`}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  onClick={handleFinishQuest}
                  disabled={dailyState.questClaimed}
                  className={`w-full py-3.5 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all ${
                    dailyState.questClaimed
                      ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 cursor-default'
                      : 'bg-gradient-to-r from-sky-500 to-emerald-500 text-black shadow-lg shadow-sky-500/20 hover:opacity-95'
                  }`}
                >
                  {dailyState.questClaimed ? (
                    <>
                      <ShieldCheck size={16} />{' '}
                      {(dailyState as any).claimedXp
                        ? `Workout Claimed (+${(dailyState as any).claimedXp} Body XP)`
                        : `Quest Claimed (${completedSets}/${totalSets} sets)`}
                    </>
                  ) : (
                    <>
                      <Trophy size={16} />{' '}
                      {completedSets >= totalSets
                        ? `Complete Full Arise Quest (+${dailyQuest.baseXp} Body XP)`
                        : completedSets >= Math.ceil(totalSets * 0.5)
                          ? `Claim Partial Workout (${completedSets}/${totalSets} sets · +${Math.round(dailyQuest.baseXp * Math.max(0.5, completedSets / Math.max(1, totalSets)))} XP)`
                          : `Complete Arise Quest (${completedSets}/${totalSets} sets · min 50%)`}
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <div className="glass-panel p-5 border border-purple-500/20 rounded-3xl space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-widest text-purple-300 flex items-center gap-1.5">
                    <Timer size={14} /> Rest Timer
                  </h4>
                  <span className="text-[10px] text-textMuted font-bold">Auto-starts on set check</span>
                </div>
                <div className="text-center py-2">
                  <div className="text-4xl font-mono font-black text-textMain tracking-wider">
                    00:{String(restSecondsLeft).padStart(2, '0')}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[30, 60, 90].map(sec => (
                    <button
                      key={sec}
                      onClick={() => startRestCountdown(sec)}
                      className="py-2 rounded-xl bg-white/5 hover:bg-purple-500/20 border border-white/10 text-xs font-black text-textMain"
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setRestRunning(r => !r)}
                    className="flex-1 py-2 rounded-xl bg-purple-500/20 border border-purple-500/30 text-purple-300 text-xs font-black uppercase flex items-center justify-center gap-1"
                  >
                    {restRunning ? <Pause size={13} /> : <Play size={13} />}
                    {restRunning ? 'Pause' : 'Start'}
                  </button>
                  <button
                    onClick={() => {
                      setRestRunning(false);
                      setRestSecondsLeft(60);
                    }}
                    className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-textMuted hover:text-textMain"
                    title="Reset Timer"
                  >
                    <RotateCcw size={14} />
                  </button>
                </div>
              </div>

              <div className="glass-panel p-5 border border-cyan-500/20 rounded-3xl space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
                    <Droplets size={14} /> Quick Hydration
                  </h4>
                  <span className="text-xs font-mono font-black text-cyan-300">
                    {savedBioWaterLiters.toFixed(2)}L / {nutrition.waterLiters}L
                  </span>
                </div>
                <div className="h-2 bg-black/40 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-cyan-400 transition-all"
                    style={{ width: `${Math.min(100, Math.round((savedBioWaterLiters / Math.max(1, nutrition.waterLiters)) * 100))}%` }}
                  />
                </div>
                <button
                  onClick={handleQuickCupClick}
                  className="w-full py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-black uppercase flex items-center justify-center gap-1.5"
                >
                  <Droplets size={14} /> +1 Cup (250ml) · Sync Telemetry
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── SUB-TAB 2: NUTRITION & BMI TARGET CURVE ─── */}
      {subTab === 'nutrition' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 glass-panel p-6 border border-emerald-500/20 rounded-3xl space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-black text-textMain flex items-center gap-2">
                  <Apple size={18} className="text-emerald-400" /> Personalized Nutrition Plan
                </h3>
                <p className="text-xs text-textMuted">
                  Calculated via Mifflin-St Jeor for {profile.weightKg}kg · {profile.heightCm}cm · {profile.goal}
                </p>
              </div>

              <div className="flex items-center gap-1 bg-black/40 border border-white/10 p-1 rounded-xl self-start">
                {(['veg', 'eggetarian', 'non-veg'] as DietPreference[]).map(pref => (
                  <button
                    key={pref}
                    onClick={() => handleSwitchDietPref(pref)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase transition-all ${
                      profile.dietPreference === pref
                        ? 'bg-emerald-500 text-black'
                        : 'text-textMuted hover:text-textMain'
                    }`}
                  >
                    {pref === 'veg' ? 'Veg' : pref === 'eggetarian' ? 'Egg' : 'Non-Veg'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-3.5 rounded-2xl bg-black/40 border border-white/10">
                <span className="text-[10px] font-black uppercase text-textMuted block">Daily Target</span>
                <span className="text-xl font-black text-emerald-400 font-mono">{nutrition.calories}</span>
                <span className="text-[10px] text-textMuted block">kcal / day</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-black/40 border border-white/10">
                <span className="text-[10px] font-black uppercase text-textMuted block">Protein</span>
                <span className="text-xl font-black text-sky-400 font-mono">{nutrition.proteinG}g</span>
                <span className="text-[10px] text-textMuted block">Muscle Fuel</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-black/40 border border-white/10">
                <span className="text-[10px] font-black uppercase text-textMuted block">Carbs</span>
                <span className="text-xl font-black text-amber-400 font-mono">{nutrition.carbsG}g</span>
                <span className="text-[10px] text-textMuted block">Training Energy</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-black/40 border border-white/10">
                <span className="text-[10px] font-black uppercase text-textMuted block">Healthy Fats</span>
                <span className="text-xl font-black text-purple-400 font-mono">{nutrition.fatG}g</span>
                <span className="text-[10px] text-textMuted block">Hormonal Health</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-black/40 border border-white/10 col-span-2 sm:col-span-1">
                <span className="text-[10px] font-black uppercase text-textMuted block">Water Goal</span>
                <span className="text-xl font-black text-cyan-400 font-mono">{nutrition.waterLiters}L</span>
                <span className="text-[10px] text-textMuted block">
                  Live: {savedBioWaterLiters.toFixed(1)}L
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/20">
              <div className="text-xs font-bold text-cyan-200 flex items-center gap-2">
                <Droplets size={16} className="text-cyan-400" />
                <span>Hydration Tracker: {savedBioWaterLiters.toFixed(2)}L / {nutrition.waterLiters}L</span>
              </div>
              <button
                onClick={handleQuickCupClick}
                className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-[10px] font-black uppercase"
              >
                + 250ml Cup
              </button>
            </div>

            <div className="space-y-2.5">
              <h4 className="text-xs font-black uppercase tracking-widest text-textMuted">Daily Meal Execution Check-ins</h4>
              {mealSlots.map(slot => {
                const checked = !!dailyState.mealsDone[slot.id];
                return (
                  <button
                    key={slot.id}
                    onClick={() => handleToggleMeal(slot.id, slot.slot)}
                    className={`w-full p-4 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all ${
                      checked
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : 'bg-black/35 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {checked ? (
                        <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                      ) : (
                        <Circle size={18} className="text-textMuted shrink-0" />
                      )}
                      <div>
                        <p className={`text-sm font-black ${checked ? 'text-emerald-300 line-through' : 'text-textMain'}`}>
                          {slot.slot} · <span className="text-xs text-textMuted">{slot.time}</span>
                        </p>
                        <p className="text-[11px] text-textMuted">{slot.suggestion}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[11px] font-black text-sky-400">{slot.proteinFocus}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="glass-panel p-6 border border-cyan-500/20 rounded-3xl space-y-5 flex flex-col justify-between">
            <div className="space-y-4">
              <h3 className="text-sm font-black uppercase tracking-widest text-cyan-300 flex items-center gap-2">
                <Scale size={16} /> Weight Target &amp; BMI
              </h3>
              <div className="p-4 rounded-2xl bg-black/40 border border-white/10 text-center space-y-1">
                <span className="text-3xl font-black font-mono text-textMain">{nutrition.bmi}</span>
                <p className="text-xs font-bold text-cyan-400">{nutrition.bmiCategory}</p>
                <p className="text-[10px] text-textMuted">Target: {nutrition.calories} kcal · {nutrition.waterCups} cups water</p>
              </div>

              <div className="p-3.5 rounded-2xl bg-black/40 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-black uppercase text-textMuted">
                  <span>Trajectory ({profile.weightKg}kg → {profile.targetWeightKg}kg)</span>
                  <span className="text-emerald-400">{Math.abs(profile.weightKg - profile.targetWeightKg).toFixed(1)}kg delta</span>
                </div>
                {(() => {
                  const vals = weightCurvePoints.map(p => p.kg);
                  const minV = Math.min(...vals) - 2;
                  const maxV = Math.max(...vals) + 2;
                  const span = Math.max(1, maxV - minV);
                  const coords = weightCurvePoints.map((pt, idx) => {
                    const x = weightCurvePoints.length === 1 ? 110 : 14 + (idx / (weightCurvePoints.length - 1)) * 192;
                    const y = 62 - ((pt.kg - minV) / span) * 44;
                    return { ...pt, x, y };
                  });
                  const pathD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
                  return (
                    <svg viewBox="0 0 220 76" className="w-full h-20">
                      <path d={pathD} fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinecap="round" />
                      {coords.map((c, idx) => (
                        <g key={idx}>
                          <circle cx={c.x} cy={c.y} r={c.isTarget ? 4.5 : 3.5} fill={c.isTarget ? '#10b981' : '#38bdf8'} />
                          <text x={c.x} y={73} textAnchor="middle" fill="#94a3b8" fontSize="8">
                            {c.label}
                          </text>
                        </g>
                      ))}
                    </svg>
                  );
                })()}
              </div>
            </div>

            <button
              onClick={() => setIsProfileOpen(true)}
              className="w-full py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-black uppercase text-textMain"
            >
              Adjust Body Targets
            </button>
          </div>
        </div>
      )}

      {/* ─── SUB-TAB 2B: NORMALIZED WORKOUT SESSION HISTORY & SET EDITOR ─── */}
      {subTab === 'history' && (
        <div className="glass-panel p-6 border border-white/10 rounded-3xl space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-black text-textMain flex items-center gap-2">
                <Calendar size={18} className="text-sky-400" /> Workout Session History ({savedWorkoutHistory.length})
              </h3>
              <p className="text-xs text-textMuted">
                Inspect previous exercises, actual loads, elapsed duration, and edit past set weights or reps.
              </p>
            </div>
          </div>

          {savedWorkoutHistory.length === 0 ? (
            <div className="p-8 text-center rounded-2xl border border-dashed border-white/10 bg-black/25 text-xs text-textMuted">
              No completed Arise workout sessions logged yet. Finish a workout in Daily Quest to record your first session!
            </div>
          ) : (
            <div className="space-y-4">
              {savedWorkoutHistory.map(session => {
                const isEditing = editingSessionId === session.sessionId && editDraftSession;
                const activeSession = isEditing ? editDraftSession! : session;
                return (
                  <div key={session.sessionId} className="p-4 rounded-2xl bg-black/35 border border-white/10 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-black text-textMain">{activeSession.questTitle}</h4>
                          <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${
                            activeSession.isPartial
                              ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          }`}>
                            {activeSession.isPartial ? 'Partial Clear' : 'Full Clear'}
                          </span>
                        </div>
                        <p className="text-[11px] text-textMuted font-mono mt-0.5">
                          {activeSession.date} · {activeSession.durationMins}m · {activeSession.setsCompleted}/{activeSession.totalSets} sets · {activeSession.totalVolumeKg.toLocaleString()} kg · +{activeSession.xpAward} XP
                        </p>
                      </div>

                      {!isEditing ? (
                        <button
                          type="button"
                          onClick={() => {
                            audio.playClick();
                            setEditingSessionId(session.sessionId);
                            setEditDraftSession(JSON.parse(JSON.stringify(session)));
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-[10px] font-black uppercase text-sky-300"
                        >
                          Edit Sets
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSessionId(null);
                              setEditDraftSession(null);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-white/5 text-[10px] font-bold uppercase text-textMuted"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!editDraftSession) return;
                              const recalculated = recalculateWorkoutSessionTotals(editDraftSession);
                              const updatedHistory = savedWorkoutHistory.map(s =>
                                s.sessionId === recalculated.sessionId ? recalculated : s
                              );
                              const totalVol = updatedHistory.reduce((sum, s) => sum + (Number(s.totalVolumeKg) || 0), 0);
                              const updatedLast = { ...lastWeights };
                              recalculated.exercises.forEach(ex => {
                                const doneSets = ex.sets.filter(st => st.completed);
                                const best = doneSets[doneSets.length - 1];
                                if (best) {
                                  updatedLast[ex.exerciseId] = {
                                    weightKg: best.weightKg,
                                    reps: best.reps,
                                    date: recalculated.date,
                                  };
                                }
                              });
                              setLastWeights(updatedLast);
                              onSyncAriseState?.({
                                ariseWorkoutHistory: updatedHistory,
                                ariseLastWeights: updatedLast,
                                ariseStats: {
                                  totalAriseWorkouts: Number(savedAriseStats?.totalAriseWorkouts || updatedHistory.length),
                                  totalVolumeKg: totalVol,
                                },
                              });
                              setEditingSessionId(null);
                              setEditDraftSession(null);
                              toast.success('Workout session updated & volume recalculated!');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 text-black text-[10px] font-black uppercase"
                          >
                            Save Changes
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {activeSession.exercises.map((ex, exIdx) => (
                        <div key={`${session.sessionId}-${ex.exerciseId}`} className="p-3 rounded-xl bg-white/[0.02] border border-white/5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-textMain">{ex.name}</span>
                            <span className="text-[9px] font-black uppercase text-sky-300">{ex.muscleGroup}</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {ex.sets.map((st, sIdx) => isEditing ? (
                              <div key={sIdx} className="flex items-center gap-1 bg-black/50 border border-white/10 rounded-lg px-2 py-1 text-[10px]">
                                <span className="text-textMuted">S{st.setIndex}:</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.5"
                                  value={st.weightKg}
                                  onChange={e => {
                                    const nextKg = Math.max(0, Number(e.target.value) || 0);
                                    setEditDraftSession(prev => {
                                      if (!prev) return prev;
                                      const nextEx = prev.exercises.map((item, i) => i !== exIdx ? item : {
                                        ...item,
                                        sets: item.sets.map((setRow, j) => j !== sIdx ? setRow : { ...setRow, weightKg: nextKg, completed: true }),
                                      });
                                      return { ...prev, exercises: nextEx };
                                    });
                                  }}
                                  className="w-12 bg-black/60 border border-white/15 rounded px-1 text-center text-white"
                                />
                                <span>kg×</span>
                                <input
                                  type="number"
                                  min="1"
                                  value={st.reps}
                                  onChange={e => {
                                    const nextReps = Math.max(1, Number(e.target.value) || 1);
                                    setEditDraftSession(prev => {
                                      if (!prev) return prev;
                                      const nextEx = prev.exercises.map((item, i) => i !== exIdx ? item : {
                                        ...item,
                                        sets: item.sets.map((setRow, j) => j !== sIdx ? setRow : { ...setRow, reps: nextReps, completed: true }),
                                      });
                                      return { ...prev, exercises: nextEx };
                                    });
                                  }}
                                  className="w-10 bg-black/60 border border-white/15 rounded px-1 text-center text-white"
                                />
                              </div>
                            ) : (
                              <span
                                key={sIdx}
                                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                                  st.completed
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                    : 'bg-white/5 border-white/10 text-textMuted opacity-60'
                                }`}
                              >
                                S{st.setIndex}: {st.weightKg}kg×{st.reps}{st.completed ? ' ✓' : ' (skip)'}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ─── SUB-TAB 3: EXERCISE LIBRARY (215+ EXERCISES) ─── */}
      {subTab === 'library' && (
        <div className="glass-panel p-6 border border-white/10 rounded-3xl space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-black text-textMain flex items-center gap-2">
                <Dumbbell size={18} className="text-sky-400" /> Arise Exercise Encyclopedia ({ARISE_EXERCISES.length})
              </h3>
              <p className="text-xs text-textMuted">
                Browse Chest, Back, Shoulders, Biceps, Triceps, Legs, Abs &amp; Forearms — exclude exercises you want skipped.
              </p>
            </div>
            <span className="text-[11px] font-black uppercase text-amber-300 bg-amber-500/10 border border-amber-500/20 px-3 py-1 rounded-full self-start">
              {excludedIds.length} Excluded
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-textMuted" />
              <input
                type="text"
                value={libSearch}
                onChange={e => setLibSearch(e.target.value)}
                placeholder="Search exercise or target muscle..."
                className="w-full bg-black/40 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-textMain outline-none focus:border-sky-400"
              />
            </div>

            <select
              value={libMuscle}
              onChange={e => setLibMuscle(e.target.value)}
              className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-textMain outline-none"
            >
              {['All', 'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Abs', 'Forearms'].map(m => (
                <option key={m} value={m} className="bg-[#121216]">Muscle: {m}</option>
              ))}
            </select>

            <select
              value={libEquip}
              onChange={e => setLibEquip(e.target.value)}
              className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-textMain outline-none"
            >
              <option value="All" className="bg-[#121216]">Equipment: All</option>
              <option value="home" className="bg-[#121216]">Equipment: Home / Bodyweight</option>
              <option value="gym" className="bg-[#121216]">Equipment: Full Gym</option>
              <option value="band" className="bg-[#121216]">Equipment: Resistance Band</option>
            </select>
          </div>

          <p className="text-[11px] text-textMuted font-bold">
            Showing {filteredLibrary.length} of {ARISE_EXERCISES.length} exercises
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[600px] overflow-y-auto pr-1">
            {filteredLibrary.map(ex => {
              const isExcluded = excludedIds.includes(ex.id);
              return (
                <div
                  key={ex.id}
                  className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                    isExcluded ? 'bg-red-500/5 border-red-500/20 opacity-65' : 'bg-black/35 border-white/10'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <MuscleDiagramBadge muscleGroup={ex.muscleGroup} size={40} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">
                          {ex.muscleGroup}
                        </span>
                        <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded bg-white/5 text-textMuted">
                          {ex.equipment}
                        </span>
                      </div>
                      <h4 className="text-xs font-black text-textMain">{ex.name}</h4>
                      <p className="text-[10px] text-textMuted mt-0.5">{ex.subTargets}</p>
                      <p className="text-[10px] text-textMuted/80 mt-1 italic">Cue: {ex.cue}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/5">
                    <span className="text-[10px] font-mono text-textMuted">
                      {ex.defaultSets} × {ex.defaultReps} reps
                    </span>
                    <button
                      onClick={() => handleToggleExclude(ex.id)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                        isExcluded
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/5 hover:bg-red-500/20 text-textMuted hover:text-red-300'
                      }`}
                    >
                      {isExcluded ? 'Restore' : 'Exclude'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── MODAL: EDIT HUNTER BODY PROFILE ─── */}
      <AnimatePresence>
        {isProfileOpen && (
          <div className="fixed inset-0 z-[200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#12141e] border border-white/20 rounded-3xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-white">Edit Hunter Profile</h3>
                <button onClick={() => setIsProfileOpen(false)} className="text-textMuted hover:text-white">
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Hunter Name</label>
                  <input
                    type="text"
                    value={profileDraft.name}
                    onChange={e => setProfileDraft({ ...profileDraft, name: e.target.value })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Height (cm)</label>
                  <input
                    type="number"
                    value={profileDraft.heightCm}
                    onChange={e => setProfileDraft({ ...profileDraft, heightCm: Number(e.target.value) || 170 })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Current Weight (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={profileDraft.weightKg}
                    onChange={e => setProfileDraft({ ...profileDraft, weightKg: Number(e.target.value) || 70 })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Target Weight (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={profileDraft.targetWeightKg}
                    onChange={e => setProfileDraft({ ...profileDraft, targetWeightKg: Number(e.target.value) || 70 })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Goal</label>
                  <select
                    value={profileDraft.goal}
                    onChange={e => setProfileDraft({ ...profileDraft, goal: e.target.value as any })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value="Lose Fat">Lose Fat</option>
                    <option value="Build Muscle">Build Muscle</option>
                    <option value="Recomp">Recomp</option>
                    <option value="Maintain">Maintain</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Diet Preference</label>
                  <select
                    value={profileDraft.dietPreference || 'non-veg'}
                    onChange={e => setProfileDraft({ ...profileDraft, dietPreference: e.target.value as DietPreference })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value="veg">Vegetarian</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="non-veg">Non-Veg</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Equipment</label>
                  <select
                    value={profileDraft.equipment}
                    onChange={e => setProfileDraft({ ...profileDraft, equipment: e.target.value as any })}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value="Bodyweight Only">Bodyweight Only</option>
                    <option value="Home / Dumbbells">Home / Dumbbells</option>
                    <option value="Full gym">Full gym</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => setIsProfileOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-white/5 text-textMuted text-xs font-bold uppercase"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    await onSaveProfile(profileDraft, excludedIds);
                    setIsProfileOpen(false);
                    toast.success('Hunter Body Profile saved & synced!');
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-sky-500 text-black text-xs font-black uppercase"
                >
                  Save Hunter Profile
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── MODAL: CREATE CUSTOM SPLIT ─── */}
      <AnimatePresence>
        {isCustomModalOpen && (
          <div className="fixed inset-0 z-[200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#12141e] border border-white/20 rounded-3xl p-6 w-full max-w-md space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-white">Create Custom Workout Split</h3>
                <button onClick={() => setIsCustomModalOpen(false)} className="text-textMuted hover:text-white">
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={handleCreateCustomProgram} className="space-y-3">
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Split Name</label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={e => setCustomTitle(e.target.value)}
                    placeholder="e.g. Upper Arms & Core Blast"
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-textMuted block mb-1">Target Muscle Groups</label>
                  <div className="flex flex-wrap gap-1.5">
                    {(['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Abs', 'Forearms'] as const).map(m => {
                      const active = customMuscles.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() =>
                            setCustomMuscles(prev => (active ? prev.filter(x => x !== m) : [...prev, m]))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border ${
                            active ? 'bg-sky-500 text-black border-sky-400' : 'bg-white/5 text-textMuted border-white/10'
                          }`}
                        >
                          {m}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsCustomModalOpen(false)}
                    className="flex-1 py-2.5 rounded-xl bg-white/5 text-textMuted text-xs font-bold uppercase"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-sky-500 text-black text-xs font-black uppercase"
                  >
                    Save &amp; Activate Split
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
