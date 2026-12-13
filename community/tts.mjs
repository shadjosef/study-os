// Study-OS Studio Neural TTS Engine (Gemini 4 Live Native Audio + Gemini 3.8 Flash TTS Cascade)
// Primary engine: `gemini-4-live` over Cloudflare Workers outbound WebSocket (BidiGenerateContent,
// 24kHz 16-bit native audio, ~0.39s TTFA). Automatic REST fallback: `gemini-3.8-flash-tts`,
// `gemini-3.8-flash-lite-tts`, `gemini-3.1-flash-tts-preview`, `gemini-2.5-pro-preview-tts`,
// and `gemini-2.5-flash-preview-tts`. Wraps raw L16 PCM into standard RIFF WAV and caches
// responses per-text hash at the Cloudflare Edge.

const GEMINI_TTS_MODELS = [
  { id: 'gemini-4-live', label: 'Gemini 4 Live TTS', transport: 'ws' },
  { id: 'gemini-3.8-live', label: 'Gemini 3.8 Live TTS', transport: 'ws' },
  { id: 'gemini-3.8-flash-tts', label: 'Gemini 3.8 Flash TTS', transport: 'rest' },
  { id: 'gemini-3.8-flash-lite-tts', label: 'Gemini 3.8 Flash-Lite TTS', transport: 'rest' },
  { id: 'gemini-3.1-flash-tts-preview', label: 'Gemini 3.1 Flash TTS', transport: 'rest' },
  { id: 'gemini-2.5-pro-preview-tts', label: 'Gemini 2.5 Pro TTS', transport: 'rest' },
  { id: 'gemini-2.5-flash-preview-tts', label: 'Gemini 2.5 Flash TTS', transport: 'rest' },
];

const ALLOWED_VOICES = new Set([
  'Aoede', 'Kore', 'Puck', 'Charon', 'Fenrir', 'Orus', 'Leda', 'Zephyr',
  'Sulafat', 'Achird', 'Despina', 'Enceladus', 'Gacrux', 'Iapetus',
  'Laomedeia', 'Rasalgethi', 'Sadachbia', 'Sadaltager', 'Schedar',
  'Umbriel', 'Vindemiatrix', 'Zubenelgenubi', 'Autonoe', 'Callirrhoe',
  'Erinome', 'Algenib', 'Algieba', 'Alnilam', 'Achernar', 'Pulcherrima',
]);

const DEFAULT_VOICE_BY_LANG = Object.freeze({
  en: 'Kore',
  nb: 'Kore',
});

const deadTtsModelUntil = new Map();
const ttsBurstByProfile = new Map();

function checkTtsBurst(profileId, now, isAdmin = false) {
  const cap = isAdmin ? 60 : 12;
  const cutoff = now - 60_000;
  const list = (ttsBurstByProfile.get(profileId) || []).filter((ts) => ts > cutoff);
  if (list.length >= cap) {
    ttsBurstByProfile.set(profileId, list);
    return false;
  }
  list.push(now);
  ttsBurstByProfile.set(profileId, list);
  if (ttsBurstByProfile.size > 400) {
    for (const [k, v] of ttsBurstByProfile.entries()) {
      if (!v.length || v[v.length - 1] <= cutoff) ttsBurstByProfile.delete(k);
    }
  }
  return true;
}

export function base64ToBytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function parsePcmSampleRate(mimeType, fallback = 24000) {
  const m = String(mimeType || '').match(/(?:^|;)\s*rate=(\d{4,6})\b/i);
  if (m) {
    const rate = Number(m[1]);
    if (Number.isFinite(rate) && rate >= 8000 && rate <= 96000) return rate;
  }
  return fallback;
}

export function pcm16ToWav(pcmBytes, sampleRate = 24000, channels = 1) {
  const bytes = pcmBytes instanceof Uint8Array ? pcmBytes : new Uint8Array(pcmBytes);
  const dataSize = bytes.byteLength;
  const bitsPerSample = 16;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // Linear PCM format
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  new Uint8Array(buffer, 44).set(bytes);
  return new Uint8Array(buffer);
}

function buildLiveSystemInstruction(lang, customStyle = '') {
  const extra = String(customStyle || '').trim().slice(0, 240);
  if (lang === 'nb') {
    return [
      'Du er en profesjonell norsk fortellerstemme for en produktomvisning (rolig, varm og tydelig Apple Keynote-stil på norsk bokmål).',
      'Les KUN teksten brukeren gir deg ordrett, uten å legge til innledning, hilsen, svar eller egne kommentarer.',
      'Uttal "Study-OS", "WISEflow", "Canvas" og "Adamlite" naturlig og tydelig.',
      extra,
    ].filter(Boolean).join(' ');
  }
  return [
    'You are a crisp, warm, studio-grade product walkthrough narrator in the style of an Apple Keynote or Linear demo.',
    'Read ONLY the exact transcript provided by the user verbatim, word for word.',
    'NEVER add greetings, acknowledgements, commentary, or extra words — begin immediately with the first word of the transcript and stop at the final word.',
    'Articulate "Study-OS", "Press O", "Command K", "WISEflow", and "Adamlite" cleanly with natural pacing.',
    extra,
  ].filter(Boolean).join(' ');
}

