import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasPlayableVideoSource,
  isVideoLectureItem,
  filterVideoPlaylist,
  filterPdfNoteItems,
} from './playlistFilter.ts';
import type { LectureItem } from './formatters.ts';

test('isVideoLectureItem excludes note-type items even if mislabeled', () => {
  const noteWithUrl: LectureItem = {
    id: 'n1',
    Title: 'Class Notes Chapter 1',
    type: 'note',
    pdf_link: 'https://kgs-v2.akamaized.net/kgs/pdfs/abc.pdf',
  };
  assert.equal(isVideoLectureItem(noteWithUrl), false);

  const noteEvenWithLink: LectureItem = {
    id: 'n2',
    Title: 'Typed Note Link',
    type: 'note',
    videoLink: 'https://kgs-v2.akamaized.net/kgs/pdfs/abc.pdf',
  };
  assert.equal(isVideoLectureItem(noteEvenWithLink), false);
});

test('isVideoLectureItem excludes video-less items that only have PDFs', () => {
  const pdfOnlyItem: LectureItem = {
    id: 'p1',
    Title: 'PDF Only Item without type note',
    pdf_link: 'https://kgs-v2.akamaized.net/kgs/pdfs/abc.pdf',
  };
  assert.equal(hasPlayableVideoSource(pdfOnlyItem), false);
  assert.equal(isVideoLectureItem(pdfOnlyItem), false);
});

test('filterVideoPlaylist ensures Next Lecture skips notes cleanly', () => {
  const mixed: LectureItem[] = [
    {
      id: 'v1',
      Title: 'Lecture - 01 Intro',
      type: 'video',
      videoLink: 'https://www.youtube.com/watch?v=pR-XW770Ju0',
    },
    {
      id: 'n1',
      Title: 'Lecture - 01 Class Notes PDF',
      type: 'note',
      pdf_link: 'https://kgs-v2.akamaized.net/kgs/pdfs/note1.pdf',
    },
    {
      id: 'p2',
      Title: 'NCERT Summary Sheet',
      pdf_link: 'https://kgs-v2.akamaized.net/kgs/pdfs/note2.pdf',
    },
    {
      id: 'v2',
      Title: 'Lecture - 02 Next Topic',
      type: 'video',
      videoLink: 'https://stream.example.com/lec2.m3u8',
    },
  ];

  const playlist = filterVideoPlaylist(mixed);
  assert.equal(playlist.length, 2);
  assert.deepEqual(
    playlist.map((i) => i.id),
    ['v1', 'v2']
  );

  const notes = filterPdfNoteItems(mixed);
  assert.equal(notes.length, 2);
  assert.deepEqual(
    notes.map((i) => i.id),
    ['n1', 'p2']
  );
});
