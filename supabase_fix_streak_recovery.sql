-- ============================================================================
-- Quantum Growth OS - Streak Recovery & Sync Fix (PostgreSQL / Supabase)
-- ============================================================================
-- Run this script in the Supabase SQL Editor.
-- It safely:
--   1. Reconciles consecutive execution/activity streak days (profiles.streak_count)
--      from verified completion tables (daily_bonus_log, daily_completions,
--      daily_activity, executions, positive activity_logs, and settings.execution_logs).
--   2. Preserves / repairs login streaks from public.login_logs.
--   3. Clears stale activeSlumpNotice if streak is active & ensures lastStreakQualifiedDate
--      matches the latest verified active date.
--   4. Is completely idempotent and avoids ambiguous variable/column references.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.reconcile_user_streaks(p_user_id UUID DEFAULT NULL)
RETURNS TABLE (
  user_id UUID,
  before_streak INTEGER,
  after_streak INTEGER,
  latest_active_date DATE,
  login_streak INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_prof RECORD;
  v_today DATE := GREATEST(CURRENT_DATE, (NOW() AT TIME ZONE 'Asia/Kolkata')::date);
  v_active_dates DATE[];
  v_login_dates DATE[];
  v_start_date DATE;
  v_cursor DATE;
  v_exec_streak INTEGER;
  v_login_streak INTEGER;
  v_after_streak INTEGER;
  v_after_login_streak INTEGER;
  v_new_settings JSONB;
BEGIN
  FOR v_prof IN
    SELECT p.id, p.streak_count, p.last_activity_date, p.current_login_streak, p.longest_login_streak, p.last_login_date, p.settings
    FROM public.profiles p
    WHERE p_user_id IS NULL OR p.id = p_user_id
  LOOP
    -- Collect distinct verified qualifying dates <= v_today
    WITH raw_dates AS (
      SELECT DISTINCT SUBSTRING(dbl.date::text FROM 1 FOR 10)::date AS d
      FROM public.daily_bonus_log dbl
      WHERE dbl.user_id = v_prof.id
        AND dbl.date IS NOT NULL
        AND dbl.date::text ~ '^\d{4}-\d{2}-\d{2}'

      UNION

      SELECT DISTINCT SUBSTRING(da.date::text FROM 1 FOR 10)::date AS d
      FROM public.daily_activity da
      WHERE da.user_id = v_prof.id
        AND da.date IS NOT NULL
        AND da.date::text ~ '^\d{4}-\d{2}-\d{2}'
        AND (COALESCE(da.activity_count, 0) > 0 OR COALESCE(da.xp_earned, 0) > 0)

      UNION

      SELECT DISTINCT SUBSTRING(dc.date::text FROM 1 FOR 10)::date AS d
      FROM public.daily_completions dc
      WHERE dc.user_id = v_prof.id
        AND dc.date IS NOT NULL
        AND dc.date::text ~ '^\d{4}-\d{2}-\d{2}'
        AND COALESCE(dc.completed, TRUE) = TRUE

      UNION

      SELECT DISTINCT SUBSTRING(ex.date_string::text FROM 1 FOR 10)::date AS d
      FROM public.executions ex
      WHERE ex.user_id = v_prof.id
        AND ex.date_string IS NOT NULL
        AND ex.date_string::text ~ '^\d{4}-\d{2}-\d{2}'

      UNION

      SELECT DISTINCT (al.created_at AT TIME ZONE 'Asia/Kolkata')::date AS d
      FROM public.activity_logs al
      WHERE al.user_id = v_prof.id
        AND COALESCE(al.xp_earned, 0) > 0
        AND COALESCE(al.action_type, '') NOT ILIKE '[Audit Sync]%'
        AND COALESCE(al.action_type, '') NOT ILIKE '%Stagnation Decay%'

      UNION

      SELECT DISTINCT SUBSTRING((elem->>'date') FROM 1 FOR 10)::date AS d
      FROM jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(v_prof.settings->'execution_logs') = 'array' THEN v_prof.settings->'execution_logs'
          ELSE '[]'::jsonb
        END
      ) AS elem
      WHERE (elem->>'date') ~ '^\d{4}-\d{2}-\d{2}'
        AND COALESCE(elem->>'status', '') <> 'skipped'
    )
    SELECT ARRAY_AGG(d ORDER BY d DESC)
    INTO v_active_dates
    FROM raw_dates
    WHERE d <= v_today;

    v_exec_streak := 0;
    v_start_date := NULL;

    IF v_active_dates IS NOT NULL AND ARRAY_LENGTH(v_active_dates, 1) > 0 THEN
      IF v_today = ANY(v_active_dates) THEN
        v_start_date := v_today;
      ELSIF (v_today - 1) = ANY(v_active_dates) THEN
        v_start_date := v_today - 1;
      END IF;

      IF v_start_date IS NOT NULL THEN
        v_cursor := v_start_date;
        WHILE v_cursor = ANY(v_active_dates) LOOP
          v_exec_streak := v_exec_streak + 1;
          v_cursor := v_cursor - 1;
        END LOOP;
      ELSE
        v_start_date := v_active_dates[1];
      END IF;
    END IF;

    -- Also verify consecutive login streak from public.login_logs
    SELECT ARRAY_AGG(DISTINCT ll.login_date ORDER BY ll.login_date DESC)
    INTO v_login_dates
    FROM public.login_logs ll
    WHERE ll.user_id = v_prof.id
      AND ll.login_date <= v_today;

    v_login_streak := 0;
    IF v_login_dates IS NOT NULL AND ARRAY_LENGTH(v_login_dates, 1) > 0 THEN
      IF v_today = ANY(v_login_dates) THEN
        v_cursor := v_today;
      ELSIF (v_today - 1) = ANY(v_login_dates) THEN
        v_cursor := v_today - 1;
      ELSE
        v_cursor := NULL;
      END IF;

      WHILE v_cursor IS NOT NULL AND v_cursor = ANY(v_login_dates) LOOP
        v_login_streak := v_login_streak + 1;
        v_cursor := v_cursor - 1;
      END LOOP;
    END IF;

    v_after_streak := GREATEST(COALESCE(v_prof.streak_count, 0), v_exec_streak);
    v_after_login_streak := GREATEST(COALESCE(v_prof.current_login_streak, 0), v_login_streak);

    v_new_settings := COALESCE(v_prof.settings, '{}'::jsonb);
    IF v_after_streak > COALESCE(v_prof.streak_count, 0) AND v_start_date IS NOT NULL THEN
      v_new_settings := (v_new_settings - 'activeSlumpNotice') || jsonb_build_object(
        'lastStreakQualifiedDate', to_char(v_start_date, 'YYYY-MM-DD')
      );
    END IF;

    UPDATE public.profiles p
    SET
      streak_count = v_after_streak,
      last_activity_date = CASE
        WHEN v_start_date IS NOT NULL THEN GREATEST(COALESCE(p.last_activity_date, DATE '1970-01-01'), v_start_date)
        ELSE p.last_activity_date
      END,
      current_login_streak = v_after_login_streak,
      longest_login_streak = GREATEST(COALESCE(p.longest_login_streak, 0), v_after_login_streak),
      settings = v_new_settings
    WHERE p.id = v_prof.id;

    user_id := v_prof.id;
    before_streak := COALESCE(v_prof.streak_count, 0);
    after_streak := v_after_streak;
    latest_active_date := COALESCE(v_start_date, v_prof.last_activity_date);
    login_streak := v_after_login_streak;
    RETURN NEXT;
  END LOOP;
END;
$$;

-- Execute recovery now and return summary
SELECT * FROM public.reconcile_user_streaks(NULL);
