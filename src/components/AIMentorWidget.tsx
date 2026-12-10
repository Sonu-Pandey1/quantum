import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Sparkles, Shield, Flame, Clock, 
  Zap, Brain, Dumbbell, 
  Briefcase, Heart, X, Compass, Mic
} from 'lucide-react';
import { useProgression, type Pillar } from '../hooks/useProgression';
import { useTimetable } from '../hooks/useTimetable';
import { getStoredTimetableTasks, SCHEDULE } from './EngineCard';
import { 
  generateMentorTelemetry, 
  getBareMinimumProtocol, 
  type MentorStateTelemetry 
} from '../lib/mentorEngine';
import { getLocalDateString, isAuthenticatedUid } from '../lib/utils';
import { generateWholeAppBriefing } from '../lib/aiService';
import { audio } from '../lib/audio';
import toast from 'react-hot-toast';

interface AIMentorWidgetProps {
  onNavigateToTimetable?: () => void;
  onNavigateToVideos?: () => void;
  onNavigateToTargets?: () => void;
}

export function AIMentorWidget({
  onNavigateToTimetable,
  onNavigateToVideos,
  onNavigateToTargets
}: AIMentorWidgetProps) {
  const { state, addXp, updateProfile, refuelStreakShield } = useProgression();
  const userId = state.userId || state.displayName || 'default';
  const todayStr = getLocalDateString();
  const [aiTailoredEdge, setAiTailoredEdge] = useState<string>('');
  const [customEdgeInput, setCustomEdgeInput] = useState<string>('');
  const [tailoringEdge, setTailoringEdge] = useState<boolean>(false);
  const [claimingEdge, setClaimingEdge] = useState<boolean>(false);

  const onePercentHistory: Array<{ date: string; pillar: Pillar; challenge: string; xpAwarded: number }> = useMemo(
    () => (Array.isArray(state.settings?.onePercentHistory) ? state.settings.onePercentHistory : []),
    [state.settings?.onePercentHistory]
  );
  const todayEdgeDone = useMemo(
    () => onePercentHistory.some(h => h?.date === todayStr),
    [onePercentHistory, todayStr]
  );
  const realEdgeMultiplier = useMemo(
    () => Math.pow(1.01, onePercentHistory.length).toFixed(2),
    [onePercentHistory.length]
  );
  
  const { tasks, completions } = useTimetable(userId, state.settings?.timetable);
  const [currentTimeStr, setCurrentTimeStr] = useState<string>('');
  const [showFloorModal, setShowFloorModal] = useState(false);
  const [floorPillar, setFloorPillar] = useState<Pillar>('Health');
  const [floorRunning, setFloorRunning] = useState(false);
  const [floorTimerSeconds, setFloorTimerSeconds] = useState(300); // 5 min default

  // Keep clock refreshed every 10 seconds for real-time directive synchronization
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTimeStr(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 10000);
    return () => clearInterval(interval);
  }, []);

  // Direct timetable schedule synchronization matching EngineCard
  const [activeSchedule, setActiveSchedule] = useState<any[]>(() => {
    const stored = getStoredTimetableTasks(userId, state.displayName, state.settings?.timetable);
    return stored.length > 0 ? stored : (tasks.length > 0 ? tasks : SCHEDULE);
  });

  useEffect(() => {
    const handleSync = () => {
      const stored = getStoredTimetableTasks(userId, state.displayName, state.settings?.timetable);
      const next = stored.length > 0 ? stored : (tasks.length > 0 ? tasks : SCHEDULE);
      const serialized = JSON.stringify(next);
      setActiveSchedule(prev => (JSON.stringify(prev) === serialized ? prev : next));
    };
    handleSync();
    window.addEventListener('quantum_timetable_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('quantum_timetable_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [userId, state.displayName, state.settings?.timetable, tasks]);

  // Today's schedule tasks
  const todayDow = new Date().getDay();
  const todayTasks = useMemo(() => {
    const filtered = activeSchedule.filter((t: any) => 
      t.dayOfWeek === undefined || t.dayOfWeek === null || t.dayOfWeek === todayDow || t.day_of_week === todayDow
    );
    return filtered.length > 0 ? filtered : activeSchedule;
  }, [activeSchedule, todayDow]);

  // Unified completions scanning all app keys (EngineCard, CommandDeck, TimetableHub)
  const [allCompletions, setAllCompletions] = useState<string[]>(() => {
    const todayStr = getLocalDateString();
    const set = new Set<string>();
    completions.forEach((c: any) => {
      if (c?.completed !== false && (c?.task_id || c?.id)) set.add(String(c.task_id || c.id));
    });
    const execKeys = isAuthenticatedUid(userId)
      ? [`quantum_exec_${userId}_${todayStr}`]
      : [
          `quantum_exec_${userId}_${todayStr}`,
          `quantum_exec_default_${todayStr}`,
          `quantum_exec_${todayStr}`,
        ];
    const compKeys = isAuthenticatedUid(userId)
      ? [`quantum_daily_completions_${userId}_${todayStr}`]
      : [
          `quantum_daily_completions_${userId}_${todayStr}`,
          `quantum_daily_completions_default_${todayStr}`,
          `quantum_daily_completions_${todayStr}`,
        ];
    [...execKeys, ...compKeys].forEach(k => {
      const raw = localStorage.getItem(k);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            parsed.forEach((item: any) => {
              if (typeof item === 'string' || typeof item === 'number') set.add(String(item));
              else if (item?.task_id) set.add(String(item.task_id));
              else if (item?.id) set.add(String(item.id));
            });
          }
        } catch {}
      }
    });
    return Array.from(set);
  });

  useEffect(() => {
    const refreshCompletions = () => {
      const todayStr = getLocalDateString();
      const set = new Set<string>();
      completions.forEach((c: any) => {
        if (c?.completed !== false && (c?.task_id || c?.id)) set.add(String(c.task_id || c.id));
      });
      const legacyExecKeys = isAuthenticatedUid(userId)
        ? [`quantum_exec_${userId}_${todayStr}`]
        : [
            `quantum_exec_${userId}_${todayStr}`,
            `quantum_exec_default_${todayStr}`,
            `quantum_exec_${todayStr}`,
          ];
      const legacyCompKeys = isAuthenticatedUid(userId)
        ? [`quantum_daily_completions_${userId}_${todayStr}`]
        : [
            `quantum_daily_completions_${userId}_${todayStr}`,
            `quantum_daily_completions_default_${todayStr}`,
            `quantum_daily_completions_${todayStr}`,
          ];
      [...legacyExecKeys, ...legacyCompKeys].forEach(k => {
        const raw = localStorage.getItem(k);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed.forEach((item: any) => {
                if (typeof item === 'string' || typeof item === 'number') set.add(String(item));
                else if (item?.task_id) set.add(String(item.task_id));
                else if (item?.id) set.add(String(item.id));
              });
            }
          } catch {}
        }
      });
      const nextCompletions = Array.from(set);
      const serialized = JSON.stringify(nextCompletions);
      setAllCompletions(prev => (JSON.stringify(prev) === serialized ? prev : nextCompletions));
    };
    refreshCompletions();
    window.addEventListener('quantum_timetable_updated', refreshCompletions);
    window.addEventListener('storage', refreshCompletions);
    return () => {
      window.removeEventListener('quantum_timetable_updated', refreshCompletions);
      window.removeEventListener('storage', refreshCompletions);
    };
  }, [completions, userId]);

  // Compute 360-degree Mentor Telemetry with unified synchronized tasks
  const telemetry: MentorStateTelemetry = useMemo(() => {
    return generateMentorTelemetry({
      levels: state.level,
      xp: state.xp,
      streak: state.streakCount,
      shields: state.settings?.streakShields !== undefined
        ? Number(state.settings.streakShields)
        : Math.min(3, Math.floor(state.streakCount / 7)),
      tasks: todayTasks,
      completions: allCompletions,
      userId,
      lastActivityDate: state.lastActivityDate
    });
  }, [state, todayTasks, allCompletions, userId, currentTimeStr]);

  // Handle Survival Floor execution
  const activeProtocol = useMemo(() => getBareMinimumProtocol(floorPillar), [floorPillar]);

  // Floor timer countdown
  useEffect(() => {
    let t: any;
    if (floorRunning && floorTimerSeconds > 0) {
      t = setInterval(() => setFloorTimerSeconds(s => s - 1), 1000);
    }
    return () => clearInterval(t);
  }, [floorRunning, floorTimerSeconds]);

  const handleLaunchSurvivalFloor = (pillar: Pillar = 'Health') => {
    audio.playClick();
    setFloorPillar(pillar);
    const p = getBareMinimumProtocol(pillar);
    setFloorTimerSeconds(p.durationMinutes * 60);
    setFloorRunning(true);
    setShowFloorModal(true);
  };

  const handleCompleteSurvivalFloor = async () => {
    audio.playSuccess();
    try {
      await addXp(floorPillar, `Bare Minimum Floor (${activeProtocol.title})`, activeProtocol.xpAward);
      toast.success(`🌟 Identity Floor Secured! +${activeProtocol.xpAward} XP. Streak protected and decay halted!`, {
        duration: 5000,
        icon: '🛡️'
      });
      setShowFloorModal(false);
      setFloorRunning(false);
    } catch (e) {
      toast.error('Failed to log survival floor.');
    }
  };

  const pillarIcons: Record<Pillar, any> = {
    Study: Brain,
    Health: Dumbbell,
    Finance: Briefcase,
    Mind: Heart,
    Comms: Mic,
  };

  const BottleneckIcon = pillarIcons[telemetry.pillarDiagnostic.bottleneck.pillar] || Brain;

  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0c0f18]/95 via-[#0a0a0e] to-[#120e18]/95 border border-white/10 p-5 md:p-7 shadow-2xl md:backdrop-blur-2xl">
      {/* Background ambient lighting */}
      <div className="hidden md:block absolute -top-24 -right-24 w-80 h-80 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="hidden md:block absolute -bottom-24 -left-24 w-80 h-80 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* Header bar */}
      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-primary/30 to-purple-500/30 border border-primary/40 flex items-center justify-center text-primary shadow-[0_0_20px_rgba(59,130,246,0.3)]">
            <Sparkles size={24} className="animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-primary">Quantum AI Mentor</span>
              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${
                telemetry.slumpRisk === 'critical' 
                  ? 'bg-red-500/20 text-red-400 border-red-500/30'
                  : telemetry.reelMeter.tier >= 2 
                    ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                    : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20'
              }`}>
                {telemetry.slumpRisk === 'critical' ? '🚨 Slump Intervention' : (telemetry.reelMeter.tier >= 2 ? '⚠️ Guardian Mode' : '⚡ Commander Active')}
              </span>
            </div>
            <h3 className="text-lg font-black text-textMain tracking-tight">The 1% Compounding Overseer</h3>
          </div>
        </div>

        {/* Quick telemetry indicators */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Shields */}
          <div 
            onClick={() => { audio.playClick(); refuelStreakShield(100); }}
            title="Streak Shields protect against 1 missed day (earned every 5-7 days or refuel with 100 XP)"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 hover:border-primary/40 cursor-pointer transition-all"
          >
            <Shield size={14} className={telemetry.shieldStatus.shields > 0 ? 'text-primary' : 'text-textMuted'} />
            <span className="text-xs font-black text-textMain">{telemetry.shieldStatus.shields}/{telemetry.shieldStatus.maxShields}</span>
            <span className="text-[9px] uppercase tracking-wider text-textMuted font-bold">Shields</span>
          </div>

          {/* Reel Meter */}
          <div 
            onClick={() => { audio.playClick(); onNavigateToVideos?.(); }}
            title="Daily Reel Watch Meter: Reels past 3 spill over into Mind, Study, Health, and Finance XP deductions"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border cursor-pointer transition-all ${
              telemetry.reelMeter.tier === 0
                ? 'bg-white/[0.04] border-white/10 hover:border-white/20'
                : telemetry.reelMeter.tier === 1
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                  : 'bg-red-500/15 border-red-500/40 text-red-400'
            }`}
          >
            <Flame size={14} className={telemetry.reelMeter.tier >= 2 ? 'text-red-400 animate-bounce' : 'text-purple-400'} />
            <span className="text-xs font-black">{telemetry.reelMeter.count} Reels</span>
            <span className="text-[9px] uppercase tracking-wider opacity-70">
              {telemetry.reelMeter.tier === 0 ? 'Safe Buffer' : `Tier ${telemetry.reelMeter.tier}`}
            </span>
          </div>

          {/* Targets Link */}
          {onNavigateToTargets && (
            <button
              onClick={() => { audio.playClick(); onNavigateToTargets(); }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 text-xs font-bold transition-all cursor-pointer"
            >
              <Compass size={14} />
              <span>Vision & Goals</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Tactical Directive & Active Block Pacing */}
      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-3 gap-4 mb-5">
        {/* Left 2 Cols: Directive & 1% Overload Target */}
        <div className="lg:col-span-2 p-5 rounded-2xl bg-white/[0.02] border border-white/8 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-primary flex items-center gap-1.5">
                <Zap size={13} />
                Today's Tactical Directive
              </span>
              <span className="text-[10px] font-mono text-textMuted">{currentTimeStr}</span>
            </div>
            <p className="text-sm font-semibold text-textMain leading-relaxed">
              {telemetry.tacticalDirective}
            </p>
          </div>

          {/* 1% Real-World Progressive Edge Banner (Actionable & Cloud Synced) */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-primary/10 via-purple-500/10 to-transparent border border-primary/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-primary/20 text-primary shrink-0">
                  <Flame size={15} />
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-primary block">
                    Real 1% Better Today · {onePercentHistory.length} Wins ({realEdgeMultiplier}x Growth)
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={tailoringEdge}
                onClick={async () => {
                  setTailoringEdge(true);
                  try {
                    const b = await generateWholeAppBriefing(state);
                    setAiTailoredEdge(b.onePercentAction);
                    setCustomEdgeInput(b.onePercentAction);
                    toast.success(`AI prescribed 1% edge for ${b.bottleneckPillar === 'Health' ? 'Body' : b.bottleneckPillar}!`);
                  } finally {
                    setTailoringEdge(false);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/30 text-[10px] font-black uppercase text-purple-200 flex items-center gap-1"
              >
                <Sparkles size={11} />
                {tailoringEdge ? 'Analyzing...' : 'AI Tailor'}
              </button>
            </div>

            <p className="text-xs text-textMain/95 font-medium leading-relaxed">
              {aiTailoredEdge || telemetry.onePercentOverloadTarget}
            </p>

            {!todayEdgeDone ? (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={customEdgeInput}
                  onChange={e => setCustomEdgeInput(e.target.value)}
                  placeholder="Optional: type your own 1% upgrade today..."
                  className="flex-1 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-textMain outline-none focus:border-primary"
                />
                <button
                  type="button"
                  disabled={claimingEdge}
                  onClick={async () => {
                    if (claimingEdge || todayEdgeDone) return;
                    setClaimingEdge(true);
                    try {
                      const targetPillar = telemetry.pillarDiagnostic.bottleneck.pillar;
                      const challenge = (customEdgeInput || aiTailoredEdge || telemetry.onePercentOverloadTarget).trim().slice(0, 180);
                      const nextHistory = [
                        { date: todayStr, pillar: targetPillar, challenge, xpAwarded: 20 },
                        ...onePercentHistory.filter(h => h?.date !== todayStr),
                      ].slice(0, 365);
                      await updateProfile({ settings: { onePercentHistory: nextHistory } });
                      await addXp(targetPillar, `1% Daily Edge: ${challenge.slice(0, 50)}`, 20);
                      audio.playSuccess();
                      toast.success(`🔥 1% Better Logged! +20 ${targetPillar === 'Health' ? 'Body' : targetPillar} XP (Edge: ${Math.pow(1.01, nextHistory.length).toFixed(2)}x)`);
                    } finally {
                      setClaimingEdge(false);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-[11px] font-black uppercase tracking-wider shrink-0 transition-all"
                >
                  {claimingEdge ? 'Logging...' : 'Complete 1% Edge (+20 XP)'}
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between text-[11px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
                <span>✓ Today’s 1% Edge Claimed ({onePercentHistory.find(h => h.date === todayStr)?.challenge})</span>
                <span className="font-mono">{realEdgeMultiplier}x</span>
              </div>
            )}
          </div>
        </div>

        {/* Right Col: Active Protocol & Survival Floor Trigger */}
        <div 
          onClick={() => {
            if (onNavigateToTimetable) {
              audio.playClick();
              onNavigateToTimetable();
            }
          }}
          className="p-5 rounded-2xl bg-white/[0.02] border border-white/8 hover:border-primary/30 flex flex-col justify-between space-y-3 cursor-pointer transition-all"
        >
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-textMuted block mb-2 flex items-center gap-1.5">
              <Clock size={13} />
              Active Protocol Pacing
            </span>
            {telemetry.activeBlock.currentTask ? (
              <div>
                <h4 className="text-sm font-bold text-textMain line-clamp-1">
                  {telemetry.activeBlock.currentTask.title || telemetry.activeBlock.currentTask.name}
                </h4>
                <div className="flex items-center justify-between mt-2 text-xs">
                  <span className="text-textMuted">
                    {telemetry.activeBlock.currentTask.start} - {telemetry.activeBlock.currentTask.end || '...'}
                  </span>
                  <span className={`font-bold ${telemetry.activeBlock.isCompleted ? 'text-emerald-400' : 'text-primary'}`}>
                    {telemetry.activeBlock.isCompleted ? 'Completed ✓' : `${telemetry.activeBlock.minutesRemaining}m remaining`}
                  </span>
                </div>
                <div className="w-full bg-white/5 h-1.5 rounded-full mt-2.5 overflow-hidden">
                  <div 
                    className="h-full bg-gradient-to-r from-primary to-purple-500 rounded-full transition-all duration-500" 
                    style={{ width: `${telemetry.activeBlock.blockProgressPercent}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="py-2">
                <p className="text-xs text-textMuted">No scheduled block right now.</p>
                {telemetry.activeBlock.nextTask && (
                  <p className="text-[11px] text-primary/80 mt-1">
                    Up next: {telemetry.activeBlock.nextTask.title || telemetry.activeBlock.nextTask.name} ({telemetry.activeBlock.nextTask.start})
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Survival Floor Action Button */}
          <div className="pt-2 border-t border-white/5">
            <button
              onClick={() => handleLaunchSurvivalFloor(telemetry.pillarDiagnostic.bottleneck.pillar)}
              className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-amber-500/20 to-red-500/20 hover:from-amber-500/30 hover:to-red-500/30 border border-amber-500/30 text-amber-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-[1.02] shadow-lg"
            >
              <Zap size={14} className="text-amber-400" />
              <span>Low Energy? Run 10-Min Floor</span>
            </button>
          </div>
        </div>
      </div>

      {/* Footer Mindset Reframe */}
      <div className="relative z-10 pt-3 border-t border-white/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-textMuted">
        <p className="italic text-[11px] text-textMuted/90 flex-1">
          {telemetry.mindsetShift}
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] uppercase font-bold text-textMuted flex items-center gap-1">
            <BottleneckIcon size={12} className="text-amber-400" />
            Bottleneck: {telemetry.pillarDiagnostic.bottleneck.pillar} (Lv {telemetry.pillarDiagnostic.bottleneck.level})
          </span>
        </div>
      </div>

      {/* Survival Floor Execution Modal */}
      <AnimatePresence>
        {showFloorModal && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-lg rounded-3xl bg-[#0e1017] border border-amber-500/30 p-6 md:p-8 shadow-2xl relative overflow-hidden"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                    <Shield size={20} />
                  </div>
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">Survival Protocol</span>
                    <h3 className="text-lg font-black text-textMain">{activeProtocol.title}</h3>
                  </div>
                </div>
                <button
                  onClick={() => setShowFloorModal(false)}
                  className="p-2 rounded-xl bg-white/5 text-textMuted hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Pillar Selector */}
              <div className="grid grid-cols-5 gap-2 mb-4">
                {(['Health', 'Study', 'Finance', 'Mind', 'Comms'] as Pillar[]).map(p => {
                  const Icon = pillarIcons[p];
                  const isActive = floorPillar === p;
                  return (
                    <button
                      key={p}
                      onClick={() => {
                        audio.playClick();
                        setFloorPillar(p);
                        const proto = getBareMinimumProtocol(p);
                        setFloorTimerSeconds(proto.durationMinutes * 60);
                      }}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition-all ${
                        isActive
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-bold'
                          : 'bg-white/[0.02] border-white/10 text-textMuted hover:text-white'
                      }`}
                    >
                      <Icon size={16} />
                      <span className="text-[10px] uppercase">{p}</span>
                    </button>
                  );
                })}
              </div>

              {/* Timer Display */}
              <div className="my-4 p-4 rounded-2xl bg-white/[0.03] border border-white/5 flex items-center justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-textMuted block">Minimum Survival Countdown</span>
                  <div className="text-3xl font-black font-mono text-textMain mt-0.5">
                    {Math.floor(floorTimerSeconds / 60).toString().padStart(2, '0')}:{(floorTimerSeconds % 60).toString().padStart(2, '0')}
                  </div>
                </div>
                <button
                  onClick={() => setFloorRunning(!floorRunning)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-textMain"
                >
                  {floorRunning ? 'Pause' : 'Resume'}
                </button>
              </div>

              {/* Instructions checklist */}
              <div className="space-y-2.5 my-4">
                <span className="text-[10px] font-black uppercase tracking-widest text-textMuted">Action Steps:</span>
                {activeProtocol.instructions.map((inst, idx) => (
                  <div key={idx} className="flex items-start gap-2.5 text-xs text-textMain/90 bg-white/[0.02] p-3 rounded-xl border border-white/5">
                    <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span>{inst}</span>
                  </div>
                ))}
              </div>

              {/* Confirm Completion */}
              <button
                onClick={handleCompleteSurvivalFloor}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black font-black text-xs uppercase tracking-wider transition-all cursor-pointer shadow-lg mt-2"
              >
                Complete Floor & Protect Streak (+{activeProtocol.xpAward} XP)
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
