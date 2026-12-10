import { useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Zap, BrainCircuit, CheckCircle2 } from 'lucide-react';
import { useProgression } from '../hooks/useProgression';
import { parseAICommand, executeAIResult } from '../lib/aiActionExecutor';
import { buildFullAppTelemetrySummary, generateWholeAppBriefing, isApiKeyConfigured } from '../lib/aiService';
import toast from 'react-hot-toast';

export function AIPilotWidget() {
  const { state, updateProfile, setTheme, addXp } = useProgression();
  const [loading, setLoading] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [briefing, setBriefing] = useState<{
    headline: string;
    actions: string[];
    onePercentAction: string;
    bottleneckPillar: string;
  } | null>(null);

  const handleAutoSchedule = async () => {
    if (!isApiKeyConfigured()) {
      toast.error('Gemini API Key missing. Add key in AI Counsel or Header to auto-schedule.', { icon: '🔑' });
      return;
    }

    setLoading(true);
    try {
      const userId = state.userId || 'default';
      const nowTime = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
      const fullSummary = buildFullAppTelemetrySummary(state);

      const prompt = `Current time is ${nowTime}. Rebalance and schedule ONLY the REMAINING hours of today cleanly for my ${state.userTrack} track.\nFull App Telemetry:\n${fullSummary}\nInclude: 1) focus block for weakest pillar, 2) Arise Body quest if uncompleted, 3) brief Comms drill, and 4) Mind decompression before sleep.`;

      const result = await parseAICommand(prompt, {
        displayName: state.displayName,
        userTrack: state.userTrack,
        archetype: state.archetype,
        levels: state.level,
        goals: state.goals.join(', '),
        fullSummary,
      });

      await executeAIResult(result, {
        userId,
        updateProfile,
        setTheme,
        addXp,
        reloadTimetable: () => {
          window.dispatchEvent(new Event('quantum_timetable_updated'));
        }
      });

      toast.success('⚡ AI Schedule Applied across your Timetable!', { icon: '📅' });
    } catch (e: any) {
      console.error('Auto schedule failed:', e);
      toast.error(e.message || 'AI Auto-Schedule failed');
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzeWholeApp = async () => {
    setDiagnosing(true);
    try {
      const res = await generateWholeAppBriefing(state);
      setBriefing(res);
      toast.success(isApiKeyConfigured() ? 'Gemini Whole-App Briefing Ready!' : 'Live Telemetry Diagnosis Ready!');
    } catch (e: any) {
      toast.error(e?.message || 'Diagnosis failed');
    } finally {
      setDiagnosing(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      className="p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-primary/10 via-surface to-surfaceHighlight border border-primary/25 relative overflow-hidden shadow-xl space-y-4"
    >
      <div className="absolute top-0 right-0 w-48 h-48 bg-primary/10 rounded-full blur-3xl pointer-events-none" />

      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 relative z-10">
        <div className="flex items-start gap-3.5">
          <div className="p-3 bg-primary/20 border border-primary/30 rounded-2xl text-primary shrink-0 shadow-[0_0_15px_rgba(59,130,246,0.2)]">
            <Sparkles size={22} className="animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-widest text-primary">Proactive Neural Co-Pilot</span>
              <span className="text-[9px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full uppercase">
                5 Pillars · Arise · Vault · Comms
              </span>
            </div>
            <h3 className="text-base font-black text-textMain tracking-tight">
              Good day, {state.displayName || 'Agent'}! Full-App Gemini Brain Ready.
            </h3>
            <p className="text-xs text-textMuted mt-1 max-w-xl leading-relaxed">
              Rank <span className="text-white font-bold">{state.rank}</span> (Level {state.totalLevel}) ·{' '}
              Track <span className="text-primary font-bold uppercase">{state.userTrack}</span>. Run an instant cross-app scan or auto-schedule today.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 w-full lg:w-auto shrink-0">
          <button
            onClick={handleAnalyzeWholeApp}
            disabled={diagnosing}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-3 bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-purple-200 rounded-2xl text-xs font-black uppercase tracking-wider transition-all disabled:opacity-40"
          >
            <BrainCircuit size={15} />
            {diagnosing ? 'Scanning App...' : 'Analyze Whole App'}
          </button>
          <button
            onClick={handleAutoSchedule}
            disabled={loading}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-5 py-3 bg-primary hover:bg-primary-hover text-white rounded-2xl text-xs font-black uppercase tracking-widest transition-all shadow-[0_0_20px_rgba(59,130,246,0.3)] disabled:opacity-40"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Scheduling...
              </>
            ) : (
              <>
                <Zap size={15} />
                Auto-Schedule Day
              </>
            )}
          </button>
        </div>
      </div>

      {briefing && (
        <div className="relative z-10 p-4 rounded-2xl bg-black/40 border border-purple-400/25 space-y-2.5">
          <p className="text-xs font-bold text-white">{briefing.headline}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {briefing.actions.map((act, i) => (
              <div key={i} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-textMuted flex items-start gap-2">
                <CheckCircle2 size={13} className="text-emerald-400 shrink-0 mt-0.5" />
                <span>{act}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-cyan-300 font-semibold">
            ⚡ 1% Upgrade Suggestion ({briefing.bottleneckPillar}): {briefing.onePercentAction}
          </p>
        </div>
      )}
    </motion.div>
  );
}
