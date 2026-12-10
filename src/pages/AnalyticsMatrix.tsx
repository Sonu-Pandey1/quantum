import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area, CartesianGrid } from 'recharts';
import { Target, Activity, Flame, ShieldAlert, Zap } from 'lucide-react';
import { useProgression } from '../hooks/useProgression';
import { useEngagement } from '../hooks/useEngagement';
import { AIPillarDiagnostic } from '../components/AIPillarDiagnostic';
import { getLocalDateString, readLocalActivityLogs } from '../lib/utils';

function addDays(d: Date, n: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
}

export function AnalyticsMatrix() {
  const { state } = useProgression();
  const { stats: engagementStats } = useEngagement();
  const uid = state.userId || state.displayName || 'operator';
  const today = new Date();
  const todayStr = getLocalDateString(today);

  // Live Current Mass from bio-telemetry or health ledger (0 if unlogged — no fake defaults)
  const currentMass = useMemo(() => {
    try {
      const ledgerRaw = localStorage.getItem(`quantum_health_ledger_${uid}`);
      if (ledgerRaw) {
        const parsed = JSON.parse(ledgerRaw);
        if (Array.isArray(parsed)) {
          const w = parsed.find((e: any) => (e.category === 'mass' || e.category === 'weight') && Number(e.value) > 0);
          if (w) return Number(w.value);
        }
      }
      const prefix = `quantum_pulse_bio_${uid}_`;
      const dates: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) dates.push(k.slice(prefix.length));
      }
      dates.sort((a, b) => b.localeCompare(a));
      for (const d of dates) {
        const parsed = JSON.parse(localStorage.getItem(`${prefix}${d}`) || '{}');
        if (Number(parsed.weightKg) > 0) return Number(parsed.weightKg);
      }
    } catch {}
    return 0;
  }, [uid, todayStr]);

  // Real 7-day Weight Trend (carries last known real weight; zero fabricated slopes)
  const weightData = useMemo(() => {
    const data: { day: string; weight: number }[] = [];
    let lastKnown = currentMass;

    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      const dStr = getLocalDateString(d);
      const dayLabel = i === 0 ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' });

      const saved = localStorage.getItem(`quantum_pulse_bio_${uid}_${dStr}`);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Number(parsed.weightKg) > 0) lastKnown = Number(parsed.weightKg);
        } catch {}
      }
      data.push({ day: dayLabel, weight: Number(lastKnown.toFixed(1)) });
    }
    return data;
  }, [uid, currentMass]);

  // Real 7-day Execution Velocity Score (Habits + Timetable Executions + Engine Logs, 0% on inactive days)
  const executionData = useMemo(() => {
    const data: { name: string; score: number }[] = [];
    const savedLogs = localStorage.getItem(`quantum_pulse_logs_${uid}`);
    const savedHabits = localStorage.getItem(`quantum_pulse_habits_${uid}`);
    const execLogs = Array.isArray(state.settings?.execution_logs) ? state.settings.execution_logs : [];

    let habitsList: any[] = [];
    if (savedHabits) {
      try {
        const p = JSON.parse(savedHabits);
        if (Array.isArray(p)) habitsList = p;
      } catch {}
    }

    let logs: Record<string, number> = {};
    if (savedLogs) {
      try { logs = JSON.parse(savedLogs); } catch {}
    }

    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      const dStr = getLocalDateString(d);
      const dayName = d.toLocaleDateString(undefined, { weekday: 'short' });

      let done = 0;
      let total = habitsList.length;

      habitsList.forEach(h => {
        const req = h.habitType === 'counter' ? (h.dailyGoal || 1) : 1;
        const val = logs[`${h.id}_${dStr}`] || 0;
        if (val >= req) done++;
      });

      const dayExecRaw =
        localStorage.getItem(`quantum_exec_${uid}_${dStr}`) ||
        localStorage.getItem(`quantum_exec_default_${dStr}`);
      let dayExecCount = 0;
      if (dayExecRaw) {
        try {
          const arr = JSON.parse(dayExecRaw);
          if (Array.isArray(arr)) dayExecCount = arr.length;
        } catch {}
      }
      const settingsDayCount = execLogs.filter((l: any) => l.date === dStr && l.status === 'completed').length;
      const completedBlocks = Math.max(dayExecCount, settingsDayCount);

      if (completedBlocks > 0) {
        done += completedBlocks;
        total += Math.max(completedBlocks, Array.isArray(state.settings?.timetable) ? state.settings.timetable.length : completedBlocks);
      }

      const calculated = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      data.push({ name: dayName, score: calculated });
    }
    return data;
  }, [uid, state.settings?.execution_logs, state.settings?.timetable]);

  const streakDays = state.streakCount || 0;

  // Real 7-Day Measurable Outcomes (placed above Ranks & XP)
  const weeklyOutcomes = useMemo(() => {
    const cutoffStr = getLocalDateString(addDays(today, -6));
    const execLogs = Array.isArray(state.settings?.execution_logs) ? state.settings.execution_logs : [];
    const weekExecs = execLogs.filter((l: any) => String(l?.date || '') >= cutoffStr && l?.status !== 'skipped');
    const focusMinutes = weekExecs.reduce((sum: number, l: any) => sum + (Number(l?.duration_spent ?? l?.duration_spent_mins ?? 0) || 0), 0);

    const workouts: any[] = Array.isArray(state.settings?.ariseWorkoutHistory) ? state.settings.ariseWorkoutHistory : [];
    const weekWorkouts = workouts.filter((w: any) => String(w?.date || '') >= cutoffStr);
    const totalVolumeKg = weekWorkouts.reduce((sum: number, w: any) => sum + (Number(w?.totalVolumeKg) || 0), 0);

    const commsList: any[] = Array.isArray(state.settings?.commsHistory) ? state.settings.commsHistory : [];
    const weekComms = commsList.filter((c: any) => String(c?.date || '') >= cutoffStr);
    const timedComms = weekComms.filter((c: any) => Number(c?.wpm) > 0 && Number(c?.durationSec) > 0);
    const avgWpm = timedComms.length > 0
      ? Math.round(timedComms.reduce((s: number, c: any) => s + Number(c.wpm), 0) / timedComms.length)
      : null;

    const localLogs = readLocalActivityLogs(uid);
    const mergedLogs = [
      ...((engagementStats?.recentActivity || []).map(item => ({
        date: getLocalDateString(new Date(item.timestamp)),
        pillar: item.pillar,
        xp: item.xp,
        type: item.type,
      }))),
      ...localLogs.map(item => ({
        date: getLocalDateString(new Date(item.created_at)),
        pillar: item.pillar,
        xp: item.xp_earned,
        type: item.action_type,
      })),
    ];
    const seenKeys = new Set<string>();
    const drillsSolved = mergedLogs.filter(l => {
      if (l.date < cutoffStr || l.pillar !== 'Study' || Number(l.xp) <= 0 || !/Solved|Challenge|Protocol/i.test(String(l.type || ''))) {
        return false;
      }
      const k = `${l.date}|${l.type}|${l.xp}`;
      if (seenKeys.has(k)) return false;
      seenKeys.add(k);
      return true;
    }).length;

    return {
      focusMinutes,
      focusSessions: weekExecs.length,
      workoutCount: weekWorkouts.length,
      totalVolumeKg,
      commsCount: weekComms.length,
      avgWpm,
      drillsSolved,
    };
  }, [state.settings?.execution_logs, state.settings?.ariseWorkoutHistory, state.settings?.commsHistory, engagementStats?.recentActivity, uid]);

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="flex flex-col h-full w-full relative z-10 overflow-hidden"
    >
      <div className="flex-1 overflow-y-auto p-4 md:p-8 pb-32 md:pb-8 space-y-6 scrollbar-none">
        <div className="flex items-center space-x-3 mb-2">
          <Zap className="text-primary" size={28} />
          <div>
            <h1 className="text-2xl font-bold text-textMain">Weekly Review &amp; Analytics Matrix</h1>
            <p className="text-xs text-textMuted">Real measurable outcomes first · Progression ranks second</p>
          </div>
        </div>

        {/* 7-Day Real Outcomes First Banner */}
        <div className="glass-panel p-5 rounded-3xl border border-emerald-500/20 bg-emerald-500/[0.03] space-y-3">
          <h2 className="text-xs font-black uppercase tracking-widest text-emerald-400">
            Last 7 Days · Real Measurable Outcomes
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-black/35 border border-white/10">
              <p className="text-[10px] font-black uppercase text-textMuted">Deep Focus</p>
              <p className="text-xl font-black font-mono text-white mt-0.5">{weeklyOutcomes.focusMinutes}m</p>
              <p className="text-[10px] text-textMuted">{weeklyOutcomes.focusSessions} sessions logged</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-black/35 border border-white/10">
              <p className="text-[10px] font-black uppercase text-textMuted">Skill Drills Mastered</p>
              <p className="text-xl font-black font-mono text-blue-300 mt-0.5">{weeklyOutcomes.drillsSolved}</p>
              <p className="text-[10px] text-textMuted">Validated concept solves</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-black/35 border border-white/10">
              <p className="text-[10px] font-black uppercase text-textMuted">Comms Rehearsals</p>
              <p className="text-xl font-black font-mono text-cyan-300 mt-0.5">{weeklyOutcomes.commsCount}</p>
              <p className="text-[10px] text-textMuted">
                {weeklyOutcomes.avgWpm ? `Avg Pace: ${weeklyOutcomes.avgWpm} WPM` : 'Drafts & timed drills'}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-black/35 border border-white/10">
              <p className="text-[10px] font-black uppercase text-textMuted">Arise Training</p>
              <p className="text-xl font-black font-mono text-emerald-300 mt-0.5">{weeklyOutcomes.workoutCount} sessions</p>
              <p className="text-[10px] text-textMuted">{weeklyOutcomes.totalVolumeKg.toLocaleString()} kg lifted</p>
            </div>
          </div>
        </div>

        {/* Top KPIs */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="glass-panel p-6 flex flex-col items-center justify-center text-center">
            <Flame className="text-orange-500 mb-2" size={32} />
            <p className="text-3xl font-bold text-textMain">{streakDays} {streakDays === 1 ? 'Day' : 'Days'}</p>
            <p className="text-xs text-textMuted uppercase tracking-widest mt-1">Current Streak</p>
          </div>
          <div className="glass-panel p-6 flex flex-col items-center justify-center text-center">
            <Activity className="text-emerald-500 mb-2" size={32} />
            <p className="text-3xl font-bold text-textMain">{currentMass > 0 ? `${currentMass.toFixed(1)} kg` : 'Unlogged'}</p>
            <p className="text-xs text-textMuted uppercase tracking-widest mt-1">Current Mass</p>
          </div>
          <div className="glass-panel p-6 flex flex-col items-center justify-center text-center">
            <ShieldAlert className="text-blue-500 mb-2" size={32} />
            <p className="text-3xl font-bold text-textMain">Lv.{state.totalLevel}</p>
            <p className="text-xs text-textMuted uppercase tracking-widest mt-1">{state.rank}</p>
          </div>
        </div>

        {/* AI Live Pillar Skill Growth Diagnostic Report */}
        <AIPillarDiagnostic />

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Execution Velocity */}
          <div className="glass-panel p-6 flex flex-col h-[350px]">
            <h3 className="text-lg font-semibold text-textMain mb-4 flex items-center">
              <Target size={18} className="mr-2 text-primary" /> Execution Velocity
            </h3>
            <div className="flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={executionData}>
                  <defs>
                    <linearGradient id="colorScore" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis dataKey="name" stroke="#64748b" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 100]} stroke="#64748b" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: '8px' }}
                    itemStyle={{ color: '#3b82f6' }}
                  />
                  <Area type="monotone" dataKey="score" stroke="#3b82f6" strokeWidth={3} fillOpacity={1} fill="url(#colorScore)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Mass Reduction Trend */}
          <div className="glass-panel p-6 flex flex-col h-[350px]">
            <h3 className="text-lg font-semibold text-textMain mb-4 flex items-center">
              <Activity size={18} className="mr-2 text-emerald-500" /> Mass Reduction Trend
            </h3>
            <div className="flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={weightData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis dataKey="day" stroke="#64748b" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis domain={['dataMin - 0.5', 'dataMax + 0.5']} stroke="#64748b" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#1e293b', borderRadius: '8px' }}
                    itemStyle={{ color: '#10b981' }}
                  />
                  <Line type="monotone" dataKey="weight" stroke="#10b981" strokeWidth={3} dot={{ fill: '#10b981', r: 4 }} activeDot={{ r: 6, fill: '#fff' }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export default AnalyticsMatrix;
