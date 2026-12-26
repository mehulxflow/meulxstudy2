import { extractYouTubeId } from './crypto.ts';
import {
  normalizeItemsArray,
  type StudyRoomFolderRecord,
  type StudyRoomItem,
} from './sahukgsSync.ts';

/**
 * Verified HTTP 403 Private / Unavailable YouTube video IDs from live oEmbed audit.
 */
export const KNOWN_DEAD_YOUTUBE_IDS = new Set<string>([
  'GJbZPmeV-XM',
  'n_x-brNWKx0',
  'Sf43E_QOJ7s',
  'S2Zy0loAzO8',
  'n4z2xwSA-7Q',
  'NV1XsmoHgFE',
  'TBC-T8M6Y0M',
  'K-V3ceeHxyo',
  'Qynczl2Ckjo',
  'C8_Gc4Ve7ZU',
  'smyeuhfykQM',
  'ai7js6noNwM',
  'RHAnlCtq4wY',
]);

export interface SanitizedStudyRoomItem extends StudyRoomItem {
  customSaved?: boolean;
  directServer?: boolean;
}

/**
 * Strips `sahukgs.com/view-pdf?url=...` or `sahukgs.vercel.app/view-pdf?url=...` wrappers
 * so PDFs point straight to their direct CDN URL with zero dependency on sahukgs.com.
 */
export function unwrapPdfWrapperUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  if (
    trimmed.includes('sahukgs') &&
    (trimmed.includes('?url=') || trimmed.includes('&url=') || trimmed.includes('?file='))
  ) {
    try {
      const parsed = new URL(trimmed);
      const inner = parsed.searchParams.get('url') || parsed.searchParams.get('file');
      if (inner) return decodeURIComponent(inner).trim();
    } catch {
      const m = trimmed.match(/[?&](?:url|file)=([^&]+)/);
      if (m && m[1]) {
        try {
          return decodeURIComponent(m[1]).trim();
        } catch {
          return m[1].trim();
        }
      }
    }
  }

  return trimmed;
}

/**
 * Detects dead KGS/PWThor CDN server video URLs verified to fail (HTTP 403 / 404 / dead domain).
 * Preserves live third-party user-saved direct server URLs cleanly.
 */
export function isKnownDeadKgsServerUrl(
  rawUrl?: string | null,
  extraDeadUrls?: Set<string>
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (extraDeadUrls?.has(trimmed)) return true;
  if (extractYouTubeId(trimmed)) return false;

  const lower = trimmed.toLowerCase();
  if (lower.includes('khansirvod2.pc.cdn.bitgravity.com')) return true;
  if (lower.includes('stream.kgs.live')) return true;
  if (lower.includes('kgs-v1.akamaized.net')) return true;
  if (lower.includes('kgs.akamaized.net')) return true;
  if (lower.includes('kgs-new-v1.akamaized.net') && !lower.includes('.pdf')) return true;
  if (
    lower.includes('kgs-v2.akamaized.net') &&
    (lower.includes('.m3u8') ||
      lower.includes('.mp4') ||
      lower.includes('.ts') ||
      lower.includes('/kv3/') ||
      lower.includes('/320p/'))
  ) {
    return true;
  }
  if (lower.includes('commondatastorage.googleapis.com') && lower.includes('kgs')) {
    return true;
  }

  return false;
}

/**
 * Detects dead KGS PDF hosts verified to return HTTP 403 Access Denied.
 */
export function isKnownDeadPdfUrl(
  rawUrl?: string | null,
  extraDeadUrls?: Set<string>
): boolean {
  const clean = unwrapPdfWrapperUrl(rawUrl);
  if (!clean) return false;
  if (extraDeadUrls?.has(clean) || (rawUrl && extraDeadUrls?.has(rawUrl.trim()))) {
    return true;
  }
  const lower = clean.toLowerCase();
  if (lower.includes('kgs-new-v1.akamaized.net')) return true;
  if (lower.includes('kgs.nyc3.digitaloceanspaces.com')) return true;
  // Unwrapped placeholder dummy pdf isn't dead technically, leave valid external URLs untouched
  return false;
}

export interface SanitizeItemOptions {
  deadYtIds?: Set<string>;
  deadUrls?: Set<string>;
  preserveCustomServerUrls?: boolean;
}

