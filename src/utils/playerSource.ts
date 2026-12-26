import {
  extractYouTubeId,
  type StreamQualityOption,
} from './crypto';
import type { LectureItem } from './formatters';

export type PlayerSourceMode = 'direct' | 'youtube-inapp';

/**
 * Resolves the primary/backup YouTube Video ID from any LectureItem link fields.
 */
export function resolveLectureYouTubeId(lec?: Partial<LectureItem> | null): string | null {
  if (!lec) return null;
  const id =
    lec.youtubeId ||
    extractYouTubeId(lec.videoLink) ||
    extractYouTubeId(lec.videoLink2) ||
    extractYouTubeId(lec.file_link);
  return id || null;
}

/**
 * Determines which player engine should start automatically for a lecture:
 * - Primary YouTube lectures (`videoLink` is a YouTube URL, or only YouTube is available)
 *   automatically open directly in `'youtube-inapp'` (Original YouTube Player).
 * - Primary Server lectures (`videoLink` is MP4/HLS or Sachin Academy `download_links` /
 *   `livestream_links` / `file_link` are present without a YouTube primary URL)
 *   automatically open in `'direct'` (Server Player).
 */
export function determineInitialPlayerSource(
  lecture: Partial<LectureItem> | null | undefined,
  qualities: StreamQualityOption[],
  ytId: string | null
): PlayerSourceMode {
  const primaryVideoIsYouTube = Boolean(extractYouTubeId(lecture?.videoLink));

  if (primaryVideoIsYouTube && ytId) {
    return 'youtube-inapp';
  }

  if (qualities.length > 0) {
    return 'direct';
  }

  if (ytId) {
    return 'youtube-inapp';
  }

  return 'direct';
}

/**
 * Returns true if toggling between proxiedUrl and direct url actually tries a different URL
 * for at least one candidate stream in the active mode (HLS vs MP4).
 */
export function hasDistinctAlternateRoute(
  qualities: StreamQualityOption[],
  preferM3u8: boolean
): boolean {
  const subset = preferM3u8 ? qualities.filter((q) => q.isM3u8) : qualities.filter((q) => !q.isM3u8);
  const candidates = subset.length > 0 ? subset : qualities;
  return candidates.some((q) => q.proxiedUrl !== q.url);
}

/**
 * Compares two extracted quality lists by content so re-fetching identical stream details
 * does not tear down and restart an already-playing HLS/MP4 stream.
 */
export function areQualitiesEqual(
  a: StreamQualityOption[],
  b: StreamQualityOption[]
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].label !== b[i].label ||
      a[i].url !== b[i].url ||
      a[i].proxiedUrl !== b[i].proxiedUrl ||
      a[i].isM3u8 !== b[i].isM3u8
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true for permanent/non-transient client/CDN denial statuses (401/403/404/410/451)
 * so HLS does not stall for 20+ seconds retrying unreachable Akamai/CDN URLs.
 */
export function shouldFailFastHttpStatus(statusCode?: number | null): boolean {
  if (typeof statusCode !== 'number' || !Number.isFinite(statusCode)) return false;
  return statusCode === 401 || statusCode === 403 || statusCode === 404 || statusCode === 410 || statusCode === 451;
}
