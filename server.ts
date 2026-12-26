import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractYouTubeId, buildYouTubeThumbnailUrl, extractStreamQualities } from './src/utils/crypto.ts';
import {
  buildItemMatchKeys,
  buildStudyRoomCoursesMapFromState,
  hasPlayableOrDownloadableMedia,
  mapSahukgsItemToStudyRoomItem,
  mergeStudyRoomFolderItems,
  needsVideoDetailFetch,
  normalizeItemsArray,
  type ParsedStudyRoomCourse,
  type SahukgsLessonItemRaw,
  type SahukgsVideoDetailRaw,
  type StudyRoomFolderRecord,
  type StudyRoomItem,
} from './src/utils/sahukgsSync.ts';
import {
  sanitizeStudyRoomFolderMap,
  sanitizeStudyRoomFolderRecord,
  sanitizeStudyRoomItem,
} from './src/utils/linkSanitizer.ts';
import {
  buildSavedVaultItem,
  classifyInputUrl,
  computeVaultHealthSummary,
  parseBulkLinksInput,
  type SavedVaultStore,
} from './src/utils/independentVault.ts';
import { updateHiddenBatchIds } from './src/utils/adminVisibility.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UPSTREAM_BASE = 'https://maxxapi-sa.vercel.app';
const UPSTREAM_KEY = 'Maxxkoogfchahiye@123';
const WORKER_PROXY = 'https://desimaxx.adityalkkumar4321.workers.dev/?url=';

// Study ROOM (sahukgs.com) Live API & Firebase RTDB
const STUDY_ROOM_RTDB = 'https://study-app-8cbc8-default-rtdb.asia-southeast1.firebasedatabase.app';
const STUDY_ROOM_API = 'https://avengers-endgame-1.onrender.com';
const SAHUKGS_BASE = 'https://www.sahukgs.com';
const SAHUKGS_CATALOG_JSON = 'https://sahuvijay143.github.io/kgs_batch_list/New_Sunny.json';

const SEED_ARCHIVE_PATH = path.join(__dirname, 'src', 'data', 'seedArchive.json');
const LECTURES_VAULT_PATH = path.join(__dirname, 'src', 'data', 'lecturesVault.json');
const STUDY_ROOM_CACHE_PATH = path.join(__dirname, 'src', 'data', 'studyRoomCache.json');
const SAVED_VAULT_PATH = path.join(__dirname, 'src', 'data', 'savedVault.json');
const ADMIN_CONTROL_PATH = path.join(__dirname, 'src', 'data', 'adminControl.json');
const ADMIN_PASSWORD = '341214';

// Known high-resolution KGS Course Thumbnails for Study ROOM batches
const KNOWN_KGS_THUMBNAILS: Record<string, string> = {
  '330': 'https://kgs-v2.akamaized.net/kgs/kgs-do/courses/large/e26c42c2-762e-4432-a399-e823cc05808e.jpg',
  '383': 'https://kgs-v2.akamaized.net/kgs/kgs-do/courses/large/f53a2cda-46ee-43ae-b1bd-18cd359c0ca1.jpg',
  '1028': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/ab2798f5-be7b-4567-a7e4-f03aee0a9a7a.jpeg',
  '1179': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/2859404c-ed10-4fde-ad1c-0cd1cf8a1782.jpg',
  '1182': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/258f202e-4f54-444d-8161-cdf7fc0c5b91.jpg',
  '1221': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/48a6d98b-d468-40c0-a04b-806210528dc1.jpg',
  '1252': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/722d2cf1-2cab-4841-a031-7d88540a2ffb.png',
  '1192': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/2a2d4c26-5081-482d-8f98-1812714746f0.jpg',
  '478': 'https://kgs-v2.akamaized.net/kgs/kgs-do/courses/large/dfa6e84a-622d-4459-8988-ca662be87f9f.jpg',
  '1020': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/fe7fbfde-46c8-47ec-92d5-b2d3eeb6ec01.jpg',
  '1126': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/d7ed9873-d1b9-48f8-8153-1c5948b0c10d.png',
  '1166': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/50e2cb59-dda5-48c3-afb9-3ddab709bf54.png',
  '1265': 'https://kgs-v2.akamaized.net/kgs/kgs/courses/large/66cc3489-33f0-4314-af1c-63cb0ba39bbb.png',
};

interface ArchiveStore {
  savedAt: string;
  batches: any[];
  subjectsByBatch: Record<string, any[]>;
  topicsBySubject: Record<string, any[]>;
}

interface LecturesVaultStore {
  updatedAt: string;
  videosByTopic: Record<string, any[]>;
  liveByCourse: Record<string, any[]>;
  prevLiveByCourse: Record<string, any[]>;
  videoDetailsById: Record<string, any>;
  syncedBatches: Record<string, { syncedAt: string; lectureCount: number }>;
}

interface StudyRoomState {
  updatedAt: string;
  structuredLessons: Record<string, StudyRoomFolderRecord>;
  archivedLessons: Record<string, StudyRoomFolderRecord>;
  pinnedCourses: string[];
  courseOrder: string[];
  trackedBatches: string[];
  customBatchNames: Record<string, string>;
  appSettings: {
    appName: string;
    logoUrl: string;
    tagline: string;
  };
  kgsThumbnailsById: Record<string, string>;
  kgsThumbnailsByTitle: Record<string, string>;
}

let archiveStore: ArchiveStore = {
  savedAt: new Date().toISOString(),
  batches: [],
  subjectsByBatch: {},
  topicsBySubject: {},
};

let lecturesVault: LecturesVaultStore = {
  updatedAt: new Date().toISOString(),
  videosByTopic: {},
  liveByCourse: {},
  prevLiveByCourse: {},
  videoDetailsById: {},
  syncedBatches: {},
};

interface AdminControlState {
  updatedAt: string;
  appName: string;
  tagline: string;
  logoUrl: string;
  lockEnabled: boolean;
  lockCode: string;
  lockVersion: string;
  hiddenBatchIds: string[];
  hiddenSubjectKeys: string[];
  hiddenLectureIds: string[];
}

let adminControlState: AdminControlState = {
  updatedAt: new Date().toISOString(),
  appName: 'mehulxstudy',
  tagline: 'Knowledge & Success',
  logoUrl: '',
  lockEnabled: false,
  lockCode: '',
  lockVersion: 'v1',
  hiddenBatchIds: [],
  hiddenSubjectKeys: [],
  hiddenLectureIds: [],
};

let studyRoomState: StudyRoomState = {
  updatedAt: new Date().toISOString(),
  structuredLessons: {},
  archivedLessons: {},
  pinnedCourses: [],
  courseOrder: [],
  trackedBatches: [],
  customBatchNames: {},
  appSettings: {
    appName: 'mehulxstudy',
    logoUrl: '',
    tagline: 'Knowledge & Success',
  },
  kgsThumbnailsById: { ...KNOWN_KGS_THUMBNAILS },
  kgsThumbnailsByTitle: {},
};

let savedVaultState: SavedVaultStore = {
  updatedAt: new Date().toISOString(),
  independentMode: true,
  folders: {},
};

function loadStores() {
  try {
    if (fs.existsSync(SEED_ARCHIVE_PATH)) {
      const raw = fs.readFileSync(SEED_ARCHIVE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.batches)) {
        archiveStore = parsed;
      }
    }
  } catch (err) {
    console.warn('Could not load seedArchive.json:', err);
  }

  try {
    if (fs.existsSync(LECTURES_VAULT_PATH)) {
      const raw = fs.readFileSync(LECTURES_VAULT_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        lecturesVault = {
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          videosByTopic: parsed.videosByTopic || {},
          liveByCourse: parsed.liveByCourse || {},
          prevLiveByCourse: parsed.prevLiveByCourse || {},
          videoDetailsById: parsed.videoDetailsById || {},
          syncedBatches: parsed.syncedBatches || {},
        };
      }
    }
  } catch (err) {
    console.warn('Could not load lecturesVault.json:', err);
  }

  try {
    if (fs.existsSync(STUDY_ROOM_CACHE_PATH)) {
      const raw = fs.readFileSync(STUDY_ROOM_CACHE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        studyRoomState = {
          ...studyRoomState,
          ...parsed,
          kgsThumbnailsById: {
            ...KNOWN_KGS_THUMBNAILS,
            ...(parsed.kgsThumbnailsById || {}),
          },
        };
      }
    }
  } catch (err) {
    console.warn('Could not load studyRoomCache.json:', err);
  }

  try {
    if (fs.existsSync(ADMIN_CONTROL_PATH)) {
      const raw = fs.readFileSync(ADMIN_CONTROL_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        adminControlState = {
          ...adminControlState,
          ...parsed,
          appName:
            parsed.appName && parsed.appName !== 'Study ROOM'
              ? parsed.appName
              : 'mehulxstudy',
          hiddenBatchIds: Array.isArray(parsed.hiddenBatchIds)
            ? parsed.hiddenBatchIds.map(String)
            : [],
          hiddenSubjectKeys: Array.isArray(parsed.hiddenSubjectKeys)
            ? parsed.hiddenSubjectKeys.map(String)
            : [],
          hiddenLectureIds: Array.isArray(parsed.hiddenLectureIds)
            ? parsed.hiddenLectureIds.map(String)
            : [],
        };
      }
    }
  } catch (err) {
    console.warn('Could not load adminControl.json:', err);
  }

  studyRoomState.appSettings = {
    appName: adminControlState.appName || 'mehulxstudy',
    tagline: adminControlState.tagline || 'Knowledge & Success',
    logoUrl: adminControlState.logoUrl || '',
  };

  try {
    if (fs.existsSync(SAVED_VAULT_PATH)) {
      const raw = fs.readFileSync(SAVED_VAULT_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        savedVaultState = {
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          independentMode:
            parsed.independentMode !== undefined ? Boolean(parsed.independentMode) : true,
          folders: parsed.folders && typeof parsed.folders === 'object' ? parsed.folders : {},
        };
      }
    }
  } catch (err) {
    console.warn('Could not load savedVault.json:', err);
  }

  // Merge user-saved independent vault folders into active structuredLessons cleanly
  for (const [folderKey, savedFolder] of Object.entries(savedVaultState.folders || {})) {
    if (!savedFolder || !savedFolder.courseName) continue;
    const savedItems = normalizeItemsArray(savedFolder.items);
    const existing = studyRoomState.structuredLessons[folderKey];
    if (!existing) {
      studyRoomState.structuredLessons[folderKey] = {
        ...savedFolder,
        items: savedItems,
      };
    } else {
      const existingItems = normalizeItemsArray(existing.items);
      const { mergedItems } = mergeStudyRoomFolderItems(existingItems, savedItems);
      studyRoomState.structuredLessons[folderKey] = {
        ...existing,
        items: mergedItems,
      };
    }
  }
}

function saveAdminControlNow() {
  try {
    adminControlState.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(ADMIN_CONTROL_PATH), { recursive: true });
    fs.writeFileSync(ADMIN_CONTROL_PATH, JSON.stringify(adminControlState, null, 2));
  } catch (err) {
    console.warn('Failed to persist adminControl.json:', err);
  }
}

function checkBatchHidden(batchId: string, courseName?: string): boolean {
  const set = new Set(adminControlState.hiddenBatchIds);
  if (set.has(String(batchId))) return true;
  if (courseName && set.has(String(courseName).trim())) return true;
  return false;
}

function checkSubjectHidden(courseId: string, subjectId: string): boolean {
  const set = new Set(adminControlState.hiddenSubjectKeys);
  const sId = String(subjectId);
  return set.has(sId) || set.has(`${courseId}::${sId}`);
}

