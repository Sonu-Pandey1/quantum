-- ============================================================================
-- Quantum Growth OS - Strict 50%+ Streak + 1-Day Shield & Auth Sync (Supabase SQL)
-- ============================================================================
-- Rules Enforced:
--   1. Execution Streak (profiles.streak_count) counts ONLY days where the user
--      claimed/earned Daily Bonus OR completed >= 50% of scheduled daily items
--      (timetable blocks + habits + completed todos).
--      < 50% days (e.g., single-task or login-only days) do NOT extend streak.
--   2. Shield Protection Rule:
--      - Earn 1 Streak Shield per 7 consecutive streak days (capped at 3).
--      - If 1 day is missed (gap = 2 calendar days), 1 shield protects the streak.
--      - Shields CANNOT be used continuously across 2 or more missed days (gap >= 3
--        ALWAYS resets streak even if multiple shields are held).
--   3. Reconstructs historical completions across daily_completions, executions,
--      habit_logs, settings.execution_logs, settings.habitLogs, daily_bonus_log,
--      and activity_logs (Habit:, Routine Task:, Timetable Block:, Todo:, Daily Bonus).
--   4. Includes audit_user_streak_days() so you can inspect the last 14 days
--      per-day (blocks, habits, todos, %, bonus, qualified).
-- ============================================================================

DROP FUNCTION IF EXISTS public.reconcile_user_streaks(UUID);
DROP FUNCTION IF EXISTS public.audit_user_streak_days(UUID, INTEGER);
DROP FUNCTION IF EXISTS public.get_user_daily_qualification_breakdown(UUID, INTEGER);

