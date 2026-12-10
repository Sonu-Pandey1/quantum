import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import { formatDistanceToNow, parseISO, format } from 'date-fns';
import { dedupeExecutionLogs, isAuthenticatedUid, readLocalActivityLogs } from '../lib/utils';

export interface EngagementStats {
  currentLoginStreak: number;
  longestLoginStreak: number;
  lastLoginDate: string | null;
  totalLoginDays: number;
  totalActiveDays: number;
  recentActivity: RecentActivityItem[];
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
}

export interface RecentActivityItem {
  id: string;
  type: string;
  breakdown: string | null;
  pillar: string;
  xp: number;
  timestamp: string;
  relativeTime: string;
}

const EMPTY_STATS: EngagementStats = {
  currentLoginStreak: 0,
  longestLoginStreak: 0,
  lastLoginDate: null,
  totalLoginDays: 0,
  totalActiveDays: 0,
  recentActivity: [],
  loading: true,
  hasMore: false,
  loadingMore: false,
};

const ITEMS_PER_PAGE = 20;

export function useEngagement() {
  const [stats, setStats] = useState<EngagementStats>({
    ...EMPTY_STATS,
    loading: true
  });

  const [resetEpochState, setResetEpochState] = useState<string | null>(null);

  const buildMergedActivity = (remoteItems: RecentActivityItem[], uid?: string | null, resetEpoch?: string | null): RecentActivityItem[] => {
    const map = new Map<string, RecentActivityItem>();
    const resetMs = resetEpoch && !isNaN(Date.parse(resetEpoch)) ? Date.parse(resetEpoch) : 0;
    const cutoffMs = Math.max(Date.now() - 15 * 24 * 60 * 60 * 1000, resetMs);

    for (const r of remoteItems) {
      const rTs = new Date(r.timestamp).getTime();
      if (resetMs > 0 && Number.isFinite(rTs) && rTs < resetMs) continue;
      if (/^\[(Audit Backfill|Audit Trace|Audit Sync)\]/i.test(r.type)) continue;
      map.set(r.id, r);
    }

    const localItems = readLocalActivityLogs(uid);
    for (const item of localItems) {
      if (/^\[(Audit Backfill|Audit Trace|Audit Sync)\]/i.test(String(item.action_type || ''))) continue;
      const ts = new Date(item.created_at).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) continue;
      // Skip if an identical-minute remote activity already exists for same action & pillar
      const hasNearRemote = remoteItems.some(r =>
        r.pillar === item.pillar &&
        (r.type === item.action_type || item.action_type.includes(r.type) || r.type.includes(item.action_type)) &&
        Math.abs(new Date(r.timestamp).getTime() - ts) < 60_000
      );
      if (!hasNearRemote && !map.has(item.id)) {
        const [type, breakdown] = (item.action_type || '').split('|');
        map.set(item.id, {
          id: item.id,
          type: type || 'Activity',
          breakdown: breakdown || null,
          pillar: item.pillar || 'Mind',
          xp: Number(item.xp_earned || 0),
          timestamp: item.created_at,
          relativeTime: formatDistanceToNow(parseISO(item.created_at), { addSuffix: true }),
        });
      }
    }

    // Also ensure all execution_logs (including Sleep & Bio-Telemetry) appear in Engagement Activity Feed
    const execSources: any[] = [];
    const execKeys = isAuthenticatedUid(uid)
      ? [`quantum_profile_settings_${uid}`]
      : Array.from(new Set([uid ? `quantum_profile_settings_${uid}` : null, 'quantum_profile_settings_default'].filter(Boolean) as string[]));
    for (const k of execKeys) {
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.execution_logs)) execSources.push(...parsed.execution_logs);
        }
      } catch {}
    }

    for (const log of dedupeExecutionLogs(execSources)) {
      const iso = log.ended_at || (log.date ? `${log.date}T12:00:00` : null);
      if (!iso) continue;
      const ts = new Date(iso).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) continue;
      const title = log.title || 'Execution Log';
      const pillar = log.pillar || (/sleep|hydration|workout|mobility|bio/i.test(title) ? 'Health' : 'Mind');
      const alreadyListed = Array.from(map.values()).some(v =>
        v.id === String(log.id) ||
        (v.pillar === pillar && (v.type.toLowerCase().includes(title.toLowerCase()) || title.toLowerCase().includes(v.type.toLowerCase())) && Math.abs(new Date(v.timestamp).getTime() - ts) < 120_000)
      );
      if (!alreadyListed) {
        map.set(`exec-act-${log.id || `${log.task_id}_${log.date}`}`, {
          id: `exec-act-${log.id || `${log.task_id}_${log.date}`}`,
          type: `${title}${log.duration_spent ? ` (${log.duration_spent}m)` : ''}`,
          breakdown: log.reason || null,
          pillar,
          xp: Number(log.xp_earned || 0),
          timestamp: iso,
          relativeTime: formatDistanceToNow(parseISO(iso), { addSuffix: true }),
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  };

  const fetchEngagementData = useCallback(async () => {
    if (!supabase) {
      const localFeed = buildMergedActivity([], 'default');
      setStats(s => ({ ...s, recentActivity: localFeed, totalActiveDays: Math.max(s.totalActiveDays, localFeed.length > 0 ? 1 : 0), loading: false }));
      return;
    }

    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      const localFeed = buildMergedActivity([], 'default');
      setStats(s => ({ ...s, recentActivity: localFeed, totalActiveDays: Math.max(s.totalActiveDays, localFeed.length > 0 ? 1 : 0), loading: false }));
      return;
    }

    try {
      // First record today's login if RPC is available
      await recordLoginToday(user.id);

      // Initial load: Fetch last 15 days of activity (clamped to resetEpoch if user reset to Level 1)
      const fifteenDaysAgo = new Date();
      fifteenDaysAgo.setDate(fifteenDaysAgo.getDate() - 15);
      fifteenDaysAgo.setHours(0, 0, 0, 0);
      const fifteenDaysIso = fifteenDaysAgo.toISOString();

      // Fetch profile first to check resetEpoch
      const { data: profile } = await supabase
        .from('profiles')
        .select('current_login_streak, longest_login_streak, last_login_date, streak_count, last_activity_date, settings')
        .eq('id', user.id)
        .single();

      const resetEpoch: string | null = (profile as any)?.settings?.resetEpoch || null;
      setResetEpochState(resetEpoch);
      const effectiveIso = resetEpoch && Date.parse(resetEpoch) > Date.parse(fifteenDaysIso)
        ? resetEpoch
        : fifteenDaysIso;
      const resetDateStr = resetEpoch && !isNaN(Date.parse(resetEpoch))
        ? format(new Date(resetEpoch), 'yyyy-MM-dd')
        : null;

      let dailyActQuery = supabase
        .from('daily_activity')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .gt('activity_count', 0);
      if (resetDateStr) dailyActQuery = dailyActQuery.gte('date', resetDateStr);

      // Optimize: Use Promise.all to fetch remaining data in parallel
      const [
        { count: totalLoginDays },
        { count: totalActiveDays },
        { data: activityRows }
      ] = await Promise.all([
        supabase
          .from('login_logs')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', user.id),
        dailyActQuery,
        supabase
          .from('activity_logs')
          .select('id, action_type, pillar, xp_earned, created_at')
          .eq('user_id', user.id)
          .gte('created_at', effectiveIso)
          .order('created_at', { ascending: false })
          .range(0, ITEMS_PER_PAGE - 1)
      ]);

      const remoteRecentActivity: RecentActivityItem[] = (activityRows || [])
        .filter((item: any) => !/^\[(Audit Backfill|Audit Trace|Audit Sync)\]/i.test(String(item.action_type || '')))
        .map(item => {
          const [type, breakdown] = (item.action_type || '').split('|');
          return {
            id: item.id,
            type: type || 'Activity',
            breakdown: breakdown || null,
            pillar: item.pillar ?? 'General',
            xp: item.xp_earned ?? 0,
            timestamp: item.created_at,
            relativeTime: formatDistanceToNow(parseISO(item.created_at), { addSuffix: true }),
          };
        });
      const recentActivity = buildMergedActivity(remoteRecentActivity, user.id, resetEpoch);

      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const effectiveStreak = profile?.streak_count ?? 0;
      const effectiveLongest = Math.max(
        profile?.longest_login_streak ?? 0,
        effectiveStreak
      );
      const effectiveLoginDays = Math.max(
        totalLoginDays ?? 0,
        totalActiveDays ?? 0,
        effectiveStreak
      );
      const effectiveActiveDays = Math.max(
        totalActiveDays ?? 0,
        (remoteRecentActivity.length > 0 || recentActivity.length > 0) ? 1 : 0,
        effectiveStreak > 0 ? 1 : 0
      );

      setStats({
        currentLoginStreak: effectiveStreak,
        longestLoginStreak: effectiveLongest,
        lastLoginDate: profile?.last_login_date || profile?.last_activity_date || todayStr,
        totalLoginDays: effectiveLoginDays,
        totalActiveDays: effectiveActiveDays,
        recentActivity,
        loading: false,
        hasMore: (activityRows?.length ?? 0) === ITEMS_PER_PAGE,
        loadingMore: false,
      });
    } catch (err) {
      console.error('[useEngagement] fetch error:', err);
      setStats(s => ({ ...s, loading: false }));
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (stats.loadingMore || !stats.hasMore || !supabase) return;

    setStats(s => ({ ...s, loadingMore: true }));

    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      setStats(s => ({ ...s, loadingMore: false }));
      return;
    }

    try {
      const start = stats.recentActivity.length;
      const end = start + ITEMS_PER_PAGE - 1;

      const fifteenDaysAgo = new Date();
      fifteenDaysAgo.setDate(fifteenDaysAgo.getDate() - 15);
      fifteenDaysAgo.setHours(0, 0, 0, 0);
      const fifteenDaysIso = fifteenDaysAgo.toISOString();

      const effectiveIso = resetEpochState && Date.parse(resetEpochState) > Date.parse(fifteenDaysIso)
        ? resetEpochState
        : fifteenDaysIso;

      // Load next page of 15-day activity logs (clamped to resetEpoch)
      const { data: activityRows } = await supabase
        .from('activity_logs')
        .select('id, action_type, pillar, xp_earned, created_at')
        .eq('user_id', user.id)
        .gte('created_at', effectiveIso)
        .order('created_at', { ascending: false })
        .range(start, end);

      if (activityRows && activityRows.length > 0) {
        const newItems: RecentActivityItem[] = activityRows
          .filter((item: any) => !/^\[(Audit Backfill|Audit Trace|Audit Sync)\]/i.test(String(item.action_type || '')))
          .map(item => {
          const [type, breakdown] = (item.action_type || '').split('|');
          return {
            id: item.id,
            type: type || 'Activity',
            breakdown: breakdown || null,
            pillar: item.pillar ?? 'General',
            xp: item.xp_earned ?? 0,
            timestamp: item.created_at,
            relativeTime: formatDistanceToNow(parseISO(item.created_at), { addSuffix: true }),
          };
        });

        setStats(s => ({
          ...s,
          recentActivity: [...s.recentActivity, ...newItems],
          hasMore: activityRows.length === ITEMS_PER_PAGE,
          loadingMore: false,
        }));
      } else {
        setStats(s => ({ ...s, hasMore: false, loadingMore: false }));
      }
    } catch (err) {
      console.error('[useEngagement] loadMore error:', err);
      setStats(s => ({ ...s, loadingMore: false }));
    }
  }, [stats.loadingMore, stats.hasMore]); // Removed length dependency to prevent recreating on every scroll finish

  useEffect(() => {
    fetchEngagementData();
    const handleRefresh = () => {
      fetchEngagementData();
    };
    window.addEventListener('quantum_activity_updated', handleRefresh);
    window.addEventListener('quantum_execution_logs_updated', handleRefresh);
    return () => {
      window.removeEventListener('quantum_activity_updated', handleRefresh);
      window.removeEventListener('quantum_execution_logs_updated', handleRefresh);
    };
  }, [fetchEngagementData]);

  // Periodic update for relative timestamps
  useEffect(() => {
    const timer = setInterval(() => {
      setStats(s => ({
        ...s,
        recentActivity: s.recentActivity.map(item => ({
          ...item,
          relativeTime: formatDistanceToNow(parseISO(item.timestamp), { addSuffix: true }),
        })),
      }));
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  return { stats, refresh: fetchEngagementData, loadMore };
}

/**
 * Records today's login via the Supabase RPC.
 * Called from App.tsx on auth state change.
 * Safe to call multiple times — the RPC is idempotent (ON CONFLICT DO NOTHING).
 */
export async function recordLoginToday(userId: string): Promise<void> {
  if (!supabase) return;
  const today = format(new Date(), 'yyyy-MM-dd');
  try {
    const { error } = await supabase.rpc('record_user_login', {
      p_user_id: userId,
      p_date: today,
    });
    if (error) console.warn('[recordLoginToday] RPC error:', error.message);
  } catch (err) {
    console.error('[recordLoginToday] threw:', err);
  }
}
