export type VaultEntryType = 'income' | 'expense' | 'investment' | 'asset' | 'transfer';

export interface GenericHabitRecord {
  id: string | number;
  name?: string;
  title?: string;
  icon?: string;
  pillar?: string;
  dailyGoal?: number;
  habitType?: string;
  xpReward?: number;
  [key: string]: unknown;
}

/**
 * Normalizes both newer QuantumHabit (`name`) and legacy HabitTask (`title`) entries
 * so timetable saves never fail on TrackHabitPreset items missing `.title`.
 */
export function normalizeHabitRecords<T extends GenericHabitRecord>(habits: T[]): T[] {
  if (!Array.isArray(habits)) return [];
  return habits
    .map((h) => {
      const label = String(h?.name || h?.title || '').trim();
      if (!label) return null;
      return {
        ...h,
        name: label,
        title: label,
      } as T;
    })
    .filter((item): item is T => item !== null);
}

/**
 * Validates timetable blocks independently from habits so adding a block never
 * gets blocked by an unrelated habit field mismatch.
 */
export function validateTimetableTasks(
  tasks: Array<{ title?: string; start?: string; end?: string }>
): { valid: true } | { valid: false; error: string; index: number } {
  if (!Array.isArray(tasks)) {
    return { valid: false, error: 'Timetable data is invalid.', index: -1 };
  }
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    if (!String(t?.title || '').trim() || !String(t?.start || '').trim() || !String(t?.end || '').trim()) {
      return { valid: false, error: `Task #${i + 1} is incomplete (requires title, start, and end time).`, index: i };
    }
  }
  return { valid: true };
}

export function parseTimeMinutes(hhmm?: string): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Checks whether `now` falls strictly within `[startStr, endStr)` in local time,
 * supporting both same-day and midnight-crossing blocks.
 */
export function isNowWithinScheduledWindow(now: Date, startStr?: string, endStr?: string): boolean {
  const sMin = parseTimeMinutes(startStr);
  const eMin = parseTimeMinutes(endStr);
  if (sMin === null || eMin === null) return false;
  const curMin = now.getHours() * 60 + now.getMinutes();
  if (eMin > sMin) {
    return curMin >= sMin && curMin < eMin;
  }
  // Overnight block (e.g. 23:00 - 06:30)
  return curMin >= sMin || curMin < eMin;
}

/**
 * Prevents premature execution of future scheduled timetable blocks during gaps.
 */
export function canStartScheduledBlock(
  task: { title?: string; start?: string; end?: string } | null | undefined,
  now: Date = new Date()
): { allowed: boolean; startsAt: string; reason?: string } {
  const startStr = String(task?.start || '').trim();
  const endStr = String(task?.end || '').trim();
  if (!startStr || !endStr) {
    return { allowed: true, startsAt: '' };
  }
  if (isNowWithinScheduledWindow(now, startStr, endStr)) {
    return { allowed: true, startsAt: startStr };
  }
  return {
    allowed: false,
    startsAt: startStr,
    reason: `Up next at ${startStr}. Scheduled sessions lock until their start time — use Free Focus for unscheduled work.`,
  };
}

/**
 * Computes exact scheduled end epoch ms from a start timestamp and HH:MM bounds,
 * handling overnight wrap without wrapping back to a fallback 1439-minute day.
 */
export function computeCanonicalScheduledEndMs(
  actualStartAtMs: number,
  startStr?: string,
  endStr?: string,
  fallbackDurationMins: number = 45
): number {
  const sMin = parseTimeMinutes(startStr);
  const eMin = parseTimeMinutes(endStr);
  if (sMin !== null && eMin !== null) {
    const startDate = new Date(actualStartAtMs);
    const endDate = new Date(startDate);
    endDate.setHours(Math.floor(eMin / 60), eMin % 60, 0, 0);
    if (eMin <= sMin || endDate.getTime() <= actualStartAtMs) {
      endDate.setDate(endDate.getDate() + 1);
    }
    return endDate.getTime();
  }
  return actualStartAtMs + Math.max(1, fallbackDurationMins) * 60000;
}

/**
 * Single source of truth for timer display across banner, countdown, and completion logging.
 */
export function computeCanonicalSessionClock(params: {
  actualStartAtMs: number;
  scheduledEndAtMs: number;
  plannedDurationMins: number;
  pausedMs?: number;
  nowMs?: number;
}): {
  elapsedSeconds: number;
  elapsedMins: number;
  remainingSeconds: number;
  remainingMins: number;
  progressPct: number;
} {
  const nowMs = params.nowMs ?? Date.now();
  const pausedMs = Math.max(0, params.pausedMs ?? 0);
  const elapsedMs = Math.max(0, nowMs - params.actualStartAtMs - pausedMs);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const elapsedMins = Math.floor(elapsedSeconds / 60);

  const remainingMs = Math.max(0, params.scheduledEndAtMs - nowMs);
  const remainingSeconds = Math.floor(remainingMs / 1000);
  const remainingMins = Math.ceil(remainingSeconds / 60);

  const totalPlannedSecs = Math.max(60, Math.round(params.plannedDurationMins * 60));
  const progressPct = Math.min(100, Math.max(0, (elapsedSeconds / totalPlannedSecs) * 100));

  return {
    elapsedSeconds,
    elapsedMins,
    remainingSeconds,
    remainingMins,
    progressPct,
  };
}

