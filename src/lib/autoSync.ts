import type { Pillar } from '../hooks/useProgression';
import { isAuthenticatedUid } from './utils';

export type HabitLinkedSource =
  | 'arise_workout'
  | 'comms_drill'
  | 'practice_solve'
  | 'vault_entry'
  | 'hydration'
  | 'sleep'
  | 'manual';

export interface SyncedHabitResult {
  syncedHabitIds: string[];
  syncedHabitNames: string[];
  updatedLogs: Record<string, number>;
}

/**
 * Automatically completes matching Quantum Habits in localStorage when an upstream
 * domain action is fulfilled. Uses explicit `linkedSource` when configured on the habit,
 * falling back to pillar + titleRegex only for legacy unlinked habits.
 */
export function syncHabitFromExternal(
  uid: string,
  titleRegex: RegExp,
  todayStr: string,
  pillarFilter?: Pillar,
  linkedSource?: HabitLinkedSource
): SyncedHabitResult {
  const habitsKey = `quantum_pulse_habits_${uid}`;
  const logsKey = `quantum_pulse_logs_${uid}`;
  const locksKey = `quantum_pulse_xplocks_${uid}`;

  let habitsList: any[] = [];
  try {
    const raw = localStorage.getItem(habitsKey) || (!isAuthenticatedUid(uid) ? localStorage.getItem('quantum_pulse_habits_operator') : null);
    if (raw) habitsList = JSON.parse(raw);
  } catch {}

  if (!Array.isArray(habitsList) || habitsList.length === 0) {
    return { syncedHabitIds: [], syncedHabitNames: [], updatedLogs: {} };
  }

  let logs: Record<string, number> = {};
  try {
    const raw = localStorage.getItem(logsKey);
    if (raw) logs = JSON.parse(raw);
  } catch {}

  let locks: Record<string, boolean> = {};
  try {
    const raw = localStorage.getItem(locksKey);
    if (raw) locks = JSON.parse(raw);
  } catch {}

  const syncedHabitIds: string[] = [];
  const syncedHabitNames: string[] = [];
  let changed = false;

  for (const h of habitsList) {
    if (!h || !h.id || !h.name) continue;
    const explicitSource: string | undefined = h.linkedSource;
    if (explicitSource === 'manual') continue;

    let isMatch = false;
    if (explicitSource && linkedSource) {
      isMatch = explicitSource === linkedSource;
    } else if (!explicitSource) {
      if (pillarFilter && h.pillar !== pillarFilter) continue;
      isMatch = titleRegex.test(h.name);
    }

    if (!isMatch) continue;

    const key = `${h.id}_${todayStr}`;
    const goal = h.habitType === 'counter' ? Math.max(1, Number(h.dailyGoal) || 1) : 1;
    const current = Number(logs[key]) || 0;
    if (current < goal) {
      logs[key] = goal;
      locks[key] = true;
      syncedHabitIds.push(String(h.id));
      syncedHabitNames.push(h.name);
      changed = true;
    }
  }

  if (changed) {
    try {
      localStorage.setItem(logsKey, JSON.stringify(logs));
      localStorage.setItem(locksKey, JSON.stringify(locks));
      window.dispatchEvent(new CustomEvent('quantum_habits_sync_logs', { detail: logs }));
      window.dispatchEvent(new CustomEvent('quantum_daily_target_updated'));
    } catch {}
  }

  return { syncedHabitIds, syncedHabitNames, updatedLogs: logs };
}

/**
 * Increments a matching 90-day Milestone inside TargetsHub when the user logs real
 * progress in another module (e.g., Arena solve, Health workout, Vault asset).
 */
export async function incrementMatchingTargetMilestone(
  pillar: Pillar,
  titleRegex: RegExp,
  delta: number,
  settings?: any,
  updateProfile?: (updates: any) => Promise<void>,
  dailyOnceKey?: string,
  ownerUid: string = 'default'
): Promise<string | null> {
  if (dailyOnceKey) {
    try {
      if (localStorage.getItem(dailyOnceKey) === 'true') return null;
    } catch {}
  }

  let sourceMilestones = Array.isArray(settings?.pillarMilestones) ? settings.pillarMilestones : null;
  if (!sourceMilestones || sourceMilestones.length === 0) {
    try {
      const localRaw =
        localStorage.getItem(`quantum_targets_milestones_${ownerUid}`) ||
        localStorage.getItem('quantum_targets_milestones_default');
      if (localRaw) sourceMilestones = JSON.parse(localRaw);
    } catch {}
  }
  if (!Array.isArray(sourceMilestones) || sourceMilestones.length === 0) return null;

  let matchedTitle: string | null = null;
  const updated = sourceMilestones.map((m: any) => {
    if (matchedTitle || m.completed || m.pillar !== pillar) return m;
    if (!titleRegex.test(m.title || '')) return m;

    const targetVal = Math.max(1, Number(m.targetValue) || 1);
    const nextVal = Math.min(targetVal, Math.max(0, (Number(m.currentValue) || 0) + delta));
    matchedTitle = m.title;
    return {
      ...m,
      currentValue: nextVal,
      completed: nextVal >= targetVal,
    };
  });

  if (!matchedTitle) return null;

  if (dailyOnceKey) {
    try {
      localStorage.setItem(dailyOnceKey, 'true');
    } catch {}
  }

  try {
    localStorage.setItem(`quantum_targets_milestones_${ownerUid}`, JSON.stringify(updated));
    localStorage.setItem('quantum_targets_milestones_default', JSON.stringify(updated));
  } catch {}

  if (updateProfile) {
    try {
      await updateProfile({
        settings: {
          pillarMilestones: updated,
        },
      });
    } catch {}
  }

  try {
    window.dispatchEvent(new CustomEvent('quantum_targets_updated', { detail: updated }));
  } catch {}

  return matchedTitle;
}
