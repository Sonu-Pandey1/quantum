import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Terminal, GraduationCap, Compass,
  ChevronRight, ArrowLeft, CheckCircle2,
  Target, Rocket, Sparkles, Scale
} from 'lucide-react';
import { useProgression } from '../hooks/useProgression';
import type { Archetype } from '../hooks/useProgression';
import { TRACK_CONFIGS, type UserTrack } from '../lib/trackConfig';

export function Onboarding({ onComplete }: { onComplete: () => void }) {
  const [step, setStep] = useState(1);
  const { state, updateProfile } = useProgression();
  const [formData, setFormData] = useState({
    name: state.displayName || '',
    userTrack: (state.userTrack || 'developer') as UserTrack,
    configureBodyMetrics: false,
    age: 26,
    heightCm: 175,
    weightKg: 75,
    targetWeightKg: 70,
    goal: 'Build Muscle' as 'Lose Fat' | 'Build Muscle' | 'Recomp' | 'Maintain',
    dietPreference: 'non-veg' as 'veg' | 'eggetarian' | 'non-veg',
    goals: [] as string[],
  });
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState('');

  const tracks: { id: UserTrack; icon: any; accent: string }[] = [
    { id: 'developer', icon: Terminal, accent: 'text-blue-400' },
    { id: 'teacher', icon: GraduationCap, accent: 'text-amber-400' },
    { id: 'normal', icon: Compass, accent: 'text-emerald-400' },
  ];

  const availableGoals = TRACK_CONFIGS[formData.userTrack].goals;

  const nextStep = () => setStep(s => s + 1);
  const prevStep = () => setStep(s => s - 1);

  const handleTrackSelect = (track: UserTrack) => {
    setFormData(prev => ({
      ...prev,
      userTrack: track,
      goals: TRACK_CONFIGS[track].goals.slice(0, 3),
    }));
  };

  const handleComplete = async () => {
    setIsSaving(true);
    const trackDef = TRACK_CONFIGS[formData.userTrack];

    const statuses = [
      'Initializing Your Track Profile...',
      `Loading ${trackDef.label} Schedule & Habits...`,
      'Calibrating Mind · Body · Finance · Study · Comms...',
      'Arise Body Lab & Hunter Status Ready.',
    ];

    for (let i = 0; i < statuses.length; i++) {
      setSaveStatus(statuses[i]);
      await new Promise(r => setTimeout(r, 350));
    }

    const mappedArchetype: Archetype =
      formData.userTrack === 'developer' ? 'Technical Elite' : 'Vitality Vanguard';

    const existingSettings = state.settings || {};
    const bodyProfile = {
      ...(existingSettings.ariseProfile || {}),
      name: formData.name.trim() || state.displayName || 'Hunter',
      gender: existingSettings.ariseProfile?.gender || 'Male',
      ...(formData.configureBodyMetrics
        ? {
            age: Number(formData.age) || 26,
            heightCm: Number(formData.heightCm) || 175,
            weightKg: Number(formData.weightKg) || 75,
            targetWeightKg: Number(formData.targetWeightKg) || 70,
            goal: formData.goal,
            dietPreference: formData.dietPreference,
          }
        : {}),
      fitnessLevel: existingSettings.ariseProfile?.fitnessLevel || 'Intermediate',
      activityLevel: existingSettings.ariseProfile?.activityLevel || 'Moderately Active',
      equipment: existingSettings.ariseProfile?.equipment || 'Full gym',
      workoutFrequency: existingSettings.ariseProfile?.workoutFrequency || 5,
    };

    await updateProfile({
      archetype: mappedArchetype,
      goals: formData.goals.length > 0 ? formData.goals : trackDef.goals.slice(0, 3),
      display_name: formData.name.trim() || 'Explorer',
      onboarding_completed: true,
      settings: {
        ...existingSettings,
        userTrack: formData.userTrack,
        ariseProfile: bodyProfile,
        habits: existingSettings.habits?.length ? existingSettings.habits : trackDef.habits,
        timetable: existingSettings.timetable?.length ? existingSettings.timetable : trackDef.timetable,
        targetsVision: existingSettings.targetsVision || {
          careerTarget: trackDef.visionTitle,
          monthlyIncomeGoal: '$3,000+ / mo Savings Target',
          physicalTarget: `${bodyProfile.targetWeightKg} kg · Daily Arise Training`,
          mindTarget: trackDef.visionSubtitle,
        },
        pillarMilestones:
          existingSettings.pillarMilestones?.length
            ? existingSettings.pillarMilestones
            : trackDef.milestones.map((m, i) => ({
                id: `m-${formData.userTrack}-${i + 1}`,
                pillar: m.pillar,
                title: m.title,
                currentValue: 0,
                targetValue: m.target,
                unit: m.unit,
                deadlineDays: 90,
                completed: false,
              })),
      },
    });

    onComplete();
  };

  return (
    <div className="fixed inset-0 z-[100] bg-background flex items-center justify-center p-4 overflow-y-auto">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-primary/10 blur-[120px] rounded-full animate-pulse" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-500/10 blur-[120px] rounded-full" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-2xl w-full glass-panel p-6 sm:p-10 border-primary/20 relative z-10 my-6"
      >
        <AnimatePresence mode="wait">
          {isSaving ? (
            <motion.div
              key="saving"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center py-16 space-y-6"
            >
              <div className="relative">
                <div className="w-20 h-20 rounded-full border-4 border-primary/20 border-t-primary animate-spin" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <Rocket className="text-primary animate-bounce" size={28} />
                </div>
              </div>
              <p className="text-lg font-black text-textMain tracking-widest uppercase text-center">{saveStatus}</p>
            </motion.div>
          ) : step === 1 ? (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="space-y-2">
                <div className="flex items-center space-x-2 text-primary font-bold uppercase tracking-widest text-xs">
                  <Sparkles size={14} />
                  <span>Step 1 of 3 · Identity &amp; Track</span>
                </div>
                <h1 className="text-3xl font-black text-textMain tracking-tight uppercase">Who Are You Building As?</h1>
                <p className="text-sm text-textMuted">Pick your Track first — your daily habits, skill challenges, and speaking drills adapt immediately.</p>
              </div>

              <div>
                <label className="block text-xs font-black text-textMuted uppercase tracking-widest mb-1.5">Your Name</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Enter your name..."
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-3.5 text-base font-bold text-textMain focus:outline-none focus:border-primary transition-all"
                />
              </div>

              <div className="grid grid-cols-1 gap-3">
                {tracks.map(({ id, icon: Icon, accent }) => {
                  const cfg = TRACK_CONFIGS[id];
                  const active = formData.userTrack === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleTrackSelect(id)}
                      className={`w-full text-left p-4 rounded-2xl border transition-all flex items-start gap-4 ${
                        active
                          ? 'bg-primary/15 border-primary shadow-[0_0_24px_rgba(59,130,246,0.15)]'
                          : 'bg-white/5 border-white/10 hover:border-white/30'
                      }`}
                    >
                      <div className={`p-3 rounded-xl bg-white/10 shrink-0 ${active ? accent : 'text-textMuted'}`}>
                        <Icon size={20} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-black text-sm text-textMain">{cfg.label}</h3>
                          <span className="text-[10px] font-black text-primary uppercase tracking-widest bg-primary/10 px-2.5 py-0.5 rounded-full">
                            {cfg.badge}
                          </span>
                        </div>
                        <p className="text-[11px] font-semibold text-primary/80 mt-0.5">{cfg.tagline}</p>
                        <p className="text-xs text-textMuted mt-1 leading-relaxed">
                          Top Habits: {cfg.habits.slice(0, 2).map(h => h.name).join(' · ')}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                onClick={nextStep}
                disabled={!formData.name.trim()}
                className="w-full py-4 bg-primary text-white font-black uppercase tracking-widest rounded-2xl shadow-[0_0_30px_rgba(59,130,246,0.3)] hover:scale-[1.01] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                Continue to {TRACK_CONFIGS[formData.userTrack].label} Plan <ChevronRight className="ml-2" size={18} />
              </button>
            </motion.div>
          ) : step === 2 ? (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="space-y-2">
                <button onClick={prevStep} className="flex items-center text-textMuted hover:text-primary text-xs font-bold transition-colors">
                  <ArrowLeft size={14} className="mr-1" /> Back
                </button>
                <div className="flex items-center space-x-2 text-primary font-bold uppercase tracking-widest text-xs">
                  <Target size={14} />
                  <span>Step 2 of 3 · Priorities &amp; Starter Plan ({TRACK_CONFIGS[formData.userTrack].label})</span>
                </div>
                <h1 className="text-3xl font-black text-textMain tracking-tight uppercase">Focus Priorities</h1>
                <p className="text-sm text-textMuted">Pick the goals to anchor your first day across Mind, Body, Finance, Study &amp; Comms.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {availableGoals.map((goal) => {
                  const selected = formData.goals.includes(goal);
                  return (
                    <button
                      key={goal}
                      type="button"
                      onClick={() => {
                        setFormData(prev => ({
                          ...prev,
                          goals: selected
                            ? prev.goals.filter(g => g !== goal)
                            : [...prev.goals, goal],
                        }));
                      }}
                      className={`p-4 rounded-xl border text-left text-xs font-bold transition-all flex items-center justify-between gap-2 ${
                        selected
                          ? 'bg-primary/20 border-primary text-textMain'
                          : 'bg-white/5 border-white/10 text-textMuted hover:border-white/25'
                      }`}
                    >
                      <span>{goal}</span>
                      {selected && <CheckCircle2 size={15} className="text-primary shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
                <p className="text-[10px] font-black uppercase tracking-widest text-primary">Your First Action Preview</p>
                <p className="text-xs text-textMain font-semibold">
                  1st Drill: {TRACK_CONFIGS[formData.userTrack].commsScenarios[0]?.title || 'Core Drill'} · Starter Schedule: {TRACK_CONFIGS[formData.userTrack].timetable.length} adjustable blocks
                </p>
              </div>

              <button
                onClick={nextStep}
                className="w-full py-4 bg-primary text-white font-black uppercase tracking-widest rounded-2xl shadow-[0_0_30px_rgba(59,130,246,0.3)] hover:scale-[1.01] transition-all flex items-center justify-center"
              >
                Optional Body Calibration <ChevronRight className="ml-2" size={18} />
              </button>
            </motion.div>
          ) : (
            <motion.div
              key="step3"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="space-y-2">
                <button onClick={prevStep} className="flex items-center text-textMuted hover:text-primary text-xs font-bold transition-colors">
                  <ArrowLeft size={14} className="mr-1" /> Back
                </button>
                <div className="flex items-center space-x-2 text-emerald-400 font-bold uppercase tracking-widest text-xs">
                  <Scale size={14} />
                  <span>Step 3 of 3 · Optional Body &amp; Nutrition Calibration</span>
                </div>
                <h1 className="text-3xl font-black text-textMain tracking-tight uppercase">Body Metrics (Optional)</h1>
                <p className="text-sm text-textMuted">Only fill in measurements if you want Arise calories &amp; weight targets enabled now — you can set or update this anytime inside Body &amp; Arise.</p>
              </div>

              <label className="flex items-center gap-3 p-4 rounded-2xl bg-white/5 border border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.configureBodyMetrics}
                  onChange={e => setFormData(prev => ({ ...prev, configureBodyMetrics: e.target.checked }))}
                  className="w-4 h-4 accent-emerald-500"
                />
                <span className="text-xs font-bold text-textMain">
                  Opt in to set Body Measurements, Fitness Goal &amp; Diet Preference now
                </span>
              </label>

              {formData.configureBodyMetrics && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <div>
                      <label className="block text-[10px] font-black text-textMuted uppercase tracking-wider mb-1">Age</label>
                      <input
                        type="number"
                        min={14}
                        max={90}
                        value={formData.age}
                        onChange={e => setFormData({ ...formData, age: Number(e.target.value) || 26 })}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm font-bold text-textMain outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-textMuted uppercase tracking-wider mb-1">Height (cm)</label>
                      <input
                        type="number"
                        min={120}
                        max={230}
                        value={formData.heightCm}
                        onChange={e => setFormData({ ...formData, heightCm: Number(e.target.value) || 175 })}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm font-bold text-textMain outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-textMuted uppercase tracking-wider mb-1">Weight (kg)</label>
                      <input
                        type="number"
                        min={35}
                        max={250}
                        step={0.1}
                        value={formData.weightKg}
                        onChange={e => setFormData({ ...formData, weightKg: Number(e.target.value) || 75 })}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm font-bold text-textMain outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-textMuted uppercase tracking-wider mb-1">Target (kg)</label>
                      <input
                        type="number"
                        min={35}
                        max={250}
                        step={0.1}
                        value={formData.targetWeightKg}
                        onChange={e => setFormData({ ...formData, targetWeightKg: Number(e.target.value) || 70 })}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm font-bold text-textMain outline-none focus:border-primary"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-[10px] font-black text-textMuted uppercase tracking-wider mb-2">
                      <Scale size={12} className="text-emerald-400" /> Fitness Focus
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(['Lose Fat', 'Build Muscle', 'Recomp', 'Maintain'] as const).map(g => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setFormData({ ...formData, goal: g })}
                          className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all ${
                            formData.goal === g
                              ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                              : 'bg-white/5 border-white/10 text-textMuted hover:border-white/25'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-[10px] font-black text-textMuted uppercase tracking-wider mb-2">
                      <Sparkles size={12} className="text-cyan-400" /> Diet Preference
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { id: 'veg', label: 'Vegetarian' },
                        { id: 'eggetarian', label: 'Eggetarian' },
                        { id: 'non-veg', label: 'Non-Veg' },
                      ] as const).map(d => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setFormData({ ...formData, dietPreference: d.id })}
                          className={`py-2 rounded-xl border text-xs font-bold transition-all ${
                            formData.dietPreference === d.id
                              ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300'
                              : 'bg-white/5 border-white/10 text-textMuted hover:border-white/25'
                          }`}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <button
                onClick={handleComplete}
                className="w-full py-4 bg-primary text-white font-black uppercase tracking-widest rounded-2xl shadow-[0_0_30px_rgba(59,130,246,0.3)] hover:scale-[1.01] transition-all flex items-center justify-center"
              >
                {formData.configureBodyMetrics ? 'Launch Quantum OS' : 'Skip Body Metrics & Launch OS'} <Rocket className="ml-2" size={18} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
