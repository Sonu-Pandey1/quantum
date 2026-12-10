import type { Pillar } from '../hooks/useProgression';
import type { HabitLinkedSource } from './autoSync';

export type UserTrack = 'developer' | 'teacher' | 'normal';

export const ALL_PILLARS: Pillar[] = ['Mind', 'Health', 'Finance', 'Study', 'Comms'];

export const PILLAR_DISPLAY_META: Record<
  Pillar,
  { label: string; shortLabel: string; accent: string; badgeClass: string; hex: string }
> = {
  Mind: {
    label: 'Mind',
    shortLabel: 'Mind',
    accent: 'text-purple-400',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    hex: '#a855f7',
  },
  Health: {
    label: 'Body',
    shortLabel: 'Body',
    accent: 'text-emerald-400',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    hex: '#10b981',
  },
  Finance: {
    label: 'Finance',
    shortLabel: 'Finance',
    accent: 'text-amber-400',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    hex: '#f59e0b',
  },
  Study: {
    label: 'Study',
    shortLabel: 'Study',
    accent: 'text-blue-400',
    badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    hex: '#3b82f6',
  },
  Comms: {
    label: 'Comms & Presentation',
    shortLabel: 'Comms',
    accent: 'text-cyan-400',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    hex: '#06b6d4',
  },
};

export function getPillarLabel(pillar: string): string {
  return (PILLAR_DISPLAY_META as Record<string, { label: string }>)[pillar]?.label || pillar;
}

export function normalizeUserTrack(raw: any): UserTrack {
  if (raw === 'teacher' || raw === 'normal' || raw === 'developer') return raw;
  return 'developer';
}

export interface TrackHabitPreset {
  id: string;
  name: string;
  survivalName: string;
  pillar: Pillar;
  color: string;
  habitType: 'check' | 'counter';
  dailyGoal: number;
  unit: string;
  targetDaysPerWeek: number;
  xpReward: number;
  linkedSource?: HabitLinkedSource;
}

export interface TrackTimetableBlock {
  id: string;
  title: string;
  start: string;
  end: string;
  pillar: Pillar;
  xp: number;
}

export interface TrackCommsScenario {
  id: string;
  title: string;
  category: 'Speaking' | 'Presentation' | 'Scenario';
  framework: 'PREP' | 'STAR' | 'KEYNOTE';
  durationSec: number;
  prompt: string;
  tips: string[];
}

export interface TrackDefinition {
  id: UserTrack;
  label: string;
  badge: string;
  classTitle: string;
  tagline: string;
  description: string;
  goals: string[];
  visionTitle: string;
  visionSubtitle: string;
  habits: TrackHabitPreset[];
  timetable: TrackTimetableBlock[];
  milestones: { title: string; pillar: Pillar; target: number; unit: string }[];
  commsScenarios: TrackCommsScenario[];
}

