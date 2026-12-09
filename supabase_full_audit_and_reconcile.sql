-- =============================================================================
-- HabitPulse / Quantum Growth OS — Full Schema Audit & Historical Reconciliation
-- Safe, idempotent migration script for Supabase SQL Editor.
-- Fixes:
--   1. daily_completions.task_id UUID -> TEXT (prevents silent completion drops)
--   2. timetable_tasks missing columns (start_time, task_target) & All-Days (-1) check
--   3. daily_biometrics dummy defaults (75.0 / 7.5 -> 0)
--   4. activity_logs audit columns & indexes
--   5. app_config authenticated read policy
--   6. Signed, clamped increment_daily_activity RPC
--   7. Canonical calculate_display_level / get_rank_for_level helpers (no Level 10 cap)
--   8. Idempotent reconcile_user_progression(UUID) function & execution
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Fix daily_completions.task_id so string task IDs ("1", "tb-1", etc.) work
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public'
      AND table_name = 'daily_completions'
      AND constraint_name = 'daily_completions_task_id_fkey'
  ) THEN
    ALTER TABLE public.daily_completions DROP CONSTRAINT daily_completions_task_id_fkey;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'daily_completions'
      AND column_name = 'task_id'
      AND data_type = 'uuid'
  ) THEN
    ALTER TABLE public.daily_completions ALTER COLUMN task_id TYPE TEXT USING task_id::text;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_daily_completions_user_date
  ON public.daily_completions(user_id, date);

-- ---------------------------------------------------------------------------
-- 2. Fix timetable_tasks columns & allow day_of_week = -1 (All-Days tasks)
-- ---------------------------------------------------------------------------
ALTER TABLE public.timetable_tasks ADD COLUMN IF NOT EXISTS start_time TEXT;
ALTER TABLE public.timetable_tasks ADD COLUMN IF NOT EXISTS task_target TEXT;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.timetable_tasks'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%day_of_week%'
  LOOP
    EXECUTE format('ALTER TABLE public.timetable_tasks DROP CONSTRAINT %I', c_name);
  END LOOP;

  ALTER TABLE public.timetable_tasks
    ADD CONSTRAINT timetable_tasks_day_of_week_check CHECK (day_of_week BETWEEN -1 AND 6);
END $$;

CREATE INDEX IF NOT EXISTS idx_timetable_tasks_user_day
  ON public.timetable_tasks(user_id, day_of_week);

-- ---------------------------------------------------------------------------
-- 3. Remove dummy numeric defaults on daily_biometrics
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'daily_biometrics'
  ) THEN
    ALTER TABLE public.daily_biometrics ALTER COLUMN weight_kg SET DEFAULT 0;
    ALTER TABLE public.daily_biometrics ALTER COLUMN water_liters SET DEFAULT 0;
    ALTER TABLE public.daily_biometrics ALTER COLUMN sleep_hours SET DEFAULT 0;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Add optional audit columns & indexes on activity_logs
-- ---------------------------------------------------------------------------
ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS xp_balance_after INTEGER;
ALTER TABLE public.activity_logs ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'app';

CREATE INDEX IF NOT EXISTS idx_activity_logs_user_created
  ON public.activity_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_pillar
  ON public.activity_logs(user_id, pillar);

-- ---------------------------------------------------------------------------
-- 5. Allow authenticated users to read app_config while admins retain writes
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated users can read config" ON public.app_config;
CREATE POLICY "Authenticated users can read config" ON public.app_config
  FOR SELECT TO authenticated
  USING (true);

