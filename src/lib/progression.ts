export const MIN_LEVEL = 1;
export const MAX_LEVEL = 500;

export type HunterGrade = 'E' | 'D' | 'C' | 'B' | 'A' | 'S';

export interface AscensionRankDef {
  name: string;
  level: number;
  iconKey: 'target' | 'shield' | 'star' | 'heart' | 'trending' | 'trophy' | 'zap' | 'crown' | 'sparkles';
  color: string;
  bg: string;
  border: string;
  hunterGrade: HunterGrade;
  hunterTitle: string;
}

// Single Source of Truth for Rank Titles across Header, Progression Hook, LevelUpModal, Engagement & Ascension (Levels 1..500)
export const ASCENSION_RANKS: AscensionRankDef[] = [
  { name: 'Novice',            level:   1, iconKey: 'shield',   color: 'text-gray-400',    bg: 'bg-gray-400/10',    border: 'border-gray-400/20',   hunterGrade: 'E', hunterTitle: 'E-Rank Unawakened' },
  { name: 'Apprentice',        level:   5, iconKey: 'star',     color: 'text-sky-400',     bg: 'bg-sky-400/10',     border: 'border-sky-400/20',    hunterGrade: 'E', hunterTitle: 'E-Rank Initiate' },
  { name: 'Specialist',        level:  10, iconKey: 'target',   color: 'text-blue-400',    bg: 'bg-blue-400/10',    border: 'border-blue-400/20',   hunterGrade: 'D', hunterTitle: 'D-Rank Awakened' },
  { name: 'Analyst',           level:  20, iconKey: 'trending', color: 'text-violet-400',  bg: 'bg-violet-400/10',  border: 'border-violet-400/20', hunterGrade: 'C', hunterTitle: 'C-Rank Striker' },
  { name: 'Commander',         level:  30, iconKey: 'trophy',   color: 'text-purple-400',  bg: 'bg-purple-400/10',  border: 'border-purple-400/20', hunterGrade: 'B', hunterTitle: 'B-Rank Vanguard' },
  { name: 'Elite Vanguard',    level:  45, iconKey: 'zap',      color: 'text-emerald-400', bg: 'bg-emerald-400/10', border: 'border-emerald-400/20',hunterGrade: 'B', hunterTitle: 'B-Rank Gate Breaker' },
  { name: 'Grandmaster',       level:  60, iconKey: 'crown',    color: 'text-amber-400',   bg: 'bg-amber-400/10',   border: 'border-amber-400/20',  hunterGrade: 'A', hunterTitle: 'A-Rank High Hunter' },
  { name: 'Legend',            level:  80, iconKey: 'sparkles', color: 'text-orange-400',  bg: 'bg-orange-400/10',  border: 'border-orange-400/20', hunterGrade: 'A', hunterTitle: 'A-Rank Guild Master' },
  { name: 'Mythic',            level: 100, iconKey: 'star',     color: 'text-pink-400',    bg: 'bg-pink-400/10',    border: 'border-pink-400/20',   hunterGrade: 'S', hunterTitle: 'S-Rank Awakened' },
  { name: 'Ascendant',         level: 150, iconKey: 'crown',    color: 'text-cyan-400',    bg: 'bg-cyan-400/10',    border: 'border-cyan-400/20',   hunterGrade: 'S', hunterTitle: 'S-Rank National Authority' },
  { name: 'Quantum Sovereign', level: 500, iconKey: 'crown',    color: 'text-primary',     bg: 'bg-primary/10',     border: 'border-primary/30',    hunterGrade: 'S', hunterTitle: 'S-Rank Shadow Monarch' },
];

export function getHunterRankInfo(level: number): AscensionRankDef {
  const safeLvl = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.floor(Number(level) || MIN_LEVEL)));
  let result = ASCENSION_RANKS[0];
  for (const r of ASCENSION_RANKS) {
    if (safeLvl >= r.level) result = r;
  }
  return result;
}

export function xpForLevel(lvl: number): number {
  if (lvl <= 1) return 0;
  return Math.ceil(100 * Math.pow(lvl - 1, 1.5));
}

/**
 * Canonical level calculation (Levels 1..500) preserving exact XP gaps across all tiers
 * with IEEE-754 boundary verification so exact threshold XP never stalls.
 */