function checkLectureHidden(lectureId: string, courseId?: string, subjectId?: string): boolean {
  if (courseId && checkBatchHidden(courseId)) return true;
  if (courseId && subjectId && checkSubjectHidden(courseId, subjectId)) return true;
  const set = new Set(adminControlState.hiddenLectureIds);
  const lId = String(lectureId);
  if (set.has(lId)) return true;
  if (courseId && set.has(`${courseId}::${lId}`)) return true;
  return false;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleVaultSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      lecturesVault.updatedAt = new Date().toISOString();
      fs.mkdirSync(path.dirname(LECTURES_VAULT_PATH), { recursive: true });
      fs.writeFileSync(LECTURES_VAULT_PATH, JSON.stringify(lecturesVault));
    } catch (err) {
      console.warn('Failed to persist lecturesVault.json:', err);
    }
  }, 1500);
}

function saveStudyRoomNow() {
  try {
    studyRoomState.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(STUDY_ROOM_CACHE_PATH), { recursive: true });
    fs.writeFileSync(STUDY_ROOM_CACHE_PATH, JSON.stringify(studyRoomState));
  } catch (err) {
    console.warn('Failed to persist studyRoomCache.json:', err);
  }
}

function saveSavedVaultNow() {
  try {
    savedVaultState.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(SAVED_VAULT_PATH), { recursive: true });
    fs.writeFileSync(SAVED_VAULT_PATH, JSON.stringify(savedVaultState, null, 2));
  } catch (err) {
    console.warn('Failed to persist savedVault.json:', err);
  }
}

let srSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleStudyRoomSave() {
  if (srSaveTimer) return;
  srSaveTimer = setTimeout(() => {
    srSaveTimer = null;
    saveStudyRoomNow();
  }, 1500);
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 9000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

let lastRtdbSyncMs = 0;
let rtdbSyncPromise: Promise<void> | null = null;
let lastSahukgsUpstreamSyncMs = 0;
let sahukgsUpstreamSyncPromise: Promise<{ updated: number; message: string }> | null = null;
let lastSahukgsSyncIso = new Date().toISOString();
let kgsCatalogCache: any[] = [];
let lastKgsCatalogFetchMs = 0;
let lastSachinBatchesSyncMs = 0;

const lastBatchClassroomSyncMs = new Map<string, number>();
const inFlightBatchClassroomSync = new Map<string, Promise<number>>();
const lastFolderSyncMs = new Map<string, number>();
const inFlightFolderSync = new Map<string, Promise<{ added: number; updated: number }>>();

async function fetchSahukgsApiJson(apiPath: string, timeoutMs = 10000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${SAHUKGS_BASE}${apiPath}`, {
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchKgsCatalog(force = false): Promise<any[]> {
  const now = Date.now();
  if (!force && kgsCatalogCache.length > 0 && now - lastKgsCatalogFetchMs < 300_000) {
    return kgsCatalogCache;
  }
  let batches = await fetchJsonWithTimeout(SAHUKGS_CATALOG_JSON, 9000);
  if (!Array.isArray(batches) || batches.length === 0) {
    batches = await fetchJsonWithTimeout(`${STUDY_ROOM_API}/api/batches`, 10000);
  }
  if (Array.isArray(batches) && batches.length > 0) {
    kgsCatalogCache = batches;
    lastKgsCatalogFetchMs = Date.now();
    for (const b of batches) {
      const img = b.image_large || b.image_thumb || '';
      if (img && b.id) {
        studyRoomState.kgsThumbnailsById[String(b.id)] = img;
      }
      if (img && b.title) {
        studyRoomState.kgsThumbnailsByTitle[String(b.title).trim().toLowerCase()] = img;
      }
    }
    scheduleStudyRoomSave();
  }
  return kgsCatalogCache;
}

function mergeRtdbLessonsMap(
  currentMap: Record<string, StudyRoomFolderRecord>,
  rtdbMap: Record<string, StudyRoomFolderRecord>
): Record<string, StudyRoomFolderRecord> {
  const next: Record<string, StudyRoomFolderRecord> = { ...currentMap };
  for (const [folderKey, rawRtdbFolder] of Object.entries(rtdbMap || {})) {
    if (!rawRtdbFolder || !rawRtdbFolder.courseName) continue;
    const { folder: cleanRtdbFolder } = sanitizeStudyRoomFolderRecord(rawRtdbFolder);
    if (!cleanRtdbFolder) continue;

    const rtdbItems = normalizeItemsArray(cleanRtdbFolder.items) as StudyRoomItem[];
    const existing = next[folderKey];
    if (!existing) {
      // Only add brand new folders if independentMode is false, so stripped broken courses stay gone
      if (!savedVaultState.independentMode) {
        next[folderKey] = {
          ...cleanRtdbFolder,
          items: rtdbItems,
        };
      }
    } else {
      const existingItems = normalizeItemsArray(existing.items) as StudyRoomItem[];
      const { mergedItems } = mergeStudyRoomFolderItems(existingItems, rtdbItems);
      const { folder: finalClean } = sanitizeStudyRoomFolderRecord({
        ...existing,
        courseName: existing.courseName || cleanRtdbFolder.courseName,
        folderName: existing.folderName || cleanRtdbFolder.folderName,
        items: mergedItems,
      });
      if (finalClean) {
        next[folderKey] = finalClean;
      }
    }
  }
  return next;
}

async function syncStudyRoomFromFirebase(force = false): Promise<void> {
  const now = Date.now();
  const hasExistingData = Object.keys(studyRoomState.structuredLessons).length > 0;
  // When Independent Mode is active and local vault has data, never hit external Firebase unless explicitly forced
  if (!force && savedVaultState.independentMode && hasExistingData) {
    return;
  }
  if (!force && hasExistingData && now - lastRtdbSyncMs < 30_000) {
    return;
  }
  if (rtdbSyncPromise) {
    return rtdbSyncPromise;
  }

  rtdbSyncPromise = (async () => {
    try {
      const [
        structured,
        archived,
        pinned,
        order,
        tracked,
        customNames,
        settings,
      ] = await Promise.all([
        fetchJsonWithTimeout(`${STUDY_ROOM_RTDB}/structured_lessons.json`, 12000),
        fetchJsonWithTimeout(`${STUDY_ROOM_RTDB}/archived_lessons.json`, 12000),
        fetchJsonWithTimeout(`${STUDY_ROOM_RTDB}/pinned_courses.json`, 6000),
        fetchJsonWithTimeout(`${STUDY_ROOM_RTDB}/course_order.json`, 6000),
        fetchJsonWithTimeout(`${STUDY_ROOM_RTDB}/tracked_batches.json`, 6000),
        fetchJsonWithTimeout(`${STUDY_ROOM_RTDB}/custom_batch_names.json`, 6000),
        fetchJsonWithTimeout(`${STUDY_ROOM_RTDB}/app_settings.json`, 6000),
      ]);

      let changed = false;
      if (structured && typeof structured === 'object') {
        studyRoomState.structuredLessons = mergeRtdbLessonsMap(
          studyRoomState.structuredLessons,
          structured
        );
        changed = true;
      }
      if (archived && typeof archived === 'object') {
        studyRoomState.archivedLessons = mergeRtdbLessonsMap(
          studyRoomState.archivedLessons,
          archived
        );
        changed = true;
      }
      if (Array.isArray(pinned)) {
        studyRoomState.pinnedCourses = pinned.filter(Boolean).map(String);
        changed = true;
      }
      if (Array.isArray(order)) {
        studyRoomState.courseOrder = order.filter(Boolean).map(String);
        changed = true;
      }
      if (Array.isArray(tracked)) {
        studyRoomState.trackedBatches = Array.from(
          new Set([...(studyRoomState.trackedBatches || []), ...tracked.filter(Boolean).map(String)])
        );
        changed = true;
      } else if (tracked && typeof tracked === 'object') {
        studyRoomState.trackedBatches = Array.from(
          new Set([
            ...(studyRoomState.trackedBatches || []),
            ...Object.values(tracked).filter(Boolean).map(String),
          ])
        );
        changed = true;
      }
      if (customNames && typeof customNames === 'object') {
        studyRoomState.customBatchNames = {
          ...customNames,
          ...studyRoomState.customBatchNames,
        };
        changed = true;
      }
      if (settings && typeof settings === 'object') {
        studyRoomState.appSettings = {
          appName: adminControlState.appName || 'mehulxstudy',
          logoUrl: adminControlState.logoUrl || settings.logoUrl || '',
          tagline: adminControlState.tagline || settings.tagline || 'Knowledge & Success',
        };
        changed = true;
      }

      if (changed) {
        lastRtdbSyncMs = Date.now();
        scheduleStudyRoomSave();
      }

      // Also fetch KGS batch catalog thumbnails in background if not yet populated
      if (Object.keys(studyRoomState.kgsThumbnailsByTitle).length === 0) {
        fetchKgsCatalog(false).catch(() => {});
      }
    } finally {
      rtdbSyncPromise = null;
    }
  })();

  return rtdbSyncPromise;
}

function resolveBatchDisplayTitle(batchId: string, customCourseName?: string): string {
  if (customCourseName && customCourseName.trim()) {
    return customCourseName.trim();
  }
  const savedCustom = studyRoomState.customBatchNames?.[batchId];
  if (savedCustom && savedCustom.trim()) {
    return savedCustom.trim();
  }
  const prefix = `sync_${batchId}_`;
  const existingTitles: string[] = [];
  for (const [k, rec] of Object.entries(studyRoomState.structuredLessons)) {
    if (k.startsWith(prefix) && rec?.courseName) {
      existingTitles.push(rec.courseName.trim());
    }
  }
  for (const [k, rec] of Object.entries(studyRoomState.archivedLessons)) {
    if (k.startsWith(prefix) && rec?.courseName) {
      existingTitles.push(rec.courseName.trim());
    }
  }
  const catItem = kgsCatalogCache.find((b) => String(b?.id) === String(batchId));
  if (catItem?.title) return String(catItem.title).trim();
  if (existingTitles.length > 0) {
    // Prefer longest non-abbreviated title if multiple exist
    return existingTitles.sort((a, b) => b.length - a.length)[0];
  }
  return `KGS Batch #${batchId}`;
}

async function resolveVideoDetailsInChunks(
  rawItems: Array<{ raw: SahukgsLessonItemRaw; itemType: 'video' | 'note' }>,
  existingById: Map<string, StudyRoomItem>,
  existingByName: Map<string, StudyRoomItem>
): Promise<StudyRoomItem[]> {
  const toFetch: Array<{ index: number; raw: SahukgsLessonItemRaw; itemType: 'video' | 'note' }> = [];
  const detailResults = new Map<number, SahukgsVideoDetailRaw | null>();

  rawItems.forEach((entry, index) => {
    const { idKey, nameKey } = buildItemMatchKeys({
      kgsId: entry.raw.id,
      name: entry.raw.name,
      type: entry.itemType,
    });
    const existingMatch =
      (idKey ? existingById.get(idKey) : undefined) || existingByName.get(nameKey);

    if (needsVideoDetailFetch(entry.raw, existingMatch)) {
      toFetch.push({ index, raw: entry.raw, itemType: entry.itemType });
    } else if (existingMatch) {
      // Keep already resolved media without redundant API call
      detailResults.set(index, {
        video_url:
          entry.itemType === 'note'
            ? existingMatch.pdfLink || ''
            : existingMatch.videoLink || existingMatch.videoLink2 || '',
        hd_video_url: entry.itemType === 'video' ? existingMatch.videoLink2 || '' : '',
        pdfs: existingMatch.pdfLink ? [{ url: existingMatch.pdfLink }] : [],
      });
    }
  });

  // Fetch up to 6 video details concurrently so sync is fast and gentle on sahukgs.com
  const CONCURRENCY = 6;
  for (let i = 0; i < toFetch.length; i += CONCURRENCY) {
    const slice = toFetch.slice(i, i + CONCURRENCY);
    await Promise.all(
      slice.map(async (task) => {
        const detail = await fetchSahukgsApiJson(
          `/api/video/${encodeURIComponent(String(task.raw.id))}`,
          8000
        );
        detailResults.set(task.index, detail && typeof detail === 'object' ? detail : null);
      })
    );
  }

  return rawItems.map((entry, index) =>
    mapSahukgsItemToStudyRoomItem(entry.raw, detailResults.get(index) || null, entry.itemType)
  );
}

/**
 * Syncs a single KGS subject/folder directly from sahukgs.com/api/lesson/:folderId.
 */
async function syncKgsFolderFromSahukgs(opts: {
  batchId: string;
  folderId: string;
  courseName?: string;
  folderName?: string;
  force?: boolean;
}): Promise<{ added: number; updated: number }> {
  const { batchId, folderId, force = false } = opts;
  const folderKey = `sync_${batchId}_${folderId}`;
  const now = Date.now();
  const lastMs = lastFolderSyncMs.get(folderKey) || 0;
  if (!force && now - lastMs < 45_000) {
    return { added: 0, updated: 0 };
  }

  const existingInFlight = inFlightFolderSync.get(folderKey);
  if (existingInFlight) return existingInFlight;

  const promise = (async () => {
    try {
      const lessonData = await fetchSahukgsApiJson(
        `/api/lesson/${encodeURIComponent(folderId)}`,
        10000
      );
      if (!lessonData || typeof lessonData !== 'object') {
        return { added: 0, updated: 0 };
      }

      const isArchivedFolder = Boolean(
        !studyRoomState.structuredLessons[folderKey] && studyRoomState.archivedLessons[folderKey]
      );
      const targetMap = isArchivedFolder
        ? studyRoomState.archivedLessons
        : studyRoomState.structuredLessons;
      const existingFolder = targetMap[folderKey];
      const existingItems = normalizeItemsArray(existingFolder?.items) as StudyRoomItem[];

      const existingById = new Map<string, StudyRoomItem>();
      const existingByName = new Map<string, StudyRoomItem>();
      for (const item of existingItems) {
        const { idKey, nameKey } = buildItemMatchKeys(item);
        if (idKey) existingById.set(idKey, item);
        existingByName.set(nameKey, item);
      }

      const rawVideos: SahukgsLessonItemRaw[] = Array.isArray(lessonData.videos)
        ? lessonData.videos
        : [];
      const rawNotes: SahukgsLessonItemRaw[] = Array.isArray(lessonData.notes)
        ? lessonData.notes
        : [];

      const combinedRaw: Array<{ raw: SahukgsLessonItemRaw; itemType: 'video' | 'note' }> = [
        ...rawVideos.map((raw) => ({ raw, itemType: 'video' as const })),
        ...rawNotes.map((raw) => ({ raw, itemType: 'note' as const })),
      ];

      if (combinedRaw.length === 0 && !existingFolder) {
        lastFolderSyncMs.set(folderKey, Date.now());
        return { added: 0, updated: 0 };
      }

      const mappedIncoming = await resolveVideoDetailsInChunks(
        combinedRaw,
        existingById,
        existingByName
      );

      const { mergedItems, addedCount, updatedCount } = mergeStudyRoomFolderItems(
        existingItems,
        mappedIncoming
      );

      const resolvedCourseName =
        existingFolder?.courseName ||
        resolveBatchDisplayTitle(batchId, opts.courseName);
      const resolvedFolderName =
        String(lessonData.name || opts.folderName || existingFolder?.folderName || 'General Classes').trim();

      const { folder: sanitizedFolder } = sanitizeStudyRoomFolderRecord({
        courseName: resolvedCourseName,
        folderName: resolvedFolderName,
        provider: 'kgs',
        createdAt: existingFolder?.createdAt || Date.now(),
        items: mergedItems,
      });

      if (sanitizedFolder && (!existingFolder || addedCount > 0 || updatedCount > 0)) {
        targetMap[folderKey] = sanitizedFolder;
        scheduleStudyRoomSave();

        if (!isArchivedFolder && !savedVaultState.independentMode && (addedCount > 0 || updatedCount > 0)) {
          fetch(
            `${STUDY_ROOM_RTDB}/structured_lessons/${encodeURIComponent(folderKey)}.json`,
            {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(sanitizedFolder),
            }
          ).catch(() => {});
        }
      }

      lastFolderSyncMs.set(folderKey, Date.now());
      lastSahukgsSyncIso = new Date().toISOString();
      return { added: addedCount, updated: updatedCount };
    } finally {
      inFlightFolderSync.delete(folderKey);
    }
  })();

  inFlightFolderSync.set(folderKey, promise);
  return promise;
}

/**
 * Syncs a KGS batch's classroom folders and today's classes directly from sahukgs.com.
 * When `syncAllFolderLectures` is true, also refreshes lectures inside every folder.
 */
async function syncKgsBatchFromSahukgs(
  batchId: string,
  customCourseName?: string,
  options: { force?: boolean; syncAllFolderLectures?: boolean; forceAllFolders?: boolean } = {}
): Promise<number> {
  const { force = false, syncAllFolderLectures = false, forceAllFolders = false } = options;
  const cleanId = String(batchId).trim();
  if (!cleanId) return 0;

  const now = Date.now();
  const lastMs = lastBatchClassroomSyncMs.get(cleanId) || 0;
  if (!force && !syncAllFolderLectures && now - lastMs < 45_000) {
    return 0;
  }

  const inflightKey = `${cleanId}_${syncAllFolderLectures ? 'full' : 'cls'}`;
  const existingPromise = inFlightBatchClassroomSync.get(inflightKey);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    try {
      if (kgsCatalogCache.length === 0) {
        await fetchKgsCatalog(false).catch(() => {});
      }

      const courseName = resolveBatchDisplayTitle(cleanId, customCourseName);
      const [classroomJson, todayJson] = await Promise.all([
        fetchSahukgsApiJson(`/api/classroom/${encodeURIComponent(cleanId)}`, 10000),
        fetchSahukgsApiJson(`/api/today/${encodeURIComponent(cleanId)}`, 9000),
      ]);

      const classroomList: any[] = Array.isArray(classroomJson?.classroom)
        ? classroomJson.classroom
        : [];
      const todayClasses: SahukgsLessonItemRaw[] = Array.isArray(todayJson?.todayclasses)
        ? todayJson.todayclasses
        : [];

      let totalChanges = 0;
      const todayFolderIds = new Set<string>();

      // Ensure every classroom folder exists in studyRoomState
      for (const cls of classroomList) {
        if (!cls || cls.id == null) continue;
        const folderId = String(cls.id);
        const folderKey = `sync_${cleanId}_${folderId}`;
        const folderName = String(cls.name || 'General Classes').trim();
        const isArchivedFolder = Boolean(
          !studyRoomState.structuredLessons[folderKey] && studyRoomState.archivedLessons[folderKey]
        );
        const targetMap = isArchivedFolder
          ? studyRoomState.archivedLessons
          : studyRoomState.structuredLessons;

        if (!targetMap[folderKey]) {
          targetMap[folderKey] = {
            courseName,
            folderName,
            provider: 'kgs',
            createdAt: Date.now(),
            items: [],
          };
          totalChanges++;
          scheduleStudyRoomSave();
        }
      }

      // Merge any live today classes directly into their folder
      if (todayClasses.length > 0) {
        const todayByFolder = new Map<string, SahukgsLessonItemRaw[]>();
        for (const tc of todayClasses) {
          const fId = String(tc.lesson_id || tc.lesson?.id || '').trim();
          if (!fId) continue;
          todayFolderIds.add(fId);
          const arr = todayByFolder.get(fId) || [];
          arr.push(tc);
          todayByFolder.set(fId, arr);
        }

        for (const [fId, items] of todayByFolder.entries()) {
          const folderKey = `sync_${cleanId}_${fId}`;
          const existingFolder =
            studyRoomState.structuredLessons[folderKey] ||
            studyRoomState.archivedLessons[folderKey];
          const existingItems = normalizeItemsArray(existingFolder?.items) as StudyRoomItem[];

          const existingById = new Map<string, StudyRoomItem>();
          const existingByName = new Map<string, StudyRoomItem>();
          for (const it of existingItems) {
            const { idKey, nameKey } = buildItemMatchKeys(it);
            if (idKey) existingById.set(idKey, it);
            existingByName.set(nameKey, it);
          }

          const mapped = await resolveVideoDetailsInChunks(
            items.map((raw) => ({ raw, itemType: raw.type === 'pdf' ? 'note' : 'video' })),
            existingById,
            existingByName
          );
          const { mergedItems, addedCount, updatedCount } = mergeStudyRoomFolderItems(
            existingItems,
            mapped
          );

          if (addedCount > 0 || updatedCount > 0) {
            const fName =
              existingFolder?.folderName ||
              String(items[0]?.lesson?.name || 'Today Classes').trim();
            studyRoomState.structuredLessons[folderKey] = {
              courseName: existingFolder?.courseName || courseName,
              folderName: fName,
              provider: 'kgs',
              createdAt: existingFolder?.createdAt || Date.now(),
              items: mergedItems,
            };
            totalChanges += addedCount + updatedCount;
            scheduleStudyRoomSave();
          }
        }
      }

      if (syncAllFolderLectures && classroomList.length > 0) {
        const recentThresholdMs = Date.now() - 14 * 86_400_000;
        const foldersToSync = classroomList.filter((cls) => {
          if (!cls || cls.id == null) return false;
          if (forceAllFolders) return true;
          const folderId = String(cls.id);
          if (todayFolderIds.has(folderId)) return true;

          const folderKey = `sync_${cleanId}_${folderId}`;
          const existingFolder =
            studyRoomState.structuredLessons[folderKey] ||
            studyRoomState.archivedLessons[folderKey];
          const existingItems = normalizeItemsArray(existingFolder?.items) as StudyRoomItem[];
          const upstreamVideos = Number(cls.videos || 0);
          const upstreamNotes = Number(cls.notes || 0);

          if (existingItems.length === 0 && upstreamVideos + upstreamNotes > 0) {
            return true;
          }

          let cachedVideos = 0;
          let cachedNotes = 0;
          let hasRecentUnresolved = false;
          for (const it of existingItems) {
            if (it.type === 'note') cachedNotes++;
            else cachedVideos++;
            if (
              !hasPlayableOrDownloadableMedia(it) &&
              (!it.uploadedAt || it.uploadedAt >= recentThresholdMs)
            ) {
              hasRecentUnresolved = true;
            }
          }

          return (
            cachedVideos < upstreamVideos ||
            cachedNotes < upstreamNotes ||
            hasRecentUnresolved
          );
        });

        // Sync needing folders with concurrency 4
        for (let i = 0; i < foldersToSync.length; i += 4) {
          const slice = foldersToSync.slice(i, i + 4);
          const resList = await Promise.all(
            slice.map((cls) =>
              syncKgsFolderFromSahukgs({
                batchId: cleanId,
                folderId: String(cls.id),
                courseName,
                folderName: String(cls.name || 'General Classes').trim(),
                force,
              })
            )
          );
          for (const r of resList) {
            totalChanges += r.added + r.updated;
          }
        }
      }

      lastBatchClassroomSyncMs.set(cleanId, Date.now());
      lastSahukgsSyncIso = new Date().toISOString();
      return totalChanges;
    } finally {
      inFlightBatchClassroomSync.delete(inflightKey);
    }
  })();

  inFlightBatchClassroomSync.set(inflightKey, task);
  return task;
}

/**
 * Directly syncs tracked KGS batches from https://www.sahukgs.com (without relying on
 * the slow/sleeping Render /api/sync scraper) and merges any RTDB updates safely.
 */