export interface SanitizeItemResult {
  item: SanitizedStudyRoomItem | null;
  removedDeadVideoLinks: number;
  removedDeadPdf: boolean;
  unwrappedPdf: boolean;
  convertedToNote: boolean;
}

function isUrlAllowedVideo(
  rawUrl: string | undefined,
  deadYtIds: Set<string>,
  deadUrls: Set<string>,
  skipKgsServerCheck: boolean
): { valid: boolean; cleanUrl: string; ytId: string | null } {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return { valid: false, cleanUrl: '', ytId: null };

  if (deadUrls.has(trimmed)) {
    return { valid: false, cleanUrl: '', ytId: null };
  }

  const ytId = extractYouTubeId(trimmed);
  if (ytId) {
    if (deadYtIds.has(ytId)) {
      return { valid: false, cleanUrl: '', ytId: null };
    }
    return { valid: true, cleanUrl: trimmed, ytId };
  }

  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return { valid: false, cleanUrl: '', ytId: null };
  }

  if (!skipKgsServerCheck && isKnownDeadKgsServerUrl(trimmed, deadUrls)) {
    return { valid: false, cleanUrl: '', ytId: null };
  }

  return { valid: true, cleanUrl: trimmed, ytId: null };
}

/**
 * Cleans non-working video/PDF links from a StudyRoomItem, unwraps sahukgs wrappers,
 * converts video-less items with valid PDFs into `note`, and drops completely dead items.
 */
export function sanitizeStudyRoomItem(
  rawItem: SanitizedStudyRoomItem,
  options: SanitizeItemOptions = {}
): SanitizeItemResult {
  const deadYtIds = options.deadYtIds || KNOWN_DEAD_YOUTUBE_IDS;
  const deadUrls = options.deadUrls || new Set<string>();
  const skipKgsServerCheck = Boolean(
    rawItem.customSaved && options.preserveCustomServerUrls !== false
  );

  let removedDeadVideoLinks = 0;

  const v1Raw = typeof rawItem.videoLink === 'string' ? rawItem.videoLink.trim() : '';
  const v2Raw = typeof rawItem.videoLink2 === 'string' ? rawItem.videoLink2.trim() : '';

  const c1 = isUrlAllowedVideo(v1Raw, deadYtIds, deadUrls, skipKgsServerCheck);
  const c2 = isUrlAllowedVideo(v2Raw, deadYtIds, deadUrls, skipKgsServerCheck);

  if (v1Raw && !c1.valid) removedDeadVideoLinks++;
  if (v2Raw && !c2.valid) removedDeadVideoLinks++;

  let nextVideo1 = '';
  let nextVideo2 = '';

  const validCandidates = [c1, c2].filter((c) => c.valid);
  // Put YouTube primary in videoLink, Direct Server stream in videoLink2 (or primary videoLink if alone)
  const ytCandidate = validCandidates.find((c) => c.ytId);
  const serverCandidate = validCandidates.find((c) => !c.ytId);

  if (ytCandidate && serverCandidate) {
    nextVideo1 = ytCandidate.cleanUrl;
    nextVideo2 = serverCandidate.cleanUrl;
  } else if (ytCandidate) {
    nextVideo1 = ytCandidate.cleanUrl;
  } else if (serverCandidate) {
    // If single remaining route is a direct stream (not YouTube), keep it accessible as primary videoLink
    nextVideo1 = serverCandidate.cleanUrl;
  }

  const rawPdf = typeof rawItem.pdfLink === 'string' ? rawItem.pdfLink.trim() : '';
  const unwrappedPdfUrl = unwrapPdfWrapperUrl(rawPdf);
  const unwrappedPdf = Boolean(rawPdf && unwrappedPdfUrl !== rawPdf);

  let nextPdf = '';
  let removedDeadPdf = false;
  if (unwrappedPdfUrl) {
    if (isKnownDeadPdfUrl(unwrappedPdfUrl, deadUrls)) {
      removedDeadPdf = true;
    } else {
      nextPdf = unwrappedPdfUrl;
    }
  }

  const hasVideo = Boolean(nextVideo1 || nextVideo2);
  const hasPdf = Boolean(nextPdf);

  if (!hasVideo && !hasPdf) {
    return {
      item: null,
      removedDeadVideoLinks,
      removedDeadPdf,
      unwrappedPdf,
      convertedToNote: false,
    };
  }

  let nextType: 'video' | 'note' = rawItem.type === 'note' ? 'note' : 'video';
  let convertedToNote = false;
  if (!hasVideo && hasPdf && nextType !== 'note') {
    nextType = 'note';
    convertedToNote = true;
  }

  // If marked as note, ensure stray empty video fields stay empty
  if (nextType === 'note') {
    nextVideo1 = '';
    nextVideo2 = '';
  }

  return {
    item: {
      ...rawItem,
      type: nextType,
      videoLink: nextVideo1,
      videoLink2: nextVideo2,
      pdfLink: nextPdf,
    },
    removedDeadVideoLinks,
    removedDeadPdf,
    unwrappedPdf,
    convertedToNote,
  };
}