export function rawLevelFromXp(xp: number): number {
  const safeXp = Math.max(0, Number(xp) || 0);
  if (safeXp < 100) return MIN_LEVEL;
  if (safeXp >= xpForLevel(MAX_LEVEL)) return MAX_LEVEL;
  let lvl = Math.floor(Math.pow(safeXp / 100, 1 / 1.5)) + 1;
  lvl = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, lvl));
  while (lvl < MAX_LEVEL && xpForLevel(lvl + 1) <= safeXp) lvl += 1;
  while (lvl > MIN_LEVEL && safeXp < xpForLevel(lvl)) lvl -= 1;
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, lvl));
}

export function calculateLevel(xp: number, _baselineOffset: number = 0): number {
  void _baselineOffset;
  return rawLevelFromXp(xp);
}

export function getRawLevelFromDisplay(displayLvl: number, _baselineOffset: number = 0): number {
  void _baselineOffset;
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(Number(displayLvl) || MIN_LEVEL)));
}

export function getRankForLevel(totalLevel: number): string {
  const safeLvl = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.floor(Number(totalLevel) || MIN_LEVEL)));
  let result = ASCENSION_RANKS[0].name;
  for (const r of ASCENSION_RANKS) {
    if (safeLvl >= r.level) {
      result = r.name;
    }
  }
  return result;
}

export function getLevelProgress(xp: number, _baselineOffset: number = 0): {
  level: number;
  rawLevel: number;
  rank: string;
  currentLevelXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpNeeded: number;
  progressPct: number;
} {
  void _baselineOffset;
  const safeXp = Math.max(0, Number(xp) || 0);
  const level = rawLevelFromXp(safeXp);
  const rank = getRankForLevel(level);
  const currentLevelXp = xpForLevel(level);

  if (level >= MAX_LEVEL) {
    return {
      level: MAX_LEVEL,
      rawLevel: MAX_LEVEL,
      rank,
      currentLevelXp,
      nextLevelXp: currentLevelXp,
      xpIntoLevel: Math.max(0, safeXp - currentLevelXp),
      xpNeeded: 0,
      progressPct: 100,
    };
  }

  const nextLevelXp = xpForLevel(level + 1);
  const xpIntoLevel = Math.max(0, safeXp - currentLevelXp);
  const xpNeeded = Math.max(1, nextLevelXp - currentLevelXp);
  const progressPct = Math.min(100, Math.max(0, (xpIntoLevel / xpNeeded) * 100));

  return {
    level,
    rawLevel: level,
    rank,
    currentLevelXp,
    nextLevelXp,
    xpIntoLevel,
    xpNeeded,
    progressPct,
  };
}

export interface Badge {
  id: string;
  name: string;
  desc: string;
  icon: string;
  category?: 'xp' | 'level' | 'streak' | 'protocol' | 'action' | 'arise' | 'comms';
  requiredLevel?: number;
  requiredXp?: number;
  requiredStreak?: number;
}

