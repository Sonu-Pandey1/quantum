import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Trophy, Zap, Bell, BellOff, Sparkles, Volume2, VolumeX, Lightbulb, Trash2 } from 'lucide-react';
import { useProgression, getLevelProgress } from '../hooks/useProgression';
import { audio } from '../lib/audio';
import { notifier, type NotificationLog } from '../lib/notifications';
import { APP_CORE_LABEL } from '../lib/version';
import { loadSavedThoughts, getTodayThought, DEFAULT_DAILY_THOUGHTS } from '../lib/dailyThoughts';
import toast from 'react-hot-toast';

export function Header({ 
  hideVow = false, 
  onNavigateToRank, 
  onNavigateToDashboard,
  onNavigateToThoughts
}: { 
  hideVow?: boolean; 
  onNavigateToRank?: () => void; 
  onNavigateToDashboard?: () => void;
  onNavigateToThoughts?: () => void;
}) {
  const { state } = useProgression();
  const allThoughts = loadSavedThoughts(state.settings?.customThoughts);
  const rawTodayThought = getTodayThought(allThoughts);
  const todayThought = rawTodayThought || DEFAULT_DAILY_THOUGHTS[0];
  const [notifGranted, setNotifGranted] = useState(() => notifier.isGranted());
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifHistory, setNotifHistory] = useState<NotificationLog[]>(() => notifier.getHistory());
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const [isMuted, setIsMuted] = useState(() => audio.isAudioMuted());

  useEffect(() => {
    notifier.setUserScope(state.userId);
    setNotifHistory(notifier.getHistory());
  }, [state.userId]);

  useEffect(() => {
    const syncHistory = () => setNotifHistory(notifier.getHistory());
    window.addEventListener('quantum_notification_added', syncHistory);
    return () => window.removeEventListener('quantum_notification_added', syncHistory);
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifOpen]);

  const handleToggleMute = () => {
    const nextMuted = audio.toggleMute();
    setIsMuted(nextMuted);
    if (!nextMuted) {
      audio.playSuccess();
      toast.success('Sound Effects Active 🔊', { icon: '🔊' });
    } else {
      toast('Sound Effects Muted 🔇', { icon: '🔇' });
    }
  };

  const handleToggleNotifications = async () => {
    audio.playClick();
    if (!notifier.isSupported()) {
      toast.error('Web System Notifications are not supported in this browser.');
      return;
    }

    if (notifier.isGranted()) {
      toast.success('Phone & Browser System Notifications Active 🔔', {
        icon: '🔔',
      });
      notifier.send(
        "Protocol Alerts Active",
        "System alerts are enabled on your device."
      );
    } else {
      const granted = await notifier.requestPermission();
      setNotifGranted(granted);
      if (granted) {
        toast.success('Phone & Device Notifications Enabled! 🚀');
        notifier.send(
          "Neural Protocol Alerts Enabled",
          "You will receive live device notifications when protocols start or complete."
        );
      } else {
        toast.error('Notification permission denied. Please allow notifications in browser settings.');
      }
    }
  };

  const lvlProgress = getLevelProgress(state.totalXp, state.baselineLevel || 0);

  return (
    <header className="shrink-0 h-16 md:h-20 bg-[#0a0a0c]/85 md:bg-[#0a0a0c]/40 backdrop-blur-md flex items-center justify-between px-3 sm:px-4 md:px-8 z-[90] sticky top-0 border-b border-white/5">
      <div
        className="flex items-center space-x-2 md:space-x-3 cursor-pointer group"
        onClick={() => {
          audio.playClick();
          if (onNavigateToDashboard) onNavigateToDashboard();
        }}
      >
        <div className="p-1.5 md:p-2 bg-primary/20 rounded-lg hidden xs:block group-hover:bg-primary/30 transition-colors">
          <Zap className="text-primary group-hover:scale-110 transition-transform" size={16} />
        </div>
        <div>
          <h2 className="text-xs md:text-base font-black text-textMain tracking-tight uppercase group-hover:text-primary transition-colors">
            QUANTUM <span className="text-primary group-hover:text-white transition-colors">GROWTH</span>
          </h2>
          <p className="text-[8px] md:text-[9px] text-textMuted uppercase tracking-[0.2em] font-bold opacity-50">
            {APP_CORE_LABEL}
          </p>
        </div>
      </div>

      {/* Center: Daily Thought & Protocol Affirmation */}
      {!hideVow && (
        <div 
          onClick={() => {
            audio.playClick();
            if (onNavigateToThoughts) onNavigateToThoughts();
          }}
          title="Daily Thought Protocol - Click to manage & view all thoughts"
          className="hidden lg:flex items-center space-x-3 px-5 py-2 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-primary/40 shadow-inner max-w-lg overflow-hidden cursor-pointer transition-all group"
        >
          <div className="w-6 h-6 rounded-lg bg-primary/20 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">
            <Lightbulb className="text-primary" size={13} />
          </div>
          <div className="flex flex-col min-w-[240px] max-w-md overflow-hidden">
            <div className="flex items-center gap-2">
              <span className="text-[8px] font-black uppercase tracking-widest text-primary">Daily Thought</span>
              <span className="text-[8px] text-textMuted">• {todayThought.category}</span>
              {todayThought.author && (
                <span className="text-[8px] text-textMuted/60 truncate max-w-[120px]">— {todayThought.author}</span>
              )}
              <span className="text-[8px] text-white/30 group-hover:text-primary transition-colors ml-auto font-mono">View All →</span>
            </div>
            <p className="text-xs font-semibold text-textMain/90 truncate italic">
              "{todayThought.quote}"
            </p>
          </div>
        </div>
      )}

      {/* Right: AI Command & Notifications Button & Rank & Progress */}
      <div className="flex items-center space-x-2 md:space-x-3">

        {/* AI Command Bar Button */}
        <button
          onClick={() => {
            audio.playClick();
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
          }}
          title="Open AI Co-Pilot Command Bar (Ctrl + K)"
          className="flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-xl bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 transition-all cursor-pointer shadow-[0_0_12px_rgba(59,130,246,0.2)]"
        >
          <Sparkles size={15} className="animate-pulse" />
          <span className="text-[10px] font-black uppercase tracking-wider sm:hidden">AI</span>
          <span className="hidden sm:inline text-[10px] font-black uppercase tracking-wider">AI Command</span>
        </button>

        {/* Audio Mute / Unmute Toggle */}
        <button
          onClick={handleToggleMute}
          title={isMuted ? "Audio Muted - Click to Unmute" : "Audio Active - Click to Mute"}
          className={`p-2 rounded-xl border transition-all ${
            !isMuted
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
              : 'bg-white/5 border-white/10 text-textMuted hover:text-white hover:bg-white/10'
          }`}
        >
          {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>

        {/* Event Feed & Device Notification Toggle */}
        <div className="relative" ref={notifContainerRef}>
          <button
            onClick={() => {
              audio.playClick();
              setNotifHistory(notifier.getHistory());
              setNotifOpen(prev => !prev);
            }}
            title="Event & Notification Log (Levels, XP, Badges & Alerts)"
            className={`relative p-2 rounded-xl border transition-all ${
              notifGranted
                ? 'bg-primary/10 border-primary/30 text-primary hover:bg-primary/20 shadow-[0_0_12px_rgba(59,130,246,0.2)]'
                : 'bg-white/5 border-white/10 text-textMuted hover:text-white hover:bg-white/10'
            }`}
          >
            {notifGranted ? <Bell size={18} className="animate-pulse" /> : <BellOff size={18} />}
            {notifHistory.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-primary text-[9px] font-black text-white flex items-center justify-center">
                {Math.min(99, notifHistory.length)}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="fixed sm:absolute right-3 sm:right-0 top-[68px] sm:top-auto sm:mt-2 w-[calc(100vw-24px)] max-w-[360px] sm:w-96 rounded-2xl bg-[#0e1017]/95 backdrop-blur-xl border border-white/10 shadow-2xl p-3 z-[200] space-y-2.5">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-white">System Event Log</h4>
                  <p className="text-[10px] text-textMuted">Levels, Ranks, XP Changes, Shields & Sync Alerts</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleToggleNotifications}
                    className={`px-2 py-1 rounded-lg text-[9px] font-black uppercase border transition-all ${
                      notifGranted
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                        : 'bg-primary/15 border-primary/30 text-primary hover:bg-primary/25'
                    }`}
                  >
                    {notifGranted ? 'Alerts On' : 'Enable Alerts'}
                  </button>
                  {notifHistory.length > 0 && (
                    <button
                      onClick={() => {
                        notifier.clearHistory();
                        setNotifHistory([]);
                      }}
                      title="Clear Event Log"
                      className="p-1.5 rounded-lg bg-white/5 hover:bg-red-500/15 text-textMuted hover:text-red-400 transition-colors"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1 scrollbar-thin scrollbar-thumb-surfaceHighlight">
                {notifHistory.length === 0 ? (
                  <p className="py-6 text-center text-[11px] text-textMuted">
                    No system events recorded yet. Every level up, XP deduction, shield event, and sync update will appear here.
                  </p>
                ) : (
                  notifHistory.map(item => (
                    <div key={item.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-textMain truncate">{item.title}</span>
                        <span className="text-[9px] text-textMuted font-mono shrink-0">
                          {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-[10px] text-textMuted leading-snug">{item.body}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <div
          title={
            lvlProgress.level >= 500
              ? `Lvl ${state.totalLevel} (${state.rank}) — Max Level Reached`
              : `Lvl ${state.totalLevel} (${state.rank}) — ${lvlProgress.xpIntoLevel.toLocaleString()} / ${lvlProgress.xpNeeded.toLocaleString()} XP to Lvl ${state.totalLevel + 1}`
          }
          className="flex items-center space-x-3 md:space-x-6 cursor-pointer group hover:bg-white/5 p-2 rounded-xl transition-colors"
          onClick={() => {
            audio.playClick();
            if (onNavigateToRank) onNavigateToRank();
          }}
        >
          <div className="flex flex-col items-end">
            <div className="flex items-center space-x-2 mb-1">
              <span className="text-[10px] md:text-[10px] font-bold text-amber-400 uppercase tracking-wider group-hover:text-amber-300 transition-colors">{state.rank}</span>
              <Trophy size={13} className="text-amber-500 md:w-[14px] md:h-[14px] group-hover:scale-110 transition-transform" />
            </div>
            <div className="w-16 xs:w-20 md:w-32 h-1 bg-white/5 rounded-full overflow-hidden flex border border-white/5 shadow-inner relative group-hover:border-primary/30 transition-colors">
              <motion.div
                className="bg-gradient-to-r from-primary to-blue-400 h-full w-full"
                initial={{ width: 0 }}
                animate={{ width: `${lvlProgress.progressPct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-col items-center justify-center p-1.5 md:p-2 bg-primary/10 border border-primary/20 rounded-lg md:rounded-xl min-w-[36px] md:min-w-[48px] group-hover:bg-primary/20 group-hover:border-primary/40 transition-colors shadow-[0_0_15px_rgba(59,130,246,0.1)] group-hover:shadow-[0_0_20px_rgba(59,130,246,0.3)]">
            <span className="text-[8px] md:text-[9px] text-primary font-bold uppercase leading-none mb-1 md:mb-1">Lvl</span>
            <span className="text-sm md:text-base font-black text-textMain leading-none">{state.totalLevel}</span>
          </div>
        </div>
      </div>

    </header>
  );
}