function concatUint8Arrays(chunks) {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function synthesizeWithGeminiLiveWs(apiKey, modelId, transcriptText, lang, customStyle, voiceName) {
  const wssUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
  const wsHttpUrl = `https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;

  let ws = null;
  let alreadyOpen = false;
  if (typeof WebSocket === 'function') {
    ws = new WebSocket(wssUrl);
    try { ws.binaryType = 'arraybuffer'; } catch {}
  } else {
    const upgradeRes = await fetch(wsHttpUrl, {
      headers: { Upgrade: 'websocket' },
    });
    ws = upgradeRes?.webSocket || null;
    if (!ws) {
      const err = new Error(`Gemini Live WebSocket upgrade failed (HTTP ${upgradeRes?.status || 502}).`);
      err.status = upgradeRes?.status || 502;
      throw err;
    }
    ws.accept();
    alreadyOpen = true;
  }

  const decoder = new TextDecoder();
  const pcmChunks = [];
  let sampleRate = 24000;
  let opened = alreadyOpen;
  let sentSetup = false;
  let sentContent = false;
  let msgCount = 0;
  let lastType = 'none';
  let lastKeys = '';
  let idleDoneTimer = 0;

  return new Promise((resolve, reject) => {
    let settled = false;
    const diag = () => `opened=${opened} setup=${sentSetup} sent=${sentContent} msgs=${msgCount} chunks=${pcmChunks.length} type=${lastType} keys=${lastKeys}`;
    const clearTimers = () => {
      clearTimeout(timer);
      clearTimeout(idleDoneTimer);
    };
    const finishErr = (msg, status = 502) => {
      if (settled) return;
      settled = true;
      clearTimers();
      try { ws.close(1000, 'error'); } catch {}
      const err = new Error(`${msg} [${diag()}]`);
      err.status = status;
      reject(err);
    };
    const finishOk = () => {
      if (settled) return;
      settled = true;
      clearTimers();
      try { ws.close(1000, 'done'); } catch {}
      if (!pcmChunks.length) {
        const err = new Error(`Gemini Live (${modelId}) returned no audio chunks. [${diag()}]`);
        err.status = 502;
        reject(err);
        return;
      }
      const pcm = concatUint8Arrays(pcmChunks);
      resolve({
        bytes: pcm16ToWav(pcm, sampleRate, 1),
        contentType: 'audio/wav',
        modelId,
      });
    };

    const sendSetup = () => {
      if (sentSetup || settled) return;
      sentSetup = true;
      try {
        ws.send(JSON.stringify({
          setup: {
            model: `models/${modelId}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName,
                  },
                },
              },
            },
            systemInstruction: {
              parts: [{ text: buildLiveSystemInstruction(lang, customStyle) }],
            },
          },
        }));
      } catch (err) {
        finishErr(err?.message || 'Failed to send Gemini Live setup frame.', 502);
      }
    };

    const timer = setTimeout(() => finishErr(`Gemini Live (${modelId}) timed out.`, 504), 50_000);

    ws.addEventListener('open', () => {
      opened = true;
      sendSetup();
    });

    ws.addEventListener('message', async (event) => {
      if (settled) return;
      msgCount++;
      let rawText = '';
      try {
        const d = event.data;
        if (typeof d === 'string') {
          lastType = 'string';
          rawText = d;
        } else if (d instanceof ArrayBuffer) {
          lastType = 'ArrayBuffer';
          rawText = decoder.decode(new Uint8Array(d));
        } else if (ArrayBuffer.isView(d)) {
          lastType = 'TypedArray';
          rawText = decoder.decode(new Uint8Array(d.buffer, d.byteOffset, d.byteLength));
        } else if (d && typeof d.text === 'function') {
          lastType = 'Blob';
          rawText = await d.text();
        } else {
          lastType = typeof d;
        }
      } catch {
        return;
      }
      if (!rawText || settled) return;
      let msg;
      try {
        msg = JSON.parse(rawText);
      } catch {
        return;
      }
      if (msg && typeof msg === 'object') {
        lastKeys = Object.keys(msg).join(',');
      }

      if (msg.setupComplete !== undefined && !sentContent) {
        sentContent = true;
        const promptPrefix = lang === 'nb'
          ? 'Les følgende manuskript ordrett uten å legge til noe:\n\n'
          : 'Speak the following transcript verbatim without adding or removing any words:\n\n';
        ws.send(JSON.stringify({
          clientContent: {
            turns: [{
              role: 'user',
              parts: [{ text: `${promptPrefix}${transcriptText}` }],
            }],
            turnComplete: true,
          },
        }));
        return;
      }

      const parts = msg?.serverContent?.modelTurn?.parts || [];
      let gotAudio = false;
      for (const p of parts) {
        const inline = p?.inlineData;
        if (inline?.data && /^audio\//i.test(String(inline.mimeType || ''))) {
          sampleRate = parsePcmSampleRate(inline.mimeType, sampleRate);
          pcmChunks.push(base64ToBytes(inline.data));
          gotAudio = true;
        }
      }
      if (gotAudio) {
        clearTimeout(idleDoneTimer);
        idleDoneTimer = setTimeout(() => {
          if (!settled && pcmChunks.length) finishOk();
        }, 3500);
      }

      if (msg?.serverContent?.turnComplete || msg?.serverContent?.generationComplete) {
        finishOk();
      }
    });

    ws.addEventListener('close', (ev) => {
      if (settled) return;
      if (pcmChunks.length) {
        finishOk();
      } else {
        const reason = String(ev?.reason || `WebSocket closed (${ev?.code || 1006})`);
        const status = /quota|rate|resource|429/i.test(reason) ? 429 : /not found|unsupported|invalid/i.test(reason) ? 404 : 502;
        finishErr(`Gemini Live (${modelId}): ${reason}`, status);
      }
    });

    ws.addEventListener('error', (ev) => {
      const detail = ev?.message ? ` (${ev.message})` : '';
      finishErr(`Gemini Live (${modelId}) WebSocket error${detail}.`, 502);
    });

    if (alreadyOpen || ws.readyState === 1) {
      opened = true;
      sendSetup();
    }
  });
}