/**
 * Calculates Vault liquidity, invested capital, and non-double-counted net worth.
 * Transfers move funds out of liquid cashReserve into holdings without fabricating net worth.
 */
export function computeVaultFinancials(
  entries: Array<{ type: string; amount: number }>
): {
  totalIncome: number;
  totalExpenses: number;
  totalDirectInvestments: number;
  totalTransfers: number;
  totalInvestments: number;
  totalAssets: number;
  cashReserve: number;
  netWorth: number;
  burnRate: number;
  monthlyRunway: string;
} {
  let totalIncome = 0;
  let totalExpenses = 0;
  let totalDirectInvestments = 0;
  let totalTransfers = 0;
  let totalAssets = 0;

  for (const e of entries) {
    const amt = Math.max(0, Number(e.amount) || 0);
    if (e.type === 'income') totalIncome += amt;
    else if (e.type === 'expense') totalExpenses += amt;
    else if (e.type === 'investment') totalDirectInvestments += amt;
    else if (e.type === 'transfer') totalTransfers += amt;
    else if (e.type === 'asset') totalAssets += amt;
  }

  const totalInvestments = totalDirectInvestments + totalTransfers;
  // Liquid cash deducts expenses and internal cash->investment transfers
  const cashReserve = totalIncome - totalExpenses - totalTransfers;
  // Net worth = liquid cash + market/investment holdings + physical/other assets (no double count!)
  const netWorth = cashReserve + totalInvestments + totalAssets;
  const burnRate = totalExpenses > 0 ? totalExpenses : 0;
  const liquidPositive = Math.max(0, cashReserve);
  const monthlyRunway =
    burnRate > 0 ? (liquidPositive / burnRate).toFixed(1) : netWorth > 0 ? '∞' : '0.0';

  return {
    totalIncome,
    totalExpenses,
    totalDirectInvestments,
    totalTransfers,
    totalInvestments,
    totalAssets,
    cashReserve,
    netWorth,
    burnRate,
    monthlyRunway,
  };
}

export interface PracticeRubricQuestion {
  id: string;
  category?: string;
  difficulty: string;
  title: string;
  logic?: string;
  correctAnswer?: string;
  requiredConcepts?: string[];
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'used', 'using',
  'between', 'what', 'explain', 'difference', 'differentiate', 'how', 'why', 'only', 'also',
  'while_not_a_kw', 'over', 'runs', 'each', 'many', 'more', 'most', 'some', 'true', 'false',
  'than', 'then', 'about', 'under', 'after', 'before', 'across', 'make', 'made', 'does',
]);

/**
 * Derives explicit required concepts for verbal/theory drills so partial answers
 * (e.g. answering only "DO" for "Difference between DO, WHILE, LOOP") cannot pass.
 */
