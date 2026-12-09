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

export function normalizeExecutionTitle(title?: string): string {
  return String(title || '')
    .trim()
    .toLowerCase()
    .replace(/^(health lab:|timeline block:|ai executed block:)\s*/i, '')
    .replace(/\s+/g, ' ');
}

export function normalizeExecutionTaskId(taskId?: string | number | null): string {
  const raw = String(taskId ?? '').trim();
  if (!raw) return '';
  return raw.replace(/^tb-/, '');
}

export function buildExecutionLogId(
  kind: 'block' | 'sleep_daily' | 'bio_daily' | 'lab',
  taskId: string | number,
  date: string,
  extra?: string
): string {
  const normId = normalizeExecutionTaskId(taskId) || 'item';
  if (kind === 'sleep_daily') return `sleep_daily_${date}`;
  if (kind === 'bio_daily') return `bio_daily_${normId}_${date}`;
  const cleanExtra = (extra || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return cleanExtra ? `${kind}_${normId}_${date}_${cleanExtra}` : `${kind}_${normId}_${date}`;
}

function parseTimestampMs(val?: string | null): number | null {
  if (!val) return null;
  const ms = new Date(val).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function pickBetterExecutionLog(a: any, b: any): any {
  const xpA = Number(a?.xp_earned || 0);
  const xpB = Number(b?.xp_earned || 0);
  if (xpA !== xpB) return xpB > xpA ? b : a;

  const statusScore = (s?: string) => (s === 'completed' ? 2 : s === 'left_midway' ? 1 : 0);
  const stA = statusScore(a?.status);
  const stB = statusScore(b?.status);
  if (stA !== stB) return stB > stA ? b : a;

  const durA = Number(a?.duration_spent || 0);
  const durB = Number(b?.duration_spent || 0);
  const sched = Number(a?.scheduled_duration || b?.scheduled_duration || 0);
  if (sched > 0) {
    const validA = durA > 0 && durA <= sched;
    const validB = durB > 0 && durB <= sched;
    if (validA !== validB) return validB ? b : a;
  }
  if (durA !== durB) return durB > durA ? b : a;

  const endA = parseTimestampMs(a?.ended_at) || 0;
  const endB = parseTimestampMs(b?.ended_at) || 0;
  return endB >= endA ? b : a;
}

function areExecutionLogsSameSession(a: any, b: any): boolean {
  if (!a || !b) return false;

  const idA = a.id ? String(a.id) : '';
  const idB = b.id ? String(b.id) : '';
  if (idA && idB && idA === idB) return true;

  const dateA = String(a.date || (a.ended_at ? getLocalDateString(new Date(a.ended_at)) : ''));
  const dateB = String(b.date || (b.ended_at ? getLocalDateString(new Date(b.ended_at)) : ''));
  if (!dateA || !dateB || dateA !== dateB) return false;

  // Daily upsert summaries (e.g. sleep_daily_2026-12-03 or bio_daily_water_2026-12-03)
  const isDailySummaryA = /^(sleep_daily_|bio_daily_)/.test(idA) || /^(sleep_daily_|bio_daily_)/.test(String(a.task_id || ''));
  const isDailySummaryB = /^(sleep_daily_|bio_daily_)/.test(idB) || /^(sleep_daily_|bio_daily_)/.test(String(b.task_id || ''));
  const normTaskA = normalizeExecutionTaskId(a.task_id);
  const normTaskB = normalizeExecutionTaskId(b.task_id);
  const titleA = normalizeExecutionTitle(a.title);
  const titleB = normalizeExecutionTitle(b.title);

  if (isDailySummaryA && isDailySummaryB) {
    return Boolean((normTaskA && normTaskA === normTaskB) || (titleA && titleA === titleB));
  }

  const sameTaskId = Boolean(normTaskA && normTaskB && normTaskA === normTaskB && !/^task-\d+$/.test(normTaskA));
  const sameTitle = Boolean(titleA && titleB && titleA === titleB);
  if (!sameTaskId && !sameTitle) return false;

  // Scheduled timetable block matching (handles EngineCard timer 3x bursts + Timeline Block + AI cross-writes)
  const hasRealScheduleA = Boolean(a.scheduled_start && a.scheduled_end && !(a.scheduled_start === '00:00' && a.scheduled_end === '00:15'));
  const hasRealScheduleB = Boolean(b.scheduled_start && b.scheduled_end && !(b.scheduled_start === '00:00' && b.scheduled_end === '00:15'));
  if (hasRealScheduleA && hasRealScheduleB && a.scheduled_start === b.scheduled_start && a.scheduled_end === b.scheduled_end) {
    return true;
  }

  // Fallback for burst retries without scheduled window or mismatched window formatting:
  // Collapse if started within 5 minutes OR ended within 2 minutes on same day + task
  const startA = parseTimestampMs(a.started_at);
  const startB = parseTimestampMs(b.started_at);
  if (startA !== null && startB !== null && Math.abs(startA - startB) <= 5 * 60 * 1000) {
    return true;
  }

  const endA = parseTimestampMs(a.ended_at);
  const endB = parseTimestampMs(b.ended_at);
  if (endA !== null && endB !== null && Math.abs(endA - endB) <= 2 * 60 * 1000) {
    return true;
  }

  return false;
}

export function dedupeExecutionLogs(logs: any[] = []): any[] {
  if (!Array.isArray(logs) || logs.length === 0) return [];
  const kept: any[] = [];

  for (const rawEntry of logs) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const normalizedDate = rawEntry.date || (rawEntry.ended_at ? getLocalDateString(new Date(rawEntry.ended_at)) : getLocalDateString());
    const entry = {
      ...rawEntry,
      date: normalizedDate,
    };

    const existingIdx = kept.findIndex(k => areExecutionLogsSameSession(k, entry));
    if (existingIdx >= 0) {
      kept[existingIdx] = pickBetterExecutionLog(kept[existingIdx], entry);
    } else {
      kept.push(entry);
    }
  }

  return kept;
}

export function isAuthenticatedUid(uid?: string | null): uid is string {
  return Boolean(
    uid &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(uid).trim())
  );
}