// Realistic real-world progression, habit formation, study, health, finance & focus badges
export const BADGES: Badge[] = [
  // ── XP Milestones (0 -> 1,000,000+ XP across Levels 1..500)
  { id: 'first_xp',       name: 'First Action',            desc: 'Complete your very first tracked task',              icon: '⚡', category: 'xp', requiredXp: 1 },
  { id: 'xp_100',         name: 'First Century',           desc: 'Earn 100 total XP',                                  icon: '💯', category: 'xp', requiredXp: 100 },
  { id: 'xp_250',         name: 'Quarter Kilo',            desc: 'Earn 250 total XP through consistent effort',        icon: '✨', category: 'xp', requiredXp: 250 },
  { id: 'xp_500',         name: 'Steady Builder',          desc: 'Earn 500 total XP',                                  icon: '🌟', category: 'xp', requiredXp: 500 },
  { id: 'xp_1000',        name: '1K Club',                 desc: 'Accumulate 1,000 total XP',                          icon: '🔋', category: 'xp', requiredXp: 1000 },
  { id: 'xp_2500',        name: 'Dedicated Practitioner',  desc: 'Accumulate 2,500 total XP',                          icon: '⚙️', category: 'xp', requiredXp: 2500 },
  { id: 'xp_5000',        name: 'Consistent Executor',     desc: 'Accumulate 5,000 total XP',                          icon: '🚀', category: 'xp', requiredXp: 5000 },
  { id: 'xp_10000',       name: 'Ten-Thousand Hours Prep', desc: 'Accumulate 10,000 total XP',                         icon: '🏆', category: 'xp', requiredXp: 10000 },
  { id: 'xp_15000',       name: 'Sustained Output',        desc: 'Accumulate 15,000 total XP',                         icon: '📈', category: 'xp', requiredXp: 15000 },
  { id: 'xp_25000',       name: 'High Performer',          desc: 'Accumulate 25,000 total XP',                         icon: '💎', category: 'xp', requiredXp: 25000 },
  { id: 'xp_50000',       name: 'Elite Discipline',        desc: 'Accumulate 50,000 total XP',                         icon: '👑', category: 'xp', requiredXp: 50000 },
  { id: 'xp_100000',      name: 'Six-Figure Effort',       desc: 'Accumulate 100,000 total XP',                        icon: '🌌', category: 'xp', requiredXp: 100000 },
  { id: 'xp_250000',      name: 'Quarter Million',         desc: 'Accumulate 250,000 total XP',                        icon: '🏔️', category: 'xp', requiredXp: 250000 },
  { id: 'xp_500000',      name: 'Half-Million Benchmark',  desc: 'Accumulate 500,000 total XP',                        icon: '☀️', category: 'xp', requiredXp: 500000 },
  { id: 'xp_1000000',     name: 'Million XP Summit',       desc: 'Accumulate 1,000,000 total XP across pillars',       icon: '🌐', category: 'xp', requiredXp: 1000000 },

  // ── Level Milestones (Levels 1 -> 500)
  { id: 'lvl_2',          name: 'First Level Up',          desc: 'Advance from Level 1 to Level 2',                    icon: '🪜', category: 'level', requiredLevel: 2 },
  { id: 'lvl_3',          name: 'Getting Started',         desc: 'Reach Level 3',                                      icon: '🌱', category: 'level', requiredLevel: 3 },
  { id: 'lvl_5',          name: 'Apprentice',              desc: 'Reach Level 5 and Apprentice Rank',                  icon: '🎯', category: 'level', requiredLevel: 5 },
  { id: 'lvl_10',         name: 'Specialist',              desc: 'Reach Level 10 and Specialist Rank',                 icon: '🔵', category: 'level', requiredLevel: 10 },
  { id: 'lvl_15',         name: 'Rising Analyst',          desc: 'Reach Level 15',                                     icon: '📊', category: 'level', requiredLevel: 15 },
  { id: 'lvl_20',         name: 'Analyst',                 desc: 'Reach Level 20 and Analyst Rank',                    icon: '🟣', category: 'level', requiredLevel: 20 },
  { id: 'lvl_30',         name: 'Commander',               desc: 'Reach Level 30 and Commander Rank',                  icon: '⚔️', category: 'level', requiredLevel: 30 },
  { id: 'lvl_45',         name: 'Elite Vanguard',          desc: 'Reach Level 45 and Elite Vanguard Rank',             icon: '🦅', category: 'level', requiredLevel: 45 },
  { id: 'lvl_60',         name: 'Grandmaster',             desc: 'Reach Level 60 and Grandmaster Rank',                icon: '🧠', category: 'level', requiredLevel: 60 },
  { id: 'lvl_80',         name: 'Legend',                  desc: 'Reach Level 80 and Legend Rank',                     icon: '🌠', category: 'level', requiredLevel: 80 },
  { id: 'lvl_100',        name: 'Mythic',                  desc: 'Reach Level 100 and Mythic Rank',                    icon: '💫', category: 'level', requiredLevel: 100 },
  { id: 'lvl_150',        name: 'Ascendant',               desc: 'Reach Level 150 and Ascendant Rank',                 icon: '🧭', category: 'level', requiredLevel: 150 },
  { id: 'lvl_250',        name: 'Midway Summit',           desc: 'Reach halfway milestone at Level 250',               icon: '⛰️', category: 'level', requiredLevel: 250 },
  { id: 'lvl_350',        name: 'Peak Mastery',            desc: 'Reach Level 350 through sustained mastery',          icon: '🔥', category: 'level', requiredLevel: 350 },
  { id: 'lvl_500',        name: 'Quantum Sovereign',       desc: 'Reach the pinnacle at Level 500',                    icon: '🏅', category: 'level', requiredLevel: 500 },

  // ── Streak Milestones (Realistic Behavioral Habit Formation)
  { id: 'streak_2',       name: 'Back to Back',            desc: 'Stay qualified 2 days in a row',                     icon: '✌️', category: 'streak', requiredStreak: 2 },
  { id: 'streak_3',       name: 'Three-Day Spark',         desc: 'Maintain 3 consecutive qualified days',              icon: '🔥', category: 'streak', requiredStreak: 3 },
  { id: 'streak_7',       name: 'One-Week Habit',          desc: 'Complete a full 7-day qualified week',               icon: '📅', category: 'streak', requiredStreak: 7 },
  { id: 'streak_14',      name: 'Two-Week Rhythm',         desc: 'Maintain consistency for 14 straight days',          icon: '🔗', category: 'streak', requiredStreak: 14 },
  { id: 'streak_21',      name: '21-Day Habit Loop',       desc: 'Build a real 21-day daily habit cycle',              icon: '🔄', category: 'streak', requiredStreak: 21 },
  { id: 'streak_30',      name: 'One-Month Standard',      desc: 'Hold a 30-day unbroken daily routine',               icon: '📆', category: 'streak', requiredStreak: 30 },
  { id: 'streak_45',      name: 'Six-Week Resolve',        desc: 'Maintain 45 consecutive qualified days',             icon: '🛡️', category: 'streak', requiredStreak: 45 },
  { id: 'streak_60',      name: 'Two-Month Anchor',        desc: 'Complete 60 days of daily self-discipline',          icon: '⚓', category: 'streak', requiredStreak: 60 },
  { id: 'streak_90',      name: '90-Day Transformation',   desc: 'Complete a full 90-day quarterly cycle',             icon: '🏛️', category: 'streak', requiredStreak: 90 },
  { id: 'streak_180',     name: 'Half-Year Commitment',    desc: 'Stay disciplined across 180 consecutive days',       icon: '⏳', category: 'streak', requiredStreak: 180 },
  { id: 'streak_365',     name: 'Full-Year Discipline',    desc: 'Complete a full 365-day year of consistency',        icon: '🏆', category: 'streak', requiredStreak: 365 },

  // ── Routine & Daily Protocol Consistency
  { id: 'timetable_pro',  name: 'Structured Day',          desc: 'Complete and claim your first daily timetable bonus', icon: '📋', category: 'protocol' },
  { id: 'perfectionist',  name: 'Clean Sweep',             desc: 'Complete 100% of a day\'s scheduled tasks',          icon: '✅', category: 'protocol' },
  { id: 'disciplined',    name: 'High Execution',          desc: 'Achieve 80%+ daily completion tier',                 icon: '🎖️', category: 'protocol' },
  { id: 'weekend_warrior',name: 'Weekend Focus',           desc: 'Claim a structured routine bonus on a weekend',      icon: '🏖️', category: 'protocol' },
  { id: 'consistency_10', name: '10-Day Routine',          desc: 'Claim timetable progress at a 10+ day streak',       icon: '🗓️', category: 'protocol' },
  { id: 'bare_min_floor', name: 'Zero-Day Defender',       desc: 'Complete a Bare Minimum Floor to protect momentum',  icon: '🛟', category: 'protocol' },

  // ── Real-Life Daily Habits & Focus Actions
  { id: 'first_solve',    name: 'First Problem Solved',    desc: 'Solve your first coding or practice question',       icon: '💡', category: 'action' },
  { id: 'speed_demon',    name: 'Quick Thinker',           desc: 'Earn a speed bonus on a practice problem',           icon: '⚡', category: 'action' },
  { id: 'logic_master',   name: 'Problem Solver',          desc: 'Solve a challenge in Logic Hub',                     icon: '🧩', category: 'action' },
  { id: 'pattern_eye',    name: 'Pattern Spotter',         desc: 'Complete a Pattern Dojo exercise',                   icon: '👁️', category: 'action' },
  { id: 'lab_rat',        name: 'Health Tracker',          desc: 'Log a real biometric metric or protocol in The Lab', icon: '🩺', category: 'action' },
  { id: 'hydration_pro',  name: 'Hydration Habit',         desc: 'Log water intake in The Lab or Bio-Telemetry',       icon: '💧', category: 'action' },
  { id: 'sleep_tracker',  name: 'Recovery Aware',          desc: 'Record morning sleep & recovery check-in',           icon: '😴', category: 'action' },
  { id: 'workout_logged', name: 'Physical Conditioning',   desc: 'Log a workout or physical training session',         icon: '🏋️', category: 'action' },
  { id: 'wealth_builder', name: 'Financial Builder',       desc: 'Record a real investment or asset in The Vault',     icon: '💰', category: 'action' },
  { id: 'habit_keeper',   name: 'Habit Practitioner',      desc: 'Check off a daily core habit protocol',              icon: '✔️', category: 'action' },
  { id: 'engine_master',  name: 'Time Block Executor',     desc: 'Complete a scheduled focus block in The Engine',     icon: '⚙️', category: 'action' },
  { id: 'deep_focus',     name: 'Deep Work Session',       desc: 'Complete a long 60+ minute focus block',             icon: '🧘', category: 'action' },
  { id: 'practice_10',    name: 'Study Dedicated',         desc: 'Solve problems while exceeding 500 total XP',        icon: '📚', category: 'action' },
  { id: 'early_bird',     name: 'Morning Starter',         desc: 'Complete an early session between 4 AM and 6 AM',    icon: '🌅', category: 'action' },
  { id: 'night_owl',      name: 'Late Night Focus',        desc: 'Complete focused work between 10 PM and 4 AM',       icon: '🌙', category: 'action' },

  // ── Arise Hunter Body & Diet Achievements
  { id: 'the_awakening',       name: 'The Awakening',       desc: 'Complete your first Arise Daily Body Quest',              icon: '⚡', category: 'arise' },
  { id: 'arise_total_workout', name: 'Iron Vessel',         desc: 'Finish a full multi-exercise Arise training session',     icon: '🛡️', category: 'arise' },
  { id: 'arise_double_dungeon',name: 'Double Dungeon Cleared', desc: 'Maintain a 7-day qualified streak alongside Body Quest', icon: '⚔️', category: 'arise' },
  { id: 'arise_total_volume',  name: 'Volume Monarch',      desc: 'Reach Level 15+ while logging Arise physical training',   icon: '🔱', category: 'arise' },
  { id: 'arise_nutrition_sync',name: 'Macro Discipline',    desc: 'Log meal plan or protein target adherence in Body Lab',   icon: '🥩', category: 'arise' },

  // ── Communication & Presentation Achievements
  { id: 'comms_daily_voice',   name: 'Clear Voice',         desc: 'Complete your first guided speaking drill in Comms Dojo', icon: '🎙️', category: 'comms' },
  { id: 'comms_silver_tongue', name: 'Silver Tongue',       desc: 'Practice PREP or STAR speaking frameworks cleanly',       icon: '🗣️', category: 'comms' },
  { id: 'comms_keynote',       name: 'Keynote Sovereign',   desc: 'Rehearse a structured multi-point Presentation Outline',  icon: '🎯', category: 'comms' },
];

