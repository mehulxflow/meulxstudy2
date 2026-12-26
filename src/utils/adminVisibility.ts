export type AdminBatchProviderFilter = 'all' | 'kgs' | 'pwthor' | 'sachin';
export type AdminBatchStatusFilter = 'all' | 'visible' | 'hidden' | 'pinned';

export interface AdminBatchSummaryInput {
  id: string;
  courseName: string;
  provider: 'kgs' | 'pwthor' | 'sachin';
  isHidden?: boolean;
  subjectCount?: number;
  lectureCount?: number;
}

/**
 * Pure state update for `hiddenBatchIds` when hiding or unhiding batches.
 * - On hide: adds unique batch IDs cleanly (avoids polluting with ambiguous courseName duplicates).
 * - On show (unhide): deletes matching batch IDs AND any legacy courseName entries
 *   so previously name-hidden batches never get stuck hidden.
 */
export function updateHiddenBatchIds(
  currentHiddenIds: string[],
  targetBatchIds: string[],
  hidden: boolean,
  legacyNamesToClear: string[] = []
): string[] {
  const set = new Set((currentHiddenIds || []).map((id) => String(id).trim()).filter(Boolean));
  const cleanTargets = (targetBatchIds || []).map((id) => String(id).trim()).filter(Boolean);
  const cleanLegacyNames = (legacyNamesToClear || [])
    .map((n) => String(n).trim())
    .filter(Boolean);

  if (hidden) {
    for (const id of cleanTargets) {
      set.add(id);
    }
  } else {
    for (const id of cleanTargets) {
      set.delete(id);
    }
    for (const legacyName of cleanLegacyNames) {
      set.delete(legacyName);
    }
  }

  return Array.from(set);
}

export function summarizeAdminBatches<T extends AdminBatchSummaryInput>(
  courses: T[],
  pinnedCourses: string[] = []
): { total: number; visible: number; hidden: number; pinned: number } {
  const pinnedSet = new Set(pinnedCourses);
  let hidden = 0;
  let pinned = 0;

  for (const c of courses) {
    if (c.isHidden) hidden++;
    if (pinnedSet.has(c.courseName) || pinnedSet.has(c.id)) pinned++;
  }

  return {
    total: courses.length,
    visible: courses.length - hidden,
    hidden,
    pinned,
  };
}

export function filterAdminBatches<T extends AdminBatchSummaryInput>(
  courses: T[],
  options: {
    provider: AdminBatchProviderFilter;
    status: AdminBatchStatusFilter;
    query: string;
    pinnedCourses?: string[];
  }
): T[] {
  const q = options.query.trim().toLowerCase();
  const pinnedSet = new Set(options.pinnedCourses || []);

  return courses.filter((c) => {
    if (options.provider !== 'all' && c.provider !== options.provider) {
      return false;
    }
    if (options.status === 'visible' && c.isHidden) {
      return false;
    }
    if (options.status === 'hidden' && !c.isHidden) {
      return false;
    }
    if (
      options.status === 'pinned' &&
      !pinnedSet.has(c.courseName) &&
      !pinnedSet.has(c.id)
    ) {
      return false;
    }
    if (!q) return true;
    return (
      c.courseName.toLowerCase().includes(q) ||
      String(c.id).toLowerCase().includes(q) ||
      c.provider.toLowerCase().includes(q)
    );
  });
}
