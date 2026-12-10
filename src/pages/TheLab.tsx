import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Activity, HeartPulse, Moon, Scale, Droplets, 
  Plus, Trash2, Sparkles, RefreshCw, Check, 
  Dumbbell, X, BarChart3, Apple, Timer, Pencil
} from 'lucide-react';
import { useProgression } from '../hooks/useProgression';
import { audio } from '../lib/audio';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabaseClient';
import { generateBioMissions, isApiKeyConfigured } from '../lib/aiService';
import { getLocalDateString, getPreviousLocalDateString, buildExecutionLogId } from '../lib/utils';
import { syncHabitFromExternal, incrementMatchingTargetMilestone } from '../lib/autoSync';
import { ResponsiveContainer, ComposedChart, Line, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { AriseBodyModule, type AriseDailyCloudState, type AriseLastWeightEntry } from '../components/AriseBodyModule';
import type { AriseBodyProfile, AriseProgramTemplate, AriseWorkoutSessionRecord } from '../lib/ariseData';
import { fetchWorkoutHistoryFromSupabase, syncWorkoutSessionToSupabase } from '../lib/ariseSync';

// ─── TYPES ─────────────────────────────────────────────────────────────
export type BioCategory = 'workout' | 'hydration' | 'sleep' | 'mass' | 'nutrition' | 'protocol';

export interface BioLedgerEntry {
  id: string;
  title: string;
  category: BioCategory;
  value: number;
  unit: string;
  notes?: string;
  date: string;
  xpAwarded: number;
}

import { type BioMission, DEFAULT_PROTOCOLS } from '../lib/bioProtocols';
export { type BioMission, DEFAULT_PROTOCOLS };

const CATEGORY_CONFIG: Record<BioCategory, { label: string; color: string; bg: string; border: string; text: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = {
  workout:   { label: 'Workout & Training', color: '#10b981', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', text: 'text-emerald-400', icon: Dumbbell },
  hydration: { label: 'Hydration & Fluids', color: '#06b6d4', bg: 'bg-cyan-500/10',    border: 'border-cyan-500/20',    text: 'text-cyan-400',    icon: Droplets },
  sleep:     { label: 'Sleep & Recovery',   color: '#a855f7', bg: 'bg-purple-500/10',  border: 'border-purple-500/20',  text: 'text-purple-400',  icon: Moon },
  mass:      { label: 'Body Mass & Scale',  color: '#3b82f6', bg: 'bg-blue-500/10',    border: 'border-blue-500/20',    text: 'text-blue-400',    icon: Scale },
  nutrition: { label: 'Fuel & Nutrition',   color: '#f59e0b', bg: 'bg-amber-500/10',   border: 'border-amber-500/20',   text: 'text-amber-400',   icon: Apple },
  protocol:  { label: 'Bio Protocol',       color: '#ef4444', bg: 'bg-red-500/10',     border: 'border-red-500/20',     text: 'text-red-400',     icon: Timer },
};

const LEGACY_BIO_SEED_IDS = new Set(['b-1', 'b-2', 'b-3', 'b-4', 'b-5', 'b-6']);

function normalizeBioCategory(cat: string): BioCategory {
  if (cat === 'weight') return 'mass';
  if (cat === 'water') return 'hydration';
  if (cat === 'workout' || cat === 'hydration' || cat === 'sleep' || cat === 'mass' || cat === 'nutrition' || cat === 'protocol') {
    return cat;
  }
  return 'protocol';
}

export function TheLab() {
  const { state, addXp, updateProfile, appendExecutionLog } = useProgression();
  const { xp, level, archetype, goals, displayName } = state;
  const uid = state.userId || displayName || 'operator';

  const todayDateStr = getLocalDateString();

  // ── 1. Health Ledger State (Zero Dummy Data — Real Supabase & Local Persistence) ─
  const ledgerStorageKey = `quantum_health_ledger_${uid}`;
  const hydratedLedgerUidRef = useRef<string | null>(null);
  const [, setDbBiometricsRows] = useState<any[]>([]);

  const mergeAndCleanLedger = (localList: any[], remoteList: any[]): BioLedgerEntry[] => {
    const byId = new Map<string, BioLedgerEntry>();
    const combined = [...(Array.isArray(remoteList) ? remoteList : []), ...(Array.isArray(localList) ? localList : [])];
    for (const raw of combined) {
      if (!raw || !raw.id) continue;
      if (LEGACY_BIO_SEED_IDS.has(String(raw.id))) continue;
      const item: BioLedgerEntry = {
        ...raw,
        category: normalizeBioCategory(String(raw.category || 'protocol')),
      };
      if (!byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values()).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  };

  const readLedgerEntries = (targetKey = ledgerStorageKey): BioLedgerEntry[] => {
    const saved = localStorage.getItem(targetKey);
    const localParsed = saved ? (() => { try { const p = JSON.parse(saved); return Array.isArray(p) ? p : []; } catch { return []; } })() : [];
    const remoteParsed = Array.isArray(state.settings?.healthLedger) ? state.settings.healthLedger : [];
    return mergeAndCleanLedger(localParsed, remoteParsed);
  };

  const [entries, setEntries] = useState<BioLedgerEntry[]>(() => readLedgerEntries(ledgerStorageKey));

  const suppressSelfLedgerEventRef = useRef(false);

  // Re-hydrate safely whenever uid / state.settings.healthLedger resolves asynchronously (prevents empty 'operator' state from overwriting real entries)
  useEffect(() => {
    const targetKey = `quantum_health_ledger_${uid}`;
    if (hydratedLedgerUidRef.current !== targetKey || Array.isArray(state.settings?.healthLedger)) {
      const merged = readLedgerEntries(targetKey);
      const nextSerialized = JSON.stringify(merged);
      hydratedLedgerUidRef.current = targetKey;
      localStorage.setItem(targetKey, nextSerialized);
      setEntries(prev => (JSON.stringify(prev) === nextSerialized ? prev : merged));
    }
  }, [uid, state.settings?.healthLedger]);

  const persistLedgerToProfile = (nextEntries: BioLedgerEntry[]) => {
    const cleaned = mergeAndCleanLedger(nextEntries, []);
    localStorage.setItem(ledgerStorageKey, JSON.stringify(cleaned));
    if (state.displayName) {
      void updateProfile({
        settings: {
          healthLedger: cleaned,
        }
      }).catch(err => console.warn('[TheLab] healthLedger sync warning:', err));
    }
  };

  useEffect(() => {
    if (hydratedLedgerUidRef.current !== ledgerStorageKey) return;
    localStorage.setItem(ledgerStorageKey, JSON.stringify(entries));
    suppressSelfLedgerEventRef.current = true;
    try {
      window.dispatchEvent(new CustomEvent('quantum_health_ledger_updated', { detail: entries }));
    } finally {
      suppressSelfLedgerEventRef.current = false;
    }
  }, [entries, ledgerStorageKey]);

  // Fetch real daily_biometrics rows from Supabase on mount
  useEffect(() => {
    let active = true;
    const loadRemoteBiometrics = async () => {
      if (!supabase) return;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) return;
        const { data, error } = await supabase
          .from('daily_biometrics')
          .select('*')
          .eq('user_id', session.user.id)
          .order('log_date', { ascending: false })
          .limit(14);
        if (!error && Array.isArray(data) && active) {
          setDbBiometricsRows(data);
          const todayRow = data.find((r: any) => r.log_date === todayDateStr);
          if (todayRow) {
            const w = Number(todayRow.weight_kg) || 0;
            const wl = Number(todayRow.water_liters) || 0;
            const sl = Number(todayRow.sleep_hours) || 0;
            if (w > 0 || wl > 0 || sl > 0) {
              setBioStats(prev => ({
                weightKg: prev.weightKg > 0 ? prev.weightKg : w,
                waterLiters: prev.waterLiters > 0 ? prev.waterLiters : wl,
                sleepHours: prev.sleepHours > 0 ? prev.sleepHours : sl,
              }));
            }
          }
        }
      } catch (err) {
        console.warn('[TheLab] daily_biometrics fetch warning:', err);
      }
    };
    void loadRemoteBiometrics();
    return () => { active = false; };
  }, [todayDateStr]);

  const loadCarriedWeight = (ledgerList: BioLedgerEntry[]): number => {
    const ledgerWeight = ledgerList.find(e => e.category === 'mass' && Number(e.value) > 0);
    if (ledgerWeight) return Number(ledgerWeight.value);
    try {
      const prefix = `quantum_pulse_bio_${uid}_`;
      const dates: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) dates.push(k.slice(prefix.length));
      }
      dates.sort((a, b) => b.localeCompare(a));
      for (const d of dates) {
        const parsed = JSON.parse(localStorage.getItem(`${prefix}${d}`) || '{}');
        if (Number(parsed.weightKg) > 0) return Number(parsed.weightKg);
      }
    } catch {}
    return 0;
  };

  // ── 2. Bio Metrics State (Synced with Command Deck & Supabase) ─────────
  const bioStorageKey = `quantum_pulse_bio_${uid}_${todayDateStr}`;
  const [bioStats, setBioStats] = useState(() => {
    const saved =
      localStorage.getItem(bioStorageKey) ||
      localStorage.getItem(`quantum_pulse_bio_default_${todayDateStr}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          weightKg: Number(parsed.weightKg) || loadCarriedWeight(entries),
          waterLiters: Number(parsed.waterLiters) || 0,
          sleepHours: Number(parsed.sleepHours) || 0,
        };
      } catch {}
    }
    return {
      weightKg: loadCarriedWeight(entries),
      waterLiters: 0,
      sleepHours: 0,
    };
  });

  useEffect(() => {
    const syncFromExternalBio = (e?: any) => {
      if (e?.detail) {
        setBioStats(prev => {
          const next = {
            weightKg: e.detail.weightKg !== undefined ? Number(e.detail.weightKg) : prev.weightKg,
            waterLiters: e.detail.waterLiters !== undefined ? Number(e.detail.waterLiters) : prev.waterLiters,
            sleepHours: e.detail.sleepHours !== undefined ? Number(e.detail.sleepHours) : prev.sleepHours,
          };
          return next.weightKg === prev.weightKg && next.waterLiters === prev.waterLiters && next.sleepHours === prev.sleepHours ? prev : next;
        });
      } else {
        const saved = localStorage.getItem(bioStorageKey);
        if (saved) {
          try {
            const parsed = JSON.parse(saved);
            const next = {
              weightKg: Number(parsed.weightKg) || 0,
              waterLiters: Number(parsed.waterLiters) || 0,
              sleepHours: Number(parsed.sleepHours) || 0,
            };
            setBioStats(prev => (
              next.weightKg === prev.weightKg && next.waterLiters === prev.waterLiters && next.sleepHours === prev.sleepHours ? prev : next
            ));
          } catch {}
        }
      }
    };
    const syncFromLedger = () => {
      if (suppressSelfLedgerEventRef.current) return;
      const latest = readLedgerEntries();
      const nextSerialized = JSON.stringify(latest);
      setEntries(prev => (JSON.stringify(prev) === nextSerialized ? prev : latest));
    };
    window.addEventListener('quantum_bio_updated', syncFromExternalBio);
    window.addEventListener('quantum_health_ledger_updated', syncFromLedger);
    return () => {
      window.removeEventListener('quantum_bio_updated', syncFromExternalBio);
      window.removeEventListener('quantum_health_ledger_updated', syncFromLedger);
    };
  }, [bioStorageKey, ledgerStorageKey]);

  const updateSyncedBio = (updated: Partial<typeof bioStats>) => {
    setBioStats(prev => {
      const next = { ...prev, ...updated };
      localStorage.setItem(bioStorageKey, JSON.stringify(next));
      if (!state.userId) {
        localStorage.setItem(`quantum_pulse_bio_default_${todayDateStr}`, JSON.stringify(next));
      }
      window.dispatchEvent(new CustomEvent('quantum_bio_updated', { detail: next }));

      if (supabase) {
        const client = supabase;
        client.auth.getSession().then(async ({ data: { session } }) => {
          if (session?.user) {
            try {
              await client.from('daily_biometrics').upsert({
                user_id: session.user.id,
                log_date: todayDateStr,
                weight_kg: next.weightKg,
                water_liters: next.waterLiters,
                sleep_hours: next.sleepHours,
              }, { onConflict: 'user_id,log_date' });
            } catch (err) {
              console.warn('Supabase bio sync warning:', err);
            }
          }
        });
      }

      return next;
    });
  };

  // ── 3. Bio Protocols / Missions State ────────────────────────────────
  const missionsKey = `quantum_bio_missions_${uid}`;
  const [protocols, setProtocols] = useState<BioMission[]>(() => {
    if (state.settings?.bioMissions && Array.isArray(state.settings.bioMissions)) {
      return state.settings.bioMissions.map((m: BioMission) => ({
        ...m,
        completed: m.lastCompletedDate === todayDateStr ? (m.completed ?? false) : false
      }));
    }
    const saved = localStorage.getItem(missionsKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((m: BioMission) => ({
            ...m,
            completed: m.lastCompletedDate === todayDateStr ? (m.completed ?? false) : false
          }));
        }
      } catch {}
    }
    return [];
  });

  useEffect(() => {
    if (state.settings?.bioMissions && Array.isArray(state.settings.bioMissions)) {
      const mapped = state.settings.bioMissions.map((m: BioMission) => ({
        ...m,
        completed: m.lastCompletedDate === todayDateStr ? (m.completed ?? false) : false
      }));
      const serialized = JSON.stringify(mapped);
      setProtocols(prev => (JSON.stringify(prev) === serialized ? prev : mapped));
    }
  }, [state.settings?.bioMissions, todayDateStr]);

  useEffect(() => {
    if (!state.displayName) return;
    localStorage.setItem(missionsKey, JSON.stringify(protocols));
  }, [protocols, missionsKey, state.displayName]);

  const persistProtocolsToProfile = async (nextProtocols: BioMission[]) => {
    localStorage.setItem(missionsKey, JSON.stringify(nextProtocols));
    try {
      await updateProfile({
        settings: {
          bioMissions: nextProtocols
        }
      });
    } catch (err) {
      console.warn('Profile protocol sync warning:', err);
    }
  };

  const weightGoalKg = Number(
    state.settings?.weightGoal ||
    localStorage.getItem(`quantum_weight_goal_${uid}`) ||
    (!state.userId ? localStorage.getItem('quantum_weight_goal_default') : null) ||
    0
  );

  // ── 4. Dynamically Computed Real Analytics (Zero Fake Floor) ──────────
  const metrics = useMemo(() => {
    let workoutCount = 0;
    let workoutTotalMins = 0;
    let todayWorkoutMins = 0;
    let latestSleep = bioStats.sleepHours;
    let latestWeight = bioStats.weightKg;

    entries.forEach(e => {
      if (e.category === 'workout' || e.category === 'protocol') {
        workoutCount++;
        const m = Number(e.value) || 0;
        workoutTotalMins += m;
        if (e.date === todayDateStr) todayWorkoutMins += m;
      } else if (e.category === 'sleep' && e.date === todayDateStr && Number(e.value) > 0) {
        latestSleep = Math.max(latestSleep, Number(e.value));
      } else if (e.category === 'mass' && Number(e.value) > 0 && latestWeight <= 0) {
        latestWeight = Number(e.value);
      }
    });

    const effectiveWater = Number(bioStats.waterLiters) || 0;
    const waterGoalL = latestWeight > 0 ? Math.max(2.5, Number((latestWeight * 0.035).toFixed(1))) : 3.0;

    // Genuine Dynamic Bio-Readiness Score (0 - 100, starts at 0)
    let readiness = 0;
    if (effectiveWater > 0) {
      readiness += Math.min(30, Math.round((effectiveWater / waterGoalL) * 30));
    }
    if (latestSleep >= 7.0 && latestSleep <= 9.5) {
      readiness += 30;
    } else if (latestSleep > 0) {
      readiness += Math.min(26, Math.round((latestSleep / 7.0) * 26));
    }
    if (todayWorkoutMins > 0) {
      readiness += Math.min(20, Math.round((todayWorkoutMins / 30) * 20));
    }
    const completedProtocols = protocols.filter(p => p.completed).length;
    if (protocols.length > 0 && completedProtocols > 0) {
      readiness += Math.round((completedProtocols / protocols.length) * 20);
    }

    // Category breakdown counts
    const categoryCounts: Record<BioCategory, number> = {
      workout: 0,
      hydration: 0,
      sleep: 0,
      mass: 0,
      nutrition: 0,
      protocol: 0,
    };
    entries.forEach(e => {
      if (categoryCounts[e.category] !== undefined) {
        categoryCounts[e.category]++;
      }
    });

    return {
      readiness: Math.min(100, Math.max(0, readiness)),
      workoutCount,
      workoutTotalMins,
      waterLiters: Number(effectiveWater.toFixed(2)),
      waterGoalL,
      sleepHours: Number(latestSleep.toFixed(1)),
      weightKg: Number(latestWeight.toFixed(1)),
      categoryCounts,
    };
  }, [entries, bioStats, protocols, todayDateStr]);

  const [trendTab, setTrendTab] = useState<'recovery' | 'conditioning' | 'mass'>('recovery');

  // ── 4B. Real 14-Day Multi-Series Bio-Trend Dataset ────────────────────
  const bioTrend14Days = useMemo(() => {
    const days: { label: string; date: string; water: number; sleep: number; conditioning: number; weight: number | null }[] = [];
    let lastWeight: number | null = null;

    for (let i = 13; i >= 0; i--) {
      const dStr = getPreviousLocalDateString(new Date(), i);
      const dt = new Date(`${dStr}T12:00:00`);
      const label = i === 0 ? 'Today' : dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

      let water = 0;
      let sleep = 0;
      let conditioning = 0;
      let dayWeight: number | null = null;

      try {
        const raw =
          localStorage.getItem(`quantum_pulse_bio_${uid}_${dStr}`) ||
          (i === 0 ? localStorage.getItem(`quantum_pulse_bio_default_${dStr}`) : null);
        if (raw) {
          const p = JSON.parse(raw);
          water = Number(p.waterLiters) || 0;
          sleep = Number(p.sleepHours) || 0;
          if (Number(p.weightKg) > 0) dayWeight = Number(p.weightKg);
        }
      } catch {}

      entries.forEach(e => {
        if (e.date !== dStr) return;
        const val = Number(e.value) || 0;
        if (e.category === 'workout' || e.category === 'protocol') conditioning += val;
        else if (e.category === 'hydration' && water === 0) water += val;
        else if (e.category === 'sleep' && val > sleep) sleep = val;
        else if (e.category === 'mass' && val > 0) dayWeight = val;
      });

      if (dayWeight !== null && dayWeight > 0) lastWeight = dayWeight;
      days.push({
        label,
        date: dStr,
        water: Number(water.toFixed(2)),
        sleep: Number(sleep.toFixed(1)),
        conditioning: Math.round(conditioning),
        weight: dayWeight ?? lastWeight,
      });
    }
    return days;
  }, [entries, uid, bioStats]);

  // ── 5. Modal & Form State ───────────────────────────────────────────
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [filterCategory, setFilterCategory] = useState<'all' | BioCategory>('all');
  const [mTitle, setMTitle] = useState('');
  const [mCategory, setMCategory] = useState<BioCategory>('workout');
  const [mValue, setMValue] = useState('');
  const [mUnit, setMUnit] = useState('mins');
  const [mNotes, setMNotes] = useState('');
  const [generating, setGenerating] = useState(false);
  const [labTab, setLabTab] = useState<'quest' | 'nutrition' | 'library' | 'history' | 'telemetry'>('quest');
  const [isRelaxMode, setIsRelaxMode] = useState<boolean>(() => localStorage.getItem(`quantum_pulse_energy_${uid}`) === 'survival');

  useEffect(() => {
    const syncRelax = () => setIsRelaxMode(localStorage.getItem(`quantum_pulse_energy_${uid}`) === 'survival');
    const handleSubTab = (e: any) => {
      const tab = e?.detail;
      if (tab === 'quest' || tab === 'nutrition' || tab === 'library' || tab === 'history' || tab === 'telemetry') {
        setLabTab(tab);
      }
    };
    window.addEventListener('quantum_energy_mode_changed', syncRelax);
    window.addEventListener('quantum_lab_subtab', handleSubTab);
    return () => {
      window.removeEventListener('quantum_energy_mode_changed', syncRelax);
      window.removeEventListener('quantum_lab_subtab', handleSubTab);
    };
  }, [uid]);

  // Hydrate normalized workout_sessions & workout_sets from Supabase for cross-device continuity
  const [remoteWorkouts, setRemoteWorkouts] = useState<AriseWorkoutSessionRecord[]>([]);
  useEffect(() => {
    let active = true;
    void fetchWorkoutHistoryFromSupabase().then(rows => {
      if (active && rows.length > 0) setRemoteWorkouts(rows);
    });
    return () => { active = false; };
  }, [uid]);

  const handleSaveAriseProfile = async (
    nextProf: AriseBodyProfile,
    extra?: string[] | { excludedExerciseIds?: string[] }
  ) => {
    const resolvedExcluded = Array.isArray(extra) ? extra : extra?.excludedExerciseIds;
    await updateProfile({
      settings: {
        ...(state.settings || {}),
        ariseProfile: nextProf,
        ...(resolvedExcluded !== undefined ? { ariseExcludedExercises: resolvedExcluded } : {}),
      },
    });
  };

  const handleSyncAriseState = async (patch: {
    ariseDailyState?: AriseDailyCloudState;
    ariseCompletedDates?: string[];
    ariseLastWeights?: Record<string, AriseLastWeightEntry>;
    ariseCustomPrograms?: AriseProgramTemplate[];
    ariseExcludedExercises?: string[];
    ariseStats?: { totalAriseWorkouts: number; totalVolumeKg: number };
    ariseWorkoutHistory?: AriseWorkoutSessionRecord[];
  }) => {
    try {
      if (Array.isArray(patch.ariseWorkoutHistory) && patch.ariseWorkoutHistory.length > 0) {
        const prevList: AriseWorkoutSessionRecord[] = Array.isArray(state.settings?.ariseWorkoutHistory)
          ? state.settings.ariseWorkoutHistory
          : [];
        const prevMap = new Map(prevList.map(s => [s.sessionId, JSON.stringify(s)]));
        const changedSessions = patch.ariseWorkoutHistory.filter(
          s => prevMap.get(s.sessionId) !== JSON.stringify(s)
        );
        const toSync = changedSessions.length > 0 ? changedSessions : [patch.ariseWorkoutHistory[0]];
        toSync.forEach(sess => void syncWorkoutSessionToSupabase(sess));
      }
      await updateProfile({
        settings: {
          ...(state.settings || {}),
          ...patch,
        },
      });
    } catch (err) {
      console.warn('[Arise] cloud sync warning:', err);
    }
  };

  const handleQuickWaterCup = async (litersAdded: number) => {
    const nextW = Number((bioStats.waterLiters + litersAdded).toFixed(2));
    updateSyncedBio({ waterLiters: nextW });
    const newEntry: BioLedgerEntry = {
      id: `water-${Date.now()}`,
      title: 'Quick Hydration (+250ml Cup)',
      category: 'hydration',
      value: litersAdded,
      unit: 'L',
      date: todayDateStr,
      xpAwarded: 5,
    };
    const nextList = [newEntry, ...entries];
    setEntries(nextList);
    persistLedgerToProfile(nextList);
    await addXp('Health', 'Hydration: +250ml Cup', 5);
    if (nextW >= metrics.waterGoalL) {
      syncHabitFromExternal(uid, /water|hydrat|fluid|drink/i, todayDateStr, 'Health', 'hydration');
    }
    toast.success(`💧 +250ml logged (${nextW.toFixed(2)}L / ${metrics.waterGoalL}L)`);
  };

  const handleCompleteAriseQuest = async (payload: {
    questTitle: string;
    durationMins: number;
    setsCompleted: number;
    totalSets: number;
    totalVolumeKg?: number;
    xpAward: number;
  }) => {
    const { questTitle, durationMins, setsCompleted, totalSets, totalVolumeKg = 0, xpAward } = payload;
    await addXp('Health', `Arise Quest: ${questTitle}`, xpAward);

    const nextEntry: BioLedgerEntry = {
      id: `arise-${Date.now()}`,
      title: `Arise: ${questTitle} (${setsCompleted}/${totalSets} sets)`,
      category: 'workout',
      value: durationMins,
      unit: 'mins',
      notes: `${setsCompleted}/${totalSets} sets cleared${totalVolumeKg > 0 ? ` · ${totalVolumeKg.toLocaleString()} kg volume` : ''}`,
      date: todayDateStr,
      xpAwarded: xpAward,
    };
    const nextList = [nextEntry, ...entries];
    setEntries(nextList);
    persistLedgerToProfile(nextList);

    await appendExecutionLog({
      id: buildExecutionLogId('lab', `arise-${todayDateStr}`, todayDateStr),
      task_id: `arise-${todayDateStr}`,
      task_title: nextEntry.title,
      title: nextEntry.title,
      pillar: 'Health',
      date: todayDateStr,
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
      duration_spent_mins: durationMins,
      xp_earned: xpAward,
      status: 'completed',
    });

    syncHabitFromExternal(uid, /workout|arise|training|mobility|strength|exercise|quest/i, todayDateStr, 'Health', 'arise_workout');
    await incrementMatchingTargetMilestone('Health', /arise|workout|exercise|quest/i, 1, state.settings, updateProfile, undefined, uid);
    toast.success(`⚔️ ${questTitle} Cleared! +${xpAward} Body XP`, { duration: 4500 });
    audio.playSuccess();
  };

  const handleLogAriseNutrition = async (slotTitle: string, xpAward: number) => {
    await addXp('Health', `Nutrition Plan: ${slotTitle}`, xpAward);
    const nextEntry: BioLedgerEntry = {
      id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `Nutrition: ${slotTitle}`,
      category: 'nutrition',
      value: 1,
      unit: 'meal',
      date: todayDateStr,
      xpAwarded: xpAward,
    };
    const nextList = [nextEntry, ...entries];
    setEntries(nextList);
    persistLedgerToProfile(nextList);
    toast.success(`🍎 ${slotTitle} logged (+${xpAward} Body XP)`);
  };

  // Quick unit synchronization when category changes
  const handleCategorySelect = (cat: BioCategory) => {
    setMCategory(cat);
    if (cat === 'workout') setMUnit('mins');
    else if (cat === 'hydration') setMUnit('L');
    else if (cat === 'sleep') setMUnit('hrs');
    else if (cat === 'mass') setMUnit('kg');
    else if (cat === 'nutrition') setMUnit('kcal');
    else if (cat === 'protocol') setMUnit('mins');
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(mValue);
    if (!mTitle.trim() || isNaN(val) || val <= 0) {
      toast.error('Please enter a valid title and positive numeric metric');
      return;
    }

    audio.playSuccess();
    const xpMap: Record<BioCategory, number> = {
      workout: 45,
      hydration: 20,
      sleep: 30,
      mass: 20,
      nutrition: 25,
      protocol: 40,
    };
    const earnedXp = xpMap[mCategory] || 25;

    const newEntry: BioLedgerEntry = {
      id: `b-${Date.now()}`,
      title: mTitle.trim(),
      category: mCategory,
      value: val,
      unit: mUnit.trim() || 'units',
      notes: mNotes.trim() || undefined,
      date: todayDateStr,
      xpAwarded: earnedXp,
    };

    setEntries(prev => {
      const next = [newEntry, ...prev];
      persistLedgerToProfile(next);
      return next;
    });

    // Update synced bio state if applicable & auto-check matching habits
    if (mCategory === 'hydration') {
      const nextW = Number((bioStats.waterLiters + val).toFixed(1));
      updateSyncedBio({ waterLiters: nextW });
      if (nextW >= metrics.waterGoalL) {
        syncHabitFromExternal(uid, /water|hydrat|fluid|drink/i, todayDateStr, 'Health', 'hydration');
      }
    } else if (mCategory === 'mass') {
      updateSyncedBio({ weightKg: val });
    } else if (mCategory === 'sleep') {
      updateSyncedBio({ sleepHours: val });
      if (val >= 6.5) {
        syncHabitFromExternal(uid, /sleep|circadian|rest/i, todayDateStr);
      }
    } else if (mCategory === 'workout' || mCategory === 'protocol') {
      syncHabitFromExternal(uid, /workout|strength|mobility|gym|run|pushup|cardio|movement/i, todayDateStr, 'Health');
      await incrementMatchingTargetMilestone('Health', /gym|workout|session|training/i, 1, state.settings, updateProfile, `ms_health_${todayDateStr}`);
    }

    // Award Health XP directly
    const awardedHealthXp = await addXp('Health', `Health Lab: ${mTitle.trim()}`, earnedXp);

    // Sync Sleep & Bio-Metric logs to Engagement Execution History under Health pillar
    const durationMins = mCategory === 'sleep'
      ? Math.max(30, Math.round(val * 60))
      : mCategory === 'workout' || mCategory === 'protocol'
      ? Math.max(5, Math.round(val))
      : 10;

    await appendExecutionLog({
      id: mCategory === 'sleep'
        ? buildExecutionLogId('sleep_daily', 'sleep', todayDateStr)
        : mCategory === 'hydration' || mCategory === 'mass'
        ? buildExecutionLogId('bio_daily', mCategory, todayDateStr)
        : buildExecutionLogId('lab', mCategory, todayDateStr, String(Date.now())),
      task_id: mCategory === 'sleep' ? 'sleep-recovery' : `lab-${mCategory}`,
      title: mCategory === 'sleep' ? `Sleep Log: ${mTitle.trim()} (${val}h)` : `Health Lab: ${mTitle.trim()}`,
      pillar: 'Health',
      scheduled_start: mCategory === 'sleep' ? '23:00' : '00:00',
      scheduled_end: mCategory === 'sleep' ? '06:30' : '00:15',
      scheduled_duration: mCategory === 'sleep' ? 480 : durationMins,
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
      duration_spent: durationMins,
      status: 'completed',
      reason: `Logged in Health Lab (${val} ${mUnit.trim() || 'units'})`,
      xp_base: awardedHealthXp,
      xp_max_assigned: earnedXp,
      xp_earned: awardedHealthXp,
      date: todayDateStr,
    });

    toast.success(`🎉 Bio-Metric Logged! +${awardedHealthXp} Health XP`);

    setMTitle('');
    setMValue('');
    setMNotes('');
    setIsModalOpen(false);
  };

  const handleDeleteEntry = (id: string) => {
    audio.playClick();
    setEntries(prev => {
      const next = prev.filter(e => e.id !== id);
      persistLedgerToProfile(next);
      return next;
    });
    toast.success('Log entry removed from Health Ledger');
  };

  // Quick hydration shortcut (synced with anti-farm hydration lock & habit auto-sync)
  const handleQuickWaterAdd = async (liters: number) => {
    const prevWater = bioStats.waterLiters;
    const nextWater = Math.min(8, Number((prevWater + liters).toFixed(2)));
    updateSyncedBio({ waterLiters: nextWater });

    let xpToAward = 0;
    try {
      const locksKey = `quantum_pulse_xplocks_${uid}`;
      const locks = JSON.parse(localStorage.getItem(locksKey) || '{}');
      const tier = Math.floor(nextWater);
      const prevTier = Math.floor(prevWater);
      if (tier > prevTier && tier <= 4) {
        const lockKey = `bio_water_${tier}L_${todayDateStr}`;
        if (!locks[lockKey]) {
          locks[lockKey] = true;
          localStorage.setItem(locksKey, JSON.stringify(locks));
          xpToAward = 10;
        }
      }
    } catch {}

    const newEntry: BioLedgerEntry = {
      id: `b-h-${Date.now()}`,
      title: `Hydration Protocol (+${liters}L)`,
      category: 'hydration',
      value: liters,
      unit: 'L',
      notes: 'Quick logged via Health Lab fluid button',
      date: todayDateStr,
      xpAwarded: xpToAward,
    };
    setEntries(prev => {
      const next = [newEntry, ...prev];
      persistLedgerToProfile(next);
      return next;
    });

    if (nextWater >= metrics.waterGoalL) {
      syncHabitFromExternal(uid, /water|hydrat|fluid|drink/i, todayDateStr, 'Health', 'hydration');
    }

    if (xpToAward > 0) {
      audio.playSuccess();
      const earned = await addXp('Health', `Hydration logged (+${liters}L)`, xpToAward);
      await appendExecutionLog({
        id: buildExecutionLogId('bio_daily', 'hydration', todayDateStr),
        task_id: 'bio-hydration',
        title: `Hydration Intake (${nextWater.toFixed(1)}L)`,
        pillar: 'Health',
        scheduled_start: '00:00',
        scheduled_end: '00:15',
        scheduled_duration: 15,
        started_at: new Date().toISOString(),
        ended_at: new Date().toISOString(),
        duration_spent: 10,
        status: nextWater >= metrics.waterGoalL ? 'completed' : 'left_midway',
        reason: `Daily hydration reached ${nextWater.toFixed(1)}L`,
        xp_base: earned,
        xp_max_assigned: 40,
        xp_earned: earned,
        date: todayDateStr,
      });
      toast.success(`💧 +${liters}L Water logged (${nextWater}L)! +${earned} Health XP`);
    } else {
      audio.playClick();
      await appendExecutionLog({
        id: buildExecutionLogId('bio_daily', 'hydration', todayDateStr),
        task_id: 'bio-hydration',
        title: `Hydration Intake (${nextWater.toFixed(1)}L)`,
        pillar: 'Health',
        scheduled_start: '00:00',
        scheduled_end: '00:15',
        scheduled_duration: 15,
        started_at: new Date().toISOString(),
        ended_at: new Date().toISOString(),
        duration_spent: 10,
        status: nextWater >= metrics.waterGoalL ? 'completed' : 'left_midway',
        reason: `Daily hydration reached ${nextWater.toFixed(1)}L`,
        xp_base: 0,
        xp_max_assigned: 40,
        xp_earned: 0,
        date: todayDateStr,
      });
      toast.success(`💧 +${liters}L Water logged (${nextWater}L today)`);
    }
  };

  // Add / Edit / Delete Protocol Modal State
  const [protocolModalOpen, setProtocolModalOpen] = useState(false);
  const [editingProtocol, setEditingProtocol] = useState<BioMission | null>(null);
  const [protocolForm, setProtocolForm] = useState<{
    title: string;
    time: string;
    xp: number;
    difficulty: 'Easy' | 'Medium' | 'Hard';
  }>({
    title: '',
    time: '15 min',
    xp: 30,
    difficulty: 'Medium',
  });

  const handleOpenAddProtocol = () => {
    setEditingProtocol(null);
    setProtocolForm({ title: '', time: '15 min', xp: 30, difficulty: 'Medium' });
    setProtocolModalOpen(true);
  };

  const handleOpenEditProtocol = (p: BioMission, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingProtocol(p);
    setProtocolForm({
      title: p.title,
      time: p.time,
      xp: p.xp,
      difficulty: p.difficulty,
    });
    setProtocolModalOpen(true);
  };

  const handleDeleteProtocol = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    audio.playClick();
    const next = protocols.filter(p => p.id !== id);
    setProtocols(next);
    await persistProtocolsToProfile(next);
    toast.success('Protocol removed.');
  };

  const handleSaveProtocol = async () => {
    if (!protocolForm.title.trim()) {
      toast.error('Protocol title required.');
      return;
    }
    audio.playSuccess();
    let next: BioMission[];
    if (editingProtocol) {
      next = protocols.map(p => p.id === editingProtocol.id ? { ...p, ...protocolForm, title: protocolForm.title.trim() } : p);
      toast.success('Protocol updated.');
    } else {
      const newProtocol: BioMission = {
        id: `bp-${Date.now()}`,
        title: protocolForm.title.trim(),
        time: protocolForm.time.trim() || '15 min',
        xp: Number(protocolForm.xp) || 30,
        difficulty: protocolForm.difficulty,
        completed: false,
      };
      next = [newProtocol, ...protocols];
      toast.success('New health protocol created!');
    }
    setProtocols(next);
    await persistProtocolsToProfile(next);
    setProtocolModalOpen(false);
  };

  // Complete / uncomplete a bio protocol mission
  const handleCompleteProtocol = async (id: string) => {
    const mission = protocols.find(p => p.id === id);
    if (!mission) return;

    if (mission.completed) {
      audio.playClick();
      const next = protocols.map(p => p.id === id ? { ...p, completed: false } : p);
      setProtocols(next);
      await persistProtocolsToProfile(next);
      toast.success('Protocol marked pending.');
      return;
    }

    audio.playSuccess();
    const next = protocols.map(p => p.id === id ? { ...p, completed: true, lastCompletedDate: todayDateStr } : p);
    setProtocols(next);
    await persistProtocolsToProfile(next);

    const parsedMins = parseFloat(mission.time) || 15;
    const earned = await addXp('Health', `Lab: ${mission.title}`, mission.xp);

    // Record into Health Ledger & Execution History
    const newEntry: BioLedgerEntry = {
      id: `b-p-${Date.now()}`,
      title: mission.title,
      category: 'protocol',
      value: parsedMins,
      unit: 'mins',
      notes: `Mastered ${mission.difficulty} protocol`,
      date: todayDateStr,
      xpAwarded: earned,
    };
    setEntries(prev => {
      const next = [newEntry, ...prev];
      persistLedgerToProfile(next);
      return next;
    });

    await appendExecutionLog({
      id: `lab-bp-${Date.now()}`,
      task_id: mission.id,
      title: `Health Lab: ${mission.title}`,
      pillar: 'Health',
      scheduled_start: '00:00',
      scheduled_end: '00:15',
      scheduled_duration: parsedMins,
      started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(),
      duration_spent: parsedMins,
      status: 'completed',
      reason: 'Mastered in Health Lab',
      xp_base: mission.xp,
      xp_max_assigned: mission.xp,
      xp_earned: earned,
      date: todayDateStr
    });

    syncHabitFromExternal(uid, /workout|strength|mobility|gym|run|pushup|cardio|movement/i, todayDateStr, 'Health');
    await incrementMatchingTargetMilestone('Health', /gym|workout|session|training/i, 1, state.settings, updateProfile, `ms_health_${todayDateStr}`);

    toast.success(`⚡ Protocol Mastered! +${earned} Health XP`);
  };

  // Generate AI Bio Protocols
  const handleGenerateAI = async () => {
    if (!isApiKeyConfigured()) {
      toast.error('Gemini API Key missing. Please configure your key in System Settings (Control Room).');
      return;
    }

    setGenerating(true);
    audio.playClick();

    try {
      const generated = await generateBioMissions(
        archetype || 'None',
        level.Health || 1,
        Array.isArray(goals) ? goals.join(', ') : (goals || '')
      );

      const parsed: BioMission[] = generated.map((m, idx) => ({
        id: `ai-bio-${Date.now()}-${idx}`,
        title: m.title,
        xp: m.xpAward,
        time: m.timeRequired,
        difficulty: m.difficulty,
        completed: false,
      }));

      setProtocols(parsed);
      await persistProtocolsToProfile(parsed);
      toast.success('Bespoke AI Bio-Missions Calibrated!');
      audio.playSuccess();
    } catch (e: any) {
      console.error(e);
      toast.error(e.message || 'Failed to calibrate AI bio-hacking protocols.');
    } finally {
      setGenerating(false);
    }
  };

  // Filtered ledger entries
  const displayedEntries = useMemo(() => {
    if (filterCategory === 'all') return entries;
    return entries.filter(e => e.category === filterCategory);
  }, [entries, filterCategory]);

  return (
    <div className="flex-1 h-full flex flex-col p-3.5 sm:p-6 md:p-8 overflow-y-auto scrollbar-none bg-background/50 space-y-6 pb-32 md:pb-8">
      {/* ─── HEADER (MIRRORING THE VAULT) ─── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-4">
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 shadow-[0_0_20px_rgba(16,185,129,0.15)]">
            <HeartPulse size={28} className="text-emerald-400" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-black text-textMain tracking-tighter uppercase">BODY &amp; ARISE LAB</h1>
            <p className="text-xs md:text-sm text-textMuted font-medium">Hunter Daily Quests, Structured Nutrition &amp; Real Bio-Telemetry</p>
          </div>
        </div>

        <button
          onClick={() => {
            audio.playClick();
            setIsModalOpen(true);
          }}
          className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-500 text-black font-black text-xs uppercase tracking-wider hover:scale-105 transition-all shadow-[0_0_15px_rgba(16,185,129,0.3)] self-start sm:self-auto"
        >
          <Plus size={16} />
          <span>Log Bio Metric</span>
        </button>
      </div>

      {/* ─── ARISE & BIO LAB TAB SWITCHER ─── */}
      <div className="flex flex-wrap gap-2 bg-white/[0.02] border border-white/10 p-1.5 rounded-2xl w-fit">
        {[
          { id: 'quest' as const, label: '⚔️ Daily Quest' },
          { id: 'history' as const, label: '📅 Workout History' },
          { id: 'nutrition' as const, label: '🍎 Nutrition & BMI' },
          { id: 'library' as const, label: '🏋️ Exercise Library' },
          { id: 'telemetry' as const, label: '🩺 Bio-Telemetry & Logs' },
        ].map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setLabTab(t.id); audio.playClick(); }}
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
              labTab === t.id
                ? 'bg-emerald-500 text-black shadow-[0_0_18px_rgba(16,185,129,0.25)]'
                : 'text-textMuted hover:text-textMain'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {labTab !== 'telemetry' && (
        <AriseBodyModule
          subTab={labTab}
          uid={uid}
          bodyLevel={level.Health || 1}
          streak={state.streakCount || 0}
          isRelaxMode={isRelaxMode}
          savedProfile={state.settings?.ariseProfile}
          savedExcludedIds={Array.isArray(state.settings?.ariseExcludedExercises) ? state.settings.ariseExcludedExercises : []}
          savedQuestCount={metrics.workoutCount}
          savedDailyState={state.settings?.ariseDailyState}
          savedCompletedDates={Array.isArray(state.settings?.ariseCompletedDates) ? state.settings.ariseCompletedDates : []}
          savedLastWeights={state.settings?.ariseLastWeights || {}}
          savedCustomPrograms={Array.isArray(state.settings?.ariseCustomPrograms) ? state.settings.ariseCustomPrograms : []}
          savedAriseStats={state.settings?.ariseStats}
          savedBioWaterLiters={bioStats.waterLiters}
          savedWeightHistory={entries
            .filter(e => e.category === 'mass' && Number(e.value) > 0)
            .map(e => ({ date: e.date, weightKg: Number(e.value) }))
            .reverse()}
          savedWorkoutHistory={(() => {
            const settingsHist: AriseWorkoutSessionRecord[] = Array.isArray(state.settings?.ariseWorkoutHistory) ? state.settings.ariseWorkoutHistory : [];
            const byId = new Map<string, AriseWorkoutSessionRecord>();
            [...settingsHist, ...remoteWorkouts].forEach(s => {
              if (s?.sessionId && !byId.has(s.sessionId)) byId.set(s.sessionId, s);
            });
            return Array.from(byId.values()).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
          })()}
          onSyncAriseState={handleSyncAriseState}
          onSaveProfile={handleSaveAriseProfile}
          onCompleteQuest={handleCompleteAriseQuest}
          onLogNutritionCheck={handleLogAriseNutrition}
          onQuickWaterCup={handleQuickWaterCup}
        />
      )}

      {labTab === 'telemetry' && (
      <>
      {/* ─── ROW 1: HERO STATS CARD + BENTO KPI CARDS ─── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Vitality Hero Card */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel p-6 md:p-8 border border-emerald-500/20 rounded-3xl relative overflow-hidden group flex flex-col justify-between"
        >
          <div className="absolute top-0 right-0 p-6 opacity-5 group-hover:opacity-10 transition-opacity">
            <Activity size={130} className="text-emerald-500" />
          </div>
          <div className="relative z-10 space-y-4">
            <div className="flex items-center space-x-2">
              <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <h2 className="text-xs font-black text-emerald-400 uppercase tracking-[0.2em]">Bio-Readiness State</h2>
            </div>
            
            <div className="flex items-baseline space-x-3">
              <span className="text-4xl md:text-6xl font-black text-textMain tracking-tighter">
                {metrics.readiness}%
              </span>
              <span className="text-xs font-black uppercase px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/25">
                {metrics.readiness >= 85 ? 'Optimal' : metrics.readiness >= 70 ? 'High Readiness' : 'Recharge Required'}
              </span>
            </div>

            {/* Visual readiness index bar */}
            <div className="space-y-1">
              <div className="w-full bg-white/5 h-2.5 rounded-full overflow-hidden border border-white/5">
                <div 
                  className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400 rounded-full transition-all duration-700" 
                  style={{ width: `${metrics.readiness}%` }}
                />
              </div>
              <p className="text-[10px] text-textMuted font-medium">Computed across hydration, sleep depth, mass & workout output</p>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-white/5 flex items-center justify-between relative z-10">
            <div>
              <p className="text-[10px] font-black text-textMuted uppercase tracking-widest mb-1">Health Pillar</p>
              <p className="text-sm font-mono text-textMain">Lv.{level.Health} <span className="text-textMuted text-xs">({xp.Health.toLocaleString()} XP)</span></p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-black text-textMuted uppercase tracking-widest mb-1">Biological Rank</p>
              <p className="text-xs font-bold text-emerald-400 uppercase">{level.Health >= 10 ? 'Apex Titan' : level.Health >= 5 ? 'Resilient Guardian' : 'Vitality Adept'}</p>
            </div>
          </div>
        </motion.div>

        {/* Bento KPI Cards */}
        <div className="lg:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Hydration Card */}
          <motion.div 
            whileHover={{ scale: 1.01 }}
            className="glass-panel p-5 border border-white/5 bg-white/[0.02] rounded-2xl flex flex-col justify-between"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400">
                <Droplets size={18} />
              </div>
              <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-widest">Fluid Equilibrium</span>
            </div>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <p className="text-2xl font-black text-textMain">{metrics.waterLiters} / {metrics.waterGoalL}L</p>
                <span className="text-xs font-bold text-cyan-400">{Math.round((metrics.waterLiters / metrics.waterGoalL) * 100)}%</span>
              </div>
              <div className="flex gap-1.5 pt-1">
                <button
                  onClick={() => handleQuickWaterAdd(0.25)}
                  className="flex-1 py-1 px-2 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 text-[10px] font-black uppercase tracking-wider transition-all"
                >
                  +250ml
                </button>
                <button
                  onClick={() => handleQuickWaterAdd(0.5)}
                  className="flex-1 py-1 px-2 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 text-[10px] font-black uppercase tracking-wider transition-all"
                >
                  +500ml
                </button>
                <button
                  onClick={() => handleQuickWaterAdd(1.0)}
                  className="flex-1 py-1 px-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 text-[10px] font-black uppercase tracking-wider transition-all"
                >
                  +1.0L
                </button>
              </div>
            </div>
          </motion.div>

          {/* Sleep Card */}
          <motion.div 
            whileHover={{ scale: 1.01 }}
            className="glass-panel p-5 border border-white/5 bg-white/[0.02] rounded-2xl flex flex-col justify-between"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400">
                <Moon size={18} />
              </div>
              <span className="text-[10px] font-bold text-purple-400 uppercase tracking-widest">Circadian Recovery</span>
            </div>
            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <p className="text-2xl font-black text-textMain">{metrics.sleepHours > 0 ? `${metrics.sleepHours} hrs` : 'Unlogged'}</p>
                <span className="text-xs font-bold text-purple-400">
                  {metrics.sleepHours >= 7.0 ? 'Optimal Rest' : metrics.sleepHours > 0 ? 'Needs Sleep' : 'Not Logged'}
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    const next = Math.max(0, Number((metrics.sleepHours - 0.5).toFixed(1)));
                    updateSyncedBio({ sleepHours: next });
                    audio.playClick();
                  }}
                  className="flex-1 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 text-[10px] font-black"
                >
                  -0.5h
                </button>
                <button
                  onClick={() => {
                    const next = Number((metrics.sleepHours + 0.5).toFixed(1));
                    updateSyncedBio({ sleepHours: next });
                    audio.playClick();
                  }}
                  className="flex-1 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 text-[10px] font-black"
                >
                  +0.5h
                </button>
              </div>
            </div>
          </motion.div>

          {/* Body Mass & Conditioning Card */}
          <motion.div 
            className="glass-panel p-5 border border-white/5 bg-white/[0.02] rounded-2xl md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-center space-x-3">
              <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-400 shrink-0">
                <Scale size={20} />
              </div>
              <div>
                <h3 className="text-xs font-black text-textMain uppercase tracking-wider">
                  Body Mass: {metrics.weightKg > 0 ? `${metrics.weightKg} kg` : 'Unlogged'}
                  {weightGoalKg > 0 && (
                    <span className="ml-2 text-primary font-bold">
                      (Target: {weightGoalKg} kg)
                    </span>
                  )}
                </h3>
                <p className="text-[10px] text-textMuted">Cumulative conditioning: {metrics.workoutTotalMins} mins across {metrics.workoutCount} sessions</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const base = metrics.weightKg > 0 ? metrics.weightKg : 70.0;
                  const next = Math.max(30, Number((base - 0.2).toFixed(1)));
                  updateSyncedBio({ weightKg: next });
                  audio.playClick();
                }}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-black text-zinc-300"
              >
                -0.2 kg
              </button>
              <button
                onClick={() => {
                  const base = metrics.weightKg > 0 ? metrics.weightKg : 70.0;
                  const next = Number((base + 0.2).toFixed(1));
                  updateSyncedBio({ weightKg: next });
                  audio.playClick();
                }}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-black text-zinc-300"
              >
                +0.2 kg
              </button>
            </div>
          </motion.div>
        </div>
      </div>

      {/* ─── ROW 1.5: 14-DAY REAL MULTI-SERIES BIO-TREND CHART ─── */}
      <div className="glass-panel p-6 rounded-3xl border border-white/10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-textMain flex items-center gap-2">
              <BarChart3 size={16} className="text-cyan-400" />
              <span>14-Day Real Bio-Trend Telemetry</span>
            </h3>
            <p className="text-[10px] text-textMuted uppercase tracking-wider">Live daily Hydration, Sleep, Conditioning & Mass trajectory</p>
          </div>
          <div className="flex items-center gap-1.5 bg-black/40 p-1 rounded-xl border border-white/10">
            {([
              { id: 'recovery', label: 'Sleep & Water' },
              { id: 'conditioning', label: 'Conditioning (m)' },
              { id: 'mass', label: 'Mass (kg)' },
            ] as const).map(t => (
              <button
                key={t.id}
                onClick={() => {
                  audio.playClick();
                  setTrendTab(t.id);
                }}
                className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                  trendTab === t.id
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : 'text-textMuted hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={bioTrend14Days} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="label" stroke="#71717a" fontSize={10} tickLine={false} />
              <YAxis stroke="#71717a" fontSize={10} tickLine={false} domain={trendTab === 'mass' ? ['auto', 'auto'] : [0, 'auto']} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#121216',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: '12px',
                  fontSize: '11px',
                  color: '#fff',
                }}
              />
              {trendTab === 'recovery' && (
                <>
                  <Bar dataKey="water" name="Hydration (L)" fill="#06b6d4" radius={[4, 4, 0, 0]} barSize={14} />
                  <Line type="monotone" dataKey="sleep" name="Sleep (hrs)" stroke="#a855f7" strokeWidth={2.5} dot={{ r: 3 }} />
                </>
              )}
              {trendTab === 'conditioning' && (
                <Bar dataKey="conditioning" name="Conditioning (mins)" fill="#10b981" radius={[4, 4, 0, 0]} barSize={18} />
              )}
              {trendTab === 'mass' && (
                <Line type="monotone" dataKey="weight" name="Mass (kg)" stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ─── ROW 2: ACTIVE PROTOCOLS (BIO-MISSIONS ENGINE) ─── */}
      <div className="glass-panel p-6 rounded-3xl border border-white/10 bg-black/40 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-textMain flex items-center gap-2">
              <Timer size={16} className="text-emerald-400" />
              <span>Active Bio-Optimization Protocols</span>
            </h3>
            <p className="text-[10px] text-textMuted uppercase tracking-wider">Execute daily micro-protocols to condition nervous & metabolic systems</p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleOpenAddProtocol}
              className="py-1.5 px-3 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer hover:scale-[1.02] active:scale-95"
            >
              <Plus size={12} />
              <span>New Protocol</span>
            </button>
            <button
              onClick={handleGenerateAI}
              disabled={generating}
              className="py-1.5 px-3 bg-white/5 hover:bg-white/10 border border-white/10 text-textMuted hover:text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer"
            >
              {generating ? <RefreshCw size={12} className="animate-spin" /> : <Sparkles size={12} />}
              <span>{generating ? 'Calibrating...' : 'AI Calibrate'}</span>
            </button>
          </div>
        </div>

        {protocols.length === 0 && (
          <div className="p-6 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] text-center space-y-3">
            <p className="text-xs font-bold text-textMuted uppercase tracking-wider">No Bio-Optimization Protocols Configured</p>
            <p className="text-[11px] text-textMuted/70">Create your own daily health protocol or optionally load starter templates.</p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                onClick={handleOpenAddProtocol}
                className="py-1.5 px-3.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all"
              >
                + Create Protocol
              </button>
              <button
                onClick={async () => {
                  audio.playSuccess();
                  const fresh = DEFAULT_PROTOCOLS.map(p => ({ ...p, completed: false }));
                  setProtocols(fresh);
                  await persistProtocolsToProfile(fresh);
                  toast.success('Loaded starter bio-protocols.');
                }}
                className="py-1.5 px-3.5 bg-white/5 hover:bg-white/10 border border-white/10 text-textMuted hover:text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all"
              >
                Load Starter Templates
              </button>
            </div>
          </div>
        )}

        <div className={protocols.length === 0 ? 'hidden' : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3'}>
          {protocols.map(p => (
            <div
              key={p.id}
              onClick={() => handleCompleteProtocol(p.id)}
              className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-3 group/card ${
                p.completed
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-white/[0.02] border-white/5 hover:border-emerald-500/30 hover:bg-white/[0.04]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <div className={`w-6 h-6 rounded-lg flex items-center justify-center border transition-all shrink-0 ${
                    p.completed ? 'bg-emerald-500 border-emerald-500 text-black' : 'border-white/20'
                  }`}>
                    {p.completed && <Check size={14} className="stroke-[3]" />}
                  </div>
                  <h4 className={`text-xs font-bold leading-snug truncate ${p.completed ? 'line-through text-zinc-400' : 'text-textMain'}`}>
                    {p.title}
                  </h4>
                </div>

                <div className="flex items-center gap-1 shrink-0 opacity-70 group-hover/card:opacity-100 transition-opacity">
                  <button
                    onClick={(e) => handleOpenEditProtocol(p, e)}
                    title="Edit Protocol"
                    className="p-1 rounded-md text-textMuted hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <Pencil size={11} />
                  </button>
                  <button
                    onClick={(e) => handleDeleteProtocol(p.id, e)}
                    title="Delete Protocol"
                    className="p-1 rounded-md text-textMuted hover:text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-[10px] pt-1 border-t border-white/5">
                <div className="flex items-center gap-2">
                  <span className="text-textMuted font-mono">{p.time}</span>
                  <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider border ${
                    p.difficulty === 'Hard' ? 'bg-red-500/10 border-red-500/20 text-red-400' :
                    p.difficulty === 'Medium' ? 'bg-amber-500/10 border-amber-500/20 text-amber-400' :
                    'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                  }`}>
                    {p.difficulty}
                  </span>
                </div>
                <span className="font-black text-emerald-400">+{p.xp} Health XP</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ─── ROW 3: HEALTH & BIO LEDGER (MIRRORING VAULT'S TABLE) ─── */}
      <div className="glass-panel p-6 rounded-3xl border border-white/10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-textMain flex items-center gap-2">
              <BarChart3 size={16} className="text-primary" />
              <span>Vitality Ledger & Bio-Logs</span>
            </h3>
            <p className="text-[10px] text-textMuted uppercase tracking-wider">Auditable record of physical training, fluid intake & rest</p>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            {(['all', 'workout', 'hydration', 'sleep', 'mass', 'nutrition', 'protocol'] as const).map(cat => (
              <button
                key={cat}
                onClick={() => {
                  audio.playClick();
                  setFilterCategory(cat);
                }}
                className={`px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap border ${
                  filterCategory === cat
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-white/[0.02] text-textMuted border-white/5 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Ledger Table */}
        <div className="overflow-x-auto rounded-2xl border border-white/5">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.02] text-[10px] uppercase font-bold text-textMuted tracking-wider">
                <th className="p-3.5">Bio-Event / Protocol</th>
                <th className="p-3.5">Category</th>
                <th className="p-3.5">Recorded Value</th>
                <th className="p-3.5">Date</th>
                <th className="p-3.5">Reward</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {displayedEntries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-textMuted text-xs uppercase tracking-wider">
                    No bio logs recorded in this category. Click "Log Bio Metric" to record data.
                  </td>
                </tr>
              ) : (
                displayedEntries.map(e => {
                  const cfg = CATEGORY_CONFIG[e.category] || CATEGORY_CONFIG.workout;
                  const Icon = cfg.icon;
                  return (
                    <tr key={e.id} className="hover:bg-white/[0.02] transition-colors group">
                      <td className="p-3.5 font-bold text-textMain">
                        <div className="flex items-center gap-2.5">
                          <div className={`p-1.5 rounded-lg ${cfg.bg} ${cfg.text} shrink-0`}>
                            <Icon size={14} />
                          </div>
                          <div>
                            <div>{e.title}</div>
                            {e.notes && <div className="text-[10px] text-textMuted font-normal">{e.notes}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5">
                        <span className={`px-2.5 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider border ${cfg.bg} ${cfg.text} ${cfg.border}`}>
                          {e.category}
                        </span>
                      </td>
                      <td className="p-3.5 font-mono font-bold text-textMain">
                        {e.value} {e.unit}
                      </td>
                      <td className="p-3.5 font-mono text-[10px] text-textMuted">
                        {e.date}
                      </td>
                      <td className="p-3.5 font-mono font-bold text-emerald-400">
                        +{e.xpAwarded} XP
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => handleDeleteEntry(e.id)}
                          className="p-1.5 rounded-lg hover:bg-red-500/20 text-zinc-500 hover:text-red-400 transition-colors cursor-pointer"
                          title="Remove entry"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}

      {/* ─── MODAL: LOG HEALTH & BIO METRIC (MIRRORING THE VAULT) ─── */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#11131e] border border-white/20 rounded-3xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
                  <HeartPulse size={16} className="text-emerald-400" />
                  <span>Log Bio Metric & Training</span>
                </h3>
                <button onClick={() => setIsModalOpen(false)} className="text-textMuted hover:text-white">
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleAddEntry} className="space-y-4">
                {/* Category Selector */}
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1.5">
                    Category
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['workout', 'hydration', 'sleep', 'mass', 'nutrition', 'protocol'] as const).map(cat => (
                      <button
                        type="button"
                        key={cat}
                        onClick={() => handleCategorySelect(cat)}
                        className={`py-1.5 px-2 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all ${
                          mCategory === cat
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-white/5 text-textMuted border-white/5 hover:text-white'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1">
                    Protocol / Event Title
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Upper Body Strength, 1.5L Hydration Block..."
                    value={mTitle}
                    onChange={e => setMTitle(e.target.value)}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-500 outline-none"
                  />
                </div>

                {/* Metric Value & Unit */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1">
                      Metric Value
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      placeholder="e.g. 60, 1.5, 7.5..."
                      value={mValue}
                      onChange={e => setMValue(e.target.value)}
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1">
                      Unit
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="mins, L, hrs, kg..."
                      value={mUnit}
                      onChange={e => setMUnit(e.target.value)}
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-500 outline-none"
                    />
                  </div>
                </div>

                {/* Notes */}
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1">
                    Context / Notes (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Focus on progressive overload, good form..."
                    value={mNotes}
                    onChange={e => setMNotes(e.target.value)}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-500 outline-none"
                  />
                </div>

                {/* Submit button */}
                <div className="pt-2">
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider transition-all shadow-[0_0_15px_rgba(16,185,129,0.3)]"
                  >
                    Save to Health Ledger & Earn XP
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {/* ─── MODAL: ADD / EDIT BIO PROTOCOL ─── */}
        {protocolModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-surface border border-white/10 p-6 rounded-3xl w-full max-w-md space-y-4 shadow-2xl relative"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-textMain flex items-center gap-2">
                  <Timer size={16} className="text-emerald-400" />
                  <span>{editingProtocol ? 'Edit Health Protocol' : 'New Health Protocol'}</span>
                </h3>
                <button
                  onClick={() => setProtocolModalOpen(false)}
                  className="text-textMuted hover:text-white transition-colors"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1">
                    Protocol Title
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Zone 2 Cardio 40m, Cold Shower 3m..."
                    value={protocolForm.title}
                    onChange={e => setProtocolForm(prev => ({ ...prev, title: e.target.value }))}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-500 outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1">
                      Target Duration
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 15 min, 30 min..."
                      value={protocolForm.time}
                      onChange={e => setProtocolForm(prev => ({ ...prev, time: e.target.value }))}
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1">
                      Health XP Reward
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={150}
                      value={protocolForm.xp}
                      onChange={e => setProtocolForm(prev => ({ ...prev, xp: parseInt(e.target.value, 10) || 30 }))}
                      className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-500 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase tracking-wider text-textMuted block mb-1.5">
                    Difficulty Tier
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['Easy', 'Medium', 'Hard'] as const).map(d => (
                      <button
                        type="button"
                        key={d}
                        onClick={() => setProtocolForm(prev => ({ ...prev, difficulty: d }))}
                        className={`py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all ${
                          protocolForm.difficulty === d
                            ? d === 'Hard' ? 'bg-red-500/20 text-red-300 border-red-500/40' :
                              d === 'Medium' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' :
                              'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-white/5 text-textMuted border-white/5 hover:text-white'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setProtocolModalOpen(false)}
                    className="flex-1 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-textMuted hover:text-white font-black text-xs uppercase tracking-wider transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveProtocol}
                    className="flex-1 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider transition-all shadow-[0_0_15px_rgba(16,185,129,0.3)]"
                  >
                    {editingProtocol ? 'Update Protocol' : 'Create Protocol'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