export function checkBadgeTriggers(
  badgeId: string,
  opts: {
    totalXp: number;
    newTotalXp: number;
    oldLevel: number;
    newLevel: number;
    streak: number;
    actionType: string;
    totalAriseWorkouts?: number;
    totalVolumeKg?: number;
    totalCommsDrills?: number;
  }
): boolean {
  const { newTotalXp, newLevel, streak, actionType, totalAriseWorkouts = 0, totalVolumeKg = 0, totalCommsDrills = 0 } = opts;
  const hour = new Date().getHours();
  const actLower = actionType.toLowerCase();

  switch (badgeId) {
    // XP
    case 'first_xp':       return newTotalXp > 0;
    case 'xp_100':         return newTotalXp >= 100;
    case 'xp_250':         return newTotalXp >= 250;
    case 'xp_500':         return newTotalXp >= 500;
    case 'xp_1000':        return newTotalXp >= 1000;
    case 'xp_2500':        return newTotalXp >= 2500;
    case 'xp_5000':        return newTotalXp >= 5000;
    case 'xp_10000':       return newTotalXp >= 10000;
    case 'xp_15000':       return newTotalXp >= 15000;
    case 'xp_25000':       return newTotalXp >= 25000;
    case 'xp_50000':       return newTotalXp >= 50000;
    case 'xp_100000':      return newTotalXp >= 100000;
    case 'xp_250000':      return newTotalXp >= 250000;
    case 'xp_500000':      return newTotalXp >= 500000;
    case 'xp_1000000':     return newTotalXp >= 1000000;
    // Levels (1..500)
    case 'lvl_2':          return newLevel >= 2;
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
    case 'lvl_150':        return newLevel >= 150;
    case 'lvl_250':        return newLevel >= 250;
    case 'lvl_350':        return newLevel >= 350;
    case 'lvl_500':        return newLevel >= 500;
    // Streaks
    case 'streak_2':       return streak >= 2;
    case 'streak_3':       return streak >= 3;
    case 'streak_7':       return streak >= 7;
    case 'streak_14':      return streak >= 14;
    case 'streak_21':      return streak >= 21;
    case 'streak_30':      return streak >= 30;
    case 'streak_45':      return streak >= 45;
    case 'streak_60':      return streak >= 60;
    case 'streak_90':      return streak >= 90;
    case 'streak_180':     return streak >= 180;
    case 'streak_365':     return streak >= 365;
    // Timetable & Daily Protocols
    case 'timetable_pro':  return actionType.startsWith('timetable_') || actionType.startsWith('Daily Bonus:');
    case 'perfectionist':  return actionType === 'timetable_perfect' || actLower.includes('quantum execution');
    case 'disciplined':    return actionType === 'timetable_disciplined' || actionType === 'timetable_perfect' || actionType.startsWith('Daily Bonus:');
    case 'weekend_warrior':return (actionType.startsWith('timetable_') || actionType.startsWith('Daily Bonus:')) && (new Date().getDay() === 0 || new Date().getDay() === 6);
    case 'consistency_10': return streak >= 10 && (actionType.startsWith('timetable_') || actionType.startsWith('Daily Bonus:'));
    case 'bare_min_floor': return actionType.startsWith('Bare Minimum Floor');
    // Real-life Actions
    case 'first_solve':    return actionType.includes('Solved') || actionType.includes('Practice') || actionType.startsWith('Logic:');
    case 'speed_demon':    return actionType.includes('Speed');
    case 'logic_master':   return actionType.startsWith('Logic:');
    case 'pattern_eye':    return actionType.startsWith('Completed Dojo');
    case 'lab_rat':        return actionType.startsWith('Lab:') || actionType.startsWith('Health Lab:') || actionType.startsWith('Bio-telemetry:') || actionType.startsWith('Bio Protocol:');
    case 'hydration_pro':  return actLower.includes('hydration') || actLower.includes('water');
    case 'sleep_tracker':  return actLower.includes('sleep') || actLower.includes('morning wake');
    case 'workout_logged': return actionType.startsWith('Conditioning:') || actLower.includes('workout') || actLower.includes('pushup') || actLower.includes('running') || actLower.includes('exercise');
    case 'wealth_builder': return actionType.startsWith('Vault:') || actionType.startsWith('Ledger Investment:') || actionType.startsWith('Logged Investment:');
    case 'habit_keeper':   return actionType.startsWith('Habit:') || actionType.startsWith('Habit check-in:');
    case 'engine_master':  return actionType.startsWith('Engine:') || actionType.startsWith('Mind:') || actionType.startsWith('Timetable Block:') || actionType.startsWith('AI Executed Block:');
    case 'deep_focus':     return actionType.includes('60min') || actionType.includes('60m') || actionType.includes('90m') || actionType.includes('120m') || actionType.includes('deep_focus');
    case 'practice_10':    return newTotalXp >= 500 && (actionType.includes('Practice') || actionType.includes('Solved') || actionType.startsWith('Logic:'));
    case 'night_owl':      return (hour >= 22 || hour < 4) && newTotalXp > 0 && actionType !== 'reconcile_load' && actionType !== 'reconcile_audit';
    case 'early_bird':     return hour < 6 && hour >= 4 && newTotalXp > 0 && actionType !== 'reconcile_load' && actionType !== 'reconcile_audit';
    // Arise Body & Comms
    case 'the_awakening':        return totalAriseWorkouts >= 1 || actLower.includes('arise quest') || actLower.includes('arise workout') || actLower.includes('conditioning:');
    case 'arise_total_workout':  return totalAriseWorkouts >= 3 || actLower.includes('arise quest') || actLower.includes('arise session');
    case 'arise_double_dungeon': return (streak >= 7 && (totalAriseWorkouts >= 1 || actLower.includes('arise') || actLower.includes('workout'))) || totalAriseWorkouts >= 7;
    case 'arise_total_volume':   return totalVolumeKg >= 5000 || (newLevel >= 15 && (actLower.includes('arise') || actLower.includes('workout')));
    case 'arise_nutrition_sync': return actLower.includes('nutrition') || actLower.includes('meal plan') || actLower.includes('protein target') || actLower.includes('hydration');
    case 'comms_daily_voice':    return totalCommsDrills >= 1 || actLower.includes('comms') || actLower.includes('speaking drill') || actLower.includes('pitch');
    case 'comms_silver_tongue':  return totalCommsDrills >= 5 || actLower.includes('prep') || actLower.includes('star') || actLower.includes('speaking drill');
    case 'comms_keynote':        return totalCommsDrills >= 10 || actLower.includes('presentation outline') || actLower.includes('keynote');
    default: return false;
  }
}


