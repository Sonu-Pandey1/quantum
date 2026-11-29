import { getLocalDateString } from './utils';

export type VideoCategory = 'Discipline' | 'Mindset' | 'Focus' | 'Stoic' | 'Execution';
export type VideoPlatform = 'youtube' | 'instagram' | 'facebook';

export interface MotivationalVideo {
  id: string;
  platform: VideoPlatform;
  mediaId: string;
  youtubeId?: string; // backwards compatibility
  title: string;
  category: VideoCategory;
  url: string;
  notes?: string;
  addedAt: string;
  watched?: boolean;
  xpDeducted?: boolean; // True when -15 XP cost has been applied for view/scroll
  xpClaimed?: boolean;  // Backwards compatibility
}

export const DEFAULT_MOTIVATIONAL_VIDEOS: MotivationalVideo[] = [
  {
    id: 'mv-1',
    platform: 'youtube',
    mediaId: 'mgmVOuLgFB0',
    youtubeId: 'mgmVOuLgFB0',
    title: 'Why Do We Fall - Iconic Motivation & Resilience',
    category: 'Mindset',
    url: 'https://www.youtube.com/watch?v=mgmVOuLgFB0',
    addedAt: '2026-10-17T00:00:00.000Z',
    watched: false,
    xpDeducted: false,
  },
  {
    id: 'mv-2',
    platform: 'youtube',
    mediaId: 'wnHW6o8WMas',
    youtubeId: 'wnHW6o8WMas',
    title: 'Steve Jobs - Stay Hungry, Stay Foolish (Stanford Address)',
    category: 'Mindset',
    url: 'https://www.youtube.com/watch?v=wnHW6o8WMas',
    addedAt: '2026-10-17T00:00:00.000Z',
    watched: false,
    xpDeducted: false,
  },
  {
    id: 'mv-3',
    platform: 'youtube',
    mediaId: '26U_seo0a1g',
    youtubeId: '26U_seo0a1g',
    title: 'Arnold Schwarzenegger - The 6 Rules of Unstoppable Success',
    category: 'Discipline',
    url: 'https://www.youtube.com/watch?v=26U_seo0a1g',
    addedAt: '2026-10-17T00:00:00.000Z',
    watched: false,
    xpDeducted: false,
  },
  {
    id: 'mv-4',
    platform: 'youtube',
    mediaId: 'tbnzAVRZ9Xc',
    youtubeId: 'tbnzAVRZ9Xc',
    title: 'Kobe Bryant - The Mamba Mentality & Relentless Work Ethic',
    category: 'Execution',
    url: 'https://www.youtube.com/watch?v=tbnzAVRZ9Xc',
    addedAt: '2026-10-17T00:00:00.000Z',
    watched: false,
    xpDeducted: false,
  },
  {
    id: 'mv-5',
    platform: 'youtube',
    mediaId: 'b1nPFfioz_w',
    youtubeId: 'b1nPFfioz_w',
    title: 'Marcus Aurelius - Stoic Mindset When Life Gets Hard',
    category: 'Stoic',
    url: 'https://www.youtube.com/watch?v=b1nPFfioz_w',
    addedAt: '2026-10-17T00:00:00.000Z',
    watched: false,
    xpDeducted: false,
  },
];

export const DAILY_REELS_LIMIT = 10;
const VIDEOS_STORAGE_KEY = 'quantum_motivational_videos';

export interface ReelSpilloverPenalty {
  tier: 0 | 1 | 2 | 3;
  tierName: 'Safe Buffer' | 'Mild Spillover' | 'Moderate Binge' | 'Catastrophic Slump';
  penalties: Partial<Record<'Study' | 'Health' | 'Finance' | 'Mind', number>>;
  totalDeduction: number;
  interceptionWarning?: string;
}

