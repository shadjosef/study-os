// The D1 row limit is 2,000,000 bytes, including the profile key and counters.
// Reserve some room for metadata and allow a slightly larger request envelope.
export const SYNC_REQUEST_BYTES = 1_900_000;
const MAX_BACKUP_BYTES = 1_800_000;
const encoder = new TextEncoder();
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

export function tooLarge(serialized) {
  return encoder.encode(serialized).byteLength > MAX_BACKUP_BYTES;
}

export function parseBackup(row) {
  if (!row) return {};
  try {
    const value = JSON.parse(row.payload);
    if (!object(value) || !object(value.progress?.records)
        || (value.attempts != null && !Array.isArray(value.attempts))
        || (value.sessions != null && !Array.isArray(value.sessions))) return null;
    return value;
  } catch {
    return null;
  }
}

export function backupError(reason, reply) {
  if (reason === 'conflict') return reply({ error: 'Another device updated this backup. Sync again to merge its changes.' }, 409);
  if (reason === 'overflow') return reply({ error: 'Merged backup exceeds 1.8 MB. Your previous backup is unchanged.' }, 413);
  return reply({ error: 'Could not read your cloud backup. Sync paused to protect your data.' }, 503);
}

// Course imports and progress sync share one row. A stale import must never
// overwrite progress saved after the import read the row.
export async function saveSnapshot(db, profileId, row, payload, now) {
  const serialized = JSON.stringify(payload);
  if (tooLarge(serialized)) return 'overflow';
  const result = row
    ? await db.prepare('UPDATE study_backups SET payload = ?, updated_at = ? WHERE profile_id = ? AND updated_at = ?')
      .bind(serialized, Math.max(now, row.updated_at + 1), profileId, row.updated_at).run()
    : await db.prepare(`
      INSERT INTO study_backups(profile_id, payload, updated_at, record_count, attempt_count, session_count)
      VALUES (?, ?, ?, 0, 0, 0) ON CONFLICT(profile_id) DO NOTHING
    `).bind(profileId, serialized, now).run();
  return result.meta?.changes === 0 ? 'conflict' : null;
}
