-- ============================================================================
-- Quantum Growth OS × Arise — Clean Level 1 Reset & Corrupted Log Purge
-- ============================================================================
-- Resets your progression cleanly back to Level 1 (0 XP) and purges duplicate/
-- noisy activity logs (+142 XP loops / [Audit Sync] / [Audit Backfill]),
-- while preserving your account identity, login streak, timetable, and habits.
--
-- Default target UID: '5c3a1a92-daf2-44dc-9f81-d67aed09794d'
-- Change p_user_id below if resetting a different account.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reset_user_to_level_one(
  p_user_id UUID DEFAULT '5c3a1a92-daf2-44dc-9f81-d67aed09794d'::uuid,
  p_reset_streak BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
  user_id UUID,
  total_xp INTEGER,
  new_level INTEGER,
  logs_cleared INTEGER,
  streak_kept INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_logs_cleared INTEGER := 0;
  v_kept_streak INTEGER := 0;
  v_settings JSONB;
BEGIN
  SELECT COALESCE(p.streak_count, 0), COALESCE(p.settings, '{}'::jsonb)
  INTO v_kept_streak, v_settings
  FROM public.profiles p
  WHERE p.id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile % not found', p_user_id;
  END IF;

  -- Clear noisy/historical progression logs for clean Level 1 restart
  SELECT COUNT(*)::integer INTO v_logs_cleared
  FROM public.activity_logs al
  WHERE al.user_id = p_user_id;

  DELETE FROM public.activity_logs WHERE public.activity_logs.user_id = p_user_id;
  DELETE FROM public.daily_activity WHERE public.daily_activity.user_id = p_user_id;
  DELETE FROM public.daily_bonus_log WHERE public.daily_bonus_log.user_id = p_user_id;
  DELETE FROM public.daily_completions WHERE public.daily_completions.user_id = p_user_id;
  DELETE FROM public.executions WHERE public.executions.user_id = p_user_id;
  DELETE FROM public.practice_submissions WHERE public.practice_submissions.user_id = p_user_id;
  DELETE FROM public.logic_xp WHERE public.logic_xp.user_id = p_user_id;

  IF to_regclass('public.user_earned_badges') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.user_earned_badges WHERE user_id = $1' USING p_user_id;
  END IF;
  IF to_regclass('public.user_rewards') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.user_rewards WHERE user_id = $1' USING p_user_id;
  END IF;
  IF to_regclass('public.habit_logs') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.habit_logs WHERE user_id = $1' USING p_user_id;
  END IF;

  -- Strip cached XP/log artifacts from settings JSONB while retaining timetable, habits, userTrack & biometrics
  v_settings := v_settings
    - 'execution_logs'
    - 'timetableXpClaims'
    - 'habitLogs'
    - 'xpLocks'
    - 'activeSlumpNotice'
    - 'activeFocusSession'
    - 'baselineLevel'
    || jsonb_build_object('resetEpoch', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));

  IF p_reset_streak THEN
    v_kept_streak := 0;
    v_settings := v_settings - 'streakShields' - 'lastStreakQualifiedDate' - 'lastActivityBeforeToday';
  END IF;

  UPDATE public.profiles p
  SET
    total_xp = 0,
    pillar_xp = '{"Study":0,"Health":0,"Finance":0,"Mind":0,"Comms":0}'::jsonb,
    streak_count = v_kept_streak,
    last_activity_date = CASE WHEN p_reset_streak THEN NULL ELSE p.last_activity_date END,
    settings = v_settings
  WHERE p.id = p_user_id;

  user_id := p_user_id;
  total_xp := 0;
  new_level := 1;
  logs_cleared := v_logs_cleared;
  streak_kept := v_kept_streak;
  RETURN NEXT;
END;
$$;

-- IMPORTANT SAFETY GUARD: Do not auto-execute a destructive reset when deploying
-- this SQL file. To reset a specific account intentionally, uncomment and run
-- explicitly with the verified target UUID:
-- SELECT * FROM public.reset_user_to_level_one('TARGET_USER_UUID'::uuid, TRUE);
