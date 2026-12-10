import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Target, CheckCircle2, AlertTriangle, Image as ImageIcon, X, CheckCircle, SkipForward, Bell, Play, Moon, Zap } from 'lucide-react';
import { audio } from '../lib/audio';
import { notifier } from '../lib/notifications';
import { supabase } from '../lib/supabaseClient';
import { useProgression } from '../hooks/useProgression';
import { Skeleton } from './Skeleton';
import {
  cn,
  getLocalDateString,
  calculateScheduledDurationMins,
  computeProportionalTaskXp,
  getScheduledBlockEndTimestamp,
  buildExecutionLogId,
  normalizeExecutionTaskId,
  normalizeExecutionTitle,
  isAuthenticatedUid,
} from '../lib/utils';
import { syncHabitFromExternal } from '../lib/autoSync';
import { getTrackConfig } from '../lib/trackConfig';
import { isWorkoutTimeBlock } from './AriseQuestPopup';
import {
  canStartScheduledBlock,
  computeCanonicalScheduledEndMs,
  computeCanonicalSessionClock,
} from '../lib/protocolRules';
import toast from 'react-hot-toast';

const inFlightSessionCompletions = new Set<string>();

// Types
export interface Task {
  id: number | string;
  start: string;
  end: string;
  title: string;
  statusMsg: string;
  pillar?: string;
  category?: string;
  task_target?: string;
  dayOfWeek?: number;
  isWeekend?: boolean;
}

interface SkipRecord {
  date: string;
  reason: string;
  image?: string;
}

export const SCHEDULE: Task[] = [
  { id: 1, start: '06:00', end: '07:00', title: 'Morning Routine & Movement', statusMsg: 'System Initialization...' },
  { id: 2, start: '09:00', end: '12:00', title: 'Deep Work Block 1', statusMsg: 'Maximum Focus...' },
  { id: 3, start: '13:00', end: '17:00', title: 'Deep Work Block 2 & Communications', statusMsg: 'Executing Objectives...' },
  { id: 4, start: '18:00', end: '20:00', title: 'Skill Development', statusMsg: 'Learning & Growth...' },
  { id: 5, start: '20:00', end: '22:00', title: 'Decompression & Review', statusMsg: 'Recovery Protocol...' },
];

function getTodayString() {
  return getLocalDateString();
}

function parseTime(timeStr?: any): Date {
  const date = new Date();
  if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) {
    date.setHours(9, 0, 0, 0);
    return date;
  }
  try {
    const parts = timeStr.split(':');
    const hours = parseInt(parts[0], 10);
    const minutes = parseInt(parts[1], 10);
    date.setHours(isNaN(hours) ? 9 : hours, isNaN(minutes) ? 0 : minutes, 0, 0);
  } catch {
    date.setHours(9, 0, 0, 0);
  }
  return date;
}

function parseMinutesOfDay(timeStr?: string): number | null {
  if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return null;
  const trimmed = timeStr.trim();
  const ampmMatch = trimmed.match(/\b(AM|PM)\b/i);
  const cleanTime = trimmed.replace(/\s*(AM|PM)\s*/i, '');
  const parts = cleanTime.split(':');
  let h = parseInt(parts[0], 10);
  const m = parseInt(parts[1] || '0', 10);
  if (isNaN(h)) return null;
  if (ampmMatch) {
    const mer = ampmMatch[1].toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
  }
  return h * 60 + (isNaN(m) ? 0 : m);
}

export function isTimeInRange(now: Date, startStr?: string, endStr?: string): boolean {
  const startMinutes = parseMinutesOfDay(startStr);
  const endMinutes = parseMinutesOfDay(endStr);
  if (startMinutes === null || endMinutes === null) return false;

  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  // If overnight or midnight boundary (e.g. 22:00 to 00:00 or 23:00 to 06:00)
  if (endMinutes <= startMinutes) {
    return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
  }

  return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
}

export function calculateScheduledDuration(startStr?: string, endStr?: string, fallbackDurationMins: number = 45): number {
  return calculateScheduledDurationMins(startStr, endStr, fallbackDurationMins);
}

export function hasTaskEnded(now: Date, startStr?: string, endStr?: string): boolean {
  const startMinutes = parseMinutesOfDay(startStr);
  const endMinutes = parseMinutesOfDay(endStr);
  if (startMinutes === null || endMinutes === null) return false;

  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  if (endMinutes <= startMinutes) {
    // Overnight: active if current >= startMinutes OR current <= endMinutes
    // Has ended if current > endMinutes AND current < startMinutes
    return currentMinutes > endMinutes && currentMinutes < startMinutes;
  }
  return currentMinutes > endMinutes;
}

function calculateEndTime(startTime?: any, durationMinutes: number = 45): string {
  const date = parseTime(startTime);
  const dur = typeof durationMinutes === 'number' && !isNaN(durationMinutes) ? durationMinutes : 45;
  date.setMinutes(date.getMinutes() + dur);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function normalizeEngineTask(t: any, index: number = 0): Task {
  if (!t || typeof t !== 'object') {
    return {
      id: `task-${index + 1}`,
      start: '09:00',
      end: '09:45',
      title: `Task ${index + 1}`,
      statusMsg: 'Executing Protocol...',
      category: 'work',
      pillar: 'Mind'
    };
  }
  const start = t.start || t.start_time || t.timeStart || '09:00';
  let end = t.end || t.end_time || t.timeEnd;
  if (!end) {
    end = calculateEndTime(start, Number(t.duration_minutes || t.duration || 45));
  }
  const title = t.title || t.name || `Task ${index + 1}`;
  const statusMsg = t.statusMsg || (t.task_target ? `${t.task_target} Priority Protocol` : 'Executing Protocol...');
  return {
    ...t,
    id: t.id !== undefined && t.id !== null ? t.id : `task-${index + 1}`,
    start,
    end,
    title,
    statusMsg,
    pillar: t.pillar,
    category: t.category,
    task_target: t.task_target,
    dayOfWeek: t.dayOfWeek !== undefined ? Number(t.dayOfWeek) : (t.day_of_week !== undefined ? Number(t.day_of_week) : undefined),
    isWeekend: t.isWeekend !== undefined ? !!t.isWeekend : (t.is_weekend !== undefined ? !!t.is_weekend : undefined),
  };
}

export function getStoredTimetableTasks(userId?: string | null, displayName?: string, settingsTimetable?: any[], userTrack?: string): Task[] {
  // 1. Direct from profile settings if available (highest priority source of truth)
  if (Array.isArray(settingsTimetable) && settingsTimetable.length > 0) {
    return settingsTimetable.map((t, idx) => normalizeEngineTask(t, idx));
  }

  // 2. LocalStorage keys strictly isolated per authenticated user
  const keys = isAuthenticatedUid(userId)
    ? [`quantum_timetable_${userId}`]
    : ([
        userId && userId !== 'default' ? `quantum_timetable_${userId}` : null,
        displayName ? `quantum_timetable_${displayName}` : null,
        'quantum_timetable_default',
        'quantum_timetable',
      ].filter(Boolean) as string[]);

  for (const k of keys) {
    const raw = localStorage.getItem(k);
    if (raw && raw !== 'undefined' && raw !== 'null') {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((t, idx) => normalizeEngineTask(t, idx));
        }
      } catch {}
    }
  }

  // 3. Fallback to active Track default schedule (Developer / Teacher / Normal)
  if (userTrack) {
    return getTrackConfig(userTrack).timetable.map((t, idx) => normalizeEngineTask(t, idx));
  }
  return SCHEDULE;
}

export function getTimeGreeting(): { text: string; icon: string; phase: string } {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) {
    return { text: 'Good Morning', icon: '🌅', phase: 'Morning Phase' };
  } else if (hour >= 12 && hour < 17) {
    return { text: 'Good Afternoon', icon: '☀️', phase: 'Afternoon Phase' };
  } else if (hour >= 17 && hour < 22) {
    return { text: 'Good Evening', icon: '🌆', phase: 'Evening Phase' };
  } else {
    return { text: 'Good Night', icon: '🌙', phase: 'Night Phase' };
  }
}