export interface SanitizeFolderStats {
  totalBefore: number;
  totalAfter: number;
  removedItems: number;
  removedFolders: number;
  removedDeadVideoLinks: number;
  removedDeadPdfs: number;
  unwrappedPdfs: number;
  convertedToNotes: number;
}

export function sanitizeStudyRoomFolderRecord(
  folder: StudyRoomFolderRecord,
  options: SanitizeItemOptions = {}
): { folder: StudyRoomFolderRecord | null; stats: Omit<SanitizeFolderStats, 'removedFolders'> } {
  const items = normalizeItemsArray(folder?.items) as SanitizedStudyRoomItem[];
  const sanitizedItems: SanitizedStudyRoomItem[] = [];
  let removedItems = 0;
  let removedDeadVideoLinks = 0;
  let removedDeadPdfs = 0;
  let unwrappedPdfs = 0;
  let convertedToNotes = 0;

  for (const it of items) {
    const res = sanitizeStudyRoomItem(it, options);
    removedDeadVideoLinks += res.removedDeadVideoLinks;
    if (res.removedDeadPdf) removedDeadPdfs++;
    if (res.unwrappedPdf) unwrappedPdfs++;
    if (res.convertedToNote) convertedToNotes++;
    if (res.item) {
      sanitizedItems.push(res.item);
    } else {
      removedItems++;
    }
  }

  const stats = {
    totalBefore: items.length,
    totalAfter: sanitizedItems.length,
    removedItems,
    removedDeadVideoLinks,
    removedDeadPdfs,
    unwrappedPdfs,
    convertedToNotes,
  };

  if (sanitizedItems.length === 0) {
    return { folder: null, stats };
  }

  return {
    folder: {
      ...folder,
      items: sanitizedItems,
    },
    stats,
  };
}

export function sanitizeStudyRoomFolderMap(
  recordMap: Record<string, StudyRoomFolderRecord>,
  options: SanitizeItemOptions = {}
): {
  sanitizedMap: Record<string, StudyRoomFolderRecord>;
  stats: SanitizeFolderStats;
} {
  const sanitizedMap: Record<string, StudyRoomFolderRecord> = {};
  const totalStats: SanitizeFolderStats = {
    totalBefore: 0,
    totalAfter: 0,
    removedItems: 0,
    removedFolders: 0,
    removedDeadVideoLinks: 0,
    removedDeadPdfs: 0,
    unwrappedPdfs: 0,
    convertedToNotes: 0,
  };

  for (const [folderKey, folder] of Object.entries(recordMap || {})) {
    if (!folder) continue;
    const { folder: cleanFolder, stats } = sanitizeStudyRoomFolderRecord(folder, options);
    totalStats.totalBefore += stats.totalBefore;
    totalStats.totalAfter += stats.totalAfter;
    totalStats.removedItems += stats.removedItems;
    totalStats.removedDeadVideoLinks += stats.removedDeadVideoLinks;
    totalStats.removedDeadPdfs += stats.removedDeadPdfs;
    totalStats.unwrappedPdfs += stats.unwrappedPdfs;
    totalStats.convertedToNotes += stats.convertedToNotes;

    if (cleanFolder) {
      sanitizedMap[folderKey] = cleanFolder;
    } else {
      totalStats.removedFolders++;
    }
  }

  return { sanitizedMap, stats: totalStats };
}
