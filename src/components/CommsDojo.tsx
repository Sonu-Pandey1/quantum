import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Mic, MicOff, Play, Pause, RotateCcw, Sparkles, CheckCircle2,
  Presentation, MessageSquare, Clock, Volume2, Award
} from 'lucide-react';
import { useProgression } from '../hooks/useProgression';
import { getTrackConfig, type TrackCommsScenario } from '../lib/trackConfig';
import { audio } from '../lib/audio';
import { getLocalDateString } from '../lib/utils';
import { syncHabitFromExternal } from '../lib/autoSync';
import { callGemini, isApiKeyConfigured } from '../lib/aiService';
import toast from 'react-hot-toast';

export interface CommsRehearsalEntry {
  id: string;
  date: string;
  title: string;
  framework: string;
  wpm: number;
  fillerCount: number;
  wordCount: number;
  durationSec: number;
  transcript: string;
}

const FILLER_WORDS = ['um', 'uh', 'like', 'basically', 'you know', 'actually', 'sort of', 'literally'];

export function CommsDojo() {
  const { state, addXp, updateProfile } = useProgression();
  const trackCfg = getTrackConfig(state.userTrack);
  const uid = state.userId || state.displayName || 'operator';
  const todayStr = getLocalDateString();
  const [rewriting, setRewriting] = useState(false);
  const [aiRewrite, setAiRewrite] = useState<string>('');
  const historyList: CommsRehearsalEntry[] = useMemo(
    () => (Array.isArray(state.settings?.commsHistory) ? state.settings.commsHistory : []),
    [state.settings?.commsHistory]
  );

  const [dojoMode, setDojoMode] = useState<'speaking' | 'presentation'>('speaking');
  const [selectedScenario, setSelectedScenario] = useState<TrackCommsScenario>(
    () => trackCfg.commsScenarios[0]
  );

  useEffect(() => {
    setSelectedScenario(trackCfg.commsScenarios[0]);
  }, [state.userTrack]);

  // Speaking timer
  const [durationTarget, setDurationTarget] = useState<number>(selectedScenario.durationSec || 90);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);

  // Voice transcript (optional Web Speech API) + fallback notes
  const [transcript, setTranscript] = useState<string>('');
  const [micActive, setMicActive] = useState<boolean>(false);
  const recognitionRef = useRef<any>(null);

  // Presentation 4-part outliner state
  const [outline, setOutline] = useState({
    hook: '',
    point1: '',
    point2: '',
    point3: '',
    closingAction: '',
  });

  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDurationTarget(selectedScenario.durationSec || 90);
    setElapsedSec(0);
    setIsRunning(false);
  }, [selectedScenario]);

  useEffect(() => {
    if (!isRunning) return;
    const id = setInterval(() => {
      setElapsedSec(prev => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [isRunning]);

  const stopMic = () => {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      recognitionRef.current = null;
    }
    setMicActive(false);
  };

  const toggleMic = () => {
    if (micActive) {
      stopMic();
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast('Live mic speech recognition not supported in this browser — type bullet summary below!', { icon: 'ℹ️' });
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (event: any) => {
        let full = '';
        for (let i = 0; i < event.results.length; i++) {
          full += event.results[i][0].transcript + ' ';
        }
        setTranscript(full.trim());
      };
      rec.onerror = () => setMicActive(false);
      rec.onend = () => setMicActive(false);
      rec.start();
      recognitionRef.current = rec;
      setMicActive(true);
      if (!isRunning) setIsRunning(true);
    } catch {
      toast.error('Could not start microphone.');
    }
  };

  useEffect(() => () => stopMic(), []);

  // Real metrics computed strictly from typed/spoken words & elapsed seconds
  const speechMetrics = useMemo(() => {
    const clean = transcript.trim();
    const words = clean ? clean.split(/\s+/).filter(Boolean) : [];
    const wordCount = words.length;
    const lower = clean.toLowerCase();
    let fillerCount = 0;
    const foundFillers: string[] = [];
    FILLER_WORDS.forEach(fw => {
      const regex = new RegExp(`\\b${fw}\\b`, 'gi');
      const matches = lower.match(regex);
      if (matches && matches.length > 0) {
        fillerCount += matches.length;
        foundFillers.push(`${fw} (${matches.length})`);
      }
    });
    const mins = Math.max(elapsedSec / 60, 0.25);
    const wpm = wordCount > 0 ? Math.round(wordCount / mins) : 0;
    return { wordCount, fillerCount, foundFillers, wpm };
  }, [transcript, elapsedSec]);

  const handleRewriteWithAI = async () => {
    if (!transcript.trim()) {
      toast.error('Speak or type a rough answer above first before requesting AI coaching rewrite.');
      return;
    }
    setRewriting(true);
    try {
      if (isApiKeyConfigured()) {
        const improved = await callGemini(
          `Scenario: ${selectedScenario.title} (${selectedScenario.framework} framework).\nUser raw speech:\n"${transcript}"\n\nRewrite this cleanly in crisp executive language (3-4 punchy sentences), remove all filler words, and list 1 concrete delivery tip.`,
          'You are an executive communication coach. Be concise and sharp.'
        );
        setAiRewrite(improved.trim());
        toast.success('AI Coach Rewrite ready!');
      } else {
        // Offline deterministic cleanup fallback
        const cleaned = transcript
          .replace(/\b(um|uh|like|basically|you know|actually|sort of|literally)\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim();
        setAiRewrite(
          `[${selectedScenario.framework} Polished Draft]: ${cleaned}\n\nTip: Pause 0.5s instead of filler words and open directly with your headline takeaway.`
        );
        toast('Filler-free rewrite generated (add Gemini API key for full AI polish)', { icon: '✨' });
      }
    } catch (err: any) {
      toast.error(err?.message || 'AI rewrite failed');
    } finally {
      setRewriting(false);
    }
  };

  const persistRehearsal = async (entry: CommsRehearsalEntry) => {
    const nextHistory = [entry, ...historyList].slice(0, 30);
    const prevDrills = Number(state.settings?.commsStats?.totalDrills || historyList.length || 0);
    try {
      await updateProfile({
        settings: {
          ...(state.settings || {}),
          commsHistory: nextHistory,
          commsStats: { totalDrills: prevDrills + 1 },
        },
      });
    } catch (err) {
      console.warn('[CommsDojo] history sync warning:', err);
    }
  };

  const handleCompleteSpeakingDrill = async () => {
    if (submitting) return;
    const wordsOk = speechMetrics.wordCount >= 12;
    const timeOk = elapsedSec >= 20;
    if (!wordsOk && !timeOk) {
      toast.error('Speak/time at least 20 seconds OR enter ~15+ spoken words/notes first.');
      return;
    }
    setSubmitting(true);
    stopMic();
    setIsRunning(false);
    try {
      const ratio = Math.min(1, Math.max(0.4, elapsedSec / Math.max(30, durationTarget)));
      const xpAward = Math.max(15, Math.round(40 * ratio));
      await persistRehearsal({
        id: `comms-${Date.now()}`,
        date: todayStr,
        title: selectedScenario.title,
        framework: selectedScenario.framework,
        wpm: speechMetrics.wpm,
        fillerCount: speechMetrics.fillerCount,
        wordCount: speechMetrics.wordCount,
        durationSec: elapsedSec,
        transcript: transcript.trim().slice(0, 500),
      });
      await addXp('Comms', `Speaking Drill (${selectedScenario.framework}): ${selectedScenario.title}`, xpAward);
      syncHabitFromExternal(uid, /comm|pitch|speak|voice|lecture|present|standup/i, todayStr, 'Comms');
      toast.success(`🎙️ Drill Logged! +${xpAward} Comms XP (${speechMetrics.wordCount} words · ${elapsedSec}s)`);
      audio.playSuccess();
      setTranscript('');
      setAiRewrite('');
      setElapsedSec(0);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompletePresentation = async () => {
    if (submitting) return;
    if (!outline.hook.trim() || !outline.point1.trim() || !outline.closingAction.trim()) {
      toast.error('Fill in your Opening Hook, Key Point 1, and Action Close before claiming.');
      return;
    }
    setSubmitting(true);
    try {
      const xpAward = 45;
      const summary = `${outline.hook.trim()} -> ${outline.point1.trim()}`;
      await persistRehearsal({
        id: `keynote-${Date.now()}`,
        date: todayStr,
        title: `Keynote: ${outline.hook.trim().slice(0, 40)}`,
        framework: 'Presentation',
        wpm: 0,
        fillerCount: 0,
        wordCount: summary.split(/\s+/).length,
        durationSec: 0,
        transcript: summary.slice(0, 500),
      });
      await addXp('Comms', `Presentation Outline: ${outline.hook.trim().slice(0, 40)}`, xpAward);
      syncHabitFromExternal(uid, /comm|pitch|speak|voice|lecture|present|standup/i, todayStr, 'Comms');
      toast.success(`🎯 Keynote Structure Logged! +${xpAward} Comms XP`);
      audio.playSuccess();
      setOutline({ hook: '', point1: '', point2: '', point3: '', closingAction: '' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-6 pb-32 md:pb-16">
      {/* Header + Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400">
            <Mic size={24} />
          </div>
          <div>
            <h2 className="text-xl md:text-2xl font-black uppercase tracking-tight text-textMain">
              Communication &amp; Presentation Dojo
            </h2>
            <p className="text-xs text-textMuted">
              {trackCfg.label} Track · Daily 60–120s confidence drills &amp; structured presentation builder (+Comms XP)
            </p>
          </div>
        </div>

        <div className="flex gap-2 bg-white/5 p-1 rounded-2xl border border-white/10 w-fit">
          <button
            type="button"
            onClick={() => { setDojoMode('speaking'); audio.playClick(); }}
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all ${
              dojoMode === 'speaking' ? 'bg-cyan-500 text-black' : 'text-textMuted hover:text-white'
            }`}
          >
            <MessageSquare size={14} /> Speaking Drills
          </button>
          <button
            type="button"
            onClick={() => { setDojoMode('presentation'); audio.playClick(); }}
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all ${
              dojoMode === 'presentation' ? 'bg-cyan-500 text-black' : 'text-textMuted hover:text-white'
            }`}
          >
            <Presentation size={14} /> Presentation Outliner
          </button>
        </div>
      </div>

      {dojoMode === 'speaking' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Scenario Selector */}
          <div className="space-y-3">
            <h3 className="text-[11px] font-black uppercase tracking-widest text-textMuted">
              {trackCfg.label} Speaking Prompts
            </h3>
            {trackCfg.commsScenarios.map(sc => {
              const active = selectedScenario.id === sc.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => { setSelectedScenario(sc); audio.playClick(); }}
                  className={`w-full text-left p-4 rounded-2xl border transition-all space-y-1.5 ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-textMain'
                      : 'bg-white/[0.02] border-white/10 text-textMuted hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300">
                      {sc.framework}
                    </span>
                    <span className="text-[10px] font-mono opacity-75">{sc.durationSec}s · {sc.category}</span>
                  </div>
                  <p className="text-sm font-black text-textMain">{sc.title}</p>
                  <p className="text-xs opacity-80 leading-relaxed">{sc.prompt}</p>
                </button>
              );
            })}
          </div>

          {/* Live Rehearsal Studio */}
          <div className="lg:col-span-2 glass-panel p-6 rounded-3xl border border-cyan-500/25 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-cyan-400">
                  Guided Structure: {selectedScenario.framework}
                </span>
                <h3 className="text-xl font-black text-textMain mt-0.5">{selectedScenario.title}</h3>
              </div>
              <div className="flex items-center gap-2 bg-black/40 border border-white/10 px-4 py-2 rounded-2xl">
                <Clock size={15} className="text-cyan-400" />
                <span className="text-lg font-black font-mono text-white">
                  {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:{String(elapsedSec % 60).padStart(2, '0')}
                </span>
                <span className="text-xs text-textMuted font-mono">/ {durationTarget}s</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 text-sm text-textMain leading-relaxed">
              {selectedScenario.prompt}
            </div>

            {/* Framework Guide Chips */}
            <div className="flex flex-wrap gap-2">
              {selectedScenario.framework === 'PREP' && ['1. Point (Main takeaway)', '2. Reason (Why it matters)', '3. Example (Concrete story)', '4. Point (Restate clearly)'].map(s => (
                <span key={s} className="text-[11px] font-bold px-3 py-1 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-200">{s}</span>
              ))}
              {selectedScenario.framework === 'STAR' && ['S · Situation', 'T · Task', 'A · Action Taken', 'R · Measurable Result'].map(s => (
                <span key={s} className="text-[11px] font-bold px-3 py-1 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-200">{s}</span>
              ))}
              {selectedScenario.framework === 'KEYNOTE' && ['Hook (10s)', '3 Core Takeaways', 'Proof / Example', 'Clear Next Action'].map(s => (
                <span key={s} className="text-[11px] font-bold px-3 py-1 rounded-xl bg-purple-500/10 border border-purple-500/25 text-purple-200">{s}</span>
              ))}
            </div>

            {/* Controls: Timer + Live Mic */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => { setIsRunning(!isRunning); audio.playClick(); }}
                className="px-4 py-2.5 rounded-xl bg-cyan-500 text-black font-black text-xs uppercase flex items-center gap-1.5"
              >
                {isRunning ? <Pause size={14} /> : <Play size={14} />}
                {isRunning ? 'Pause Timer' : 'Start Rehearsal'}
              </button>
              <button
                type="button"
                onClick={toggleMic}
                className={`px-4 py-2.5 rounded-xl border text-xs font-black uppercase flex items-center gap-1.5 transition-all ${
                  micActive
                    ? 'bg-red-500/20 border-red-400 text-red-300 animate-pulse'
                    : 'bg-white/5 border-white/15 text-textMain hover:border-cyan-400/50'
                }`}
              >
                {micActive ? <MicOff size={14} /> : <Mic size={14} />}
                {micActive ? 'Stop Live Transcript' : 'Live Voice Transcript'}
              </button>
              <button
                type="button"
                onClick={() => { stopMic(); setIsRunning(false); setElapsedSec(0); setTranscript(''); }}
                className="px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-textMuted hover:text-white text-xs font-bold flex items-center gap-1"
              >
                <RotateCcw size={14} /> Reset
              </button>
            </div>

            {/* Transcript / Spoken Draft Box */}
            <div className="space-y-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-textMuted flex items-center gap-1.5">
                <Volume2 size={12} className="text-cyan-400" /> Spoken Transcript or Talking Points
              </label>
              <textarea
                rows={4}
                value={transcript}
                onChange={e => setTranscript(e.target.value)}
                placeholder="Click Live Voice Transcript above or write your spoken response here to inspect pacing & filler words..."
                className="w-full rounded-2xl bg-black/40 border border-white/10 focus:border-cyan-400 p-4 text-sm text-textMain outline-none resize-none"
              />
            </div>

            {/* Pace + Filler Telemetry */}
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10">
                <div className="text-[10px] font-black uppercase text-textMuted">Words</div>
                <div className="text-lg font-black font-mono text-white">{speechMetrics.wordCount}</div>
              </div>
              <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10">
                <div className="text-[10px] font-black uppercase text-textMuted">Pace (Target 120-150)</div>
                <div className="text-lg font-black font-mono text-cyan-300">{speechMetrics.wpm} WPM</div>
              </div>
              <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10">
                <div className="text-[10px] font-black uppercase text-textMuted">Filler Words</div>
                <div className={`text-lg font-black font-mono ${speechMetrics.fillerCount > 2 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {speechMetrics.fillerCount}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
              <span className="text-xs text-textMuted">
                Tip: {selectedScenario.tips[0]}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={rewriting || !transcript.trim()}
                  onClick={handleRewriteWithAI}
                  className="px-4 py-3 rounded-2xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Sparkles size={14} /> {rewriting ? 'Polishing...' : 'AI Coach Rewrite'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCompleteSpeakingDrill}
                  className="px-5 py-3 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-black font-black text-xs uppercase tracking-wider flex items-center gap-2 transition-all"
                >
                  <CheckCircle2 size={16} /> Complete Drill (+Comms XP)
                </button>
              </div>
            </div>

            {aiRewrite && (
              <div className="p-4 rounded-2xl bg-purple-500/10 border border-purple-500/30 space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-widest text-purple-300 flex items-center gap-1.5">
                  <Sparkles size={12} /> Coach Rewrite &amp; Critique
                </div>
                <p className="text-xs text-textMain whitespace-pre-line leading-relaxed">{aiRewrite}</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* PRESENTATION OUTLINER */
        <div className="glass-panel p-6 md:p-8 rounded-3xl border border-cyan-500/25 max-w-3xl space-y-5">
          <div className="flex items-center gap-2 text-cyan-400">
            <Sparkles size={18} />
            <h3 className="text-lg font-black uppercase tracking-tight text-textMain">
              High-Clarity Presentation Outliner
            </h3>
          </div>
          <p className="text-xs text-textMuted">
            Plan any real-world meeting, classroom lecture, or sprint demo cleanly before stepping on stage.
          </p>

          <div className="space-y-4">
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-cyan-300 block mb-1">
                1. Opening Hook (First 15 Seconds — Question or Surprising Fact)
              </label>
              <input
                type="text"
                value={outline.hook}
                onChange={e => setOutline({ ...outline, hook: e.target.value })}
                placeholder="e.g. Right now we lose 4 hours/week on manual reporting — here is how we cut it to 5 minutes..."
                className="w-full px-4 py-3 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-400 text-sm text-textMain outline-none"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-textMuted block mb-1">Key Point 1</label>
                <textarea
                  rows={3}
                  value={outline.point1}
                  onChange={e => setOutline({ ...outline, point1: e.target.value })}
                  placeholder="Core idea #1 + example"
                  className="w-full p-3 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-400 text-xs text-textMain outline-none resize-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-textMuted block mb-1">Key Point 2</label>
                <textarea
                  rows={3}
                  value={outline.point2}
                  onChange={e => setOutline({ ...outline, point2: e.target.value })}
                  placeholder="Core idea #2 + proof"
                  className="w-full p-3 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-400 text-xs text-textMain outline-none resize-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-textMuted block mb-1">Key Point 3</label>
                <textarea
                  rows={3}
                  value={outline.point3}
                  onChange={e => setOutline({ ...outline, point3: e.target.value })}
                  placeholder="Addressing objection / nuance"
                  className="w-full p-3 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-400 text-xs text-textMain outline-none resize-none"
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-emerald-400 block mb-1">
                4. Clear Action Close (What should listeners do next?)
              </label>
              <input
                type="text"
                value={outline.closingAction}
                onChange={e => setOutline({ ...outline, closingAction: e.target.value })}
                placeholder="e.g. Approve the 1-week pilot starting Monday morning."
                className="w-full px-4 py-3 rounded-xl bg-black/40 border border-white/10 focus:border-emerald-400 text-sm text-textMain outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleCompletePresentation}
            className="px-6 py-3 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-black font-black text-xs uppercase tracking-wider flex items-center gap-2"
          >
            <Award size={16} /> Log Presentation Blueprint (+45 Comms XP)
          </button>
        </div>
      )}

      {/* Rehearsal History */}
      {historyList.length > 0 && (
        <div className="glass-panel p-5 rounded-3xl border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black uppercase tracking-widest text-textMuted flex items-center gap-1.5">
              <Clock size={14} className="text-cyan-400" /> Recent Speaking Rehearsals ({historyList.length})
            </h4>
            <span className="text-[10px] text-emerald-400 font-bold uppercase">Cloud Synced</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {historyList.slice(0, 6).map(item => (
              <div key={item.id} className="p-3.5 rounded-2xl bg-black/35 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-black uppercase">
                  <span className="text-cyan-300">{item.framework}</span>
                  <span className="text-textMuted">{item.date}</span>
                </div>
                <p className="text-xs font-bold text-textMain truncate">{item.title}</p>
                <div className="flex items-center gap-3 text-[10px] font-mono text-textMuted">
                  {item.wpm > 0 && <span>{item.wpm} WPM</span>}
                  <span>{item.wordCount} words</span>
                  <span>{item.fillerCount} fillers</span>
                </div>
                {item.transcript && (
                  <p className="text-[11px] text-textMuted line-clamp-2 italic">"{item.transcript}"</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
