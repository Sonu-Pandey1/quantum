import { supabase } from './supabaseClient';
import type { AriseWorkoutSessionRecord, MuscleGroup } from './ariseData';

/**
 * Syncs a completed or edited normalized workout session and its child sets
 * to Supabase `public.workout_sessions` + `public.workout_sets` (non-fatal).
 */
export async function syncWorkoutSessionToSupabase(session: AriseWorkoutSessionRecord): Promise<void> {
  if (!supabase || !session?.sessionId) return;
  try {
    const { data: { session: authSession } } = await supabase.auth.getSession();
    const userId = authSession?.user?.id;
    if (!userId) return;

    const { data: upsertedRow, error: sessErr } = await supabase
      .from('workout_sessions')
      .upsert(
        {
          user_id: userId,
          client_session_id: session.sessionId,
          session_date: session.date,
          quest_title: session.questTitle,
          program_id: session.programId || null,
          equipment_mode: session.equipmentMode || 'Full gym',
          started_at: session.startedAtMs ? new Date(session.startedAtMs).toISOString() : null,
          ended_at: session.endedAtMs ? new Date(session.endedAtMs).toISOString() : null,
          duration_mins: Math.max(1, Math.round(session.durationMins || 1)),
          sets_completed: Math.max(0, Math.round(session.setsCompleted || 0)),
          total_sets: Math.max(0, Math.round(session.totalSets || 0)),
          total_volume_kg: Math.max(0, Number(session.totalVolumeKg) || 0),
          xp_earned: Math.max(0, Math.round(session.xpAward || 0)),
          is_partial: Boolean(session.isPartial),
        },
        { onConflict: 'user_id,client_session_id' }
      )
      .select('id')
      .single();

    if (sessErr || !upsertedRow?.id) {
      if (sessErr) console.warn('[AriseSync] workout_sessions upsert warning:', sessErr.message);
      return;
    }

    const dbSessionId = upsertedRow.id as string;
    // Replace child sets cleanly for idempotent edit/re-sync
    await supabase.from('workout_sets').delete().eq('session_id', dbSessionId).eq('user_id', userId);

    const setRows: Array<Record<string, unknown>> = [];
    for (const ex of session.exercises || []) {
      for (const st of ex.sets || []) {
        setRows.push({
          session_id: dbSessionId,
          user_id: userId,
          exercise_id: ex.exerciseId,
          exercise_name: ex.name,
          muscle_group: ex.muscleGroup,
          set_index: st.setIndex,
          weight_kg: Math.max(0, Number(st.weightKg) || 0),
          reps: Math.max(0, Math.round(st.reps || 0)),
          completed: Boolean(st.completed),
        });
      }
    }

    if (setRows.length > 0) {
      const { error: setsErr } = await supabase.from('workout_sets').insert(setRows);
      if (setsErr) console.warn('[AriseSync] workout_sets insert warning:', setsErr.message);
    }
  } catch (err) {
    console.warn('[AriseSync] workout sync failed:', err);
  }
}

/**
 * Fetches normalized workout sessions & child sets from Supabase for cross-device hydration.
 */
export async function fetchWorkoutHistoryFromSupabase(): Promise<AriseWorkoutSessionRecord[]> {
  if (!supabase) return [];
  try {
    const { data: { session: authSession } } = await supabase.auth.getSession();
    const userId = authSession?.user?.id;
    if (!userId) return [];

    const { data: rows, error } = await supabase
      .from('workout_sessions')
      .select('*, workout_sets(*)')
      .eq('user_id', userId)
      .order('session_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(40);

    if (error || !Array.isArray(rows)) return [];

    interface DbWorkoutSetRow {
      exercise_id?: string | null;
      exercise_name?: string | null;
      muscle_group?: string | null;
      set_index?: number | null;
      weight_kg?: number | null;
      reps?: number | null;
      completed?: boolean | null;
    }
    interface DbWorkoutSessionRow {
      id: string;
      client_session_id?: string | null;
      session_date: string;
      quest_title?: string | null;
      program_id?: string | null;
      equipment_mode?: string | null;
      started_at?: string | null;
      ended_at?: string | null;
      duration_mins?: number | null;
      sets_completed?: number | null;
      total_sets?: number | null;
      total_volume_kg?: number | null;
      xp_earned?: number | null;
      is_partial?: boolean | null;
      workout_sets?: DbWorkoutSetRow[] | null;
    }

    return (rows as DbWorkoutSessionRow[]).map((r) => {
      const setsArr = Array.isArray(r.workout_sets) ? r.workout_sets : [];
      const exMap = new Map<
        string,
        {
          exerciseId: string;
          name: string;
          muscleGroup: MuscleGroup;
          sets: Array<{ setIndex: number; weightKg: number; reps: number; completed: boolean }>;
        }
      >();
      for (const st of setsArr) {
        const key = String(st.exercise_id || st.exercise_name);
        if (!exMap.has(key)) {
          exMap.set(key, {
            exerciseId: String(st.exercise_id || key),
            name: String(st.exercise_name || 'Exercise'),
            muscleGroup: (st.muscle_group || 'Chest') as MuscleGroup,
            sets: [],
          });
        }
        exMap.get(key)!.sets.push({
          setIndex: Number(st.set_index) || 1,
          weightKg: Number(st.weight_kg) || 0,
          reps: Number(st.reps) || 0,
          completed: Boolean(st.completed),
        });
      }
      exMap.forEach(ex => ex.sets.sort((a, b) => a.setIndex - b.setIndex));

      return {
        sessionId: String(r.client_session_id || r.id),
        date: String(r.session_date),
        questTitle: String(r.quest_title || 'Arise Quest'),
        programId: r.program_id || undefined,
        equipmentMode: String(r.equipment_mode || 'Full gym'),
        startedAtMs: r.started_at ? new Date(r.started_at).getTime() : 0,
        endedAtMs: r.ended_at ? new Date(r.ended_at).getTime() : 0,
        durationMins: Number(r.duration_mins) || 1,
        setsCompleted: Number(r.sets_completed) || 0,
        totalSets: Number(r.total_sets) || 0,
        totalVolumeKg: Number(r.total_volume_kg) || 0,
        xpAward: Number(r.xp_earned) || 0,
        isPartial: Boolean(r.is_partial),
        exercises: Array.from(exMap.values()),
      };
    });
  } catch {
    return [];
  }
}
