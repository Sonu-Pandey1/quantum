import type { Pillar } from '../hooks/useProgression';
import { calculateReelSpillover, getDailyViewedReelIds } from './motivationalVideos';
import { format } from 'date-fns';

export interface MentorBlockStatus {
  currentTask: any | null;
  nextTask: any | null;
  minutesRemaining: number;
  isCompleted: boolean;
  blockProgressPercent: number;
}

export interface MentorPillarDiagnostic {
  bottleneck: { pillar: Pillar; level: number; advice: string };
  strongest: { pillar: Pillar; level: number };
}

export interface MentorStateTelemetry {
  tacticalDirective: string;
  mindsetShift: string;
  onePercentOverloadTarget: string;
  slumpRisk: 'none' | 'warning' | 'critical';
  slumpMessage?: string;
  activeBlock: MentorBlockStatus;
  pillarDiagnostic: MentorPillarDiagnostic;
  reelMeter: {
    count: number;
    tier: number;
    tierName: string;
    totalDeducted: number;
    warning?: string;
  };
  shieldStatus: {
    shields: number;
    maxShields: number;
    streak: number;
  };
}

const MINDSET_REFRAMES = [
  {
    trigger: 'slump',
    quote: 'A bad day is a single data point, not your destiny. The trap is believing you must fix everything today. You only need to win 10 minutes right now.',
    author: 'Quantum AI Mentor'
  },
  {
    trigger: 'gym',
    quote: 'You do not train for today; you train to forge an unbreakable physical vessel for the next 10 years. Put your shoes on. The floor is 5 minutes.',
    author: 'Marcus Aurelius Protocol'
  },
  {
    trigger: 'career',
    quote: 'Financial stress dissolves under focused execution. You cannot solve your entire career in an hour, but one high-leverage block creates irreplaceable momentum.',
    author: 'Atomic Compounding'
  },
  {
    trigger: 'study',
    quote: 'Friction is the sensation of neuroplasticity occurring in the brain. Embrace the difficulty—it is proof your mind is expanding.',
    author: 'Neural Architecture'
  },
  {
    trigger: 'reels',
    quote: 'Scrolling is the cheap imitation of adventure. High-value individuals create reality rather than spectate it.',
    author: 'Dopamine Detox Protocol'
  }
];

/**
 * Evaluates current time against daily timetable tasks
 */
export function getActiveBlockStatus(tasks: any[], completions: string[] = []): MentorBlockStatus {
  if (!tasks || tasks.length === 0) {
    return {
      currentTask: null,
      nextTask: null,
      minutesRemaining: 0,
      isCompleted: false,
      blockProgressPercent: 0
    };
  }

  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const parseToMinutes = (timeStr?: string, defaultMin: number = 540) => {
    if (!timeStr || !timeStr.includes(':')) return defaultMin;
    const [h, m] = timeStr.split(':').map(n => parseInt(n, 10));
    return (isNaN(h) ? 9 : h) * 60 + (isNaN(m) ? 0 : m);
  };

  let current: any | null = null;
  let next: any | null = null;
  let minDiff = Infinity;

  // Sort tasks chronologically by start time
  const sorted = [...tasks].sort((a, b) => {
    const aStart = parseToMinutes(a.start || a.start_time);
    const bStart = parseToMinutes(b.start || b.start_time);
    return aStart - bStart;
  });

  for (const t of sorted) {
    const startStr = t.start || t.start_time || '09:00';
    let endStr = t.end || t.end_time;
    if (!endStr) {
      const dur = Number(t.duration_minutes || t.duration || 45);
      const sMin = parseToMinutes(startStr);
      const eMin = (sMin + dur) % 1440;
      endStr = `${String(Math.floor(eMin / 60)).padStart(2, '0')}:${String(eMin % 60).padStart(2, '0')}`;
    }

    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    const startMin = (isNaN(sH) ? 9 : sH) * 60 + (isNaN(sM) ? 0 : sM);
    let endMin = (isNaN(eH) ? 10 : eH) * 60 + (isNaN(eM) ? 0 : eM);

    let isCurrent = false;
    if (endMin <= startMin) {
      // Overnight block (e.g. 20:00 to 22:00 or 23:00 to 06:00)
      isCurrent = currentMinutes >= startMin || currentMinutes <= endMin;
    } else {
      isCurrent = currentMinutes >= startMin && currentMinutes <= endMin;
    }

    if (isCurrent) {
      current = { ...t, start: startStr, end: endStr };
      break;
    } else if (startMin > currentMinutes && (startMin - currentMinutes) < minDiff) {
      minDiff = startMin - currentMinutes;
      next = { ...t, start: startStr, end: endStr };
    }
  }

  if (current) {
    const startMin = parseToMinutes(current.start);
    let endMin = parseToMinutes(current.end);
    if (endMin <= startMin) endMin += 1440;
    const dur = Math.max(1, endMin - startMin);

    const adjustedCurrent = (currentMinutes < startMin && endMin > 1440) ? currentMinutes + 1440 : currentMinutes;
    const remaining = Math.max(0, endMin - adjustedCurrent);
    const elapsed = Math.max(0, adjustedCurrent - startMin);
    const progress = Math.min(100, Math.round((elapsed / dur) * 100));

    const rawId = String(current.id !== undefined ? current.id : '');
    const cleanId = rawId.replace('task-', '').replace('st-', '').replace('tb-', '');
    const isCompleted = completions.some(cId => {
      const cleanCId = String(cId).replace('task-', '').replace('st-', '').replace('tb-', '');
      return cleanCId === cleanId || cleanCId === rawId || (current.title && String(cId).toLowerCase() === current.title.toLowerCase());
    });

    return {
      currentTask: current,
      nextTask: next,
      minutesRemaining: remaining,
      isCompleted,
      blockProgressPercent: progress
    };
  }

  return {
    currentTask: null,
    nextTask: next || sorted[0] || null,
    minutesRemaining: 0,
    isCompleted: false,
    blockProgressPercent: 0
  };
}