async function triggerSahukgsLiveSync(
  force = false
): Promise<{ updated: number; message: string }> {
  if (!force && savedVaultState.independentMode) {
    return { updated: 0, message: 'Independent Vault Mode active (sahukgs auto-sync disabled)' };
  }
  const now = Date.now();
  if (!force && now - lastSahukgsUpstreamSyncMs < 180_000) {
    await syncStudyRoomFromFirebase(false);
    return { updated: 0, message: 'Up to date with sahukgs.com' };
  }
  if (sahukgsUpstreamSyncPromise) {
    return sahukgsUpstreamSyncPromise;
  }

  sahukgsUpstreamSyncPromise = (async () => {
    try {
      lastSahukgsUpstreamSyncMs = Date.now();
      await syncStudyRoomFromFirebase(false);

      // Collect all tracked KGS batch IDs + any sync_<id>_* active batches in structuredLessons
      const activeBatchIds = new Set<string>(
        (studyRoomState.trackedBatches || []).map((id) => String(id).trim()).filter(Boolean)
      );
      for (const key of Object.keys(studyRoomState.structuredLessons || {})) {
        const m = key.match(/^sync_(\d+)_/);
        if (m && m[1]) activeBatchIds.add(m[1]);
      }

      const batchIds = Array.from(activeBatchIds);
      let totalUpdated = 0;

      // Sync 4 batches at a time directly from sahukgs.com using delta folder checks
      for (let i = 0; i < batchIds.length; i += 4) {
        const slice = batchIds.slice(i, i + 4);
        const counts = await Promise.all(
          slice.map((bId) =>
            syncKgsBatchFromSahukgs(bId, undefined, {
              force,
              syncAllFolderLectures: true,
              forceAllFolders: false,
            }).catch(() => 0)
          )
        );
        for (const c of counts) totalUpdated += c;
      }

      lastSahukgsSyncIso = new Date().toISOString();
      return {
        updated: totalUpdated,
        message:
          totalUpdated > 0
            ? `Synced ${totalUpdated} new/updated lectures from sahukgs.com across ${batchIds.length} batches`
            : `All ${batchIds.length} batches are up to date with sahukgs.com`,
      };
    } finally {
      sahukgsUpstreamSyncPromise = null;
    }
  })();

  return sahukgsUpstreamSyncPromise;
}

function buildStudyRoomCoursesMap(): Map<string, ParsedStudyRoomCourse> {
  return buildStudyRoomCoursesMapFromState(studyRoomState);
}

function formatStudyRoomLectureItem(
  rawItem: any,
  idx: number,
  course: ParsedStudyRoomCourse,
  folder: { folderKey: string; folderName: string }
): any {
  const vLink1 = typeof rawItem.videoLink === 'string' ? rawItem.videoLink.trim() : '';
  const vLink2 = typeof rawItem.videoLink2 === 'string' ? rawItem.videoLink2.trim() : '';
  const ytId = extractYouTubeId(vLink1) || extractYouTubeId(vLink2);

  // Pick direct MP4/HLS stream if available
  const directStreamUrl =
    vLink2 && !extractYouTubeId(vLink2)
      ? vLink2
      : vLink1 && !extractYouTubeId(vLink1)
      ? vLink1
      : '';

  const pubDate = rawItem.publishedAt || rawItem.uploadedAt;
  let formattedDate = '';
  if (pubDate) {
    try {
      const d = new Date(pubDate);
      if (!isNaN(d.getTime())) {
        formattedDate = d.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
      }
    } catch {
      // ignore
    }
  }

  const thumb = ytId
    ? buildYouTubeThumbnailUrl(ytId)
    : course.course_thumbnail || '';

  const itemId = rawItem.kgsId
    ? `${folder.folderKey}_kgs_${rawItem.kgsId}`
    : `${folder.folderKey}_item_${idx}`;

  return {
    id: itemId,
    Title: rawItem.name || `Lecture ${idx + 1}`,
    thumbnail: rawItem.thumb || thumb,
    date_and_time: formattedDate,
    publishedAt: rawItem.publishedAt || (rawItem.uploadedAt ? new Date(rawItem.uploadedAt).toISOString() : undefined),
    uploadedAt: rawItem.uploadedAt || (rawItem.publishedAt ? new Date(rawItem.publishedAt).getTime() : 0),
    videoLink: vLink1,
    videoLink2: vLink2,
    youtubeId: ytId,
    file_link: directStreamUrl,
    download_link: directStreamUrl,
    pdf_link: rawItem.pdfLink || '',
    type: rawItem.type || (vLink1 || vLink2 ? 'video' : 'note'),
    course_id: course.id,
    courseName: course.course_name,
    subject: folder.folderName,
    folderName: folder.folderName,
  };
}

function mergeByKey(existing: any[], incoming: any[], keyField: string): any[] {
  const map = new Map<string, any>();
  for (const item of existing || []) {
    if (item && item[keyField] != null) {
      map.set(String(item[keyField]), item);
    }
  }
  for (const item of incoming || []) {
    if (item && item[keyField] != null) {
      map.set(String(item[keyField]), item);
    }
  }
  return Array.from(map.values());
}

async function fetchUpstream(endpointPath: string): Promise<any> {
  const directUrl = `${UPSTREAM_BASE}${endpointPath}`;
  const proxiedUrl = `${WORKER_PROXY}${encodeURIComponent(directUrl)}`;
  const headers = {
    'X-API-Key': UPSTREAM_KEY,
    Accept: 'application/json',
  };

  for (const url of [directUrl, proxiedUrl]) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timeout);
      if (!res.ok) continue;
      const json: any = await res.json();
      return json && typeof json === 'object' && 'data' in json && json.data !== undefined
        ? json.data
        : json;
    } catch {
      // try next fallback
    }
  }
  return null;
}

loadStores();
// Only trigger initial Firebase RTDB + Sahukgs sync on boot when NOT in Independent Mode
if (!savedVaultState.independentMode) {
  syncStudyRoomFromFirebase(true)
    .then(() => triggerSahukgsLiveSync(false))
    .catch(() => {});
}

