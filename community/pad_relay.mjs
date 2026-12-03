// Persistent Tablet / iPad / Goodnotes Snap Relay (7-day sliding TTL, capability-hashed, zero plaintext secrets)
const PAD_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAD_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const PAD_HEX_KEY_RE = /^[0-9a-f]{32,64}$/;
const PAD_IMAGE_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]{16,380000}$/;
const PAD_TTL_MS = 7 * 24 * 3600_000;

function randomHex(byteLen) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomPadCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i++) out += PAD_CODE_ALPHABET[bytes[i] % PAD_CODE_ALPHABET.length];
  return out;
}

function cleanPadCode(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return PAD_CODE_RE.test(s) ? s : '';
}

function cleanText(raw, maxLen) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

export async function handlePadRelay({ path, request, db, now, data, digest, equalProof, reply }) {
  if (request.method !== 'POST') {
    return reply({ error: 'Method not allowed.' }, 405);
  }

  // 1. Host (laptop Study-OS) creates a fresh 4-hour pairing session
  if (path === '/pad/session') {
    const activeTitle = cleanText(data.activeTitle, 140);
    const activeCourse = cleanText(data.activeCourse, 48);
    const hostToken = randomHex(32);
    const pushKey = randomHex(16);
    const [hostHash, pushHash] = await Promise.all([digest(hostToken), digest(pushKey)]);
    const expiresAt = now + PAD_TTL_MS;

    // Prune expired sessions opportunistically so table stays tiny
    await db.prepare('DELETE FROM pad_sessions WHERE expires_at <= ?').bind(now).run();

    let code = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = randomPadCode();
      const res = await db.prepare(`
        INSERT OR IGNORE INTO pad_sessions (
          code, host_hash, push_hash, active_title, active_course,
          snap_seq, snap_data, snap_name, snap_at, created_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, 0, '', '', 0, ?, ?)
      `).bind(candidate, hostHash, pushHash, activeTitle, activeCourse, now, expiresAt).run();
      if (res.meta?.changes) {
        code = candidate;
        break;
      }
    }
    if (!code) return reply({ error: 'Could not allocate pairing code. Try again.' }, 503);
    return reply({ ok: true, code, hostToken, pushKey, expiresAt }, 201);
  }

  const code = cleanPadCode(data.code);
  if (!code) return reply({ error: 'Invalid pairing code.' }, 400);

  const row = await db.prepare(`
    SELECT code, host_hash, push_hash, active_title, active_course,
           snap_seq, snap_data, snap_name, snap_at, expires_at
    FROM pad_sessions WHERE code = ? AND expires_at > ?
  `).bind(code, now).first();
  if (!row) return reply({ error: 'Pairing session expired. Generate a new QR code on your laptop.' }, 404);

  // 2. Host updates the active exercise title displayed on the paired tablet (sliding 7-day TTL)
  if (path === '/pad/context') {
    const hostToken = typeof data.hostToken === 'string' ? data.hostToken.trim() : '';
    if (!PAD_HEX_KEY_RE.test(hostToken) || !equalProof(row.host_hash, await digest(hostToken))) {
      return reply({ error: 'Unauthorized host session.' }, 403);
    }
    const activeTitle = cleanText(data.activeTitle, 140);
    const activeCourse = cleanText(data.activeCourse, 48);
    const nextExpires = now + PAD_TTL_MS;
    await db.prepare(`
      UPDATE pad_sessions SET active_title = ?, active_course = ?, expires_at = ? WHERE code = ?
    `).bind(activeTitle, activeCourse, nextExpires, code).run();
    return reply({ ok: true, expiresAt: nextExpires });
  }

  // 3. Host polls for the newest snap pushed from iPad / Goodnotes (ephemeral: clears image on delivery)
  if (path === '/pad/pull') {
    const hostToken = typeof data.hostToken === 'string' ? data.hostToken.trim() : '';
    if (!PAD_HEX_KEY_RE.test(hostToken) || !equalProof(row.host_hash, await digest(hostToken))) {
      return reply({ error: 'Unauthorized host session.' }, 403);
    }
    const after = Number.isSafeInteger(Number(data.after)) && Number(data.after) >= 0 ? Number(data.after) : 0;
    const seq = Number(row.snap_seq || 0);
    if (seq > after && row.snap_data) {
      await db.prepare(`
        UPDATE pad_sessions SET snap_data = '' WHERE code = ? AND snap_seq = ?
      `).bind(code, seq).run();
      return reply({
        ok: true,
        active: true,
        snapSeq: seq,
        expiresAt: Number(row.expires_at),
        snap: {
          seq,
          dataUrl: String(row.snap_data),
          name: String(row.snap_name || 'ipad-goodnotes.jpg'),
          at: Number(row.snap_at || now),
        },
      });
    }
    return reply({
      ok: true,
      active: true,
      snapSeq: seq,
      expiresAt: Number(row.expires_at),
      snap: null,
    });
  }

  // 4. Paired tablet checks session status & active laptop question title (sliding 7-day TTL)
  if (path === '/pad/info') {
    const pushKey = typeof data.pushKey === 'string' ? data.pushKey.trim() : '';
    if (!PAD_HEX_KEY_RE.test(pushKey) || !equalProof(row.push_hash, await digest(pushKey))) {
      return reply({ error: 'Invalid pairing link. Re-scan the QR code on your laptop.' }, 403);
    }
    const nextExpires = Math.max(Number(row.expires_at || 0), now + PAD_TTL_MS);
    if (nextExpires - Number(row.expires_at || 0) > 6 * 3600_000) {
      await db.prepare('UPDATE pad_sessions SET expires_at = ? WHERE code = ?').bind(nextExpires, code).run();
    }
    return reply({
      ok: true,
      code: row.code,
      activeTitle: String(row.active_title || ''),
      activeCourse: String(row.active_course || ''),
      snapSeq: Number(row.snap_seq || 0),
      expiresAt: nextExpires,
    });
  }

  // 5. Paired tablet pushes an auto-cropped Goodnotes / StarNote / paper image snap (extends 7-day TTL)
  if (path === '/pad/push') {
    const pushKey = typeof data.pushKey === 'string' ? data.pushKey.trim() : '';
    if (!PAD_HEX_KEY_RE.test(pushKey) || !equalProof(row.push_hash, await digest(pushKey))) {
      return reply({ error: 'Invalid pairing link. Re-scan the QR code on your laptop.' }, 403);
    }
    const image = typeof data.image === 'string' ? data.image.trim() : '';
    if (!PAD_IMAGE_RE.test(image)) {
      return reply({ error: 'Image must be a compressed JPEG, PNG, or WebP under 280 KB.' }, 400);
    }
    const name = cleanText(data.name || 'ipad-goodnotes.jpg', 64) || 'ipad-goodnotes.jpg';
    const nextSeq = Number(row.snap_seq || 0) + 1;
    const nextExpires = now + PAD_TTL_MS;
    await db.prepare(`
      UPDATE pad_sessions
      SET snap_seq = ?, snap_data = ?, snap_name = ?, snap_at = ?, expires_at = ?
      WHERE code = ?
    `).bind(nextSeq, image, name, now, nextExpires, code).run();
    return reply({ ok: true, snapSeq: nextSeq, expiresAt: nextExpires });
  }

  return reply({ error: 'Unknown pad relay endpoint.' }, 404);
}