function buildTtsPrompt(text, lang, customStyle = '') {
  const cleanText = String(text || '').trim();
  const style = String(customStyle || '').trim().slice(0, 200);
  if (style) return `${style}: ${cleanText}`;
  if (lang === 'nb') {
    return `Say warmly and clearly in Norwegian Bokmål: ${cleanText}`;
  }
  return `Say warmly, clearly, and confidently: ${cleanText}`;
}

async function synthesizeWithGeminiModel(apiKey, modelId, promptText, voiceName) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const payload = {
    contents: [{ role: 'user', parts: [{ text: promptText }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName,
          },
        },
      },
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let errMsg = `Gemini TTS HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      errMsg = errBody?.error?.message || errMsg;
    } catch {}
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  const body = await res.json();
  const parts = body?.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p?.inlineData?.data && /^audio\//i.test(String(p.inlineData.mimeType || '')));
  if (!audioPart) {
    const err = new Error('Gemini TTS returned no audio payload.');
    err.status = 502;
    throw err;
  }

  const rawMime = String(audioPart.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000');
  const rawBytes = base64ToBytes(audioPart.inlineData.data);
  if (/audio\/(?:L16|pcm)/i.test(rawMime)) {
    const sampleRate = parsePcmSampleRate(rawMime, 24000);
    return {
      bytes: pcm16ToWav(rawBytes, sampleRate, 1),
      contentType: 'audio/wav',
      modelId,
    };
  }
  const cleanMime = rawMime.split(';')[0].trim().toLowerCase() || 'audio/wav';
  return {
    bytes: rawBytes,
    contentType: cleanMime === 'audio/mp3' ? 'audio/mpeg' : cleanMime,
    modelId,
  };
}

async function sha256Hex(str) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleTts({ request, path, env, ctx, me, isAdmin, now, data, reply, corsHeaders }) {
  const apiKey = typeof env?.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';

  if (path === '/ai/tts-models' && request.method === 'GET') {
    if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
    if (!apiKey) return reply({ error: 'GEMINI_API_KEY is not configured.' }, 503);
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=200`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return reply({ error: `Could not list Gemini models (HTTP ${res.status}).` }, 502);
    const body = await res.json();
    const all = Array.isArray(body?.models) ? body.models : [];
    const audioModels = all
      .filter((m) => /tts|audio|live|speech|gemini-4|gemini-3\.8/i.test(`${m.name || ''} ${m.displayName || ''}`))
      .map((m) => ({
        id: String(m.name || '').replace(/^models\//, ''),
        displayName: String(m.displayName || ''),
        methods: Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [],
      }));
    return reply({
      configuredCascade: GEMINI_TTS_MODELS.map((m) => m.id),
      models: audioModels,
      totalModels: all.length,
    });
  }

  if (path !== '/ai/tts' || request.method !== 'POST') {
    return reply({ error: 'Unknown TTS route.' }, 404);
  }
  if (!apiKey) {
    return reply({ error: 'Gemini TTS is not configured on this server.' }, 503);
  }
  if (!checkTtsBurst(me.id, now, isAdmin)) {
    return reply({ error: 'Too many voice requests. Wait a moment and try again.' }, 429);
  }

  const text = typeof data?.text === 'string' ? data.text.replace(/\s+/g, ' ').trim() : '';
  if (text.length < 2 || text.length > 1200) {
    return reply({ error: 'TTS text must be between 2 and 1200 characters.' }, 400);
  }
  const lang = String(data?.lang || 'en').toLowerCase().startsWith('nb') || String(data?.lang || '').toLowerCase() === 'no' ? 'nb' : 'en';
  const requestedVoice = typeof data?.voice === 'string' ? data.voice.trim() : '';
  const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : DEFAULT_VOICE_BY_LANG[lang];
  const style = typeof data?.style === 'string' ? data.style.trim().slice(0, 320) : '';
  const requestedModel = isAdmin && typeof data?.model === 'string' && /^[a-z0-9._-]{4,64}$/i.test(data.model.trim())
    ? data.model.trim()
    : '';
  const strictModel = Boolean(isAdmin && requestedModel && data?.strictModel);
  const bypassCache = Boolean(isAdmin && data?.bypassCache);

  const cacheKeyHash = await sha256Hex(`tts-v1|${requestedModel}|${lang}|${voiceName}|${style}|${text}`);
  const cacheReq = new Request(`https://studyos-tts-cache.internal/v1/${cacheKeyHash}`, { method: 'GET' });
  const edgeCache = typeof caches !== 'undefined' && caches?.default ? caches.default : null;

  if (edgeCache && !bypassCache) {
    try {
      const hit = await edgeCache.match(cacheReq);
      if (hit) {
        const hitHeaders = new Headers(hit.headers);
        for (const [k, v] of Object.entries(corsHeaders || {})) hitHeaders.set(k, v);
        hitHeaders.set('X-StudyOS-Cache', 'HIT');
        hitHeaders.set('Access-Control-Expose-Headers', 'X-StudyOS-TTS-Model, X-StudyOS-TTS-Voice, X-StudyOS-Cache');
        return new Response(hit.body, { status: 200, headers: hitHeaders });
      }
    } catch {}
  }

  const promptText = buildTtsPrompt(text, lang, style);
  const resolveTransport = (id) => (/-live(?:$|-)/i.test(String(id || '')) ? 'ws' : 'rest');
  const candidates = requestedModel
    ? (strictModel
      ? [{ id: requestedModel, label: requestedModel, transport: resolveTransport(requestedModel) }]
      : [{ id: requestedModel, label: requestedModel, transport: resolveTransport(requestedModel) }, ...GEMINI_TTS_MODELS.filter((m) => m.id !== requestedModel)])
    : GEMINI_TTS_MODELS;

  let synthesized = null;
  let lastError = null;
  for (const model of candidates) {
    const deadUntil = deadTtsModelUntil.get(model.id) || 0;
    if (!requestedModel && deadUntil > now) continue;
    try {
      synthesized = model.transport === 'ws'
        ? await synthesizeWithGeminiLiveWs(apiKey, model.id, text, lang, style, voiceName)
        : await synthesizeWithGeminiModel(apiKey, model.id, promptText, voiceName);
      break;
    } catch (err) {
      lastError = err;
      const st = Number(err?.status || 0);
      if (st === 404 || st === 400) {
        deadTtsModelUntil.set(model.id, now + 10 * 60_000);
      }
      if (st === 401 || st === 403) break;
    }
  }

  if (!synthesized) {
    const outStatus = Number(lastError?.status) === 429 ? 429 : 502;
    return reply({ error: lastError?.message || 'Gemini TTS could not generate audio right now.' }, outStatus);
  }

  const baseAudioHeaders = {
    'Content-Type': synthesized.contentType,
    'Cache-Control': 'public, max-age=604800',
    'X-StudyOS-TTS-Model': synthesized.modelId,
    'X-StudyOS-TTS-Voice': voiceName,
    'Access-Control-Expose-Headers': 'X-StudyOS-TTS-Model, X-StudyOS-TTS-Voice, X-StudyOS-Cache',
  };

  if (edgeCache) {
    const cacheable = new Response(synthesized.bytes, { status: 200, headers: baseAudioHeaders });
    const putPromise = edgeCache.put(cacheReq, cacheable).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(putPromise);
  }

  return new Response(synthesized.bytes, {
    status: 200,
    headers: {
      ...baseAudioHeaders,
      ...(corsHeaders || {}),
      'X-StudyOS-Cache': 'MISS',
    },
  });
}

export { GEMINI_TTS_MODELS, ALLOWED_VOICES };
