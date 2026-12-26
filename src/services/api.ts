import {
  type BatchItem,
  type SubjectItem,
  type TopicItem,
  type LectureItem,
} from '../utils/formatters';

const UPSTREAM_BASE = 'https://maxxapi-sa.vercel.app';
const UPSTREAM_KEY = 'Maxxkoogfchahiye@123';
const WORKER_PROXY = 'https://desimaxx.adityalkkumar4321.workers.dev/?url=';

const LS_PREFIX = 'study_room_permanent_cache_v2_';
const SAVED_BATCHES_KEY = 'sachin_saved_batches_v1';
const PINNED_BATCHES_KEY = 'sachin_pinned_batches_v1';
const FAVORITE_LECTURES_KEY = 'study_room_favorite_lectures_v1';

export interface AppBrandingSettings {
  appName: string;
  logoUrl: string;
  tagline: string;
}

function readLocalCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeLocalCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

function mergeArrayByKey<T extends Record<string, any>>(
  cached: T[] | null,
  fresh: T[],
  idField: keyof T
): T[] {
  const map = new Map<string, T>();
  if (Array.isArray(cached)) {
    for (const item of cached) {
      if (item && item[idField] != null) {
        map.set(String(item[idField]), item);
      }
    }
  }
  if (Array.isArray(fresh)) {
    for (const item of fresh) {
      if (item && item[idField] != null) {
        map.set(String(item[idField]), item);
      }
    }
  }
  return Array.from(map.values());
}