CREATE OR REPLACE FUNCTION public.get_user_daily_qualification_breakdown(
  p_user_id UUID,
  p_days INTEGER DEFAULT 90
)
RETURNS TABLE (
  log_date DATE,
  bonus_claimed BOOLEAN,
  done_blocks INTEGER,
  expected_blocks INTEGER,
  done_habits INTEGER,
  expected_habits INTEGER,
  done_todos INTEGER,
  completion_pct NUMERIC,
  qualified BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_prof RECORD;
  v_today DATE := GREATEST(CURRENT_DATE, (NOW() AT TIME ZONE 'Asia/Kolkata')::date);
  v_d DATE;
  v_dow INTEGER;
  v_is_wknd BOOLEAN;
  v_follow_wknd BOOLEAN;
  v_tt_source JSONB;
  v_habits_source JSONB;
  v_expected_habits_base INTEGER;
  v_bonus BOOLEAN;
  v_exp_blocks INTEGER;
  v_exp_habits INTEGER;
  v_d_blocks INTEGER;
  v_d_habits INTEGER;
  v_d_todos INTEGER;
  v_exp_total INTEGER;
  v_done_total INTEGER;
  v_pct NUMERIC;
BEGIN
  SELECT p.id, p.settings
  INTO v_prof
  FROM public.profiles p
  WHERE p.id = p_user_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_follow_wknd := COALESCE((v_prof.settings->>'followWeekendTimetable')::boolean, TRUE);
  v_tt_source := CASE
    WHEN jsonb_typeof(v_prof.settings->'timetable') = 'array' THEN v_prof.settings->'timetable'
    ELSE '[]'::jsonb
  END;
  v_habits_source := CASE
    WHEN jsonb_typeof(v_prof.settings->'habits') = 'array' THEN v_prof.settings->'habits'
    ELSE '[]'::jsonb
  END;

  SELECT COUNT(DISTINCT LOWER(TRIM(COALESCE(elem->>'name', elem->>'title', elem->>'id', ''))))::integer
  INTO v_expected_habits_base
  FROM jsonb_array_elements(v_habits_source) AS elem;

  IF v_expected_habits_base = 0 AND to_regclass('public.habits') IS NOT NULL THEN
    EXECUTE 'SELECT COUNT(DISTINCT LOWER(TRIM(COALESCE(to_jsonb(h)->>''name'', to_jsonb(h)->>''title'', h.id::text))))::integer FROM public.habits h WHERE h.user_id = $1'
    INTO v_expected_habits_base
    USING p_user_id;
  END IF;

  FOR i IN REVERSE GREATEST(0, p_days - 1)..0 LOOP
    v_d := v_today - i;
    v_dow := EXTRACT(DOW FROM v_d)::integer;
    v_is_wknd := (v_dow = 0 OR v_dow = 6);

    -- Check explicit Daily Bonus claim on v_d
    SELECT (
      EXISTS (
        SELECT 1 FROM public.daily_bonus_log dbl
        WHERE dbl.user_id = p_user_id
          AND dbl.date IS NOT NULL
          AND dbl.date::text ~ '^\d{4}-\d{2}-\d{2}'
          AND SUBSTRING(dbl.date::text FROM 1 FOR 10)::date = v_d
      )
      OR EXISTS (
        SELECT 1 FROM public.activity_logs al
        WHERE al.user_id = p_user_id
          AND al.action_type ILIKE '%Daily Bonus%'
          AND (al.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_d
      )
    ) INTO v_bonus;

    -- Expected timetable blocks on v_d
    IF NOT v_is_wknd OR v_follow_wknd THEN
      SELECT COUNT(*)::integer INTO v_exp_blocks
      FROM jsonb_array_elements(v_tt_source) AS t
      WHERE (
        CASE
          WHEN (t->>'dayOfWeek') ~ '^-?\d+$' THEN (t->>'dayOfWeek')::integer
          WHEN (t->>'day_of_week') ~ '^-?\d+$' THEN (t->>'day_of_week')::integer
          ELSE -1
        END
      ) IN (-1, v_dow);

      IF v_exp_blocks = 0 THEN
        SELECT COUNT(*)::integer INTO v_exp_blocks
        FROM public.timetable_tasks tt
        WHERE tt.user_id = p_user_id
          AND COALESCE(tt.day_of_week, -1) IN (-1, v_dow);
      END IF;
    ELSE
      v_exp_blocks := 0;
    END IF;

    -- Distinct completed timetable blocks (mapping titles/names -> normalized timetable IDs so activity_logs never double-counts)
    WITH tt_map AS (
      SELECT
        REGEXP_REPLACE(LOWER(TRIM(COALESCE(t->>'id', ''))), '^tb-', '') AS tid,
        LOWER(TRIM(COALESCE(t->>'title', t->>'name', ''))) AS ttitle
      FROM jsonb_array_elements(v_tt_source) AS t
      UNION
      SELECT
        REGEXP_REPLACE(LOWER(TRIM(tt.id::text)), '^tb-', '') AS tid,
        LOWER(TRIM(COALESCE(to_jsonb(tt)->>'title', to_jsonb(tt)->>'name', ''))) AS ttitle
      FROM public.timetable_tasks tt
      WHERE tt.user_id = p_user_id
    ),
    done_block_keys AS (
      SELECT DISTINCT REGEXP_REPLACE(LOWER(TRIM(dc.task_id::text)), '^tb-', '') AS k
      FROM public.daily_completions dc
      WHERE dc.user_id = p_user_id AND COALESCE(dc.completed, TRUE) = TRUE
        AND dc.date IS NOT NULL AND dc.date::text ~ '^\d{4}-\d{2}-\d{2}'
        AND SUBSTRING(dc.date::text FROM 1 FOR 10)::date = v_d
      UNION
      SELECT DISTINCT REGEXP_REPLACE(LOWER(TRIM(ex.task_id::text)), '^tb-', '') AS k
      FROM public.executions ex
      WHERE ex.user_id = p_user_id AND ex.date_string ~ '^\d{4}-\d{2}-\d{2}'
        AND SUBSTRING(ex.date_string FROM 1 FOR 10)::date = v_d
      UNION
      SELECT DISTINCT COALESCE(
        NULLIF((SELECT m.tid FROM tt_map m WHERE m.ttitle = LOWER(TRIM(COALESCE(elem->>'title', elem->>'task_title', ''))) LIMIT 1), ''),
        REGEXP_REPLACE(LOWER(TRIM(COALESCE(elem->>'task_id', elem->>'title', ''))), '^tb-', '')
      ) AS k
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(v_prof.settings->'execution_logs') = 'array' THEN v_prof.settings->'execution_logs' ELSE '[]'::jsonb END
      ) AS elem
      WHERE (elem->>'date') ~ '^\d{4}-\d{2}-\d{2}'
        AND SUBSTRING((elem->>'date') FROM 1 FOR 10)::date = v_d
        AND COALESCE(elem->>'status', '') <> 'skipped'
      UNION
      SELECT DISTINCT COALESCE(
        NULLIF((SELECT m.tid FROM tt_map m WHERE m.ttitle = LOWER(TRIM(REGEXP_REPLACE(al.action_type, '^(\[Audit Backfill\]\s*)?(Routine Task|Timetable Block|Execution|Completed):\s*', '', 'i'))) LIMIT 1), ''),
        LOWER(TRIM(REGEXP_REPLACE(al.action_type, '^(\[Audit Backfill\]\s*)?(Routine Task|Timetable Block|Execution|Completed):\s*', '', 'i')))
      ) AS k
      FROM public.activity_logs al
      WHERE al.user_id = p_user_id
        AND al.xp_earned > 0
        AND (al.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_d
        AND (
          al.action_type ~* '^(\[Audit Backfill\]\s*)?(Routine Task|Timetable Block|Execution|Completed):'
          OR al.action_type ~* '^Sleep Protocol'
        )
    )
    SELECT COUNT(*)::integer INTO v_d_blocks FROM done_block_keys WHERE k <> '';

    -- Distinct completed habits across habit_logs + settings.habitLogs + activity_logs ('Habit: ...')
    WITH habit_map AS (
      SELECT
        LOWER(TRIM(COALESCE(h->>'id', ''))) AS hid,
        LOWER(TRIM(COALESCE(h->>'name', h->>'title', ''))) AS hname
      FROM jsonb_array_elements(v_habits_source) AS h
    ),
    done_habit_keys AS (
      SELECT DISTINCT LOWER(TRIM(hl.habit_id::text)) AS k
      FROM public.habit_logs hl
      WHERE hl.user_id = p_user_id
        AND COALESCE(hl.completed, FALSE) = TRUE
        AND hl.completed_date::text ~ '^\d{4}-\d{2}-\d{2}'
        AND SUBSTRING(hl.completed_date::text FROM 1 FOR 10)::date = v_d
      UNION
      SELECT DISTINCT LOWER(TRIM(REGEXP_REPLACE(kv.key, '_\d{4}-\d{2}-\d{2}$', ''))) AS k
      FROM jsonb_each_text(
        CASE WHEN jsonb_typeof(v_prof.settings->'habitLogs') = 'object' THEN v_prof.settings->'habitLogs' ELSE '{}'::jsonb END
      ) AS kv(key, val)
      WHERE kv.key ~ ('_' || to_char(v_d, 'YYYY-MM-DD') || '$')
        AND CASE WHEN kv.val ~ '^-?\d+(\.\d+)?$' THEN kv.val::numeric > 0 ELSE LOWER(kv.val) = 'true' END
      UNION
      SELECT DISTINCT COALESCE(
        NULLIF((SELECT hm.hid FROM habit_map hm WHERE hm.hname = LOWER(TRIM(REGEXP_REPLACE(REGEXP_REPLACE(al.action_type, '^Habit:\s*', '', 'i'), '\s*\(Survival\)\s*', '', 'i'))) LIMIT 1), ''),
        LOWER(TRIM(REGEXP_REPLACE(REGEXP_REPLACE(al.action_type, '^Habit:\s*', '', 'i'), '\s*\(Survival\)\s*', '', 'i')))
      ) AS k
      FROM public.activity_logs al
      WHERE al.user_id = p_user_id
        AND al.xp_earned > 0
        AND (al.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_d
        AND al.action_type ~* '^Habit:'
    )
    SELECT COUNT(*)::integer INTO v_d_habits FROM done_habit_keys WHERE k <> '';

    -- Completed Todos from activity_logs on v_d
    SELECT COUNT(DISTINCT LOWER(TRIM(al.action_type)))::integer INTO v_d_todos
    FROM public.activity_logs al
    WHERE al.user_id = p_user_id
      AND al.xp_earned > 0
      AND (al.created_at AT TIME ZONE 'Asia/Kolkata')::date = v_d
      AND (al.action_type ~* '^(Todo|Completed Todo):' OR al.action_type ILIKE '%todo completed%');

    v_exp_habits := GREATEST(v_expected_habits_base, v_d_habits);
    v_exp_total := v_exp_blocks + v_exp_habits + v_d_todos;
    v_done_total := v_d_blocks + v_d_habits + v_d_todos;

    IF v_exp_total > 0 THEN
      v_pct := ROUND((v_done_total::numeric * 100.0) / v_exp_total::numeric, 1);
    ELSE
      v_pct := 0;
    END IF;

    log_date := v_d;
    bonus_claimed := v_bonus;
    done_blocks := v_d_blocks;
    expected_blocks := v_exp_blocks;
    done_habits := v_d_habits;
    expected_habits := v_exp_habits;
    done_todos := v_d_todos;
    completion_pct := v_pct;
    qualified := (v_bonus OR (v_exp_total > 0 AND v_done_total > 0 AND v_pct >= 50.0));
    RETURN NEXT;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.audit_user_streak_days(
  p_user_id UUID DEFAULT '5c3a1a92-daf2-44dc-9f81-d67aed09794d'::uuid,
  p_days INTEGER DEFAULT 14
)
RETURNS TABLE (
  log_date DATE,
  bonus_claimed BOOLEAN,
  done_blocks INTEGER,
  expected_blocks INTEGER,
  done_habits INTEGER,
  expected_habits INTEGER,
  done_todos INTEGER,
  completion_pct NUMERIC,
  qualified BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT * FROM public.get_user_daily_qualification_breakdown(p_user_id, p_days)
  ORDER BY log_date DESC;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_user_streaks(p_user_id UUID DEFAULT NULL)
RETURNS TABLE (
  user_id UUID,
  before_streak INTEGER,
  after_streak INTEGER,
  shields_left INTEGER,
  latest_qualified_date DATE,
  login_streak INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_prof RECORD;
  v_today DATE := GREATEST(CURRENT_DATE, (NOW() AT TIME ZONE 'Asia/Kolkata')::date);
  v_strict_dates DATE[];
  v_login_dates DATE[];
  v_d DATE;
  v_prev_d DATE;
  v_diff INTEGER;
  v_tail_diff INTEGER;
  v_run_streak INTEGER;
  v_run_shields INTEGER;
  v_shields_consumed INTEGER;
  v_stored_shields INTEGER;
  v_final_shields INTEGER;
  v_strict_streak INTEGER;
  v_latest_qual DATE;
  v_cursor DATE;
  v_login_streak INTEGER;
  v_after_login_streak INTEGER;
  v_new_settings JSONB;
BEGIN
  FOR v_prof IN
    SELECT p.id, p.streak_count, p.current_login_streak, p.longest_login_streak, p.settings
    FROM public.profiles p
    WHERE p_user_id IS NULL OR p.id = p_user_id
  LOOP
    -- Collect all strict qualified dates (Bonus OR >= 50% tasks/habits/todos) across last 120 days
    SELECT ARRAY_AGG(b.log_date ORDER BY b.log_date ASC)
    INTO v_strict_dates
    FROM public.get_user_daily_qualification_breakdown(v_prof.id, 120) b
    WHERE b.qualified = TRUE AND b.log_date <= v_today;

    v_stored_shields := GREATEST(0, LEAST(3, COALESCE((v_prof.settings->>'streakShields')::integer, 0)));
    v_run_streak := 0;
    v_run_shields := 0;
    v_shields_consumed := 0;
    v_prev_d := NULL;
    v_latest_qual := NULL;

    -- Walk chronologically applying:
    --   * 1 shield earned per 7 consecutive streak days (max 3)
    --   * Single missed day (diff = 2): consume 1 shield to protect streak
    --   * 2+ continuous missed days (diff >= 3): ALWAYS reset (shields cannot bridge 2+ continuous missed days)
    IF v_strict_dates IS NOT NULL AND ARRAY_LENGTH(v_strict_dates, 1) > 0 THEN
      FOREACH v_d IN ARRAY v_strict_dates LOOP
        IF v_prev_d IS NULL THEN
          v_run_streak := 1;
        ELSE
          v_diff := (v_d - v_prev_d);
          IF v_diff = 1 THEN
            v_run_streak := v_run_streak + 1;
            IF (v_run_streak % 7) = 0 AND v_run_shields < 3 THEN
              v_run_shields := LEAST(3, v_run_shields + 1);
            END IF;
          ELSIF v_diff = 2 AND v_run_shields > 0 THEN
            v_run_shields := v_run_shields - 1;
            v_shields_consumed := v_shields_consumed + 1;
            v_run_streak := v_run_streak + 1;
          ELSE
            v_run_streak := 1;
            v_run_shields := 0;
            v_shields_consumed := 0;
          END IF;
        END IF;
        v_prev_d := v_d;
      END LOOP;

      v_latest_qual := v_prev_d;
      v_tail_diff := (v_today - v_latest_qual);
      IF v_tail_diff <= 1 THEN
        v_strict_streak := v_run_streak;
      ELSIF v_tail_diff = 2 AND GREATEST(v_run_shields, GREATEST(0, v_stored_shields - v_shields_consumed)) > 0 THEN
        -- Only yesterday was missed and a shield is ready to protect if today qualifies
        v_strict_streak := v_run_streak;
      ELSE
        -- 2+ missed days or 0 shields -> streak reset
        v_strict_streak := 0;
        v_run_shields := 0;
      END IF;
    ELSE
      v_strict_streak := 0;
    END IF;

    v_final_shields := CASE
      WHEN v_strict_streak = 0 THEN 0
      ELSE LEAST(3, GREATEST(v_run_shields, GREATEST(0, v_stored_shields - v_shields_consumed)))
    END;

    -- Independently verify Login Streak from public.login_logs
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
    v_after_login_streak := GREATEST(COALESCE(v_prof.current_login_streak, 0), v_login_streak);

    v_new_settings := COALESCE(v_prof.settings, '{}'::jsonb) - 'activeSlumpNotice';
    v_new_settings := v_new_settings || jsonb_build_object('streakShields', v_final_shields);
    IF v_latest_qual IS NOT NULL THEN
      v_new_settings := v_new_settings || jsonb_build_object('lastStreakQualifiedDate', to_char(v_latest_qual, 'YYYY-MM-DD'));
    ELSE
      v_new_settings := v_new_settings || jsonb_build_object('lastStreakQualifiedDate', NULL);
    END IF;

    UPDATE public.profiles p
    SET
      streak_count = v_strict_streak,
      current_login_streak = v_after_login_streak,
      longest_login_streak = GREATEST(COALESCE(p.longest_login_streak, 0), v_after_login_streak),
      settings = v_new_settings
    WHERE p.id = v_prof.id;

    user_id := v_prof.id;
    before_streak := COALESCE(v_prof.streak_count, 0);
    after_streak := v_strict_streak;
    shields_left := v_final_shields;
    latest_qualified_date := v_latest_qual;
    login_streak := v_after_login_streak;
    RETURN NEXT;
  END LOOP;
END;
$$;

-- Backfill any auth.users missing a profile row (isolated per user)
INSERT INTO public.profiles (id, username, display_name, role, total_xp, pillar_xp, onboarding_completed, archetype, goals)
SELECT
  u.id,
  u.email,
  COALESCE(u.raw_user_meta_data->>'display_name', u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1)),
  CASE WHEN LOWER(u.email) = 'admin@gmail.com' THEN 'admin'::user_role ELSE 'user'::user_role END,
  0,
  '{"Study":0,"Health":0,"Finance":0,"Mind":0}'::jsonb,
  FALSE,
  'None',
  '[]'::jsonb
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL
ON CONFLICT (id) DO NOTHING;

-- Deduplicate bloated public.habits rows (fixes repeated non-UUID inserts inflating expected_habits to 2,340+)
DO $$
BEGIN
  IF to_regclass('public.habits') IS NOT NULL THEN
    CREATE TEMP TABLE IF NOT EXISTS _canon_habits ON COMMIT DROP AS
    SELECT DISTINCT ON (h.user_id, LOWER(TRIM(h.name)))
      h.id AS keep_id,
      h.user_id,
      LOWER(TRIM(h.name)) AS name_key
    FROM public.habits h
    ORDER BY h.user_id, LOWER(TRIM(h.name)), COALESCE(h.order_index, 0) ASC, h.id ASC;

    IF to_regclass('public.habit_logs') IS NOT NULL THEN
      DELETE FROM public.habit_logs hl
      USING public.habits h, _canon_habits ch
      WHERE hl.habit_id = h.id
        AND h.user_id = ch.user_id
        AND LOWER(TRIM(h.name)) = ch.name_key
        AND h.id <> ch.keep_id
        AND EXISTS (
          SELECT 1 FROM public.habit_logs hl2
          WHERE hl2.user_id = hl.user_id
            AND hl2.habit_id = ch.keep_id
            AND hl2.completed_date = hl.completed_date
        );

      UPDATE public.habit_logs hl
      SET habit_id = ch.keep_id
      FROM public.habits h, _canon_habits ch
      WHERE hl.habit_id = h.id
        AND h.user_id = ch.user_id
        AND LOWER(TRIM(h.name)) = ch.name_key
        AND h.id <> ch.keep_id;
    END IF;

    DELETE FROM public.habits h
    USING _canon_habits ch
    WHERE h.user_id = ch.user_id
      AND LOWER(TRIM(h.name)) = ch.name_key
      AND h.id <> ch.keep_id;
  END IF;
END $$;

-- Execute strict 50%+ + 1-day-shield calibration and return summary per user
SELECT * FROM public.reconcile_user_streaks(NULL);
-- Optional: inspect per-day 14-day breakdown for admin:
-- SELECT * FROM public.audit_user_streak_days('5c3a1a92-daf2-44dc-9f81-d67aed09794d'::uuid, 14);
