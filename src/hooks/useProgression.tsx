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
  getLocalDateString,
} from '../lib/utils';
import {
  ASCENSION_RANKS,
  xpForLevel,
  rawLevelFromXp,
  calculateLevel,
  getRankForLevel,
  getLevelProgress,
} from '../lib/progression';

export type Pillar = 'Study' | 'Health' | 'Finance' | 'Mind';

export {
  ASCENSION_RANKS,
  xpForLevel,
  rawLevelFromXp,
  calculateLevel,
  getRankForLevel,
  getLevelProgress,
};
// ── Badge definitions — auto-awarded when totalXp / totalLevel hits threshold ─
export interface Badge {
  id: string;
  name: string;
  desc: string;
  icon: string;
  category?: 'xp' | 'level' | 'streak' | 'protocol' | 'action';
  requiredLevel?: number;
  requiredXp?: number;
  requiredStreak?: number;
}

export const BADGES: Badge[] = [
  // ── XP milestones
  { id: 'first_xp',       name: 'First Step',         desc: 'Earn your first XP',                    icon: '⚡', category: 'xp', requiredXp: 1 },
  { id: 'xp_100',         name: 'Century',             desc: 'Earn 100 total XP',                     icon: '💯', category: 'xp', requiredXp: 100 },
  { id: 'xp_500',         name: 'Rising Star',         desc: 'Earn 500 total XP',                     icon: '🌟', category: 'xp', requiredXp: 500 },
  { id: 'xp_1000',        name: 'Power User',          desc: 'Earn 1,000 total XP',                   icon: '🔋', category: 'xp', requiredXp: 1000 },
  { id: 'xp_2500',        name: 'Grinder',             desc: 'Earn 2,500 total XP',                   icon: '⚙️', category: 'xp', requiredXp: 2500 },
  { id: 'xp_5000',        name: 'Momentum Engine',     desc: 'Earn 5,000 total XP',                   icon: '🚀', category: 'xp', requiredXp: 5000 },
  { id: 'xp_10000',       name: 'XP Titan',            desc: 'Earn 10,000 total XP',                  icon: '🏆', category: 'xp', requiredXp: 10000 },
  { id: 'xp_25000',       name: 'Quantum Grinder',     desc: 'Earn 25,000 total XP',                  icon: '💎', category: 'xp', requiredXp: 25000 },
  { id: 'xp_50000',       name: 'Legend Status',       desc: 'Earn 50,000 total XP',                  icon: '👑', category: 'xp', requiredXp: 50000 },
  { id: 'xp_100000',      name: 'Transcendent',        desc: 'Earn 100,000 total XP',                 icon: '🌌', category: 'xp', requiredXp: 100000 },
  // ── Level milestones
  { id: 'lvl_3',          name: 'Getting Started',     desc: 'Reach Level 3',                         icon: '🌱', category: 'level', requiredLevel: 3 },
  { id: 'lvl_5',          name: 'Apprentice',          desc: 'Reach Level 5',                         icon: '🎯', category: 'level', requiredLevel: 5 },
  { id: 'lvl_10',         name: 'Specialist',          desc: 'Reach Level 10',                        icon: '🔵', category: 'level', requiredLevel: 10 },
  { id: 'lvl_15',         name: 'Rising Analyst',      desc: 'Reach Level 15',                        icon: '📊', category: 'level', requiredLevel: 15 },
  { id: 'lvl_20',         name: 'Analyst',             desc: 'Reach Level 20',                        icon: '🟣', category: 'level', requiredLevel: 20 },
  { id: 'lvl_30',         name: 'Commander',           desc: 'Reach Level 30',                        icon: '⚔️', category: 'level', requiredLevel: 30 },
  { id: 'lvl_45',         name: 'Elite Vanguard',      desc: 'Reach Level 45',                        icon: '🦅', category: 'level', requiredLevel: 45 },
  { id: 'lvl_60',         name: 'Grandmaster',         desc: 'Reach Level 60',                        icon: '🧠', category: 'level', requiredLevel: 60 },
  { id: 'lvl_80',         name: 'Legend',              desc: 'Reach Level 80',                        icon: '🌠', category: 'level', requiredLevel: 80 },
  { id: 'lvl_100',        name: 'Mythic',              desc: 'Reach Level 100',                       icon: '🌌', category: 'level', requiredLevel: 100 },
  // ── Streak milestones
  { id: 'streak_2',       name: 'Back to Back',        desc: '2-day activity streak',                 icon: '✌️', category: 'streak', requiredStreak: 2 },
  { id: 'streak_3',       name: 'On a Roll',           desc: '3-day activity streak',                 icon: '🔥', category: 'streak', requiredStreak: 3 },
  { id: 'streak_7',       name: 'Week Warrior',        desc: '7-day activity streak',                 icon: '📅', category: 'streak', requiredStreak: 7 },
  { id: 'streak_14',      name: 'Two-Week Titan',      desc: '14-day activity streak',                icon: '🔗', category: 'streak', requiredStreak: 14 },
  { id: 'streak_30',      name: 'Iron Discipline',     desc: '30-day activity streak',                icon: '🧲', category: 'streak', requiredStreak: 30 },
  { id: 'streak_60',      name: 'Unstoppable',         desc: '60-day activity streak',                icon: '🌪️', category: 'streak', requiredStreak: 60 },
  // ── Timetable / consistency
  { id: 'timetable_pro',  name: 'Timetable Pro',       desc: 'Claim your first daily timetable bonus', icon: '📋', category: 'protocol' },
  { id: 'perfectionist',  name: 'Perfectionist',       desc: 'Complete 100% of a day\'s tasks',       icon: '✨', category: 'protocol' },
  { id: 'disciplined',    name: 'Disciplined',         desc: 'Complete 80%+ tasks 5 days',            icon: '🎖️', category: 'protocol' },
  { id: 'weekend_warrior',name: 'Weekend Warrior',     desc: 'Complete 80%+ tasks on a weekend',      icon: '🏖️', category: 'protocol' },
  { id: 'consistency_10', name: 'Consistent',          desc: 'Use timetable 10 days in a row',        icon: '📆', category: 'protocol' },
  // ── Action-specific
  { id: 'first_solve',    name: 'First Blood',         desc: 'Solve your first question',             icon: '🩸', category: 'action' },
  { id: 'speed_demon',    name: 'Speed Demon',         desc: 'Earn a speed bonus on an answer',       icon: '💨', category: 'action' },
  { id: 'logic_master',   name: 'Logic Master',        desc: 'Complete a Logic Hub problem',          icon: '🧩', category: 'action' },
  { id: 'pattern_eye',    name: 'Pattern Eye',         desc: 'Complete a Pattern Dojo session',       icon: '👁️', category: 'action' },
  { id: 'lab_rat',        name: 'Lab Rat',             desc: 'Complete a Bio-Mission',                icon: '🔬', category: 'action' },
  { id: 'night_owl',      name: 'Night Owl',           desc: 'Execute protocol after 10 PM',          icon: '🦉', category: 'action' },
  { id: 'early_bird',     name: 'Early Bird',          desc: 'Execute protocol before 6 AM',          icon: '🐦', category: 'action' },
  { id: 'engine_master',  name: 'Engine Master',       desc: 'Complete a Progression Engine task',    icon: '⚙️', category: 'action' },
  { id: 'practice_10',    name: 'Practice Addict',     desc: 'Solve 10 practice questions',           icon: '📝', category: 'action' },
  { id: 'deep_focus',     name: 'Deep Focus',          desc: 'Log a 60+ minute study task',           icon: '🧘', category: 'action' },
];