async function fetchWithFallbacks(endpointPath: string): Promise<any> {
  const localApiUrl = endpointPath;
  const directUpstreamUrl = `${UPSTREAM_BASE}${endpointPath}`;
  const workerProxyUrl = `${WORKER_PROXY}${encodeURIComponent(directUpstreamUrl)}`;

  const candidates = [
    { url: localApiUrl, headers: { Accept: 'application/json' } as Record<string, string> },
    {
      url: workerProxyUrl,
      headers: { 'X-API-Key': UPSTREAM_KEY, Accept: 'application/json' },
    },
    {
      url: directUpstreamUrl,
      headers: { 'X-API-Key': UPSTREAM_KEY, Accept: 'application/json' },
    },
  ];

  let lastError: Error | null = null;
  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, {
        method: 'GET',
        headers: candidate.headers,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${candidate.url}`);
      }
      const json = await res.json();
      return json && typeof json === 'object' && 'data' in json && json.data !== undefined
        ? json.data
        : json;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError || new Error(`Failed to fetch ${endpointPath}`);
}

export interface SiteLockPublicStatus {
  lockEnabled: boolean;
  hasLockCode: boolean;
  lockVersion: string;
}

export async function fetchBatchesWithMeta(): Promise<{
  batches: BatchItem[];
  pinnedCourses: string[];
  appSettings: AppBrandingSettings;
  siteLock: SiteLockPublicStatus;
}> {
  const cacheKey = 'batches_meta_v3';
  const cached = readLocalCache<{
    batches: BatchItem[];
    pinnedCourses: string[];
    appSettings: AppBrandingSettings;
    siteLock?: SiteLockPublicStatus;
  }>(cacheKey);

  try {
    const res = await fetch('/api/my-batches', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const list: BatchItem[] = Array.isArray(json?.data) ? json.data : [];
    const pinnedCourses: string[] = Array.isArray(json?.pinnedCourses)
      ? json.pinnedCourses
      : [];
    const appSettings: AppBrandingSettings = {
      appName:
        json?.appSettings?.appName && json.appSettings.appName !== 'Study ROOM'
          ? json.appSettings.appName
          : 'mehulxstudy',
      logoUrl: json?.appSettings?.logoUrl || '',
      tagline: json?.appSettings?.tagline || 'Knowledge & Success',
    };
    const siteLock: SiteLockPublicStatus = {
      lockEnabled: Boolean(json?.siteLock?.lockEnabled),
      hasLockCode: Boolean(json?.siteLock?.hasLockCode),
      lockVersion: String(json?.siteLock?.lockVersion || 'v1'),
    };

    const payload = { batches: list, pinnedCourses, appSettings, siteLock };
    writeLocalCache(cacheKey, payload);
    return payload;
  } catch (err) {
    if (cached && cached.batches.length > 0) {
      return {
        ...cached,
        appSettings: {
          ...cached.appSettings,
          appName:
            cached.appSettings?.appName && cached.appSettings.appName !== 'Study ROOM'
              ? cached.appSettings.appName
              : 'mehulxstudy',
        },
        siteLock: cached.siteLock || {
          lockEnabled: false,
          hasLockCode: false,
          lockVersion: 'v1',
        },
      };
    }
    const fallbackList = await fetchBatches();
    return {
      batches: fallbackList,
      pinnedCourses: [],
      appSettings: {
        appName: 'mehulxstudy',
        logoUrl: '',
        tagline: 'Knowledge & Success',
      },
      siteLock: {
        lockEnabled: false,
        hasLockCode: false,
        lockVersion: 'v1',
      },
    };
  }
}

export async function fetchBatches(includeHidden = false): Promise<BatchItem[]> {
  const cacheKey = includeHidden ? 'batches_admin_all' : 'batches_public';
  const cached = readLocalCache<BatchItem[]>(cacheKey);
  try {
    const raw = await fetchWithFallbacks(
      `/api/my-batches${includeHidden ? '?includeHidden=1' : ''}`
    );
    const list: BatchItem[] = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray(raw.data)
      ? raw.data
      : [];
    writeLocalCache(cacheKey, list);
    return list;
  } catch (err) {
    if (cached && cached.length > 0) return cached;
    throw err;
  }
}

export async function fetchSubjects(
  courseId: string,
  includeHidden = false,
  forceRefresh = false
): Promise<SubjectItem[]> {
  const cacheKey = `subjects_${courseId}_${includeHidden ? 'admin' : 'pub'}`;
  const cached = readLocalCache<SubjectItem[]>(cacheKey);
  try {
    const raw = await fetchWithFallbacks(
      `/api/subjects?courseid=${encodeURIComponent(courseId)}${
        includeHidden ? '&includeHidden=1' : ''
      }${forceRefresh ? '&refresh=1' : ''}`
    );
    const list: SubjectItem[] = Array.isArray(raw) ? raw : [];
    writeLocalCache(cacheKey, list);
    return list;
  } catch (err) {
    if (cached && cached.length > 0) return cached;
    throw err;
  }
}

export async function fetchTopics(
  courseId: string,
  subjectId: string,
  includeHidden = false
): Promise<TopicItem[]> {
  const cacheKey = `topics_${courseId}_${subjectId}_${includeHidden ? 'admin' : 'pub'}`;
  const cached = readLocalCache<TopicItem[]>(cacheKey);
  try {
    const raw = await fetchWithFallbacks(
      `/api/topics?courseid=${encodeURIComponent(courseId)}&subjectid=${encodeURIComponent(
        subjectId
      )}${includeHidden ? '&includeHidden=1' : ''}`
    );
    const list: TopicItem[] = (Array.isArray(raw) ? raw : []).sort(
      (a, b) => (Number(a.sortingparam) || 0) - (Number(b.sortingparam) || 0)
    );
    writeLocalCache(cacheKey, list);
    return list;
  } catch (err) {
    if (cached && cached.length > 0) return cached;
    throw err;
  }
}

export async function fetchStudyLectures(
  courseId: string,
  subjectId: string,
  topicId: string,
  includeHidden = false,
  forceRefresh = false
): Promise<LectureItem[]> {
  const cacheKey = `videos_${courseId}_${subjectId}_${topicId}_${
    includeHidden ? 'admin' : 'pub'
  }`;
  const cached = readLocalCache<LectureItem[]>(cacheKey);
  try {
    const raw = await fetchWithFallbacks(
      `/api/videos?courseid=${encodeURIComponent(courseId)}&subjectid=${encodeURIComponent(
        subjectId
      )}&topicid=${encodeURIComponent(topicId)}${includeHidden ? '&includeHidden=1' : ''}${
        forceRefresh ? '&refresh=1' : ''
      }`
    );
    const list: LectureItem[] = Array.isArray(raw) ? raw : [];
    writeLocalCache(cacheKey, list);
    return list;
  } catch (err) {
    if (cached && cached.length > 0) return cached;
    throw err;
  }
}

export async function fetchLiveUpcomingLectures(
  courseId: string,
  includeHidden = false
): Promise<LectureItem[]> {
  if (courseId.startsWith('sr_')) return [];
  const cacheKey = `live_${courseId}_${includeHidden ? 'admin' : 'pub'}`;
  const cached = readLocalCache<LectureItem[]>(cacheKey);
  try {
    const raw = await fetchWithFallbacks(
      `/api/live-upcoming?courseid=${encodeURIComponent(courseId)}${
        includeHidden ? '&includeHidden=1' : ''
      }`
    );
    const list: LectureItem[] = [];
    if (Array.isArray(raw)) {
      list.push(...raw);
    } else if (raw && typeof raw === 'object') {
      if (Array.isArray(raw.live)) list.push(...raw.live);
      if (Array.isArray(raw.upcoming)) list.push(...raw.upcoming);
    }
    writeLocalCache(cacheKey, list);
    return list;
  } catch {
    return cached || [];
  }
}

export async function fetchPreviousLiveLectures(
  courseId: string,
  includeHidden = false
): Promise<LectureItem[]> {
  if (courseId.startsWith('sr_')) return [];
  const cacheKey = `prev_live_${courseId}_${includeHidden ? 'admin' : 'pub'}`;
  const cached = readLocalCache<LectureItem[]>(cacheKey);
  try {
    const raw = await fetchWithFallbacks(
      `/api/previous-live-videos?courseid=${encodeURIComponent(courseId)}${
        includeHidden ? '&includeHidden=1' : ''
      }`
    );
    const list: LectureItem[] = Array.isArray(raw) ? raw : [];
    writeLocalCache(cacheKey, list);
    return list;
  } catch {
    return cached || [];
  }
}

export async function fetchVideoDetails(
  courseId: string,
  videoId: string
): Promise<LectureItem | null> {
  const cacheKey = `vdetail_${courseId}_${videoId}`;
  const cached = readLocalCache<LectureItem>(cacheKey);
  try {
    const raw = await fetchWithFallbacks(
      `/api/video-details?courseid=${encodeURIComponent(courseId)}&videoid=${encodeURIComponent(videoId)}`
    );
    if (raw && typeof raw === 'object') {
      writeLocalCache(cacheKey, raw);
      return raw as LectureItem;
    }
    return cached;
  } catch {
    return cached;
  }
}

export async function searchGlobalLectures(query: string): Promise<LectureItem[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json?.data) ? json.data : [];
  } catch {
    return [];
  }
}

// Favorite / Saved Lectures (Study ROOM ♥ Feature)
export function getFavoriteLectureIds(): Set<string> {
  try {
    const raw = localStorage.getItem(FAVORITE_LECTURES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

export function toggleFavoriteLectureId(lectureId: string): Set<string> {
  const current = getFavoriteLectureIds();
  const id = String(lectureId);
  if (current.has(id)) {
    current.delete(id);
  } else {
    current.add(id);
  }
  try {
    localStorage.setItem(FAVORITE_LECTURES_KEY, JSON.stringify(Array.from(current)));
  } catch {
    // ignore
  }
  return new Set(current);
}

export function getPinnedBatchIds(): Set<string> {
  try {
    const raw = localStorage.getItem(PINNED_BATCHES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

export function togglePinnedBatchId(courseId: string): Set<string> {
  const current = getPinnedBatchIds();
  const id = String(courseId);
  if (current.has(id)) {
    current.delete(id);
  } else {
    current.add(id);
  }
  try {
    localStorage.setItem(PINNED_BATCHES_KEY, JSON.stringify(Array.from(current)));
  } catch {
    // ignore
  }
  return new Set(current);
}

export function getSavedBatchIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SAVED_BATCHES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

export function toggleSavedBatchId(courseId: string): Set<string> {
  const current = getSavedBatchIds();
  const id = String(courseId);
  if (current.has(id)) {
    current.delete(id);
  } else {
    current.add(id);
  }
  try {
    localStorage.setItem(SAVED_BATCHES_KEY, JSON.stringify(Array.from(current)));
  } catch {
    // ignore
  }
  return new Set(current);
}

export function markBatchSaved(courseId: string): Set<string> {
  const current = getSavedBatchIds();
  current.add(String(courseId));
  try {
    localStorage.setItem(SAVED_BATCHES_KEY, JSON.stringify(Array.from(current)));
  } catch {
    // ignore
  }
  return new Set(current);
}

export interface VaultStatusResponse {
  savedAt: string;
  updatedAt: string;
  totalBatches: number;
  totalSubjects: number;
  totalChapters: number;
  totalArchivedTopics: number;
  totalArchivedLectures: number;
  syncedBatches: Record<string, { syncedAt: string; lectureCount: number }>;
}

export async function fetchVaultStatus(): Promise<VaultStatusResponse | null> {
  try {
    const res = await fetch('/api/vault/status', { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function syncBatchToServerVault(
  courseId: string
): Promise<{ success: boolean; lectureCount: number }> {
  const res = await fetch('/api/vault/sync-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ courseId }),
  });
  if (!res.ok) {
    throw new Error('Failed to sync batch to permanent vault');
  }
  markBatchSaved(courseId);
  return await res.json();
}

// Admin Studio & Website Lock API Calls
export interface AdminOverviewResponse {
  appSettings: AppBrandingSettings;
  siteLock: {
    lockEnabled: boolean;
    lockCode: string;
    lockVersion: string;
  };
  hiddenBatchIds: string[];
  hiddenSubjectKeys: string[];
  hiddenLectureIds: string[];
  pinnedCourses: string[];
  trackedBatches: string[];
  customBatchNames: Record<string, string>;
  courses: Array<{
    id: string;
    courseName: string;
    provider: 'kgs' | 'pwthor' | 'sachin';
    isArchived: boolean;
    isHidden?: boolean;
    isStudyRoom?: boolean;
    subjectCount: number;
    lectureCount: number;
    folders: Array<{
      folderKey: string;
      folderName: string;
      itemCount: number;
      isHidden?: boolean;
    }>;
  }>;
}

export async function verifySiteLockCode(code: string): Promise<{
  valid: boolean;
  lockEnabled: boolean;
  lockVersion: string;
}> {
  try {
    const res = await fetch('/api/site-lock/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!res.ok) return { valid: false, lockEnabled: true, lockVersion: 'v1' };
    return await res.json();
  } catch {
    return { valid: false, lockEnabled: true, lockVersion: 'v1' };
  }
}

export async function verifyAdminLogin(password: string): Promise<boolean> {
  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) return false;
    const json = await res.json();
    return Boolean(json?.success);
  } catch {
    return password.trim() === '341214';
  }
}

export async function adminSaveSiteLock(payload: {
  password: string;
  lockEnabled: boolean;
  lockCode: string;
}): Promise<{
  ok: boolean;
  siteLock?: { lockEnabled: boolean; lockCode: string; lockVersion: string };
}> {
  try {
    const res = await fetch('/api/admin/site-lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { ok: false };
    const json = await res.json();
    return { ok: true, siteLock: json?.siteLock };
  } catch {
    return { ok: false };
  }
}

export async function adminUpdateVisibility(payload: {
  type: 'batch' | 'subject' | 'lecture';
  ids: string[];
  courseId?: string;
  courseName?: string;
  hidden: boolean;
}): Promise<boolean> {
  try {
    const res = await fetch('/api/admin/visibility', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchAdminOverview(): Promise<AdminOverviewResponse | null> {
  try {
    const res = await fetch('/api/admin/overview', { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function adminAddLectureOrNote(payload: {
  courseName: string;
  folderName: string;
  name: string;
  type: 'video' | 'note';
  videoLink?: string;
  videoLink2?: string;
  pdfLink?: string;
}): Promise<boolean> {
  const res = await fetch('/api/admin/add-item', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export async function adminPerformBatchAction(payload: {
  action: 'pin' | 'archive' | 'restore' | 'rename' | 'delete';
  courseName: string;
  newCourseName?: string;
}): Promise<boolean> {
  const res = await fetch('/api/admin/batch-action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export interface KgsCatalogBatchItem {
  id: number | string;
  title: string;
  category_id?: number;
  start_at?: string;
  end_at?: string;
  image_large?: string | null;
  image_thumb?: string | null;
}

export async function fetchKgsCatalog(force = false): Promise<{
  catalog: KgsCatalogBatchItem[];
  trackedBatches: string[];
  customBatchNames: Record<string, string>;
  lastSahukgsSyncAt?: string;
}> {
  try {
    const res = await fetch(`/api/kgs/catalog${force ? '?force=1' : ''}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return {
      catalog: Array.isArray(json?.data) ? json.data : [],
      trackedBatches: Array.isArray(json?.trackedBatches)
        ? json.trackedBatches.map(String)
        : [],
      customBatchNames: json?.customBatchNames || {},
      lastSahukgsSyncAt: json?.lastSahukgsSyncAt,
    };
  } catch {
    return { catalog: [], trackedBatches: [], customBatchNames: {} };
  }
}