export function extractRequiredConceptsForQuestion(question: PracticeRubricQuestion): Array<{
  label: string;
  patterns: string[];
}> {
  if (Array.isArray(question.requiredConcepts) && question.requiredConcepts.length > 0) {
    return question.requiredConcepts.map((c) => ({
      label: c,
      patterns: [c.toLowerCase()],
    }));
  }

  const titleLower = question.title.toLowerCase();
  const logicLower = (question.logic || '').toLowerCase();

  // Comparison / multi-term drills in title: "Difference between A, B, C" or "A vs B"
  if (/difference|vs|compare/i.test(titleLower)) {
    const cleanedTitle = titleLower
      .replace(/^difference\s*(between|:)?/i, '')
      .replace(/^differentiate\s*(between)?/i, '')
      .replace(/\s+in\s+abap\??$/i, '')
      .trim();
    const parts = cleanedTitle
      .split(/\s*(?:,|\/|\bvs\.?\b|\band\b)\s*/i)
      .map((p) => p.replace(/[^a-z0-9_ ]/g, '').trim())
      .filter((p) => p.length >= 2 && !STOPWORDS.has(p));

    if (parts.length >= 2) {
      return parts.map((p) => {
        const patterns = [p];
        if (p === 'loop') patterns.push('loop at');
        if (p === 'internal table') patterns.push('itab', 'table');
        if (p === 'work area') patterns.push('wa', 'structure', 'single row');
        return { label: p.toUpperCase(), patterns };
      });
    }
  }

  // Fallback for theory/ABAP/logic questions: extract key terms from logic & correctAnswer
  const logicTokens = logicLower
    .split(/[^a-z0-9_]+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  const uniqueTokens = Array.from(new Set(logicTokens)).slice(0, 4);

  if (question.correctAnswer && !uniqueTokens.includes(question.correctAnswer.toLowerCase())) {
    uniqueTokens.unshift(question.correctAnswer.toLowerCase());
  }

  return uniqueTokens.slice(0, 3).map((tok) => ({
    label: tok,
    patterns: [tok],
  }));
}

/**
 * Deterministic rubric check before mastery XP is granted.
 */
export function evaluatePracticeAnswerRubric(
  question: PracticeRubricQuestion,
  userInput: string
): { isValid: boolean; message: string; missingConcepts: string[] } {
  const cleanInput = userInput.trim();
  const lowerInput = cleanInput.toLowerCase();

  if (cleanInput.length < 8) {
    return {
      isValid: false,
      message: 'Please provide a complete explanation or solution instead of a single fragment.',
      missingConcepts: [],
    };
  }

  const isCodeCategory =
    question.category === 'Coding' ||
    question.category === 'DSA' ||
    question.category === 'SAP_RAP';

  if (isCodeCategory && cleanInput.length >= 15) {
    if (/(function|def|const|let|var|return|class|if|for|while|select|method|implementation|behavior|entity|action)/i.test(cleanInput)) {
      return { isValid: true, message: 'Code structure validated.', missingConcepts: [] };
    }
  }

  const concepts = extractRequiredConceptsForQuestion(question);
  if (concepts.length >= 2 && /difference|vs|compare/i.test(question.title)) {
    const missing = concepts
      .filter((c) => !c.patterns.some((pat) => lowerInput.includes(pat)))
      .map((c) => c.label);

    if (missing.length > 0) {
      return {
        isValid: false,
        message: `Incomplete comparison — please also explain: ${missing.join(', ')}.`,
        missingConcepts: missing,
      };
    }

    // Also require descriptive explanation words (not just pasting the title terms)
    const strippedTitle = question.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    const strippedAns = lowerInput.replace(/[^a-z0-9]/g, '');
    if (strippedAns === strippedTitle || cleanInput.split(/\s+/).length < 6) {
      return {
        isValid: false,
        message: 'Name how each concept works or when to use it (at least one full sentence).',
        missingConcepts: [],
      };
    }

    return { isValid: true, message: 'All required comparison concepts covered!', missingConcepts: [] };
  }

  if (concepts.length > 0) {
    const hits = concepts.filter((c) => c.patterns.some((pat) => lowerInput.includes(pat)));
    const needed = concepts.length >= 2 ? 2 : 1;
    if (hits.length < needed && cleanInput.length < 40) {
      const missing = concepts
        .filter((c) => !c.patterns.some((pat) => lowerInput.includes(pat)))
        .map((c) => c.label);
      return {
        isValid: false,
        message: `Missing key concepts: ${missing.slice(0, 2).join(', ')}.`,
        missingConcepts: missing,
      };
    }
  }

  if (question.difficulty !== 'Easy' && cleanInput.length < 20) {
    return {
      isValid: false,
      message: 'Please provide a more thorough explanation (at least 20 characters).',
      missingConcepts: [],
    };
  }

  return { isValid: true, message: 'Concept rubric satisfied.', missingConcepts: [] };
}

/**
 * Computes Communication Dojo speech/typed telemetry.
 * Untimed typed drafts (elapsedSec === 0) never fabricate fake WPM.
 */
export function computeCommsMetrics(
  transcript: string,
  elapsedSec: number,
  fillerWords: string[] = ['um', 'uh', 'like', 'basically', 'you know', 'actually', 'sort of', 'literally']
): {
  wordCount: number;
  fillerCount: number;
  foundFillers: string[];
  wpm: number | null;
  isTimed: boolean;
} {
  const clean = transcript.trim();
  const words = clean ? clean.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const lower = clean.toLowerCase();
  let fillerCount = 0;
  const foundFillers: string[] = [];

  for (const fw of fillerWords) {
    const regex = new RegExp(`\\b${fw}\\b`, 'gi');
    const matches = lower.match(regex);
    if (matches && matches.length > 0) {
      fillerCount += matches.length;
      foundFillers.push(`${fw} (${matches.length})`);
    }
  }

  const isTimed = elapsedSec > 0;
  const wpm = isTimed && wordCount > 0 ? Math.round(wordCount / Math.max(elapsedSec / 60, 0.1)) : null;

  return { wordCount, fillerCount, foundFillers, wpm, isTimed };
}

/**
 * Produces a canonical fingerprint so identical unchanged Comms drafts
 * cannot earn duplicate XP on repeated submissions.
 */
export function computeDraftFingerprint(scenarioId: string, text: string, mode: string): string {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${mode}::${scenarioId}::${normalized}`;
}
