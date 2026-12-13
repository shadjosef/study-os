'use strict';

/**
 * Study-OS Client-Side End-to-End Encryption (E2EE) Engine for Anonymous DMs & File Sharing.
 *
 * Uses native Web Crypto API (`ECDH P-256` + `HKDF-SHA256` + `AES-GCM-256`) with zero dependencies.
 * Private keys NEVER leave the browser (`localStorage` scoped per profile); only the public JWK is
 * uploaded to `/chat/e2ee-key` so any anonymous peer can immediately establish a shared secret.
 */
window.StudyChatE2EE = (() => {
  const STORAGE_PREFIX = 'study-os-e2ee-v1:';
  const HKDF_SALT = new TextEncoder().encode('studyos-anon-dm-e2ee-salt-v1');
  const HKDF_INFO = new TextEncoder().encode('studyos-aes-gcm-256-v1');
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const keyCache = new Map();
  const sharedAesCache = new Map();
  const registeredProfiles = new Set();

  function isSupported() {
    return Boolean(typeof window !== 'undefined' && window.crypto?.subtle);
  }

  function bytesToB64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < arr.length; i += chunk) {
      bin += String.fromCharCode(...arr.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function b64ToBytes(b64) {
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function ensureKeyPair(profileId) {
    if (!isSupported() || !profileId) return null;
    const pid = String(profileId);
    if (keyCache.has(pid)) return keyCache.get(pid);

    const storeKey = `${STORAGE_PREFIX}${pid}`;
    try {
      const saved = localStorage.getItem(storeKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.privJwk && parsed?.pubJwk) {
          const privateKey = await crypto.subtle.importKey(
            'jwk', parsed.privJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']
          );
          const pubJwkStr = JSON.stringify({
            kty: 'EC', crv: 'P-256', x: parsed.pubJwk.x, y: parsed.pubJwk.y, ext: true,
          });
          const entry = { privateKey, pubJwk: parsed.pubJwk, pubJwkStr };
          keyCache.set(pid, entry);
          return entry;
        }
      }
    } catch {}

    try {
      const pair = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits']
      );
      const privJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
      const pubJwkRaw = await crypto.subtle.exportKey('jwk', pair.publicKey);
      const pubJwk = { kty: 'EC', crv: 'P-256', x: pubJwkRaw.x, y: pubJwkRaw.y, ext: true };
      const pubJwkStr = JSON.stringify(pubJwk);
      try {
        localStorage.setItem(storeKey, JSON.stringify({ privJwk, pubJwk, createdAt: Date.now() }));
      } catch {}
      const privateKey = await crypto.subtle.importKey(
        'jwk', privJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']
      );
      const entry = { privateKey, pubJwk, pubJwkStr };
      keyCache.set(pid, entry);
      return entry;
    } catch {
      return null;
    }
  }

  async function ensureRegistered(profileId) {
    if (!profileId || !isSupported()) return null;
    const kp = await ensureKeyPair(profileId);
    if (!kp) return null;
    if (!registeredProfiles.has(String(profileId))) {
      registeredProfiles.add(String(profileId));
      try {
        await window.StudyCommunity?.registerChatE2eeKey?.(kp.pubJwkStr);
      } catch {
        registeredProfiles.delete(String(profileId));
      }
    }
    return kp;
  }

  async function deriveSharedAesKey(profileId, peerPubJwkStr) {
    if (!profileId || !peerPubJwkStr || !isSupported()) return null;
    const cacheKey = `${profileId}|${peerPubJwkStr}`;
    if (sharedAesCache.has(cacheKey)) return sharedAesCache.get(cacheKey);
    const kp = await ensureKeyPair(profileId);
    if (!kp) return null;
    try {
      const peerObj = typeof peerPubJwkStr === 'string' ? JSON.parse(peerPubJwkStr) : peerPubJwkStr;
      const peerKey = await crypto.subtle.importKey(
        'jwk',
        { kty: 'EC', crv: 'P-256', x: peerObj.x, y: peerObj.y, ext: true },
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        []
      );
      const sharedBits = await crypto.subtle.deriveBits(
        { name: 'ECDH', public: peerKey },
        kp.privateKey,
        256
      );
      const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
      const aesKey = await crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: HKDF_INFO },
        hkdfKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
      sharedAesCache.set(cacheKey, aesKey);
      return aesKey;
    } catch {
      return null;
    }
  }

  async function encryptText(profileId, plaintext, peerPubJwkStr) {
    const text = String(plaintext || '');
    const kp = await ensureRegistered(profileId);
    if (!kp || !peerPubJwkStr) {
      return { isEncrypted: false, ciphertext: text, iv: '', senderPubJwk: kp?.pubJwkStr || '' };
    }
    const aesKey = await deriveSharedAesKey(profileId, peerPubJwkStr);
    if (!aesKey) {
      return { isEncrypted: false, ciphertext: text, iv: '', senderPubJwk: kp.pubJwkStr };
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoder.encode(text));
    return {
      isEncrypted: true,
      ciphertext: bytesToB64(new Uint8Array(ctBuf)),
      iv: bytesToB64(iv),
      senderPubJwk: kp.pubJwkStr,
    };
  }

  async function decryptText(profileId, { ciphertext, iv, isEncrypted, peerPubJwkStr, senderPubJwkStr, isMine }) {
    if (!isEncrypted) return String(ciphertext || '');
    if (!ciphertext || !iv) return '';
    // For incoming messages, prefer the sender's key snapshot embedded in the message if present;
    // for our own sent messages, derive using the thread's peer public key!
    const candidates = isMine
      ? [peerPubJwkStr].filter(Boolean)
      : [senderPubJwkStr, peerPubJwkStr].filter(Boolean);
    for (const pub of candidates) {
      try {
        const aesKey = await deriveSharedAesKey(profileId, pub);
        if (!aesKey) continue;
        const ptBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: b64ToBytes(iv) },
          aesKey,
          b64ToBytes(ciphertext)
        );
        return decoder.decode(ptBuf);
      } catch {}
    }
    return '🔒 Encrypted on another device (key not present on this browser)';
  }

  async function encryptBytes(profileId, arrayBuffer, peerPubJwkStr) {
    const kp = await ensureRegistered(profileId);
    if (!kp || !peerPubJwkStr) {
      return { isEncrypted: false, dataB64: bytesToB64(new Uint8Array(arrayBuffer)), iv: '' };
    }
    const aesKey = await deriveSharedAesKey(profileId, peerPubJwkStr);
    if (!aesKey) {
      return { isEncrypted: false, dataB64: bytesToB64(new Uint8Array(arrayBuffer)), iv: '' };
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, arrayBuffer);
    return {
      isEncrypted: true,
      dataB64: bytesToB64(new Uint8Array(ctBuf)),
      iv: bytesToB64(iv),
    };
  }

  async function decryptBytes(profileId, dataB64, iv, peerPubJwkStr, senderPubJwkStr = '') {
    if (!iv) return b64ToBytes(dataB64);
    const candidates = [senderPubJwkStr, peerPubJwkStr].filter(Boolean);
    for (const pub of candidates) {
      try {
        const aesKey = await deriveSharedAesKey(profileId, pub);
        if (!aesKey) continue;
        const ptBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: b64ToBytes(iv) },
          aesKey,
          b64ToBytes(dataB64)
        );
        return new Uint8Array(ptBuf);
      } catch {}
    }
    throw new Error('Could not decrypt file on this device.');
  }

  async function computeSafetyCode(myPubJwkStr, peerPubJwkStr) {
    if (!isSupported() || !myPubJwkStr || !peerPubJwkStr) return '';
    try {
      const sorted = [String(myPubJwkStr), String(peerPubJwkStr)].sort().join('|');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(sorted)));
      const a = ((digest[0] << 8) | digest[1]) % 900 + 100;
      const b = ((digest[2] << 8) | digest[3]) % 900 + 100;
      return `${a}-${b}`;
    } catch {
      return '';
    }
  }

  return {
    isSupported,
    bytesToB64,
    b64ToBytes,
    ensureKeyPair,
    ensureRegistered,
    encryptText,
    decryptText,
    encryptBytes,
    decryptBytes,
    computeSafetyCode,
  };
})();
