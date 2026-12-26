import test from 'node:test';
import assert from 'node:assert/strict';
import {
  unwrapPdfWrapperUrl,
  isKnownDeadKgsServerUrl,
  isKnownDeadPdfUrl,
  sanitizeStudyRoomItem,
  sanitizeStudyRoomFolderMap,
} from './linkSanitizer.ts';

test('unwrapPdfWrapperUrl strips sahukgs wrapper into clean direct PDF URL', () => {
  const wrapped =
    'https://www.sahukgs.com/view-pdf?url=https%3A%2F%2Fkgs-v2.akamaized.net%2Fkgs%2Fpdfs%2Ftest.pdf';
  assert.equal(
    unwrapPdfWrapperUrl(wrapped),
    'https://kgs-v2.akamaized.net/kgs/pdfs/test.pdf'
  );
  assert.equal(
    unwrapPdfWrapperUrl('https://kgs-v2.akamaized.net/kgs/pdfs/direct.pdf'),
    'https://kgs-v2.akamaized.net/kgs/pdfs/direct.pdf'
  );
});

test('isKnownDeadKgsServerUrl flags KGS CDN streams without blocking custom working m3u8 servers', () => {
  assert.equal(
    isKnownDeadKgsServerUrl('https://kgs-v1.akamaized.net/kv3/apr-2024/66657/v.m3u8'),
    true
  );
  assert.equal(
    isKnownDeadKgsServerUrl('https://khansirvod2.pc.cdn.bitgravity.com/hls/123.m3u8'),
    true
  );
  assert.equal(
    isKnownDeadKgsServerUrl('https://cdn.example.com/courses/lecture1.m3u8'),
    false
  );
  assert.equal(
    isKnownDeadKgsServerUrl('https://www.youtube.com/watch?v=pR-XW770Ju0'),
    false
  );
});

test('sanitizeStudyRoomItem removes dead KGS backup while keeping working YouTube + working PDF', () => {
  const result = sanitizeStudyRoomItem({
    kgsId: 1001,
    name: 'Lecture 01 Environment',
    type: 'video',
    videoLink: 'https://www.youtube.com/watch?v=pR-XW770Ju0',
    videoLink2: 'https://kgs-v1.akamaized.net/kv3/apr-2024/66657/kgss-1711946715-v66657.m3u8',
    pdfLink:
      'https://www.sahukgs.com/view-pdf?url=https%3A%2F%2Fkgs-v2.akamaized.net%2Fkgs%2Fpdfs%2Fdoc.pdf',
  });

  assert.ok(result.item);
  assert.equal(result.removedDeadVideoLinks, 1);
  assert.equal(result.unwrappedPdf, true);
  assert.equal(result.item.videoLink, 'https://www.youtube.com/watch?v=pR-XW770Ju0');
  assert.equal(result.item.videoLink2, '');
  assert.equal(result.item.pdfLink, 'https://kgs-v2.akamaized.net/kgs/pdfs/doc.pdf');
});

test('sanitizeStudyRoomItem deletes server-only dead items completely when PDF is also dead', () => {
  const result = sanitizeStudyRoomItem({
    kgsId: 2002,
    name: 'Dead Class',
    type: 'video',
    videoLink: 'https://kgs-v1.akamaized.net/kv3/dead.m3u8',
    pdfLink: 'https://kgs-new-v1.akamaized.net/kgs/pdfs/dead403.pdf',
  });

  assert.equal(result.item, null);
  assert.equal(result.removedDeadVideoLinks, 1);
  assert.equal(result.removedDeadPdf, true);
  assert.equal(isKnownDeadPdfUrl('https://kgs-new-v1.akamaized.net/kgs/pdfs/dead403.pdf'), true);
});

test('sanitizeStudyRoomItem deletes known 403 Private YouTube videos if no working PDF remains', () => {
  const result = sanitizeStudyRoomItem({
    kgsId: 3003,
    name: 'Private YT Lecture',
    type: 'video',
    videoLink: 'https://www.youtube.com/watch?v=GJbZPmeV-XM',
  });
  assert.equal(result.item, null);
});

test('sanitizeStudyRoomFolderMap preserves customSaved direct server links and removes empty folders', () => {
  const { sanitizedMap, stats } = sanitizeStudyRoomFolderMap({
    dead_folder: {
      courseName: 'Dead Batch',
      folderName: 'Demo',
      items: [
        {
          name: 'Broken Lecture',
          type: 'video',
          videoLink: 'https://khansirvod2.pc.cdn.bitgravity.com/dead.m3u8',
        },
      ],
    },
    saved_folder: {
      courseName: 'My Independent Batch',
      folderName: 'Polity',
      items: [
        {
          name: 'Custom Server Lecture',
          type: 'video',
          videoLink: 'https://cdn.example.com/polity/lec1.m3u8',
          customSaved: true,
        } as any,
      ],
    },
  });

  assert.equal(sanitizedMap.dead_folder, undefined);
  assert.ok(sanitizedMap.saved_folder);
  assert.equal(sanitizedMap.saved_folder.items?.length, 1);
  assert.equal(stats.removedFolders, 1);
});