export function shiftDateString(dateStr: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) return dateStr;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + deltaDays * 86400000;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function calendarDayDiff(laterDateStr: string, earlierDateStr: string): number {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(laterDateStr || '').trim());
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(earlierDateStr || '').trim());
  if (!a || !b) return 0;
  const msA = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const msB = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.round((msA - msB) / 86400000);
}

export function computeConsecutiveActiveStreak(
  activeDates: string[],
  todayStr: string
): { streak: number; latestActiveDate: string | null } {
  const validSet = new Set(
    activeDates
      .map(d => String(d || '').trim().slice(0, 10))
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayStr)
  );
  if (validSet.size === 0) return { streak: 0, latestActiveDate: null };

  const yesterdayStr = shiftDateString(todayStr, -1);
  const startDate = validSet.has(todayStr)
    ? todayStr
    : validSet.has(yesterdayStr)
      ? yesterdayStr
      : null;

  if (!startDate) {
    const sorted = Array.from(validSet).sort();
    return { streak: 0, latestActiveDate: sorted[sorted.length - 1] || null };
  }

  let streak = 0;
  let cursor = startDate;
  while (validSet.has(cursor)) {
    streak += 1;
    cursor = shiftDateString(cursor, -1);
  }
  return { streak, latestActiveDate: startDate };
}