// Map badge id → condition checker (returns true if user qualifies for the badge)
export function checkBadgeTriggers(
  badgeId: string,
  opts: { totalXp: number; newTotalXp: number; oldLevel: number; newLevel: number; streak: number; actionType: string; }
): boolean {
  const { newTotalXp, newLevel, streak, actionType } = opts;
  const hour = new Date().getHours();
  switch (badgeId) {
    // XP
    case 'first_xp':       return newTotalXp > 0;
    case 'xp_100':         return newTotalXp >= 100;
    case 'xp_500':         return newTotalXp >= 500;
    case 'xp_1000':        return newTotalXp >= 1000;
    case 'xp_2500':        return newTotalXp >= 2500;
    case 'xp_5000':        return newTotalXp >= 5000;
    case 'xp_10000':       return newTotalXp >= 10000;
    case 'xp_25000':       return newTotalXp >= 25000;
    case 'xp_50000':       return newTotalXp >= 50000;
    case 'xp_100000':      return newTotalXp >= 100000;
    // Levels
    case 'lvl_3':          return newLevel >= 3;
    case 'lvl_5':          return newLevel >= 5;
    case 'lvl_10':         return newLevel >= 10;
    case 'lvl_15':         return newLevel >= 15;
    case 'lvl_20':         return newLevel >= 20;
    case 'lvl_30':         return newLevel >= 30;
    case 'lvl_45':         return newLevel >= 45;
    case 'lvl_60':         return newLevel >= 60;
    case 'lvl_80':         return newLevel >= 80;
    case 'lvl_100':        return newLevel >= 100;
    // Streaks
    case 'streak_2':       return streak >= 2;
    case 'streak_3':       return streak >= 3;
    case 'streak_7':       return streak >= 7;
    case 'streak_14':      return streak >= 14;
    case 'streak_30':      return streak >= 30;
    case 'streak_60':      return streak >= 60;
    // Timetable
    case 'timetable_pro':  return actionType.startsWith('timetable_');
    case 'perfectionist':  return actionType === 'timetable_perfect';
    case 'disciplined':    return actionType === 'timetable_disciplined' || actionType === 'timetable_perfect';
    case 'weekend_warrior':return actionType.startsWith('timetable_') && (new Date().getDay() === 0 || new Date().getDay() === 6);
    case 'consistency_10': return streak >= 10 && actionType.startsWith('timetable_');
    // Actions
    case 'first_solve':    return actionType.includes('Solved') || actionType.includes('Practice');
    case 'speed_demon':    return actionType.includes('Speed');
    case 'logic_master':   return actionType.startsWith('Logic:');
    case 'pattern_eye':    return actionType.startsWith('Completed Dojo');
    case 'lab_rat':        return actionType.startsWith('Lab:');
    case 'engine_master':  return actionType.startsWith('Engine:') || actionType.startsWith('Mind:');
    case 'practice_10':    return newTotalXp >= 500 && (actionType.includes('Practice') || actionType.includes('Solved'));
    case 'deep_focus':     return actionType.includes('60min') || actionType.includes('deep_focus');
    case 'night_owl':      return (hour >= 22 || hour < 4) && newTotalXp > 0;
    case 'early_bird':     return hour < 6 && hour >= 4 && newTotalXp > 0;
    default: return false;
  }
}

