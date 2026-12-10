import { useState, useEffect, useRef, createContext, useContext, useCallback } from 'react';
import type { ReactNode } from 'react';
import { supabase } from '../lib/supabaseClient';
import { format, parseISO, differenceInCalendarDays } from 'date-fns';
import confetti from 'canvas-confetti';
import toast from 'react-hot-toast';
import { audio } from '../lib/audio';
import { notifier } from '../lib/notifications';
import { syncQueue } from '../lib/syncQueue';
import {
  dedupeExecutionLogs,
  normalizeExecutionTaskId,
  appendLocalActivityLog,
  readLocalActivityLogs,
  getLocalDateString,
  clearSharedDefaultStorageKeys,
  isAuthenticatedUid,
} from '../lib/utils';
import {
  MIN_LEVEL,
  MAX_LEVEL,
  ASCENSION_RANKS,
  xpForLevel,
  rawLevelFromXp,
  calculateLevel,
  getRankForLevel,
  getLevelProgress,
  computeStrictQualifiedStreak,
  calendarDayDiff,
  shiftDateString,
  resolveStreakQualification,
  BADGES,
  checkBadgeTriggers,
  type Badge,
} from '../lib/progression';
import { normalizeUserTrack, type UserTrack } from '../lib/trackConfig';

export type Pillar = 'Study' | 'Health' | 'Finance' | 'Mind' | 'Comms';

export {
  MIN_LEVEL,
  MAX_LEVEL,
  ASCENSION_RANKS,
  xpForLevel,
  rawLevelFromXp,
  calculateLevel,
  getRankForLevel,
  getLevelProgress,
  BADGES,
  checkBadgeTriggers,
  type Badge,
};

export interface Buff {
  id: string;
  name: string;
  multiplier: number;
  expiresAt: number;
  type: Pillar | 'Global';
}

export type Archetype = 'Technical Elite' | 'Wealth Architect' | 'Vitality Vanguard' | 'None';

interface ProgressionState {
  userId: string | null;
  xp: Record<Pillar, number>;
  totalXp: number;
  level: Record<Pillar, number>;
  totalLevel: number;
  rank: string;
  streakCount: number;
  lastActivityDate: string | null;
  role: 'user' | 'admin';
  archetype: Archetype;
  goals: string[];
  onboardingCompleted: boolean;
  displayName: string;
  buffs: Buff[];
  theme: string;
  baselineLevel: number;
  timetableXpClaims: Record<string, string[]>;
  userTrack: UserTrack;
  settings?: any;
  earnedBadgeIds: string[];
}

export interface XpBreakdown {
  base: number;
  streakBonus: number;
  archetypeBonus: number;
  phaseBonus?: number;
  phaseName?: string;
  total: number;
}

export interface ReconciliationReport {
  auditedCount: number;
  repairedLogs: number;
  recoveredXp: number;
  totalXp: number;
  message: string;
}

interface ProgressionContextType {
  state: ProgressionState;
  addXp: (pillar: Pillar, actionType: string, baseAmount: number) => Promise<number>;
  addBuff: (buff: Buff) => void;
  setArchetype: (a: Archetype) => Promise<void>;
  updateProfile: (updates: Partial<{ archetype: Archetype; goals: string[]; onboarding_completed: boolean; display_name: string; settings: any }>) => Promise<void>;
  appendExecutionLog: (logEntry: any) => Promise<void>;
  evaluateDailyStreakQualification: (qualified: boolean, dateStr?: string) => Promise<void>;
  setTheme: (theme: string) => void;
  resetProgression: () => Promise<void>;
  showLevelUp: boolean;
  levelUpData: { pillar: Pillar | 'Global'; newLevel: number; newRank?: string } | null;
  closeLevelUp: () => void;
  loading: boolean;
  claimTimetableTaskXp: (taskId: string, pillar: Pillar, label: string, baseAmount: number, claimDate?: string) => Promise<{ awarded: boolean; xpEarned: number; breakdown: XpBreakdown }>;
  refuelStreakShield: (costXp?: number) => Promise<boolean>;
  deductXp: (target: Pillar | Partial<Record<Pillar, number>>, reason: string, amount?: number) => Promise<number>;
  reconcileProgressionHistory: (silent?: boolean) => Promise<ReconciliationReport>;
}

const ProgressionContext = createContext<ProgressionContextType | null>(null);

export function getRank(totalLevel: number): string {
  return getRankForLevel(totalLevel);
}

const EMPTY_PILLAR_XP: Record<Pillar, number> = { Study: 0, Health: 0, Finance: 0, Mind: 0, Comms: 0 };

// ── Get user from local session (no HTTP call, never 403s) ─────────────────
async function getSessionUser() {
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user ?? null;
}

// ── Fetch full profile from DB ─────────────────────────────────────────────
async function fetchProfile(userId: string) {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('total_xp, pillar_xp, streak_count, last_activity_date, role, onboarding_completed, archetype, goals, display_name, settings')
      .eq('id', userId)
      .single();

    if (error) {
      console.error('[useProgression] fetchProfile error:', error.message);
      return null;
    }
    return data;
  } catch (e) {
    console.error('[useProgression] fetchProfile threw:', e);
    return null;
  }
}

function isOnOrAfterResetEpoch(
  ts?: string | null,
  dateStr?: string | null,
  resetEpoch?: string | null
): boolean {
  if (!resetEpoch) return true;
  const resetMs = Date.parse(resetEpoch);
  if (isNaN(resetMs)) return true;
  if (ts) {
    const rowMs = Date.parse(ts);
    if (!isNaN(rowMs)) return rowMs >= resetMs;
  }
  if (dateStr) {
    const resetDate = getLocalDateString(new Date(resetMs));
    return String(dateStr).slice(0, 10) >= resetDate;
  }
  return false;
}

