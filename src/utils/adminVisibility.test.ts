import test from 'node:test';
import assert from 'node:assert/strict';
import {
  updateHiddenBatchIds,
  summarizeAdminBatches,
  filterAdminBatches,
} from './adminVisibility';

test('updateHiddenBatchIds adds only unique IDs on hide without colliding same-named batches', () => {
  const next = updateHiddenBatchIds(
    [],
    ['sr_kgs_101'],
    true,
    ['NCERT Foundation Batch']
  );
  assert.deepEqual(next, ['sr_kgs_101']);
});

test('updateHiddenBatchIds clears both batch ID and legacy courseName entries on show/unhide', () => {
  const prev = ['sr_kgs_101', 'NCERT Foundation Batch', 'sr_kgs_202'];
  const next = updateHiddenBatchIds(
    prev,
    ['sr_kgs_101'],
    false,
    ['NCERT Foundation Batch']
  );
  assert.deepEqual(next, ['sr_kgs_202']);
});

test('summarizeAdminBatches computes exact visible, hidden, and pinned counts', () => {
  const courses = [
    { id: '1', courseName: 'Batch A', provider: 'kgs' as const, isHidden: false },
    { id: '2', courseName: 'Batch B', provider: 'pwthor' as const, isHidden: true },
    { id: '3', courseName: 'Batch C', provider: 'sachin' as const, isHidden: false },
  ];
  const stats = summarizeAdminBatches(courses, ['Batch A']);
  assert.deepEqual(stats, { total: 3, visible: 2, hidden: 1, pinned: 1 });
});

test('filterAdminBatches filters cleanly by provider, visibility status, pinned, and search query', () => {
  const courses = [
    { id: 'sr_kgs_10', courseName: 'NCERT Foundation Batch', provider: 'kgs' as const, isHidden: false },
    { id: 'sr_pw_20', courseName: 'PWThor History', provider: 'pwthor' as const, isHidden: true },
    { id: '55', courseName: 'CTET Master Course', provider: 'sachin' as const, isHidden: false },
  ];

  assert.equal(
    filterAdminBatches(courses, { provider: 'all', status: 'hidden', query: '' }).length,
    1
  );
  assert.equal(
    filterAdminBatches(courses, { provider: 'kgs', status: 'visible', query: 'ncert' })[0]?.id,
    'sr_kgs_10'
  );
  assert.equal(
    filterAdminBatches(courses, {
      provider: 'all',
      status: 'pinned',
      query: '',
      pinnedCourses: ['CTET Master Course'],
    })[0]?.id,
    '55'
  );
});