// Background KGS Auto-Sync every 5 minutes (only when Independent Mode is turned OFF)
setInterval(() => {
  if (!savedVaultState.independentMode) {
    triggerSahukgsLiveSync(false).catch(() => {});
  }
}, 5 * 60 * 1000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Permanent Key Status — Always active, never expires
  app.post('/api/keys/activate', (_req, res) => {
    const now = Date.now();
    res.json({
      success: true,
      key: 'study_room_permanent_lifetime_access',
      activatedAt: now,
      expiresAt: now + 365 * 24 * 3600 * 1000,
      remainingSeconds: 365 * 24 * 3600,
      message: 'Permanent Lifetime Access Active!',
    });
  });

  app.get('/api/keys/status', (_req, res) => {
    const now = Date.now();
    res.json({
      active: true,
      expired: false,
      key: 'study_room_permanent_lifetime_access',
      activatedAt: now,
      expiresAt: now + 365 * 24 * 3600 * 1000,
      remainingSeconds: 365 * 24 * 3600,
    });
  });

  // Website Lock & Admin Authentication Endpoints
  app.get('/api/site-lock/status', (_req, res) => {
    const hasCode = Boolean(adminControlState.lockCode.trim());
    res.json({
      lockEnabled: Boolean(adminControlState.lockEnabled && hasCode),
      hasLockCode: hasCode,
      lockVersion: adminControlState.lockVersion,
      appName: adminControlState.appName || 'mehulxstudy',
    });
  });

  app.post('/api/site-lock/verify', (req, res) => {
    const code = String(req.body?.code || '').trim();
    const expected = adminControlState.lockCode.trim();
    const isLocked = Boolean(adminControlState.lockEnabled && expected);
    const valid = !isLocked || code === expected || code === ADMIN_PASSWORD;
    res.json({
      valid,
      lockEnabled: isLocked,
      lockVersion: adminControlState.lockVersion,
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const password = String(req.body?.password || '').trim();
    if (password === ADMIN_PASSWORD) {
      res.json({ success: true });
      return;
    }
    res.status(401).json({ success: false, error: 'Invalid Admin Password' });
  });

  app.post('/api/admin/site-lock', (req, res) => {
    const { password, lockEnabled, lockCode } = req.body || {};
    if (String(password || '').trim() !== ADMIN_PASSWORD) {
      res.status(401).json({ error: 'Unauthorized: Invalid Admin Password' });
      return;
    }
    const cleanCode = lockCode !== undefined ? String(lockCode).trim() : adminControlState.lockCode;
    const nextEnabled = Boolean(lockEnabled) && Boolean(cleanCode);
    adminControlState.lockCode = cleanCode;
    adminControlState.lockEnabled = nextEnabled;
    adminControlState.lockVersion = `v_${Date.now()}`;
    saveAdminControlNow();
    res.json({
      success: true,
      siteLock: {
        lockEnabled: adminControlState.lockEnabled,
        lockCode: adminControlState.lockCode,
        lockVersion: adminControlState.lockVersion,
      },
    });
  });

  // 1. Batches (Combines Study ROOM Live & Archived Courses + Sachin Academy Batches)
  app.get('/api/my-batches', async (req, res) => {
    const includeHidden = req.query.includeHidden === '1';
    const forceRefresh = req.query.refresh === '1';
    await syncStudyRoomFromFirebase(false);
    // Non-blocking background check against sahukgs.com if >3 mins since last check
    if (forceRefresh || Date.now() - lastSahukgsUpstreamSyncMs > 180_000) {
      triggerSahukgsLiveSync(forceRefresh).catch(() => {});
    }
    // Also merge any newly added Sachin Academy batches if stale (>3 mins) or forced
    if (forceRefresh || Date.now() - lastSachinBatchesSyncMs > 180_000) {
      lastSachinBatchesSyncMs = Date.now();
      const liveSaBatches = await fetchUpstream('/api/my-batches');
      if (Array.isArray(liveSaBatches) && liveSaBatches.length > 0) {
        archiveStore.batches = mergeByKey(archiveStore.batches || [], liveSaBatches, 'id');
      }
    }

    const srCoursesMap = buildStudyRoomCoursesMap();
    const srBatches = Array.from(srCoursesMap.values()).map((c) => {
      const visibleFolders = c.folders.filter(
        (f) => !checkSubjectHidden(c.id, f.folderKey)
      );
      let visibleLectureCount = 0;
      for (const f of visibleFolders) {
        for (let idx = 0; idx < f.items.length; idx++) {
          const rawItem = f.items[idx];
          const itemId = rawItem?.kgsId
            ? `${f.folderKey}_kgs_${rawItem.kgsId}`
            : `${f.folderKey}_item_${idx}`;
          if (!checkLectureHidden(itemId, c.id, f.folderKey)) {
            visibleLectureCount++;
          }
        }
      }
      return {
        id: c.id,
        course_name: c.course_name,
        course_thumbnail: c.course_thumbnail,
        provider: c.provider,
        isArchived: c.isArchived,
        isHidden: checkBatchHidden(c.id, c.course_name),
        isStudyRoom: true,
        subjectCount: includeHidden ? c.subjectCount : visibleFolders.length,
        lectureCount: includeHidden ? c.lectureCount : visibleLectureCount,
        orderIndex: c.orderIndex,
      };
    });

    const sachinBatches = (archiveStore.batches || []).map((b) => ({
      ...b,
      provider: 'sachin',
      isArchived: false,
      isHidden: checkBatchHidden(String(b.id), b.course_name),
      isStudyRoom: false,
    }));

    const combined = [...srBatches, ...sachinBatches];
    const filtered = includeHidden ? combined : combined.filter((b) => !b.isHidden);

    res.json({
      data: filtered,
      pinnedCourses: studyRoomState.pinnedCourses,
      appSettings: {
        ...studyRoomState.appSettings,
        appName: adminControlState.appName || 'mehulxstudy',
      },
      siteLock: {
        lockEnabled: Boolean(adminControlState.lockEnabled && adminControlState.lockCode.trim()),
        hasLockCode: Boolean(adminControlState.lockCode.trim()),
        lockVersion: adminControlState.lockVersion,
      },
      lastSahukgsSyncAt: lastSahukgsSyncIso,
    });
  });

  // 2. Subjects / Folders for a Batch
  app.get('/api/subjects', async (req, res) => {
    const courseId = String(req.query.courseid || '');
    const includeHidden = req.query.includeHidden === '1';
    const forceRefresh = req.query.refresh === '1';
    if (!courseId) {
      res.status(400).json({ error: 'Missing courseid' });
      return;
    }

    if (!includeHidden && checkBatchHidden(courseId)) {
      res.json({ data: [] });
      return;
    }

    if (courseId.startsWith('sr_')) {
      await syncStudyRoomFromFirebase(false);
      if (forceRefresh && courseId.startsWith('sr_kgs_')) {
        const kgsBatchId = courseId.replace('sr_kgs_', '');
        await syncKgsBatchFromSahukgs(kgsBatchId, undefined, {
          force: forceRefresh,
          syncAllFolderLectures: forceRefresh,
        }).catch(() => 0);
      }
      const srCoursesMap = buildStudyRoomCoursesMap();
      const course = srCoursesMap.get(courseId);
      if (!course) {
        res.json({ data: [] });
        return;
      }
      const subjects = course.folders
        .map((f, index) => {
          const visibleItems = includeHidden
            ? f.items
            : f.items.filter((rawItem, idx) => {
                const itemId = rawItem?.kgsId
                  ? `${f.folderKey}_kgs_${rawItem.kgsId}`
                  : `${f.folderKey}_item_${idx}`;
                return !checkLectureHidden(itemId, courseId, f.folderKey);
              });
          const videoCount = visibleItems.filter(
            (i) => i.type !== 'note' && Boolean(i.videoLink || i.videoLink2)
          ).length;
          const noteCount = visibleItems.filter((i) => i.type === 'note' || i.pdfLink).length;
          return {
            subjectid: f.folderKey,
            subject_name: f.folderName,
            sortingparam: index + 1,
            lectureCount: videoCount,
            noteCount,
            directLectures: true,
            provider: f.provider,
            isHidden: checkSubjectHidden(courseId, f.folderKey),
          };
        })
        .filter((s) => includeHidden || !s.isHidden);
      res.json({ data: subjects });
      return;
    }

    const live = await fetchUpstream(`/api/subjects?courseid=${encodeURIComponent(courseId)}`);
    const liveList = Array.isArray(live) ? live : [];
    const archived = archiveStore.subjectsByBatch[courseId] || [];

    const merged = mergeByKey(archived, liveList, 'subjectid');
    if (merged.length > 0) {
      archiveStore.subjectsByBatch[courseId] = merged;
    }
    const annotated = merged
      .map((s) => ({
        ...s,
        isHidden: checkSubjectHidden(courseId, String(s.subjectid)),
      }))
      .filter((s) => includeHidden || !s.isHidden);
    res.json({ data: annotated });
  });

  // 3. Topics / Chapters for a Subject
  app.get('/api/topics', async (req, res) => {
    const courseId = String(req.query.courseid || '');
    const subjectId = String(req.query.subjectid || '');
    const includeHidden = req.query.includeHidden === '1';
    if (!courseId || !subjectId) {
      res.status(400).json({ error: 'Missing courseid or subjectid' });
      return;
    }

    if (!includeHidden && (checkBatchHidden(courseId) || checkSubjectHidden(courseId, subjectId))) {
      res.json({ data: [] });
      return;
    }

    if (courseId.startsWith('sr_')) {
      await syncStudyRoomFromFirebase(false);
      const srCoursesMap = buildStudyRoomCoursesMap();
      const course = srCoursesMap.get(courseId);
      const folder = course?.folders.find((f) => f.folderKey === subjectId);
      if (!folder) {
        res.json({ data: [] });
        return;
      }
      res.json({
        data: [
          {
            topicid: folder.folderKey,
            topic_name: folder.folderName,
            sortingparam: 1,
            lectureCount: folder.items.length,
          },
        ],
      });
      return;
    }

    const key = `${courseId}_${subjectId}`;
    const live = await fetchUpstream(
      `/api/topics?courseid=${encodeURIComponent(courseId)}&subjectid=${encodeURIComponent(subjectId)}`
    );
    const liveList = Array.isArray(live) ? live : [];
    const archived = archiveStore.topicsBySubject[key] || [];

    const merged = mergeByKey(archived, liveList, 'topicid').sort(
      (a, b) => (Number(a.sortingparam) || 0) - (Number(b.sortingparam) || 0)
    );
    if (merged.length > 0) {
      archiveStore.topicsBySubject[key] = merged;
    }
    res.json({ data: merged });
  });

  // 4. Videos / Lectures for a Topic or Study ROOM Subject Folder
  app.get('/api/videos', async (req, res) => {
    const courseId = String(req.query.courseid || '');
    const subjectId = String(req.query.subjectid || '');
    const topicId = String(req.query.topicid || subjectId || '');
    const includeHidden = req.query.includeHidden === '1';
    const forceRefresh = req.query.refresh === '1';
    if (!courseId || !subjectId) {
      res.status(400).json({ error: 'Missing courseid or subjectid' });
      return;
    }

    if (!includeHidden && (checkBatchHidden(courseId) || checkSubjectHidden(courseId, subjectId))) {
      res.json({ data: [] });
      return;
    }

    if (courseId.startsWith('sr_')) {
      await syncStudyRoomFromFirebase(false);
      // Only contact sahukgs.com when explicit refresh=1 is requested or Independent Mode is OFF
      const folderMatch = (subjectId || topicId).match(/^sync_(\d+)_(\d+)$/);
      if (folderMatch && (forceRefresh || !savedVaultState.independentMode)) {
        await syncKgsFolderFromSahukgs({
          batchId: folderMatch[1],
          folderId: folderMatch[2],
          force: forceRefresh,
        }).catch(() => ({ added: 0, updated: 0 }));
      }

      const srCoursesMap = buildStudyRoomCoursesMap();
      const course = srCoursesMap.get(courseId);
      const folder =
        course?.folders.find((f) => f.folderKey === subjectId) ||
        course?.folders.find((f) => f.folderKey === topicId);
      if (!course || !folder) {
        res.json({ data: [] });
        return;
      }
      const lectures = folder.items
        .map((item, idx) => {
          const formatted = formatStudyRoomLectureItem(item, idx, course, folder);
          return {
            ...formatted,
            isHidden: checkLectureHidden(formatted.id, courseId, folder.folderKey),
          };
        })
        .filter((lec) => includeHidden || !lec.isHidden);
      res.json({ data: lectures });
      return;
    }

    const key = `${courseId}_${subjectId}_${topicId}`;
    const live = await fetchUpstream(
      `/api/videos?courseid=${encodeURIComponent(courseId)}&subjectid=${encodeURIComponent(subjectId)}&topicid=${encodeURIComponent(topicId)}`
    );
    const liveList = Array.isArray(live) ? live : [];
    const archived = lecturesVault.videosByTopic[key] || [];

    const merged = mergeByKey(archived, liveList, 'id');
    if (merged.length > 0) {
      lecturesVault.videosByTopic[key] = merged;
      scheduleVaultSave();
    }
    const annotated = merged
      .map((lec) => ({
        ...lec,
        course_id: courseId,
        isHidden: checkLectureHidden(String(lec.id), courseId, subjectId),
      }))
      .filter((lec) => includeHidden || !lec.isHidden);
    res.json({ data: annotated });
  });

  // 5. Live & Upcoming Videos
  app.get('/api/live-upcoming', async (req, res) => {
    const courseId = String(req.query.courseid || '');
    const includeHidden = req.query.includeHidden === '1';
    if (!courseId || courseId.startsWith('sr_')) {
      res.json({ data: [] });
      return;
    }
    if (!includeHidden && checkBatchHidden(courseId)) {
      res.json({ data: [] });
      return;
    }
    const live = await fetchUpstream(`/api/live-upcoming?courseid=${encodeURIComponent(courseId)}`);
    const incoming: any[] = [];
    if (Array.isArray(live)) {
      incoming.push(...live);
    } else if (live && typeof live === 'object') {
      if (Array.isArray(live.live)) incoming.push(...live.live);
      if (Array.isArray(live.upcoming)) incoming.push(...live.upcoming);
    }
    const archived = lecturesVault.liveByCourse[courseId] || [];
    const merged = mergeByKey(archived, incoming, 'id');
    if (merged.length > 0) {
      lecturesVault.liveByCourse[courseId] = merged;
      scheduleVaultSave();
    }
    const annotated = merged
      .map((lec) => ({
        ...lec,
        course_id: courseId,
        isHidden: checkLectureHidden(String(lec.id), courseId),
      }))
      .filter((lec) => includeHidden || !lec.isHidden);
    res.json({ data: annotated });
  });

  // 6. Previous Live Videos
  app.get('/api/previous-live-videos', async (req, res) => {
    const courseId = String(req.query.courseid || '');
    const includeHidden = req.query.includeHidden === '1';
    if (!courseId || courseId.startsWith('sr_')) {
      res.json({ data: [] });
      return;
    }
    if (!includeHidden && checkBatchHidden(courseId)) {
      res.json({ data: [] });
      return;
    }
    const live = await fetchUpstream(
      `/api/previous-live-videos?courseid=${encodeURIComponent(courseId)}`
    );
    const liveList = Array.isArray(live) ? live : [];
    const archived = lecturesVault.prevLiveByCourse[courseId] || [];
    const merged = mergeByKey(archived, liveList, 'id');
    if (merged.length > 0) {
      lecturesVault.prevLiveByCourse[courseId] = merged;
      scheduleVaultSave();
    }
    const annotated = merged
      .map((lec) => ({
        ...lec,
        course_id: courseId,
        isHidden: checkLectureHidden(String(lec.id), courseId),
      }))
      .filter((lec) => includeHidden || !lec.isHidden);
    res.json({ data: annotated });
  });

  // 7. Single Video Details (Supports both Study ROOM and Sachin Academy lectures)
  app.get('/api/video-details', async (req, res) => {
    const courseId = String(req.query.courseid || '');
    const videoId = String(req.query.videoid || '');
    if (!courseId || !videoId) {
      res.status(400).json({ error: 'Missing courseid or videoid' });
      return;
    }

    if (courseId.startsWith('sr_')) {
      const srCoursesMap = buildStudyRoomCoursesMap();
      const course = srCoursesMap.get(courseId);
      if (course) {
        for (const folder of course.folders) {
          for (let i = 0; i < folder.items.length; i++) {
            const rawItem = folder.items[i];
            const candidateId = rawItem?.kgsId
              ? `${folder.folderKey}_kgs_${rawItem.kgsId}`
              : `${folder.folderKey}_item_${i}`;
            const legacyId = `${folder.folderKey}_item_${i}`;
            if (candidateId === videoId || legacyId === videoId) {
              const formatted = formatStudyRoomLectureItem(
                folder.items[i],
                i,
                course,
                folder
              );
              res.json({ data: formatted });
              return;
            }
          }
        }
      }
      res.status(404).json({ error: 'Study ROOM lecture not found' });
      return;
    }

    const key = `${courseId}_${videoId}`;
    const live = await fetchUpstream(
      `/api/video-details?courseid=${encodeURIComponent(courseId)}&videoid=${encodeURIComponent(videoId)}`
    );
    if (live && typeof live === 'object') {
      lecturesVault.videoDetailsById[key] = live;
      scheduleVaultSave();
      res.json({ data: live });
      return;
    }
    if (lecturesVault.videoDetailsById[key]) {
      res.json({ data: lecturesVault.videoDetailsById[key] });
      return;
    }
    res.status(404).json({ error: 'Video details not found' });
  });

  // 8. Global Search Across All Visible Lectures & Notes (KGS, PWThor & Sachin Academy)
  app.get('/api/search', async (req, res) => {
    const q = String(req.query.q || '').toLowerCase().trim();
    if (!q) {
      res.json({ data: [] });
      return;
    }
    await syncStudyRoomFromFirebase(false);
    const srCoursesMap = buildStudyRoomCoursesMap();
    const results: any[] = [];

    for (const course of srCoursesMap.values()) {
      if (checkBatchHidden(course.id, course.course_name)) continue;
      for (const folder of course.folders) {
        if (checkSubjectHidden(course.id, folder.folderKey)) continue;
        for (let idx = 0; idx < folder.items.length; idx++) {
          const rawItem = folder.items[idx];
          const itemId = rawItem?.kgsId
            ? `${folder.folderKey}_kgs_${rawItem.kgsId}`
            : `${folder.folderKey}_item_${idx}`;
          if (checkLectureHidden(itemId, course.id, folder.folderKey)) continue;
          const itemName = String(rawItem?.name || '').toLowerCase();
          const folderName = folder.folderName.toLowerCase();
          const courseName = course.course_name.toLowerCase();
          if (itemName.includes(q) || folderName.includes(q) || courseName.includes(q)) {
            results.push(formatStudyRoomLectureItem(rawItem, idx, course, folder));
            if (results.length >= 80) break;
          }
        }
        if (results.length >= 80) break;
      }
      if (results.length >= 80) break;
    }

    // Also search Sachin Academy vault lectures if space remains
    if (results.length < 80) {
      const sachinBatchMap = new Map<string, any>();
      for (const b of archiveStore.batches || []) {
        sachinBatchMap.set(String(b.id), b);
      }
      for (const [vKey, list] of Object.entries(lecturesVault.videosByTopic)) {
        if (!Array.isArray(list)) continue;
        const [cId, sId] = vKey.split('_');
        const batchObj = sachinBatchMap.get(String(cId));
        if (checkBatchHidden(String(cId), batchObj?.course_name)) continue;
        if (sId && checkSubjectHidden(String(cId), String(sId))) continue;
        for (const lec of list) {
          if (!lec || !lec.id) continue;
          if (checkLectureHidden(String(lec.id), String(cId), String(sId))) continue;
          const title = String(lec.Title || '').toLowerCase();
          const bName = String(batchObj?.course_name || '').toLowerCase();
          if (title.includes(q) || bName.includes(q)) {
            results.push({
              ...lec,
              course_id: String(cId),
              courseName: batchObj?.course_name || `Batch #${cId}`,
            });
            if (results.length >= 80) break;
          }
        }
        if (results.length >= 80) break;
      }
    }

    res.json({ data: results });
  });

  // 9. mehulxstudy Admin Panel & Visibility Control Endpoints
  app.get('/api/admin/overview', async (_req, res) => {
    await syncStudyRoomFromFirebase(false);
    const srCoursesMap = buildStudyRoomCoursesMap();
    const srCourses = Array.from(srCoursesMap.values()).map((c) => ({
      id: c.id,
      courseName: c.course_name,
      provider: c.provider as 'kgs' | 'pwthor' | 'sachin',
      isArchived: c.isArchived,
      isHidden: checkBatchHidden(c.id, c.course_name),
      isStudyRoom: true,
      subjectCount: c.subjectCount,
      lectureCount: c.lectureCount,
      folders: c.folders.map((f) => ({
        folderKey: f.folderKey,
        folderName: f.folderName,
        itemCount: f.items.length,
        isHidden: checkSubjectHidden(c.id, f.folderKey),
      })),
    }));

    const sachinCourses = (archiveStore.batches || []).map((b) => {
      const cId = String(b.id);
      const subs = archiveStore.subjectsByBatch[cId] || [];
      let lecCount = 0;
      for (const [vKey, arr] of Object.entries(lecturesVault.videosByTopic)) {
        if (vKey.startsWith(`${cId}_`) && Array.isArray(arr)) {
          lecCount += arr.length;
        }
      }
      return {
        id: cId,
        courseName: String(b.course_name || `Batch #${cId}`),
        provider: 'sachin' as const,
        isArchived: false,
        isHidden: checkBatchHidden(cId, b.course_name),
        isStudyRoom: false,
        subjectCount: subs.length,
        lectureCount: lecCount,
        folders: subs.map((s: any) => ({
          folderKey: String(s.subjectid),
          folderName: String(s.subject_name || 'Subject'),
          itemCount: 0,
          isHidden: checkSubjectHidden(cId, String(s.subjectid)),
        })),
      };
    });

    res.json({
      appSettings: {
        ...studyRoomState.appSettings,
        appName: adminControlState.appName || 'mehulxstudy',
      },
      siteLock: {
        lockEnabled: adminControlState.lockEnabled,
        lockCode: adminControlState.lockCode,
        lockVersion: adminControlState.lockVersion,
      },
      hiddenBatchIds: adminControlState.hiddenBatchIds,
      hiddenSubjectKeys: adminControlState.hiddenSubjectKeys,
      hiddenLectureIds: adminControlState.hiddenLectureIds,
      pinnedCourses: studyRoomState.pinnedCourses,
      trackedBatches: studyRoomState.trackedBatches,
      customBatchNames: studyRoomState.customBatchNames,
      courses: [...srCourses, ...sachinCourses],
    });
  });

  app.post('/api/admin/visibility', (req, res) => {
    const { type, ids, courseId, courseName, hidden } = req.body || {};
    if (!type || !Array.isArray(ids)) {
      res.status(400).json({ error: 'type and ids array are required' });
      return;
    }
    const shouldHide = Boolean(hidden);

    if (type === 'batch') {
      const legacyNames: string[] = courseName ? [String(courseName).trim()] : [];
      if (!shouldHide) {
        const srCoursesMap = buildStudyRoomCoursesMap();
        const idSet = new Set(ids.map((id: any) => String(id).trim()));
        for (const c of srCoursesMap.values()) {
          if (idSet.has(c.id)) legacyNames.push(c.course_name);
        }
        for (const b of archiveStore.batches || []) {
          if (idSet.has(String(b.id))) legacyNames.push(String(b.course_name || ''));
        }
      }
      adminControlState.hiddenBatchIds = updateHiddenBatchIds(
        adminControlState.hiddenBatchIds,
        ids.map((x: any) => String(x)),
        shouldHide,
        legacyNames
      );
      saveAdminControlNow();
      res.json({
        success: true,
        hiddenBatchIds: adminControlState.hiddenBatchIds,
      });
      return;
    }

    if (type === 'subject') {
      const set = new Set(adminControlState.hiddenSubjectKeys);
      for (const rawId of ids) {
        const cleanId = String(rawId).trim();
        if (!cleanId) continue;
        const composite = courseId ? `${courseId}::${cleanId}` : cleanId;
        if (shouldHide) {
          set.add(cleanId);
          set.add(composite);
        } else {
          set.delete(cleanId);
          set.delete(composite);
        }
      }
      adminControlState.hiddenSubjectKeys = Array.from(set);
      saveAdminControlNow();
      res.json({
        success: true,
        hiddenSubjectKeys: adminControlState.hiddenSubjectKeys,
      });
      return;
    }

    if (type === 'lecture') {
      const set = new Set(adminControlState.hiddenLectureIds);
      for (const rawId of ids) {
        const cleanId = String(rawId).trim();
        if (!cleanId) continue;
        const composite = courseId ? `${courseId}::${cleanId}` : cleanId;
        if (shouldHide) {
          set.add(cleanId);
          set.add(composite);
        } else {
          set.delete(cleanId);
          set.delete(composite);
        }
      }
      adminControlState.hiddenLectureIds = Array.from(set);
      saveAdminControlNow();
      res.json({
        success: true,
        hiddenLectureIds: adminControlState.hiddenLectureIds,
      });
      return;
    }

    res.status(400).json({ error: 'Invalid visibility type' });
  });

  app.post('/api/admin/add-item', async (req, res) => {
    const { courseName, folderName, name, type, videoLink, videoLink2, pdfLink } = req.body || {};
    if (!courseName || !folderName || !name) {
      res.status(400).json({ error: 'courseName, folderName, and name are required' });
      return;
    }
    const cleanCourse = String(courseName).trim();
    const cleanFolder = String(folderName).trim();

    let targetKey = Object.keys(studyRoomState.structuredLessons).find((k) => {
      const rec = studyRoomState.structuredLessons[k];
      return rec && rec.courseName === cleanCourse && rec.folderName === cleanFolder;
    });

    if (!targetKey) {
      targetKey = `custom_${Date.now()}`;
    }

    const builtItem = buildSavedVaultItem({
      name: String(name).trim(),
      type: type === 'note' ? 'note' : 'video',
      videoLink: videoLink ? String(videoLink).trim() : '',
      videoLink2: videoLink2 ? String(videoLink2).trim() : '',
      pdfLink: pdfLink ? String(pdfLink).trim() : '',
    });
    if (!builtItem) {
      res.status(400).json({ error: 'At least one valid video or PDF link is required' });
      return;
    }

    const existingSr = studyRoomState.structuredLessons[targetKey] || {
      courseName: cleanCourse,
      folderName: cleanFolder,
      provider: 'kgs' as const,
      createdAt: Date.now(),
      items: [],
    };
    const itemsArr = normalizeItemsArray(existingSr.items);
    itemsArr.unshift(builtItem);
    existingSr.items = itemsArr;
    studyRoomState.structuredLessons[targetKey] = existingSr;

    const existingSaved = savedVaultState.folders[targetKey] || {
      courseName: cleanCourse,
      folderName: cleanFolder,
      provider: 'kgs' as const,
      createdAt: Date.now(),
      items: [],
    };
    existingSaved.items = [builtItem, ...normalizeItemsArray(existingSaved.items)];
    savedVaultState.folders[targetKey] = existingSaved;

    saveSavedVaultNow();
    saveStudyRoomNow();

    res.json({ success: true, folderKey: targetKey, item: builtItem });
  });

  // Independent Self-Hosted Vault APIs (Zero sahukgs.com Dependency)
  app.get('/api/admin/vault/items', (_req, res) => {
    const stats = computeVaultHealthSummary(
      studyRoomState.structuredLessons,
      studyRoomState.archivedLessons
    );
    const savedItems: Array<{
      folderKey: string;
      courseName: string;
      folderName: string;
      itemIndex: number;
      item: any;
    }> = [];

    for (const [folderKey, folder] of Object.entries(savedVaultState.folders || {})) {
      if (!folder) continue;
      const list = normalizeItemsArray(folder.items);
      list.forEach((item, idx) => {
        savedItems.push({
          folderKey,
          courseName: folder.courseName,
          folderName: folder.folderName,
          itemIndex: idx,
          item,
        });
      });
    }

    res.json({
      independentMode: savedVaultState.independentMode,
      updatedAt: savedVaultState.updatedAt,
      stats,
      savedItems,
    });
  });

  app.post('/api/admin/vault/settings', (req, res) => {
    const { independentMode } = req.body || {};
    savedVaultState.independentMode = Boolean(independentMode);
    saveSavedVaultNow();
    res.json({
      success: true,
      independentMode: savedVaultState.independentMode,
    });
  });

  app.post('/api/admin/vault/save-lecture', (req, res) => {
    const {
      courseName,
      folderName,
      name,
      type,
      videoLink,
      videoLink2,
      pdfLink,
      bulkText,
    } = req.body || {};

    const cleanCourse = String(courseName || '').trim();
    const cleanFolder = String(folderName || '').trim();
    if (!cleanCourse || !cleanFolder) {
      res.status(400).json({ error: 'Batch/Course name and Subject/Folder name are required' });
      return;
    }

    const toSave =
      typeof bulkText === 'string' && bulkText.trim()
        ? parseBulkLinksInput(bulkText.trim(), String(name || 'Lecture').trim() || 'Lecture')
        : [
            buildSavedVaultItem({
              name: String(name || '').trim(),
              type: type === 'note' ? 'note' : 'video',
              videoLink: String(videoLink || '').trim(),
              videoLink2: String(videoLink2 || '').trim(),
              pdfLink: String(pdfLink || '').trim(),
            }),
          ].filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (toSave.length === 0) {
      res.status(400).json({
        error: 'No valid YouTube, Direct Server (.m3u8/.mp4), or PDF links found to save.',
      });
      return;
    }

    let targetKey = Object.keys(studyRoomState.structuredLessons).find((k) => {
      const rec = studyRoomState.structuredLessons[k];
      return (
        rec &&
        rec.courseName.trim().toLowerCase() === cleanCourse.toLowerCase() &&
        rec.folderName.trim().toLowerCase() === cleanFolder.toLowerCase()
      );
    });

    if (!targetKey) {
      const slugCourse = cleanCourse.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24);
      const slugFolder = cleanFolder.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24);
      targetKey = `custom_${slugCourse || 'batch'}_${slugFolder || 'folder'}_${Date.now()}`;
    }

    const existingSr = studyRoomState.structuredLessons[targetKey] || {
      courseName: cleanCourse,
      folderName: cleanFolder,
      provider: 'kgs' as const,
      createdAt: Date.now(),
      items: [],
    };
    const existingSaved = savedVaultState.folders[targetKey] || {
      courseName: cleanCourse,
      folderName: cleanFolder,
      provider: 'kgs' as const,
      createdAt: existingSr.createdAt || Date.now(),
      items: [],
    };

    const itemsToPrepend = [...toSave].reverse();
    existingSr.items = [...itemsToPrepend, ...normalizeItemsArray(existingSr.items)];
    existingSaved.items = [...itemsToPrepend, ...normalizeItemsArray(existingSaved.items)];

    studyRoomState.structuredLessons[targetKey] = existingSr;
    savedVaultState.folders[targetKey] = existingSaved;

    saveSavedVaultNow();
    saveStudyRoomNow();

    res.json({
      success: true,
      folderKey: targetKey,
      savedCount: toSave.length,
      items: toSave,
    });
  });

  app.post('/api/admin/vault/delete-item', (req, res) => {
    const { folderKey, kgsId, itemName } = req.body || {};
    const fKey = String(folderKey || '').trim();
    if (!fKey) {
      res.status(400).json({ error: 'folderKey is required' });
      return;
    }

    const matchesTarget = (it: any) => {
      if (!it) return false;
      if (kgsId && it.kgsId && String(it.kgsId) === String(kgsId)) return true;
      if (itemName && String(it.name || '').trim() === String(itemName).trim()) return true;
      return false;
    };

    let removed = 0;
    if (savedVaultState.folders[fKey]) {
      const prev = normalizeItemsArray(savedVaultState.folders[fKey].items);
      const next = prev.filter((it) => !matchesTarget(it));
      removed = Math.max(removed, prev.length - next.length);
      if (next.length === 0) delete savedVaultState.folders[fKey];
      else savedVaultState.folders[fKey].items = next;
    }

    if (studyRoomState.structuredLessons[fKey]) {
      const prev = normalizeItemsArray(studyRoomState.structuredLessons[fKey].items);
      const next = prev.filter((it) => !matchesTarget(it));
      removed = Math.max(removed, prev.length - next.length);
      if (next.length === 0) delete studyRoomState.structuredLessons[fKey];
      else studyRoomState.structuredLessons[fKey].items = next;
    }

    saveSavedVaultNow();
    saveStudyRoomNow();

    res.json({ success: true, removed });
  });

  app.post('/api/admin/vault/verify-url', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ ok: false, kind: 'invalid', message: 'Please enter a URL to check.' });
      return;
    }
    const kind = classifyInputUrl(rawUrl);
    if (kind === 'invalid') {
      res.json({ ok: false, kind, message: 'Invalid URL format. Must start with http:// or https://' });
      return;
    }

    if (kind === 'youtube-unlisted') {
      const { extractYouTubeId } = await import('./src/utils/crypto.ts');
      const ytId = extractYouTubeId(rawUrl);
      if (!ytId) {
        res.json({ ok: false, kind: 'invalid', message: 'Could not extract YouTube Video ID.' });
        return;
      }
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 7000);
        const ytRes = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`,
          { signal: ctrl.signal }
        );
        clearTimeout(timer);
        if (ytRes.ok) {
          const info: any = await ytRes.json().catch(() => ({}));
          res.json({
            ok: true,
            kind,
            status: ytRes.status,
            title: info?.title || '',
            message: `Working YouTube Link (${info?.title ? info.title : ytId})`,
          });
          return;
        }
        res.json({
          ok: false,
          kind,
          status: ytRes.status,
          message:
            ytRes.status === 401 || ytRes.status === 403 || ytRes.status === 404
              ? `Not Working (Private/Removed Video — HTTP ${ytRes.status})`
              : `Check returned HTTP ${ytRes.status}`,
        });
        return;
      } catch {
        res.json({
          ok: false,
          kind,
          status: 0,
          message: 'Network timeout while checking YouTube link.',
        });
        return;
      }
    }

    // Direct Server (.m3u8 / .mp4) or PDF check
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      let probe = await fetch(rawUrl, { method: 'HEAD', signal: ctrl.signal, redirect: 'follow' });
      clearTimeout(timer);
      if (probe.status === 405 || probe.status === 501) {
        const ctrl2 = new AbortController();
        const timer2 = setTimeout(() => ctrl2.abort(), 7000);
        probe = await fetch(rawUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-128' },
          signal: ctrl2.signal,
          redirect: 'follow',
        });
        clearTimeout(timer2);
      }
      const ok = probe.ok || probe.status === 206;
      res.json({
        ok,
        kind,
        status: probe.status,
        message: ok
          ? `Working ${kind === 'pdf' ? 'PDF' : 'Direct Server'} Link (HTTP ${probe.status})`
          : `Not Working / Blocked (HTTP ${probe.status})`,
      });
    } catch {
      res.json({
        ok: false,
        kind,
        status: 0,
        message: 'Server URL unreachable or timed out.',
      });
    }
  });

  app.post('/api/admin/vault/cleanup-links', (_req, res) => {
    const structuredRes = sanitizeStudyRoomFolderMap(studyRoomState.structuredLessons || {});
    const archivedRes = sanitizeStudyRoomFolderMap(studyRoomState.archivedLessons || {});

    studyRoomState.structuredLessons = structuredRes.sanitizedMap;
    studyRoomState.archivedLessons = archivedRes.sanitizedMap;
    saveStudyRoomNow();

    res.json({
      success: true,
      removedDeadVideoLinks:
        structuredRes.stats.removedDeadVideoLinks + archivedRes.stats.removedDeadVideoLinks,
      removedDeadPdfs:
        structuredRes.stats.removedDeadPdfs + archivedRes.stats.removedDeadPdfs,
      removedItems:
        structuredRes.stats.removedItems + archivedRes.stats.removedItems,
      removedFolders:
        structuredRes.stats.removedFolders + archivedRes.stats.removedFolders,
      unwrappedPdfs:
        structuredRes.stats.unwrappedPdfs + archivedRes.stats.unwrappedPdfs,
    });
  });

  app.get('/api/admin/vault/export', (_req, res) => {
    const payload = {
      exportedAt: new Date().toISOString(),
      appName: adminControlState.appName || 'mehulxstudy',
      independentMode: savedVaultState.independentMode,
      savedFolders: savedVaultState.folders,
      structuredLessons: studyRoomState.structuredLessons,
      archivedLessons: studyRoomState.archivedLessons,
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="mehulxstudy_independent_backup_${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  });

  app.post('/api/admin/vault/import', (req, res) => {
    const payload = req.body || {};
    const incomingFolders: Record<string, StudyRoomFolderRecord> =
      payload.savedFolders || payload.structuredLessons || payload.folders || {};

    if (!incomingFolders || typeof incomingFolders !== 'object') {
      res.status(400).json({ error: 'Invalid backup JSON payload' });
      return;
    }

    const { sanitizedMap } = sanitizeStudyRoomFolderMap(incomingFolders, {
      preserveCustomServerUrls: true,
    });

    let importedFolders = 0;
    let importedItems = 0;

    for (const [fKey, folder] of Object.entries(sanitizedMap)) {
      const items = normalizeItemsArray(folder.items).map((it) => ({
        ...it,
        customSaved: true,
      }));
      if (items.length === 0) continue;
      importedFolders++;
      importedItems += items.length;

      const prevSr = studyRoomState.structuredLessons[fKey];
      if (!prevSr) {
        studyRoomState.structuredLessons[fKey] = { ...folder, items };
      } else {
        const { mergedItems } = mergeStudyRoomFolderItems(
          normalizeItemsArray(prevSr.items),
          items
        );
        studyRoomState.structuredLessons[fKey] = { ...prevSr, items: mergedItems };
      }

      const prevSaved = savedVaultState.folders[fKey];
      if (!prevSaved) {
        savedVaultState.folders[fKey] = { ...folder, items };
      } else {
        const { mergedItems } = mergeStudyRoomFolderItems(
          normalizeItemsArray(prevSaved.items),
          items
        );
        savedVaultState.folders[fKey] = { ...prevSaved, items: mergedItems };
      }
    }

    saveSavedVaultNow();
    saveStudyRoomNow();

    res.json({
      success: true,
      importedFolders,
      importedItems,
    });
  });

  app.post('/api/admin/batch-action', async (req, res) => {
    const { action, courseName, batchId, newCourseName } = req.body || {};
    if (!action || (!courseName && !batchId)) {
      res.status(400).json({ error: 'Missing action or courseName' });
      return;
    }
    const target = String(courseName || batchId).trim();

    if (action === 'pin') {
      const set = new Set(studyRoomState.pinnedCourses);
      if (set.has(target)) set.delete(target);
      else set.add(target);
      studyRoomState.pinnedCourses = Array.from(set);
      scheduleStudyRoomSave();
      fetch(`${STUDY_ROOM_RTDB}/pinned_courses.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(studyRoomState.pinnedCourses),
      }).catch(() => {});
      res.json({ success: true, pinnedCourses: studyRoomState.pinnedCourses });
      return;
    }

    const targetFolderKeys = new Set<string>();
    const srCoursesMap = buildStudyRoomCoursesMap();
    for (const c of srCoursesMap.values()) {
      if (c.course_name === target || c.id === target || (batchId && c.id === String(batchId).trim())) {
        for (const f of c.folders) targetFolderKeys.add(f.folderKey);
      }
    }
    const matchesTarget = (k: string, rec: StudyRoomFolderRecord) =>
      Boolean(rec && (rec.courseName === target || targetFolderKeys.has(k)));

    if (action === 'archive') {
      for (const [k, rec] of Object.entries(studyRoomState.structuredLessons)) {
        if (matchesTarget(k, rec)) {
          studyRoomState.archivedLessons[k] = rec;
          delete studyRoomState.structuredLessons[k];
        }
      }
      scheduleStudyRoomSave();
      res.json({ success: true });
      return;
    }

    if (action === 'restore') {
      for (const [k, rec] of Object.entries(studyRoomState.archivedLessons)) {
        if (matchesTarget(k, rec)) {
          studyRoomState.structuredLessons[k] = rec;
          delete studyRoomState.archivedLessons[k];
        }
      }
      scheduleStudyRoomSave();
      res.json({ success: true });
      return;
    }

    if (action === 'rename' && newCourseName) {
      const cleanNew = String(newCourseName).trim();
      for (const [k, rec] of Object.entries(studyRoomState.structuredLessons)) {
        if (matchesTarget(k, rec)) rec.courseName = cleanNew;
      }
      for (const [k, rec] of Object.entries(studyRoomState.archivedLessons)) {
        if (matchesTarget(k, rec)) rec.courseName = cleanNew;
      }
      scheduleStudyRoomSave();
      res.json({ success: true });
      return;
    }

    if (action === 'delete') {
      for (const [k, rec] of Object.entries(studyRoomState.structuredLessons)) {
        if (matchesTarget(k, rec)) delete studyRoomState.structuredLessons[k];
      }
      for (const [k, rec] of Object.entries(studyRoomState.archivedLessons)) {
        if (matchesTarget(k, rec)) delete studyRoomState.archivedLessons[k];
      }
      scheduleStudyRoomSave();
      res.json({ success: true });
      return;
    }

    res.status(400).json({ error: 'Unsupported action' });
  });

  app.post('/api/admin/branding', (req, res) => {
    const { appName, tagline, logoUrl } = req.body || {};
    adminControlState.appName = appName ? String(appName).trim() : adminControlState.appName;
    adminControlState.tagline =
      tagline !== undefined ? String(tagline).trim() : adminControlState.tagline;
    adminControlState.logoUrl =
      logoUrl !== undefined ? String(logoUrl).trim() : adminControlState.logoUrl;
    studyRoomState.appSettings = {
      appName: adminControlState.appName,
      tagline: adminControlState.tagline,
      logoUrl: adminControlState.logoUrl,
    };
    saveAdminControlNow();
    scheduleStudyRoomSave();
    res.json({ success: true, appSettings: studyRoomState.appSettings });
  });

  // Live sahukgs.com/batches Catalog Endpoint (1,143+ KGS Batches)
  app.get('/api/kgs/catalog', async (req, res) => {
    const force = req.query.force === '1';
    const [catalog] = await Promise.all([
      fetchKgsCatalog(force),
      syncStudyRoomFromFirebase(false),
    ]);
    res.json({
      data: catalog,
      trackedBatches: studyRoomState.trackedBatches,
      customBatchNames: studyRoomState.customBatchNames,
      lastSahukgsSyncAt: lastSahukgsSyncIso,
    });
  });

  app.post('/api/admin/sync-kgs', async (req, res) => {
    const { batchId, customCourseName } = req.body || {};
    try {
      const cleanBatchId = batchId ? String(batchId).trim() : '';
      const cleanCustomName = customCourseName ? String(customCourseName).trim() : '';

      let syncResult: { updated: number; message: string };

      if (cleanBatchId) {
        const nextTracked = Array.from(
          new Set([...(studyRoomState.trackedBatches || []), cleanBatchId])
        );
        studyRoomState.trackedBatches = nextTracked;

        await fetch(`${STUDY_ROOM_RTDB}/tracked_batches.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextTracked),
        }).catch(() => {});

        if (cleanCustomName) {
          studyRoomState.customBatchNames[cleanBatchId] = cleanCustomName;
          await fetch(
            `${STUDY_ROOM_RTDB}/custom_batch_names/${encodeURIComponent(cleanBatchId)}.json`,
            {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(cleanCustomName),
            }
          ).catch(() => {});
        }
        scheduleStudyRoomSave();

        const updatedCount = await syncKgsBatchFromSahukgs(
          cleanBatchId,
          cleanCustomName || undefined,
          { force: true, syncAllFolderLectures: true }
        );
        syncResult = {
          updated: updatedCount,
          message:
            updatedCount > 0
              ? `Synced ${updatedCount} new/updated lectures for Batch #${cleanBatchId} from sahukgs.com`
              : `Batch #${cleanBatchId} is already up to date with sahukgs.com`,
        };
      } else {
        syncResult = await triggerSahukgsLiveSync(true);
      }

      res.json({
        success: true,
        updated: syncResult.updated,
        message: syncResult.message,
        trackedBatches: studyRoomState.trackedBatches,
        lastSahukgsSyncAt: lastSahukgsSyncIso,
        totalFolders: Object.keys(studyRoomState.structuredLessons).length,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Sync failed' });
    }
  });

  app.post('/api/admin/untrack-kgs', async (req, res) => {
    const { batchId } = req.body || {};
    const cleanId = batchId ? String(batchId).trim() : '';
    if (!cleanId) {
      res.status(400).json({ error: 'Missing batchId' });
      return;
    }
    studyRoomState.trackedBatches = (studyRoomState.trackedBatches || []).filter(
      (id) => String(id) !== cleanId
    );
    scheduleStudyRoomSave();
    await fetch(`${STUDY_ROOM_RTDB}/tracked_batches.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(studyRoomState.trackedBatches),
    }).catch(() => {});

    res.json({
      success: true,
      trackedBatches: studyRoomState.trackedBatches,
    });
  });

  // 10. Vault Status & Full Batch Permanent Archiver
  app.get('/api/vault/status', (_req, res) => {
    const srCoursesMap = buildStudyRoomCoursesMap();
    let srSubjectCount = 0;
    let srLectureCount = 0;
    for (const c of srCoursesMap.values()) {
      srSubjectCount += c.subjectCount;
      srLectureCount += c.lectureCount;
    }

    const totalArchivedTopics =
      Object.keys(lecturesVault.videosByTopic).length + srSubjectCount;
    let totalArchivedLectures = srLectureCount;
    for (const list of Object.values(lecturesVault.videosByTopic)) {
      totalArchivedLectures += Array.isArray(list) ? list.length : 0;
    }
    res.json({
      savedAt: archiveStore.savedAt,
      updatedAt: studyRoomState.updatedAt || lecturesVault.updatedAt,
      totalBatches: srCoursesMap.size + archiveStore.batches.length,
      totalSubjects:
        srSubjectCount +
        Object.values(archiveStore.subjectsByBatch).reduce(
          (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
          0
        ),
      totalChapters:
        srSubjectCount +
        Object.values(archiveStore.topicsBySubject).reduce(
          (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
          0
        ),
      totalArchivedTopics,
      totalArchivedLectures,
      syncedBatches: lecturesVault.syncedBatches,
    });
  });

  app.post('/api/vault/sync-batch', async (req, res) => {
    const courseId = String(req.body?.courseId || '');
    if (!courseId) {
      res.status(400).json({ error: 'Missing courseId' });
      return;
    }

    if (courseId.startsWith('sr_')) {
      await syncStudyRoomFromFirebase(true);
      const srCoursesMap = buildStudyRoomCoursesMap();
      const course = srCoursesMap.get(courseId);
      const lectureCount = course ? course.lectureCount : 0;
      lecturesVault.syncedBatches[courseId] = {
        syncedAt: new Date().toISOString(),
        lectureCount,
      };
      scheduleVaultSave();
      res.json({
        success: true,
        courseId,
        lectureCount,
        syncedAt: lecturesVault.syncedBatches[courseId].syncedAt,
      });
      return;
    }

    try {
      let subjects = archiveStore.subjectsByBatch[courseId] || [];
      if (subjects.length === 0) {
        const liveSubs = await fetchUpstream(
          `/api/subjects?courseid=${encodeURIComponent(courseId)}`
        );
        if (Array.isArray(liveSubs)) {
          subjects = liveSubs;
          archiveStore.subjectsByBatch[courseId] = subjects;
        }
      }

      const pairs: Array<{ subjectId: string; topicId: string }> = [];
      for (const sub of subjects) {
        const tKey = `${courseId}_${sub.subjectid}`;
        let topics = archiveStore.topicsBySubject[tKey] || [];
        if (topics.length === 0) {
          const liveTops = await fetchUpstream(
            `/api/topics?courseid=${encodeURIComponent(courseId)}&subjectid=${encodeURIComponent(sub.subjectid)}`
          );
          if (Array.isArray(liveTops)) {
            topics = liveTops;
            archiveStore.topicsBySubject[tKey] = topics;
          }
        }
        for (const top of topics) {
          pairs.push({ subjectId: String(sub.subjectid), topicId: String(top.topicid) });
        }
      }

      let lectureCount = 0;
      const targetPairs = pairs.slice(0, 40);
      for (let i = 0; i < targetPairs.length; i += 10) {
        const slice = targetPairs.slice(i, i + 10);
        await Promise.all(
          slice.map(async ({ subjectId, topicId }) => {
            const vKey = `${courseId}_${subjectId}_${topicId}`;
            const vids = await fetchUpstream(
              `/api/videos?courseid=${encodeURIComponent(courseId)}&subjectid=${encodeURIComponent(subjectId)}&topicid=${encodeURIComponent(topicId)}`
            );
            if (Array.isArray(vids) && vids.length > 0) {
              lecturesVault.videosByTopic[vKey] = mergeByKey(
                lecturesVault.videosByTopic[vKey] || [],
                vids,
                'id'
              );
            }
            lectureCount += (lecturesVault.videosByTopic[vKey] || []).length;
          })
        );
      }

      lecturesVault.syncedBatches[courseId] = {
        syncedAt: new Date().toISOString(),
        lectureCount,
      };
      scheduleVaultSave();

      res.json({
        success: true,
        courseId,
        lectureCount,
        syncedAt: lecturesVault.syncedBatches[courseId].syncedAt,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to sync batch vault' });
    }
  });

  // 11. Direct PDF File Attachment Download for Phones & Desktop
  app.get('/api/download/pdf', async (req, res) => {
    const rawUrl = String(req.query.url || '');
    const title = String(req.query.title || 'Study_ROOM_Notes')
      .replace(/[^a-zA-Z0-9_\-\u0900-\u097F ]/g, '_')
      .trim()
      .slice(0, 60);

    if (!rawUrl || !rawUrl.startsWith('http')) {
      res.status(400).json({ error: 'Invalid PDF URL' });
      return;
    }

    const candidates = [
      rawUrl,
      `${WORKER_PROXY}${encodeURIComponent(rawUrl)}`,
    ];

    for (const target of candidates) {
      try {
        const upstream = await fetch(target);
        if (!upstream.ok) continue;
        const arrayBuf = await upstream.arrayBuffer();
        if (arrayBuf.byteLength === 0) continue;
        const safeAsciiName = title.replace(/[^\x20-\x7E]/g, '_') || 'Lecture_Notes';
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${safeAsciiName}.pdf"; filename*=UTF-8''${encodeURIComponent(title)}.pdf`
        );
        res.setHeader('Content-Length', String(arrayBuf.byteLength));
        res.send(Buffer.from(arrayBuf));
        return;
      } catch {
        // try next candidate
      }
    }

    res.redirect(rawUrl);
  });

  // 12. CORS-Free Stream / Segment Proxy for Video Downloader & Range-supporting streams
  app.get('/api/download/proxy', async (req, res) => {
    const rawUrl = String(req.query.url || '');
    if (!rawUrl || !rawUrl.startsWith('http')) {
      res.status(400).json({ error: 'Invalid target URL' });
      return;
    }
    const forwardHeaders: Record<string, string> = {};
    if (req.headers.range) {
      forwardHeaders.Range = String(req.headers.range);
    }
    const candidates = [
      rawUrl,
      `${WORKER_PROXY}${encodeURIComponent(rawUrl)}`,
    ];
    for (const target of candidates) {
      try {
        const upstream = await fetch(target, { headers: forwardHeaders });
        if (!upstream.ok && upstream.status !== 206) continue;
        const ct = upstream.headers.get('content-type') || 'application/octet-stream';
        res.status(upstream.status);
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', ct);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        const contentLength = upstream.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        const acceptRanges = upstream.headers.get('accept-ranges');
        if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

        if (upstream.body) {
          const { Readable } = await import('node:stream');
          Readable.fromWeb(upstream.body as any).pipe(res);
          return;
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.send(buf);
        return;
      } catch {
        // try next
      }
    }
    res.status(502).json({ error: 'Failed to proxy media segment' });
  });

  const hasDist = fs.existsSync(path.join(__dirname, 'dist', 'index.html'));
  const isProd = process.env.NODE_ENV === 'production' || (process.env.npm_lifecycle_event === 'start' && hasDist);
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Study ROOM Upgraded Permanent Portal running on http://0.0.0.0:${port}`);
  });
}

startServer();