export function computeStrictQualifiedStreak(
  strictQualifiedDates: string[],
  todayStr: string,
  options?: { initialShields?: number }
): {
  streak: number;
  latestQualifiedDate: string | null;
  shieldsRemaining: number;
  shieldsConsumed: number;
  pendingSingleDayMiss: boolean;
} {
  const validDates = Array.from(
    new Set(strictQualifiedDates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayStr))
  ).sort();

  const baseShields = Math.max(0, Math.min(3, Number(options?.initialShields) || 0));

  if (validDates.length === 0) {
    return {
      streak: 0,
      latestQualifiedDate: null,
      shieldsRemaining: baseShields,
      shieldsConsumed: 0,
      pendingSingleDayMiss: false,
    };
  }

  // Walk chronologically to evaluate consecutive runs with strict 1-day-max shield policy:
  // - Earn 1 shield per 7-day streak milestone (max 3).
  // - A single missed day (diff === 2) can consume 1 shield to preserve the streak.
  // - Two or more continuous missed days (diff >= 3) ALWAYS break the streak (never shieldable).
  let runStreak = 0;
  let runShields = baseShields;
  let runShieldsConsumed = 0;
  let prevDate: string | null = null;

  for (const d of validDates) {
    if (!prevDate) {
      runStreak = 1;
    } else {
      const diff = calendarDayDiff(d, prevDate);
      if (diff === 1) {
        runStreak += 1;
        if (runStreak % 7 === 0 && runShields < 3) {
          runShields = Math.min(3, runShields + 1);
        }
      } else if (diff === 2 && runShields > 0) {
        // Exactly 1 day missed between qualified dates -> protect with 1 shield
        runShields -= 1;
        runShieldsConsumed += 1;
        runStreak += 1;
      } else {
        // 2+ continuous missed days OR 1 missed day with 0 shields -> streak resets
        runStreak = 1;
        runShields = 0;
        runShieldsConsumed = 0;
      }
    }
    prevDate = d;
  }

  const latestQualifiedDate = validDates[validDates.length - 1];
  const tailDiff = calendarDayDiff(todayStr, latestQualifiedDate);

  // Active if qualified today (tailDiff === 0) or yesterday (tailDiff === 1),
  // OR if only yesterday was missed (tailDiff === 2) and at least 1 shield is armed to cover it today.
  if (tailDiff <= 1) {
    return {
      streak: runStreak,
      latestQualifiedDate,
      shieldsRemaining: runShields,
      shieldsConsumed: runShieldsConsumed,
      pendingSingleDayMiss: false,
    };
  }

  if (tailDiff === 2 && runShields > 0) {
    return {
      streak: runStreak,
      latestQualifiedDate,
      shieldsRemaining: runShields,
      shieldsConsumed: runShieldsConsumed,
      pendingSingleDayMiss: true,
    };
  }

  return {
    streak: 0,
    latestQualifiedDate,
    shieldsRemaining: 0,
    shieldsConsumed: 0,
    pendingSingleDayMiss: false,
  };
}

