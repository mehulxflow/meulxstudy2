import { extractYouTubeId } from './crypto.ts';

export interface StudyRoomItem {
  kgsId?: string | number;
  name: string;
  type: 'video' | 'note';
  videoLink?: string;
  videoLink2?: string;
  pdfLink?: string;
  publishedAt?: string;
  uploadedAt?: number;
  thumb?: string;
}

export interface SahukgsLessonItemRaw {
  id: number | string;
  name?: string;
  published_at?: string | null;
  thumb?: string | null;
  type?: string;
  video_url?: string | null;
  hd_video_url?: string | null;
  pdfs?: Array<{ title?: string; url?: string }> | null;
  lesson_id?: number | string;
  lesson?: { id?: number | string; name?: string } | null;
}

export interface SahukgsVideoDetailRaw {
  course_id?: number | string;
  hd_video_url?: string | null;
  video_url?: string | null;
  pdfs?: Array<{ title?: string; url?: string }> | null;
  type?: string;
}

export function normalizeItemName(name?: string | null): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function parseTimestampMs(raw?: string | number | null): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (!raw || typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  // Handle "2026-12-20 14:30:00" (IST from sahukgs today API) or ISO string
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? trimmed.replace(' ', 'T') + '+05:30'
    : trimmed;
  const parsed = Date.parse(isoCandidate);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toIsoStringSafe(raw?: string | number | null): string | undefined {
  const ms = parseTimestampMs(raw);
  if (!ms) return undefined;
  try {
    return new Date(ms).toISOString();
  } catch {
    return undefined;
  }
}

export function buildItemMatchKeys(item: {
  kgsId?: string | number;
  name?: string | null;
  type?: string;
}): { idKey: string | null; nameKey: string } {
  const itemType = item.type === 'note' ? 'note' : 'video';
  const idKey =
    item.kgsId !== undefined && item.kgsId !== null && String(item.kgsId).trim() !== ''
      ? `${itemType}:id:${String(item.kgsId).trim()}`
      : null;
  const nameKey = `${itemType}:name:${normalizeItemName(item.name)}`;
  return { idKey, nameKey };
}

export function hasPlayableOrDownloadableMedia(item?: Partial<StudyRoomItem> | null): boolean {
  if (!item) return false;
  if (item.type === 'note') {
    return Boolean(item.pdfLink && item.pdfLink.trim());
  }
  return Boolean(
    (item.videoLink && item.videoLink.trim()) ||
      (item.videoLink2 && item.videoLink2.trim()) ||
      (item.pdfLink && item.pdfLink.trim())
  );
}

/**
 * Determines whether we need to call `/api/video/:id` on sahukgs.com for a given item.
 * Skips redundant API calls for already-resolved items, while re-checking newly added
 * items or scheduled/upcoming items whose video/PDF links were empty previously.
 */
export function needsVideoDetailFetch(
  rawItem: SahukgsLessonItemRaw,
  existingMatch?: Partial<StudyRoomItem> | null,
  nowMs: number = Date.now()
): boolean {
  if (!rawItem || rawItem.id == null) return false;
  // If rawItem itself already embeds links (e.g. from /api/today) and has media, no extra call needed
  const directVideo = (rawItem.video_url || '').trim();
  const directHd = (rawItem.hd_video_url || '').trim();
  const directPdf =
    Array.isArray(rawItem.pdfs) && rawItem.pdfs[0]?.url ? rawItem.pdfs[0].url.trim() : '';
  if (directVideo || directHd || directPdf) {
    return false;
  }

  // If no existing match in cache/RTDB, we must fetch details
  if (!existingMatch) return true;

  // If existing item already has playable media, skip redundant API call
  if (hasPlayableOrDownloadableMedia(existingMatch)) return false;

  // If an old item (>21 days) already matched by kgsId and never had media, don't hammer /api/video/:id every sync
  const itemTs = existingMatch.uploadedAt || parseTimestampMs(rawItem.published_at);
  if (
    existingMatch.kgsId !== undefined &&
    itemTs > 0 &&
    nowMs - itemTs > 21 * 86_400_000
  ) {
    return false;
  }

  return true;
}

export function mapSahukgsItemToStudyRoomItem(
  rawItem: SahukgsLessonItemRaw,
  detail: SahukgsVideoDetailRaw | null,
  itemType: 'video' | 'note'
): StudyRoomItem {
  const name = String(rawItem.name || (itemType === 'note' ? 'Class Note' : 'Lecture')).trim();
  const publishedAt = toIsoStringSafe(rawItem.published_at);
  const uploadedAt = parseTimestampMs(rawItem.published_at);

  const hdUrl = String(detail?.hd_video_url || rawItem.hd_video_url || '').trim();
  const vidUrl = String(detail?.video_url || rawItem.video_url || '').trim();
  const pdfList = detail?.pdfs || rawItem.pdfs;
  const firstPdfUrl =
    Array.isArray(pdfList) && pdfList.length > 0 && pdfList[0]?.url
      ? String(pdfList[0].url).trim()
      : '';

  if (itemType === 'note') {
    const notePdf = vidUrl || hdUrl || firstPdfUrl;
    return {
      kgsId: rawItem.id,
      name,
      type: 'note',
      videoLink: '',
      videoLink2: '',
      pdfLink: notePdf,
      ...(publishedAt ? { publishedAt } : {}),
      ...(uploadedAt ? { uploadedAt } : {}),
    };
  }

  let videoLink = '';
  let videoLink2 = '';

  const candidates = [vidUrl, hdUrl].filter(Boolean);
  for (const url of candidates) {
    if (extractYouTubeId(url)) {
      if (!videoLink) videoLink = url;
    } else {
      if (!videoLink2) videoLink2 = url;
      else if (!videoLink) videoLink = url;
    }
  }

  return {
    kgsId: rawItem.id,
    name,
    type: 'video',
    videoLink,
    videoLink2,
    pdfLink: firstPdfUrl,
    ...(publishedAt ? { publishedAt } : {}),
    ...(uploadedAt ? { uploadedAt } : {}),
    ...(rawItem.thumb && !extractYouTubeId(videoLink) ? { thumb: String(rawItem.thumb).trim() } : {}),
  };
}

/**
 * Merges incoming latest items (newest-first) with existing cached items.
 * - Prepends brand-new items at the top in newest-first order
 * - Updates existing items if incoming provides missing kgsId, videoLink, videoLink2, pdfLink, or timestamps
 * - Preserves existing resolved links if incoming is temporarily empty
 */
export function mergeStudyRoomFolderItems(
  existingItems: StudyRoomItem[],
  incomingItems: StudyRoomItem[]
): {
  mergedItems: StudyRoomItem[];
  addedCount: number;
  updatedCount: number;
} {
  const existingById = new Map<string, number>();
  const existingByName = new Map<string, number>();

  const result: StudyRoomItem[] = existingItems.map((item) => ({ ...item }));

  result.forEach((item, index) => {
    const { idKey, nameKey } = buildItemMatchKeys(item);
    if (idKey && !existingById.has(idKey)) existingById.set(idKey, index);
    if (!existingByName.has(nameKey)) existingByName.set(nameKey, index);
  });

  const brandNew: StudyRoomItem[] = [];
  let updatedCount = 0;

  for (const inc of incomingItems) {
    const { idKey, nameKey } = buildItemMatchKeys(inc);
    let matchIdx: number | undefined;
    if (idKey && existingById.has(idKey)) {
      matchIdx = existingById.get(idKey);
    } else if (existingByName.has(nameKey)) {
      matchIdx = existingByName.get(nameKey);
    }

    if (matchIdx === undefined) {
      brandNew.push({ ...inc });
      continue;
    }

    const prev = result[matchIdx];
    let changed = false;
    const merged: StudyRoomItem = { ...prev };

    if (inc.kgsId !== undefined && merged.kgsId === undefined) {
      merged.kgsId = inc.kgsId;
      changed = true;
    }
    if (inc.videoLink && inc.videoLink !== merged.videoLink && !merged.videoLink) {
      merged.videoLink = inc.videoLink;
      changed = true;
    }
    if (inc.videoLink2 && inc.videoLink2 !== merged.videoLink2 && !merged.videoLink2) {
      merged.videoLink2 = inc.videoLink2;
      changed = true;
    }
    if (inc.pdfLink && inc.pdfLink !== merged.pdfLink && !merged.pdfLink) {
      merged.pdfLink = inc.pdfLink;
      changed = true;
    }
    if (inc.publishedAt && !merged.publishedAt) {
      merged.publishedAt = inc.publishedAt;
      changed = true;
    }
    if (inc.uploadedAt && (!merged.uploadedAt || inc.uploadedAt > merged.uploadedAt)) {
      merged.uploadedAt = inc.uploadedAt;
      changed = true;
    }
    if (inc.thumb && !merged.thumb) {
      merged.thumb = inc.thumb;
      changed = true;
    }

    if (changed) {
      result[matchIdx] = merged;
      updatedCount++;
    }
  }

  // Sort brand-new items newest-first before prepending to existing list
  brandNew.sort((a, b) => (b.uploadedAt || 0) - (a.uploadedAt || 0));

  return {
    mergedItems: [...brandNew, ...result],
    addedCount: brandNew.length,
    updatedCount,
  };
}

export interface StudyRoomFolderRecord {
  courseName: string;
  folderName: string;
  provider?: 'kgs' | 'pwthor';
  createdAt?: number;
  items?: any[] | Record<string, any>;
}

export interface StudyRoomStateForGrouping {
  structuredLessons: Record<string, StudyRoomFolderRecord>;
  archivedLessons: Record<string, StudyRoomFolderRecord>;
  courseOrder?: string[];
  customBatchNames?: Record<string, string>;
  kgsThumbnailsById?: Record<string, string>;
  kgsThumbnailsByTitle?: Record<string, string>;
}

export interface ParsedStudyRoomCourse {
  id: string;
  course_name: string;
  course_thumbnail: string;
  provider: 'kgs' | 'pwthor';
  isArchived: boolean;
  isStudyRoom: true;
  subjectCount: number;
  lectureCount: number;
  orderIndex: number;
  folders: Array<{
    folderKey: string;
    folderName: string;
    createdAt: number;
    provider: 'kgs' | 'pwthor';
    items: any[];
  }>;
}

export function normalizeItemsArray(rawItems?: any[] | Record<string, any>): any[] {
  if (!rawItems) return [];
  if (Array.isArray(rawItems)) return rawItems.filter(Boolean);
  if (typeof rawItems === 'object') return Object.values(rawItems).filter(Boolean);
  return [];
}

export function makeStudyRoomCourseId(courseName: string, kgsBatchId?: string | null): string {
  if (kgsBatchId) return `sr_kgs_${kgsBatchId}`;
  const slug = courseName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return `sr_${slug || 'course'}`;
}

export function buildStudyRoomCoursesMapFromState(
  state: StudyRoomStateForGrouping
): Map<string, ParsedStudyRoomCourse> {
  const byCourseId = new Map<
    string,
    {
      id: string;
      primaryCourseName: string;
      bestNonDemoName: string;
      bestNonDemoScore: number;
      allNames: Set<string>;
      seenFolderKeys: Set<string>;
      isArchived: boolean;
      kgsBatchId: string | null;
      provider: 'kgs' | 'pwthor';
      folders: Array<{
        folderKey: string;
        folderName: string;
        createdAt: number;
        provider: 'kgs' | 'pwthor';
        items: any[];
      }>;
    }
  >();

  const processRecordMap = (
    recordMap: Record<string, StudyRoomFolderRecord> | undefined,
    isArchived: boolean
  ) => {
    for (const [folderKey, folder] of Object.entries(recordMap || {})) {
      if (!folder || !folder.courseName) continue;
      const courseName = String(folder.courseName).trim();
      if (!courseName) continue;
      const folderName = String(folder.folderName || 'General Classes').trim();
      const items = normalizeItemsArray(folder.items);

      const syncMatch = folderKey.match(/^sync_(\d+)_/);
      const kgsBatchId = syncMatch ? syncMatch[1] : null;
      const provider: 'kgs' | 'pwthor' =
        folder.provider === 'pwthor' || folderKey.startsWith('pw_') ? 'pwthor' : 'kgs';

      // Group strictly by canonical course ID (`sr_kgs_<id>` for KGS batches)
      // so folders under a custom/demo courseName merge instead of overwriting each other.
      const id = makeStudyRoomCourseId(courseName, kgsBatchId);
      const isDemoFolder = folderKey.endsWith('_demo');
      const score = (isDemoFolder ? 0 : 1_000_000) + items.length;

      let entry = byCourseId.get(id);
      if (!entry) {
        entry = {
          id,
          primaryCourseName: courseName,
          bestNonDemoName: isDemoFolder ? '' : courseName,
          bestNonDemoScore: isDemoFolder ? -1 : score,
          allNames: new Set([courseName]),
          seenFolderKeys: new Set(),
          isArchived,
          kgsBatchId,
          provider,
          folders: [],
        };
        byCourseId.set(id, entry);
      } else {
        entry.allNames.add(courseName);
        if (!entry.kgsBatchId && kgsBatchId) entry.kgsBatchId = kgsBatchId;
        if (!isArchived) entry.isArchived = false;
        if (!isDemoFolder && score > entry.bestNonDemoScore) {
          entry.bestNonDemoName = courseName;
          entry.bestNonDemoScore = score;
        }
      }

      if (entry.seenFolderKeys.has(folderKey)) {
        continue;
      }
      entry.seenFolderKeys.add(folderKey);

      entry.folders.push({
        folderKey,
        folderName,
        createdAt: Number(folder.createdAt) || 0,
        provider,
        items,
      });
    }
  };

  processRecordMap(state.structuredLessons, false);
  processRecordMap(state.archivedLessons, true);

  const resultById = new Map<string, ParsedStudyRoomCourse>();
  const orderList = state.courseOrder || [];
  const customNames = state.customBatchNames || {};
  const thumbsById = state.kgsThumbnailsById || {};
  const thumbsByTitle = state.kgsThumbnailsByTitle || {};

  for (const entry of byCourseId.values()) {
    const customName = entry.kgsBatchId ? customNames[entry.kgsBatchId]?.trim() : '';
    const canonicalName = customName || entry.bestNonDemoName || entry.primaryCourseName;

    // Sort folders: Orientation first, then alphabetical
    entry.folders.sort((a, b) => {
      const aOrient = a.folderName.toLowerCase().includes('orientation');
      const bOrient = b.folderName.toLowerCase().includes('orientation');
      if (aOrient && !bOrient) return -1;
      if (!aOrient && bOrient) return 1;
      return a.folderName.localeCompare(b.folderName);
    });

    const totalLectures = entry.folders.reduce((sum, f) => sum + f.items.length, 0);

    let orderIdx = orderList.indexOf(canonicalName);
    if (orderIdx === -1) {
      for (const altName of entry.allNames) {
        const idx = orderList.indexOf(altName);
        if (idx !== -1 && (orderIdx === -1 || idx < orderIdx)) {
          orderIdx = idx;
        }
      }
    }

    let thumb = '';
    if (entry.kgsBatchId && thumbsById[entry.kgsBatchId]) {
      thumb = thumbsById[entry.kgsBatchId];
    } else if (thumbsByTitle[canonicalName.toLowerCase()]) {
      thumb = thumbsByTitle[canonicalName.toLowerCase()];
    } else {
      for (const altName of entry.allNames) {
        const altThumb = thumbsByTitle[altName.toLowerCase()];
        if (altThumb) {
          thumb = altThumb;
          break;
        }
      }
    }

    resultById.set(entry.id, {
      id: entry.id,
      course_name: canonicalName,
      course_thumbnail: thumb,
      provider: entry.provider,
      isArchived: entry.isArchived,
      isStudyRoom: true,
      subjectCount: entry.folders.length,
      lectureCount: totalLectures,
      orderIndex: orderIdx !== -1 ? orderIdx : 999,
      folders: entry.folders,
    });
  }

  return resultById;
}