/**
 * Calculates cross-pillar spillover penalties based on daily reel count.
 * - Reel 1-3 (Safe Free Buffer): 0 XP (Free daily quota - 0 XP deducted)
 * - Reel 4-6 (Tier 1 Spillover): Mind: 15, Study: 10 XP (total 25 XP)
 * - Reel 7-9 (Tier 2 Binge): Mind: 25, Study: 20, Health: 15 XP (total 60 XP)
 * - Reel 10+ (Tier 3 Dopamine Trap): Mind: 40, Study: 30, Health: 25, Finance: 20 XP (total 115 XP)
 */
export function calculateReelSpillover(viewedCount: number): ReelSpilloverPenalty {
  if (viewedCount <= 3) {
    return {
      tier: 0,
      tierName: 'Safe Buffer',
      penalties: {},
      totalDeduction: 0,
      interceptionWarning: `Safe Educational Buffer: Free daily reel (${viewedCount}/3). 0 XP deducted.`,
    };
  }
  if (viewedCount <= 6) {
    return {
      tier: 1,
      tierName: 'Mild Spillover',
      penalties: { Mind: 15, Study: 10 },
      totalDeduction: 25,
      interceptionWarning: 'Dopamine baseline spiking. Working memory focus depleted (-15 Mind, -10 Study).',
    };
  }
  if (viewedCount <= 9) {
    return {
      tier: 2,
      tierName: 'Moderate Binge',
      penalties: { Mind: 25, Study: 20, Health: 15 },
      totalDeduction: 60,
      interceptionWarning: 'Moderate Binge Alert! Sedentary posture and blue light are draining physical energy and sleep readiness (-25 Mind, -20 Study, -15 Health).',
    };
  }
  return {
    tier: 3,
    tierName: 'Catastrophic Slump',
    penalties: { Mind: 40, Study: 30, Health: 25, Finance: 20 },
    totalDeduction: 115,
    interceptionWarning: 'Critical Dopamine Trap: High-value career execution hours sacrificed to passive media consumption (-40 Mind, -30 Study, -25 Health, -20 Finance).',
  };
}

/**
 * Returns today's local date string YYYY-MM-DD
 */
export function getTodayDateString(): string {
  return getLocalDateString();
}

/**
 * Key for tracking viewed reel IDs on a given day
 */
export function getDailyReelsViewsKey(userId?: string, dateStr?: string): string {
  const today = dateStr || getTodayDateString();
  const uid = userId || 'default';
  return `quantum_reels_daily_views_${uid}_${today}`;
}

/**
 * Retrieves the list of reel IDs viewed today by the user
 */
export function getDailyViewedReelIds(userId?: string, dateStr?: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const key = getDailyReelsViewsKey(userId, dateStr);
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

/**
 * Records a reel view for the daily quota.
 * Caps at DAILY_REELS_LIMIT (10 reels per day).
 */
export function recordDailyReelView(reelId: string, userId?: string): {
  allowed: boolean;
  viewedCount: number;
  limitReached: boolean;
  isFirstViewToday: boolean;
} {
  if (typeof window === 'undefined') {
    return { allowed: true, viewedCount: 1, limitReached: false, isFirstViewToday: true };
  }
  const key = getDailyReelsViewsKey(userId);
  const current = getDailyViewedReelIds(userId);

  if (current.includes(reelId)) {
    return {
      allowed: true,
      viewedCount: current.length,
      limitReached: current.length >= DAILY_REELS_LIMIT,
      isFirstViewToday: false,
    };
  }

  if (current.length >= DAILY_REELS_LIMIT) {
    return {
      allowed: false,
      viewedCount: current.length,
      limitReached: true,
      isFirstViewToday: false,
    };
  }

  const updated = [...current, reelId];
  try {
    localStorage.setItem(key, JSON.stringify(updated));
  } catch {}

  return {
    allowed: true,
    viewedCount: updated.length,
    limitReached: updated.length >= DAILY_REELS_LIMIT,
    isFirstViewToday: true,
  };
}

/**
 * Shuffles an array with Fisher-Yates algorithm for randomized opening feeds
 */
export function shuffleVideos<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return result;
}

