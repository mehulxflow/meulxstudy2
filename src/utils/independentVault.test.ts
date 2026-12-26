import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyInputUrl,
  buildSavedVaultItem,
  parseBulkLinksInput,
  computeVaultHealthSummary,
} from './independentVault.ts';

test('classifyInputUrl distinguishes unlisted YouTube, direct server streams, and PDFs', () => {
  assert.equal(classifyInputUrl('https://youtu.be/pR-XW770Ju0'), 'youtube-unlisted');
  assert.equal(
    classifyInputUrl('https://www.youtube.com/watch?v=pR-XW770Ju0'),
    'youtube-unlisted'
  );
  assert.equal(
    classifyInputUrl('https://cdn.example.com/course/lec01/master.m3u8'),
    'direct-server'
  );
  assert.equal(
    classifyInputUrl('https://cdn.example.com/video.mp4'),
    'direct-server'
  );
  assert.equal(
    classifyInputUrl('https://kgs-v2.akamaized.net/kgs/pdfs/notes.pdf'),
    'pdf'
  );
  assert.equal(classifyInputUrl('not-a-url'), 'invalid');
});

test('buildSavedVaultItem pairs YouTube primary + Direct Server secondary cleanly', () => {
  const saved = buildSavedVaultItem({
    name: 'Polity Class 01',
    videoLink: 'https://cdn.myserver.net/polity01.m3u8',
    videoLink2: 'https://www.youtube.com/watch?v=pR-XW770Ju0',
    pdfLink: 'https://www.sahukgs.com/view-pdf?url=https%3A%2F%2Fkgs-v2.akamaized.net%2Fnotes.pdf',
  });
  assert.ok(saved);
  assert.equal(saved.customSaved, true);
  assert.equal(saved.type, 'video');
  assert.equal(saved.videoLink, 'https://www.youtube.com/watch?v=pR-XW770Ju0');
  assert.equal(saved.videoLink2, 'https://cdn.myserver.net/polity01.m3u8');
  assert.equal(saved.pdfLink, 'https://kgs-v2.akamaized.net/notes.pdf');
});

test('parseBulkLinksInput parses multi-line unlisted YT + direct server + titled lines', () => {
  const bulk = `
    Lecture 01 || Intro | https://youtu.be/pR-XW770Ju0 | https://cdn.host/intro.m3u8
    https://cdn.host/direct_class_02.mp4
    Class Notes 01 | https://kgs-v2.akamaized.net/kgs/pdfs/sheet.pdf
  `;
  const parsed = parseBulkLinksInput(bulk);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].name, 'Lecture 01 || Intro');
  assert.equal(parsed[0].videoLink, 'https://youtu.be/pR-XW770Ju0');
  assert.equal(parsed[0].videoLink2, 'https://cdn.host/intro.m3u8');
  assert.equal(parsed[1].type, 'video');
  assert.equal(parsed[1].videoLink, 'https://cdn.host/direct_class_02.mp4');
  assert.equal(parsed[2].type, 'note');
  assert.equal(parsed[2].pdfLink, 'https://kgs-v2.akamaized.net/kgs/pdfs/sheet.pdf');
});

test('computeVaultHealthSummary reports zero sahukgs dependencies on clean store', () => {
  const summary = computeVaultHealthSummary({
    f1: {
      courseName: 'NCERT Batch',
      folderName: 'Polity',
      items: [
        {
          name: 'L1',
          type: 'video',
          videoLink: 'https://youtu.be/pR-XW770Ju0',
          pdfLink: 'https://kgs-v2.akamaized.net/a.pdf',
        },
        {
          name: 'L2',
          type: 'video',
          videoLink: 'https://mycdn.com/l2.m3u8',
          customSaved: true,
        } as any,
      ],
    },
  });

  assert.equal(summary.totalFolders, 1);
  assert.equal(summary.workingYoutubeVideos, 1);
  assert.equal(summary.workingDirectServerVideos, 1);
  assert.equal(summary.customSavedCount, 1);
  assert.equal(summary.sahukgsDependencies, 0);
});
