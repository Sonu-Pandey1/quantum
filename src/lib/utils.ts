import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPreviousLocalDateString(date: Date = new Date(), daysAgo: number = 1): string {
  const target = new Date(date);
  target.setDate(target.getDate() - daysAgo);
  return getLocalDateString(target);
}

export function calculateScheduledDurationMins(
  startStr?: string,
  endStr?: string,
  fallbackDurationMins: number = 45
): number {
  if (startStr && endStr && startStr.includes(':') && endStr.includes(':')) {
    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    if (!isNaN(sH) && !isNaN(eH)) {
      const startMinutes = sH * 60 + (isNaN(sM) ? 0 : sM);
      let endMinutes = eH * 60 + (isNaN(eM) ? 0 : eM);
      if (endMinutes <= startMinutes) endMinutes += 1440;
      return Math.max(1, endMinutes - startMinutes);
    }
  }
  return fallbackDurationMins > 0 ? fallbackDurationMins : 45;
}

export function computeProportionalTaskXp(
  maxAssignedXp: number,
  durationSpentMins: number,
  scheduledDurationMins: number,
  applyWeekendDouble: boolean = false
): {
  baseEarnedXp: number;
  weekendBonus: number;
  totalXp: number;
  pct: number;
  ratio: number;
} {
  const safeSched = Math.max(1, scheduledDurationMins);
  const safeSpent = Math.max(1, durationSpentMins);
  const rawRatio = Math.min(1.0, safeSpent / safeSched);
  const clampedRatio = Math.max(0.05, rawRatio);
  const baseEarnedXp = Math.max(5, Math.min(maxAssignedXp, Math.round(maxAssignedXp * clampedRatio)));
  const weekendBonus = applyWeekendDouble ? baseEarnedXp : 0;
  return {
    baseEarnedXp,
    weekendBonus,
    totalXp: baseEarnedXp + weekendBonus,
    pct: Math.round(rawRatio * 100),
    ratio: rawRatio,
  };
}

export function getScheduledBlockEndTimestamp(
  sessionStartIso: string,
  startStr?: string,
  endStr?: string,
  schedMins: number = 60
): number {
  const startDate = new Date(sessionStartIso);
  const startMs = isNaN(startDate.getTime()) ? Date.now() : startDate.getTime();
  if (startStr && endStr && startStr.includes(':') && endStr.includes(':')) {
    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    if (!isNaN(sH) && !isNaN(eH)) {
      const startMinutes = sH * 60 + (isNaN(sM) ? 0 : sM);
      const endMinutes = eH * 60 + (isNaN(eM) ? 0 : eM);
      const endDate = new Date(startDate);
      endDate.setHours(eH, isNaN(eM) ? 0 : eM, 0, 0);
      if (endMinutes <= startMinutes || endDate.getTime() <= startMs) {
        endDate.setDate(endDate.getDate() + 1);
      }
      return endDate.getTime();
    }
  }
  return startMs + Math.max(1, schedMins) * 60000;
}

export function getWindowOrSessionDurationSpent(
  taskId: string | number,
  taskTitle: string | undefined,
  startStr: string | undefined,
  endStr: string | undefined,
  schedMins: number,
  ownerIds: string[],
  now: Date = new Date()
): {
  durationSpentMins: number;
  hadActiveSession: boolean;
  activeSessionKeyToClear?: string;
} {
  // 1. Check any running focus timer session matching this task
  try {
    for (const id of ownerIds) {
      if (!id) continue;
      const key = `quantum_active_session_${id}`;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const idMatch = String(parsed.taskId) === String(taskId) || `tb-${parsed.taskId}` === String(taskId) || String(parsed.taskId) === `tb-${taskId}`;
      const titleMatch = taskTitle && parsed.taskTitle && parsed.taskTitle.trim().toLowerCase() === taskTitle.trim().toLowerCase();
      if ((idMatch || titleMatch) && parsed.startTime) {
        const endCap = getScheduledBlockEndTimestamp(parsed.startTime, startStr || parsed.start, endStr || parsed.end, schedMins);
        const effEnd = Math.min(now.getTime(), endCap);
        const elapsedMins = Math.max(1, Math.min(schedMins, Math.round((effEnd - new Date(parsed.startTime).getTime()) / 60000)));
        return { durationSpentMins: elapsedMins, hadActiveSession: true, activeSessionKeyToClear: key };
      }
    }
  } catch {}

  // 2. Otherwise inspect wall-clock progress inside today's [startStr, endStr] window
  if (startStr && endStr && startStr.includes(':') && endStr.includes(':')) {
    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    if (!isNaN(sH) && !isNaN(eH)) {
      const nowMins = now.getHours() * 60 + now.getMinutes();
      const startMins = sH * 60 + (isNaN(sM) ? 0 : sM);
      const endMins = eH * 60 + (isNaN(eM) ? 0 : eM);
      const isOvernight = endMins <= startMins;

      if (!isOvernight) {
        if (nowMins >= startMins && nowMins < endMins) {
          // Checked off mid-block without full time elapsed -> scale strictly by elapsed minutes
          return { durationSpentMins: Math.max(1, Math.min(schedMins, nowMins - startMins)), hadActiveSession: false };
        }
        if (nowMins < startMins) {
          // Checked off before block even started -> early partial credit (25%)
          return { durationSpentMins: Math.max(1, Math.round(schedMins * 0.25)), hadActiveSession: false };
        }
        // Already past scheduled end -> full scheduled duration elapsed
        return { durationSpentMins: schedMins, hadActiveSession: false };
      } else {
        // Overnight block
        if (nowMins >= startMins) {
          return { durationSpentMins: Math.max(1, Math.min(schedMins, nowMins - startMins)), hadActiveSession: false };
        }
        if (nowMins < endMins) {
          return { durationSpentMins: Math.max(1, Math.min(schedMins, 1440 - startMins + nowMins)), hadActiveSession: false };
        }
        return { durationSpentMins: schedMins, hadActiveSession: false };
      }
    }
  }

  return { durationSpentMins: schedMins, hadActiveSession: false };
}