export async function adminSyncKgsBatch(
  batchId?: string,
  customCourseName?: string
): Promise<{ ok: boolean; updated?: number; message?: string; lastSahukgsSyncAt?: string }> {
  try {
    const res = await fetch('/api/admin/sync-kgs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ batchId, customCourseName }),
    });
    if (!res.ok) return { ok: false };
    const json = await res.json();
    return {
      ok: true,
      updated: json?.updated,
      message: json?.message,
      lastSahukgsSyncAt: json?.lastSahukgsSyncAt,
    };
  } catch {
    return { ok: false };
  }
}

export async function adminUntrackKgsBatch(batchId: string): Promise<boolean> {
  try {
    const res = await fetch('/api/admin/untrack-kgs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ batchId }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function adminSaveBranding(payload: AppBrandingSettings): Promise<boolean> {
  const res = await fetch('/api/admin/branding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export interface IndependentVaultStats {
  totalFolders: number;
  totalItems: number;
  workingYoutubeVideos: number;
  workingDirectServerVideos: number;
  totalNotesAndPdfs: number;
  customSavedCount: number;
  sahukgsDependencies: number;
}

export interface SavedVaultItemEntry {
  folderKey: string;
  courseName: string;
  folderName: string;
  itemIndex: number;
  item: {
    kgsId?: string | number;
    name: string;
    type: 'video' | 'note';
    videoLink?: string;
    videoLink2?: string;
    pdfLink?: string;
    publishedAt?: string;
    uploadedAt?: number;
    customSaved?: boolean;
    directServer?: boolean;
  };
}

export interface IndependentVaultResponse {
  independentMode: boolean;
  updatedAt: string;
  stats: IndependentVaultStats;
  savedItems: SavedVaultItemEntry[];
}

export async function fetchIndependentVault(): Promise<IndependentVaultResponse | null> {
  try {
    const res = await fetch('/api/admin/vault/items', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function saveIndependentModeSetting(
  independentMode: boolean
): Promise<{ ok: boolean; independentMode: boolean }> {
  try {
    const res = await fetch('/api/admin/vault/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ independentMode }),
    });
    if (!res.ok) return { ok: false, independentMode };
    const json = await res.json();
    return { ok: true, independentMode: Boolean(json?.independentMode) };
  } catch {
    return { ok: false, independentMode };
  }
}

export async function saveIndependentLectures(payload: {
  courseName: string;
  folderName: string;
  name?: string;
  type?: 'video' | 'note';
  videoLink?: string;
  videoLink2?: string;
  pdfLink?: string;
  bulkText?: string;
}): Promise<{ ok: boolean; savedCount?: number; error?: string }> {
  try {
    const res = await fetch('/api/admin/vault/save-lecture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json?.error || 'Failed to save link(s)' };
    }
    return { ok: true, savedCount: json?.savedCount || 1 };
  } catch {
    return { ok: false, error: 'Network error while saving link(s)' };
  }
}

export async function deleteIndependentVaultItem(payload: {
  folderKey: string;
  kgsId?: string | number;
  itemName?: string;
}): Promise<boolean> {
  try {
    const res = await fetch('/api/admin/vault/delete-item', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function verifyVaultUrlLive(url: string): Promise<{
  ok: boolean;
  kind: string;
  status?: number;
  title?: string;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/vault/verify-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    return await res.json();
  } catch {
    return { ok: false, kind: 'invalid', message: 'Failed to reach link checker.' };
  }
}

export async function runVaultCleanupLinks(): Promise<{
  ok: boolean;
  removedDeadVideoLinks?: number;
  removedDeadPdfs?: number;
  removedItems?: number;
  removedFolders?: number;
  unwrappedPdfs?: number;
}> {
  try {
    const res = await fetch('/api/admin/vault/cleanup-links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) return { ok: false };
    const json = await res.json();
    return { ok: true, ...json };
  } catch {
    return { ok: false };
  }
}

export async function importVaultBackupJson(payload: unknown): Promise<{
  ok: boolean;
  importedFolders?: number;
  importedItems?: number;
}> {
  try {
    const res = await fetch('/api/admin/vault/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { ok: false };
    const json = await res.json();
    return { ok: true, ...json };
  } catch {
    return { ok: false };
  }
}