export interface StreakQualificationResult {
  alreadyQualified: boolean;
  nextStreak: number;
  nextShields: number;
  shieldUsed: boolean;
  missedDays: number;
  streakReset: boolean;
  recoveredHistorical: boolean;
}

export function resolveStreakQualification(params: {
  today: string;
  currentStreak: number;
  lastQualifiedDate?: string | null;
  lastActivityDate?: string | null;
  lastActivityBeforeToday?: string | null;
  streakShields?: number;
  historicalActiveDates?: string[];
  strictOnlyRecovery?: boolean;
}): StreakQualificationResult {
  const {
    today,
    currentStreak,
    lastQualifiedDate,
    lastActivityDate,
    lastActivityBeforeToday,
    streakShields,
    historicalActiveDates = [],
  } = params;

  const safeCurrent = Math.max(0, Number(currentStreak) || 0);
  const initialShields = streakShields !== undefined
    ? Math.max(0, Math.min(3, Number(streakShields) || 0))
    : Math.min(3, Math.floor(safeCurrent / 7));

  if (lastQualifiedDate === today && safeCurrent > 0) {
    return {
      alreadyQualified: true,
      nextStreak: safeCurrent,
      nextShields: initialShields,
      shieldUsed: false,
      missedDays: 0,
      streakReset: false,
      recoveredHistorical: false,
    };
  }

  // Strictly anchor consecutive advancement to the last date a streak was actually qualified (>= 50% or bonus)
  // rather than generic XP activity_date so morning XP never blocks or advances improperly.
  const anchorDate =
    lastQualifiedDate && lastQualifiedDate < today
      ? lastQualifiedDate
      : lastActivityBeforeToday && lastActivityBeforeToday < today
        ? lastActivityBeforeToday
        : (!lastQualifiedDate && lastActivityDate && lastActivityDate < today ? lastActivityDate : null);

  let nextStreak = safeCurrent;
  let nextShields = initialShields;
  let shieldUsed = false;
  let missedDays = 0;
  let streakReset = false;

  if (anchorDate) {
    const diffDays = calendarDayDiff(today, anchorDate);
    if (diffDays === 1) {
      nextStreak = safeCurrent + 1;
    } else if (diffDays > 1) {
      missedDays = diffDays - 1;
      // Strict Shield Rule: 1 shield protects ONLY a single missed day (missedDays === 1).
      // Users CANNOT use shields across 2 or more continuous missed days (missedDays >= 2).
      if (missedDays === 1 && nextShields > 0) {
        shieldUsed = true;
        nextStreak = safeCurrent + 1;
        nextShields = Math.max(0, nextShields - 1);
      } else {
        nextStreak = 1;
        if (safeCurrent > 0) streakReset = true;
      }
    } else {
      nextStreak = Math.max(1, safeCurrent);
    }
  } else {
    nextStreak = Math.max(1, safeCurrent);
  }

  let recoveredHistorical = false;
  if (safeCurrent === 0 && historicalActiveDates.length > 0) {
    const { streak: historicalStreak, shieldsRemaining } = computeStrictQualifiedStreak(
      [...historicalActiveDates, today],
      today,
      { initialShields }
    );
    if (historicalStreak > nextStreak) {
      nextStreak = historicalStreak;
      nextShields = shieldsRemaining;
      streakReset = false;
      recoveredHistorical = true;
    }
  }

  return {
    alreadyQualified: false,
    nextStreak,
    nextShields,
    shieldUsed,
    missedDays,
    streakReset,
    recoveredHistorical,
  };
}
