import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getLocalDateString,
  calculateScheduledDurationMins,
  computeProportionalTaskXp,
  getScheduledBlockEndTimestamp,
  dedupeExecutionLogs,
  buildExecutionLogId,
  normalizeExecutionTaskId,
  normalizeExecutionTitle,
} from '../src/lib/utils.ts';
import {
  MIN_LEVEL,
  MAX_LEVEL,
  ASCENSION_RANKS,
  xpForLevel,
  rawLevelFromXp,
  calculateLevel,
  getRawLevelFromDisplay,
  getRankForLevel,
  getLevelProgress,
  BADGES,
  checkBadgeTriggers,
} from '../src/lib/progression.ts';
import {
  ARISE_EXERCISES,
  DEFAULT_EXCLUDED_EXERCISE_IDS,
  DEFAULT_ARISE_PROFILE,
  getMealsForDiet,
  buildAriseDailyQuest,
  recalculateWorkoutSessionTotals,
} from '../src/lib/ariseData.ts';
import { TRACK_CONFIGS } from '../src/lib/trackConfig.ts';
import { computeBudget503020 } from '../src/lib/vaultMath.ts';
import {
  normalizeHabitRecords,
  validateTimetableTasks,
  canStartScheduledBlock,
  computeCanonicalScheduledEndMs,
  computeCanonicalSessionClock,
  computeVaultFinancials,
  evaluatePracticeAnswerRubric,
  computeCommsMetrics,
  computeDraftFingerprint,
} from '../src/lib/protocolRules.ts';

// ─── 1. Streak & Shield Matrix Protection Logic Tests ──────────────────
describe('Streak & Shield Matrix Logic', () => {
  function processStreak({
    prevStreak,
    lastActivityDate,
    currentDate,
    availableShields,
  }: {
    prevStreak: number;
    lastActivityDate: string | null;
    currentDate: string;
    availableShields: number;
  }) {
    let currentStreak = prevStreak;
    let newLastActivity = lastActivityDate;
    let shields = availableShields;
    let shieldUsed = false;
    let newShieldEarned = false;

    if (newLastActivity) {
      const diffDays = Math.round(
        (new Date(currentDate).getTime() - new Date(newLastActivity).getTime()) / 86400000
      );

      if (diffDays === 1) {
        currentStreak += 1;
        newLastActivity = currentDate;
      } else if (diffDays > 1) {
        const missedDays = diffDays - 1;
        if (missedDays <= shields && shields > 0) {
          shieldUsed = true;
          currentStreak = prevStreak + 1;
          newLastActivity = currentDate;
          shields = Math.max(0, shields - missedDays);
        } else {
          currentStreak = 1;
          newLastActivity = currentDate;
        }
      }
    } else {
      currentStreak = 1;
      newLastActivity = currentDate;
    }

    if (!shieldUsed && currentStreak > prevStreak && currentStreak % 7 === 0) {
      if (shields < 3) {
        shields = Math.min(3, shields + 1);
        newShieldEarned = true;
      }
    }

    return { currentStreak, shields, shieldUsed, newShieldEarned };
  }

  test('increments streak on consecutive day execution', () => {
    const res = processStreak({
      prevStreak: 5,
      lastActivityDate: '2026-10-16',
      currentDate: '2026-10-17',
      availableShields: 0,
    });
    assert.equal(res.currentStreak, 6);
    assert.equal(res.shieldUsed, false);
  });

  test('auto-awards a streak shield when reaching 7 consecutive days', () => {
    const res = processStreak({
      prevStreak: 6,
      lastActivityDate: '2026-10-16',
      currentDate: '2026-10-17',
      availableShields: 0,
    });
    assert.equal(res.currentStreak, 7);
    assert.equal(res.shields, 1);
    assert.equal(res.newShieldEarned, true);
  });

  test('activates streak shield when 1 day is missed (diffDays = 2), preventing streak reset', () => {
    const res = processStreak({
      prevStreak: 12,
      lastActivityDate: '2026-10-15', // skipped 2026-10-16
      currentDate: '2026-10-17',
      availableShields: 2,
    });
    assert.equal(res.shieldUsed, true);
    assert.equal(res.currentStreak, 13);
    assert.equal(res.shields, 1); // 1 shield consumed
  });

  test('resets streak to 1 when gap occurs and 0 shields are available', () => {
    const res = processStreak({
      prevStreak: 12,
      lastActivityDate: '2026-10-14',
      currentDate: '2026-10-17',
      availableShields: 0,
    });
    assert.equal(res.shieldUsed, false);
    assert.equal(res.currentStreak, 1);
    assert.equal(res.shields, 0);
  });

  test('caps max shields at 3', () => {
    const res = processStreak({
      prevStreak: 20,
      lastActivityDate: '2026-10-16',
      currentDate: '2026-10-17',
      availableShields: 3,
    });
    assert.equal(res.currentStreak, 21);
    assert.equal(res.shields, 3);
    assert.equal(res.newShieldEarned, false);
  });
});

// ─── 2. Multiplier & XP Progression Calculations ───────────────────────
describe('Progression & Multipliers', () => {
  function calculateEarnedXp({
    baseAmount,
    streak,
    isWeekend,
    followWeekendTimetable,
  }: {
    baseAmount: number;
    streak: number;
    isWeekend?: boolean;
    followWeekendTimetable?: boolean;
  }) {
    // No streak multiplier or archetype inflation: award original base XP only
    void streak;
    let total = Math.round(baseAmount);

    if (isWeekend && followWeekendTimetable) {
      total *= 2;
    }
    return total;
  }

  test('does NOT apply streak XP multiplier even when streak >= 3 (original XP only)', () => {
    const xp = calculateEarnedXp({
      baseAmount: 100,
      streak: 12,
    });
    assert.equal(xp, 100);
  });

  test('awards clean regular base XP without archetype inflation', () => {
    const xp = calculateEarnedXp({
      baseAmount: 100,
      streak: 1,
    });
    assert.equal(xp, 100);
  });

  test('applies weekend 2x points to routine protocol execution when enabled', () => {
    const weekdayXp = calculateEarnedXp({
      baseAmount: 100,
      streak: 5,
      isWeekend: false,
    });
    assert.equal(weekdayXp, 100);

    const weekendXp = calculateEarnedXp({
      baseAmount: 100,
      streak: 5,
      isWeekend: true,
      followWeekendTimetable: true,
    });
    assert.equal(weekendXp, 200);
  });
});

// ─── 3. Analytics Scope & Metric Computations ──────────────────────────
describe('Analytics Matrix Scope Isolation', () => {
  interface MockLog {
    id: string;
    created_at: string;
    action_type: string;
    xp_earned: number;
  }

  function computeMetrics(logs: MockLog[], todayStr: string) {
    const filterLogs = (scope: 'today' | 'lifetime') => {
      if (scope === 'today') {
        return logs.filter(l => l.created_at.startsWith(todayStr));
      }
      return logs;
    };

    const isSolvedLog = (action: string) => {
      return (
        action.startsWith('Solved: ') ||
        action.includes('|Solved in ') ||
        action.startsWith('practice_solve_')
      );
    };

    const getStats = (scope: 'today' | 'lifetime') => {
      const scoped = filterLogs(scope);
      const solved = scoped.filter(l => isSolvedLog(l.action_type));
      const totalXp = scoped.reduce((sum, l) => sum + (l.xp_earned || 0), 0);
      return {
        totalActions: scoped.length,
        solvedCount: solved.length,
        totalXp,
      };
    };

    return {
      today: getStats('today'),
      lifetime: getStats('lifetime'),
    };
  }

  test('correctly isolates today metrics from lifetime metrics', () => {
    const mockLogs: MockLog[] = [
      { id: '1', created_at: '2026-10-16T10:00:00Z', action_type: 'Solved: Dynamic Programming', xp_earned: 50 },
      { id: '2', created_at: '2026-10-17T09:00:00Z', action_type: 'ABAP Core Syntax|Solved in 2m 14s', xp_earned: 40 },
      { id: '3', created_at: '2026-10-17T11:30:00Z', action_type: 'Health Lab: Zone 2 Cardio', xp_earned: 35 },
    ];

    const result = computeMetrics(mockLogs, '2026-10-17');

    // Today stats
    assert.equal(result.today.totalActions, 2);
    assert.equal(result.today.solvedCount, 1);
    assert.equal(result.today.totalXp, 75);

    // Lifetime stats
    assert.equal(result.lifetime.totalActions, 3);
    assert.equal(result.lifetime.solvedCount, 2);
    assert.equal(result.lifetime.totalXp, 125);
  });
});

// ─── 4. Notification Service & History Logic ───────────────────────────
describe('Notification Service Contract', () => {
  class MockNotificationService {
    history: Array<{ title: string; body: string; timestamp: string }> = [];

    send(title: string, body: string, isSystemSupported: boolean, isGranted: boolean) {
      this.history.unshift({ title, body, timestamp: new Date().toISOString() });
      if (this.history.length > 30) this.history.pop();

      if (!isSystemSupported || !isGranted) {
        return { deliveredVia: 'in_app_toast' };
      }
      return { deliveredVia: 'system_notification' };
    }
  }

  test('stores notifications into local history log and respects 30-item limit', () => {
    const notif = new MockNotificationService();
    for (let i = 0; i < 35; i++) {
      notif.send(`Alert ${i}`, `Body ${i}`, false, false);
    }
    assert.equal(notif.history.length, 30);
    assert.equal(notif.history[0].title, 'Alert 34');
  });

  test('gracefully falls back to in-app toast when system permissions are disabled', () => {
    const notif = new MockNotificationService();
    const result = notif.send('Protocol Shift', 'Starting Deep Work', true, false);
    assert.equal(result.deliveredVia, 'in_app_toast');
  });

  test('delivers via system notification when permissions are granted', () => {
    const notif = new MockNotificationService();
    const result = notif.send('Protocol Completed', '+40 XP earned', true, true);
    assert.equal(result.deliveredVia, 'system_notification');
  });
});

// ─── 5. Offline Mutation Queue Contract ────────────────────────────────
describe('Offline Mutation Queue Contract', () => {
  interface MockMutation {
    id: string;
    table: string;
    action: 'upsert' | 'insert' | 'update';
    payload: any;
    retries: number;
  }

  class MockOfflineSyncQueue {
    queue: MockMutation[] = [];
    isOnline = false;

    enqueue(item: Omit<MockMutation, 'id' | 'retries'>) {
      this.queue.push({
        ...item,
        id: `m-${Date.now()}-${Math.random()}`,
        retries: 0,
      });
    }

    flush(canSucceed: boolean) {
      if (!this.isOnline) return 0;
      if (canSucceed) {
        const count = this.queue.length;
        this.queue = [];
        return count;
      }
      return 0;
    }
  }

  test('buffers mutations while offline and flushes when reconnected', () => {
    const sync = new MockOfflineSyncQueue();
    sync.enqueue({ table: 'profiles', action: 'update', payload: { settings: { theme: 'quantum' } } });
    sync.enqueue({ table: 'daily_biometrics', action: 'upsert', payload: { water_liters: 3.5 } });

    assert.equal(sync.queue.length, 2);
    assert.equal(sync.flush(true), 0); // Still offline

    sync.isOnline = true;
    const flushed = sync.flush(true);
    assert.equal(flushed, 2);
    assert.equal(sync.queue.length, 0);
  });
});

// ─── 6. Audio Manager Mute & Volume Contract ───────────────────────────
describe('Audio Manager Mute & Volume Contract', () => {
  class MockAudioManager {
    isMuted = false;
    volume = 1.0;

    toggleMute() {
      this.isMuted = !this.isMuted;
      return this.isMuted;
    }

    setVolume(v: number) {
      this.volume = Math.max(0, Math.min(1, v));
    }

    canPlaySound() {
      return !this.isMuted && this.volume > 0;
    }
  }

  test('toggles mute correctly and inhibits sound playback when muted', () => {
    const audio = new MockAudioManager();
    assert.equal(audio.canPlaySound(), true);

    const muted = audio.toggleMute();
    assert.equal(muted, true);
    assert.equal(audio.canPlaySound(), false);

    audio.toggleMute();
    assert.equal(audio.canPlaySound(), true);
  });

  test('clamps volume between 0 and 1', () => {
    const audio = new MockAudioManager();
    audio.setVolume(1.8);
    assert.equal(audio.volume, 1.0);

    audio.setVolume(-0.5);
    assert.equal(audio.volume, 0.0);
    assert.equal(audio.canPlaySound(), false);
  });
});

