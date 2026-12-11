'use strict';

function emptyState(retentionDays) {
  return { version: 1, retentionDays: retentionDays || 90, ceremony: null, archive: [], tombstones: [], access: [] };
}

function memoryStore(retentionDays) {
  let state = emptyState(retentionDays);
  return {
    read() { return state; },
    write(next) { state = next; }
  };
}

module.exports = { emptyState, memoryStore };