export function EngineCard() {
  const { state: progressionState, loading: progressionLoading, updateProfile, claimTimetableTaskXp, appendExecutionLog } = useProgression();
  const [currentTime, setCurrentTime] = useState(new Date());
  const [activeTask, setActiveTask] = useState<Task | null>(null);

  const [showCheckmark, setShowCheckmark] = useState(false);
  const [systemState, setSystemState] = useState<'optimal' | 'behind' | 'idle'>('idle');

  // Skip Modal State
  const [skipModalOpen, setSkipModalOpen] = useState(false);
  const [skipReason, setSkipReason] = useState('');
  const [skipError, setSkipError] = useState('');
  const [isSkippedToday, setIsSkippedToday] = useState(false);

  // Active Focus Session State
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [sessionStartTime, setSessionStartTime] = useState<string | null>(null);
  const [sessionTaskId, setSessionTaskId] = useState<string | number | null>(null);
  const [sessionTaskTitle, setSessionTaskTitle] = useState<string>('');
  const [sessionMeta, setSessionMeta] = useState<{
    sessionId: string;
    start: string;
    end: string;
    scheduledEndAtMs: number;
    plannedDurationMins: number;
    pillar?: string;
    task_target?: string;
  } | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [showEndModal, setShowEndModal] = useState(false);
  const [endStatus, setEndStatus] = useState<'completed' | 'left_midway'>('completed');
  const [endReason, setEndReason] = useState('');
  const [endError, setEndError] = useState('');
  const [manualTaskOverride, setManualTaskOverride] = useState<Task | null>(null);

  const isSessionActiveRef = useRef(isSessionActive);
  const sessionStartTimeRef = useRef(sessionStartTime);
  const sessionTaskIdRef = useRef(sessionTaskId);
  const sessionTaskTitleRef = useRef(sessionTaskTitle);
  const elapsedSecondsRef = useRef(elapsedSeconds);
  const showEndModalRef = useRef(showEndModal);
  const endedSessionStartsRef = useRef<Set<string>>(new Set());
  const hydratedCloudSessionStartRef = useRef<string | null>(null);
  const isAutoCompletingRef = useRef(false);
  const isReconcilingRef = useRef(false);
  const isProgressionLoadingRef = useRef(Boolean(progressionLoading));

  useEffect(() => { isProgressionLoadingRef.current = Boolean(progressionLoading); }, [progressionLoading]);

  useEffect(() => { isSessionActiveRef.current = isSessionActive; }, [isSessionActive]);
  useEffect(() => { sessionStartTimeRef.current = sessionStartTime; }, [sessionStartTime]);
  useEffect(() => { sessionTaskIdRef.current = sessionTaskId; }, [sessionTaskId]);
  useEffect(() => { sessionTaskTitleRef.current = sessionTaskTitle; }, [sessionTaskTitle]);
  useEffect(() => { elapsedSecondsRef.current = elapsedSeconds; }, [elapsedSeconds]);
  useEffect(() => { showEndModalRef.current = showEndModal; }, [showEndModal]);


  // Executed tasks for today (store IDs)
  const [executedTaskIds, setExecutedTaskIds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [followWeekendTimetable, setFollowWeekendTimetable] = useState(true);
  const [userId, setUserId] = useState<string>('default');
  const [energyMode, setEnergyMode] = useState<string>(() => {
    return localStorage.getItem(`quantum_pulse_energy_default`) || 'normal';
  });

  useEffect(() => {
    const handleEnergySync = (e?: any) => {
      const mode = e?.detail || localStorage.getItem(`quantum_pulse_energy_${userId}`) || (!isAuthenticatedUid(userId) ? localStorage.getItem('quantum_pulse_energy_default') : null) || 'normal';
      setEnergyMode(prev => (prev === mode ? prev : mode));
    };
    handleEnergySync();
    window.addEventListener('storage', handleEnergySync);
    window.addEventListener('quantum_energy_mode_changed', handleEnergySync);
    return () => {
      window.removeEventListener('storage', handleEnergySync);
      window.removeEventListener('quantum_energy_mode_changed', handleEnergySync);
    };
  }, [userId]);

  const [schedule, setSchedule] = useState<Task[]>(() => {
    return getStoredTimetableTasks(
      null,
      progressionState?.displayName,
      progressionState?.settings?.timetable,
      progressionState?.userTrack
    );
  });

  // Keep schedule in real-time sync with progressionState.settings.timetable
  useEffect(() => {
    if (progressionState?.settings?.timetable && Array.isArray(progressionState.settings.timetable) && progressionState.settings.timetable.length > 0) {
      const nextSchedule = progressionState.settings.timetable.map((t: any, idx: number) => normalizeEngineTask(t, idx));
      const serialized = JSON.stringify(nextSchedule);
      setSchedule(prev => (JSON.stringify(prev) === serialized ? prev : nextSchedule));
    } else if (progressionState?.userTrack) {
      const nextSchedule = getStoredTimetableTasks(
        userId,
        progressionState?.displayName,
        undefined,
        progressionState?.userTrack
      );
      const serialized = JSON.stringify(nextSchedule);
      setSchedule(prev => (JSON.stringify(prev) === serialized ? prev : nextSchedule));
    }
  }, [progressionState?.settings?.timetable, progressionState?.userTrack]);

  // Keep schedule in real-time sync with global events (e.g. from Settings / ControlRoom / AI Action)
  useEffect(() => {
    const handleTimetableSync = () => {
      const fresh = getStoredTimetableTasks(userId, progressionState?.displayName, progressionState?.settings?.timetable, progressionState?.userTrack);
      const serialized = JSON.stringify(fresh);
      setSchedule(prev => (JSON.stringify(prev) === serialized ? prev : fresh));
    };

    window.addEventListener('quantum_config_updated', handleTimetableSync);
    window.addEventListener('quantum_timetable_updated', handleTimetableSync);
    window.addEventListener('storage', handleTimetableSync);

    return () => {
      window.removeEventListener('quantum_config_updated', handleTimetableSync);
      window.removeEventListener('quantum_timetable_updated', handleTimetableSync);
      window.removeEventListener('storage', handleTimetableSync);
    };
  }, [userId, progressionState?.displayName, progressionState?.settings?.timetable]);

  // Load state on mount
  useEffect(() => {
    const todayStr = getTodayString();

    const loadExecutions = async () => {
      let uid: string = 'default';
      let fetchedProfileSettings: any = null;
      if (supabase) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          uid = session.user.id;
          setUserId(uid);
          
          try {
            // Check profiles settings first (highest authority for user configuration)
            let loaded: Task[] | null = null;
            const { data: profileData } = await supabase.from('profiles').select('settings').eq('id', uid).single();
            fetchedProfileSettings = profileData?.settings || null;
            if (fetchedProfileSettings?.timetable && Array.isArray(fetchedProfileSettings.timetable) && fetchedProfileSettings.timetable.length > 0) {
              loaded = fetchedProfileSettings.timetable.map((t: any, idx: number) => normalizeEngineTask(t, idx));
            } else {
              // Check timetable_tasks table in Supabase (from Timetable Builder)
              const { data: dbTasks } = await supabase
                .from('timetable_tasks')
                .select('*')
                .eq('user_id', uid)
                .order('order_index');
              if (dbTasks && dbTasks.length > 0) {
                loaded = dbTasks.map((t: any, idx: number) => normalizeEngineTask(t, idx));
              }
            }

            if (!loaded || loaded.length === 0) {
              loaded = getStoredTimetableTasks(uid, progressionState?.displayName, undefined, progressionState?.userTrack);
            }

            if (loaded && loaded.length > 0) {
              setSchedule(loaded);
              localStorage.setItem(`quantum_timetable_${uid}`, JSON.stringify(loaded));
            }
          } catch (e) {
            console.warn("[EngineCard] Profile timetable fetch fallback:", e);
            const localTasks = getStoredTimetableTasks(uid, progressionState?.displayName, undefined, progressionState?.userTrack);
            if (localTasks.length > 0) {
              setSchedule(localTasks);
            }
          }
        } else {
          const localTasks = getStoredTimetableTasks(uid, progressionState?.displayName, progressionState?.settings?.timetable, progressionState?.userTrack);
          if (localTasks.length > 0) {
            setSchedule(localTasks);
          }
        }
        
        try {
          console.log("[EngineCard] Loading executions for user:", uid, "date:", todayStr);
          const resetEpoch = fetchedProfileSettings?.resetEpoch || progressionState?.settings?.resetEpoch || null;
          let execs: string[] = [];
          
          let execQuery = supabase
            .from('executions')
            .select('task_id, executed_at')
            .eq('user_id', uid)
            .eq('date_string', todayStr);
          if (resetEpoch) execQuery = execQuery.gte('executed_at', resetEpoch);
          const { data: execData, error: execError } = await execQuery;

          if (execError) {
            console.error("[EngineCard] Supabase executions fetch failed:", execError);
          } else if (execData) {
            execs = execData.map((d: any) => String(d.task_id));
          }

          let compQuery = supabase
            .from('daily_completions')
            .select('task_id, completed_at')
            .eq('user_id', uid)
            .eq('date', todayStr)
            .eq('completed', true);
          if (resetEpoch) compQuery = compQuery.gte('completed_at', resetEpoch);
          const { data: compData, error: compError } = await compQuery;

          if (compError) {
            console.error("[EngineCard] Supabase daily_completions fetch failed:", compError);
          } else if (compData) {
            const compIds = compData.map(d => String(d.task_id));
            execs = Array.from(new Set([...execs, ...compIds]));
          }

          if (execs.length > 0) {
            console.log("[EngineCard] Loaded merged executions:", execs);
            setExecutedTaskIds(execs);
          } else {
            const execStr = localStorage.getItem(`quantum_exec_${uid}_${todayStr}`);
            console.log("[EngineCard] Loaded executions fallback from local storage:", execStr);
            if (execStr) setExecutedTaskIds(JSON.parse(execStr));
          }
        } catch (e) {
          console.error("Supabase sync failed, falling back to local:", e);
          const execStr = localStorage.getItem(`quantum_exec_${uid}_${todayStr}`);
          if (execStr) setExecutedTaskIds(JSON.parse(execStr));
        }
      } else {
        const execStr = localStorage.getItem(`quantum_exec_${uid}_${todayStr}`);
        if (execStr) setExecutedTaskIds(JSON.parse(execStr));
      }
      
      // Load skips scoped to uid
      let skipsList: SkipRecord[] = [];
      try {
        if (supabase) {
          const { data: profileData } = await supabase.from('profiles').select('settings').eq('id', uid).single();
          const currentDbSettings = profileData?.settings || {};
          if (Array.isArray(currentDbSettings.skips)) {
            skipsList = currentDbSettings.skips;
            localStorage.setItem(`quantum_skips_${uid}`, JSON.stringify(skipsList));
          } else {
            const skipsStr = localStorage.getItem(`quantum_skips_${uid}`);
            if (skipsStr) {
              const parsed = JSON.parse(skipsStr);
              if (Array.isArray(parsed)) skipsList = parsed;
            }
          }
        } else {
          const skipsStr = localStorage.getItem(`quantum_skips_${uid}`);
          if (skipsStr) {
            const parsed = JSON.parse(skipsStr);
            if (Array.isArray(parsed)) skipsList = parsed;
          }
        }
      } catch (e) {
        const skipsStr = localStorage.getItem(`quantum_skips_${uid}`);
        if (skipsStr) {
          try {
            const parsed = JSON.parse(skipsStr);
            if (Array.isArray(parsed)) skipsList = parsed;
          } catch {}
        }
      }
      if (Array.isArray(skipsList) && skipsList.some(s => s && s.date === todayStr)) {
        setIsSkippedToday(true);
      }

      // Fallback if no uid
      if (uid === 'default') {
        const fallbackTasks = getStoredTimetableTasks(null, progressionState?.displayName, progressionState?.settings?.timetable, progressionState?.userTrack);
        if (fallbackTasks.length > 0) {
          setSchedule(fallbackTasks);
        }
      }

      // Restore active session from Supabase cloud first (survives deploys/devices), then localStorage
      const activeSessionKey = `quantum_active_session_${uid}`;
      const cloudActiveSession = fetchedProfileSettings?.activeFocusSession || progressionState?.settings?.activeFocusSession;
      const savedSessionStr = localStorage.getItem(activeSessionKey) || (!isAuthenticatedUid(uid) ? localStorage.getItem('quantum_active_session_default') : null);
      let savedSessionObj: any = null;
      if (cloudActiveSession && cloudActiveSession.startTime && !endedSessionStartsRef.current.has(cloudActiveSession.startTime)) {
        savedSessionObj = cloudActiveSession;
        hydratedCloudSessionStartRef.current = cloudActiveSession.startTime;
        try { localStorage.setItem(activeSessionKey, JSON.stringify(cloudActiveSession)); } catch {}
      } else if (savedSessionStr) {
        try {
          const parsedSaved = JSON.parse(savedSessionStr);
          if (parsedSaved?.startTime && !endedSessionStartsRef.current.has(parsedSaved.startTime)) {
            savedSessionObj = parsedSaved;
          }
        } catch {}
      }
      if (savedSessionObj) {
        try {
          const savedSession = savedSessionObj;
          const sessionStartDate = savedSession.date;
          const currentTasks = schedule.length > 0
            ? schedule
            : getStoredTimetableTasks(uid, progressionState?.displayName, progressionState?.settings?.timetable, progressionState?.userTrack);
          const matchingTask = currentTasks.find(t =>
            String(t.id) === String(savedSession.taskId) ||
            (t.title && savedSession.taskTitle && t.title.trim().toLowerCase() === savedSession.taskTitle.trim().toLowerCase())
          );
          const tStart = (matchingTask as any)?.start || (matchingTask as any)?.timeStart || savedSession.start;
          const tEnd = (matchingTask as any)?.end || (matchingTask as any)?.timeEnd || savedSession.end;

          const isOvernight = tStart && tEnd && (() => {
            const [sH, sM] = tStart.split(':').map(Number);
            const [eH, eM] = tEnd.split(':').map(Number);
            return (eH * 60 + eM) <= (sH * 60 + sM);
          })();

          // Check if yesterday's overnight session is STILL running this morning before end time
          const nowDate = new Date();
          const stillActiveOvernight = sessionStartDate !== todayStr && isOvernight && !hasTaskEnded(nowDate, tStart, tEnd) &&
            (Date.now() - new Date(savedSession.startTime).getTime()) < 18 * 3600 * 1000;

          if (sessionStartDate === todayStr || stillActiveOvernight) {
            const elapsed = Math.floor((Date.now() - new Date(savedSession.startTime).getTime()) / 1000);
            const restoredStartMs = new Date(savedSession.startTime).getTime();
            const restoredPlannedMins = Number(
              savedSession.plannedDurationMins ||
              calculateScheduledDuration(tStart, tEnd, Number((matchingTask as any)?.duration_minutes || 45))
            );
            const restoredEndAtMs = Number(
              savedSession.scheduledEndAtMs ||
              computeCanonicalScheduledEndMs(restoredStartMs, tStart, tEnd, restoredPlannedMins)
            );
            const resolvedStartStr = tStart || 'Focus';
            const resolvedEndStr = tEnd || `${restoredPlannedMins}m`;

            isSessionActiveRef.current = true;
            sessionStartTimeRef.current = savedSession.startTime;
            sessionTaskIdRef.current = savedSession.taskId;
            sessionTaskTitleRef.current = savedSession.taskTitle || '';
            elapsedSecondsRef.current = elapsed > 0 ? elapsed : 0;
            setIsSessionActive(true);
            setSessionStartTime(savedSession.startTime);
            setSessionTaskId(savedSession.taskId);
            setSessionTaskTitle(savedSession.taskTitle || '');
            setSessionMeta({
              sessionId: String(savedSession.sessionId || `sess-${restoredStartMs}`),
              start: resolvedStartStr,
              end: resolvedEndStr,
              scheduledEndAtMs: restoredEndAtMs,
              plannedDurationMins: restoredPlannedMins,
              pillar: (matchingTask as any)?.pillar || savedSession.pillar || 'Mind',
              task_target: (matchingTask as any)?.task_target || savedSession.task_target || 'Medium',
            });
            setElapsedSeconds(elapsed > 0 ? elapsed : 0);
          } else if (savedSession.startTime) {
            // Yesterday's session (e.g. Sleep Protocol triggered last night!) ended before morning -> auto-reconcile instead of erasing!
            const schedDur = calculateScheduledDuration(tStart, tEnd, Number((matchingTask as any)?.duration_minutes || 60));
            const blockEndMs = getScheduledBlockEndTimestamp(savedSession.startTime, tStart, tEnd, schedDur);
            const effEndMs = Math.min(Date.now(), blockEndMs);
            const realElapsed = Math.max(60, Math.min(schedDur * 60, Math.floor((effEndMs - new Date(savedSession.startTime).getTime()) / 1000)));
            await autoCompletePreviousTaskRef.current(
              savedSession.taskId,
              savedSession.startTime,
              realElapsed,
              savedSession
            );
          } else {
            localStorage.removeItem(activeSessionKey);
          }
        } catch (e) {
          console.error("Failed to restore active session", e);
        }
      }
    };

    loadExecutions().finally(() => setLoading(false));
  }, []);

  const syncCompletionArtifacts = async (
    task: Task,
    activeUid: string,
    logDateStr: string,
    todayStr: string,
    durationSpent: number,
    xpAwardedForLog: number,
    setExecutedIdsOnToday: boolean
  ) => {
    // If this was a Sleep / Circadian Recovery protocol, sync sleep hours into Bio-Telemetry & Health Ledger
    if (/sleep|circadian|nap|rest protocol|pre-sleep/i.test(task.title || '') && durationSpent >= 30) {
      try {
        const loggedHours = Math.min(12, Math.max(0.5, Number((durationSpent / 60).toFixed(1))));
        const bioDisplayUid = isAuthenticatedUid(activeUid) ? activeUid : (progressionState?.displayName || 'operator');
        const bioKey = `quantum_pulse_bio_${bioDisplayUid}_${todayStr}`;
        const existingBioRaw = localStorage.getItem(bioKey);
        const existingBio = existingBioRaw ? JSON.parse(existingBioRaw) : {};
        const nextBio = {
          weightKg: existingBio.weightKg ?? 0,
          waterLiters: existingBio.waterLiters ?? 0,
          sleepHours: loggedHours,
          dailyWin: existingBio.dailyWin || '',
          tomorrowPriority: existingBio.tomorrowPriority || ''
        };
        localStorage.setItem(bioKey, JSON.stringify(nextBio));
        if (!isAuthenticatedUid(activeUid)) {
          localStorage.setItem(`quantum_pulse_bio_default_${todayStr}`, JSON.stringify(nextBio));
        }

        const ledgerKey = `quantum_health_ledger_${bioDisplayUid}`;
        const existingLedger = JSON.parse(localStorage.getItem(ledgerKey) || '[]');
        const sleepLog = {
          id: `b-sleep-${Date.now()}`,
          title: `${task.title} (${(task as any).start || ''}–${(task as any).end || ''})`,
          category: 'sleep',
          value: loggedHours,
          unit: 'hrs',
          notes: 'Auto-synced from Engine Sleep Protocol',
          date: todayStr,
          xpAwarded: xpAwardedForLog,
        };
        const nextLedger = [sleepLog, ...(Array.isArray(existingLedger) ? existingLedger : [])];
        localStorage.setItem(ledgerKey, JSON.stringify(nextLedger));

        const pendingSleepPayload = {
          date: todayStr,
          taskTitle: task.title,
          detectedHours: loggedHours,
          wakeTimeIso: new Date().toISOString(),
          confirmed: false,
        };
        localStorage.setItem(`quantum_pending_sleep_confirm_${bioDisplayUid}`, JSON.stringify(pendingSleepPayload));
        if (!isAuthenticatedUid(activeUid)) {
          localStorage.setItem('quantum_pending_sleep_confirm_default', JSON.stringify(pendingSleepPayload));
        }

        window.dispatchEvent(new CustomEvent('quantum_bio_updated', { detail: nextBio }));
        window.dispatchEvent(new CustomEvent('quantum_health_ledger_updated', { detail: nextLedger }));
        window.dispatchEvent(new CustomEvent('quantum_sleep_confirm_needed', { detail: pendingSleepPayload }));
        syncHabitFromExternal(bioDisplayUid, /sleep|circadian|rest/i, todayStr);
      } catch {}
    } else if ((task as any).pillar === 'Health' && durationSpent >= 15) {
      syncHabitFromExternal(
        progressionState?.displayName || 'operator',
        /workout|strength|mobility|gym|run|pushup|cardio|movement/i,
        logDateStr,
        'Health'
      );
    }

    const storageKey = `quantum_exec_${activeUid}_${logDateStr}`;
    let baseExecIds: Array<string | number> = [];
    if (logDateStr === todayStr) {
      baseExecIds = executedTaskIds;
    } else {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) baseExecIds = JSON.parse(raw);
      } catch {}
    }
    const updated = Array.from(new Set([...(Array.isArray(baseExecIds) ? baseExecIds : []), task.id]));
    if (setExecutedIdsOnToday && logDateStr === todayStr) {
      setExecutedTaskIds(updated);
    }

    localStorage.setItem(storageKey, JSON.stringify(updated));
    if (!isAuthenticatedUid(activeUid)) {
      localStorage.setItem(`quantum_exec_${logDateStr}`, JSON.stringify(updated));
      localStorage.setItem(`quantum_exec_default_${logDateStr}`, JSON.stringify(updated));
    }

    // Also sync to quantum_daily_completions_* used by useTimetable & CommandDeck
    try {
      const compKey = `quantum_daily_completions_${activeUid}_${logDateStr}`;
      const existingCompStr = localStorage.getItem(compKey);
      let compList: any[] = [];
      if (existingCompStr) {
        try { compList = JSON.parse(existingCompStr); } catch {}
      }
      const stringId = String(task.id);
      const existingIdx = compList.findIndex(c => String(c.task_id) === stringId);
      const compObj = {
        id: `comp-${stringId}-${Date.now()}`,
        task_id: stringId,
        date: logDateStr,
        completed: true,
        completed_at: new Date().toISOString()
      };
      if (existingIdx >= 0) {
        compList[existingIdx] = compObj;
      } else {
        compList.push(compObj);
      }
      localStorage.setItem(compKey, JSON.stringify(compList));
      if (!isAuthenticatedUid(activeUid)) {
        localStorage.setItem(`quantum_daily_completions_${logDateStr}`, JSON.stringify(compList));
        localStorage.setItem(`quantum_daily_completions_default_${logDateStr}`, JSON.stringify(compList));
      }

      // Also sync to timeline completions
      const timelineKey = `quantum_pulse_timeline_completions_${activeUid}`;
      const existingTimeline = localStorage.getItem(timelineKey);
      let timelineMap: Record<string, string[]> = {};
      if (existingTimeline) {
        try { timelineMap = JSON.parse(existingTimeline); } catch {}
      }
      const curDates = timelineMap[stringId] || timelineMap[`tb-${stringId}`] || [];
      const updatedDates = Array.from(new Set([...curDates, logDateStr]));
      timelineMap[stringId] = updatedDates;
      timelineMap[`tb-${stringId}`] = updatedDates;
      localStorage.setItem(timelineKey, JSON.stringify(timelineMap));
      if (!isAuthenticatedUid(activeUid)) {
        localStorage.setItem(`quantum_pulse_timeline_completions_default`, JSON.stringify(timelineMap));
      }
    } catch (e) {}

    window.dispatchEvent(new CustomEvent('quantum_timetable_updated'));
    window.dispatchEvent(new CustomEvent('quantum_daily_target_updated'));
  };

  const autoCompletePreviousTask = async (
    prevTaskId: string | number,
    prevSessionStartTime: string,
    prevElapsedSeconds: number,
    savedSessionMeta?: any
  ) => {
    const activeSchedule = schedule.length > 0
      ? schedule
      : getStoredTimetableTasks(userId || 'default', progressionState?.displayName, progressionState?.settings?.timetable, progressionState?.userTrack);
    const foundTask = activeSchedule.find(t => 
      String(t.id) === String(prevTaskId) ||
      (t.title && (savedSessionMeta?.taskTitle || sessionTaskTitleRef.current) &&
        t.title.trim().toLowerCase() === (savedSessionMeta?.taskTitle || sessionTaskTitleRef.current).trim().toLowerCase())
    );

    const prevTask: Task = foundTask || ({
      id: prevTaskId as any,
      title: savedSessionMeta?.taskTitle || sessionTaskTitleRef.current || 'Previous Task',
      start: savedSessionMeta?.start || '22:00',
      end: savedSessionMeta?.end || '06:00',
      task_target: savedSessionMeta?.task_target || 'High',
      pillar: savedSessionMeta?.pillar || (/sleep|rest|nap|recovery|health|gym/i.test(savedSessionMeta?.taskTitle || '') ? 'Health' : 'Mind')
    } as any);

    const logDateStr = savedSessionMeta?.date || getTodayString();

    let maxAssignedXp = 60;
    const tTarget = (prevTask as any).task_target;
    if (tTarget === 'High') maxAssignedXp = 100;
    else if (tTarget === 'Medium') maxAssignedXp = 60;
    else if (tTarget === 'Low') maxAssignedXp = 40;

    const tStart = (prevTask as any).start || (prevTask as any).timeStart;
    const tEnd = (prevTask as any).end || (prevTask as any).timeEnd;
    const scheduledDuration = calculateScheduledDuration(tStart, tEnd, Number((prevTask as any).duration_minutes || (prevTask as any).duration || 45));
    const durationSpent = Math.max(1, Math.min(scheduledDuration, Math.round(prevElapsedSeconds / 60)));

    const sessionDateObj = savedSessionMeta?.startTime ? new Date(savedSessionMeta.startTime) : new Date();
    const todayDow = sessionDateObj.getDay();
    const isWknd = todayDow === 0 || todayDow === 6;
    const xpCalc = computeProportionalTaskXp(
      maxAssignedXp,
      durationSpent,
      scheduledDuration,
      isWknd && followWeekendTimetable
    );
    const { baseEarnedXp, weekendBonus, totalXp: claimInputXp, pct: timePct } = xpCalc;

    audio.playSuccess();

    const { awarded, xpEarned } = await claimTimetableTaskXp(
      String(prevTask.id),
      (prevTask as any).pillar || 'Mind',
      `Routine Task: ${prevTask.title}`,
      claimInputXp,
      logDateStr
    );

    const todayStr = getTodayString();
    let activeUid = userId || 'default';
    if (supabase && activeUid === 'default') {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) activeUid = session.user.id;
    }

    if (awarded) {
      const parts = [`Time: ${durationSpent}/${scheduledDuration}m (${timePct}%)`, `Base: ${baseEarnedXp}/${maxAssignedXp} XP`];
      if (weekendBonus > 0) parts.push(`Weekend 2x: +${weekendBonus} XP`);

      import('react-hot-toast').then(({ default: toast }) => {
        toast.success(`🎉 ${prevTask.title} Complete! +${xpEarned} XP (${parts.join(' | ')})`, {
          duration: 6000,
        });
      });

      notifier.send(
        "Protocol Completed",
        `+${xpEarned} XP earned for ${prevTask.title}! (${parts.join(' | ')})`,
        { tag: 'task-complete', playSound: true, vibrate: true }
      );
    }

    const logEntry = {
      id: buildExecutionLogId('block', prevTask.id, logDateStr, prevSessionStartTime),
      task_id: String(prevTask.id),
      title: prevTask.title,
      pillar: (prevTask as any).pillar || 'Mind',
      scheduled_start: prevTask.start,
      scheduled_end: prevTask.end,
      scheduled_duration: scheduledDuration,
      started_at: prevSessionStartTime,
      ended_at: new Date().toISOString(),
      duration_spent: durationSpent,
      status: 'completed',
      reason: logDateStr !== todayStr ? 'Reconciled overnight / previous day session' : 'Auto-completed on schedule transition',
      xp_base: baseEarnedXp,
      xp_max_assigned: maxAssignedXp,
      xp_earned: awarded ? xpEarned : 0,
      date: logDateStr
    };

    await appendExecutionLog(logEntry);
    await syncCompletionArtifacts(prevTask, activeUid, logDateStr, todayStr, durationSpent, awarded ? xpEarned : 0, true);

    // Mirror completion strictly to authenticated user's local storage keys
    try {
      const stringId = String(prevTask.id);
      const normId = normalizeExecutionTaskId(stringId);
      const extraOwners = isAuthenticatedUid(activeUid)
        ? [activeUid]
        : Array.from(new Set([activeUid, progressionState?.displayName || 'operator', 'default'].filter(Boolean)));
      for (const owner of extraOwners) {
        const tlKey = `quantum_pulse_timeline_completions_${owner}`;
        const tlRaw = localStorage.getItem(tlKey);
        const tlMap: Record<string, string[]> = tlRaw ? JSON.parse(tlRaw) : {};
        for (const k of Array.from(new Set([stringId, `tb-${normId}`, normId].filter(Boolean)))) {
          const prevDates = Array.isArray(tlMap[k]) ? tlMap[k] : [];
          if (!prevDates.includes(logDateStr)) tlMap[k] = [...prevDates, logDateStr];
        }
        localStorage.setItem(tlKey, JSON.stringify(tlMap));

        const compKey = `quantum_daily_completions_${owner}_${logDateStr}`;
        const compRaw = localStorage.getItem(compKey);
        const compList: string[] = compRaw ? JSON.parse(compRaw) : [];
        for (const idVal of [stringId, `tb-${normId}`, normId, prevTask.title]) {
          if (idVal && !compList.map(String).includes(String(idVal))) compList.push(String(idVal));
        }
        localStorage.setItem(compKey, JSON.stringify(compList));
      }
      window.dispatchEvent(new CustomEvent('quantum_timetable_updated'));
      window.dispatchEvent(new CustomEvent('quantum_daily_target_updated'));
    } catch {}

    const activeSessionKey = `quantum_active_session_${activeUid}`;
    localStorage.removeItem(activeSessionKey);
    if (!isAuthenticatedUid(activeUid)) {
      localStorage.removeItem(`quantum_active_session_default`);
    }
    void updateProfile({ settings: { activeFocusSession: null } });

    setIsSessionActive(false);
    setSessionStartTime(null);
    setSessionTaskId(null);
    setSessionTaskTitle('');
    setElapsedSeconds(0);

    if (supabase && activeUid !== 'default') {
      const payload: any = {
        task_id: String(prevTask.id),
        date_string: logDateStr,
        user_id: activeUid
      };
      await supabase.from('executions').insert([payload]);

      try {
        await supabase.from('daily_completions').upsert([{
          user_id: activeUid,
          date: logDateStr,
          task_id: String(prevTask.id),
          completed: true,
          completed_at: new Date().toISOString()
        }], { onConflict: 'user_id,date,task_id' });
      } catch (e) {
        console.error("Failed to sync to daily_completions:", e);
      }
    }

    setShowCheckmark(true);
    setTimeout(() => setShowCheckmark(false), 2000);
  };

  const runLockedAutoComplete = useCallback(async (
    prevTaskId: string | number,
    prevSessionStartTime: string,
    durationSeconds: number,
    restoredSessionObj?: any
  ) => {
    if (isProgressionLoadingRef.current) return;
    const owner = userId || 'default';
    const normId = normalizeExecutionTaskId(prevTaskId);
    const lockKey = `${owner}:${normId}:${prevSessionStartTime}`;
    if (isAutoCompletingRef.current || inFlightSessionCompletions.has(lockKey)) {
      return;
    }

    isAutoCompletingRef.current = true;
    inFlightSessionCompletions.add(lockKey);
    if (prevSessionStartTime) endedSessionStartsRef.current.add(prevSessionStartTime);
    // Clear active refs & session storage synchronously BEFORE any await so 1s timer & focus hooks cannot re-fire
    isSessionActiveRef.current = false;
    sessionTaskIdRef.current = null;
    sessionStartTimeRef.current = null;
    sessionTaskTitleRef.current = '';
    elapsedSecondsRef.current = 0;
    setIsSessionActive(false);
    setSessionStartTime(null);
    setSessionTaskId(null);
    setSessionTaskTitle('');
    setElapsedSeconds(0);
    setManualTaskOverride(null);
    try {
      localStorage.removeItem(`quantum_active_session_${owner}`);
      if (!isAuthenticatedUid(owner)) {
        localStorage.removeItem('quantum_active_session_default');
      }
      void updateProfile({ settings: { activeFocusSession: null } });
    } catch {}

    try {
      await autoCompletePreviousTask(prevTaskId, prevSessionStartTime, durationSeconds, restoredSessionObj);
    } finally {
      isAutoCompletingRef.current = false;
      inFlightSessionCompletions.delete(lockKey);
    }
  }, [autoCompletePreviousTask, userId]);

  const autoCompletePreviousTaskRef = useRef(runLockedAutoComplete);
  useEffect(() => {
    autoCompletePreviousTaskRef.current = runLockedAutoComplete;
  }, [runLockedAutoComplete]);


  // Time loop
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setCurrentTime(now);
      if (isProgressionLoadingRef.current || loading) return;
      const todayDow = now.getDay();
      const isWknd = todayDow === 0 || todayDow === 6;
      const skipBehindCheck = (isWknd && !followWeekendTimetable) || energyMode === 'survival';

      // 1. Auto-complete active task ONLY if not manually started in Free Time and End Modal is not open
      if (isSessionActiveRef.current && sessionTaskIdRef.current && !showEndModalRef.current && !manualTaskOverride) {
        const sessionTask = schedule.find(t => 
          normalizeExecutionTaskId(t.id) === normalizeExecutionTaskId(sessionTaskIdRef.current) ||
          (t.title && sessionTaskTitleRef.current && t.title.trim().toLowerCase() === sessionTaskTitleRef.current.trim().toLowerCase())
        );

        if (sessionTask) {
          const tStart = (sessionTask as any).start || (sessionTask as any).timeStart;
          const tEnd = (sessionTask as any).end || (sessionTask as any).timeEnd;
          if (tEnd && !isTimeInRange(now, tStart, tEnd) && hasTaskEnded(now, tStart, tEnd)) {
            const sessStartMs = sessionStartTimeRef.current ? new Date(sessionStartTimeRef.current).getTime() : 0;
            const blockEndMs = getScheduledBlockEndTimestamp(sessionStartTimeRef.current || now.toISOString(), tStart, tEnd, 45);
            if (sessStartMs > 0 && now.getTime() >= blockEndMs) {
              console.log("[EngineCard] Active focus task ended. Submitting automatically:", sessionTask.title);
              autoCompletePreviousTaskRef.current(sessionTaskIdRef.current, sessionStartTimeRef.current || new Date().toISOString(), elapsedSecondsRef.current);
            }
          }
        }
      }

      // Find active task
      const hasSpecificDayTasks = schedule.some(t => {
        const d = (t as any).dayOfWeek !== undefined ? (t as any).dayOfWeek : (t as any).day_of_week;
        return d !== undefined && d !== null && d !== -1;
      });

      const current = schedule.find(t => {
        const tDow = (t as any).dayOfWeek !== undefined ? (t as any).dayOfWeek : (t as any).day_of_week;
        if (hasSpecificDayTasks && tDow !== undefined && tDow !== null && tDow !== -1 && tDow !== todayDow) {
          return false;
        }

        const tStart = (t as any).start || (t as any).timeStart;
        const tEnd = (t as any).end || (t as any).timeEnd;
        if (!tStart || !tEnd) return false;
        return isTimeInRange(now, tStart, tEnd);
      });

      if (current) {
        const isCurrentCompleted = executedTaskIds.some(id => String(id) === String(current.id));
        if (isCurrentCompleted) {
          setActiveTask(prev => (prev === null ? prev : null));
          setSystemState(prev => (prev === 'optimal' ? prev : 'optimal'));
        } else {
          setActiveTask(prev => (prev && String(prev.id) === String(current.id) && prev.start === current.start && prev.end === current.end ? prev : current));
          
          // 2. Auto-transition only when a genuinely DIFFERENT scheduled task starts
          if (
            isSessionActiveRef.current &&
            sessionTaskIdRef.current &&
            !showEndModalRef.current &&
            !manualTaskOverride &&
            normalizeExecutionTaskId(current.id) !== normalizeExecutionTaskId(sessionTaskIdRef.current)
          ) {
            const isTitleDiff = !current.title || !sessionTaskTitleRef.current || current.title.trim().toLowerCase() !== sessionTaskTitleRef.current.trim().toLowerCase();
            if (isTitleDiff) {
              console.log("[EngineCard] New task started while focusing on a different task. Submitting automatically:", sessionTaskTitleRef.current);
              autoCompletePreviousTaskRef.current(sessionTaskIdRef.current, sessionStartTimeRef.current || new Date().toISOString(), elapsedSecondsRef.current);
            }
          }
          if (skipBehindCheck) {
            setSystemState('optimal');
          } else {
            const previousTasks = schedule.filter(t => {
               const tDow = (t as any).dayOfWeek !== undefined ? (t as any).dayOfWeek : (t as any).day_of_week;
               if (tDow !== undefined && tDow !== null && tDow !== -1 && tDow !== todayDow) return false;

               const tS = (t as any).start || (t as any).timeStart;
               const tE = (t as any).end || (t as any).timeEnd;
               return tE ? hasTaskEnded(now, tS, tE) : false;
            });
            const missedPrevious = previousTasks.some(t => !executedTaskIds.some(id => String(id) === String(t.id)));
            setSystemState(missedPrevious ? 'behind' : 'optimal');
          }
        }
      } else {
        setActiveTask(prev => (prev === null ? prev : null));
        if (skipBehindCheck) {
          setSystemState('idle');
        } else {
          const previousTasks = schedule.filter(t => {
               const tDow = (t as any).dayOfWeek !== undefined ? (t as any).dayOfWeek : (t as any).day_of_week;
               if (tDow !== undefined && tDow !== null && tDow !== -1 && tDow !== todayDow) return false;

               const tS = (t as any).start || (t as any).timeStart;
               const tE = (t as any).end || (t as any).timeEnd;
               return tE ? hasTaskEnded(now, tS, tE) : false;
          });
          const missedPrevious = previousTasks.some(t => !executedTaskIds.some(id => String(id) === String(t.id)));
          setSystemState(missedPrevious ? 'behind' : 'idle');
        }
      }

    }, 1000);
    return () => clearInterval(timer);
  }, [executedTaskIds, schedule, followWeekendTimetable, energyMode, manualTaskOverride, loading]);

  // Clear Engine runtime state immediately if user triggers Clean Reset to Level 1
  const resetEpoch = progressionState?.settings?.resetEpoch;
  useEffect(() => {
    if (!resetEpoch) return;
    if (sessionStartTimeRef.current) {
      endedSessionStartsRef.current.add(sessionStartTimeRef.current);
    }
    isSessionActiveRef.current = false;
    sessionTaskIdRef.current = null;
    sessionStartTimeRef.current = null;
    sessionTaskTitleRef.current = '';
    elapsedSecondsRef.current = 0;
    setIsSessionActive(false);
    setSessionStartTime(null);
    setSessionTaskId(null);
    setSessionTaskTitle('');
    setElapsedSeconds(0);
    setShowEndModal(false);
    setManualTaskOverride(null);
    setIsSkippedToday(false);
    setExecutedTaskIds([]);
  }, [resetEpoch]);

  const settingsFollow = progressionState?.settings?.followWeekendTimetable;
  useEffect(() => {
    if (settingsFollow !== undefined) {
      setFollowWeekendTimetable(settingsFollow);
    }
  }, [settingsFollow]);

  // Background Session Reconciliation on Tab Focus / App Re-open
  const checkAndReconcileActiveSession = useCallback(async () => {
    if (progressionLoading || isReconcilingRef.current || isAutoCompletingRef.current) return;
    isReconcilingRef.current = true;
    try {
      const todayStr = getTodayString();
      let uid: string = userId || 'default';
      if (supabase && uid === 'default') {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) uid = session.user.id;
      }

      const candidateKeys = isAuthenticatedUid(uid)
        ? [`quantum_active_session_${uid}`]
        : Array.from(new Set([
            `quantum_active_session_${uid}`,
            'quantum_active_session_default'
          ]));
      let activeSessionKey = candidateKeys[0];
      let savedSessionStr: string | null = null;
      const cloudActiveSession = progressionState?.settings?.activeFocusSession;
      if (cloudActiveSession && cloudActiveSession.startTime) {
        savedSessionStr = JSON.stringify(cloudActiveSession);
      } else {
        for (const k of candidateKeys) {
          const val = localStorage.getItem(k);
          if (val) {
            activeSessionKey = k;
            savedSessionStr = val;
            break;
          }
        }
      }
      if (!savedSessionStr) return;

      const savedSession = JSON.parse(savedSessionStr);
      const sessionStartDate = savedSession.date;

      const activeSchedule = schedule.length > 0
        ? schedule
        : getStoredTimetableTasks(uid, progressionState?.displayName, progressionState?.settings?.timetable, progressionState?.userTrack);
      const matchingTask = activeSchedule.find(t =>
        String(t.id) === String(savedSession.taskId) ||
        (t.title && savedSession.taskTitle && t.title.trim().toLowerCase() === savedSession.taskTitle.trim().toLowerCase())
      );

      const tStartStr = (matchingTask as any)?.start || (matchingTask as any)?.timeStart || savedSession.start;
      const tEndStr = (matchingTask as any)?.end || (matchingTask as any)?.timeEnd || savedSession.end;
      const now = new Date();

      const isOvernight = tStartStr && tEndStr && (() => {
        const [sH, sM] = tStartStr.split(':').map(Number);
        const [eH, eM] = tEndStr.split(':').map(Number);
        return (eH * 60 + eM) <= (sH * 60 + sM);
      })();

      const hasEndedSession = sessionStartDate !== todayStr
        ? (!isOvernight || hasTaskEnded(now, tStartStr, tEndStr) || (savedSession.startTime ? (Date.now() - new Date(savedSession.startTime).getTime()) >= 18 * 3600 * 1000 : true))
        : Boolean(tEndStr && hasTaskEnded(now, tStartStr, tEndStr));

      if (hasEndedSession && savedSession.startTime && !endedSessionStartsRef.current.has(savedSession.startTime)) {
        console.log("[EngineCard] Active session ended in background. Auto-completing:", savedSession.taskTitle);
        const schedDur = calculateScheduledDuration(tStartStr, tEndStr, Number((matchingTask as any)?.duration_minutes || 60));
        const blockEndMs = getScheduledBlockEndTimestamp(savedSession.startTime, tStartStr, tEndStr, schedDur);
        const effEndMs = Math.min(Date.now(), blockEndMs);
        const rawElapsed = Math.floor((effEndMs - new Date(savedSession.startTime).getTime()) / 1000);
        const cappedElapsedSeconds = Math.max(60, Math.min(schedDur * 60, rawElapsed));

        await autoCompletePreviousTaskRef.current(
          savedSession.taskId,
          savedSession.startTime,
          cappedElapsedSeconds,
          savedSession
        );
        
        notifier.send(
          "Protocol Completed (Background)",
          `Task '${savedSession.taskTitle || 'Scheduled Task'}' completed at ${tEndStr || 'end'}. Next protocol ready!`,
          { tag: 'background-complete', playSound: true, vibrate: true }
        );
      } else if (sessionStartDate !== todayStr && !savedSession.startTime) {
        localStorage.removeItem(activeSessionKey);
      }
    } catch (e) {
      console.error("Failed to reconcile active session", e);
    } finally {
      isReconcilingRef.current = false;
    }
  }, [userId, schedule, progressionLoading, progressionState?.displayName, progressionState?.settings?.timetable]);

  useEffect(() => {
    checkAndReconcileActiveSession();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkAndReconcileActiveSession();
      }
    };

    const handleExternalTimetableUpdate = () => {
      const todayStr = getTodayString();
      const owners = isAuthenticatedUid(userId)
        ? [userId]
        : Array.from(new Set([userId || 'default', progressionState?.displayName || 'operator', 'default'].filter(Boolean)));
      const merged: string[] = [];
      for (const owner of owners) {
        try {
          const raw = localStorage.getItem(`quantum_exec_${owner}_${todayStr}`);
          if (raw) {
            const list = JSON.parse(raw);
            if (Array.isArray(list)) merged.push(...list.map(String));
          }
          const compRaw = localStorage.getItem(`quantum_daily_completions_${owner}_${todayStr}`);
          if (compRaw) {
            const list = JSON.parse(compRaw);
            if (Array.isArray(list)) merged.push(...list.map(String));
          }
        } catch {}
      }
      if (merged.length > 0) {
        setExecutedTaskIds(prev => {
          const next = Array.from(new Set([...prev.map(String), ...merged]));
          return JSON.stringify(prev.map(String)) === JSON.stringify(next) ? prev : next;
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('quantum_timetable_updated', handleExternalTimetableUpdate);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('quantum_timetable_updated', handleExternalTimetableUpdate);
    };
  }, [checkAndReconcileActiveSession, userId, progressionState?.displayName]);


  const handleToggleWeekendFollow = async (val: boolean) => {
    audio.playClick();
    setFollowWeekendTimetable(val);
    const activeUid = userId || 'default';
    localStorage.setItem(`quantum_weekend_follow_${activeUid}`, val.toString());
    if (activeUid !== 'default' && supabase) {
      await updateProfile({
        settings: {
          ...(progressionState?.settings || {}),
          followWeekendTimetable: val
        }
      });
    }
  };

  // Session timer counting elapsed seconds
  useEffect(() => {
    let timerId: any = null;
    if (isSessionActive && sessionStartTime) {
      timerId = setInterval(() => {
        const secs = Math.floor((Date.now() - new Date(sessionStartTime).getTime()) / 1000);
        setElapsedSeconds(secs > 0 ? secs : 0);
      }, 1000);
    } else {
      setElapsedSeconds(0);
    }
    return () => {
      if (timerId) clearInterval(timerId);
    };
  }, [isSessionActive, sessionStartTime]);

  // Handle task change notifications
  useEffect(() => {
    if (activeTask) {
      const storedLast = localStorage.getItem(`quantum_last_notified_task_${userId}`);
      if (storedLast !== activeTask.id.toString()) {
        const start = parseTime(activeTask.start);
        const timeDiff = Math.abs(Date.now() - start.getTime());
        const isJustStarted = timeDiff <= 120000; // 2 minutes
        const wasTransition = storedLast && storedLast !== "";

        if (isJustStarted || wasTransition) {
          notifier.send(
            "Protocol Shift",
            `Commencing: ${activeTask.title}`
          );
        }
        localStorage.setItem(`quantum_last_notified_task_${userId}`, activeTask.id.toString());
      }
    }
  }, [activeTask, userId]);

  const todayForExec = getTodayString();
  const activeExecLogsToday = Array.isArray(progressionState?.settings?.execution_logs)
    ? progressionState.settings.execution_logs.filter((l: any) => l?.date === todayForExec && (l?.status === 'completed' || l?.status === 'left_midway'))
    : [];
  const isCompleted = activeTask
    ? executedTaskIds.some(id => {
        const sId = String(id);
        return (
          sId === String(activeTask.id) ||
          normalizeExecutionTaskId(sId) === normalizeExecutionTaskId(activeTask.id) ||
          normalizeExecutionTitle(sId) === normalizeExecutionTitle(activeTask.title)
        );
      }) || activeExecLogsToday.some((l: any) => {
        const nTask = normalizeExecutionTaskId(l.task_id);
        const nActive = normalizeExecutionTaskId(activeTask.id);
        return (nTask && nActive && nTask === nActive) || (l.title && normalizeExecutionTitle(l.title) === normalizeExecutionTitle(activeTask.title));
      })
    : false;

  // Reminders for starting the task
  useEffect(() => {
    if (!activeTask || isCompleted || isSessionActive) return;

    const checkReminders = () => {
      const todayStr = getTodayString();
      const start = parseTime(activeTask.start);
      const timeDiffMs = Date.now() - start.getTime();
      const diffMinutes = Math.floor(timeDiffMs / 60000);

      // Start reminder (only within the first 3 minutes of the task start)
      const startRemindedKey = `reminded_start_${activeTask.id}_${todayStr}`;
      if (timeDiffMs >= 0 && timeDiffMs <= 180000 && !localStorage.getItem(startRemindedKey)) {
        localStorage.setItem(startRemindedKey, 'true');
        
        toast('⏰ Scheduled Task Commenced: ' + activeTask.title + '. Start focus now!', {
          icon: '⚡',
          duration: 5000,
        });
        
        notifier.send(
          "Task Started",
          `Scheduled Task: ${activeTask.title} is ready. Start focus now!`
        );
      }

      // 10 minutes later reminder (only within the 10 to 13 minutes window)
      const tenMinRemindedKey = `reminded_10min_${activeTask.id}_${todayStr}`;
      if (diffMinutes >= 10 && diffMinutes <= 13 && !localStorage.getItem(tenMinRemindedKey)) {
        localStorage.setItem(tenMinRemindedKey, 'true');
        
        toast('⚠️ Reminder: ' + activeTask.title + ' has been scheduled for 10 minutes. Click "Start Focus" to begin!', {
          icon: '⏰',
          duration: 8000,
        });

        notifier.send(
          "Task Delayed",
          `10 minutes have passed since ${activeTask.title} was scheduled to start. Begin focusing now!`
        );
      }
    };

    // Run immediately and then every 5 seconds
    checkReminders();
    const interval = setInterval(checkReminders, 5000);

    return () => clearInterval(interval);
  }, [activeTask, isCompleted, isSessionActive]);

  // Sync cloud activeFocusSession across devices & deployments once per unique startTime (never resurrect ended sessions)
  useEffect(() => {
    if (progressionLoading || isSessionActive || isAutoCompletingRef.current) return;
    const cloudSession = progressionState?.settings?.activeFocusSession;
    if (!cloudSession || !cloudSession.startTime) return;
    if (endedSessionStartsRef.current.has(cloudSession.startTime)) return;
    if (hydratedCloudSessionStartRef.current === cloudSession.startTime) return;
    const todayStr = getTodayString();
    if (cloudSession.date !== todayStr) return;

    const alreadyDone = executedTaskIds.some(id =>
      normalizeExecutionTaskId(id) === normalizeExecutionTaskId(cloudSession.taskId)
    );
    if (alreadyDone) return;

    const matchedTask = schedule.find(t =>
      normalizeExecutionTaskId(t.id) === normalizeExecutionTaskId(cloudSession.taskId) ||
      (t.title && cloudSession.taskTitle && t.title.trim().toLowerCase() === cloudSession.taskTitle.trim().toLowerCase())
    );
    const tStart = (matchedTask as any)?.start || (matchedTask as any)?.timeStart || cloudSession.start;
    const tEnd = (matchedTask as any)?.end || (matchedTask as any)?.timeEnd || cloudSession.end;
    if (tEnd && hasTaskEnded(new Date(), tStart, tEnd)) return;

    hydratedCloudSessionStartRef.current = cloudSession.startTime;
    const elapsed = Math.max(0, Math.floor((Date.now() - new Date(cloudSession.startTime).getTime()) / 1000));
    const cloudStartMs = new Date(cloudSession.startTime).getTime();
    const cloudPlannedMins = Number(
      cloudSession.plannedDurationMins ||
      calculateScheduledDuration(tStart, tEnd, Number((matchedTask as any)?.duration_minutes || 45))
    );
    const cloudEndAtMs = Number(
      cloudSession.scheduledEndAtMs ||
      computeCanonicalScheduledEndMs(cloudStartMs, tStart, tEnd, cloudPlannedMins)
    );
    isSessionActiveRef.current = true;
    sessionStartTimeRef.current = cloudSession.startTime;
    sessionTaskIdRef.current = cloudSession.taskId;
    sessionTaskTitleRef.current = cloudSession.taskTitle || '';
    elapsedSecondsRef.current = elapsed;
    setIsSessionActive(true);
    setSessionStartTime(cloudSession.startTime);
    setSessionTaskId(cloudSession.taskId);
    setSessionTaskTitle(cloudSession.taskTitle || '');
    setSessionMeta({
      sessionId: String(cloudSession.sessionId || `sess-${cloudStartMs}`),
      start: tStart || 'Focus',
      end: tEnd || `${cloudPlannedMins}m`,
      scheduledEndAtMs: cloudEndAtMs,
      plannedDurationMins: cloudPlannedMins,
      pillar: (matchedTask as any)?.pillar || cloudSession.pillar || 'Mind',
      task_target: (matchedTask as any)?.task_target || cloudSession.task_target || 'Medium',
    });
    setElapsedSeconds(elapsed);
    try {
      const activeUid = progressionState?.userId || userId || 'default';
      localStorage.setItem(`quantum_active_session_${activeUid}`, JSON.stringify(cloudSession));
    } catch {}
  }, [progressionLoading, progressionState?.settings?.activeFocusSession, progressionState?.userId, schedule, isSessionActive, executedTaskIds, userId]);

  const handleStartSession = (taskOverride?: Task | null) => {
    audio.playClick();
    const now = new Date();
    const scheduledCandidate = taskOverride !== undefined ? taskOverride : activeTask;

    if (scheduledCandidate) {
      const eligibility = canStartScheduledBlock(
        {
          title: scheduledCandidate.title,
          start: (scheduledCandidate as any).start || (scheduledCandidate as any).timeStart,
          end: (scheduledCandidate as any).end || (scheduledCandidate as any).timeEnd,
        },
        now
      );
      if (!eligibility.allowed) {
        toast(eligibility.reason || `Up next at ${eligibility.startsAt}`, { icon: '⏳' });
        return;
      }
    }

    const fmtHHMM = (d: Date) =>
      `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const freeStartMs = now.getTime();
    const freeEndDate = new Date(freeStartMs + 45 * 60000);

    const target: Task = scheduledCandidate || {
      id: `bonus-focus-${getTodayString()}-${freeStartMs}`,
      start: fmtHHMM(now),
      end: fmtHHMM(freeEndDate),
      title: 'Free Focus Session',
      statusMsg: 'Unscheduled Deep Work...',
      pillar: 'Mind',
      task_target: 'Medium',
    };
    if (taskOverride === null || !activeTask) {
      setManualTaskOverride(target);
    }
    const startIso = now.toISOString();
    const tStartVal = (target as any).start || (target as any).timeStart || fmtHHMM(now);
    const tEndVal = (target as any).end || (target as any).timeEnd || fmtHHMM(freeEndDate);
    const plannedDurationMins = scheduledCandidate
      ? calculateScheduledDuration(tStartVal, tEndVal, Number((target as any).duration_minutes || (target as any).duration || 45))
      : 45;
    const scheduledEndAtMs = computeCanonicalScheduledEndMs(freeStartMs, tStartVal, tEndVal, plannedDurationMins);
    const sessionId = `sess-${freeStartMs}-${Math.random().toString(36).slice(2, 6)}`;

    const activeUid = progressionState?.userId || userId || 'default';
    const sessionPayload = {
      sessionId,
      taskId: target.id,
      taskTitle: target.title,
      start: tStartVal,
      end: tEndVal,
      scheduledEndAtMs,
      plannedDurationMins,
      pausedMs: 0,
      pillar: (target as any).pillar || 'Mind',
      task_target: (target as any).task_target || 'Medium',
      startTime: startIso,
      date: getTodayString()
    };
    endedSessionStartsRef.current.delete(startIso);
    hydratedCloudSessionStartRef.current = startIso;
    isSessionActiveRef.current = true;
    sessionStartTimeRef.current = startIso;
    sessionTaskIdRef.current = target.id;
    sessionTaskTitleRef.current = target.title;
    elapsedSecondsRef.current = 0;

    setSessionStartTime(startIso);
    setSessionTaskId(target.id);
    setSessionTaskTitle(target.title);
    setSessionMeta({
      sessionId,
      start: tStartVal,
      end: tEndVal,
      scheduledEndAtMs,
      plannedDurationMins,
      pillar: sessionPayload.pillar,
      task_target: sessionPayload.task_target,
    });
    setIsSessionActive(true);
    setElapsedSeconds(0);

    const activeSessionKey = `quantum_active_session_${activeUid}`;
    localStorage.setItem(activeSessionKey, JSON.stringify(sessionPayload));
    void updateProfile({ settings: { activeFocusSession: sessionPayload } });
  };

  const handleDiscardSession = async () => {
    audio.playClick();
    const activeStart = sessionStartTimeRef.current || sessionStartTime;
    if (activeStart) endedSessionStartsRef.current.add(activeStart);
    const activeUid = progressionState?.userId || userId || 'default';
    isSessionActiveRef.current = false;
    sessionTaskIdRef.current = null;
    sessionStartTimeRef.current = null;
    sessionTaskTitleRef.current = '';
    elapsedSecondsRef.current = 0;
    setIsSessionActive(false);
    setSessionStartTime(null);
    setSessionTaskId(null);
    setSessionTaskTitle('');
    setSessionMeta(null);
    setElapsedSeconds(0);
    setShowEndModal(false);
    setManualTaskOverride(null);
    setEndReason('');
    setEndError('');
    try {
      localStorage.removeItem(`quantum_active_session_${activeUid}`);
      if (!isAuthenticatedUid(activeUid)) localStorage.removeItem('quantum_active_session_default');
      await updateProfile({ settings: { activeFocusSession: null } });
    } catch {}
    toast('Focus timer cancelled.');
  };

  const handleComplete = async () => {
    const resolvedFromSchedule = schedule.find(t =>
      (sessionTaskIdRef.current && normalizeExecutionTaskId(t.id) === normalizeExecutionTaskId(sessionTaskIdRef.current)) ||
      (sessionTaskTitleRef.current && t.title && t.title.trim().toLowerCase() === sessionTaskTitleRef.current.trim().toLowerCase())
    );
    const targetTask: Task | null =
      activeTask ||
      manualTaskOverride ||
      resolvedFromSchedule ||
      (sessionTaskIdRef.current || sessionTaskId
        ? ({
            id: sessionTaskIdRef.current || sessionTaskId,
            title: sessionTaskTitleRef.current || sessionTaskTitle || 'Focus Session',
            start: sessionMeta?.start || '',
            end: sessionMeta?.end || '',
            duration_minutes: sessionMeta?.plannedDurationMins || 45,
            pillar: sessionMeta?.pillar || 'Mind',
            task_target: sessionMeta?.task_target || 'Medium',
          } as any as Task)
        : null);

    if (!targetTask) return;
    if (endReason.trim().length < 3) {
      setEndError('Please enter at least 3 characters or tap a quick summary pill above.');
      return;
    }

    let activeUid = userId || 'default';
    if (supabase && activeUid === 'default') {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) activeUid = session.user.id;
    }

    const todayStr = getTodayString();
    const activeStartIso = sessionStartTime || sessionStartTimeRef.current || new Date().toISOString();
    const realElapsedSecs = Math.max(elapsedSeconds, Math.floor((Date.now() - new Date(activeStartIso).getTime()) / 1000));
    const lockKey = `${activeUid}:${normalizeExecutionTaskId(targetTask.id)}:${activeStartIso}`;
    if (isAutoCompletingRef.current || inFlightSessionCompletions.has(lockKey)) return;
    isAutoCompletingRef.current = true;
    inFlightSessionCompletions.add(lockKey);
    endedSessionStartsRef.current.add(activeStartIso);

    isSessionActiveRef.current = false;
    sessionTaskIdRef.current = null;
    sessionStartTimeRef.current = null;
    sessionTaskTitleRef.current = '';
    elapsedSecondsRef.current = 0;

    setIsSessionActive(false);
    setSessionStartTime(null);
    setSessionTaskId(null);
    setSessionTaskTitle('');
    setSessionMeta(null);
    setElapsedSeconds(0);
    setShowEndModal(false);
    setManualTaskOverride(null);

    // Clear active session immediately to block concurrent timer/focus auto-complete races
    const activeSessionKey = `quantum_active_session_${activeUid}`;
    localStorage.removeItem(activeSessionKey);
    if (!isAuthenticatedUid(activeUid)) {
      localStorage.removeItem('quantum_active_session_default');
    }

    try {
      await updateProfile({ settings: { activeFocusSession: null } });

      // 1. Base assigned XP for task target
      let maxAssignedXp = 60;
      const tTarget = (targetTask as any).task_target;
      if (tTarget === 'High') maxAssignedXp = 100;
      else if (tTarget === 'Medium') maxAssignedXp = 60;
      else if (tTarget === 'Low') maxAssignedXp = 40;

      // Calculate duration in minutes using canonical elapsed seconds & scheduled duration
      const tStart = (targetTask as any).start || (targetTask as any).timeStart;
      const tEnd = (targetTask as any).end || (targetTask as any).timeEnd;
      const scheduledDuration = sessionMeta?.plannedDurationMins || calculateScheduledDuration(tStart, tEnd, Number((targetTask as any).duration_minutes || (targetTask as any).duration || 45));
      const durationSpent = Math.max(1, Math.min(scheduledDuration, Math.round(realElapsedSecs / 60)));

      const todayDow = new Date().getDay();
      const isWknd = todayDow === 0 || todayDow === 6;
      const xpCalc = computeProportionalTaskXp(
        maxAssignedXp,
        durationSpent,
        scheduledDuration,
        isWknd && followWeekendTimetable
      );
      const { baseEarnedXp, weekendBonus, totalXp: claimInputXp, pct: timePct } = xpCalc;

      audio.playSuccess();

      // 2. Claim Timetable XP (Proportional Base Task + optional Weekend 2x)
      const { awarded, xpEarned } = await claimTimetableTaskXp(
        String(targetTask.id),
        (targetTask as any).pillar || 'Mind',
        `Routine Task: ${targetTask.title}`,
        claimInputXp
      );

      if (awarded) {
        const isPartialSession = endStatus === 'left_midway' || timePct < 90;
        const parts = [`Time: ${durationSpent}/${scheduledDuration}m (${timePct}%)`, `Base: ${baseEarnedXp}/${maxAssignedXp} XP`];
        if (weekendBonus > 0) parts.push(`Weekend 2x: +${weekendBonus} XP`);

        import('react-hot-toast').then(({ default: toast }) => {
          toast.success(
            isPartialSession
              ? `📝 Partial Session Logged! +${xpEarned} XP\n${parts.join(' | ')}`
              : `🎉 Protocol Complete! +${xpEarned} XP Total\n${parts.join(' | ')}`,
            { duration: 6000 }
          );
        });

        notifier.send(
          isPartialSession ? "Partial Session Logged" : "Protocol Completed",
          `+${xpEarned} XP earned for ${targetTask.title}! (${parts.join(' | ')})`,
          { tag: 'task-complete', playSound: true, vibrate: true }
        );
      }

      // 3. Log detailed session safely without overwriting settings
      const logEntry = {
        id: buildExecutionLogId('block', targetTask.id, todayStr, activeStartIso),
        task_id: String(targetTask.id),
        title: targetTask.title,
        pillar: (targetTask as any).pillar || 'Mind',
        scheduled_start: targetTask.start,
        scheduled_end: targetTask.end,
        scheduled_duration: scheduledDuration,
        started_at: activeStartIso,
        ended_at: new Date().toISOString(),
        duration_spent: durationSpent,
        status: endStatus,
        reason: endReason.trim(),
        xp_base: baseEarnedXp,
        xp_max_assigned: maxAssignedXp,
        xp_earned: awarded ? xpEarned : 0,
        date: todayStr
      };

      await appendExecutionLog(logEntry);
      await syncCompletionArtifacts(targetTask, activeUid, todayStr, todayStr, durationSpent, awarded ? xpEarned : 0, true);

      // Mirror completion strictly to authenticated user's local storage keys
      try {
        const stringId = String(targetTask.id);
        const normId = normalizeExecutionTaskId(stringId);
        const extraOwners = isAuthenticatedUid(activeUid)
          ? [activeUid]
          : Array.from(new Set([activeUid, progressionState?.displayName || 'operator', 'default'].filter(Boolean)));
        for (const owner of extraOwners) {
          const tlKey = `quantum_pulse_timeline_completions_${owner}`;
          const tlRaw = localStorage.getItem(tlKey);
          const tlMap: Record<string, string[]> = tlRaw ? JSON.parse(tlRaw) : {};
          for (const k of Array.from(new Set([stringId, `tb-${normId}`, normId].filter(Boolean)))) {
            const prevDates = Array.isArray(tlMap[k]) ? tlMap[k] : [];
            if (!prevDates.includes(todayStr)) tlMap[k] = [...prevDates, todayStr];
          }
          localStorage.setItem(tlKey, JSON.stringify(tlMap));

          const compKey = `quantum_daily_completions_${owner}_${todayStr}`;
          const compRaw = localStorage.getItem(compKey);
          const compList: string[] = compRaw ? JSON.parse(compRaw) : [];
          for (const idVal of [stringId, `tb-${normId}`, normId, targetTask.title]) {
            if (idVal && !compList.map(String).includes(String(idVal))) compList.push(String(idVal));
          }
          localStorage.setItem(compKey, JSON.stringify(compList));
        }
        window.dispatchEvent(new CustomEvent('quantum_timetable_updated'));
        window.dispatchEvent(new CustomEvent('quantum_daily_target_updated'));
      } catch {}

      setEndReason('');
      setEndError('');

      // Supabase Sync
      if (supabase && activeUid !== 'default') {
        const payload: any = {
          task_id: String(targetTask.id),
          date_string: todayStr,
          user_id: activeUid
        };
        const { error: execErr } = await supabase.from('executions').insert([payload]);
        if (execErr) {
          console.error("[EngineCard] Supabase executions sync failed:", execErr);
        }

        // Sync to daily_completions too
        try {
          const { error: compErr } = await supabase.from('daily_completions').upsert([{
            user_id: activeUid,
            date: todayStr,
            task_id: String(targetTask.id),
            completed: true,
            completed_at: new Date().toISOString()
          }], { onConflict: 'user_id,date,task_id' });
          if (compErr) {
            console.error("[EngineCard] Supabase daily_completions sync failed:", compErr);
          }
        } catch (e) {
          console.error("Failed to sync to daily_completions:", e);
        }
      }

      setShowCheckmark(true);
      setTimeout(() => setShowCheckmark(false), 2000);
    } finally {
      isAutoCompletingRef.current = false;
      inFlightSessionCompletions.delete(lockKey);
    }
  };

  // Resume Engine & Protocol (un-skip override)
  const handleResumeProtocol = async () => {
    audio.playSuccess();
    const todayStr = getTodayString();
    setIsSkippedToday(false);

    // Remove today from local storage skips
    const skipsStr = localStorage.getItem(`quantum_skips_${userId}`);
    let skips: SkipRecord[] = [];
    if (skipsStr) {
      try { skips = JSON.parse(skipsStr); } catch (e) {}
    }
    const filteredSkips = skips.filter(s => s.date !== todayStr);
    localStorage.setItem(`quantum_skips_${userId}`, JSON.stringify(filteredSkips));

    if (userId !== 'default' && supabase) {
      try {
        await updateProfile({
          settings: {
            ...(progressionState?.settings || {}),
            skips: filteredSkips
          }
        });
      } catch (e) {}
    }

    toast.success('Protocol resumed! Timetable is live. ⚡');
  };

  const attemptSkip = async () => {
    audio.playClick();
    if (skipReason.trim().length < 5) {
      setSkipError('A valid reason is required for system override.');
      return;
    }

    const todayStr = getTodayString();
    const dbSettings = progressionState?.settings || {};
    let skips: SkipRecord[] = [];
    if (dbSettings.skips) {
      skips = dbSettings.skips;
    } else {
      const skipsStr = localStorage.getItem(`quantum_skips_${userId}`);
      if (skipsStr) {
        try { skips = JSON.parse(skipsStr); } catch (e) {}
      }
    }

    // Validation rules
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = getLocalDateString(yesterday);

    const skippedYesterday = skips.some(s => s.date === yesterdayStr);
    if (skippedYesterday) {
      setSkipError('CRITICAL: Cannot skip two consecutive days.');
      return;
    }

    // Check last 7 days count
    const sevenDaysAgo = new Date(today);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const recentSkips = skips.filter(s => new Date(s.date) >= sevenDaysAgo);

    if (recentSkips.length >= 2) {
      setSkipError('CRITICAL: Maximum overrides (2) per week reached.');
      return;
    }

    // Commit skip
    const newSkip: SkipRecord = { date: todayStr, reason: skipReason };
    const updatedSkips = [...skips, newSkip];
    localStorage.setItem(`quantum_skips_${userId}`, JSON.stringify(updatedSkips));
    if (userId !== 'default' && supabase) {
      await updateProfile({
        settings: {
          ...(progressionState?.settings || {}),
          skips: updatedSkips
        }
      });
    }

    setIsSkippedToday(true);
    setSkipModalOpen(false);
  };

  if (loading) {
    return (
      <div className="h-full p-6 space-y-6">
        <div className="flex justify-between items-start">
          <div className="flex items-center space-x-3">
            <Skeleton variant="rectangle" className="w-12 h-12" />
            <div className="space-y-2">
              <Skeleton className="w-24 h-4" />
              <Skeleton className="w-16 h-2" />
            </div>
          </div>
          <Skeleton className="w-24 h-8" />
        </div>
        <div className="flex-1 flex flex-col justify-end space-y-4">
          <div className="space-y-2">
            <Skeleton className="w-1/3 h-3" />
            <Skeleton className="w-1/2 h-8" />
          </div>
          <Skeleton className="w-full h-4" />
          <div className="flex justify-between items-end">
            <Skeleton className="w-24 h-12" />
            <Skeleton className="w-32 h-12" />
          </div>
        </div>
      </div>
    );
  }

  // Skipped View
  if (isSkippedToday) {
    return (
      <div className="h-full p-6 flex flex-col justify-center items-center text-center relative overflow-hidden bg-amber-950/20 rounded-3xl border border-amber-500/30">
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-amber-500 to-orange-400 opacity-50" />
        <AlertTriangle size={56} className="text-amber-500 mb-4 opacity-80 animate-pulse" />
        <h2 className="text-2xl font-black text-textMain mb-2 uppercase tracking-tight">Protocol Skipped</h2>
        <p className="text-amber-400 font-semibold mb-1 text-sm">System Override Active</p>
        <p className="text-xs text-textMuted max-w-sm mb-6">Rest day logged. You can resume your timetable and engine at any time.</p>
        <button
          onClick={handleResumeProtocol}
          className="px-6 py-3 rounded-2xl bg-gradient-to-r from-primary to-blue-600 hover:from-primaryHover hover:to-blue-500 text-white font-black text-xs uppercase tracking-widest transition-all shadow-[0_0_20px_rgba(59,130,246,0.4)] active:scale-95 cursor-pointer flex items-center gap-2"
        >
          <Play size={16} />
          <span>Resume Timetable & Engine</span>
        </button>
      </div>
    );
  }

  const nextTask = (() => {
    const now = currentTime;
    const todayDow = now.getDay();
    const todayTasks = schedule.filter(t => {
      const tDow = (t as any).dayOfWeek !== undefined ? (t as any).dayOfWeek : (t as any).day_of_week;
      return tDow === undefined || tDow === null || tDow === -1 || tDow === todayDow;
    });
    if (todayTasks.length === 0) return null;
    const sorted = [...todayTasks].sort((a, b) => {
      return parseTime(a.start || (a as any).timeStart).getTime() - parseTime(b.start || (b as any).timeStart).getTime();
    });
    const next = sorted.find(t => parseTime(t.start || (t as any).timeStart) > now);
    return next || sorted[0];
  })();

  const nextUncompletedTask = (() => {
    const now = currentTime;
    const todayDow = now.getDay();
    const todayTasks = schedule.filter(t => {
      const tDow = (t as any).dayOfWeek !== undefined ? (t as any).dayOfWeek : (t as any).day_of_week;
      return tDow === undefined || tDow === null || tDow === -1 || tDow === todayDow;
    });
    const pending = todayTasks.filter(t => {
      const sId = String(t.id);
      return !executedTaskIds.some(id =>
        String(id) === sId ||
        normalizeExecutionTaskId(String(id)) === normalizeExecutionTaskId(sId) ||
        normalizeExecutionTitle(String(id)) === normalizeExecutionTitle(t.title)
      ) && !activeExecLogsToday.some((l: any) =>
        normalizeExecutionTaskId(l.task_id) === normalizeExecutionTaskId(sId) ||
        (l.title && normalizeExecutionTitle(l.title) === normalizeExecutionTitle(t.title))
      );
    });
    if (pending.length === 0) return null;
    pending.sort((a, b) => parseTime(a.start || (a as any).timeStart).getTime() - parseTime(b.start || (b as any).timeStart).getTime());
    return pending.find(t => parseTime(t.start || (t as any).timeStart) >= now) || pending[0];
  })();

  const resolvedSessionTask = isSessionActive
    ? schedule.find(t =>
        normalizeExecutionTaskId(t.id) === normalizeExecutionTaskId(sessionTaskId) ||
        (t.title && sessionTaskTitle && t.title.trim().toLowerCase() === sessionTaskTitle.trim().toLowerCase())
      )
    : null;
  const displayActiveTask =
    activeTask ||
    (isSessionActive
      ? (manualTaskOverride ||
          resolvedSessionTask ||
          ({
            id: sessionTaskId,
            title: sessionTaskTitle || 'Focus Session',
            start: sessionMeta?.start || '',
            end: sessionMeta?.end || '',
            duration_minutes: sessionMeta?.plannedDurationMins || 45,
            pillar: sessionMeta?.pillar || 'Mind',
            task_target: sessionMeta?.task_target || 'Medium',
          } as any as Task))
      : null);
  const tStart = displayActiveTask ? ((displayActiveTask as any).start || (displayActiveTask as any).timeStart) : '';
  const tEnd = displayActiveTask ? ((displayActiveTask as any).end || (displayActiveTask as any).timeEnd) : '';
  const scheduledDuration = displayActiveTask
    ? (sessionMeta?.plannedDurationMins && isSessionActive
        ? sessionMeta.plannedDurationMins
        : calculateScheduledDuration(tStart, tEnd, Number((displayActiveTask as any).duration_minutes || (displayActiveTask as any).duration || 45)))
    : 45;
  const durationSpent = Math.max(1, Math.min(scheduledDuration, Math.round(elapsedSeconds / 60)));

  const actualStartMs = sessionStartTime ? new Date(sessionStartTime).getTime() : currentTime.getTime();
  const canonicalEndMs = isSessionActive
    ? (sessionMeta?.scheduledEndAtMs || computeCanonicalScheduledEndMs(actualStartMs, tStart, tEnd, scheduledDuration))
    : currentTime.getTime();
  const canonicalClock = isSessionActive
    ? computeCanonicalSessionClock({
        actualStartAtMs: actualStartMs,
        scheduledEndAtMs: canonicalEndMs,
        plannedDurationMins: scheduledDuration,
        nowMs: currentTime.getTime(),
      })
    : { elapsedSeconds: 0, elapsedMins: 0, remainingSeconds: 0, remainingMins: 0, progressPct: 0 };

  const progress = isSessionActive ? canonicalClock.progressPct : 0;

  const timeRemaining = isSessionActive
    ? `Focus Countdown: ${canonicalClock.remainingMins}m remaining`
    : nextTask 
      ? `Next Sequence: ${nextTask.title} at ${nextTask.start || (nextTask as any).timeStart}`
      : 'Awaiting next sequence...';
  
  let baseXp = 60;
  if (displayActiveTask) {
    const tTarget = (displayActiveTask as any).task_target;
    if (tTarget === 'High') baseXp = 100;
    else if (tTarget === 'Medium') baseXp = 60;
    else if (tTarget === 'Low') baseXp = 40;
  }

  const nowDowForPreview = new Date().getDay();
  const isWkndForPreview = (nowDowForPreview === 0 || nowDowForPreview === 6) && followWeekendTimetable;
  const xpPreview = computeProportionalTaskXp(baseXp, durationSpent, scheduledDuration, isWkndForPreview);
  const projectedXp = xpPreview.totalXp;

  return (
    <div className="h-full p-4 md:p-6 flex flex-col relative overflow-hidden transition-all duration-500">

      {/* Decorative Icon */}
      <div className="absolute top-0 right-0 p-4 md:p-8 opacity-5 pointer-events-none">
        <Target size={100} className="md:w-[150px] md:h-[150px]" />
      </div>

      {/* Checkmark Animation Overlay */}
      <AnimatePresence>
        {showCheckmark && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.2 }}
            className="absolute inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center rounded-2xl"
          >
            <motion.div
              initial={{ rotate: -90, strokeDashoffset: 100 }}
              animate={{ rotate: 0, strokeDashoffset: 0 }}
              transition={{ duration: 0.5, type: 'spring' }}
            >
              <CheckCircle2 size={80} className="text-emerald-500 md:w-[100px] md:h-[100px]" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex justify-between items-start mb-4 md:mb-6 z-10">
        <div className="flex items-center space-x-2 md:space-x-3">
          <div className="p-2 md:p-3 bg-primary/20 rounded-xl relative">
            <Target className="text-primary" size={20} />
            {activeTask && !isCompleted && (
              <span className="absolute top-0 right-0 w-2 h-2 bg-primary rounded-full animate-ping" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg md:text-xl font-semibold text-textMain">The Engine</h2>
              {(() => {
                const greeting = getTimeGreeting();
                const displayName = progressionState?.displayName || 'Operator';
                return (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-[11px] font-medium text-textMain/80 shadow-sm">
                    <span>{greeting.icon}</span>
                    <span>{greeting.text}, <strong className="text-primary font-bold">{displayName}</strong></span>
                  </span>
                );
              })()}
            </div>
            {(() => {
              const greeting = getTimeGreeting();
              return (
                <p className="text-[10px] text-primary font-medium tracking-wide mt-0.5 uppercase">
                  Action Protocol • {greeting.phase}
                </p>
              );
            })()}
          </div>
        </div>

        {/* System Tags */}
        <div className="flex gap-1.5 md:gap-2">
          <button
            onClick={() => {
              audio.playClick();
              notifier.requestPermission();
            }}
            className="p-1.5 md:px-2 md:py-1 bg-surfaceHighlight border border-border rounded-md text-textMuted flex items-center"
          >
            <Bell size={12} className="md:w-[14px] md:h-[14px]" />
          </button>
          {systemState === 'optimal' && (
            <div className="px-2 py-1 md:px-3 md:py-1 bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-[10px] font-bold rounded-md flex items-center">
              <CheckCircle size={12} className="mr-1 md:mr-1.5" /> <span className="hidden xs:inline">Optimal</span>
            </div>
          )}
          {systemState === 'behind' && (
            <div className="px-2 py-1 md:px-3 md:py-1 bg-red-500/10 border border-red-500/20 text-red-500 text-[10px] font-bold rounded-md flex items-center">
              <AlertTriangle size={12} className="mr-1 md:mr-1.5" /> <span className="hidden xs:inline">Delay</span>
            </div>
          )}
        </div>
      </div>

      {/* Dynamic Execution / Relax Protocol Bar */}
      {(() => {
        const todayDow = new Date().getDay();
        const isWknd = todayDow === 0 || todayDow === 6;
        const isRelaxActive = energyMode === 'survival' || (!followWeekendTimetable && isWknd);

        return (
          <div className="mb-4 p-3 bg-surfaceHighlight/30 border border-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 z-10">
            <div>
              <p className="text-xs font-bold text-textMain flex items-center gap-1.5">
                {isRelaxActive ? <Moon size={13} className="text-emerald-400" /> : <Zap size={13} className="text-primary" />}
                <span>{isRelaxActive ? 'Relax / Recovery Protocol Active' : (isWknd ? 'Weekend Protocol' : 'Standard Routine')}</span>
              </p>
              <p className="text-[9px] text-textMuted uppercase font-medium">
                {isRelaxActive ? 'Lightened core focus • Delay checks disabled' : (isWknd ? 'Follow timetable for 2x XP points' : 'Active routine tracking')}
              </p>
            </div>
            <div className="flex gap-1 bg-surfaceHighlight p-1 rounded-lg border border-border shrink-0">
              <button
                onClick={() => {
                  audio.playClick();
                  if (energyMode === 'survival') {
                    localStorage.setItem(`quantum_pulse_energy_${userId}`, 'normal');
                    if (!isAuthenticatedUid(userId)) {
                      localStorage.setItem(`quantum_pulse_energy_default`, 'normal');
                    }
                    window.dispatchEvent(new CustomEvent('quantum_energy_mode_changed', { detail: 'normal' }));
                    setEnergyMode('normal');
                  }
                  handleToggleWeekendFollow(true);
                }}
                className={cn(
                  "px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-wider transition-all",
                  !isRelaxActive 
                    ? "bg-primary/20 text-primary border border-primary/30" 
                    : "text-textMuted hover:text-textMain border border-transparent"
                )}
              >
                Standard
              </button>
              <button
                onClick={() => {
                  audio.playClick();
                  localStorage.setItem(`quantum_pulse_energy_${userId}`, 'survival');
                  if (!isAuthenticatedUid(userId)) {
                    localStorage.setItem(`quantum_pulse_energy_default`, 'survival');
                  }
                  window.dispatchEvent(new CustomEvent('quantum_energy_mode_changed', { detail: 'survival' }));
                  setEnergyMode('survival');
                  handleToggleWeekendFollow(false);
                }}
                className={cn(
                  "px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-wider transition-all",
                  isRelaxActive 
                    ? "bg-emerald-500/25 text-emerald-400 border border-emerald-500/30" 
                    : "text-textMuted hover:text-textMain border border-transparent"
                )}
              >
                Relax Mode
              </button>
            </div>
          </div>
        );
      })()}

      <div className="flex-1 flex flex-col justify-end z-10 relative">
        <div className="space-y-3 md:space-y-4">

          <div className="flex flex-col mb-2 md:mb-4">
            <div className="flex justify-between items-start mb-1 md:mb-2">
              <span className="text-[10px] md:text-sm font-medium text-textMuted">
                Status: <span className="text-textMain">{displayActiveTask ? ((displayActiveTask as any).statusMsg || (isSessionActive ? 'Timer Active...' : 'Active...')) : (nextTask ? 'Recovery Mode' : 'Finished')}</span>
              </span>
              <div className="font-mono text-xl md:text-3xl font-bold text-primary tracking-wider">
                {currentTime.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
            <div className="flex items-center gap-3 mb-1 flex-wrap">
              <h3 className="text-lg md:text-2xl font-bold text-textMain line-clamp-1">
                {displayActiveTask ? displayActiveTask.title : (nextTask ? 'Free Time' : 'All Tasks Completed')}
              </h3>
              {displayActiveTask && (
                <span className="text-[10px] md:text-xs font-mono font-black text-primary px-2.5 py-0.5 bg-primary/10 border border-primary/25 rounded-lg shrink-0">
                  {displayActiveTask.start} - {displayActiveTask.end}
                </span>
              )}
            </div>
            {!activeTask && nextTask && (
              <p className="text-xs md:text-sm text-textMuted mt-1">
                Great job! Your next scheduled session starts at {nextTask.start || (nextTask as any).timeStart}.
              </p>
            )}
            {!activeTask && !nextTask && (
              <p className="text-xs md:text-sm text-textMuted mt-1">
                You have completed all scheduled tasks for today.
              </p>
            )}
            <p className="text-xs md:text-lg font-bold text-primary animate-pulse mt-1 md:mt-2 bg-primary/10 inline-block px-2 py-0.5 md:px-3 md:py-1 rounded-md w-max border border-primary/20">
              {timeRemaining}
            </p>
          </div>

          <div className="w-full bg-surfaceHighlight rounded-full h-3 md:h-4 mb-1 md:mb-2 overflow-hidden relative shadow-inner">
            <motion.div
              className="bg-primary h-full rounded-full relative"
              initial={{ width: 0 }}
              animate={{ width: `${progress}%` }}
              transition={{ duration: 1, ease: "linear" }}
            />
          </div>

          <div className="flex flex-row justify-between items-end gap-2 pt-1 md:pt-2">
            <div>
              {isSessionActive ? (
                <div className="animate-pulse">
                  <p className="text-xl md:text-3xl font-black text-emerald-400 font-mono tracking-widest">
                    {String(Math.floor(elapsedSeconds / 3600)).padStart(2, '0')}:
                    {String(Math.floor((elapsedSeconds % 3600) / 60)).padStart(2, '0')}:
                    {String(elapsedSeconds % 60).padStart(2, '0')}
                  </p>
                  <p className="text-[9px] md:text-sm text-emerald-400/80 uppercase font-bold tracking-widest">Session Timer Active</p>
                </div>
              ) : (
                <div>
                  <p className="text-xl md:text-3xl font-black text-textMain">{Math.floor(progress)}%</p>
                  <p className="text-[9px] md:text-sm text-textMuted uppercase font-bold tracking-widest">Progress</p>
                </div>
              )}
            </div>

            <div className="flex items-center space-x-2">
              {(isWorkoutTimeBlock(displayActiveTask?.title, (displayActiveTask as any)?.pillar) ||
                isWorkoutTimeBlock(nextUncompletedTask?.title, (nextUncompletedTask as any)?.pillar)) && (
                <button
                  type="button"
                  onClick={() => {
                    audio.playClick();
                    window.dispatchEvent(
                      new CustomEvent('quantum_open_arise_popup', {
                        detail: { triggerLabel: displayActiveTask?.title || nextUncompletedTask?.title || 'Workout Plan' },
                      })
                    );
                  }}
                  className="py-2 px-3 rounded-xl font-black uppercase text-[10px] tracking-wider bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-400/40 transition-all shrink-0"
                  title="Open Today's Arise 2.0 Exercise Plan"
                >
                  🏋️ Exercises
                </button>
              )}
              {isSessionActive ? (
                <button
                  onClick={() => {
                    audio.playClick();
                    setEndReason('');
                    setEndError('');
                    setEndStatus('completed');
                    setShowEndModal(true);
                  }}
                  className="py-2 px-4 md:py-3 md:px-6 text-xs md:text-base rounded-xl font-black uppercase tracking-widest transition-all bg-red-500/20 text-red-500 border border-red-500/30 hover:bg-red-500/30 shadow-[0_0_15px_rgba(239,68,68,0.1)]"
                >
                  End Session
                </button>
              ) : activeTask && !isCompleted ? (
                <button
                  onClick={() => handleStartSession(activeTask)}
                  className="py-2 px-4 md:py-3 md:px-6 text-xs md:text-base rounded-xl font-black uppercase tracking-widest transition-all bg-primary/20 text-primary border border-primary/30 hover:bg-primary/30 animate-[pulse_2s_infinite]"
                >
                  Start Focus
                </button>
              ) : nextUncompletedTask ? (
                canStartScheduledBlock(
                  {
                    title: nextUncompletedTask.title,
                    start: (nextUncompletedTask as any).start || (nextUncompletedTask as any).timeStart,
                    end: (nextUncompletedTask as any).end || (nextUncompletedTask as any).timeEnd,
                  },
                  currentTime
                ).allowed ? (
                  <button
                    onClick={() => handleStartSession(nextUncompletedTask)}
                    className="py-2 px-4 md:py-3 md:px-5 text-xs md:text-sm rounded-xl font-black uppercase tracking-wider transition-all bg-primary/20 text-primary border border-primary/30 hover:bg-primary/30"
                  >
                    Start Next
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled
                      className="py-2 px-3 md:py-2.5 md:px-4 text-[10px] md:text-xs rounded-xl font-black uppercase tracking-wider bg-white/5 text-textMuted border border-white/10 opacity-70 cursor-not-allowed"
                      title={`Scheduled for ${(nextUncompletedTask as any).start || (nextUncompletedTask as any).timeStart}`}
                    >
                      Up next at {(nextUncompletedTask as any).start || (nextUncompletedTask as any).timeStart}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartSession(null)}
                      className="py-2 px-3 md:py-2.5 md:px-4 text-[10px] md:text-xs rounded-xl font-black uppercase tracking-wider transition-all bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25"
                    >
                      Free Focus
                    </button>
                  </div>
                )
              ) : (
                <button
                  onClick={() => handleStartSession(null)}
                  className="py-2 px-4 md:py-3 md:px-5 text-xs md:text-sm rounded-xl font-black uppercase tracking-wider transition-all bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25"
                >
                  Free Focus
                </button>
              )}

              <button
                onClick={() => setSkipModalOpen(true)}
                disabled={isCompleted || isSessionActive}
                className="p-2 md:p-3 bg-surfaceHighlight text-textMuted rounded-xl border border-border disabled:opacity-40"
              >
                <SkipForward size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Skip Modal */}
      <AnimatePresence>
        {skipModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-md px-4">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="bg-surface border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto scrollbar-thin"
            >
              <button
                onClick={() => setSkipModalOpen(false)}
                className="absolute top-4 right-4 text-textMuted hover:text-textMain"
              >
                <X size={20} />
              </button>

              <h3 className="text-xl font-bold text-red-500 mb-2 flex items-center uppercase tracking-tight">
                <AlertTriangle className="mr-2" /> System Override
              </h3>
              <p className="text-xs text-textMuted mb-4">
                Skipping today's protocol requires explicit justification. System logs this event.
                <br /><span className="text-[10px] opacity-70">(Max 2 per week. No consecutive days.)</span>
              </p>

              {skipError && (
                <div className="p-3 mb-4 bg-red-500/10 border border-red-500/30 rounded-lg text-sm text-red-500 font-medium">
                  {skipError}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-textMuted mb-1">Reason for override (Min 5 chars)</label>
                  <textarea
                    value={skipReason}
                    onChange={(e) => setSkipReason(e.target.value)}
                    className="w-full bg-background border border-border rounded-lg p-3 text-sm text-textMain focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all resize-none h-20"
                    placeholder="Provide justification..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-textMuted mb-1">Upload Evidence (Optional)</label>
                  <div className="w-full bg-background border border-border border-dashed rounded-lg p-4 flex flex-col items-center justify-center cursor-pointer hover:bg-surfaceHighlight transition-colors group">
                    <ImageIcon className="text-textMuted group-hover:text-primary transition-colors mb-2" size={24} />
                    <span className="text-xs text-textMuted">Click to attach image</span>
                  </div>
                </div>

                <button
                  onClick={attemptSkip}
                  className="w-full py-3 bg-red-500/20 text-red-500 hover:bg-red-500 hover:text-white border border-red-500/50 rounded-lg font-bold transition-colors mt-4"
                >
                  Confirm Override
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Session Termination Modal */}
      <AnimatePresence>
        {showEndModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-md px-4">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="bg-surface border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto scrollbar-thin"
            >
              <button
                onClick={() => setShowEndModal(false)}
                className="absolute top-4 right-4 text-textMuted hover:text-textMain"
              >
                <X size={20} />
              </button>

              <h3 className="text-xl font-bold text-primary mb-2 flex items-center uppercase tracking-tighter">
                <Target className="mr-2 text-primary animate-pulse" /> Focus Session Log
              </h3>
              <p className="text-xs text-textMuted mb-4">
                Record outcome and log details for cloud progression.
              </p>

              {endError && (
                <div className="p-3 mb-4 bg-red-500/10 border border-red-500/30 rounded-lg text-xs text-red-500 font-bold">
                  {endError}
                </div>
              )}

              <div className="space-y-4">
                {/* Status Selection */}
                <div>
                  <label className="block text-[10px] font-black uppercase text-textMuted tracking-wider mb-2">Outcome Status</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => { audio.playClick(); setEndStatus('completed'); }}
                      className={`py-2 px-3 rounded-xl text-xs font-black uppercase tracking-wider border transition-all ${
                        endStatus === 'completed'
                          ? 'bg-emerald-500/10 border-emerald-500 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.15)]'
                          : 'bg-background border-border text-textMuted hover:border-white/10'
                      }`}
                    >
                      🎯 Completed
                    </button>
                    <button
                      type="button"
                      onClick={() => { audio.playClick(); setEndStatus('left_midway'); }}
                      className={`py-2 px-3 rounded-xl text-xs font-black uppercase tracking-wider border transition-all ${
                        endStatus === 'left_midway'
                          ? 'bg-amber-500/10 border-amber-500 text-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.15)]'
                          : 'bg-background border-border text-textMuted hover:border-white/10'
                      }`}
                    >
                      ⚠️ Left Midway
                    </button>
                  </div>
                </div>

                {/* Session details breakdown card */}
                <div className="p-3 bg-surfaceHighlight/50 border border-border rounded-xl space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-textMuted">Task:</span>
                    <span className="font-bold text-textMain">{displayActiveTask?.title || sessionTaskTitle || 'Focus Session'}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-textMuted">Scheduled Time:</span>
                    <span className="font-bold text-textMain">{scheduledDuration} mins</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-textMuted">Time Spent:</span>
                    <span className="font-bold text-textMain font-mono">
                      {Math.floor(elapsedSeconds / 60)}m {elapsedSeconds % 60}s
                    </span>
                  </div>
                  <div className="h-px bg-border my-2" />
                  <div className="flex justify-between text-xs items-center">
                    <span className="font-bold text-textMuted uppercase text-[10px]">
                      Projected XP ({xpPreview.pct}% of {scheduledDuration}m):
                    </span>
                    <span className="font-black text-primary text-sm font-mono">+{projectedXp} XP</span>
                  </div>
                </div>

                {/* Reason justification */}
                <div>
                  <label className="block text-[10px] font-black uppercase text-textMuted tracking-wider mb-1">Session Summary / Reason</label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {[
                      'Completed scheduled block cleanly',
                      'Finished focus sprint early',
                      'Stepped away / urgent priority',
                    ].map(chip => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => {
                          setEndReason(chip);
                          setEndError('');
                        }}
                        className="px-2 py-1 rounded-lg bg-white/5 hover:bg-primary/20 border border-white/10 text-[10px] font-bold text-textMuted hover:text-primary transition-colors"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={endReason}
                    onChange={(e) => {
                      setEndReason(e.target.value);
                      if (endError) setEndError('');
                    }}
                    className="w-full bg-background border border-border rounded-xl p-3 text-xs text-textMain focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all resize-none h-20 placeholder:text-white/10"
                    placeholder="Provide details on what you achieved or why you ended..."
                  />
                  <p className="text-[9px] text-textMuted uppercase mt-1">Minimum 3 characters required (or click a quick chip above).</p>
                </div>

                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={handleDiscardSession}
                    className="px-4 py-3 bg-white/5 hover:bg-red-500/15 text-textMuted hover:text-red-400 border border-white/10 rounded-xl text-xs font-bold uppercase transition-all"
                    title="Cancel timer without logging XP"
                  >
                    Discard
                  </button>
                  <button
                    onClick={handleComplete}
                    className="flex-1 py-3 bg-primary/20 text-primary hover:bg-primary hover:text-white border border-primary/50 rounded-xl text-xs font-black uppercase tracking-widest transition-all"
                  >
                    Terminate &amp; Sync Session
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
