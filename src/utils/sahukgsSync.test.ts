import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStudyRoomCoursesMapFromState,
  needsVideoDetailFetch,
  mapSahukgsItemToStudyRoomItem,
  mergeStudyRoomFolderItems,
  parseTimestampMs,
  type StudyRoomItem,
} from './sahukgsSync.ts';

test('parseTimestampMs handles both ISO strings and sahukgs IST space-separated datetimes', () => {
  const isoMs = parseTimestampMs('2026-12-21T08:45:00.000Z');
  assert.equal(isoMs, Date.parse('2026-12-21T08:45:00.000Z'));

  const istMs = parseTimestampMs('2026-12-20 14:30:00');
  assert.equal(istMs, Date.parse('2026-12-20T14:30:00+05:30'));
});

test('needsVideoDetailFetch skips already resolved items and fetches new or unresolved items', () => {
  const resolvedExisting: StudyRoomItem = {
    name: 'Lecture - 39 || Polity',
    type: 'video',
    videoLink: 'https://www.youtube.com/embed/FSDszvjwzlE',
  };
  assert.equal(
    needsVideoDetailFetch({ id: 750634, name: 'Lecture - 39 || Polity' }, resolvedExisting),
    false
  );

  // Scheduled/upcoming item with empty video links should be re-checked
  const unresolvedExisting: StudyRoomItem = {
    kgsId: 751292,
    name: 'Lecture - 40 || Polity',
    type: 'video',
    videoLink: '',
    videoLink2: '',
    pdfLink: '',
  };
  assert.equal(
    needsVideoDetailFetch({ id: 751292, name: 'Lecture - 40 || Polity' }, unresolvedExisting),
    true
  );

  // Brand-new item must fetch details
  assert.equal(needsVideoDetailFetch({ id: 751720, name: 'Lecture - 71' }, null), true);

  // Today class payload that already contains video_url skips extra detail request
  assert.equal(
    needsVideoDetailFetch({
      id: 751999,
      name: 'Today Class',
      video_url: 'https://www.youtube.com/embed/abc12345678',
    }),
    false
  );

  // Ancient (>21 days) placeholder already matched by kgsId skips repeated empty polling
  const nowMs = Date.parse('2026-12-20T00:00:00.000Z');
  assert.equal(
    needsVideoDetailFetch(
      { id: 1001, name: 'Old Placeholder', published_at: '2026-01-01T00:00:00.000Z' },
      {
        kgsId: 1001,
        name: 'Old Placeholder',
        type: 'video',
        uploadedAt: Date.parse('2026-01-01T00:00:00.000Z'),
      },
      nowMs
    ),
    false
  );
});

test('mapSahukgsItemToStudyRoomItem separates YouTube link, direct HLS/MP4 stream, and PDF', () => {
  const mappedVideo = mapSahukgsItemToStudyRoomItem(
    {
      id: 750568,
      name: 'Lecture-69 || Polity',
      published_at: '2026-12-19T03:30:00.000Z',
    },
    {
      video_url: 'https://www.youtube.com/embed/BdlJ1VUEcJ0',
      hd_video_url: 'https://kgs-new-v1.akamaized.net/kv3/dec-2026/750568/video.m3u8',
      pdfs: [
        {
          title: 'Lecture-69 PDF',
          url: 'https://kgs-v2.akamaized.net/kgs/kgs/pdfs/9ad5bff3.pdf',
        },
      ],
    },
    'video'
  );

  assert.equal(mappedVideo.kgsId, 750568);
  assert.equal(mappedVideo.type, 'video');
  assert.equal(mappedVideo.videoLink, 'https://www.youtube.com/embed/BdlJ1VUEcJ0');
  assert.equal(
    mappedVideo.videoLink2,
    'https://kgs-new-v1.akamaized.net/kv3/dec-2026/750568/video.m3u8'
  );
  assert.equal(mappedVideo.pdfLink, 'https://kgs-v2.akamaized.net/kgs/kgs/pdfs/9ad5bff3.pdf');

  const mappedNote = mapSahukgsItemToStudyRoomItem(
    {
      id: 713002,
      name: 'Polity Hindi.',
      published_at: '2026-10-27T06:30:00.000Z',
    },
    {
      type: 'pdf',
      video_url: 'https://kgs-v2.akamaized.net/kgs/kgs/pdfs/76504171.pdf',
      hd_video_url: '',
      pdfs: [],
    },
    'note'
  );

  assert.equal(mappedNote.type, 'note');
  assert.equal(mappedNote.pdfLink, 'https://kgs-v2.akamaized.net/kgs/kgs/pdfs/76504171.pdf');
  assert.equal(mappedNote.videoLink, '');
});