export interface Buff {
  id: string;
  name: string;
  multiplier: number;
  expiresAt: number;
  type: Pillar | 'Global';
}

export type Archetype = 'Technical Elite' | 'Wealth Architect' | 'Vitality Vanguard' | 'None';

interface ProgressionState {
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

const EMPTY_PILLAR_XP: Record<Pillar, number> = { Study: 0, Health: 0, Finance: 0, Mind: 0 };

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

      const profile = await fetchProfile(user.id);

      if (!cancelled && profile) {
        const dbTotalXp = Number(profile.total_xp) || 0;
        const dbPillarXp = (profile.pillar_xp && typeof profile.pillar_xp === 'object')
          ? (profile.pillar_xp as Record<Pillar, number>)
          : EMPTY_PILLAR_XP;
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
        // Merge & deduplicate any existing 3x duplicates or un-synced local execution logs
        let localSettings: any = {};
        try {
          const lRaw = localStorage.getItem(`quantum_profile_settings_${user.id}`) || localStorage.getItem('quantum_profile_settings_default');
          if (lRaw) localSettings = JSON.parse(lRaw);
        } catch {}
        const rawDbLogs = Array.isArray(rawDbSettings.execution_logs) ? rawDbSettings.execution_logs : [];
        const mergedLogs = mergeExecutionLogs(rawDbLogs, localSettings.execution_logs || []);
        const dbSettings = {
          ...rawDbSettings,
          execution_logs: mergedLogs,
        };
        try {
          localStorage.setItem(`quantum_profile_settings_${user.id}`, JSON.stringify(dbSettings));
          localStorage.setItem('quantum_profile_settings_default', JSON.stringify(dbSettings));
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
        const reconcileOpts = {
          totalXp: dbTotalXp,
          newTotalXp: dbTotalXp,
          oldLevel: dbTotalLvl,
          newLevel: dbTotalLvl,
          streak: dbStreak,
          actionType: 'reconcile_load',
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
          const badgeNames = newBadgeIds
            .map(id => BADGES.find(b => b.id === id)?.name || id)
            .slice(0, 3)
            .join(', ');
          const extraCount = newBadgeIds.length > 3 ? ` +${newBadgeIds.length - 3} more` : '';
          toast.success(`🏆 ${newBadgeIds.length} Badge(s) Unlocked: ${badgeNames}${extraCount}`, { duration: 5000 });
          notifier.recordEvent('Badges Unlocked', `${badgeNames}${extraCount}`, 'badge-unlock');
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
        if (dbLastAct && /^\d{4}-\d{2}-\d{2}$/.test(dbLastAct)) candidateDates.push(dbLastAct);
        if (dbSettings?.lastXpActivityDate && /^\d{4}-\d{2}-\d{2}$/.test(dbSettings.lastXpActivityDate)) {
          candidateDates.push(dbSettings.lastXpActivityDate);
        }
        if (Array.isArray(dbSettings?.execution_logs)) {
          for (const entry of dbSettings.execution_logs) {
            if (entry && /^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || ''))) {
              if ((Number(entry.xp_earned) || 0) > 0 || entry.status === 'completed') {
                candidateDates.push(String(entry.date));
              }
            }
          }
        }
        if (supabase && user.id) {
          try {
            const { data: latestActRow } = await supabase
              .from('activity_logs')
              .select('created_at')
              .eq('user_id', user.id)
              .gt('xp_earned', 0)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (latestActRow?.created_at) {
              const latestActDate = getLocalDateString(new Date(latestActRow.created_at));
              if (/^\d{4}-\d{2}-\d{2}$/.test(latestActDate)) candidateDates.push(latestActDate);
            }
          } catch {}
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

              if (missedDays > currentShields) {
                const unshieldedDays = missedDays - currentShields;
                // Decay 25 XP per pillar per unshielded day, capped at 100 XP max per pillar
                const decayPerPillar = Math.min(100, unshieldedDays * 25);
                let decayTotal = 0;
                const decayedPillars = { ...dbPillarXp };
                (['Study', 'Health', 'Finance', 'Mind'] as Pillar[]).forEach(p => {
                  const curr = decayedPillars[p] || 0;
                  const nextVal = Math.max(0, curr - decayPerPillar);
                  decayTotal += (curr - nextVal);
                  decayedPillars[p] = nextVal;
                });

                if (decayTotal > 0) {
                  const newTotal = Math.max(0, dbTotalXp - decayTotal);
                  const updatedSettingsWithDecay = {
                    ...dbSettings,
                    streakShields: 0,
                    lastDecayDate: todayStr,
                    activeSlumpNotice: {
                      missedDays,
                      unshieldedDays,
                      decayPerPillar,
                      totalDecayed: decayTotal,
                      date: todayStr,
                    }
                  };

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
                    localStorage.setItem('quantum_progression_default', progSnap);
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
      const badgeOpts = {
        totalXp: currentTotalXp,
        newTotalXp,
        oldLevel: oldTotalLevel,
        newLevel: newTotalLevel,
        streak: currentStreak,
        actionType,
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
        localStorage.setItem('quantum_progression_default', progPayload);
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
    const prevQualifiedToday = currentSettings.lastStreakQualifiedDate === today || lastActivityRef.current === today;

    if (qualified) {
      if (prevQualifiedToday) return; // Already marked today!

      const prevStreak = streakCountRef.current;
      const prevLastAct = lastActivityRef.current;
      let nextStreak = prevStreak;
      let shieldUsed = false;
      let nextShields = currentSettings.streakShields !== undefined
        ? Number(currentSettings.streakShields)
        : Math.min(3, Math.floor(prevStreak / 7));

      if (prevLastAct) {
        const diffDays = differenceInCalendarDays(parseISO(today), parseISO(prevLastAct));
        if (diffDays === 1) {
          nextStreak = prevStreak + 1;
        } else if (diffDays > 1) {
          const missedDays = diffDays - 1;
          if (missedDays <= nextShields && nextShields > 0) {
            shieldUsed = true;
            nextStreak = prevStreak + 1;
            nextShields = Math.max(0, nextShields - missedDays);
            notifier.recordEvent('Streak Shield Activated', `Consumed ${missedDays} shield(s) to protect ${nextStreak}-day streak`, 'shield-used');
            import('react-hot-toast').then(({ default: toast }) => {
              toast.success(`🛡️ Streak Shield Activated! Consumed ${missedDays} shield(s) to protect your ${nextStreak}-day streak!`, {
                icon: '🛡️',
                duration: 5000,
              });
            }).catch(() => {});
          } else {
            nextStreak = 1;
            notifier.recordEvent('Streak Reset', `Streak reset to Day 1 after ${missedDays} missed day(s) without shields`, 'streak-reset');
          }
        } else {
          nextStreak = Math.max(1, prevStreak);
        }
      } else {
        nextStreak = 1;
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

      const updatedSettings = {
        ...currentSettings,
        streakShields: nextShields,
        lastStreakQualifiedDate: today,
        streakBeforeToday: prevStreak,
        lastActivityBeforeToday: prevLastAct,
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
        localStorage.setItem('quantum_profile_settings_default', JSON.stringify(updatedSettings));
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
      for (const k of [`quantum_profile_settings_${activeUid}`, 'quantum_profile_settings_default']) {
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

      const refLogs = Array.isArray(settingsRef.current?.execution_logs) ? settingsRef.current.execution_logs : [];
      const mergedLogs = dedupeExecutionLogs([...existingLocalLogs, ...refLogs, logEntry]);

      const mergedSettings = {
        ...(settingsRef.current || {}),
        execution_logs: mergedLogs,
      };

      setSettings(mergedSettings);
      settingsRef.current = mergedSettings;

      try {
        localStorage.setItem(`quantum_profile_settings_${activeUid}`, JSON.stringify(mergedSettings));
        localStorage.setItem('quantum_profile_settings_default', JSON.stringify(mergedSettings));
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
      localStorage.setItem('quantum_profile_settings_default', JSON.stringify(updatedSettings));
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
    setPillarXp(EMPTY_PILLAR_XP);
    setTotalXp(0);
    setStreakCount(0);
    setLastActivityDate(null);
    setBaselineLevel(0);
    setTimetableXpClaims({});
    setEarnedBadgeIds([]);

    const cleanSettings = {
      timetable: settingsRef.current.timetable || [],
      habits: settingsRef.current.habits || [],
      roadmap: settingsRef.current.roadmap || [],
      todos: settingsRef.current.todos || [],
      weightGoal: settingsRef.current.weightGoal,
      sapTarget: settingsRef.current.sapTarget,
      sundayRest: settingsRef.current.sundayRest,
      theme: settingsRef.current.theme || 'quantum',
      followWeekendTimetable: settingsRef.current.followWeekendTimetable !== undefined ? settingsRef.current.followWeekendTimetable : true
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
      
      localStorage.removeItem(`quantum_active_session_${uid}`);
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      localStorage.removeItem(`quantum_exec_${uid}_${todayStr}`);
      localStorage.setItem(`quantum_skips_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_comms_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_bio_missions_${displayName || 'Agent'}`, JSON.stringify([]));
      localStorage.setItem(`quantum_logic_problems_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_dynamic_quests_${uid}`, JSON.stringify([]));
      localStorage.setItem(`quantum_hard_streak_${uid}`, '0');
    }

    if (uid && supabase && uid !== 'default') {
      try {
        await supabase.from('user_earned_badges').delete().eq('user_id', uid);
        await supabase.from('daily_completions').delete().eq('user_id', uid);
        await supabase.from('executions').delete().eq('user_id', uid);
        await supabase.from('daily_bonus_log').delete().eq('user_id', uid);
        
        await supabase.from('profiles').update({
          total_xp: 0,
          pillar_xp: EMPTY_PILLAR_XP,
          streak_count: 0,
          last_activity_date: null,
          settings: cleanSettings
        }).eq('id', uid);
        toast.success("Progression matrix reset to 0 XP.");
      } catch (e) {
        console.error("Failed to reset database progression:", e);
        toast.error("Cloud reset failed, local reset applied.");
      }
    } else {
      toast.success("Progression matrix reset locally.");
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
        localStorage.setItem('quantum_progression_default', progPayload);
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
        localStorage.setItem('quantum_progression_default', progPayload);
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
        const [logsRes, bonusRes, execsRes, logicRes, profRes] = await Promise.all([
          supabase.from('activity_logs').select('id, action_type, pillar, xp_earned, created_at').eq('user_id', userId).order('created_at', { ascending: true }).limit(1000),
          supabase.from('daily_bonus_log').select('date, tier, bonus_multiplier, created_at').eq('user_id', userId),
          supabase.from('executions').select('id, task_id, date_string, executed_at').eq('user_id', userId),
          supabase.from('logic_xp').select('id, problem_name, xp_gained, created_at').eq('user_id', userId),
          supabase.from('profiles').select('total_xp, pillar_xp, settings').eq('id', userId).single(),
        ]);

        const dbLogs: any[] = Array.isArray(logsRes.data) ? logsRes.data : [];
        const dbBonuses: any[] = Array.isArray(bonusRes.data) ? bonusRes.data : [];
        const dbExecs: any[] = Array.isArray(execsRes.data) ? execsRes.data : [];
        const dbLogic: any[] = Array.isArray(logicRes.data) ? logicRes.data : [];
        const timetableList: any[] = Array.isArray(profRes.data?.settings?.timetable)
          ? profRes.data.settings.timetable
          : Array.isArray(settingsRef.current?.timetable) ? settingsRef.current.timetable : [];
        const execLogsFromSettings: any[] = Array.isArray(profRes.data?.settings?.execution_logs)
          ? dedupeExecutionLogs(profRes.data.settings.execution_logs)
          : dedupeExecutionLogs(settingsRef.current?.execution_logs || []);

        const missingLogInserts: any[] = [];
        const hasLogMatch = (dateStr: string, keyword: string, exactXp?: number) => {
          const lowerKey = keyword.toLowerCase().trim();
          return dbLogs.some(l => {
            const logDate = l.created_at ? getLocalDateString(new Date(l.created_at)) : '';
            if (logDate !== dateStr) return false;
            const actionLower = String(l.action_type || '').toLowerCase();
            if (lowerKey && actionLower.includes(lowerKey)) return true;
            if (exactXp !== undefined && Number(l.xp_earned) === exactXp && !lowerKey) return true;
            return false;
          });
        };

        // 1. Backfill missing activity_logs entries for claimed Daily Bonuses (matching actual schema columns: date, tier, bonus_multiplier)
        for (const bonus of dbBonuses) {
          const bDate = String(bonus.date || '');
          const tier = String(bonus.tier || 'silver');
          if (bDate && !hasLogMatch(bDate, `timetable_${tier}`) && !hasLogMatch(bDate, 'Daily Bonus')) {
            const tierXp = Math.round((tier === 'platinum' ? 60 : tier === 'gold' ? 40 : 25) * (Number(bonus.bonus_multiplier) || 1));
            missingLogInserts.push({
              user_id: userId,
              action_type: `[Audit Backfill] Daily Bonus Qualified (${tier} on ${bDate})`,
              pillar: 'Mind',
              xp_earned: tierXp,
              created_at: bonus.created_at || `${bDate}T12:00:00.000Z`,
            });
          }
        }

        // 2. Backfill missing activity_logs entries for completed execution_logs with xp_earned > 0
        for (const ex of execLogsFromSettings) {
          const xp = Number(ex.xp_earned) || 0;
          const title = String(ex.task_title || ex.title || '').trim();
          const exDate = String(ex.date || (ex.ended_at ? getLocalDateString(new Date(ex.ended_at)) : ''));
          if (xp > 0 && ex.status === 'completed' && exDate && title) {
            const token = title.slice(0, Math.min(18, title.length));
            if (!hasLogMatch(exDate, token) && !hasLogMatch(exDate, 'Timetable Block')) {
              const validPillar: Pillar = (['Study', 'Health', 'Finance', 'Mind'] as const).includes(ex.pillar)
                ? ex.pillar
                : 'Mind';
              missingLogInserts.push({
                user_id: userId,
                action_type: `[Audit Backfill] Completed: ${title}`,
                pillar: validPillar,
                xp_earned: xp,
                created_at: ex.ended_at || `${exDate}T12:00:00.000Z`,
              });
            }
          }
        }

        // 3. Backfill missing activity_logs entries for logic_xp solves with xp_gained > 0
        for (const lRow of dbLogic) {
          const xp = Number(lRow.xp_gained) || 0;
          const pName = String(lRow.problem_name || '').trim();
          const lDate = lRow.created_at ? getLocalDateString(new Date(lRow.created_at)) : '';
          if (xp > 0 && pName && lDate && !hasLogMatch(lDate, pName.slice(0, 18))) {
            missingLogInserts.push({
              user_id: userId,
              action_type: `[Audit Backfill] Logic: ${pName}`,
              pillar: 'Study',
              xp_earned: xp,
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
            const validPillar: Pillar = (['Study', 'Health', 'Finance', 'Mind'] as const).includes(matchedTask?.pillar)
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

        if (missingLogInserts.length > 0) {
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

        // 4. Reconcile profiles.total_xp & pillar_xp against net sum(activity_logs.xp_earned)
        const allLogs = [...dbLogs, ...missingLogInserts];
        const ledgerByPillar: Record<Pillar, number> = { Study: 0, Health: 0, Finance: 0, Mind: 0 };
        for (const row of allLogs) {
          const p = (['Study', 'Health', 'Finance', 'Mind'] as const).includes(row.pillar)
            ? (row.pillar as Pillar)
            : 'Mind';
          ledgerByPillar[p] = (ledgerByPillar[p] || 0) + (Number(row.xp_earned) || 0);
        }

        const currentPillars: Record<Pillar, number> = {
          Study: Number(profRes.data?.pillar_xp?.Study ?? pillarXpRef.current.Study) || 0,
          Health: Number(profRes.data?.pillar_xp?.Health ?? pillarXpRef.current.Health) || 0,
          Finance: Number(profRes.data?.pillar_xp?.Finance ?? pillarXpRef.current.Finance) || 0,
          Mind: Number(profRes.data?.pillar_xp?.Mind ?? pillarXpRef.current.Mind) || 0,
        };
        const currentTotal = Number(profRes.data?.total_xp ?? totalXpRef.current) || 0;

        const reconciledPillars: Record<Pillar, number> = { ...currentPillars };
        (['Study', 'Health', 'Finance', 'Mind'] as Pillar[]).forEach(p => {
          reconciledPillars[p] = Math.max(0, currentPillars[p], ledgerByPillar[p]);
        });

        let pillarSum = reconciledPillars.Study + reconciledPillars.Health + reconciledPillars.Finance + reconciledPillars.Mind;
        const netLedgerTotal = Math.max(0, allLogs.reduce((acc, r) => acc + (Number(r.xp_earned) || 0), 0));
        const reconciledTotal = Math.max(currentTotal, netLedgerTotal, pillarSum);
        if (reconciledTotal > pillarSum) {
          reconciledPillars.Mind = (reconciledPillars.Mind || 0) + (reconciledTotal - pillarSum);
          pillarSum = reconciledTotal;
        }
        const recoveredXp = Math.max(0, reconciledTotal - currentTotal);
        const oldLevel = calculateLevel(currentTotal, baselineLevelRef.current);
        const newLevel = calculateLevel(reconciledTotal, baselineLevelRef.current);

        if (
          recoveredXp > 0 ||
          reconciledPillars.Study !== currentPillars.Study ||
          reconciledPillars.Health !== currentPillars.Health ||
          reconciledPillars.Finance !== currentPillars.Finance ||
          reconciledPillars.Mind !== currentPillars.Mind
        ) {
          setPillarXp(reconciledPillars);
          setTotalXp(reconciledTotal);
          pillarXpRef.current = reconciledPillars;
          totalXpRef.current = reconciledTotal;

          try {
            const progSnap = JSON.stringify({
              totalXp: reconciledTotal,
              pillarXp: reconciledPillars,
              streakCount: streakCountRef.current,
              lastActivityDate: lastActivityRef.current,
            });
            localStorage.setItem(`quantum_progression_${activeUid}`, progSnap);
            localStorage.setItem('quantum_progression_default', progSnap);
          } catch {}

          const cleanSettings = { ...(profRes.data?.settings || settingsRef.current || {}) };
          delete cleanSettings.activeSlumpNotice;

          await supabase.from('profiles').update({
            total_xp: reconciledTotal,
            pillar_xp: reconciledPillars,
            settings: cleanSettings,
          }).eq('id', userId);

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
            notifier.recordEvent(
              'XP Restored from Ledger',
              `+${recoveredXp} XP reconciled (Balance: ${reconciledTotal.toLocaleString()} XP · Lvl ${newLevel} ${getRankForLevel(newLevel)})`,
              'reconcile'
            );
          }

          if (newLevel > oldLevel) {
            const newRank = getRankForLevel(newLevel);
            confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 } });
            setLevelUpData({ pillar: 'Global', newLevel, newRank });
            setShowLevelUp(true);
            notifier.recordEvent('Level Reconciled Up!', `Lvl ${oldLevel} → Lvl ${newLevel} (${newRank})`, 'level-up');
          }

          const currentEarned = earnedBadgeIdsRef.current || [];
          const reconcileBadges = BADGES.filter(
            b => !currentEarned.includes(b.id) && checkBadgeTriggers(b.id, {
              totalXp: currentTotal,
              newTotalXp: reconciledTotal,
              oldLevel,
              newLevel,
              streak: streakCountRef.current,
              actionType: 'reconcile_audit',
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
            const names = reconcileBadges.map(b => b.name).slice(0, 3).join(', ');
            toast.success(`🏆 ${reconcileBadges.length} Badge(s) Unlocked: ${names}`, { duration: 5000 });
            notifier.recordEvent('Badges Unlocked', names, 'badge-unlock');
          }
        }

        const msg =
          missingLogInserts.length > 0 || recoveredXp > 0
            ? `Reconciled +${recoveredXp} XP and backfilled ${missingLogInserts.length} missing log(s).`
            : `All ${allLogs.length} activity logs match your XP balance (${reconciledTotal.toLocaleString()} XP).`;

        if (!silent && (missingLogInserts.length > 0 || recoveredXp > 0)) {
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

  const hasAutoReconciledRef = useRef(false);
  useEffect(() => {
    if (!loading && supabase && userIdRef.current && !hasAutoReconciledRef.current) {
      hasAutoReconciledRef.current = true;
      void reconcileProgressionHistory(false);
    }
  }, [loading, reconcileProgressionHistory]);

  const closeLevelUp = useCallback(() => {
    setShowLevelUp(false);
    setLevelUpData(null);
  }, []);

  const levelObj: Record<Pillar, number> = {
    Study: calculateLevel(pillarXp.Study, baselineLevel),
    Health: calculateLevel(pillarXp.Health, baselineLevel),
    Finance: calculateLevel(pillarXp.Finance, baselineLevel),
    Mind: calculateLevel(pillarXp.Mind, baselineLevel),
  };

  const globalLevel = calculateLevel(totalXp, baselineLevel);

  return (
    <ProgressionContext.Provider
      value={{
        state: {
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
            localStorage.setItem('quantum_onboarding_default', updates.onboarding_completed.toString());
          }
          if (updates.display_name) setDisplayName(updates.display_name);
          if (updates.settings) {
            const curRef = settingsRef.current || {};
            // Safeguard & deduplicate execution_logs so stale callers never duplicate or drop logs
            const curLogs = Array.isArray(curRef.execution_logs) ? curRef.execution_logs : [];
            const updLogs = Array.isArray(updates.settings.execution_logs) ? updates.settings.execution_logs : [];
            const safeLogs = dedupeExecutionLogs([...curLogs, ...updLogs]);

            const mergedSettings = {
              ...curRef,
              ...updates.settings,
              execution_logs: safeLogs.length > 0 ? safeLogs : (updates.settings.execution_logs || curLogs),
            };
            setSettings(mergedSettings);
            settingsRef.current = mergedSettings;
            try {
              localStorage.setItem(`quantum_profile_settings_${activeUid}`, JSON.stringify(mergedSettings));
              localStorage.setItem('quantum_profile_settings_default', JSON.stringify(mergedSettings));
              if (mergedSettings.todos) {
                localStorage.setItem(`quantum_todos_${activeUid}`, JSON.stringify(mergedSettings.todos));
              }
              if (mergedSettings.timetable) {
                localStorage.setItem(`quantum_timetable_${activeUid}`, JSON.stringify(mergedSettings.timetable));
              }
            } catch {}
            if (typeof window !== 'undefined') {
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
