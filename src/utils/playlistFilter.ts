import { extractYouTubeId } from './crypto';
import type { LectureItem } from './formatters';

function hasHttpUrl(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

/**
 * Returns true if the lecture item contains at least one playable video route
 * (Unlisted/Public YouTube video OR direct MP4/M3U8 stream URL).
 */
export function hasPlayableVideoSource(
  lecture?: Partial<LectureItem> | null
): boolean {
  if (!lecture) return false;

  if (
    extractYouTubeId(lecture.youtubeId) ||
    extractYouTubeId(lecture.videoLink) ||
    extractYouTubeId(lecture.videoLink2) ||
    extractYouTubeId(lecture.file_link)
  ) {
    return true;
  }

  if (
    hasHttpUrl(lecture.videoLink) ||
    hasHttpUrl(lecture.videoLink2) ||
    hasHttpUrl(lecture.file_link) ||
    hasHttpUrl(lecture.download_link)
  ) {
    return true;
  }

  if (Array.isArray(lecture.download_links)) {
    for (const d of lecture.download_links) {
      if (!d) continue;
      if (hasHttpUrl(d.path) || hasHttpUrl(d.backup_url) || hasHttpUrl(d.backup_url2)) {
        return true;
      }
    }
  }

  if (Array.isArray(lecture.livestream_links)) {
    for (const l of lecture.livestream_links) {
      if (l && hasHttpUrl(l.path)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Strictly determines whether an item belongs inside the Video Lectures tab and Video Player playlist
 * (`Classes (N)` / `Prev Class` / `Next Class` / Autoplay Next).
 * Notes (`type === 'note'`) and PDF-only items with no video source are NEVER included.
 */
export function isVideoLectureItem(
  lecture?: Partial<LectureItem> | null
): boolean {
  if (!lecture) return false;
  if (lecture.type === 'note') return false;
  return hasPlayableVideoSource(lecture);
}

/**
 * Filters a lecture list down to playable Video Lectures only, guaranteeing that
 * switching to Prev/Next/Autoplay Lecture never lands on a PDF Note.
 */
export function filterVideoPlaylist<T extends Partial<LectureItem>>(items?: T[] | null): T[] {
  if (!Array.isArray(items)) return [];
  return items.filter((item) => isVideoLectureItem(item));
}

/**
 * Filters items for the PDF Notes / Class Handouts tab.
 */
export function filterPdfNoteItems<T extends Partial<LectureItem>>(items?: T[] | null): T[] {
  if (!Array.isArray(items)) return [];
  return items.filter((item) =>
    Boolean(item && (item.type === 'note' || item.pdf_link || item.pdf_link2))
  );
}