test('mergeStudyRoomFolderItems prepends newest lectures, updates missing links, and avoids duplicates', () => {
  const existing: StudyRoomItem[] = [
    {
      name: 'Lecture - 39 || Polity By Himanshu Sir',
      type: 'video',
      videoLink: 'https://www.youtube.com/embed/FSDszvjwzlE',
      publishedAt: '2026-12-19T12:00:00.000Z',
      uploadedAt: Date.parse('2026-12-19T12:00:00.000Z'),
    },
    {
      kgsId: 749325,
      name: 'Lecture - 38 || Polity By Himanshu Sir',
      type: 'video',
      videoLink: '',
      publishedAt: '2026-12-18T12:00:00.000Z',
      uploadedAt: Date.parse('2026-12-18T12:00:00.000Z'),
    },
  ];

  const incoming: StudyRoomItem[] = [
    {
      kgsId: 751292,
      name: 'Lecture - 40 || Polity By Himanshu Sir',
      type: 'video',
      videoLink: 'https://www.youtube.com/embed/NEW12345678',
      publishedAt: '2026-12-21T12:00:00.000Z',
      uploadedAt: Date.parse('2026-12-21T12:00:00.000Z'),
    },
    {
      kgsId: 750634,
      name: 'Lecture - 39 || Polity By Himanshu Sir',
      type: 'video',
      videoLink: 'https://www.youtube.com/embed/FSDszvjwzlE',
      pdfLink: 'https://kgs-v2.akamaized.net/kgs/kgs/pdfs/62301506.pdf',
      publishedAt: '2026-12-19T12:00:00.000Z',
      uploadedAt: Date.parse('2026-12-19T12:00:00.000Z'),
    },
    {
      kgsId: 749325,
      name: 'Lecture - 38 || Polity By Himanshu Sir',
      type: 'video',
      videoLink: 'https://www.youtube.com/embed/OLD12345678',
      publishedAt: '2026-12-18T12:00:00.000Z',
      uploadedAt: Date.parse('2026-12-18T12:00:00.000Z'),
    },
  ];

  const res = mergeStudyRoomFolderItems(existing, incoming);
  assert.equal(res.addedCount, 1);
  assert.equal(res.updatedCount, 2);
  assert.equal(res.mergedItems.length, 3);
  assert.equal(res.mergedItems[0].name, 'Lecture - 40 || Polity By Himanshu Sir');
  assert.equal(res.mergedItems[1].pdfLink, 'https://kgs-v2.akamaized.net/kgs/kgs/pdfs/62301506.pdf');
  assert.equal(res.mergedItems[1].kgsId, 750634);
  assert.equal(res.mergedItems[2].videoLink, 'https://www.youtube.com/embed/OLD12345678');
});

test('buildStudyRoomCoursesMapFromState merges folders sharing kgsBatchId even when courseName differs', () => {
  const courses = buildStudyRoomCoursesMapFromState({
    customBatchNames: { '1273': 'BBPSC' },
    courseOrder: ['73rd BPSC Foundation आगाज बैच (Online)', 'Other Batch'],
    kgsThumbnailsById: { '1273': 'https://example.com/1273.jpg' },
    structuredLessons: {
      sync_1273_15961: {
        courseName: 'BBPSC',
        folderName: 'Orientation Class by Khan Sir',
        provider: 'kgs',
        items: [{ name: 'Lecture-01', type: 'video' }],
      },
      sync_1273_15965: {
        courseName: 'BBPSC',
        folderName: 'Bihar Special by Jaswant Sir',
        provider: 'kgs',
        items: [
          { name: 'Lecture-29', type: 'video' },
          { name: 'Lecture-28', type: 'video' },
        ],
      },
      sync_1273_demo: {
        courseName: '73rd BPSC Foundation आगाज बैच (Online)',
        folderName: '00. Demo & Free Lectures',
        provider: 'kgs',
        items: Array.from({ length: 6 }, (_, i) => ({ name: `Demo ${i + 1}`, type: 'video' })),
      },
    },
    archivedLessons: {},
  });

  const batch1273 = courses.get('sr_kgs_1273');
  assert.ok(batch1273, 'sr_kgs_1273 course should exist');
  assert.equal(batch1273.course_name, 'BBPSC');
  assert.equal(batch1273.subjectCount, 3);
  assert.equal(batch1273.lectureCount, 9);
  assert.equal(batch1273.orderIndex, 0);
  assert.equal(batch1273.course_thumbnail, 'https://example.com/1273.jpg');
  assert.equal(batch1273.folders[0].folderName, 'Orientation Class by Khan Sir');
});