/**
 * Extracts Instagram shortcode or Story ID from URLs like:
 * - https://www.instagram.com/stories/username/1234567890/
 * - https://www.instagram.com/reel/C7xY9ZaB.../
 * - https://www.instagram.com/p/C7xY9ZaB.../
 * - https://www.instagram.com/reels/C7xY9ZaB.../
 * - https://instagram.com/tv/C7xY9ZaB.../
 */
export function extractInstagramId(input: string): string | null {
  if (!input) return null;
  const clean = input.trim();

  // 1. Stories: e.g. instagram.com/stories/username/123456789... or instagram.com/stories/highlights/12345...
  const storyMatch = clean.match(/(?:instagram\.com\/stories\/(?:highlights\/)?)([\w.-]+)(?:\/([\w.-]+))?/i);
  if (storyMatch) {
    return storyMatch[2] || storyMatch[1];
  }

  // 2. Posts, Reels, TV: e.g. instagram.com/reel/C7xY9ZaB.../ or /p/ or /reels/
  const match = clean.match(/(?:instagram\.com\/(?:p|reel|reels|tv)\/)([\w-]+)/i);
  return match ? match[1] : null;
}

/**
 * Extracts the 11-character YouTube video ID from various link formats:
 * - https://www.youtube.com/watch?v=VIDEO_ID
 * - https://youtu.be/VIDEO_ID
 * - https://www.youtube.com/shorts/VIDEO_ID
 * - https://m.youtube.com/watch?v=VIDEO_ID
 * - Raw 11-char ID
 */
export function extractYoutubeId(input: string): string | null {
  if (!input) return null;
  const clean = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(clean)) return clean;

  const match = clean.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/i);
  return match ? match[1] : null;
}

/**
 * Extracts Facebook video / reel ID or clean identifier from formats like:
 * - https://www.facebook.com/reel/123456789012345
 * - https://facebook.com/reels/123456789012345/
 * - https://www.facebook.com/share/r/123456789/
 * - https://www.facebook.com/share/v/123456789/
 * - https://fb.watch/mXz810ZqY/
 * - https://www.facebook.com/watch/?v=123456789
 * - https://www.facebook.com/username/videos/123456789/
 * - https://www.facebook.com/video.php?v=123456789
 */