export function ProgressionProvider({ children }: { children: ReactNode }) {
  const [pillarXp, setPillarXp] = useState<Record<Pillar, number>>(EMPTY_PILLAR_XP);
  const [totalXp, setTotalXp] = useState(0);
  const [streakCount, setStreakCount] = useState(0);
  const [lastActivityDate, setLastActivityDate] = useState<string | null>(null);
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [archetype, setArchetype] = useState<Archetype>('None');
  const [goals, setGoals] = useState<string[]>([]);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [userIdState, setUserIdState] = useState<string | null>(null);
  const [buffs, setBuffs] = useState<Buff[]>([]);
  const [theme, setThemeState] = useState('quantum');
  const [showLevelUp, setShowLevelUp] = useState(false);
  const [levelUpData, setLevelUpData] = useState<{
    pillar: Pillar | 'Global';
    newLevel: number;
    newRank?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [baselineLevel, setBaselineLevel] = useState(0);
  const [earnedBadgeIds, setEarnedBadgeIds] = useState<string[]>([]);
  const [timetableXpClaims, setTimetableXpClaims] = useState<Record<string, string[]>>({});
  const [settings, setSettings] = useState<any>({});

  // Refs — always hold latest values, addXp reads from here to avoid stale closures
  const pillarXpRef = useRef(EMPTY_PILLAR_XP);
  const totalXpRef = useRef(0);
  const streakCountRef = useRef(0);
  const lastActivityRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const archetypeRef = useRef<Archetype>('None');
  const buffsRef = useRef<Buff[]>([]);
  const baselineLevelRef = useRef(0);
  const earnedBadgeIdsRef = useRef<string[]>([]);
  const timetableXpClaimsRef = useRef<Record<string, string[]>>({});
  const settingsRef = useRef<any>({});
  const pendingLogWriteRef = useRef<Promise<void>>(Promise.resolve());
  const pendingXpWriteRef = useRef<Promise<void>>(Promise.resolve());

  const runXpWriteSerialized = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const task = pendingXpWriteRef.current.then(fn, fn);
    pendingXpWriteRef.current = task.then(() => undefined, () => undefined);
    return task;
  }, []);

  useEffect(() => { pillarXpRef.current = pillarXp; }, [pillarXp]);
  useEffect(() => { totalXpRef.current = totalXp; }, [totalXp]);
  useEffect(() => { streakCountRef.current = streakCount; }, [streakCount]);
  useEffect(() => { lastActivityRef.current = lastActivityDate; }, [lastActivityDate]);
  useEffect(() => { archetypeRef.current = archetype; }, [archetype]);
  useEffect(() => { buffsRef.current = buffs; }, [buffs]);
  useEffect(() => { baselineLevelRef.current = baselineLevel; }, [baselineLevel]);
  useEffect(() => { earnedBadgeIdsRef.current = earnedBadgeIds; }, [earnedBadgeIds]);
  useEffect(() => { timetableXpClaimsRef.current = timetableXpClaims; }, [timetableXpClaims]);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  // ── Load profile on mount ─────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    function mergeExecutionLogs(a: any[] = [], b: any[] = []): any[] {
      return dedupeExecutionLogs([...a, ...b]);
    }

    async function loadProfile() {
      if (!supabase) {
        const localProg = localStorage.getItem('quantum_progression_default');
        const localSettingsRaw = localStorage.getItem('quantum_profile_settings_default');
        if (!cancelled && localProg) {
          try {
            const p = JSON.parse(localProg);
            setTotalXp(Number(p.totalXp) || 0);
            setPillarXp(p.pillarXp || EMPTY_PILLAR_XP);
            setStreakCount(Number(p.streakCount) || 0);
            setLastActivityDate(p.lastActivityDate || null);
            totalXpRef.current = Number(p.totalXp) || 0;
            pillarXpRef.current = p.pillarXp || EMPTY_PILLAR_XP;
            streakCountRef.current = Number(p.streakCount) || 0;
            lastActivityRef.current = p.lastActivityDate || null;
          } catch {}
        }
        if (!cancelled && localSettingsRaw) {
          try {
            const ls = JSON.parse(localSettingsRaw);
            const cleanedLogs = dedupeExecutionLogs(ls.execution_logs || []);
            const cleanedSettings = { ...ls, execution_logs: cleanedLogs };
            setSettings(cleanedSettings);
            settingsRef.current = cleanedSettings;
            if (Array.isArray(ls.execution_logs) && cleanedLogs.length !== ls.execution_logs.length) {
              localStorage.setItem('quantum_profile_settings_default', JSON.stringify(cleanedSettings));
            }
          } catch {}
        }
        setLoading(false);
        return;
      }

      // FIX: use getSession() — reads from localStorage, no HTTP call, no 403
      const user = await getSessionUser();
      if (!user) {
        // Offline Guest Mode local fallback
        const localProg = localStorage.getItem('quantum_progression_default');
        const localSettingsRaw = localStorage.getItem('quantum_profile_settings_default');
        const guestOnboarding = localStorage.getItem('quantum_onboarding_default') === 'true';
        if (!cancelled) {
          if (localProg) {
            try {
              const p = JSON.parse(localProg);
              setTotalXp(Number(p.totalXp) || 0);
              setPillarXp(p.pillarXp || EMPTY_PILLAR_XP);
              setStreakCount(Number(p.streakCount) || 0);
              setLastActivityDate(p.lastActivityDate || null);
              totalXpRef.current = Number(p.totalXp) || 0;
              pillarXpRef.current = p.pillarXp || EMPTY_PILLAR_XP;
              streakCountRef.current = Number(p.streakCount) || 0;
              lastActivityRef.current = p.lastActivityDate || null;
            } catch {}
          }
          if (localSettingsRaw) {
            try {
              const ls = JSON.parse(localSettingsRaw);
              const cleanedLogs = dedupeExecutionLogs(ls.execution_logs || []);
              const cleanedSettings = { ...ls, execution_logs: cleanedLogs };
              setSettings(cleanedSettings);
              settingsRef.current = cleanedSettings;
              if (Array.isArray(ls.execution_logs) && cleanedLogs.length !== ls.execution_logs.length) {
                localStorage.setItem('quantum_profile_settings_default', JSON.stringify(cleanedSettings));
              }
            } catch {}
          }
          if (guestOnboarding) setOnboardingCompleted(true);
          setLoading(false);
        }
        return;
      }

      userIdRef.current = user.id;
      setUserIdState(user.id);
      try {
        const lastAuthUid = localStorage.getItem('quantum_last_auth_uid');
        if (lastAuthUid && lastAuthUid !== user.id) {
          clearSharedDefaultStorageKeys();
        }
        localStorage.setItem('quantum_last_auth_uid', user.id);
      } catch {}

      const profile = await fetchProfile(user.id);

      if (!cancelled && profile) {
        const dbTotalXp = Number(profile.total_xp) || 0;
        const dbPillarXp: Record<Pillar, number> = {
          ...EMPTY_PILLAR_XP,
          ...((profile.pillar_xp && typeof profile.pillar_xp === 'object') ? (profile.pillar_xp as Partial<Record<Pillar, number>>) : {}),
        };
        const dbStreak = Number(profile.streak_count) || 0;
        const dbLastAct = profile.last_activity_date ?? null;
        const dbRole = (profile.role as 'user' | 'admin') ?? 'user';
        
        // Identity data from DB
        const dbArchetype = (profile as any).archetype as Archetype || 'None';
        const dbGoals = (profile as any).goals as string[] || [];
        const dbOnboarding = (profile as any).onboarding_completed || localStorage.getItem(`quantum_onboarding_${user.id}`) === 'true';
        const dbName = (profile as any).display_name || '';

        const localBuffs = JSON.parse(localStorage.getItem(`quantum_buffs_${user.id}`) || '[]');
        const rawDbSettings = (profile as any).settings || {};
        const resetEpoch: string | null = rawDbSettings.resetEpoch || null;
        // Merge & deduplicate execution logs strictly post-resetEpoch so reset accounts never resurrect pre-reset history
        let localSettings: any = {};
        try {
          const lRaw = localStorage.getItem(`quantum_profile_settings_${user.id}`);
          if (lRaw) localSettings = JSON.parse(lRaw);
        } catch {}
        const rawDbLogs = (Array.isArray(rawDbSettings.execution_logs) ? rawDbSettings.execution_logs : []).filter((e: any) =>
          isOnOrAfterResetEpoch(e?.ended_at || e?.started_at, e?.date, resetEpoch)
        );
        const filteredLocalLogs = (Array.isArray(localSettings.execution_logs) ? localSettings.execution_logs : []).filter((e: any) =>
          isOnOrAfterResetEpoch(e?.ended_at || e?.started_at, e?.date, resetEpoch)
        );
        const mergedLogs = resetEpoch && dbTotalXp === 0
          ? rawDbLogs
          : mergeExecutionLogs(rawDbLogs, filteredLocalLogs);
        const dbSettings = {
          ...rawDbSettings,
          execution_logs: mergedLogs,
        };
        try {
          // Cross-device clean reset enforcement: if a newer resetEpoch arrived from Supabase,
          // scrub stale pre-reset localStorage caches on this device so phone & desktop stay 100% consistent.
          const seenEpochKey = `quantum_applied_reset_epoch_${user.id}`;
          const lastAppliedEpoch = localStorage.getItem(seenEpochKey);
          if (resetEpoch && lastAppliedEpoch !== resetEpoch) {
            const resetMsEpoch = Date.parse(resetEpoch);
            const resetDateOnly = !isNaN(resetMsEpoch) ? getLocalDateString(new Date(resetMsEpoch)) : null;
            for (let li = localStorage.length - 1; li >= 0; li--) {
              const lk = localStorage.key(li);
              if (!lk) continue;
              if (
                (lk.startsWith(`quantum_exec_${user.id}_`) || lk.startsWith(`quantum_daily_completions_${user.id}_`)) &&
                resetDateOnly
              ) {
                const suffixDate = lk.slice(-10);
                if (/^\d{4}-\d{2}-\d{2}$/.test(suffixDate) && suffixDate < resetDateOnly) {
                  localStorage.removeItem(lk);
                } else if (dbTotalXp === 0) {
                  localStorage.removeItem(lk);
                }
              }
            }
            if (dbTotalXp === 0) {
              localStorage.removeItem(`quantum_pulse_logs_${user.id}`);
              localStorage.removeItem(`quantum_pulse_xplocks_${user.id}`);
              localStorage.removeItem(`quantum_local_activity_${user.id}`);
              localStorage.removeItem(`quantum_active_session_${user.id}`);
            } else {
              try {
                const rawAct = localStorage.getItem(`quantum_local_activity_${user.id}`);
                if (rawAct && !isNaN(resetMsEpoch)) {
                  const arr = JSON.parse(rawAct);
                  if (Array.isArray(arr)) {
                    const filteredAct = arr.filter((it: any) => {
                      const ms = it?.created_at ? Date.parse(it.created_at) : 0;
                      return ms >= resetMsEpoch;
                    });
                    localStorage.setItem(`quantum_local_activity_${user.id}`, JSON.stringify(filteredAct));
                  }
                }
              } catch {}
            }
            localStorage.setItem(seenEpochKey, resetEpoch);
          }

          if (resetEpoch && dbTotalXp === 0) {
            const progSnap = JSON.stringify({
              totalXp: 0,
              pillarXp: EMPTY_PILLAR_XP,
              streakCount: dbStreak,
              lastActivityDate: dbLastAct,
            });
            localStorage.setItem(`quantum_progression_${user.id}`, progSnap);
          }
          localStorage.setItem(`quantum_profile_settings_${user.id}`, JSON.stringify(dbSettings));
        } catch {}
        // Permanently repair duplicated execution_logs in Supabase when cleanup collapses entries
        if (supabase && mergedLogs.length !== rawDbLogs.length) {
          void supabase.from('profiles').update({ settings: dbSettings }).eq('id', user.id).then(({ error }) => {
            if (error) console.warn('[useProgression] remote execution_logs cleanup warning:', error.message);
          });
        }

        const dbTheme = dbSettings.theme || localStorage.getItem(`quantum_theme_${user.id}`) || 'quantum';
        const dbBaselineLevel = Number(dbSettings.baselineLevel) || 0;
        const dbXpClaims = dbSettings.timetableXpClaims || JSON.parse(localStorage.getItem(`quantum_xp_claims_${user.id}`) || '{}');

        setTotalXp(dbTotalXp);
        setPillarXp(dbPillarXp);
        setStreakCount(dbStreak);
        setLastActivityDate(dbLastAct);
        setRole(dbRole);
        setArchetype(dbArchetype);
        setGoals(dbGoals);
        setOnboardingCompleted(dbOnboarding);
        setDisplayName(dbName);
        setBuffs(localBuffs.filter((b: Buff) => b.expiresAt > Date.now()));
        setThemeState(dbTheme);
        setBaselineLevel(dbBaselineLevel);
        setTimetableXpClaims(dbXpClaims);
        timetableXpClaimsRef.current = dbXpClaims;
        setSettings(dbSettings);
        settingsRef.current = dbSettings;

        // Load earned badges from Supabase (ignoring error or falling back offline)
        let badgeIds: string[] = [];
        try {
          const { data: dbBadges, error: badgeError } = await supabase
            .from('user_earned_badges')
            .select('badge_id')
            .eq('user_id', user.id);
          
          if (!badgeError && dbBadges) {
            badgeIds = dbBadges.map((b: any) => b.badge_id);
          } else {
            const local = localStorage.getItem(`quantum_badges_${user.id}`);
            if (local) badgeIds = JSON.parse(local);
          }
        } catch (e) {
          const local = localStorage.getItem(`quantum_badges_${user.id}`);
          if (local) {
            try { badgeIds = JSON.parse(local); } catch (err) {}
          }
        }

        // Auto-reconciliation: award any milestone badges already earned based on current DB XP, Level, Streak
        const dbTotalLvl = calculateLevel(dbTotalXp, dbBaselineLevel);
        const ariseStats = (dbSettings?.ariseStats || {}) as { totalAriseWorkouts?: number; totalVolumeKg?: number };
        const commsCount = Array.isArray(dbSettings?.commsHistory)
          ? Math.max(dbSettings.commsHistory.length, Number(dbSettings?.commsStats?.totalDrills || 0))
          : Number(dbSettings?.commsStats?.totalDrills || 0);
        const reconcileOpts = {
          totalXp: dbTotalXp,
          newTotalXp: dbTotalXp,
          oldLevel: dbTotalLvl,
          newLevel: dbTotalLvl,
          streak: dbStreak,
          actionType: 'reconcile_load',
          totalAriseWorkouts: Number(ariseStats.totalAriseWorkouts || 0),
          totalVolumeKg: Number(ariseStats.totalVolumeKg || 0),
          totalCommsDrills: commsCount,
        };
        const qualifiedBadges = BADGES.filter(b => checkBadgeTriggers(b.id, reconcileOpts));
        const newBadgeIds = qualifiedBadges.map(b => b.id).filter(id => !badgeIds.includes(id));
        if (newBadgeIds.length > 0) {
          badgeIds = Array.from(new Set([...badgeIds, ...newBadgeIds]));
          if (supabase) {
            void supabase.from('user_earned_badges').upsert(
              newBadgeIds.map(id => ({ user_id: user.id, badge_id: id, earned_at: new Date().toISOString() })),
              { onConflict: 'user_id,badge_id', ignoreDuplicates: true }
            );
          }
        }

        setEarnedBadgeIds(badgeIds);
        earnedBadgeIdsRef.current = badgeIds;
        localStorage.setItem(`quantum_badges_${user.id}`, JSON.stringify(badgeIds));

        // Prime refs so addXp works immediately without waiting for re-render
        totalXpRef.current = dbTotalXp;
        pillarXpRef.current = dbPillarXp;
        streakCountRef.current = dbStreak;
        lastActivityRef.current = dbLastAct;
        archetypeRef.current = dbArchetype;
        buffsRef.current = localBuffs.filter((b: Buff) => b.expiresAt > Date.now());

        // ── Inactivity & Stagnation Entropy Check ────────────────────────────
        // Use the most recent valid activity date across streak qualifications, general XP tasks, execution logs,
        // AND remote activity_logs so active users across any device are NEVER falsely penalized.
        const todayStr = getLocalDateString();
        const candidateDates: string[] = [];
        if (dbTotalXp > 0) {
          if (dbLastAct && /^\d{4}-\d{2}-\d{2}$/.test(dbLastAct) && isOnOrAfterResetEpoch(null, dbLastAct, resetEpoch)) {
            candidateDates.push(dbLastAct);
          }
          if (dbSettings?.lastXpActivityDate && /^\d{4}-\d{2}-\d{2}$/.test(dbSettings.lastXpActivityDate) && isOnOrAfterResetEpoch(null, dbSettings.lastXpActivityDate, resetEpoch)) {
            candidateDates.push(dbSettings.lastXpActivityDate);
          }
          if (Array.isArray(dbSettings?.execution_logs)) {
            for (const entry of dbSettings.execution_logs) {
              if (entry && /^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || '')) && isOnOrAfterResetEpoch(entry.ended_at || entry.started_at, entry.date, resetEpoch)) {
                if ((Number(entry.xp_earned) || 0) > 0 || entry.status === 'completed') {
                  candidateDates.push(String(entry.date));
                }
              }
            }
          }
          if (supabase && user.id) {
            try {
              let actQ = supabase
                .from('activity_logs')
                .select('created_at')
                .eq('user_id', user.id)
                .gt('xp_earned', 0)
                .order('created_at', { ascending: false })
                .limit(1);
              if (resetEpoch) actQ = actQ.gte('created_at', resetEpoch);
              const { data: latestActRow } = await actQ.maybeSingle();
              if (latestActRow?.created_at) {
                const latestActDate = getLocalDateString(new Date(latestActRow.created_at));
                if (/^\d{4}-\d{2}-\d{2}$/.test(latestActDate)) candidateDates.push(latestActDate);
              }
            } catch {}
          }
        }
        candidateDates.sort();
        const effectiveLastAct = candidateDates.length > 0 ? candidateDates[candidateDates.length - 1] : null;

        if (effectiveLastAct && effectiveLastAct < todayStr) {
          const diffDays = differenceInCalendarDays(parseISO(todayStr), parseISO(effectiveLastAct));
          if (diffDays >= 2) {
            const lastDecayDate = dbSettings?.lastDecayDate;
            if (lastDecayDate !== todayStr) {
              const currentShields = dbSettings?.streakShields !== undefined
                ? Number(dbSettings.streakShields)
                : Math.min(3, Math.floor(dbStreak / 7));
              const missedDays = diffDays - 1;
              const shieldCoverDays = currentShields > 0 ? 1 : 0;

              if (missedDays > shieldCoverDays) {
                const unshieldedDays = missedDays - shieldCoverDays;
                // Decay 25 XP per pillar per unshielded day, capped at 100 XP max per pillar
                const decayPerPillar = Math.min(100, unshieldedDays * 25);
                let decayTotal = 0;
                const decayedPillars = { ...dbPillarXp };
                (['Study', 'Health', 'Finance', 'Mind', 'Comms'] as Pillar[]).forEach(p => {
                  const curr = decayedPillars[p] || 0;
                  const nextVal = Math.max(0, curr - decayPerPillar);
                  decayTotal += (curr - nextVal);
                  decayedPillars[p] = nextVal;
                });

                if (decayTotal > 0) {
                  const newTotal = Math.max(0, dbTotalXp - decayTotal);
                  const updatedSettingsWithDecay: any = {
                    ...dbSettings,
                    streakShields: 0,
                    lastDecayDate: todayStr,
                    lastStreakQualifiedDate: null,
                    activeSlumpNotice: {
                      missedDays,
                      unshieldedDays,
                      decayPerPillar,
                      totalDecayed: decayTotal,
                      date: todayStr,
                    }
                  };
                  delete updatedSettingsWithDecay.streakBeforeToday;
                  delete updatedSettingsWithDecay.lastActivityBeforeToday;

                  setPillarXp(decayedPillars);
                  setTotalXp(newTotal);
                  setStreakCount(0);
                  setSettings(updatedSettingsWithDecay);

                  pillarXpRef.current = decayedPillars;
                  totalXpRef.current = newTotal;
                  streakCountRef.current = 0;
                  settingsRef.current = updatedSettingsWithDecay;

                  try {
                    const progSnap = JSON.stringify({
                      totalXp: newTotal,
                      pillarXp: decayedPillars,
                      streakCount: 0,
                      lastActivityDate: dbLastAct,
                    });
                    localStorage.setItem(`quantum_progression_${user.id}`, progSnap);
                    localStorage.setItem(`quantum_profile_settings_${user.id}`, JSON.stringify(updatedSettingsWithDecay));
                  } catch {}

                  const decayActionLabel = `XP Deduction: Stagnation Decay (${unshieldedDays} unshielded day(s)) (-${decayTotal} XP | Bal: ${newTotal})`;
                  const decayTs = new Date().toISOString();
                  appendLocalActivityLog(user.id, {
                    id: `decay-${todayStr}-${Date.now()}`,
                    action_type: decayActionLabel,
                    xp_earned: -decayTotal,
                    pillar: 'Mind',
                    created_at: decayTs,
                  });

                  if (supabase && user.id) {
                    const { error: decayProfErr } = await supabase.from('profiles').update({
                      total_xp: newTotal,
                      pillar_xp: decayedPillars,
                      streak_count: 0,
                      settings: updatedSettingsWithDecay
                    }).eq('id', user.id);

                    if (decayProfErr) {
                      syncQueue.enqueue({
                        table: 'profiles',
                        action: 'update',
                        payload: {
                          total_xp: newTotal,
                          pillar_xp: decayedPillars,
                          streak_count: 0,
                          settings: updatedSettingsWithDecay,
                        },
                        matchKey: 'id',
                        matchValue: user.id,
                      });
                    }

                    const { error: decayLogErr } = await supabase.from('activity_logs').insert({
                      user_id: user.id,
                      action_type: decayActionLabel,
                      pillar: 'Mind',
                      xp_earned: -decayTotal,
                      created_at: decayTs,
                    });

                    if (decayLogErr) {
                      syncQueue.enqueue({
                        table: 'activity_logs',
                        action: 'insert',
                        payload: {
                          user_id: user.id,
                          action_type: decayActionLabel,
                          pillar: 'Mind',
                          xp_earned: -decayTotal,
                          created_at: decayTs,
                        },
                      });
                    }
                  }

                  const beforeDecayLvl = calculateLevel(dbTotalXp, dbBaselineLevel);
                  const afterDecayLvl = calculateLevel(newTotal, dbBaselineLevel);
                  const lvlDropSuffix = afterDecayLvl < beforeDecayLvl ? ` (Lvl ${beforeDecayLvl} → Lvl ${afterDecayLvl})` : '';

                  notifier.recordEvent(
                    'Stagnation Decay Applied',
                    `${unshieldedDays} unshielded zero-day(s): -${decayTotal} XP${lvlDropSuffix}. Balance: ${newTotal} XP`,
                    'xp-decay'
                  );

                  import('react-hot-toast').then(({ default: toast }) => {
                    toast.error(`⚠️ Stagnation Decay: ${unshieldedDays} unshielded zero-day(s). -${decayTotal} XP logged${lvlDropSuffix}.`, {
                      duration: 7000,
                      icon: '🚨'
                    });
                  }).catch(() => {});
                }
              }
            }
          }
        }
      }

      if (!cancelled) setLoading(false);
    }

    loadProfile();
    return () => { cancelled = true; };
  }, []);

  // ── addXp: serialized queue prevents race overwrites; always writes audit logs & offline sync queue ─
  const addXp = useCallback((pillar: Pillar, actionType: string, baseAmount: number): Promise<number> => {
    return runXpWriteSerialized(async () => {
      let userId = userIdRef.current;
      if (!userId && supabase) {
        const user = await getSessionUser();
        if (user) {
          userId = user.id;
          userIdRef.current = userId;
        }
      }
      const activeUid = userId || 'default';
      const today = getLocalDateString();
      const nowIso = new Date().toISOString();

      const currentStreak = streakCountRef.current;
      const currentPillarXp = { ...pillarXpRef.current };
      const currentTotalXp = totalXpRef.current;

      // ── Multipliers: Only Original Base XP (no streak multiplier); Weekend 2x passed via claimTimetableTaskXp ─
      let finalMultiplier = 1.0;

      const activeBuffs = buffsRef.current.filter(b => b.expiresAt > Date.now() && (b.type === pillar || b.type === 'Global'));
      activeBuffs.forEach(b => { finalMultiplier *= b.multiplier; });

      const rawAmount = Math.round(baseAmount * finalMultiplier);
      const finalAmount = Math.max(baseAmount, rawAmount);

      const newPillarXp = (currentPillarXp[pillar] || 0) + finalAmount;
      const newTotalXp = currentTotalXp + finalAmount;
      const updatedPillarXp: Record<Pillar, number> = { ...currentPillarXp, [pillar]: newPillarXp };

      // Level-up detection (before updating state)
      const oldTotalLevel = calculateLevel(currentTotalXp, baselineLevelRef.current);
      const newTotalLevel = calculateLevel(newTotalXp, baselineLevelRef.current);
      const oldPillarLevel = calculateLevel(currentPillarXp[pillar] || 0, baselineLevelRef.current);
      const newPillarLevel = calculateLevel(newPillarXp, baselineLevelRef.current);

      if (newTotalLevel > oldTotalLevel) {
        confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 } });
        const achievedRank = getRankForLevel(newTotalLevel);
        setLevelUpData({ pillar: 'Global', newLevel: newTotalLevel, newRank: achievedRank });
        setShowLevelUp(true);
        notifier.recordEvent('Level Up!', `Global Level ${oldTotalLevel} → ${newTotalLevel} (${achievedRank}) via ${actionType}`, 'level-up');
        if (newPillarLevel > oldPillarLevel) {
          toast.success(`${pillar} Pillar: Level ${newPillarLevel}`, { icon: '✨', duration: 3500 });
          notifier.recordEvent('Pillar Level Up', `${pillar} Level ${oldPillarLevel} → ${newPillarLevel}`, 'pillar-level-up');
        }
      } else if (newPillarLevel > oldPillarLevel) {
        confetti({ particleCount: 100, spread: 60, origin: { y: 0.6 } });
        setLevelUpData({ pillar, newLevel: newPillarLevel });
        setShowLevelUp(true);
        notifier.recordEvent('Pillar Level Up', `${pillar} Level ${oldPillarLevel} → ${newPillarLevel}`, 'pillar-level-up');
      }

      // ── Badge auto-award (Deduplicated Single-Claim) ───────────────────────────
      const liveAriseStats = (settingsRef.current?.ariseStats || {}) as { totalAriseWorkouts?: number; totalVolumeKg?: number };
      const liveCommsCount = Array.isArray(settingsRef.current?.commsHistory)
        ? Math.max(settingsRef.current.commsHistory.length, Number(settingsRef.current?.commsStats?.totalDrills || 0))
        : Number(settingsRef.current?.commsStats?.totalDrills || 0);
      const badgeOpts = {
        totalXp: currentTotalXp,
        newTotalXp,
        oldLevel: oldTotalLevel,
        newLevel: newTotalLevel,
        streak: currentStreak,
        actionType,
        totalAriseWorkouts: Number(liveAriseStats.totalAriseWorkouts || 0),
        totalVolumeKg: Number(liveAriseStats.totalVolumeKg || 0),
        totalCommsDrills: liveCommsCount,
      };
      const currentEarnedBadges = earnedBadgeIdsRef.current || [];
      const newlyEarned = BADGES.filter(b => !currentEarnedBadges.includes(b.id) && checkBadgeTriggers(b.id, badgeOpts));

      if (newlyEarned.length > 0) {
        newlyEarned.forEach(b => {
          toast.success(`${b.icon} Badge Unlocked: ${b.name}!`, { duration: 5000 });
          notifier.recordEvent('Badge Unlocked', `${b.icon} ${b.name}: ${b.desc}`, 'badge-unlock');
        });
        const newIds = Array.from(new Set([...currentEarnedBadges, ...newlyEarned.map(b => b.id)]));
        setEarnedBadgeIds(newIds);
        earnedBadgeIdsRef.current = newIds;
        localStorage.setItem(`quantum_badges_${activeUid}`, JSON.stringify(newIds));

        if (supabase && userId) {
          void supabase.from('user_earned_badges')
            .upsert(
              newlyEarned.map(b => ({ user_id: userId, badge_id: b.id, earned_at: nowIso })),
              { onConflict: 'user_id,badge_id', ignoreDuplicates: true }
            );
        }
      }

      // Optimistic UI update + sync refs
      setPillarXp(updatedPillarXp);
      setTotalXp(newTotalXp);
      pillarXpRef.current = updatedPillarXp;
      totalXpRef.current = newTotalXp;

      const needsXpActivityDateUpdate = settingsRef.current?.lastXpActivityDate !== today;
      const nextSettings = needsXpActivityDateUpdate
        ? { ...(settingsRef.current || {}), lastXpActivityDate: today }
        : settingsRef.current;

      if (needsXpActivityDateUpdate) {
        setSettings(nextSettings);
        settingsRef.current = nextSettings;
        try {
          localStorage.setItem(`quantum_profile_settings_${activeUid}`, JSON.stringify(nextSettings));
        } catch {}
      }

      try {
        const progPayload = JSON.stringify({
          totalXp: newTotalXp,
          pillarXp: updatedPillarXp,
          streakCount: currentStreak,
          lastActivityDate: lastActivityRef.current,
        });
        localStorage.setItem(`quantum_progression_${activeUid}`, progPayload);
        if (!isAuthenticatedUid(userId)) {
          localStorage.setItem('quantum_progression_default', progPayload);
        }
      } catch {}

      appendLocalActivityLog(activeUid, {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action_type: actionType,
        xp_earned: finalAmount,
        pillar,
        created_at: nowIso,
      });

      if (supabase && userId) {
        const profilePatch: Record<string, any> = {
          total_xp: newTotalXp,
          pillar_xp: updatedPillarXp,
        };
        if (needsXpActivityDateUpdate) {
          profilePatch.settings = nextSettings;
        }

        const { error: profErr } = await supabase
          .from('profiles')
          .update(profilePatch)
          .eq('id', userId);

        if (profErr) {
          console.warn('[addXp] profile update failed, queued for retry:', profErr.message);
          syncQueue.enqueue({
            table: 'profiles',
            action: 'update',
            payload: profilePatch,
            matchKey: 'id',
            matchValue: userId,
          });
          notifier.recordEvent('Cloud Sync Delayed', `Saved +${finalAmount} XP locally; queued retry (${profErr.message})`, 'sync-retry');
        }

        const logPayload = {
          user_id: userId,
          action_type: actionType,
          pillar,
          xp_earned: finalAmount,
          created_at: nowIso,
        };
        const { error: logErr } = await supabase
          .from('activity_logs')
          .insert(logPayload);

        if (logErr) {
          console.warn('[addXp] activity_logs insert failed, queued for retry:', logErr.message);
          syncQueue.enqueue({
            table: 'activity_logs',
            action: 'insert',
            payload: logPayload,
          });
          notifier.recordEvent('Activity Log Queued', `Activity log for "${actionType}" queued for offline retry.`, 'sync-retry');
        }

        const { error: dailyErr } = await supabase.rpc('increment_daily_activity', {
          p_user_id: userId,
          p_date: today,
          p_amount: finalAmount,
        });
        if (dailyErr) {
          console.warn('[addXp] increment_daily_activity failed:', dailyErr.message);
        }
      }

      return finalAmount;
    });
  }, [runXpWriteSerialized]);

  // ── Streak Qualification: Today's streak is ONLY marked when >=50% daily target / Daily Bonus is qualified ─
  const evaluateDailyStreakQualification = useCallback(async (qualified: boolean, dateStr?: string): Promise<void> => {
    const today = dateStr || getLocalDateString();
    let userId = userIdRef.current;
    if (!userId && supabase) {
      const user = await getSessionUser();
      if (user) {
        userId = user.id;
        userIdRef.current = userId;
      }
    }
    const activeUid = userId || 'default';
    const currentSettings = settingsRef.current || {};

    if (qualified) {
      const prevStreak = streakCountRef.current;
      const prevLastAct = lastActivityRef.current;

      // Gather ONLY strict qualified dates (Daily Bonus earned/claimed) so <50% active days never inflate streak
      const strictLocalBonusDates: string[] = [];
      try {
        readLocalActivityLogs(activeUid).forEach((item: any) => {
          const actionLower = String(item?.action_type || '').toLowerCase();
          if (Number(item?.xp_earned) > 0 && actionLower.includes('daily bonus') && item?.created_at) {
            const d = getLocalDateString(new Date(item.created_at));
            if (d) strictLocalBonusDates.push(d);
          }
        });
      } catch {}

      const qual = resolveStreakQualification({
        today,
        currentStreak: prevStreak,
        lastQualifiedDate: currentSettings.lastStreakQualifiedDate,
        lastActivityDate: prevLastAct,
        lastActivityBeforeToday: currentSettings.lastActivityBeforeToday,
        streakShields: currentSettings.streakShields,
        historicalActiveDates: strictLocalBonusDates,
      });

      if (qual.alreadyQualified) return;

      const nextStreak = qual.nextStreak;
      const shieldUsed = qual.shieldUsed;
      let nextShields = qual.nextShields;

      if (shieldUsed) {
        notifier.recordEvent('Streak Shield Activated', `Consumed ${qual.missedDays} shield(s) to protect ${nextStreak}-day streak`, 'shield-used');
        import('react-hot-toast').then(({ default: toast }) => {
          toast.success(`🛡️ Streak Shield Activated! Consumed ${qual.missedDays} shield(s) to protect your ${nextStreak}-day streak!`, {
            icon: '🛡️',
            duration: 5000,
          });
        }).catch(() => {});
      } else if (qual.streakReset) {
        notifier.recordEvent('Streak Reset', `Streak reset to Day 1 after ${qual.missedDays} missed day(s) without shields`, 'streak-reset');
      } else if (qual.recoveredHistorical) {
        notifier.recordEvent('Streak Recovered', `Restored ${nextStreak}-day consecutive streak from verified activity history`, 'streak-recover');
      }

      // Auto-award free Streak Shield every 7 consecutive days (capped at 3)
      if (!shieldUsed && nextStreak > prevStreak && nextStreak % 7 === 0 && nextShields < 3) {
        nextShields = Math.min(3, nextShields + 1);
        notifier.recordEvent('Streak Shield Earned', `Earned Streak Shield (${nextShields}/3 Armed) at ${nextStreak}-day streak`, 'shield-earned');
        import('react-hot-toast').then(({ default: toast }) => {
          toast.success(`🛡️ New Streak Shield Earned! (${nextShields}/3 Armed)`, {
            icon: '🛡️',
            duration: 5000,
          });
        }).catch(() => {});
      }

      const prevAnchor =
        currentSettings.lastStreakQualifiedDate && currentSettings.lastStreakQualifiedDate < today
          ? currentSettings.lastStreakQualifiedDate
          : (prevLastAct && prevLastAct < today ? prevLastAct : currentSettings.lastActivityBeforeToday || null);

      const updatedSettings = {
        ...currentSettings,
        streakShields: nextShields,
        lastStreakQualifiedDate: today,
        streakBeforeToday: prevStreak,
        lastActivityBeforeToday: prevAnchor,
        ...(shieldUsed ? { lastShieldUsedDate: today } : {}),
      };

      setStreakCount(nextStreak);
      setLastActivityDate(today);
      setSettings(updatedSettings);
      streakCountRef.current = nextStreak;
      lastActivityRef.current = today;
      settingsRef.current = updatedSettings;

      try {
        localStorage.setItem(`quantum_profile_settings_${activeUid}`, JSON.stringify(updatedSettings));
        if (!isAuthenticatedUid(userId)) {
          localStorage.setItem('quantum_profile_settings_default', JSON.stringify(updatedSettings));
        }
        localStorage.setItem(`quantum_progression_${activeUid}`, JSON.stringify({
          totalXp: totalXpRef.current,
          pillarXp: pillarXpRef.current,
          streakCount: nextStreak,
          lastActivityDate: today,
        }));
      } catch {}

      if (supabase && userId) {
        void supabase.from('profiles').update({
          streak_count: nextStreak,
          last_activity_date: today,
          settings: updatedSettings,
        }).eq('id', userId);
      }

      toast.success(`🔥 Today's Streak Locked! (${nextStreak}d Streak — 50%+ Daily Target Achieved)`, {
        duration: 4500,
        icon: '🔥'
      });
    } else {
      // Only revert if today's streak was just marked today and user unchecked tasks back below 50% (and daily bonus isn't claimed)
      const bonusClaimedToday = [
        `quantum_pulse_bonus_default_${today}`,
        `quantum_daily_bonus_default_${today}`,
        userId ? `quantum_pulse_bonus_${userId}_${today}` : null,
        userId ? `quantum_daily_bonus_${userId}_${today}` : null,
      ].filter(Boolean).some(k => localStorage.getItem(k as string) === 'true');

      if (!bonusClaimedToday && currentSettings.lastStreakQualifiedDate === today && currentSettings.streakBeforeToday !== undefined) {
        const restoredStreak = Number(currentSettings.streakBeforeToday) || 0;
        const restoredDate = currentSettings.lastActivityBeforeToday || null;
        const updatedSettings = {
          ...currentSettings,
          lastStreakQualifiedDate: restoredDate,
        };
        delete updatedSettings.streakBeforeToday;
        delete updatedSettings.lastActivityBeforeToday;

        setStreakCount(restoredStreak);
        setLastActivityDate(restoredDate);
        setSettings(updatedSettings);
        streakCountRef.current = restoredStreak;
        lastActivityRef.current = restoredDate;
        settingsRef.current = updatedSettings;

        if (supabase && userId) {
          void supabase.from('profiles').update({
            streak_count: restoredStreak,
            last_activity_date: restoredDate,
            settings: updatedSettings,
          }).eq('id', userId);
        }
      }
    }
  }, []);

  // Safe, race-free execution log appender that preserves all existing logs across localStorage & Supabase
  const appendExecutionLog = useCallback(async (logEntry: any): Promise<void> => {
    const runAppend = async () => {
      let userId = userIdRef.current;
      if (!userId && supabase) {
        const user = await getSessionUser();
        if (user) {
          userId = user.id;
          userIdRef.current = userId;
        }
      }
      const activeUid = userId || 'default';

      let existingLocalLogs: any[] = [];
      const localSettingsKeys = isAuthenticatedUid(userId)
        ? [`quantum_profile_settings_${activeUid}`]
        : [`quantum_profile_settings_${activeUid}`, 'quantum_profile_settings_default'];
      for (const k of localSettingsKeys) {
        try {
          const raw = localStorage.getItem(k);
          if (raw) {
            const p = JSON.parse(raw);
            if (Array.isArray(p.execution_logs)) {
              existingLocalLogs = [...existingLocalLogs, ...p.execution_logs];
            }
          }
        } catch {}
      }

      const curResetEpoch: string | null = settingsRef.current?.resetEpoch || null;
      const filteredExisting = existingLocalLogs.filter((l: any) =>
        isOnOrAfterResetEpoch(l?.ended_at || l?.started_at, l?.date, curResetEpoch)
      );
      const refLogs = (Array.isArray(settingsRef.current?.execution_logs) ? settingsRef.current.execution_logs : []).filter((l: any) =>
        isOnOrAfterResetEpoch(l?.ended_at || l?.started_at, l?.date, curResetEpoch)
      );
      const mergedLogs = dedupeExecutionLogs([...filteredExisting, ...refLogs, logEntry]);

      const mergedSettings = {
        ...(settingsRef.current || {}),
        execution_logs: mergedLogs,
      };

      setSettings(mergedSettings);
      settingsRef.current = mergedSettings;

      try {
        localStorage.setItem(`quantum_profile_settings_${activeUid}`, JSON.stringify(mergedSettings));
        if (!isAuthenticatedUid(userId)) {
          localStorage.setItem('quantum_profile_settings_default', JSON.stringify(mergedSettings));
        }
      } catch {}

      if (logEntry) {
        appendLocalActivityLog(activeUid, {
          id: String(logEntry.id || `${logEntry.task_id}_${logEntry.date}`),
          action_type: logEntry.title
            ? `${logEntry.title}${logEntry.duration_spent ? ` (${logEntry.duration_spent}m)` : ''}`
            : 'Execution Logged',
          xp_earned: Number(logEntry.xp_earned || 0),
          pillar: String(logEntry.pillar || 'Mind'),
          created_at: logEntry.ended_at || new Date().toISOString(),
        });
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('quantum_execution_logs_updated', { detail: mergedLogs }));
        window.dispatchEvent(new CustomEvent('quantum_timetable_updated'));
      }

      if (supabase && userId) {
        try {
          await supabase.from('profiles').update({ settings: mergedSettings }).eq('id', userId);
        } catch (err) {
          console.warn('[appendExecutionLog] remote sync warning:', err);
        }
      }
    };

    const nextWrite = pendingLogWriteRef.current.then(runAppend, runAppend);
    pendingLogWriteRef.current = nextWrite;
    return nextWrite;
  }, []);

  // Secure Timetable XP Claiming Ledger with Detailed Breakdown
  const claimTimetableTaskXp = useCallback(async (
    taskId: string,
    pillar: Pillar,
    label: string,
    baseAmount: number,
    claimDate?: string
  ): Promise<{ awarded: boolean; xpEarned: number; breakdown: XpBreakdown }> => {
    const today = claimDate || getLocalDateString();
    const claims = { ...timetableXpClaimsRef.current };
    const todayClaims = claims[today] ? [...claims[today]] : [];

    const stringTaskId = String(taskId);
    const normTaskId = normalizeExecutionTaskId(stringTaskId);

    const emptyBreakdown: XpBreakdown = { base: 0, streakBonus: 0, archetypeBonus: 0, total: 0 };

    const alreadyClaimed = todayClaims.some(
      id => String(id) === stringTaskId || (normTaskId && normalizeExecutionTaskId(id) === normTaskId)
    );
    if (alreadyClaimed) {
      return { awarded: false, xpEarned: 0, breakdown: emptyBreakdown };
    }

    // Unclaimed! Store both raw and normalized IDs synchronously before await addXp to block race double-claims
    const recordedIds = Array.from(new Set([...todayClaims, stringTaskId, ...(normTaskId ? [normTaskId] : [])]));
    const newClaims = {
      ...claims,
      [today]: recordedIds
    };

    setTimetableXpClaims(newClaims);
    timetableXpClaimsRef.current = newClaims;

    const uid = userIdRef.current || 'default';
    localStorage.setItem(`quantum_xp_claims_${uid}`, JSON.stringify(newClaims));

    // Only original base XP + weekend bonus passed by caller (no streak multiplier)
    const baseEarned = baseAmount;
    const totalToAward = baseAmount;
    const earned = await addXp(pillar, label, totalToAward);

    const breakdown: XpBreakdown = {
      base: baseEarned,
      streakBonus: 0,
      archetypeBonus: 0,
      total: earned
    };

    const updatedSettings = {
      ...(settingsRef.current || {}),
      timetableXpClaims: newClaims,
    };
    setSettings(updatedSettings);
    settingsRef.current = updatedSettings;
    try {
      localStorage.setItem(`quantum_profile_settings_${uid}`, JSON.stringify(updatedSettings));
      if (!isAuthenticatedUid(uid)) {
        localStorage.setItem('quantum_profile_settings_default', JSON.stringify(updatedSettings));
      }
    } catch {}

    if (supabase && uid !== 'default') {
      try {
        const { data } = await supabase.from('profiles').select('settings').eq('id', uid).single();
        const currentSettings = data?.settings || {};
        const safeLogs = dedupeExecutionLogs([
          ...(Array.isArray(currentSettings.execution_logs) ? currentSettings.execution_logs : []),
          ...(Array.isArray(settingsRef.current?.execution_logs) ? settingsRef.current.execution_logs : []),
        ]);
        const mergedRemote = {
          ...currentSettings,
          ...(settingsRef.current || {}),
          ...updatedSettings,
          execution_logs: safeLogs,
          timetableXpClaims: newClaims
        };
        await supabase.from('profiles').update({ settings: mergedRemote }).eq('id', uid);
      } catch (e) {
        console.error('[useProgression] Failed to sync timetable XP claims:', e);
      }
    }

    return { awarded: true, xpEarned: earned, breakdown };
  }, [addXp]);

  const resetProgression = useCallback(async () => {
    const resetEpochIso = new Date().toISOString();
    setPillarXp(EMPTY_PILLAR_XP);
    setTotalXp(0);
    setStreakCount(0);
    setLastActivityDate(null);
    setBaselineLevel(0);
    setTimetableXpClaims({});
    setEarnedBadgeIds([]);

    const prevSettings = settingsRef.current || {};
    const cleanSettings: Record<string, any> = {
      userTrack: prevSettings.userTrack || 'developer',
      ariseProfile: prevSettings.ariseProfile,
      ariseExcludedExercises: prevSettings.ariseExcludedExercises,
      ariseCustomPrograms: prevSettings.ariseCustomPrograms,
      currencySymbol: prevSettings.currencySymbol || '₹',
      timetable: prevSettings.timetable || [],
      habits: prevSettings.habits || [],
      roadmap: prevSettings.roadmap || [],
      todos: prevSettings.todos || [],
      weightGoal: prevSettings.weightGoal,
      sapTarget: prevSettings.sapTarget,
      sundayRest: prevSettings.sundayRest,
      theme: prevSettings.theme || 'quantum',
      followWeekendTimetable: prevSettings.followWeekendTimetable !== undefined ? prevSettings.followWeekendTimetable : true,
      execution_logs: [],
      timetableXpClaims: {},
      habitLogs: {},
      xpLocks: {},
      activeFocusSession: null,
      resetEpoch: resetEpochIso,
    };
    setSettings(cleanSettings);

    pillarXpRef.current = EMPTY_PILLAR_XP;
    totalXpRef.current = 0;
    streakCountRef.current = 0;
    lastActivityRef.current = null;
    baselineLevelRef.current = 0;
    timetableXpClaimsRef.current = {};
    earnedBadgeIdsRef.current = [];
    settingsRef.current = cleanSettings;

    const uid = userIdRef.current;
    if (uid) {
      localStorage.setItem(`quantum_todos_${uid}`, JSON.stringify(cleanSettings.todos));
      localStorage.setItem(`quantum_timetable_${uid}`, JSON.stringify(cleanSettings.timetable));
      localStorage.setItem(`quantum_badges_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_xp_claims_${uid}`, JSON.stringify({}));
      localStorage.setItem(`quantum_theme_${uid}`, cleanSettings.theme);
      localStorage.setItem(`quantum_profile_settings_${uid}`, JSON.stringify(cleanSettings));
      localStorage.removeItem(`quantum_progression_${uid}`);
      localStorage.removeItem(`quantum_local_activity_${uid}`);
      localStorage.removeItem(`quantum_pulse_logs_${uid}`);
      localStorage.removeItem(`quantum_pulse_xplocks_${uid}`);
      localStorage.removeItem(`quantum_pulse_timeline_completions_${uid}`);
      localStorage.removeItem(`quantum_habit_logs_${uid}`);
      localStorage.removeItem(`quantum_health_ledger_${uid}`);
      localStorage.removeItem('quantum_offline_mutation_queue');
      notifier.clearHistory();
      
      localStorage.removeItem(`quantum_active_session_${uid}`);
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      localStorage.removeItem(`quantum_exec_${uid}_${todayStr}`);
      localStorage.removeItem(`quantum_daily_completions_${uid}_${todayStr}`);
      // Purge all dated completion/exec/arise/bio keys for this uid
      try {
        const toRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (!k) continue;
          if (
            k.startsWith(`quantum_exec_${uid}_`) ||
            k.startsWith(`quantum_daily_completions_${uid}_`) ||
            k.startsWith(`quantum_arise_daily_${uid}_`) ||
            k.startsWith(`quantum_pulse_bio_${uid}_`)
          ) {
            toRemove.push(k);
          }
        }
        toRemove.forEach(k => localStorage.removeItem(k));
      } catch {}
      localStorage.setItem(`quantum_skips_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_comms_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_bio_missions_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_bio_missions_${displayName || 'Agent'}`, JSON.stringify([]));
      localStorage.setItem(`quantum_logic_problems_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_dynamic_quests_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_hard_streak_${uid}`, '0');
    }

    if (uid && supabase && uid !== 'default') {
      try {
        try {
          await supabase.rpc('reset_user_to_level_one', { p_user_id: uid, p_reset_streak: true });
        } catch {}

        await Promise.all([
          supabase.from('activity_logs').delete().eq('user_id', uid),
          supabase.from('daily_activity').delete().eq('user_id', uid),
          supabase.from('user_earned_badges').delete().eq('user_id', uid),
          supabase.from('user_rewards').delete().eq('user_id', uid),
          supabase.from('daily_completions').delete().eq('user_id', uid),
          supabase.from('executions').delete().eq('user_id', uid),
          supabase.from('daily_bonus_log').delete().eq('user_id', uid),
          supabase.from('practice_submissions').delete().eq('user_id', uid),
          supabase.from('logic_xp').delete().eq('user_id', uid),
          supabase.from('habit_logs').delete().eq('user_id', uid),
        ]);
        
        await supabase.from('profiles').update({
          total_xp: 0,
          pillar_xp: EMPTY_PILLAR_XP,
          streak_count: 0,
          last_activity_date: null,
          settings: cleanSettings
        }).eq('id', uid);
        toast.success("Clean Reset Complete: Level 1 (0 XP).");
      } catch (e) {
        console.error("Failed to reset database progression:", e);
        toast.error("Cloud reset failed, local reset applied.");
      }
    } else {
      toast.success("Progression matrix reset locally.");
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('quantum_execution_logs_updated', { detail: [] }));
      window.dispatchEvent(new CustomEvent('quantum_config_updated'));
      window.dispatchEvent(new CustomEvent('quantum_timetable_updated'));
      window.dispatchEvent(new CustomEvent('quantum_daily_target_updated'));
    }
  }, [displayName]);

  const refuelStreakShield = useCallback((costXp: number = 100): Promise<boolean> => {
    return runXpWriteSerialized(async () => {
      const currentShields = settingsRef.current?.streakShields !== undefined
        ? Number(settingsRef.current.streakShields)
        : Math.min(3, Math.floor(streakCountRef.current / 7));

      if (currentShields >= 3) {
        import('react-hot-toast').then(({ default: toast }) => {
          toast.error('Streak Shield Matrix already at maximum capacity (3/3).');
        });
        return false;
      }

      if (totalXpRef.current < costXp) {
        import('react-hot-toast').then(({ default: toast }) => {
          toast.error(`Insufficient XP to refuel shield. Required: ${costXp} XP (Current: ${totalXpRef.current} XP)`);
        });
        return false;
      }

      const activeUid = userIdRef.current || 'default';
      const nowIso = new Date().toISOString();

      // Deduct costXp from pillar XP proportionally (starting from highest XP pillar) so sum(pillar_xp) stays consistent with total_xp
      const updatedPillarXp = { ...pillarXpRef.current };
      let remaining = costXp;
      const orderedPillars = (['Study', 'Health', 'Finance', 'Mind'] as Pillar[]).sort(
        (a, b) => (updatedPillarXp[b] || 0) - (updatedPillarXp[a] || 0)
      );
      const primaryPillar = orderedPillars[0] || 'Mind';
      for (const p of orderedPillars) {
        if (remaining <= 0) break;
        const avail = updatedPillarXp[p] || 0;
        const take = Math.min(avail, remaining);
        updatedPillarXp[p] = avail - take;
        remaining -= take;
      }

      const newTotalXp = Math.max(0, totalXpRef.current - costXp);
      totalXpRef.current = newTotalXp;
      setTotalXp(newTotalXp);
      pillarXpRef.current = updatedPillarXp;
      setPillarXp(updatedPillarXp);

      const nextShields = currentShields + 1;
      const updatedSettings = {
        ...settingsRef.current,
        streakShields: nextShields,
        lastRefuelDate: nowIso,
      };
      setSettings(updatedSettings);
      settingsRef.current = updatedSettings;

      try {
        const progPayload = JSON.stringify({
          totalXp: newTotalXp,
          pillarXp: updatedPillarXp,
          streakCount: streakCountRef.current,
          lastActivityDate: lastActivityRef.current,
        });
        localStorage.setItem(`quantum_progression_${activeUid}`, progPayload);
        if (!isAuthenticatedUid(userIdRef.current)) {
          localStorage.setItem('quantum_progression_default', progPayload);
        }
        localStorage.setItem(`quantum_profile_settings_${activeUid}`, JSON.stringify(updatedSettings));
      } catch {}

      const actionLabel = `XP Deduction: Streak Shield Refuel (${nextShields}/3) (-${costXp} XP | Bal: ${newTotalXp})`;
      notifier.recordEvent('Streak Shield Armed', `Spent ${costXp} XP (${nextShields}/3 Shields) · Bal: ${newTotalXp} XP`, 'shield-refuel');
      appendLocalActivityLog(activeUid, {
        id: `shield-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action_type: actionLabel,
        xp_earned: -costXp,
        pillar: primaryPillar,
        created_at: nowIso,
      });

      if (supabase && userIdRef.current) {
        const { error: profErr } = await supabase.from('profiles').update({
          total_xp: newTotalXp,
          pillar_xp: updatedPillarXp,
          settings: updatedSettings
        }).eq('id', userIdRef.current);

        if (profErr) {
          syncQueue.enqueue({
            table: 'profiles',
            action: 'update',
            payload: { total_xp: newTotalXp, pillar_xp: updatedPillarXp, settings: updatedSettings },
            matchKey: 'id',
            matchValue: userIdRef.current,
          });
        }

        const logPayload = {
          user_id: userIdRef.current,
          action_type: actionLabel,
          pillar: primaryPillar,
          xp_earned: -costXp,
          created_at: nowIso,
        };
        const { error: logErr } = await supabase.from('activity_logs').insert(logPayload);
        if (logErr) {
          syncQueue.enqueue({
            table: 'activity_logs',
            action: 'insert',
            payload: logPayload,
          });
        }
      }

      audio.playSuccess();
      import('react-hot-toast').then(({ default: toast }) => {
        toast.success(`🛡️ Streak Shield Armed! (${nextShields}/3 Armed)`, {
          icon: '🛡️',
          duration: 4000,
        });
      });

      return true;
    });
  }, [runXpWriteSerialized]);

  const deductXp = useCallback((
    target: Pillar | Partial<Record<Pillar, number>>,
    reason: string,
    amount?: number
  ): Promise<number> => {
    return runXpWriteSerialized(async () => {
      let userId = userIdRef.current;
      if (!userId) {
        const user = await getSessionUser();
        if (user) {
          userId = user.id;
          userIdRef.current = userId;
        }
      }
      const activeUid = userId || 'default';
      const nowIso = new Date().toISOString();

      let penaltyMap: Partial<Record<Pillar, number>> = {};
      if (typeof target === 'string') {
        penaltyMap = { [target]: amount !== undefined ? amount : 15 };
      } else {
        penaltyMap = target;
      }

      let totalDeducted = 0;
      const currentPillarXp = { ...pillarXpRef.current };
      const updatedPillarXp = { ...currentPillarXp };

      (Object.keys(penaltyMap) as Pillar[]).forEach(pillar => {
        const pen = penaltyMap[pillar] || 0;
        if (pen > 0) {
          const currentVal = updatedPillarXp[pillar] || 0;
          const newVal = Math.max(0, currentVal - pen);
          const actualDeduction = currentVal - newVal;
          updatedPillarXp[pillar] = newVal;
          totalDeducted += actualDeduction;
        }
      });

      if (totalDeducted <= 0) return 0;

      const currentTotal = totalXpRef.current;
      const deductedTotal = Math.max(0, currentTotal - totalDeducted);
      const oldTotalLevel = calculateLevel(currentTotal, baselineLevelRef.current);
      const newTotalLevel = calculateLevel(deductedTotal, baselineLevelRef.current);

      totalXpRef.current = deductedTotal;
      setTotalXp(deductedTotal);

      pillarXpRef.current = updatedPillarXp;
      setPillarXp(updatedPillarXp);

      try {
        const progPayload = JSON.stringify({
          totalXp: deductedTotal,
          pillarXp: updatedPillarXp,
          streakCount: streakCountRef.current,
          lastActivityDate: lastActivityRef.current,
        });
        localStorage.setItem(`quantum_progression_${activeUid}`, progPayload);
        if (!isAuthenticatedUid(activeUid)) {
          localStorage.setItem('quantum_progression_default', progPayload);
        }
      } catch {}

      const primaryPillar = typeof target === 'string' ? target : 'Mind';
      const actionLabel = `XP Deduction: ${reason} (-${totalDeducted} XP | Bal: ${deductedTotal})`;

      notifier.recordEvent(
        'XP Deducted',
        `-${totalDeducted} XP (${reason})${newTotalLevel < oldTotalLevel ? ` · Lvl ${oldTotalLevel} → Lvl ${newTotalLevel}` : ''} · Bal: ${deductedTotal} XP`,
        'xp-deduct'
      );

      if (newTotalLevel < oldTotalLevel) {
        const droppedRank = getRankForLevel(newTotalLevel);
        toast.error(`📉 Level Dropped: Lvl ${oldTotalLevel} → Lvl ${newTotalLevel} (${droppedRank}) · ${reason} (-${totalDeducted} XP)`, {
          duration: 6000,
          icon: '⚠️',
        });
      }

      appendLocalActivityLog(activeUid, {
        id: `deduct-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action_type: actionLabel,
        xp_earned: -totalDeducted,
        pillar: primaryPillar,
        created_at: nowIso,
      });

      if (supabase && userId) {
        try {
          const { error: profErr } = await supabase.from('profiles').update({
            total_xp: deductedTotal,
            pillar_xp: updatedPillarXp,
          }).eq('id', userId);

          if (profErr) {
            syncQueue.enqueue({
              table: 'profiles',
              action: 'update',
              payload: { total_xp: deductedTotal, pillar_xp: updatedPillarXp },
              matchKey: 'id',
              matchValue: userId,
            });
          }

          const logPayload = {
            user_id: userId,
            action_type: actionLabel,
            pillar: primaryPillar,
            xp_earned: -totalDeducted,
            created_at: nowIso,
          };
          const { error: logErr } = await supabase.from('activity_logs').insert(logPayload);
          if (logErr) {
            syncQueue.enqueue({
              table: 'activity_logs',
              action: 'insert',
              payload: logPayload,
            });
          }
        } catch (e) {
          console.warn('deductXp DB sync error:', e);
        }
      }

      return totalDeducted;
    });
  }, [runXpWriteSerialized]);

  const reconcileProgressionHistory = useCallback((silent: boolean = false): Promise<ReconciliationReport> => {
    return runXpWriteSerialized(async () => {
      let userId = userIdRef.current;
      if (!userId && supabase) {
        const user = await getSessionUser();
        if (user) {
          userId = user.id;
          userIdRef.current = userId;
        }
      }
      const activeUid = userId || 'default';

      if (!supabase || !userId) {
        return {
          auditedCount: 0,
          repairedLogs: 0,
          recoveredXp: 0,
          totalXp: totalXpRef.current,
          message: 'Local offline mode active — cloud reconciliation requires authentication.',
        };
      }

      try {
        const fetchAllActivityLogs = async (targetUid: string): Promise<any[]> => {
          const rows: any[] = [];
          let from = 0;
          const pageSize = 1000;
          while (true) {
            const { data, error } = await supabase!
              .from('activity_logs')
              .select('id, action_type, pillar, xp_earned, created_at')
              .eq('user_id', targetUid)
              .order('created_at', { ascending: true })
              .range(from, from + pageSize - 1);
            if (error || !data || data.length === 0) break;
            rows.push(...data);
            if (data.length < pageSize) break;
            from += pageSize;
          }
          return rows;
        };

        const [dbLogs, bonusRes, execsRes, logicRes, profRes, dailyActRes, completionsRes, habitLogsRes, habitsRes, timetableRes] = await Promise.all([
          fetchAllActivityLogs(userId),
          supabase.from('daily_bonus_log').select('date, tier, bonus_multiplier, created_at').eq('user_id', userId),
          supabase.from('executions').select('id, task_id, date_string, executed_at').eq('user_id', userId),
          supabase.from('logic_xp').select('id, problem_name, xp_gained, created_at').eq('user_id', userId),
          supabase.from('profiles').select('total_xp, pillar_xp, streak_count, last_activity_date, settings').eq('id', userId).single(),
          supabase.from('daily_activity').select('date, activity_count, xp_earned').eq('user_id', userId),
          supabase.from('daily_completions').select('date, task_id, completed').eq('user_id', userId),
          supabase.from('habit_logs').select('habit_id, completed_date, completed').eq('user_id', userId),
          supabase.from('habits').select('id, name').eq('user_id', userId),
          supabase.from('timetable_tasks').select('id, day_of_week, is_weekend').eq('user_id', userId),
        ]);

        const resetEpoch: string | null = profRes.data?.settings?.resetEpoch || settingsRef.current?.resetEpoch || null;
        const dbBonuses: any[] = (Array.isArray(bonusRes.data) ? bonusRes.data : []).filter((b: any) =>
          isOnOrAfterResetEpoch(b?.created_at, b?.date, resetEpoch)
        );
        const dbExecs: any[] = (Array.isArray(execsRes.data) ? execsRes.data : []).filter((ex: any) =>
          isOnOrAfterResetEpoch(ex?.executed_at, ex?.date_string, resetEpoch)
        );
        const dbLogic: any[] = (Array.isArray(logicRes.data) ? logicRes.data : []).filter((l: any) =>
          isOnOrAfterResetEpoch(l?.created_at, null, resetEpoch)
        );
        const dbDailyAct: any[] = (Array.isArray(dailyActRes.data) ? dailyActRes.data : []).filter((d: any) =>
          isOnOrAfterResetEpoch(null, d?.date, resetEpoch)
        );
        const dbCompletions: any[] = (Array.isArray(completionsRes.data) ? completionsRes.data : []).filter((c: any) =>
          isOnOrAfterResetEpoch(null, c?.date, resetEpoch)
        );
        const dbHabitLogs: any[] = (Array.isArray(habitLogsRes.data) ? habitLogsRes.data : []).filter((h: any) =>
          isOnOrAfterResetEpoch(null, h?.completed_date, resetEpoch)
        );
        const dbHabits: any[] = Array.isArray(habitsRes.data) ? habitsRes.data : [];
        const dbTimetableRows: any[] = Array.isArray(timetableRes.data) ? timetableRes.data : [];
        const filteredDbLogs = dbLogs.filter((l: any) => isOnOrAfterResetEpoch(l?.created_at, null, resetEpoch));
        const timetableList: any[] = Array.isArray(profRes.data?.settings?.timetable)
          ? profRes.data.settings.timetable
          : (Array.isArray(settingsRef.current?.timetable) ? settingsRef.current.timetable : dbTimetableRows);
        const execLogsFromSettings: any[] = (Array.isArray(profRes.data?.settings?.execution_logs)
          ? dedupeExecutionLogs(profRes.data.settings.execution_logs)
          : dedupeExecutionLogs(settingsRef.current?.execution_logs || [])).filter((e: any) =>
            isOnOrAfterResetEpoch(e?.ended_at || e?.started_at, e?.date, resetEpoch)
          );

        const missingLogInserts: any[] = [];
        const hasLogMatch = (dateStr: string, keyword: string, exactXp?: number) => {
          const lowerKey = keyword.toLowerCase().trim();
          const prevDay = shiftDateString(dateStr, -1);
          const nextDay = shiftDateString(dateStr, 1);
          return filteredDbLogs.some(l => {
            const logDate = l.created_at ? getLocalDateString(new Date(l.created_at)) : '';
            if (logDate !== dateStr && logDate !== prevDay && logDate !== nextDay) return false;
            const actionLower = String(l.action_type || '').toLowerCase();
            if (lowerKey && actionLower.includes(lowerKey)) return true;
            if (exactXp !== undefined && Number(l.xp_earned) === exactXp && !lowerKey) return true;
            return false;
          });
        };

        // 1. Audit traces for claimed Daily Bonuses & execution logs use 0-XP markers on client sync
        // so cross-device reconciliation NEVER double-mints XP already handled by addXp / DB triggers.
        for (const bonus of dbBonuses) {
          const bDate = String(bonus.date || '');
          const tier = String(bonus.tier || 'silver');
          if (bDate && !hasLogMatch(bDate, `timetable_${tier}`) && !hasLogMatch(bDate, 'Daily Bonus')) {
            missingLogInserts.push({
              user_id: userId,
              action_type: `[Audit Trace] Daily Bonus Qualified (${tier} on ${bDate})`,
              pillar: 'Mind',
              xp_earned: 0,
              created_at: bonus.created_at || `${bDate}T12:00:00.000Z`,
            });
          }
        }

        // 2. Audit traces for completed execution_logs missing matching activity_logs entry
        for (const ex of execLogsFromSettings) {
          const xp = Number(ex.xp_earned) || 0;
          const title = String(ex.task_title || ex.title || '').trim();
          const exDate = String(ex.date || (ex.ended_at ? getLocalDateString(new Date(ex.ended_at)) : ''));
          if (xp > 0 && ex.status === 'completed' && exDate && title) {
            const token = title.slice(0, Math.min(18, title.length));
            if (!hasLogMatch(exDate, token) && !hasLogMatch(exDate, 'Timetable Block') && !hasLogMatch(exDate, 'Routine Task')) {
              const validPillar: Pillar = (['Study', 'Health', 'Finance', 'Mind', 'Comms'] as const).includes(ex.pillar)
                ? ex.pillar
                : 'Mind';
              missingLogInserts.push({
                user_id: userId,
                action_type: `[Audit Trace] Completed: ${title}`,
                pillar: validPillar,
                xp_earned: 0,
                created_at: ex.ended_at || `${exDate}T12:00:00.000Z`,
              });
            }
          }
        }

        // 3. Audit traces for logic_xp solves missing matching activity_logs entry
        for (const lRow of dbLogic) {
          const xp = Number(lRow.xp_gained) || 0;
          const pName = String(lRow.problem_name || '').trim();
          const lDate = lRow.created_at ? getLocalDateString(new Date(lRow.created_at)) : '';
          if (xp > 0 && pName && lDate && !hasLogMatch(lDate, pName.slice(0, 18))) {
            missingLogInserts.push({
              user_id: userId,
              action_type: `[Audit Trace] Logic: ${pName}`,
              pillar: 'Study',
              xp_earned: 0,
              created_at: lRow.created_at,
            });
          }
        }

        // 4. Record audit log trace for historical `executions` rows missing any matching activity_logs row on that day
        for (const exRow of dbExecs) {
          const rawTaskId = String(exRow.task_id || '').trim();
          const exDate = String(exRow.date_string || (exRow.executed_at ? getLocalDateString(new Date(exRow.executed_at)) : ''));
          if (!rawTaskId || !exDate) continue;
          const matchedTask = timetableList.find(t =>
            normalizeExecutionTaskId(String(t.id)) === normalizeExecutionTaskId(rawTaskId) ||
            String(t.name || '').trim().toLowerCase() === rawTaskId.toLowerCase()
          );
          const displayLabel = matchedTask?.name || `Task #${rawTaskId}`;
          const token = displayLabel.slice(0, Math.min(18, displayLabel.length));
          const alreadyLoggedInPending = missingLogInserts.some(m =>
            getLocalDateString(new Date(m.created_at)) === exDate && m.action_type.toLowerCase().includes(token.toLowerCase())
          );
          if (!alreadyLoggedInPending && !hasLogMatch(exDate, token) && !hasLogMatch(exDate, rawTaskId)) {
            const validPillar: Pillar = (['Study', 'Health', 'Finance', 'Mind', 'Comms'] as const).includes(matchedTask?.pillar)
              ? matchedTask.pillar
              : 'Mind';
            missingLogInserts.push({
              user_id: userId,
              action_type: `[Audit Backfill] Execution: ${displayLabel}`,
              pillar: validPillar,
              xp_earned: 0,
              created_at: exRow.executed_at || `${exDate}T12:00:00.000Z`,
            });
          }
        }

        // Never insert unsolicited [Audit Backfill] rows during silent sync; only insert missing markers on explicit manual audit when post-reset rows exist
        if (!silent && missingLogInserts.length > 0 && filteredDbLogs.length > 0) {
          const { error: backfillErr } = await supabase.from('activity_logs').insert(missingLogInserts);
          if (backfillErr) {
            console.warn('[Reconcile] backfill insert error:', backfillErr.message);
          } else {
            missingLogInserts.forEach((m, idx) => {
              appendLocalActivityLog(activeUid, {
                id: `audit-backfill-${Date.now()}-${idx}`,
                action_type: m.action_type,
                xp_earned: m.xp_earned,
                pillar: m.pillar,
                created_at: m.created_at,
              });
            });
          }
        }

        // 4. Reconcile profiles.total_xp & pillar_xp strictly against post-resetEpoch activity_logs.xp_earned
        const allLogs = [...filteredDbLogs, ...(!silent && filteredDbLogs.length > 0 ? missingLogInserts : [])];
        const ALL_P: Pillar[] = ['Study', 'Health', 'Finance', 'Mind', 'Comms'];
        const ledgerByPillar: Record<Pillar, number> = { Study: 0, Health: 0, Finance: 0, Mind: 0, Comms: 0 };
        for (const row of allLogs) {
          const p = (ALL_P as readonly string[]).includes(row.pillar)
            ? (row.pillar as Pillar)
            : 'Mind';
          ledgerByPillar[p] = (ledgerByPillar[p] || 0) + (Number(row.xp_earned) || 0);
        }

        const currentPillars: Record<Pillar, number> = {
          Study: Number(profRes.data?.pillar_xp?.Study ?? pillarXpRef.current.Study) || 0,
          Health: Number(profRes.data?.pillar_xp?.Health ?? pillarXpRef.current.Health) || 0,
          Finance: Number(profRes.data?.pillar_xp?.Finance ?? pillarXpRef.current.Finance) || 0,
          Mind: Number(profRes.data?.pillar_xp?.Mind ?? pillarXpRef.current.Mind) || 0,
          Comms: Number(profRes.data?.pillar_xp?.Comms ?? pillarXpRef.current.Comms) || 0,
        };
        const currentTotal = Math.max(0, Number(profRes.data?.total_xp ?? totalXpRef.current) || 0);
        const netLedgerTotal = Math.max(0, allLogs.reduce((acc, r) => acc + (Number(r.xp_earned) || 0), 0));

        // True reconciled total only rises if verified activity_logs net sum genuinely exceeds profile total_xp
        const reconciledTotal = Math.max(currentTotal, netLedgerTotal);
        const recoveredXp = Math.max(0, reconciledTotal - currentTotal);

        const reconciledPillars: Record<Pillar, number> = { ...currentPillars };
        if (recoveredXp > 0) {
          ALL_P.forEach(p => {
            reconciledPillars[p] = Math.max(currentPillars[p], Math.max(0, ledgerByPillar[p]));
          });
          // Cap total pillars sum to reconciledTotal if deductions left one pillar higher
          let sumP = ALL_P.reduce((acc, p) => acc + reconciledPillars[p], 0);
          if (sumP > reconciledTotal) {
            const scale = reconciledTotal / sumP;
            ALL_P.forEach(p => {
              reconciledPillars[p] = Math.floor(reconciledPillars[p] * scale);
            });
            sumP = ALL_P.reduce((acc, p) => acc + reconciledPillars[p], 0);
          }
          if (reconciledTotal > sumP) {
            reconciledPillars.Mind = (reconciledPillars.Mind || 0) + (reconciledTotal - sumP);
          }
        }

        const oldLevel = calculateLevel(currentTotal, baselineLevelRef.current);
        const newLevel = calculateLevel(reconciledTotal, baselineLevelRef.current);

        // Strict Streak Rule: A day qualifies ONLY if Daily Bonus was claimed OR >= 50% of scheduled daily target completed
        const todayStr = getLocalDateString();
        const strictQualifiedDates = new Set<string>();
        dbBonuses.forEach(b => {
          if (b?.date) strictQualifiedDates.add(String(b.date).slice(0, 10));
        });
        allLogs.forEach(l => {
          const actionLower = String(l?.action_type || '').toLowerCase();
          if (l?.created_at && actionLower.includes('daily bonus')) {
            const d = getLocalDateString(new Date(l.created_at));
            if (d) strictQualifiedDates.add(d);
          }
        });

        // Map timetable titles -> normalized IDs and habit names -> IDs so activity_logs never double-count or miss completions
        const timetableTitleToId = new Map<string, string>();
        timetableList.forEach((t: any) => {
          const tid = normalizeExecutionTaskId(String(t?.id || ''));
          const titleKey = String(t?.title || '').trim().toLowerCase();
          if (tid && titleKey) timetableTitleToId.set(titleKey, tid);
        });

        const settingsHabitsList: any[] = Array.isArray(profRes.data?.settings?.habits)
          ? profRes.data.settings.habits
          : [];
        const habitNameToId = new Map<string, string>();
        settingsHabitsList.forEach((h: any, idx: number) => {
          const hid = String(h?.id || `h-${idx}`);
          const hName = String(h?.name || h?.title || '').trim().toLowerCase();
          if (hName) habitNameToId.set(hName, hid);
        });

        // Reconstruct per-date completion ratio (>= 50%) from completions + executions + execution_logs + habit_logs + settings.habitLogs + activity_logs
        const candidateRatioDates = new Set<string>();
        const blocksDoneByDate: Record<string, Set<string>> = {};
        const habitsDoneByDate: Record<string, Set<string>> = {};
        const todosDoneByDate: Record<string, Set<string>> = {};

        const recordBlockDone = (d: string, rawId: string) => {
          const ds = String(d || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(ds)) return;
          const rawTrim = String(rawId || '').trim();
          const mappedId = timetableTitleToId.get(rawTrim.toLowerCase()) || normalizeExecutionTaskId(rawTrim) || rawTrim.toLowerCase();
          if (!mappedId) return;
          candidateRatioDates.add(ds);
          if (!blocksDoneByDate[ds]) blocksDoneByDate[ds] = new Set<string>();
          blocksDoneByDate[ds].add(mappedId);
        };

        const recordHabitDone = (d: string, rawHabit: string) => {
          const ds = String(d || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(ds)) return;
          const rawTrim = String(rawHabit || '').trim();
          const mappedId = habitNameToId.get(rawTrim.toLowerCase()) || rawTrim.toLowerCase();
          if (!mappedId) return;
          candidateRatioDates.add(ds);
          if (!habitsDoneByDate[ds]) habitsDoneByDate[ds] = new Set<string>();
          habitsDoneByDate[ds].add(mappedId);
        };

        dbCompletions.forEach(c => {
          if (c?.date && c.completed !== false) recordBlockDone(String(c.date), String(c.task_id || c.id || ''));
        });
        dbExecs.forEach(ex => {
          const d = ex?.date_string || (ex?.executed_at ? getLocalDateString(new Date(ex.executed_at)) : '');
          if (d) recordBlockDone(String(d), String(ex.task_id || ex.id || ''));
        });
        execLogsFromSettings.forEach(ex => {
          if (ex?.date && ex?.status !== 'skipped') recordBlockDone(String(ex.date), String(ex.task_id || ex.title || ''));
        });
        dbHabitLogs.forEach(hl => {
          const ds = String(hl?.completed_date || '').slice(0, 10);
          if (hl?.completed) recordHabitDone(ds, String(hl.habit_id || ''));
        });
        if (profRes.data?.settings?.habitLogs && typeof profRes.data.settings.habitLogs === 'object') {
          Object.entries(profRes.data.settings.habitLogs).forEach(([k, val]) => {
            if ((Number(val) || 0) <= 0) return;
            const m = String(k).match(/^(.*)_(\d{4}-\d{2}-\d{2})$/);
            if (m) recordHabitDone(m[2], m[1]);
          });
        }

        // Also reconstruct historical habits, timetable tasks, and todos recorded only in activity_logs
        allLogs.forEach(l => {
          if (!l?.created_at || (Number(l?.xp_earned) || 0) <= 0) return;
          const ds = getLocalDateString(new Date(l.created_at));
          if (!/^\d{4}-\d{2}-\d{2}$/.test(ds)) return;
          const rawAct = String(l.action_type || '').trim();
          const lower = rawAct.toLowerCase();
          if (lower.startsWith('habit:')) {
            recordHabitDone(ds, rawAct.slice(6).replace(/\(survival\)/i, '').trim());
          } else if (
            lower.startsWith('routine task:') ||
            lower.startsWith('timetable block:') ||
            lower.startsWith('completed:') ||
            lower.startsWith('[audit backfill] execution:') ||
            lower.startsWith('[audit backfill] completed:')
          ) {
            const cleaned = rawAct.replace(/^(\[audit backfill\]\s*)?(routine task|timetable block|execution|completed):\s*/i, '').trim();
            recordBlockDone(ds, cleaned);
          } else if (lower.startsWith('todo:') || lower.startsWith('completed todo:') || lower.includes('todo completed')) {
            candidateRatioDates.add(ds);
            if (!todosDoneByDate[ds]) todosDoneByDate[ds] = new Set<string>();
            todosDoneByDate[ds].add(lower);
          }
        });

        const uniqueSettingsHabitsCount = settingsHabitsList.length > 0
          ? new Set(settingsHabitsList.map((h: any, idx: number) => String(h?.name || h?.title || h?.id || idx).trim().toLowerCase())).size
          : 0;
        const uniqueDbHabitsCount = dbHabits.length > 0
          ? new Set(dbHabits.map((h: any) => String(h?.name || h?.title || h?.id || '').trim().toLowerCase()).filter(Boolean)).size
          : 0;
        const configuredHabitsCount = uniqueSettingsHabitsCount > 0 ? uniqueSettingsHabitsCount : uniqueDbHabitsCount;
        const followWknd = profRes.data?.settings?.followWeekendTimetable !== false;
        candidateRatioDates.forEach(ds => {
          if (strictQualifiedDates.has(ds)) return;
          const [yy, mm, dd] = ds.split('-').map(Number);
          const dow = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay();
          const isWknd = dow === 0 || dow === 6;
          const expectedBlocks = (!isWknd || followWknd)
            ? timetableList.filter((t: any) => {
                const td = t?.dayOfWeek !== undefined ? Number(t.dayOfWeek) : (t?.day_of_week !== undefined ? Number(t.day_of_week) : -1);
                return td === -1 || isNaN(td) || td === dow;
              }).length
            : 0;
          const expectedHabits = Math.max(configuredHabitsCount, habitsDoneByDate[ds]?.size || 0);
          const doneTodos = todosDoneByDate[ds]?.size || 0;
          const expectedTotal = expectedBlocks + expectedHabits + doneTodos;
          const doneTotal = (blocksDoneByDate[ds]?.size || 0) + (habitsDoneByDate[ds]?.size || 0) + doneTodos;
          if (expectedTotal > 0 && doneTotal > 0 && (doneTotal / expectedTotal) >= 0.5) {
            strictQualifiedDates.add(ds);
          }
        });

        // Also preserve today if user's verified lastStreakQualifiedDate === today with 50%+ local check
        const profLastQual = profRes.data?.settings?.lastStreakQualifiedDate;
        if (profLastQual && /^\d{4}-\d{2}-\d{2}$/.test(profLastQual) && (blocksDoneByDate[profLastQual]?.size || habitsDoneByDate[profLastQual]?.size || dbBonuses.some(b => String(b?.date).slice(0, 10) === profLastQual))) {
          strictQualifiedDates.add(profLastQual);
        }

        const storedShields = Math.max(0, Math.min(3, Number(profRes.data?.settings?.streakShields) || 0));
        const strictEval = computeStrictQualifiedStreak(
          Array.from(strictQualifiedDates),
          todayStr
        );
        // If only yesterday was missed (tailDiff === 2) and user has a stored shield while chronological run ended with 0, keep streak alive today so completing today consumes 1 shield
        const tailMissOnlyOne = strictEval.latestQualifiedDate && calendarDayDiff(todayStr, strictEval.latestQualifiedDate) === 2;
        const fallbackShieldEval = (strictEval.streak === 0 && tailMissOnlyOne && storedShields > 0)
          ? computeStrictQualifiedStreak(Array.from(strictQualifiedDates), shiftDateString(todayStr, -2))
          : null;
        const verifiableStrictStreak = fallbackShieldEval && fallbackShieldEval.streak > 0 ? fallbackShieldEval.streak : strictEval.streak;
        const latestQualifiedDate = strictEval.latestQualifiedDate;
        const dbCurrentStreak = Math.max(0, Number(profRes.data?.streak_count ?? streakCountRef.current) || 0);
        const reconciledStreak = verifiableStrictStreak;
        const streakDelta = reconciledStreak - dbCurrentStreak;
        const currentLastAct = profRes.data?.last_activity_date || lastActivityRef.current || null;
        const dbActDates = dbDailyAct
          .filter(d => (Number(d?.activity_count) || 0) > 0 || (Number(d?.xp_earned) || 0) > 0)
          .map(d => String(d.date).slice(0, 10))
          .filter(Boolean)
          .sort();
        const latestOverallAct = [latestQualifiedDate, dbActDates[dbActDates.length - 1], currentLastAct]
          .filter(Boolean)
          .sort()
          .pop() || null;
        const reconciledLastAct = latestOverallAct;

        if (
          recoveredXp > 0 ||
          streakDelta !== 0 ||
          reconciledPillars.Study !== currentPillars.Study ||
          reconciledPillars.Health !== currentPillars.Health ||
          reconciledPillars.Finance !== currentPillars.Finance ||
          reconciledPillars.Mind !== currentPillars.Mind ||
          reconciledPillars.Comms !== currentPillars.Comms
        ) {
          setPillarXp(reconciledPillars);
          setTotalXp(reconciledTotal);
          pillarXpRef.current = reconciledPillars;
          totalXpRef.current = reconciledTotal;

          if (reconciledStreak !== dbCurrentStreak) {
            setStreakCount(reconciledStreak);
            streakCountRef.current = reconciledStreak;
          }
          if (reconciledLastAct && reconciledLastAct !== lastActivityRef.current) {
            setLastActivityDate(reconciledLastAct);
            lastActivityRef.current = reconciledLastAct;
          }

          try {
            const progSnap = JSON.stringify({
              totalXp: reconciledTotal,
              pillarXp: reconciledPillars,
              streakCount: reconciledStreak,
              lastActivityDate: reconciledLastAct,
            });
            localStorage.setItem(`quantum_progression_${activeUid}`, progSnap);
          } catch {}

          const cleanSettings: any = { ...(profRes.data?.settings || settingsRef.current || {}) };
          delete cleanSettings.activeSlumpNotice;
          if (streakDelta !== 0) {
            cleanSettings.lastStreakQualifiedDate = latestQualifiedDate;
            setSettings(cleanSettings);
            settingsRef.current = cleanSettings;
          }

          await supabase.from('profiles').update({
            total_xp: reconciledTotal,
            pillar_xp: reconciledPillars,
            streak_count: reconciledStreak,
            last_activity_date: reconciledLastAct,
            settings: cleanSettings,
          }).eq('id', userId);

          if (!silent && streakDelta !== 0) {
            notifier.recordEvent(
              streakDelta > 0 ? 'Streak Restored (50%+ Rule)' : 'Streak Calibrated (50%+ Rule)',
              streakDelta > 0
                ? `Restored ${reconciledStreak}-day streak from verified 50%+ / Daily Bonus days (+${streakDelta}d)`
                : `Calibrated streak from ${dbCurrentStreak}d to ${reconciledStreak}d (strict >= 50% Daily Target / Daily Bonus rule)`,
              'streak-recover'
            );
          }

          if (recoveredXp > 0) {
            // Log a 0-XP idempotent audit checkpoint so sum(activity_logs) never inflates on repeat runs
            const auditMarker = `[Audit Sync] Reconciled +${recoveredXp} unlogged/restored XP to match Ledger (Bal: ${reconciledTotal})`;
            const markerTs = new Date().toISOString();
            await supabase.from('activity_logs').insert({
              user_id: userId,
              action_type: auditMarker,
              pillar: 'Mind',
              xp_earned: 0,
              created_at: markerTs,
            });
            appendLocalActivityLog(activeUid, {
              id: `audit-sync-${Date.now()}`,
              action_type: auditMarker,
              xp_earned: 0,
              pillar: 'Mind',
              created_at: markerTs,
            });
            if (!silent) {
              notifier.recordEvent(
                'XP Restored from Ledger',
                `+${recoveredXp} XP reconciled (Balance: ${reconciledTotal.toLocaleString()} XP · Lvl ${newLevel} ${getRankForLevel(newLevel)})`,
                'reconcile'
              );
            }
          }

          if (!silent && newLevel > oldLevel) {
            const newRank = getRankForLevel(newLevel);
            confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 } });
            setLevelUpData({ pillar: 'Global', newLevel, newRank });
            setShowLevelUp(true);
            notifier.recordEvent('Level Reconciled Up!', `Lvl ${oldLevel} → Lvl ${newLevel} (${newRank})`, 'level-up');
          }

          const currentEarned = earnedBadgeIdsRef.current || [];
          const recAriseStats = (settingsRef.current?.ariseStats || {}) as { totalAriseWorkouts?: number; totalVolumeKg?: number };
          const recCommsCount = Array.isArray(settingsRef.current?.commsHistory)
            ? Math.max(settingsRef.current.commsHistory.length, Number(settingsRef.current?.commsStats?.totalDrills || 0))
            : Number(settingsRef.current?.commsStats?.totalDrills || 0);
          const reconcileBadges = BADGES.filter(
            b => !currentEarned.includes(b.id) && checkBadgeTriggers(b.id, {
              totalXp: currentTotal,
              newTotalXp: reconciledTotal,
              oldLevel,
              newLevel,
              streak: reconciledStreak,
              actionType: 'reconcile_audit',
              totalAriseWorkouts: Number(recAriseStats.totalAriseWorkouts || 0),
              totalVolumeKg: Number(recAriseStats.totalVolumeKg || 0),
              totalCommsDrills: recCommsCount,
            })
          );
          if (reconcileBadges.length > 0) {
            const updatedBadgeIds = Array.from(new Set([...currentEarned, ...reconcileBadges.map(b => b.id)]));
            setEarnedBadgeIds(updatedBadgeIds);
            earnedBadgeIdsRef.current = updatedBadgeIds;
            localStorage.setItem(`quantum_badges_${activeUid}`, JSON.stringify(updatedBadgeIds));
            await supabase.from('user_earned_badges').upsert(
              reconcileBadges.map(b => ({ user_id: userId, badge_id: b.id, earned_at: new Date().toISOString() })),
              { onConflict: 'user_id,badge_id', ignoreDuplicates: true }
            );
            if (!silent) {
              const names = reconcileBadges.map(b => b.name).slice(0, 3).join(', ');
              toast.success(`🏆 ${reconcileBadges.length} Badge(s) Unlocked: ${names}`, { duration: 5000 });
              notifier.recordEvent('Badges Unlocked', names, 'badge-unlock');
            }
          }
        }

        const msgParts: string[] = [];
        if (recoveredXp > 0) msgParts.push(`+${recoveredXp} XP`);
        if (streakDelta > 0) msgParts.push(`${reconciledStreak}-day streak restored`);
        if (streakDelta < 0) msgParts.push(`streak calibrated to ${reconciledStreak}d (50%+ rule)`);
        if (missingLogInserts.length > 0) msgParts.push(`${missingLogInserts.length} missing log(s) backfilled`);
        const msg = msgParts.length > 0
          ? `Reconciled ${msgParts.join(', ')}.`
          : `All ${allLogs.length} activity logs & ${reconciledStreak}-day strict streak verified (${reconciledTotal.toLocaleString()} XP).`;

        if (!silent && msgParts.length > 0) {
          toast.success(`🔍 ${msg}`, { duration: 5000 });
        }

        return {
          auditedCount: allLogs.length,
          repairedLogs: missingLogInserts.length,
          recoveredXp,
          totalXp: reconciledTotal,
          message: msg,
        };
      } catch (err) {
        console.warn('[reconcileProgressionHistory] error:', err);
        return {
          auditedCount: 0,
          repairedLogs: 0,
          recoveredXp: 0,
          totalXp: totalXpRef.current,
          message: 'Could not complete reconciliation check.',
        };
      }
    });
  }, [runXpWriteSerialized]);

  // Disable automatic historical backfill/XP resurrection on every page load so clean Level 1 accounts
  // never jump back to old pre-reset levels or emit unsolicited backfill notifications.
  // Users can still invoke explicit post-reset reconciliation manually from History/Engagement Hub.

  const closeLevelUp = useCallback(() => {
    setShowLevelUp(false);
    setLevelUpData(null);
  }, []);

  const levelObj: Record<Pillar, number> = {
    Study: calculateLevel(pillarXp.Study, baselineLevel),
    Health: calculateLevel(pillarXp.Health, baselineLevel),
    Finance: calculateLevel(pillarXp.Finance, baselineLevel),
    Mind: calculateLevel(pillarXp.Mind, baselineLevel),
    Comms: calculateLevel(pillarXp.Comms || 0, baselineLevel),
  };

  const globalLevel = calculateLevel(totalXp, baselineLevel);

  return (
    <ProgressionContext.Provider
      value={{
        state: {
          userId: userIdState,
          xp: pillarXp,
          totalXp,
          level: levelObj,
          totalLevel: globalLevel,
          rank: getRank(globalLevel),
          streakCount,
          lastActivityDate,
          role,
          onboardingCompleted,
          displayName,
          buffs,
          archetype,
          goals,
          theme,
          baselineLevel,
          timetableXpClaims,
          userTrack: normalizeUserTrack(settings?.userTrack),
          settings,
          earnedBadgeIds
        },
        addXp,
        claimTimetableTaskXp,
        appendExecutionLog,
        evaluateDailyStreakQualification,
        addBuff: (buff: Buff) => {
          const newBuffs = [...buffs, buff];
          setBuffs(newBuffs);
          buffsRef.current = newBuffs;
          if (userIdRef.current) localStorage.setItem(`quantum_buffs_${userIdRef.current}`, JSON.stringify(newBuffs));
        },
        setArchetype: async (a: Archetype) => {
          setArchetype(a);
          archetypeRef.current = a;
          if (userIdRef.current && supabase) {
            await supabase.from('profiles').update({ archetype: a }).eq('id', userIdRef.current);
          }
        },
        updateProfile: async (updates: any) => {
          const activeUid = userIdRef.current || 'default';
          if (updates.archetype) {
            setArchetype(updates.archetype);
            archetypeRef.current = updates.archetype;
          }
          if (updates.goals) setGoals(updates.goals);
          if (updates.onboarding_completed !== undefined) {
            setOnboardingCompleted(updates.onboarding_completed);
            localStorage.setItem(`quantum_onboarding_${activeUid}`, updates.onboarding_completed.toString());
            if (!isAuthenticatedUid(userIdRef.current)) {
              localStorage.setItem('quantum_onboarding_default', updates.onboarding_completed.toString());
            }
          }
          if (updates.display_name) setDisplayName(updates.display_name);
          if (updates.settings) {
            const curRef = settingsRef.current || {};
            // Safeguard & deduplicate execution_logs so stale callers never duplicate or drop logs
            const curLogs = Array.isArray(curRef.execution_logs) ? curRef.execution_logs : [];
            const updLogs = Array.isArray(updates.settings.execution_logs) ? updates.settings.execution_logs : [];
            const safeLogs = dedupeExecutionLogs([...curLogs, ...updLogs]);

            const finalLogs = safeLogs.length > 0 ? safeLogs : (updates.settings.execution_logs || curLogs);
            const logsChanged = updates.settings.execution_logs !== undefined && JSON.stringify(finalLogs) !== JSON.stringify(curLogs);

            const mergedSettings = {
              ...curRef,
              ...updates.settings,
              execution_logs: finalLogs,
            };
            setSettings(mergedSettings);
            settingsRef.current = mergedSettings;
            try {
              localStorage.setItem(`quantum_profile_settings_${activeUid}`, JSON.stringify(mergedSettings));
              if (!isAuthenticatedUid(userIdRef.current)) {
                localStorage.setItem('quantum_profile_settings_default', JSON.stringify(mergedSettings));
              }
              if (mergedSettings.todos) {
                localStorage.setItem(`quantum_todos_${activeUid}`, JSON.stringify(mergedSettings.todos));
              }
              if (mergedSettings.timetable) {
                localStorage.setItem(`quantum_timetable_${activeUid}`, JSON.stringify(mergedSettings.timetable));
              }
            } catch {}
            if (typeof window !== 'undefined' && logsChanged) {
              window.dispatchEvent(new CustomEvent('quantum_execution_logs_updated', { detail: mergedSettings.execution_logs }));
            }
            if (updates.settings.baselineLevel !== undefined) {
              setBaselineLevel(updates.settings.baselineLevel);
              baselineLevelRef.current = updates.settings.baselineLevel;
            }
            updates.settings = mergedSettings;
          }

          if (userIdRef.current && supabase) {
            try {
              const { error } = await supabase.from('profiles').update(updates).eq('id', userIdRef.current);
              if (error) {
                console.warn('[useProgression] updateProfile failed, queued offline:', error.message);
                syncQueue.enqueue({
                  table: 'profiles',
                  action: 'update',
                  payload: updates,
                  matchKey: 'id',
                  matchValue: userIdRef.current
                });
              }
            } catch (err) {
              syncQueue.enqueue({
                table: 'profiles',
                action: 'update',
                payload: updates,
                matchKey: 'id',
                matchValue: userIdRef.current
              });
            }
          }
        },
        setTheme: (newTheme: string) => {
          setThemeState(newTheme);
          const uid = userIdRef.current || 'default';
          localStorage.setItem(`quantum_theme_${uid}`, newTheme);
          const optimisticSettings = { ...(settingsRef.current || {}), theme: newTheme };
          setSettings(optimisticSettings);
          settingsRef.current = optimisticSettings;
          if (userIdRef.current && supabase) {
            supabase.from('profiles').select('settings').eq('id', userIdRef.current).single().then(({ data }) => {
              const remoteSettings = data?.settings || {};
              const safeLogs = dedupeExecutionLogs([
                ...(Array.isArray(remoteSettings.execution_logs) ? remoteSettings.execution_logs : []),
                ...(Array.isArray(settingsRef.current?.execution_logs) ? settingsRef.current.execution_logs : []),
              ]);
              const updatedSettings = {
                ...remoteSettings,
                ...(settingsRef.current || {}),
                theme: newTheme,
                execution_logs: safeLogs,
              };
              setSettings(updatedSettings);
              settingsRef.current = updatedSettings;
              supabase?.from('profiles').update({ settings: updatedSettings }).eq('id', userIdRef.current!).then();
            });
          }
        },
        resetProgression,
        showLevelUp,
        levelUpData,
        closeLevelUp,
        loading,
        refuelStreakShield,
        deductXp,
        reconcileProgressionHistory,
      }}
    >
      {children}
    </ProgressionContext.Provider>
  );
}

export function useProgression() {
  const context = useContext(ProgressionContext);
  if (!context) throw new Error('useProgression must be used within ProgressionProvider');
  return context;
}