export function clearSharedDefaultStorageKeys(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const exactSharedKeys = [
      'quantum_progression_default',
      'quantum_profile_settings_default',
      'quantum_onboarding_default',
      'quantum_local_activity_default',
      'quantum_active_session_default',
      'quantum_timetable_default',
      'quantum_timetable',
      'quantum_todos_default',
      'quantum_todos',
      'quantum_habits_default',
      'quantum_habits',
      'quantum_pulse_quicktodos_default',
      'quantum_pulse_timeline_completions_default',
      'quantum_pulse_energy_default',
      'quantum_weekend_follow_default',
      'quantum_weight_goal_default',
      'quantum_weight_goal',
      'quantum_sap_target_default',
      'quantum_sap_target',
      'quantum_roadmap',
      'quantum_pending_sleep_confirm_default',
      'quantum_ledger_target_default',
      'quantum_targets_milestones_default',
      'quantum_hard_streak_default',
      'quantum_sync_queue',
    ];
    exactSharedKeys.forEach(k => localStorage.removeItem(k));

    const prefixesToScrub = [
      'quantum_pulse_bonus_default_',
      'quantum_daily_bonus_default_',
      'quantum_exec_default_',
      'quantum_daily_completions_default_',
      'quantum_pulse_bio_default_',
      'quantum_exec_20',
      'quantum_daily_completions_20',
    ];
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (prefixesToScrub.some(p => k.startsWith(p))) {
        localStorage.removeItem(k);
      }
    }
  } catch {}
}

export interface LocalActivityLogItem {
  id: string;
  action_type: string;
  xp_earned: number;
  pillar: string;
  created_at: string;
}

export function appendLocalActivityLog(uid: string | null | undefined, entry: LocalActivityLogItem): void {
  try {
    const keys = isAuthenticatedUid(uid)
      ? [`quantum_local_activity_${uid}`]
      : ['quantum_local_activity_default'];

    for (const key of keys) {
      const raw = localStorage.getItem(key);
      const list: LocalActivityLogItem[] = raw ? JSON.parse(raw) : [];
      const merged = [entry, ...list.filter(i => i && i.id !== entry.id)].slice(0, 120);
      localStorage.setItem(key, JSON.stringify(merged));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('quantum_activity_updated', { detail: entry }));
    }
  } catch {}
}

export function readLocalActivityLogs(uid?: string | null): LocalActivityLogItem[] {
  const merged: LocalActivityLogItem[] = [];
  const seen = new Set<string>();
  const keys = isAuthenticatedUid(uid)
    ? [`quantum_local_activity_${uid}`]
    : Array.from(new Set([
        uid ? `quantum_local_activity_${uid}` : null,
        'quantum_local_activity_default',
      ].filter(Boolean) as string[]));

  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (item && item.id && !seen.has(String(item.id))) {
          seen.add(String(item.id));
          merged.push(item);
        }
      }
    } catch {}
  }

  return merged.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