export function extractFacebookId(input: string): string | null {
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

/**
 * Returns a clean, canonical embed URL for Facebook video.php plugin
 * Removes tracking queries (e.g. mibextid, ref) and maps short links / reels to canonical facebook.com paths
 */
export function getFacebookEmbedUrl(rawUrl?: string, mediaId?: string): string {
  let canonical = '';
  const url = (rawUrl || '').trim();

  // If numeric ID, watch/?v= is universally accepted by Facebook video.php plugin for both videos and reels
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

/**
 * Parses multiple links pasted from WhatsApp, Notes, Instagram, Facebook, or text files.
 * Detects Instagram Reels/Posts, Facebook Reels/Videos, and YouTube videos/shorts.
 * Optionally applies a custom user-defined title or mood tag (e.g. "Sad", "Gym Beast", "Focus").
 */
export function parsePastedLinks(
  rawText: string, 
  defaultCategory: VideoCategory = 'Discipline',
  customTitle?: string
): Omit<MotivationalVideo, 'id'>[] {
  const chunks = rawText.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
  const results: Omit<MotivationalVideo, 'id'>[] = [];
  const seenKeys = new Set<string>();

  const trimmedTitle = customTitle?.trim();

  for (const chunk of chunks) {
    const urlMatch = chunk.match(/https?:\/\/[^\s,;]+/i);
    const rawUrl = urlMatch ? urlMatch[0] : chunk;

    // 1. Check Instagram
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
        youtubeId: igId,
        title: trimmedTitle 
          ? (chunks.length > 1 ? `${trimmedTitle} #${results.length + 1}` : trimmedTitle)
          : defaultTitle,
        category: defaultCategory,
        url: rawUrl.startsWith('http') ? rawUrl : (isStory ? `https://www.instagram.com/stories/${storyUser ? storyUser + '/' : ''}${igId}/` : `https://www.instagram.com/reel/${igId}/`),
        addedAt: new Date().toISOString(),
        watched: false,
        xpDeducted: false,
      });
      continue;
    }

    // 2. Check Facebook
    const fbId = extractFacebookId(chunk);
    if (fbId && !seenKeys.has(`fb-${fbId}`)) {
      seenKeys.add(`fb-${fbId}`);
      results.push({
        platform: 'facebook',
        mediaId: fbId,
        youtubeId: fbId,
        title: trimmedTitle
          ? (chunks.length > 1 ? `${trimmedTitle} #${results.length + 1}` : trimmedTitle)
          : `Facebook Reel (${fbId.slice(0, 8)})`,
        category: defaultCategory,
        url: rawUrl.startsWith('http') ? rawUrl : `https://www.facebook.com/reel/${fbId}/`,
        addedAt: new Date().toISOString(),
        watched: false,
        xpDeducted: false,
      });
      continue;
    }

    // 3. Check YouTube
    const yId = extractYoutubeId(chunk);
    if (yId && !seenKeys.has(`yt-${yId}`)) {
      seenKeys.add(`yt-${yId}`);
      results.push({
        platform: 'youtube',
        mediaId: yId,
        youtubeId: yId,
        title: trimmedTitle
          ? (chunks.length > 1 ? `${trimmedTitle} #${results.length + 1}` : trimmedTitle)
          : `Motivational Protocol (${yId.slice(0, 6)})`,
        category: defaultCategory,
        url: rawUrl.startsWith('http') ? rawUrl : `https://youtu.be/${yId}`,
        addedAt: new Date().toISOString(),
        watched: false,
        xpDeducted: false,
      });
    }
  }

  // If there was only 1 result matched and title has suffix, normalize to single title
  if (results.length === 1 && trimmedTitle) {
    results[0].title = trimmedTitle;
  }

  return results;
}

export function loadSavedVideos(settingsVideos?: MotivationalVideo[], uid?: string): MotivationalVideo[] {
  const normalize = (list: any[]): MotivationalVideo[] => {
    return list.map((item, idx) => ({
      ...item,
      platform: item.platform || (
        item.url?.includes('instagram.com') ? 'instagram' :
        (item.url?.includes('facebook.com') || item.url?.includes('fb.watch') || item.url?.includes('fb.com')) ? 'facebook' :
        'youtube'
      ),
      mediaId: item.mediaId || item.youtubeId || `media-${idx}`,
      xpDeducted: item.xpDeducted !== undefined ? item.xpDeducted : !!item.xpClaimed,
    }));
  };

  if (Array.isArray(settingsVideos) && settingsVideos.length > 0) {
    return normalize(settingsVideos);
  }

  if (typeof window !== 'undefined') {
    try {
      const scopedKey = uid ? `${VIDEOS_STORAGE_KEY}_${uid}` : VIDEOS_STORAGE_KEY;
      const raw = localStorage.getItem(scopedKey) || localStorage.getItem(VIDEOS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return normalize(parsed);
      }
    } catch {}
  }

  return DEFAULT_MOTIVATIONAL_VIDEOS;
}

export function saveStoredVideos(videos: MotivationalVideo[], uid?: string): void {
  if (typeof window !== 'undefined') {
    try {
      const scopedKey = uid ? `${VIDEOS_STORAGE_KEY}_${uid}` : VIDEOS_STORAGE_KEY;
      localStorage.setItem(scopedKey, JSON.stringify(videos));
      localStorage.setItem(VIDEOS_STORAGE_KEY, JSON.stringify(videos));
    } catch {}
  }
}
