/* Adamlite — Fast, VS Code Codex-Style AI Study Sidebar for Study-OS
 * - 1:1 clean Codex-style docked sidebar with blue drag-resize border & responsive narrow collapsing
 * - Top tab with cropped Adam Warlock emblem + "Adamlite" (zero empty-state clutter)
 * - Persistent local chat history (up to 40 chats) shown inline under "Chats" + "View all (N)"
 * - Blazing-fast streaming SSE + user-selectable Thinking Speed (default: Minimal / fastest)
 * - Lean study context: Question + Your Working + Relevant Markdown Reference Section only
 * - Multimodal file/image attachments (+ button & Cmd+V screenshot paste) + Speech-to-Text mic
 */
'use strict';

window.StudyAiTutor = (() => {
  const { esc, toast, renderMarkdownWithMath } = window.StudyUI;
  const uiIco = (name, opts) => (window.StudyUI && typeof window.StudyUI.icon === 'function' ? window.StudyUI.icon(name, opts) : '');
  const uiT = (en, nb) => (typeof window.StudyI18n?.t === 'function' ? window.StudyI18n.t(en, nb) : en);
  const BYOK_KEY = 'study-os-ai-byok-key-v1';
  const BYOK_MODEL_KEY = 'study-os-ai-byok-model-v1';
  const PRIMARY_MODEL_ID = 'gemini-4-hydrogen';
  const THINKING_KEY = 'study-os-ai-thinking-v1';
  const SIDE_KEY = 'study-os-ai-side-v2';
  const WIDTH_KEY = 'study-os-ai-width-v1';
  const CHAT_SPLIT_PREF_KEY = 'study-os-chat-split-pref-v1';
  const CHAT_SPLIT_W_KEY = 'study-os-chat-split-w-v1';
  const CHATS_KEY = 'study-os-adamlite-chats-v1';
  const MAX_STORED_CHATS = 40;
  const MAX_MSGS_PER_CHAT = 60;
  const AVATAR_SRC = './pwa/adamlite-avatar.jpg';

  // Always run Gemini 4 Hydrogen first (other models remain emergency outage fallbacks only)
  const BYOK_AUTO_CHAIN = [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
    { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  ];

  const THINKING_MODES = [
    { id: 'minimal', label: 'Minimal', hint: 'Instant' },
    { id: 'low', label: 'Low', hint: 'Quick' },
    { id: 'medium', label: 'Medium', hint: 'Balanced' },
    { id: 'high', label: 'High', hint: 'Deep proofs' },
  ];

  // Clear any legacy localStorage override that could have downgraded users to Flash-Lite
  try { localStorage.removeItem(BYOK_MODEL_KEY); } catch {}

  const AI_PANE_MIN_W = 152;
  const AI_PANE_MAX_W = 640;
  const CHAT_PANE_MAX_W = 860;
  const CHAT_SPLIT_MIN_VP = 1020;
  const CHAT_SPLIT_DEFAULT_W = 684;
  const CHAT_SPLIT_FOLD_W = 540;
  const AI_COLLAPSE_THRESHOLD = 92;
  const AI_DOCK_MIN_VP = 760;

  let conversations = loadStoredChats();
  let activeConvoId = '';
  let activeKey = 'general';
  let customCourseContext = null;
  let isOpen = false;
  let busy = false;
  let serverStatus = null;
  let popoverMode = ''; // '' | 'speed' | 'settings'
  let showAllChats = false;
  let contextEnabled = true;
  let pendingAttachments = []; // [{ id, kind: 'image'|'text', name, mimeType, base64, previewUrl, text }]
  let draftByKey = new Map();
  const statuteByConvoId = new Map(); // convoId -> { lawKey, shortTitle, fullTitle, section, heading, paragraphs, officialUrl }
  let paneResizeObs = null;
  let speechRec = null;
  let speechActive = false;
  let paneTab = 'ai'; // 'ai' | 'chat'
  let chatView = 'inbox'; // 'inbox' | 'community' | 'dm' | 'anon_dm' | 'agent_notes'
  let chatPeerId = '';
  let chatPeerName = '';
  let inboxData = null;
  let inboxLoading = false;
  let inboxError = '';
  let inboxPollTimer = null;
  let chatDraftByKey = new Map();
  let chatNewPickerOpen = false;
  let chatPickerQuery = '';
  let chatRailFilter = 'all'; // 'all' | 'people' | 'active' | 'channels'
  let chatSplitPref = 'auto'; // 'auto' | 'compact' | 'split'
  try {
    const sp = localStorage.getItem(CHAT_SPLIT_PREF_KEY);
    if (sp === 'compact' || sp === 'split' || sp === 'auto') chatSplitPref = sp;
  } catch {}
  let chatSending = false;
  let chatAnonMode = false;
  let chatReplyTarget = null; // { id, author, isAnon, snippet }
  let chatPendingFile = null; // { file, name, mimeType, size, previewUrl }
  let anonDmThreadId = '';
  let anonDmThread = null;
  let chatMediaTab = ''; // '' | 'gif' | 'emoji'
  let chatReactTarget = null; // { scope, messageId } when picking an emoji reaction for a message
  let chatGifQuery = '';
  let chatGifCat = 'trending';
  let chatGifItems = [];
  let chatGifProvider = '7tv';
  let chatGifPage = 1;
  let chatGifHasMore = false;
  let chatGifTotal = 0;
  let chatGifLoading = false;
  let chatGifLoadingMore = false;
  let chatGifFetchSeq = 0;
  let chatGifDebounce = null;
  let chatMediaPrefetched = false;
  const chatGifCache = new Map();
  let chatEmojiQuery = '';
  let chatEmojiCat = 'smileys';
  let chatEmojiTone = 0; // 0 = default, 1..5 = Fitzpatrick skin tone
  let fullEmojiCatalog = null; // lazy-loaded 1,906 Unicode 16 entries from ./vendor/emojis.json
  let fullEmojiPromise = null;
  let chatShortcodeOpen = false;
  let chatShortcodeQuery = '';
  let chatShortcodeActiveIdx = 0;
  const CHAT_FAV_GIFS_KEY = 'study-os-chat-fav-gifs-v1';
  const CHAT_RECENT_EMOJIS_KEY = 'study-os-chat-recent-emojis-v1';
  const CHAT_EMOJI_TONE_KEY = 'study-os-chat-emoji-tone-v1';
  try {
    const savedTone = Number(localStorage.getItem(CHAT_EMOJI_TONE_KEY) || 0);
    if (savedTone >= 0 && savedTone <= 5) chatEmojiTone = savedTone;
  } catch {}
  let anonDmMessages = []; // decrypted messages for active anon_dm thread
  let anonDmSafetyCode = '';
  let anonDmLoading = false;
  let chatMentionOpen = false;
  let chatMentionQuery = '';
  let chatMentionActiveIdx = 0;
  const chatAttachmentBlobCache = new Map();

  const DUEL_SUBJ_LABELS = {
    mixed: 'Mixed BI',
    math: 'Maths (EBA 1181)',
    accounting: 'Accounting (EXC 3430)',
    economics: 'Economics (EXC 3420)',
  };

  // ---------------------------------------------------------------------------
  // STORAGE & PREFERENCES
  // ---------------------------------------------------------------------------
  let lastReplyDiag = { modelLabel: '', modelId: '', fallbackFrom: '', fallbackReason: '', provider: '' };

  function loadStoredChats() {
    try {
      const raw = JSON.parse(localStorage.getItem(CHATS_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages))
        .slice(0, MAX_STORED_CHATS)
        .map((c) => ({
          id: c.id,
          key: String(c.key || 'general'),
          title: String(c.title || 'New chat').slice(0, 90),
          course: String(c.course || '').slice(0, 48),
          ctxLabel: String(c.ctxLabel || '').slice(0, 72),
          updatedAt: Number(c.updatedAt) || Date.now(),
          messages: c.messages
            .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
            .slice(-MAX_MSGS_PER_CHAT)
            .map((m) => ({
              role: m.role,
              text: m.text,
              meta: String(m.meta || ''),
              ...(m.fallbackFrom ? { fallbackFrom: String(m.fallbackFrom), fallbackReason: String(m.fallbackReason || '') } : {}),
              attachments: Array.isArray(m.attachments) ? m.attachments.slice(0, 3) : [],
            })),
        }));
    } catch {
      return [];
    }
  }

  function persistChats() {
    try {
      const nonEmpty = conversations
        .filter((c) => c.messages && c.messages.length > 0)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_STORED_CHATS)
        .map((c) => ({
          ...c,
          messages: c.messages.slice(-MAX_MSGS_PER_CHAT).map((m) => ({
            role: m.role,
            text: m.text,
            meta: m.meta || '',
            attachments: (m.attachments || []).map((a) => ({ kind: a.kind, name: a.name })),
          })),
        }));
      localStorage.setItem(CHATS_KEY, JSON.stringify(nonEmpty));
    } catch {}
  }

  function makeConvoId() {
    return `adm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function findConvoById(id) {
    return conversations.find((c) => c.id === id) || null;
  }

  function getSavedChats() {
    return conversations
      .filter((c) => c.messages && c.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function ensureActiveConvo(key, snap) {
    const cur = findConvoById(activeConvoId);
    if (cur) return cur;
    const fresh = {
      id: makeConvoId(),
      key,
      title: snap?.mode === 'practice' && snap.title ? String(snap.title).slice(0, 80) : 'New chat',
      course: snap?.mode === 'practice' ? String(snap.course || '') : '',
      ctxLabel: shortContextTag(snap || { mode: 'waiting' }),
      updatedAt: Date.now(),
      messages: [],
    };
    conversations.unshift(fresh);
    activeConvoId = fresh.id;
    return fresh;
  }

  function startNewChat(snap) {
    const hasQuestion = snap?.mode === 'practice';
    const key = hasQuestion ? `${snap.courseId}:${snap.questionId}` : 'general';
    activeKey = key;
    conversations = conversations.filter((c) => c.messages.length > 0);
    activeConvoId = '';
    draftByKey.set(key, '');
    pendingAttachments = [];
    popoverMode = '';
    showAllChats = false;
  }

  function deleteChat(id) {
    conversations = conversations.filter((c) => c.id !== id);
    if (activeConvoId === id) activeConvoId = '';
    persistChats();
  }

  function shortAge(ts) {
    const diffSec = Math.max(0, Math.round((Date.now() - Number(ts || 0)) / 1000));
    if (diffSec < 60) return 'now';
    if (diffSec < 3600) return `${Math.round(diffSec / 60)}m`;
    if (diffSec < 86400) return `${Math.round(diffSec / 3600)}h`;
    if (diffSec < 86400 * 7) return `${Math.round(diffSec / 86400)}d`;
    return `${Math.max(1, Math.round(diffSec / (86400 * 7)))}w`;
  }

  function getByokKey() {
    try { return (localStorage.getItem(BYOK_KEY) || '').trim(); } catch { return ''; }
  }
  function setByokKey(val) {
    try {
      const clean = String(val || '').trim();
      if (clean) localStorage.setItem(BYOK_KEY, clean);
      else localStorage.removeItem(BYOK_KEY);
    } catch {}
  }
  function getPreferredModel() {
    return PRIMARY_MODEL_ID;
  }
  function setPreferredModel() {
    try { localStorage.removeItem(BYOK_MODEL_KEY); } catch {}
  }
  function getThinkingSpeed() {
    try {
      const v = localStorage.getItem(THINKING_KEY) || 'minimal';
      return THINKING_MODES.some((t) => t.id === v) ? v : 'minimal';
    } catch { return 'minimal'; }
  }
  function setThinkingSpeed(val) {
    const clean = THINKING_MODES.some((t) => t.id === val) ? val : 'minimal';
    try { localStorage.setItem(THINKING_KEY, clean); } catch {}
  }
  function closeConflictingDrawers(side = getDockSide()) {
    if (side === 'left' || window.innerWidth < AI_DOCK_MIN_VP) {
      window.StudyApp?.closeSiteExplorer?.();
      if (window.StudyUI?.isReferenceDrawerOpen?.()) window.StudyUI.closeReferenceDrawer();
    }
  }
  function getDockSide() {
    try { return localStorage.getItem(SIDE_KEY) === 'left' ? 'left' : 'right'; } catch { return 'right'; }
  }
  function setDockSide(side) {
    const clean = side === 'left' ? 'left' : 'right';
    try { localStorage.setItem(SIDE_KEY, clean); } catch {}
    if (isOpen) closeConflictingDrawers(clean);
    syncBodyClasses();
  }
  function getSavedWidth() {
    try {
      const n = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(n) && n >= AI_PANE_MIN_W && n <= AI_PANE_MAX_W) return Math.round(n);
    } catch {}
    return null;
  }
  function getSavedChatSplitWidth() {
    try {
      const n = Number(localStorage.getItem(CHAT_SPLIT_W_KEY));
      if (Number.isFinite(n) && n >= CHAT_SPLIT_FOLD_W && n <= CHAT_PANE_MAX_W) return Math.round(n);
    } catch {}
    return null;
  }
  function saveChatSplitWidth(px) {
    if (Number.isFinite(px) && px >= CHAT_SPLIT_FOLD_W && px <= CHAT_PANE_MAX_W) {
      try { localStorage.setItem(CHAT_SPLIT_W_KEY, String(Math.round(px))); } catch {}
    }
  }
  function setChatSplitPref(pref) {
    chatSplitPref = (pref === 'compact' || pref === 'split') ? pref : 'auto';
    try { localStorage.setItem(CHAT_SPLIT_PREF_KEY, chatSplitPref); } catch {}
  }
  function isChatSplitEligible() {
    return typeof window !== 'undefined' && window.innerWidth >= CHAT_SPLIT_MIN_VP;
  }
  function isChatSplitActive() {
    if (paneTab !== 'chat' || !isChatSplitEligible()) return false;
    const signedIn = Boolean(window.StudyCommunity?.enabled && window.StudyCommunity?.isSignedIn?.());
    if (!signedIn || !inboxData) return false;
    if (chatSplitPref === 'compact') return false;
    if (chatSplitPref === 'split') return true;
    return chatView !== 'inbox';
  }
  function applyPaneWidth(px, { persist = true } = {}) {
    const maxW = paneTab === 'chat' ? CHAT_PANE_MAX_W : AI_PANE_MAX_W;
    if (Number.isFinite(px) && px >= AI_PANE_MIN_W && px <= maxW) {
      const rounded = Math.round(px);
      document.documentElement.style.setProperty('--ai-pane-w', `${rounded}px`);
      if (persist) {
        if (paneTab === 'chat' && rounded >= CHAT_SPLIT_FOLD_W) {
          saveChatSplitWidth(rounded);
        } else {
          try { localStorage.setItem(WIDTH_KEY, String(Math.min(AI_PANE_MAX_W, rounded))); } catch {}
        }
      }
    }
  }
  function syncEffectivePaneWidth(pane = document.getElementById('ai-tutor-pane')) {
    const split = isOpen && isChatSplitActive();
    if (pane) pane.classList.toggle('is-chat-split', split);
    document.body.classList.toggle('ai-pane-chat-split', split);
    if (!isOpen) return;
    if (split) {
      const maxAuto = Math.max(580, Math.min(CHAT_PANE_MAX_W, Math.round(window.innerWidth * 0.56)));
      const target = Math.min(maxAuto, getSavedChatSplitWidth() || CHAT_SPLIT_DEFAULT_W);
      document.documentElement.style.setProperty('--ai-pane-w', `${Math.round(target)}px`);
    } else {
      const savedW = getSavedWidth();
      if (savedW) {
        document.documentElement.style.setProperty('--ai-pane-w', `${savedW}px`);
      } else {
        document.documentElement.style.removeProperty('--ai-pane-w');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // SAFE MARKDOWN + CONTEXT BUILDER (Question + Working + Markdown Note Section)
  // ---------------------------------------------------------------------------
  function sanitizeRenderedHtml(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelectorAll(
      'script, iframe, object, embed, style, link, meta, form, input, button, textarea, noscript, noembed, noframes, template, base, title, xmp, annotation-xml'
    ).forEach((n) => n.remove());
    tpl.content.querySelectorAll('svg').forEach((svg) => {
      if (!svg.closest('.katex') && !svg.classList.contains('mf-svg')) svg.remove();
    });
    const hasUnsafeUrlScheme = (raw) => {
      const cleaned = String(raw || '').replace(/[\u0000-\u0020\u007F]+/g, '').toLowerCase();
      return /^(?:javascript|vbscript|data):/.test(cleaned);
    };
    tpl.content.querySelectorAll('*').forEach((el) => {
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || name === 'srcdoc') {
          el.removeAttribute(attr.name);
        } else if (
          name === 'href' || name === 'src' || name === 'xlink:href' ||
          name === 'action' || name === 'formaction' || name === 'poster'
        ) {
          if (hasUnsafeUrlScheme(attr.value)) {
            if (attr.namespaceURI) el.removeAttributeNS(attr.namespaceURI, attr.localName);
            el.removeAttribute(attr.name);
          }
        } else if (name === 'srcset') {
          const entries = String(attr.value || '').split(',');
          if (entries.some((entry) => hasUnsafeUrlScheme(entry))) {
            el.removeAttribute(attr.name);
          }
        }
      }
      if (el.tagName === 'A') {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
    });
    return tpl.innerHTML;
  }

  function renderSafeMd(text, opts = {}) {
    return sanitizeRenderedHtml(renderMarkdownWithMath(text || '', opts));
  }

  // Register a single language-change listener (never inside per-frame hot functions!)
    if (typeof window !== 'undefined') {
    window.addEventListener('studyos:langchange', () => {
      if (isOpen && !busy) {
        renderPane();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && window.StudyCommunity?.isSignedIn?.()) {
        refreshInbox({ silent: true });
      }
    });
    setTimeout(() => {
      if (window.StudyCommunity?.enabled && window.StudyCommunity?.isSignedIn?.()) {
        refreshInbox({ silent: true }).then(() => scheduleBgInboxPoll());
      }
    }, 2500);
  }

  function shortContextTag(snap) {
    if (snap?.mode !== 'practice') return '';
    const raw = String(snap.title || snap.questionId || '').trim();
    if (!raw) return String(snap.course || '').trim();
    return raw.length > 34 ? `${raw.slice(0, 33)}…` : raw;
  }

  function currentExerciseSnapshot(includeSolution = false) {
    if (window.StudyQuestionCopy?.tutorPayload) {
      const p = window.StudyQuestionCopy.tutorPayload({ includeSolution });
      if (p.mode !== 'waiting') return p;
    } else if (window.StudyQuestionCopy?.tutorContext) {
      const p = window.StudyQuestionCopy.tutorContext();
      if (p.mode !== 'waiting') return p;
    }
    if (customCourseContext) return customCourseContext;
    return { mode: 'waiting' };
  }

  async function currentExerciseSnapshotAsync(includeSolution = false) {
    if (window.StudyQuestionCopy?.tutorPayloadAsync) {
      const p = await window.StudyQuestionCopy.tutorPayloadAsync({ includeSolution });
      if (p.mode !== 'waiting') return p;
    }
    return currentExerciseSnapshot(includeSolution);
  }

  function captureVisiblePromptImages(maxCount = 2) {
    if (!contextEnabled || maxCount <= 0) return [];
    const runnerView = document.getElementById('view-runner');
    const card = document.getElementById('runner-question-card');
    if (!runnerView || runnerView.hidden || !card || !card.isConnected) return [];

    const out = [];
    const seen = new Set();
    const candidates = card.querySelectorAll('.pdf-figure canvas, .pdf-figure img, #source-pdf-reader canvas');

    for (const el of candidates) {
      if (out.length >= maxCount) break;
      if (seen.has(el)) continue;
      seen.add(el);
      // Strictly never capture solution figures or hidden/collapsed elements
      if (el.closest('#solution-box, .solution-box, [data-solution-figure], [data-is-solution="1"], [hidden]')) continue;
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 80 || rect.height < 50) continue;

      let srcW = 0;
      let srcH = 0;
      if (el.tagName === 'CANVAS') {
        srcW = el.width || 0;
        srcH = el.height || 0;
      } else if (el.tagName === 'IMG') {
        if (!el.complete || !el.naturalWidth || !el.naturalHeight) continue;
        srcW = el.naturalWidth;
        srcH = el.naturalHeight;
      }
      if (srcW < 100 || srcH < 60) continue;

      try {
        const scale = Math.min(1, 1024 / Math.max(srcW, srcH));
        const w = Math.max(1, Math.round(srcW * scale));
        const h = Math.max(1, Math.round(srcH * scale));
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const ctx = off.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(el, 0, 0, w, h);
        const dataUrl = off.toDataURL('image/jpeg', 0.78);
        const base64 = dataUrl.split(',')[1] || '';
        if (!base64 || base64.length > 900_000) continue;
        const cap = el.closest('figure')?.querySelector('figcaption')?.textContent?.trim()?.slice(0, 60) || `Question figure ${out.length + 1}`;
        out.push({ kind: 'image', name: cap, mimeType: 'image/jpeg', base64, auto: true });
      } catch {
        // Ignore cross-origin tainted canvases/images cleanly
      }
    }
    return out;
  }

  function resolveDiscipline(snap, preferLawFallback = false) {
    const raw = String(snap?.discipline || '').trim().toLowerCase();
    if (raw && raw !== 'general') return raw;
    if (typeof window.StudyLovdata?.detectDiscipline === 'function') {
      const detected = window.StudyLovdata.detectDiscipline({
        courseId: snap?.courseId || '',
        code: snap?.courseCode || snap?.course || '',
        title: snap?.title || snap?.course || '',
        kind: snap?.kind || '',
      });
      if (detected && detected !== 'general') return detected;
    }
    return preferLawFallback ? 'law' : (raw || 'general');
  }

  function formatStatuteParagraphs(paragraphs) {
    if (!paragraphs) return '';
    if (typeof paragraphs === 'string') return paragraphs.trim();
    if (Array.isArray(paragraphs)) {
      const clean = paragraphs
        .map((p) => {
          if (typeof p === 'string') return p.trim();
          if (p && typeof p === 'object') {
            const prefix = p.num || p.label ? `${p.num || p.label} ` : '';
            return `${prefix}${String(p.text || p.body || p.content || '').trim()}`.trim();
          }
          return '';
        })
        .filter(Boolean);
      if (clean.length > 1) {
        const hasNativeLedd = clean.some((line) => /^\(\d+\)/.test(line));
        if (hasNativeLedd) return clean.join('\n');
        let leddNum = 0;
        return clean
          .map((line) => {
            if (/^(?:\(\d+\)|\d+\.|[a-z]\.)\s*/i.test(line)) return line;
            leddNum += 1;
            return `(${leddNum}) ${line}`;
          })
          .join('\n');
      }
      return clean.join('\n');
    }
    return '';
  }

  function formatStatuteEntry(sec) {
    if (!sec || typeof sec !== 'object') return '';
    const title = String(sec.shortTitle || sec.fullTitle || sec.lawKey || 'Lov').trim();
    const num = String(sec.section || '').trim();
    const heading = String(sec.heading || '').trim();
    const body = formatStatuteParagraphs(sec.paragraphs);
    if (!body && !heading) return '';
    const header = `### ${title}${num ? ` § ${num}` : ''}${heading ? ` — ${heading}` : ''}`;
    const urlLine = sec.officialUrl ? `\nSource: ${sec.officialUrl}` : '';
    return `${header}\n${body}${urlLine}`.trim();
  }

  async function fetchVerifiedStatutesText(snap, userMessage = '', injectedStatute = null) {
    const entries = [];
    const seen = new Set();

    if (injectedStatute && typeof injectedStatute === 'object') {
      const formatted = formatStatuteEntry(injectedStatute);
      if (formatted) {
        entries.push(formatted);
        seen.add(`${String(injectedStatute.lawKey || '').toLowerCase()}:${String(injectedStatute.section || '').toLowerCase()}`);
      }
    }

    const disc = resolveDiscipline(snap);
    const isLawDisc = disc === 'law' || disc === 'eiendomsmegling';
    const ctxText = contextEnabled && snap?.mode === 'practice' ? String(snap.context || '') : '';
    const searchBlob = `${ctxText}\n${String(userMessage || '')}`.trim();

    if (searchBlob && typeof window.StudyLovdata?.extractCitations === 'function' && typeof window.StudyLovdata?.fetchSection === 'function') {
      const citations = window.StudyLovdata.extractCitations(searchBlob, 3) || [];
      if (citations.length > 0 && (isLawDisc || citations.length > 0)) {
        const toFetch = [];
        for (const c of citations) {
          if (toFetch.length >= 2) break;
          if (!c || !c.lawKey || !c.section) continue;
          const sig = `${String(c.lawKey).toLowerCase()}:${String(c.section).toLowerCase()}`;
          if (seen.has(sig)) continue;
          seen.add(sig);
          toFetch.push(c);
        }
        if (toFetch.length) {
          try {
            const results = await Promise.race([
              Promise.all(
                toFetch.map((c) =>
                  Promise.resolve()
                    .then(() => window.StudyLovdata.fetchSection(c.lawKey, c.section))
                    .catch(() => null)
                )
              ),
              new Promise((resolve) => setTimeout(() => resolve([]), 1500)),
            ]);
            for (const res of Array.isArray(results) ? results : []) {
              if (!res || res.ok === false) continue;
              const formatted = formatStatuteEntry(res);
              if (formatted) entries.push(formatted);
            }
          } catch {}
        }
      }
    }

    if (!entries.length) return '';
    const joined = entries.join('\n\n').trim();
    const maxBody = 2740;
    return joined.length > maxBody ? `${joined.slice(0, maxBody - 1).trimEnd()}…` : joined;
  }

  async function buildLeanStudyContext(snap, userMessage = '', prefetchedStatutes = null) {
    const parts = [];
    const hasPracticeCtx = Boolean(contextEnabled && snap?.mode === 'practice');
    const questionBlock = hasPracticeCtx && snap.context ? String(snap.context).trim().slice(0, 5800) : '';
    if (questionBlock) parts.push(questionBlock);

    const statutesBody = prefetchedStatutes !== null
      ? String(prefetchedStatutes || '').trim()
      : await fetchVerifiedStatutesText(snap, userMessage);
    const lovdataHeader = '## Official Lovdata Text (verified)\n';
    const lovdataBlock = statutesBody
      ? `${lovdataHeader}${statutesBody.slice(0, 2800 - lovdataHeader.length).trim()}`
      : '';

    // Attach ONLY the matching Markdown reference section for this topic (fast, capped at 1.5s)
    let refBlock = '';
    if (hasPracticeCtx && snap.noteFile && snap.noteHeading && window.StudyApp?.fetchReferenceSection) {
      try {
        const sec = await Promise.race([
          window.StudyApp.fetchReferenceSection(snap.noteFile, snap.noteHeading),
          new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
        if (sec?.available && sec.selectedHeading && sec.markdown) {
          const refBudget = Math.max(800, 9200 - questionBlock.length - lovdataBlock.length - 80);
          const cleanSec = String(sec.markdown).trim().slice(0, Math.min(2600, refBudget));
          if (cleanSec) {
            refBlock = `## Course Reference Note (${sec.selectedHeading})\n${cleanSec}`;
          }
        }
      } catch {}
    }

    if (refBlock) parts.push(refBlock);
    if (lovdataBlock) parts.push(lovdataBlock);
    return parts.join('\n\n');
  }

  // ---------------------------------------------------------------------------
  // FILE / IMAGE ATTACHMENTS + SPEECH-TO-TEXT
  // ---------------------------------------------------------------------------
  function resizeImageFileToBase64(file, maxDim = 1024) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
          const base64 = dataUrl.split(',')[1] || '';
          resolve({ mimeType: 'image/jpeg', base64, previewUrl: dataUrl });
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read image.'));
      };
      img.src = url;
    });
  }

  async function addFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    for (const file of files) {
      if (pendingAttachments.length >= 3) {
        toast('Up to 3 attachments per message.');
        break;
      }
      const name = String(file.name || 'file').slice(0, 72);
      if (file.type?.startsWith('image/')) {
        try {
          const { mimeType, base64, previewUrl } = await resizeImageFileToBase64(file);
          pendingAttachments.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'image',
            name,
            mimeType,
            base64,
            previewUrl,
          });
        } catch {
          toast(`Could not read ${name}.`);
        }
      } else if (/\.pdf$/i.test(name) || file.type === 'application/pdf') {
        try {
          let extracted = '';
          if (window.StudyPdf?.extractFileText) {
            const pdfRes = await window.StudyPdf.extractFileText(file, 6000, 12);
            extracted = typeof pdfRes === 'string' ? pdfRes : String(pdfRes?.text || '').trim();
          }
          if (!extracted) {
            const txt = await file.text().catch(() => '');
            extracted = txt.replace(/[^\x20-\x7E\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim();
          }
          if (!extracted) {
            toast(`Attached ${name} — tip: screenshot complex PDF pages for best accuracy.`);
            continue;
          }
          pendingAttachments.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'text',
            name,
            text: extracted.slice(0, 5500),
          });
        } catch {
          toast(`Could not extract text from ${name}.`);
        }
      } else {
        try {
          const text = (await file.text()).trim();
          if (!text) continue;
          pendingAttachments.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'text',
            name,
            text: text.slice(0, 5500),
          });
        } catch {
          toast(`Could not read ${name}.`);
        }
      }
    }
    renderPane({ focusInput: true });
  }

  function supportsSpeech() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function stopSpeech(silent = true) {
    speechActive = false;
    if (speechRec) {
      try { speechRec.onend = null; speechRec.stop(); } catch {}
      speechRec = null;
    }
    const micBtn = document.getElementById('ai-mic-btn');
    if (micBtn) {
      micBtn.classList.remove('is-recording');
      micBtn.setAttribute('aria-pressed', 'false');
    }
    if (!silent) toast('Dictation stopped.');
  }

  function toggleSpeech() {
    if (!supportsSpeech()) {
      toast('Speech-to-text is not supported in this browser (try Chrome, Edge, or Safari).');
      return;
    }
    if (speechActive) {
      stopSpeech(true);
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    const uiLang = window.StudyI18n?.getLang?.();
    const profLang = window.StudyCommunity?.getCurrentProfile?.()?.secondaryLanguage || '';
    rec.lang = uiLang
      ? (uiLang === 'nb' ? 'nb-NO' : 'en-US')
      : (profLang === 'nb' || profLang === 'nn' ? 'nb-NO' : 'en-US');
    rec.interimResults = true;
    rec.continuous = true;

    const inputEl = document.getElementById('ai-tutor-input');
    const baseText = inputEl ? inputEl.value : (draftByKey.get(activeKey) || '');
    let finalTranscript = '';

    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) finalTranscript += res[0].transcript;
        else interim += res[0].transcript;
      }
      const sep = baseText && !/\s$/.test(baseText) ? ' ' : '';
      const combined = `${baseText}${sep}${finalTranscript}${interim}`.trimStart();
      draftByKey.set(activeKey, combined);
      const inp = document.getElementById('ai-tutor-input');
      if (inp) {
        inp.value = combined;
        autoSizeTextarea(inp);
        const sendBtn = document.getElementById('ai-send-btn');
        if (sendBtn) sendBtn.disabled = busy || (!combined.trim() && !pendingAttachments.length);
      }
    };
    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed') toast('Microphone permission denied.');
      stopSpeech(true);
    };
    rec.onend = () => {
      stopSpeech(true);
    };

    try {
      rec.start();
      speechRec = rec;
      speechActive = true;
      const micBtn = document.getElementById('ai-mic-btn');
      if (micBtn) {
        micBtn.classList.add('is-recording');
        micBtn.setAttribute('aria-pressed', 'true');
      }
    } catch {
      stopSpeech(true);
    }
  }

  // ---------------------------------------------------------------------------
  // DIRECT BYOK STREAMING GEMINI CLIENT (Thinking Speed + Multimodal)
  // ---------------------------------------------------------------------------
  function disciplineGuidanceLines(discipline = 'general') {
    switch (String(discipline || 'general').toLowerCase()) {
      case 'eiendomsmegling':
        return [
          '- Discipline (Norwegian Real Estate Law / Eiendomsmegling): Follow strict Norwegian Juridisk Metode: 1. Rettslig problemstilling -> 2. Lovhjemmel (§ + ledd, e.g. eiendomsmeglingsloven, avhendingslova, bustadoppføringslova, tinglysingsloven, eierseksjonsloven, avtaleloven) -> 3. Vilkår og tolking -> 4. Konkret subsumsjon mot faktum -> 5. Klar konklusjon.',
          '- Statutory accuracy: Quote ONLY verified Lovdata wording supplied in ACTIVE STUDY CONTEXT / Official Lovdata Text. NEVER fabricate or invent verbatim paragraph text; if exact text is missing from context, cite the statute/§ and note that wording should be verified on Lovdata.',
        ];
      case 'law':
        return [
          '- Discipline (Norwegian Law / Rettsvitenskap): Follow strict Norwegian Juridisk Metode: 1. Rettslig problemstilling -> 2. Lovhjemmel (§ + ledd) -> 3. Vilkår og rettskildetolking -> 4. Konkret subsumsjon mot faktum -> 5. Klar konklusjon.',
          '- Statutory accuracy: Quote ONLY verified Lovdata wording supplied in ACTIVE STUDY CONTEXT / Official Lovdata Text. NEVER fabricate or invent verbatim paragraph text; if exact text is missing from context, cite the statute/§ and note that wording should be verified on Lovdata.',
        ];
      case 'accounting':
        return ['- Discipline (Accounting): Check debit/credit balance, statement linkage ($A = E + G$), IFRS/NGAAP classification, and sign conventions line by line.'];
      case 'finance':
        return ['- Discipline (Finance): State cash-flow timing ($t = 0, 1, \\dots$), discounting/compounding conventions, units, and inflow/outflow signs explicitly.'];
      case 'marketing':
        return ['- Discipline (Marketing): Ground recommendations in concrete marketing frameworks (STP, 4P/7P, CLV, elasticity, buyer behavior) tied directly to the case facts.'];
      case 'math':
        return ['- Discipline (Mathematics): Show exact algebraic/calculus/linear-algebra derivations, state domain/boundary conditions, and verify the final result.'];
      case 'coding':
        return ['- Discipline (Coding / Data Science): Provide concise, idiomatic Python/pandas/SQL logic, highlight indexing/dtype edge cases, and keep code runnable.'];
      case 'econ':
        return ['- Discipline (Economics): State the equilibrium/optimality condition (e.g. $MR = MC$, $MRS = p_1/p_2$), comparative statics direction, and clear economic intuition.'];
      default:
        return [];
    }
  }

  function buildSystemInstruction(action, thinking, contextBlock = '', hasAutoImage = false, hasStudentWork = false, discipline = 'general') {
    const lines = [
      'You are Adamlite, Study-OS\'s fast, concise university study tutor (Law & Real Estate, Economics, Accounting & Finance, Mathematics, Marketing, OB, Data Science).',
      '- Be direct, clear, and concise. Use $...$ for inline math and $$...$$ for display equations.',
      '- Never output raw HTML or scripts. Match the student\'s language (Norwegian or English).',
      '- Ground formulas, rules, and legal provisions in the provided Reference Note or verified Lovdata snippet when relevant.',
      '- When ACTIVE STUDY CONTEXT or an attached question figure/PDF image is provided, use it directly right away — NEVER say you cannot see the problem.',
      ...disciplineGuidanceLines(discipline),
    ];
    if (thinking === 'minimal') lines.push('- Speed mode is MINIMAL: get straight to the answer/step cleanly without filler.');
    if (action === 'hint') lines.push('Give ONE focused next-step hint without spoiling the final answer.');
    if (action === 'solution') lines.push('Walk through the complete step-by-step solution cleanly.');
    if (contextBlock) lines.push(`\nACTIVE STUDY CONTEXT:\n${contextBlock}`);
    if (hasStudentWork) lines.push('\nNote: Attached image(s) include the student\'s own handwritten tablet/paper working for this exercise. Inspect their exact steps carefully and pinpoint any sign, algebra, or conceptual slip. At the very end of your reply, wrap a concise plain-text transcription of ONLY what the student visibly wrote (key steps + final answer, max 8 short lines, never inserting your own corrections) inside <draft_fill>...</draft_fill>.');
    if (hasAutoImage) lines.push('\nNote: Image(s) of the visible question prompt / PDF table on screen are attached to the latest user message. Read exact numbers and tables directly from them.');
    return lines.join('\n');
  }

  async function streamDirectOpenRouter(apiKey, thinking, action, contextBlock, history, userPrompt, attachments, onDelta, discipline = 'general') {
    const hasStudentWork = attachments.some((a) => a.kind === 'image' && a.isStudentWork);
    const hasAutoImage = attachments.some((a) => a.kind === 'image' && !a.isStudentWork);
    const systemInstruction = buildSystemInstruction(action, thinking, contextBlock, hasAutoImage, hasStudentWork, discipline);
    const messages = [{ role: 'system', content: systemInstruction }];
    for (const turn of history.slice(-8)) {
      messages.push({ role: turn.role === 'assistant' ? 'assistant' : 'user', content: turn.text });
    }
    const textAtts = attachments.filter((a) => a.kind === 'text').map((a) => `ATTACHED FILE (${a.name}):\n${a.text}`).join('\n\n');
    const finalText = textAtts ? `${textAtts}\n\n${userPrompt}` : userPrompt;
    const imgAtts = attachments.filter((a) => a.kind === 'image');
    if (imgAtts.length) {
      const content = [{ type: 'text', text: finalText }];
      for (const att of imgAtts) {
        content.push({ type: 'image_url', image_url: { url: `data:${att.mimeType};base64,${att.base64}` } });
      }
      messages.push({ role: 'user', content });
    } else {
      messages.push({ role: 'user', content: finalText });
    }
    const maxTok = thinking === 'minimal' ? 1024 : thinking === 'low' ? 1400 : thinking === 'medium' ? 2048 : 3072;
    const orModels = [
      { id: 'google/gemini-2.5-flash', label: 'OpenRouter · Gemini 2.5 Flash' },
      { id: 'openai/gpt-4.1-mini', label: 'OpenRouter · GPT-4.1 mini' },
    ];
    let lastErr = 'OpenRouter API request failed.';
    for (const model of orModels) {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': location.origin,
          'X-Title': 'Study-OS Adamlite',
        },
        body: JSON.stringify({ model: model.id, messages, max_tokens: maxTok, temperature: 0.3, stream: true }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        lastErr = errBody?.error?.message || `OpenRouter HTTP ${res.status}`;
        if (res.status === 404 || res.status === 429 || res.status === 503) continue;
        throw new Error(lastErr);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let full = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;
          try {
            const payload = JSON.parse(raw);
            const delta = payload?.choices?.[0]?.delta?.content || '';
            if (delta) {
              full += delta;
              if (typeof onDelta === 'function') onDelta(delta, full);
            }
          } catch {}
        }
      }
      if (full.trim()) {
        return { reply: full.trim(), provider: 'openrouter', modelLabel: `${model.label} · Key`, modelId: model.id };
      }
      lastErr = 'Empty response from OpenRouter.';
    }
    throw new Error(lastErr);
  }

  async function streamDirectGemini(apiKey, _preferredModel, thinking, action, contextBlock, history, userPrompt, attachments, onDelta, discipline = 'general') {
    if (/^sk-or-/i.test(String(apiKey || '').trim())) {
      return streamDirectOpenRouter(apiKey, thinking, action, contextBlock, history, userPrompt, attachments, onDelta, discipline);
    }
    const models = BYOK_AUTO_CHAIN;

    const hasStudentWork = attachments.some((a) => a.kind === 'image' && a.isStudentWork);
    const hasAutoImage = attachments.some((a) => a.kind === 'image' && !a.isStudentWork);
    const systemInstruction = buildSystemInstruction(action, thinking, contextBlock, hasAutoImage, hasStudentWork, discipline);
    const contents = [];
    for (const turn of history.slice(-8)) {
      const role = turn.role === 'assistant' ? 'model' : 'user';
      contents.push({ role, parts: [{ text: turn.text }] });
    }
    const textAtts = attachments.filter((a) => a.kind === 'text').map((a) => `ATTACHED FILE (${a.name}):\n${a.text}`).join('\n\n');
    const finalText = textAtts ? `${textAtts}\n\n${userPrompt}` : userPrompt;
    const userParts = [{ text: finalText }];
    for (const att of attachments) {
      if (att.kind === 'image') userParts.push({ inlineData: { mimeType: att.mimeType, data: att.base64 } });
    }
    contents.push({ role: 'user', parts: userParts });

    const budgets = { minimal: 0, low: 512, medium: 2048, high: 8192 };
    const maxTok = thinking === 'minimal' ? 1024 : thinking === 'low' ? 1400 : thinking === 'medium' ? 2048 : 3072;

    let lastErr = 'Gemini API request failed.';
    let primarySkipReason = '';
    for (let idx = 0; idx < models.length; idx++) {
      const model = models[idx];
      const isLegacy = /^gemini-2\./i.test(model.id);
      const tcChain = isLegacy
        ? [{ thinkingBudget: budgets[thinking] ?? 0 }, { thinkingLevel: thinking }, null]
        : thinking === 'minimal'
        ? [{ thinkingLevel: 'minimal' }, { thinkingLevel: 'low' }, { thinkingBudget: 0 }, null]
        : [{ thinkingLevel: thinking }, { thinkingBudget: budgets[thinking] ?? 512 }, null];
      for (const tc of tcChain) {
        try {
          const generationConfig = { temperature: 0.3, maxOutputTokens: maxTok };
          if (tc) generationConfig.thinkingConfig = tc;
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemInstruction }] },
                contents,
                generationConfig,
              }),
            }
          );
          if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            lastErr = errBody?.error?.message || `Gemini HTTP ${res.status}`;
            if (res.status === 400 && tc !== null) continue; // try next thinkingConfig shape
            if (idx === 0) primarySkipReason = res.status === 429 ? 'rate-limited (429)' : res.status === 503 ? 'busy (503)' : `HTTP ${res.status}`;
            if (res.status === 404 || res.status === 429 || res.status === 503) break; // next model
            throw new Error(lastErr);
          }
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = '';
          let full = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop() || '';
            for (const line of lines) {
              if (!line.startsWith('data:')) continue;
              const raw = line.slice(5).trim();
              if (!raw || raw === '[DONE]') continue;
              try {
                const payload = JSON.parse(raw);
                const parts = payload?.candidates?.[0]?.content?.parts || [];
                const delta = parts.filter((p) => p && typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
                if (delta) {
                  full += delta;
                  if (typeof onDelta === 'function') onDelta(delta, full);
                }
              } catch {}
            }
          }
          if (full.trim()) {
            return {
              reply: full.trim(),
              provider: 'byok',
              modelLabel: `${model.label} · Key`,
              modelId: model.id,
              ...(idx > 0 ? { fallbackFrom: models[0].label, fallbackReason: primarySkipReason || 'unavailable' } : {}),
            };
          }
          lastErr = 'Empty response from Gemini.';
          break;
        } catch (err) {
          lastErr = err?.message || 'Could not reach Google Gemini API.';
          break;
        }
      }
    }
    throw new Error(lastErr);
  }

  // ---------------------------------------------------------------------------
  // PANE CHROME & RESIZE (Blue VS Code Resize Bar + Narrow Collapse)
  // ---------------------------------------------------------------------------
  function syncBodyClasses() {
    const side = getDockSide();
    document.body.classList.toggle('ai-pane-open', isOpen);
    document.body.classList.toggle('ai-pane-left', isOpen && side === 'left');
    document.body.classList.toggle('ai-pane-right', isOpen && side !== 'left');
    syncEffectivePaneWidth();
    document.getElementById('run-al-btn')?.setAttribute('aria-expanded', String(isOpen && paneTab === 'ai'));
    document.getElementById('hdr-al-btn')?.setAttribute('aria-expanded', String(isOpen && paneTab === 'ai'));
    const chatBtn = document.getElementById('hdr-chat-btn');
    if (chatBtn) {
      chatBtn.setAttribute('aria-expanded', String(isOpen && paneTab === 'chat'));
      chatBtn.classList.toggle('is-open', isOpen && paneTab === 'chat');
    }
  }

  function updatePaneNarrowClass(pane) {
    if (!pane) return;
    const w = pane.getBoundingClientRect().width || getSavedWidth() || 340;
    pane.classList.toggle('is-compact-bar', w < 372);
    pane.classList.toggle('is-narrow', w < 318);
    pane.classList.toggle('is-ultra-narrow', w < 248);
    pane.classList.toggle('is-micro-narrow', w < 198);
  }

  function ensurePane() {
    let backdrop = document.getElementById('ai-tutor-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'ai-tutor-backdrop';
      backdrop.className = 'ai-tutor-backdrop';
      backdrop.hidden = true;
      backdrop.addEventListener('click', () => close());
      document.body.appendChild(backdrop);
    }

    let pane = document.getElementById('ai-tutor-pane');
    if (pane) return pane;

    const savedW = getSavedWidth();
    if (savedW) document.documentElement.style.setProperty('--ai-pane-w', `${savedW}px`);

    pane = document.createElement('aside');
    pane.id = 'ai-tutor-pane';
    pane.className = 'ai-tutor-pane ai-codex-pane';
    pane.hidden = true;
    pane.setAttribute('role', 'complementary');
    pane.setAttribute('aria-label', 'Adamlite');
    pane.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        if (popoverMode) {
          popoverMode = '';
          renderPane({ focusInput: true });
        } else {
          close();
        }
      }
    });
    document.addEventListener('pointerdown', (ev) => {
      if (!isOpen || !popoverMode) return;
      if (ev.target.closest('#ai-speed-popover, #ai-settings-popover, #ai-speed-trigger, #ai-tutor-settings, #ai-pane-resize')) return;
      popoverMode = '';
      renderPane();
    });
    document.body.appendChild(pane);

    if ('ResizeObserver' in window) {
      paneResizeObs = new ResizeObserver(() => updatePaneNarrowClass(pane));
      paneResizeObs.observe(pane);
    }
    let lastWinSplit = isChatSplitEligible();
    window.addEventListener('resize', () => {
      if (!isOpen || paneTab !== 'chat') return;
      const nextSplit = isChatSplitEligible();
      syncEffectivePaneWidth(pane);
      if (nextSplit !== lastWinSplit) {
        lastWinSplit = nextSplit;
        renderPane({ preserveChatFocus: false });
      }
    });
    return pane;
  }

  function bindResizeHandle(pane) {
    const handle = pane.querySelector('#ai-pane-resize');
    if (!handle) return;
    handle.addEventListener('pointerdown', (startEv) => {
      if (window.innerWidth < AI_DOCK_MIN_VP) return;
      startEv.preventDefault();
      if (popoverMode) {
        popoverMode = '';
        pane.querySelector('#ai-speed-popover, #ai-settings-popover')?.remove();
        pane.querySelector('#ai-speed-trigger')?.classList.remove('is-active');
        pane.querySelector('#ai-tutor-settings')?.classList.remove('is-active');
      }
      handle.setPointerCapture?.(startEv.pointerId);
      const restoreW = Math.max(AI_PANE_MIN_W, Math.round(pane.getBoundingClientRect().width || getSavedWidth() || 340));
      let willCollapse = false;
      let lastDraggedW = restoreW;
      const startWasSplit = pane.classList.contains('is-chat-split');
      document.body.classList.add('ai-pane-resizing');
      pane.classList.add('is-resizing');
      const side = getDockSide();
      const railW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--runner-rail-width')) || 0;
      const onMove = (ev) => {
        const rawW = side === 'left' ? ev.clientX - railW : window.innerWidth - ev.clientX;
        const limitMax = paneTab === 'chat' ? CHAT_PANE_MAX_W : AI_PANE_MAX_W;
        const maxW = Math.min(limitMax, Math.round(window.innerWidth * 0.65));
        if (rawW < AI_COLLAPSE_THRESHOLD) {
          willCollapse = true;
          pane.classList.add('is-collapsing');
          // Visually collapse flush to the edge while keeping pointer capture alive so
          // dragging back out before releasing smoothly reopens the pane (VS Code style)
          document.documentElement.style.setProperty('--ai-pane-w', '0px');
          return;
        }
        willCollapse = false;
        pane.classList.remove('is-collapsing');
        const clamped = Math.max(AI_PANE_MIN_W, Math.min(maxW, rawW));
        lastDraggedW = clamped;
        applyPaneWidth(clamped);
        updatePaneNarrowClass(pane);
      };
      const cleanup = () => {
        document.body.classList.remove('ai-pane-resizing');
        pane.classList.remove('is-resizing', 'is-collapsing');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (willCollapse) {
          applyPaneWidth(restoreW);
          close();
          return;
        }
        if (paneTab === 'chat' && isChatSplitEligible()) {
          const wantSplit = lastDraggedW >= CHAT_SPLIT_FOLD_W;
          if (wantSplit && !startWasSplit) {
            setChatSplitPref('split');
            renderPane({ preserveChatFocus: false });
          } else if (!wantSplit && startWasSplit) {
            setChatSplitPref('compact');
            renderPane({ preserveChatFocus: false });
          }
        }
      };
      const onUp = () => cleanup();
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  function autoSizeTextarea(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(150, Math.max(24, el.scrollHeight))}px`;
  }

  function shouldAutoFocusComposer() {
    return window.matchMedia?.('(pointer: fine)').matches !== false && window.innerWidth >= 760;
  }

  function modelShortLabel() {
    return 'Hydrogen';
  }

  function thinkingShortLabel() {
    const t = THINKING_MODES.find((x) => x.id === getThinkingSpeed());
    return t ? t.label : 'Minimal';
  }

  // ---------------------------------------------------------------------------
  // RENDER — 1:1 VS CODE CODEX CHAT SIDEBAR
  // ---------------------------------------------------------------------------
  function popoverHtml(byok) {
    if (!popoverMode) return '';
    const speed = getThinkingSpeed();
    const quotaCompact = byok
      ? 'Personal key'
      : serverStatus?.available && Number.isFinite(serverStatus.remaining)
      ? `${serverStatus.remaining}/${serverStatus.limit} left`
      : '';

    if (popoverMode === 'speed') {
      return `
        <div class="ai-codex-popover ai-menu-pop ai-speed-compact-pop" id="ai-speed-popover" role="menu" aria-label="Gemini 4 Hydrogen thinking effort">
          <div class="ai-menu-head ai-menu-head-row">
            <span>Gemini 4 Hydrogen</span>
            <span class="ai-menu-pill">Locked</span>
          </div>
          <div class="ai-menu-list" id="ai-effort-list">
            ${THINKING_MODES.map((t) => {
              const isSelected = speed === t.id;
              return `
                <button type="button" class="ai-menu-row ${isSelected ? 'is-selected' : ''}" data-pick-speed="${esc(t.id)}" role="menuitemradio" aria-checked="${isSelected ? 'true' : 'false'}">
                  <span class="ai-menu-row-main">
                    <span class="ai-menu-row-name">${esc(t.label)}</span>
                    <span class="ai-menu-row-effort">${esc(t.hint)}</span>
                  </span>
                  ${isSelected ? '<svg class="ai-opt-check" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4 6.5 11.7 12.8 4.8"/></svg>' : ''}
                </button>`;
            }).join('')}
          </div>
          <div class="ai-menu-sep"></div>
          <button type="button" class="ai-menu-row ai-menu-foot-row" id="ai-menu-open-usage">
            <span class="ai-menu-row-main">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2.5 11.2a6 6 0 1 1 11 0"/><path d="M8 8.5l2.6-2.8"/><circle cx="8" cy="9.2" r="1"/>
              </svg>
              <span class="ai-menu-row-name">View Usage</span>
            </span>
            <span class="ai-menu-foot-right">
              ${quotaCompact ? `<span class="ai-menu-row-effort">${esc(quotaCompact)}</span>` : ''}
            </span>
          </button>
        </div>`;
    }

    // popoverMode === 'settings' — Clean Codex / Antigravity surface matching Model menu
    return `
      <div class="ai-codex-popover ai-menu-pop ai-codex-settings-pop" id="ai-settings-popover">
        <div class="ai-set-head">
          <span class="ai-set-title">Settings</span>
          ${quotaCompact ? `<span class="ai-menu-pill">${esc(quotaCompact)}</span>` : ''}
        </div>
        <label class="ai-set-toggle-row" for="ai-ctx-checkbox">
          <span class="ai-set-toggle-copy">
            <strong>Study context</strong>
            <small>Question, working &amp; note section</small>
          </span>
          <span class="ai-codex-switch">
            <input type="checkbox" id="ai-ctx-checkbox" ${contextEnabled ? 'checked' : ''}>
            <span class="ai-codex-switch-track" aria-hidden="true"></span>
          </span>
        </label>
        <div class="ai-menu-sep"></div>
        <div class="ai-set-key-block">
          <div class="ai-set-field-label">Personal API key (Gemini or OpenRouter)</div>
          <div class="ai-set-key-row">
            <input type="password" id="ai-byok-input" value="${esc(byok)}" placeholder="AIza… or sk-or-…" autocomplete="off" spellcheck="false" aria-label="Google Gemini or OpenRouter API key">
            <button type="button" class="ai-set-save-btn" id="ai-byok-save">Save</button>
            ${byok ? '<button type="button" class="ai-set-rm-btn" id="ai-byok-clear" title="Remove personal key" aria-label="Remove personal key">×</button>' : ''}
          </div>
          <small class="muted" style="display:block;margin-top:5px;font-size:11px;line-height:1.35">Paid AI Studio key (<code>AIza…</code>, ~\$1–\$5 or \$300 GCP trial credit) eliminates free-tier Hydrogen 429 fallbacks. OpenRouter keys (<code>sk-or-…</code>) also work.</small>
        </div>
        ${window.StudyApp?.isStaticMode?.() ? '' : `
        <div class="ai-menu-sep"></div>
        <button type="button" class="ai-menu-row ai-menu-foot-row" id="ai-open-mcp-btn">
          <span class="ai-menu-row-main">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2" y="3" width="12" height="9" rx="1.6"/><path d="M5.5 14h5M5 6.5 6.8 8 5 9.5M8.2 9.5h2.5"/>
            </svg>
            <span class="ai-menu-row-name">Desktop MCP</span>
          </span>
          <svg class="ai-menu-chev" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6 3.5 10.5 8 6 12.5"/>
          </svg>
        </button>`}
      </div>`;
  }

  function stopInboxPoll() {
    clearTimeout(inboxPollTimer);
    inboxPollTimer = null;
  }

  function scheduleInboxPoll() {
    stopInboxPoll();
    if (!isOpen || paneTab !== 'chat' || document.hidden) return;
    if (!window.StudyCommunity?.enabled || !window.StudyCommunity?.isSignedIn?.()) return;
    inboxPollTimer = setTimeout(() => refreshInbox({ silent: true }), 10_000);
  }

  async function refreshInbox({ silent = false } = {}) {
    if (!window.StudyCommunity?.enabled || !window.StudyCommunity?.isSignedIn?.()) {
      inboxData = null;
      inboxError = '';
      if (isOpen && paneTab === 'chat') renderPane();
      return;
    }
    if (inboxLoading) return;
    inboxLoading = true;
    if (!silent && !inboxData && isOpen && paneTab === 'chat') renderPane();
    try {
      const res = await window.StudyCommunity.fetchInbox();
      if (res) {
        inboxData = res;
        inboxError = '';
        updateChatBadgeDot();
        if (res?.me?.id) {
          window.StudyChatE2EE?.ensureRegistered?.(res.me.id).catch(() => {});
        }
        if (chatView === 'anon_dm' && anonDmThreadId) {
          loadAnonDmThread(anonDmThreadId, { silent: true }).catch(() => {});
        }
      }
    } catch (err) {
      inboxError = err?.message || 'Could not load messages.';
    } finally {
      inboxLoading = false;
      if (isOpen && paneTab === 'chat') {
        const active = document.activeElement;
        const typingInSearch = active?.id === 'sc-picker-search';
        if (!typingInSearch) renderPane({ preserveChatFocus: active?.id === 'sc-chat-input' });
      }
      scheduleInboxPoll();
    }
  }

  function pendingIncomingDuelCount() {
    if (!inboxData?.duelInvites) return 0;
    return inboxData.duelInvites.filter((d) =>
      (d.direction === 'incoming' && d.status === 'pending')
      || (d.direction === 'outgoing' && d.status === 'accepted')
    ).length;
  }

  let externalPendingDuelCount = 0;

  function syncDuelBadge(incomingList) {
    if (Array.isArray(incomingList)) {
      externalPendingDuelCount = incomingList.filter((i) => i.status === 'pending').length;
    }
    updateChatBadgeDot();
  }

  const DM_SEEN_KEY = 'study-os-dm-seen-v1';
  let unreadAiCount = 0;
  let bgInboxPollTimer = null;

  function readDmSeenMap() {
    try {
      const raw = localStorage.getItem(DM_SEEN_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
      // First run: baseline at 24h ago so ancient threads don't falsely flash unread
      const init = { _baseline: Date.now() - 86_400_000 };
      localStorage.setItem(DM_SEEN_KEY, JSON.stringify(init));
      return init;
    } catch {
      return { _baseline: Date.now() - 86_400_000 };
    }
  }

  function markPeerDmSeen(peerId, latestTs = Date.now()) {
    if (!peerId) return;
    try {
      const m = readDmSeenMap();
      m[peerId] = Math.max(Number(m[peerId] || 0), Number(latestTs || Date.now()));
      localStorage.setItem(DM_SEEN_KEY, JSON.stringify(m));
    } catch {}
    updateChatBadgeDot();
  }

  function unreadDmCountForPeer(peerId) {
    const meId = inboxData?.me?.id || '';
    if (!meId || !peerId) return 0;
    const seenMap = readDmSeenMap();
    const seenTs = Math.max(Number(seenMap[peerId] || 0), Number(seenMap._baseline || 0));
    let n = 0;
    for (const m of (inboxData?.messages || [])) {
      if (m.sender === peerId && m.recipient === meId && Number(m.createdAt || 0) > seenTs) n += 1;
    }
    return n;
  }

  function totalUnreadDmCount() {
    const meId = inboxData?.me?.id || '';
    if (!meId) return 0;
    const seenMap = readDmSeenMap();
    const base = Number(seenMap._baseline || 0);
    let n = 0;
    for (const m of (inboxData?.messages || [])) {
      if (m.sender && m.sender !== meId && m.recipient === meId) {
        const seenTs = Math.max(Number(seenMap[m.sender] || 0), base);
        if (Number(m.createdAt || 0) > seenTs) n += 1;
      }
    }
    return n;
  }

  function unreadAgentNotesCount() {
    if (!inboxData) return 0;
    if (Array.isArray(inboxData.agentNotes)) {
      return inboxData.agentNotes.filter((n) => !Number(n.readAt || 0)).length;
    }
    return Number(inboxData.unreadAgentNotes || 0);
  }

  function totalChatUnreadCount() {
    const duels = Math.max(pendingIncomingDuelCount(), externalPendingDuelCount);
    return duels + totalUnreadDmCount() + unreadAgentNotesCount();
  }

  function scheduleBgInboxPoll() {
    clearTimeout(bgInboxPollTimer);
    bgInboxPollTimer = null;
    if (typeof document === 'undefined' || document.hidden) return;
    if (!window.StudyCommunity?.enabled || !window.StudyCommunity?.isSignedIn?.()) return;
    if (isOpen && paneTab === 'chat') return; // fast 10s poll already active
    bgInboxPollTimer = setTimeout(async () => {
      await refreshInbox({ silent: true });
      scheduleBgInboxPoll();
    }, 60_000);
  }

  function updateChatBadgeDot() {
    const chatUnread = totalChatUnreadCount();
    const aiUnread = unreadAiCount;
    const totalUnread = chatUnread + aiUnread;
    const fmt = (n) => (n > 9 ? '9+' : String(n));

    const dot = document.getElementById('hdr-chat-dot');
    if (dot) {
      dot.hidden = !(chatUnread > 0 || inboxData?.canChat);
      dot.classList.toggle('is-urgent', chatUnread > 0);
      dot.classList.toggle('has-count', chatUnread > 0);
      dot.textContent = chatUnread > 0 ? fmt(chatUnread) : '';
    }
    const hdrAlDot = document.getElementById('hdr-al-dot');
    if (hdrAlDot) {
      hdrAlDot.hidden = aiUnread <= 0;
      hdrAlDot.textContent = aiUnread > 0 ? fmt(aiUnread) : '';
    }
    const runAlDot = document.getElementById('run-al-dot');
    if (runAlDot) {
      runAlDot.hidden = totalUnread <= 0;
      runAlDot.textContent = totalUnread > 0 ? fmt(totalUnread) : '';
    }
  }

  function formatRelativeShort(ts, nowTs = Date.now()) {
    const t = Number(ts || 0);
    if (!t) return '';
    const sec = Math.max(0, Math.floor((nowTs - t) / 1000));
    if (sec < 60) return 'now';
    if (sec < 3600) return `${Math.floor(sec / 60)}m`;
    if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
    if (sec < 86400 * 7) return `${Math.floor(sec / 86400)}d`;
    return `${Math.max(1, Math.floor(sec / (86400 * 7)))}w`;
  }

  function duelStatusMeta(status) {
    const map = {
      pending: { label: 'Pending', cls: 'is-pending' },
      accepted: { label: 'Accepted', cls: 'is-accepted' },
      started: { label: 'Played', cls: 'is-started' },
      declined: { label: 'Declined', cls: 'is-declined' },
      cancelled: { label: 'Cancelled', cls: 'is-cancelled' },
      expired: { label: 'Expired', cls: 'is-expired' },
    };
    return map[status] || { label: String(status || 'Expired'), cls: 'is-expired' };
  }

  function formatContactPresence(contact, nowTs = Date.now()) {
    const mode = contact?.mode || null;
    const rawAct = String(contact?.activity || '').trim();
    if (mode === 'working') {
      return {
        text: rawAct ? `Studying · ${rawAct}` : 'Studying now',
        short: rawAct ? `Studying · ${rawAct}` : 'Studying now',
        isLive: true,
        isBreak: false,
      };
    }
    if (mode === 'break') {
      return {
        text: 'On break',
        short: 'On break',
        isLive: true,
        isBreak: true,
      };
    }
    const lastTs = Number(contact?.last_active_at ?? contact?.lastActiveAt ?? 0);
    if (lastTs > 0) {
      const rel = window.StudyCommunity?.formatLastActive?.(lastTs, nowTs)
        || (() => {
          const s = formatRelativeShort(lastTs, nowTs);
          return s === 'now' ? 'just now' : (s ? `${s} ago` : '');
        })();
      if (rel) {
        return {
          text: `Active ${rel}`,
          short: `Active ${rel}`,
          isLive: false,
          isBreak: false,
        };
      }
    }
    return { text: 'Offline', short: '', isLive: false, isBreak: false };
  }

  function buildDirectThreads(data) {
    const meId = data?.me?.id || '';
    const contactsMap = new Map((data?.contacts || []).map((c) => [c.id, c]));
    const threads = new Map();
    const ensureThread = (peerId, fallbackName = 'Student', fallbackAvatar = '') => {
      if (!peerId || peerId === meId) return null;
      let t = threads.get(peerId);
      if (!t) {
        const c = contactsMap.get(peerId);
        t = {
          peerId,
          name: c?.nickname || fallbackName || 'Student',
          avatar: c?.avatar || fallbackAvatar || '',
          school: c?.school || '',
          mode: c?.mode || null,
          activity: c?.activity || '',
          lastActiveAt: Number(c?.last_active_at || 0),
          lastTs: 0,
          preview: '',
          pendingDuels: 0,
          shareCount: 0,
        };
        threads.set(peerId, t);
      }
      return t;
    };

    for (const m of (data?.messages || [])) {
      const peerId = m.sender === meId ? m.recipient : m.sender;
      const peerName = m.sender === meId ? m.recipientName : m.senderName;
      const peerAvatar = m.sender === meId ? m.recipientAvatar : m.senderAvatar;
      const t = ensureThread(peerId, peerName, peerAvatar);
      if (!t) continue;
      const parsed = window.StudyCommunity?.parseMessageDisplay?.(m.message) || { cleanText: m.message, share: null };
      if (parsed.share) t.shareCount += 1;
      const ts = Number(m.createdAt || 0);
      if (ts >= t.lastTs) {
        t.lastTs = ts;
        const prefix = m.sender === meId ? 'You: ' : '';
        t.preview = parsed.share
          ? `${prefix}${parsed.share.isPod ? 'Pod: ' : 'Shared: '}${parsed.cleanText.replace(/^(?:📚\s*)?(?:Shared playlist|Study Together invite)\s*:\s*/i, '') || 'Shared task'}`
          : `${prefix}${formatChatPreviewSnippet(parsed.cleanText, 72)}`;
      }
    }

    for (const d of (data?.duelInvites || [])) {
      const t = ensureThread(d.peerId, d.peerName, d.peerAvatar);
      if (!t) continue;
      if ((d.direction === 'incoming' && d.status === 'pending') || (d.direction === 'outgoing' && d.status === 'accepted')) {
        t.pendingDuels += 1;
      }
      const ts = Number(d.updatedAt || d.createdAt || 0);
      if (ts >= t.lastTs) {
        t.lastTs = ts;
        const sm = duelStatusMeta(d.status);
        const isAsyncDuel = Boolean(d.isAsync && d.roomCode);
        t.preview = `${isAsyncDuel ? 'Async Duel' : 'Duel'}: ${Object.hasOwn(DUEL_SUBJ_LABELS, d.subject) ? DUEL_SUBJ_LABELS[d.subject] : 'Mixed BI'} · ${sm.label}`;
      }
    }

    return [...threads.values()].sort((a, b) => (b.pendingDuels - a.pendingDuels) || (b.lastTs - a.lastTs));
  }

  function buildPeerTimeline(data, peerId) {
    const meId = data?.me?.id || '';
    const events = [];
    for (const m of (data?.messages || [])) {
      if ((m.sender === meId && m.recipient === peerId) || (m.sender === peerId && m.recipient === meId)) {
        events.push({
          kind: 'msg',
          ts: Number(m.createdAt || 0),
          fromMe: m.sender === meId,
          data: m,
        });
      }
    }
    for (const d of (data?.duelInvites || [])) {
      if (d.peerId === peerId) {
        events.push({
          kind: 'duel',
          ts: Number(d.createdAt || d.updatedAt || 0),
          fromMe: d.direction === 'outgoing',
          data: d,
        });
      }
    }
    events.sort((a, b) => a.ts - b.ts);
    return events;
  }

  function renderTopTabbarHtml(side) {
    const chatUnread = totalChatUnreadCount();
    const aiUnread = unreadAiCount;
    const dockSvg = side === 'right'
      ? '<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M6.2 2.5v11M3.8 6.5h1M3.8 9h1"/>'
      : '<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M9.8 2.5v11M11.2 6.5h1M11.2 9h1"/>';
    return `
      <header class="ai-codex-tabbar">
        <div class="ai-codex-tabs" role="tablist" aria-label="Side panel">
          <button type="button" class="ai-codex-tab ${paneTab === 'ai' ? 'is-active' : 'is-inactive'}" data-pane-tab="ai" role="tab" aria-selected="${paneTab === 'ai'}">
            <img class="adamlite-tab-img" src="${AVATAR_SRC}" alt="" width="16" height="16">
            <span>Adamlite</span>
            ${aiUnread > 0 ? `<span class="sc-tab-badge">${aiUnread > 9 ? '9+' : aiUnread}</span>` : ''}
          </button>
          <button type="button" class="ai-codex-tab ${paneTab === 'chat' ? 'is-active' : 'is-inactive'}" data-pane-tab="chat" role="tab" aria-selected="${paneTab === 'chat'}">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
            </svg>
            <span>Chat</span>
            ${chatUnread > 0 ? `<span class="sc-tab-badge">${chatUnread > 9 ? '9+' : chatUnread}</span>` : ''}
          </button>
        </div>
        <div class="ai-codex-tab-actions">
          ${paneTab === 'chat' && isChatSplitEligible() ? `
          <button type="button" class="ai-codex-icon-btn sc-split-toggle-btn${isChatSplitActive() ? ' is-active' : ''}" id="sc-split-toggle" title="${isChatSplitActive() ? 'Switch to compact single-column side panel' : 'Expand to 2-pane split chat'}" aria-label="${isChatSplitActive() ? 'Compact chat panel' : 'Expand split chat'}">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              ${isChatSplitActive()
                ? '<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M9.5 6 7 8l2.5 2"/>'
                : '<rect x="1.8" y="2.5" width="12.4" height="11" rx="2"/><path d="M6.4 2.5v11"/>'}
            </svg>
          </button>` : ''}
          <button type="button" class="ai-codex-icon-btn ai-dock-flip-btn" id="ai-dock-flip" title="Move panel to ${side === 'right' ? 'left' : 'right'} side" aria-label="Move panel to ${side === 'right' ? 'left' : 'right'} side">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              ${dockSvg}
            </svg>
          </button>
          <button type="button" class="ai-codex-icon-btn" id="ai-tutor-close" title="Close panel (Esc)" aria-label="Close panel">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8"/>
            </svg>
          </button>
        </div>
      </header>`;
  }

  const ANON_ICON_BY_ANIMAL = {
    owl: '🦉', fox: '🦊', lynx: '🐱', wolf: '🐺', hawk: '🦅', bear: '🐻',
    otter: '🦦', raven: '🐦', deer: '🦌', orca: '🐋', seal: '🦭', moose: '🫎',
    puffin: '🐧', panda: '🐼', falcon: '🪶', husky: '🐺',
  };

  function anonAvatarBadgeHtml(handle, color = '#4338ca', size = 26) {
    const word = String(handle || '').toLowerCase().match(/\banon\s+([a-z]+)/)?.[1] || '';
    const emoji = ANON_ICON_BY_ANIMAL[word] || '🎭';
    const bg = /^#[0-9a-f]{3,8}$/i.test(String(color || '')) ? color : '#4338ca';
    return `<span class="sc-anon-avatar" style="background:${esc(bg)};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.52)}px" aria-hidden="true">${emoji}</span>`;
  }

  function formatFileBytes(bytes) {
    const n = Math.max(0, Number(bytes || 0));
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  const DISCORD_EMOJIS = [
    // Smileys
    { e: '😂', s: 'joy', c: 'smileys', k: 'laugh lol haha crying' },
    { e: '😭', s: 'sob', c: 'smileys', k: 'cry cooked pain sad' },
    { e: '💀', s: 'skull', c: 'smileys', k: 'dead cooked ded bruh' },
    { e: '🔥', s: 'fire', c: 'reactions', k: 'lit hot streak cook' },
    { e: '❤️', s: 'heart', c: 'hearts', k: 'love red' },
    { e: '😎', s: 'sunglasses', c: 'smileys', k: 'cool vibe chad' },
    { e: '🤓', s: 'nerd', c: 'smileys', k: 'study smart glasses geek' },
    { e: '🤯', s: 'mind_blown', c: 'smileys', k: 'shocked brain explode' },
    { e: '🫡', s: 'salute', c: 'smileys', k: 'respect yes sir gg' },
    { e: '🥹', s: 'holding_back_tears', c: 'smileys', k: 'cute emotional proud' },
    { e: '😅', s: 'sweat_smile', c: 'smileys', k: 'nervous relief exam' },
    { e: '🤣', s: 'rofl', c: 'smileys', k: 'laughing floor lmao' },
    { e: '😊', s: 'blush', c: 'smileys', k: 'happy smile warm' },
    { e: '😏', s: 'smirk', c: 'smileys', k: 'cheeky smug sly' },
    { e: '😈', s: 'smiling_imp', c: 'smileys', k: 'cheeky devil evil' },
    { e: '🤔', s: 'thinking', c: 'smileys', k: 'hmm think study question' },
    { e: '🤨', s: 'raised_eyebrow', c: 'smileys', k: 'sus rock doubt what' },
    { e: '😐', s: 'neutral_face', c: 'smileys', k: 'bruh stare blank' },
    { e: '🫠', s: 'melting_face', c: 'smileys', k: 'cooked tired exam melt' },
    { e: '😮‍💨', s: 'exhale', c: 'smileys', k: 'phew tired sigh relief' },
    { e: '😴', s: 'sleeping', c: 'smileys', k: 'sleep tired late night' },
    { e: '🥱', s: 'yawn', c: 'smileys', k: 'bored tired sleepy' },
    { e: '😵‍💫', s: 'dizzy', c: 'smileys', k: 'confused math overload' },
    { e: '🤡', s: 'clown', c: 'smileys', k: 'fool cooked meme' },
    { e: '🥶', s: 'cold_face', c: 'smileys', k: 'ice cold clutch' },
    { e: '😤', s: 'triumph', c: 'smileys', k: 'grind locked in focus' },
    { e: '🥳', s: 'partying_face', c: 'smileys', k: 'party win celebrate grade' },
    { e: '🤩', s: 'star_struck', c: 'smileys', k: 'wow hype amazing' },
    { e: '😬', s: 'grimacing', c: 'smileys', k: 'awkward yikes oof' },
    { e: '🫣', s: 'peeking', c: 'smileys', k: 'nervous shy grade check' },
    { e: '😱', s: 'scream', c: 'smileys', k: 'panic exam shocked' },
    { e: '🙃', s: 'upside_down', c: 'smileys', k: 'fine sarcasm pain' },
    // Study / Exam
    { e: '📚', s: 'books', c: 'study', k: 'study read notes exam' },
    { e: '🧠', s: 'brain', c: 'study', k: 'smart big brain genius' },
    { e: '📝', s: 'memo', c: 'study', k: 'notes write exam paper' },
    { e: '💯', s: '100', c: 'study', k: 'perfect full score a' },
    { e: '🎓', s: 'grad', c: 'study', k: 'university degree bi' },
    { e: '☕', s: 'coffee', c: 'study', k: 'caffeine morning night grind' },
    { e: '💻', s: 'laptop', c: 'study', k: 'code wiseflow work' },
    { e: '📐', s: 'math', c: 'study', k: 'geometry calculus stats' },
    { e: '📊', s: 'chart', c: 'study', k: 'econ finance graph data' },
    { e: '⏰', s: 'alarm', c: 'study', k: 'timer deadline morning' },
    { e: '🎯', s: 'dart', c: 'study', k: 'target focus accurate' },
    { e: '💡', s: 'bulb', c: 'study', k: 'idea insight aha' },
    { e: '⚡', s: 'zap', c: 'study', k: 'fast speed sprint duel' },
    { e: '🏆', s: 'trophy', c: 'study', k: 'win champion rank 1' },
    { e: '👑', s: 'crown', c: 'study', k: 'king queen goat rank 1' },
    { e: '🚀', s: 'rocket', c: 'study', k: 'launch hype fast moon' },
    { e: '📖', s: 'book', c: 'study', k: 'reference textbook read' },
    { e: '🧪', s: 'test_tube', c: 'study', k: 'science experiment lab' },
    { e: '🧮', s: 'abacus', c: 'study', k: 'accounting calc math' },
    { e: '📌', s: 'pin', c: 'study', k: 'important remember' },
    { e: '✅', s: 'check', c: 'study', k: 'done correct pass' },
    { e: '❌', s: 'x', c: 'study', k: 'wrong fail miss' },
    { e: '⚔️', s: 'swords', c: 'study', k: 'duel 1v1 battle' },
    { e: '🔒', s: 'lock', c: 'study', k: 'locked in focus e2ee' },
    // Reactions & Memes
    { e: '👀', s: 'eyes', c: 'reactions', k: 'look watching sus tea' },
    { e: '🍳', s: 'cooked', c: 'reactions', k: 'cooking let him cook' },
    { e: '🐐', s: 'goat', c: 'reactions', k: 'greatest legend' },
    { e: '🎉', s: 'tada', c: 'reactions', k: 'confetti celebrate win' },
    { e: '✨', s: 'sparkles', c: 'reactions', k: 'magic clean nice' },
    { e: '💥', s: 'boom', c: 'reactions', k: 'explode impact' },
    { e: '🚩', s: 'red_flag', c: 'reactions', k: 'warning trap distractor' },
    { e: '💎', s: 'gem', c: 'reactions', k: 'gold rare tip' },
    { e: '🧊', s: 'ice', c: 'reactions', k: 'cold chill clutch' },
    { e: '🗿', s: 'moai', c: 'reactions', k: 'bruh stone face chad' },
    { e: '🍿', s: 'popcorn', c: 'reactions', k: 'drama watching' },
    { e: '🎭', s: 'anon', c: 'reactions', k: 'anonymous mask secret' },
    { e: '🚨', s: 'siren', c: 'reactions', k: 'alert exam urgent' },
    { e: '💤', s: 'zzz', c: 'reactions', k: 'sleep tired nap' },
    { e: '🔊', s: 'loud', c: 'reactions', k: 'facts true preach' },
    { e: '📈', s: 'stonks', c: 'reactions', k: 'up growth elo win' },
    { e: '📉', s: 'down', c: 'reactions', k: 'drop cooked rip' },
    { e: '⚰️', s: 'coffin', c: 'reactions', k: 'rip dead exam' },
    // Gestures
    { e: '🙏', s: 'pray', c: 'gestures', k: 'please thanks hope exam' },
    { e: '👏', s: 'clap', c: 'gestures', k: 'applause bravo gg' },
    { e: '👍', s: 'thumbsup', c: 'gestures', k: 'yes ok nice good' },
    { e: '👎', s: 'thumbsdown', c: 'gestures', k: 'no bad' },
    { e: '🤝', s: 'handshake', c: 'gestures', k: 'deal respect agree gg' },
    { e: '💪', s: 'muscle', c: 'gestures', k: 'strong grind gym lock in' },
    { e: '🙌', s: 'raised_hands', c: 'gestures', k: 'hype praise win' },
    { e: '✌️', s: 'v', c: 'gestures', k: 'peace bye chill' },
    { e: '👋', s: 'wave', c: 'gestures', k: 'hi hello hey' },
    { e: '🫶', s: 'heart_hands', c: 'gestures', k: 'love thanks appreciate' },
    { e: '🤌', s: 'pinched_fingers', c: 'gestures', k: 'chefs kiss perfect' },
    { e: '☝️', s: 'point_up', c: 'gestures', k: 'actually nerd fact' },
    { e: '🤞', s: 'crossed_fingers', c: 'gestures', k: 'luck hope exam grade' },
    { e: '🤦', s: 'facepalm', c: 'gestures', k: 'bruh dumb mistake' },
    { e: '🤷', s: 'shrug', c: 'gestures', k: 'idk dunno whatever' },
    { e: '✊', s: 'fist', c: 'gestures', k: 'solidarity power' },
    // Hearts
    { e: '💚', s: 'green_heart', c: 'hearts', k: 'studyos emerald love' },
    { e: '💜', s: 'purple_heart', c: 'hearts', k: 'anon love violet' },
    { e: '💙', s: 'blue_heart', c: 'hearts', k: 'blue love' },
    { e: '🧡', s: 'orange_heart', c: 'hearts', k: 'orange love' },
    { e: '🖤', s: 'black_heart', c: 'hearts', k: 'dark love' },
    { e: '🤍', s: 'white_heart', c: 'hearts', k: 'pure love' },
    { e: '💔', s: 'broken_heart', c: 'hearts', k: 'pain sad fail' },
    { e: '❤️‍🔥', s: 'heart_on_fire', c: 'hearts', k: 'passion hype love' },
    { e: '⭐', s: 'star', c: 'hearts', k: 'fav gold bookmark' },
    { e: '🌟', s: 'glowing_star', c: 'hearts', k: 'shine amazing' },
    // Animals & Food
    { e: '🦉', s: 'owl', c: 'animals', k: 'night study anon' },
    { e: '🦊', s: 'fox', c: 'animals', k: 'clever anon' },
    { e: '🐺', s: 'wolf', c: 'animals', k: 'grind alpha anon' },
    { e: '🐱', s: 'cat', c: 'animals', k: 'cute kitty' },
    { e: '🐶', s: 'dog', c: 'animals', k: 'dawg good boy' },
    { e: '🐸', s: 'frog', c: 'animals', k: 'pepe tea meme' },
    { e: '🦅', s: 'eagle', c: 'animals', k: 'hawk fly' },
    { e: '🐧', s: 'penguin', c: 'animals', k: 'cute chill' },
    { e: '🍕', s: 'pizza', c: 'animals', k: 'food break dinner' },
    { e: '🍔', s: 'burger', c: 'animals', k: 'food break lunch' },
    { e: '🍜', s: 'ramen', c: 'animals', k: 'noodles late night student' },
    { e: ' energy', s: 'redbull', c: 'animals', k: 'monster caffeine drink' },
  ].map((item) => item.e === ' energy' ? { e: '🥤', s: 'energy', c: 'animals', k: 'redbull monster caffeine drink' } : item);

  const EMOJI_CATS = [
    { id: 'recent', ico: '🕒', label: 'Recent', grp: -1 },
    { id: 'smileys', ico: '😀', label: 'Smileys', grp: 0 },
    { id: 'people', ico: '👋', label: 'People', grp: 1 },
    { id: 'animals', ico: '🐶', label: 'Animals', grp: 2 },
    { id: 'food', ico: '🍕', label: 'Food', grp: 3 },
    { id: 'travel', ico: '✈️', label: 'Travel', grp: 4 },
    { id: 'activities', ico: '⚽', label: 'Activity', grp: 5 },
    { id: 'objects', ico: '💡', label: 'Objects', grp: 6 },
    { id: 'symbols', ico: '❤️', label: 'Symbols', grp: 7 },
    { id: 'flags', ico: '🏳️', label: 'Flags', grp: 8 },
  ];

  const EMOJI_TONE_SWATCHES = [
    { idx: 0, label: 'Default', icon: '👋' },
    { idx: 1, label: 'Light', icon: '👋🏻' },
    { idx: 2, label: 'Medium-Light', icon: '👋🏼' },
    { idx: 3, label: 'Medium', icon: '👋🏽' },
    { idx: 4, label: 'Medium-Dark', icon: '👋🏾' },
    { idx: 5, label: 'Dark', icon: '👋🏿' },
  ];

  const GIF_CATS = [
    { id: 'favs', label: '⭐ Favs' },
    { id: 'trending', label: '🔥 Trending' },
    { id: 'druski', label: '😂 Druski' },
    { id: 'speed', label: '⚡ Speed' },
    { id: 'study', label: '📚 Study' },
    { id: 'hype', label: '🏆 W / Hype' },
    { id: 'cooked', label: '💀 Cooked' },
    { id: 'lol', label: '😭 LOL' },
    { id: 'respect', label: '🫡 GG' },
  ];

  const FALLBACK_EMOJI_ENTRIES = DISCORD_EMOJIS.map((it) => {
    const grpMap = { smileys: 0, gestures: 1, animals: 2, study: 6, reactions: 7, hearts: 7 };
    return {
      e: it.e,
      g: grpMap[it.c] ?? 0,
      s: it.s,
      k: `${it.s.replace(/_/g, ' ')} ${it.k || ''}`.trim().toLowerCase(),
      skins: null,
    };
  });

  function getActiveEmojiCatalog() {
    return fullEmojiCatalog || FALLBACK_EMOJI_ENTRIES;
  }

  function applyEmojiSkinTone(entry) {
    if (!entry) return '';
    if (chatEmojiTone >= 1 && chatEmojiTone <= 5 && Array.isArray(entry.skins) && entry.skins[chatEmojiTone - 1]) {
      return entry.skins[chatEmojiTone - 1];
    }
    return entry.e;
  }

  async function ensureFullEmojiCatalog() {
    if (fullEmojiCatalog) return fullEmojiCatalog;
    if (fullEmojiPromise) return fullEmojiPromise;
    fullEmojiPromise = (async () => {
      try {
        const res = await fetch('./vendor/emojis.json', { cache: 'force-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const rows = Array.isArray(json?.e) ? json.e : [];
        if (rows.length >= 500) {
          fullEmojiCatalog = rows.map((r) => ({
            e: String(r[0] || ''),
            g: Number(r[1] || 0),
            s: String(r[2] || ''),
            k: `${String(r[2] || '').replace(/_/g, ' ')} ${String(r[3] || '')}`.trim().toLowerCase(),
            skins: Array.isArray(r[4]) && r[4].length === 5 ? r[4] : null,
          })).filter((x) => x.e);
          if (isOpen && paneTab === 'chat' && chatMediaTab === 'emoji') {
            patchEmojiScrollDom();
          }
        }
      } catch {
        // Keep built-in fallback cleanly if offline/missing
      } finally {
        fullEmojiPromise = null;
      }
      return getActiveEmojiCatalog();
    })();
    return fullEmojiPromise;
  }

  function prefetchChatMedia() {
    ensureFullEmojiCatalog().catch(() => {});
    if (chatMediaPrefetched) return;
    if (!window.StudyCommunity?.isSignedIn?.()) return;
    chatMediaPrefetched = true;
    loadChatGifs({ q: '', category: 'trending', page: 1, silent: true }).catch(() => {
      chatMediaPrefetched = false;
    });
  }

  const QUICK_REACT_EMOJIS = ['😂', '🔥', '❤️'];

  function loadFavGifs() {
    try {
      const raw = JSON.parse(localStorage.getItem(CHAT_FAV_GIFS_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((g) => g && g.url) : [];
    } catch { return []; }
  }

  function toggleFavGif(gif) {
    if (!gif?.url) return false;
    const list = loadFavGifs();
    const idx = list.findIndex((g) => g.url === gif.url);
    let saved = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.unshift({
        id: gif.id || gif.url,
        title: String(gif.title || 'GIF').slice(0, 64),
        url: gif.url,
        previewUrl: gif.previewUrl || gif.url,
      });
      saved = true;
    }
    try { localStorage.setItem(CHAT_FAV_GIFS_KEY, JSON.stringify(list.slice(0, 48))); } catch {}
    return saved;
  }

  function loadRecentEmojis() {
    try {
      const raw = JSON.parse(localStorage.getItem(CHAT_RECENT_EMOJIS_KEY) || '[]');
      if (Array.isArray(raw) && raw.length) return raw.slice(0, 24);
    } catch {}
    return ['😂', '🔥', '💀', '😭', '❤️', '🫡', '🤯', '💯', '🤓', '🙏', '👀', '📚', '☕', '👑', '🤝', '✨'];
  }

  function rememberEmoji(emoji) {
    if (!emoji) return;
    const list = loadRecentEmojis().filter((e) => e !== emoji);
    list.unshift(emoji);
    try { localStorage.setItem(CHAT_RECENT_EMOJIS_KEY, JSON.stringify(list.slice(0, 24))); } catch {}
  }

  function sanitizeGifUrl(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!/^https:\/\//i.test(u) || u.length > 500) return '';
    try {
      const parsed = new URL(u);
      const host = parsed.hostname.toLowerCase();
      const allowedHost = host === 'media.giphy.com'
        || /^media\d\.giphy\.com$/.test(host)
        || host === 'i.giphy.com'
        || host === 'static.klipy.com'
        || host.endsWith('.klipy.com')
        || host === 'cdn.7tv.app'
        || host === 'media.tenor.com'
        || host === 'c.tenor.com'
        || host === 'media1.tenor.com';
      if (!allowedHost) return '';
      if (!/\.(?:gif|webp|png|jpg|jpeg)(?:\?.*)?$/i.test(parsed.pathname) && !host.includes('giphy.com') && !host.includes('klipy.com') && !host.includes('tenor.com') && host !== 'cdn.7tv.app') {
        return '';
      }
      return parsed.href;
    } catch {
      return '';
    }
  }

  function extractMessageGifs(rawText) {
    const gifs = [];
    let text = String(rawText || '');
    // Format 1: [gif:https://...|Title]
    text = text.replace(/\[gif:(https:\/\/[^\s\]|]+)(?:\|([^\]]{0,80}))?\]/gi, (_m, u, title) => {
      const safe = sanitizeGifUrl(u);
      if (safe) {
        gifs.push({ url: safe, title: String(title || 'GIF').trim() || 'GIF' });
        return '';
      }
      return _m;
    });
    // Format 2: Bare pasted trusted GIF URL
    text = text.replace(/\b(https:\/\/(?:media\d?\.giphy\.com|i\.giphy\.com|static\.klipy\.com|cdn\.7tv\.app|media1?\.tenor\.com|c\.tenor\.com)\/[^\s<>"']+\.(?:gif|webp)(?:\?[^\s<>"']*)?)/gi, (u) => {
      const safe = sanitizeGifUrl(u);
      if (safe) {
        gifs.push({ url: safe, title: 'GIF' });
        return '';
      }
      return u;
    });
    return { text: text.trim(), gifs };
  }

  function isJumbojiText(text) {
    const s = String(text || '').trim();
    if (!s || s.length > 24) return false;
    const stripped = s.replace(/\s+/g, '');
    if (!stripped) return false;
    // Strip pictographic emoji sequences; if nothing left and 1..3 clusters -> Jumboji!
    const withoutEmoji = stripped.replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]/gu, '');
    if (withoutEmoji.length > 0) return false;
    const segs = typeof Intl !== 'undefined' && Intl.Segmenter
      ? [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(stripped)]
      : [...stripped];
    return segs.length >= 1 && segs.length <= 3;
  }

  function formatDiscordClock(ts) {
    const n = Number(ts || 0);
    if (!n) return '';
    try {
      const d = new Date(n);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch { return ''; }
  }

  function formatDiscordTimestamp(ts, nowTs = Date.now()) {
    const n = Number(ts || 0);
    if (!n) return '';
    const diffMs = Math.max(0, nowTs - n);
    if (diffMs < 45_000) return 'Just now';
    const d = new Date(n);
    const cur = new Date(nowTs);
    const sameDay = d.getFullYear() === cur.getFullYear() && d.getMonth() === cur.getMonth() && d.getDate() === cur.getDate();
    const hm = formatDiscordClock(n);
    if (sameDay) return `Today at ${hm}`;
    const yest = new Date(nowTs - 86_400_000);
    const isYest = d.getFullYear() === yest.getFullYear() && d.getMonth() === yest.getMonth() && d.getDate() === yest.getDate();
    if (isYest) return `Yesterday at ${hm}`;
    return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${hm}`;
  }

  function formatDiscordDayDivider(ts, nowTs = Date.now()) {
    const n = Number(ts || 0);
    if (!n) return '';
    const d = new Date(n);
    const cur = new Date(nowTs);
    if (d.getFullYear() === cur.getFullYear() && d.getMonth() === cur.getMonth() && d.getDate() === cur.getDate()) return 'Today';
    const yest = new Date(nowTs - 86_400_000);
    if (d.getFullYear() === yest.getFullYear() && d.getMonth() === yest.getMonth() && d.getDate() === yest.getDate()) return 'Yesterday';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function dayBucketKey(ts) {
    const d = new Date(Number(ts || 0));
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  }

  function parseInlineDmReply(raw) {
    const s = String(raw || '');
    const m = s.match(/^>\s*([^:\n]{1,36}):\s*([^\n]{1,120})\n([\s\S]*)$/);
    if (!m) return { quoteAuthor: '', quoteText: '', body: s };
    return { quoteAuthor: m[1].trim(), quoteText: m[2].trim(), body: m[3].trim() };
  }

  function formatChatPreviewSnippet(raw, maxLen = 70) {
    let s = parseInlineDmReply(raw).body;
    s = String(s || '').replace(/\[gif:https:\/\/[^\s\]|]+(?:\|([^\]]{0,80}))?\]/gi, (_m, title) => {
      const clean = String(title || '').trim();
      return clean && clean.toLowerCase() !== 'gif' ? `🎞️ ${clean}` : '🎞️ GIF';
    });
    s = s.replace(/\bhttps:\/\/(?:media\d?\.giphy\.com|i\.giphy\.com|static\.klipy\.com|cdn\.7tv\.app|media1?\.tenor\.com|c\.tenor\.com)\/[^\s<>"']+/gi, '🎞️ GIF');
    return s.replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }

  function renderChatTextWithMentions(raw) {
    let safe = esc(String(raw || ''));
    // Discord inline code first (protect inner tokens)
    const codeTokens = [];
    safe = safe.replace(/`([^`\n]{1,160})`/g, (_m, code) => {
      const idx = codeTokens.push(`<code class="sc-inline-code">${code}</code>`) - 1;
      return `\u0000CODE${idx}\u0000`;
    });
    // Discord spoilers ||text||
    safe = safe.replace(/\|\|([^|\n]{1,220})\|\|/g, '<span class="sc-spoiler" role="button" tabindex="0" title="Click to reveal spoiler">$1</span>');
    // Discord bold, italic, strikethrough
    safe = safe.replace(/\*\*([^*\n]{1,300})\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/~~([^~\n]{1,220})~~/g, '<del>$1</del>');
    safe = safe.replace(/(^|[\s(])\*([^*\n]{1,220})\*(?=[\s).,!?]|$)/g, '$1<em>$2</em>');
    // @mentions
    safe = safe.replace(/(^|\s)(@(?:Anon\s+[A-Za-z]+\s+#\d{3}|[A-Za-z0-9_ÆØÅæøå.-]{2,24}))/g, '$1<span class="sc-mention-chip">$2</span>');
    // Restore inline code
    safe = safe.replace(/\u0000CODE(\d+)\u0000/g, (_m, i) => codeTokens[Number(i)] || '');
    return safe;
  }

  function renderDiscordBodyHtml(rawText) {
    const { text, gifs } = extractMessageGifs(rawText);
    const favSet = new Set(loadFavGifs().map((g) => g.url));
    const parts = [];
    if (text) {
      if (isJumbojiText(text)) {
        parts.push(`<div class="sc-dc-text sc-jumboji">${esc(text)}</div>`);
      } else {
        parts.push(`<div class="sc-dc-text">${renderChatTextWithMentions(text)}</div>`);
      }
    }
    for (const g of gifs) {
      const isFav = favSet.has(g.url);
      parts.push(`<div class="sc-gif-card">`
        + `<img class="sc-gif-img" src="${esc(g.url)}" alt="${esc(g.title)}" loading="lazy" decoding="async">`
        + `<span class="sc-gif-badge">GIF</span>`
        + `<button type="button" class="sc-gif-fav-btn${isFav ? ' is-fav' : ''}" data-sc-fav-gif-url="${esc(g.url)}" data-sc-fav-gif-title="${esc(g.title)}" title="${isFav ? 'Remove from Favorite GIFs' : 'Save to Favorite GIFs'}" aria-label="Favorite GIF">${isFav ? '★' : '☆'}</button>`
        + `</div>`);
    }
    return parts.join('');
  }

  function renderTelegramBubbleRow({
    rawText = '',
    clockLabel = '',
    fullTimeLabel = '',
    isMine = false,
    isGrouped = false,
    isAnon = false,
    isEncrypted = false,
    replyHtml = '',
    attHtml = '',
    roomCode = '',
    reactHtml = '',
    quickReacts = '',
    msgId = '',
    replyAuthor = '',
    replyAnon = false,
    replySnip = '',
    anonColor = '',
  }) {
    const { text, gifs } = extractMessageGifs(rawText);
    const favSet = new Set(loadFavGifs().map((g) => g.url));
    const hasText = Boolean(text);
    const hasGifs = gifs.length > 0;
    const isJumbo = hasText && !hasGifs && !attHtml && !replyHtml && !roomCode && isJumbojiText(text);
    const isMediaOnly = !hasText && hasGifs && !attHtml && !replyHtml && !roomCode;
    const lockPrefix = isEncrypted ? '<span class="sc-tg-lock" title="End-to-end encrypted">🔒</span>' : '';
    const timeStampHtml = `<time class="sc-tg-time" title="${esc(fullTimeLabel || clockLabel)}">${lockPrefix}${esc(clockLabel)}</time>`;

    let innerHtml = '';
    if (isJumbo) {
      innerHtml = `<div class="sc-tg-jumbo-wrap"><div class="sc-dc-text sc-jumboji">${esc(text)}</div>${timeStampHtml}</div>`;
    } else if (isMediaOnly) {
      const gifHtml = gifs.map((g, idx) => {
        const isFav = favSet.has(g.url);
        return `<div class="sc-gif-card sc-tg-gif-card">`
          + `<img class="sc-gif-img" src="${esc(g.url)}" alt="${esc(g.title)}" loading="lazy" decoding="async">`
          + `<span class="sc-gif-badge">GIF</span>`
          + (idx === gifs.length - 1 ? `<span class="sc-tg-media-time" title="${esc(fullTimeLabel || clockLabel)}">${lockPrefix}${esc(clockLabel)}</span>` : '')
          + `<button type="button" class="sc-gif-fav-btn${isFav ? ' is-fav' : ''}" data-sc-fav-gif-url="${esc(g.url)}" data-sc-fav-gif-title="${esc(g.title)}" title="${isFav ? 'Remove from Favorite GIFs' : 'Save to Favorite GIFs'}" aria-label="Favorite GIF">${isFav ? '★' : '☆'}</button>`
          + `</div>`;
      }).join('');
      innerHtml = `<div class="sc-tg-media-stack">${gifHtml}</div>`;
    } else {
      const gifsHtml = gifs.map((g) => {
        const isFav = favSet.has(g.url);
        return `<div class="sc-gif-card sc-tg-inline-gif">`
          + `<img class="sc-gif-img" src="${esc(g.url)}" alt="${esc(g.title)}" loading="lazy" decoding="async">`
          + `<span class="sc-gif-badge">GIF</span>`
          + `<button type="button" class="sc-gif-fav-btn${isFav ? ' is-fav' : ''}" data-sc-fav-gif-url="${esc(g.url)}" data-sc-fav-gif-title="${esc(g.title)}" title="${isFav ? 'Remove from Favorite GIFs' : 'Save to Favorite GIFs'}" aria-label="Favorite GIF">${isFav ? '★' : '☆'}</button>`
          + `</div>`;
      }).join('');
      const roomHtml = roomCode
        ? `<div class="sc-share-chip"><button type="button" class="primary-btn sc-join-room-btn" data-sc-room="${esc(roomCode)}">Join Room ${esc(roomCode)} →</button></div>`
        : '';
      const textHtml = hasText
        ? `<span class="sc-tg-text">${renderChatTextWithMentions(text)}</span>`
        : '';
      innerHtml = `<div class="sc-tg-bubble${isMine ? ' is-me' : ' is-peer'}${isAnon ? ' is-anon' : ''}">`
        + `${replyHtml}`
        + `${gifsHtml}`
        + `${attHtml}`
        + `<div class="sc-tg-line">${textHtml}${timeStampHtml}</div>`
        + `${roomHtml}`
        + `</div>`;
    }

    const actionsHtml = `<div class="sc-msg-actions sc-tg-actions" role="toolbar" aria-label="Message actions">${quickReacts}<button type="button" class="sc-act-ico" data-sc-reply-id="${esc(msgId)}" data-sc-reply-author="${esc(replyAuthor)}" data-sc-reply-anon="${replyAnon ? '1' : '0'}" data-sc-reply-snip="${esc(replySnip)}" title="Reply">↩</button></div>`;
    return `<div class="sc-tg-row${isMine ? ' is-me' : ' is-peer'}${isGrouped ? ' is-grouped' : ''}${isAnon ? ' is-anon' : ''}" data-sc-msg-id="${esc(msgId)}"${anonColor ? ` style="--sc-anon-color:${esc(anonColor)}"` : ''}>`
      + `<div class="sc-tg-col">${innerHtml}${reactHtml}</div>`
      + `${actionsHtml}`
      + `</div>`;
  }

  function renderReactionsBarHtml(reactions, scope, messageId, canReact) {
    const list = Array.isArray(reactions) ? reactions.filter((r) => r && r.emoji && Number(r.count) > 0) : [];
    if (!list.length) return '';
    return `<div class="sc-reactions-bar">${list.map((r) =>
      `<button type="button" class="sc-react-pill${r.me ? ' is-me' : ''}" data-sc-react-scope="${esc(scope)}" data-sc-react-msg="${esc(messageId)}" data-sc-react-emoji="${esc(r.emoji)}" ${canReact ? '' : 'disabled'} title="${r.me ? 'Remove reaction' : 'Add reaction'}"><span>${esc(r.emoji)}</span><b>${Number(r.count)}</b></button>`
    ).join('')}${canReact ? `<button type="button" class="sc-react-add-pill" data-sc-open-react-picker="${esc(messageId)}" data-sc-react-scope="${esc(scope)}" title="Add reaction" aria-label="Add reaction">☺+</button>` : ''}</div>`;
  }

  function getShortcodeMatches(q = '') {
    const term = String(q || '').trim().toLowerCase();
    const cat = getActiveEmojiCatalog();
    if (!term) return cat.slice(0, 7).map((it) => ({ e: applyEmojiSkinTone(it), s: it.s, k: it.k }));
    const starts = [];
    const contains = [];
    for (const item of cat) {
      if (item.s.startsWith(term)) starts.push(item);
      else if (item.s.includes(term) || item.k.includes(term)) contains.push(item);
      if (starts.length >= 7) break;
    }
    return starts.concat(contains).slice(0, 7).map((it) => ({ e: applyEmojiSkinTone(it), s: it.s, k: it.k }));
  }

  function wireGifTileImages(container) {
    if (!container) return;
    container.querySelectorAll('.sc-gif-tile img').forEach((img) => {
      const tile = img.closest('.sc-gif-tile');
      if (!tile) return;
      const done = () => tile.classList.remove('is-loading');
      if (img.complete && img.naturalWidth > 0) {
        done();
      } else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
  }

  function formatGifProviderLabel() {
    if (chatGifProvider === 'klipy') return 'KLIPY · Live';
    if (chatGifProvider === 'giphy') return 'GIPHY · Live';
    if (chatGifProvider === '7tv') {
      return chatGifTotal > 0 ? `7TV · ${chatGifTotal.toLocaleString('en-US')} live` : '7TV · 740k+ Live';
    }
    return 'Study-OS GIFs';
  }

  function buildGifGridInnerHtml() {
    const favSet = new Set(loadFavGifs().map((g) => g.url));
    const directGifUrl = sanitizeGifUrl(chatGifQuery.trim());
    if (directGifUrl) {
      return `<div class="sc-gif-direct-box"><img class="sc-gif-img" src="${esc(directGifUrl)}" alt="Custom GIF"><button type="button" class="primary-btn sc-mini-act" data-sc-send-gif-url="${esc(directGifUrl)}" data-sc-send-gif-title="GIF">Send this GIF →</button></div>`;
    }
    if (chatGifLoading && !chatGifItems.length) {
      return `<div class="sc-gif-masonry">${[0, 1].map((col) =>
        `<div class="sc-gif-col">${[1.35, 1.0, 1.5, 1.15].map((ar, i) =>
          `<div class="sc-gif-tile is-loading is-skeleton" style="aspect-ratio:${(ar + (col ? 0.12 : 0) - i * 0.04).toFixed(2)}"></div>`
        ).join('')}</div>`
      ).join('')}</div>`;
    }
    if (!chatGifItems.length) {
      return `<div class="sc-media-empty muted">${chatGifCat === 'favs' ? 'Star ⭐ any GIF to save it to your Favorites!' : 'No matching GIFs — try "druski", "speed", "lebron", "cooked", "cat", or paste any .gif/.webp link.'}</div>`;
    }
    // Balance 2 masonry columns by aspect ratio (Discord-style tight layout)
    const cols = [[], []];
    const colH = [0, 0];
    for (const g of chatGifItems) {
      const w = Math.max(48, Number(g.width || 200) || 200);
      const h = Math.max(48, Number(g.height || 150) || 150);
      const ratio = Math.max(0.7, Math.min(2.1, w / h));
      const idx = colH[0] <= colH[1] ? 0 : 1;
      cols[idx].push({ g, ratio });
      colH[idx] += 1 / ratio;
    }
    const renderTile = ({ g, ratio }, tileIdx) => {
      const isFav = favSet.has(g.url);
      const is7tv = String(g.url || '').includes('cdn.7tv.app');
      const loadAttr = tileIdx < 4 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
      return `<div class="sc-gif-tile is-loading${is7tv ? ' is-7tv' : ''}" style="aspect-ratio:${ratio.toFixed(3)}">`
        + `<button type="button" class="sc-gif-pick-btn" data-sc-send-gif-url="${esc(g.url)}" data-sc-send-gif-title="${esc(g.title || 'GIF')}" title="${esc(g.title || 'Send GIF')}">`
        + `<img src="${esc(g.previewUrl || g.url)}" alt="${esc(g.title || 'GIF')}" ${loadAttr} decoding="async">`
        + `<span class="sc-gif-caption">${esc(g.title || 'GIF')}</span>`
        + `</button>`
        + `<button type="button" class="sc-gif-fav-btn${isFav ? ' is-fav' : ''}" data-sc-fav-gif-url="${esc(g.url)}" data-sc-fav-gif-prev="${esc(g.previewUrl || g.url)}" data-sc-fav-gif-title="${esc(g.title || 'GIF')}" title="${isFav ? 'Unfavorite' : 'Favorite'}" aria-label="Favorite">${isFav ? '★' : '☆'}</button>`
        + `</div>`;
    };
    const loadMoreHtml = chatGifHasMore
      ? `<div class="sc-gif-more-row"><button type="button" class="ghost-btn sc-mini-act" id="sc-gif-load-more" ${chatGifLoadingMore ? 'disabled' : ''}>${chatGifLoadingMore ? 'Loading more…' : 'Load more GIFs ↓'}</button></div>`
      : '';
    return `<div class="sc-gif-masonry">${cols.map((col) => `<div class="sc-gif-col">${col.map(renderTile).join('')}</div>`).join('')}</div>${loadMoreHtml}`;
  }

  function patchGifScrollDom() {
    if (!(isOpen && paneTab === 'chat' && chatMediaTab === 'gif')) return;
    const scrollEl = document.getElementById('sc-gif-scroll');
    const provEl = document.getElementById('sc-media-prov');
    if (provEl) provEl.textContent = formatGifProviderLabel();
    if (scrollEl) {
      const prevTop = chatGifLoadingMore ? scrollEl.scrollTop : 0;
      scrollEl.innerHTML = buildGifGridInnerHtml();
      wireGifTileImages(scrollEl);
      if (prevTop > 0) scrollEl.scrollTop = prevTop;
    } else {
      renderPane({ preserveChatFocus: false });
    }
  }

  function buildEmojiGridInnerHtml() {
    const q = chatEmojiQuery.trim().toLowerCase();
    const cat = getActiveEmojiCatalog();
    let emojiItems = [];
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      const starts = [];
      const rest = [];
      for (const it of cat) {
        if (it.e === q || it.s.startsWith(q)) starts.push(it);
        else if (tokens.every((t) => it.s.includes(t) || it.k.includes(t))) rest.push(it);
        if (starts.length + rest.length >= 160) break;
      }
      emojiItems = starts.concat(rest).slice(0, 120);
    } else if (chatEmojiCat === 'recent') {
      const recentList = loadRecentEmojis();
      const byChar = new Map(cat.map((x) => [x.e.replace(/\uFE0F/g, ''), x]));
      emojiItems = recentList.map((e) => byChar.get(String(e).replace(/\uFE0F/g, '')) || { e, s: '', k: '', skins: null });
    } else {
      const catDef = EMOJI_CATS.find((c) => c.id === chatEmojiCat);
      const grp = catDef ? catDef.grp : 0;
      emojiItems = cat.filter((it) => it.g === grp);
    }
    return `<div class="sc-emoji-grid">${emojiItems.map((it) => {
      const glyph = applyEmojiSkinTone(it);
      const sc = it.s || '';
      return `<button type="button" class="sc-emoji-btn" data-sc-pick-emoji="${esc(glyph)}" data-sc-emoji-sc="${esc(sc)}" title="${sc ? `:${esc(sc)}:` : ''}">${esc(glyph)}</button>`;
    }).join('') || '<div class="sc-media-empty muted">No matching emoji.</div>'}</div>`;
  }

  function patchEmojiScrollDom() {
    if (!(isOpen && paneTab === 'chat' && chatMediaTab === 'emoji')) return;
    const totalCount = getActiveEmojiCatalog().length;
    const pop = document.getElementById('sc-media-popover');
    if (pop) {
      const prov = pop.querySelector('.sc-media-prov');
      if (prov) prov.textContent = `${totalCount.toLocaleString('en-US')} emojis`;
      const sInp = pop.querySelector('#sc-emoji-search');
      if (sInp) sInp.placeholder = `Search ${totalCount.toLocaleString('en-US')} emojis (:skull, fire, norway…)`;
    }
    const scrollEl = document.getElementById('sc-emoji-scroll');
    if (scrollEl) {
      scrollEl.innerHTML = buildEmojiGridInnerHtml();
      scrollEl.scrollTop = 0;
    } else {
      renderPane({ preserveChatFocus: false });
    }
  }

  async function loadChatGifs({ q = chatGifQuery, category = chatGifCat, page = 1, append = false, force = false, silent = false } = {}) {
    if (category === 'favs' && !String(q || '').trim()) {
      chatGifItems = loadFavGifs();
      chatGifPage = 1;
      chatGifHasMore = false;
      chatGifTotal = chatGifItems.length;
      chatGifLoading = false;
      chatGifLoadingMore = false;
      if (!silent) patchGifScrollDom();
      return;
    }
    const safePage = Math.max(1, Math.min(20, Math.floor(Number(page || 1) || 1)));
    const cacheKey = `${String(category || 'trending').toLowerCase()}|${String(q || '').trim().toLowerCase()}|${safePage}`;
    if (!force && chatGifCache.has(cacheKey)) {
      const cached = chatGifCache.get(cacheKey);
      if (append && safePage > 1) {
        const seen = new Set(chatGifItems.map((x) => x.url));
        chatGifItems = chatGifItems.concat((cached.items || []).filter((x) => !seen.has(x.url)));
      } else {
        chatGifItems = cached.items || [];
      }
      chatGifProvider = cached.provider || '7tv';
      chatGifPage = safePage;
      chatGifHasMore = Boolean(cached.hasMore);
      chatGifTotal = Number(cached.total || chatGifItems.length || 0);
      chatGifLoading = false;
      chatGifLoadingMore = false;
      if (!silent) patchGifScrollDom();
      return;
    }
    const seq = ++chatGifFetchSeq;
    if (append && safePage > 1) {
      chatGifLoadingMore = true;
    } else {
      chatGifLoading = true;
      if (!silent) chatGifItems = [];
    }
    if (!silent) patchGifScrollDom();
    try {
      const res = await window.StudyCommunity?.searchChatGifs?.({ q, category, page: safePage });
      if (seq !== chatGifFetchSeq) return;
      const items = Array.isArray(res?.items) ? res.items : [];
      const prov = String(res?.provider || 'curated');
      const hasMore = Boolean(res?.hasMore);
      const total = Number(res?.total || items.length || 0);
      chatGifCache.set(cacheKey, { items, provider: prov, hasMore, total });
      if (append && safePage > 1) {
        const seen = new Set(chatGifItems.map((x) => x.url));
        chatGifItems = chatGifItems.concat(items.filter((x) => !seen.has(x.url)));
      } else {
        chatGifItems = items;
      }
      chatGifProvider = prov;
      chatGifPage = safePage;
      chatGifHasMore = hasMore;
      chatGifTotal = total;
    } catch {
      if (seq !== chatGifFetchSeq) return;
      if (!append) chatGifItems = [];
      chatGifHasMore = false;
    } finally {
      if (seq === chatGifFetchSeq) {
        chatGifLoading = false;
        chatGifLoadingMore = false;
        if (!silent) patchGifScrollDom();
      }
    }
  }

  function renderChatMediaPopoverHtml() {
    if (!chatMediaTab) return '';
    const isReactPick = Boolean(chatReactTarget && chatMediaTab === 'emoji');
    if (chatMediaTab === 'gif') {
      const catBar = GIF_CATS.map((c) =>
        `<button type="button" class="sc-media-cat${chatGifCat === c.id && !chatGifQuery.trim() ? ' is-active' : ''}" data-sc-gif-cat="${esc(c.id)}">${esc(c.label)}</button>`
      ).join('');
      return `<div class="sc-media-popover" id="sc-media-popover" role="dialog" aria-label="GIF Picker">`
        + `<div class="sc-media-head">`
        + `<div class="sc-media-tabs"><button type="button" class="sc-media-tab is-active" data-sc-media-tab="gif">GIFs</button><button type="button" class="sc-media-tab" data-sc-media-tab="emoji">Emoji</button></div>`
        + `<span class="sc-media-prov" id="sc-media-prov">${esc(formatGifProviderLabel())}</span>`
        + `<button type="button" class="sc-act-ico" id="sc-close-media-pop" aria-label="Close picker">×</button>`
        + `</div>`
        + `<div class="sc-media-search-row"><input type="search" id="sc-gif-search" value="${esc(chatGifQuery)}" placeholder="Search Druski, Speed, cooked… or paste URL" autocomplete="off"></div>`
        + `<div class="sc-media-cats">${catBar}</div>`
        + `<div class="sc-media-scroll" id="sc-gif-scroll">${buildGifGridInnerHtml()}</div>`
        + `</div>`;
    }
    // Full Unicode 16 Emoji Tab (1,906 base emojis + 5 skin tones)
    const catTabs = EMOJI_CATS.map((c) =>
      `<button type="button" class="sc-emoji-cat-btn${chatEmojiCat === c.id && !chatEmojiQuery.trim() ? ' is-active' : ''}" data-sc-emoji-cat="${esc(c.id)}" title="${esc(c.label)}">${c.ico}</button>`
    ).join('');
    const toneBtns = EMOJI_TONE_SWATCHES.map((sw) =>
      `<button type="button" class="sc-emoji-tone-btn${chatEmojiTone === sw.idx ? ' is-active' : ''}" data-sc-emoji-tone="${sw.idx}" title="Skin tone: ${esc(sw.label)}" aria-label="${esc(sw.label)}">${sw.icon}</button>`
    ).join('');
    const totalCount = getActiveEmojiCatalog().length;
    return `<div class="sc-media-popover" id="sc-media-popover" role="dialog" aria-label="Emoji Picker">`
      + `<div class="sc-media-head">`
      + (isReactPick
          ? `<span class="sc-media-react-hdr">Add reaction</span>`
          : `<div class="sc-media-tabs"><button type="button" class="sc-media-tab" data-sc-media-tab="gif">GIFs</button><button type="button" class="sc-media-tab is-active" data-sc-media-tab="emoji">Emoji</button></div>`)
      + `<span class="sc-media-prov">${totalCount.toLocaleString('en-US')} emojis</span>`
      + `<button type="button" class="sc-act-ico" id="sc-close-media-pop" aria-label="Close picker">×</button>`
      + `</div>`
      + `<div class="sc-media-search-row"><input type="search" id="sc-emoji-search" value="${esc(chatEmojiQuery)}" placeholder="Search ${totalCount.toLocaleString('en-US')} emojis (:skull, fire, norway…)" autocomplete="off"></div>`
      + `<div class="sc-emoji-cat-bar">${catTabs}</div>`
      + `<div class="sc-media-scroll" id="sc-emoji-scroll">${buildEmojiGridInnerHtml()}</div>`
      + `<div class="sc-emoji-footer"><span class="sc-emoji-preview" id="sc-emoji-preview">Pick an emoji</span><div class="sc-emoji-tones" role="group" aria-label="Skin tone">${toneBtns}</div></div>`
      + `</div>`;
  }

  function renderShortcodePopoverHtml() {
    if (!chatShortcodeOpen) return '';
    const hits = getShortcodeMatches(chatShortcodeQuery);
    if (!hits.length) return '';
    return `<div class="sc-mention-pop" id="sc-shortcode-pop">${hits.map((h, idx) =>
      `<button type="button" class="sc-mention-item${idx === chatShortcodeActiveIdx ? ' is-active' : ''}" data-sc-shortcode-pick="${esc(h.e)}"><span>${esc(h.e)} <strong>:${esc(h.s)}:</strong></span><small class="muted">${esc(h.k.split(' ')[0] || '')}</small></button>`
    ).join('')}</div>`;
  }

  function getMentionCandidates(queryStr = '') {
    const q = String(queryStr || '').trim().toLowerCase();
    const seen = new Set();
    const out = [];
    for (const m of (inboxData?.communityChat || [])) {
      const label = m.isAnon ? (m.anonHandle || m.nickname || '') : (m.nickname || '');
      const key = label.toLowerCase();
      if (!label || seen.has(key)) continue;
      if (!q || key.includes(q)) {
        seen.add(key);
        out.push({ label, isAnon: Boolean(m.isAnon), color: m.anonColor || '#4338ca' });
      }
    }
    for (const c of (inboxData?.contacts || [])) {
      const label = String(c.nickname || '');
      const key = label.toLowerCase();
      if (!label || seen.has(key)) continue;
      if (!q || key.includes(q)) {
        seen.add(key);
        out.push({ label, isAnon: false, color: '' });
      }
    }
    return out.slice(0, 7);
  }

  async function loadAnonDmThread(threadId, { silent = false } = {}) {
    if (!threadId || !window.StudyCommunity?.fetchAnonDmMessages) return;
    if (!silent) {
      anonDmLoading = true;
      if (isOpen && paneTab === 'chat' && chatView === 'anon_dm') renderPane();
    }
    try {
      const meId = inboxData?.me?.id || '';
      if (meId) await window.StudyChatE2EE?.ensureRegistered?.(meId).catch(() => {});
      const res = await window.StudyCommunity.fetchAnonDmMessages(threadId);
      if (!res?.thread) return;
      anonDmThread = res.thread;
      const peerPub = res.thread.peerPubJwk || '';
      const myPub = res.thread.myPubJwk || '';
      anonDmSafetyCode = (peerPub && myPub && window.StudyChatE2EE?.computeSafetyCode)
        ? await window.StudyChatE2EE.computeSafetyCode(myPub, peerPub)
        : '';
      const rawMsgs = Array.isArray(res.messages) ? res.messages : [];
      const decrypted = [];
      for (const m of rawMsgs) {
        let plain = '';
        if (m.ciphertext) {
          plain = window.StudyChatE2EE?.decryptText
            ? await window.StudyChatE2EE.decryptText(meId, {
                ciphertext: m.ciphertext,
                iv: m.iv,
                isEncrypted: m.isEncrypted,
                peerPubJwkStr: peerPub,
                senderPubJwkStr: m.senderPubJwk,
                isMine: m.isMine,
              })
            : (m.isEncrypted ? '🔒 Encrypted message' : m.ciphertext);
        }
        decrypted.push({ ...m, text: plain });
      }
      anonDmMessages = decrypted;
    } catch (err) {
      if (!silent) toast(err?.message || 'Could not load anonymous thread.');
    } finally {
      anonDmLoading = false;
      if (isOpen && paneTab === 'chat' && chatView === 'anon_dm') {
        const active = document.activeElement;
        renderPane({ preserveChatFocus: active?.id === 'sc-chat-input' });
      }
    }
  }

  async function openChatAttachment(att, { isAnonDm = false, peerPubJwk = '', senderPubJwk = '' } = {}) {
    if (!att?.id || !window.StudyCommunity?.fetchChatAttachment) return;
    try {
      const cacheKey = `${att.id}:${isAnonDm ? 'e2ee' : 'pub'}`;
      let blobUrl = chatAttachmentBlobCache.get(cacheKey);
      let mime = att.mimeType || 'application/octet-stream';
      let filename = att.filename || 'attachment';
      if (!blobUrl) {
        const res = await window.StudyCommunity.fetchChatAttachment(att.id);
        if (!res?.dataB64) throw new Error('Attachment unavailable.');
        mime = res.mimeType || mime;
        filename = res.filename || filename;
        let bytes;
        if (res.isEncrypted && isAnonDm && window.StudyChatE2EE?.decryptBytes) {
          const meId = inboxData?.me?.id || '';
          bytes = await window.StudyChatE2EE.decryptBytes(meId, res.dataB64, res.iv, peerPubJwk, senderPubJwk);
        } else if (window.StudyChatE2EE?.b64ToBytes) {
          bytes = window.StudyChatE2EE.b64ToBytes(res.dataB64);
        } else {
          const bin = atob(res.dataB64);
          bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: mime });
        blobUrl = URL.createObjectURL(blob);
        chatAttachmentBlobCache.set(cacheKey, blobUrl);
      }
      if (/^image\//i.test(mime)) {
        if (typeof window.StudyRender?.openImageLightbox === 'function') {
          window.StudyRender.openImageLightbox(blobUrl, filename);
        } else {
          window.open(blobUrl, '_blank', 'noopener');
        }
      } else {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err) {
      toast(err?.message || 'Could not open attachment.');
    }
  }

  function pickChatAttachmentFile(file) {
    if (!file) return;
    if (file.size > 1_500_000) {
      toast('File too large — max 1.5 MB per attachment.');
      return;
    }
    const safeMimes = new Set([
      'image/png', 'image/jpeg', 'image/webp', 'image/gif',
      'application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'text/x-python', 'application/json',
    ]);
    let mimeType = String(file.type || '').toLowerCase();
    if (!mimeType) {
      if (/\.md$/i.test(file.name)) mimeType = 'text/markdown';
      else if (/\.py$/i.test(file.name)) mimeType = 'text/x-python';
      else if (/\.txt$/i.test(file.name)) mimeType = 'text/plain';
      else if (/\.pdf$/i.test(file.name)) mimeType = 'application/pdf';
      else if (/\.csv$/i.test(file.name)) mimeType = 'text/csv';
      else if (/\.json$/i.test(file.name)) mimeType = 'application/json';
    }
    if (!safeMimes.has(mimeType)) {
      toast('Share PNG, JPEG, WebP, GIF, PDF, TXT, MD, CSV, PY, or JSON files.');
      return;
    }
    chatPendingFile = { file, name: file.name || 'attachment', mimeType, size: file.size };
    renderPane({ preserveChatFocus: true });
  }

  function renderChatRailHtml({ data, nowTs, canChat, avatarHtml, isSplit }) {
    const threads = buildDirectThreads(data);
    const lastGlobal = (data?.communityChat || [])[0];
    const contacts = data?.contacts || [];
    const liveContacts = contacts.filter((c) => c.mode === 'working' || c.mode === 'break');
    const recentContacts = contacts.filter((c) => {
      if (c.mode === 'working' || c.mode === 'break') return true;
      const last = Number(c.last_active_at || 0);
      return last > 0 && (nowTs - last) <= 24 * 3600_000;
    });
    const onlineCount = liveContacts.length;
    const q = chatPickerQuery.trim().toLowerCase();
    const filter = q ? 'search' : chatRailFilter;

    const matchesQuery = (text) => !q || String(text || '').toLowerCase().includes(q);
    const filteredContacts = q
      ? contacts.filter((c) => matchesQuery(`${c.nickname} ${c.school || ''} ${c.major || ''} ${c.activity || ''}`))
      : (filter === 'active' ? recentContacts : contacts);
    const filteredThreads = q
      ? threads.filter((t) => matchesQuery(`${t.name} ${t.school || ''} ${t.preview || ''} ${t.activity || ''}`))
      : threads;
    const threadPeerIds = new Set(threads.map((t) => t.peerId));

    const renderContactRow = (c, { compact = false } = {}) => {
      const online = c.mode === 'working' || c.mode === 'break';
      const pres = formatContactPresence(c, nowTs);
      const isSelected = isSplit && chatView === 'dm' && chatPeerId === c.id;
      const actLabel = pres.short || 'Offline';
      return `<button type="button" class="sc-thread-row sc-person-row${compact ? ' is-compact' : ''}${isSelected ? ' is-selected' : ''}" data-sc-open-dm="${esc(c.id)}" data-sc-open-name="${esc(c.nickname)}">
        <span class="lb-avatar-wrap">
          ${avatarHtml(c.nickname, c.avatar, compact ? 32 : 36)}
          ${online ? `<span class="lb-online-dot ${c.mode === 'break' ? 'is-break' : ''}"></span>` : ''}
        </span>
        <span class="sc-thread-copy">
          <span class="sc-thread-top">
            <strong>${esc(c.nickname)}</strong>
            ${c.school ? `<small class="sc-school-tag">${esc(c.school)}</small>` : ''}
          </span>
          <span class="sc-presence-line${pres.isLive ? (pres.isBreak ? ' is-break' : ' is-live') : ''}">
            ${pres.isLive ? '<span class="sc-pres-dot" aria-hidden="true"></span>' : ''}
            <span>${esc(actLabel)}</span>
          </span>
        </span>
      </button>`;
    };

    const agentNotes = Array.isArray(data?.agentNotes) ? data.agentNotes : [];
    const agentUnread = unreadAgentNotesCount();
    const latestAgentNote = agentNotes[0] || null;
    const showCommunity = (filter === 'all' || filter === 'channels') || (q && matchesQuery('community chat global'));
    const showAgentNotes = agentNotes.length > 0 && ((filter === 'all' || filter === 'channels') || (q && matchesQuery(`gemini notes ${latestAgentNote?.title || ''}`)));
    const anonThreads = (data?.anonDmThreads || []).filter((at) => !q || matchesQuery(`${at.peerAlias} ${at.peerRealNickname || ''} ${at.lastPreview || ''}`));
    const showAnonThreads = anonThreads.length > 0 && (filter === 'all' || filter === 'channels' || Boolean(q));
    const showDirectThreads = (filter === 'all' || Boolean(q));

    const commRowHtml = showCommunity
      ? `<button type="button" class="sc-thread-row sc-thread-community${isSplit && chatView === 'community' ? ' is-selected' : ''}" id="sc-open-community">
          <span class="sc-comm-icon" aria-hidden="true">#</span>
          <span class="sc-thread-copy">
            <span class="sc-thread-top">
              <strong>Community Chat</strong>
              <span class="sc-pill ${canChat ? 'is-live' : 'is-lock'}">${canChat ? (onlineCount > 0 ? `${onlineCount} live` : 'Live') : 'In exercise'}</span>
            </span>
            <small class="muted sc-thread-prev">${canChat
              ? (lastGlobal ? `${esc(lastGlobal.nickname)}: ${esc(formatChatPreviewSnippet(lastGlobal.message || '', 52))}` : 'Say hi to everyone studying')
              : 'Unlocks outside exercises, on break, or 18:00–22:30 Oslo'}</small>
          </span>
        </button>`
      : '';

    const agentNotesRowHtml = showAgentNotes
      ? `<button type="button" class="sc-thread-row sc-thread-agent-notes${isSplit && chatView === 'agent_notes' ? ' is-selected' : ''}" id="sc-open-agent-notes">
          <span class="sc-agent-ico" aria-hidden="true">✦</span>
          <span class="sc-thread-copy">
            <span class="sc-thread-top">
              <strong>Gemini Notes</strong>
              ${agentUnread > 0 ? `<span class="sc-tab-badge">${agentUnread > 9 ? '9+' : agentUnread}</span>` : `<small class="sc-row-time">${esc(formatRelativeShort(latestAgentNote?.createdAt, nowTs))}</small>`}
            </span>
            <small class="muted sc-thread-prev">${esc(latestAgentNote?.title || 'Updates, shortcuts & key notes')}</small>
          </span>
        </button>`
      : '';

    const anonRowsHtml = showAnonThreads
      ? `<div class="sc-section-label">🎭 Anonymous E2EE</div>
         ${anonThreads.map((at) => {
           const title = at.mutualReveal && at.peerRealNickname ? `${at.peerAlias} · ${at.peerRealNickname}` : at.peerAlias;
           const isSel = isSplit && chatView === 'anon_dm' && anonDmThreadId === at.threadId;
           return `<button type="button" class="sc-thread-row${isSel ? ' is-selected' : ''}" data-sc-open-anon-dm="${esc(at.threadId)}">
             ${anonAvatarBadgeHtml(at.peerAlias, at.peerColor || '#4338ca', 36)}
             <span class="sc-thread-copy">
               <span class="sc-thread-top">
                 <strong>${esc(title)}</strong>
                 <small class="sc-row-time">${at.e2eeReady ? '🔒 ' : ''}${esc(formatRelativeShort(at.lastMsgAt || at.updatedAt, nowTs))}</small>
               </span>
               <small class="muted sc-thread-prev">${esc(at.lastPreview || '🔒 Encrypted anonymous thread')}</small>
             </span>
           </button>`;
         }).join('')}`
      : '';

    const directRowsHtml = showDirectThreads && filteredThreads.length
      ? `<div class="sc-section-label">Direct Messages</div>
         ${filteredThreads.map((t) => {
           const online = t.mode === 'working' || t.mode === 'break';
           const pres = formatContactPresence(t, nowTs);
           const dmUnread = unreadDmCountForPeer(t.peerId);
           const isSel = isSplit && chatView === 'dm' && chatPeerId === t.peerId;
           return `<button type="button" class="sc-thread-row${dmUnread > 0 ? ' is-unread' : ''}${isSel ? ' is-selected' : ''}" data-sc-open-dm="${esc(t.peerId)}" data-sc-open-name="${esc(t.name)}">
             <span class="lb-avatar-wrap">
               ${avatarHtml(t.name, t.avatar, 36)}
               ${online ? `<span class="lb-online-dot ${t.mode === 'break' ? 'is-break' : ''}"></span>` : ''}
             </span>
             <span class="sc-thread-copy">
               <span class="sc-thread-top">
                 <strong>${esc(t.name)}</strong>
                 ${dmUnread > 0
                   ? `<span class="sc-tab-badge">${dmUnread > 9 ? '9+' : dmUnread}</span>`
                   : t.pendingDuels > 0
                   ? `<span class="sc-tab-badge">${uiIco('swords', { size: 11 })} ${t.pendingDuels}</span>`
                   : `<small class="sc-row-time">${esc(formatRelativeShort(t.lastTs, nowTs))}</small>`}
               </span>
               <small class="muted sc-thread-prev">${esc(t.preview || 'Open thread')}</small>
               ${pres.short ? `<span class="sc-presence-line is-subtle${pres.isLive ? (pres.isBreak ? ' is-break' : ' is-live') : ''}">${pres.isLive ? '<span class="sc-pres-dot" aria-hidden="true"></span>' : ''}<span>${esc(pres.short)}</span></span>` : ''}
             </span>
           </button>`;
         }).join('')}`
      : '';

    let peopleBlockHtml = '';
    if (filter === 'people' || filter === 'active' || q) {
      const list = filteredContacts.slice(0, 36);
      const heading = q
        ? `Classmates (${filteredContacts.length})`
        : filter === 'active'
          ? `Active & Recent (${recentContacts.length})`
          : `All Classmates (${contacts.length})`;
      peopleBlockHtml = `<div class="sc-section-label">${esc(heading)}</div>`
        + (list.length
          ? list.map((c) => renderContactRow(c)).join('')
          : `<div class="sc-rail-empty muted">${q ? 'No matching classmates.' : 'No classmates active in the last 24h.'}</div>`);
    } else if (filter === 'all') {
      const discoverable = contacts.filter((c) => !threadPeerIds.has(c.id)).slice(0, 8);
      if (discoverable.length) {
        peopleBlockHtml = `<div class="sc-section-label">Classmates · Activity</div>`
          + discoverable.map((c) => renderContactRow(c, { compact: true })).join('');
      }
    }

    const pillsHtml = `
      <div class="sc-rail-pills" role="tablist" aria-label="Filter conversations">
        <button type="button" class="sc-rail-pill${!q && chatRailFilter === 'all' ? ' is-active' : ''}" data-sc-rail-filter="all">All</button>
        <button type="button" class="sc-rail-pill${!q && chatRailFilter === 'people' ? ' is-active' : ''}" data-sc-rail-filter="people">People</button>
        <button type="button" class="sc-rail-pill${!q && chatRailFilter === 'active' ? ' is-active' : ''}" data-sc-rail-filter="active">Active${onlineCount > 0 ? `<span class="sc-pill-count">${onlineCount}</span>` : ''}</button>
        <button type="button" class="sc-rail-pill${!q && chatRailFilter === 'channels' ? ' is-active' : ''}" data-sc-rail-filter="channels">Channels</button>
      </div>`;

    return `
      <div class="sc-rail-head">
        <div class="sc-rail-search-wrap">
          <svg class="sc-rail-search-ico" viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="m10.6 10.6 3.2 3.2"/></svg>
          <input type="search" id="sc-rail-search" class="sc-rail-search" value="${esc(chatPickerQuery)}" placeholder="Search people &amp; chats…" aria-label="Search classmates and chats" autocomplete="off" spellcheck="false">
          ${chatPickerQuery ? '<button type="button" class="sc-rail-search-clear" id="sc-rail-search-clear" aria-label="Clear search">×</button>' : ''}
        </div>
        ${!isSplit ? `<button type="button" class="ai-codex-icon-btn" id="sc-refresh-btn" title="Refresh inbox" aria-label="Refresh">${uiIco('refresh', { size: 14 })}</button>` : ''}
      </div>
      ${pillsHtml}
      <div class="sc-inbox-list" id="sc-rail-scroll">
        ${!canChat && !isSplit ? '<div class="sc-focus-bar">Exercise focus · Shared tasks, Gemini Notes &amp; duel history stay open. Live chat unlocks outside exercises, on break, or 18:00–22:30 Oslo.</div>' : ''}
        ${commRowHtml}
        ${agentNotesRowHtml}
        ${anonRowsHtml}
        ${directRowsHtml}
        ${peopleBlockHtml}
      </div>`;
  }

  function renderSocialChatPane(pane, side, opts = {}) {
    const prevInput = pane.querySelector('#sc-chat-input');
    const prevSearch = pane.querySelector('#sc-rail-search');
    const prevSearchFocus = Boolean(prevSearch && document.activeElement === prevSearch);
    const prevSearchPos = prevSearchFocus ? (prevSearch.selectionStart ?? null) : null;
    const prevRailScroll = pane.querySelector('#sc-rail-scroll')?.scrollTop || 0;
    const prevFocus = Boolean(!prevSearchFocus && (opts.preserveChatFocus || document.activeElement === prevInput));
    const prevSelStart = prevInput?.selectionStart ?? null;
    const prevSelEnd = prevInput?.selectionEnd ?? null;
    const draftKey = chatView === 'community'
      ? 'community'
      : chatView === 'dm'
        ? `dm:${chatPeerId}`
        : chatView === 'anon_dm'
          ? `anon_dm:${anonDmThreadId}`
          : '';
    if (prevInput && draftKey) chatDraftByKey.set(draftKey, prevInput.value);

    const signedIn = Boolean(window.StudyCommunity?.enabled && window.StudyCommunity?.isSignedIn?.());
    const avatarHtml = (n, a, s = 30) => window.StudyCommunity?.avatarHtml?.(n, a, s) || '';
    const nowTs = Number(inboxData?.now || Date.now());
    const canChat = Boolean(inboxData?.canChat);
    const isAdminUser = Boolean(inboxData?.isAdmin);
    const myAnonAlias = inboxData?.myAnonAlias || { handle: 'Anonymous', icon: '🎭', color: '#4338ca' };
    const myMod = inboxData?.myChatModeration || { blocked: false };
    const isSplit = isChatSplitActive();
    syncEffectivePaneWidth(pane);

    let subbarHtml = '';
    let bodyHtml = '';
    let composerHtml = '';
    const onlinePeersCount = (inboxData?.contacts || []).filter((c) => c.mode === 'working' || c.mode === 'break').length;

    if (!signedIn) {
      subbarHtml = `<div class="ai-codex-subbar"><span class="ai-codex-sub-title">Messages &amp; Shares</span></div>`;
      bodyHtml = `
        <div class="sc-empty-state">
          <div class="sc-empty-ico" aria-hidden="true">${uiIco('message', { size: 28, stroke: 1.6 })}</div>
          <h3>Study Chat &amp; Shared Tasks</h3>
          <p class="muted">Sign in free to message classmates on breaks, keep a history of shared tasks, and track live &amp; past 1v1 duel invites.</p>
          <button type="button" class="primary-btn" id="sc-signin-btn">Sign in free →</button>
        </div>`;
    } else if (!inboxData && inboxLoading) {
      subbarHtml = `<div class="ai-codex-subbar"><span class="ai-codex-sub-title">Messages &amp; Shares</span></div>`;
      bodyHtml = `<div class="sc-empty-state"><p class="muted">Loading your messages, shared tasks &amp; duel history…</p></div>`;
    } else if (!inboxData && inboxError) {
      subbarHtml = `<div class="ai-codex-subbar"><span class="ai-codex-sub-title">Messages &amp; Shares</span><button type="button" class="ai-codex-icon-btn" id="sc-refresh-btn" title="Retry" aria-label="Retry">${uiIco('refresh', { size: 14 })}</button></div>`;
      bodyHtml = `<div class="sc-empty-state"><p class="muted">${esc(inboxError)}</p><button type="button" class="ghost-btn" id="sc-retry-btn">Try again</button></div>`;
    } else if (chatView === 'agent_notes') {
      const notes = Array.isArray(inboxData?.agentNotes) ? inboxData.agentNotes : [];
      subbarHtml = `
        <div class="ai-codex-subbar">
          ${!isSplit ? '<button type="button" class="ai-codex-back-btn" id="sc-back-inbox">←</button>' : ''}
          <div class="sc-sub-peer">
            <strong>✦ Gemini Notes</strong>
            <span class="sc-pill is-live">Always open</span>
          </div>
          <div class="ai-codex-sub-actions">
            <button type="button" class="ai-codex-icon-btn" id="sc-refresh-btn" title="Refresh notes" aria-label="Refresh">${uiIco('refresh', { size: 14 })}</button>
          </div>
        </div>`;
      const catLabel = (c) => (c === 'tip' ? 'Tip' : c === 'update' ? 'Update' : c === 'answer' ? 'Answer' : 'Note');
      bodyHtml = `
        <div class="sc-timeline sc-agent-notes-list" id="sc-timeline">
          ${notes.length ? notes.map((n) => `
            <article class="sc-agent-note-card">
              <div class="sc-agent-note-top">
                <span class="sc-agent-note-cat is-${esc(n.category || 'note')}">${esc(catLabel(n.category))}</span>
                <small class="muted">${esc(n.sender || 'Gemini')} · ${esc(formatRelativeShort(n.createdAt, nowTs))}</small>
              </div>
              <h4 class="sc-agent-note-title">${esc(n.title || '')}</h4>
              <div class="sc-agent-note-body">${esc(n.body || '').replace(/\n/g, '<br>')}</div>
            </article>
          `).join('') : '<div class="sc-empty-state"><p class="muted">No Gemini notes yet. Important shortcuts, audit answers, and key Study-OS updates will land right here so they never get buried in chat history.</p></div>'}
        </div>`;
    } else if (chatView === 'community') {
      const msgs = [...(inboxData?.communityChat || [])].reverse();
      subbarHtml = `
        <div class="ai-codex-subbar">
          ${!isSplit ? '<button type="button" class="ai-codex-back-btn" id="sc-back-inbox">←</button>' : ''}
          <div class="sc-sub-peer">
            <strong># Community</strong>
            <span class="sc-pill ${canChat ? 'is-live' : 'is-lock'}">${canChat ? (onlinePeersCount > 0 ? `${onlinePeersCount} online` : 'Live') : 'In exercise'}</span>
          </div>
          <div class="ai-codex-sub-actions">
            <button type="button" class="ai-codex-icon-btn" id="sc-refresh-btn" title="Refresh chat" aria-label="Refresh">${uiIco('refresh', { size: 14 })}</button>
          </div>
        </div>`;
      if (!canChat) {
        bodyHtml = `
          <div class="sc-empty-state">
            <div class="sc-empty-ico" aria-hidden="true">${uiIco('lock', { size: 28, stroke: 1.6 })}</div>
            <h3>Chat paused during active exercise</h3>
            <p class="muted">Live chat stays open on Notes, Home, Metrics, breaks, and 18:00–22:30 Oslo. Exit the exercise or take a break to chat.</p>
          </div>`;
      } else {
        const meNick = inboxData?.me?.nickname || 'You';
        let prevDay = '';
        let prevGroupKey = '';
        let prevTs = 0;
        const rowsHtml = msgs.length ? msgs.map((m) => {
          const parsed = window.StudyCommunity?.parseMessageDisplay?.(m.message) || { cleanText: m.message, share: null, roomCode: '' };
          const isAnon = Boolean(m.isAnon);
          const isMe = Boolean(m.isMine || (!isAnon && m.sender === inboxData?.me?.id));
          const authorLabel = isAnon ? (m.anonHandle || m.nickname || 'Anonymous') : (m.nickname || meNick);
          const dayKey = dayBucketKey(m.createdAt);
          const dividerHtml = dayKey && dayKey !== prevDay
            ? `<div class="sc-day-divider"><span>${esc(formatDiscordDayDivider(m.createdAt, nowTs))}</span></div>`
            : '';
          const groupKey = isAnon ? `anon:${authorLabel}` : `user:${m.sender || authorLabel}`;
          const isGrouped = !m.replyPreview && !parsed.share && dayKey === prevDay && groupKey === prevGroupKey && (Number(m.createdAt || 0) - prevTs) <= 300_000;
          prevDay = dayKey;
          prevGroupKey = groupKey;
          prevTs = Number(m.createdAt || 0);

          const avHtml = isAnon
            ? anonAvatarBadgeHtml(authorLabel, m.anonColor || '#4338ca', 34)
            : `<button type="button" class="sc-avatar-btn" data-sc-profile-nick="${esc(authorLabel)}" data-sc-profile-id="${esc(m.sender || '')}" title="View ${esc(authorLabel)}'s profile">${avatarHtml(authorLabel, m.avatar, 34)}</button>`;
          const nameHtml = isAnon
            ? `<span class="sc-nick-btn" style="cursor:default">${esc(authorLabel)}</span><span class="sc-anon-tag">ANON</span>${isAdminUser && m.adminRealNickname ? `<small class="muted" title="Visible only to Admin">(${esc(m.adminRealNickname)})</small>` : ''}`
            : `<button type="button" class="sc-nick-btn${isMe ? ' is-self' : ''}" data-sc-profile-nick="${esc(authorLabel)}" data-sc-profile-id="${esc(m.sender || '')}">${esc(authorLabel)}</button>`;
          const replyQuoteHtml = m.replyPreview
            ? `<div class="sc-dc-reply-head" data-sc-jump-msg="${esc(m.replyPreview.id)}"><span class="sc-dc-reply-spine" aria-hidden="true"></span><strong>@${esc(m.replyPreview.author)}</strong><span>${esc(m.replyPreview.snippet || 'Attachment')}</span></div>`
            : '';
          const attHtml = m.attachment
            ? `<div class="sc-att-row"><button type="button" class="sc-att-chip" data-sc-open-att="${esc(m.attachment.id)}" data-sc-att-name="${esc(m.attachment.filename)}" data-sc-att-mime="${esc(m.attachment.mimeType)}" title="Open ${esc(m.attachment.filename)}">${/^image\//i.test(m.attachment.mimeType || '') ? '🖼️' : '📎'} <span>${esc(m.attachment.filename)}</span> <small class="muted">${esc(formatFileBytes(m.attachment.sizeBytes))}</small></button></div>`
            : '';
          const reactHtml = renderReactionsBarHtml(m.reactions, 'global', m.id, canChat && !myMod.blocked);
          const dmBtnHtml = !isMe
            ? (isAnon
                ? `<button type="button" class="sc-act-ico" data-sc-anon-dm="${esc(m.id)}" title="DM ${esc(authorLabel)} anonymously (E2EE)">✉</button>`
                : `<button type="button" class="sc-act-ico" data-sc-open-dm="${esc(m.sender || '')}" data-sc-open-name="${esc(authorLabel)}" title="Direct message ${esc(authorLabel)}">✉</button>`)
            : '';
          const reportBtnHtml = !isMe
            ? `<button type="button" class="sc-act-ico" data-sc-report-msg="${esc(m.id)}" title="Report message">⚑</button>`
            : '';
          const adminBtnsHtml = isAdminUser
            ? `<button type="button" class="sc-act-ico is-danger" data-sc-admin-mod="delete" data-sc-mod-msg="${esc(m.id)}" title="Admin: Delete message">×</button>${!isMe ? `<button type="button" class="sc-act-ico is-danger" data-sc-admin-mod="mute_24h" data-sc-mod-msg="${esc(m.id)}" title="Admin: Mute real account 24h &amp; delete">🔇</button>` : ''}`
            : '';
          const quickReacts = !myMod.blocked
            ? QUICK_REACT_EMOJIS.map((em) => `<button type="button" class="sc-act-ico sc-act-emoji" data-sc-react-scope="global" data-sc-react-msg="${esc(m.id)}" data-sc-react-emoji="${esc(em)}" title="React ${esc(em)}">${em}</button>`).join('')
              + `<button type="button" class="sc-act-ico" data-sc-open-react-picker="${esc(m.id)}" data-sc-react-scope="global" title="Add reaction">☺+</button>`
            : '';
          return `${dividerHtml}<div class="sc-dc-msg sc-comm-msg${isGrouped ? ' is-grouped' : ''}${isMe ? ' is-me' : ''}${isAnon ? ' is-anon' : ''}" data-sc-msg-id="${esc(m.id || '')}" style="${isAnon && m.anonColor ? `--sc-anon-color:${esc(m.anonColor)}` : ''}">`
            + `${replyQuoteHtml}`
            + `<div class="sc-dc-row">`
            + (isGrouped
                ? `<span class="sc-dc-gutter-time" aria-hidden="true">${esc(formatDiscordClock(m.createdAt))}</span>`
                : `<div class="sc-dc-avatar-col">${avHtml}</div>`)
            + `<div class="sc-dc-content">`
            + (isGrouped ? '' : `<div class="sc-dc-meta">${nameHtml}<time class="sc-dc-time" title="${esc(formatDiscordTimestamp(m.createdAt, nowTs))}">${esc(formatDiscordTimestamp(m.createdAt, nowTs))}</time></div>`)
            + `${parsed.cleanText ? renderDiscordBodyHtml(parsed.cleanText) : ''}`
            + `${attHtml}`
            + `${parsed.share ? `<div class="sc-share-chip"><button type="button" class="primary-btn sc-open-share-btn" data-sc-share-url="${esc(parsed.share.url)}">${parsed.share.isPod ? 'Open & Join Pod →' : 'Open Playlist →'}</button></div>` : ''}`
            + `${parsed.roomCode ? `<div class="sc-share-chip"><button type="button" class="primary-btn sc-join-room-btn" data-sc-room="${esc(parsed.roomCode)}">Join Room ${esc(parsed.roomCode)} →</button></div>` : ''}`
            + `${reactHtml}`
            + `</div></div>`
            + `<div class="sc-msg-actions" role="toolbar" aria-label="Message actions">`
            + `${quickReacts}`
            + `<button type="button" class="sc-act-ico" data-sc-reply-id="${esc(m.id || '')}" data-sc-reply-author="${esc(authorLabel)}" data-sc-reply-anon="${isAnon ? '1' : '0'}" data-sc-reply-snip="${esc(formatChatPreviewSnippet(parsed.cleanText || m.attachment?.filename || '', 80))}" title="Reply">↩</button>`
            + `<button type="button" class="sc-act-ico" data-sc-mention="${esc(authorLabel)}" title="Mention @${esc(authorLabel)}">@</button>`
            + `${dmBtnHtml}${reportBtnHtml}${adminBtnsHtml}`
            + `</div></div>`;
        }).join('') : `<div class="sc-dc-welcome"><div class="sc-dc-welcome-ico">#</div><h3>Welcome to #Community!</h3><p class="muted">Say hi to classmates on break, send GIFs &amp; reactions, or flip <strong>🎭 Anon</strong> below.</p></div>`;

        bodyHtml = `<div class="sc-timeline sc-dc-timeline" id="sc-timeline">${rowsHtml}</div>`;
        const draft = chatDraftByKey.get('community') || '';
        const mentionCands = chatMentionOpen ? getMentionCandidates(chatMentionQuery) : [];
        const mentionPopHtml = chatMentionOpen && mentionCands.length
          ? `<div class="sc-mention-pop" id="sc-mention-pop">${mentionCands.map((c, idx) =>
              `<button type="button" class="sc-mention-item${idx === chatMentionActiveIdx ? ' is-active' : ''}" data-sc-mention-pick="${esc(c.label)}"><span><strong>@${esc(c.label)}</strong></span>${c.isAnon ? '<span class="sc-anon-tag">ANON</span>' : '<small class="muted">Member</small>'}</button>`
            ).join('')}</div>`
          : '';
        const shortcodePopHtml = !mentionPopHtml ? renderShortcodePopoverHtml() : '';
        const mediaPopHtml = renderChatMediaPopoverHtml();
        const replyBarHtml = chatReplyTarget
          ? `<div class="sc-composer-context"><span>↩ Replying to <strong>${esc(chatReplyTarget.author)}</strong>: ${esc(chatReplyTarget.snippet.slice(0, 48))}</span><button type="button" class="sc-act-ico" id="sc-clear-reply" aria-label="Cancel reply">×</button></div>`
          : '';
        const fileBarHtml = chatPendingFile
          ? `<div class="sc-composer-context"><span>📎 <strong>${esc(chatPendingFile.name)}</strong> (${esc(formatFileBytes(chatPendingFile.size))})</span><button type="button" class="sc-act-ico" id="sc-clear-file" aria-label="Remove file">×</button></div>`
          : '';
        const anonHintHtml = chatAnonMode
          ? `<div class="sc-composer-context is-anon-hint"><span>🎭 Posting as <strong>${esc(myAnonAlias.handle)}</strong> · Real account stays accountable</span></div>`
          : '';
        composerHtml = myMod.blocked
          ? `<div class="ai-composer-zone ai-codex-composer-zone"><div class="sc-mod-banner">${esc(myMod.banned ? 'Your account is banned from Study-OS chat.' : 'Your account is currently muted in Study-OS chat.')}</div></div>`
          : `<div class="ai-composer-zone ai-codex-composer-zone sc-dc-composer-zone">
            ${mediaPopHtml}${mentionPopHtml}${shortcodePopHtml}
            <form class="sc-dc-composer sc-composer${chatAnonMode ? ' is-anon-mode' : ''}" id="sc-chat-form">
              ${anonHintHtml}${replyBarHtml}${fileBarHtml}
              <input type="file" id="sc-file-input" accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.md,.csv,.py,.json" hidden>
              <div class="sc-dc-input-row">
                <button type="button" class="sc-dc-plus-btn" id="sc-attach-btn" title="Attach image, PDF, or study file (max 1.5 MB)" aria-label="Attach file">+</button>
                <textarea id="sc-chat-input" rows="1" maxlength="1500" placeholder="${esc(chatAnonMode ? `Message #Community as ${myAnonAlias.handle}` : 'Message #Community')}" ${chatSending ? 'disabled' : ''}>${esc(draft)}</textarea>
                <div class="sc-dc-input-tools">
                  <button type="button" class="sc-dc-gif-btn${chatMediaTab === 'gif' ? ' is-active' : ''}" id="sc-open-gif-btn" title="Send a GIF" aria-label="Open GIF picker">GIF</button>
                  <button type="button" class="sc-dc-tool-btn${chatMediaTab === 'emoji' && !chatReactTarget ? ' is-active' : ''}" id="sc-open-emoji-btn" title="Insert emoji" aria-label="Open emoji picker">☺</button>
                  <button type="submit" class="ai-send-circle ai-codex-send sc-dc-send" id="sc-send-btn" title="Send (Enter)" aria-label="Send message" ${chatSending || (!draft.trim() && !chatPendingFile) ? 'disabled' : ''}>
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12.5V3.5M4 7.5 8 3.5l4 4"/></svg>
                  </button>
                </div>
              </div>
              <div class="sc-dc-composer-foot">
                <div class="sc-layer-toggle" role="group" aria-label="Chat identity layer">
                  <button type="button" class="sc-layer-btn${!chatAnonMode ? ' is-active' : ''}" data-sc-layer="normal" title="Post with your real Study-OS profile">Normal</button>
                  <button type="button" class="sc-layer-btn${chatAnonMode ? ' is-active is-anon' : ''}" data-sc-layer="anon" title="Post anonymously as ${esc(myAnonAlias.handle)} — others can DM you anonymously (E2EE)">🎭 Anon</button>
                </div>
                <span class="sc-dc-hint muted">**bold** · ||spoiler|| · :emoji:</span>
              </div>
            </form>
          </div>`;
      }
    } else if (chatView === 'anon_dm' && anonDmThreadId) {
      const th = anonDmThread || (inboxData?.anonDmThreads || []).find((t) => t.threadId === anonDmThreadId) || {};
      const peerAlias = th.peerAlias || 'Anonymous';
      const myAliasLabel = th.myAlias || myAnonAlias.handle;
      const displayPeer = th.mutualReveal && th.peerRealNickname ? `${peerAlias} · ${th.peerRealNickname}` : peerAlias;
      const e2eeBadge = th.e2eeReady
        ? `<span class="sc-e2ee-pill" title="End-to-end encrypted (ECDH P-256 + AES-GCM-256)${anonDmSafetyCode ? ` · Safety code ${anonDmSafetyCode}` : ''}">🔒 E2EE${anonDmSafetyCode ? ` · ${esc(anonDmSafetyCode)}` : ''}</span>`
        : `<span class="sc-pill is-lock" title="Upgrades to E2EE automatically once peer opens Chat">🔒 Ready</span>`;
      subbarHtml = `
        <div class="ai-codex-subbar sc-dm-subbar">
          ${!isSplit ? '<button type="button" class="ai-codex-back-btn" id="sc-back-inbox" title="Back to Inbox">←</button>' : ''}
          <div class="sc-peer-header-btn" style="cursor:default">
            ${anonAvatarBadgeHtml(peerAlias, th.peerColor || '#4338ca', 30)}
            <span class="sc-peer-header-copy">
              <strong>${esc(displayPeer)}</strong>
              <small class="muted">${e2eeBadge}</small>
            </span>
          </div>
          <div class="ai-codex-sub-actions">
            <button type="button" class="mini-tool-btn${th.myReveal ? ' is-active' : ''}" id="sc-anon-reveal-btn" title="${th.mutualReveal ? 'Both revealed! Click to hide again' : th.myReveal ? 'Waiting for peer to also click Reveal' : 'Opt-in mutual reveal: only shows names if BOTH click Reveal'}">${th.mutualReveal ? 'Revealed' : th.myReveal ? 'Reveal ✓' : 'Reveal'}</button>
            <button type="button" class="ai-codex-icon-btn" id="sc-anon-block-btn" title="Block this anonymous peer silently (blocks real account)" aria-label="Block peer">🚫</button>
            <button type="button" class="ai-codex-icon-btn" id="sc-anon-report-btn" title="Report anonymous peer to Admin" aria-label="Report peer">⚑</button>
            <button type="button" class="ai-codex-icon-btn" id="sc-refresh-btn" title="Refresh thread" aria-label="Refresh">${uiIco('refresh', { size: 14 })}</button>
          </div>
        </div>`;
      const byIdMap = new Map(anonDmMessages.map((m) => [m.id, m]));
      let prevDay = '';
      let prevMine = null;
      let prevTs = 0;
      const timelineHtml = anonDmLoading && !anonDmMessages.length
        ? '<div class="sc-empty-state"><p class="muted">Decrypting anonymous thread…</p></div>'
        : anonDmMessages.length
          ? anonDmMessages.map((m) => {
              const rep = m.replyToId ? byIdMap.get(m.replyToId) : null;
              const dayKey = dayBucketKey(m.createdAt);
              const dividerHtml = dayKey && dayKey !== prevDay
                ? `<div class="sc-day-divider"><span>${esc(formatDiscordDayDivider(m.createdAt, nowTs))}</span></div>`
                : '';
              const isGrouped = !rep && dayKey === prevDay && prevMine === Boolean(m.isMine) && (Number(m.createdAt || 0) - prevTs) <= 300_000;
              prevDay = dayKey;
              prevMine = Boolean(m.isMine);
              prevTs = Number(m.createdAt || 0);
              const authorColor = m.isMine ? (myAnonAlias.color || '#0f766e') : (th.peerColor || '#4338ca');
              const repHtml = rep
                ? `<div class="sc-tg-reply" data-sc-jump-msg="${esc(rep.id)}"><strong>${esc(rep.isMine ? myAliasLabel : peerAlias)}</strong><span>${esc(formatChatPreviewSnippet(rep.text || rep.attachment?.filename || '', 60))}</span></div>`
                : '';
              const attHtml = m.attachment
                ? `<div class="sc-att-row"><button type="button" class="sc-att-chip" data-sc-open-att="${esc(m.attachment.id)}" data-sc-att-name="${esc(m.attachment.filename)}" data-sc-att-mime="${esc(m.attachment.mimeType)}" data-sc-att-enc="${m.attachment.isEncrypted ? '1' : '0'}" data-sc-att-spub="${esc(m.senderPubJwk || '')}">${m.attachment.isEncrypted ? '🔒' : '📎'} <span>${esc(m.attachment.filename)}</span> <small class="muted">${esc(formatFileBytes(m.attachment.sizeBytes))}</small></button></div>`
                : '';
              const reactHtml = renderReactionsBarHtml(m.reactions, 'anon_dm', m.id, canChat && !myMod.blocked);
              const quickReacts = canChat && !myMod.blocked
                ? QUICK_REACT_EMOJIS.map((em) => `<button type="button" class="sc-act-ico sc-act-emoji" data-sc-react-scope="anon_dm" data-sc-react-msg="${esc(m.id)}" data-sc-react-emoji="${esc(em)}" title="React ${esc(em)}">${em}</button>`).join('')
                  + `<button type="button" class="sc-act-ico" data-sc-open-react-picker="${esc(m.id)}" data-sc-react-scope="anon_dm" title="Add reaction">☺+</button>`
                : '';
              return dividerHtml + renderTelegramBubbleRow({
                rawText: m.text || '',
                clockLabel: formatDiscordClock(m.createdAt),
                fullTimeLabel: formatDiscordTimestamp(m.createdAt, nowTs),
                isMine: Boolean(m.isMine),
                isGrouped,
                isAnon: true,
                isEncrypted: Boolean(m.isEncrypted),
                replyHtml: repHtml,
                attHtml,
                reactHtml,
                quickReacts,
                msgId: m.id || '',
                replyAuthor: m.isMine ? myAliasLabel : peerAlias,
                replyAnon: true,
                replySnip: formatChatPreviewSnippet(m.text || m.attachment?.filename || '', 70),
                anonColor: authorColor,
              });
            }).join('')
          : `<div class="sc-dc-welcome">${anonAvatarBadgeHtml(peerAlias, th.peerColor || '#4338ca', 48)}<h3>${esc(peerAlias)}</h3><p class="muted">🔒 End-to-end encrypted anonymous thread. Messages, GIFs &amp; files stay private unless you both click <strong>Reveal</strong>.</p></div>`;
      bodyHtml = `
        ${!canChat ? '<div class="sc-focus-bar">Exercise focus · Previous messages stay readable. Live sending unlocks outside exercises, on break, or 18:00–22:30 Oslo.</div>' : ''}
        <div class="sc-timeline sc-tg-timeline" id="sc-timeline">${timelineHtml}</div>`;
      const draft = chatDraftByKey.get(`anon_dm:${anonDmThreadId}`) || '';
      const shortcodePopHtml = renderShortcodePopoverHtml();
      const mediaPopHtml = renderChatMediaPopoverHtml();
      const replyBarHtml = chatReplyTarget
        ? `<div class="sc-composer-context"><span>↩ Replying to <strong>${esc(chatReplyTarget.author)}</strong>: ${esc(chatReplyTarget.snippet.slice(0, 48))}</span><button type="button" class="sc-act-ico" id="sc-clear-reply" aria-label="Cancel reply">×</button></div>`
        : '';
      const fileBarHtml = chatPendingFile
        ? `<div class="sc-composer-context"><span>🔒📎 <strong>${esc(chatPendingFile.name)}</strong> (${esc(formatFileBytes(chatPendingFile.size))})</span><button type="button" class="sc-act-ico" id="sc-clear-file" aria-label="Remove file">×</button></div>`
        : '';
      composerHtml = myMod.blocked
        ? `<div class="ai-composer-zone ai-codex-composer-zone"><div class="sc-mod-banner">${esc(myMod.banned ? 'Your account is banned from Study-OS chat.' : 'Your account is currently muted in Study-OS chat.')}</div></div>`
        : canChat
          ? `<div class="ai-composer-zone ai-codex-composer-zone sc-dc-composer-zone">
              ${mediaPopHtml}${shortcodePopHtml}
              <form class="sc-dc-composer sc-composer is-anon-mode" id="sc-chat-form">
                ${replyBarHtml}${fileBarHtml}
                <input type="file" id="sc-file-input" accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.md,.csv,.py,.json" hidden>
                <div class="sc-dc-input-row">
                  <button type="button" class="sc-dc-plus-btn" id="sc-attach-btn" title="Share encrypted image, PDF, or file (max 1.5 MB)" aria-label="Attach encrypted file">+</button>
                  <textarea id="sc-chat-input" rows="1" maxlength="1500" placeholder="🔒 Message ${esc(peerAlias)}…" ${chatSending ? 'disabled' : ''}>${esc(draft)}</textarea>
                  <div class="sc-dc-input-tools">
                    <button type="button" class="sc-dc-gif-btn${chatMediaTab === 'gif' ? ' is-active' : ''}" id="sc-open-gif-btn" title="Send encrypted GIF" aria-label="Open GIF picker">GIF</button>
                    <button type="button" class="sc-dc-tool-btn${chatMediaTab === 'emoji' && !chatReactTarget ? ' is-active' : ''}" id="sc-open-emoji-btn" title="Insert emoji" aria-label="Open emoji picker">☺</button>
                    <button type="submit" class="ai-send-circle ai-codex-send sc-dc-send" id="sc-send-btn" title="Send encrypted (Enter)" aria-label="Send encrypted message" ${chatSending || (!draft.trim() && !chatPendingFile) ? 'disabled' : ''}>
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12.5V3.5M4 7.5 8 3.5l4 4"/></svg>
                    </button>
                  </div>
                </div>
                <div class="sc-dc-composer-foot"><small class="muted">🔒 You: <strong>${esc(myAliasLabel)}</strong></small><span class="sc-dc-hint muted">E2EE · GIFs &amp; files</span></div>
              </form>
            </div>`
          : `<div class="sc-locked-composer"><span>${uiIco('lock', { size: 13 })} Live messaging pauses during active exercises</span></div>`;
    } else if (chatView === 'dm' && chatPeerId) {
      const contact = (inboxData?.contacts || []).find((c) => c.id === chatPeerId);
      const peerName = contact?.nickname || chatPeerName || 'Classmate';
      const peerAvatar = contact?.avatar || '';
      const peerOnline = contact?.mode === 'working' || contact?.mode === 'break';
      const meName = inboxData?.me?.nickname || 'You';
      const peerPres = formatContactPresence(contact, nowTs);
      const events = buildPeerTimeline(inboxData, chatPeerId);

      subbarHtml = `
        <div class="ai-codex-subbar sc-dm-subbar">
          ${!isSplit ? '<button type="button" class="ai-codex-back-btn" id="sc-back-inbox" title="Back to Inbox">←</button>' : ''}
          <button type="button" class="sc-peer-header-btn" data-sc-profile-id="${esc(chatPeerId)}" data-sc-profile-nick="${esc(peerName)}" title="Inspect ${esc(peerName)}'s profile">
            <span class="lb-avatar-wrap">${avatarHtml(peerName, peerAvatar, 32)}${peerOnline ? `<span class="lb-online-dot ${contact?.mode === 'break' ? 'is-break' : ''}"></span>` : ''}</span>
            <span class="sc-peer-header-copy">
              <strong>${esc(peerName)}</strong>
              <small class="sc-peer-status${peerPres.isLive ? (peerPres.isBreak ? ' is-break' : ' is-live') : ' muted'}">${esc(peerPres.text)}</small>
            </span>
          </button>
          <div class="ai-codex-sub-actions">
            <button type="button" class="mini-tool-btn sc-duel-mini-btn" id="sc-dm-duel-btn" title="Challenge ${esc(peerName)} to a 1v1 Duel">${uiIco('swords', { size: 13 })} Duel</button>
            <button type="button" class="ai-codex-icon-btn" id="sc-refresh-btn" title="Refresh thread" aria-label="Refresh">${uiIco('refresh', { size: 14 })}</button>
          </div>
        </div>`;

      let prevDay = '';
      let prevSenderKey = '';
      let prevTs = 0;
      const timelineHtml = events.length
        ? events.map((ev) => {
            const evTs = Number(ev.ts || 0);
            const dayKey = dayBucketKey(evTs);
            const dividerHtml = dayKey && dayKey !== prevDay
              ? `<div class="sc-day-divider"><span>${esc(formatDiscordDayDivider(evTs, nowTs))}</span></div>`
              : '';
            if (ev.kind === 'duel') {
              prevDay = dayKey;
              prevSenderKey = '';
              prevTs = evTs;
              const d = ev.data;
              const isAsync = Boolean(d.isAsync && d.roomCode);
              const sm = d.roomClosed && d.myScore != null && d.oppScore != null
                ? (d.myScore > d.oppScore
                    ? { label: `Won ${d.myScore}–${d.oppScore}`, cls: 'is-accepted' }
                    : d.myScore < d.oppScore
                      ? { label: `Lost ${d.myScore}–${d.oppScore}`, cls: 'is-declined' }
                      : { label: `Draw ${d.myScore}–${d.oppScore}`, cls: 'is-started' })
                : isAsync && d.status === 'pending'
                  ? { label: '24h Async', cls: 'is-pending' }
                  : duelStatusMeta(d.status);
              const subj = Object.hasOwn(DUEL_SUBJ_LABELS, d.subject) ? DUEL_SUBJ_LABELS[d.subject] : 'Mixed BI';
              const eloTag = d.roomClosed && d.myEloDelta != null
                ? ` · <strong>${d.myEloDelta > 0 ? '+' : ''}${d.myEloDelta} Elo</strong>`
                : '';
              const acts = [];
              if (d.direction === 'incoming' && d.status === 'pending' && isAsync) {
                acts.push(`<button type="button" class="primary-btn sc-mini-act" data-sc-duel-act="play-async" data-sc-duel-id="${esc(d.id)}">${uiIco('zap', { size: 13 })} Play Same 6 Qs →</button>`);
                acts.push(`<button type="button" class="ghost-btn sc-mini-act" data-sc-duel-act="decline" data-sc-duel-id="${esc(d.id)}">Decline</button>`);
              } else if (d.direction === 'incoming' && d.status === 'pending') {
                acts.push(`<button type="button" class="primary-btn sc-mini-act" data-sc-duel-act="accept" data-sc-duel-id="${esc(d.id)}">Accept ${uiIco('check', { size: 13 })}</button>`);
                acts.push(`<button type="button" class="ghost-btn sc-mini-act" data-sc-duel-act="decline" data-sc-duel-id="${esc(d.id)}">Decline</button>`);
              } else if (d.direction === 'outgoing' && d.status === 'accepted') {
                acts.push(`<button type="button" class="primary-btn sc-mini-act" data-sc-duel-act="proceed" data-sc-duel-id="${esc(d.id)}">Start Duel →</button>`);
                acts.push(`<button type="button" class="ghost-btn sc-mini-act" data-sc-duel-act="cancel" data-sc-duel-id="${esc(d.id)}">Cancel</button>`);
              } else if (d.direction === 'outgoing' && d.status === 'pending' && isAsync) {
                acts.push(`<button type="button" class="ghost-btn sc-mini-act" data-sc-duel-view="${esc(d.roomCode)}">View Your Run</button>`);
                acts.push(`<button type="button" class="ghost-btn sc-mini-act" data-sc-duel-act="cancel" data-sc-duel-id="${esc(d.id)}">Cancel</button>`);
              } else if (d.status === 'pending' || d.status === 'accepted') {
                acts.push(`<button type="button" class="ghost-btn sc-mini-act" data-sc-duel-act="cancel" data-sc-duel-id="${esc(d.id)}">Cancel</button>`);
              } else {
                if (d.roomCode && (d.roomClosed || d.status === 'started')) {
                  acts.push(`<button type="button" class="ghost-btn sc-mini-act" data-sc-duel-view="${esc(d.roomCode)}">View Review</button>`);
                }
                acts.push(`<button type="button" class="ghost-btn sc-mini-act" data-sc-duel-rematch="${esc(d.subject || 'mixed')}">${uiIco('swords', { size: 13 })} Rematch</button>`);
              }
              return `${dividerHtml}<div class="sc-dc-embed-row"><div class="sc-duel-card ${sm.cls}">`
                + `<div class="sc-duel-top"><span>${isAsync ? uiIco('zap', { size: 13 }) : uiIco('swords', { size: 13 })} ${d.direction === 'incoming' ? `${esc(peerName)} challenged you` : 'You sent a duel'}</span><span class="sc-duel-pill ${sm.cls}">${esc(sm.label)}</span></div>`
                + `<div class="sc-duel-sub">${esc(subj)}${eloTag} · <small>${esc(formatRelativeShort(d.updatedAt || d.createdAt, nowTs))}</small></div>`
                + `${d.note ? `<div class="sc-duel-note">“${esc(d.note)}”</div>` : ''}`
                + `${acts.length ? `<div class="sc-duel-acts">${acts.join('')}</div>` : ''}`
                + `</div></div>`;
            }
            const m = ev.data;
            const parsed = window.StudyCommunity?.parseMessageDisplay?.(m.message) || { cleanText: m.message, share: null, roomCode: '' };
            const authorName = ev.fromMe ? meName : peerName;
            if (parsed.share) {
              prevDay = dayKey;
              prevSenderKey = '';
              prevTs = evTs;
              const cleanTitle = parsed.cleanText.replace(/^(?:📚\s*)?(?:Shared playlist|Study Together invite)\s*:\s*/i, '').trim() || 'Shared Study Task';
              return `${dividerHtml}<div class="sc-tg-row sc-tg-embed${ev.fromMe ? ' is-me' : ' is-peer'}">`
                + `<div class="sc-share-card"><div class="sc-share-head"><span>${uiIco('book', { size: 13 })} ${parsed.share.isPod ? 'Study Together Invite' : 'Shared Task / Playlist'}</span><small class="muted">${esc(formatDiscordClock(m.createdAt))}</small></div><div class="sc-share-title">${esc(cleanTitle)}</div><button type="button" class="primary-btn sc-open-share-btn" data-sc-share-url="${esc(parsed.share.url)}">${parsed.share.isPod ? 'Open & Join Pod →' : 'Open Playlist →'}</button></div>`
                + `</div>`;
            }
            const dmRep = parseInlineDmReply(parsed.cleanText);
            const senderKey = ev.fromMe ? 'me' : 'peer';
            const isGrouped = !dmRep.quoteAuthor && dayKey === prevDay && senderKey === prevSenderKey && (evTs - prevTs) <= 300_000;
            prevDay = dayKey;
            prevSenderKey = senderKey;
            prevTs = evTs;
            const repHtml = dmRep.quoteAuthor
              ? `<div class="sc-tg-reply"><strong>${esc(dmRep.quoteAuthor)}</strong><span>${esc(dmRep.quoteText)}</span></div>`
              : '';
            const reactHtml = renderReactionsBarHtml(m.reactions, 'dm', m.id, canChat && !myMod.blocked);
            const quickReacts = canChat && !myMod.blocked && m.id
              ? QUICK_REACT_EMOJIS.map((em) => `<button type="button" class="sc-act-ico sc-act-emoji" data-sc-react-scope="dm" data-sc-react-msg="${esc(m.id)}" data-sc-react-emoji="${esc(em)}" title="React ${esc(em)}">${em}</button>`).join('')
                + `<button type="button" class="sc-act-ico" data-sc-open-react-picker="${esc(m.id)}" data-sc-react-scope="dm" title="Add reaction">☺+</button>`
              : '';
            const snip = formatChatPreviewSnippet(dmRep.body || parsed.cleanText || '', 75);
            return dividerHtml + renderTelegramBubbleRow({
              rawText: dmRep.body,
              clockLabel: formatDiscordClock(m.createdAt),
              fullTimeLabel: formatDiscordTimestamp(m.createdAt, nowTs),
              isMine: Boolean(ev.fromMe),
              isGrouped,
              isAnon: false,
              isEncrypted: false,
              replyHtml: repHtml,
              attHtml: '',
              roomCode: parsed.roomCode || '',
              reactHtml,
              quickReacts,
              msgId: m.id || '',
              replyAuthor: authorName,
              replyAnon: false,
              replySnip: snip,
            });
          }).join('')
        : `<div class="sc-dc-welcome">${avatarHtml(peerName, peerAvatar, 54)}<h3>${esc(peerName)}</h3><p class="muted">This is the beginning of your direct message history with <strong>${esc(peerName)}</strong>.${canChat ? ' Send a message, GIF, or emoji below!' : ''}</p></div>`;

      bodyHtml = `
        ${!canChat ? '<div class="sc-focus-bar">Exercise focus · Shared tasks &amp; duel history shown. Live DMs unlock outside exercises, on break, or 18:00–22:30 Oslo.</div>' : ''}
        <div class="sc-timeline sc-tg-timeline" id="sc-timeline">${timelineHtml}</div>`;

      const draft = chatDraftByKey.get(`dm:${chatPeerId}`) || '';
      const shortcodePopHtml = renderShortcodePopoverHtml();
      const mediaPopHtml = renderChatMediaPopoverHtml();
      const replyBarHtml = chatReplyTarget
        ? `<div class="sc-composer-context"><span>↩ Replying to <strong>${esc(chatReplyTarget.author)}</strong>: ${esc(chatReplyTarget.snippet.slice(0, 48))}</span><button type="button" class="sc-act-ico" id="sc-clear-reply" aria-label="Cancel reply">×</button></div>`
        : '';
      composerHtml = myMod.blocked
        ? `<div class="ai-composer-zone ai-codex-composer-zone"><div class="sc-mod-banner">${esc(myMod.banned ? 'Your account is banned from Study-OS chat.' : 'Your account is currently muted in Study-OS chat.')}</div></div>`
        : canChat
          ? `<div class="ai-composer-zone ai-codex-composer-zone sc-dc-composer-zone">
              ${mediaPopHtml}${shortcodePopHtml}
              <form class="sc-dc-composer sc-composer" id="sc-chat-form">
                ${replyBarHtml}
                <div class="sc-dc-input-row">
                  <textarea id="sc-chat-input" rows="1" maxlength="1500" placeholder="Message @${esc(peerName)}" ${chatSending ? 'disabled' : ''}>${esc(draft)}</textarea>
                  <div class="sc-dc-input-tools">
                    <button type="button" class="sc-dc-gif-btn${chatMediaTab === 'gif' ? ' is-active' : ''}" id="sc-open-gif-btn" title="Send a GIF" aria-label="Open GIF picker">GIF</button>
                    <button type="button" class="sc-dc-tool-btn${chatMediaTab === 'emoji' && !chatReactTarget ? ' is-active' : ''}" id="sc-open-emoji-btn" title="Insert emoji" aria-label="Open emoji picker">☺</button>
                    <button type="submit" class="ai-send-circle ai-codex-send sc-dc-send" id="sc-send-btn" title="Send (Enter)" aria-label="Send message" ${chatSending || !draft.trim() ? 'disabled' : ''}>
                      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12.5V3.5M4 7.5 8 3.5l4 4"/></svg>
                    </button>
                  </div>
                </div>
              </form>
            </div>`
          : `<div class="sc-locked-composer"><span>${uiIco('lock', { size: 13 })} Live messaging pauses during active exercises</span></div>`;
    } else if (isSplit) {
      subbarHtml = `
        <div class="ai-codex-subbar">
          <span class="ai-codex-sub-title">Study Chat</span>
          <div class="ai-codex-sub-actions">
            <button type="button" class="ai-codex-icon-btn" id="sc-refresh-btn" title="Refresh inbox" aria-label="Refresh">${uiIco('refresh', { size: 14 })}</button>
          </div>
        </div>`;
      bodyHtml = `
        <div class="sc-empty-state">
          <div class="sc-empty-ico" aria-hidden="true">${uiIco('message', { size: 28, stroke: 1.6 })}</div>
          <h3>Pick a conversation</h3>
          <p class="muted">Select any classmate on the left to message them or jump into <strong># Community Chat</strong>.</p>
          <button type="button" class="primary-btn" id="sc-stage-open-comm">Open # Community →</button>
        </div>`;
    }

    let mainContentHtml = '';
    if (signedIn && inboxData && isSplit) {
      const railHtml = renderChatRailHtml({ data: inboxData, nowTs, canChat, avatarHtml, isSplit: true });
      mainContentHtml = `
        <div class="sc-split-shell">
          <aside class="sc-rail-col" aria-label="Conversations and classmates">
            ${railHtml}
          </aside>
          <section class="sc-stage-col" aria-label="Active conversation">
            ${subbarHtml}
            ${bodyHtml}
            ${composerHtml}
          </section>
        </div>`;
    } else if (signedIn && inboxData && chatView === 'inbox') {
      const railHtml = renderChatRailHtml({ data: inboxData, nowTs, canChat, avatarHtml, isSplit: false });
      mainContentHtml = `<div class="sc-single-rail">${railHtml}</div>`;
    } else {
      mainContentHtml = `${subbarHtml}${bodyHtml}${composerHtml}`;
    }

    pane.innerHTML = `
      <div class="ai-pane-resize-handle ai-codex-resize" id="ai-pane-resize" title="Drag to resize panel" aria-hidden="true"></div>
      <div class="ai-mobile-grabber" aria-hidden="true"></div>
      ${renderTopTabbarHtml(side)}
      ${mainContentHtml}
    `;

    updatePaneNarrowClass(pane);
    bindResizeHandle(pane);
    bindCommonTabbarEvents(pane);
    bindSocialChatEvents(pane, draftKey, prevFocus, prevSelStart, prevSelEnd);
    const railScroll = pane.querySelector('#sc-rail-scroll');
    if (railScroll && prevRailScroll > 0) railScroll.scrollTop = prevRailScroll;
    if (prevSearchFocus) {
      const sEl = pane.querySelector('#sc-rail-search');
      if (sEl) {
        sEl.focus({ preventScroll: true });
        if (prevSearchPos != null) {
          try { sEl.setSelectionRange(prevSearchPos, prevSearchPos); } catch {}
        }
      }
    }
    const tl = pane.querySelector('#sc-timeline');
    if (tl) tl.scrollTop = tl.scrollHeight;
  }

  function bindCommonTabbarEvents(pane) {
    pane.querySelector('#ai-tutor-close')?.addEventListener('click', () => close());
    pane.querySelector('#sc-split-toggle')?.addEventListener('click', () => {
      if (isChatSplitActive()) {
        setChatSplitPref('compact');
      } else {
        setChatSplitPref('split');
        if (chatView === 'inbox') {
          const threads = buildDirectThreads(inboxData);
          if (threads.length) {
            chatPeerId = threads[0].peerId;
            chatPeerName = threads[0].name;
            chatView = 'dm';
            markPeerDmSeen(chatPeerId, Date.now());
          } else {
            chatView = 'community';
          }
        }
      }
      renderPane({ preserveChatFocus: false });
    });
    pane.querySelector('#ai-dock-flip')?.addEventListener('click', () => {
      setDockSide(getDockSide() === 'right' ? 'left' : 'right');
      renderPane({ focusInput: paneTab === 'ai' });
    });
    pane.querySelectorAll('[data-pane-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.paneTab === 'chat' ? 'chat' : 'ai';
        if (nextTab === paneTab) return;
        paneTab = nextTab;
        popoverMode = '';
        syncBodyClasses();
        if (paneTab === 'chat') {
          renderPane();
          refreshInbox({ silent: Boolean(inboxData) });
          prefetchChatMedia();
        } else {
          unreadAiCount = 0;
          updateChatBadgeDot();
          stopInboxPoll();
          scheduleBgInboxPoll();
          renderPane({ focusInput: true });
        }
      });
    });
  }

  function bindSocialChatEvents(pane, draftKey, prevFocus, prevSelStart, prevSelEnd) {
    pane.querySelector('#sc-signin-btn')?.addEventListener('click', async () => {
      await window.StudyCommunity?.requireProfile?.({ allowDemo: true, forcePrompt: true });
      if (window.StudyCommunity?.isSignedIn?.()) refreshInbox();
    });
    pane.querySelector('#sc-refresh-btn')?.addEventListener('click', () => refreshInbox());
    pane.querySelector('#sc-retry-btn')?.addEventListener('click', () => refreshInbox());
    pane.querySelector('#sc-back-inbox')?.addEventListener('click', () => {
      chatView = 'inbox';
      chatNewPickerOpen = false;
      chatReplyTarget = null;
      chatPendingFile = null;
      chatMentionOpen = false;
      chatShortcodeOpen = false;
      chatMediaTab = '';
      chatReactTarget = null;
      renderPane();
    });
    pane.querySelector('#sc-open-community')?.addEventListener('click', () => {
      chatView = 'community';
      chatReplyTarget = null;
      chatPendingFile = null;
      chatMediaTab = '';
      chatReactTarget = null;
      renderPane({ preserveChatFocus: true });
    });
    pane.querySelectorAll('[data-sc-open-anon-dm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = btn.dataset.scOpenAnonDm || '';
        if (!tid) return;
        anonDmThreadId = tid;
        chatReplyTarget = null;
        chatPendingFile = null;
        chatView = 'anon_dm';
        renderPane({ preserveChatFocus: true });
        loadAnonDmThread(tid);
      });
    });
    pane.querySelectorAll('[data-sc-layer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chatAnonMode = btn.dataset.scLayer === 'anon';
        renderPane({ preserveChatFocus: true });
      });
    });
    pane.querySelectorAll('[data-sc-reply-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chatReplyTarget = {
          id: btn.dataset.scReplyId || '',
          author: btn.dataset.scReplyAuthor || 'Student',
          isAnon: btn.dataset.scReplyAnon === '1',
          snippet: btn.dataset.scReplySnip || '',
        };
        renderPane({ preserveChatFocus: true });
      });
    });
    pane.querySelector('#sc-clear-reply')?.addEventListener('click', () => {
      chatReplyTarget = null;
      renderPane({ preserveChatFocus: true });
    });
    pane.querySelector('#sc-clear-file')?.addEventListener('click', () => {
      chatPendingFile = null;
      renderPane({ preserveChatFocus: true });
    });
    pane.querySelector('#sc-attach-btn')?.addEventListener('click', () => {
      pane.querySelector('#sc-file-input')?.click();
    });
    pane.querySelector('#sc-file-input')?.addEventListener('change', (ev) => {
      const f = ev.target?.files?.[0];
      if (f) pickChatAttachmentFile(f);
      ev.target.value = '';
    });
    pane.querySelectorAll('[data-sc-jump-msg]').forEach((el) => {
      el.addEventListener('click', () => {
        const target = pane.querySelector(`[data-sc-msg-id="${CSS.escape(el.dataset.scJumpMsg || '')}"]`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('is-highlight');
          setTimeout(() => target.classList.remove('is-highlight'), 1400);
        }
      });
    });
    pane.querySelectorAll('[data-sc-mention]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const handle = btn.dataset.scMention || '';
        const inp = pane.querySelector('#sc-chat-input');
        if (!handle || !inp) return;
        const prefix = inp.value && !/\s$/.test(inp.value) ? ' ' : '';
        inp.value = `${inp.value}${prefix}@${handle} `;
        if (draftKey) chatDraftByKey.set(draftKey, inp.value);
        inp.focus();
        if (pane.querySelector('#sc-send-btn')) pane.querySelector('#sc-send-btn').disabled = false;
      });
    });
    pane.querySelectorAll('[data-sc-mention-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const handle = btn.dataset.scMentionPick || '';
        const inp = pane.querySelector('#sc-chat-input');
        if (!handle || !inp) return;
        inp.value = inp.value.replace(/@[^\s@]*$/, `@${handle} `);
        if (draftKey) chatDraftByKey.set(draftKey, inp.value);
        chatMentionOpen = false;
        chatMentionQuery = '';
        renderPane({ preserveChatFocus: true });
      });
    });
    pane.querySelectorAll('[data-sc-anon-dm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const msgId = btn.dataset.scAnonDm || '';
        if (!msgId) return;
        btn.disabled = true;
        try {
          if (inboxData?.me?.id) await window.StudyChatE2EE?.ensureRegistered?.(inboxData.me.id).catch(() => {});
          const res = await window.StudyCommunity.startAnonDm(msgId);
          if (res?.thread?.threadId) {
            anonDmThreadId = res.thread.threadId;
            anonDmThread = res.thread;
            chatReplyTarget = null;
            chatPendingFile = null;
            chatView = 'anon_dm';
            renderPane({ preserveChatFocus: true });
            await loadAnonDmThread(anonDmThreadId);
            refreshInbox({ silent: true }).catch(() => {});
          }
        } catch (err) {
          toast(err?.message || 'Could not start anonymous DM.');
          btn.disabled = false;
        }
      });
    });
    pane.querySelectorAll('[data-sc-open-att]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openChatAttachment(
          {
            id: btn.dataset.scOpenAtt,
            filename: btn.dataset.scAttName,
            mimeType: btn.dataset.scAttMime,
            isEncrypted: btn.dataset.scAttEnc === '1',
          },
          {
            isAnonDm: chatView === 'anon_dm',
            peerPubJwk: anonDmThread?.peerPubJwk || '',
            senderPubJwk: btn.dataset.scAttSpub || '',
          }
        );
      });
    });
    pane.querySelectorAll('[data-sc-report-msg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const msgId = btn.dataset.scReportMsg || '';
        if (!msgId) return;
        const reason = window.prompt('Why are you reporting this message? (Sent privately to Admin — real account is reviewed)') || '';
        if (!reason.trim()) return;
        try {
          await window.StudyCommunity.reportChatMessage({ scope: 'global', messageId: msgId, reason: reason.trim() });
          toast('Report sent to Admin — thank you for keeping Study-OS safe.');
        } catch (err) {
          toast(err?.message || 'Could not send report.');
        }
      });
    });
    pane.querySelectorAll('[data-sc-admin-mod]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.scAdminMod;
        const msgId = btn.dataset.scModMsg;
        if (!action || !msgId) return;
        if (action === 'mute_24h' && !window.confirm('Mute the real account behind this message for 24h and delete this message?')) return;
        btn.disabled = true;
        try {
          const res = await window.StudyCommunity.adminModerateChat({ action, messageId: msgId });
          toast(action === 'delete' ? 'Message deleted.' : `Muted ${res?.targetNickname || 'account'} for 24h & removed message.`);
          await refreshInbox({ silent: true });
        } catch (err) {
          toast(err?.message || 'Moderation failed.');
          btn.disabled = false;
        }
      });
    });
    pane.querySelector('#sc-anon-reveal-btn')?.addEventListener('click', async (ev) => {
      if (!anonDmThreadId) return;
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const nextWant = !anonDmThread?.myReveal;
        const res = await window.StudyCommunity.toggleAnonDmReveal(anonDmThreadId, nextWant);
        toast(res?.mutualReveal
          ? 'Both revealed! You can now see each other’s Study-OS nicknames.'
          : nextWant
            ? 'Reveal requested — your real name stays hidden until they also click Reveal.'
            : 'Identity hidden again.');
        await loadAnonDmThread(anonDmThreadId);
        refreshInbox({ silent: true }).catch(() => {});
      } catch (err) {
        toast(err?.message || 'Could not update reveal preference.');
        btn.disabled = false;
      }
    });
    pane.querySelector('#sc-anon-block-btn')?.addEventListener('click', async () => {
      if (!anonDmThreadId) return;
      if (!window.confirm('Block this anonymous peer? Their underlying real account will be blocked across Study-OS without revealing who they are.')) return;
      try {
        await window.StudyCommunity.blockAnonPeer({ threadId: anonDmThreadId });
        toast('Anonymous peer blocked.');
        anonDmThreadId = '';
        anonDmThread = null;
        anonDmMessages = [];
        chatView = 'inbox';
        await refreshInbox({ silent: true });
        renderPane();
      } catch (err) {
        toast(err?.message || 'Could not block peer.');
      }
    });
    pane.querySelector('#sc-anon-report-btn')?.addEventListener('click', async () => {
      if (!anonDmThreadId) return;
      const reason = window.prompt('Why are you reporting this anonymous peer? (Admin can mute/ban their underlying real account)') || '';
      if (!reason.trim()) return;
      try {
        await window.StudyCommunity.reportChatMessage({ scope: 'anon_dm', threadId: anonDmThreadId, reason: reason.trim() });
        toast('Report submitted to Admin.');
      } catch (err) {
        toast(err?.message || 'Could not submit report.');
      }
    });
    pane.querySelector('#sc-open-agent-notes')?.addEventListener('click', () => {
      chatView = 'agent_notes';
      if (Array.isArray(inboxData?.agentNotes)) {
        const nowRead = Date.now();
        inboxData.agentNotes.forEach((n) => { if (!n.readAt) n.readAt = nowRead; });
        inboxData.unreadAgentNotes = 0;
      }
      updateChatBadgeDot();
      window.StudyCommunity?.markAgentNotesRead?.().catch(() => {});
      renderPane();
    });
    pane.querySelector('#sc-stage-open-comm')?.addEventListener('click', () => {
      chatView = 'community';
      renderPane({ preserveChatFocus: true });
    });
    pane.querySelectorAll('[data-sc-rail-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextF = btn.dataset.scRailFilter || 'all';
        chatRailFilter = nextF;
        chatPickerQuery = '';
        renderPane({ preserveChatFocus: false });
      });
    });
    pane.querySelector('#sc-rail-search')?.addEventListener('input', (ev) => {
      chatPickerQuery = ev.target.value || '';
      const pos = ev.target.selectionStart;
      renderPane({ preserveChatFocus: false });
      const el = document.getElementById('sc-rail-search');
      if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(pos, pos); } catch {} }
    });
    pane.querySelector('#sc-rail-search-clear')?.addEventListener('click', () => {
      chatPickerQuery = '';
      renderPane({ preserveChatFocus: false });
      document.getElementById('sc-rail-search')?.focus({ preventScroll: true });
    });
    pane.querySelector('#sc-new-dm-btn')?.addEventListener('click', () => {
      chatRailFilter = 'people';
      chatPickerQuery = '';
      renderPane({ preserveChatFocus: false });
      pane.querySelector('#sc-rail-search')?.focus();
    });
    pane.querySelectorAll('[data-sc-open-dm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chatPeerId = btn.dataset.scOpenDm || '';
        chatPeerName = btn.dataset.scOpenName || 'Classmate';
        chatView = 'dm';
        chatNewPickerOpen = false;
        chatReplyTarget = null;
        chatPendingFile = null;
        chatMediaTab = '';
        chatReactTarget = null;
        markPeerDmSeen(chatPeerId, Date.now());
        renderPane({ preserveChatFocus: true });
      });
    });
    pane.querySelectorAll('[data-sc-profile-nick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.StudyCommunity?.openMemberProfile?.({
          id: btn.dataset.scProfileId || '',
          nickname: btn.dataset.scProfileNick || '',
        });
      });
    });
    pane.querySelector('#sc-dm-duel-btn')?.addEventListener('click', () => {
      if (!chatPeerId) return;
      window.StudyDuels?.openChallengeModal?.({ id: chatPeerId, nickname: chatPeerName || 'Classmate' });
    });
    pane.querySelectorAll('[data-sc-duel-rematch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!chatPeerId) return;
        window.StudyDuels?.openChallengeModal?.({ id: chatPeerId, nickname: chatPeerName || 'Classmate', subject: btn.dataset.scDuelRematch });
      });
    });
    pane.querySelectorAll('[data-sc-duel-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.scDuelAct;
        const id = btn.dataset.scDuelId;
        if (!act || !id) return;
        btn.disabled = true;
        try {
          if (act === 'accept' || act === 'decline') {
            await window.StudyCommunity.duelRequest(`/${id}/respond`, { action: act });
            toast(act === 'accept' ? 'Duel accepted.' : 'Duel declined.');
          } else if (act === 'play-async') {
            const res = await window.StudyCommunity.duelRequest(`/${id}/play`, {});
            if (res?.code) {
              close();
              window.StudyRooms?.enterDuelRoom?.(res.code);
              return;
            }
          } else if (act === 'proceed') {
            const res = await window.StudyCommunity.duelRequest(`/${id}/proceed`, {});
            if (res?.code) {
              close();
              window.StudyRooms?.enterDuelRoom?.(res.code);
              return;
            }
          } else if (act === 'cancel') {
            await window.StudyCommunity.duelRequest(`/${id}/cancel`, {});
            toast('Duel invite cancelled.');
          }
          window.StudyDuels?.pollNow?.();
          await refreshInbox({ silent: true });
        } catch (err) {
          toast(err?.message || 'Could not update duel invite.');
          btn.disabled = false;
        }
      });
    });
    pane.querySelectorAll('[data-sc-duel-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const roomCode = btn.dataset.scDuelView;
        if (!roomCode) return;
        close();
        window.StudyRooms?.enterDuelRoom?.(roomCode);
      });
    });
    pane.querySelectorAll('[data-sc-share-url]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const parsed = window.StudyApp?.parseSharedPlaylistUrl?.(btn.dataset.scShareUrl);
        if (!parsed) { toast('Could not open playlist link.'); return; }
        btn.disabled = true;
        try { await window.StudyApp.openSharedPlaylistPrompt(parsed); }
        finally { if (btn.isConnected) btn.disabled = false; }
      });
    });
    pane.querySelectorAll('[data-sc-room]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        await window.StudyRooms?.joinByCode?.(btn.dataset.scRoom);
        if (btn.isConnected) btn.disabled = false;
      });
    });

    // Discord spoilers click-to-reveal
    pane.querySelectorAll('.sc-spoiler').forEach((sp) => {
      const reveal = () => sp.classList.toggle('is-revealed');
      sp.addEventListener('click', reveal);
      sp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); reveal(); }
      });
    });

    // Discord inline GIF lightbox + Favorite star toggle
    pane.querySelectorAll('.sc-gif-card .sc-gif-img').forEach((img) => {
      img.addEventListener('click', () => {
        if (typeof window.StudyRender?.openImageLightbox === 'function') {
          window.StudyRender.openImageLightbox(img.src, img.alt || 'GIF');
        }
      });
    });
    pane.querySelectorAll('.sc-gif-card [data-sc-fav-gif-url]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const saved = toggleFavGif({
          url: btn.dataset.scFavGifUrl || '',
          previewUrl: btn.dataset.scFavGifPrev || btn.dataset.scFavGifUrl || '',
          title: btn.dataset.scFavGifTitle || 'GIF',
        });
        toast(saved ? 'Saved to Favorite GIFs ★' : 'Removed from Favorite GIFs');
        if (chatMediaTab === 'gif' && chatGifCat === 'favs') {
          chatGifItems = loadFavGifs();
        }
        renderPane({ preserveChatFocus: false });
      });
    });

    // Helper: toggle an emoji reaction with optimistic UI update + server persistence
    const applyReactionToggle = async (scope, messageId, emoji) => {
      if (!messageId || !emoji || !window.StudyCommunity?.toggleChatReaction) return;
      rememberEmoji(emoji);
      const applyLocal = (list) => {
        const msg = (list || []).find((m) => String(m.id) === String(messageId));
        if (!msg) return;
        const arr = Array.isArray(msg.reactions) ? msg.reactions.map((r) => ({ ...r })) : [];
        const hit = arr.find((r) => r.emoji === emoji);
        if (hit) {
          if (hit.me) {
            hit.count = Math.max(0, Number(hit.count || 1) - 1);
            hit.me = false;
          } else {
            hit.count = Number(hit.count || 0) + 1;
            hit.me = true;
          }
          msg.reactions = arr.filter((r) => r.count > 0);
        } else {
          arr.push({ emoji, count: 1, me: true });
          msg.reactions = arr;
        }
      };
      if (scope === 'global') applyLocal(inboxData?.communityChat);
      else if (scope === 'dm') applyLocal(inboxData?.messages);
      else if (scope === 'anon_dm') applyLocal(anonDmMessages);
      renderPane({ preserveChatFocus: false });
      try {
        const res = await window.StudyCommunity.toggleChatReaction({ scope, messageId, emoji });
        if (Array.isArray(res?.reactions)) {
          const setExact = (list) => {
            const msg = (list || []).find((m) => String(m.id) === String(messageId));
            if (msg) msg.reactions = res.reactions;
          };
          if (scope === 'global') setExact(inboxData?.communityChat);
          else if (scope === 'dm') setExact(inboxData?.messages);
          else if (scope === 'anon_dm') setExact(anonDmMessages);
          if (isOpen && paneTab === 'chat') renderPane({ preserveChatFocus: false });
        }
      } catch (err) {
        toast(err?.message || 'Could not update reaction.');
        refreshInbox({ silent: true }).catch(() => {});
      }
    };

    pane.querySelectorAll('[data-sc-react-emoji]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        applyReactionToggle(btn.dataset.scReactScope || 'global', btn.dataset.scReactMsg || '', btn.dataset.scReactEmoji || '');
      });
    });

    pane.querySelectorAll('[data-sc-open-react-picker]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        chatReactTarget = {
          scope: btn.dataset.scReactScope || 'global',
          messageId: btn.dataset.scOpenReactPicker || '',
        };
        chatMediaTab = 'emoji';
        chatEmojiQuery = '';
        ensureFullEmojiCatalog().catch(() => {});
        renderPane({ preserveChatFocus: false });
        pane.querySelector('#sc-emoji-search')?.focus();
      });
    });

    // Helper: send a GIF immediately across #Community, Normal DM, or E2EE Anon DM
    const sendGifImmediate = async (gifUrl, gifTitle = 'GIF') => {
      const safe = sanitizeGifUrl(gifUrl);
      if (!safe || chatSending) return;
      const cleanTitle = String(gifTitle || 'GIF').replace(/[\[\]|]/g, '').trim().slice(0, 60) || 'GIF';
      const payloadText = `[gif:${safe}|${cleanTitle}]`;
      chatMediaTab = '';
      chatReactTarget = null;
      chatSending = true;
      renderPane({ preserveChatFocus: false });
      try {
        const meId = inboxData?.me?.id || '';
        if (chatView === 'community') {
          if (chatAnonMode && meId) window.StudyChatE2EE?.ensureRegistered?.(meId).catch(() => {});
          await window.StudyCommunity.postChatMessage(payloadText, {
            isAnon: chatAnonMode,
            replyToId: chatReplyTarget?.id || '',
          });
        } else if (chatView === 'anon_dm' && anonDmThreadId) {
          const encPayload = window.StudyChatE2EE?.encryptText
            ? await window.StudyChatE2EE.encryptText(meId, payloadText, anonDmThread?.peerPubJwk || '')
            : { isEncrypted: false, ciphertext: payloadText, iv: '', senderPubJwk: '' };
          await window.StudyCommunity.sendAnonDmMessage({
            threadId: anonDmThreadId,
            ciphertext: encPayload.ciphertext,
            iv: encPayload.iv,
            isEncrypted: encPayload.isEncrypted,
            senderPubJwk: encPayload.senderPubJwk,
            replyToId: chatReplyTarget?.id || '',
          });
          await loadAnonDmThread(anonDmThreadId, { silent: true });
        } else if (chatView === 'dm' && chatPeerId) {
          const dmPayload = chatReplyTarget
            ? `> ${chatReplyTarget.author}: ${chatReplyTarget.snippet.slice(0, 80)}\n${payloadText}`
            : payloadText;
          await window.StudyCommunity.sendDirectMessage(chatPeerId, dmPayload);
        }
        chatReplyTarget = null;
        await refreshInbox({ silent: true });
      } catch (err) {
        toast(err?.message || 'Could not send GIF.');
      } finally {
        chatSending = false;
        if (isOpen && paneTab === 'chat') renderPane({ preserveChatFocus: true });
      }
    };

    // Media Picker open/close/tabs/search/picks (in-place zero-flicker DOM updates + infinite scroll)
    pane.querySelector('#sc-open-gif-btn')?.addEventListener('click', () => {
      chatReactTarget = null;
      if (chatMediaTab === 'gif') {
        chatMediaTab = '';
        renderPane({ preserveChatFocus: true });
      } else {
        chatMediaTab = 'gif';
        renderPane({ preserveChatFocus: false });
        loadChatGifs({ q: chatGifQuery, category: chatGifCat, page: 1 });
        document.getElementById('sc-gif-search')?.focus();
      }
    });
    pane.querySelector('#sc-open-emoji-btn')?.addEventListener('click', () => {
      if (chatMediaTab === 'emoji' && !chatReactTarget) {
        chatMediaTab = '';
        renderPane({ preserveChatFocus: true });
      } else {
        chatReactTarget = null;
        chatMediaTab = 'emoji';
        ensureFullEmojiCatalog().catch(() => {});
        renderPane({ preserveChatFocus: false });
        document.getElementById('sc-emoji-search')?.focus();
      }
    });
    pane.querySelector('#sc-close-media-pop')?.addEventListener('click', () => {
      chatMediaTab = '';
      chatReactTarget = null;
      renderPane({ preserveChatFocus: true });
    });
    pane.querySelectorAll('[data-sc-media-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.scMediaTab === 'gif' ? 'gif' : 'emoji';
        chatReactTarget = null;
        chatMediaTab = next;
        if (next === 'emoji') ensureFullEmojiCatalog().catch(() => {});
        renderPane({ preserveChatFocus: false });
        if (next === 'gif') {
          loadChatGifs({ q: chatGifQuery, category: chatGifCat, page: 1 });
          document.getElementById('sc-gif-search')?.focus();
        } else {
          document.getElementById('sc-emoji-search')?.focus();
        }
      });
    });
    pane.querySelectorAll('[data-sc-gif-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chatGifCat = btn.dataset.scGifCat || 'trending';
        chatGifQuery = '';
        const sEl = pane.querySelector('#sc-gif-search');
        if (sEl) sEl.value = '';
        pane.querySelectorAll('[data-sc-gif-cat]').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.scGifCat === chatGifCat);
        });
        loadChatGifs({ q: '', category: chatGifCat, page: 1 });
      });
    });
    const bindPopEsc = (sel) => {
      pane.querySelector(sel)?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          chatMediaTab = '';
          chatReactTarget = null;
          renderPane({ preserveChatFocus: true });
        }
      });
    };
    bindPopEsc('#sc-gif-search');
    bindPopEsc('#sc-emoji-search');
    pane.querySelector('#sc-gif-search')?.addEventListener('input', (ev) => {
      chatGifQuery = ev.target.value || '';
      clearTimeout(chatGifDebounce);
      pane.querySelectorAll('[data-sc-gif-cat]').forEach((b) => {
        b.classList.toggle('is-active', !chatGifQuery.trim() && b.dataset.scGifCat === chatGifCat);
      });
      const direct = sanitizeGifUrl(chatGifQuery.trim());
      if (direct) {
        patchGifScrollDom();
        return;
      }
      chatGifDebounce = setTimeout(() => {
        loadChatGifs({ q: chatGifQuery, category: chatGifCat, page: 1 });
      }, 170);
    });
    pane.querySelectorAll('[data-sc-emoji-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chatEmojiCat = btn.dataset.scEmojiCat || 'smileys';
        chatEmojiQuery = '';
        const sEl = pane.querySelector('#sc-emoji-search');
        if (sEl) sEl.value = '';
        pane.querySelectorAll('[data-sc-emoji-cat]').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.scEmojiCat === chatEmojiCat);
        });
        patchEmojiScrollDom();
      });
    });
    pane.querySelectorAll('[data-sc-emoji-tone]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTone = Number(btn.dataset.scEmojiTone || 0);
        if (nextTone >= 0 && nextTone <= 5) {
          chatEmojiTone = nextTone;
          try { localStorage.setItem(CHAT_EMOJI_TONE_KEY, String(chatEmojiTone)); } catch {}
          pane.querySelectorAll('[data-sc-emoji-tone]').forEach((b) => {
            b.classList.toggle('is-active', Number(b.dataset.scEmojiTone) === chatEmojiTone);
          });
          patchEmojiScrollDom();
        }
      });
    });
    pane.querySelector('#sc-emoji-search')?.addEventListener('input', (ev) => {
      chatEmojiQuery = ev.target.value || '';
      pane.querySelectorAll('[data-sc-emoji-cat]').forEach((b) => {
        b.classList.toggle('is-active', !chatEmojiQuery.trim() && b.dataset.scEmojiCat === chatEmojiCat);
      });
      patchEmojiScrollDom();
    });
    const gifScrollEl = pane.querySelector('#sc-gif-scroll');
    if (gifScrollEl) {
      wireGifTileImages(gifScrollEl);
      gifScrollEl.addEventListener('scroll', () => {
        if (!chatGifHasMore || chatGifLoading || chatGifLoadingMore) return;
        const remain = gifScrollEl.scrollHeight - gifScrollEl.scrollTop - gifScrollEl.clientHeight;
        if (remain < 140) {
          loadChatGifs({ q: chatGifQuery, category: chatGifCat, page: chatGifPage + 1, append: true });
        }
      });
    }
    const mediaPop = pane.querySelector('#sc-media-popover');
    if (mediaPop) {
      mediaPop.addEventListener('click', (ev) => {
        const favBtn = ev.target.closest?.('[data-sc-fav-gif-url]');
        if (favBtn) {
          ev.stopPropagation();
          const saved = toggleFavGif({
            url: favBtn.dataset.scFavGifUrl || '',
            previewUrl: favBtn.dataset.scFavGifPrev || favBtn.dataset.scFavGifUrl || '',
            title: favBtn.dataset.scFavGifTitle || 'GIF',
          });
          toast(saved ? 'Saved to Favorite GIFs ★' : 'Removed from Favorite GIFs');
          if (chatGifCat === 'favs') {
            chatGifItems = loadFavGifs();
            patchGifScrollDom();
          } else {
            favBtn.classList.toggle('is-fav', saved);
            favBtn.textContent = saved ? '★' : '☆';
          }
          return;
        }
        const gifBtn = ev.target.closest?.('[data-sc-send-gif-url]');
        if (gifBtn) {
          sendGifImmediate(gifBtn.dataset.scSendGifUrl || '', gifBtn.dataset.scSendGifTitle || 'GIF');
          return;
        }
        if (ev.target.closest?.('#sc-gif-load-more')) {
          if (chatGifHasMore && !chatGifLoadingMore) {
            loadChatGifs({ q: chatGifQuery, category: chatGifCat, page: chatGifPage + 1, append: true });
          }
          return;
        }
        const emBtn = ev.target.closest?.('[data-sc-pick-emoji]');
        if (emBtn) {
          const emoji = emBtn.dataset.scPickEmoji || '';
          if (!emoji) return;
          rememberEmoji(emoji);
          if (chatReactTarget) {
            const target = chatReactTarget;
            chatReactTarget = null;
            chatMediaTab = '';
            applyReactionToggle(target.scope, target.messageId, emoji);
            return;
          }
          const inp = pane.querySelector('#sc-chat-input');
          if (inp) {
            const s = inp.selectionStart ?? inp.value.length;
            const e = inp.selectionEnd ?? inp.value.length;
            inp.value = `${inp.value.slice(0, s)}${emoji}${inp.value.slice(e)}`;
            if (draftKey) chatDraftByKey.set(draftKey, inp.value);
            const nextPos = s + emoji.length;
            chatMediaTab = '';
            renderPane({ preserveChatFocus: true });
            const nextInp = document.getElementById('sc-chat-input');
            if (nextInp) { try { nextInp.setSelectionRange(nextPos, nextPos); } catch {} }
          }
        }
      });
      mediaPop.addEventListener('mouseover', (ev) => {
        const emBtn = ev.target.closest?.('[data-sc-pick-emoji]');
        if (!emBtn) return;
        const prev = mediaPop.querySelector('#sc-emoji-preview');
        if (!prev) return;
        const glyph = emBtn.dataset.scPickEmoji || '';
        const sc = emBtn.dataset.scEmojiSc || '';
        prev.textContent = sc ? `${glyph} :${sc}:` : glyph;
      });
    }
    pane.querySelectorAll('[data-sc-shortcode-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const emoji = btn.dataset.scShortcodePick || '';
        const inp = pane.querySelector('#sc-chat-input');
        if (!emoji || !inp) return;
        rememberEmoji(emoji);
        inp.value = inp.value.replace(/:[a-z0-9_]{1,20}$/i, `${emoji} `);
        if (draftKey) chatDraftByKey.set(draftKey, inp.value);
        chatShortcodeOpen = false;
        chatShortcodeQuery = '';
        renderPane({ preserveChatFocus: true });
      });
    });

    const form = pane.querySelector('#sc-chat-form');
    const input = pane.querySelector('#sc-chat-input');
    const sendBtn = pane.querySelector('#sc-send-btn');
    if (input) {
      const autoResize = () => {
        input.style.height = 'auto';
        input.style.height = `${Math.min(110, Math.max(34, input.scrollHeight))}px`;
      };
      autoResize();
      input.addEventListener('input', () => {
        if (draftKey) chatDraftByKey.set(draftKey, input.value);
        autoResize();
        if (sendBtn) sendBtn.disabled = chatSending || (!input.value.trim() && !chatPendingFile);
        const beforeCursor = input.value.slice(0, input.selectionStart || input.value.length);
        let needRender = false;
        if (chatView === 'community') {
          const mMatch = beforeCursor.match(/(?:^|\s)@([^\s@]{0,24})$/);
          const nextOpen = Boolean(mMatch);
          const nextQ = mMatch ? mMatch[1] : '';
          if (nextOpen !== chatMentionOpen || (nextOpen && nextQ !== chatMentionQuery)) {
            chatMentionOpen = nextOpen;
            chatMentionQuery = nextQ;
            chatMentionActiveIdx = 0;
            needRender = true;
          }
        }
        const sMatch = !chatMentionOpen ? beforeCursor.match(/(?:^|\s):([a-z0-9_]{2,20})$/i) : null;
        const nextScOpen = Boolean(sMatch);
        const nextScQ = sMatch ? sMatch[1] : '';
        if (nextScOpen !== chatShortcodeOpen || (nextScOpen && nextScQ !== chatShortcodeQuery)) {
          chatShortcodeOpen = nextScOpen;
          chatShortcodeQuery = nextScQ;
          chatShortcodeActiveIdx = 0;
          needRender = true;
        }
        if (needRender) renderPane({ preserveChatFocus: true });
      });
      input.addEventListener('paste', (ev) => {
        if (chatView !== 'community' && chatView !== 'anon_dm') return;
        const items = [...(ev.clipboardData?.items || [])];
        const imgItem = items.find((it) => it.kind === 'file' && /^image\//i.test(it.type));
        if (imgItem) {
          const f = imgItem.getAsFile();
          if (f) {
            ev.preventDefault();
            pickChatAttachmentFile(f);
          }
        }
      });
      input.addEventListener('keydown', (ev) => {
        if (chatShortcodeOpen && !chatMentionOpen) {
          const hits = getShortcodeMatches(chatShortcodeQuery);
          if (hits.length) {
            if (ev.key === 'ArrowDown') {
              ev.preventDefault();
              chatShortcodeActiveIdx = (chatShortcodeActiveIdx + 1) % hits.length;
              renderPane({ preserveChatFocus: true });
              return;
            }
            if (ev.key === 'ArrowUp') {
              ev.preventDefault();
              chatShortcodeActiveIdx = (chatShortcodeActiveIdx - 1 + hits.length) % hits.length;
              renderPane({ preserveChatFocus: true });
              return;
            }
            if (ev.key === 'Tab' || (ev.key === 'Enter' && !ev.shiftKey)) {
              ev.preventDefault();
              const chosen = hits[chatShortcodeActiveIdx] || hits[0];
              if (chosen) {
                rememberEmoji(chosen.e);
                input.value = input.value.replace(/:[a-z0-9_]{2,20}$/i, `${chosen.e} `);
                if (draftKey) chatDraftByKey.set(draftKey, input.value);
                chatShortcodeOpen = false;
                chatShortcodeQuery = '';
                renderPane({ preserveChatFocus: true });
              }
              return;
            }
            if (ev.key === 'Escape') {
              ev.preventDefault();
              chatShortcodeOpen = false;
              renderPane({ preserveChatFocus: true });
              return;
            }
          }
        }
        if (chatMentionOpen && chatView === 'community') {
          const cands = getMentionCandidates(chatMentionQuery);
          if (cands.length) {
            if (ev.key === 'ArrowDown') {
              ev.preventDefault();
              chatMentionActiveIdx = (chatMentionActiveIdx + 1) % cands.length;
              renderPane({ preserveChatFocus: true });
              return;
            }
            if (ev.key === 'ArrowUp') {
              ev.preventDefault();
              chatMentionActiveIdx = (chatMentionActiveIdx - 1 + cands.length) % cands.length;
              renderPane({ preserveChatFocus: true });
              return;
            }
            if (ev.key === 'Tab' || (ev.key === 'Enter' && !ev.shiftKey)) {
              ev.preventDefault();
              const chosen = cands[chatMentionActiveIdx] || cands[0];
              if (chosen) {
                input.value = input.value.replace(/@[^\s@]*$/, `@${chosen.label} `);
                if (draftKey) chatDraftByKey.set(draftKey, input.value);
                chatMentionOpen = false;
                chatMentionQuery = '';
                renderPane({ preserveChatFocus: true });
              }
              return;
            }
            if (ev.key === 'Escape') {
              ev.preventDefault();
              chatMentionOpen = false;
              renderPane({ preserveChatFocus: true });
              return;
            }
          }
        }
        if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
          ev.preventDefault();
          form?.requestSubmit();
        }
      });
      if (prevFocus && !input.disabled) {
        input.focus({ preventScroll: true });
        if (prevSelStart != null && prevSelEnd != null) {
          try { input.setSelectionRange(prevSelStart, prevSelEnd); } catch {}
        }
      }
    }
    form?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      // Convert exact :shortcode: tokens into emojis on submit too!
      let text = String(input?.value || '').trim();
      if (text) {
        const catalog = getActiveEmojiCatalog();
        text = text.replace(/:([a-z0-9_]{2,24}):/gi, (full, code) => {
          const low = String(code).toLowerCase();
          const hit = catalog.find((it) => it.s === low);
          return hit ? applyEmojiSkinTone(hit) : full;
        });
      }
      if ((!text && !chatPendingFile) || chatSending) return;
      chatSending = true;
      chatMentionOpen = false;
      chatShortcodeOpen = false;
      chatMediaTab = '';
      if (sendBtn) sendBtn.disabled = true;
      try {
        const meId = inboxData?.me?.id || '';
        let attachmentId = '';
        if (chatPendingFile && (chatView === 'community' || chatView === 'anon_dm')) {
          const buf = await chatPendingFile.file.arrayBuffer();
          if (chatView === 'anon_dm' && anonDmThread?.peerPubJwk && window.StudyChatE2EE?.encryptBytes) {
            const enc = await window.StudyChatE2EE.encryptBytes(meId, buf, anonDmThread.peerPubJwk);
            const up = await window.StudyCommunity.uploadChatAttachment({
              scope: 'anon_dm',
              threadId: anonDmThreadId,
              filename: chatPendingFile.name,
              mimeType: chatPendingFile.mimeType,
              dataB64: enc.dataB64,
              isEncrypted: enc.isEncrypted,
              iv: enc.iv,
            });
            attachmentId = up?.attachment?.id || '';
          } else {
            const b64 = window.StudyChatE2EE?.bytesToB64
              ? window.StudyChatE2EE.bytesToB64(new Uint8Array(buf))
              : '';
            const up = await window.StudyCommunity.uploadChatAttachment({
              scope: chatView === 'anon_dm' ? 'anon_dm' : 'global',
              threadId: chatView === 'anon_dm' ? anonDmThreadId : '',
              filename: chatPendingFile.name,
              mimeType: chatPendingFile.mimeType,
              dataB64: b64,
              isEncrypted: false,
              iv: '',
            });
            attachmentId = up?.attachment?.id || '';
          }
        }

        if (chatView === 'community') {
          if (chatAnonMode && meId) {
            window.StudyChatE2EE?.ensureRegistered?.(meId).catch(() => {});
          }
          await window.StudyCommunity.postChatMessage(text, {
            isAnon: chatAnonMode,
            replyToId: chatReplyTarget?.id || '',
            attachmentId,
          });
        } else if (chatView === 'anon_dm' && anonDmThreadId) {
          const encPayload = text && window.StudyChatE2EE?.encryptText
            ? await window.StudyChatE2EE.encryptText(meId, text, anonDmThread?.peerPubJwk || '')
            : { isEncrypted: false, ciphertext: text, iv: '', senderPubJwk: '' };
          await window.StudyCommunity.sendAnonDmMessage({
            threadId: anonDmThreadId,
            ciphertext: encPayload.ciphertext,
            iv: encPayload.iv,
            isEncrypted: encPayload.isEncrypted,
            senderPubJwk: encPayload.senderPubJwk,
            replyToId: chatReplyTarget?.id || '',
            attachmentId,
          });
          await loadAnonDmThread(anonDmThreadId, { silent: true });
        } else if (chatView === 'dm' && chatPeerId) {
          const dmPayload = chatReplyTarget
            ? `> ${chatReplyTarget.author}: ${chatReplyTarget.snippet.slice(0, 80)}\n${text}`
            : text;
          await window.StudyCommunity.sendDirectMessage(chatPeerId, dmPayload);
        }
        if (draftKey) chatDraftByKey.set(draftKey, '');
        if (input) input.value = '';
        chatReplyTarget = null;
        chatPendingFile = null;
        await refreshInbox({ silent: true });
      } catch (err) {
        toast(err?.message || 'Could not send message.');
      } finally {
        chatSending = false;
        if (isOpen && paneTab === 'chat') renderPane({ preserveChatFocus: true });
      }
    });
  }

  let ctxTipFlashUntil = 0;
  let ctxTipTimer = null;

  function renderPane(opts = {}) {
    const pane = ensurePane();
    const side = getDockSide();
    if (paneTab === 'chat') {
      renderSocialChatPane(pane, side, opts);
      return;
    }
    syncEffectivePaneWidth(pane);
    const prevInput = pane.querySelector('#ai-tutor-input');
    const hadFocus = Boolean(prevInput && document.activeElement === prevInput);
    const prevSelStart = hadFocus ? prevInput.selectionStart : null;
    const prevSelEnd = hadFocus ? prevInput.selectionEnd : null;

    const snap = currentExerciseSnapshot(false);
    const hasQuestion = snap.mode === 'practice';
    const nextKey = hasQuestion ? `${snap.courseId}:${snap.questionId}` : 'general';
    if (nextKey !== activeKey && !activeConvoId) activeKey = nextKey;

    const activeConvo = findConvoById(activeConvoId);
    const messages = activeConvo ? activeConvo.messages : [];
    const inChat = messages.length > 0;
    const savedChats = getSavedChats();

    const byok = getByokKey();
    const signedIn = Boolean(window.StudyCommunity?.isSignedIn?.());
    const canAsk = Boolean(byok || signedIn);
    const draft = draftByKey.get(activeKey) || '';

    // Recent chats list (Codex-style: top 3 + "View all (N)" on empty/home view)
    const visibleChats = showAllChats ? savedChats : savedChats.slice(0, 3);
    const chatsListHtml = !inChat && savedChats.length
      ? `
        <div class="ai-codex-chats">
          ${visibleChats.map((c) => `
            <div class="ai-codex-chat-row">
              <button type="button" class="ai-codex-chat-btn" data-open-chat-id="${esc(c.id)}" title="${esc(c.title)}">
                <span class="ai-codex-chat-title">${esc(c.title || 'Untitled chat')}</span>
                <span class="ai-codex-chat-age">${esc(shortAge(c.updatedAt))}</span>
              </button>
              <button type="button" class="ai-codex-chat-del" data-del-chat-id="${esc(c.id)}" title="Delete chat" aria-label="Delete chat">×</button>
            </div>`).join('')}
          ${savedChats.length > 3 ? `
            <button type="button" class="ai-codex-view-all" id="ai-toggle-all-chats">
              ${showAllChats ? 'Show less' : `View all (${savedChats.length})`}
            </button>` : ''}
        </div>`
      : '';

    const threadHtml = inChat
      ? `<div class="ai-thread" id="ai-tutor-thread">
          ${messages.map((m, idx) => {
            if (m.role === 'user') {
              const attTags = (m.attachments || []).length
                ? `<div class="ai-msg-atts">${m.attachments.map((a) => `<span class="ai-msg-att-pill">${a.kind === 'image' ? uiIco('image', { size: 12 }) : uiIco('file', { size: 12 })} ${esc(a.name)}</span>`).join('')}</div>`
                : '';
              return `<div class="ai-turn ai-turn-user"><div class="ai-user-bubble">${attTags}${esc(m.text)}</div></div>`;
            }
            return `
              <div class="ai-turn ai-turn-assistant" data-msg-idx="${idx}">
                <div class="ai-assistant-prose markdown-body">${m.text ? renderSafeMd(m.text) : '<span class="ai-typing"><span></span><span></span><span></span></span>'}</div>
                ${m.text ? `
                  <div class="ai-turn-actions">
                    <button type="button" class="ai-icon-micro" data-copy-msg="${idx}" title="Copy response" aria-label="Copy response">
                      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="5" y="5" width="8.5" height="8.5" rx="1.8"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/>
                      </svg>
                      <span>Copy</span>
                    </button>
                    ${m.meta ? `<span class="ai-turn-model">${esc(m.meta)}</span>` : ''}
                    ${m.fallbackFrom ? `<span class="ai-fallback-pill" title="Primary model ${esc(m.fallbackFrom)} returned ${esc(m.fallbackReason || 'temporary limit')}; Adamlite automatically served a fallback answer">${esc(m.fallbackReason ? `Hydrogen ${m.fallbackReason}` : 'Fallback')}</span>${!busy && idx === messages.length - 1 ? `<button type="button" class="ai-retry-hydrogen-btn" data-retry-hydrogen="${idx}" title="Re-run this turn on Gemini 4 Hydrogen">↻ Retry Hydrogen</button>` : ''}` : ''}
                  </div>` : ''}
              </div>`;
          }).join('')}
        </div>`
      : (() => {
          const isCourseCtx = Boolean(snap?.isCourseOverview);
          const snapDiscipline = resolveDiscipline(snap);
          const isLawCtx = snapDiscipline === 'law' || snapDiscipline === 'eiendomsmegling';
          const isNumericOrAcct = Boolean(
            hasQuestion && !isCourseCtx && !isLawCtx && (
              snap.courseId === 'acct-2527' || snap.courseId === 'math-2588' || snap.kind === 'calculation' || snap.hasWiseflow
            )
          );
          const starterChips = hasQuestion && !isCourseCtx && isLawCtx
            ? [
                {
                  action: 'concept',
                  label: uiT('Find relevant §', 'Finn relevant §'),
                  prompt: uiT(
                    'Identify the relevant Norwegian statutory provisions (lov og § med ledd) for this case and briefly explain which conditions (vilkår) apply without spoiling the full conclusion.',
                    'Finn de relevante norske lovbestemmelsene (lov og § med ledd) for denne oppgaven og forklar kort hvilke vilkår som gjelder, uten å røpe hele konklusjonen. Svar på norsk.'
                  ),
                },
                {
                  action: 'check',
                  label: uiT('Check my subsumsjon', 'Sjekk subsumsjonen min'),
                  prompt: uiT(
                    'Review my draft using Norwegian juridisk metode (problemstilling, lovhjemmel, vilkår/tolking, subsumsjon, konklusjon). Pinpoint where my subsumsjon or statutory citation can be sharper.',
                    'Gå gjennom utkastet mitt med norsk juridisk metode (problemstilling, lovhjemmel, vilkår/tolking, subsumsjon, konklusjon). Pek konkret på hvor subsumsjonen eller hjemmelshenvisningen kan bli skarpere. Svar på norsk.'
                  ),
                },
                {
                  action: 'hint',
                  label: uiT('Juridisk metode outline', 'Oppsett for juridisk metode'),
                  prompt: uiT(
                    'Give me a crisp juridisk metode outline (Problemstilling -> Lovhjemmel § -> Vilkår -> Subsumsjon -> Konklusjon) for this case without writing the full final essay.',
                    'Gi meg et tydelig oppsett etter juridisk metode (Problemstilling -> Lovhjemmel § -> Vilkår -> Subsumsjon -> Konklusjon) for denne oppgaven uten å skrive hele besvarelsen. Svar på norsk.'
                  ),
                },
              ]
            : hasQuestion && !isCourseCtx
            ? [
                {
                  action: 'hint',
                  label: uiT('Explain this step', 'Forklar dette steget'),
                  prompt: uiT(
                    'Explain the exact next step for this problem clearly without spoiling the final answer.',
                    'Forklar det neste steget i denne oppgaven tydelig på norsk, uten å røpe fasitsvaret.'
                  ),
                },
                isNumericOrAcct
                  ? {
                      action: 'check',
                      label: uiT('Why is my sign wrong?', 'Hvorfor er fortegnet feil?'),
                      prompt: uiT(
                        'Check my numbers, signs (+/−), and rounding — explain why my sign or intermediate step might be off.',
                        'Sjekk tallene mine, fortegnene (+/−) og avrundingen — forklar på norsk hvorfor fortegnet eller mellomregningen min kan være feil.'
                      ),
                    }
                  : {
                      action: 'check',
                      label: uiT('Check my work', 'Sjekk arbeidet mitt'),
                      prompt: uiT(
                        'Check my current working and point out where I went right or wrong.',
                        'Sjekk arbeidet mitt hittil og pek på norsk ut hva som er riktig og hvor jeg eventuelt tar feil.'
                      ),
                    },
                {
                  action: 'concept',
                  label: uiT('Show formula from notes', 'Vis formel fra notatene'),
                  prompt: uiT(
                    'Show the exact formula and rule from the course notes needed for this problem.',
                    'Vis den nøyaktige formelen og regelen fra emnenotatene som trengs for denne oppgaven. Svar på norsk.'
                  ),
                },
              ]
            : isCourseCtx && isLawCtx
            ? [
                {
                  action: 'concept',
                  label: uiT('Find relevant §', 'Finn relevante §§'),
                  prompt: uiT(
                    'List the core Norwegian statutes and most exam-tested §§ for this course, grouped by topic.',
                    'List opp de viktigste norske lovene og mest eksamensrelevante §§ i dette emnet, gruppert etter tema. Svar på norsk.'
                  ),
                },
                {
                  action: 'hint',
                  label: uiT('Juridisk metode outline', 'Oppsett for juridisk metode'),
                  prompt: uiT(
                    'Give me a concise exam checklist for structuring a top-grade juridisk praktikum in this course.',
                    'Gi meg en kortfattet eksamenssjekkliste på norsk for å strukturere en toppkarakter-praktikum i dette emnet.'
                  ),
                },
                {
                  action: 'chat',
                  label: uiT('Quiz me (3 Qs)', 'Test meg (3 spm)'),
                  prompt: uiT(
                    'Give me 3 short Norwegian law / praktikum exam questions for this course, one at a time.',
                    'Gi meg 3 korte jus-/praktikum-eksamensspørsmål i dette emnet på norsk, ett om gangen.'
                  ),
                },
              ]
            : isCourseCtx
            ? [
                {
                  action: 'concept',
                  label: uiT('Syllabus overview', 'Pensumoversikt'),
                  prompt: uiT(
                    'Give me a crisp exam-focused overview of the core topics in this course.',
                    'Gi meg en kortfattet, eksamensrettet oversikt på norsk over hovedtemaene i dette emnet.'
                  ),
                },
                {
                  action: 'chat',
                  label: uiT('Quiz me (3 Qs)', 'Test meg (3 spm)'),
                  prompt: uiT(
                    'Give me 3 active-recall exam questions for this course, one at a time.',
                    'Gi meg 3 eksamensrettede spørsmål for aktiv gjenkalling i dette emnet på norsk, ett om gangen.'
                  ),
                },
                {
                  action: 'concept',
                  label: uiT('Show formula from notes', 'Vis formler fra notatene'),
                  prompt: uiT(
                    'List the core formulas, definitions, and common exam traps for this course.',
                    'List opp de viktigste formlene, definisjonene og typiske eksamensfellene i dette emnet på norsk.'
                  ),
                },
              ]
            : [
                {
                  action: 'concept',
                  label: uiT('Explain this step', 'Forklar dette steget'),
                  prompt: uiT(
                    'Help me understand a university concept step by step — ask me which course or topic I want to drill.',
                    'Hjelp meg å forstå et pensumtema steg for steg på norsk — spør meg hvilket emne eller tema jeg vil øve på.'
                  ),
                },
                {
                  action: 'chat',
                  label: uiT('Show formula from notes', 'Vis formler fra notatene'),
                  prompt: uiT(
                    'Give me a concise formula cheat sheet for my active courses.',
                    'Gi meg en kortfattet formeloversikt på norsk for mine aktive emner.'
                  ),
                },
                {
                  action: 'chat',
                  label: uiT('Quiz me (3 Qs)', 'Test meg (3 spm)'),
                  prompt: uiT(
                    'Quiz me with 3 quick exam-style questions, one at a time.',
                    'Test meg med 3 raske eksamensspørsmål på norsk, ett om gangen.'
                  ),
                },
              ];
          const ctxTag = hasQuestion ? shortContextTag(snap) : '';
          const starterTitle = ctxTag
            ? uiT(`Ready on ${ctxTag}`, `Klar for ${ctxTag}`)
            : uiT('Ask Adamlite', 'Spør Adamlite');
          const starterSub = hasQuestion && !isCourseCtx
            ? (isLawCtx
                ? uiT('Reads your case, draft & verified Lovdata §§', 'Leser oppgaven, utkastet ditt og verifiserte Lovdata §§')
                : uiT('Reads your active exercise, notes & tablet snaps', 'Leser aktiv oppgave, notater og nettbrettbilder'))
            : (isLawCtx
                ? uiT('Lovdata §§, vilkår checks & juridisk metode', 'Lovdata §§, vilkårssjekk og juridisk metode')
                : uiT('1-tap hints, sign checks & formulas from notes', '1-trykks hint, fortegnssjekk og formler fra notatene'));
          return `
        <div class="ai-codex-home">
          ${chatsListHtml}
          <div class="ai-starter-wrap">
            <div class="ai-starter-head">
              <span class="ai-starter-title">${esc(starterTitle)}</span>
              <span class="ai-starter-sub">${esc(starterSub)}</span>
            </div>
            <div class="ai-starter-grid">
              ${starterChips.map((chip, ci) => `
                <button type="button" class="ai-starter-chip" data-starter-idx="${ci}" data-starter-action="${esc(chip.action)}" data-starter-prompt="${esc(chip.prompt)}" ${busy || snap.mode === 'blind' ? 'disabled' : ''}>
                  <span>${esc(chip.label)}</span>
                  <span class="ai-starter-arrow" aria-hidden="true">→</span>
                </button>`).join('')}
            </div>
          </div>
        </div>`;
        })();

    const barDiscipline = resolveDiscipline(snap, Boolean(activeConvo && statuteByConvoId.has(activeConvo.id)));
    const isLawBar = barDiscipline === 'law' || barDiscipline === 'eiendomsmegling';
    const isNumericBar = Boolean(
      hasQuestion && !snap?.isCourseOverview && !isLawBar && (
        snap.courseId === 'acct-2527' || snap.courseId === 'math-2588' || snap.kind === 'calculation' || snap.hasWiseflow
      )
    );
    const quickChips = isLawBar
      ? [
          {
            action: 'concept',
            label: uiT('Find relevant §', 'Finn relevant §'),
            prompt: uiT(
              'Identify the relevant Norwegian statutory provisions (lov og § med ledd) for this case and briefly explain which conditions (vilkår) apply.',
              'Finn de relevante norske lovbestemmelsene (lov og § med ledd) for denne oppgaven og forklar kort hvilke vilkår som gjelder. Svar på norsk.'
            ),
          },
          {
            action: 'check',
            label: uiT('Check my subsumsjon', 'Sjekk subsumsjonen min'),
            prompt: uiT(
              'Review my draft using Norwegian juridisk metode (problemstilling, lovhjemmel, vilkår/tolking, subsumsjon, konklusjon). Pinpoint where my subsumsjon or statutory citation can be sharper.',
              'Gå gjennom utkastet mitt med norsk juridisk metode (problemstilling, lovhjemmel, vilkår/tolking, subsumsjon, konklusjon). Pek konkret på hvor subsumsjonen eller hjemmelshenvisningen kan bli skarpere. Svar på norsk.'
            ),
          },
          {
            action: 'hint',
            label: uiT('Juridisk metode outline', 'Oppsett for juridisk metode'),
            prompt: uiT(
              'Give me a crisp juridisk metode outline (Problemstilling -> Lovhjemmel § -> Vilkår -> Subsumsjon -> Konklusjon) for this case without writing the full final essay.',
              'Gi meg et tydelig oppsett etter juridisk metode (Problemstilling -> Lovhjemmel § -> Vilkår -> Subsumsjon -> Konklusjon) for denne oppgaven uten å skrive hele besvarelsen. Svar på norsk.'
            ),
          },
        ]
      : [
          {
            action: 'hint',
            label: uiT('Explain this step', 'Forklar dette steget'),
            prompt: uiT(
              'Explain the exact next step for this problem clearly without spoiling the final answer.',
              'Forklar det neste steget i denne oppgaven tydelig på norsk, uten å røpe fasitsvaret.'
            ),
          },
          isNumericBar
            ? {
                action: 'check',
                label: uiT('Why is my sign wrong?', 'Hvorfor er fortegnet feil?'),
                prompt: uiT(
                  'Check my numbers, signs (+/−), and rounding — explain why my sign or step might be off.',
                  'Sjekk tallene mine, fortegnene (+/−) og avrundingen — forklar på norsk hvorfor fortegnet eller steget mitt kan være feil.'
                ),
              }
            : {
                action: 'check',
                label: uiT('Check my work', 'Sjekk arbeidet mitt'),
                prompt: uiT(
                  'Check my current working and point out where I went right or wrong.',
                  'Sjekk arbeidet mitt hittil og pek på norsk ut hva som er riktig og hvor jeg eventuelt tar feil.'
                ),
              },
          {
            action: 'concept',
            label: uiT('Show formula from notes', 'Vis formel fra notatene'),
            prompt: uiT(
              'Show the exact formula and rule from the course notes needed for this question.',
              'Vis den nøyaktige formelen og regelen fra emnenotatene som trengs for denne oppgaven. Svar på norsk.'
            ),
          },
        ];
    const composerQuickChipsHtml = (inChat && snap.mode !== 'blind' && !busy)
      ? `<div class="ai-quick-chips-bar" role="group" aria-label="${esc(isLawBar ? uiT('Quick legal tutor prompts', 'Hurtigvalg for jusveileder') : uiT('Quick tutor prompts', 'Hurtigvalg for veileder'))}">
          ${quickChips.map((chip) => `<button type="button" class="ai-quick-chip" data-starter-action="${esc(chip.action)}" data-starter-prompt="${esc(chip.prompt)}"><span>${esc(chip.label)}</span></button>`).join('')}
        </div>`
      : '';

    const attachChipsHtml = pendingAttachments.length
      ? `<div class="ai-attach-strip">
          ${pendingAttachments.map((a) => `
            <span class="ai-attach-chip">
              ${a.kind === 'image' && a.previewUrl ? `<img class="ai-attach-thumb" src="${a.previewUrl}" alt="">` : `<span class="ai-attach-ico">${uiIco('file', { size: 13 })}</span>`}
              <span class="ai-attach-name">${esc(a.name)}</span>
              <button type="button" class="ai-attach-rm" data-rm-att="${esc(a.id)}" aria-label="Remove attachment">×</button>
            </span>`).join('')}
        </div>`
      : '';

    const signInHint = !canAsk
      ? `<div class="ai-signin-bar">
          <span>Sign in to use Adamlite</span>
          <div class="ai-signin-bar-btns">
            <button type="button" class="ai-text-link" id="ai-tutor-signin">Sign in</button>
            <button type="button" class="ai-text-link" id="ai-tutor-open-key">API key</button>
          </div>
        </div>`
      : '';

    pane.innerHTML = `
      <div class="ai-pane-resize-handle ai-codex-resize" id="ai-pane-resize" title="Drag to resize panel" aria-hidden="true"></div>
      <div class="ai-mobile-grabber" aria-hidden="true"></div>

      <!-- Unified Top Tab Bar (Adamlite | Chat) -->
      ${renderTopTabbarHtml(side)}

      <!-- Sub-header Strip (Chats + 3 outline icons: History, Settings, New Chat) -->
      <div class="ai-codex-subbar">
        ${inChat
          ? `<button type="button" class="ai-codex-back-btn" id="ai-back-chats" title="Back to Chats">← Chats</button>`
          : `<span class="ai-codex-sub-title">Chats</span>`}
        <div class="ai-codex-sub-actions">
          <button type="button" class="ai-codex-icon-btn ${showAllChats && !inChat ? 'is-active' : ''}" id="ai-tutor-history" title="Previous chats (${savedChats.length})" aria-label="Previous chats">
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2.4 8a5.6 5.6 0 1 0 1.4-3.7L2.3 5.8"/><path d="M2.2 2.8v3.1h3.1"/><path d="M8 5v3.2l2.1 1.3"/>
            </svg>
          </button>
          <button type="button" class="ai-codex-icon-btn" id="ai-tutor-guide" title="Watch Adamlite AI walkthrough" aria-label="Watch Adamlite AI walkthrough">
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="8" cy="8" r="6.2"/><path d="M6.4 6.2a1.7 1.7 0 0 1 3.3.6c0 1.1-1.7 1.4-1.7 2.3"/><circle cx="8" cy="11.4" r="0.45" fill="currentColor" stroke="none"/>
            </svg>
          </button>
          <button type="button" class="ai-codex-icon-btn ${popoverMode === 'settings' ? 'is-active' : ''}" id="ai-tutor-settings" title="Adamlite settings" aria-label="Adamlite settings">
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="8" cy="8" r="2.2"/><path d="M13 9.9a1.1 1.1 0 0 0 .2 1.2l.04.04a1.33 1.33 0 1 1-1.88 1.88l-.04-.04a1.1 1.1 0 0 0-1.2-.2 1.1 1.1 0 0 0-.67 1v.12a1.33 1.33 0 1 1-2.66 0v-.06a1.1 1.1 0 0 0-.72-1 1.1 1.1 0 0 0-1.2.2l-.04.04a1.33 1.33 0 1 1-1.88-1.88l.04-.04a1.1 1.1 0 0 0 .2-1.2 1.1 1.1 0 0 0-1-.67h-.06a1.33 1.33 0 1 1 0-2.66h.06a1.1 1.1 0 0 0 1-.72 1.1 1.1 0 0 0-.2-1.2l-.04-.04a1.33 1.33 0 1 1 1.88-1.88l.04.04a1.1 1.1 0 0 0 1.2.2h.05a1.1 1.1 0 0 0 .67-1v-.06a1.33 1.33 0 1 1 2.66 0v.06a1.1 1.1 0 0 0 .67 1 1.1 1.1 0 0 0 1.2-.2l.04-.04a1.33 1.33 0 1 1 1.88 1.88l-.04.04a1.1 1.1 0 0 0-.2 1.2v.05a1.1 1.1 0 0 0 1 .67h.06a1.33 1.33 0 1 1 0 2.66h-.06a1.1 1.1 0 0 0-1 .67Z"/>
            </svg>
          </button>
          <button type="button" class="ai-codex-icon-btn" id="ai-tutor-new" title="New chat" aria-label="New chat">
            <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12.5 9.2v3.3a1.2 1.2 0 0 1-1.2 1.2H3.5a1.2 1.2 0 0 1-1.2-1.2V4.7a1.2 1.2 0 0 1 1.2-1.2h3.3"/>
              <path d="M11.6 2.4a1.3 1.3 0 0 1 1.85 1.85L7.6 10.1l-2.4.6.6-2.4 5.8-5.9Z"/>
            </svg>
          </button>
        </div>
      </div>

      ${threadHtml}

      <!-- Codex-Style Floating Composer Card -->
      <div class="ai-composer-zone ai-codex-composer-zone">
        ${popoverHtml(byok)}
        ${signInHint}
        ${composerQuickChipsHtml}
        <form class="ai-composer-card ai-codex-composer" id="ai-tutor-form">
          ${attachChipsHtml}
          <input type="file" id="ai-file-input" multiple accept="image/*,.txt,.md,.csv,.py,.json,.pdf" hidden>
          <textarea
            id="ai-tutor-input"
            rows="1"
            maxlength="2000"
            placeholder="${esc(snap.mode === 'blind' ? uiT('Disabled during blind exam', 'Deaktivert under blind eksamen') : uiT('Ask Adamlite…', 'Spør Adamlite…'))}"
            ${busy || !canAsk || snap.mode === 'blind' ? 'disabled' : ''}
          >${esc(draft)}</textarea>
          <div class="ai-composer-bar ai-codex-bar">
            <div class="ai-codex-bar-left">
              <button type="button" class="ai-codex-tool-btn" id="ai-attach-btn" title="Attach image, PDF or text file (or paste screenshot)" aria-label="Attach files" ${busy || !canAsk || snap.mode === 'blind' ? 'disabled' : ''}>
                <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>
              </button>
              <span class="ai-ctx-wrap ${Date.now() < ctxTipFlashUntil ? 'is-tip-open' : ''}">
                <button type="button" class="ai-ctx-pill ${contextEnabled && hasQuestion ? 'is-ctx-on' : contextEnabled ? 'is-ctx-idle' : 'is-ctx-off'}" id="ai-ctx-toggle" aria-label="${contextEnabled ? (hasQuestion ? `Context ON: ${esc(shortContextTag(snap))}` : 'Context ready (no active exercise)') : 'Context OFF (general chat)'}" aria-pressed="${contextEnabled ? 'true' : 'false'}">
                  <svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M8 2.1 13 4v3.8c0 3.1-2.1 5.3-5 6.2-2.9-.9-5-3.1-5-6.2V4l5-1.9Z"/>
                    ${contextEnabled ? '<path d="m5.8 8.1 1.5 1.5 3-3.1"/>' : '<path d="M6.2 6.2 9.8 9.8M9.8 6.2 6.2 9.8"/>'}
                  </svg>
                  <span class="ai-ctx-label">${contextEnabled ? (hasQuestion ? 'Context' : 'General') : 'Off'}</span>
                </button>
                <div class="ai-ctx-tooltip" role="tooltip">
                  <strong>${contextEnabled ? (hasQuestion ? 'Exercise + Notes Context ON' : 'Context ON · No Active Exercise') : 'Context OFF · General Chat'}</strong>
                  <span>${contextEnabled ? (hasQuestion ? `Attached: ${esc(shortContextTag(snap))} & matching Markdown notes. Click to turn off.` : 'Open any question to attach it automatically. Click to turn off.') : 'Adamlite will not read the current question or notes. Click to turn on.'}</span>
                </div>
              </span>
            </div>
            <div class="ai-codex-bar-right">
              <button type="button" class="ai-codex-speed-btn ${popoverMode === 'speed' ? 'is-active' : ''}" id="ai-speed-trigger" title="${esc(modelShortLabel())} · ${esc(thinkingShortLabel())} thinking (click to change speed or model)" aria-expanded="${popoverMode === 'speed' ? 'true' : 'false'}">
                <svg class="ai-brain-svg" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z"/>
                  <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z"/>
                </svg>
                <span class="ai-speed-text">
                  <strong class="ai-model-name">${esc(modelShortLabel())}</strong>
                  <span class="ai-speed-tag">${esc(thinkingShortLabel())}</span>
                </span>
              </button>
              <button type="button" class="ai-codex-tool-btn ai-mic-btn ${speechActive ? 'is-recording' : ''}" id="ai-mic-btn" title="${supportsSpeech() ? 'Dictate with speech-to-text' : 'Speech-to-text unavailable in this browser'}" aria-label="Speech to text" aria-pressed="${speechActive ? 'true' : 'false'}" ${!canAsk || snap.mode === 'blind' ? 'disabled' : ''}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 19v3"/>
                </svg>
              </button>
              <button type="submit" class="ai-send-circle ai-codex-send" id="ai-send-btn" title="Send (Enter)" aria-label="Send message" ${busy || !canAsk || snap.mode === 'blind' || (!draft.trim() && !pendingAttachments.length) ? 'disabled' : ''}>
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M8 12.5V3.5M4 7.5 8 3.5l4 4"/>
                </svg>
              </button>
            </div>
          </div>
        </form>
      </div>
    `;

    updatePaneNarrowClass(pane);
    bindResizeHandle(pane);
    bindPaneEvents(pane, snap, messages, canAsk, hadFocus, prevSelStart, prevSelEnd, opts);

    const threadEl = pane.querySelector('#ai-tutor-thread');
    if (threadEl) threadEl.scrollTop = threadEl.scrollHeight;
  }

  function bindPaneEvents(pane, snap, messages, canAsk, hadFocus, prevSelStart, prevSelEnd, opts) {
    bindCommonTabbarEvents(pane);
    pane.querySelector('#ai-back-chats')?.addEventListener('click', () => {
      activeConvoId = '';
      popoverMode = '';
      renderPane({ focusInput: true });
    });
    pane.querySelector('#ai-tutor-new')?.addEventListener('click', () => {
      startNewChat(snap);
      renderPane({ focusInput: true });
    });
    pane.querySelector('#ai-tutor-history')?.addEventListener('click', () => {
      if (activeConvoId) {
        activeConvoId = '';
        showAllChats = true;
      } else {
        showAllChats = !showAllChats;
      }
      popoverMode = '';
      renderPane();
    });
    pane.querySelector('#ai-toggle-all-chats')?.addEventListener('click', () => {
      showAllChats = !showAllChats;
      renderPane();
    });
    pane.querySelector('#ai-tutor-guide')?.addEventListener('click', () => {
      window.StudySpotlightTour?.openFeatureGuide?.('adamlite', { autoVoice: true });
    });
    pane.querySelector('#ai-tutor-settings')?.addEventListener('click', () => {
      popoverMode = popoverMode === 'settings' ? '' : 'settings';
      renderPane({ focusInput: !popoverMode });
    });
    pane.querySelector('#ai-speed-trigger')?.addEventListener('click', () => {
      popoverMode = popoverMode === 'speed' ? '' : 'speed';
      renderPane({ focusInput: !popoverMode });
    });
    pane.querySelector('#ai-menu-open-usage')?.addEventListener('click', () => {
      popoverMode = 'settings';
      renderPane();
    });
    pane.querySelector('#ai-ctx-toggle')?.addEventListener('click', () => {
      contextEnabled = !contextEnabled;
      ctxTipFlashUntil = Date.now() + 2200;
      clearTimeout(ctxTipTimer);
      ctxTipTimer = setTimeout(() => {
        document.querySelector('#ai-tutor-pane .ai-ctx-wrap')?.classList.remove('is-tip-open');
      }, 2250);
      renderPane({ focusInput: true });
    });
    pane.querySelector('#ai-ctx-checkbox')?.addEventListener('change', (ev) => {
      contextEnabled = Boolean(ev.target.checked);
      renderPane();
    });

    // 1-tap starter & quick chips (high conversion on empty pane & above composer)
    pane.querySelectorAll('[data-starter-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (busy) return;
        const act = btn.dataset.starterAction || 'chat';
        const prompt = btn.dataset.starterPrompt || '';
        const lbl = btn.querySelector('span')?.textContent?.trim() || prompt;
        if (!canAsk) {
          await window.StudyCommunity?.requireProfile?.({ allowDemo: true, forcePrompt: true });
          if (!window.StudyCommunity?.isSignedIn?.() && !getByokKey()) return;
          refreshStatus();
        }
        try { window.StudyWebTelemetry?.track?.('feature_use', `adamlite_chip:${act}`); } catch {}
        sendTurn(act, prompt, lbl);
      });
    });

    // Thinking effort selector (Gemini 4 Hydrogen locked — zero hover-to-mutate)
    pane.querySelectorAll('[data-pick-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setThinkingSpeed(btn.dataset.pickSpeed);
        popoverMode = '';
        toast(`Adamlite: Hydrogen · ${thinkingShortLabel()}`);
        renderPane({ focusInput: true });
      });
    });

    // Chat history row open / delete
    pane.querySelectorAll('[data-open-chat-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = findConvoById(btn.dataset.openChatId);
        if (!picked) return;
        activeConvoId = picked.id;
        activeKey = picked.key || 'general';
        popoverMode = '';
        renderPane({ focusInput: true });
      });
    });
    pane.querySelectorAll('[data-del-chat-id]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deleteChat(btn.dataset.delChatId);
        renderPane();
      });
    });

    // File attachments + mic
    const fileInput = pane.querySelector('#ai-file-input');
    pane.querySelector('#ai-attach-btn')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
      if (fileInput.files?.length) addFiles(fileInput.files);
      fileInput.value = '';
    });
    pane.querySelectorAll('[data-rm-att]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pendingAttachments = pendingAttachments.filter((a) => a.id !== btn.dataset.rmAtt);
        renderPane({ focusInput: true });
      });
    });
    pane.querySelector('#ai-mic-btn')?.addEventListener('click', toggleSpeech);

    // Sign in & BYOK settings
    pane.querySelector('#ai-tutor-open-key')?.addEventListener('click', () => {
      popoverMode = 'settings';
      renderPane();
      pane.querySelector('#ai-byok-input')?.focus();
    });
    pane.querySelector('#ai-open-mcp-btn')?.addEventListener('click', () => {
      popoverMode = '';
      renderPane();
      window.StudyTutor?.open?.();
    });
    pane.querySelector('#ai-tutor-signin')?.addEventListener('click', async () => {
      await window.StudyCommunity?.requireProfile?.({ allowDemo: true, forcePrompt: true });
      if (window.StudyCommunity?.isSignedIn?.()) {
        refreshStatus();
        renderPane({ focusInput: true });
        requestAnimationFrame(() => focusComposerIfReady());
      }
    });
    pane.querySelector('#ai-byok-save')?.addEventListener('click', () => {
      const val = pane.querySelector('#ai-byok-input')?.value.trim() || '';
      setByokKey(val);
      popoverMode = '';
      toast(val ? 'Personal Gemini key saved.' : 'Using built-in Adamlite.');
      renderPane({ focusInput: true });
    });
    pane.querySelector('#ai-byok-clear')?.addEventListener('click', () => {
      setByokKey('');
      popoverMode = '';
      toast('Removed personal Gemini key.');
      renderPane({ focusInput: true });
    });

    // Retry a fallback reply directly on Gemini 4 Hydrogen
    pane.querySelectorAll('[data-retry-hydrogen]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (busy || !activeConvo) return;
        const msgIdx = Number(btn.dataset.retryHydrogen);
        const prevUser = [...messages.slice(0, msgIdx)].reverse().find((m) => m.role === 'user');
        if (!prevUser?.text) return;
        sendTurn({ action: 'chat', userMessage: prevUser.text, displayText: prevUser.text });
      });
    });

    // Copy assistant response
    pane.querySelectorAll('[data-copy-msg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const msg = messages[Number(btn.dataset.copyMsg)];
        if (!msg?.text) return;
        try {
          await navigator.clipboard.writeText(msg.text);
          const sp = btn.querySelector('span');
          if (sp) { sp.textContent = 'Copied'; setTimeout(() => { sp.textContent = 'Copy'; }, 1400); }
        } catch { toast('Could not copy response.'); }
      });
    });

    // Composer textarea + paste image + submit
    const inputEl = pane.querySelector('#ai-tutor-input');
    const sendBtn = pane.querySelector('#ai-send-btn');
    const formEl = pane.querySelector('#ai-tutor-form');
    if (inputEl) {
      autoSizeTextarea(inputEl);
      inputEl.addEventListener('input', () => {
        draftByKey.set(activeKey, inputEl.value);
        autoSizeTextarea(inputEl);
        if (sendBtn) sendBtn.disabled = busy || !canAsk || snap.mode === 'blind' || (!inputEl.value.trim() && !pendingAttachments.length);
      });
      inputEl.addEventListener('paste', (ev) => {
        const items = [...(ev.clipboardData?.items || [])];
        const imgFiles = items.filter((it) => it.kind === 'file' && it.type.startsWith('image/')).map((it) => it.getAsFile()).filter(Boolean);
        if (imgFiles.length) {
          ev.preventDefault();
          addFiles(imgFiles);
        }
      });
      inputEl.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey) {
          ev.preventDefault();
          if (inputEl.value.trim() || pendingAttachments.length) formEl?.requestSubmit();
        }
      });
      if (!inputEl.disabled && !popoverMode && (hadFocus || (opts.focusInput && shouldAutoFocusComposer()))) {
        inputEl.focus({ preventScroll: true });
        const end = inputEl.value.length;
        const start = Number.isInteger(prevSelStart) ? Math.min(prevSelStart, end) : end;
        const finish = Number.isInteger(prevSelEnd) ? Math.min(prevSelEnd, end) : end;
        try { inputEl.setSelectionRange(start, finish); } catch {}
      }
    }
    formEl?.addEventListener('click', (ev) => {
      if (!inputEl || inputEl.disabled) return;
      if (ev.target.closest('button, a, select, input, textarea')) return;
      inputEl.focus({ preventScroll: true });
    });
    formEl?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const text = inputEl?.value.trim() || '';
      if ((!text && !pendingAttachments.length) || busy) return;
      stopSpeech(true);
      draftByKey.set(activeKey, '');
      inputEl.value = '';
      autoSizeTextarea(inputEl);
      sendTurn('chat', text, text);
    });
  }

  // ---------------------------------------------------------------------------
  // FAST STREAMING SEND TURN
  // ---------------------------------------------------------------------------
  async function sendTurn(action, userMessage, displayBubble, turnOpts = {}) {
    if (busy) return;
    const includeSolution = action === 'solution' || action === 'check';
    const snap = currentExerciseSnapshot(includeSolution);
    if (snap.mode === 'blind') {
      toast('Adamlite is disabled during blind exams.');
      return;
    }

    const byok = getByokKey();
    const signedIn = Boolean(window.StudyCommunity?.isSignedIn?.());
    if (!byok && !signedIn) {
      toast('Sign in or add your free Gemini API key first.');
      return;
    }

    const attachmentsToSend = [...pendingAttachments];
    window.StudyWebTelemetry?.track?.('feature_use', 'adamlite_ask');
    if (snap.mode === 'practice') {
      window.StudyRunner?.markCurrentQuestionAiAssisted?.('adamlite');
    }
    pendingAttachments = [];
    popoverMode = '';

    const convo = ensureActiveConvo(activeKey, snap);
    if (turnOpts?.statute && typeof turnOpts.statute === 'object') {
      statuteByConvoId.set(convo.id, turnOpts.statute);
      if (statuteByConvoId.size > 24) {
        const firstKey = statuteByConvoId.keys().next().value;
        if (firstKey) statuteByConvoId.delete(firstKey);
      }
    }
    const injectedStatute = turnOpts?.statute || statuteByConvoId.get(convo.id) || null;
    const thread = convo.messages;
    const priorHistory = thread.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    const visibleUser = displayBubble || userMessage || (attachmentsToSend.length ? `Attached ${attachmentsToSend.map((a) => a.name).join(', ')}` : 'Help me with this question.');

    if (thread.length === 0) {
      convo.title = visibleUser.slice(0, 84);
      convo.course = snap.mode === 'practice' ? String(snap.course || '') : convo.course;
      convo.ctxLabel = shortContextTag(snap) || convo.ctxLabel;
    }

    thread.push({
      role: 'user',
      text: visibleUser,
      attachments: attachmentsToSend.map((a) => ({ kind: a.kind, name: a.name })),
    });
    const assistantMsg = { role: 'assistant', text: '', meta: '' };
    thread.push(assistantMsg);
    const assistantIdx = thread.length - 1;
    convo.updatedAt = Date.now();
    persistChats();

    busy = true;
    renderPane();

    const stripDraftFillForDisplay = (raw, streaming = false) => {
      const s = String(raw || '');
      const fullMatch = s.match(/<draft_fill>([\s\S]*?)<\/draft_fill>/i);
      if (fullMatch) {
        return {
          cleanText: s.replace(/\s*<draft_fill>[\s\S]*?<\/draft_fill>\s*/gi, '\n').trim(),
          draftFill: String(fullMatch[1] || '').trim(),
        };
      }
      if (streaming) {
        const openIdx = s.search(/<draft_fill\b/i);
        if (openIdx >= 0) {
          return { cleanText: s.slice(0, openIdx).trimEnd(), draftFill: '' };
        }
        // Hide trailing partial `<draft_` fragment while streaming
        const partialIdx = s.lastIndexOf('<');
        if (partialIdx >= 0 && '<draft_fill>'.startsWith(s.slice(partialIdx).toLowerCase())) {
          return { cleanText: s.slice(0, partialIdx).trimEnd(), draftFill: '' };
        }
      }
      return { cleanText: s, draftFill: '' };
    };

    // Throttled paragraph-memoized incremental DOM painter for streaming chunks
    // (0 listener leaks, never evicts real notes from mdRenderCache, ~70% less CPU)
    let paintQueued = false;
    let lastPaintTs = 0;
    let paintTimer = null;
    const stableBlockCache = new Map();
    const renderStreamingMd = (cleanText) => {
      // Only split outside fenced code blocks (even count of ```) so code fences never break
      const fenceCount = (cleanText.match(/```/g) || []).length;
      if (fenceCount % 2 !== 0 || cleanText.length < 320) {
        return renderSafeMd(cleanText, { skipCache: true });
      }
      const blocks = cleanText.split(/\n{2,}/);
      if (blocks.length <= 1) return renderSafeMd(cleanText, { skipCache: true });
      const tailIdx = blocks.length - 1;
      let htmlOut = '';
      for (let i = 0; i < tailIdx; i++) {
        const blk = blocks[i];
        let cached = stableBlockCache.get(blk);
        if (cached === undefined) {
          cached = renderSafeMd(blk, { skipCache: true });
          if (stableBlockCache.size > 80) stableBlockCache.clear();
          stableBlockCache.set(blk, cached);
        }
        htmlOut += cached;
      }
      htmlOut += renderSafeMd(blocks[tailIdx], { skipCache: true });
      return htmlOut;
    };
    const paintStreamingBubble = () => {
      paintQueued = false;
      paintTimer = null;
      lastPaintTs = performance.now();
      const pane = document.getElementById('ai-tutor-pane');
      const prose = pane?.querySelector(`[data-msg-idx="${assistantIdx}"] .ai-assistant-prose`);
      const threadEl = pane?.querySelector('#ai-tutor-thread');
      const { cleanText } = stripDraftFillForDisplay(assistantMsg.text, true);
      if (prose) prose.innerHTML = renderStreamingMd(cleanText);
      if (threadEl) threadEl.scrollTop = threadEl.scrollHeight;
    };
    const onDelta = (delta) => {
      assistantMsg.text += delta;
      if (paintQueued || paintTimer) return;
      const elapsed = performance.now() - lastPaintTs;
      if (elapsed >= 64) {
        paintQueued = true;
        requestAnimationFrame(paintStreamingBubble);
      } else {
        paintTimer = setTimeout(() => {
          paintTimer = null;
          paintQueued = true;
          requestAnimationFrame(paintStreamingBubble);
        }, 64 - elapsed);
      }
    };

    try {
      const thinking = getThinkingSpeed();
      const model = getPreferredModel();
      const richSnap = await currentExerciseSnapshotAsync(includeSolution);
      const effectivePrompt = userMessage || visibleUser;
      const useDirectGemini = Boolean(byok);
      const statutesText = await fetchVerifiedStatutesText(richSnap, effectivePrompt, injectedStatute);
      const discipline = resolveDiscipline(richSnap, Boolean(injectedStatute || statutesText));
      const contextText = await buildLeanStudyContext(richSnap, effectivePrompt, useDirectGemini ? statutesText : '');
      const wireAttachments = attachmentsToSend.map((a) =>
        a.kind === 'image'
          ? { kind: 'image', name: a.name, mimeType: a.mimeType, base64: a.base64 }
          : { kind: 'text', name: a.name, text: a.text }
      );
      // Automatically attach the student's saved Pad/paper working images AND visible prompt
      // PDF/figure image(s) when Study Context is enabled so Adamlite sees both problem & handwriting!
      if (contextEnabled && richSnap.mode === 'practice' && wireAttachments.length < 3) {
        if (typeof window.StudyRunner?.getCurrentDraftImagesAsync === 'function') {
          const workImgs = await window.StudyRunner.getCurrentDraftImagesAsync(Math.min(2, 3 - wireAttachments.length));
          for (const img of workImgs) {
            wireAttachments.push({ kind: 'image', name: img.name, mimeType: img.mimeType, base64: img.base64, isStudentWork: true });
          }
        }
        if (wireAttachments.length < 3) {
          const autoImgs = captureVisiblePromptImages(Math.min(2, 3 - wireAttachments.length));
          for (const img of autoImgs) {
            wireAttachments.push({ kind: 'image', name: img.name, mimeType: img.mimeType, base64: img.base64 });
          }
        }
      }

      const workerPayload = {
        action,
        message: effectivePrompt,
        context: contextText,
        history: priorHistory,
        thinking,
        model,
        discipline,
        attachments: wireAttachments,
      };
      if (statutesText) workerPayload.statutes = statutesText;

      let res;
      if (useDirectGemini) {
        res = await streamDirectGemini(byok, model, thinking, action, contextText, priorHistory, effectivePrompt, wireAttachments, onDelta, discipline);
      } else if (typeof window.StudyCommunity?.aiStream === 'function') {
        res = await window.StudyCommunity.aiStream('/tutor', workerPayload, onDelta);
      } else {
        res = await window.StudyCommunity.aiRequest('/tutor', workerPayload);
        if (res?.reply) assistantMsg.text = res.reply;
      }

      if (res?.reply && !assistantMsg.text) assistantMsg.text = res.reply;
      const parsedFill = stripDraftFillForDisplay(assistantMsg.text, false);
      if (parsedFill.draftFill) {
        assistantMsg.text = parsedFill.cleanText || assistantMsg.text;
        try {
          window.StudyRunner?.applyTranscribedDraft?.(parsedFill.draftFill, { source: 'adamlite' });
        } catch {}
      }
      if (Number.isFinite(res?.remaining)) {
        serverStatus = {
          available: true,
          provider: res.provider,
          modelLabel: 'Gemini 4 Hydrogen',
          used: res.used,
          limit: res.limit,
          remaining: res.remaining,
        };
      }
      const speedTag = thinking !== 'minimal' ? ` · ${thinkingShortLabel()}` : '';
      assistantMsg.meta = `${res?.modelLabel || 'Adamlite'}${speedTag}`;
      if (res?.fallbackFrom) {
        assistantMsg.fallbackFrom = String(res.fallbackFrom);
        assistantMsg.fallbackReason = String(res.fallbackReason || '');
      }
      lastReplyDiag = {
        modelLabel: String(res?.modelLabel || ''),
        modelId: String(res?.modelId || ''),
        fallbackFrom: String(res?.fallbackFrom || ''),
        fallbackReason: String(res?.fallbackReason || ''),
        provider: String(res?.provider || ''),
      };
      convo.updatedAt = Date.now();
      persistChats();
    } catch (err) {
      assistantMsg.text = `**Error:** ${err?.message || 'Could not reach Adamlite right now.'}`;
      assistantMsg.meta = 'Error';
    } finally {
      busy = false;
      if (!isOpen || paneTab !== 'ai') {
        unreadAiCount = Math.min(9, unreadAiCount + 1);
        updateChatBadgeDot();
      }
      renderPane({ focusInput: isOpen && paneTab === 'ai' });
    }
  }

  async function refreshStatus() {
    if (!window.StudyCommunity?.enabled || !window.StudyCommunity?.isSignedIn?.()) return;
    try {
      serverStatus = await window.StudyCommunity.aiRequest('/status');
      if (isOpen && !busy) renderPane();
    } catch {}
  }

  function focusComposerIfReady() {
    const pane = document.getElementById('ai-tutor-pane');
    const input = pane?.querySelector('#ai-tutor-input');
    if (pane && !pane.hidden && input && !input.disabled && !popoverMode && shouldAutoFocusComposer()) {
      input.focus({ preventScroll: true });
      const end = input.value.length;
      try { input.setSelectionRange(end, end); } catch {}
    }
  }

  function open(opts = {}) {
    if (opts && opts.courseContext) {
      customCourseContext = opts.courseContext;
    } else if (opts && opts.courseContext === null) {
      customCourseContext = null;
    }
    const snap = currentExerciseSnapshot(false);
    if (snap.mode === 'blind') {
      toast('Side panel is disabled during blind exams.');
      return;
    }
    paneTab = opts?.tab === 'chat' ? 'chat' : 'ai';
    if (paneTab === 'chat') {
      if (opts?.peerId) {
        chatView = 'dm';
        chatPeerId = String(opts.peerId);
        chatPeerName = String(opts.peerName || 'Classmate');
      } else if (opts?.view === 'community') {
        chatView = 'community';
      } else if (!opts?.keepView) {
        chatView = 'inbox';
      }
    } else {
      stopInboxPoll();
    }
    const pane = ensurePane();
    const backdrop = document.getElementById('ai-tutor-backdrop');
    closeConflictingDrawers(getDockSide());
    isOpen = true;
    window.StudyWebTelemetry?.track?.('feature_use', paneTab === 'chat' ? 'side_chat_open' : 'adamlite_open');
    pane.hidden = false;
    if (backdrop) backdrop.hidden = false;
    syncBodyClasses();
    renderPane({ focusInput: paneTab === 'ai' });
    if (paneTab === 'chat') {
      refreshInbox({ silent: Boolean(inboxData) });
      prefetchChatMedia();
    } else {
      unreadAiCount = 0;
      updateChatBadgeDot();
      requestAnimationFrame(() => focusComposerIfReady());
      if (!serverStatus) refreshStatus();
    }
  }

  function openChat({ peerId = '', peerName = '', view = '' } = {}) {
    open({ tab: 'chat', peerId, peerName, view, keepView: !peerId && !view && isOpen && paneTab === 'chat' });
  }

  function close() {
    stopSpeech(true);
    stopInboxPoll();
    const pane = document.getElementById('ai-tutor-pane');
    const backdrop = document.getElementById('ai-tutor-backdrop');
    isOpen = false;
    popoverMode = '';
    if (pane) pane.hidden = true;
    if (backdrop) backdrop.hidden = true;
    syncBodyClasses();
  }

  function toggle() {
    if (isOpen && paneTab === 'ai') close();
    else open({ tab: 'ai' });
  }

  function toggleChat() {
    if (isOpen && paneTab === 'chat') close();
    else openChat();
  }

  function syncContext() {
    const snap = currentExerciseSnapshot(false);
    if (snap.mode === 'blind' && isOpen) {
      close();
      return;
    }
    if (isOpen && !busy && paneTab === 'ai') renderPane();
  }

  function setCourseContext(ctx) {
    customCourseContext = ctx || null;
    if (isOpen && !busy && paneTab === 'ai') renderPane();
  }

  function openForCourse(course = {}) {
    const code = String(course.code || '').trim();
    const title = String(course.title || course.name || code || 'Course').trim();
    const school = String(course.school || '').trim();
    const topics = Array.isArray(course.topics) ? course.topics.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 24) : [];
    const deadlines = Array.isArray(course.assignments)
      ? course.assignments
          .filter((a) => a && a.name && a.dueAt)
          .slice(0, 8)
          .map((a) => `- ${String(a.dueAt).slice(0, 10)}: ${String(a.name).trim()}`)
      : [];
    const ctxLines = [
      `Course: ${[code, title].filter(Boolean).join(' — ')}`,
      school ? `University / School: ${school}` : '',
      topics.length ? `Canvas Modules / Syllabus Topics:\n- ${topics.join('\n- ')}` : '',
      deadlines.length ? `Upcoming Assignments:\n${deadlines.join('\n')}` : '',
    ].filter(Boolean).join('\n\n');

    const slug = (code || title).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'course';
    const courseDiscipline = typeof window.StudyLovdata?.detectDiscipline === 'function'
      ? (window.StudyLovdata.detectDiscipline({ courseId: slug, code, title }) || 'general')
      : 'general';
    activeConvoId = '';
    activeKey = `course:${slug}`;
    open({
      tab: 'ai',
      courseContext: {
        mode: 'practice',
        isCourseOverview: true,
        courseId: slug,
        courseCode: code,
        discipline: courseDiscipline,
        questionId: 'overview',
        course: code || title,
        title: title,
        context: ctxLines,
      },
    });
  }

  async function askAction(action = 'check', prompt = '', displayLabel = '', turnOpts = {}) {
    open({ tab: 'ai' });
    const byok = getByokKey();
    let signedIn = Boolean(window.StudyCommunity?.isSignedIn?.());
    if (!byok && !signedIn) {
      if (typeof window.StudyCommunity?.requireProfile === 'function') {
        try {
          const prof = await window.StudyCommunity.requireProfile({ allowDemo: true, forcePrompt: true });
          signedIn = Boolean(prof && window.StudyCommunity?.isSignedIn?.());
        } catch {
          return;
        }
      }
      if (!signedIn) return;
    }
    if (!busy) {
      sendTurn(action, prompt, displayLabel || prompt, turnOpts);
    }
  }

  async function askAboutStatute({ lawKey = '', law = '', shortTitle = '', fullTitle = '', section = '', sec = '', heading = '', paragraphs = '', text = '', officialUrl = '', url = '' } = {}) {
    const snap = currentExerciseSnapshot(false);
    if (snap.mode === 'blind') {
      toast('Adamlite is disabled during blind exams.');
      return;
    }
    const cleanLawKey = String(lawKey || law || '').trim();
    const cleanTitle = String(shortTitle || fullTitle || cleanLawKey || 'Lov').trim();
    const cleanSection = String(section || sec || '').trim();
    const cleanHeading = String(heading || '').trim();
    const cleanParagraphs = (Array.isArray(paragraphs) && paragraphs.length)
      ? paragraphs
      : (typeof paragraphs === 'string' && paragraphs.trim())
        ? paragraphs.trim()
        : String(text || '').trim();
    const refLabel = `${cleanTitle}${cleanSection ? ` § ${cleanSection}` : ''}`.trim();
    const displayLabel = uiT(
      `Explain ${refLabel}${cleanHeading ? ` (${cleanHeading})` : ''}`,
      `Forklar ${refLabel}${cleanHeading ? ` (${cleanHeading})` : ''}`
    );
    const prompt = uiT(
      [
        `Explain ${refLabel}${cleanHeading ? ` (${cleanHeading})` : ''} clearly for a Norwegian law / eiendomsmegling exam:`,
        '1. Core statutory conditions (vilkår) and structure of the provision.',
        '2. Key interpretation points (tolking) or exceptions.',
        '3. Practical exam traps and how to apply it cleanly in subsumsjon.',
        'Quote ONLY the verified official Lovdata text provided in context.',
      ].join('\n'),
      [
        `Forklar ${refLabel}${cleanHeading ? ` (${cleanHeading})` : ''} tydelig på norsk til eksamen i jus / eiendomsmegling:`,
        '1. Sentrale vilkår og oppbyggingen av bestemmelsen.',
        '2. Viktige tolkningspunkter eller unntak.',
        '3. Typiske eksamensfeller og hvordan bestemmelsen brukes i subsumsjon.',
        'Siter KUN den verifiserte offisielle Lovdata-teksten i konteksten.',
      ].join('\n')
    );

    await askAction('concept', prompt, displayLabel, {
      statute: {
        lawKey: cleanLawKey,
        shortTitle: cleanTitle,
        fullTitle: String(fullTitle || '').trim(),
        section: cleanSection,
        heading: cleanHeading,
        paragraphs: cleanParagraphs,
        officialUrl: String(officialUrl || url || '').trim(),
      },
    });
  }

    if (typeof window !== 'undefined') {
    window.addEventListener('studyos:langchange', () => {
      if (isOpen && !busy) {
        renderPane();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && window.StudyCommunity?.isSignedIn?.()) {
        refreshInbox({ silent: true });
      }
    });
    setTimeout(() => {
      if (window.StudyCommunity?.enabled && window.StudyCommunity?.isSignedIn?.()) {
        refreshInbox({ silent: true }).then(() => scheduleBgInboxPoll());
      }
    }, 2500);
  }

  return {
    open,
    openForCourse,
    askAction,
    askAboutStatute,
    openChat,
    close,
    toggle,
    toggleChat,
    isOpen: () => isOpen,
    getDockSide,
    syncContext,
    syncDuelBadge,
    setCourseContext,
    refreshChatOnViewChange: () => {
      if (window.StudyCommunity?.isSignedIn?.()) {
        refreshInbox({ silent: true });
      }
    },
    getDiagnostics: () => {
      const k = getByokKey();
      return {
        thinking: getThinkingSpeed(),
        preferredModel: PRIMARY_MODEL_ID,
        byokType: k ? (/^sk-or-/i.test(k) ? 'openrouter' : 'gemini') : 'none',
        lastModel: lastReplyDiag.modelLabel || serverStatus?.modelLabel || '',
        lastFallback: lastReplyDiag.fallbackFrom
          ? `${lastReplyDiag.fallbackFrom} -> ${lastReplyDiag.modelLabel} (${lastReplyDiag.fallbackReason || 'fallback'})`
          : '',
      };
    },
  };
})();
window.StudyAITutor = window.StudyAiTutor;