/**
 * Synthesizes 360-degree telemetry from the entire OS to guide the user
 */
export function generateMentorTelemetry(opts: {
  levels: Record<Pillar, number>;
  xp: Record<Pillar, number>;
  streak: number;
  shields: number;
  tasks: any[];
  completions: string[];
  userId?: string;
  lastActivityDate?: string | null;
}): MentorStateTelemetry {
  const { levels, streak, shields, tasks, completions, userId, lastActivityDate } = opts;

  // 1. Evaluate Active Block
  const activeBlock = getActiveBlockStatus(tasks, completions);

  // 2. Evaluate Pillar Balance & Bottleneck
  const pillars: Pillar[] = ['Study', 'Health', 'Finance', 'Mind', 'Comms'];
  const sortedPillars = [...pillars].sort((a, b) => (levels[a] || 0) - (levels[b] || 0));
  const bottleneckPillar = sortedPillars[0];
  const strongestPillar = sortedPillars[sortedPillars.length - 1];

  const pillarAdvice: Record<Pillar, string> = {
    Study: 'Prioritize deep study or skill blocks to compound real-world competence.',
    Health: 'Execute physical movement floor to rebuild energy reserves and metabolic output.',
    Finance: 'Focus on 1 actionable financial audit or high-value career milestone today.',
    Mind: 'Guard cognitive energy, avoid dopamine traps, and maintain focus discipline.',
    Comms: 'Complete a 60-90s guided speaking or presentation rehearsal in the Comms Dojo.'
  };

  const pillarDiagnostic: MentorPillarDiagnostic = {
    bottleneck: {
      pillar: bottleneckPillar,
      level: levels[bottleneckPillar] || 1,
      advice: pillarAdvice[bottleneckPillar]
    },
    strongest: {
      pillar: strongestPillar,
      level: levels[strongestPillar] || 1
    }
  };

  // 3. Reels & Dopamine Meter
  const viewedReels = getDailyViewedReelIds(userId);
  const spillover = calculateReelSpillover(viewedReels.length);
  const reelMeter = {
    count: viewedReels.length,
    tier: spillover.tier,
    tierName: spillover.tierName,
    totalDeducted: spillover.totalDeduction,
    warning: spillover.interceptionWarning
  };

  // 4. Slump Detection & Inactivity Assessment
  let slumpRisk: 'none' | 'warning' | 'critical' = 'none';
  let slumpMessage: string | undefined;

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  if (lastActivityDate && lastActivityDate !== todayStr) {
    const diffDays = Math.round(
      (new Date(todayStr).getTime() - new Date(lastActivityDate).getTime()) / 86400000
    );
    if (diffDays >= 2) {
      if (shields > 0) {
        slumpRisk = 'warning';
        slumpMessage = `Shield deployed to protect streak. Execute today's Bare Minimum Floor to stabilize.`;
      } else {
        slumpRisk = 'critical';
        slumpMessage = `Consecutive unshielded zero-days detected! Skill entropy active. Execute Tier 1 floor immediately.`;
      }
    }
  }

  // 5. Generate Dynamic 1% Overload Target
  let onePercentOverloadTarget = 'Complete today\'s scheduled timetable blocks with 100% focus.';
  if (activeBlock.currentTask) {
    const title = (activeBlock.currentTask.title || activeBlock.currentTask.name || '').toLowerCase();
    if (title.includes('gym') || title.includes('workout') || title.includes('fitness')) {
      onePercentOverloadTarget = 'Progressive Overload: +1 more rep or +1kg on key compound sets compared to last session.';
    } else if (title.includes('study') || title.includes('code') || title.includes('practice')) {
      onePercentOverloadTarget = 'Cognitive Depth: Maintain unbroken focus for 25 uninterrupted minutes without tab switching.';
    } else if (title.includes('work') || title.includes('finance')) {
      onePercentOverloadTarget = 'High Leverage: Complete 1 tangible output that directly impacts your portfolio or income.';
    } else {
      onePercentOverloadTarget = `Focus Protocol: Complete ${activeBlock.currentTask.title || 'this task'} at 100% intensity floor.`;
    }
  }

  // 6. Generate Tactical Directive
  let tacticalDirective = '';
  if (slumpRisk === 'critical') {
    tacticalDirective = `EMERGENCY PROTOCOL: You are in an unshielded slump. Forget big goals today—execute only the 10-Minute Bare Minimum Floor to halt decay and reset your identity.`;
  } else if (spillover.tier >= 2) {
    tacticalDirective = `DOPAMINE TRAP WARNING: You have viewed ${viewedReels.length} reels (${spillover.tierName}). Close media immediately and complete 1 focus block to neutralize mental fog.`;
  } else if (activeBlock.currentTask) {
    tacticalDirective = activeBlock.isCompleted
      ? `Protocol "${activeBlock.currentTask.title || activeBlock.currentTask.name}" logged. Excellent momentum! Prepare for what comes next.`
      : `ACTIVE PROTOCOL: "${activeBlock.currentTask.title || activeBlock.currentTask.name}" (${activeBlock.minutesRemaining}m remaining). Show up and hold the line.`;
  } else if (activeBlock.nextTask) {
    tacticalDirective = `Next Protocol: "${activeBlock.nextTask.title || activeBlock.nextTask.name}". Hydrate, eliminate distractions, and prepare to execute.`;
  } else {
    tacticalDirective = `System Calibrated. Target bottleneck pillar (${bottleneckPillar} Lv ${levels[bottleneckPillar] || 1}) to achieve 1% compounding today.`;
  }

  // 7. Mindset Shift Quote
  const quoteCategory = slumpRisk !== 'none'
    ? 'slump'
    : (activeBlock.currentTask?.pillar === 'Health' ? 'gym' : (activeBlock.currentTask?.pillar === 'Finance' ? 'career' : 'study'));
  const selectedQuote = MINDSET_REFRAMES.find(q => q.trigger === quoteCategory) || MINDSET_REFRAMES[0];

  return {
    tacticalDirective,
    mindsetShift: `"${selectedQuote.quote}" — ${selectedQuote.author}`,
    onePercentOverloadTarget,
    slumpRisk,
    slumpMessage,
    activeBlock,
    pillarDiagnostic,
    reelMeter,
    shieldStatus: {
      shields,
      maxShields: 3,
      streak
    }
  };
}