-- ---------------------------------------------------------------------------
-- 6. Signed & safely clamped increment_daily_activity RPC
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.increment_daily_activity(
  p_user_id UUID,
  p_date DATE,
  p_amount INTEGER
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO public.daily_activity (user_id, date, xp_earned, activity_count)
  VALUES (
    p_user_id,
    p_date,
    GREATEST(0, p_amount),
    CASE WHEN p_amount >= 0 THEN 1 ELSE 0 END
  )
  ON CONFLICT (user_id, date) DO UPDATE
  SET
    xp_earned = GREATEST(0, daily_activity.xp_earned + p_amount),
    activity_count = CASE
      WHEN p_amount >= 0 THEN daily_activity.activity_count + 1
      ELSE daily_activity.activity_count
    END;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Canonical progression math (mirrors src/lib/progression.ts — uncapped)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.xp_for_level(p_lvl INTEGER) RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_lvl <= 1 THEN
    RETURN 0;
  END IF;
  RETURN CEIL(100.0 * POWER((p_lvl - 1)::double precision, 1.5))::INTEGER;
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_display_level(
  p_xp INTEGER,
  p_baseline_offset INTEGER DEFAULT 0
) RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_safe_xp INTEGER := GREATEST(0, COALESCE(p_xp, 0));
  v_raw INTEGER := 1;
BEGIN
  IF v_safe_xp > 0 THEN
    v_raw := FLOOR(POWER(v_safe_xp::double precision / 100.0, 1.0 / 1.5))::INTEGER + 1;
    WHILE public.xp_for_level(v_raw + 1) <= v_safe_xp LOOP
      v_raw := v_raw + 1;
    END LOOP;
    WHILE v_raw > 1 AND v_safe_xp < public.xp_for_level(v_raw) LOOP
      v_raw := v_raw - 1;
    END LOOP;
  END IF;

  IF COALESCE(p_baseline_offset, 0) >= 0 THEN
    RETURN v_raw + COALESCE(p_baseline_offset, 0);
  ELSIF ABS(p_baseline_offset) < 100 THEN
    IF (v_raw - 1 + p_baseline_offset) < 0 THEN
      RETURN v_raw - 1 + p_baseline_offset;
    END IF;
    RETURN v_raw - ABS(p_baseline_offset);
  ELSIF v_raw <= 100 THEN
    RETURN p_baseline_offset + FLOOR(((v_raw - 1) * ABS(p_baseline_offset))::double precision / 99.0)::INTEGER;
  ELSE
    RETURN v_raw - 100;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_rank_for_level(p_level INTEGER) RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_level >= 500 THEN RETURN 'Quantum Sovereign';
  ELSIF p_level >= 150 THEN RETURN 'Ascendant';
  ELSIF p_level >= 100 THEN RETURN 'Mythic';
  ELSIF p_level >= 80 THEN RETURN 'Legend';
  ELSIF p_level >= 60 THEN RETURN 'Grandmaster';
  ELSIF p_level >= 45 THEN RETURN 'Elite Vanguard';
  ELSIF p_level >= 30 THEN RETURN 'Commander';
  ELSIF p_level >= 20 THEN RETURN 'Analyst';
  ELSIF p_level >= 10 THEN RETURN 'Specialist';
  ELSIF p_level >= 5 THEN RETURN 'Apprentice';
  ELSIF p_level >= 1 THEN RETURN 'Novice';
  ELSIF p_level >= -50 THEN RETURN 'Recovering Spirit';
  ELSIF p_level >= -100 THEN RETURN 'Lost Soul';
  ELSIF p_level >= -250 THEN RETURN 'Shadow Initiate';
  ELSIF p_level >= -400 THEN RETURN 'Abyss Dweller';
  ELSE RETURN 'Void Walker';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Idempotent Historical Log & XP Reconciliation Function
--    - Backfills missing activity_logs for daily_bonus_log, logic_xp, and executions
--    - Restores lost/unlogged XP when net ledger sum exceeds profiles.total_xp
--    - Aligns pillar_xp & total_xp atomically and clears stale slump notices
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_user_progression(
  p_user_id UUID DEFAULT NULL
)
RETURNS TABLE(
  user_id UUID,
  before_xp INTEGER,
  after_xp INTEGER,
  recovered_xp INTEGER,
  backfilled_logs INTEGER,
  new_level INTEGER,
  new_rank TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
#variable_conflict use_column
DECLARE
  v_prof RECORD;
  v_bonus RECORD;
  v_logic RECORD;
  v_exec RECORD;
  v_backfill_count INTEGER;
  v_tier_xp INTEGER;
  v_study INTEGER;
  v_health INTEGER;
  v_finance INTEGER;
  v_mind INTEGER;
  v_ledger_study INTEGER;
  v_ledger_health INTEGER;
  v_ledger_finance INTEGER;
  v_ledger_mind INTEGER;
  v_ledger_total INTEGER;
  v_reconciled_study INTEGER;
  v_reconciled_health INTEGER;
  v_reconciled_finance INTEGER;
  v_reconciled_mind INTEGER;
  v_pillar_sum INTEGER;
  v_after_xp INTEGER;
  v_recovered INTEGER;
  v_disp_level INTEGER;
  v_rank TEXT;
  v_baseline INTEGER;
  v_settings JSONB;
  v_has_log BOOLEAN;
BEGIN
  FOR v_prof IN
    SELECT p.id, COALESCE(p.total_xp, 0) AS total_xp, COALESCE(p.pillar_xp, '{}'::jsonb) AS pillar_xp,
           COALESCE(p.settings, '{}'::jsonb) AS settings
    FROM public.profiles p
    WHERE p_user_id IS NULL OR p.id = p_user_id
  LOOP
    v_backfill_count := 0;

    -- Backfill claimed daily bonuses missing from activity_logs
    IF to_regclass('public.daily_bonus_log') IS NOT NULL THEN
      FOR v_bonus IN
        SELECT b.date, b.tier, COALESCE(b.bonus_multiplier, 1) AS bonus_multiplier, b.created_at
        FROM public.daily_bonus_log b
        WHERE b.user_id = v_prof.id
      LOOP
        SELECT EXISTS (
          SELECT 1 FROM public.activity_logs al
          WHERE al.user_id = v_prof.id
            AND al.created_at::date = v_bonus.date
            AND (al.action_type ILIKE ('%timetable_' || v_bonus.tier || '%') OR al.action_type ILIKE '%Daily Bonus%')
        ) INTO v_has_log;

        IF NOT v_has_log THEN
          v_tier_xp := ROUND((CASE WHEN v_bonus.tier = 'platinum' THEN 60 WHEN v_bonus.tier = 'gold' THEN 40 ELSE 25 END) * v_bonus.bonus_multiplier)::INTEGER;
          INSERT INTO public.activity_logs (user_id, action_type, pillar, xp_earned, created_at, source)
          VALUES (
            v_prof.id,
            format('[Audit Backfill] Daily Bonus Qualified (%s on %s)', v_bonus.tier, v_bonus.date),
            'Mind',
            v_tier_xp,
            COALESCE(v_bonus.created_at, (v_bonus.date::timestamp AT TIME ZONE 'UTC')),
            'sql_reconcile'
          );
          v_backfill_count := v_backfill_count + 1;
        END IF;
      END LOOP;
    END IF;

    -- Backfill solved logic_xp records missing from activity_logs
    IF to_regclass('public.logic_xp') IS NOT NULL THEN
      FOR v_logic IN
        SELECT lx.problem_name, COALESCE(lx.xp_gained, 0) AS xp_gained, lx.created_at
        FROM public.logic_xp lx
        WHERE lx.user_id = v_prof.id AND COALESCE(lx.xp_gained, 0) > 0
      LOOP
        SELECT EXISTS (
          SELECT 1 FROM public.activity_logs al
          WHERE al.user_id = v_prof.id
            AND al.created_at::date = v_logic.created_at::date
            AND al.action_type ILIKE ('%' || LEFT(v_logic.problem_name, 18) || '%')
        ) INTO v_has_log;

        IF NOT v_has_log THEN
          INSERT INTO public.activity_logs (user_id, action_type, pillar, xp_earned, created_at, source)
          VALUES (
            v_prof.id,
            format('[Audit Backfill] Logic: %s', v_logic.problem_name),
            'Study',
            v_logic.xp_gained,
            v_logic.created_at,
            'sql_reconcile'
          );
          v_backfill_count := v_backfill_count + 1;
        END IF;
      END LOOP;
    END IF;

    -- Backfill audit log trace for historical executions missing any log entry on that date
    IF to_regclass('public.executions') IS NOT NULL THEN
      FOR v_exec IN
        SELECT e.task_id, e.date_string, e.executed_at
        FROM public.executions e
        WHERE e.user_id = v_prof.id
      LOOP
        SELECT EXISTS (
          SELECT 1 FROM public.activity_logs al
          WHERE al.user_id = v_prof.id
            AND al.created_at::date = CASE
              WHEN v_exec.date_string ~ '^\d{4}-\d{2}-\d{2}$' THEN v_exec.date_string::date
              ELSE v_exec.executed_at::date
            END
            AND (al.action_type ILIKE ('%' || v_exec.task_id || '%') OR al.action_type ILIKE '%Timetable%' OR al.action_type ILIKE '%Execution%')
        ) INTO v_has_log;

        IF NOT v_has_log THEN
          INSERT INTO public.activity_logs (user_id, action_type, pillar, xp_earned, created_at, source)
          VALUES (
            v_prof.id,
            format('[Audit Backfill] Execution: Task #%s', v_exec.task_id),
            'Mind',
            0,
            v_exec.executed_at,
            'sql_reconcile'
          );
          v_backfill_count := v_backfill_count + 1;
        END IF;
      END LOOP;
    END IF;

    -- Calculate net activity ledger sums per pillar (table alias prevents ambiguity with RETURNS TABLE user_id)
    SELECT
      COALESCE(SUM(CASE WHEN al.pillar = 'Study' THEN al.xp_earned ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN al.pillar = 'Health' THEN al.xp_earned ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN al.pillar = 'Finance' THEN al.xp_earned ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN al.pillar NOT IN ('Study','Health','Finance') OR al.pillar IS NULL THEN al.xp_earned ELSE 0 END), 0),
      GREATEST(0, COALESCE(SUM(al.xp_earned), 0))
    INTO v_ledger_study, v_ledger_health, v_ledger_finance, v_ledger_mind, v_ledger_total
    FROM public.activity_logs al
    WHERE al.user_id = v_prof.id;

    v_study := GREATEST(0, COALESCE((v_prof.pillar_xp->>'Study')::INTEGER, 0));
    v_health := GREATEST(0, COALESCE((v_prof.pillar_xp->>'Health')::INTEGER, 0));
    v_finance := GREATEST(0, COALESCE((v_prof.pillar_xp->>'Finance')::INTEGER, 0));
    v_mind := GREATEST(0, COALESCE((v_prof.pillar_xp->>'Mind')::INTEGER, 0));

    v_reconciled_study := GREATEST(v_study, v_ledger_study);
    v_reconciled_health := GREATEST(v_health, v_ledger_health);
    v_reconciled_finance := GREATEST(v_finance, v_ledger_finance);
    v_reconciled_mind := GREATEST(v_mind, v_ledger_mind);
    v_pillar_sum := v_reconciled_study + v_reconciled_health + v_reconciled_finance + v_reconciled_mind;
    v_after_xp := GREATEST(v_prof.total_xp, v_ledger_total, v_pillar_sum);
    IF v_after_xp > v_pillar_sum THEN
      v_reconciled_mind := v_reconciled_mind + (v_after_xp - v_pillar_sum);
      v_pillar_sum := v_after_xp;
    END IF;
    v_recovered := GREATEST(0, v_after_xp - v_prof.total_xp);

    IF v_recovered > 0
       OR v_reconciled_study <> v_study
       OR v_reconciled_health <> v_health
       OR v_reconciled_finance <> v_finance
       OR v_reconciled_mind <> v_mind THEN
      v_settings := v_prof.settings - 'activeSlumpNotice';
      UPDATE public.profiles pr
      SET
        total_xp = v_after_xp,
        pillar_xp = jsonb_build_object(
          'Study', v_reconciled_study,
          'Health', v_reconciled_health,
          'Finance', v_reconciled_finance,
          'Mind', v_reconciled_mind
        ),
        settings = v_settings
      WHERE pr.id = v_prof.id;

      IF v_recovered > 0 THEN
        -- Idempotent 0-XP checkpoint (preserves ledger invariant on re-runs)
        INSERT INTO public.activity_logs (user_id, action_type, pillar, xp_earned, xp_balance_after, created_at, source)
        VALUES (
          v_prof.id,
          format('[Audit Sync] Restored +%s unlogged XP to match Ledger (Bal: %s)', v_recovered, v_after_xp),
          'Mind',
          0,
          v_after_xp,
          NOW(),
          'sql_reconcile'
        );
      END IF;
    END IF;

    v_baseline := COALESCE((v_prof.settings->>'baselineLevel')::INTEGER, 0);
    v_disp_level := public.calculate_display_level(v_after_xp, v_baseline);
    v_rank := public.get_rank_for_level(v_disp_level);

    RETURN QUERY SELECT
      v_prof.id,
      v_prof.total_xp,
      v_after_xp,
      v_recovered,
      v_backfill_count,
      v_disp_level,
      v_rank;
  END LOOP;
END;
$$;

COMMIT;

-- Execute one-time idempotent audit across all profiles immediately on migration
SELECT * FROM public.reconcile_user_progression(NULL);
