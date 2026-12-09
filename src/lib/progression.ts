export interface AscensionRankDef {
  name: string;
  level: number;
  iconKey: 'target' | 'shield' | 'star' | 'heart' | 'trending' | 'trophy' | 'zap' | 'crown' | 'sparkles';
  color: string;
  bg: string;
  border: string;
}

// Single Source of Truth for Rank Titles across Header, Progression Hook, LevelUpModal, Engagement & Ascension
export const ASCENSION_RANKS: AscensionRankDef[] = [
  { name: 'Void Walker',       level: -500, iconKey: 'target',   color: 'text-red-700',     bg: 'bg-red-700/10',     border: 'border-red-700/20' },
  { name: 'Abyss Dweller',     level: -400, iconKey: 'shield',   color: 'text-red-600',     bg: 'bg-red-600/10',     border: 'border-red-600/20' },
  { name: 'Shadow Initiate',   level: -250, iconKey: 'star',     color: 'text-rose-500',    bg: 'bg-rose-500/10',    border: 'border-rose-500/20' },
  { name: 'Lost Soul',         level: -100, iconKey: 'target',   color: 'text-orange-500',  bg: 'bg-orange-500/10',  border: 'border-orange-500/20' },
  { name: 'Recovering Spirit', level:  -50, iconKey: 'heart',    color: 'text-amber-500',   bg: 'bg-amber-500/10',   border: 'border-amber-500/20' },
  { name: 'Novice',            level:    1, iconKey: 'shield',   color: 'text-gray-400',    bg: 'bg-gray-400/10',    border: 'border-gray-400/20' },
  { name: 'Apprentice',        level:    5, iconKey: 'star',     color: 'text-sky-400',     bg: 'bg-sky-400/10',     border: 'border-sky-400/20' },
  { name: 'Specialist',        level:   10, iconKey: 'target',   color: 'text-blue-400',    bg: 'bg-blue-400/10',    border: 'border-blue-400/20' },
  { name: 'Analyst',           level:   20, iconKey: 'trending', color: 'text-violet-400',  bg: 'bg-violet-400/10',  border: 'border-violet-400/20' },
  { name: 'Commander',         level:   30, iconKey: 'trophy',   color: 'text-purple-400',  bg: 'bg-purple-400/10',  border: 'border-purple-400/20' },
  { name: 'Elite Vanguard',    level:   45, iconKey: 'zap',      color: 'text-emerald-400', bg: 'bg-emerald-400/10', border: 'border-emerald-400/20' },
  { name: 'Grandmaster',       level:   60, iconKey: 'crown',    color: 'text-amber-400',   bg: 'bg-amber-400/10',   border: 'border-amber-400/20' },
  { name: 'Legend',            level:   80, iconKey: 'sparkles', color: 'text-orange-400',  bg: 'bg-orange-400/10',  border: 'border-orange-400/20' },
  { name: 'Mythic',            level:  100, iconKey: 'star',     color: 'text-pink-400',    bg: 'bg-pink-400/10',    border: 'border-pink-400/20' },
  { name: 'Ascendant',         level:  150, iconKey: 'crown',    color: 'text-cyan-400',    bg: 'bg-cyan-400/10',    border: 'border-cyan-400/20' },
  { name: 'Quantum Sovereign', level:  500, iconKey: 'crown',    color: 'text-primary',     bg: 'bg-primary/10',     border: 'border-primary/30' },
];

export function xpForLevel(lvl: number): number {
  if (lvl <= 1) return 0;
  return Math.ceil(100 * Math.pow(lvl - 1, 1.5));
}

/**
 * Uncapped raw level calculation with IEEE-754 boundary verification
 * so exact boundary XP (e.g., 2,700 for Lv.10, 3,163 for Lv.11) never stalls.
 */
export function rawLevelFromXp(xp: number): number {
  const safeXp = Math.max(0, Number(xp) || 0);
  if (safeXp < 100) return 1;
  let lvl = Math.floor(Math.pow(safeXp / 100, 1 / 1.5)) + 1;
  while (xpForLevel(lvl + 1) <= safeXp) lvl += 1;
  while (lvl > 1 && safeXp < xpForLevel(lvl)) lvl -= 1;
  return lvl;
}

export function calculateLevel(xp: number, baselineOffset: number = 0): number {
  const rLvl = rawLevelFromXp(xp);
  const offset = Number(baselineOffset) || 0;
  if (offset >= 0) {
    return rLvl + offset;
  }

  // Smooth 1:1 progression for small negative baselines (-1..-99),
  // and proportional 100-raw-level climb for deep negative baselines (<= -100)
  const absOffset = Math.abs(offset);
  if (absOffset < 100) {
    return rLvl - 1 + offset < 0 ? rLvl - 1 + offset : rLvl - absOffset;
  }

  if (rLvl <= 100) {
    return offset + Math.floor(((rLvl - 1) * absOffset) / 99);
  }
  return rLvl - 100;
}

export function getRawLevelFromDisplay(displayLvl: number, baselineOffset: number = 0): number {
  const offset = Number(baselineOffset) || 0;
  if (offset >= 0) {
    return Math.max(1, displayLvl - offset);
  }
  const absOffset = Math.abs(offset);
  if (absOffset < 100) {
    return Math.max(1, displayLvl <= 0 ? displayLvl - offset + 1 : displayLvl + absOffset);
  }
  if (displayLvl <= 0) {
    return Math.max(1, 1 + Math.ceil(((displayLvl - offset) * 99) / absOffset));
  }
  return displayLvl + 100;
}

export function getRankForLevel(totalLevel: number): string {
  let result = ASCENSION_RANKS[0].name;
  for (const r of ASCENSION_RANKS) {
    if (totalLevel >= r.level) {
      result = r.name;
    }
  }
  return result;
}

export function getLevelProgress(xp: number, baselineOffset: number = 0): {
  level: number;
  rawLevel: number;
  rank: string;
  currentLevelXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpNeeded: number;
  progressPct: number;
} {
  const safeXp = Math.max(0, Number(xp) || 0);
  const rawLevel = rawLevelFromXp(safeXp);
  const level = calculateLevel(safeXp, baselineOffset);
  const rank = getRankForLevel(level);
  const currentLevelXp = xpForLevel(rawLevel);
  const nextLevelXp = xpForLevel(rawLevel + 1);
  const xpIntoLevel = Math.max(0, safeXp - currentLevelXp);
  const xpNeeded = Math.max(1, nextLevelXp - currentLevelXp);
  const progressPct = Math.min(100, Math.max(0, (xpIntoLevel / xpNeeded) * 100));

  return {
    level,
    rawLevel,
    rank,
    currentLevelXp,
    nextLevelXp,
    xpIntoLevel,
    xpNeeded,
    progressPct,
  };
}
