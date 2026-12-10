import React, { useState, useEffect, useRef } from 'react';
import { clearSharedDefaultStorageKeys } from './lib/utils';
import { motion } from 'framer-motion';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { CommandDeck } from './pages/CommandDeck';
import { ParticleBackground } from './components/ParticleBackground';
import { supabase } from './lib/supabaseClient';
import { recordLoginToday } from './hooks/useEngagement';
import type { Session } from '@supabase/supabase-js';

// ─── DYNAMIC BUNDLE CODE-SPLITTING (LAZY LOADED SECONDARY VIEWS) ───
const PracticeHub = React.lazy(() => import('./pages/PracticeHub').then(m => ({ default: m.PracticeHub })));
const RankAndRewards = React.lazy(() => import('./pages/RankAndRewards').then(m => ({ default: m.RankAndRewards })));
const AnalyticsMatrix = React.lazy(() => import('./pages/AnalyticsMatrix').then(m => ({ default: m.AnalyticsMatrix })));
const ControlRoom = React.lazy(() => import('./pages/ControlRoom').then(m => ({ default: m.ControlRoom })));
const Vault = React.lazy(() => import('./pages/Vault').then(m => ({ default: m.Vault })));
const TheLab = React.lazy(() => import('./pages/TheLab').then(m => ({ default: m.TheLab })));
const EngagementHub = React.lazy(() => import('./pages/EngagementHub').then(m => ({ default: m.EngagementHub })));
const StrategicControl = React.lazy(() => import('./pages/StrategicControl').then(m => ({ default: m.StrategicControl })));
const AiCounsel = React.lazy(() => import('./pages/AiCounsel').then(m => ({ default: m.AiCounsel })));
const Onboarding = React.lazy(() => import('./pages/Onboarding').then(m => ({ default: m.Onboarding })));
const DailyThoughtsPage = React.lazy(() => import('./pages/DailyThoughtsPage').then(m => ({ default: m.DailyThoughtsPage })));
const MotivationalVideosPage = React.lazy(() => import('./pages/MotivationalVideosPage').then(m => ({ default: m.MotivationalVideosPage })));
const TargetsHub = React.lazy(() => import('./pages/TargetsHub').then(m => ({ default: m.TargetsHub })));
import { AuthScreen } from './components/AuthScreen';
import { ProgressionProvider, useProgression } from './hooks/useProgression';
import { LevelUpModal } from './components/LevelUpModal';
import { Toaster } from 'react-hot-toast';
import { AICommandBar } from './components/AICommandBar';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; error: any }> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: any) { return { hasError: true, error }; }
  componentDidCatch(error: any, errorInfo: any) { console.error('App Crash:', error, errorInfo); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-full bg-background flex flex-col items-center justify-center p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center mb-6">
            <span className="text-2xl">⚠️</span>
          </div>
          <h2 className="text-xl font-black text-textMain mb-2 uppercase tracking-tighter">Neural Link Interrupted</h2>
          <p className="text-xs text-textMuted max-w-sm mb-4">A critical error occurred in the system core. Authorization or local timetable state may be inconsistent.</p>
          {this.state.error?.message && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-2 text-[11px] font-mono text-red-400 max-w-md mb-6 break-words">
              {this.state.error.message}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button 
              onClick={() => {
                try {
                  Object.keys(localStorage).forEach(k => {
                    if (k.startsWith('quantum_active_session') || k.includes('skips')) localStorage.removeItem(k);
                  });
                } catch {}
                window.location.hash = 'dashboard';
                window.location.reload();
              }}
              className="px-6 py-3 bg-primary text-white rounded-xl font-bold uppercase tracking-widest text-xs hover:scale-105 transition-all cursor-pointer shadow-lg"
            >
              Re-establish Link
            </button>
            <button
              onClick={() => {
                try {
                  Object.keys(localStorage).forEach(k => {
                    if (k.includes('skips') || k.includes('active_session')) localStorage.removeItem(k);
                  });
                } catch {}
                window.location.hash = 'dashboard';
                window.location.reload();
              }}
              className="px-5 py-3 bg-white/5 hover:bg-white/10 text-textMuted hover:text-white rounded-xl font-bold uppercase tracking-wider text-xs border border-white/10 transition-all cursor-pointer"
            >
              Reset Protocol State
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ViewLoader() {
  return (
    <div className="flex-1 h-full flex flex-col items-center justify-center p-8 space-y-4">
      <div className="w-10 h-10 rounded-2xl border-2 border-primary/30 border-t-primary animate-spin shadow-[0_0_20px_rgba(59,130,246,0.3)]" />
      <p className="text-[10px] uppercase font-black tracking-widest text-textMuted animate-pulse">
        Initializing Neural View...
      </p>
    </div>
  );
}

function AppContent({ currentView, setCurrentView, isPortfolioMode, setIsPortfolioMode, isAdmin }: any) {
  return (
    <div className="flex h-[100dvh] w-full bg-background overflow-hidden font-sans text-textMain selection:bg-primary/30 relative">
      <ParticleBackground />
      <LevelUpModal />
      <AICommandBar />
    
      <Sidebar 
        currentView={currentView} 
        onViewChange={(v: string) => setCurrentView(v)} 
        isPortfolioMode={isPortfolioMode}
        onTogglePortfolio={() => setIsPortfolioMode(!isPortfolioMode)}
        isAdmin={isAdmin}
      />

      <main className="flex-1 min-h-0 flex flex-col h-full relative z-0 md:ml-[88px] pb-[88px] md:pb-0 overflow-hidden">
        <Header 
          hideVow={currentView !== 'dashboard'} 
          onNavigateToRank={() => setCurrentView('rank')} 
          onNavigateToDashboard={() => setCurrentView('dashboard')}
          onNavigateToThoughts={() => setCurrentView('thoughts')}
        />

        {/* Grouped Navigation Sub-Tabs for consolidated sections */}
        {['targets', 'rank', 'analytics', 'engagement'].includes(currentView) && (
          <div className="flex items-center gap-2 px-4 md:px-8 py-2.5 border-b border-white/10 bg-surface/30 overflow-x-auto no-scrollbar shrink-0">
            {[
              { id: 'targets', label: '🎯 Targets & Milestones' },
              { id: 'rank', label: '🏆 Hunter Ranks & Badges' },
              { id: 'engagement', label: '📋 Activity & Engagement Logs' },
              { id: 'analytics', label: '📈 Analytics Matrix' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setCurrentView(tab.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                  currentView === tab.id
                    ? 'bg-primary text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]'
                    : 'bg-white/5 text-textMuted hover:text-textMain'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {['videos', 'reels', 'thoughts'].includes(currentView) && (
          <div className="flex items-center gap-2 px-4 md:px-8 py-2.5 border-b border-white/10 bg-surface/30 overflow-x-auto no-scrollbar shrink-0">
            {[
              { id: 'videos', label: '🎬 Reels Vault (Tiered Buffer)' },
              { id: 'thoughts', label: '💡 Daily Mindset Reflections' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setCurrentView(tab.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                  (tab.id === 'videos' ? currentView === 'videos' || currentView === 'reels' : currentView === tab.id)
                    ? 'bg-primary text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]'
                    : 'bg-white/5 text-textMuted hover:text-textMain'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {['strategic_control', 'ai_counsel', 'control_room'].includes(currentView) && (
          <div className="flex items-center gap-2 px-4 md:px-8 py-2.5 border-b border-white/10 bg-surface/30 overflow-x-auto no-scrollbar shrink-0">
            {[
              { id: 'strategic_control', label: '⚙️ Track, Schedule & Reset' },
              { id: 'ai_counsel', label: '🤖 AI Counsel' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setCurrentView(tab.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                  (tab.id === 'strategic_control' ? currentView === 'strategic_control' || currentView === 'control_room' : currentView === tab.id)
                    ? 'bg-primary text-white shadow-[0_0_15px_rgba(59,130,246,0.25)]'
                    : 'bg-white/5 text-textMuted hover:text-textMain'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        <React.Suspense fallback={<ViewLoader />}>
          {currentView === 'dashboard' ? (
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              <CommandDeck onNavigate={(view: string) => setCurrentView(view === 'logic' || view === 'dojo' ? 'practice' : view)} />
            </motion.div>
          ) : currentView === 'practice' ? (
            <motion.div 
              key="practice"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              <PracticeHub onBack={() => setCurrentView('dashboard')} />
            </motion.div>
          ) : currentView === 'ai_counsel' ? (
            <motion.div 
              key="ai_counsel"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <AiCounsel />
            </motion.div>
          ) : currentView === 'control_room' ? (
            <motion.div 
              key="control_room"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <ControlRoom />
            </motion.div>
          ) : currentView === 'analytics' ? (
            <motion.div 
              key="analytics"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <AnalyticsMatrix />
            </motion.div>
          ) : currentView === 'engagement' ? (
            <motion.div 
              key="engagement"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <EngagementHub onNavigateToRank={() => setCurrentView('rank')} />
            </motion.div>
          ) : currentView === 'vault' ? (
            <motion.div 
              key="vault"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <Vault />
            </motion.div>
          ) : currentView === 'lab' ? (
            <motion.div 
              key="lab"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <TheLab />
            </motion.div>
          ) : currentView === 'rank' ? (
            <motion.div 
              key="rank"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 overflow-y-auto bg-transparent"
            >
              <RankAndRewards />
            </motion.div>
          ) : currentView === 'thoughts' ? (
            <motion.div 
              key="thoughts"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 overflow-y-auto bg-transparent"
            >
              <DailyThoughtsPage onBack={() => setCurrentView('dashboard')} />
            </motion.div>
          ) : currentView === 'videos' || currentView === 'reels' ? (
            <motion.div 
              key="videos"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <MotivationalVideosPage onBack={() => setCurrentView('dashboard')} />
            </motion.div>
          ) : currentView === 'targets' ? (
            <motion.div 
              key="targets"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <TargetsHub onBack={() => setCurrentView('dashboard')} />
            </motion.div>
          ) : (
            <motion.div 
              key="strategic_control"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent"
            >
              <StrategicControl />
            </motion.div>
          )}
        </React.Suspense>
      </main>
    </div>
  );
}

function resolveHashView(): string {
  if (typeof window === 'undefined') return 'dashboard';
  const hash = window.location.hash.replace('#', '');
  const validViews = ['dashboard', 'practice', 'control_room', 'analytics', 'engagement', 'vault', 'lab', 'strategic_control', 'ai_counsel', 'rank', 'thoughts', 'videos', 'reels', 'targets'];
  if (hash === 'arise' || hash === 'workout' || hash === 'exercise' || hash === 'body' || hash === 'nutrition' || hash === 'diet' || hash === 'library' || hash === 'exercises') {
    return 'lab';
  }
  if (hash === 'logic' || hash === 'dojo') return 'practice';
  if (hash === 'reels') return 'videos';
  if (hash === 'goals') return 'targets';
  if (hash && validViews.includes(hash)) return hash;
  return 'dashboard';
}

function AppContainer() {
  const { state, loading } = useProgression();
  const [currentView, setCurrentView] = useState<string>(() => resolveHashView());
  const [isPortfolioMode, setIsPortfolioMode] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const { role } = state;

  useEffect(() => {
    setIsAdmin(role === 'admin');
  }, [role]);

  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'emerald') {
      root.style.setProperty('--color-primary', '16 185 129');
      root.style.setProperty('--color-primary-hover', '52 211 153');
    } else if (state.theme === 'purple') {
      root.style.setProperty('--color-primary', '139 92 246');
      root.style.setProperty('--color-primary-hover', '167 139 250');
    } else if (state.theme === 'gold') {
      root.style.setProperty('--color-primary', '234 179 8');
      root.style.setProperty('--color-primary-hover', '250 204 21');
    } else if (state.theme === 'rose') {
      root.style.setProperty('--color-primary', '244 63 94');
      root.style.setProperty('--color-primary-hover', '251 113 133');
    } else if (state.theme === 'cyan') {
      root.style.setProperty('--color-primary', '6 182 212');
      root.style.setProperty('--color-primary-hover', '34 211 238');
    } else if (state.theme === 'orange') {
      root.style.setProperty('--color-primary', '249 115 22');
      root.style.setProperty('--color-primary-hover', '251 146 60');
    } else if (state.theme === 'indigo') {
      root.style.setProperty('--color-primary', '99 102 241');
      root.style.setProperty('--color-primary-hover', '129 140 248');
    } else {
      root.style.setProperty('--color-primary', '59 130 246');
      root.style.setProperty('--color-primary-hover', '96 165 250');
    }
  }, [state.theme]);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#', '');
      const validViews = ['dashboard', 'practice', 'control_room', 'analytics', 'engagement', 'vault', 'lab', 'strategic_control', 'ai_counsel', 'rank', 'thoughts', 'videos', 'reels', 'targets'];
      if (hash === 'arise' || hash === 'workout' || hash === 'exercise' || hash === 'body') {
        setCurrentView('lab');
        setTimeout(() => window.dispatchEvent(new CustomEvent('quantum_lab_subtab', { detail: 'quest' })), 80);
      } else if (hash === 'nutrition' || hash === 'diet') {
        setCurrentView('lab');
        setTimeout(() => window.dispatchEvent(new CustomEvent('quantum_lab_subtab', { detail: 'nutrition' })), 80);
      } else if (hash === 'library' || hash === 'exercises') {
        setCurrentView('lab');
        setTimeout(() => window.dispatchEvent(new CustomEvent('quantum_lab_subtab', { detail: 'library' })), 80);
      } else if (hash && (validViews.includes(hash) || hash === 'logic' || hash === 'dojo' || hash === 'goals')) {
        setCurrentView(hash === 'logic' || hash === 'dojo' ? 'practice' : hash === 'reels' ? 'videos' : hash === 'goals' ? 'targets' : hash);
      }
    };

    const handleAiNav = (e: any) => {
      const view = e.detail;
      if (view) {
        const lower = String(view).toLowerCase();
        if (lower === 'arise' || lower === 'workout' || lower === 'exercise' || lower === 'body') {
          setCurrentView('lab');
          window.dispatchEvent(new CustomEvent('quantum_lab_subtab', { detail: 'quest' }));
          return;
        }
        const viewMap: Record<string, string> = {
          'settings': 'strategic_control',
          'control_room': 'strategic_control',
          'strategic_control': 'strategic_control',
          'arena': 'practice',
          'the_arena': 'practice',
          'practice': 'practice',
          'dashboard': 'dashboard',
          'command_deck': 'dashboard',
          'vault': 'vault',
          'pulse': 'vault',
          'lab': 'lab',
          'health_lab': 'lab',
          'the_lab': 'lab',
          'analytics': 'analytics',
          'engagement': 'engagement',
          'rank': 'rank',
          'ascension': 'rank',
          'ai_counsel': 'ai_counsel',
          'counsel': 'ai_counsel',
          'thoughts': 'thoughts',
          'videos': 'videos',
          'reels': 'videos',
          'motivational': 'videos',
          'targets': 'targets',
          'goals': 'targets',
          'vision': 'targets'
        };
        const target = viewMap[lower] || view;
        setCurrentView(target);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('quantum_navigate' as any, handleAiNav);
    if (window.location.hash) handleHashChange();
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('quantum_navigate' as any, handleAiNav);
    };
  }, []);

  useEffect(() => {
    if (window.location.hash !== `#${currentView}`) {
      window.location.hash = currentView;
    }
  }, [currentView]);

  if (loading) {
    return (
      <div className="h-screen w-full bg-background flex flex-col items-center justify-center p-8 space-y-8 text-white">
        <div className="w-12 h-12 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
        <p className="text-[10px] text-textMuted uppercase tracking-[0.3em] font-black">Syncing Neural Identity...</p>
      </div>
    );
  }

  if (!state.onboardingCompleted) {
    return (
      <React.Suspense fallback={<ViewLoader />}>
        <Onboarding onComplete={() => {}} />
      </React.Suspense>
    );
  }

  return (
    <AppContent 
      currentView={currentView} 
      setCurrentView={setCurrentView}
      isPortfolioMode={isPortfolioMode}
      setIsPortfolioMode={setIsPortfolioMode}
      isAdmin={isAdmin}
    />
  );
}

export function AppLegacy() {
  const [session, setSession] = useState<Session | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [supabaseConfigured, setSupabaseConfigured] = useState(true);
  const [offlineGuest, setOfflineGuest] = useState<boolean>(
    () => typeof window !== 'undefined' && localStorage.getItem('quantum_guest_mode') === 'true'
  );
  const loginRecordedRef = useRef(false);

  useEffect(() => {
    const client = supabase;
    if (!client) {
      setSupabaseConfigured(false);
      setLoadingAuth(false);
      return;
    }

    client.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        const prevUid = localStorage.getItem('quantum_last_auth_uid');
        if (prevUid && prevUid !== session.user.id) {
          clearSharedDefaultStorageKeys();
        }
        localStorage.setItem('quantum_last_auth_uid', session.user.id);
      }
      setSession(session);
      if (session && !loginRecordedRef.current) {
        recordLoginToday(session.user.id);
        loginRecordedRef.current = true;
      }
      setLoadingAuth(false);
    }).catch(() => {
      setLoadingAuth(false);
    });

    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        const prevUid = localStorage.getItem('quantum_last_auth_uid');
        if (prevUid && prevUid !== session.user.id) {
          clearSharedDefaultStorageKeys();
        }
        localStorage.setItem('quantum_last_auth_uid', session.user.id);
        localStorage.removeItem('quantum_guest_mode');
        setOfflineGuest(false);
        if (!loginRecordedRef.current) {
          recordLoginToday(session.user.id);
          loginRecordedRef.current = true;
        }
      } else {
        const isPersistedGuest = localStorage.getItem('quantum_guest_mode') === 'true';
        if (event === 'SIGNED_OUT' && !isPersistedGuest) {
          clearSharedDefaultStorageKeys();
        }
        localStorage.removeItem('quantum_last_auth_uid');
        loginRecordedRef.current = false;
      }
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (loadingAuth) {
    return (
      <div className="h-screen w-full bg-background flex flex-col items-center justify-center p-8 space-y-8">
        <div className="flex items-center space-x-4 animate-pulse">
          <div className="w-12 h-12 bg-primary/20 rounded-2xl border border-primary/20" />
          <div className="space-y-2">
            <div className="h-4 w-48 bg-white/10 rounded-full" />
            <div className="h-2 w-32 bg-white/5 rounded-full" />
          </div>
        </div>
        <p className="text-[10px] text-textMuted uppercase tracking-[0.3em] font-black text-center">Initializing Neural Link</p>
      </div>
    );
  }

  if (!supabaseConfigured && !offlineGuest) {
    return (
      <div className="h-screen w-full bg-background flex flex-col items-center justify-center p-8 space-y-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-2">
          <span className="text-3xl">⚠️</span>
        </div>
        <h2 className="text-2xl font-black text-textMain tracking-tighter uppercase">Configuration Required</h2>
        <p className="text-sm text-textMuted max-w-md">
          Supabase environment variables are missing. Please configure <code className="bg-white/10 px-2 py-1 rounded">.env.local</code> with your Supabase URL and Anon Key to initialize the application.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            onClick={() => {
              localStorage.setItem('quantum_guest_mode', 'true');
              setOfflineGuest(true);
            }}
            className="px-6 py-2.5 rounded-xl bg-primary text-white font-black text-xs uppercase tracking-wider hover:scale-105 transition-all"
          >
            Enter in Offline Mode
          </button>
        </div>
      </div>
    );
  }

  if (!session && !offlineGuest) {
    return (
      <div className="relative min-h-screen">
        <div className="absolute top-4 right-4 z-50 flex items-center gap-2">
          <button
            onClick={() => {
              localStorage.setItem('quantum_guest_mode', 'true');
              setOfflineGuest(true);
            }}
            className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-white text-xs font-black uppercase tracking-wider hover:bg-white/20 transition-all"
          >
            Guest / Offline Mode →
          </button>
        </div>
        <AuthScreen />
      </div>
    );
  }

  const userId = session?.user?.id || 'guest_user';

  return (
    <ProgressionProvider key={userId}>
      <AppContainer />
    </ProgressionProvider>
  );
}

export default function Root() {
  return (
    <ErrorBoundary>
      <Toaster position="top-right" />
      <AppLegacy />
    </ErrorBoundary>
  );
}

