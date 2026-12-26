import { extractYouTubeId } from './crypto.ts';
import {
  normalizeItemsArray,
  type StudyRoomFolderRecord,
} from './sahukgsSync.ts';
import {
  unwrapPdfWrapperUrl,
  type SanitizedStudyRoomItem,
} from './linkSanitizer.ts';

export type UrlKind = 'youtube-unlisted' | 'direct-server' | 'pdf' | 'invalid';

export interface SavedVaultFolderRecord extends StudyRoomFolderRecord {
  items: SanitizedStudyRoomItem[];
}

export interface SavedVaultStore {
  updatedAt: string;
  independentMode: boolean;
  folders: Record<string, SavedVaultFolderRecord>;
}

export function classifyInputUrl(rawUrl?: string | null): UrlKind {
  if (!rawUrl || typeof rawUrl !== 'string') return 'invalid';
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'invalid';
  if (extractYouTubeId(trimmed)) return 'youtube-unlisted';
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return 'invalid';
  }
  const clean = unwrapPdfWrapperUrl(trimmed).toLowerCase();
  if (clean.includes('.pdf') || clean.includes('/view-pdf')) {
    return 'pdf';
  }
  return 'direct-server';
}

export interface BuildSavedItemInput {
  name: string;
  type?: 'video' | 'note';
  videoLink?: string;
  videoLink2?: string;
  pdfLink?: string;
}

/**
 * Normalizes a user-saved lecture or note into clean StudyRoomItem structure:
 * - Unlisted / Public YouTube URLs are stored in `videoLink`
 * - Direct Server (.m3u8 / .mp4) URLs go into `videoLink2` (if YouTube exists) or `videoLink` (if server-only)
 * - PDF links have any sahukgs wrapper removed
 * - Tagged `customSaved: true` so independent links are permanently preserved
 */
export function buildSavedVaultItem(
  input: BuildSavedItemInput
): SanitizedStudyRoomItem | null {
  const cleanName = String(input.name || '').trim();
  if (!cleanName) return null;

  const rawCandidates = [input.videoLink, input.videoLink2]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);

  let ytUrl = '';
  let directServerUrl = '';

  for (const cand of rawCandidates) {
    const kind = classifyInputUrl(cand);
    if (kind === 'youtube-unlisted') {
      if (!ytUrl) ytUrl = cand;
    } else if (kind === 'direct-server') {
      if (!directServerUrl) directServerUrl = cand;
    }
  }

  let cleanPdf = unwrapPdfWrapperUrl(input.pdfLink || '');
  if (
    !cleanPdf &&
    rawCandidates.length === 1 &&
    classifyInputUrl(rawCandidates[0]) === 'pdf'
  ) {
    cleanPdf = unwrapPdfWrapperUrl(rawCandidates[0]);
  }

  const hasVideo = Boolean(ytUrl || directServerUrl);
  if (!hasVideo && !cleanPdf) return null;

  const isNote = input.type === 'note' || !hasVideo;
  const now = Date.now();

  return {
    kgsId: `saved_${now}_${Math.floor(Math.random() * 100000)}`,
    name: cleanName,
    type: isNote ? 'note' : 'video',
    videoLink: isNote ? '' : ytUrl || directServerUrl,
    videoLink2: isNote ? '' : ytUrl && directServerUrl ? directServerUrl : '',
    pdfLink: cleanPdf,
    uploadedAt: now,
    publishedAt: new Date(now).toISOString(),
    customSaved: true,
    ...(directServerUrl ? { directServer: true } : {}),
  };
}

/**
 * Parses bulk lines pasted by the user into independent lecture items.
 * Supports formats per line:
 *  - `Title | URL`
 *  - `Title | PrimaryURL | ServerOrPdfURL | PdfURL`
 *  - `https://youtu.be/...` or `https://server.com/lec.m3u8` (auto-titled `Lecture N`)
 */
export function parseBulkLinksInput(
  rawText: string,
  titlePrefix = 'Lecture'
): SanitizedStudyRoomItem[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: SanitizedStudyRoomItem[] = [];
  let autoIndex = 1;
  const urlRegex = /https?:\/\/[^\s|]+/gi;

  for (const line of lines) {
    const matches = Array.from(line.matchAll(urlRegex));
    if (matches.length === 0) continue;

    const firstUrlIndex = matches[0].index ?? 0;
    const rawTitle = line
      .slice(0, firstUrlIndex)
      .replace(/[\s|,-]+$/, '')
      .trim();

    let yt = '';
    let srv = '';
    let pdf = '';

    for (const m of matches) {
      const u = m[0].trim();
      const k = classifyInputUrl(u);
      if (k === 'youtube-unlisted' && !yt) yt = u;
      else if (k === 'direct-server' && !srv) srv = u;
      else if (k === 'pdf' && !pdf) pdf = u;
    }

    const fallbackTitle =
      !yt && !srv && pdf ? `PDF Note ${autoIndex}` : `${titlePrefix} ${autoIndex}`;

    const item = buildSavedVaultItem({
      name: rawTitle || fallbackTitle,
      type: yt || srv ? 'video' : 'note',
      videoLink: yt || srv,
      videoLink2: yt && srv ? srv : '',
      pdfLink: pdf,
    });
    if (item) {
      items.push(item);
      autoIndex++;
    }
  }

  return items;
}

export interface VaultHealthSummary {
  totalFolders: number;
  totalItems: number;
  workingYoutubeVideos: number;
  workingDirectServerVideos: number;
  totalNotesAndPdfs: number;
  customSavedCount: number;
  sahukgsDependencies: number;
}

export function computeVaultHealthSummary(
  structuredLessons: Record<string, StudyRoomFolderRecord>,
  archivedLessons: Record<string, StudyRoomFolderRecord> = {}
): VaultHealthSummary {
  let totalFolders = 0;
  let totalItems = 0;
  let workingYoutubeVideos = 0;
  let workingDirectServerVideos = 0;
  let totalNotesAndPdfs = 0;
  let customSavedCount = 0;
  let sahukgsDependencies = 0;

  for (const map of [structuredLessons || {}, archivedLessons || {}]) {
    for (const folder of Object.values(map)) {
      if (!folder) continue;
      totalFolders++;
      const items = normalizeItemsArray(folder.items) as SanitizedStudyRoomItem[];
      for (const it of items) {
        totalItems++;
        if (it.customSaved) customSavedCount++;
        const v1 = (it.videoLink || '').trim();
        const v2 = (it.videoLink2 || '').trim();
        const hasYt = Boolean(extractYouTubeId(v1) || extractYouTubeId(v2));
        const hasDirect = Boolean(
          (v1 && !extractYouTubeId(v1)) || (v2 && !extractYouTubeId(v2))
        );
        if (it.type !== 'note') {
          if (hasYt) workingYoutubeVideos++;
          else if (hasDirect) workingDirectServerVideos++;
        }
        if (it.type === 'note' || it.pdfLink) {
          totalNotesAndPdfs++;
        }
        if (
          v1.includes('sahukgs') ||
          v2.includes('sahukgs') ||
          (it.pdfLink || '').includes('sahukgs')
        ) {
          sahukgsDependencies++;
        }
      }
    }
  }

  return {
    totalFolders,
    totalItems,
    workingYoutubeVideos,
    workingDirectServerVideos,
    totalNotesAndPdfs,
    customSavedCount,
    sahukgsDependencies,
  };
}
