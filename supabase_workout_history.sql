-- ============================================================================
-- Quantum OS × Arise 2.0 — Optional Normalized Workout Session Tables
-- ============================================================================
-- Additive schema for dedicated workout_sessions & workout_sets storage with RLS.
-- The app works out-of-the-box via profiles.settings.ariseWorkoutHistory JSONB
-- even before running this migration.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workout_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_session_id TEXT NOT NULL,
  session_date DATE NOT NULL,
  quest_title TEXT NOT NULL,
  program_id TEXT,
  equipment_mode TEXT DEFAULT 'Full gym',
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_mins INTEGER NOT NULL DEFAULT 1,
  sets_completed INTEGER NOT NULL DEFAULT 0,
  total_sets INTEGER NOT NULL DEFAULT 0,
  total_volume_kg NUMERIC NOT NULL DEFAULT 0,
  xp_earned INTEGER NOT NULL DEFAULT 0,
  is_partial BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, client_session_id)
);

CREATE TABLE IF NOT EXISTS public.workout_sets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.workout_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL,
  exercise_name TEXT NOT NULL,
  muscle_group TEXT NOT NULL,
  set_index INTEGER NOT NULL,
  weight_kg NUMERIC NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  completed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.workout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_sets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workout_sessions_owner_policy ON public.workout_sessions;
CREATE POLICY workout_sessions_owner_policy ON public.workout_sessions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS workout_sets_owner_policy ON public.workout_sets;
CREATE POLICY workout_sets_owner_policy ON public.workout_sets
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
