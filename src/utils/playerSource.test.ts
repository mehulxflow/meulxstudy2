import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  determineInitialPlayerSource,
  hasDistinctAlternateRoute,
  areQualitiesEqual,
  shouldFailFastHttpStatus,
  resolveLectureYouTubeId,
} from './playerSource.ts';
import { extractStreamQualities } from './crypto.ts';

describe('playerSource automatic routing', () => {
  it('selects youtube-inapp automatically when primary videoLink is YouTube even if server backup videoLink2 exists', () => {
    const lecture = {
      id: 'sync_1273_15965_kgs_749856',
      Title: 'Lecture-28',
      videoLink: 'https://www.youtube.com/embed/2MX4yyBrPd4',
      videoLink2: 'https://kgs-new-v1.akamaized.net/kv3/dec-2026/749856/kgss-1797598395-v749856.m3u8',
    };
    const ytId = resolveLectureYouTubeId(lecture);
    const qualities = extractStreamQualities(lecture);

    assert.equal(ytId, '2MX4yyBrPd4');
    assert.equal(qualities.length, 1);
    assert.equal(determineInitialPlayerSource(lecture, qualities, ytId), 'youtube-inapp');
  });

  it('selects direct (Server Player) automatically when primary videoLink is Server HLS/MP4 even if YouTube backup exists in videoLink2', () => {
    const lecture = {
      id: 'sync_173_1082_item_0',
      Title: 'Lecture-07',
      videoLink: 'https://khansirvod2.pc.cdn.bitgravity.com/kv1/nov-2023/36538/kgss-1701316987-v36538.m3u8',
      videoLink2: 'https://www.youtube.com/embed/SzDFxVSvegI',
    };
    const ytId = resolveLectureYouTubeId(lecture);
    const qualities = extractStreamQualities(lecture);

    assert.equal(ytId, 'SzDFxVSvegI');
    assert.equal(qualities.length, 1);
    assert.equal(determineInitialPlayerSource(lecture, qualities, ytId), 'direct');
  });

  it('selects direct (Server Player) for Sachin Academy lectures with download_links and no YouTube link', () => {
    const lecture = {
      id: '300843',
      Title: 'Sanskrit Class-1',
      download_links: [
        {
          quality: '360p',
          path: 'https://transcoded-videos-v2.classx.co.in/videos/sachinacademy-data/3774007/360p/master.m3u8',
        },
      ],
    };
    const ytId = resolveLectureYouTubeId(lecture);
    const qualities = extractStreamQualities(lecture);

    assert.equal(ytId, null);
    assert.equal(qualities.length, 1);
    assert.equal(determineInitialPlayerSource(lecture, qualities, ytId), 'direct');
  });

  it('selects youtube-inapp when lecture has only YouTube link in videoLink2 and empty videoLink', () => {
    const lecture = {
      id: 'yt_only_2',
      Title: 'Demo Class',
      videoLink: '',
      videoLink2: 'https://youtu.be/40Ow7aNAQ0w',
    };
    const ytId = resolveLectureYouTubeId(lecture);
    const qualities = extractStreamQualities(lecture);

    assert.equal(ytId, '40Ow7aNAQ0w');
    assert.equal(qualities.length, 0);
    assert.equal(determineInitialPlayerSource(lecture, qualities, ytId), 'youtube-inapp');
  });

  it('detects when Akamai proxiedUrl equals url so HLS does not redundantly retry identical failing URLs', () => {
    const kgsLecture = {
      videoLink: 'https://kgs-new-v1.akamaized.net/kv3/dec-2026/748754/kgss-1797510748-v748754.m3u8',
    };
    const kgsQualities = extractStreamQualities(kgsLecture);
    assert.equal(hasDistinctAlternateRoute(kgsQualities, true), false);

    const saLecture = {
      download_links: [
        {
          quality: '360p',
          path: 'https://transcoded-videos-v2.classx.co.in/videos/sachinacademy-data/123/360p/master.m3u8',
        },
      ],
    };
    const saQualities = extractStreamQualities(saLecture);
    assert.equal(hasDistinctAlternateRoute(saQualities, true), true);
  });

  it('compares StreamQualityOption arrays accurately and identifies fail-fast HTTP codes', () => {
    const a = extractStreamQualities({
      videoLink: 'https://kgs-v2.akamaized.net/320p/a_360p.mp4',
    });
    const b = extractStreamQualities({
      videoLink: 'https://kgs-v2.akamaized.net/320p/a_360p.mp4',
    });
    const c = extractStreamQualities({
      videoLink: 'https://kgs-v2.akamaized.net/320p/b_360p.mp4',
    });
    assert.equal(areQualitiesEqual(a, b), true);
    assert.equal(areQualitiesEqual(a, c), false);

    assert.equal(shouldFailFastHttpStatus(403), true);
    assert.equal(shouldFailFastHttpStatus(404), true);
    assert.equal(shouldFailFastHttpStatus(200), false);
    assert.equal(shouldFailFastHttpStatus(undefined), false);
  });
});