export const TRACK_CONFIGS: Record<UserTrack, TrackDefinition> = {
  developer: {
    id: 'developer',
    label: 'Developer',
    badge: 'ENG TRACK',
    classTitle: 'Shadow Architect',
    tagline: 'Code · System Design · Body · Wealth · Tech Comms',
    description:
      'Built for software engineers and builders: deep coding blocks, system architecture practice, sprint demos, and Arise physical conditioning.',
    goals: [
      'Ship Clean Code & System Architecture',
      'Build Arise Strength & Physique',
      'Clear Executive Tech Communication',
      'Grow Net Savings & Investing Runway',
      'Deep Focus Without Dopamine Drift',
    ],
    visionTitle: 'High-Leverage Software Architect & Disciplined Builder',
    visionSubtitle:
      'Combine daily deep coding execution, clear stakeholder communication, consistent physical training, and disciplined wealth compounding.',
    habits: [
      {
        id: 'h-1',
        name: 'Deep Coding & Architecture Study',
        survivalName: '2-Min Code / Docs Review',
        pillar: 'Study',
        color: '#3b82f6',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'session',
        targetDaysPerWeek: 6,
        xpReward: 40,
        linkedSource: 'practice_solve',
      },
      {
        id: 'h-2',
        name: 'Arise Body Quest & Hydration',
        survivalName: '20 Pushups + 500ml Water',
        pillar: 'Health',
        color: '#10b981',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'session',
        targetDaysPerWeek: 6,
        xpReward: 40,
        linkedSource: 'arise_workout',
      },
      {
        id: 'h-3',
        name: '2-Min Tech Pitch / Standup Clarity',
        survivalName: '30s Spoken Problem Summary',
        pillar: 'Comms',
        color: '#06b6d4',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'drill',
        targetDaysPerWeek: 5,
        xpReward: 35,
        linkedSource: 'comms_drill',
      },
      {
        id: 'h-4',
        name: 'Daily Expense & Asset Ledger',
        survivalName: 'Zero-Impulse Spend Check',
        pillar: 'Finance',
        color: '#f59e0b',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'audit',
        targetDaysPerWeek: 6,
        xpReward: 30,
        linkedSource: 'vault_entry',
      },
      {
        id: 'h-5',
        name: 'No-Scroll Mind Reset',
        survivalName: '2-Min Box Breathing',
        pillar: 'Mind',
        color: '#a855f7',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'reset',
        targetDaysPerWeek: 7,
        xpReward: 30,
      },
    ],
    timetable: [
      { id: 'tb-1', title: 'Morning Hydration, Sleep Check & Mobility', start: '06:00', end: '06:30', pillar: 'Health', xp: 30 },
      { id: 'tb-2', title: 'Arise Strength & Conditioning Quest', start: '06:30', end: '07:20', pillar: 'Health', xp: 55 },
      { id: 'tb-3', title: 'Deep Engineering & System Design Block', start: '09:30', end: '11:30', pillar: 'Study', xp: 80 },
      { id: 'tb-4', title: 'Execution & Delivery Block', start: '14:00', end: '16:30', pillar: 'Finance', xp: 75 },
      { id: 'tb-5', title: 'Speaking, Demo & Stakeholder Comms Drill', start: '18:00', end: '18:30', pillar: 'Comms', xp: 40 },
      { id: 'tb-6', title: 'Skill Mastery & Arena Practice', start: '20:00', end: '21:00', pillar: 'Study', xp: 50 },
      { id: 'tb-7', title: 'Night Ledger Audit & Sleep Protocol', start: '22:00', end: '22:30', pillar: 'Mind', xp: 30 },
    ],
    milestones: [
      { title: 'Complete 60 Engineering & Problem Drills', pillar: 'Study', target: 60, unit: 'drills' },
      { title: 'Clear 30 Arise Body Training Quests', pillar: 'Health', target: 30, unit: 'quests' },
      { title: 'Deliver 20 Structured Tech Pitches', pillar: 'Comms', target: 20, unit: 'drills' },
      { title: 'Build 6-Month Emergency Wealth Runway', pillar: 'Finance', target: 6, unit: 'months' },
    ],
    commsScenarios: [
      {
        id: 'dev-demo',
        title: 'Sprint Demo in 90 Seconds',
        category: 'Presentation',
        framework: 'PREP',
        durationSec: 90,
        prompt: 'Explain a technical feature or bug fix you shipped this week to a non-technical manager. Focus on impact, risk, and next steps.',
        tips: ['Lead with business impact before mentioning code files', 'Use concrete metrics instead of jargon'],
      },
      {
        id: 'dev-incident',
        title: 'Production Incident Update',
        category: 'Scenario',
        framework: 'STAR',
        durationSec: 90,
        prompt: 'An API outage occurred right before a client demo. Deliver a calm, accountable update explaining root cause, mitigation, and prevention.',
        tips: ['Own the issue directly without blaming others', 'State ETA clearly in the first 15 seconds'],
      },
      {
        id: 'dev-arch',
        title: 'Architecture Tradeoff Pitch',
        category: 'Speaking',
        framework: 'KEYNOTE',
        durationSec: 120,
        prompt: 'Convince your team between two technical options (e.g. Postgres vs queue worker) using a Hook, 3 Tradeoffs, and 1 Clear Recommendation.',
        tips: ['Compare latency, cost, and team complexity clearly', 'End with a direct decision request'],
      },
    ],
  },

  teacher: {
    id: 'teacher',
    label: 'Teacher',
    badge: 'EDU TRACK',
    classTitle: 'Grand Instructor',
    tagline: 'Curriculum · Vocal Delivery · Clarity · Vitality · Finance',
    description:
      'Designed for teachers, mentors, and trainers: lesson planning, zero-jargon explanations, vocal projection & classroom confidence, plus Arise fitness.',
    goals: [
      'Craft Crystal-Clear Lesson Plans',
      'Upgrade Vocal Delivery & Stage Presence',
      'Maintain Daily Arise Fitness & Stamina',
      'Simplify Complex Topics in Under 2 Mins',
      'Manage Monthly Cashflow & Savings Consistently',
    ],
    visionTitle: 'Clear, High-Impact Educator & Calm Leader',
    visionSubtitle:
      'Teach with infectious clarity, command every classroom or presentation with ease, protect physical stamina, and grow steady financial security.',
    habits: [
      {
        id: 'h-1',
        name: 'Lesson Plan & Concept Simplification',
        survivalName: 'Outline 1 Key Concept Note',
        pillar: 'Study',
        color: '#3b82f6',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'lesson',
        targetDaysPerWeek: 6,
        xpReward: 40,
        linkedSource: 'practice_solve',
      },
      {
        id: 'h-2',
        name: 'Arise Stamina Workout & Posture Care',
        survivalName: '10m Mobility + Hydration',
        pillar: 'Health',
        color: '#10b981',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'session',
        targetDaysPerWeek: 6,
        xpReward: 40,
        linkedSource: 'arise_workout',
      },
      {
        id: 'h-3',
        name: 'Lecture Hook & Presentation Rehearsal',
        survivalName: '60s Out-Loud Explanation',
        pillar: 'Comms',
        color: '#06b6d4',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'rehearsal',
        targetDaysPerWeek: 6,
        xpReward: 40,
        linkedSource: 'comms_drill',
      },
      {
        id: 'h-4',
        name: 'Income, Savings & Expense Log',
        survivalName: 'Log Today’s Spend',
        pillar: 'Finance',
        color: '#f59e0b',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'check',
        targetDaysPerWeek: 6,
        xpReward: 30,
        linkedSource: 'vault_entry',
      },
      {
        id: 'h-5',
        name: 'Calm Mind & Evening Unwind',
        survivalName: '3-Min Breathing Reset',
        pillar: 'Mind',
        color: '#a855f7',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'reset',
        targetDaysPerWeek: 7,
        xpReward: 30,
      },
    ],
    timetable: [
      { id: 'tb-1', title: 'Morning Warmup, Voice Care & Hydration', start: '06:00', end: '06:30', pillar: 'Health', xp: 30 },
      { id: 'tb-2', title: 'Arise Energy & Strength Conditioning', start: '06:30', end: '07:20', pillar: 'Health', xp: 55 },
      { id: 'tb-3', title: 'Curriculum Design & Lesson Preparation', start: '08:30', end: '10:00', pillar: 'Study', xp: 65 },
      { id: 'tb-4', title: 'Classroom / Lecture Teaching Block', start: '10:30', end: '13:30', pillar: 'Comms', xp: 80 },
      { id: 'tb-5', title: 'Student Feedback & Admin Follow-Up', start: '15:30', end: '16:30', pillar: 'Finance', xp: 45 },
      { id: 'tb-6', title: 'Pedagogy Study & Presentation Polish', start: '19:30', end: '20:30', pillar: 'Comms', xp: 50 },
      { id: 'tb-7', title: 'Quiet Mind Reflection & Sleep Protocol', start: '21:45', end: '22:15', pillar: 'Mind', xp: 30 },
    ],
    milestones: [
      { title: 'Complete 30 Rehearsed Lecture Hooks', pillar: 'Comms', target: 30, unit: 'drills' },
      { title: 'Design 25 High-Clarity Lesson Breakdowns', pillar: 'Study', target: 25, unit: 'lessons' },
      { title: 'Clear 30 Arise Body Training Quests', pillar: 'Health', target: 30, unit: 'quests' },
      { title: 'Build 6-Month Emergency Runway', pillar: 'Finance', target: 6, unit: 'months' },
    ],
    commsScenarios: [
      {
        id: 'edu-hook',
        title: 'Teach a Difficult Idea to a Beginner',
        category: 'Presentation',
        framework: 'PREP',
        durationSec: 90,
        prompt: 'Explain a tricky concept from your subject using an everyday analogy a 12-year-old can grasp in 90 seconds.',
        tips: ['Start with a relatable question before giving definitions', 'Pause 2 seconds after your key takeaway'],
      },
      {
        id: 'edu-parent',
        title: 'Handle a Tough Student/Parent Question',
        category: 'Scenario',
        framework: 'STAR',
        durationSec: 90,
        prompt: 'A frustrated parent or learner challenges a grade or classroom rule. Respond calmly, validate concern, and propose a constructive next step.',
        tips: ['Acknowledge emotion first, then share factual observations', 'Co-create a 1-week action plan'],
      },
      {
        id: 'edu-keynote',
        title: '5-Point Seminar Opening',
        category: 'Speaking',
        framework: 'KEYNOTE',
        durationSec: 120,
        prompt: 'Deliver the opening of a workshop or staff briefing: capture attention in 10s, state 3 clear objectives, and invite participation.',
        tips: ['Vary vocal pace and avoid filler words ("basically", "like")', 'State what attendees will leave with'],
      },
    ],
  },

  normal: {
    id: 'normal',
    label: 'Normal',
    badge: 'LIFE TRACK',
    classTitle: 'Awakened Challenger',
    tagline: 'Mind · Body · Finance · Everyday Study · Confidence',
    description:
      'Clean, jargon-free daily self-improvement for anyone: get fit with Arise quests, speak with confidence, master money habits, and stay calm.',
    goals: [
      'Follow Daily Arise Workout & Diet Plan',
      'Speak Clearly in Meetings & Social Settings',
      'Save & Track Every Rupee / Dollar Intentionally',
      'Read & Learn Something Practical Daily',
      'Eliminate Mindless Scrolling & Procrastination',
    ],
    visionTitle: 'Strong Body · Calm Mind · Confident Voice · Healthy Finances',
    visionSubtitle:
      'Win each morning and evening with realistic habits: move your body, guard your attention, track your budget, and speak with poise.',
    habits: [
      {
        id: 'h-1',
        name: 'Daily Reading & Practical Learning (20m)',
        survivalName: 'Read 3 Focused Pages',
        pillar: 'Study',
        color: '#3b82f6',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'session',
        targetDaysPerWeek: 6,
        xpReward: 35,
        linkedSource: 'practice_solve',
      },
      {
        id: 'h-2',
        name: 'Arise Workout & Water Target',
        survivalName: '10m Walk / Bodyweight Set',
        pillar: 'Health',
        color: '#10b981',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'workout',
        targetDaysPerWeek: 6,
        xpReward: 40,
        linkedSource: 'arise_workout',
      },
      {
        id: 'h-3',
        name: 'Confidence Speaking & Voice Practice',
        survivalName: '1-Min Clear Out-Loud Summary',
        pillar: 'Comms',
        color: '#06b6d4',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'drill',
        targetDaysPerWeek: 5,
        xpReward: 35,
        linkedSource: 'comms_drill',
      },
      {
        id: 'h-4',
        name: 'Daily Expense Check & Budget Guard',
        survivalName: 'Log Expenses Before Sleep',
        pillar: 'Finance',
        color: '#f59e0b',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'check',
        targetDaysPerWeek: 6,
        xpReward: 30,
        linkedSource: 'vault_entry',
      },
      {
        id: 'h-5',
        name: 'Mindfulness & Screen-Free Wind-Down',
        survivalName: '2-Min Deep Breathing',
        pillar: 'Mind',
        color: '#a855f7',
        habitType: 'check',
        dailyGoal: 1,
        unit: 'session',
        targetDaysPerWeek: 7,
        xpReward: 30,
      },
    ],
    timetable: [
      { id: 'tb-1', title: 'Morning Wake-Up, Sunlight & Hydration', start: '06:30', end: '07:00', pillar: 'Health', xp: 30 },
      { id: 'tb-2', title: 'Arise Daily Exercise Quest', start: '07:00', end: '07:45', pillar: 'Health', xp: 55 },
      { id: 'tb-3', title: 'Primary Work / Daily Responsibility Block', start: '09:30', end: '13:00', pillar: 'Finance', xp: 75 },
      { id: 'tb-4', title: 'Practical Study, Reading & Skill Growth', start: '18:00', end: '18:45', pillar: 'Study', xp: 45 },
      { id: 'tb-5', title: 'Communication & Presentation Drill', start: '19:00', end: '19:20', pillar: 'Comms', xp: 35 },
      { id: 'tb-6', title: 'Money Review & Evening Planning', start: '21:15', end: '21:45', pillar: 'Finance', xp: 30 },
      { id: 'tb-7', title: 'Screen-Free Mind Reset & Sleep Protocol', start: '22:00', end: '22:30', pillar: 'Mind', xp: 30 },
    ],
    milestones: [
      { title: 'Complete 30 Arise Exercise Days', pillar: 'Health', target: 30, unit: 'days' },
      { title: 'Practice 20 Confident Speaking Drills', pillar: 'Comms', target: 20, unit: 'drills' },
      { title: 'Read 12 Practical Chapters / Courses', pillar: 'Study', target: 12, unit: 'modules' },
      { title: 'Save 3+ Months Emergency Buffer', pillar: 'Finance', target: 3, unit: 'months' },
    ],
    commsScenarios: [
      {
        id: 'norm-intro',
        title: '60-Second Confident Introduction',
        category: 'Speaking',
        framework: 'PREP',
        durationSec: 60,
        prompt: 'Introduce yourself to someone important in 60 seconds: who you are, what you are working toward, and one memorable fact.',
        tips: ['Smile physically while speaking — it lifts vocal tone', 'Keep sentences crisp and pause between thoughts'],
      },
      {
        id: 'norm-boundary',
        title: 'Say No Calmly Without Guilt',
        category: 'Scenario',
        framework: 'PREP',
        durationSec: 60,
        prompt: 'Someone asks you for an unreasonable favor or last-minute commitment when your schedule is full. Decline politely and firmly.',
        tips: ['Do not over-apologize or invent fake excuses', 'Offer an honest alternative window if appropriate'],
      },
      {
        id: 'norm-meeting',
        title: 'Present an Idea Clearly in a Group',
        category: 'Presentation',
        framework: 'KEYNOTE',
        durationSec: 120,
        prompt: 'Present a personal or workplace improvement idea: state the problem hook, 3 simple benefits, and 1 small trial step.',
        tips: ['Speak at 120-145 WPM so listeners absorb each point', 'Finish with one concrete question to start discussion'],
      },
    ],
  },
};

export function getTrackConfig(track: any): TrackDefinition {
  return TRACK_CONFIGS[normalizeUserTrack(track)];
}