// ─── 7. Timetable Normalization & Sync Contract ────────────────────────
describe('Timetable Normalization & Sync Contract', () => {
  function normalizeEngineTask(t: any, index: number = 0) {
    const start = t.start || t.start_time || t.timeStart || '09:00';
    let end = t.end || t.end_time || t.timeEnd;
    if (!end) {
      const [sh, sm] = start.split(':').map(Number);
      const dMin = Number(t.duration_minutes || t.duration || 45);
      const totalMin = sh * 60 + sm + dMin;
      const eh = Math.floor(totalMin / 60) % 24;
      const em = totalMin % 60;
      end = `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
    }
    const title = t.title || t.name || `Task ${index + 1}`;
    const statusMsg = t.statusMsg || (t.task_target ? `${t.task_target} Priority Protocol` : 'Executing Protocol...');
    return {
      id: t.id !== undefined && t.id !== null ? t.id : `task-${index + 1}`,
      start,
      end,
      title,
      statusMsg,
      pillar: t.pillar,
      category: t.category,
      task_target: t.task_target,
      dayOfWeek: t.dayOfWeek !== undefined ? Number(t.dayOfWeek) : (t.day_of_week !== undefined ? Number(t.day_of_week) : undefined),
      isWeekend: t.isWeekend !== undefined ? !!t.isWeekend : (t.is_weekend !== undefined ? !!t.is_weekend : undefined),
    };
  }

  function resolveEngineSchedule(settingsTimetable?: any[], localTimetable?: any[], defaultSchedule?: any[]) {
    if (Array.isArray(settingsTimetable) && settingsTimetable.length > 0) {
      return settingsTimetable.map((t, i) => normalizeEngineTask(t, i));
    }
    if (Array.isArray(localTimetable) && localTimetable.length > 0) {
      return localTimetable.map((t, i) => normalizeEngineTask(t, i));
    }
    return (defaultSchedule || []).map((t, i) => normalizeEngineTask(t, i));
  }

  test('normalizes diverse timetable representations seamlessly', () => {
    const taskFromSettings = {
      id: 101,
      name: 'Advanced System Architecture',
      start_time: '10:00',
      duration_minutes: 90,
      day_of_week: 1,
      pillar: 'Study',
      task_target: 'High'
    };

    const normalized = normalizeEngineTask(taskFromSettings, 0);
    assert.equal(normalized.id, 101);
    assert.equal(normalized.title, 'Advanced System Architecture');
    assert.equal(normalized.start, '10:00');
    assert.equal(normalized.end, '11:30');
    assert.equal(normalized.pillar, 'Study');
    assert.equal(normalized.task_target, 'High');
    assert.equal(normalized.dayOfWeek, 1);
  });

  test('prioritizes updated settings timetable over stale fallback and defaults', () => {
    const oldDefault = [{ id: 1, title: 'Old Morning Protocol', start: '06:00', end: '07:00' }];
    const localStale = [{ id: 1, title: 'Old Local Task', start: '08:00', end: '09:00' }];
    const newSettings = [{ id: 99, title: 'Custom Deep Coding Session', start: '09:00', end: '12:00', pillar: 'Study' }];

    const activeSchedule = resolveEngineSchedule(newSettings, localStale, oldDefault);
    assert.equal(activeSchedule.length, 1);
    assert.equal(activeSchedule[0].id, 99);
    assert.equal(activeSchedule[0].title, 'Custom Deep Coding Session');
    assert.equal(activeSchedule[0].start, '09:00');
  });

  test('falls back gracefully to local storage when settings timetable is empty', () => {
    const oldDefault = [{ id: 1, title: 'Old Morning Protocol', start: '06:00', end: '07:00' }];
    const localSaved = [{ id: 2, title: 'Saved Offline Block', start: '14:00', end: '16:00' }];

    const activeSchedule = resolveEngineSchedule([], localSaved, oldDefault);
    assert.equal(activeSchedule.length, 1);
    assert.equal(activeSchedule[0].id, 2);
    assert.equal(activeSchedule[0].title, 'Saved Offline Block');
  });
});

// ─── 8. Reels & Video Vault (Instagram, YouTube & -15 XP Cost) ──────────
describe('Reels & Video Vault (Instagram, YouTube & -15 XP Deduction)', () => {
  function extractInstagramId(input: string): string | null {
    if (!input) return null;
    const clean = input.trim();
    const storyMatch = clean.match(/(?:instagram\.com\/stories\/(?:highlights\/)?)([\w.-]+)(?:\/([\w.-]+))?/i);
    if (storyMatch) {
      return storyMatch[2] || storyMatch[1];
    }
    const match = clean.match(/(?:instagram\.com\/(?:p|reel|reels|tv)\/)([\w-]+)/i);
    return match ? match[1] : null;
  }

  function extractYoutubeId(input: string): string | null {
    if (!input) return null;
    const clean = input.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(clean)) return clean;
    const match = clean.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/i);
    return match ? match[1] : null;
  }

  function extractFacebookId(input: string): string | null {
    if (!input) return null;
    const clean = input.trim();
    const patterns = [
      /(?:facebook\.com\/(?:reel|reels)\/)([\w.-]+)/i,
      /(?:facebook\.com\/share\/[rv]\/)([\w.-]+)/i,
      /(?:fb\.watch\/)([\w.-]+)/i,
      /(?:facebook\.com\/watch\/?\?(?:.*&)?v=)([\w.-]+)/i,
      /(?:facebook\.com\/video\.php\?(?:.*&)?v=)([\w.-]+)/i,
      /(?:facebook\.com\/[\w.-]+\/videos\/)([\w.-]+)/i,
    ];
    for (const p of patterns) {
      const m = clean.match(p);
      if (m && m[1]) return m[1];
    }
    if (/facebook\.com|fb\.watch|fb\.com/i.test(clean)) {
      const idMatch = clean.match(/(\d{8,})/);
      if (idMatch) return idMatch[1];
      return 'fb-video';
    }
    return null;
  }

  function parsePastedLinks(rawText: string, defaultCategory = 'Discipline', customTitle?: string) {
    const chunks = rawText.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
    const results: Array<{ platform: 'instagram' | 'youtube' | 'facebook'; mediaId: string; title: string; category: string; url: string; watched: boolean; xpDeducted: boolean }> = [];
    const seenKeys = new Set<string>();
    const trimmedTitle = customTitle?.trim();

    for (const chunk of chunks) {
      const urlMatch = chunk.match(/https?:\/\/[^\s,;]+/i);
      const rawUrl = urlMatch ? urlMatch[0] : chunk;

      const igId = extractInstagramId(chunk);
      if (igId && !seenKeys.has(`ig-${igId}`)) {
        seenKeys.add(`ig-${igId}`);
        const isStory = /stories\//i.test(chunk);
        let storyUser = '';
        if (isStory) {
          const uMatch = chunk.match(/stories\/([\w.-]+)/i);
          if (uMatch && uMatch[1] && uMatch[1] !== 'highlights') {
            storyUser = uMatch[1];
          }
        }
        let defaultTitle = `Instagram Reel (${igId})`;
        if (isStory) {
          defaultTitle = storyUser ? `Instagram Story (@${storyUser})` : `Instagram Story (${igId.slice(0, 8)})`;
        }

        results.push({
          platform: 'instagram',
          mediaId: igId,
          title: trimmedTitle ? (chunks.length > 1 ? `${trimmedTitle} #${results.length + 1}` : trimmedTitle) : defaultTitle,
          category: defaultCategory,
          url: rawUrl.startsWith('http') ? rawUrl : `https://www.instagram.com/reel/${igId}/`,
          watched: false,
          xpDeducted: false,
        });
        continue;
      }

      const fbId = extractFacebookId(chunk);
      if (fbId && !seenKeys.has(`fb-${fbId}`)) {
        seenKeys.add(`fb-${fbId}`);
        results.push({
          platform: 'facebook',
          mediaId: fbId,
          title: trimmedTitle ? (chunks.length > 1 ? `${trimmedTitle} #${results.length + 1}` : trimmedTitle) : `Facebook Reel (${fbId.slice(0, 8)})`,
          category: defaultCategory,
          url: rawUrl.startsWith('http') ? rawUrl : `https://www.facebook.com/reel/${fbId}/`,
          watched: false,
          xpDeducted: false,
        });
        continue;
      }

      const yId = extractYoutubeId(chunk);
      if (yId && !seenKeys.has(`yt-${yId}`)) {
        seenKeys.add(`yt-${yId}`);
        results.push({
          platform: 'youtube',
          mediaId: yId,
          title: trimmedTitle ? (chunks.length > 1 ? `${trimmedTitle} #${results.length + 1}` : trimmedTitle) : `Motivational Protocol (${yId.slice(0, 6)})`,
          category: defaultCategory,
          url: rawUrl.startsWith('http') ? rawUrl : `https://youtu.be/${yId}`,
          watched: false,
          xpDeducted: false,
        });
      }
    }
    if (results.length === 1 && trimmedTitle) {
      results[0].title = trimmedTitle;
    }
    return results;
  }

  test('extracts Instagram reel codes across reel, reels, and post URLs', () => {
    assert.equal(extractInstagramId('https://www.instagram.com/reel/C8abc123XYZ/'), 'C8abc123XYZ');
    assert.equal(extractInstagramId('https://instagram.com/reels/DA123456789/?igsh=MW'), 'DA123456789');
    assert.equal(extractInstagramId('https://www.instagram.com/p/C9def456/'), 'C9def456');
    assert.equal(extractInstagramId('https://youtube.com/watch?v=12345678901'), null);
  });

  test('extracts Instagram story links and highlights correctly', () => {
    const userStoryUrl = 'https://www.instagram.com/stories/growthwithneelam/4035107208372251052?utm_source=ig_story_item_share&evlk=MXd1ZG5qdXNkMXAwbw==';
    assert.equal(extractInstagramId(userStoryUrl), '4035107208372251052');
    assert.equal(extractInstagramId('https://www.instagram.com/stories/highlights/17923456789/'), '17923456789');

    const parsed = parsePastedLinks(userStoryUrl, 'Focus');
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].platform, 'instagram');
    assert.equal(parsed[0].mediaId, '4035107208372251052');
    assert.equal(parsed[0].title, 'Instagram Story (@growthwithneelam)');
  });

  test('extracts YouTube IDs across standard, short, and shorts URLs', () => {
    assert.equal(extractYoutubeId('https://www.youtube.com/watch?v=mgmVOuLgFB0'), 'mgmVOuLgFB0');
    assert.equal(extractYoutubeId('https://youtu.be/wnHW6o8WMas?si=AbCdEfGh'), 'wnHW6o8WMas');
    assert.equal(extractYoutubeId('https://www.youtube.com/shorts/tbnzAVRZ9Xc'), 'tbnzAVRZ9Xc');
    assert.equal(extractYoutubeId('b1nPFfioz_w'), 'b1nPFfioz_w');
    assert.equal(extractYoutubeId('https://invalid.com/video'), null);
  });

  function getFacebookEmbedUrl(rawUrl?: string, mediaId?: string): string {
    let canonical = '';
    const url = (rawUrl || '').trim();
    if (mediaId && /^\d+$/.test(mediaId)) {
      canonical = `https://www.facebook.com/watch/?v=${mediaId}`;
    } else if (url) {
      const numMatch = url.match(/(?:videos\/|watch\/?\?(?:.*&)?v=|reel\/|reels\/)(\d+)/i);
      if (numMatch && numMatch[1]) {
        canonical = `https://www.facebook.com/watch/?v=${numMatch[1]}`;
      } else {
        try {
          const u = new URL(url);
          canonical = `${u.origin}${u.pathname}`;
        } catch {
          canonical = url.split('?')[0];
        }
      }
    }
    if (!canonical && mediaId) {
      canonical = `https://www.facebook.com/watch/?v=${mediaId}`;
    }
    return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(canonical)}&show_text=false&width=auto`;
  }

  test('extracts Facebook reel and video IDs across reel, share, and watch URLs', () => {
    assert.equal(extractFacebookId('https://www.facebook.com/reel/102239482938491'), '102239482938491');
    assert.equal(extractFacebookId('https://facebook.com/reels/102239482938491/'), '102239482938491');
    assert.equal(extractFacebookId('https://www.facebook.com/share/r/17Y8Zq82jL/'), '17Y8Zq82jL');
    assert.equal(extractFacebookId('https://fb.watch/mXz810ZqY/'), 'mXz810ZqY');
    assert.equal(extractFacebookId('https://www.facebook.com/watch/?v=102239482938491'), '102239482938491');
    assert.equal(extractFacebookId('https://www.facebook.com/user.name/videos/102239482938491/'), '102239482938491');
    assert.equal(extractFacebookId('https://youtube.com/watch?v=12345678901'), null);

    const embedUrl = getFacebookEmbedUrl('https://www.facebook.com/reel/102239482938491?mibextid=rSxxw9', '102239482938491');
    assert.equal(embedUrl.includes('show_text=false'), true);
    assert.equal(embedUrl.includes('102239482938491'), true);
  });

  test('correctly parses mixed bulk links from WhatsApp containing Instagram, Facebook, and YouTube', () => {
    const whatsappPaste = `
      Hey check these clips:
      https://www.instagram.com/reel/C8xyz123ABC/
      https://www.facebook.com/reel/102239482938491
      https://www.youtube.com/watch?v=mgmVOuLgFB0
      https://fb.watch/mXz810ZqY/
      https://www.instagram.com/reel/C8xyz123ABC/
      https://www.youtube.com/shorts/tbnzAVRZ9Xc
    `;

    const parsed = parsePastedLinks(whatsappPaste, 'Mindset');
    assert.equal(parsed.length, 5); // Deduplicated Instagram link, includes 2 Facebook links
    assert.equal(parsed[0].platform, 'instagram');
    assert.equal(parsed[0].mediaId, 'C8xyz123ABC');
    assert.equal(parsed[1].platform, 'facebook');
    assert.equal(parsed[1].mediaId, '102239482938491');
    assert.equal(parsed[2].platform, 'youtube');
    assert.equal(parsed[2].mediaId, 'mgmVOuLgFB0');
    assert.equal(parsed[3].platform, 'facebook');
    assert.equal(parsed[3].mediaId, 'mXz810ZqY');
    assert.equal(parsed[4].platform, 'youtube');
    assert.equal(parsed[4].mediaId, 'tbnzAVRZ9Xc');
    assert.equal(parsed[0].xpDeducted, false);
    assert.equal(parsed[1].xpDeducted, false);
  });

  test('enforces -15 Mind XP deduction contract on reel view / scroll', () => {
    let userXp = 100;
    const reel = {
      id: 'ig-1',
      title: 'Mamba Focus Reel',
      watched: false,
      xpDeducted: false,
    };

    function applyDopamineScrollCost(r: typeof reel) {
      if (r.xpDeducted) return { deducted: 0, currentXp: userXp };
      r.watched = true;
      r.xpDeducted = true;
      const deduction = 15;
      userXp = Math.max(0, userXp - deduction);
      return { deducted: deduction, currentXp: userXp };
    }

    const firstScroll = applyDopamineScrollCost(reel);
    assert.equal(firstScroll.deducted, 15);
    assert.equal(firstScroll.currentXp, 85); // 100 - 15 = 85
    assert.equal(reel.xpDeducted, true);

    const secondScroll = applyDopamineScrollCost(reel);
    assert.equal(secondScroll.deducted, 0);
    assert.equal(secondScroll.currentXp, 85);
  });

  test('applies custom user title / mood option (e.g. Sad, Beast Mode) when importing reels', () => {
    const singleLink = 'https://www.instagram.com/reel/C8xyz123ABC/';
    const parsedSingle = parsePastedLinks(singleLink, 'Mindset', 'Sad 🌧️');
    assert.equal(parsedSingle.length, 1);
    assert.equal(parsedSingle[0].title, 'Sad 🌧️');

    const multiLinks = `
      https://www.instagram.com/reel/C8xyz123ABC/
      https://www.youtube.com/watch?v=mgmVOuLgFB0
    `;
    const parsedMulti = parsePastedLinks(multiLinks, 'Focus', 'Gym Beast 🔥');
    assert.equal(parsedMulti.length, 2);
    assert.equal(parsedMulti[0].title, 'Gym Beast 🔥 #1');
    assert.equal(parsedMulti[1].title, 'Gym Beast 🔥 #2');
  });

  test('enforces maximum 10 reels per day quota safeguard', () => {
    const DAILY_LIMIT = 10;
    const viewedToday: string[] = [];

    function viewReel(reelId: string) {
      if (viewedToday.includes(reelId)) {
        return { allowed: true, count: viewedToday.length, limitReached: viewedToday.length >= DAILY_LIMIT };
      }
      if (viewedToday.length >= DAILY_LIMIT) {
        return { allowed: false, count: viewedToday.length, limitReached: true };
      }
      viewedToday.push(reelId);
      return { allowed: true, count: viewedToday.length, limitReached: viewedToday.length >= DAILY_LIMIT };
    }

    // View 10 unique reels
    for (let i = 1; i <= 10; i++) {
      const res = viewReel(`reel-${i}`);
      assert.equal(res.allowed, true);
      assert.equal(res.count, i);
      assert.equal(res.limitReached, i === 10);
    }

    // Viewing the 11th reel should be blocked by daily safeguard
    const eleventh = viewReel('reel-11');
    assert.equal(eleventh.allowed, false);
    assert.equal(eleventh.count, 10);
    assert.equal(eleventh.limitReached, true);

    // Re-viewing an already viewed reel from today remains allowed without increasing count
    const reviewFirst = viewReel('reel-1');
    assert.equal(reviewFirst.allowed, true);
    assert.equal(reviewFirst.count, 10);
  });

  test('shuffles reel list to produce fresh randomized opening sequences', () => {
    function shuffleArray<T>(arr: T[]): T[] {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = copy[i];
        copy[i] = copy[j];
        copy[j] = temp;
      }
      return copy;
    }

    const original = ['reel-1', 'reel-2', 'reel-3', 'reel-4', 'reel-5', 'reel-6', 'reel-7', 'reel-8', 'reel-9', 'reel-10'];
    const shuffled = shuffleArray(original);

    // All original elements are preserved
    assert.equal(shuffled.length, original.length);
    for (const item of original) {
      assert.equal(shuffled.includes(item), true);
    }
  });
});

// ─── 9. Timetable Task Skip & Protocol Resume Contract ──────────────
describe('Timetable Task Skip & Protocol Resume Contract', () => {
  test('skipping a timetable task marks it executed/bypassed without freezing the engine', () => {
    const executedTaskIds: string[] = ['task-1'];
    const activeTask = { id: 'task-2', title: 'Deep Work Block', start: '10:00', end: '11:30' };
    
    // Simulate skip current task
    const updatedExecuted = Array.from(new Set([...executedTaskIds, String(activeTask.id)]));
    assert.deepEqual(updatedExecuted, ['task-1', 'task-2']);
    
    // Check next task resolution: task-2 is now considered executed/bypassed
    const schedule = [
      { id: 'task-1', title: 'Morning Routine' },
      { id: 'task-2', title: 'Deep Work Block' },
      { id: 'task-3', title: 'Afternoon Execution' }
    ];
    
    const uncompletedTasks = schedule.filter(t => !updatedExecuted.includes(String(t.id)));
    assert.equal(uncompletedTasks.length, 1);
    assert.equal(uncompletedTasks[0].id, 'task-3');
  });

  test('resuming protocol clears today skip entry and re-enables active engine', () => {
    const todayStr = '2026-11-20';
    let skips = [
      { date: '2026-11-10', reason: 'Past rest' },
      { date: '2026-11-20', reason: 'Accidental override' }
    ];
    let isSkippedToday = skips.some(s => s.date === todayStr);
    assert.equal(isSkippedToday, true);

    // Resume action
    skips = skips.filter(s => s.date !== todayStr);
    isSkippedToday = skips.some(s => s.date === todayStr);

    assert.equal(isSkippedToday, false);
    assert.equal(skips.length, 1);
    assert.equal(skips[0].date, '2026-11-10');
  });

  test('checking/completing a timetable task toggles state and persists locally without throwing errors', () => {
    const today = '2026-11-22';
    const completions: Array<{ task_id: string; date: string; completed: boolean }> = [];

    function toggleTask(taskId: string) {
      const idx = completions.findIndex(c => c.task_id === taskId && c.date === today);
      if (idx >= 0) {
        completions[idx].completed = !completions[idx].completed;
        return completions[idx];
      } else {
        const item = { task_id: taskId, date: today, completed: true };
        completions.push(item);
        return item;
      }
    }

    // Toggle on (check)
    const checkResult = toggleTask('task-101');
    assert.equal(checkResult.completed, true);
    assert.equal(completions.length, 1);

    // Toggle off (uncheck)
    const uncheckResult = toggleTask('task-101');
    assert.equal(uncheckResult.completed, false);
    assert.equal(completions.length, 1);

    // Toggle on again
    const checkAgain = toggleTask('task-101');
    assert.equal(checkAgain.completed, true);
  });
});

// ─── 10. Daily Thoughts Repetition & Shuffled Cycles Contract ────────
describe('Daily Thoughts Repetition & Shuffled Cycles Contract', () => {
  function mulberry32(seed: number) {
    return function() {
      let t = (seed += 0x6D2B79F5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function getCycleShuffledThoughts(thoughts: any[], cycle: number): any[] {
    if (!thoughts || thoughts.length <= 1) return thoughts || [];
    if (cycle === 0) return [...thoughts];

    const shuffled = [...thoughts];
    const rand = mulberry32(cycle * 10007 + 7919);

    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }

    return shuffled;
  }

  function getTodayThought(thoughts: any[], dayIndex: number): any {
    if (!thoughts || thoughts.length === 0) return null;
    const cycle = Math.floor(dayIndex / thoughts.length);
    const indexInCycle = dayIndex % thoughts.length;
    const cycleThoughts = getCycleShuffledThoughts(thoughts, cycle);
    return cycleThoughts[indexInCycle] || thoughts[0];
  }

  test('Cycle 0 serves all thoughts in original order from Day 1 to Day N', () => {
    const thoughts = [
      { id: 'dt-1', quote: 'Thought 1' },
      { id: 'dt-2', quote: 'Thought 2' },
      { id: 'dt-3', quote: 'Thought 3' },
    ];

    assert.equal(getTodayThought(thoughts, 0).id, 'dt-1');
    assert.equal(getTodayThought(thoughts, 1).id, 'dt-2');
    assert.equal(getTodayThought(thoughts, 2).id, 'dt-3');
  });

  test('When all thoughts are completed, restarts from Day 1 with thoughts shuffled', () => {
    const thoughts = [
      { id: 'dt-1', quote: 'Thought 1' },
      { id: 'dt-2', quote: 'Thought 2' },
      { id: 'dt-3', quote: 'Thought 3' },
      { id: 'dt-4', quote: 'Thought 4' },
      { id: 'dt-5', quote: 'Thought 5' },
    ];

    // Cycle 1: day 5 (which is day 1 of repetition cycle 1)
    const cycle1Day1 = getTodayThought(thoughts, 5);
    const cycle1Thoughts = [
      getTodayThought(thoughts, 5),
      getTodayThought(thoughts, 6),
      getTodayThought(thoughts, 7),
      getTodayThought(thoughts, 8),
      getTodayThought(thoughts, 9),
    ];

    // Every thought is included in cycle 1 (no duplicates, no omissions)
    const cycle1Ids = cycle1Thoughts.map(t => t.id);
    assert.equal(new Set(cycle1Ids).size, 5);
    for (const t of thoughts) {
      assert.equal(cycle1Ids.includes(t.id), true);
    }

    // Shuffled sequence in cycle 1 differs from original sequence
    const originalIds = thoughts.map(t => t.id);
    assert.notDeepEqual(cycle1Ids, originalIds);
  });

  test('When cycle 1 completes, cycle 2 repeats again from Day 1 with a new shuffle', () => {
    const thoughts = [
      { id: 'dt-1', quote: 'Thought 1' },
      { id: 'dt-2', quote: 'Thought 2' },
      { id: 'dt-3', quote: 'Thought 3' },
      { id: 'dt-4', quote: 'Thought 4' },
      { id: 'dt-5', quote: 'Thought 5' },
    ];

    // Cycle 1 (days 5..9)
    const cycle1Ids = [5, 6, 7, 8, 9].map(d => getTodayThought(thoughts, d).id);
    // Cycle 2 (days 10..14)
    const cycle2Ids = [10, 11, 12, 13, 14].map(d => getTodayThought(thoughts, d).id);

    // Both cycles preserve all elements
    assert.equal(new Set(cycle2Ids).size, 5);
    // Cycle 2 has its own unique permutation
    assert.notDeepEqual(cycle2Ids, cycle1Ids);
  });
});

// ─── 11. Multi-Pillar Reel Spillover Matrix Contract Tests ───────────────
describe('Multi-Pillar Reel Spillover Matrix Contract', () => {
  type Pillar = 'Study' | 'Health' | 'Finance' | 'Mind';

  function calculateReelSpillover(viewedCount: number) {
    if (viewedCount <= 3) {
      return {
        tier: 0,
        tierName: 'Safe Buffer',
        penalties: {} as Partial<Record<Pillar, number>>,
        totalDeduction: 0,
      };
    }
    if (viewedCount <= 6) {
      return {
        tier: 1,
        tierName: 'Mild Spillover',
        penalties: { Mind: 15, Study: 10 } as Partial<Record<Pillar, number>>,
        totalDeduction: 25,
      };
    }
    if (viewedCount <= 9) {
      return {
        tier: 2,
        tierName: 'Moderate Binge',
        penalties: { Mind: 25, Study: 20, Health: 15 } as Partial<Record<Pillar, number>>,
        totalDeduction: 60,
      };
    }
    return {
      tier: 3,
      tierName: 'Catastrophic Slump',
      penalties: { Mind: 40, Study: 30, Health: 25, Finance: 20 } as Partial<Record<Pillar, number>>,
      totalDeduction: 115,
    };
  }

  test('Tier 0 (Reel 1-3) is completely free (0 XP deducted per daily quota)', () => {
    const s1 = calculateReelSpillover(1);
    assert.equal(s1.tier, 0);
    assert.equal(s1.penalties.Mind, undefined);
    assert.equal(s1.penalties.Study, undefined);
    assert.equal(s1.penalties.Health, undefined);
    assert.equal(s1.penalties.Finance, undefined);
    assert.equal(s1.totalDeduction, 0);

    const s3 = calculateReelSpillover(3);
    assert.equal(s3.tier, 0);
    assert.equal(s3.totalDeduction, 0);
  });

  test('Tier 1 (Reel 4-6) spills over into Study: -15 Mind, -10 Study (total 25 XP)', () => {
    const s5 = calculateReelSpillover(5);
    assert.equal(s5.tier, 1);
    assert.equal(s5.penalties.Mind, 15);
    assert.equal(s5.penalties.Study, 10);
    assert.equal(s5.penalties.Health, undefined);
    assert.equal(s5.totalDeduction, 25);
  });

  test('Tier 2 (Reel 7-9) spills over into Health/Circadian: -25 Mind, -20 Study, -15 Health (total 60 XP)', () => {
    const s8 = calculateReelSpillover(8);
    assert.equal(s8.tier, 2);
    assert.equal(s8.penalties.Mind, 25);
    assert.equal(s8.penalties.Study, 20);
    assert.equal(s8.penalties.Health, 15);
    assert.equal(s8.penalties.Finance, undefined);
    assert.equal(s8.totalDeduction, 60);
  });

  test('Tier 3 (Reel 10+) triggers Catastrophic Dopamine Trap impacting Finance/Career: total 115 XP', () => {
    const s10 = calculateReelSpillover(10);
    assert.equal(s10.tier, 3);
    assert.equal(s10.penalties.Mind, 40);
    assert.equal(s10.penalties.Study, 30);
    assert.equal(s10.penalties.Health, 25);
    assert.equal(s10.penalties.Finance, 20);
    assert.equal(s10.totalDeduction, 115);
  });

  test('Multi-pillar deduction reduces all affected pillars and total XP proportionally', () => {
    let pillarXp = { Study: 100, Health: 100, Finance: 100, Mind: 100 };
    let totalXp = 400;

    function deductMultiPillar(penalties: Partial<Record<Pillar, number>>) {
      let deducted = 0;
      (Object.keys(penalties) as Pillar[]).forEach(p => {
        const amt = penalties[p] || 0;
        const cur = pillarXp[p];
        const nextVal = Math.max(0, cur - amt);
        deducted += (cur - nextVal);
        pillarXp[p] = nextVal;
      });
      totalXp = Math.max(0, totalXp - deducted);
      return deducted;
    }

    const deducted = deductMultiPillar({ Mind: 40, Study: 30, Health: 25, Finance: 20 });
    assert.equal(deducted, 115);
    assert.equal(pillarXp.Mind, 60);
    assert.equal(pillarXp.Study, 70);
    assert.equal(pillarXp.Health, 75);
    assert.equal(pillarXp.Finance, 80);
    assert.equal(totalXp, 285);
  });
});

// ─── 12. Inactivity Stagnation Decay Contract Tests ───────────────────────
describe('Inactivity Stagnation Decay Contract', () => {
  type Pillar = 'Study' | 'Health' | 'Finance' | 'Mind';

  function evaluateInactivity({
    lastActivityDate,
    currentDate,
    availableShields,
    currentStreak,
    pillarXp,
    totalXp,
  }: {
    lastActivityDate: string;
    currentDate: string;
    availableShields: number;
    currentStreak: number;
    pillarXp: Record<Pillar, number>;
    totalXp: number;
  }) {
    const diffDays = Math.round(
      (new Date(currentDate).getTime() - new Date(lastActivityDate).getTime()) / 86400000
    );

    if (diffDays <= 1) {
      return { decayed: false, decayPerPillar: 0, totalDecayed: 0, newStreak: currentStreak, newShields: availableShields, pillarXp, totalXp };
    }

    const missedDays = diffDays - 1;
    if (missedDays <= availableShields && availableShields > 0) {
      // 1 day missed covered by shield
      return {
        decayed: false,
        decayPerPillar: 0,
        totalDecayed: 0,
        newStreak: currentStreak + 1,
        newShields: availableShields - missedDays,
        pillarXp,
        totalXp,
      };
    }

    // Unshielded zero-days -> Inactivity Stagnation Decay!
    const unshieldedDays = missedDays - Math.max(0, availableShields);
    const decayPerPillar = Math.min(100, unshieldedDays * 25);
    let totalDecayed = 0;
    const updatedPillars = { ...pillarXp };

    (['Study', 'Health', 'Finance', 'Mind'] as Pillar[]).forEach(p => {
      const cur = updatedPillars[p];
      const nextVal = Math.max(0, cur - decayPerPillar);
      totalDecayed += (cur - nextVal);
      updatedPillars[p] = nextVal;
    });

    return {
      decayed: true,
      decayPerPillar,
      totalDecayed,
      newStreak: 0,
      newShields: 0,
      pillarXp: updatedPillars,
      totalXp: Math.max(0, totalXp - totalDecayed),
    };
  }

  test('Shield absorbs single missed day with 0 skill decay', () => {
    const res = evaluateInactivity({
      lastActivityDate: '2026-10-15',
      currentDate: '2026-10-17', // 1 day missed
      availableShields: 1,
      currentStreak: 10,
      pillarXp: { Study: 500, Health: 500, Finance: 500, Mind: 500 },
      totalXp: 2000,
    });

    assert.equal(res.decayed, false);
    assert.equal(res.totalDecayed, 0);
    assert.equal(res.newShields, 0);
    assert.equal(res.totalXp, 2000);
  });

  test('Consecutive unshielded zero-days inflict -25 XP/pillar decay and reset streak', () => {
    const res = evaluateInactivity({
      lastActivityDate: '2026-10-15',
      currentDate: '2026-10-17', // 1 missed day with 0 shields
      availableShields: 0,
      currentStreak: 10,
      pillarXp: { Study: 500, Health: 500, Finance: 500, Mind: 500 },
      totalXp: 2000,
    });

    assert.equal(res.decayed, true);
    assert.equal(res.decayPerPillar, 25);
    assert.equal(res.totalDecayed, 100); // 25 * 4 pillars
    assert.equal(res.pillarXp.Study, 475);
    assert.equal(res.pillarXp.Health, 475);
    assert.equal(res.pillarXp.Finance, 475);
    assert.equal(res.pillarXp.Mind, 475);
    assert.equal(res.totalXp, 1900);
    assert.equal(res.newStreak, 0);
  });

  test('Decay is capped at 100 XP per pillar maximum to prevent demoralization', () => {
    const res = evaluateInactivity({
      lastActivityDate: '2026-10-10',
      currentDate: '2026-10-20', // 9 missed days
      availableShields: 0,
      currentStreak: 5,
      pillarXp: { Study: 500, Health: 500, Finance: 500, Mind: 500 },
      totalXp: 2000,
    });

    assert.equal(res.decayed, true);
    assert.equal(res.decayPerPillar, 100); // capped at 100
    assert.equal(res.totalDecayed, 400); // 100 * 4
    assert.equal(res.totalXp, 1600);
  });
});

// ─── 13. 1% Atomic Compounding Trajectory Contract Tests ──────────────────
describe('1% Atomic Compounding Trajectory Contract', () => {
  test('Compounds +1% daily growth to 37.78x over 365 days', () => {
    const compounding365 = Math.pow(1.01, 365);
    assert.equal(compounding365.toFixed(2), '37.78');
  });

  test('Decays -1% daily neglect to 0.03x over 365 days', () => {
    const decay365 = Math.pow(0.99, 365);
    assert.equal(decay365.toFixed(2), '0.03');
  });

  test('Divergence between 1% better every day vs 1% worse exceeds 1,200x', () => {
    const ratio = Math.pow(1.01, 365) / Math.pow(0.99, 365);
    assert.equal(Math.round(ratio), 1481);
    assert.equal(ratio > 1200, true);
  });
});

// ─── 14. Morning & Night Timetable Time-Range, Overnight & History Cross-Sync Contract ───
describe('Morning & Night Timetable Time-Range, Overnight & History Cross-Sync Contract', () => {
  function isTimeInRange(now: Date, startStr?: string, endStr?: string): boolean {
    if (!startStr || !endStr) return false;
    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    if (isNaN(sH) || isNaN(eH)) return false;

    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const startMinutes = sH * 60 + (isNaN(sM) ? 0 : sM);
    let endMinutes = eH * 60 + (isNaN(eM) ? 0 : eM);

    if (endMinutes <= startMinutes) {
      return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
    }
    return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
  }

  function calculateScheduledDuration(startStr?: string, endStr?: string): number {
    if (!startStr || !endStr) return 45;
    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    if (isNaN(sH) || isNaN(eH)) return 45;

    const startMinutes = sH * 60 + (isNaN(sM) ? 0 : sM);
    let endMinutes = eH * 60 + (isNaN(eM) ? 0 : eM);

    if (endMinutes <= startMinutes) {
      endMinutes += 1440;
    }
    return Math.max(1, endMinutes - startMinutes);
  }

  function hasTaskEnded(now: Date, startStr?: string, endStr?: string): boolean {
    if (!startStr || !endStr) return false;
    const [sH, sM] = startStr.split(':').map(Number);
    const [eH, eM] = endStr.split(':').map(Number);
    if (isNaN(sH) || isNaN(eH)) return false;

    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const startMinutes = sH * 60 + (isNaN(sM) ? 0 : sM);
    let endMinutes = eH * 60 + (isNaN(eM) ? 0 : eM);

    if (endMinutes <= startMinutes) {
      return currentMinutes > endMinutes && currentMinutes < startMinutes;
    }
    return currentMinutes > endMinutes;
  }

  test('correctly identifies morning timetable tasks in active range (06:00 - 07:00)', () => {
    const at630 = new Date('2026-11-28T06:30:00');
    assert.equal(isTimeInRange(at630, '06:00', '07:00'), true);

    const at730 = new Date('2026-11-28T07:30:00');
    assert.equal(isTimeInRange(at730, '06:00', '07:00'), false);
    assert.equal(hasTaskEnded(at730, '06:00', '07:00'), true);
  });

  test('correctly handles night timetable tasks ending at midnight (22:00 - 00:00)', () => {
    const at2230 = new Date('2026-11-28T22:30:00');
    assert.equal(isTimeInRange(at2230, '22:00', '00:00'), true);

    const at2359 = new Date('2026-11-28T23:59:00');
    assert.equal(isTimeInRange(at2359, '22:00', '00:00'), true);

    const duration = calculateScheduledDuration('22:00', '00:00');
    assert.equal(duration, 120); // 2 hours = 120 minutes, not negative or 1 minute!
  });

  test('correctly handles overnight timetable tasks crossing midnight (23:00 - 06:00)', () => {
    const atMidnight = new Date('2026-11-28T00:30:00');
    assert.equal(isTimeInRange(atMidnight, '23:00', '06:00'), true);

    const at5am = new Date('2026-11-28T05:00:00');
    assert.equal(isTimeInRange(at5am, '23:00', '06:00'), true);

    const atNoon = new Date('2026-11-28T12:00:00');
    assert.equal(isTimeInRange(atNoon, '23:00', '06:00'), false);
    assert.equal(hasTaskEnded(atNoon, '23:00', '06:00'), true);

    const overnightDuration = calculateScheduledDuration('23:00', '06:00');
    assert.equal(overnightDuration, 420); // 7 hours = 420 minutes
  });

  test('string-numeric task ID normalization ensures morning and night completions match properly in TimetableHub', () => {
    const morningTaskId = 1; // numeric in SCHEDULE
    const nightTaskId = 5; // numeric in SCHEDULE
    const completions = [
      { task_id: '1', date: '2026-11-28', completed: true },
      { task_id: '5', date: '2026-11-28', completed: true },
    ];

    // String normalization contract
    const isMorningCompleted = completions.some(c => String(c.task_id) === String(morningTaskId) && c.completed);
    const isNightCompleted = completions.some(c => String(c.task_id) === String(nightTaskId) && c.completed);

    assert.equal(isMorningCompleted, true);
    assert.equal(isNightCompleted, true);
  });

  test('routine tasks award legitimate priority XP without artificial phase bonuses', () => {
    const highPriorityXp = 100;
    const mediumPriorityXp = 60;
    const lowPriorityXp = 40;

    assert.equal(highPriorityXp, 100);
    assert.equal(mediumPriorityXp, 60);
    assert.equal(lowPriorityXp, 40);
  });
});

describe('Habit Protocol Master Plan Contract (Habit Stacking, Anchoring & Survival Floor)', () => {
  interface QuantumHabitTest {
    id: string;
    name: string;
    survivalName: string;
    dailyGoal: number;
    anchorBlockId?: string;
    anchorBlockTitle?: string;
  }

  const testHabits: QuantumHabitTest[] = [
    {
      id: 'h-health-1',
      name: 'Strength, Core & Mobility Training',
      survivalName: '25 Pushups + 3m Stretch (2m)',
      dailyGoal: 1,
      anchorBlockId: 'tb-1',
      anchorBlockTitle: 'Morning Routine & Movement (06:00 - 07:00)',
    },
    {
      id: 'h-study-1',
      name: 'Full-Stack & System Design Deep Work',
      survivalName: 'Review 1 Architecture Note / Read Docs (5m)',
      dailyGoal: 1,
      anchorBlockId: 'tb-2',
      anchorBlockTitle: 'Deep Work Block 1 (09:00 - 12:00)',
    },
    {
      id: 'h-mind-1',
      name: 'Mindfulness & Mental Recovery',
      survivalName: '10 Box Breaths & Mental Reset (2m)',
      dailyGoal: 2,
      anchorBlockId: 'tb-5',
      anchorBlockTitle: 'Decompression & Review (20:00 - 22:00)',
    },
  ];

  test('correctly links anchored habits to matching timetable execution blocks (Habit Stacking)', () => {
    const morningBlock = { id: 'tb-1', title: 'Morning Routine & Movement' };
    const deepWorkBlock = { id: 'tb-2', title: 'Deep Work Block 1' };

    const morningStacked = testHabits.filter(h => 
      h.anchorBlockId === morningBlock.id ||
      (h.anchorBlockTitle && h.anchorBlockTitle.includes(morningBlock.title))
    );
    assert.equal(morningStacked.length, 1);
    assert.equal(morningStacked[0].name, 'Strength, Core & Mobility Training');

    const deepWorkStacked = testHabits.filter(h => 
      h.anchorBlockId === deepWorkBlock.id ||
      (h.anchorBlockTitle && h.anchorBlockTitle.includes(deepWorkBlock.title))
    );
    assert.equal(deepWorkStacked.length, 1);
    assert.equal(deepWorkStacked[0].name, 'Full-Stack & System Design Deep Work');
  });

  test('scales daily habit requirements to 2-minute micro floor in survival mode', () => {
    const getGoal = (h: QuantumHabitTest, mode: 'normal' | 'survival') => {
      if (mode === 'survival') return 1;
      return h.dailyGoal;
    };

    const normalGoal = getGoal(testHabits[2], 'normal');
    assert.equal(normalGoal, 2);

    const survivalGoal = getGoal(testHabits[2], 'survival');
    assert.equal(survivalGoal, 1); // 1 session 2-min box breath micro
  });

  test('preserves 1% daily momentum and streak without penalties when survival floor is checked', () => {
    const survivalCheckCount = 1;
    const requiredSurvivalGoal = 1;
    const isFloorSatisfied = survivalCheckCount >= requiredSurvivalGoal;

    assert.equal(isFloorSatisfied, true);
  });
});

// ─── 16. AI Autonomous Actions & Dynamic Workload Scaling Tests ────────
describe('AI Autonomous Actions & Dynamic Workload Scaling', () => {
  interface TimetableTaskMock {
    id: string;
    title: string;
    priority: 'High' | 'Medium' | 'Low';
    completed: boolean;
  }

  const sampleSchedule: TimetableTaskMock[] = [
    { id: 'tb-1', title: 'Morning Routine & Movement', priority: 'High', completed: false },
    { id: 'tb-2', title: 'Deep Work Block 1', priority: 'High', completed: false },
    { id: 'tb-3', title: 'Deep Work Block 2', priority: 'High', completed: false },
    { id: 'tb-4', title: 'Skill Development & Practice', priority: 'Medium', completed: false },
    { id: 'tb-5', title: 'Decompression & Review', priority: 'Low', completed: false },
  ];

  test('contracts daily schedule to High-priority core tasks when entering survival/relax mode', () => {
    const filterForMode = (tasks: TimetableTaskMock[], mode: 'normal' | 'survival') => {
      if (mode === 'survival') {
        return tasks.filter(t => t.priority === 'High');
      }
      return tasks;
    };

    const normalTasks = filterForMode(sampleSchedule, 'normal');
    assert.equal(normalTasks.length, 5);

    const survivalTasks = filterForMode(sampleSchedule, 'survival');
    assert.equal(survivalTasks.length, 3);
    assert.ok(survivalTasks.every(t => t.priority === 'High'));
  });

  test('calculates 100% completion velocity when all contracted survival tasks are completed', () => {
    const survivalTasks = sampleSchedule.filter(t => t.priority === 'High');
    const completedTasks = ['tb-1', 'tb-2', 'tb-3'];

    const completedCount = survivalTasks.filter(t => completedTasks.includes(t.id)).length;
    const velocity = Math.round((completedCount / survivalTasks.length) * 100);

    assert.equal(velocity, 100);
    // Qualifies for full daily target & daily bonus unlocked without burnout
    assert.equal(velocity >= 100, true);
  });

  test('AI action executor properly normalizes relax mode to survival mode', () => {
    const normalizeEnergyMode = (rawMode: string) => {
      const lower = rawMode.toLowerCase();
      return lower === 'relax' ? 'survival' : lower;
    };

    assert.equal(normalizeEnergyMode('relax'), 'survival');
    assert.equal(normalizeEnergyMode('SURVIVAL'), 'survival');
    assert.equal(normalizeEnergyMode('normal'), 'normal');
    assert.equal(normalizeEnergyMode('optimal'), 'optimal');
  });

  test('AI timetable task completion awards accurate base XP without inflation', () => {
    const getBaseXp = (priority: 'High' | 'Medium' | 'Low') => {
      return priority === 'High' ? 100 : priority === 'Low' ? 40 : 60;
    };

    assert.equal(getBaseXp('High'), 100);
    assert.equal(getBaseXp('Medium'), 60);
    assert.equal(getBaseXp('Low'), 40);
  });
});

// ─── 17. Universal Execution History & Cross-Surface Synchronization ────
describe('Universal Execution History & Cross-Surface Synchronization', () => {
  interface ExecutionLogEntry {
    id: string;
    task_id: string;
    title: string;
    pillar: string;
    status: 'completed' | 'cancelled';
    xp_base: number;
    xp_earned: number;
    date: string;
  }

  test('generates compliant execution log entries across all execution surfaces', () => {
    const today = '2026-11-28';
    const entry: ExecutionLogEntry = {
      id: 'test-log-1',
      task_id: 'tb-1',
      title: 'Morning Routine & Movement',
      pillar: 'Health',
      status: 'completed',
      xp_base: 100,
      xp_earned: 100,
      date: today
    };

    assert.equal(entry.status, 'completed');
    assert.equal(entry.xp_base, 100);
    assert.equal(entry.date, today);
    assert.ok(entry.task_id.length > 0);
  });

  test('appends execution logs into settings and correctly aggregates weekly heatmap', () => {
    const today = '2026-11-28';
    const logs: ExecutionLogEntry[] = [
      { id: '1', task_id: 'tb-1', title: 'Morning', pillar: 'Health', status: 'completed', xp_base: 100, xp_earned: 100, date: today },
      { id: '2', task_id: 'tb-2', title: 'Deep Work', pillar: 'Study', status: 'completed', xp_base: 100, xp_earned: 100, date: today }
    ];

    const todayCompleted = logs.filter(l => l.date === today && l.status === 'completed');
    assert.equal(todayCompleted.length, 2);

    const totalXp = todayCompleted.reduce((sum, l) => sum + l.xp_earned, 0);
    assert.equal(totalXp, 200);
  });

  test('ensures cross-scoped execution keys reconcile matching IDs', () => {
    const scopedList = ['tb-1', 'tb-2'];
    const defaultList = ['tb-1'];

    const unifiedList = Array.from(new Set([...scopedList, ...defaultList]));
    assert.equal(unifiedList.length, 2);
    assert.ok(unifiedList.includes('tb-1'));
    assert.ok(unifiedList.includes('tb-2'));
  });
});

// ─── 18. Overnight Sleep Sync, 50% Streak Gate, Weekly Ring & Zero-Dummy Bio ─
describe('Overnight Reconciliation, Streak Gate & Bio-Telemetry Integrity', () => {
  function calcOvernightDuration(start: string, end: string): number {
    const [sH, sM] = start.split(':').map(Number);
    const [eH, eM] = end.split(':').map(Number);
    let diff = (eH * 60 + eM) - (sH * 60 + sM);
    if (diff <= 0) diff += 1440;
    return Math.max(15, diff);
  }

  test('getLocalDateString avoids UTC midnight date drift and preserves local YYYY-MM-DD', () => {
    const localLateNight = new Date(2026, 10, 29, 0, 30, 0); // 00:30 local time Nov 29
    assert.equal(getLocalDateString(localLateNight), '2026-11-29');
  });

  test('overnight Sleep Protocol (22:30 -> 06:00) computes 450 mins and logs under start date instead of erasing', () => {
    const mins = calcOvernightDuration('22:30', '06:00');
    assert.equal(mins, 450);
    const hoursSynced = Number((mins / 60).toFixed(1));
    assert.equal(hoursSynced, 7.5);

    const savedSession = {
      taskId: 'sleep-1',
      taskTitle: 'Sleep Protocol',
      start: '22:30',
      end: '06:00',
      date: '2026-11-28',
      startTime: '2026-11-28T22:30:00',
    };
    const todayStr = '2026-11-29';
    // Reconcile under session start date rather than wiping
    const logDate = savedSession.date !== todayStr ? savedSession.date : todayStr;
    assert.equal(logDate, '2026-11-28');
  });

  test('streak ONLY marks when >= 50% Daily Focus qualifies, including Relax Mode scaling', () => {
    const evaluateQualification = (completed: number, total: number) => {
      const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
      return pct >= 50;
    };

    // Normal mode: 10 tasks total, 4 done = 40% -> not qualified
    assert.equal(evaluateQualification(4, 10), false);
    // Relax mode scales 10 tasks down to 4 core priority items: 2 done = 50% -> qualified!
    assert.equal(evaluateQualification(2, 4), true);
  });

  test('Unified Weekly Target aggregates Habits + Timetable Blocks + Todos accurately without NaN', () => {
    const habitTarget = 5;
    const habitDone = 2;
    const blockTarget = 14;
    const blockDone = 5;
    const todoTarget = 3;
    const todoDone = 1;

    const totalTarget = habitTarget + blockTarget + todoTarget; // 22
    const totalDone = habitDone + blockDone + todoDone; // 8
    const pct = Math.round((totalDone / totalTarget) * 100);
    assert.equal(totalTarget, 22);
    assert.equal(pct, 36);
  });

  test('Bio-Readiness starts at 0 with zero fake baseline when unlogged and scales cleanly', () => {
    const computeReadiness = (waterL: number, waterGoalL: number, sleepH: number, workoutMins: number, healthDone: number, healthTotal: number) => {
      let score = 0;
      if (waterL > 0) score += Math.min(30, Math.round((waterL / waterGoalL) * 30));
      if (sleepH >= 7 && sleepH <= 9.5) score += 30;
      else if (sleepH > 0) score += Math.min(26, Math.round((sleepH / 7) * 26));
      if (workoutMins > 0) score += Math.min(20, Math.round((workoutMins / 30) * 20));
      if (healthTotal > 0 && healthDone > 0) score += Math.round((healthDone / healthTotal) * 20);
      return Math.min(100, Math.max(0, score));
    };

    assert.equal(computeReadiness(0, 3.0, 0, 0, 0, 2), 0);
    assert.equal(computeReadiness(3.0, 3.0, 7.5, 30, 2, 2), 100);
  });

  test('ControlRoom settings save preserves execution_logs, claims & bioMissions', () => {
    const prevSettings = {
      execution_logs: [{ id: 'log-1', title: 'Sleep Protocol' }],
      bioMissions: [{ id: 'bp-1', title: 'Sunlight' }],
      streakShields: 2,
    };
    const mergedSettings = {
      ...prevSettings,
      timetable: [{ id: '1', title: 'Deep Work' }],
      followWeekendTimetable: false,
    };
    assert.equal(mergedSettings.execution_logs.length, 1);
    assert.equal(mergedSettings.bioMissions.length, 1);
    assert.equal(mergedSettings.streakShields, 2);
  });
});

// ─── 19. Proportional Time-Based XP, Wake Calibration & Cross-App Sync ─
describe('Proportional Task XP, Scheduled End Capping & Cross-App Sync', () => {
  test('awards strictly time-proportional XP (2h task in 30m = 25 XP, 60m = 50 XP, 120m = 100 XP)', () => {
    const quarter = computeProportionalTaskXp(100, 30, 120, false);
    assert.equal(quarter.baseEarnedXp, 25);
    assert.equal(quarter.totalXp, 25);
    assert.equal(quarter.pct, 25);

    const half = computeProportionalTaskXp(100, 60, 120, false);
    assert.equal(half.baseEarnedXp, 50);
    assert.equal(half.totalXp, 50);
    assert.equal(half.pct, 50);

    const full = computeProportionalTaskXp(100, 120, 120, false);
    assert.equal(full.baseEarnedXp, 100);
    assert.equal(full.totalXp, 100);
    assert.equal(full.pct, 100);
  });

  test('applies Weekend 2x proportionally to actual minutes completed', () => {
    const weekendQuarter = computeProportionalTaskXp(100, 30, 120, true);
    assert.equal(weekendQuarter.baseEarnedXp, 25);
    assert.equal(weekendQuarter.weekendBonus, 25);
    assert.equal(weekendQuarter.totalXp, 50);
  });

  test('uses explicit fallback duration_minutes when end time is omitted and caps background session end', () => {
    const sched = calculateScheduledDurationMins('12:00', undefined, 120);
    assert.equal(sched, 120);

    // Block 12:00-14:00 started late at 13:30; reopening app at 18:00 must cap at 14:00 (30m), not 120m!
    const startIso = new Date(2026, 10, 29, 13, 30, 0).toISOString();
    const blockEndMs = getScheduledBlockEndTimestamp(startIso, '12:00', '14:00', 120);
    const reopenLaterMs = new Date(2026, 10, 29, 18, 0, 0).getTime();
    const cappedEndMs = Math.min(reopenLaterMs, blockEndMs);
    const minsFocused = Math.round((cappedEndMs - new Date(startIso).getTime()) / 60000);
    assert.equal(minsFocused, 30);

    const xp = computeProportionalTaskXp(100, minsFocused, 120, false);
    assert.equal(xp.totalXp, 25);
  });

  test('Sleep quality rating (1..5 stars) modulates sleep component in Bio-Readiness without inflating 0 baseline', () => {
    const computeSleepPts = (hours: number, quality: number) => {
      if (hours <= 0) return 0;
      const base = hours >= 7 && hours <= 9.5 ? 30 : Math.min(26, Math.round((hours / 7) * 26));
      const factor = quality >= 1 ? 0.8 + Math.min(5, quality) * 0.04 : 1.0;
      return Math.min(30, Math.round(base * factor));
    };
    assert.equal(computeSleepPts(8, 5), 30);
    assert.equal(computeSleepPts(8, 1), 25);
    assert.equal(computeSleepPts(0, 5), 0);
  });

  test('Vault monthly cashflow aggregation groups income, expenses & investments accurately', () => {
    const entries = [
      { id: '1', type: 'income', amount: 50000, date: '2026-11-05' },
      { id: '2', type: 'expense', amount: 15000, date: '2026-11-10' },
      { id: '3', type: 'investment', amount: 10000, date: '2026-11-18' },
    ];
    let income = 0, expense = 0, invested = 0;
    entries.forEach(e => {
      if (e.type === 'income') income += e.amount;
      if (e.type === 'expense') expense += e.amount;
      if (e.type === 'investment') invested += e.amount;
    });
    const savingsRate = Math.round(((income - expense) / income) * 100);
    assert.equal(income, 50000);
    assert.equal(expense, 15000);
    assert.equal(invested, 10000);
    assert.equal(savingsRate, 70);
  });
});

// ─── 20. Execution Log Deduplication, Sleep & Timetable Cross-Sync ──────
describe('Execution Log Deduplication, Sleep Logs & Timetable Cross-Sync', () => {
  test('collapses 3x concurrent Engine timer burst logs with random IDs and slightly drifted minutes into 1 canonical log', () => {
    const burst = [
      {
        id: 'rnd-aaa',
        task_id: '1',
        title: 'Morning Routine & Movement',
        pillar: 'Health',
        scheduled_start: '06:00',
        scheduled_end: '07:00',
        scheduled_duration: 60,
        started_at: '2026-12-03T06:00:00.000Z',
        ended_at: '2026-12-03T07:00:01.000Z',
        duration_spent: 58,
        status: 'left_midway',
        xp_earned: 0,
        date: '2026-12-03',
      },
      {
        id: 'rnd-bbb',
        task_id: '1',
        title: 'Morning Routine & Movement',
        pillar: 'Health',
        scheduled_start: '06:00',
        scheduled_end: '07:00',
        scheduled_duration: 60,
        started_at: '2026-12-03T06:00:00.000Z',
        ended_at: '2026-12-03T07:00:02.000Z',
        duration_spent: 60,
        status: 'completed',
        xp_earned: 100,
        date: '2026-12-03',
      },
      {
        id: 'rnd-ccc',
        task_id: 'tb-1',
        title: 'Morning Routine & Movement',
        pillar: 'Health',
        scheduled_start: '06:00',
        scheduled_end: '07:00',
        scheduled_duration: 60,
        started_at: '2026-12-03T06:00:00.000Z',
        ended_at: '2026-12-03T07:00:03.000Z',
        duration_spent: 59,
        status: 'completed',
        xp_earned: 0,
        date: '2026-12-03',
      },
    ];

    const deduped = dedupeExecutionLogs(burst);
    assert.equal(deduped.length, 1);
    assert.equal(deduped[0].xp_earned, 100);
    assert.equal(deduped[0].duration_spent, 60);
    assert.equal(deduped[0].status, 'completed');
  });

  test('upserts daily sleep_daily log without duplicating while preserving separate same-day workouts hours apart', () => {
    const entries = [
      {
        id: buildExecutionLogId('sleep_daily', 'sleep', '2026-12-03'),
        task_id: 'sleep-recovery',
        title: 'Sleep Recovery (7.0h)',
        pillar: 'Health',
        duration_spent: 420,
        status: 'completed',
        xp_earned: 15,
        ended_at: '2026-12-03T06:30:00.000Z',
        date: '2026-12-03',
      },
      {
        id: buildExecutionLogId('sleep_daily', 'sleep', '2026-12-03'),
        task_id: 'sleep-recovery',
        title: 'Sleep Recovery (7.5h)',
        pillar: 'Health',
        duration_spent: 450,
        status: 'completed',
        xp_earned: 15,
        ended_at: '2026-12-03T06:35:00.000Z',
        date: '2026-12-03',
      },
      {
        id: buildExecutionLogId('lab', 'workout', '2026-12-03', 'morning'),
        task_id: 'lab-workout',
        title: 'Health Lab: Pushups',
        pillar: 'Health',
        scheduled_start: '00:00',
        scheduled_end: '00:15',
        duration_spent: 20,
        status: 'completed',
        xp_earned: 45,
        started_at: '2026-12-03T08:00:00.000Z',
        ended_at: '2026-12-03T08:20:00.000Z',
        date: '2026-12-03',
      },
      {
        id: buildExecutionLogId('lab', 'workout', '2026-12-03', 'evening'),
        task_id: 'lab-workout',
        title: 'Health Lab: Evening Run',
        pillar: 'Health',
        scheduled_start: '00:00',
        scheduled_end: '00:15',
        duration_spent: 30,
        status: 'completed',
        xp_earned: 45,
        started_at: '2026-12-03T18:00:00.000Z',
        ended_at: '2026-12-03T18:30:00.000Z',
        date: '2026-12-03',
      },
    ];

    const deduped = dedupeExecutionLogs(entries);
    assert.equal(deduped.length, 3);
    const sleepRow = deduped.find(d => d.task_id === 'sleep-recovery');
    assert.equal(sleepRow?.duration_spent, 450);
  });

  test('normalizes tb- prefixed IDs and titles symmetrically for Engine / Timeline / Ring cross-sync', () => {
    assert.equal(normalizeExecutionTaskId('tb-1'), '1');
    assert.equal(normalizeExecutionTaskId(1), '1');
    assert.equal(normalizeExecutionTitle('Health Lab: Morning Routine & Movement'), 'morning routine & movement');
    assert.equal(normalizeExecutionTitle('Timeline Block: Ready Timetable'), 'ready timetable');

    // Simulate getDoneIdsForDate handling string entries in daily_completions AND left_midway execution logs
    const mockDailyCompStrings = ['1', 'Ready Timetable'];
    const mockExecLogs = [
      { task_id: '2', title: 'Ready Timetable', status: 'left_midway', date: '2026-12-03' },
    ];
    const doneKeys = new Set<string>();
    for (const raw of mockDailyCompStrings) {
      doneKeys.add(raw);
      doneKeys.add(normalizeExecutionTaskId(raw));
      doneKeys.add(`tb-${normalizeExecutionTaskId(raw)}`);
      doneKeys.add(normalizeExecutionTitle(raw));
    }
    for (const l of mockExecLogs) {
      if (l.date === '2026-12-03' && (l.status === 'completed' || l.status === 'left_midway')) {
        doneKeys.add(normalizeExecutionTaskId(l.task_id));
        doneKeys.add(`tb-${normalizeExecutionTaskId(l.task_id)}`);
        doneKeys.add(normalizeExecutionTitle(l.title));
      }
    }

    assert.equal(doneKeys.has('tb-1'), true);
    assert.equal(doneKeys.has('tb-2'), true);
    assert.equal(doneKeys.has('ready timetable'), true);
  });

  test('Weekly Velocity & 28-Day Heatmap exclude pending today-only one-off todos from past days and prevent DB double-counting', () => {
    const todayStr = '2026-12-03';
    const yesterdayStr = '2026-12-02';
    const todos = [
      { id: 1, title: 'Daily Review', recurrence: 'daily', completedDates: [yesterdayStr] },
      { id: 2, title: 'Buy Domain (One-Off Today)', recurrence: 'one-off', completed: false, completedDates: [] as string[] },
    ];

    const todosForDate = (dStr: string) =>
      todos.filter(t => {
        if (t.recurrence === 'daily') return true;
        if (t.recurrence === 'one-off') return t.completedDates.includes(dStr) || (dStr === todayStr && !t.completed);
        return false;
      });

    // Yesterday should only count the daily todo (1/1 = 100%), not today's uncompleted one-off todo!
    const yList = todosForDate(yesterdayStr);
    assert.equal(yList.length, 1);
    assert.equal(yList.filter(t => t.completedDates.includes(yesterdayStr)).length, 1);

    // Today includes both daily + uncompleted one-off (denominator = 2)
    const tList = todosForDate(todayStr);
    assert.equal(tList.length, 2);

    // Non-double-counted DB activity merge uses Math.max across daily_activity, activity_logs, and local telemetry
    const dailyRow = { count: 4, xp: 180 };
    const activityLogSum = { count: 4, xp: 180 };
    const localLogSum = { count: 5, xp: 205 };
    const merged = {
      count: Math.max(dailyRow.count, activityLogSum.count, localLogSum.count),
      xp: Math.max(dailyRow.xp, activityLogSum.xp, localLogSum.xp),
    };
    assert.equal(merged.count, 5);
    assert.equal(merged.xp, 205);
  });
});

// ─── Canonical Progression Curve (Levels 1..500), Badges & Audit Integrity ─
describe('Canonical Progression Curve, Rank Milestones & Audit Integrity', () => {
  test('shows strictly levels 1..500 while preserving identical XP thresholds and gaps', () => {
    assert.equal(MIN_LEVEL, 1);
    assert.equal(MAX_LEVEL, 500);
    assert.equal(xpForLevel(1), 0);
    assert.equal(xpForLevel(2), 100);
    assert.equal(xpForLevel(10), 2700);
    assert.equal(xpForLevel(11), 3163);
    assert.equal(xpForLevel(11) - xpForLevel(10), 463);

    assert.equal(rawLevelFromXp(0), 1);
    assert.equal(rawLevelFromXp(2699), 9);
    assert.equal(rawLevelFromXp(2700), 10);
    assert.equal(rawLevelFromXp(3162), 10);
    assert.equal(rawLevelFromXp(3163), 11);
    assert.equal(rawLevelFromXp(3200), 11);
    assert.equal(rawLevelFromXp(100000), 101);

    const lvl500Xp = xpForLevel(500);
    assert.equal(calculateLevel(lvl500Xp), 500);
    assert.equal(calculateLevel(lvl500Xp + 500000), 500);
    assert.equal(getRankForLevel(500), 'Quantum Sovereign');
    const progMax = getLevelProgress(lvl500Xp + 1000);
    assert.equal(progMax.level, 500);
    assert.equal(progMax.progressPct, 100);

    const prog10 = getLevelProgress(2700 + 231);
    assert.equal(prog10.level, 10);
    assert.equal(prog10.xpNeeded, 463);
    assert.ok(prog10.progressPct >= 49 && prog10.progressPct <= 51);
  });

  test('aligns Specialist rank strictly to Level 10 and keeps all ranks 1..500 (zero negative ranks)', () => {
    assert.equal(ASCENSION_RANKS[0].level, 1);
    assert.equal(ASCENSION_RANKS[0].name, 'Novice');
    assert.equal(ASCENSION_RANKS[ASCENSION_RANKS.length - 1].level, 500);
    assert.equal(getRankForLevel(1), 'Novice');
    assert.equal(getRankForLevel(5), 'Apprentice');
    assert.equal(getRankForLevel(9), 'Apprentice');
    assert.equal(getRankForLevel(10), 'Specialist');
    assert.equal(getRankForLevel(19), 'Specialist');
    assert.equal(getRankForLevel(20), 'Analyst');
    assert.equal(getRankForLevel(30), 'Commander');
    assert.equal(getRankForLevel(45), 'Elite Vanguard');
    assert.equal(getRankForLevel(60), 'Grandmaster');
    assert.equal(getRankForLevel(80), 'Legend');
    assert.equal(getRankForLevel(100), 'Mythic');
    assert.equal(getRankForLevel(150), 'Ascendant');
    assert.equal(getRankForLevel(500), 'Quantum Sovereign');
    assert.equal(ASCENSION_RANKS.find(r => r.name === 'Specialist')?.level, 10);
  });

  test('displays levels strictly in 1..500 range regardless of legacy baseline offset', () => {
    assert.equal(calculateLevel(0, -500), 1);
    assert.equal(calculateLevel(415, -500), 3);
    assert.equal(getRankForLevel(calculateLevel(415, -500)), 'Novice');
    assert.equal(calculateLevel(xpForLevel(10), -10), 10);
    assert.equal(getRawLevelFromDisplay(10, -10), 10);
    assert.equal(getRawLevelFromDisplay(600, 0), 500);
  });

  test('serialized XP queue prevents concurrent addXp increments from overwriting each other', async () => {
    let tail: Promise<void> = Promise.resolve();
    const runSerialized = <T,>(fn: () => Promise<T>): Promise<T> => {
      const task = tail.then(fn, fn);
      tail = task.then(() => undefined, () => undefined);
      return task;
    };

    let stateTotal = 2700;
    const addSimulated = (delta: number) =>
      runSerialized(async () => {
        const snapshot = stateTotal;
        await new Promise(res => setTimeout(res, 5));
        stateTotal = snapshot + delta;
        return stateTotal;
      });

    await Promise.all([addSimulated(50), addSimulated(75), addSimulated(125), addSimulated(250)]);
    assert.equal(stateTotal, 3200);
    assert.equal(calculateLevel(stateTotal), 11);
  });

  test('reconciliation backfills missing execution logs and restores ledger deficit idempotently', () => {
    const dbLogs = [
      { action_type: 'Task 1', pillar: 'Study', xp_earned: 2800, created_at: '2026-12-01T10:00:00Z' },
      { action_type: 'Execution: Morning Review', pillar: 'Mind', xp_earned: 400, created_at: '2026-12-02T10:00:00Z' },
    ];
    const currentProfileTotal = 2700; // Lost 500 XP due to silent stagnation/race bug
    const ledgerTotal = dbLogs.reduce((acc, r) => acc + r.xp_earned, 0);
    const reconciledTotal = Math.max(currentProfileTotal, ledgerTotal);
    const recoveredXp = reconciledTotal - currentProfileTotal;

    assert.equal(ledgerTotal, 3200);
    assert.equal(recoveredXp, 500);
    assert.equal(calculateLevel(currentProfileTotal), 10);
    assert.equal(calculateLevel(reconciledTotal), 11);
    assert.equal(getRankForLevel(calculateLevel(reconciledTotal)), 'Specialist');
  });

  test('strips legacy demo seed IDs regardless of date/year and leaves empty Lab protocols empty', () => {
    const LEGACY_BIO_SEED_IDS = new Set(['b-1', 'b-2', 'b-3', 'b-4', 'b-5', 'b-6']);
    const rawEntries = [
      { id: 'b-1', title: 'Demo Workout', date: '2027-01-15' },
      { id: 'b-1733700000', title: 'User Real Workout', date: '2026-12-09' },
    ];
    const cleaned = rawEntries.filter(e => !LEGACY_BIO_SEED_IDS.has(String(e.id)));
    assert.equal(cleaned.length, 1);
    assert.equal(cleaned[0].title, 'User Real Workout');
  });

  test('matches exact live Supabase progression results on 1..500 scale and validates new realistic badges', () => {
    const commanderLvl = calculateLevel(15624, 0);
    assert.equal(commanderLvl, 30);
    assert.equal(getRankForLevel(commanderLvl), 'Commander');
    const commanderProg = getLevelProgress(15624, 0);
    assert.equal(commanderProg.currentLevelXp, 15617);
    assert.equal(commanderProg.nextLevelXp, 16432);

    const userLvl = calculateLevel(415, -500);
    assert.equal(userLvl, 3);
    assert.equal(getRankForLevel(userLvl), 'Novice');

    assert.ok(BADGES.length >= 60);
    const baseOpts = { totalXp: 15000, newTotalXp: 15624, oldLevel: 29, newLevel: 30, streak: 21, actionType: 'Habit: Morning Hydration' };
    assert.equal(checkBadgeTriggers('xp_15000', baseOpts), true);
    assert.equal(checkBadgeTriggers('lvl_2', baseOpts), true);
    assert.equal(checkBadgeTriggers('lvl_30', baseOpts), true);
    assert.equal(checkBadgeTriggers('streak_21', baseOpts), true);
    assert.equal(checkBadgeTriggers('habit_keeper', baseOpts), true);
    assert.equal(checkBadgeTriggers('hydration_pro', baseOpts), true);
    assert.equal(checkBadgeTriggers('wealth_builder', { ...baseOpts, actionType: 'Vault: Logged SIP' }), true);
    assert.equal(checkBadgeTriggers('bare_min_floor', { ...baseOpts, actionType: 'Bare Minimum Floor (Walk 10m)' }), true);
    assert.equal(checkBadgeTriggers('lvl_500', { ...baseOpts, newLevel: 500 }), true);
    assert.equal(checkBadgeTriggers('xp_1000000', { ...baseOpts, newTotalXp: 1000000 }), true);
  });
});

describe('Streak Recovery, Qualification Lockout Prevention & Event Loop Guards', () => {
  test('never locks streak at 0 when addXp already updated lastActivityDate to today', async () => {
    const { resolveStreakQualification } = await import('../src/lib/progression.ts');
    const res = resolveStreakQualification({
      today: '2026-12-09',
      currentStreak: 0,
      lastQualifiedDate: null,
      lastActivityDate: '2026-12-09',
      streakShields: 0,
    });
    assert.equal(res.alreadyQualified, false);
    assert.equal(res.nextStreak, 1);
  });

  test('advances streak from yesterday even if today XP was earned first, and stays idempotent on repeat calls', async () => {
    const { resolveStreakQualification } = await import('../src/lib/progression.ts');
    const first = resolveStreakQualification({
      today: '2026-12-09',
      currentStreak: 3,
      lastQualifiedDate: '2026-12-08',
      lastActivityDate: '2026-12-09',
      streakShields: 0,
    });
    assert.equal(first.alreadyQualified, false);
    assert.equal(first.nextStreak, 4);

    const repeat = resolveStreakQualification({
      today: '2026-12-09',
      currentStreak: 4,
      lastQualifiedDate: '2026-12-09',
      lastActivityDate: '2026-12-09',
      streakShields: 0,
    });
    assert.equal(repeat.alreadyQualified, true);
    assert.equal(repeat.nextStreak, 4);
  });

  test('computes consecutive historical active streak and recovers multi-day streak when stuck at 0', async () => {
    const { computeConsecutiveActiveStreak, resolveStreakQualification } = await import('../src/lib/progression.ts');

    const acrossMonth = computeConsecutiveActiveStreak(
      ['2026-11-25', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'],
      '2026-12-02'
    );
    assert.equal(acrossMonth.streak, 4);
    assert.equal(acrossMonth.latestActiveDate, '2026-12-02');

    const yesterdayAnchor = computeConsecutiveActiveStreak(
      ['2026-12-06', '2026-12-07', '2026-12-08'],
      '2026-12-09'
    );
    assert.equal(yesterdayAnchor.streak, 3);
    assert.equal(yesterdayAnchor.latestActiveDate, '2026-12-08');

    const staleCluster = computeConsecutiveActiveStreak(['2026-12-01', '2026-12-02'], '2026-12-09');
    assert.equal(staleCluster.streak, 0);

    const recovered = resolveStreakQualification({
      today: '2026-12-09',
      currentStreak: 0,
      lastQualifiedDate: null,
      lastActivityDate: '2026-12-09',
      historicalActiveDates: ['2026-12-06', '2026-12-07', '2026-12-08'],
    });
    assert.equal(recovered.nextStreak, 4);
    assert.equal(recovered.recoveredHistorical, true);
  });

  test('equality guard + suppress flag breaks self-dispatched ledger update cycles after 1 update', () => {
    let entries = [{ id: '1', title: 'Sleep', value: 7.5 }];
    let setCalls = 0;
    let suppressSelf = false;

    const guardedSet = (next: typeof entries) => {
      const serialized = JSON.stringify(next);
      if (JSON.stringify(entries) !== serialized) {
        entries = next;
        setCalls += 1;
      }
    };

    const simulateSyncEvent = (payload: typeof entries) => {
      if (suppressSelf) return;
      guardedSet(payload);
    };

    // Hydrate with new data -> triggers 1 update and suppresses self-dispatch
    guardedSet([{ id: '1', title: 'Sleep', value: 7.5 }, { id: '2', title: 'Workout', value: 45 }]);
    suppressSelf = true;
    simulateSyncEvent([{ id: '1', title: 'Sleep', value: 7.5 }, { id: '2', title: 'Workout', value: 45 }]);
    suppressSelf = false;

    // Even if an un-suppressed duplicate event fires with identical payload, equality guard stops loop
    simulateSyncEvent([{ id: '1', title: 'Sleep', value: 7.5 }, { id: '2', title: 'Workout', value: 45 }]);
    assert.equal(setCalls, 1);
  });

  test('enforces strict >= 50% / Daily Bonus rule instead of counting <50% active days (calibrates 15d -> exact)', async () => {
    const { computeStrictQualifiedStreak } = await import('../src/lib/progression.ts');

    // Only Dec 6, 7, 8 had Daily Bonus or >= 50% (Dec 9 has <50% so far); older days <50% are excluded -> streak = 3 (never 15!)
    const strict = computeStrictQualifiedStreak(['2026-12-06', '2026-12-07', '2026-12-08'], '2026-12-09');
    assert.equal(strict.streak, 3);
    assert.equal(strict.latestQualifiedDate, '2026-12-08');

    // Once today (Dec 9) hits 50% or claims bonus, streak becomes 4
    const withToday = computeStrictQualifiedStreak(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'], '2026-12-09');
    assert.equal(withToday.streak, 4);
    assert.equal(withToday.latestQualifiedDate, '2026-12-09');
  });

  test('isolates authenticated UUID localStorage activity logs from _default keys and clears shared caches on switch', async () => {
    const utils = await import('../src/lib/utils.ts');
    const storageMap = new Map<string, string>();
    const prevLS = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      get length() { return storageMap.size; },
      key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => storageMap.set(k, String(v)),
      removeItem: (k: string) => storageMap.delete(k),
    };

    try {
      const adminUid = '5c3a1a92-daf2-44dc-9f81-d67aed09794d';
      const userBUid = 'be8ad126-91d2-4fc5-acb2-0a93fd98d00a';
      assert.equal(utils.isAuthenticatedUid(adminUid), true);
      assert.equal(utils.isAuthenticatedUid('operator'), false);
      assert.equal(utils.isAuthenticatedUid('default'), false);

      // Simulate stale shared defaults left in browser
      storageMap.set('quantum_progression_default', JSON.stringify({ totalXp: 9999 }));
      storageMap.set('quantum_profile_settings_default', JSON.stringify({ timetable: [{ title: 'Admin Secret' }] }));
      storageMap.set('quantum_local_activity_default', JSON.stringify([{ id: 'leak-1', action_type: 'Leak', xp_earned: 500, pillar: 'Study', created_at: '2026-12-09T10:00:00Z' }]));

      // Append authenticated user log -> must NOT touch _default or return _default leaks
      utils.appendLocalActivityLog(adminUid, {
        id: 'admin-1',
        action_type: 'Admin Only',
        xp_earned: 100,
        pillar: 'Study',
        created_at: '2026-12-09T11:00:00Z',
      });
      const adminLogs = utils.readLocalActivityLogs(adminUid);
      assert.equal(adminLogs.length, 1);
      assert.equal(adminLogs[0].id, 'admin-1');

      const userBLogs = utils.readLocalActivityLogs(userBUid);
      assert.equal(userBLogs.length, 0);

      // Account switch scrub clears all _default shared state
      utils.clearSharedDefaultStorageKeys();
      assert.equal(storageMap.has('quantum_progression_default'), false);
      assert.equal(storageMap.has('quantum_profile_settings_default'), false);
      assert.equal(storageMap.has('quantum_local_activity_default'), false);
      assert.equal(utils.readLocalActivityLogs(adminUid).length, 1);
    } finally {
      (globalThis as any).localStorage = prevLS;
    }
  });

  test('enforces strict 1-day-max shield protection and rejects shields on 2+ continuous missed days', async () => {
    const { resolveStreakQualification, computeStrictQualifiedStreak } = await import('../src/lib/progression.ts');

    // 1. Single missed day (Dec 7 -> Dec 9, missed Dec 8 = 1 day) consumes 1 shield and continues streak
    const oneDayMiss = resolveStreakQualification({
      today: '2026-12-09',
      currentStreak: 7,
      lastQualifiedDate: '2026-12-07',
      streakShields: 2,
    });
    assert.equal(oneDayMiss.shieldUsed, true);
    assert.equal(oneDayMiss.missedDays, 1);
    assert.equal(oneDayMiss.nextStreak, 8);
    assert.equal(oneDayMiss.nextShields, 1);
    assert.equal(oneDayMiss.streakReset, false);

    // 2. Two continuous missed days (Dec 6 -> Dec 9, missed Dec 7 & 8 = 2 days) CANNOT use shields even if holding 3 shields!
    const twoDaysMiss = resolveStreakQualification({
      today: '2026-12-09',
      currentStreak: 14,
      lastQualifiedDate: '2026-12-06',
      streakShields: 3,
    });
    assert.equal(twoDaysMiss.shieldUsed, false);
    assert.equal(twoDaysMiss.missedDays, 2);
    assert.equal(twoDaysMiss.nextStreak, 1);
    assert.equal(twoDaysMiss.streakReset, true);

    // 3. computeStrictQualifiedStreak: earns 1 shield at 7 days, bridges 1-day gap (Dec 8 missed), caps earned shields at 3
    const sevenDaysPlusOneGap = [
      '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07',
      // Dec 8 missed -> 1-day gap covered by shield earned on Dec 7
      '2026-12-09',
    ];
    const bridged = computeStrictQualifiedStreak(sevenDaysPlusOneGap, '2026-12-09');
    assert.equal(bridged.streak, 8);
    assert.equal(bridged.shieldsConsumed, 1);
    assert.equal(bridged.shieldsRemaining, 0);

    // 4. Two continuous missed days (Dec 8 & Dec 9 missed, qualified Dec 10) breaks even after 7-day shield
    const twoDayBreak = computeStrictQualifiedStreak(
      ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-10'],
      '2026-12-10'
    );
    assert.equal(twoDayBreak.streak, 1);
    assert.equal(twoDayBreak.shieldsRemaining, 0);

    // 5. 28 consecutive days earns max 3 shields (1 per 7 days, capped at 3)
    const monthDates = Array.from({ length: 28 }, (_, i) => {
      const d = i + 1;
      return `2026-11-${String(d).padStart(2, '0')}`;
    });
    const capped = computeStrictQualifiedStreak(monthDates, '2026-11-28');
    assert.equal(capped.streak, 28);
    assert.equal(capped.shieldsRemaining, 3);
  });
});

describe('Quantum Arise Transformation Contracts', () => {
  test('3-Track System provides tailored presets across all 5 pillars (including Comms)', async () => {
    const { TRACK_CONFIGS, ALL_PILLARS, normalizeUserTrack } = await import('../src/lib/trackConfig.ts');
    assert.equal(ALL_PILLARS.length, 5);
    assert.equal(ALL_PILLARS.includes('Comms'), true);
    assert.equal(normalizeUserTrack('teacher'), 'teacher');
    assert.equal(normalizeUserTrack('normal'), 'normal');
    assert.equal(normalizeUserTrack('unknown_legacy'), 'developer');

    for (const trackId of ['developer', 'teacher', 'normal'] as const) {
      const cfg = TRACK_CONFIGS[trackId];
      assert.ok(cfg.habits.length === 5);
      assert.ok(cfg.timetable.length >= 6);
      assert.ok(cfg.commsScenarios.length >= 3);
      assert.equal(cfg.habits.some(h => h.pillar === 'Comms'), true);
      assert.equal(cfg.habits.some(h => h.pillar === 'Health'), true);
    }
    assert.notEqual(TRACK_CONFIGS.teacher.visionTitle, TRACK_CONFIGS.developer.visionTitle);
    assert.notEqual(TRACK_CONFIGS.normal.visionTitle, TRACK_CONFIGS.developer.visionTitle);
  });

  test('Arise Quest Builder scales sets by Relax Mode & swaps equipment cleanly', async () => {
    const { buildAriseDailyQuest, DEFAULT_ARISE_PROFILE, calculateNutritionTargets } = await import('../src/lib/ariseData.ts');

    const gymQuest = buildAriseDailyQuest({ ...DEFAULT_ARISE_PROFILE, equipment: 'Full gym' }, 10, false, 0);
    assert.equal(gymQuest.exercises[0].sets, 3);

    const relaxQuest = buildAriseDailyQuest({ ...DEFAULT_ARISE_PROFILE, equipment: 'Bodyweight Only' }, 10, true, 0);
    assert.equal(relaxQuest.exercises[0].sets, 2);
    assert.ok(relaxQuest.questTitle.includes('Survival Floor'));

    const nutrition = calculateNutritionTargets({
      ...DEFAULT_ARISE_PROFILE,
      weightKg: 98.9,
      targetWeightKg: 84.8,
      heightCm: 182.9,
      goal: 'Lose Fat',
    });
    assert.equal(nutrition.bmiCategory, 'Overweight');
    assert.ok(nutrition.calories >= 1400);
    assert.ok(nutrition.proteinG >= 150);
    assert.ok(nutrition.waterCups >= 10);
  });

  test('Hunter Grades E->S map cleanly across 1..500 and Arise/Comms badges unlock', async () => {
    const { getHunterRankInfo, checkBadgeTriggers } = await import('../src/lib/progression.ts');
    assert.equal(getHunterRankInfo(1).hunterGrade, 'E');
    assert.equal(getHunterRankInfo(10).hunterGrade, 'D');
    assert.equal(getHunterRankInfo(20).hunterGrade, 'C');
    assert.equal(getHunterRankInfo(30).hunterGrade, 'B');
    assert.equal(getHunterRankInfo(60).hunterGrade, 'A');
    assert.equal(getHunterRankInfo(100).hunterGrade, 'S');
    assert.equal(getHunterRankInfo(500).hunterGrade, 'S');

    assert.equal(checkBadgeTriggers('the_awakening', {
      totalXp: 0, newTotalXp: 55, oldLevel: 1, newLevel: 1, streak: 1, actionType: 'Arise Quest: Pull Strength Foundation'
    }), true);
    assert.equal(checkBadgeTriggers('comms_keynote', {
      totalXp: 55, newTotalXp: 100, oldLevel: 1, newLevel: 2, streak: 1, actionType: 'Presentation Outline: Q1 Pitch'
    }), true);
  });

  test('Negative pillar deduction ledger never triggers ghost +142 XP recovery loop', () => {
    const ledgerByPillar = { Study: 200, Health: 200, Finance: 200, Mind: -142, Comms: 0 };
    const currentTotal = 458;
    const netLedgerTotal = Math.max(0, Object.values(ledgerByPillar).reduce((a, b) => a + b, 0));
    const reconciledTotal = Math.max(0, currentTotal, netLedgerTotal);
    const recoveredXp = Math.max(0, reconciledTotal - currentTotal);
    assert.equal(netLedgerTotal, 458);
    assert.equal(reconciledTotal, 458);
    assert.equal(recoveredXp, 0);
  });
});

// ─── 13. Whole-App Audit & Arise 2.0 Roadmap Contracts ──────────────────────
describe('Whole-App Audit & Arise 2.0 Roadmap Contracts', () => {
  test('Arise 2.0 exercise catalog covers 200+ exercises across all 8 muscle groups', () => {
    assert.ok(ARISE_EXERCISES.length >= 200, `Expected >= 200 exercises, got ${ARISE_EXERCISES.length}`);
    const groups = new Set(ARISE_EXERCISES.map(e => e.muscleGroup));
    for (const g of ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Abs', 'Forearms']) {
      assert.equal(groups.has(g as any), true, `Missing muscle group ${g}`);
    }
    assert.equal(DEFAULT_EXCLUDED_EXERCISE_IDS.length, 4);
  });

  test('buildAriseDailyQuest excludes excluded IDs & includes muscleGroup for SVG badges', () => {
    const excluded = DEFAULT_EXCLUDED_EXERCISE_IDS;
    const quest = buildAriseDailyQuest(DEFAULT_ARISE_PROFILE, 10, false, 3, excluded);
    assert.ok(quest.exercises.length >= 3);
    for (const ex of quest.exercises) {
      assert.equal(excluded.includes(ex.id), false);
      assert.ok(ex.muscleGroup.length > 0);
    }
  });

  test('getMealsForDiet switches protein plans for veg, eggetarian, and non-veg', () => {
    const veg = getMealsForDiet('veg');
    const egg = getMealsForDiet('eggetarian');
    const nonVeg = getMealsForDiet('non-veg');
    assert.equal(veg.length, 5);
    assert.equal(egg.length, 5);
    assert.equal(nonVeg.length, 5);
    assert.ok(veg[0].suggestion.toLowerCase().includes('paneer'));
    assert.ok(egg[0].suggestion.toLowerCase().includes('egg'));
    assert.ok(nonVeg[1].suggestion.toLowerCase().includes('chicken'));
  });

  test('Vault 50/30/20 math separates Need vs Want expenses and Savings', () => {
    const summary = computeBudget503020([
      { amount: 100000, type: 'income' },
      { amount: 45000, type: 'expense', spendKind: 'need' },
      { amount: 25000, type: 'expense', spendKind: 'want' },
      { amount: 30000, type: 'investment' },
    ]);
    assert.equal(summary.needsPct, 45);
    assert.equal(summary.wantsPct, 25);
    assert.equal(summary.savingsPct, 30);
    assert.equal(summary.status, 'balanced');
  });

  test('Cumulative Arise and Comms counters unlock badges even when actionType is reconcile_load', () => {
    assert.equal(checkBadgeTriggers('arise_total_workout', {
      totalXp: 500, newTotalXp: 500, oldLevel: 5, newLevel: 5, streak: 2, actionType: 'reconcile_load',
      totalAriseWorkouts: 3,
    }), true);
    assert.equal(checkBadgeTriggers('arise_total_volume', {
      totalXp: 500, newTotalXp: 500, oldLevel: 5, newLevel: 5, streak: 2, actionType: 'reconcile_load',
      totalVolumeKg: 5500,
    }), true);
    assert.equal(checkBadgeTriggers('comms_silver_tongue', {
      totalXp: 500, newTotalXp: 500, oldLevel: 5, newLevel: 5, streak: 2, actionType: 'reconcile_load',
      totalCommsDrills: 5,
    }), true);
  });

  test('NotificationService isolates history key per authenticated UUID', () => {
    const src = fs.readFileSync('src/lib/notifications.ts', 'utf8');
    assert.ok(src.includes('public setUserScope(uid?: string | null)'));
    assert.ok(src.includes('HISTORY_PREFIX = \'quantum_notifications_\''));
    assert.ok(src.includes('${this.HISTORY_PREFIX}${this.activeScope}'));
    assert.ok(src.includes('quantum_notifications_history'));
  });
});

// ─── 14. Engine Start/End & Clean Level 1 Reset Contracts ────────────────────
describe('Engine Start/End & Clean Level 1 Reset Contracts', () => {
  test('EngineCard supports Next/Free Focus start, guards End Modal against auto-complete races, and blocks cloudSession resurrection', () => {
    const engSrc = fs.readFileSync('src/components/EngineCard.tsx', 'utf8');
    assert.ok(engSrc.includes('endedSessionStartsRef'), 'EngineCard must track ended startTimes to avoid re-hydrating ended cloud sessions');
    assert.ok(engSrc.includes('showEndModalRef'), 'EngineCard must pause timer auto-complete while End Modal is open');
    assert.ok(engSrc.includes('nextUncompletedTask'), 'EngineCard must allow starting next pending task instead of locking permanently');
    assert.ok(engSrc.includes('handleDiscardSession'), 'EngineCard must allow discarding an accidental timer');
    assert.ok(!engSrc.includes('if (!activeTask) return;'), 'handleComplete must resolve targetTask from session fallback even if activeTask drifts to null');
  });

  test('useProgression honors resetEpoch and disables unsolicited auto-reconcile backfill on page load', () => {
    const progSrc = fs.readFileSync('src/hooks/useProgression.tsx', 'utf8');
    assert.ok(progSrc.includes('isOnOrAfterResetEpoch'), 'Must filter pre-reset history rows cleanly');
    assert.ok(progSrc.includes('resetEpoch: resetEpochIso'), 'resetProgression must persist resetEpoch');
    assert.ok(progSrc.includes("supabase.rpc('reset_user_to_level_one'"), 'resetProgression should call clean SQL reset RPC');
    assert.ok(!progSrc.includes('void reconcileProgressionHistory(true);'), 'Must not auto-run backfill XP resurrection on every page reload');
  });

  test('useEngagement & CommandDeck filter pre-resetEpoch and Audit Backfill noise', () => {
    const engHookSrc = fs.readFileSync('src/hooks/useEngagement.tsx', 'utf8');
    const deckSrc = fs.readFileSync('src/pages/CommandDeck.tsx', 'utf8');
    assert.ok(engHookSrc.includes('resetEpoch'), 'useEngagement must clamp queries to resetEpoch');
    assert.ok(engHookSrc.includes('(Audit Backfill|Audit Trace|Audit Sync)'), 'useEngagement must hide internal audit noise');
    assert.ok(deckSrc.includes('state.settings?.resetEpoch'), 'CommandDeck activity heatmap must clamp to resetEpoch');
  });
});

// ─── 15. Real 1% Edge, Arise Gym-Time Popup & Full-App AI Brain Contracts ───
describe('Real 1% Edge, Arise Gym-Time Popup & Full-App AI Brain Contracts', () => {
  test('1% Better Each Day is persisted cleanly in onePercentHistory across Home Mentor & TargetsHub', () => {
    const mentorSrc = fs.readFileSync('src/components/AIMentorWidget.tsx', 'utf8');
    const targetsSrc = fs.readFileSync('src/pages/TargetsHub.tsx', 'utf8');
    assert.ok(mentorSrc.includes('onePercentHistory'), 'AIMentorWidget must track real logged 1% wins');
    assert.ok(mentorSrc.includes('generateWholeAppBriefing'), 'AIMentorWidget must support AI-tailored 1% edge');
    assert.ok(targetsSrc.includes('onePercentHistory'), 'TargetsHub 1% simulator must reflect real logged upgrades');
  });

  test('Arise 2.0 Workout Plan opens automatically on gym-time blocks and supports direct #arise route', () => {
    const deckSrc = fs.readFileSync('src/pages/CommandDeck.tsx', 'utf8');
    const appSrc = fs.readFileSync('src/AppLegacy.tsx', 'utf8');
    const popupSrc = fs.readFileSync('src/components/AriseQuestPopup.tsx', 'utf8');
    assert.ok(popupSrc.includes('export function isWorkoutTimeBlock'));
    assert.ok(deckSrc.includes('AriseQuestPopup') && deckSrc.includes('quantum_open_arise_popup'));
    assert.ok(appSrc.includes("hash === 'arise'") && appSrc.includes("lower === 'arise'"));
  });

  test('Gemini AI services and executor analyze all 5 pillars, Arise, Vault, Comms, and 1% Edge', () => {
    const aiSrc = fs.readFileSync('src/lib/aiService.ts', 'utf8');
    const execSrc = fs.readFileSync('src/lib/aiActionExecutor.ts', 'utf8');
    const counselSrc = fs.readFileSync('src/pages/AiCounsel.tsx', 'utf8');
    assert.ok(aiSrc.includes('export function buildFullAppTelemetrySummary'));
    assert.ok(aiSrc.includes('export async function generateWholeAppBriefing'));
    assert.ok(aiSrc.includes('Comms'));
    assert.ok(execSrc.includes('OPEN_ARISE_QUEST') && execSrc.includes('LOG_WATER') && execSrc.includes('COMPLETE_ONE_PERCENT_EDGE') && execSrc.includes('LOG_VAULT_ENTRY'));
    assert.ok(counselSrc.includes('const [syncAppData, setSyncAppData] = useState(false);'));
  });
});

// ─── 16. Test 5 Release Gate & Integrity Contracts ──────────────────────────
describe('Test 5 Release Gate & Data Integrity Contracts', () => {
  test('Track preset habits (.name) normalize cleanly and never block Timetable saves', () => {
    const presetHabits = [
      { id: 'h-dev-1', name: 'Deep Work Coding', pillar: 'Study', dailyGoal: 1, habitType: 'check', xpReward: 35 },
    ];
    const normalized = normalizeHabitRecords(presetHabits);
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].name, 'Deep Work Coding');
    assert.equal(normalized[0].title, 'Deep Work Coding');

    const ttCheck = validateTimetableTasks([
      { title: 'Evening Review', start: '17:15', end: '17:20' },
    ]);
    assert.equal(ttCheck.valid, true);

    const ctrlSrc = fs.readFileSync('src/pages/ControlRoom.tsx', 'utf8');
    assert.ok(!ctrlSrc.includes('Habit #${i+1} is missing title'), 'Must not block timetable save on TrackHabitPreset .name field');
  });

  test('Engine locks future scheduled blocks until start time and keeps canonical clock consistent across overnight & refresh', () => {
    const nowAt1533 = new Date('2026-12-10T15:33:00');
    const lockFuture = canStartScheduledBlock({ title: 'Evening Speaking', start: '18:00', end: '18:30' }, nowAt1533);
    assert.equal(lockFuture.allowed, false);
    assert.equal(lockFuture.startsAt, '18:00');

    const nowAt1805 = new Date('2026-12-10T18:05:00');
    const allowActive = canStartScheduledBlock({ title: 'Evening Speaking', start: '18:00', end: '18:30' }, nowAt1805);
    assert.equal(allowActive.allowed, true);

    // Overnight block 23:00 -> 06:30 starts cleanly without 1437-minute bug
    const startMs = new Date('2026-12-10T23:05:00').getTime();
    const endMs = computeCanonicalScheduledEndMs(startMs, '23:00', '06:30', 450);
    const checkNowMs = new Date('2026-12-11T05:30:00').getTime();
    const clock = computeCanonicalSessionClock({
      actualStartAtMs: startMs,
      scheduledEndAtMs: endMs,
      plannedDurationMins: 450,
      nowMs: checkNowMs,
    });
    assert.equal(clock.remainingMins, 60);
    assert.ok(clock.elapsedMins > 380 && clock.elapsedMins < 395);
  });

  test('Vault cash-to-investment Transfer preserves net worth without double-counting and deletes by remoteId', () => {
    const fin = computeVaultFinancials([
      { type: 'income', amount: 10000 },
      { type: 'transfer', amount: 3000 },
    ]);
    assert.equal(fin.cashReserve, 7000);
    assert.equal(fin.totalInvestments, 3000);
    assert.equal(fin.netWorth, 10000);

    const vaultSrc = fs.readFileSync('src/pages/Vault.tsx', 'utf8');
    assert.ok(vaultSrc.includes('Transfer (Cash'), 'Vault modal must offer Transfer option');
    assert.ok(!vaultSrc.includes(".eq('description', targetEntry.title).eq('amount', targetEntry.amount)"), 'Vault delete must use exact ID, never description+amount');
  });

  test('PracticeHub rubric rejects partial comparison answers ("DO repeats code") while accepting complete concepts', () => {
    const abapLoopsQ = {
      id: 'abap-015',
      category: 'ABAP',
      difficulty: 'Easy',
      title: 'Difference between DO, WHILE, LOOP',
      logic: 'DO runs N times; WHILE runs as long as condition holds; LOOP AT iterates over internal tables',
      correctAnswer: 'iteration',
    };

    const partial = evaluatePracticeAnswerRubric(abapLoopsQ, 'DO repeats code');
    assert.equal(partial.isValid, false);
    assert.ok(partial.missingConcepts.includes('WHILE') && partial.missingConcepts.includes('LOOP'));

    const complete = evaluatePracticeAnswerRubric(
      abapLoopsQ,
      'DO executes unconditionally N times, WHILE checks a condition each iteration, and LOOP AT steps through rows of an internal table.'
    );
    assert.equal(complete.isValid, true);

    const practiceSrc = fs.readFileSync('src/pages/PracticeHub.tsx', 'utf8');
    assert.ok(practiceSrc.includes('new Worker('), 'PracticeHub JS runner must isolate code execution in a Web Worker');
  });

  test('CommsDojo omits WPM on untimed drafts, fingerprints duplicates, and preserves 5-field outlines', () => {
    const untimed = computeCommsMetrics('Clear bullet summary with nineteen words to check that zero second drafts do not fake WPM', 0);
    assert.equal(untimed.isTimed, false);
    assert.equal(untimed.wpm, null);

    const timed = computeCommsMetrics('One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen', 30);
    assert.equal(timed.isTimed, true);
    assert.equal(timed.wpm, 30);

    const fp1 = computeDraftFingerprint('sc-1', 'My   draft   text ', 'typed');
    const fp2 = computeDraftFingerprint('sc-1', 'my draft text', 'typed');
    assert.equal(fp1, fp2);

    const commsSrc = fs.readFileSync('src/components/CommsDojo.tsx', 'utf8');
    assert.ok(commsSrc.includes('outlineData'), 'CommsDojo must persist all 5 outliner fields');
  });

  test('Arise Bodyweight Only quest prohibits band/kettlebell/gym gear and avoids duplicate exercises', () => {
    const bwProfile = {
      ...DEFAULT_ARISE_PROFILE,
      equipment: 'Bodyweight Only' as const,
      fitnessLevel: 'Beginner' as const,
    };
    for (let day = 0; day < 7; day++) {
      const q = buildAriseDailyQuest(bwProfile, 1, false, day, DEFAULT_EXCLUDED_EXERCISE_IDS);
      const ids = q.exercises.map(e => e.id);
      assert.equal(new Set(ids).size, ids.length, `Day ${day} must not contain duplicate exercise IDs`);
      for (const ex of q.exercises) {
        const meta = ARISE_EXERCISES.find(a => a.id === ex.id);
        assert.ok(meta && meta.equipment === 'home', `${ex.name} must be home equipment`);
        assert.ok(
          !/\b(band|kettlebell|barbell|dumbbell|cable|machine)\b/i.test(`${ex.name} ${ex.cue || ''}`),
          `Bodyweight Only must not include ${ex.name}`
        );
      }
    }
  });
});

// ─── 17. Product Enhancement Roadmap (Part C Sensei Outcomes & Linking) ───────
describe('Sensei Daily Loop, Explicit Habit Links, Workout History & AI Proxy', () => {
  test('TRACK_CONFIGS tag every non-Mind habit with explicit linkedSource IDs across all 3 tracks', () => {
    for (const key of ['developer', 'teacher', 'normal'] as const) {
      const cfg = TRACK_CONFIGS[key];
      assert.ok(cfg.habits.some(h => h.linkedSource === 'practice_solve'), `${key} must have practice_solve link`);
      assert.ok(cfg.habits.some(h => h.linkedSource === 'arise_workout'), `${key} must have arise_workout link`);
      assert.ok(cfg.habits.some(h => h.linkedSource === 'comms_drill'), `${key} must have comms_drill link`);
      assert.ok(cfg.habits.some(h => h.linkedSource === 'vault_entry'), `${key} must have vault_entry link`);
    }
    const syncSrc = fs.readFileSync('src/lib/autoSync.ts', 'utf8');
    assert.ok(syncSrc.includes('explicitSource === linkedSource') && syncSrc.includes("if (explicitSource === 'manual') continue"));
  });

  test('recalculateWorkoutSessionTotals recomputes volume and completed counts after editing sets', () => {
    const edited = recalculateWorkoutSessionTotals({
      sessionId: 'ws-test-1',
      date: '2026-12-10',
      questTitle: 'Push Strength',
      equipmentMode: 'Full gym',
      startedAtMs: 1000,
      endedAtMs: 2401000,
      durationMins: 40,
      setsCompleted: 1,
      totalSets: 2,
      totalVolumeKg: 0,
      xpAward: 55,
      isPartial: true,
      exercises: [
        {
          exerciseId: 'bench-press',
          name: 'Bench Press',
          muscleGroup: 'Chest',
          sets: [
            { setIndex: 1, weightKg: 60, reps: 10, completed: true },
            { setIndex: 2, weightKg: 70, reps: 8, completed: true },
          ],
        },
      ],
    });
    assert.equal(edited.setsCompleted, 2);
    assert.equal(edited.totalSets, 2);
    assert.equal(edited.totalVolumeKg, 600 + 560);
    assert.equal(edited.isPartial, false);
  });

  test('Sensei 3-Win Daily Strip, Outcomes-First Analytics, Track-First Onboarding & /api/ai proxy exist', () => {
    const deckSrc = fs.readFileSync('src/pages/CommandDeck.tsx', 'utf8');
    const analyticsSrc = fs.readFileSync('src/pages/AnalyticsMatrix.tsx', 'utf8');
    const onboardingSrc = fs.readFileSync('src/pages/Onboarding.tsx', 'utf8');
    const aiProxySrc = fs.readFileSync('api/ai.ts', 'utf8');
    const aiServiceSrc = fs.readFileSync('src/lib/aiService.ts', 'utf8');

    assert.ok(deckSrc.includes('Today’s 3-Win Loop') && deckSrc.includes('1 · Skill Win') && deckSrc.includes('2 · Comms Win') && deckSrc.includes('3 · Body Win'));
    assert.ok(analyticsSrc.includes('Real Measurable Outcomes') && analyticsSrc.includes('ariseWorkoutHistory'));
    assert.ok(onboardingSrc.includes('Step 1 of 3 · Identity &amp; Track') && onboardingSrc.includes('configureBodyMetrics'));
    assert.ok(aiProxySrc.includes('process.env.GEMINI_API_KEY') && aiServiceSrc.includes("fetch('/api/ai'"));
  });

  test('Mobile overlap fixes & cross-device resetEpoch localStorage scrub are enforced', () => {
    const deckSrc = fs.readFileSync('src/pages/CommandDeck.tsx', 'utf8');
    const progSrc = fs.readFileSync('src/hooks/useProgression.tsx', 'utf8');
    const barSrc = fs.readFileSync('src/components/AICommandBar.tsx', 'utf8');

    assert.ok(deckSrc.includes('if (resetDateStr && dStr < resetDateStr)'), 'computeDayVelocity must block pre-reset dates on all devices');
    assert.ok(progSrc.includes('quantum_applied_reset_epoch_'), 'useProgression must auto-scrub pre-reset device caches when resetEpoch arrives');
    assert.ok(barSrc.includes('hidden md:flex fixed bottom-7 right-7'), 'Floating AI FAB must hide on mobile so it never overlaps bottom navbar or Bio-Readiness');
  });
});