/**
 * Executes the emergency 10-Minute Bare Minimum Survival Floor.
 * Guarantees streak protection and halts skill decay on bad energy days.
 */
export function getBareMinimumProtocol(pillar: Pillar = 'Health'): {
  title: string;
  durationMinutes: number;
  instructions: string[];
  xpAward: number;
} {
  const protocols: Record<Pillar, { title: string; durationMinutes: number; instructions: string[]; xpAward: number }> = {
    Health: {
      title: '5-Minute Somatic Ignition Floor',
      durationMinutes: 5,
      instructions: [
        'Drink 500ml cold water.',
        'Perform 10 slow bodyweight squats with deep diaphragmatic breaths.',
        'Hold a 30-second doorway chest & spine stretch.',
        'Identity secured: You showed up. The chain is unbroken.'
      ],
      xpAward: 25
    },
    Study: {
      title: '10-Minute Cognitive Micro-Sprint',
      durationMinutes: 10,
      instructions: [
        'Open 1 core technical problem or article.',
        'Read or code for exactly 10 minutes with zero distractions.',
        'Log 1 sentence explaining what you learned.',
        'Identity secured: Progress made despite fatigue.'
      ],
      xpAward: 30
    },
    Finance: {
      title: '10-Minute Career Leverage Sprint',
      durationMinutes: 10,
      instructions: [
        'Review 1 portfolio project or resume item.',
        'Send 1 connection or prospect message.',
        'Identify 1 high-value skill to learn this month.',
        'Identity secured: Action replaces financial panic.'
      ],
      xpAward: 30
    },
    Mind: {
      title: '5-Minute Sensory Reset & Breathwork',
      durationMinutes: 5,
      instructions: [
        'Set phone face down in another room.',
        'Box breathing: 4s inhale, 4s hold, 4s exhale, 4s hold (4 rounds).',
        'Reflect: What is the 1 thing that truly matters today?',
        'Identity secured: Calm sovereignty restored.'
      ],
      xpAward: 25
    },
    Comms: {
      title: '3-Minute Clarity & Vocal Drill',
      durationMinutes: 3,
      instructions: [
        'Stand tall and take 3 slow breaths to lower vocal tension.',
        'Speak for 60 seconds using PREP (Point -> Reason -> Example -> Point).',
        'Aim for calm pacing without filler words.',
        'Identity secured: Articulation sharpened.'
      ],
      xpAward: 25
    }
  };

  return protocols[pillar] || protocols.Health;
}
