'use strict';

window.StudyCommunity = (() => {
  const api = document.documentElement.dataset.communityApi;
  const keyName = 'study-os-community-profile';
  const demoKey = 'study-os-demo';
  const pendingCodeKey = 'study-os-pending-access-code';
  const oauthFlowKey = 'study-os-oauth-flow-v1';
  const DESKTOP_AUTH_FLOW_KEY = 'study-os-desktop-auth-v1';
  const HOSTED_WEB_ORIGIN = 'https://studyos.no';
  const ALLOWED_DESKTOP_ORIGINS = new Set(['http://127.0.0.1:8765', 'http://localhost:8765']);
  const DESKTOP_STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
  const DESKTOP_CODE_RE = /^[A-Z2-9]{3}-?[A-Z2-9]{3}$/i;
  const isDesktopLoopbackHost = () => (
    window.location?.hostname === '127.0.0.1'
    || window.location?.hostname === 'localhost'
    || document.documentElement?.dataset?.studyMode === 'local'
  );
  const GOOGLE_MARK_SVG = `
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"></path>
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"></path>
      <path fill="#FBBC05" d="M5.84 14.09a6.97 6.97 0 0 1 0-4.18V7.07H2.18a11.01 11.01 0 0 0 0 9.86l3.66-2.84z"></path>
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"></path>
    </svg>`;
  const PASSKEY_MINI_SVG = `
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="8" cy="15" r="4"></circle>
      <path d="M10.85 12.15L19 4"></path>
      <path d="M18 5l2 2"></path>
      <path d="M15 8l2 2"></path>
    </svg>`;
  const BRAND_EMBLEM_HTML = `<img class="auth-emblem-img" src="./pwa/icon-192-v2.png" width="54" height="54" alt="" decoding="async">`;
  const { esc, toast, clockSec, workClock } = window.StudyUI;
  const uiIco = (name, opts) => (window.StudyUI && typeof window.StudyUI.icon === 'function' ? window.StudyUI.icon(name, opts) : '');
  const isNbLang = () => window.StudyI18n?.getLang?.() === 'nb';
  const tr = (en, nb) => (window.StudyI18n?.t ? window.StudyI18n.t(en, nb) : (isNbLang() ? nb : en));
  const uiLocale = () => (isNbLang() ? 'nb-NO' : 'en-GB');
  let activeAuthLangRefresh = null;
  let activeMemberProfileRefresh = null;
  let activeFeedbackRefresh = null;
  let lastCommunityViewState = null;
  let lastLangRefreshSeq = '';
  let pendingOAuthJoin = null;
  function setPendingAccessCode(code) {
    const clean = String(code || '').trim().slice(0, 120);
    if (!clean || /^sos1_/i.test(clean)) return;
    try { sessionStorage.setItem(pendingCodeKey, clean); } catch {}
  }
  function getPendingAccessCode() {
    try { return String(sessionStorage.getItem(pendingCodeKey) || '').trim().slice(0, 120); } catch { return ''; }
  }
  function clearPendingAccessCode() {
    try { sessionStorage.removeItem(pendingCodeKey); } catch {}
  }
  let token = '';
  let currentProfile = null;
  let authConfigPromise = null;
  let turnstilePromise = null;
  let gsiLoadPromise = null;
  let gsiInitializedClient = '';
  let gsiActiveCallback = null;
  let lastSync = '';
  let syncTimer;
  let lastPresence = '';
  let lastPresenceAt = 0;
  let presenceSync = Promise.resolve();
  let lastChatAt = 0;
  let chatLoading = false;
  let openingBreak = false;
  const demoMessages = [];
  const hasWelcomeAccess = () => Number(currentProfile?.welcomeCommunityUntil || 0) > Date.now();
  const isInActiveExercise = () => {
    const runnerEl = document.getElementById('view-runner');
    return Boolean(runnerEl && !runnerEl.hidden);
  };
  const canUse = () => {
    if (window.StudyRooms?.running()) return false;
    if (workClock.canUseBreakTools() || hasWelcomeAccess()) return true;
    return !isInActiveExercise();
  };
  try { token = localStorage.getItem(keyName) || ''; } catch {}

  let pendingNewAccountSignup = false;
  let ownershipVerifiedForToken = '';
  let ownershipVerifyPromise = null;

  function useProfile(key, { isNewAccount = false } = {}) {
    const wasSignedOut = !token;
    const prevToken = token;
    localStorage.setItem(keyName, key);
    token = key;
    if (key !== prevToken) {
      ownershipVerifiedForToken = '';
      ownershipVerifyPromise = null;
      pendingNewAccountSignup = Boolean(key && isNewAccount);
    }
    if (key && wasSignedOut) {
      window.StudyWebTelemetry?.track?.('signup', 'session');
    }
    if (!key) {
      currentProfile = null;
      pendingNewAccountSignup = false;
      ownershipVerifiedForToken = '';
      ownershipVerifyPromise = null;
      if (window.StudyMembers?.isTransient?.()) {
        window.StudyMembers.forget().catch(() => {});
      }
    }
    lastSync = '';
    lastPresence = '';
    lastPresenceAt = 0;
    clearTimeout(syncTimer);
    window.StudyApp?.syncSettingsRows?.();
    window.StudyDuels?.onAuthChanged?.();
    sharesEndpointUnavailable = false;
    lastSharePollAt = 0;
    if (key) setTimeout(() => pollSharesNow().catch(() => {}), 800);
    else hideSharePopup();
  }

  async function ensureOwnershipVerified() {
    if (!api || !token) return false;
    const key = token;
    if (ownershipVerifiedForToken === key && currentProfile?.id) {
      return window.StudyApp?.canSyncLocalStatsForActiveAccount?.() !== false;
    }
    if (ownershipVerifyPromise && ownershipVerifyPromise.key === key) {
      return ownershipVerifyPromise.promise;
    }
    const promise = (async () => {
      try {
        if (!currentProfile?.id) {
          const prof = await request('/profile', null, key);
          if (token !== key) return false;
          currentProfile = prof;
        }
        const isNew = pendingNewAccountSignup;
        pendingNewAccountSignup = false;
        if (window.StudyApp?.verifyAccountOwnership) {
          const guard = await window.StudyApp.verifyAccountOwnership(currentProfile, { isNewAccount: isNew });
          if (token !== key) return false;
          ownershipVerifiedForToken = key;
          return Boolean(guard?.allowed);
        }
        ownershipVerifiedForToken = key;
        return true;
      } catch {
        return false;
      } finally {
        if (ownershipVerifyPromise?.key === key) ownershipVerifyPromise = null;
      }
    })();
    ownershipVerifyPromise = { key, promise };
    return promise;
  }

  async function hashAccessCode(rawCode) {
    const clean = String(rawCode || '').trim();
    if (!/^\S{4,120}$/.test(clean)) return null;
    const enc = new TextEncoder();
    const shaHex = async (str) => {
      const buf = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(str)));
      return [...buf].map((v) => v.toString(16).padStart(2, '0')).join('');
    };
    const proof = await shaHex(clean);
    const upper = clean.toUpperCase();
    const proofUpper = upper === clean ? proof : await shaHex(upper);
    return { proof, proofUpper };
  }

  async function syncTransientArchiveFromProfile(profile) {
    if (!window.StudyMembers?.enabled) return false;
    const mk = profile?.archiveMemberKey || '';
    if (mk) {
      if (!window.StudyMembers.isUnlocked()) {
        try {
          await window.StudyMembers.unlockTransient(mk);
          await window.StudyApp?.refreshArchiveViews?.();
          return true;
        } catch {}
      }
      return true;
    }
    if (window.StudyMembers.isTransient?.()) {
      await window.StudyMembers.forget().catch(() => {});
      await window.StudyApp?.refreshArchiveViews?.();
    }
    return false;
  }

  async function redeemAccessCode(rawCode) {
    if (!api || !token) throw new Error('Sign in first to redeem an access code.');
    const clean = String(rawCode || '').trim();
    if (/^sos1_/i.test(clean)) {
      throw new Error('Paste a sos1_… archive key directly in Settings → Private PDF Archive.');
    }
    const hashes = await hashAccessCode(clean);
    if (!hashes) throw new Error('Enter a valid access code (at least 4 characters).');
    const res = await request('/auth/redeem-code', hashes);
    if (res?.archiveMemberKey && window.StudyMembers?.enabled) {
      await window.StudyMembers.unlockTransient(res.archiveMemberKey);
      await window.StudyApp?.refreshArchiveViews?.();
    }
    return res;
  }

  function toBase64Url(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(str) {
    const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function detectDeviceLabel() {
    const ua = navigator.userAgent || '';
    const os = /iPhone/.test(ua) ? 'iPhone'
      : /iPad/.test(ua) ? 'iPad'
      : /Macintosh|Mac OS/.test(ua) ? 'Mac'
      : /Windows/.test(ua) ? 'Windows'
      : /Android/.test(ua) ? 'Android'
      : 'Device';
    const browser = /Vivaldi/.test(ua) ? 'Vivaldi'
      : /Edg\//.test(ua) ? 'Edge'
      : /Chrome\//.test(ua) ? 'Chrome'
      : /Firefox\//.test(ua) ? 'Firefox'
      : /Safari\//.test(ua) ? 'Safari'
      : 'Browser';
    return `${os} · ${browser}`;
  }

  function getAuthConfig() {
    if (!api) return Promise.resolve({});
    if (!authConfigPromise) {
      authConfigPromise = request('/auth/config', null, '')
        .catch(() => {
          authConfigPromise = null;
          return {};
        });
    }
    return authConfigPromise;
  }

  async function humanToken(form, action, status) {
    const { turnstileSiteKey } = await getAuthConfig();
    if (!turnstileSiteKey) return '';
    status.textContent = 'Checking that you’re human…';
    if (!window.turnstile && !turnstilePromise) {
      turnstilePromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.onload = resolve;
        script.onerror = () => reject(new Error('Could not load the security check. Try again.'));
        document.head.appendChild(script);
      }).catch(error => {
        turnstilePromise = null;
        throw error;
      });
    }
    await turnstilePromise;
    const mount = document.createElement('div');
    form.append(mount);
    let widget;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        const failed = () => reject(new Error('The security check could not finish. Try again.'));
        timer = setTimeout(failed, 120_000);
        widget = window.turnstile.render(mount, {
          sitekey: turnstileSiteKey, action, size: 'flexible', execution: 'execute', appearance: 'interaction-only',
          callback: resolve, 'error-callback': failed, 'expired-callback': failed, 'timeout-callback': failed,
        });
        window.turnstile.execute(widget);
      });
    } finally {
      clearTimeout(timer);
      if (widget) window.turnstile.remove(widget);
      mount.remove();
    }
  }

  const SCHOOL_CATALOG = [
    { name: 'BI Oslo', short: 'BI', aliases: ['BI Norwegian Business School', 'Handelshøyskolen BI'], canvasOrigin: 'https://canvas.bi.no', canvasAliases: ['bi.instructure.com'], timetableUrl: 'https://cloud.timeedit.net/bi/web/public/ri1Q7.html', timetableLabel: 'BI TimeEdit' },
    { name: 'AHO', short: 'AHO', aliases: ['Arkitektur- og designhøgskolen i Oslo', 'Oslo School of Architecture and Design'], canvasOrigin: 'https://aho.instructure.com', canvasAliases: ['canvas.aho.no'], timetableUrl: 'https://cloud.timeedit.net/aho/web/', timetableLabel: 'AHO TimeEdit' },
    { name: 'HiØ', short: 'HiØ', aliases: ['Høgskolen i Østfold', 'Østfold University College', 'Hiof'], canvasOrigin: 'https://hiof.instructure.com', canvasAliases: ['canvas.hiof.no'], timetableUrl: 'https://tp.educloud.no/hiof/', timetableLabel: 'HiØ TP' },
    { name: 'HVL', short: 'HVL', aliases: ['Høgskulen på Vestlandet'], canvasOrigin: 'https://hvl.instructure.com', canvasAliases: ['canvas.hvl.no'], timetableUrl: 'https://tp.educloud.no/hvl/', timetableLabel: 'HVL TP' },
    { name: 'INN', short: 'INN', aliases: ['Universitetet i Innlandet', 'Høgskolen i Innlandet', 'Inland Norway University'], canvasOrigin: 'https://inn.instructure.com', canvasAliases: ['canvas.inn.no'], timetableUrl: 'https://cloud.timeedit.net/inn/web/', timetableLabel: 'INN TimeEdit' },
    { name: 'KHiO', short: 'KHiO', aliases: ['Kunsthøgskolen i Oslo', 'Oslo National Academy of the Arts'], canvasOrigin: 'https://khio.instructure.com', canvasAliases: ['canvas.khio.no'], timetableUrl: 'https://cloud.timeedit.net/khio/web/', timetableLabel: 'KHiO TimeEdit' },
    { name: 'Kristiania', short: 'Kristiania', aliases: ['Høyskolen Kristiania', 'Kristiania University College'], canvasOrigin: 'https://kristiania.instructure.com', canvasAliases: ['canvas.kristiania.no'], timetableUrl: 'https://cloud.timeedit.net/kristiania/web/', timetableLabel: 'Kristiania TimeEdit' },
    { name: 'MF', short: 'MF', aliases: ['MF vitenskapelig høyskole', 'MF Norwegian School of Theology'], canvasOrigin: 'https://mf.instructure.com', canvasAliases: ['canvas.mf.no'], timetableUrl: 'https://cloud.timeedit.net/mf/web/', timetableLabel: 'MF TimeEdit' },
    { name: 'NHH', short: 'NHH', aliases: ['Norges Handelshøyskole', 'Norwegian School of Economics'], canvasOrigin: 'https://canvas.nhh.no', canvasAliases: ['nhh.instructure.com'], timetableUrl: 'https://cloud.timeedit.net/nhh/web/', timetableLabel: 'NHH TimeEdit' },
    { name: 'NIH', short: 'NIH', aliases: ['Norges idrettshøgskole', 'Norwegian School of Sport Sciences'], canvasOrigin: 'https://nih.instructure.com', canvasAliases: ['canvas.nih.no'], timetableUrl: 'https://cloud.timeedit.net/nih/web/', timetableLabel: 'NIH TimeEdit' },
    { name: 'NMBU', short: 'NMBU', aliases: ['Norges miljø- og biovitenskapelige universitet'], canvasOrigin: 'https://nmbu.instructure.com', canvasAliases: ['canvas.nmbu.no'], timetableUrl: 'https://cloud.timeedit.net/nmbu/web/', timetableLabel: 'NMBU TimeEdit' },
    { name: 'Nord', short: 'Nord', aliases: ['Nord universitet', 'Nord University'], canvasOrigin: 'https://nord.instructure.com', canvasAliases: ['canvas.nord.no'], timetableUrl: 'https://cloud.timeedit.net/nord/web/', timetableLabel: 'Nord TimeEdit' },
    { name: 'NTNU', short: 'NTNU', aliases: ['Norges teknisk-naturvitenskapelige universitet'], canvasOrigin: 'https://canvas.ntnu.no', canvasAliases: ['ntnu.instructure.com'], timetableUrl: 'https://tp.educloud.no/ntnu/', timetableLabel: 'NTNU TP' },
    { name: 'OsloMet', short: 'OsloMet', aliases: ['Oslo Metropolitan University'], canvasOrigin: 'https://oslomet.instructure.com', canvasAliases: ['canvas.oslomet.no'], timetableUrl: 'https://tp.educloud.no/oslomet/', timetableLabel: 'OsloMet TP' },
    { name: 'UiA', short: 'UiA', aliases: ['Universitetet i Agder', 'University of Agder'], canvasOrigin: 'https://uia.instructure.com', canvasAliases: ['canvas.uia.no'], timetableUrl: 'https://tp.educloud.no/uia/', timetableLabel: 'UiA TP' },
    { name: 'UiB', short: 'UiB', aliases: ['Universitetet i Bergen', 'University of Bergen'], canvasOrigin: 'https://mitt.uib.no', canvasAliases: ['uib.instructure.com'], timetableUrl: 'https://tp.educloud.no/uib/', timetableLabel: 'UiB TP' },
    { name: 'UiO', short: 'UiO', aliases: ['Universitetet i Oslo', 'University of Oslo'], canvasOrigin: 'https://canvas.uio.no', canvasAliases: ['uio.instructure.com'], timetableUrl: 'https://tp.educloud.no/uio/', timetableLabel: 'UiO TP' },
    { name: 'UiS', short: 'UiS', aliases: ['Universitetet i Stavanger', 'University of Stavanger'], canvasOrigin: 'https://uis.instructure.com', canvasAliases: ['stavanger.instructure.com', 'canvas.uis.no'], timetableUrl: 'https://tp.educloud.no/uis/', timetableLabel: 'UiS TP' },
    { name: 'UiT', short: 'UiT', aliases: ['Universitetet i Tromsø', 'UiT Norges arktiske universitet'], canvasOrigin: 'https://uit.instructure.com', canvasAliases: ['canvas.uit.no'], timetableUrl: 'https://tp.educloud.no/uit/', timetableLabel: 'UiT TP' },
    { name: 'USN', short: 'USN', aliases: ['Universitetet i Sørøst-Norge'], canvasOrigin: 'https://usn.instructure.com', canvasAliases: ['canvas.usn.no'], timetableUrl: 'https://cloud.timeedit.net/usn/web/', timetableLabel: 'USN TimeEdit' },
    { name: 'VID', short: 'VID', aliases: ['VID vitenskapelige høgskole', 'VID Specialized University'], canvasOrigin: 'https://vid.instructure.com', canvasAliases: ['canvas.vid.no'], timetableUrl: 'https://cloud.timeedit.net/vid/web/', timetableLabel: 'VID TimeEdit' },
  ];
  const MAJOR_CATALOG = [
    'BBA (Business Administration)',
    'Business Analytics',
    'Data Science for Business',
    'Datateknologi / Informatikk',
    'Digital Business',
    'Eiendomsmegling',
    'Finans',
    'Indøk (Industriell økonomi)',
    'International Business',
    'IT og informasjonssystemer',
    'Jus / Forretningsjus',
    'Markedsføring / Marketing',
    'Matematikk & Statistikk',
    'MSc Business / Siviløkonom',
    'MSc Finance / Quantitative Finance',
    'Regnskap og revisjon',
    'Samfunnsøkonomi (Economics)',
    'Økonomi og administrasjon (ØkAd)',
  ];
  const MAJOR_LABELS = Object.freeze({
    'BBA (Business Administration)': { en: 'BBA (Business Administration)', nb: 'BBA (Bedriftsøkonomi)', aliases: ['bedriftsøkonomi', 'business administration'] },
    'Business Analytics': { en: 'Business Analytics', nb: 'Business Analytics', aliases: ['forretningsanalyse'] },
    'Data Science for Business': { en: 'Data Science for Business', nb: 'Data Science for Business', aliases: ['datavitenskap'] },
    'Datateknologi / Informatikk': { en: 'Computer Science / Informatics', nb: 'Datateknologi / Informatikk', aliases: ['computer science', 'informatics', 'datateknologi', 'informatikk'] },
    'Digital Business': { en: 'Digital Business', nb: 'Digital Business', aliases: ['digital forretningsutvikling'] },
    'Eiendomsmegling': { en: 'Real Estate', nb: 'Eiendomsmegling', aliases: ['real estate', 'eiendomsmegling'] },
    'Finans': { en: 'Finance', nb: 'Finans', aliases: ['finance', 'finans'] },
    'Indøk (Industriell økonomi)': { en: 'Industrial Economics (Indøk)', nb: 'Indøk (Industriell økonomi)', aliases: ['industrial economics', 'indøk', 'industriell økonomi'] },
    'International Business': { en: 'International Business', nb: 'Internasjonal business', aliases: ['international business', 'internasjonal'] },
    'IT og informasjonssystemer': { en: 'IT & Information Systems', nb: 'IT og informasjonssystemer', aliases: ['it', 'information systems', 'informasjonssystemer'] },
    'Jus / Forretningsjus': { en: 'Law / Business Law', nb: 'Jus / Forretningsjus', aliases: ['law', 'business law', 'jus', 'forretningsjus'] },
    'Markedsføring / Marketing': { en: 'Marketing', nb: 'Markedsføring', aliases: ['marketing', 'markedsføring'] },
    'Matematikk & Statistikk': { en: 'Mathematics & Statistics', nb: 'Matematikk og statistikk', aliases: ['mathematics', 'statistics', 'matematikk', 'statistikk'] },
    'MSc Business / Siviløkonom': { en: 'MSc Business (Siviløkonom)', nb: 'Siviløkonom (MSc Business)', aliases: ['msc business', 'siviløkonom', 'sivøk'] },
    'MSc Finance / Quantitative Finance': { en: 'MSc Finance / Quantitative Finance', nb: 'MSc Finans / Kvantitativ finans', aliases: ['quantitative finance', 'kvantitativ finans'] },
    'Regnskap og revisjon': { en: 'Accounting & Auditing', nb: 'Regnskap og revisjon', aliases: ['accounting', 'auditing', 'regnskap', 'revisjon'] },
    'Samfunnsøkonomi (Economics)': { en: 'Economics', nb: 'Samfunnsøkonomi', aliases: ['economics', 'samfunnsøkonomi'] },
    'Økonomi og administrasjon (ØkAd)': { en: 'Economics & Administration (ØkAd)', nb: 'Økonomi og administrasjon (ØkAd)', aliases: ['economics', 'administration', 'økonomi', 'økad'] },
  });
  const PREFER_NOT_TO_SAY = 'Prefer not to say';
  const PREFER_NOT_TO_SAY_NB = 'Ønsker ikke å oppgi';
  const isPreferNotToSay = (val) => {
    const low = String(val || '').trim().toLowerCase();
    return low === PREFER_NOT_TO_SAY.toLowerCase() || low === PREFER_NOT_TO_SAY_NB.toLowerCase();
  };
  const preferNotToSayLabel = () => tr(PREFER_NOT_TO_SAY, PREFER_NOT_TO_SAY_NB);
  function formatMajorDisplay(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return '';
    if (isPreferNotToSay(clean)) return preferNotToSayLabel();
    const foundKey = MAJOR_CATALOG.find((m) => m.toLowerCase() === clean.toLowerCase());
    if (foundKey && MAJOR_LABELS[foundKey]) {
      return tr(MAJOR_LABELS[foundKey].en, MAJOR_LABELS[foundKey].nb);
    }
    return clean;
  }
  function canonicalizeMajorInput(raw) {
    const clean = String(raw || '').trim();
    if (!clean) return '';
    if (isPreferNotToSay(clean)) return PREFER_NOT_TO_SAY;
    const low = clean.toLowerCase();
    const exact = MAJOR_CATALOG.find((m) => m.toLowerCase() === low);
    if (exact) return exact;
    for (const canonical of MAJOR_CATALOG) {
      const lbl = MAJOR_LABELS[canonical];
      if (!lbl) continue;
      if (lbl.en.toLowerCase() === low || lbl.nb.toLowerCase() === low) {
        return canonical;
      }
    }
    return clean.slice(0, 64);
  }
  function majorCatalogItems() {
    return MAJOR_CATALOG.map((canonical) => {
      const meta = MAJOR_LABELS[canonical];
      return {
        value: canonical,
        label: meta ? tr(meta.en, meta.nb) : canonical,
        aliases: [canonical, ...(meta?.aliases || []), ...(meta ? [meta.en, meta.nb] : [])],
      };
    });
  }
  const LOCAL_SCHOOL_KEY = 'study-os-selected-school-v1';
  const LOCAL_MAJOR_KEY = 'study-os-selected-major-v1';

  const isPublicBadgeVal = (val) => {
    const s = String(val || '').trim();
    return Boolean(s && !isPreferNotToSay(s));
  };

  function bindTypeaheadSelect(sel) {
    if (!sel || sel.dataset.typeaheadBound === '1') return;
    sel.dataset.typeaheadBound = '1';
    let buffer = '';
    let lastChar = '';
    let lastTime = 0;
    let cyclingChar = '';

    sel.addEventListener('keydown', (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (!ev.key || ev.key.length !== 1 || /\s/.test(ev.key)) {
        if (ev.key === 'Escape' || ev.key === 'Enter' || ev.key === 'Tab') {
          buffer = '';
          cyclingChar = '';
        }
        return;
      }
      const ch = ev.key.toLowerCase();
      const now = Date.now();
      const withinWindow = (now - lastTime) < 950;
      const allOpts = [...sel.options].filter((o) => !o.disabled && o.value !== '');
      if (!allOpts.length) return;

      const foldNo = (s) => s.replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/å/g, 'a');
      const labelOf = (opt) => String(opt.textContent || '').trim().toLowerCase();
      const startsWithKey = (opt, prefix) => {
        const lbl = labelOf(opt);
        return lbl.startsWith(prefix) || foldNo(lbl).startsWith(foldNo(prefix));
      };
      const pickOption = (opt) => {
        if (!opt) return;
        const idx = opt.index;
        if (sel.selectedIndex !== idx) {
          sel.selectedIndex = idx;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
      };

      // Repeated same-letter press cycles down matching options (e.g. D -> Data Science -> Datateknologi -> Digital Business)
      if (withinWindow && ch === lastChar && (buffer.length === 1 || cyclingChar === ch)) {
        ev.preventDefault();
        cyclingChar = ch;
        buffer = ch;
        lastTime = now;
        const matches = allOpts.filter((o) => startsWithKey(o, ch));
        if (matches.length) {
          const curPos = matches.findIndex((o) => o.index === sel.selectedIndex);
          pickOption(matches[(curPos + 1) % matches.length]);
        }
        return;
      }

      ev.preventDefault();
      if (withinWindow && !cyclingChar) {
        buffer += ch;
      } else {
        buffer = ch;
        cyclingChar = '';
      }
      lastChar = ch;
      lastTime = now;

      // Try multi-character prefix first (e.g. "di" -> Digital Business, "ok" -> Økonomi, "uio" -> UiO)
      let hit = allOpts.find((o) => startsWithKey(o, buffer));
      if (!hit && buffer.length > 1) {
        buffer = ch;
        const singleMatches = allOpts.filter((o) => startsWithKey(o, ch));
        if (singleMatches.length) {
          const curPos = singleMatches.findIndex((o) => o.index === sel.selectedIndex);
          hit = curPos >= 0 ? singleMatches[(curPos + 1) % singleMatches.length] : singleMatches[0];
        }
      } else if (hit && buffer.length === 1) {
        // Fresh single-letter press: if currently on an option starting with ch, jump to the NEXT one
        const singleMatches = allOpts.filter((o) => startsWithKey(o, ch));
        if (singleMatches.length > 1) {
          const curPos = singleMatches.findIndex((o) => o.index === sel.selectedIndex);
          if (curPos >= 0) hit = singleMatches[(curPos + 1) % singleMatches.length];
        }
      }
      if (hit) pickOption(hit);
    });
  }

  function normalizeCanvasUrl(raw) {
    const val = String(raw || '').trim();
    if (!val) return '';
    const candidate = /^https?:\/\//i.test(val) ? val : `https://${val}`;
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'https:') return '';
      return `https://${u.hostname.toLowerCase()}`;
    } catch {
      return '';
    }
  }

  function schoolConfigFor(name = '', origin = '') {
    const normName = String(name || '').trim().toLowerCase();
    const normOrigin = normalizeCanvasUrl(origin);
    if (normName) {
      const byName = SCHOOL_CATALOG.find((s) =>
        s.name.toLowerCase() === normName
        || s.short.toLowerCase() === normName
        || (Array.isArray(s.aliases) && s.aliases.some((a) => a.toLowerCase() === normName))
      );
      if (byName) return { ...byName, canvasOrigin: normOrigin || byName.canvasOrigin };
    }
    if (normOrigin) {
      const host = new URL(normOrigin).hostname;
      const byOrigin = SCHOOL_CATALOG.find((s) => {
        try {
          if (new URL(s.canvasOrigin).hostname === host) return true;
        } catch {}
        return Array.isArray(s.canvasAliases) && s.canvasAliases.includes(host);
      });
      if (byOrigin) return { ...byOrigin, name: String(name || '').trim() || byOrigin.name };
    }
    const cleanName = String(name || '').trim().slice(0, 48);
    if (cleanName || normOrigin) {
      const shortLabel = cleanName ? (cleanName.length <= 14 ? cleanName : cleanName.slice(0, 14)) : 'Canvas';
      return {
        name: cleanName || 'Custom Canvas',
        short: shortLabel,
        canvasOrigin: normOrigin,
        timetableUrl: 'https://cloud.timeedit.net/',
        timetableLabel: 'TimeEdit / TP',
        isCustom: true,
      };
    }
    return {
      name: '',
      short: '',
      canvasOrigin: '',
      timetableUrl: 'https://cloud.timeedit.net/',
      timetableLabel: 'TimeEdit / TP',
    };
  }

  function readLocalSchool() {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_SCHOOL_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        return { school: String(raw.school || '').trim(), canvasOrigin: String(raw.canvasOrigin || '').trim() };
      }
    } catch {}
    return { school: '', canvasOrigin: '' };
  }

  function saveLocalSchool(school = '', canvasOrigin = '') {
    try {
      const cleanSchool = String(school || '').trim().slice(0, 48);
      const cleanOrigin = normalizeCanvasUrl(canvasOrigin);
      if (!cleanSchool && !cleanOrigin) localStorage.removeItem(LOCAL_SCHOOL_KEY);
      else localStorage.setItem(LOCAL_SCHOOL_KEY, JSON.stringify({ school: cleanSchool, canvasOrigin: cleanOrigin }));
    } catch {}
  }

  function readLocalMajor() {
    try {
      return String(localStorage.getItem(LOCAL_MAJOR_KEY) || '').trim().slice(0, 64);
    } catch {
      return '';
    }
  }

  function saveLocalMajor(major = '') {
    try {
      const clean = String(major || '').trim().slice(0, 64);
      if (!clean) localStorage.removeItem(LOCAL_MAJOR_KEY);
      else localStorage.setItem(LOCAL_MAJOR_KEY, clean);
    } catch {}
  }

  let comboIdSeq = 0;

  function renderComboField({ kind, inputName, label, optional = true, value = '', placeholder = '', maxLength = 64 }) {
    const id = `combo-${kind}-${++comboIdSeq}`;
    const listId = `${id}-list`;
    const cleanVal = String(value || '').trim();
    return `
      <div class="combo-field" data-combo="${esc(kind)}" data-no-i18n>
        <label class="field-label" for="${id}">
          <span class="field-label-row"><span data-combo-label>${esc(label)}</span>${optional ? `<span class="field-opt" data-combo-opt>${esc(tr('Optional', 'Valgfritt'))}</span>` : ''}</span>
        </label>
        <div class="combo-control">
          <input id="${id}" name="${esc(inputName)}" type="text" maxlength="${maxLength}"
            value="${esc(cleanVal)}" placeholder="${esc(placeholder)}"
            autocomplete="off" spellcheck="false" role="combobox"
            aria-autocomplete="list" aria-expanded="false" aria-controls="${listId}"
            data-combo-input>
          <button type="button" class="combo-clear" data-combo-clear aria-label="${esc(tr(`Clear ${label}`, `Tøm ${label}`))}" ${cleanVal ? '' : 'hidden'}>&times;</button>
          <span class="combo-chevron" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 6.5 3.5 3.5 3.5-3.5"/></svg>
          </span>
        </div>
        <div id="${listId}" class="combo-menu" role="listbox" hidden></div>
      </div>`;
  }

  function schoolFieldHtml(selectedSchool = '', selectedOrigin = '') {
    const cleanSchool = String(selectedSchool || '').trim();
    const cleanOrigin = normalizeCanvasUrl(selectedOrigin);
    const isPrivate = isPreferNotToSay(cleanSchool);
    const displaySchool = isPrivate ? preferNotToSayLabel() : cleanSchool;
    const preset = isPrivate ? null : SCHOOL_CATALOG.find((s) => s.name.toLowerCase() === cleanSchool.toLowerCase());
    const isCustom = Boolean(!isPrivate && !preset && (cleanSchool || cleanOrigin));
    return `
      <div class="school-picker-wrap" data-school-picker>
        ${renderComboField({
          kind: 'school',
          inputName: 'schoolInput',
          label: tr('University', 'Universitet'),
          optional: true,
          value: displaySchool,
          placeholder: tr('Search or enter your university', 'Søk eller skriv inn universitet'),
          maxLength: 48,
        })}
        <div class="school-canvas-extra" data-school-custom ${isCustom ? '' : 'hidden'}>
          <label class="field-label">
            <span class="field-label-row"><span>Canvas URL</span><span class="field-opt">${esc(tr('Optional', 'Valgfritt'))}</span></span>
            <input name="customCanvasOrigin" type="text" maxlength="120" value="${esc(isCustom ? cleanOrigin : '')}" placeholder="https://yourschool.instructure.com" autocomplete="off" autocapitalize="off" spellcheck="false" ${isCustom ? '' : 'disabled'}>
          </label>
        </div>
      </div>`;
  }

  function majorFieldHtml(selectedMajor = '') {
    const cleanMajor = String(selectedMajor || '').trim();
    return `
      <div class="school-picker-wrap" data-major-picker>
        ${renderComboField({
          kind: 'major',
          inputName: 'majorInput',
          label: tr('Major', 'Studieretning'),
          optional: true,
          value: formatMajorDisplay(cleanMajor),
          placeholder: tr('Search or enter your major', 'Søk eller skriv inn studieretning'),
          maxLength: 64,
        })}
      </div>`;
  }

  const openComboClosers = new Map();

  function bindComboField(comboEl, catalogItemsOrFn, onValueChange) {
    if (!comboEl || comboEl.dataset.comboBound === '1') return;
    comboEl.dataset.comboBound = '1';
    const input = comboEl.querySelector('[data-combo-input]');
    const menu = comboEl.querySelector('.combo-menu');
    const clearBtn = comboEl.querySelector('[data-combo-clear]');
    if (!input || !menu) return;

    const getNormalizedItems = () => {
      const items = typeof catalogItemsOrFn === 'function' ? catalogItemsOrFn() : catalogItemsOrFn;
      return (Array.isArray(items) ? items : []).map((entry) =>
        typeof entry === 'string'
          ? { value: entry, label: entry, aliases: [] }
          : {
              value: entry.value || entry.name || entry.label || '',
              label: entry.label || entry.name || entry.value || '',
              aliases: Array.isArray(entry.aliases) ? entry.aliases : [],
            }
      );
    };

    let open = false;
    let activeIdx = -1;
    let currentOptions = [];
    let showAllOnOpen = false;

    const syncClear = () => {
      if (clearBtn) clearBtn.hidden = !input.value.trim();
    };

    const getMatches = (query) => {
      const normalizedItems = getNormalizedItems();
      const privateLabel = preferNotToSayLabel();
      const q = String(query || '').trim().toLowerCase();
      if (!q || showAllOnOpen) {
        const list = normalizedItems.map((it) => ({ value: it.label, canonical: it.value, label: it.label, kind: 'preset' }));
        list.push({ value: privateLabel, canonical: PREFER_NOT_TO_SAY, label: privateLabel, kind: 'private' });
        return list;
      }
      const prefix = [];
      const substr = [];
      for (const it of normalizedItems) {
        const low = it.label.toLowerCase();
        const aliasMatch = it.aliases.some((a) => a.toLowerCase().includes(q));
        if (low.startsWith(q)) prefix.push({ value: it.label, canonical: it.value, label: it.label, kind: 'preset' });
        else if (low.includes(q) || aliasMatch) substr.push({ value: it.label, canonical: it.value, label: it.label, kind: 'preset' });
      }
      const list = [...prefix, ...substr];
      const exactMatch = normalizedItems.some((it) => it.label.toLowerCase() === q || it.value.toLowerCase() === q)
        || PREFER_NOT_TO_SAY.toLowerCase() === q
        || PREFER_NOT_TO_SAY_NB.toLowerCase() === q;
      if (!exactMatch) {
        const trimmed = String(query || '').trim();
        list.push({ value: trimmed, canonical: trimmed, label: tr(`Use "${trimmed}"`, `Bruk «${trimmed}»`), kind: 'custom' });
      }
      if (PREFER_NOT_TO_SAY.toLowerCase().includes(q) || PREFER_NOT_TO_SAY_NB.toLowerCase().includes(q)) {
        list.push({ value: privateLabel, canonical: PREFER_NOT_TO_SAY, label: privateLabel, kind: 'private' });
      }
      return list;
    };

    const renderMenu = () => {
      const valNorm = input.value.trim().toLowerCase();
      currentOptions = getMatches(input.value);
      if (activeIdx >= currentOptions.length) activeIdx = currentOptions.length - 1;
      menu.innerHTML = currentOptions.map((opt, idx) => {
        const isSel = opt.kind !== 'custom' && (opt.value.toLowerCase() === valNorm || (opt.canonical && opt.canonical.toLowerCase() === valNorm)) && valNorm !== '';
        const cls = [
          'combo-option',
          idx === activeIdx ? 'is-active' : '',
          isSel ? 'is-selected' : '',
          opt.kind === 'custom' ? 'is-custom' : '',
          opt.kind === 'private' ? 'is-private' : '',
        ].filter(Boolean).join(' ');
        const checkHtml = isSel
          ? '<svg class="combo-check" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-6.5"/></svg>'
          : '';
        return `<button type="button" class="${cls}" role="option" aria-selected="${isSel}" data-combo-idx="${idx}"><span>${esc(opt.label)}</span>${checkHtml}</button>`;
      }).join('');
      const activeEl = activeIdx >= 0 ? menu.querySelector(`[data-combo-idx="${activeIdx}"]`) : null;
      if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
    };

    const closeMenu = () => {
      if (!open) return;
      open = false;
      showAllOnOpen = false;
      activeIdx = -1;
      menu.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      comboEl.classList.remove('is-open');
    };

    openComboClosers.set(comboEl, closeMenu);

    const openMenu = (showAll = false) => {
      for (const [el, closer] of openComboClosers.entries()) {
        if (!el.isConnected) { openComboClosers.delete(el); continue; }
        if (el !== comboEl) closer();
      }
      showAllOnOpen = showAll;
      open = true;
      activeIdx = -1;
      renderMenu();
      menu.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      comboEl.classList.add('is-open');
    };

    const pickOption = (opt) => {
      if (!opt) return;
      input.value = opt.value;
      syncClear();
      closeMenu();
      onValueChange?.(opt.value, true);
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };

    input.addEventListener('focus', () => {
      openMenu(true);
    });
    input.addEventListener('click', () => {
      if (!open) openMenu(true);
    });
    input.addEventListener('input', () => {
      for (const [el, closer] of openComboClosers.entries()) {
        if (!el.isConnected) { openComboClosers.delete(el); continue; }
        if (el !== comboEl) closer();
      }
      showAllOnOpen = false;
      syncClear();
      if (!open) open = true;
      activeIdx = 0;
      renderMenu();
      menu.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      comboEl.classList.add('is-open');
      onValueChange?.(input.value, false);
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (!open) { openMenu(true); activeIdx = 0; renderMenu(); return; }
        activeIdx = currentOptions.length ? (activeIdx + 1) % currentOptions.length : -1;
        renderMenu();
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (!open) { openMenu(true); activeIdx = Math.max(0, currentOptions.length - 1); renderMenu(); return; }
        activeIdx = currentOptions.length ? (activeIdx <= 0 ? currentOptions.length - 1 : activeIdx - 1) : -1;
        renderMenu();
      } else if (ev.key === 'Enter' && open && activeIdx >= 0 && currentOptions[activeIdx]) {
        ev.preventDefault();
        pickOption(currentOptions[activeIdx]);
      } else if (ev.key === 'Escape' && open) {
        ev.preventDefault();
        ev.stopPropagation();
        closeMenu();
      } else if (ev.key === 'Tab') {
        closeMenu();
      }
    });

    menu.addEventListener('mousedown', (ev) => {
      // Keep focus in input so blur doesn't prematurely swallow option clicks
      ev.preventDefault();
    });
    menu.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('[data-combo-idx]');
      if (!btn) return;
      pickOption(currentOptions[Number(btn.dataset.comboIdx)]);
    });

    clearBtn?.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
    });
    clearBtn?.addEventListener('click', () => {
      input.value = '';
      syncClear();
      onValueChange?.('', true);
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.focus();
      openMenu(true);
    });

    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (!comboEl.contains(document.activeElement)) {
          closeMenu();
          onValueChange?.(input.value, false);
        }
      }, 120);
    });

    syncClear();
    onValueChange?.(input.value, false);
  }

  function bindSchoolPickers(root) {
    if (!root) return;
    root.querySelectorAll('[data-school-picker]').forEach((wrap) => {
      const combo = wrap.querySelector('[data-combo="school"]');
      const customBox = wrap.querySelector('[data-school-custom]');
      if (!combo) return;
      const syncCustom = (val) => {
        if (!customBox) return;
        const clean = String(val || '').trim();
        const isPrivate = isPreferNotToSay(clean);
        const isPreset = SCHOOL_CATALOG.some((s) => s.name.toLowerCase() === clean.toLowerCase());
        const showCustom = Boolean(clean && !isPrivate && !isPreset);
        customBox.hidden = !showCustom;
        customBox.querySelectorAll('input').forEach((inp) => { inp.disabled = !showCustom; });
      };
      bindComboField(combo, SCHOOL_CATALOG, syncCustom);
    });
    root.querySelectorAll('[data-major-picker]').forEach((wrap) => {
      const combo = wrap.querySelector('[data-combo="major"]');
      if (!combo) return;
      bindComboField(combo, majorCatalogItems);
    });
    root.querySelectorAll('select[name="secondaryLanguage"]').forEach(bindTypeaheadSelect);
  }

  function refreshSchoolPickersLanguage(root) {
    if (!root) return;
    root.querySelectorAll('[data-combo="school"]').forEach((combo) => {
      const lbl = combo.querySelector('[data-combo-label]');
      const opt = combo.querySelector('[data-combo-opt]');
      const inp = combo.querySelector('[data-combo-input]');
      const clr = combo.querySelector('[data-combo-clear]');
      const uniLbl = tr('University', 'Universitet');
      if (lbl) lbl.textContent = uniLbl;
      if (opt) opt.textContent = tr('Optional', 'Valgfritt');
      if (inp) {
        inp.placeholder = tr('Search or enter your university', 'Søk eller skriv inn universitet');
        if (isPreferNotToSay(inp.value)) inp.value = preferNotToSayLabel();
      }
      if (clr) clr.setAttribute('aria-label', tr(`Clear ${uniLbl}`, `Tøm ${uniLbl}`));
    });
    root.querySelectorAll('[data-combo="major"]').forEach((combo) => {
      const lbl = combo.querySelector('[data-combo-label]');
      const opt = combo.querySelector('[data-combo-opt]');
      const inp = combo.querySelector('[data-combo-input]');
      const clr = combo.querySelector('[data-combo-clear]');
      const majLbl = tr('Major', 'Studieretning');
      if (lbl) lbl.textContent = majLbl;
      if (opt) opt.textContent = tr('Optional', 'Valgfritt');
      if (inp) {
        inp.placeholder = tr('Search or enter your major', 'Søk eller skriv inn studieretning');
        const cur = inp.value.trim();
        if (cur) inp.value = formatMajorDisplay(canonicalizeMajorInput(cur));
      }
      if (clr) clr.setAttribute('aria-label', tr(`Clear ${majLbl}`, `Tøm ${majLbl}`));
    });
  }

  function extractSchoolFields(formData) {
    const raw = String(formData.get('schoolInput') ?? formData.get('schoolPreset') ?? '').trim();
    if (!raw) return { school: '', canvasOrigin: '' };
    if (raw === '__private__' || isPreferNotToSay(raw)) {
      return { school: PREFER_NOT_TO_SAY, canvasOrigin: '' };
    }
    if (raw === '__custom__') {
      const school = String(formData.get('customSchool') || '').trim().slice(0, 48);
      const canvasOrigin = normalizeCanvasUrl(formData.get('customCanvasOrigin') || '');
      return { school, canvasOrigin };
    }
    const found = SCHOOL_CATALOG.find((s) => s.name.toLowerCase() === raw.toLowerCase());
    if (found) return { school: found.name, canvasOrigin: found.canvasOrigin };
    const canvasOrigin = normalizeCanvasUrl(formData.get('customCanvasOrigin') || '');
    return { school: raw.slice(0, 48), canvasOrigin };
  }

  function extractMajorField(formData) {
    const raw = String(formData.get('majorInput') ?? formData.get('majorPreset') ?? '').trim();
    if (!raw) return '';
    if (raw === '__private__' || isPreferNotToSay(raw)) return PREFER_NOT_TO_SAY;
    if (raw === '__custom__') return canonicalizeMajorInput(formData.get('customMajor') || '');
    return canonicalizeMajorInput(raw);
  }

  const SECONDARY_LANGUAGES = [
    { code: '', label: 'None (English only)' },
    { code: 'nb', label: 'Norwegian (Bokmål)' },
    { code: 'nn', label: 'Norwegian (Nynorsk)' },
    { code: 'sv', label: 'Swedish' },
    { code: 'da', label: 'Danish' },
    { code: 'ar', label: 'Arabic (العربية)' },
    { code: 'ur', label: 'Urdu (اردو)' },
    { code: 'pl', label: 'Polish (Polski)' },
    { code: 'de', label: 'German (Deutsch)' },
    { code: 'fr', label: 'French (Français)' },
    { code: 'es', label: 'Spanish (Español)' },
    { code: 'zh', label: 'Chinese (中文)' },
    { code: 'hi', label: 'Hindi (हिन्दी)' },
    { code: 'uk', label: 'Ukrainian (Українська)' },
    { code: 'lt', label: 'Lithuanian (Lietuvių)' },
    { code: 'so', label: 'Somali (Soomaali)' },
    { code: 'vi', label: 'Vietnamese (Tiếng Việt)' },
    { code: 'pt', label: 'Portuguese (Português)' },
    { code: 'it', label: 'Italian (Italiano)' },
    { code: 'ru', label: 'Russian (Русский)' },
    { code: 'tr', label: 'Turkish (Türkçe)' },
    { code: 'fa', label: 'Persian (فارسی)' },
    { code: 'ko', label: 'Korean (한국어)' },
    { code: 'ja', label: 'Japanese (日本語)' },
  ];

  function secondaryLanguageFieldHtml(selected = '') {
    return `
      <label class="field-label">
        <span class="field-label-row"><span>Secondary language</span><span class="field-opt">Optional</span></span>
        <select name="secondaryLanguage" class="clean-select">
          ${SECONDARY_LANGUAGES.map((l) => `<option value="${esc(l.code)}" ${selected === l.code ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}
        </select>
      </label>`;
  }

  function signupConsentHtml() {
    return `
      <label class="check-row" style="font-size:12.5px;align-items:flex-start">
        <input name="tosAccepted" type="checkbox" required style="margin-top:2px">
        <span>I agree to the <a href="./terms.html" target="_blank" rel="noopener">Terms</a> and <a href="./privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</span>
      </label>`;
  }

  function loadGoogleGsi() {
    if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
    if (!gsiLoadPromise) {
      gsiLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client?hl=en';
        script.async = true;
        script.defer = true;
        script.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('Google Sign-In unavailable.')));
        script.onerror = () => reject(new Error('Could not load Google Sign-In.'));
        document.head.appendChild(script);
      });
    }
    return gsiLoadPromise;
  }

  async function mountGoogleButton(container, onCredential, { text = 'continue_with', width = 380 } = {}) {
    if (!container) return false;
    const { googleClientId } = await getAuthConfig();
    if (!googleClientId) {
      container.hidden = true;
      return false;
    }
    try {
      const gsi = await loadGoogleGsi();
      const dark = document.documentElement.dataset.theme === 'dark';
      container.hidden = false;
      container.innerHTML = '';
      gsiActiveCallback = onCredential;
      if (gsiInitializedClient !== googleClientId) {
        gsi.initialize({
          client_id: googleClientId,
          callback: (response) => {
            if (response?.credential && gsiActiveCallback) gsiActiveCallback(response.credential);
          },
          ux_mode: 'popup',
        });
        gsiInitializedClient = googleClientId;
      }
      const rectW = Math.floor(container.getBoundingClientRect().width || container.clientWidth || 0);
      const viewportCap = Math.max(220, Math.floor(window.innerWidth - 72));
      const targetWidth = Math.max(220, Math.min(400, width, rectW > 40 ? rectW : viewportCap, viewportCap));
      gsi.renderButton(container, {
        type: 'standard',
        theme: dark ? 'filled_black' : 'outline',
        size: 'large',
        shape: 'pill',
        text,
        locale: 'en',
        width: targetWidth,
      });
      return true;
    } catch {
      container.hidden = true;
      return false;
    }
  }

  const MICROSOFT_ICON_SVG = `
    <svg viewBox="0 0 21 21" width="17" height="17" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022"></rect>
      <rect x="11" y="1" width="9" height="9" fill="#7fba00"></rect>
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef"></rect>
      <rect x="11" y="11" width="9" height="9" fill="#ffb900"></rect>
    </svg>`;

  const GITHUB_ICON_SVG = `
    <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true">
      <path d="M12 1.5C6.2 1.5 1.5 6.2 1.5 12c0 4.64 3.01 8.58 7.18 9.97.53.1.72-.23.72-.51 0-.25-.01-1.08-.01-1.96-2.92.63-3.54-1.24-3.54-1.24-.48-1.21-1.17-1.54-1.17-1.54-.95-.65.07-.64.07-.64 1.05.07 1.61 1.08 1.61 1.08.94 1.61 2.46 1.14 3.06.87.09-.68.37-1.14.67-1.4-2.33-.26-4.78-1.16-4.78-5.18 0-1.14.41-2.08 1.08-2.81-.11-.27-.47-1.33.1-2.77 0 0 .88-.28 2.89 1.08A10.04 10.04 0 0 1 12 6.84c.89 0 1.79.12 2.63.35 2.01-1.36 2.89-1.08 2.89-1.08.57 1.44.21 2.5.1 2.77.67.73 1.08 1.67 1.08 2.81 0 4.03-2.46 4.91-4.8 5.17.38.33.71.97.71 1.95 0 1.41-.01 2.55-.01 2.9 0 .28.19.61.73.51A10.51 10.51 0 0 0 22.5 12C22.5 6.2 17.8 1.5 12 1.5z"></path>
    </svg>`;

  function providerDisplayName(provider) {
    if (provider === 'microsoft') return 'Microsoft';
    if (provider === 'github') return 'GitHub';
    return 'Google';
  }

  function currentOAuthRedirectUri() {
    const cleanPath = (window.location.pathname || '/').replace(/\/index\.html$/i, '/');
    return `${window.location.origin}${cleanPath || '/'}`;
  }

  async function sha256Base64Url(input) {
    const bytes = new TextEncoder().encode(input);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return toBase64Url(hash);
  }

  async function startOAuthRedirect(provider, mode = 'login') {
    if (!api) throw new Error('Cloud sign-in is unavailable.');
    const cfg = await getAuthConfig();
    const clientId = provider === 'microsoft' ? cfg.microsoftClientId : cfg.githubClientId;
    if (!clientId) throw new Error(`${providerDisplayName(provider)} Sign-In is not configured yet.`);
    if (!window.crypto?.subtle) throw new Error('Secure sign-in requires HTTPS.');

    const state = toBase64Url(crypto.getRandomValues(new Uint8Array(24)));
    const verifier = toBase64Url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = await sha256Base64Url(verifier);
    const redirectUri = currentOAuthRedirectUri();
    const returnParams = new URLSearchParams(window.location.search);
    ['code', 'pass', 'invite'].forEach((key) => returnParams.delete(key));
    try {
      sessionStorage.setItem(oauthFlowKey, JSON.stringify({
        provider,
        mode,
        state,
        verifier,
        redirectUri,
        returnSearch: mode === 'login' && (
          returnParams.get('signin') === '1'
          || returnParams.get('connect_extension') === '1'
          || returnParams.get('desktop_auth') === '1'
        )
          ? returnParams.toString() : '',
        createdAt: Date.now(),
      }));
    } catch {
      throw new Error('Enable browser storage to complete sign-in.');
    }

    let url;
    if (provider === 'microsoft') {
      url = new URL('https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('response_mode', 'query');
      url.searchParams.set('scope', 'openid profile email');
      url.searchParams.set('state', state);
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('prompt', 'select_account');
    } else if (provider === 'github') {
      url = new URL('https://github.com/login/oauth/authorize');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('scope', 'read:user user:email');
      url.searchParams.set('state', state);
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('code_challenge_method', 'S256');
    } else {
      throw new Error('Unsupported sign-in provider.');
    }
    window.location.assign(url.toString());
  }

  function parseDesktopAuthRequest(search = window.location.search) {
    try {
      const params = new URLSearchParams(search || '');
      if (params.get('desktop_auth') !== '1') return null;
      const rawOrigin = String(params.get('desktop_origin') || '').trim().replace(/\/+$/, '');
      const state = String(params.get('desktop_state') || '').trim();
      if (!ALLOWED_DESKTOP_ORIGINS.has(rawOrigin) || !DESKTOP_STATE_RE.test(state)) return null;
      return { origin: rawOrigin, state, host: rawOrigin.replace(/^http:\/\//i, '') };
    } catch {
      return null;
    }
  }

  function clearDesktopAuthParamsFromUrl() {
    try {
      const clean = new URLSearchParams(window.location.search);
      let changed = false;
      for (const k of ['desktop_auth', 'desktop_origin', 'desktop_state', 'desktop_code']) {
        if (clean.has(k)) {
          clean.delete(k);
          changed = true;
        }
      }
      if (!changed) return;
      const nextSearch = clean.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`;
      window.history.replaceState({}, '', nextUrl);
    } catch {}
  }

  function startDesktopWebAuthRedirect({ prefillCode = '' } = {}) {
    const origin = String(window.location?.origin || '').replace(/\/+$/, '');
    if (!ALLOWED_DESKTOP_ORIGINS.has(origin)) {
      throw new Error('Desktop sign-in relay is only available from local Study-OS Desktop.');
    }
    const state = toBase64Url(crypto.getRandomValues(new Uint8Array(24)));
    const payload = JSON.stringify({
      state,
      origin,
      createdAt: Date.now(),
    });
    let stored = false;
    try {
      sessionStorage.setItem(DESKTOP_AUTH_FLOW_KEY, payload);
      stored = true;
    } catch {}
    try {
      localStorage.setItem(DESKTOP_AUTH_FLOW_KEY, payload);
      stored = true;
    } catch {}
    if (!stored) {
      throw new Error('Enable browser storage to complete 1-click Desktop sign-in.');
    }
    const target = new URL('/', HOSTED_WEB_ORIGIN);
    target.searchParams.set('desktop_auth', '1');
    target.searchParams.set('desktop_origin', origin);
    target.searchParams.set('desktop_state', state);
    const cleanCode = String(prefillCode || getPendingAccessCode() || '').trim().slice(0, 120);
    if (cleanCode && !/^sos1_/i.test(cleanCode)) {
      target.searchParams.set('code', cleanCode);
    }
    window.location.assign(target.toString());
    return target.toString();
  }

  async function handleDesktopAuthCallback() {
    if (!api || !isDesktopLoopbackHost()) return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('desktop_auth') === '1') return null;
    const desktopCode = String(params.get('desktop_code') || '').trim();
    const desktopState = String(params.get('desktop_state') || '').trim();
    if (!desktopCode) return null;

    clearDesktopAuthParamsFromUrl();

    let flow = null;
    try {
      const rawSession = sessionStorage.getItem(DESKTOP_AUTH_FLOW_KEY);
      sessionStorage.removeItem(DESKTOP_AUTH_FLOW_KEY);
      if (rawSession) flow = JSON.parse(rawSession);
    } catch {}
    try {
      const rawLocal = localStorage.getItem(DESKTOP_AUTH_FLOW_KEY);
      localStorage.removeItem(DESKTOP_AUTH_FLOW_KEY);
      if (!flow && rawLocal) flow = JSON.parse(rawLocal);
    } catch {}

    const origin = String(window.location?.origin || '').replace(/\/+$/, '');
    const fresh = flow && (Date.now() - Number(flow.createdAt || 0) < 20 * 60 * 1000);
    if (
      !DESKTOP_CODE_RE.test(desktopCode)
      || !DESKTOP_STATE_RE.test(desktopState)
      || !fresh
      || flow.state !== desktopState
      || flow.origin !== origin
    ) {
      toast('Desktop sign-in session expired. Click Continue with studyos.no to try again.');
      return { handled: true, error: 'expired' };
    }

    try {
      const res = await request('/auth/link-redeem', {
        code: desktopCode,
        label: `${detectDeviceLabel()} · Desktop`,
      }, '');
      if (res?.token) {
        useProfile(res.token);
        try { sessionStorage.removeItem(demoKey); } catch {}
        const pendingCode = getPendingAccessCode();
        if (pendingCode && !/^sos1_/i.test(pendingCode)) {
          const codeRes = await redeemAccessCode(pendingCode).catch(() => null);
          if (codeRes?.archiveUnlocked) clearPendingAccessCode();
        }
        currentProfile = await request('/profile').catch(() => null);
        const unlocked = await syncTransientArchiveFromProfile(currentProfile);
        if (unlocked) clearPendingAccessCode();
        toast(unlocked
          ? `Connected Study-OS Desktop as ${res.nickname}! Course PDFs unlocked.`
          : `Connected Study-OS Desktop as ${res.nickname}!`);
        return { handled: true, signedIn: true, desktopLinked: true };
      }
      return { handled: true, error: 'empty_response' };
    } catch (err) {
      toast(err.message || 'Could not finish linking Study-OS Desktop.');
      return { handled: true, error: err.message || 'link_failed' };
    }
  }

  async function handleDesktopAuthRelay() {
    if (!api || isDesktopLoopbackHost()) return false;
    const req = parseDesktopAuthRequest();
    if (!req) return false;
    if (!token) {
      const ok = await requireProfile({ allowDemo: false, forcePrompt: true });
      if (!ok || !token) {
        clearDesktopAuthParamsFromUrl();
        return false;
      }
    }
    if (!currentProfile) {
      currentProfile = await request('/profile').catch(() => null);
    }
    const prof = currentProfile;
    if (!prof) {
      clearDesktopAuthParamsFromUrl();
      return false;
    }

    const gate = document.getElementById('profile-gate');
    if (!gate) {
      clearDesktopAuthParamsFromUrl();
      return false;
    }
    gate.setAttribute('closedby', 'none');
    return new Promise((resolve) => {
      const cancel = () => {
        clearDesktopAuthParamsFromUrl();
        try { gate.close(); } catch {}
        resolve(false);
      };
      gate.innerHTML = `
        <div class="auth-card" data-auth-step="desktop-relay">
          <div class="auth-step-pane" data-step-pane="desktop-relay">
            <button type="button" class="auth-close-x" id="desktop-relay-close" aria-label="Cancel">${uiIco('x', { size: 15 }) || '×'}</button>
            <div class="auth-hero-center">
              <div class="auth-emblem auth-emblem-brand" aria-hidden="true">${BRAND_EMBLEM_HTML}</div>
              <span class="auth-desktop-pill">Connect Study-OS Desktop</span>
              <h1 class="auth-title">Approve Desktop Sign-In</h1>
              <p class="muted auth-sub">Link your account to Study-OS Desktop running locally on <strong>${esc(req.host)}</strong>.</p>
            </div>
            <div class="auth-relay-account">
              ${avatarHtml(prof.nickname, prof.avatar, 40)}
              <div class="auth-relay-account-copy">
                <strong>${esc(prof.nickname)}</strong>
                <small class="muted">Syncs courses, FSRS progress, exams &amp; leaderboard</small>
              </div>
            </div>
            <div class="auth-primary-stack">
              <button type="button" class="primary-btn auth-passkey-btn" id="desktop-relay-approve">
                <span>Connect as ${esc(prof.nickname)} →</span>
              </button>
              <button type="button" class="ghost-btn auth-create-cta" id="desktop-relay-cancel">Cancel</button>
            </div>
            <p id="desktop-relay-status" class="auth-status" role="status"></p>
          </div>
        </div>`;

      const statusEl = gate.querySelector('#desktop-relay-status');
      const approveBtn = gate.querySelector('#desktop-relay-approve');
      gate.querySelector('#desktop-relay-close').onclick = cancel;
      gate.querySelector('#desktop-relay-cancel').onclick = cancel;
      gate.oncancel = (ev) => { ev.preventDefault(); cancel(); };
      gate.onclick = (ev) => { if (ev.target === gate) cancel(); };

      approveBtn.onclick = async () => {
        approveBtn.disabled = true;
        statusEl.textContent = 'Generating one-time Desktop handoff…';
        try {
          const res = await request('/auth/link-code', {});
          const code = String(res?.code || '').trim();
          if (!code) throw new Error('Could not generate a Desktop link code.');
          clearDesktopAuthParamsFromUrl();
          const dest = new URL('/', req.origin);
          dest.searchParams.set('desktop_code', code);
          dest.searchParams.set('desktop_state', req.state);
          statusEl.textContent = 'Returning to Study-OS Desktop…';
          window.location.assign(dest.toString());
          resolve(true);
        } catch (err) {
          approveBtn.disabled = false;
          statusEl.textContent = err.message || 'Could not link Study-OS Desktop.';
        }
      };

      if (!gate.open) {
        gate.showModal();
        gate.focus({ preventScroll: true });
      }
    });
  }

  async function handleOAuthCallback() {
    if (!api) return null;
    const desktopReturn = await handleDesktopAuthCallback();
    if (desktopReturn) return desktopReturn;
    const params = new URLSearchParams(window.location.search);
    const state = params.get('state');
    const code = params.get('code');
    const errParam = params.get('error');
    if (!state || (!code && !errParam)) return null;

    // Immediately scrub OAuth return parameters so ?code= is never misread as a class invite
    const cleanParams = new URLSearchParams(window.location.search);
    ['code', 'state', 'error', 'error_description', 'session_state'].forEach((k) => cleanParams.delete(k));
    const nextSearch = cleanParams.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`;
    try { window.history.replaceState({}, '', nextUrl); } catch {}

    let flow = null;
    try {
      const raw = sessionStorage.getItem(oauthFlowKey);
      sessionStorage.removeItem(oauthFlowKey);
      flow = raw ? JSON.parse(raw) : null;
    } catch {}

    const validProvider = flow?.provider === 'microsoft' || flow?.provider === 'github';
    const fresh = flow && (Date.now() - Number(flow.createdAt || 0) < 15 * 60 * 1000);
    if (!validProvider || !fresh || flow.state !== state) {
      toast('Sign-in session expired. Please try again.');
      return { handled: true, error: 'expired' };
    }

    if (flow.returnSearch) {
      const returnSearch = new URLSearchParams(flow.returnSearch).toString();
      try { window.history.replaceState({}, '', `${window.location.pathname}?${returnSearch}${window.location.hash}`); } catch {}
    }

    const provName = providerDisplayName(flow.provider);
    if (errParam) {
      const cancelled = errParam === 'access_denied';
      toast(cancelled ? `${provName} sign-in cancelled.` : `${provName} sign-in could not be completed.`);
      return { handled: true, error: errParam };
    }

    if (flow.mode === 'link') {
      if (!token) {
        toast('Sign in first to connect this account.');
        return { handled: true, error: 'not_signed_in' };
      }
      try {
        await request(`/auth/${flow.provider}/link`, {
          code,
          codeVerifier: flow.verifier,
          redirectUri: flow.redirectUri,
        });
        toast(`${provName} Sign-In connected! You can now sign in with 1 click.`);
        return { handled: true, linked: flow.provider };
      } catch (err) {
        toast(err.message || `Could not connect ${provName} account.`);
        return { handled: true, error: err.message || 'link_failed' };
      }
    }

    try {
      const res = await request(`/auth/${flow.provider}`, {
        code,
        codeVerifier: flow.verifier,
        redirectUri: flow.redirectUri,
        label: detectDeviceLabel(),
      }, '');
      if (res.needsJoin && res.ticket) {
        pendingOAuthJoin = { ...res, provider: flow.provider };
        return { handled: true, needsJoin: true, provider: flow.provider };
      }
      if (res.token) {
        useProfile(res.token);
        try { sessionStorage.removeItem(demoKey); } catch {}
        const pendingCode = getPendingAccessCode();
        if (pendingCode && !/^sos1_/i.test(pendingCode)) {
          const codeRes = await redeemAccessCode(pendingCode).catch(() => null);
          if (codeRes?.archiveUnlocked) clearPendingAccessCode();
        }
        currentProfile = await request('/profile').catch(() => null);
        const unlocked = await syncTransientArchiveFromProfile(currentProfile);
        if (unlocked) clearPendingAccessCode();
        toast(unlocked ? `Welcome back, ${res.nickname}! Course PDFs unlocked.` : `Welcome back, ${res.nickname}!`);
        return { handled: true, signedIn: true, provider: flow.provider };
      }
      return { handled: true, error: 'empty_response' };
    } catch (err) {
      toast(err.message || `${provName} sign-in failed.`);
      return { handled: true, error: err.message || 'login_failed' };
    }
  }

  function resumePendingOAuthJoin() {
    if (!pendingOAuthJoin) return Promise.resolve(false);
    return requireProfile({ allowDemo: true, forcePrompt: true });
  }

  function supportsPasskeys() {
    return Boolean(window.PublicKeyCredential && navigator.credentials?.create && navigator.credentials?.get && window.isSecureContext);
  }

  async function signInWithPasskey() {
    if (!supportsPasskeys()) throw new Error('Passkeys require a modern browser over HTTPS.');
    const opts = await request('/auth/passkey/login/options', {}, '');
    const publicKey = {
      challenge: fromBase64Url(opts.challenge),
      rpId: opts.rpId,
      timeout: opts.timeout || 60000,
      userVerification: opts.userVerification || 'preferred',
    };
    const assertion = await navigator.credentials.get({ publicKey });
    if (!assertion) throw new Error('Passkey sign-in was cancelled.');
    const res = await request('/auth/passkey/login/verify', {
      credentialId: assertion.id,
      clientDataJSON: toBase64Url(assertion.response.clientDataJSON),
      authenticatorData: toBase64Url(assertion.response.authenticatorData),
      signature: toBase64Url(assertion.response.signature),
      label: detectDeviceLabel(),
    }, '');
    useProfile(res.token);
    const prof = await request('/profile').catch(() => null);
    if (prof) currentProfile = prof;
    return res;
  }

  async function registerPasskey() {
    if (!supportsPasskeys()) throw new Error('Passkeys require a modern browser over HTTPS.');
    const opts = await request('/auth/passkey/register/options', {});
    const publicKey = {
      ...opts,
      challenge: fromBase64Url(opts.challenge),
      user: { ...opts.user, id: fromBase64Url(opts.user.id) },
      excludeCredentials: (opts.excludeCredentials || []).map((c) => ({
        ...c,
        id: fromBase64Url(c.id),
      })),
    };
    const cred = await navigator.credentials.create({ publicKey });
    if (!cred) throw new Error('Passkey setup was cancelled.');
    const spki = cred.response.getPublicKey?.();
    const authData = cred.response.getAuthenticatorData?.();
    const alg = cred.response.getPublicKeyAlgorithm?.() ?? -7;
    if (!spki || !authData) {
      throw new Error('This browser does not support passkey key export. Use a 6-character device code instead.');
    }
    return request('/auth/passkey/register/verify', {
      credentialId: cred.id,
      publicKeySpki: toBase64Url(spki),
      algorithm: alg,
      clientDataJSON: toBase64Url(cred.response.clientDataJSON),
      authenticatorData: toBase64Url(authData),
      label: detectDeviceLabel(),
    });
  }

  async function signOut() {
    const prevProfile = currentProfile ? { ...currentProfile } : null;
    if (api && token) {
      await request('/auth/logout', {}).catch(() => {});
    }
    window.StudyApp?.onAccountSignedOut?.(prevProfile);
    useProfile('');
    window.StudyRooms?.reset?.();
    try { sessionStorage.setItem(demoKey, '1'); } catch {}
    window.StudyApp?.syncSettingsRows?.();
  }

  async function fetchCloudBackup() {
    if (!api || !token) return { hasBackup: false };
    return request('/sync');
  }

  function detectClientSurface() {
    if (document.documentElement?.dataset?.studyMode === 'local') return 'desktop';
    const w = Number(window.innerWidth || 0);
    if (w > 0 && w < 640) return 'mobile';
    if (w > 0 && w < 1024) return 'tablet';
    return 'web';
  }

  async function pushCloudBackup(payload) {
    if (!api || !token) return { ok: false };
    const tagged = payload && typeof payload === 'object' ? { ...payload, client: detectClientSurface() } : payload;
    return request('/sync', tagged);
  }

  async function fetchTimeEdit(url) {
    if (!token) throw new Error('Sign in to load the TimeEdit link, or upload your .ics file.');
    const result = await request('/schedule/timeedit', { url });
    return result.calendar;
  }

  async function fetchExtensionTimeEdit() {
    if (!api || !token) return { hasFeed: false };
    return request('/schedule/timeedit-feed');
  }

  async function approvedCourses() {
    return api ? (await request('/courses', null, '')).courses : [];
  }

  function proposeCourses(courses) {
    return request('/courses/propose', { courses });
  }

  async function request(path, data, key = token) {
    const response = await fetch(api + path, {
      method: data ? 'POST' : 'GET',
      headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(data ? { 'Content-Type': 'application/json' } : {}) },
      body: data ? JSON.stringify(data) : undefined,
      credentials: 'omit',
    });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error(result.error || 'Could not reach the community.');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  async function syncStats() {
    if (!api || !token || window.StudyUI?.devMode?.isActive?.()) return;
    const key = token;
    const allowed = await ensureOwnershipVerified();
    if (!allowed || token !== key) return;
    const stats = window.StudyApp.communityStats();
    const snapshot = JSON.stringify(stats);
    if (snapshot === lastSync) return;
    await request('/stats', stats, key);
    if (token === key) lastSync = snapshot;
  }

  function queueStatsSync() {
    if (!api || !token || window.StudyUI?.devMode?.isActive?.()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => syncStats().catch(() => {}), 800);
  }

  function timerStatus() {
    const state = workClock.getState();
    const remaining = Math.ceil((Number(state.breakEndsAtMs || 0) - Date.now()) / 1000);
    if (state.mode === 'break' && remaining > 0) {
      return { mode: 'break', remaining: Math.min(1800, remaining), elapsed: 0, breakEndsAt: state.breakEndsAtMs };
    }
    if (state.mode === 'working') {
      return { mode: state.wavePausedSinceMs ? 'paused' : 'working', remaining: 0, elapsed: state.elapsedSec };
    }
    return { mode: 'idle', remaining: 0, elapsed: 0 };
  }

  function syncPresence(status = timerStatus()) {
    if (!api || !token || window.StudyUI?.devMode?.isActive?.()) return Promise.resolve();
    const inExercise = isInActiveExercise();
    const activity = status.mode === 'idle' ? '' : String(window.StudyApp?.currentStudyActivity?.() || '').slice(0, 60);
    const marker = `${status.mode}|${status.breakEndsAt || ''}|${activity}|${inExercise ? 1 : 0}`;
    if (marker === lastPresence && (status.mode === 'idle' && !inExercise || Date.now() - lastPresenceAt < 60_000)) {
      return presenceSync;
    }
    lastPresence = marker;
    lastPresenceAt = Date.now();
    const key = token;
    presenceSync = presenceSync.catch(() => {}).then(() => {
      if (token !== key) return;
      const { mode, remaining, elapsed } = timerStatus();
      const inEx = isInActiveExercise();
      const act = mode === 'idle' ? '' : String(window.StudyApp?.currentStudyActivity?.() || '').slice(0, 60);
      return request('/presence', { mode, remaining, elapsed, activity: act, inExercise: inEx, client: detectClientSurface() }, key);
    }).catch((error) => {
      if (token === key && lastPresence === marker) lastPresence = '';
      throw error;
    });
    return presenceSync;
  }

  function notifyViewChange() {
    if (!api || !token) return;
    syncPresence(timerStatus())
      .catch(() => {})
      .finally(() => {
        window.StudyAiTutor?.refreshChatOnViewChange?.();
      });
  }

  function tickPresencePills(root, now = Date.now()) {
    if (!root) return;
    root.querySelectorAll('.lb-status[data-presence-mode]').forEach((el) => {
      const mode = el.dataset.presenceMode;
      if (mode === 'break') {
        const endsAt = Number(el.dataset.presenceBreakEnds || 0);
        const leftSec = Math.max(0, Math.ceil((endsAt - now) / 1000));
        if (leftSec <= 0) {
          el.className = 'lb-status lb-status-idle';
          el.dataset.presenceMode = 'idle';
          el.innerHTML = '<i aria-hidden="true"></i>Offline';
        } else {
          const txt = el.querySelector('.lb-status-txt');
          if (txt) txt.textContent = `On break · ${clockSec(leftSec)}`;
        }
      } else if (mode === 'working') {
        const base = Number(el.dataset.presenceElapsed || 0);
        const upd = Number(el.dataset.presenceUpdated || now);
        const elapsed = Math.min(4500, base + Math.max(0, Math.floor((now - upd) / 1000)));
        const txt = el.querySelector('.lb-status-txt');
        if (txt) txt.textContent = `Studying · ${clockSec(elapsed)}`;
      }
    });
  }

  function clockTick() {
    if (!api) return;
    if (token) {
      const state = timerStatus();
      const inEx = isInActiveExercise();
      if (state.mode !== 'idle' || inEx || (lastPresence && !lastPresence.startsWith('idle||'))) syncPresence(state).catch(() => {});
      if (!document.hidden && !sharesEndpointUnavailable && Date.now() - lastSharePollAt >= 25_000) {
        pollSharesNow().catch(() => {});
      }
    }
    const root = document.getElementById('community-root');
    if (document.getElementById('view-community').hidden) return;
    tickPresencePills(root, Date.now());
    if (!token) return;
    const available = canUse();
    if (!available && root.querySelector('#community-social')) {
      renderLocked(root, currentProfile);
    } else if (available && root.querySelector('#community-locked') && !openingBreak) {
      openingBreak = true;
      render().finally(() => { openingBreak = false; });
    }
  }

  function action(form, handler, status) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = form.querySelector('button[type=submit]');
      submit.disabled = true;
      status.textContent = '';
      try {
        await handler(new FormData(form), form);
      } catch (error) {
        status.textContent = error.message || 'Could not complete that action.';
      } finally {
        submit.disabled = false;
      }
    });
  }

  const privacyNote = `
    <details class="auth-privacy-note">
      <summary>Community privacy &amp; rules</summary>
      <p>Study-OS Community is run independently by the Study-OS project (not affiliated with any university). Use a nickname and keep private info, restricted course files, and active assessment material out of messages.</p>
      <p>Cloudflare (EU) stores your display name, optional university/school, avatar &amp; bio, study and break totals, synced progress, custom study sets and schedule, passkey public keys, recovery key hash, room results, duel rating, chat posts, direct messages, shared study sets, and block list.</p>
      <p>Delete your profile anytime to erase your account, passkeys, synced backup, and message history from the active database. Cloudflare may retain rolling backups briefly.</p>
    </details>`;

  function renderEntry(root, error = '', onSignedIn = render, onDemo, prefillCode = '') {
    window.StudyWebTelemetry?.track?.('auth_open', onDemo ? 'modal' : 'tab');
    const isDesktopLoopback = isDesktopLoopbackHost();
    const desktopAuthReq = !isDesktopLoopback ? parseDesktopAuthRequest() : null;
    const isInAppBrowser = /MicroMessenger|Instagram|FBAN|FBAV|Line\/|Snapchat|Musical_ly|TikTok|BytedanceWebview|Weibo/i.test(navigator.userAgent || '');
    const passkeyReady = supportsPasskeys() && !isDesktopLoopback && !isInAppBrowser;
    const localSchool = readLocalSchool();
    const localMajor = readLocalMajor();
    const cleanPrefill = String(prefillCode || getPendingAccessCode() || '').trim().slice(0, 120);
    if (cleanPrefill) setPendingAccessCode(cleanPrefill);
    const legalLineHtml = (verb = 'continuing') => `
      <p class="auth-legal-line">By ${verb}, you agree to our <a href="./terms.html" target="_blank" rel="noopener">Terms</a> and <a href="./privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</p>`;

    root.innerHTML = `
      <div class="auth-card" data-auth-step="entry">
        <!-- STEP 1: CALM FLAGSHIP ENTRY (zero scroll, 1-click primary actions) -->
        <div class="auth-step-pane" data-step-pane="entry">
          ${onDemo ? `<button type="button" class="auth-close-x" id="auth-close-x" title="Continue with limited preview" aria-label="Close sign in">${uiIco('x', { size: 15 }) || '×'}</button>` : ''}
          <div class="auth-hero-center">
            <div class="auth-emblem auth-emblem-brand" aria-hidden="true">${BRAND_EMBLEM_HTML}</div>
            ${isDesktopLoopback ? '<span class="auth-desktop-pill">Desktop Edition · Local + Cloud</span>' : ''}
            <h1 class="auth-title">Welcome to Study-OS</h1>
            <p class="muted auth-sub" id="community-signup-intro">${isDesktopLoopback
              ? 'Sign in once to sync your courses, progress &amp; leaderboard with studyos.no.'
              : 'Save your progress and sync your university courses.'}</p>
          </div>

          ${desktopAuthReq ? `<div class="auth-pass-ready-pill" role="status"><span>${uiIco('check', { size: 13 })} Sign in to connect <strong>Study-OS Desktop</strong> (${esc(desktopAuthReq.host)})</span></div>` : ''}
          ${cleanPrefill ? `<div class="auth-pass-ready-pill" role="status"><span>${uiIco('check', { size: 13 })} Class code <strong>${esc(cleanPrefill)}</strong> applied — sign in to unlock PDFs</span> <button type="button" class="auth-link-btn" id="community-edit-code" style="margin-left:6px;text-decoration:underline;font-size:11.5px">Change</button></div>` : ''}

          <div id="community-top-code-wrap" class="auth-access-code-box" hidden>
            <label class="field-label" style="margin:0">
              <span class="field-label-row"><span>Class access code</span><span class="field-opt" id="community-top-code-hint">Optional</span></span>
              <input id="community-top-code" type="text" value="${esc(cleanPrefill)}" autocomplete="off" spellcheck="false" autocapitalize="characters" placeholder="Enter your class code" maxlength="120">
            </label>
          </div>

          <div class="auth-primary-stack">
            ${isDesktopLoopback ? `
              <button type="button" class="primary-btn auth-passkey-btn" id="community-desktop-web-cta">
                <span>Continue with studyos.no →</span>
              </button>
              <div class="auth-desktop-providers" aria-label="Supported sign-in methods via studyos.no">
                <span class="auth-provider-chip">${GOOGLE_MARK_SVG}<span>Google</span></span>
                <span class="auth-provider-chip">${MICROSOFT_ICON_SVG}<span>Microsoft</span></span>
                <span class="auth-provider-chip">${PASSKEY_MINI_SVG}<span>Passkey</span></span>
              </div>
            ` : isInAppBrowser ? `
              <p class="muted" id="community-in-app-signup-note" style="margin:0 0 6px;font-size:12px;text-align:center">
                Open Study-OS in your browser for Google or passkey sign-in.
              </p>
            ` : `
              <div id="community-google-slot" class="auth-google-slot" hidden></div>
              <div id="community-oauth-extra" class="auth-oauth-extra" hidden></div>
            `}
            ${passkeyReady ? `
              <button type="button" class="primary-btn auth-passkey-btn" id="community-passkey-login">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="8" cy="15" r="4"></circle>
                  <path d="M10.85 12.15L19 4"></path>
                  <path d="M18 5l2 2"></path>
                  <path d="M15 8l2 2"></path>
                </svg>
                <span>Sign in with Passkey</span>
              </button>
            ` : ''}
          </div>

          <div class="auth-or" id="community-auth-or" ${passkeyReady || isDesktopLoopback ? '' : 'hidden'}><span>or</span></div>

          ${isDesktopLoopback ? `
            <button type="button" class="ghost-btn auth-create-cta" id="community-desktop-device-cta">Enter 6-character device code or key</button>
          ` : `
            <button type="button" class="${isInAppBrowser ? 'primary-btn auth-passkey-btn' : 'ghost-btn'} auth-create-cta" id="community-start-signup">${cleanPrefill ? 'Create free account' : 'Create account with a class code'}</button>
          `}

          <div class="auth-entry-links">
            ${isDesktopLoopback ? `
              <button type="button" class="auth-link-btn" id="community-start-signup">Create account</button>
              <span class="auth-link-dot" aria-hidden="true">·</span>
              <button type="button" class="auth-link-btn" id="community-toggle-code" ${cleanPrefill ? 'hidden' : ''}>Class code</button>
              ${onDemo ? `<span class="auth-link-dot" id="community-link-dot-1" ${cleanPrefill ? 'hidden' : ''} aria-hidden="true">·</span><button type="button" class="auth-link-btn" id="community-demo">Preview first</button>` : ''}
            ` : `
              <button type="button" class="auth-link-btn" id="community-toggle-code" ${cleanPrefill ? 'hidden' : ''}>Class code</button>
              <span class="auth-link-dot" id="community-link-dot-1" ${cleanPrefill ? 'hidden' : ''} aria-hidden="true">·</span>
              <button type="button" class="auth-link-btn" id="community-open-device">Device code</button>
              ${onDemo ? '<span class="auth-link-dot" aria-hidden="true">·</span><button type="button" class="auth-link-btn" id="community-demo">Preview first</button>' : ''}
            `}
          </div>

          <div class="auth-lang-row" data-no-i18n style="display:flex;align-items:center;justify-content:center;gap:6px;margin-top:8px;font-size:12px;color:var(--muted)">
            <span id="auth-lang-lbl">${esc(tr('Language:', 'Språk:'))}</span>
            <button type="button" class="auth-link-btn" data-auth-lang="auto">Auto</button>
            <span class="auth-link-dot" aria-hidden="true">·</span>
            <button type="button" class="auth-link-btn" data-auth-lang="en">English</button>
            <span class="auth-link-dot" aria-hidden="true">·</span>
            <button type="button" class="auth-link-btn" data-auth-lang="nb">Norsk</button>
          </div>

          ${legalLineHtml('continuing')}
        </div>

        <!-- STEP 2A + 2B: PROGRESSIVE 2-STEP ACCOUNT CREATION (1 focused question at a time) -->
        <form id="community-join" class="auth-step-pane auth-form" data-step-pane="join" hidden>
          <div class="auth-step-nav">
            <button type="button" class="auth-back-btn" id="auth-join-back">← Back</button>
            <div class="auth-step-dots" aria-label="Signup progress">
              <span class="auth-dot is-active" data-dot="1"></span>
              <span class="auth-dot" data-dot="2"></span>
              <small class="muted" id="auth-join-step-label">1 of 2</small>
            </div>
          </div>

          <!-- Sub-step 1: Nickname (+ required access code only if closed signup) -->
          <div class="auth-substep" data-join-substep="1">
            <div class="auth-step-heading">
              <h2>Pick a study nickname</h2>
              <p class="muted">Shown on the leaderboard &amp; study rooms. You can change it later.</p>
            </div>
            <label class="field-label">
              Nickname
              <input name="nickname" type="text" minlength="2" maxlength="24" placeholder="e.g. Alex" autocomplete="username" required>
            </label>
            <label class="field-label" data-join-invite hidden>
              Class access code
              <input name="invite" type="text" disabled autocomplete="off" spellcheck="false" autocapitalize="characters" placeholder="Enter your class code" maxlength="120">
            </label>
            <button type="button" class="primary-btn auth-next-btn" id="auth-join-next">Continue →</button>
          </div>

          <!-- Sub-step 2: Optional school & major (skip in 1 click) -->
          <div class="auth-substep" data-join-substep="2" hidden>
            <div class="auth-step-heading">
              <h2>Where do you study?</h2>
              <p class="muted">Optional — adds your university badge and matches course filters.</p>
            </div>
            ${schoolFieldHtml(localSchool.school, localSchool.canvasOrigin)}
            ${majorFieldHtml(localMajor)}
            <details class="auth-more-opts">
              <summary>More options (language &amp; passkey)</summary>
              <div class="auth-more-opts-body">
                ${secondaryLanguageFieldHtml('')}
                ${passkeyReady ? '<label class="check-row" style="font-size:13px"><input name="withPasskey" type="checkbox"> Set up a Passkey right after signup</label>' : ''}
              </div>
            </details>
            <button type="submit" class="primary-btn auth-next-btn" id="auth-join-submit">Create free account →</button>
            <button type="button" class="auth-skip-btn" id="auth-join-skip">Skip details &amp; start studying</button>
            ${legalLineHtml('creating an account')}
          </div>
        </form>

        <!-- OAUTH FIRST-TIME COMPLETE STEP (Google / Microsoft / GitHub — 1 fast focused step) -->
        <div class="auth-step-pane" id="community-google-complete-wrap" data-step-pane="google" hidden>
          <div class="auth-step-nav">
            <button type="button" class="auth-back-btn" id="community-google-back">← Back</button>
            <span class="badge good" id="community-oauth-badge">${uiIco('check', { size: 12 })} Google verified</span>
          </div>
          <div class="auth-step-heading">
            <h2>Finish your profile</h2>
            <p class="muted" id="community-google-complete-note">Choose a nickname &amp; optional school to start.</p>
          </div>
          <form id="community-google-complete-form" class="auth-form">
            <input type="hidden" name="ticket">
            <label class="field-label">Nickname <input name="nickname" type="text" minlength="2" maxlength="24" required></label>
            ${schoolFieldHtml(localSchool.school, localSchool.canvasOrigin)}
            ${majorFieldHtml(localMajor)}
            <label class="field-label" data-join-invite="google" hidden>Class access code <input name="invite" type="text" disabled autocomplete="off" spellcheck="false" autocapitalize="characters" placeholder="Enter your class code" maxlength="120"></label>
            <details class="auth-more-opts">
              <summary>More options (language)</summary>
              <div class="auth-more-opts-body">
                ${secondaryLanguageFieldHtml('')}
              </div>
            </details>
            <button type="submit" class="primary-btn auth-next-btn">Start studying →</button>
            ${legalLineHtml('continuing')}
          </form>
        </div>

        <!-- DEVICE CODE & RECOVERY KEY STEP (cleanly separated from Step 1) -->
        <div class="auth-step-pane" data-step-pane="device" hidden>
          <div class="auth-step-nav">
            <button type="button" class="auth-back-btn" id="auth-device-back">← Back</button>
            <span class="muted" style="font-size:12.5px;font-weight:600">Sign in on another device</span>
          </div>
          <div class="ios-segmented auth-tabs auth-tabs-2" role="tablist" aria-label="Device sign in method">
            <button type="button" role="tab" class="active" data-auth-tab="code" aria-selected="true">Device code</button>
            <button type="button" role="tab" data-auth-tab="key" aria-selected="false">Recovery / key</button>
          </div>
          <form id="community-link-redeem" class="auth-form" data-auth-pane="code">
            <label class="field-label">6-character device code
              <input name="code" type="text" maxlength="7" autocomplete="off" spellcheck="false" placeholder="K7M-9P2" style="text-transform:uppercase;letter-spacing:0.12em;font-family:ui-monospace,monospace;font-weight:700" required>
            </label>
            <button type="submit" class="primary-btn auth-next-btn">Link this device</button>
            <small class="muted">On a signed-in device, open <b>Settings → Passkeys &amp; Linked Devices</b> to generate a 5-minute code.</small>
          </form>
          <form id="community-sign-in" class="auth-form" data-auth-pane="key" hidden>
            <label class="field-label">Recovery or profile key <input name="key" type="password" required autocomplete="off" autocapitalize="off" spellcheck="false"></label>
            <button type="submit" class="primary-btn auth-next-btn">Sign in with key</button>
          </form>
        </div>

        <p id="community-status" class="auth-status" role="status">${esc(error)}</p>
      </div>`;

    const card = root.querySelector('.auth-card');
    const status = root.querySelector('#community-status');
    bindSchoolPickers(root);

    let currentStep = 'entry';
    let joinSubstep = 1;
    let authCfg = {};

    const setStep = (step, sub = 1) => {
      currentStep = step;
      card.dataset.authStep = step;
      status.textContent = '';
      root.querySelectorAll('[data-step-pane]').forEach((pane) => {
        pane.hidden = pane.dataset.stepPane !== step;
      });
      if (step === 'join') {
        joinSubstep = sub;
        root.querySelectorAll('[data-join-substep]').forEach((el) => {
          el.hidden = Number(el.dataset.joinSubstep) !== sub;
        });
        root.querySelectorAll('.auth-dot').forEach((dot) => {
          dot.classList.toggle('is-active', Number(dot.dataset.dot) <= sub);
        });
        const lbl = root.querySelector('#auth-join-step-label');
        if (lbl) lbl.textContent = tr(`${sub} of 2`, `${sub} av 2`);
        window.requestAnimationFrame(() => {
          if (sub === 1) root.querySelector('#community-join input[name="nickname"]')?.focus();
          else root.querySelector('#community-join [data-combo="school"] input')?.focus();
        });
      } else if (step === 'device') {
        window.requestAnimationFrame(() => {
          const activePane = root.querySelector('[data-step-pane="device"] [data-auth-pane]:not([hidden])');
          activePane?.querySelector('input')?.focus();
        });
      } else if (step === 'google') {
        window.requestAnimationFrame(() => {
          root.querySelector('#community-google-complete-form input[name="nickname"]')?.focus();
        });
      }
    };

    if (onDemo) {
      root.querySelector('#community-demo')?.addEventListener('click', onDemo);
      root.querySelector('#auth-close-x')?.addEventListener('click', onDemo);
    }

    const syncAuthLangBtns = () => {
      const curMode = window.StudyI18n?.getMode?.() || 'auto';
      const langLbl = root.querySelector('#auth-lang-lbl');
      if (langLbl) langLbl.textContent = tr('Language:', 'Språk:');
      root.querySelectorAll('[data-auth-lang]').forEach((b) => {
        const active = b.dataset.authLang === curMode;
        b.style.fontWeight = active ? '700' : '500';
        b.style.color = active ? 'var(--accent)' : '';
        b.setAttribute('aria-pressed', String(active));
      });
      const stepLbl = root.querySelector('#auth-join-step-label');
      if (stepLbl) stepLbl.textContent = tr(`${joinSubstep} of 2`, `${joinSubstep} av 2`);
      refreshSchoolPickersLanguage(root);
    };
    syncAuthLangBtns();
    activeAuthLangRefresh = () => {
      if (!root.isConnected) return;
      syncAuthLangBtns();
    };
    root.querySelectorAll('[data-auth-lang]').forEach((b) => {
      b.addEventListener('click', () => {
        window.StudyI18n?.setLang?.(b.dataset.authLang || 'auto');
        syncAuthLangBtns();
      });
    });

    const googleSlot = root.querySelector('#community-google-slot');
    const oauthExtraSlot = root.querySelector('#community-oauth-extra');
    const authOr = root.querySelector('#community-auth-or');
    const createBtn = root.querySelector('#community-start-signup');
    const signupIntro = root.querySelector('#community-signup-intro');
    const inAppSignupNote = root.querySelector('#community-in-app-signup-note');
    let googleShown = false;
    let extraOAuthShown = false;
    const syncEntryPrimaryCta = () => {
      const anyPrimary = googleShown || extraOAuthShown || passkeyReady || isDesktopLoopback;
      if (authOr) authOr.hidden = !anyPrimary;
      if (createBtn && !isInAppBrowser && !isDesktopLoopback) {
        createBtn.classList.toggle('primary-btn', !anyPrimary);
        createBtn.classList.toggle('auth-passkey-btn', !anyPrimary);
        createBtn.classList.toggle('ghost-btn', anyPrimary);
      }
    };
    const topCodeWrap = root.querySelector('#community-top-code-wrap');
    const topCodeInput = root.querySelector('#community-top-code');
    const topCodeHint = root.querySelector('#community-top-code-hint');
    const toggleCodeBtn = root.querySelector('#community-toggle-code');
    const linkDot1 = root.querySelector('#community-link-dot-1');

    const syncCodeInputs = (val) => {
      root.querySelectorAll('input[name="invite"]').forEach((inp) => {
        if (inp.value !== val) inp.value = val;
      });
    };
    if (cleanPrefill) syncCodeInputs(cleanPrefill);
    topCodeInput?.addEventListener('input', () => syncCodeInputs(topCodeInput.value));
    root.querySelectorAll('input[name="invite"]').forEach((inp) => {
      inp.addEventListener('input', () => {
        if (topCodeInput && topCodeInput.value !== inp.value) topCodeInput.value = inp.value;
      });
    });

    const toggleTopCode = () => {
      if (!topCodeWrap) return;
      topCodeWrap.hidden = !topCodeWrap.hidden;
      if (!topCodeWrap.hidden) topCodeInput?.focus();
    };
    toggleCodeBtn?.addEventListener('click', toggleTopCode);
    root.querySelector('#community-edit-code')?.addEventListener('click', toggleTopCode);

    const openOAuthCompleteStep = (res) => {
      const form = root.querySelector('#community-google-complete-form');
      if (!form || !res?.ticket) return;
      const prov = res.provider || 'google';
      const provName = providerDisplayName(prov);
      form.dataset.oauthProvider = prov;
      form.elements.ticket.value = res.ticket;
      form.elements.nickname.value = res.suggestedName || '';
      const badge = root.querySelector('#community-oauth-badge');
      if (badge) badge.innerHTML = `${uiIco('check', { size: 12 })} ${esc(provName)} verified`;
      const note = root.querySelector('#community-google-complete-note');
      if (note) {
        note.textContent = res.detectedSchool?.school
          ? `Detected ${res.detectedSchool.school} from your email — confirm your nickname to start.`
          : 'Choose a nickname & optional school to start.';
      }
      const schInp = form.querySelector('input[name="schoolInput"]');
      if (schInp && !schInp.value.trim() && res.detectedSchool?.school) {
        schInp.value = res.detectedSchool.school;
        const clearBtn = form.querySelector('[data-combo="school"] [data-combo-clear]');
        if (clearBtn) clearBtn.hidden = false;
        const customBox = form.querySelector('[data-school-custom]');
        if (customBox) {
          customBox.hidden = true;
          customBox.querySelectorAll('input').forEach((inp) => { inp.disabled = true; });
        }
      }
      if (form.elements.invite && topCodeInput?.value) {
        form.elements.invite.value = topCodeInput.value.trim();
      }
      setStep('google');
    };

    getAuthConfig().then((cfg) => {
      authCfg = cfg || authCfg;
      const { openSignup, googleOpenSignup, oauthOpenSignup, requireCodeOnLogin, archivePassEnabled, microsoftClientId, githubClientId } = authCfg;
      const canOAuthOpenSignup = Boolean(oauthOpenSignup ?? googleOpenSignup);
      if (createBtn && openSignup && !isDesktopLoopback) createBtn.textContent = 'Create free account';
      if (inAppSignupNote && !openSignup && !cleanPrefill && authCfg.signupsOpen && googleOpenSignup && !requireCodeOnLogin) {
        inAppSignupNote.textContent = 'Open Study-OS in Safari or Chrome to sign up with Google without a class code.';
      }
      const mustShowTopCode = Boolean(requireCodeOnLogin) && !cleanPrefill;
      if (topCodeWrap) topCodeWrap.hidden = !mustShowTopCode;
      if (mustShowTopCode) {
        if (toggleCodeBtn) toggleCodeBtn.hidden = true;
        if (linkDot1) linkDot1.hidden = true;
      } else if (!cleanPrefill && !archivePassEnabled && openSignup) {
        if (toggleCodeBtn) toggleCodeBtn.hidden = true;
        if (linkDot1) linkDot1.hidden = true;
      }
      if (topCodeHint) {
        topCodeHint.textContent = requireCodeOnLogin ? 'Required' : 'Optional';
      }
      root.querySelectorAll('[data-join-invite]').forEach((label) => {
        const isOAuthField = label.dataset.joinInvite === 'google';
        const hasTopCode = Boolean((topCodeInput?.value || '').trim());
        const hideField = Boolean(openSignup || (isOAuthField && canOAuthOpenSignup && !requireCodeOnLogin) || hasTopCode);
        label.hidden = hideField;
        const inp = label.querySelector('input');
        if (inp) {
          inp.disabled = hideField;
          inp.required = !hideField;
        }
      });

      if (oauthExtraSlot && !isDesktopLoopback && !isInAppBrowser) {
        const extras = [];
        if (microsoftClientId) extras.push({ id: 'microsoft', name: 'Microsoft', icon: MICROSOFT_ICON_SVG });
        if (githubClientId) extras.push({ id: 'github', name: 'GitHub', icon: GITHUB_ICON_SVG });
        if (extras.length) {
          const isPair = extras.length === 2;
          oauthExtraSlot.classList.toggle('is-pair', isPair);
          oauthExtraSlot.innerHTML = extras.map((p) => `
            <button type="button" class="auth-oauth-btn auth-oauth-${p.id}" data-oauth-provider="${p.id}">
              ${p.icon}
              <span>${isPair ? p.name : `Continue with ${p.name}`}</span>
            </button>
          `).join('');
          oauthExtraSlot.hidden = false;
          extraOAuthShown = true;
          syncEntryPrimaryCta();
          oauthExtraSlot.querySelectorAll('[data-oauth-provider]').forEach((btn) => {
            btn.addEventListener('click', async () => {
              const prov = btn.dataset.oauthProvider;
              btn.disabled = true;
              status.textContent = `Redirecting to ${providerDisplayName(prov)}…`;
              try {
                await startOAuthRedirect(prov, 'login');
              } catch (err) {
                btn.disabled = false;
                status.textContent = err.message || `${providerDisplayName(prov)} sign-in failed.`;
              }
            });
          });
        }
      }
    });

    async function signupAccess(form, element, oauth = false) {
      const { openSignup, googleOpenSignup, oauthOpenSignup, requireCodeOnLogin } = await getAuthConfig();
      const rawInvite = String(form.get('invite') || topCodeInput?.value || '').trim();
      if (/^sos1_/i.test(rawInvite)) {
        throw new Error('That is a 48-char sos1_… archive key — use your short class code here (or paste sos1_… in Settings → Private PDF Archive).');
      }
      const optionalHashes = rawInvite ? await hashAccessCode(rawInvite) : null;
      if (openSignup) {
        return { humanToken: await humanToken(element, 'signup', status), ...(optionalHashes || {}) };
      }
      if (oauth && (oauthOpenSignup ?? googleOpenSignup) && !requireCodeOnLogin) {
        return optionalHashes || {};
      }
      if (!optionalHashes) throw new Error('Enter your class access code.');
      return optionalHashes;
    }

    async function finalizeCodeAndArchive() {
      const typedCode = String(topCodeInput?.value || getPendingAccessCode() || '').trim();
      if (typedCode && !/^sos1_/i.test(typedCode)) {
        const res = await redeemAccessCode(typedCode).catch(() => null);
        if (res?.archiveUnlocked) clearPendingAccessCode();
      }
      currentProfile = await request('/profile').catch(() => null);
      const unlocked = await syncTransientArchiveFromProfile(currentProfile);
      if (unlocked) clearPendingAccessCode();
      return unlocked;
    }

    const maybeStartTour = (opts = {}) => {
      if (!parseDesktopAuthRequest()) window.StudySpotlightTour?.maybeStartAfterSignup?.(opts);
    };
    if (isDesktopLoopback) {
      root.querySelector('#community-desktop-web-cta')?.addEventListener('click', (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        status.textContent = 'Opening studyos.no to link your account…';
        try {
          startDesktopWebAuthRedirect({ prefillCode: topCodeInput?.value || cleanPrefill });
        } catch (err) {
          btn.disabled = false;
          status.textContent = err.message || 'Could not open studyos.no sign-in.';
        }
      });
      root.querySelector('#community-desktop-device-cta')?.addEventListener('click', () => setStep('device'));
    } else if (!isInAppBrowser) {
      mountGoogleButton(googleSlot, async (idToken) => {
        status.textContent = 'Signing in with Google…';
        try {
          const res = await request('/auth/google', { idToken, label: detectDeviceLabel() }, '');
          if (res.needsJoin && res.ticket) {
            openOAuthCompleteStep({ ...res, provider: 'google' });
            return;
          }
          useProfile(res.token);
          const unlocked = await finalizeCodeAndArchive();
          toast(unlocked ? `Welcome back, ${res.nickname}! Course PDFs unlocked.` : `Welcome back, ${res.nickname}!`);
          await onSignedIn();
          maybeStartTour();
        } catch (err) {
          status.textContent = err.message || 'Google sign-in failed.';
        }
      }).then((shown) => {
        googleShown = Boolean(shown);
        syncEntryPrimaryCta();
        if (signupIntro && !cleanPrefill && authCfg.signupsOpen && authCfg.googleOpenSignup && !authCfg.requireCodeOnLogin) {
          signupIntro.textContent = googleShown
            ? 'New here? Continue with Google to create a free account without a class code.'
            : 'Google sign-in couldn’t load. Try another browser to sign up without a class code.';
        }
      });
    }

    root.querySelector('#community-start-signup')?.addEventListener('click', () => {
      // Sync whether Step 2a needs an access code input based on live topCodeInput value
      const invLabel = root.querySelector('#community-join [data-join-invite]');
      if (invLabel) {
        const hideField = Boolean(authCfg.openSignup || (topCodeInput?.value || '').trim());
        invLabel.hidden = hideField;
        const inp = invLabel.querySelector('input');
        if (inp) { inp.disabled = hideField; inp.required = !hideField; }
      }
      setStep('join', 1);
    });
    root.querySelector('#community-open-device')?.addEventListener('click', () => setStep('device'));
    root.querySelector('#auth-device-back')?.addEventListener('click', () => setStep('entry'));
    root.querySelector('#community-google-back')?.addEventListener('click', () => setStep('entry'));

    root.querySelector('#auth-join-back')?.addEventListener('click', () => {
      if (joinSubstep === 2) setStep('join', 1);
      else setStep('entry');
    });

    const advanceJoinToStep2 = () => {
      const joinForm = root.querySelector('#community-join');
      const nickInp = joinForm?.elements?.nickname;
      const nick = String(nickInp?.value || '').trim();
      if (nick.length < 2 || nick.length > 24) {
        status.textContent = 'Choose a nickname between 2 and 24 characters.';
        nickInp?.focus();
        return;
      }
      const invInp = joinForm?.querySelector('[data-join-invite]:not([hidden]) input');
      if (invInp && invInp.required && !invInp.value.trim()) {
        status.textContent = 'Enter your class access code.';
        invInp.focus();
        return;
      }
      setStep('join', 2);
    };

    root.querySelector('#auth-join-next')?.addEventListener('click', advanceJoinToStep2);
    root.querySelector('#community-join input[name="nickname"]')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        advanceJoinToStep2();
      }
    });
    root.querySelector('#auth-join-skip')?.addEventListener('click', () => {
      const joinForm = root.querySelector('#community-join');
      if (!joinForm) return;
      const schInp = joinForm.querySelector('input[name="schoolInput"]');
      const majInp = joinForm.querySelector('input[name="majorInput"]');
      if (schInp) schInp.value = '';
      if (majInp) majInp.value = '';
      joinForm.requestSubmit();
    });

    action(root.querySelector('#community-google-complete-form'), async (form, element) => {
      const { school, canvasOrigin } = extractSchoolFields(form);
      const major = extractMajorField(form);
      const res = await request('/auth/oauth/complete', {
        ticket: form.get('ticket'),
        nickname: form.get('nickname'),
        school,
        major,
        canvasOrigin,
        secondaryLanguage: String(form.get('secondaryLanguage') || ''),
        tosAccepted: true,
        newsletterOptIn: form.get('newsletterOptIn') === 'on',
        ...await signupAccess(form, element, true),
        label: detectDeviceLabel(),
      }, '');
      if (school || canvasOrigin) saveLocalSchool(school, canvasOrigin);
      if (major) saveLocalMajor(major);
      useProfile(res.token, { isNewAccount: true });
      currentProfile = await request('/profile').catch(() => null);
      const unlocked = await syncTransientArchiveFromProfile(currentProfile);
      if (unlocked) clearPendingAccessCode();
      const provName = providerDisplayName(res.provider || element.dataset.oauthProvider);
      toast(unlocked ? `Welcome, ${res.nickname}! Course PDFs unlocked.` : `Welcome, ${res.nickname}! ${provName} Sign-In is now linked.`);
      await onSignedIn();
      maybeStartTour({ isNewAccount: true });
    }, status);

    const joinNewsletterCb = root.querySelector('#community-join input[name="newsletterOptIn"]');
    const joinEmailWrap = root.querySelector('#community-join [data-newsletter-email]');
    joinNewsletterCb?.addEventListener('change', () => {
      if (!joinEmailWrap) return;
      const on = joinNewsletterCb.checked;
      joinEmailWrap.hidden = !on;
      const inp = joinEmailWrap.querySelector('input');
      if (inp) {
        inp.disabled = !on;
        inp.required = on;
      }
    });

    root.querySelectorAll('[data-auth-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.authTab;
        root.querySelectorAll('[data-auth-tab]').forEach((t) => {
          const active = t.dataset.authTab === mode;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        root.querySelectorAll('[data-auth-pane]').forEach((pane) => {
          pane.hidden = pane.dataset.authPane !== mode;
        });
        status.textContent = '';
        root.querySelector(`[data-auth-pane="${mode}"] input`)?.focus();
      });
    });

    const passkeyBtn = root.querySelector('#community-passkey-login');
    if (passkeyBtn) {
      passkeyBtn.onclick = async () => {
        passkeyBtn.disabled = true;
        status.textContent = 'Waiting for Face ID / Touch ID…';
        try {
          const res = await signInWithPasskey();
          const unlocked = await finalizeCodeAndArchive();
          toast(unlocked ? `Welcome back, ${res.nickname}! Course PDFs unlocked.` : `Welcome back, ${res.nickname}!`);
          await onSignedIn();
          maybeStartTour();
        } catch (err) {
          status.textContent = err?.name === 'NotAllowedError'
            ? 'Passkey sign-in was cancelled.'
            : err?.message || 'Could not sign in with Passkey.';
        } finally {
          passkeyBtn.disabled = false;
        }
      };
    }

    action(root.querySelector('#community-join'), async (form, element) => {
      if (joinSubstep === 1) {
        advanceJoinToStep2();
        return;
      }
      const { school, canvasOrigin } = extractSchoolFields(form);
      const major = extractMajorField(form);
      const result = await request('/join', {
        nickname: form.get('nickname'),
        school,
        major,
        canvasOrigin,
        secondaryLanguage: String(form.get('secondaryLanguage') || ''),
        tosAccepted: true,
        newsletterOptIn: form.get('newsletterOptIn') === 'on',
        contactEmail: String(form.get('contactEmail') || '').trim(),
        ...await signupAccess(form, element),
      }, '');
      if (school || canvasOrigin) saveLocalSchool(school, canvasOrigin);
      if (major) saveLocalMajor(major);
      useProfile(result.token, { isNewAccount: true });
      currentProfile = await request('/profile').catch(() => null);
      const unlocked = await syncTransientArchiveFromProfile(currentProfile);
      if (unlocked) clearPendingAccessCode();
      toast(unlocked ? 'Profile created & course PDFs unlocked!' : 'Profile created. Save a recovery key in Settings → Sign-in & Devices.');
      await onSignedIn();
      if (form.get('withPasskey') === 'on') {
        await openSecuritySheet();
        window.requestAnimationFrame(() => document.getElementById('sec-add-passkey')?.focus());
        maybeStartTour({ isNewAccount: true });
      } else {
        maybeStartTour({ isNewAccount: true });
      }
    }, status);

    action(root.querySelector('#community-link-redeem'), async (form, element) => {
      const res = await request('/auth/link-redeem', {
        code: form.get('code'),
        label: detectDeviceLabel(),
        humanToken: await humanToken(element, 'link', status),
      }, '');
      useProfile(res.token);
      const unlocked = await finalizeCodeAndArchive();
      toast(unlocked ? `Linked as ${res.nickname}! Course PDFs unlocked.` : `Linked as ${res.nickname}!`);
      await onSignedIn();
      maybeStartTour();
    }, status);

    action(root.querySelector('#community-sign-in'), async (form, element) => {
      const key = form.get('key').trim();
      if (/^soc1_/.test(key)) {
        currentProfile = await request('/profile', null, key);
        useProfile(key);
      } else {
        const res = await request('/auth/recovery', {
          key, label: detectDeviceLabel(), humanToken: await humanToken(element, 'recovery', status),
        }, '');
        useProfile(res.token);
      }
      await finalizeCodeAndArchive();
      element.reset();
      await onSignedIn();
      maybeStartTour();
    }, status);

    if (pendingOAuthJoin?.ticket) {
      const joinData = pendingOAuthJoin;
      pendingOAuthJoin = null;
      openOAuthCompleteStep(joinData);
    }
  }

  async function requireProfile({ allowDemo = false, forcePrompt = false, silent = false, prefillCode = '' } = {}) {
    if (!api) return true;
    const effectivePrefill = String(prefillCode || getPendingAccessCode() || '').trim().slice(0, 120);
    if (prefillCode) setPendingAccessCode(prefillCode);
    if (token) {
      try {
        currentProfile = await request('/profile');
        await ensureOwnershipVerified();
        await syncTransientArchiveFromProfile(currentProfile);
        window.StudyApp?.syncSettingsRows?.();
        return true;
      } catch (error) {
        if (error.status !== 401) return true;
        useProfile('');
      }
    }
    if (silent && !forcePrompt) {
      window.StudyApp?.syncSettingsRows?.();
      return false;
    }
    if (allowDemo && !forcePrompt && !prefillCode) {
      try { if (sessionStorage.getItem(demoKey)) return false; } catch {}
    }
    const gate = document.getElementById('profile-gate');
    gate.setAttribute('closedby', 'none');
    const pulseGate = () => {
      const card = gate.querySelector('.auth-card');
      if (!card) return;
      card.classList.remove('auth-shake');
      void card.offsetWidth;
      card.classList.add('auth-shake');
    };
    return new Promise((resolve) => {
      const tryDemo = () => {
        try { sessionStorage.setItem(demoKey, '1'); } catch {}
        gate.close();
        window.StudyApp?.syncSettingsRows?.();
        resolve(false);
      };
      renderEntry(gate, '', () => {
        gate.close();
        try { sessionStorage.removeItem(demoKey); } catch {}
        window.StudyApp?.syncSettingsRows?.();
        (async () => {
          const allowed = await ensureOwnershipVerified();
          if (!allowed) return;
          await window.StudyApp?.syncCloudProgress?.().catch(() => {});
          queueStatsSync();
        })();
        resolve(true);
      }, allowDemo ? tryDemo : undefined, effectivePrefill);
      // Never accidentally dismiss on stray backdrop click or accidental Escape
      gate.oncancel = (event) => {
        event.preventDefault();
        pulseGate();
      };
      gate.onclick = (event) => {
        if (event.target === gate) pulseGate();
      };
      if (!gate.open) {
        gate.showModal();
        gate.focus({ preventScroll: true });
      }
    });
  }

  async function openSecuritySheet() {
    const dialog = document.getElementById('account-security-dialog');
    if (!dialog || !api || !token) return;
    let activeCode = null;

    async function paint() {
      const isDesktopLoopback = isDesktopLoopbackHost();
      dialog.innerHTML = `
        <div class="row-between" style="margin:0 0 12px">
          <h2 id="security-sheet-title" style="margin:0">Sign-in &amp; Devices</h2>
          <button type="button" class="ios-done-btn" id="security-sheet-close">Done</button>
        </div>
        <p class="muted" style="margin:0 0 14px;font-size:13.5px">${isDesktopLoopback
          ? 'Manage linked sessions, generate a 5-minute device code, or connect Google, Microsoft &amp; Passkeys on studyos.no.'
          : 'Sign in with Face ID / Touch ID across devices, or generate a 5-minute code to link another phone or computer.'}</p>
        <div class="row-actions" style="margin-bottom:12px">
          ${supportsPasskeys() && !isDesktopLoopback ? '<button type="button" class="primary-btn" id="sec-add-passkey">+ Add Passkey</button>' : ''}
          ${isDesktopLoopback ? '<a class="primary-btn" href="https://studyos.no/?view=settings" target="_blank" rel="noopener">Manage on studyos.no ↗</a>' : ''}
          <button type="button" class="ghost-btn" id="sec-gen-link-code">Generate 5-min device code</button>
        </div>
        <div id="sec-link-code-box" class="admin-created-code" hidden></div>
        <div id="sec-recovery" hidden>
          <button type="button" class="ghost-btn" id="sec-generate-recovery">Generate recovery key</button>
          <div id="sec-recovery-key" hidden class="admin-created-code">
            <p>Save this key in your password manager. A new key replaces your previous one.</p>
            <input type="text" id="sec-recovery-value" readonly aria-label="Recovery key">
            <button type="button" class="ghost-btn" id="sec-copy-recovery">Copy key</button>
          </div>
        </div>
        <p id="sec-status" role="status" class="muted" style="font-size:13px"></p>
        <div id="sec-lists"><p class="muted">Loading devices…</p></div>
      `;
      dialog.querySelector('#security-sheet-close').onclick = () => dialog.close();
      const statusEl = dialog.querySelector('#sec-status');
      const codeBox = dialog.querySelector('#sec-link-code-box');
      const listsEl = dialog.querySelector('#sec-lists');
      const recovery = dialog.querySelector('#sec-recovery');
      const recoveryBox = dialog.querySelector('#sec-recovery-key');
      const recoveryInput = dialog.querySelector('#sec-recovery-value');
      getAuthConfig().then(config => { recovery.hidden = !config.recoveryEnabled; });
      dialog.addEventListener('close', () => { recoveryInput.value = ''; recoveryBox.hidden = true; }, { once: true });
      dialog.querySelector('#sec-generate-recovery').onclick = async event => {
        const btn = event.currentTarget;
        btn.disabled = true;
        statusEl.textContent = '';
        try {
          const res = await request('/auth/recovery/create', {});
          recoveryInput.value = res.key;
          recoveryBox.hidden = false;
          recoveryInput.select();
        } catch (err) {
          statusEl.textContent = err.message || 'Could not generate a recovery key.';
        } finally {
          btn.disabled = false;
        }
      };
      dialog.querySelector('#sec-copy-recovery').onclick = async () => {
        try {
          await navigator.clipboard.writeText(recoveryInput.value);
          toast('Recovery key copied.');
        } catch {
          recoveryInput.select();
        }
      };

      const renderCodeBox = () => {
        if (!activeCode) { codeBox.hidden = true; return; }
        const mins = Math.max(1, Math.ceil((activeCode.expiresAt - Date.now()) / 60000));
        codeBox.hidden = false;
        codeBox.innerHTML = `
          <div>
            <small style="display:block">Enter this code on your other device (expires in ~${mins} min):</small>
            <code style="font-size:22px;font-weight:800;letter-spacing:0.14em">${esc(activeCode.code)}</code>
          </div>
          <button type="button" class="ghost-btn" id="sec-copy-link-code">Copy</button>
        `;
        codeBox.querySelector('#sec-copy-link-code').onclick = async () => {
          try {
            await navigator.clipboard.writeText(activeCode.code);
            toast('Copied device code!');
          } catch {}
        };
      };
      renderCodeBox();

      dialog.querySelector('#sec-add-passkey')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        statusEl.textContent = 'Follow your device prompt to save a passkey…';
        try {
          await registerPasskey();
          toast('Passkey added! You can now sign in with Face ID / Touch ID.');
          await paint();
        } catch (err) {
          statusEl.textContent = err?.name === 'NotAllowedError'
            ? 'Passkey setup was cancelled.'
            : err?.message || 'Could not register passkey.';
        } finally {
          btn.disabled = false;
        }
      });

      dialog.querySelector('#sec-gen-link-code').onclick = async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        statusEl.textContent = 'Generating code…';
        try {
          activeCode = await request('/auth/link-code', {});
          statusEl.textContent = '';
          renderCodeBox();
        } catch (err) {
          statusEl.textContent = err.message || 'Could not generate code.';
        } finally {
          btn.disabled = false;
        }
      };

      try {
        const { passkeys, sessions, googleEnabled, google, microsoftEnabled, microsoft, githubEnabled, github } = await request('/auth/devices');
        const fmt = (ms) => ms ? new Date(ms).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' }) : tr('Never', 'Aldri');
        const oauthRows = [];
        if (googleEnabled) {
          oauthRows.push(google?.linked ? `
            <div class="ios-row">
              <span class="ios-row-copy">
                <span class="ios-row-label">Google <span class="badge live">Connected</span></span>
                <small class="ios-row-sub">${esc(google.emailHint || 'Linked')} · Added ${fmt(google.createdAt)}</small>
              </span>
              <button type="button" class="ghost-btn" style="padding:4px 10px;font-size:12px" id="sec-unlink-google">Disconnect</button>
            </div>
          ` : isDesktopLoopback ? `
            <div class="ios-row">
              <span class="ios-row-copy">
                <span class="ios-row-label">Google</span>
                <small class="ios-row-sub">Connect on studyos.no for 1-click Google sign-in</small>
              </span>
              <a class="ghost-btn sec-oauth-connect-btn" href="https://studyos.no/?view=settings" target="_blank" rel="noopener">${GOOGLE_MARK_SVG}<span>Open studyos.no ↗</span></a>
            </div>
          ` : `
            <div class="ios-row" style="flex-direction:column;align-items:stretch;gap:8px;padding:12px 14px">
              <small class="muted">Connect Google for 1-click sign-in on any phone, iPad, or laptop:</small>
              <div id="sec-link-google-slot" class="auth-google-slot"></div>
            </div>
          `);
        }
        if (microsoftEnabled) {
          oauthRows.push(microsoft?.linked ? `
            <div class="ios-row">
              <span class="ios-row-copy">
                <span class="ios-row-label">Microsoft <span class="badge live">Connected</span></span>
                <small class="ios-row-sub">${esc(microsoft.emailHint || 'Linked')} · Added ${fmt(microsoft.createdAt)}</small>
              </span>
              <button type="button" class="ghost-btn" style="padding:4px 10px;font-size:12px" data-unlink-oauth="microsoft">Disconnect</button>
            </div>
          ` : isDesktopLoopback ? `
            <div class="ios-row">
              <span class="ios-row-copy">
                <span class="ios-row-label">Microsoft</span>
                <small class="ios-row-sub">Connect on studyos.no to link school or personal Microsoft account</small>
              </span>
              <a class="ghost-btn sec-oauth-connect-btn" href="https://studyos.no/?view=settings" target="_blank" rel="noopener">${MICROSOFT_ICON_SVG}<span>Open studyos.no ↗</span></a>
            </div>
          ` : `
            <div class="ios-row">
              <span class="ios-row-copy">
                <span class="ios-row-label">Microsoft</span>
                <small class="ios-row-sub">School (@bi.no, @ntnu.no, …) or Outlook account</small>
              </span>
              <button type="button" class="ghost-btn sec-oauth-connect-btn" data-link-oauth="microsoft">${MICROSOFT_ICON_SVG}<span>Connect</span></button>
            </div>
          `);
        }
        if (githubEnabled) {
          oauthRows.push(github?.linked ? `
            <div class="ios-row">
              <span class="ios-row-copy">
                <span class="ios-row-label">GitHub <span class="badge live">Connected</span></span>
                <small class="ios-row-sub">${esc(github.emailHint || 'Linked')} · Added ${fmt(github.createdAt)}</small>
              </span>
              <button type="button" class="ghost-btn" style="padding:4px 10px;font-size:12px" data-unlink-oauth="github">Disconnect</button>
            </div>
          ` : isDesktopLoopback ? `
            <div class="ios-row">
              <span class="ios-row-copy">
                <span class="ios-row-label">GitHub</span>
                <small class="ios-row-sub">Connect on studyos.no to link your GitHub account</small>
              </span>
              <a class="ghost-btn sec-oauth-connect-btn" href="https://studyos.no/?view=settings" target="_blank" rel="noopener">${GITHUB_ICON_SVG}<span>Open studyos.no ↗</span></a>
            </div>
          ` : `
            <div class="ios-row">
              <span class="ios-row-copy">
                <span class="ios-row-label">GitHub</span>
                <small class="ios-row-sub">Sign in with 1 click using GitHub</small>
              </span>
              <button type="button" class="ghost-btn sec-oauth-connect-btn" data-link-oauth="github">${GITHUB_ICON_SVG}<span>Connect</span></button>
            </div>
          `);
        }
        const oauthSectionHtml = oauthRows.length ? `
          <div class="sec-section">
            <h3 class="ios-group-title" style="margin-left:2px">Connected Sign-In Accounts</h3>
            <div class="ios-group">${oauthRows.join('')}</div>
          </div>
        ` : '';
        listsEl.innerHTML = `
          ${oauthSectionHtml}
          <div class="sec-section">
            <h3 class="ios-group-title" style="margin-left:2px">Passkeys (${passkeys.length})</h3>
            ${passkeys.length ? `<div class="ios-group">${passkeys.map((k) => `
              <div class="ios-row">
                <span class="ios-row-copy">
                  <span class="ios-row-label">${esc(k.label || 'Passkey')}</span>
                  <small class="ios-row-sub">Added ${fmt(k.createdAt)} · Last used ${fmt(k.lastUsedAt)}</small>
                </span>
                <button type="button" class="ghost-btn" style="padding:4px 10px;font-size:12px" data-del-passkey="${esc(k.id)}">Remove</button>
              </div>`).join('')}</div>`
              : '<p class="muted" style="font-size:13px;margin:4px 0 0">No passkeys saved yet. Tap <b>+ Add Passkey</b> for 1-tap Face ID / Touch ID sign-in.</p>'}
          </div>
          <div class="sec-section">
            <h3 class="ios-group-title" style="margin-left:2px">Linked Device Sessions (${sessions.length})</h3>
            ${sessions.length ? `<div class="ios-group">${sessions.map((s) => `
              <div class="ios-row">
                <span class="ios-row-copy">
                  <span class="ios-row-label">${esc(s.label || 'Browser')}${s.current ? ' <span class="badge live">This device</span>' : ''}</span>
                  <small class="ios-row-sub">Active ${fmt(s.lastUsedAt)}</small>
                </span>
                ${s.current ? '' : `<button type="button" class="ghost-btn" style="padding:4px 10px;font-size:12px" data-revoke-session="${esc(s.id)}">Revoke</button>`}
              </div>`).join('')}</div>`
              : '<p class="muted" style="font-size:13px;margin:4px 0 0">Signed in with primary personal profile key.</p>'}
          </div>
        `;
        const unlinkGoogleBtn = listsEl.querySelector('#sec-unlink-google');
        if (unlinkGoogleBtn) {
          unlinkGoogleBtn.onclick = async () => {
            if (!window.confirm('Disconnect Google Sign-In from this profile?')) return;
            unlinkGoogleBtn.disabled = true;
            await request('/auth/google/unlink', {}).catch(() => {});
            toast('Google Sign-In disconnected.');
            await paint();
          };
        }
        const linkGoogleSlot = listsEl.querySelector('#sec-link-google-slot');
        if (linkGoogleSlot) {
          mountGoogleButton(linkGoogleSlot, async (idToken) => {
            statusEl.textContent = 'Linking Google account…';
            try {
              await request('/auth/google/link', { idToken });
              toast('Google Sign-In connected! You can now sign in with 1 click.');
              await paint();
            } catch (err) {
              statusEl.textContent = err.message || 'Could not link Google account.';
            }
          }, { text: 'continue_with', width: 340 });
        }
        listsEl.querySelectorAll('[data-unlink-oauth]').forEach((btn) => {
          btn.onclick = async () => {
            const prov = btn.dataset.unlinkOauth;
            const label = providerDisplayName(prov);
            if (!window.confirm(`Disconnect ${label} Sign-In from this profile?`)) return;
            btn.disabled = true;
            await request(`/auth/${prov}/unlink`, {}).catch(() => {});
            toast(`${label} Sign-In disconnected.`);
            await paint();
          };
        });
        listsEl.querySelectorAll('[data-link-oauth]').forEach((btn) => {
          btn.onclick = async () => {
            const prov = btn.dataset.linkOauth;
            const label = providerDisplayName(prov);
            btn.disabled = true;
            statusEl.textContent = `Redirecting to ${label}…`;
            try {
              await startOAuthRedirect(prov, 'link');
            } catch (err) {
              btn.disabled = false;
              statusEl.textContent = err.message || `Could not connect ${label} account.`;
            }
          };
        });
        listsEl.querySelectorAll('[data-del-passkey]').forEach((b) => {
          b.onclick = async () => {
            if (!window.confirm('Remove this passkey from your profile?')) return;
            b.disabled = true;
            await request('/auth/passkey/delete', { id: b.dataset.delPasskey }).catch(() => {});
            toast('Passkey removed.');
            await paint();
          };
        });
        listsEl.querySelectorAll('[data-revoke-session]').forEach((b) => {
          b.onclick = async () => {
            b.disabled = true;
            await request('/auth/session/revoke', { id: b.dataset.revokeSession }).catch(() => {});
            toast('Device session revoked.');
            await paint();
          };
        });
      } catch (err) {
        listsEl.innerHTML = `<p class="muted">${esc(err.message || 'Could not load devices.')}</p>`;
      }
    }

    if (!dialog.open) dialog.showModal();
    await paint();
  }

  function profileActions(root) {
    root.querySelector('#community-logout').onclick = async () => {
      await signOut();
      await requireProfile({ allowDemo: true, forcePrompt: true });
      await window.StudyRooms?.restore();
      await render();
    };
    root.querySelector('#community-delete').onclick = async () => {
      if (!window.confirm('Delete your Community profile, study totals and messages?')) return;
      try {
        await request('/delete-profile', { confirm: true });
        useProfile('');
        window.StudyRooms?.reset();
        await requireProfile({ allowDemo: true, forcePrompt: true });
        await window.StudyRooms?.restore();
        await render();
        toast('Community profile deleted.');
      } catch (error) {
        toast(error.message);
      }
    };
  }

  const AVATAR_PRESETS = [
    { id: 'owl', label: 'Owl', bg: 'linear-gradient(145deg,#2c4c6e,#1d3550)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="10" r="2.2"/><circle cx="15" cy="10" r="2.2"/><path d="M5 10c0-3.8 3.1-6.5 7-6.5s7 2.7 7 6.5c0 5-3.2 9.5-7 10.5C8.2 19.5 5 15 5 10Z"/><path d="M12 12.2 10.7 14h2.6L12 12.2Z"/></svg>' },
    { id: 'fox', label: 'Fox', bg: 'linear-gradient(145deg,#b4532a,#7f3518)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5 9.5 8h5L19 4.5l1 7.5-8 8-8-8 1-7.5Z"/><path d="M9.5 12.5h.01M14.5 12.5h.01M11 16h2"/></svg>' },
    { id: 'cat', label: 'Lynx', bg: 'linear-gradient(145deg,#7c3fa6,#512670)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10V4.5L9.5 8h5L19 4.5V10a7 7 0 0 1-14 0Z"/><path d="M9.5 12h.01M14.5 12h.01M10.5 15c.9.8 2.1.8 3 0"/></svg>' },
    { id: 'penguin', label: 'Compass', bg: 'linear-gradient(145deg,#256374,#16424f)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><polygon points="15.5 8.5 13.6 13.6 8.5 15.5 10.4 10.4 15.5 8.5"/></svg>' },
    { id: 'rocket', label: 'Launch', bg: 'linear-gradient(145deg,#2d528f,#1c3663)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2 0-2.7a2 2 0 0 0-3-.3Z"/><path d="M12 15l-3-3a22 22 0 0 1 2-3.9A12.9 12.9 0 0 1 21 3c0 2.7-.8 7.5-5 11.1A22 22 0 0 1 12 15Z"/></svg>' },
    { id: 'book', label: 'Scholar', bg: 'linear-gradient(145deg,#1d725c,#114d3d)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.2C9.5 4.5 6.3 4.5 4 5.5v13c2.3-1 5.5-1 8 .8 2.5-1.8 5.7-1.8 8-.8v-13c-2.3-1-5.5-1-8 .7Z"/><path d="M12 6.2v13.1"/></svg>' },
    { id: 'coffee', label: 'Focus Cup', bg: 'linear-gradient(145deg,#7d5437,#553620)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z"/><path d="M16 10h2a2.5 2.5 0 0 1 0 5h-2"/><path d="M7 5.5c0-1 .8-1.5 1.5-1.5M11.5 5.5c0-1 .8-1.5 1.5-1.5"/></svg>' },
    { id: 'spark', label: 'Bolt', bg: 'linear-gradient(145deg,#a47318,#734d0d)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2.5 4.5 13.5 11.5 13.5 10.5 21.5 19.5 10.5 12.5 10.5 13 2.5"/></svg>' },
    { id: 'mountain', label: 'Peak', bg: 'linear-gradient(145deg,#356551,#204335)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m3 18.5 6.5-11 4.2 6.5 2.8-4 4.5 8.5H3Z"/></svg>' },
    { id: 'cactus', label: 'Target', bg: 'linear-gradient(145deg,#2a7846,#1a512d)', svg: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>' },
  ];
  const AVATAR_DATA_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]{16,28000}$/;
  const INITIAL_COLORS = ['#1f6b58', '#29577a', '#6d3b8e', '#8a5a19', '#943c4c', '#2e655f', '#4e4c8a', '#6f4e37'];

  function avatarInitials(name) {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function avatarColor(name) {
    let hash = 0;
    const str = String(name || '');
    for (let i = 0; i < str.length; i++) hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    return INITIAL_COLORS[Math.abs(hash) % INITIAL_COLORS.length];
  }

  function avatarHtml(nickname, avatar = '', size = 30) {
    const safeSize = Math.max(20, Math.min(96, Number(size) || 30));
    const val = String(avatar || '').trim();
    if (AVATAR_DATA_RE.test(val)) {
      return `<img class="community-avatar" src="${esc(val)}" alt="" width="${safeSize}" height="${safeSize}" style="width:${safeSize}px;height:${safeSize}px" loading="lazy" decoding="async">`;
    }
    if (val.startsWith('preset:')) {
      const preset = AVATAR_PRESETS.find((item) => item.id === val.slice(7));
      if (preset) {
        const fontSize = Math.round(safeSize * 0.54);
        return `<span class="community-avatar community-avatar-preset" aria-hidden="true" style="width:${safeSize}px;height:${safeSize}px;background:${preset.bg};color:#f8fafc;font-size:${fontSize}px">${preset.svg}</span>`;
      }
    }
    const fontSize = Math.round(safeSize * 0.4);
    return `<span class="community-avatar community-avatar-initials" aria-hidden="true" style="width:${safeSize}px;height:${safeSize}px;background:${avatarColor(nickname)};font-size:${fontSize}px">${esc(avatarInitials(nickname))}</span>`;
  }

  function resizeAvatarFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(?:png|jpeg|webp|gif)$/i.test(file.type || '')) {
        reject(new Error('Choose a PNG, JPEG, WebP, or GIF image.'));
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        reject(new Error('Choose an image smaller than 10 MB.'));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
        const sx = Math.floor(((img.naturalWidth || img.width) - side) / 2);
        const sy = Math.floor(((img.naturalHeight || img.height) - side) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = 96;
        canvas.height = 96;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, sx, sy, side, side, 0, 0, 96, 96);
        let out = '';
        for (const [mime, q] of [['image/webp', 0.82], ['image/webp', 0.65], ['image/jpeg', 0.82], ['image/jpeg', 0.62]]) {
          const candidate = canvas.toDataURL(mime, q);
          if (AVATAR_DATA_RE.test(candidate)) {
            out = candidate;
            break;
          }
        }
        if (!out) reject(new Error('Could not compress that image small enough. Try a simpler image.'));
        else resolve(out);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read that image file.'));
      };
      img.src = url;
    });
  }

  function formatOsloDate(ms) {
    return new Date(ms).toLocaleDateString(uiLocale(), {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Oslo',
    });
  }

  function profileEditorHtml(profile) {
    const lockedUntil = !profile.isAdmin && profile.nextNicknameChangeAt > Date.now()
      ? formatOsloDate(profile.nextNicknameChangeAt)
      : '';
    const nickHint = profile.isAdmin
      ? '<span class="badge admin-badge">Admin · unlimited nickname edits</span>'
      : lockedUntil
      ? `<span class="badge warn">Nickname locked until ${esc(lockedUntil)} (once per 30 days)</span>`
      : '<small class="muted">You can change your nickname once every 30 days. Avatar and bio can be updated anytime.</small>';

    return `
      <details class="community-profile-editor" id="community-profile-editor">
        <summary class="ghost-btn" style="display:inline-flex">Edit profile &amp; PFP</summary>
        <form id="community-profile-form" class="community-profile-form">
          <div class="community-profile-preview-row">
            <div id="community-avatar-preview">${avatarHtml(profile.nickname, profile.avatar, 60)}</div>
            <div style="flex:1;min-width:200px">
              <div class="row-actions">
                <label class="ghost-btn" style="cursor:pointer">
                  Upload photo
                  <input type="file" id="community-avatar-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
                </label>
                <button type="button" class="ghost-btn" id="community-avatar-reset">Use initials</button>
              </div>
              <small class="muted" style="display:block;margin-top:4px">Auto-cropped to a 96×96 circle. Or pick a preset below:</small>
            </div>
          </div>
          <div class="avatar-preset-grid" role="group" aria-label="Preset avatars">
            ${AVATAR_PRESETS.map((p) => `
              <button type="button" class="avatar-preset-btn ${profile.avatar === 'preset:' + p.id ? 'active' : ''}"
                data-avatar-preset="preset:${p.id}" title="${esc(p.label || p.id)}" aria-label="${esc(p.label || p.id)}" style="background:${p.bg};color:#f8fafc">${p.svg}</button>
            `).join('')}
          </div>
          <label class="field-label">Nickname
            <input name="nickname" value="${esc(profile.nickname)}" minlength="2" maxlength="24" required
              ${lockedUntil ? 'readonly aria-readonly="true"' : ''}>
          </label>
          <div style="margin:-4px 0 8px">${nickHint}</div>
          <label class="field-label">
            <span class="field-label-row"><span>Bio</span><span class="field-opt">Optional</span></span>
            <input name="bio" value="${esc(profile.bio || '')}" maxlength="140" placeholder="e.g. BSc Economics · Finance &amp; Maths">
          </label>
          ${schoolFieldHtml(profile.school || '', profile.canvasOrigin || '')}
          ${majorFieldHtml(profile.major || readLocalMajor())}
          ${secondaryLanguageFieldHtml(profile.secondaryLanguage || '')}
          <label class="auth-check-row" style="margin:6px 0">
            <input type="checkbox" name="metricsPublic" ${profile.metricsPublic !== false ? 'checked' : ''}>
            <span>
              <strong>Public study metrics &amp; live subject</strong>
              <small class="muted">Let classmates see your streak, 14-day hours, course progress, and what subject you're currently studying. Uncheck anytime to hide.</small>
            </span>
          </label>
          <div class="row-actions">
            <button type="submit" class="primary-btn">Save profile</button>
          </div>
          <p id="community-profile-status" class="muted" role="status"></p>
        </form>
      </details>`;
  }

  function bindProfileEditor(root, profile, onSaved) {
    const form = root.querySelector('#community-profile-form');
    if (!form) return;
    const status = root.querySelector('#community-profile-status');
    const preview = root.querySelector('#community-avatar-preview');
    const fileInput = root.querySelector('#community-avatar-file');
    const nickInput = form.elements.nickname;
    let draftAvatar = profile.avatar || '';

    const refreshPreview = () => {
      preview.innerHTML = avatarHtml(nickInput.value.trim() || profile.nickname, draftAvatar, 60);
      for (const btn of form.querySelectorAll('[data-avatar-preset]')) {
        btn.classList.toggle('active', btn.dataset.avatarPreset === draftAvatar);
      }
    };

    nickInput.addEventListener('input', refreshPreview);
    for (const btn of form.querySelectorAll('[data-avatar-preset]')) {
      btn.onclick = () => {
        draftAvatar = btn.dataset.avatarPreset;
        status.textContent = '';
        refreshPreview();
      };
    }
    root.querySelector('#community-avatar-reset').onclick = () => {
      draftAvatar = '';
      if (fileInput) fileInput.value = '';
      status.textContent = '';
      refreshPreview();
    };
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      status.textContent = 'Preparing avatar…';
      try {
        draftAvatar = await resizeAvatarFile(file);
        status.textContent = 'Photo ready — click Save profile to apply.';
        refreshPreview();
      } catch (err) {
        status.textContent = err.message;
      }
      fileInput.value = '';
    });

    const profNewsletterCb = form.querySelector('input[name="newsletterOptIn"]');
    const profEmailWrap = form.querySelector('[data-profile-newsletter-email]');
    bindSchoolPickers(form);
    profNewsletterCb?.addEventListener('change', () => {
      if (!profEmailWrap) return;
      const show = profNewsletterCb.checked && !profile.contactEmailHint;
      profEmailWrap.hidden = !show;
      const inp = profEmailWrap.querySelector('input');
      if (inp) inp.disabled = !show;
    });

    form.onsubmit = async (event) => {
      event.preventDefault();
      const submit = form.querySelector('button[type=submit]');
      submit.disabled = true;
      status.textContent = 'Saving profile…';
      try {
        const fd = new FormData(form);
        const { school, canvasOrigin } = extractSchoolFields(fd);
        const major = extractMajorField(fd);
        const payload = {
          avatar: draftAvatar,
          bio: String(form.elements.bio.value || '').trim(),
          school,
          major,
          canvasOrigin,
          secondaryLanguage: String(form.elements.secondaryLanguage?.value || ''),
          metricsPublic: Boolean(form.elements.metricsPublic?.checked),
        };
        const candidateNick = String(nickInput.value || '').trim();
        if (candidateNick && candidateNick !== profile.nickname) {
          payload.nickname = candidateNick;
        }
        const updated = await request('/profile', payload);
        const prof = updated?.profile || updated;
        if (prof && typeof prof === 'object') currentProfile = { ...(currentProfile || {}), ...prof };
        saveLocalSchool(school, canvasOrigin);
        saveLocalMajor(major);
        window.StudyApp?.onSchoolChanged?.();
        toast('Profile updated.');
        await onSaved();
      } catch (error) {
        status.textContent = error.message || 'Could not update profile.';
        submit.disabled = false;
      }
    };
  }

  function formatBreakDuration(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem ? `${h}h ${rem}m` : `${h}h`;
  }

  function breakSummaryData(row) {
    const breakMin = Math.max(0, Number(row.break_minutes) || 0);
    const breakCount = Math.max(0, Number(row.break_count) || 0);
    const studyMin = Math.max(0, Number(row.study_minutes) || 0);
    const avgMin = breakCount ? Math.round((breakMin / breakCount) * 10) / 10 : 0;
    const perHour = studyMin >= 15 && breakCount
      ? Math.round((breakCount / (studyMin / 60)) * 10) / 10
      : null;
    const ratioPct = studyMin >= 15 && breakMin
      ? Math.round((100 * breakMin) / studyMin)
      : null;
    return { breakMin, breakCount, studyMin, avgMin, perHour, ratioPct };
  }

  function breakCellHtml(row) {
    const b = breakSummaryData(row);
    if (b.breakMin <= 0 || !b.breakCount) return '<span class="muted">—</span>';
    const subParts = [];
    if (b.avgMin) subParts.push(`${b.avgMin}m avg`);
    if (b.perHour !== null) subParts.push(`${b.perHour}/hr`);
    else if (b.ratioPct !== null) subParts.push(`${b.ratioPct}% ratio`);
    return `<div class="community-break-cell">
      <strong>${esc(formatBreakDuration(b.breakMin))} · ${b.breakCount}×</strong>
      ${subParts.length ? `<small class="muted">${esc(subParts.join(' · '))}</small>` : ''}
    </div>`;
  }

  function profileBreakStripHtml(me) {
    const localBrk = workClock.getBreakStats?.() || { totalBreakMinutes: 0, totalBreaks: 0, dayBreaks: 0, dayBreakMinutes: 0 };
    const merged = {
      study_minutes: Math.max(Number(me.study_minutes) || 0, 0),
      break_minutes: Math.max(Number(me.break_minutes) || 0, Number(localBrk.totalBreakMinutes) || 0),
      break_count: Math.max(Number(me.break_count) || 0, Number(localBrk.totalBreaks) || 0),
    };
    const b = breakSummaryData(merged);
    const freqLabel = b.perHour !== null
      ? `${b.perHour} breaks / study hr`
      : b.breakCount
      ? `${b.breakCount} total`
      : 'No breaks yet';
    const avgLabel = b.avgMin ? `${b.avgMin}m avg` : '—';
    const todayLabel = localBrk.dayBreaks
      ? `${localBrk.dayBreaks} today (${formatBreakDuration(localBrk.dayBreakMinutes)})`
      : '0 today';
    return `
      <div class="community-break-strip" aria-label="Break tracking summary">
        <span class="kpi-pill"><small>Break time</small> <b>${esc(formatBreakDuration(b.breakMin))}</b></span>
        <span class="kpi-pill"><small>Breaks</small> <b>${b.breakCount}</b></span>
        <span class="kpi-pill"><small>Frequency</small> <b>${esc(freqLabel)}</b></span>
        <span class="kpi-pill"><small>Avg break</small> <b>${esc(avgLabel)}</b></span>
        ${b.ratioPct !== null ? `<span class="kpi-pill"><small>Break / study</small> <b>${b.ratioPct}%</b></span>` : ''}
        <span class="kpi-pill"><small>Today</small> <b>${esc(todayLabel)}</b></span>
      </div>`;
  }

  function adminPanelHtml(me) {
    if (!me?.isAdmin) return '';
    return `
      <details class="panel community-admin-panel" id="community-admin-panel">
        <summary><strong>Admin · Join strings, access &amp; members</strong> <span class="badge admin-badge">Admin only</span></summary>
        <div id="community-admin-body" style="margin-top:12px">
          <p class="muted">Open to load invite codes, signup settings, and member controls…</p>
        </div>
      </details>`;
  }

  function bindAdminPanel(root, me) {
    const panel = root.querySelector('#community-admin-panel');
    if (!panel || !me?.isAdmin) return;
    let lastCreatedCode = '';
    let adminMemberFilter = 'all';
    let fbOpenLimit = 3;
    let fbDoneLimit = 0; // Resolved/Done reports start collapsed so Admin controls stay immediately reachable
    let coursesLimit = 5;

    async function loadAdmin() {
      const body = panel.querySelector('#community-admin-body');
      if (!body) return;
      body.innerHTML = '<p class="muted">Loading admin controls…</p>';
      try {
        const [overview, courseList, feedbackRes, chatModRes] = await Promise.all([
          request('/admin/overview'),
          request('/admin/courses').catch(() => ({ courses: [] })),
          request('/feedback').catch(() => ({ items: [] })),
          request('/admin/chat/moderation').catch(() => ({ reports: [], moderated: [] })),
        ]);
        if (!body.isConnected) return;
        renderAdminBody(body, overview);

        const chatReports = Array.isArray(chatModRes?.reports) ? chatModRes.reports : [];
        const chatModList = Array.isArray(chatModRes?.moderated) ? chatModRes.moderated : [];
        const modSec = document.createElement('section');
        modSec.className = 'panel course-review';
        modSec.innerHTML = `
          <div class="row-between" style="gap:8px;flex-wrap:wrap">
            <div>
              <h3 style="margin:0">Chat Moderation &amp; Anonymous Reports</h3>
              <small class="muted">Real account identities behind anonymous messages are resolved here only for Admin moderation.</small>
            </div>
            <div class="row-actions" style="gap:6px">
              <span class="badge ${chatReports.length ? 'bad' : 'good'}">${chatReports.length} open report${chatReports.length === 1 ? '' : 's'}</span>
              <span class="badge">${chatModList.length} muted/banned</span>
            </div>
          </div>
          ${chatReports.length ? `<div class="course-review-list" style="margin-top:10px">${chatReports.map((r) => `
            <div class="course-review-item" style="align-items:flex-start">
              <div>
                <strong>Target: ${esc(r.targetNickname || 'Member')}</strong>
                <span class="badge" style="margin-left:6px">${esc(r.scope === 'anon_dm' ? 'Anon DM' : '#Community')}</span>
                <small class="muted" style="margin-left:6px">Reported by ${esc(r.reporterNickname || 'Student')}</small>
                <div style="font-size:12.5px;margin-top:4px">${esc(r.reason || '')}</div>
                ${r.excerpt ? `<div class="muted" style="font-size:12px;margin-top:2px;font-style:italic">“${esc(r.excerpt)}”</div>` : ''}
              </div>
              <div class="row-actions" style="gap:5px;flex-wrap:wrap">
                <button type="button" class="ghost-btn" data-chat-mod="mute_24h" data-report-id="${esc(r.id)}" data-msg-id="${esc(r.messageId || '')}" data-profile-id="${esc(r.targetProfileId)}" style="padding:4px 8px;font-size:12px">Mute 24h</button>
                <button type="button" class="ghost-btn" data-chat-mod="mute_7d" data-report-id="${esc(r.id)}" data-msg-id="${esc(r.messageId || '')}" data-profile-id="${esc(r.targetProfileId)}" style="padding:4px 8px;font-size:12px">Mute 7d</button>
                <button type="button" class="ghost-btn" data-chat-mod="ban" data-report-id="${esc(r.id)}" data-msg-id="${esc(r.messageId || '')}" data-profile-id="${esc(r.targetProfileId)}" style="padding:4px 8px;font-size:12px;color:var(--bad,#b91c1c)">Ban Chat</button>
                <button type="button" class="ghost-btn" data-chat-mod="dismiss_report" data-report-id="${esc(r.id)}" style="padding:4px 8px;font-size:12px">Dismiss</button>
              </div>
            </div>
          `).join('')}</div>` : '<p class="muted" style="margin:8px 0 0;font-size:12.5px">No open chat reports.</p>'}
          ${chatModList.length ? `<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:8px">
            <div style="font-size:12px;font-weight:700;margin-bottom:6px">Active Chat Mutes &amp; Bans</div>
            ${chatModList.map((m) => `
              <div class="row-between" style="font-size:12.5px;padding:4px 0;gap:8px">
                <span><strong>${esc(m.nickname)}</strong> · <span class="badge ${m.banned ? 'bad' : 'warn'}">${m.banned ? 'Banned' : `Muted until ${esc(formatOsloDate(m.mutedUntil))}`}</span> <small class="muted">${esc(m.reason || '')}</small></span>
                <button type="button" class="ghost-btn" data-chat-mod="unmute" data-profile-id="${esc(m.profileId)}" style="padding:3px 8px;font-size:11.5px">Unmute / Unban</button>
              </div>
            `).join('')}
          </div>` : ''}
        `;
        body.appendChild(modSec);
        modSec.querySelectorAll('[data-chat-mod]').forEach((btn) => {
          btn.onclick = async () => {
            btn.disabled = true;
            try {
              await request('/admin/chat/moderate', {
                action: btn.dataset.chatMod,
                reportId: btn.dataset.reportId || '',
                messageId: btn.dataset.msgId || '',
                profileId: btn.dataset.profileId || '',
              });
              toast('Moderation updated.');
              await loadAdmin();
            } catch (err) {
              toast(err?.message || 'Moderation failed.');
              btn.disabled = false;
            }
          };
        });

        const fbItems = Array.isArray(feedbackRes?.items) ? feedbackRes.items : [];
        const fbSec = document.createElement('section');
        fbSec.className = 'panel course-review admin-fb-card';
        const feedbackDone = (f) => f.status === 'done' || f.status === 'resolved';
        const openFbItems = fbItems.filter((f) => !feedbackDone(f));
        const doneFbItems = fbItems.filter((f) => feedbackDone(f));
        const fbById = new Map(fbItems.map((f) => [String(f.id), f]));
        const getFbShots = (f) => {
          const raw = Array.isArray(f?.screenshots) && f.screenshots.length
            ? f.screenshots
            : (f?.screenshotData ? [f.screenshotData] : []);
          return raw.filter((s) => typeof s === 'string' && s.startsWith('data:image/'));
        };
        const formatAdminFbPrompt = (f) => {
          const m = f.meta && typeof f.meta === 'object' ? f.meta : {};
          const shots = getFbShots(f);
          const lines = [
            `Student bug/fix report (${f.category || 'bug'}) from ${f.nickname || 'Student'}:`,
            `"${f.message}"`,
          ];
          const ctx = [
            m.courseCode || m.courseId ? `Course: ${[m.courseCode, m.courseId].filter(Boolean).join(' / ')}` : '',
            m.questionId ? `Question ID: ${m.questionId}` : '',
            m.questionTitle ? `Title: ${m.questionTitle}` : '',
            m.kind ? `Kind: ${m.kind}` : '',
            m.mode ? `Mode: ${m.mode}${m.examStyle ? ` (${m.examStyle})` : ''}${m.retryMode && m.retryMode !== 'normal' ? ` · ${m.retryMode}` : ''}` : '',
            m.questionIndex ? `Position: ${m.questionIndex}${m.questionStatus ? ` · status=${m.questionStatus}` : ''}${m.attemptCount ? ` · attempts=${m.attemptCount}` : ''}` : '',
            m.readerTab ? `View: ${m.readerTab}${m.splitRatio ? ` · ${m.splitRatio}` : ''}${m.pdfPage ? ` · PDF p.${m.pdfPage}` : ''}${m.pdfZoom ? ` (${m.pdfZoom})` : ''}` : '',
            m.aiModel ? `Adamlite: ${m.aiModel}${m.aiThinking ? ` (${m.aiThinking})` : ''}${m.aiFallback ? ` · fallback: ${m.aiFallback}` : ''}` : '',
            m.hostMode ? `Host: ${m.hostMode}${m.lang ? ` · ${m.lang}` : ''}${m.padPaired && m.padPaired !== 'none' ? ` · pad=${m.padPaired}` : ''}` : '',
            m.clientTime ? `Time: ${m.clientTime}${m.timezone ? ` (${m.timezone})` : ''}` : '',
            m.viewport ? `Viewport: ${m.viewport}${m.theme ? ` · ${m.theme}` : ''}` : '',
            m.lastError ? `LastError: ${m.lastError}` : '',
            f.pageContext && !m.questionId ? `Page: ${f.pageContext}` : '',
            shots.length ? `${shots.length} screenshot${shots.length === 1 ? '' : 's'} attached in Admin Feedback Inbox.` : '',
          ].filter(Boolean);
          if (ctx.length) lines.push('', ...ctx);
          return lines.join('\n');
        };
        const renderFbRow = (f) => {
          const done = feedbackDone(f);
          const m = f.meta && typeof f.meta === 'object' ? f.meta : null;
          const ctxBits = [
            m?.courseCode || m?.courseId || '',
            m?.questionTitle || m?.questionId || '',
            m?.kind || '',
            m?.viewport || '',
          ].filter(Boolean);
          const ctxLine = ctxBits.length ? ctxBits.join(' · ') : (f.pageContext || '');
          const shots = getFbShots(f);
          const shotsHtml = shots.length
            ? `<div class="admin-fb-shots-row">${shots.map((src, sIdx) => `<button type="button" class="admin-fb-shot-btn" data-fb-shot-id="${esc(f.id)}" data-fb-shot-i="${sIdx}" title="Click to view full screenshot${shots.length > 1 ? ` (${sIdx + 1}/${shots.length})` : ''}"><img class="admin-fb-shot" src="${src}" loading="lazy" alt="Attached screenshot ${sIdx + 1}"></button>`).join('')}</div>`
            : '';
          return `<div class="row-between admin-fb-row${done ? ' is-done' : ''}" style="gap:8px;padding:10px 0;border-bottom:1px solid var(--line);align-items:flex-start">
            <div style="flex:1;min-width:0">
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:3px">
                <span class="badge ${done ? '' : 'gold'}">${esc(f.category || 'idea')}</span>
                <strong>${esc(f.nickname || 'Student')}</strong>
                <small class="muted">${esc(new Date(f.createdAt).toLocaleString())}</small>
                ${done ? '<span class="badge good">Done</span>' : ''}
              </div>
              ${ctxLine ? `<div class="admin-fb-meta">${esc(ctxLine)}</div>` : ''}
              <p style="margin:3px 0 0;font-size:13.5px;white-space:pre-wrap;word-break:break-word">${esc(f.message)}</p>
              ${shotsHtml}
            </div>
            <div class="row-actions" style="flex-shrink:0;flex-wrap:wrap">
              <button type="button" class="ghost-btn" data-fb-copy-id="${esc(f.id)}" title="Copy structured fix prompt">Copy prompt</button>
              <button type="button" class="ghost-btn" data-fb-act="${done ? 'open' : 'done'}" data-fb-id="${esc(f.id)}">${done ? 'Reopen' : 'Done'}</button>
              <button type="button" class="ghost-btn" data-fb-act="delete" data-fb-id="${esc(f.id)}">Delete</button>
            </div>
          </div>`;
        };
        const renderFeedbackInbox = () => {
          const visibleOpen = openFbItems.slice(0, fbOpenLimit);
          const hiddenOpen = Math.max(0, openFbItems.length - visibleOpen.length);
          const visibleDone = fbDoneLimit > 0 ? doneFbItems.slice(0, fbDoneLimit) : [];
          const hiddenDone = Math.max(0, doneFbItems.length - visibleDone.length);

          const openPagerHtml = openFbItems.length > 3
            ? `<div class="admin-fb-pager">
                ${hiddenOpen > 0 ? `<button type="button" class="ghost-btn" data-fb-open-more="3">Show +${Math.min(3, hiddenOpen)} more</button>` : ''}
                ${hiddenOpen > 3 ? `<button type="button" class="ghost-btn" data-fb-open-all="1">Show all open (${openFbItems.length})</button>` : ''}
                ${fbOpenLimit > 3 ? `<button type="button" class="ghost-btn" data-fb-open-collapse="1">Collapse to 3</button>` : ''}
              </div>`
            : '';

          const doneBlockHtml = doneFbItems.length
            ? `<div class="admin-fb-done-wrap">
                <div class="admin-fb-section-bar">
                  <span class="muted"><strong>Resolved reports (${doneFbItems.length})</strong>${fbDoneLimit > 0 ? ` · showing ${visibleDone.length} of ${doneFbItems.length}` : ' · collapsed'}</span>
                  <div class="row-actions" style="gap:6px;flex-wrap:wrap">
                    ${fbDoneLimit === 0
                      ? `<button type="button" class="ghost-btn" data-fb-done-more="3">Show 3</button>
                         <button type="button" class="ghost-btn" data-fb-done-all="1">Show all (${doneFbItems.length})</button>`
                      : `${hiddenDone > 0 ? `<button type="button" class="ghost-btn" data-fb-done-more="3">Show +${Math.min(3, hiddenDone)} more</button>` : ''}
                         ${hiddenDone > 3 ? `<button type="button" class="ghost-btn" data-fb-done-all="1">Show all (${doneFbItems.length})</button>` : ''}
                         <button type="button" class="ghost-btn" data-fb-done-collapse="1">Collapse</button>`}
                  </div>
                </div>
                ${visibleDone.length ? visibleDone.map(renderFbRow).join('') : ''}
                ${visibleDone.length && (hiddenDone > 0 || visibleDone.length > 3)
                  ? `<div class="admin-fb-pager">
                      ${hiddenDone > 0 ? `<button type="button" class="ghost-btn" data-fb-done-more="3">Show +${Math.min(3, hiddenDone)} more</button>` : ''}
                      ${hiddenDone > 3 ? `<button type="button" class="ghost-btn" data-fb-done-all="1">Show all (${doneFbItems.length})</button>` : ''}
                      <button type="button" class="ghost-btn" data-fb-done-collapse="1">Hide resolved</button>
                    </div>`
                  : ''}
              </div>`
            : '';

          fbSec.innerHTML = `
            <div class="row-between admin-fb-header" style="gap:8px;flex-wrap:wrap;margin-bottom:6px">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <h3 style="margin:0">Feedback inbox</h3>
                <span class="badge ${openFbItems.length ? 'gold' : 'good'}">${openFbItems.length ? `${openFbItems.length} open` : '✓ 0 open'}</span>
                <small class="muted">${doneFbItems.length} resolved · ${fbItems.length} total</small>
              </div>
              ${doneFbItems.length
                ? `<button type="button" class="ghost-btn" data-fb-done-toggle="1">${fbDoneLimit > 0 ? 'Hide resolved' : `Show resolved (${doneFbItems.length})`}</button>`
                : ''}
            </div>
            ${openFbItems.length
              ? visibleOpen.map(renderFbRow).join('') + openPagerHtml
              : (fbItems.length ? '<p class="muted" style="margin:4px 0 8px;font-size:13px">All caught up — no open bug reports.</p>' : '<p class="muted">No user feedback yet.</p>')}
            ${doneBlockHtml}`;

          fbSec.querySelector('[data-fb-open-more]')?.addEventListener('click', () => { fbOpenLimit += 3; renderFeedbackInbox(); });
          fbSec.querySelector('[data-fb-open-all]')?.addEventListener('click', () => { fbOpenLimit = openFbItems.length; renderFeedbackInbox(); });
          fbSec.querySelector('[data-fb-open-collapse]')?.addEventListener('click', () => { fbOpenLimit = 3; renderFeedbackInbox(); });
          fbSec.querySelector('[data-fb-done-toggle]')?.addEventListener('click', () => { fbDoneLimit = fbDoneLimit > 0 ? 0 : 3; renderFeedbackInbox(); });
          fbSec.querySelectorAll('[data-fb-done-more]').forEach((b) => { b.onclick = () => { fbDoneLimit += Number(b.dataset.fbDoneMore || 3); renderFeedbackInbox(); }; });
          fbSec.querySelectorAll('[data-fb-done-all]').forEach((b) => { b.onclick = () => { fbDoneLimit = doneFbItems.length; renderFeedbackInbox(); }; });
          fbSec.querySelectorAll('[data-fb-done-collapse]').forEach((b) => { b.onclick = () => { fbDoneLimit = 0; renderFeedbackInbox(); }; });
          fbSec.querySelectorAll('[data-fb-copy-id]').forEach((btn) => {
            btn.onclick = async () => {
              const item = fbById.get(String(btn.dataset.fbCopyId || ''));
              if (!item) return;
              try {
                await navigator.clipboard.writeText(formatAdminFbPrompt(item));
                toast('Copied structured fix prompt.');
              } catch {
                toast('Could not copy to clipboard.');
              }
            };
          });
          fbSec.querySelectorAll('[data-fb-shot-id]').forEach((btn) => {
            btn.onclick = () => {
              const item = fbById.get(String(btn.dataset.fbShotId || ''));
              const shots = getFbShots(item);
              const sIdx = Math.max(0, Number(btn.dataset.fbShotI || 0));
              const shotSrc = shots[sIdx] || shots[0];
              if (!shotSrc) return;
              const caption = `${item.nickname || 'Student'}${shots.length > 1 ? ` (${sIdx + 1}/${shots.length})` : ''}: ${item.message || 'Attached screenshot'}`;
              if (window.StudyUI?.openLightbox) {
                window.StudyUI.openLightbox(shotSrc, caption);
              } else {
                window.open(shotSrc, '_blank', 'noopener');
              }
            };
          });
          fbSec.querySelectorAll('[data-fb-act]').forEach((btn) => {
            btn.onclick = async () => {
              btn.disabled = true;
              try {
                await request('/admin/feedback', { id: btn.dataset.fbId, action: btn.dataset.fbAct });
                await loadAdmin();
              } catch (err) {
                toast(err.message || 'Could not update feedback.');
                btn.disabled = false;
              }
            };
          });
        };
        renderFeedbackInbox();
        body.prepend(fbSec);

        const allCourses = Array.isArray(courseList?.courses) ? courseList.courses : [];
        const courses = document.createElement('section');
        courses.className = 'panel course-review';
        const renderAdminCourses = () => {
          const shownCourses = allCourses.slice(0, coursesLimit);
          const hiddenCourses = Math.max(0, allCourses.length - shownCourses.length);
          const pagerHtml = allCourses.length > 5
            ? `<div class="admin-fb-pager">
                ${hiddenCourses > 0 ? `<button type="button" class="ghost-btn" data-admin-courses-more="5">Show +${Math.min(5, hiddenCourses)} more</button>` : ''}
                ${hiddenCourses > 5 ? `<button type="button" class="ghost-btn" data-admin-courses-all="1">Show all (${allCourses.length})</button>` : ''}
                ${coursesLimit > 5 ? `<button type="button" class="ghost-btn" data-admin-courses-collapse="1">Collapse to 5</button>` : ''}
              </div>`
            : '';
          courses.innerHTML = `<div class="row-between" style="gap:8px;margin-bottom:6px"><h3 style="margin:0">Community-synced courses (${allCourses.length})</h3>${allCourses.length > 5 ? `<small class="muted">Showing ${shownCourses.length} of ${allCourses.length}</small>` : ''}</div>${shownCourses.length
            ? shownCourses.map(course => `<div class="row-between" style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
              <span>
                <strong>${esc(course.code || 'BI')} · ${esc(course.title)}</strong>
                ${course.verified ? '<span class="badge good" style="margin-left:4px">Verified</span>' : ''}
                ${course.status === 'rejected' ? '<span class="badge bad" style="margin-left:4px">Hidden</span>' : ''}
                <br><small class="muted">${course.contributorCount || 1} student${(course.contributorCount || 1) === 1 ? '' : 's'} · ${course.syncCount || 1} sync${(course.syncCount || 1) === 1 ? '' : 's'}${(() => { const a = window.StudyUI?.formatSyncAge?.(course.lastSeenAt); return a ? ` · <span class="course-sync-age" title="${esc(a.full)}">${esc(a.short)}</span>` : ''; })()}${course.topicCount ? ` · ${course.topicCount} topics` : ''}${course.edCourseId ? ' · Ed linked' : ''}</small>
              </span>
              <div class="row-actions">
                <button type="button" class="ghost-btn" data-course-verify="${course.verified ? '0' : '1'}" data-id="${esc(course.id)}">${course.verified ? 'Unverify' : 'Verify'}</button>
                ${course.status !== 'approved' ? `<button type="button" class="ghost-btn" data-course-review="approved" data-id="${esc(course.id)}">Show</button>` : ''}
                ${course.status !== 'rejected' ? `<button type="button" class="ghost-btn" data-course-review="rejected" data-id="${esc(course.id)}">Hide</button>` : ''}
              </div>
            </div>`).join('') + pagerHtml
            : '<p class="muted">No community courses synced from Canvas or Ed yet.</p>'}`;
          courses.querySelector('[data-admin-courses-more]')?.addEventListener('click', () => { coursesLimit += 5; renderAdminCourses(); });
          courses.querySelector('[data-admin-courses-all]')?.addEventListener('click', () => { coursesLimit = allCourses.length; renderAdminCourses(); });
          courses.querySelector('[data-admin-courses-collapse]')?.addEventListener('click', () => { coursesLimit = 5; renderAdminCourses(); });
          courses.querySelectorAll('[data-course-verify]').forEach(button => {
            button.onclick = async () => {
              button.disabled = true;
              try {
                await request('/admin/courses', { id: button.dataset.id, verified: button.dataset.courseVerify === '1' });
                await loadAdmin();
              } catch (error) {
                toast(error.message || 'Could not update course verification.');
                button.disabled = false;
              }
            };
          });
          courses.querySelectorAll('[data-course-review]').forEach(button => {
            button.onclick = async () => {
              button.disabled = true;
              try {
                await request('/admin/courses', { id: button.dataset.id, status: button.dataset.courseReview });
                await loadAdmin();
              } catch (error) {
                toast(error.message || 'Could not review the course.');
                button.disabled = false;
              }
            };
          });
        };
        renderAdminCourses();
        body.prepend(courses);
      } catch (err) {
        body.innerHTML = `<p class="muted">${esc(err.message || 'Could not load admin controls.')}</p>`;
      }
    }

    function renderAdminTelemetryHtml(t) {
      if (!t || typeof t !== 'object') {
        return `<div class="admin-section">
          <h3>Internal Product Analytics (30d)</h3>
          <p class="muted">First-party, cookie-free web telemetry is ready — run the D1 migration (<code>community/migrate_web_telemetry.sql</code>) to populate daily visitor &amp; funnel metrics.</p>
        </div>`;
      }
      const td = t.today || {};
      const w7 = t.last7d || {};
      const w30 = t.last30d || {};
      const ev30 = t.events30d || {};
      const pct = (num, den) => den > 0 ? `${Math.round((num / den) * 100)}%` : '0%';
      const fmtActive = (sec) => {
        const s = Math.max(0, Math.round(Number(sec || 0)));
        if (s < 60) return `${s}s`;
        const m = Math.round(s / 60);
        if (m < 60) return `${m}m`;
        return `${(m / 60).toFixed(1)}h`;
      };
      const maxBar = Math.max(1, ...(t.daily14 || []).map((d) => Number(d.total || 0)));
      const barsHtml = (t.daily14 || []).map((d) => {
        const tot = Number(d.total || 0);
        const anon = Number(d.anon || 0);
        const authed = Number(d.authed || 0);
        const hTot = Math.max(tot > 0 ? 6 : 2, Math.round((tot / maxBar) * 68));
        const hAuth = tot > 0 ? Math.round((authed / tot) * hTot) : 0;
        const hAnon = Math.max(0, hTot - hAuth);
        const label = String(d.day || '').slice(5);
        return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0" title="${esc(d.day)}: ${tot} visitors (${anon} anon, ${authed} signed in) · ${fmtActive(d.activeSec)} active · ${d.startedRun || 0} runs · ${d.readNotes || 0} notes · ${d.attempted || 0} Qs">
          <div style="width:100%;max-width:22px;height:70px;display:flex;flex-direction:column;justify-content:flex-end;gap:1px">
            ${hAnon > 0 ? `<div style="height:${hAnon}px;border-radius:3px 3px 0 0;background:var(--accent-soft,rgba(15,110,87,.34));border:1px solid var(--accent,#0f6e57)"></div>` : ''}
            ${hAuth > 0 ? `<div style="height:${hAuth}px;border-radius:${hAnon ? '0 0 3px 3px' : '3px'};background:var(--accent,#0f6e57)"></div>` : ''}
            ${tot === 0 ? `<div style="height:2px;border-radius:2px;background:var(--line)"></div>` : ''}
          </div>
          <span style="font-size:10px;color:var(--muted);font-variant-numeric:tabular-nums">${esc(label)}</span>
        </div>`;
      }).join('');

      const funnelSteps = [
        { label: 'Visitors (30d)', val: Number(w30.total || 0), sub: `${Number(w30.anon || 0)} anon · ${Number(w30.authed || 0)} signed in · ${fmtActive(w30.activeSec)} active` },
        { label: 'Read Course Notes', val: Number(w30.readNotes || 0), sub: pct(w30.readNotes, w30.total) },
        { label: 'Started a run', val: Number(w30.startedRun || 0), sub: `${pct(w30.startedRun, w30.total)} · ${Number(ev30.runsStarted?.total || 0)} runs` },
        { label: 'Attempted Qs', val: Number(w30.attempted || 0), sub: `${pct(w30.attempted, w30.total)} · ${Number(ev30.questionsAttempted?.total || 0)} Qs (${Number(ev30.questionsAttempted?.anon || 0)} anon)` },
        { label: 'Opened Sign-In', val: Number(w30.openedAuth || 0), sub: pct(w30.openedAuth, w30.total) },
        { label: 'Signed In', val: Number(w30.signedUp || 0), sub: pct(w30.signedUp, w30.total) },
      ];
      const funnelBase = Math.max(1, funnelSteps[0].val);
      const funnelHtml = funnelSteps.map((s) => {
        const wPct = Math.min(100, Math.round((s.val / funnelBase) * 100));
        return `<div style="margin:6px 0">
          <div class="row-between" style="font-size:12.5px;margin-bottom:2px">
            <span><strong>${esc(s.label)}</strong> <small class="muted">${esc(s.sub)}</small></span>
            <strong style="font-variant-numeric:tabular-nums">${s.val}</strong>
          </div>
          <div style="height:6px;border-radius:999px;background:var(--surface-2,rgba(128,128,128,.14));overflow:hidden">
            <div style="height:100%;width:${wPct}%;background:var(--accent,#0f6e57);border-radius:999px"></div>
          </div>
        </div>`;
      }).join('');

      const surfaceLabels = {
        runner: 'Exercise Runner',
        notes: 'Course Notes',
        course: 'Course Explorer',
        exams: 'Mock Exams',
        home: 'Home Feed',
        community: 'Community',
        schedule: 'Schedule',
        metrics: 'Metrics',
        pdf: 'PdfCraft PDF',
      };
      const surfList = Array.isArray(t.activeBySurface) ? t.activeBySurface : [];
      const surfMax = Math.max(1, ...surfList.map((s) => Number(s.total || 0)));
      const surfTotal = surfList.reduce((sum, s) => sum + Number(s.total || 0), 0);
      const surfaceHtml = surfList.length
        ? surfList.map((s) => {
            const wPct = Math.max(3, Math.round((Number(s.total || 0) / surfMax) * 100));
            const share = surfTotal > 0 ? `${Math.round((Number(s.total || 0) / surfTotal) * 100)}%` : '';
            return `<div style="margin:5px 0">
              <div class="row-between" style="font-size:12px;margin-bottom:2px">
                <span><strong>${esc(surfaceLabels[s.surface] || s.surface)}</strong> <small class="muted">${share}${s.anon ? ` · ${fmtActive(s.anon)} anon` : ''}</small></span>
                <strong style="font-variant-numeric:tabular-nums">${esc(fmtActive(s.total))}</strong>
              </div>
              <div style="height:6px;border-radius:999px;background:var(--surface-2,rgba(128,128,128,.14));overflow:hidden">
                <div style="height:100%;width:${wPct}%;background:var(--accent,#0f6e57);border-radius:999px"></div>
              </div>
            </div>`;
          }).join('')
        : '<div class="muted" style="font-size:12px">Active time heartbeat starts collecting on the next visit.</div>';

      const devFunnel = Array.isArray(t.deviceFunnel) ? t.deviceFunnel : [];
      const devFunnelHtml = devFunnel.length
        ? `<div class="community-table" style="margin-top:6px"><table style="font-size:12px">
            <thead><tr><th>Device</th><th>Visitors</th><th>Active</th><th>Notes</th><th>Runs</th><th>Attempts</th><th>Signed In</th></tr></thead>
            <tbody>${devFunnel.map((d) => `<tr>
              <td style="text-transform:capitalize"><strong>${esc(d.device)}</strong></td>
              <td>${d.visitors}</td>
              <td>${esc(fmtActive(d.activeSec))}</td>
              <td>${d.readNotes} (${pct(d.readNotes, d.visitors)})</td>
              <td>${d.startedRun} (${pct(d.startedRun, d.visitors)})</td>
              <td>${d.attempted} (${pct(d.attempted, d.visitors)})</td>
              <td>${d.signedUp} (${pct(d.signedUp, d.visitors)})</td>
            </tr>`).join('')}</tbody>
          </table></div>`
        : '';

      const renderMiniList = (title, rows, fmt) => `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;min-width:0">
        <div style="font-size:12px;font-weight:700;margin-bottom:6px">${esc(title)}</div>
        ${rows.length
          ? rows.map((r) => `<div class="row-between" style="font-size:12px;padding:2px 0;gap:8px">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(fmt(r)[0])}</span>
              <span class="muted" style="flex-shrink:0;font-variant-numeric:tabular-nums">${esc(fmt(r)[1])}</span>
            </div>`).join('')
          : '<div class="muted" style="font-size:12px">No data yet</div>'}
      </div>`;

      const dev = t.devices || {};
      const devTotal = Math.max(1, Number(dev.desktop || 0) + Number(dev.mobile || 0) + Number(dev.tablet || 0));
      const devLine = `Desktop ${Math.round((Number(dev.desktop || 0) / devTotal) * 100)}% · Mobile ${Math.round((Number(dev.mobile || 0) / devTotal) * 100)}%${Number(dev.tablet || 0) ? ` · Tablet ${Math.round((Number(dev.tablet || 0) / devTotal) * 100)}%` : ''}`;
      const errCount = Number(ev30.clientErrors?.total || 0);

      // 48-hour Oslo Pre-Exam Spike Curve
      const hourly48 = Array.isArray(t.hourly48) ? t.hourly48 : [];
      const maxHrVal = Math.max(1, ...hourly48.map((h) => Math.max(Number(h.uniqueVisitors || 0), Math.ceil(Number(h.activeSec || 0) / 60))));
      const hourlyBarsHtml = hourly48.map((h, i) => {
        const uv = Number(h.uniqueVisitors || 0);
        const mins = Math.round(Number(h.activeSec || 0) / 60);
        const score = Math.max(uv, mins);
        const barH = Math.max(score > 0 ? 4 : 2, Math.round((score / maxHrVal) * 56));
        const showLbl = (i % 6 === 0) || i === hourly48.length - 1;
        const tip = `${h.label} Oslo: ${uv} unique (${h.anonVisitors || 0} anon, ${h.authedVisitors || 0} authed) · ${mins}m active · ${h.questionsAttempted || 0} Qs · ${h.aiPrompts || 0} AI · Peak online ${h.peakConcurrent || 0} (${h.peakWorking || 0} studying)`;
        return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0" title="${esc(tip)}">
          <div style="width:100%;height:58px;display:flex;align-items:flex-end">
            <div style="width:100%;height:${barH}px;border-radius:2px 2px 0 0;background:${h.peakConcurrent > 0 || mins >= 30 ? 'var(--accent,#0f6e57)' : score > 0 ? 'var(--accent-soft,rgba(15,110,87,.45))' : 'var(--line)'}"></div>
          </div>
          <span style="font-size:9px;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums">${showLbl ? `${String(h.hour).padStart(2, '0')}h` : ''}</span>
        </div>`;
      }).join('');

      const hardestQs = Array.isArray(t.hardestQuestions) ? t.hardestQuestions : [];
      const archiveDays = Number(t.archiveDaysCount || 0);

      return `<div class="admin-section">
        <div class="row-between" style="gap:8px;flex-wrap:wrap">
          <h3 style="margin:0">Internal Product Analytics &amp; Pre-Exam Spike Warehouse</h3>
          <div class="row-actions" style="gap:6px;flex-wrap:wrap">
            <span class="badge ${errCount > 0 ? 'bad' : 'good'}">${errCount === 0 ? '0 JS errors' : `${errCount} JS errors`}</span>
            <span class="badge good">Permanent archive${archiveDays > 0 ? ` (${archiveDays}d)` : ''} · Never pruned</span>
            <button type="button" class="ghost-btn" id="admin-export-warehouse-btn" style="padding:4px 10px;font-size:12px" title="Backfill all historical days and download full JSON warehouse (daily archive, 7d hourly curves, hardest Qs, cohort retention)">Export Warehouse JSON</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin:10px 0">
          <div style="border:1px solid var(--line);border-radius:10px;padding:9px 11px">
            <div class="muted" style="font-size:11.5px">Today (${esc(t.todayDay || '')})</div>
            <div style="font-size:20px;font-weight:800;font-variant-numeric:tabular-nums">${Number(td.total || 0)}</div>
            <small class="muted">${Number(td.anon || 0)} anon · ${Number(td.authed || 0)} signed in · ${esc(fmtActive(td.activeSec))}</small>
          </div>
          <div style="border:1px solid var(--line);border-radius:10px;padding:9px 11px">
            <div class="muted" style="font-size:11.5px">48h Peak Online</div>
            <div style="font-size:20px;font-weight:800;font-variant-numeric:tabular-nums">${Number(t.peakConcurrent48h || 0)}</div>
            <small class="muted">${Number(t.peakWorking48h || 0)} studying live${t.peakHourActive48h ? ` · peak ${esc(t.peakHourActive48h.label)}` : ''}</small>
          </div>
          <div style="border:1px solid var(--line);border-radius:10px;padding:9px 11px">
            <div class="muted" style="font-size:11.5px">Last 7 days</div>
            <div style="font-size:20px;font-weight:800;font-variant-numeric:tabular-nums">${Number(w7.total || 0)}</div>
            <small class="muted">${esc(fmtActive(w7.activeSec))} active · ${Number(w7.readNotes || 0)} notes</small>
          </div>
          <div style="border:1px solid var(--line);border-radius:10px;padding:9px 11px">
            <div class="muted" style="font-size:11.5px">Active time (30d)</div>
            <div style="font-size:20px;font-weight:800;font-variant-numeric:tabular-nums">${esc(fmtActive(w30.activeSec))}</div>
            <small class="muted">${Number(w30.total || 0)} visitors · avg ${w30.total ? esc(fmtActive(Math.round((w30.activeSec || 0) / w30.total))) : '0s'}</small>
          </div>
          <div style="border:1px solid var(--line);border-radius:10px;padding:9px 11px">
            <div class="muted" style="font-size:11.5px">Qs &amp; Box Checks (30d)</div>
            <div style="font-size:20px;font-weight:800;font-variant-numeric:tabular-nums">${Number(ev30.questionsAttempted?.total || 0)}</div>
            <small class="muted">${Number(ev30.boxChecks?.total || 0)} box checks · ${Number(ev30.padEvents?.total || 0)} Pad</small>
          </div>
        </div>
        ${hourly48.length ? `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:10px">
          <div class="row-between" style="font-size:12px;margin-bottom:6px;gap:8px;flex-wrap:wrap">
            <strong>48-hour Pre-Exam Spike Curve (Europe/Oslo hourly)</strong>
            <span class="muted">Hover any hour for uniques, mins, Qs, AI &amp; peak concurrency</span>
          </div>
          <div style="display:flex;align-items:flex-end;gap:2px">${hourlyBarsHtml}</div>
        </div>` : ''}
        <div style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:10px">
          <div class="row-between" style="font-size:12px;margin-bottom:6px">
            <strong>14-day daily visitors (Europe/Oslo)</strong>
            <span class="muted">Solid = Signed in · Tinted = Anonymous</span>
          </div>
          <div style="display:flex;align-items:flex-end;gap:4px">${barsHtml}</div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin-bottom:10px">
          <div style="border:1px solid var(--line);border-radius:10px;padding:10px 12px">
            <div class="row-between" style="font-size:12px;margin-bottom:4px">
              <strong>Conversion funnel (30d)</strong>
              <span class="muted">${esc(devLine)}</span>
            </div>
            ${funnelHtml}
          </div>
          <div style="border:1px solid var(--line);border-radius:10px;padding:10px 12px">
            <div class="row-between" style="font-size:12px;margin-bottom:4px">
              <strong>Where active time is spent (30d)</strong>
              <span class="muted">Engaged visible mins</span>
            </div>
            ${surfaceHtml}
          </div>
        </div>
        ${devFunnelHtml ? `<div style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:10px">
          <div style="font-size:12px;font-weight:700;margin-bottom:4px">Mobile vs Desktop conversion (30d)</div>
          ${devFunnelHtml}
        </div>` : ''}
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px">
          ${renderMiniList('Time by course / surface (30d)', (t.topActiveTargets || []).slice(0, 8), (r) => [r.dim, fmtActive(r.total)])}
          ${renderMiniList('Hardest Questions (Miss % · Hints)', hardestQs.slice(0, 8), (r) => [`${r.courseId}:${r.questionId}`, `${r.missRatePct}% (${r.attempts}a · ${r.hints}h)`])}
          ${renderMiniList('Exam Paper Starts (30d)', (t.examPapers || []).slice(0, 8), (r) => [r.dim, String(r.total)])}
          ${renderMiniList('Search Intent (Course Demand)', (t.searchIntents || []).slice(0, 8), (r) => [r.dim, String(r.total)])}
          ${renderMiniList('Live Pad & Tour Events (30d)', [...(t.padEvents || []).slice(0, 4).map((r) => ({ dim: `pad:${r.dim}`, total: r.total })), ...(t.tourEvents || []).slice(0, 4).map((r) => ({ dim: `tour:${r.dim}`, total: r.total }))], (r) => [r.dim, String(r.total)])}
          ${renderMiniList('Run drop-off & exits (30d)', (t.runExits || []).slice(0, 8), (r) => [r.dim, String(r.total)])}
          ${renderMiniList('Attempts by format (30d)', (t.attemptOutcomes || []).slice(0, 8), (r) => [r.dim, `${r.total} (${r.anon} anon)`])}
          ${renderMiniList('Solution reveals (cold vs tried)', (t.solutionReveals || []).slice(0, 8), (r) => [r.dim, String(r.total)])}
          ${renderMiniList('Feature adoption (30d)', (t.features || []).slice(0, 10), (r) => [r.dim, String(r.total)])}
          ${renderMiniList('Shared links / WhatsApp (30d)', (t.linkLands || []).slice(0, 8), (r) => [r.dim, String(r.total)])}
          ${renderMiniList('Referrers & Countries (30d)', [...(t.topReferrers || []).slice(0, 4).map((r) => ({ k: r.host, v: r.visitors })), ...(t.countries || []).slice(0, 4).map((r) => ({ k: `Country: ${r.country}`, v: r.visitors }))], (r) => [r.k, String(r.v)])}
          ${errCount > 0 ? renderMiniList('Client JS errors (30d)', (t.clientErrors || []).slice(0, 8), (r) => [r.dim, String(r.total)]) : ''}
        </div>
      </div>`;
    }

    function renderAdminBody(body, { settings, invites, members, newsletterCount, telemetry, courseIntake, now }) {
      const inviteRows = (invites || []).map((inv) => {
        const expired = inv.expiresAt > 0 && inv.expiresAt <= now;
        const full = inv.maxUses > 0 && inv.uses >= inv.maxUses;
        const badge = inv.revoked
          ? '<span class="badge bad">Revoked</span>'
          : expired
          ? '<span class="badge warn">Expired</span>'
          : full
          ? '<span class="badge warn">Full</span>'
          : '<span class="badge good">Active</span>';
        const usesLabel = inv.maxUses > 0 ? `${inv.uses} / ${inv.maxUses}` : `${inv.uses} / ∞`;
        const expLabel = inv.expiresAt > 0 ? formatOsloDate(inv.expiresAt) : 'Never';
        return `<tr>
          <td><strong>${esc(inv.label || 'Invite')}</strong><br><small class="muted"><code>${esc(inv.hint)}</code></small></td>
          <td>${usesLabel}</td>
          <td>${esc(expLabel)}</td>
          <td>${badge}</td>
          <td>
            <div class="row-actions">
              <button type="button" class="ghost-btn" data-inv-act="${inv.revoked ? 'restore' : 'revoke'}" data-inv-id="${esc(inv.id)}" style="padding:4px 9px;font-size:12px">${inv.revoked ? 'Restore' : 'Revoke'}</button>
              <button type="button" class="ghost-btn" data-inv-act="delete" data-inv-id="${esc(inv.id)}" style="padding:4px 9px;font-size:12px">Delete</button>
            </div>
          </td>
        </tr>`;
      }).join('');

      const fmtAgo = (ms) => {
        if (!ms || ms <= 0) return '—';
        const diff = Math.max(0, now - ms);
        const mins = Math.round(diff / 60_000);
        if (mins < 2) return 'Just now';
        if (mins < 60) return `${mins}m ago`;
        const hrs = Math.round(mins / 60);
        if (hrs < 24) return `${hrs}h ago`;
        return `${Math.round(hrs / 24)}d ago`;
      };
      const extractCanvasHost = (rawOrigin) => {
        const cleaned = String(rawOrigin || '').trim();
        if (!cleaned) return '';
        try {
          return new URL(cleaned).hostname;
        } catch {
          return cleaned.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
        }
      };
      const allMembers = Array.isArray(members) ? members : [];
      const hasMemberPass = (m) => Boolean(m.id === me.id || m.has_archive_pass === true || Number(m.has_archive_pass || m.hasArchivePass) === 1);
      const missingPassCount = allMembers.filter((m) => !hasMemberPass(m)).length;
      const unsyncedCount = allMembers.filter((m) => !extractCanvasHost(m.canvas_origin || m.canvasOrigin)).length;
      const rowMatchesFilter = (hasPass, hasCanvas) => {
        if (adminMemberFilter === 'missing_pass') return !hasPass;
        if (adminMemberFilter === 'unsynced') return !hasCanvas;
        return true;
      };
      const memberRows = allMembers.map((m) => {
        const isSelf = m.id === me.id;
        const locked = !isSelf && m.nicknameChangedAt > 0 && m.nicknameChangedAt + 30 * 86_400_000 > now;
        const lastSeenMs = Math.max(Number(m.presenceUpdatedAt || 0), Number(m.backupUpdatedAt || 0));
        const liveMin = Math.round(Number(m.liveElapsedSec || 0) / 60);
        const liveNote = liveMin > 0 && m.liveMode && m.liveMode !== 'idle'
          ? `${liveMin}m ${m.liveMode}`
          : '';
        const extraBits = [
          m.backupBytes ? `${Math.max(1, Math.round(m.backupBytes / 1024))}KB sync` : '',
          Number(m.aiPrompts || 0) > 0 ? `${m.aiPrompts} AI` : '',
        ].filter(Boolean).join(' · ');
        const prefTags = [
          m.secondaryLanguage ? `<span class="badge">${esc(m.secondaryLanguage.toUpperCase())}</span>` : '',
          Number(m.newsletterOptIn) === 1 ? '<span class="badge good">Digest</span>' : '',
        ].filter(Boolean).join(' ');
        const schoolMajorBits = [
          isPublicBadgeVal(m.school) ? m.school : '',
          isPublicBadgeVal(m.major) ? formatMajorDisplay(m.major) : '',
        ].filter(Boolean).join(' · ');
        const hasPass = hasMemberPass(m);
        const rawOrigin = String(m.canvas_origin || m.canvasOrigin || '').trim();
        const canvasHost = extractCanvasHost(rawOrigin);
        const studyMin = Number(m.study_minutes ?? m.studyMinutes ?? 0);
        const attemptsCnt = Number(m.attempts || 0);
        const accessBadgeHtml = isSelf
          ? `<span class="badge admin-badge">${uiIco('check', { size: 11 })} Full Access</span>`
          : hasPass
          ? `<span class="badge good admin-access-badge" title="${m.archivePassSource === 'admin_direct' ? 'Granted directly by admin' : 'Unlocked via invite access code'}">${uiIco('check', { size: 11 })} Full Access</span>`
          : `<span class="badge warn admin-access-badge is-missing" title="No active archive pass — sees blurred/locked BI PDF gate unless Canvas-synced">${uiIco('lock', { size: 11 })} No Archive Pass</span>`;
        const syncBadgeHtml = canvasHost
          ? `<span class="badge live admin-sync-badge" title="${esc(rawOrigin)}">${uiIco('globe', { size: 11 })} ${esc(canvasHost)}</span>`
          : `<span class="badge bad admin-sync-badge is-unsynced" title="Has not synced a Canvas institution yet">${uiIco('alert', { size: 11 })} No Canvas Sync</span>`;
        const visibleByFilter = rowMatchesFilter(hasPass, Boolean(canvasHost));
        return `<tr data-mem-row="${esc(m.id)}" data-mem-missing-pass="${hasPass ? '0' : '1'}" data-mem-unsynced="${canvasHost ? '0' : '1'}"${visibleByFilter ? '' : ' hidden'}>
          <td>
            <span class="community-member-inline">${avatarHtml(m.nickname, m.avatar, 26)}<strong>${esc(m.nickname)}</strong>${isSelf ? ' <span class="badge admin-badge">You</span>' : ''}${prefTags ? ' ' + prefTags : ''}</span>
            ${schoolMajorBits ? `<div class="admin-member-sub muted">${esc(schoolMajorBits)}</div>` : ''}
          </td>
          <td>
            <div class="admin-access-stack">
              ${accessBadgeHtml}
              ${syncBadgeHtml}
            </div>
          </td>
          <td>${(studyMin / 60).toFixed(1)}h · ${m.completed || 0} Qs${attemptsCnt ? `<br><small class="muted">${attemptsCnt} att${m.accuracy != null ? ` · ${m.accuracy}%` : ''}</small>` : ''}</td>
          <td>${esc(fmtAgo(lastSeenMs))}${liveNote ? `<br><small class="muted">${esc(liveNote)}</small>` : ''}${extraBits ? `<br><small class="muted">${esc(extraBits)}</small>` : ''}</td>
          <td>${m.breakCount ? `${formatBreakDuration(m.breakMinutes)} · ${m.breakCount}×` : '—'}</td>
          <td>${locked ? `<span class="badge warn">Locked until ${esc(formatOsloDate(m.nicknameChangedAt + 30 * 86_400_000))}</span>` : '<span class="badge good">Unlocked</span>'}</td>
          <td>
            <div class="row-actions admin-member-actions">
              ${!isSelf && !hasPass ? `<button type="button" class="primary-btn admin-grant-pass-btn" data-mem-grant-pass="${esc(m.id)}" data-mem-name="${esc(m.nickname)}">${uiIco('check', { size: 11 })} Grant Full Access</button>` : ''}
              ${!isSelf && hasPass ? `<button type="button" class="ghost-btn admin-revoke-pass-btn" data-mem-revoke-pass="${esc(m.id)}" data-mem-name="${esc(m.nickname)}">Revoke Pass</button>` : ''}
              <button type="button" class="ghost-btn" data-mem-rename="${esc(m.id)}" data-mem-name="${esc(m.nickname)}" style="padding:4px 9px;font-size:12px">Rename</button>
              ${locked ? `<button type="button" class="ghost-btn" data-mem-reset="${esc(m.id)}" style="padding:4px 9px;font-size:12px">Reset 30d lock</button>` : ''}
              ${isSelf ? '' : `<button type="button" class="ghost-btn" data-mem-remove="${esc(m.id)}" data-mem-name="${esc(m.nickname)}" style="padding:4px 9px;font-size:12px">Remove</button>`}
            </div>
          </td>
        </tr>`;
      }).join('');

      const intakeList = Array.isArray(courseIntake?.courses) ? courseIntake.courses : [];
      const intakeSum = courseIntake?.summary || {};
      const intakeVisible = intakeList.filter((c) => c.stage !== 'fresh').slice(0, 18);
      const stageBadgeHtml = (c) => {
        if (c.stage === 'book_attached_ready') return '<span class="badge good">Book attached · Ready</span>';
        if (c.stage === 'needs_refresh') return '<span class="badge warn">Sync Δ · Refresh</span>';
        if (c.stage === 'needs_isbn_check') return c.sheetStatus === 'missing'
          ? '<span class="badge bad">New sync · Check ISBN</span>'
          : '<span class="badge warn">Upgrade · Check ISBN</span>';
        return '<span class="badge good">Fresh</span>';
      };
      const intakeRowsHtml = intakeVisible.length ? intakeVisible.map((c, idx) => `
        <tr data-intake-idx="${idx}">
          <td>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <strong>${esc(c.code)}</strong>
              <span class="badge">${esc(c.school || 'Unknown')}</span>
              ${stageBadgeHtml(c)}
            </div>
            <div class="muted" style="font-size:12px;margin-top:2px">${esc(c.title || '')}</div>
            <div class="muted" style="font-size:11px;margin-top:2px">
              ${c.contributors || 1} student${c.contributors === 1 ? '' : 's'} · ${c.topicCount || 0} topics${c.uncoveredSheetCount ? ` · <b>+${c.uncoveredSheetCount} new</b>` : ''}${c.materialsCount ? ` · <b>${c.materialsCount} PDF${c.materialsCount === 1 ? '' : 's'}</b>` : ''} · ${esc(fmtAgo(Math.max(c.lastChangedAt || 0, c.lastSeenAt || 0)))}
            </div>
            <div class="admin-intake-isbn-slot" data-intake-isbn-slot="${idx}" style="margin-top:4px;font-size:11.5px"></div>
          </td>
          <td style="white-space:nowrap">
            <div class="row-actions" style="gap:5px;flex-wrap:wrap;justify-content:flex-end">
              ${c.instCode ? `<button type="button" class="ghost-btn" data-intake-check-isbn="${idx}" style="padding:4px 9px;font-size:12px">Check ISBN</button>` : ''}
              <button type="button" class="ghost-btn" data-intake-drop-pdf="${idx}" style="padding:4px 9px;font-size:12px">Drop Book / PDF</button>
              <button type="button" class="primary-btn" data-intake-copy-pack="${idx}" style="padding:4px 9px;font-size:12px">Copy Gemini 4 Pack</button>
            </div>
          </td>
        </tr>
      `).join('') : `<tr><td colspan="2" class="muted" style="font-size:12.5px;padding:10px 6px">All synced courses have fresh flagship sheets. New student Canvas/Portal syncs will alert here automatically.</td></tr>`;

      const courseIntakeSectionHtml = `
        <div class="admin-section" id="admin-course-intake-section">
          <div class="row-between" style="gap:8px;flex-wrap:wrap">
            <div>
              <h3 style="margin:0">Course Sync Intake &amp; ISBN Queue</h3>
              <small class="muted">Notifies you whenever students sync a new Norwegian/BI course or syllabus delta — check ISBNs, drop the textbook PDF, then copy the lean Gemini 4 Neon XHigh pack.</small>
            </div>
            <div class="row-actions" style="gap:6px;flex-wrap:wrap">
              ${Number(intakeSum.missingSheetCount || 0) > 0 ? `<span class="badge bad">${intakeSum.missingSheetCount} missing sheet</span>` : ''}
              ${Number(intakeSum.needsIsbnCount || 0) > 0 ? `<span class="badge warn">${intakeSum.needsIsbnCount} check ISBN</span>` : ''}
              ${Number(intakeSum.bookReadyCount || 0) > 0 ? `<span class="badge good">${intakeSum.bookReadyCount} book ready</span>` : ''}
              ${Number(intakeSum.staleCount || 0) > 0 ? `<span class="badge warn">${intakeSum.staleCount} sync updates</span>` : ''}
            </div>
          </div>
          <div style="overflow-x:auto;margin-top:8px">
            <table class="admin-table">
              <thead><tr><th>Synced Course &amp; Textbook ISBNs</th><th style="text-align:right">Factory Actions</th></tr></thead>
              <tbody>${intakeRowsHtml}</tbody>
            </table>
          </div>
          <p class="muted" style="margin:6px 0 0;font-size:11.5px">CLI equivalent: <code>node tools/course_factory.mjs inbox</code> · <code>node tools/course_factory.mjs pack &lt;CODE&gt;</code> · <code>node tools/course_factory.mjs publish-sheet &lt;CODE&gt; file.md</code></p>
        </div>
      `;

      const memberOptionsHtml = (members || [])
        .map((m) => `<option value="${esc(m.id)}">${esc(m.nickname)}${m.school ? ` (${esc(m.school)})` : ''}</option>`)
        .join('');
      const adminNudgeSectionHtml = `
        <div class="admin-section" id="admin-nudge-section">
          <div class="row-between" style="gap:8px;flex-wrap:wrap">
            <div>
              <h3 style="margin:0">Send Targeted Pop-Up Nudge or Inbox Note</h3>
              <small class="muted">Deliver a 1-click-dismissible friendly pop-up card (never interrupts active exams) or a persistent Gemini Note inside a member's Chat inbox.</small>
            </div>
          </div>
          <form id="admin-nudge-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-top:10px">
            <select id="admin-nudge-target" aria-label="Recipient">${memberOptionsHtml}</select>
            <select id="admin-nudge-mode" aria-label="Delivery mode">
              <option value="popup">One-time Pop-Up Card</option>
              <option value="inbox">Inbox Gemini Note</option>
            </select>
            <input type="text" id="admin-nudge-title" placeholder="Headline (e.g. Lock in!)" maxlength="140" required>
            <input type="text" id="admin-nudge-emoji" placeholder="Emoji (optional, e.g. 👀)" maxlength="12" value="👀">
            <input type="url" id="admin-nudge-img" placeholder="Optional HTTPS image URL" style="grid-column:1 / -1">
            <textarea id="admin-nudge-msg" rows="2" placeholder="Message body…" maxlength="1200" required style="grid-column:1 / -1"></textarea>
            <div style="grid-column:1 / -1;display:flex;align-items:center;gap:8px">
              <button type="submit" class="primary-btn" id="admin-nudge-send-btn">Send</button>
              <small class="muted" id="admin-nudge-status" role="status"></small>
            </div>
          </form>
        </div>
      `;

      body.innerHTML = `
        ${renderAdminTelemetryHtml(telemetry)}
        ${courseIntakeSectionHtml}
        ${adminNudgeSectionHtml}
        <div class="admin-section">
          <div class="row-between">
            <h3>Joining access</h3>
            <button type="button" class="ghost-btn" id="admin-refresh-btn" style="padding:4px 10px;font-size:12.5px">Refresh</button>
          </div>
          <div class="admin-toggles">
            <label class="check-row">
              <input type="checkbox" id="admin-toggle-signups" ${settings.signupsOpen ? 'checked' : ''}>
              <span><strong>Allow new signups</strong> <small class="muted">(uncheck to pause all new Community joins immediately)</small></span>
            </label>
            <label class="check-row">
              <input type="checkbox" id="admin-toggle-google-code" ${settings.requireInviteForGoogle ? 'checked' : ''}>
              <span><strong>Require access code on Google sign-in too</strong> <small class="muted">(asks everyone for a short code when joining — uncheck for open Google signup)</small></span>
            </label>
            <label class="check-row">
              <input type="checkbox" id="admin-toggle-archive-pass" ${settings.archivePassEnabled ? 'checked' : ''}>
              <span><strong>Temporary PDF Archive Pass (skip Canvas Sync)</strong> <small class="muted">(auto-unlocks PDFs in-memory for active code holders; uncheck or revoke a code to cut off access instantly)</small></span>
            </label>
            ${settings.hasEnvJoinProof ? `
              <label class="check-row">
                <input type="checkbox" id="admin-toggle-env-join" ${settings.envJoinEnabled ? 'checked' : ''}>
                <span><strong>Allow original Wrangler env invite code</strong> <small class="muted">(uncheck to rely only on invite codes created below)</small></span>
              </label>` : ''}
          </div>
          <p id="admin-action-status" class="muted" role="status"></p>
        </div>

        <div class="admin-section">
          <h3>Private PDF archive</h3>
          <p class="muted">Archive keys begin with <code>sos1_</code> and decrypt the currently published PDF archive. A replacement key requires republishing the encrypted archive.</p>
          ${!window.StudyMembers?.enabled ? '<p class="muted">This deployment has no published PDF archive.</p>'
            : settings.hasAdminMemberKey ? `
              <button type="button" class="ghost-btn" id="admin-copy-archive-key" disabled>Copy archive access string</button>
              <p class="muted" role="status" id="admin-archive-status">Checking the saved key against the published archive…</p>`
            : '<p class="muted">Unlock the PDF archive once while signed in as an admin to save its key here.</p>'}
          <a href="https://github.com/shadjosef/study-os#full-member-library" target="_blank" rel="noopener">Archive publishing and key rotation</a>
        </div>

        <div class="admin-section">
          <h3>Community invite codes</h3>
          <p class="muted">Use these codes to create a Community profile. Generated invites start with <code>soci1_</code>.</p>
          <form id="admin-create-invite" class="admin-invite-form">
            <label class="field-label">Label <input name="label" maxlength="60" placeholder="e.g. OB Class Nov 2026"></label>
            <label class="field-label">Max uses <small class="muted">(0 = unlimited)</small> <input name="maxUses" type="number" min="0" max="10000" value="0"></label>
            <label class="field-label">Expires in days <small class="muted">(7 = 1 week · 0 = never)</small> <input name="expiresInDays" type="number" min="0" max="365" value="7"></label>
            <label class="field-label">Custom access code <small class="muted">(optional, 4–120 chars, no spaces — e.g. <code>BI2026</code>, or leave blank for random <code>soci1_…</code>)</small>
              <input name="customCode" maxlength="120" autocomplete="off" spellcheck="false" placeholder="e.g. BI2026 (easy to type)">
            </label>
            <div class="row-actions">
              <button type="submit" class="primary-btn">Create access code</button>
            </div>
          </form>
          ${lastCreatedCode ? `
            <div class="admin-created-code">
              <div>
                <strong>New access code (shown once — copy code or share link now):</strong>
                <code id="admin-new-code-text" style="display:block;margin-top:4px;word-break:break-all">${esc(lastCreatedCode)}</code>
              </div>
              <div class="row-actions" style="gap:6px;flex-wrap:wrap">
                <button type="button" class="primary-btn" id="admin-copy-new-code">Copy code</button>
                <button type="button" class="ghost-btn" id="admin-copy-new-link">Copy access link</button>
              </div>
            </div>` : ''}
          ${inviteRows ? `<div class="community-table" style="margin-top:10px"><table>
            <thead><tr><th>Invite</th><th>Uses</th><th>Expires</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>${inviteRows}</tbody></table></div>` : '<p class="muted" style="margin-top:8px">No custom invite codes created yet.</p>'}
        </div>

        <div class="admin-section" id="admin-members-section">
          <div class="row-between" style="gap:8px;flex-wrap:wrap">
            <h3 style="margin:0">Members (${allMembers.length})</h3>
            <div class="row-actions" style="gap:6px;flex-wrap:wrap">
              <div class="admin-member-filters" role="group" aria-label="Filter members by access status">
                <button type="button" class="preset-chip ${adminMemberFilter === 'all' ? 'active' : ''}" aria-pressed="${adminMemberFilter === 'all' ? 'true' : 'false'}" data-admin-member-filter="all">All (${allMembers.length})</button>
                <button type="button" class="preset-chip ${adminMemberFilter === 'missing_pass' ? 'active' : ''}" aria-pressed="${adminMemberFilter === 'missing_pass' ? 'true' : 'false'}" data-admin-member-filter="missing_pass">Missing Pass (${missingPassCount})</button>
                <button type="button" class="preset-chip ${adminMemberFilter === 'unsynced' ? 'active' : ''}" aria-pressed="${adminMemberFilter === 'unsynced' ? 'true' : 'false'}" data-admin-member-filter="unsynced">Unsynced (${unsyncedCount})</button>
              </div>
              <span class="badge${newsletterCount ? ' good' : ''}">Newsletter opt-ins: ${Number(newsletterCount) || 0}</span>
            </div>
          </div>
          ${memberRows ? `<div class="community-table admin-members-table-wrap" style="margin-top:8px"><table>
            <thead><tr><th>Member</th><th>Access &amp; Sync</th><th>Study</th><th>Last active / Live</th><th>Breaks</th><th>Nickname lock</th><th>Actions</th></tr></thead>
            <tbody>${memberRows}</tbody></table></div>` : ''}
          <p id="admin-members-empty" class="muted" style="margin-top:8px"${allMembers.some((m) => rowMatchesFilter(hasMemberPass(m), Boolean(extractCanvasHost(m.canvas_origin || m.canvasOrigin)))) ? ' hidden' : ''}>${allMembers.length ? 'No members match this access filter.' : 'No members yet.'}</p>
        </div>
      `;

      const status = body.querySelector('#admin-action-status');
      body.querySelector('#admin-refresh-btn').onclick = () => loadAdmin();
      const exportWarehouseBtn = body.querySelector('#admin-export-warehouse-btn');
      if (exportWarehouseBtn) {
        exportWarehouseBtn.onclick = async () => {
          exportWarehouseBtn.disabled = true;
          exportWarehouseBtn.textContent = 'Exporting…';
          try {
            const res = await request('/admin/analytics/export?days=365&hours=168');
            const dataObj = res?.warehouse || res;
            const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
            const urlObj = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = urlObj;
            a.download = `studyos-analytics-warehouse-${String(dataObj?.todayDay || new Date().toISOString().slice(0, 10))}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(urlObj), 4000);
            toast(`Exported ${dataObj?.dailyArchive?.length || 0} archived days + ${dataObj?.spikeReport?.hourly?.length || 0}h spike curve!`);
          } catch (err) {
            toast(err?.message || 'Could not export analytics warehouse.');
          } finally {
            exportWarehouseBtn.disabled = false;
            exportWarehouseBtn.textContent = 'Export Warehouse JSON';
          }
        };
      }

      // Wire Course Sync Intake & ISBN Queue actions (Check ISBNs, Drop Book/PDF, Copy Gemini 4 Neon Pack)
      const intakeIsbnCache = new Map();
      body.querySelectorAll('[data-intake-check-isbn]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.dataset.intakeCheckIsbn);
          const item = intakeVisible[idx];
          const slot = body.querySelector(`[data-intake-isbn-slot="${idx}"]`);
          if (!item || !slot) return;
          btn.disabled = true;
          btn.textContent = 'Checking…';
          slot.innerHTML = '<span class="muted">Querying Sikt Leganto / BI Talis reading list…</span>';
          try {
            const url = `${api}/books/pensum?inst=${encodeURIComponent(item.instCode)}&code=${encodeURIComponent(item.code)}`;
            const res = await fetch(url);
            const data = await res.json().catch(() => null);
            const books = data?.current?.books || data?.terms?.[0]?.books || [];
            intakeIsbnCache.set(idx, books);
            if (!books.length) {
              slot.innerHTML = `<span class="muted">No textbook ISBNs listed on Leganto/Talis (${esc(data?.note || 'slides/compendium only')}).</span>`;
            } else {
              slot.innerHTML = books.slice(0, 6).map((b) => {
                const isbn = String(b.isbn || '').trim();
                return `<div style="margin:2px 0">
                  <span class="badge ${b.required ? 'good' : ''}" style="font-size:10px;padding:1px 5px">${b.required ? 'REQ' : 'REC'}</span>
                  <strong>${esc(b.title || 'Book')}</strong>${b.author ? ` <span class="muted">(${esc(b.author)})</span>` : ''}
                  ${isbn ? ` <button type="button" class="ghost-btn" data-copy-isbn="${esc(isbn)}" style="padding:1px 6px;font-size:10.5px;margin-left:3px" title="Copy ISBN-13">ISBN ${esc(isbn)}</button>` : ' <span class="muted">(no ISBN)</span>'}
                </div>`;
              }).join('');
              slot.querySelectorAll('[data-copy-isbn]').forEach((cb) => {
                cb.onclick = async () => {
                  try { await navigator.clipboard.writeText(cb.dataset.copyIsbn || ''); toast(`Copied ISBN ${cb.dataset.copyIsbn}`); } catch {}
                };
              });
            }
          } catch {
            slot.innerHTML = '<span class="muted">Could not fetch pensum right now.</span>';
          } finally {
            btn.disabled = false;
            btn.textContent = 'Check ISBN';
          }
        });
      });

      body.querySelectorAll('[data-intake-drop-pdf]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = intakeVisible[Number(btn.dataset.intakeDropPdf)];
          if (!item) return;
          adminDialog?.close?.();
          window.StudyApp?.openMaterialsUploadForCourse?.(item.code || '', item.title || '');
        });
      });

      body.querySelectorAll('[data-intake-copy-pack]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.dataset.intakeCopyPack);
          const item = intakeVisible[idx];
          if (!item) return;
          const books = intakeIsbnCache.get(idx) || [];
          const pack = [
            `# Study-OS Course Factory Pack · ${item.code} (${item.school})`,
            `Target Model: Gemini 4 Neon Extra High`,
            `Course: ${item.code} — ${item.title}`,
            `Institution: ${item.school}${item.instCode ? ` (DBH ${item.instCode})` : ''} | Contributors: ${item.contributors} | Stage: ${item.stage}`,
            `Current Sheet: ${item.sheetStatus}${item.sheetModel ? ` (${item.sheetModel})` : ''} | Stale: ${item.sheetStale ? 'YES' : 'no'}`,
            '',
            `## Synced Canvas / Portal Topics (${item.topicCount})`,
            ...(item.topics?.length ? item.topics.map((t, i) => `${i + 1}. ${t}`) : ['(none synced yet)']),
            '',
            `## Official Textbooks / ISBNs`,
            ...(books.length
              ? books.map((b) => `- [${b.required ? 'REQUIRED' : 'recommended'}] ${b.title}${b.author ? ` — ${b.author}` : ''}${b.isbn ? ` | ISBN-13: ${b.isbn}` : ''}`)
              : [`(Click "Check ISBN" or run: node tools/course_factory.mjs pack ${item.code})`]),
            '',
            `## Attached Course PDFs / Materials (${item.materialsCount})`,
            ...(item.materialTitles?.length ? item.materialTitles.map((t) => `- ${t}`) : ['(none uploaded yet — drop book/slides first if ISBN textbook exists)']),
            '',
            `## Build Requirements`,
            `- Match course language (Norwegian or English) with bilingual exam terms where relevant.`,
            `- Use clean numbered H2 chapters (## 1. ...) and H3 subchapters (### 1.1 ...) so Study-OS Needed matching, Map, Concept Bridges, and Cmd+F Search work automatically.`,
            `- Include Look-Alike Traps, concise exam formulas/frameworks, and clean Sources citations.`,
            `- Publish via: node tools/course_factory.mjs publish-sheet ${item.code} <sheet.md> --model "Gemini 4 Neon XHigh"`,
          ].join('\n');
          try {
            await navigator.clipboard.writeText(pack);
            toast(`Copied Gemini 4 Neon Context Pack for ${item.code}!`);
          } catch {
            toast('Clipboard blocked — run: node tools/course_factory.mjs pack ' + item.code);
          }
        });
      });

      const copyArchiveKey = body.querySelector('#admin-copy-archive-key');
      if (copyArchiveKey) {
        const archiveStatus = body.querySelector('#admin-archive-status');
        const adminToken = token;
        request('/profile', null, adminToken).then(async (profile) => {
          if (!profile.isAdmin || !profile.memberKey) throw new Error('This admin profile has no saved archive key.');
          await window.StudyMembers.verifyAccessString(profile.memberKey);
          if (token !== adminToken || !copyArchiveKey.isConnected) return;
          archiveStatus.textContent = 'Verified for the published PDF archive.';
          copyArchiveKey.disabled = false;
          copyArchiveKey.onclick = async () => {
            if (token !== adminToken || !copyArchiveKey.isConnected) return;
            try {
              await navigator.clipboard.writeText(profile.memberKey);
              archiveStatus.textContent = 'Archive access string copied.';
            } catch {
              archiveStatus.textContent = 'Clipboard access was blocked by this browser.';
            }
          };
        }).catch((error) => {
          archiveStatus.textContent = error.message || 'Could not verify the saved archive key.';
        });
      }

      const updateSetting = async (payload, msg) => {
        status.textContent = 'Saving…';
        try {
          await request('/admin/settings', payload);
          status.textContent = msg;
          toast(msg);
        } catch (err) {
          status.textContent = err.message;
          await loadAdmin();
        }
      };

      body.querySelector('#admin-toggle-signups').onchange = (ev) =>
        updateSetting({ signupsOpen: ev.currentTarget.checked }, ev.currentTarget.checked ? 'Signups opened.' : 'Signups paused.');
      body.querySelector('#admin-toggle-google-code')?.addEventListener('change', (ev) =>
        updateSetting({ requireInviteForGoogle: ev.currentTarget.checked }, ev.currentTarget.checked ? 'Google sign-in now requires an access code.' : 'Google sign-in is now open without a code.'));
      body.querySelector('#admin-toggle-archive-pass')?.addEventListener('change', (ev) =>
        updateSetting({ archivePassEnabled: ev.currentTarget.checked }, ev.currentTarget.checked ? 'Temporary PDF Archive Pass enabled.' : 'Temporary PDF Archive Pass disabled — users will sync their own Canvas.'));
      body.querySelector('#admin-toggle-env-join')?.addEventListener('change', (ev) =>
        updateSetting({ envJoinEnabled: ev.currentTarget.checked }, ev.currentTarget.checked ? 'Legacy env invite enabled.' : 'Legacy env invite disabled.'));

      body.querySelector('#admin-nudge-form')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const targetId = body.querySelector('#admin-nudge-target')?.value || '';
        const mode = body.querySelector('#admin-nudge-mode')?.value || 'popup';
        const title = body.querySelector('#admin-nudge-title')?.value?.trim() || '';
        const emoji = body.querySelector('#admin-nudge-emoji')?.value?.trim() || '👀';
        const imageUrl = body.querySelector('#admin-nudge-img')?.value?.trim() || '';
        const message = body.querySelector('#admin-nudge-msg')?.value?.trim() || '';
        const stEl = body.querySelector('#admin-nudge-status');
        const btn = body.querySelector('#admin-nudge-send-btn');
        if (!targetId || !title || !message) return;
        if (btn) btn.disabled = true;
        if (stEl) stEl.textContent = 'Sending…';
        try {
          if (mode === 'inbox') {
            await request('/admin/agent-note', { profileId: targetId, title, body: message, category: 'note', sender: 'Admin' });
            if (stEl) stEl.textContent = 'Sent to member\'s Messages → Gemini Notes!';
          } else {
            await request('/admin/nudge', { profileId: targetId, title, message, emoji, imageUrl, buttonLabel: 'Got it!' });
            if (stEl) stEl.textContent = 'Pop-up nudge queued (shows next time they open Study-OS)!';
          }
          body.querySelector('#admin-nudge-title').value = '';
          body.querySelector('#admin-nudge-msg').value = '';
          toast('Sent!');
        } catch (err) {
          if (stEl) stEl.textContent = err?.message || 'Could not send.';
        } finally {
          if (btn) btn.disabled = false;
        }
      });

      body.querySelector('#admin-copy-new-code')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(lastCreatedCode);
          toast('Access code copied.');
        } catch {
          status.textContent = 'Select and copy the access code shown above.';
        }
      });
      body.querySelector('#admin-copy-new-link')?.addEventListener('click', async () => {
        const origin = window.StudyUI?.publicShareOrigin?.() || window.location.origin;
        const link = `${origin}/?code=${encodeURIComponent(lastCreatedCode)}`;
        try {
          await navigator.clipboard.writeText(link);
          toast('Expiring access link copied!');
        } catch {
          window.prompt('Copy this access link:', link);
        }
      });

      const createForm = body.querySelector('#admin-create-invite');
      createForm.onsubmit = async (ev) => {
        ev.preventDefault();
        const btn = createForm.querySelector('button[type=submit]');
        btn.disabled = true;
        status.textContent = 'Creating invite code…';
        try {
          const fd = new FormData(createForm);
          const res = await request('/admin/invites', {
            action: 'create',
            label: String(fd.get('label') || '').trim(),
            maxUses: Number(fd.get('maxUses') || 0),
            expiresInDays: Number(fd.get('expiresInDays') || 0),
            customCode: String(fd.get('customCode') || '').trim(),
          });
          lastCreatedCode = res.code || '';
          toast('Join string created — copy it below.');
          await loadAdmin();
        } catch (err) {
          status.textContent = err.message || 'Could not create join string.';
          btn.disabled = false;
        }
      };

      for (const btn of body.querySelectorAll('[data-inv-act]')) {
        btn.onclick = async () => {
          const act = btn.dataset.invAct;
          if (act === 'delete' && !window.confirm('Permanently delete this invite code?')) return;
          btn.disabled = true;
          try {
            await request('/admin/invites', { action: act, id: btn.dataset.invId });
            await loadAdmin();
          } catch (err) {
            status.textContent = err.message;
            btn.disabled = false;
          }
        };
      }

      const applyAdminMemberFilter = (nextFilter) => {
        adminMemberFilter = nextFilter || 'all';
        const sec = body.querySelector('#admin-members-section');
        if (!sec) return;
        let visibleCount = 0;
        for (const row of sec.querySelectorAll('tr[data-mem-row]')) {
          const isMissingPass = row.dataset.memMissingPass === '1';
          const isUnsynced = row.dataset.memUnsynced === '1';
          const show = adminMemberFilter === 'missing_pass'
            ? isMissingPass
            : adminMemberFilter === 'unsynced'
            ? isUnsynced
            : true;
          row.hidden = !show;
          if (show) visibleCount++;
        }
        for (const chip of sec.querySelectorAll('[data-admin-member-filter]')) {
          const isOn = chip.dataset.adminMemberFilter === adminMemberFilter;
          chip.classList.toggle('active', isOn);
          chip.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        }
        const tableWrap = sec.querySelector('.admin-members-table-wrap');
        if (tableWrap) tableWrap.hidden = visibleCount === 0;
        const emptyEl = sec.querySelector('#admin-members-empty');
        if (emptyEl) emptyEl.hidden = visibleCount > 0;
      };

      for (const chip of body.querySelectorAll('[data-admin-member-filter]')) {
        chip.onclick = () => applyAdminMemberFilter(chip.dataset.adminMemberFilter || 'all');
      }

      for (const btn of body.querySelectorAll('[data-mem-grant-pass]')) {
        btn.onclick = async () => {
          btn.disabled = true;
          status.textContent = `Granting Full Access to ${btn.dataset.memName || 'member'}…`;
          try {
            await request('/admin/members', { action: 'grant_archive_pass', id: btn.dataset.memGrantPass });
            toast(`Granted Full Access to ${btn.dataset.memName || 'member'}.`);
            await loadAdmin();
          } catch (err) {
            status.textContent = err.message || 'Could not grant archive pass.';
            btn.disabled = false;
          }
        };
      }

      for (const btn of body.querySelectorAll('[data-mem-revoke-pass]')) {
        btn.onclick = async () => {
          if (!window.confirm(`Revoke Full Access archive pass for "${btn.dataset.memName}"? They will still keep their progress and can use Canvas Sync.`)) return;
          btn.disabled = true;
          status.textContent = `Revoking archive pass for ${btn.dataset.memName || 'member'}…`;
          try {
            await request('/admin/members', { action: 'revoke_archive_pass', id: btn.dataset.memRevokePass });
            toast(`Revoked archive pass for ${btn.dataset.memName || 'member'}.`);
            await loadAdmin();
          } catch (err) {
            status.textContent = err.message || 'Could not revoke archive pass.';
            btn.disabled = false;
          }
        };
      }

      for (const btn of body.querySelectorAll('[data-mem-rename]')) {
        btn.onclick = async () => {
          const next = window.prompt('Enter new nickname (2–24 characters):', btn.dataset.memName || '');
          if (!next || next.trim() === btn.dataset.memName) return;
          btn.disabled = true;
          try {
            await request('/admin/members', { action: 'rename', id: btn.dataset.memRename, nickname: next.trim() });
            toast('Member renamed.');
            await loadAdmin();
          } catch (err) {
            status.textContent = err.message;
            btn.disabled = false;
          }
        };
      }

      for (const btn of body.querySelectorAll('[data-mem-reset]')) {
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            await request('/admin/members', { action: 'reset_cooldown', id: btn.dataset.memReset });
            toast('30-day nickname lock cleared.');
            await loadAdmin();
          } catch (err) {
            status.textContent = err.message;
            btn.disabled = false;
          }
        };
      }

      for (const btn of body.querySelectorAll('[data-mem-remove]')) {
        btn.onclick = async () => {
          if (!window.confirm(`Remove member "${btn.dataset.memName}" and delete their profile & messages?`)) return;
          btn.disabled = true;
          try {
            await request('/admin/members', { action: 'remove', id: btn.dataset.memRemove });
            toast('Member removed.');
            await loadAdmin();
          } catch (err) {
            status.textContent = err.message;
            btn.disabled = false;
          }
        };
      }
    }

    panel.ontoggle = () => {
      if (panel.open) loadAdmin();
    };
  }

  function feedbackPanelHtml() {
    return `
      <details class="panel community-feedback-box" id="community-feedback-panel">
        <summary><strong>Send feedback</strong> <small class="muted" style="font-weight:500;margin-left:6px">Ideas, bugs &amp; missing courses</small></summary>
        <form id="community-feedback-form" style="margin-top:12px">
          <div class="row-actions" style="margin-bottom:8px;gap:6px">
            <label class="field-label" style="margin:0;flex:1;min-width:150px">Type
              <select name="category">
                <option value="idea">Feature idea</option>
                <option value="bug">Bug / issue</option>
                <option value="course">Course / exam request</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>
          <label class="field-label">Your feedback
            <textarea name="message" rows="3" maxlength="1500" minlength="6" placeholder="What would make Study-OS better for your studying?" required></textarea>
          </label>
          <div class="row-actions" style="margin-top:8px">
            <button type="submit" class="primary-btn">Send feedback</button>
            <span class="muted" id="community-feedback-status" role="status" style="font-size:12.5px"></span>
          </div>
        </form>
      </details>`;
  }

  function bindFeedbackPanel(root) {
    const form = root.querySelector('#community-feedback-form');
    const status = root.querySelector('#community-feedback-status');
    if (!form) return;
    form.querySelector('textarea[name="message"]')?.addEventListener('keydown', (ev) => {
      if ((ev.metaKey || ev.ctrlKey || ev.shiftKey) && !ev.altKey && ev.key === 'Enter' && !ev.isComposing) {
        ev.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      const btn = form.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      if (status) status.textContent = 'Sending…';
      try {
        await request('/feedback', {
          category: String(fd.get('category') || 'idea'),
          message: String(fd.get('message') || '').trim(),
          page: 'community',
        });
        form.reset();
        if (status) status.textContent = 'Sent — thanks for helping improve Study-OS!';
        toast('Feedback sent — thank you!');
      } catch (err) {
        if (status) status.textContent = err?.message || 'Could not send feedback.';
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  async function submitFeedback({ category = 'bug', message = '', page = '', meta = null, screenshot = '', screenshots = null } = {}) {
    if (!api) throw new Error('Feedback requires the hosted Study-OS site.');
    if (!token) {
      const ok = await requireProfile({ allowDemo: true, forcePrompt: true });
      if (!ok) throw new Error('Sign in to send a report.');
    }
    const cleanShots = Array.isArray(screenshots)
      ? screenshots.filter((s) => typeof s === 'string' && s.trim()).slice(0, 4)
      : (screenshot ? [screenshot] : []);
    const MAX_COMBINED_SHOT_CHARS = 760_000;
    const totalShotChars = cleanShots.reduce((sum, s) => sum + s.length, 0);
    if (totalShotChars > MAX_COMBINED_SHOT_CHARS) {
      throw new Error('Attached screenshots exceed the combined size limit — remove one or use smaller crops.');
    }
    return request('/feedback', {
      category,
      message: String(message || '').trim(),
      page: String(page || '').trim(),
      ...(meta && typeof meta === 'object' ? { meta } : {}),
      ...(cleanShots.length > 1 ? { screenshots: cleanShots } : cleanShots.length === 1 ? { screenshot: cleanShots[0] } : {}),
    });
  }

  async function openFeedbackDialog({ defaultCategory = '', page = 'settings', initialMeta = null } = {}) {
    if (!api) {
      toast('Feedback requires the hosted Study-OS site.');
      return;
    }
    if (!token) {
      const ok = await requireProfile({ allowDemo: true, forcePrompt: true });
      if (!ok) return;
    }
    const adminMode = Boolean(currentProfile?.isAdmin);
    const activeCat = defaultCategory || (adminMode ? 'prompt' : 'idea');
    const isPromptQueue = adminMode && activeCat === 'prompt';
    let dlg = document.getElementById('feedback-modal-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'feedback-modal-dialog';
      dlg.className = 'member-dialog playbook-sheet';
      dlg.setAttribute('data-no-i18n', '');
      dlg.tabIndex = -1;
      dlg.setAttribute('aria-labelledby', 'feedback-modal-title');
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close();
      });
      dlg.addEventListener('close', () => {
        activeFeedbackRefresh = null;
      });
      document.body.appendChild(dlg);
    }
    let pastedShot = '';
    let draftCategory = activeCat;
    let draftMessage = '';
    const liveCtx = window.StudyQuestionCopy?.tutorContext?.();
    const aiDiag = window.StudyAiTutor?.getDiagnostics?.() || {};
    const autoMeta = {
      ...(liveCtx && liveCtx.mode === 'practice' ? {
        courseId: liveCtx.courseId || '',
        courseCode: liveCtx.courseCode || '',
        questionId: liveCtx.questionId || '',
        questionTitle: liveCtx.title || '',
        mode: liveCtx.mode,
      } : {}),
      ...(initialMeta && typeof initialMeta === 'object' ? initialMeta : {}),
      aiModel: aiDiag.lastModel || '',
      aiFallback: aiDiag.lastFallback || '',
      aiThinking: aiDiag.thinking || '',
      aiByok: aiDiag.byokType || '',
      hostMode: window.StudyApp?.isStaticMode?.() ? 'web' : 'desktop',
      lang: document.documentElement.lang || 'en',
      clientTime: new Date().toISOString(),
      timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })(),
      url: `${window.location.pathname || '/'}${window.location.hash || ''}`.slice(0, 160),
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      theme: document.documentElement.dataset.theme || '',
    };

    const compressPastedImage = (blob) => new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxEdge = 1100;
        const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
        let dataUrl = c.toDataURL('image/webp', 0.78);
        if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 380_000) {
          dataUrl = c.toDataURL('image/jpeg', 0.72);
        }
        resolve(dataUrl.length <= 400_000 ? dataUrl : '');
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
      img.src = url;
    });

    const paintFeedback = () => {
      const ctxChip = autoMeta.questionTitle
        ? `<span class="badge" style="margin-top:6px;display:inline-flex">${esc(tr('Attached context:', 'Vedlagt kontekst:'))} ${esc(autoMeta.questionTitle.slice(0, 64))}</span>`
        : '';
      dlg.innerHTML = `
        <div class="playbook-head">
          <div>
            <span class="eyebrow">${esc(isPromptQueue ? tr('Study Isolation · Silent Queue', 'Studiefokus · Stille kø') : 'Study-OS')}</span>
            <h2 id="feedback-modal-title" style="margin:2px 0 4px">${esc(isPromptQueue ? tr('Queue for 18:30 Oslo', 'Legg i kø til 18:30 Oslo') : tr('Send Feedback', 'Send tilbakemelding'))}</h2>
            <p class="muted" style="margin:0;font-size:13px">${esc(isPromptQueue
              ? tr('Fire-and-forget prompt or bug report — zero output now, handled automatically at 18:30 Oslo. (Shift+Enter or ⌘Enter to send, ⌘V to paste screenshot)', 'Send inn en rask melding eller feilrapport — håndteres automatisk kl. 18:30 Oslo. (Shift+Enter eller ⌘Enter for å sende, ⌘V for skjermbilde)')
              : tr('Report a bug, suggest a feature, or request a course. Exercise, timestamp & viewport are auto-attached (Shift+Enter to send).', 'Rapporter en feil, foreslå en funksjon eller etterspør et emne. Oppgave, tidspunkt og skjermstørrelse legges ved automatisk (Shift+Enter for å sende).'))}</p>
            ${ctxChip}
          </div>
          <button type="button" class="ios-done-btn" id="feedback-modal-done">${esc(tr('Done', 'Ferdig'))}</button>
        </div>
        <div class="playbook-body">
          <form id="feedback-modal-form" class="playbook-card" style="display:flex;flex-direction:column;gap:10px">
            <label class="field-label" style="margin:0">${esc(tr('Category', 'Kategori'))}
              <select name="category">
                ${adminMode ? `<option value="prompt" ${draftCategory === 'prompt' ? 'selected' : ''}>${esc(tr('Evening prompt (private · 18:30 Oslo)', 'Kveldsprompt (privat · 18:30 Oslo)'))}</option>` : ''}
                <option value="bug" ${draftCategory === 'bug' ? 'selected' : ''}>${esc(tr('Bug / issue', 'Feil / problem'))}</option>
                <option value="idea" ${draftCategory === 'idea' ? 'selected' : ''}>${esc(tr('Feature idea', 'Funksjonsforslag'))}</option>
                <option value="course" ${draftCategory === 'course' ? 'selected' : ''}>${esc(tr('Course / exam request', 'Ønske om emne / eksamen'))}</option>
                <option value="other" ${draftCategory === 'other' ? 'selected' : ''}>${esc(tr('Other', 'Annet'))}</option>
              </select>
            </label>
            <label class="field-label" style="margin:0">${esc(tr('Message', 'Melding'))}
              <textarea name="message" rows="4" maxlength="1500" minlength="4" placeholder="${esc(isPromptQueue ? tr('Drop a quick bug, tweak, or evening prompt and get right back to studying…', 'Skriv en rask feil, justering eller kveldsprompt og fortsett å studere…') : tr('Share what worked, what broke, or what you want next…', 'Del hva som fungerte, hva som feilet, eller hva du ønsker videre…'))}" required>${esc(draftMessage)}</textarea>
            </label>
            <div id="feedback-shot-preview" ${pastedShot ? 'style="display:flex;align-items:center;gap:10px;font-size:12px"' : 'hidden style="align-items:center;gap:10px;font-size:12px"'}>
              <img id="feedback-shot-img" src="${pastedShot ? esc(pastedShot) : ''}" alt="${esc(tr('Attached screenshot', 'Vedlagt skjermbilde'))}" style="height:44px;border-radius:6px;border:1px solid var(--line)">
              <span class="muted">${esc(tr('Screenshot attached', 'Skjermbilde lagt ved'))}</span>
              <button type="button" class="mini-tool-btn" id="feedback-shot-clear">${esc(tr('Remove', 'Fjern'))}</button>
            </div>
            <div class="row-actions">
              <button type="submit" class="primary-btn">${esc(isPromptQueue ? tr('Queue & close (⌘Enter)', 'Legg i kø og lukk (⌘Enter)') : tr('Send feedback', 'Send tilbakemelding'))}</button>
              <span class="muted" id="feedback-modal-status" role="status" style="font-size:12.5px"></span>
            </div>
          </form>
        </div>
      `;
      dlg.querySelector('#feedback-modal-done')?.addEventListener('click', () => dlg.close());
      const form = dlg.querySelector('#feedback-modal-form');
      const status = dlg.querySelector('#feedback-modal-status');
      const catSel = form?.querySelector('select[name="category"]');
      const msgBox = form?.querySelector('textarea[name="message"]');
      const shotWrap = dlg.querySelector('#feedback-shot-preview');
      const shotImg = dlg.querySelector('#feedback-shot-img');
      catSel?.addEventListener('change', () => { draftCategory = catSel.value; });
      msgBox?.addEventListener('input', () => { draftMessage = msgBox.value; });
      dlg.querySelector('#feedback-shot-clear')?.addEventListener('click', () => {
        pastedShot = '';
        if (shotWrap) { shotWrap.hidden = true; shotWrap.style.display = 'none'; }
      });
      form?.addEventListener('paste', async (ev) => {
        const items = Array.from(ev.clipboardData?.items || []);
        const imgItem = items.find((it) => it.type && it.type.startsWith('image/'));
        if (!imgItem) return;
        const blob = imgItem.getAsFile();
        if (!blob) return;
        ev.preventDefault();
        const compressed = await compressPastedImage(blob);
        if (compressed && shotWrap && shotImg) {
          pastedShot = compressed;
          shotImg.src = compressed;
          shotWrap.hidden = false;
          shotWrap.style.display = 'flex';
        } else {
          toast(tr('Screenshot was too large — crop a smaller area and paste again.', 'Skjermbildet var for stort — beskjær et mindre område og lim inn på nytt.'));
        }
      });
      msgBox?.addEventListener('keydown', (ev) => {
        if ((ev.metaKey || ev.ctrlKey || ev.shiftKey) && !ev.altKey && ev.key === 'Enter' && !ev.isComposing) {
          ev.preventDefault();
          form?.requestSubmit();
        }
      });
      form?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(form);
        const chosenCat = String(fd.get('category') || activeCat);
        const btn = form.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        if (status) status.textContent = chosenCat === 'prompt' ? tr('Queueing…', 'Legger i kø…') : tr('Sending…', 'Sender…');
        try {
          await request('/feedback', {
            category: chosenCat,
            message: String(fd.get('message') || '').trim(),
            page: String(page || 'settings'),
            meta: autoMeta,
            ...(pastedShot ? { screenshot: pastedShot } : {}),
          });
          toast(chosenCat === 'prompt' ? tr('Queued for 18:30 Oslo — back to studying.', 'Lagt i kø til 18:30 Oslo — tilbake til studiene.') : tr('Feedback sent — thank you!', 'Tilbakemelding sendt — tusen takk!'));
          dlg.close();
        } catch (err) {
          if (status) status.textContent = err?.message || tr('Could not send feedback.', 'Kunne ikke sende tilbakemelding.');
          if (btn) btn.disabled = false;
        }
      });
      return msgBox;
    };

    const initialMsgBox = paintFeedback();
    activeFeedbackRefresh = () => {
      if (dlg.open) paintFeedback();
    };
    if (!dlg.open) {
      dlg.showModal();
      setTimeout(() => initialMsgBox?.focus(), 0);
    }
  }

  // Admin-only 1-key silent Evening Queue capture (`Alt+Q` / `⌥Q`) from anywhere in Study-OS
  document.addEventListener('keydown', (ev) => {
    if (!ev.altKey || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    if (ev.code !== 'KeyQ') return;
    if (!currentProfile?.isAdmin) return;
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) return;
    if (document.querySelector('dialog[open]')) return;
    ev.preventDefault();
    openFeedbackDialog({ defaultCategory: 'prompt', page: 'quick-queue' });
  });

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  async function listMaterials() {
    if (!api || !token) return { items: [], usedBytes: 0, maxBytes: 200 * 1024 * 1024, maxFileBytes: 50 * 1024 * 1024 };
    return request('/materials');
  }

  async function uploadMaterial(file, { courseCode = '', courseTitle = '', onProgress } = {}) {
    if (!api || !token) throw new Error('Sign in to sync curriculum files to your profile.');
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const chunkSize = 245_760;
    const chunkCount = Math.max(1, Math.ceil(bytes.byteLength / chunkSize));
    const init = await request('/materials/init', {
      title: file.name || 'document.pdf',
      mimeType: file.type || '',
      sizeBytes: bytes.byteLength,
      chunkCount,
      courseCode,
      courseTitle,
    });
    const actualChunk = Number(init.chunkBytes || chunkSize);
    for (let i = 0; i < chunkCount; i++) {
      const slice = bytes.subarray(i * actualChunk, Math.min(bytes.byteLength, (i + 1) * actualChunk));
      await request('/materials/chunk', {
        id: init.id,
        index: i,
        data: bytesToBase64(slice),
      });
      onProgress?.(i + 1, chunkCount);
    }
    return request('/materials/complete', { id: init.id });
  }

  async function deleteMaterial(id) {
    if (!api || !token) throw new Error('Sign in first.');
    return request('/materials/delete', { id });
  }

  async function openMaterial(id, title = 'material') {
    if (!api || !token) throw new Error('Sign in first.');
    const res = await fetch(`${api}/materials/download?id=${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Could not download file.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const disp = res.headers.get('Content-Disposition') || '';
    if (disp.startsWith('attachment')) {
      const a = document.createElement('a');
      a.href = url;
      a.download = title;
      a.click();
    } else {
      const win = window.open(url, '_blank', 'noopener');
      if (!win) {
        const a = document.createElement('a');
        a.href = url;
        a.download = title;
        a.click();
      }
    }
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  }

  const DEMO_LEADERBOARD_ROWS = [
    { id: 'demo-1', nickname: 'Mira', avatar: 'preset:owl', bio: 'EXC 3430 · Aiming for A on WISEflow', study_minutes: 1320, break_minutes: 210, break_count: 26, completed: 164, attempts: 182, accuracy: 91, mode: 'working', elapsed_seconds: 1840, updated_at: Date.now() - 12_000, break_ends_at: 0 },
    { id: 'demo-2', nickname: 'Noah', avatar: 'preset:fox', bio: 'EBA 1181 & EBA 3400 · Daily 75m blocks', study_minutes: 840, break_minutes: 145, break_count: 18, completed: 96, attempts: 112, accuracy: 86, mode: 'break', elapsed_seconds: 0, updated_at: Date.now() - 8_000, break_ends_at: Date.now() + 260_000 },
    { id: 'demo-3', nickname: 'Lin', avatar: 'preset:spark', bio: 'EXC 3420 Macro & WS-PS drills', study_minutes: 510, break_minutes: 85, break_count: 11, completed: 54, attempts: 60, accuracy: 90, mode: 'working', elapsed_seconds: 920, updated_at: Date.now() - 20_000, break_ends_at: 0 },
    { id: 'demo-4', nickname: 'Henrik', avatar: 'preset:cactus', bio: 'BI Oslo · Accounting & OB notes', study_minutes: 290, break_minutes: 50, break_count: 7, completed: 29, attempts: 37, accuracy: 78, mode: 'idle', elapsed_seconds: 0, updated_at: 0, break_ends_at: 0 },
    { id: 'demo-5', nickname: 'Sofia', avatar: 'preset:book', bio: 'First week on Study-OS', study_minutes: 110, break_minutes: 20, break_count: 3, completed: 12, attempts: 15, accuracy: 80, mode: 'idle', elapsed_seconds: 0, updated_at: 0, break_ends_at: 0 },
  ];

  let activeBoardTab = 'overall';

  function studyTitleMeta(row) {
    const comp = Number(row.completed) || 0;
    const hrs = (Number(row.study_minutes) || 0) / 60;
    if (comp >= 150 || hrs >= 40) return { code: 'GM', name: 'Grandmaster (150+ tasks or 40h+)', cls: 'lb-title-gm' };
    if (comp >= 80 || hrs >= 20) return { code: 'IM', name: 'Master (80+ tasks or 20h+)', cls: 'lb-title-im' };
    if (comp >= 40 || hrs >= 10) return { code: 'FM', name: 'Scholar (40+ tasks or 10h+)', cls: 'lb-title-fm' };
    if (comp >= 15 || hrs >= 4) return { code: 'CM', name: 'Fellow (15+ tasks or 4h+)', cls: 'lb-title-cm' };
    return { code: 'CL', name: 'Club Member', cls: 'lb-title-cl' };
  }

  function formatLastActive(ts, now = Date.now()) {
    const t = Number(ts || 0);
    if (!Number.isFinite(t) || t <= 0) return '';
    const diffMin = Math.max(0, Math.floor((now - t) / 60_000));
    if (diffMin < 2) return 'just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays === 1) return 'yesterday';
    if (diffDays < 7) return `${diffDays}d ago`;
    if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
    return '30d+ ago';
  }

  function duelEloMeta(row) {
    const rating = Math.round(Number(row?.duel_rating ?? row?.duel?.rating ?? 1200) || 1200);
    const matches = Math.max(0, Number(row?.duel_matches ?? row?.duel?.matches ?? 0) || 0);
    const rated = matches > 0;
    const tier = !rated ? 'Unrated'
      : rating >= 2000 ? 'GM'
      : rating >= 1850 ? 'IM'
      : rating >= 1650 ? 'FM'
      : rating >= 1400 ? 'CM'
      : 'Club';
    return { rating, matches, rated, tier };
  }

  function presencePillHtml(row, now) {
    if (row.mode === 'break') {
      const endsAt = Number(row.break_ends_at || 0);
      const left = clockSec(Math.max(0, Math.ceil((endsAt - now) / 1000)));
      return `<span class="lb-status lb-status-break" data-presence-mode="break" data-presence-break-ends="${endsAt}"><i aria-hidden="true"></i><span class="lb-status-txt">On break · ${esc(left)}</span></span>`;
    }
    if (row.mode === 'working') {
      const baseElapsed = Number(row.elapsed_seconds) || 0;
      const updatedAt = Number(row.updated_at || now);
      const elapsed = clockSec(Math.min(4500, baseElapsed + Math.max(0, Math.floor((now - updatedAt) / 1000))));
      const act = String(row.activity || '').trim();
      return `<div class="lb-status-stack"><span class="lb-status lb-status-live" data-presence-mode="working" data-presence-elapsed="${baseElapsed}" data-presence-updated="${updatedAt}"${act ? ` title="Currently studying: ${esc(act)}"` : ''}><i aria-hidden="true"></i><span class="lb-status-txt">Studying · ${esc(elapsed)}</span></span>${act ? `<small class="lb-activity-sub" title="${esc(act)}">${esc(act)}</small>` : ''}</div>`;
    }
    if (row.mode === 'paused') {
      return `<span class="lb-status lb-status-paused" data-presence-mode="paused"><i aria-hidden="true"></i><span class="lb-status-txt">Paused · ${esc(clockSec(Number(row.elapsed_seconds) || 0))}</span></span>`;
    }
    const rel = formatLastActive(row.last_active_at || row.last_break_at, now);
    if (rel) {
      return `<span class="lb-status lb-status-seen" data-presence-mode="idle" title="Last active ${esc(rel)}"><i aria-hidden="true"></i>Active ${esc(rel)}</span>`;
    }
    return '<span class="lb-status lb-status-idle" data-presence-mode="idle"><i aria-hidden="true"></i>Offline</span>';
  }

  function statusSortRank(row) {
    if (!row) return 0;
    if (row.mode === 'working') return 3;
    if (row.mode === 'break') return 2;
    if (row.mode === 'paused') return 1;
    return 0;
  }

  function lastActivityTs(row) {
    if (!row) return 0;
    const raw = [row.last_active_at, row.last_break_at, row.updated_at];
    let best = 0;
    for (const v of raw) {
      if (v == null || v === '') continue;
      const num = typeof v === 'number' ? v : (Number.isFinite(Number(v)) ? Number(v) : Date.parse(String(v)));
      if (Number.isFinite(num) && num > best) best = num;
    }
    return best;
  }

  function sortBoardRows(rows, tab) {
    const copy = [...(rows || [])];
    if (tab === 'hours') {
      copy.sort((a, b) => (Number(b.study_minutes) || 0) - (Number(a.study_minutes) || 0) || (Number(b.completed) || 0) - (Number(a.completed) || 0));
    } else if (tab === 'accuracy') {
      copy.sort((a, b) => {
        const qa = (Number(a.attempts) || 0) >= 3 ? (Number(a.accuracy) || 0) : -1;
        const qb = (Number(b.attempts) || 0) >= 3 ? (Number(b.accuracy) || 0) : -1;
        return qb - qa || (Number(b.completed) || 0) - (Number(a.completed) || 0);
      });
    } else if (tab === 'elo') {
      copy.sort((a, b) => {
        const ea = duelEloMeta(a);
        const eb = duelEloMeta(b);
        if (ea.rated !== eb.rated) return eb.rated ? 1 : -1;
        return (eb.rating - ea.rating) || (eb.matches - ea.matches) || ((Number(b.completed) || 0) - (Number(a.completed) || 0));
      });
    } else if (tab === 'breaks') {
      copy.sort((a, b) => (Number(b.break_minutes) || 0) - (Number(a.break_minutes) || 0) || (Number(b.break_count) || 0) - (Number(a.break_count) || 0) || (Number(b.study_minutes) || 0) - (Number(a.study_minutes) || 0));
    } else if (tab === 'status') {
      copy.sort((a, b) => {
        const ra = statusSortRank(a);
        const rb = statusSortRank(b);
        if (rb !== ra) return rb - ra;
        if (ra > 0) {
          return (Number(b.elapsed_seconds) || 0) - (Number(a.elapsed_seconds) || 0)
            || (Number(b.break_ends_at) || 0) - (Number(a.break_ends_at) || 0)
            || (Number(b.completed) || 0) - (Number(a.completed) || 0);
        }
        return lastActivityTs(b) - lastActivityTs(a) || (Number(b.completed) || 0) - (Number(a.completed) || 0);
      });
    } else {
      copy.sort((a, b) => (Number(b.completed) || 0) - (Number(a.completed) || 0) || (Number(b.study_minutes) || 0) - (Number(a.study_minutes) || 0));
    }
    return copy;
  }

  const LEADERBOARD_PAGE_SIZE = 50;

  function mergeUniqueBoardRows(existingRows, incomingRows) {
    const seen = new Set();
    const out = [];
    const keyOf = (r) => (r?.id ? `id:${r.id}` : `nick:${String(r?.nickname || '').toLowerCase()}`);
    for (const row of existingRows || []) {
      const k = keyOf(row);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(row);
      }
    }
    let added = 0;
    for (const row of incomingRows || []) {
      const k = keyOf(row);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(row);
        added += 1;
      }
    }
    return { rows: out, added };
  }

  function compactPresenceInfo(row, now) {
    if (row.mode === 'break') {
      const endsAt = Number(row.break_ends_at || 0);
      const left = clockSec(Math.max(0, Math.ceil((endsAt - now) / 1000)));
      return { text: `Break · ${left}`, cls: 'is-break' };
    }
    if (row.mode === 'working') {
      const baseElapsed = Number(row.elapsed_seconds) || 0;
      const updatedAt = Number(row.updated_at || now);
      const elapsed = clockSec(Math.min(4500, baseElapsed + Math.max(0, Math.floor((now - updatedAt) / 1000))));
      return { text: `Live · ${elapsed}`, cls: 'is-live' };
    }
    if (row.mode === 'paused') {
      return { text: 'Paused', cls: 'is-paused' };
    }
    const rel = formatLastActive(row.last_active_at || row.last_break_at, now);
    if (rel) return { text: rel === 'just now' ? 'Active now' : `Active ${rel}`, cls: 'is-seen' };
    return { text: 'Offline', cls: 'is-idle' };
  }

  function chessLeaderboardHtml({ rows, meId = '', offset = 0, now = Date.now(), isDemo = false, isPublicGuest = false, tab = 'overall', hasMoreRanks = false, totalMembers = 0 }) {
    const sorted = sortBoardRows(rows, tab);
    const crownSvg = '<svg class="lb-crown" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M3 18h18v2H3v-2zm0-2L1 7l5.5 3.5L12 4l5.5 6.5L23 7l-2 9H3z"/></svg>';

    const podiumHtml = offset === 0 && sorted.length
      ? `<div class="lb-podium" aria-label="Top ranked members">
          ${sorted.slice(0, 3).map((row, idx) => {
            const rank = idx + 1;
            const t = studyTitleMeta(row);
            const elo = duelEloMeta(row);
            const hrs = ((Number(row.study_minutes) || 0) / 60).toFixed(1);
            const acc = Number(row.attempts) ? `${Number(row.accuracy) || 0}%` : '—';
            const isOnline = row.mode === 'working' || row.mode === 'break';
            const primaryMetric = tab === 'hours'
              ? `<strong>${hrs}h</strong><small>Study hours</small>`
              : tab === 'accuracy'
              ? `<strong>${acc}</strong><small>Accuracy</small>`
              : tab === 'elo'
              ? `<strong>${elo.rated ? elo.rating : '1200'}</strong><small>${elo.rated ? `${elo.matches} duel${elo.matches === 1 ? '' : 's'} · ${elo.tier}` : 'Unrated · Play 1v1'}</small>`
              : `<strong>${Number(row.completed) || 0}</strong><small>Completed</small>`;
            const clickableAttrs = !isDemo
              ? `data-open-member-nick="${esc(row.nickname)}"${row.id ? ` data-open-member-id="${esc(row.id)}"` : ''} role="button" tabindex="0" aria-label="Inspect ${esc(row.nickname)}'s profile"`
              : '';
            return `<article class="lb-podium-card lb-rank-${rank} ${row.id === meId ? 'is-me' : ''} ${!isDemo ? 'is-clickable' : ''}" ${clickableAttrs}>
              <div class="lb-podium-head">
                <span class="lb-medal lb-medal-${rank}">${rank === 1 ? crownSvg : ''}#${rank}</span>
                <span class="lb-title-tag ${t.cls}" title="${esc(t.name)}">${esc(t.code)}</span>
              </div>
              <div class="lb-podium-avatar-wrap">
                ${avatarHtml(row.nickname, row.avatar, rank === 1 ? 56 : 48)}
                ${isOnline ? `<span class="lb-online-dot ${row.mode === 'break' ? 'is-break' : ''}" title="${row.mode === 'break' ? 'On break' : 'Studying now'}"></span>` : ''}
              </div>
              <div class="lb-podium-name">
                <strong>${esc(row.nickname)}</strong>${row.id === meId ? ` <span class="badge good">${esc(tr('You', 'Deg'))}</span>` : ''}${isPublicBadgeVal(row.school) ? ` <span class="leaderboard-school-pill">${esc(row.school)}</span>` : ''}${isPublicBadgeVal(row.major) ? ` <span class="leaderboard-major-pill" data-no-i18n>${esc(formatMajorDisplay(row.major))}</span>` : ''}
              </div>
              <div class="lb-podium-primary">${primaryMetric}</div>
              <div class="lb-podium-sub">
                <span>${hrs}h</span>
                <span class="lb-podium-sep">·</span>
                <span class="lb-podium-sub-qs">${Number(row.completed) || 0} Qs</span>
                <span class="lb-podium-sep lb-podium-sub-qs">·</span>
                <span>${acc}</span>
              </div>
              <div class="lb-podium-elo ${elo.rated ? 'is-rated' : ''}" title="${elo.rated ? `Duel ELO ${elo.rating} (${elo.matches} matches)` : 'Unrated — challenge classmates to 1v1 duels'}">
                <span>ELO</span>
                <b>${elo.rating}</b>
                <small>${elo.rated ? `${elo.matches}m` : 'New'}</small>
              </div>
            </article>`;
          }).join('')}
        </div>`
      : '';

    const myIdx = meId ? sorted.findIndex((r) => r.id === meId) : -1;
    const myStandingHtml = myIdx >= 0 ? (() => {
      const meRow = sorted[myIdx];
      const t = studyTitleMeta(meRow);
      const elo = duelEloMeta(meRow);
      return `<div class="lb-my-standing">
        <div class="lb-my-standing-left">
          <span class="lb-rank-chip">#${offset + myIdx + 1}</span>
          <span class="lb-title-tag ${t.cls}" title="${esc(t.name)}">${esc(t.code)}</span>
          <strong>${esc(meRow.nickname)}</strong>
          <span class="badge good">Your standing</span>
        </div>
        <div class="lb-my-standing-stats">
          <span><b>${Number(meRow.completed) || 0}</b> Qs</span>
          <span><b>${((Number(meRow.study_minutes) || 0) / 60).toFixed(1)}h</b></span>
          <span><b>${Number(meRow.attempts) ? `${meRow.accuracy}%` : '—'}</b> acc</span>
          <span class="lb-elo-pill ${elo.rated ? 'is-rated' : ''}" title="${elo.rated ? `Live 1v1 Duel ELO (${elo.matches} matches)` : 'Play a 1v1 duel to earn your first rating'}">ELO <b>${elo.rating}</b> <small>${elo.rated ? elo.tier : 'New'}</small></span>
        </div>
      </div>`;
    })() : '';

    const eloBannerHtml = tab === 'elo'
      ? `<div class="lb-elo-teaser">
          <div>
            <span class="badge good">Ranked Arena · Live</span>
            <h3 style="margin:6px 0 4px">Study-OS 1v1 Duel ELO (K = 32)</h3>
            <p class="muted" style="margin:0;font-size:13px">5-minute server-graded sprints across Maths, Accounting, Economics &amp; Mixed BI (36 randomized question templates). Challenge anyone below or click a player to view their duel record &amp; head-to-head.</p>
          </div>
          <div class="lb-elo-tiers">
            <span class="lb-title-tag lb-title-cl">1200 Club</span>
            <span class="lb-title-tag lb-title-cm">1400 CM</span>
            <span class="lb-title-tag lb-title-fm">1650 FM</span>
            <span class="lb-title-tag lb-title-im">1850 IM</span>
            <span class="lb-title-tag lb-title-gm">2000+ GM</span>
          </div>
        </div>`
      : '';

    const rowsHtml = sorted.map((row, index) => {
      const rank = offset + index + 1;
      const t = studyTitleMeta(row);
      const elo = duelEloMeta(row);
      const studyMin = Number(row.study_minutes) || 0;
      const compCount = Number(row.completed) || 0;
      const hrs = (studyMin / 60).toFixed(1);
      const minPerQ = compCount >= 5 && studyMin > 0 ? (studyMin / compCount) : null;
      const depthSub = minPerQ != null ? `${minPerQ >= 10 ? Math.round(minPerQ) : minPerQ.toFixed(1)}m/Q` : '';
      const hasAcc = Number(row.attempts) > 0;
      const accNum = hasAcc ? Math.max(0, Math.min(100, Number(row.accuracy) || 0)) : 0;
      const isOnline = row.mode === 'working' || row.mode === 'break';
      const rankBadge = rank <= 3
        ? `<span class="lb-rank-box lb-rank-box-${rank}">${rank}</span>`
        : `<span class="lb-rank-num">${rank}</span>`;
      const profileTriggerAttrs = !isDemo
        ? `data-open-member-nick="${esc(row.nickname)}"${row.id ? ` data-open-member-id="${esc(row.id)}"` : ''} role="button" tabindex="0" title="View ${esc(row.nickname)}'s profile"`
        : '';
      const compactStatus = compactPresenceInfo(row, now);
      const mobileMetaParts = [];
      if (tab === 'hours') {
        mobileMetaParts.push(`<span>${compCount} Qs</span>`);
        if (hasAcc) mobileMetaParts.push(`<span>${accNum}%</span>`);
        mobileMetaParts.push(`<span class="lb-m-status ${compactStatus.cls}">${esc(compactStatus.text)}</span>`);
      } else if (tab === 'accuracy') {
        mobileMetaParts.push(`<span>${compCount} Qs</span>`);
        mobileMetaParts.push(`<span>${hrs}h</span>`);
        mobileMetaParts.push(`<span class="lb-m-status ${compactStatus.cls}">${esc(compactStatus.text)}</span>`);
      } else if (tab === 'status') {
        mobileMetaParts.push(`<span>${compCount} Qs</span>`);
        mobileMetaParts.push(`<span>${hrs}h</span>`);
        if (hasAcc) mobileMetaParts.push(`<span>${accNum}%</span>`);
      } else if (tab === 'elo') {
        mobileMetaParts.push(`<span>${compCount} Qs</span>`);
        mobileMetaParts.push(`<span>${hrs}h</span>`);
        if (hasAcc) mobileMetaParts.push(`<span>${accNum}%</span>`);
      } else {
        mobileMetaParts.push(`<span>${hrs}h</span>`);
        if (hasAcc) mobileMetaParts.push(`<span>${accNum}%</span>`);
        mobileMetaParts.push(`<span class="lb-m-status ${compactStatus.cls}">${esc(compactStatus.text)}</span>`);
      }
      const mobileSubHtml = `<div class="lb-mobile-sub">${mobileMetaParts.join('<span class="lb-m-dot" aria-hidden="true">·</span>')}</div>`;
      return `<tr class="lb-row ${rank <= 3 ? `lb-row-top-${rank}` : ''} ${row.id === meId ? 'community-row-me' : ''} ${!isDemo ? 'is-row-clickable' : ''}" ${!isDemo ? `data-open-member-nick="${esc(row.nickname)}"${row.id ? ` data-open-member-id="${esc(row.id)}"` : ''}` : ''}>
        <td class="lb-col-rank">${rankBadge}</td>
        <td class="lb-col-player">
          <div class="community-member-cell">
            <div class="lb-avatar-wrap ${!isDemo ? 'lb-member-trigger' : ''}" ${profileTriggerAttrs}>
              ${avatarHtml(row.nickname, row.avatar, 34)}
              ${isOnline ? `<span class="lb-online-dot ${row.mode === 'break' ? 'is-break' : ''}"></span>` : ''}
            </div>
            <div class="community-member-meta">
              <div class="lb-player-line">
                <span class="lb-title-tag ${t.cls}" title="${esc(t.name)}">${esc(t.code)}</span>
                ${!isDemo
                  ? `<button type="button" class="lb-member-name-btn" data-open-member-nick="${esc(row.nickname)}"${row.id ? ` data-open-member-id="${esc(row.id)}"` : ''}>${esc(row.nickname)}</button>`
                  : `<strong>${esc(row.nickname)}</strong>`}
                ${isPublicBadgeVal(row.school) ? `<span class="leaderboard-school-pill">${esc(row.school)}</span>` : ''}
                ${isPublicBadgeVal(row.major) ? `<span class="leaderboard-major-pill" data-no-i18n>${esc(formatMajorDisplay(row.major))}</span>` : ''}
                ${row.id === meId && meId ? '<span class="badge good">You</span>' : (!isDemo && !isPublicGuest && row.id ? `<button type="button" class="lb-duel-btn" data-challenge-member-id="${esc(row.id)}" data-challenge-member-name="${esc(row.nickname)}" title="Send break-aware 1v1 duel request to ${esc(row.nickname)}">${uiIco('swords', { size: 12 })} Duel</button>` : '')}
              </div>
              ${mobileSubHtml}
              ${row.bio ? `<small class="community-bio-sub">${esc(row.bio)}</small>` : ''}
            </div>
          </div>
        </td>
        <td class="lb-col-elo" data-label="ELO">
          <span class="lb-elo-pill ${elo.rated ? 'is-rated' : ''}" title="${elo.rated ? `${elo.rating} ELO · ${elo.matches} duel${elo.matches === 1 ? '' : 's'}` : 'Unrated — starts at 1200'}">
            <b>${elo.rating}</b>
            <small>${elo.rated ? `${elo.matches}m` : 'New'}</small>
          </span>
        </td>
        <td class="lb-col-num lb-col-completed" data-label="Completed"><strong>${Number(row.completed) || 0}</strong>${!isDemo ? `<small class="muted lb-sub-num"><span class="lb-desk-sub">${Number(row.attempts) || 0} att</span><span class="lb-mob-unit">Qs</span></small>` : '<small class="muted lb-sub-num"><span class="lb-mob-unit">Qs</span></small>'}</td>
        <td class="lb-col-num lb-col-hours" data-label="Hours"><strong>${hrs}h</strong>${depthSub ? `<small class="muted lb-sub-num" title="Average study depth: ${minPerQ.toFixed(1)} min per completed question (higher = deeper multi-step / written problems vs quick MCQs)">${depthSub}</small>` : ''}</td>
        <td class="lb-col-acc" data-label="Accuracy">
          ${hasAcc ? `<div class="lb-acc-wrap">
            <strong>${accNum}%</strong>
            <div class="lb-acc-bar"><i style="width:${accNum}%"></i></div>
          </div>` : '<span class="muted">—</span>'}
        </td>
        ${!isDemo ? `<td class="lb-col-breaks" data-label="Breaks">${breakCellHtml(row)}</td>` : ''}
        <td class="lb-col-status" data-label="Status">${presencePillHtml(row, now)}</td>
      </tr>`;
    }).join('');

    return `
      <section class="panel lb-arena-panel" data-lb-root="${isDemo ? 'demo' : (isPublicGuest ? 'public' : 'live')}" data-lb-active-tab="${esc(tab)}">
        <div class="lb-arena-header">
          <div>
            <div class="lb-arena-title-row">
              <span class="lb-arena-icon" aria-hidden="true">${crownSvg}</span>
              <h2 style="margin:0">${isDemo ? 'Leaderboard Preview' : (isPublicGuest ? 'Live Leaderboard' : 'Leaderboard')}</h2>
              <span class="lb-hours-chip" title="${isPublicGuest && !isDemo ? 'Public read-only rankings — sign in free to join & track your rank' : (isDemo ? 'Sample preview until live rankings load' : 'Open during timed breaks or daily 18:00–22:30 Oslo time')}">${isPublicGuest && !isDemo ? 'Public · Live' : (isDemo ? 'Preview' : '18:00–22:30 Oslo · or Break')}</span>
            </div>
            <p class="muted" style="margin:4px 0 0;font-size:13px">${isDemo
              ? 'Chess-style study rankings, live status &amp; 1v1 ELO arena (sample players).'
              : (isPublicGuest
                ? 'Live university study rankings across Norway — click any player to view their profile, duel Elo &amp; study stats.'
                : 'Click any player for their profile, duel history, head-to-head &amp; shared study sets.')}</p>
          </div>
          <div class="lb-arena-controls">
            <div class="lb-tab-strip" role="tablist" aria-label="Leaderboard ranking category">
              <button type="button" class="lb-tab-btn ${tab === 'overall' ? 'active' : ''}" data-lb-tab="overall" role="tab" aria-selected="${tab === 'overall'}">Overall</button>
              <button type="button" class="lb-tab-btn ${tab === 'hours' ? 'active' : ''}" data-lb-tab="hours" role="tab" aria-selected="${tab === 'hours'}">Hours</button>
              <button type="button" class="lb-tab-btn ${tab === 'accuracy' ? 'active' : ''}" data-lb-tab="accuracy" role="tab" aria-selected="${tab === 'accuracy'}">Accuracy</button>
              <button type="button" class="lb-tab-btn ${tab === 'status' ? 'active' : ''}" data-lb-tab="status" role="tab" aria-selected="${tab === 'status'}">Active</button>
              <button type="button" class="lb-tab-btn ${tab === 'elo' ? 'active' : ''}" data-lb-tab="elo" role="tab" aria-selected="${tab === 'elo'}">ELO</button>
            </div>
            ${!isDemo ? '<button type="button" class="ghost-btn" id="community-stats" style="padding:6px 11px;font-size:12.5px">Refresh</button>' : ''}
          </div>
        </div>
        ${podiumHtml}
        ${myStandingHtml}
        ${eloBannerHtml}
        ${rowsHtml ? `<div class="community-table lb-table-wrap" tabindex="0" role="region" aria-label="Leaderboard rankings"><table class="lb-table">
          <thead><tr>
            <th>#</th>
            <th>Player</th>
            <th aria-sort="${tab === 'elo' ? 'descending' : 'none'}"><button type="button" class="lb-col-btn${tab === 'elo' ? ' is-sorted' : ''}" data-lb-col-sort="elo" aria-pressed="${tab === 'elo'}" title="${tab === 'elo' ? 'Sorted by ELO — click to reset to default' : 'Sort by Duel ELO'}">ELO</button></th>
            <th aria-sort="${tab === 'overall' ? 'descending' : 'none'}"><button type="button" class="lb-col-btn" data-lb-col-sort="overall" title="Sort by Completed (default ranking)">Completed</button></th>
            <th aria-sort="${tab === 'hours' ? 'descending' : 'none'}"><button type="button" class="lb-col-btn${tab === 'hours' ? ' is-sorted' : ''}" data-lb-col-sort="hours" aria-pressed="${tab === 'hours'}" title="${tab === 'hours' ? 'Sorted by most study hours — click to reset to default' : 'Sort by most study hours'}">Hours</button></th>
            <th aria-sort="${tab === 'accuracy' ? 'descending' : 'none'}"><button type="button" class="lb-col-btn${tab === 'accuracy' ? ' is-sorted' : ''}" data-lb-col-sort="accuracy" aria-pressed="${tab === 'accuracy'}" title="${tab === 'accuracy' ? 'Sorted by highest accuracy — click to reset to default' : 'Sort by highest accuracy'}">Accuracy</button></th>
            ${!isDemo ? `<th aria-sort="${tab === 'breaks' ? 'descending' : 'none'}"><button type="button" class="lb-col-btn${tab === 'breaks' ? ' is-sorted' : ''}" data-lb-col-sort="breaks" aria-pressed="${tab === 'breaks'}" title="${tab === 'breaks' ? 'Sorted by breaks — click to reset to default' : 'Sort by break time'}">Breaks</button></th>` : ''}
            <th aria-sort="${tab === 'status' ? 'descending' : 'none'}"><button type="button" class="lb-col-btn${tab === 'status' ? ' is-sorted' : ''}" data-lb-col-sort="status" aria-pressed="${tab === 'status'}" title="${tab === 'status' ? 'Sorted by live active & most recently active — click to reset to default' : 'Sort by live active first, then most recently active'}">Status</button></th>
          </tr></thead>
          <tbody>${rowsHtml}</tbody></table></div>` : '<p class="muted">No ranked members yet.</p>'}
        ${(() => {
          const shownCount = sorted.length;
          const canExpand = !isDemo && Boolean(hasMoreRanks);
          const canCollapse = !isDemo && shownCount > LEADERBOARD_PAGE_SIZE;
          if (!canExpand && !canCollapse) return '';
          const totalNum = Number(totalMembers) || 0;
          const remaining = totalNum > shownCount ? totalNum - shownCount : 0;
          const nextBatch = remaining > 0 ? Math.min(LEADERBOARD_PAGE_SIZE, remaining) : LEADERBOARD_PAGE_SIZE;
          const countLabel = totalNum > shownCount
            ? `Showing 1–${shownCount} of ${totalNum}`
            : `Showing 1–${shownCount}`;
          return `<div class="lb-pagination-bar">
            <span class="lb-pagination-meta muted">${countLabel}</span>
            <div class="row-actions">
              ${canCollapse ? `<button type="button" class="ghost-btn" id="community-ranks-collapse">Collapse to top ${LEADERBOARD_PAGE_SIZE}</button>` : ''}
              ${canExpand ? `<button type="button" class="ghost-btn" id="community-ranks-more">Next ${nextBatch}</button>` : ''}
            </div>
          </div>`;
        })()}
      </section>`;
  }

  const DUEL_SUBJ_SHORT = {
    mixed: 'Mixed BI',
    math: 'Maths',
    accounting: 'Accounting',
    economics: 'Economics',
  };

  function ensureMemberProfileDialog() {
    let dlg = document.getElementById('community-member-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'community-member-dialog';
      dlg.className = 'member-dialog member-profile-dialog';
      dlg.setAttribute('aria-labelledby', 'member-profile-title');
      document.body.appendChild(dlg);
      dlg.addEventListener('click', (e) => {
        if (e.target === dlg) dlg.close();
      });
      dlg.addEventListener('close', () => {
        activeMemberProfileRefresh = null;
      });
    }
    return dlg;
  }

  async function openMemberProfile({ id = '', nickname = '', fallbackRow = null, isPublicGuest = false, onJumpDm = null, onBlockChanged = null, onRequireAuth = null } = {}) {
    if (!api) return;
    const dlg = ensureMemberProfileDialog();
    const signedIn = Boolean(token) && !isPublicGuest;

    const renderBody = (m, nowTs, loading = false, errMsg = '') => {
      activeMemberProfileRefresh = () => {
        if (dlg.open) renderBody(m, nowTs, loading, errMsg);
      };
      if (!m && loading) {
        dlg.innerHTML = `<div class="mp-head"><h2 id="member-profile-title" style="margin:0">${esc(tr('Loading profile…', 'Laster profil…'))}</h2><button type="button" class="mini-tool-btn mp-close-btn" aria-label="${esc(tr('Close', 'Lukk'))}">×</button></div><p class="muted">${esc(tr('Fetching live stats & duel record…', 'Henter statistikk og duellhistorikk…'))}</p>`;
        dlg.querySelector('.mp-close-btn')?.addEventListener('click', () => dlg.close());
        return;
      }
      if (!m) {
        dlg.innerHTML = `<div class="mp-head"><h2 id="member-profile-title" style="margin:0">${esc(tr('Profile unavailable', 'Profil utilgjengelig'))}</h2><button type="button" class="mini-tool-btn mp-close-btn" aria-label="${esc(tr('Close', 'Lukk'))}">×</button></div><p class="muted">${esc(errMsg || tr('Could not load this member.', 'Kunne ikke laste dette medlemmet.'))}</p>`;
        dlg.querySelector('.mp-close-btn')?.addEventListener('click', () => dlg.close());
        return;
      }
      const t = studyTitleMeta(m);
      const elo = duelEloMeta(m);
      const hrs = ((Number(m.study_minutes) || 0) / 60).toFixed(1);
      const avgBreak = Number(m.break_count) > 0 ? Math.round((Number(m.break_minutes) || 0) / Number(m.break_count)) : 0;
      const isOnline = m.mode === 'working' || m.mode === 'break';
      const duel = m.duel || { rating: elo.rating, matches: elo.matches, wins: 0, draws: 0, losses: 0, recent: [] };
      const wdlText = duel.matches > 0 ? `${duel.wins}W – ${duel.draws}D – ${duel.losses}L` : 'Unrated · 0 duels';
      const h2h = m.headToHead;
      const h2hHtml = h2h
        ? `<div class="mp-h2h-banner">
            <span>${uiIco('swords', { size: 14 })} Head-to-head vs you</span>
            <strong>${h2h.myWins > h2h.theirWins ? `You lead ${h2h.myWins}–${h2h.theirWins}` : h2h.theirWins > h2h.myWins ? `${esc(m.nickname)} leads ${h2h.theirWins}–${h2h.myWins}` : `Tied ${h2h.myWins}–${h2h.theirWins}`}${h2h.draws ? ` (${h2h.draws} draw${h2h.draws === 1 ? '' : 's'})` : ''}</strong>
          </div>`
        : '';

      const recentDuelsHtml = loading
        ? '<p class="muted mp-sub-note">Loading recent duels &amp; shared sets…</p>'
        : (Array.isArray(duel.recent) && duel.recent.length)
          ? `<div class="mp-section">
              <div class="mp-section-title">Recent 1v1 Duels</div>
              <ul class="mp-duel-list">
                ${duel.recent.map((d) => {
                  const sign = d.delta > 0 ? `+${d.delta}` : String(d.delta || 0);
                  const cls = d.outcome === 'W' ? 'is-win' : d.outcome === 'L' ? 'is-loss' : 'is-draw';
                  const when = formatLastActive(d.playedAt, nowTs);
                  return `<li class="mp-duel-row">
                    <span class="mp-duel-badge ${cls}">${esc(d.outcome)}</span>
                    <span class="mp-duel-main">vs <strong>${esc(d.opponent)}</strong> · ${esc(DUEL_SUBJ_SHORT[d.subject] || 'Mixed BI')}</span>
                    <span class="mp-duel-score">${Number(d.myScore) || 0}–${Number(d.oppScore) || 0}</span>
                    <span class="mp-duel-delta ${cls}">${esc(sign)}</span>
                    ${when ? `<small class="muted">${esc(when)}</small>` : ''}
                  </li>`;
                }).join('')}
              </ul>
            </div>`
          : '';

      const sets = Array.isArray(m.studySets) ? m.studySets : [];
      const setsHtml = !loading && sets.length
        ? `<div class="mp-section">
            <div class="mp-section-title">Shared Study Sets (${sets.length})</div>
            <ul class="mp-sets-list">
              ${sets.map((s) => `<li class="mp-set-row">
                <div><strong>${esc(s.title)}</strong> <small class="muted">${Number(s.cardCount) || 0} Qs</small></div>
                ${signedIn && s.id ? `<button type="button" class="ghost-btn mp-import-set-btn" data-mp-import-set="${esc(s.id)}">Save set</button>` : ''}
              </li>`).join('')}
            </ul>
          </div>`
        : '';

      const isSelf = Boolean(m.isMe || (currentProfile?.id && m.id && m.id === currentProfile.id));
      const metricsPublic = m.metricsPublic !== false;
      const mt = m.metrics && typeof m.metrics === 'object' ? m.metrics : null;
      const sparkHtml = mt && Array.isArray(mt.dailyHours) && mt.dailyHours.length
        ? (() => {
            const maxH = Math.max(0.5, ...mt.dailyHours.map((d) => Number(d.h) || 0));
            return `<div class="mp-spark-wrap">
              <div class="mp-spark-head"><span>Last 14 days</span><small class="muted">Peak ${maxH.toFixed(1)}h/day</small></div>
              <div class="mp-spark-bars" aria-label="14-day study hours">
                ${mt.dailyHours.map((d) => {
                  const h = Number(d.h) || 0;
                  const pct = h > 0 ? Math.max(10, Math.round((h / maxH) * 100)) : 4;
                  return `<span class="mp-spark-col" title="${esc(d.d)}: ${h.toFixed(1)}h"><i class="${h > 0 ? 'has-val' : ''}" style="height:${pct}%"></i></span>`;
                }).join('')}
              </div>
            </div>`;
          })()
        : '';
      const coursesHtml = mt && Array.isArray(mt.courses) && mt.courses.length
        ? `<div class="mp-courses-list">
            ${mt.courses.slice(0, 5).map((c) => {
              const pct = c.total > 0 ? Math.min(100, Math.round((c.done / c.total) * 100)) : 0;
              const hrsC = ((Number(c.min) || 0) / 60).toFixed(1);
              return `<div class="mp-course-row">
                <div class="mp-course-top">
                  <span><strong>${esc(c.code || c.title)}</strong>${c.code && c.title ? ` <small class="muted">${esc(c.title)}</small>` : ''}</span>
                  <small class="muted">${c.done}/${c.total || '—'} · ${hrsC}h${c.acc ? ` · ${c.acc}%` : ''}</small>
                </div>
                <div class="mp-course-bar"><i style="width:${pct}%"></i></div>
              </div>`;
            }).join('')}
          </div>`
        : '';
      const metricsSectionHtml = !loading
        ? (!metricsPublic && !isSelf)
          ? `<p class="muted mp-private-note">${uiIco('lock', { size: 13 })} Detailed study metrics &amp; live subject are hidden by this member.</p>`
          : mt
            ? `<div class="mp-section mp-metrics-section">
                <div class="mp-section-head">
                  <span class="mp-section-title" style="margin:0">Study Metrics${!metricsPublic && isSelf ? ' (Hidden from others)' : ''}</span>
                  ${isSelf ? `<button type="button" class="mini-tool-btn" id="mp-toggle-metrics-public">${metricsPublic ? `${uiIco('globe', { size: 12 })} Public` : `${uiIco('lock', { size: 12 })} Hidden`}</button>` : ''}
                </div>
                <div class="mp-metric-pills">
                  <span>${uiIco('flame', { size: 13 })} <b>${Number(mt.streakDays) || 0}d</b> streak</span>
                  <span>${uiIco('zap', { size: 13 })} <b>${Number(mt.last7Upi || mt.upi) || 0}</b> UPI</span>
                  <span>${uiIco('clock', { size: 13 })} <b>${Number(mt.last7Hours || 0).toFixed(1)}h</b> / 7d</span>
                  <span>${uiIco('target', { size: 13 })} <b>${Number(mt.beatAiRate) || 0}%</b> Beat AI</span>
                  ${Number(m.completed) >= 5 && Number(m.study_minutes) > 0 ? `<span title="Average active study minutes per completed question"><b>${((Number(m.study_minutes) || 0) / Math.max(1, Number(m.completed))).toFixed(1)}m/Q</b> depth</span>` : ''}
                  ${Number(mt.deepPct) > 0 ? `<span title="Share of attempts on Tier 2–3, written, calculation, coding or worksheet tasks"><b>${Number(mt.deepPct)}%</b> deep tasks</span>` : ''}
                </div>
                ${sparkHtml}
                ${coursesHtml}
              </div>`
            : (isSelf ? `<div class="mp-section-head" style="margin-top:12px"><span class="muted" style="font-size:12px">Study metrics sync automatically when you practice.</span><button type="button" class="mini-tool-btn" id="mp-toggle-metrics-public">${metricsPublic ? `${uiIco('globe', { size: 12 })} Public` : `${uiIco('lock', { size: 12 })} Hidden`}</button></div>` : '')
        : '';

      const footerHtml = signedIn && !isSelf && m.id
        ? `<div class="mp-actions">
            <button type="button" class="primary-btn" id="mp-act-duel">${uiIco('swords', { size: 14 })} Challenge to Duel</button>
            <button type="button" class="ghost-btn" id="mp-act-dm">${uiIco('message', { size: 14 })} Message</button>
            <button type="button" class="ghost-btn mp-act-danger" id="mp-act-block">Block</button>
          </div>`
        : isSelf
          ? '<p class="muted mp-self-note">This is how classmates see your profile card on the leaderboard.</p>'
          : !signedIn
            ? `<div class="mp-actions"><button type="button" class="primary-btn" id="mp-act-signin">Sign in free to Duel &amp; Message →</button></div>`
            : '';

      dlg.innerHTML = `
        <div class="mp-head">
          <div class="mp-identity">
            <div class="lb-avatar-wrap">
              ${avatarHtml(m.nickname, m.avatar, 54)}
              ${isOnline ? `<span class="lb-online-dot ${m.mode === 'break' ? 'is-break' : ''}"></span>` : ''}
            </div>
            <div class="mp-identity-copy">
              <div class="lb-player-line">
                <span class="lb-title-tag ${t.cls}" title="${esc(t.name)}">${esc(t.code)}</span>
                <h2 id="member-profile-title" style="margin:0;font-size:18px">${esc(m.nickname)}</h2>
                ${isSelf ? '<span class="badge good">You</span>' : ''}
              </div>
              <div class="mp-pills-row">
                ${isPublicBadgeVal(m.school) ? `<span class="leaderboard-school-pill">${esc(m.school)}</span>` : ''}
                ${isPublicBadgeVal(m.major) ? `<span class="leaderboard-major-pill" data-no-i18n>${esc(formatMajorDisplay(m.major))}</span>` : ''}
                ${presencePillHtml(m, nowTs)}
              </div>
            </div>
          </div>
          <button type="button" class="mini-tool-btn mp-close-btn" aria-label="Close profile">×</button>
        </div>
        ${m.bio ? `<p class="mp-bio">${esc(m.bio)}</p>` : ''}
        <div class="mp-stat-grid">
          <div class="mp-stat-card">
            <small>Duel ELO</small>
            <strong>${duel.rating}</strong>
            <span>${esc(wdlText)}</span>
          </div>
          <div class="mp-stat-card">
            <small>Completed</small>
            <strong>${Number(m.completed) || 0}</strong>
            <span>${Number(m.attempts) ? `${Number(m.accuracy) || 0}% acc · ${Number(m.attempts)} att` : 'No attempts yet'}</span>
          </div>
          <div class="mp-stat-card">
            <small>Study Hours</small>
            <strong>${hrs}h</strong>
            <span>${esc(t.name)}</span>
          </div>
          <div class="mp-stat-card">
            <small>Breaks</small>
            <strong>${Number(m.break_count) || 0}</strong>
            <span>${avgBreak ? `Avg ${avgBreak}m` : 'No breaks logged'}</span>
          </div>
        </div>
        ${metricsSectionHtml}
        ${h2hHtml}
        ${recentDuelsHtml}
        ${setsHtml}
        ${footerHtml}`;

      dlg.querySelector('.mp-close-btn')?.addEventListener('click', () => dlg.close());
      dlg.querySelector('#mp-toggle-metrics-public')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const nextPublic = !metricsPublic;
        btn.disabled = true;
        try {
          const updated = await request('/profile', { metricsPublic: nextPublic });
          if (updated?.profile && currentProfile) currentProfile = { ...currentProfile, ...updated.profile };
          toast(nextPublic ? 'Study metrics & live subject are now public.' : 'Study metrics & live subject hidden from others.');
          renderBody({ ...m, metricsPublic: nextPublic }, nowTs, false);
        } catch (err) {
          toast(err?.message || 'Could not update privacy setting.');
          btn.disabled = false;
        }
      });
      dlg.querySelector('#mp-act-duel')?.addEventListener('click', () => {
        dlg.close();
        window.StudyDuels?.openChallengeModal?.({ id: m.id, nickname: m.nickname });
      });
      dlg.querySelector('#mp-act-dm')?.addEventListener('click', () => {
        dlg.close();
        if (window.StudyAiTutor?.openChat) {
          window.StudyAiTutor.openChat({ peerId: m.id, peerName: m.nickname });
        } else {
          onJumpDm?.(m.id, m.nickname);
        }
      });
      dlg.querySelector('#mp-act-block')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        if (!window.confirm(`Block ${m.nickname}? They won't be able to message or challenge you.`)) return;
        btn.disabled = true;
        try {
          await request('/block', { profile: m.id, blocked: true });
          dlg.close();
          toast(`Blocked ${m.nickname}.`);
          onBlockChanged?.();
        } catch (err) {
          toast(err?.message || 'Could not block user.');
          btn.disabled = false;
        }
      });
      dlg.querySelector('#mp-act-signin')?.addEventListener('click', () => {
        dlg.close();
        onRequireAuth?.();
      });
      dlg.querySelectorAll('[data-mp-import-set]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const raw = await request('/sets?id=' + encodeURIComponent(btn.dataset.mpImportSet));
            const normalized = window.StudySets?.normalizeSet ? window.StudySets.normalizeSet(raw) : raw;
            window.StudySets?.save?.(normalized);
            btn.innerHTML = `${uiIco('check', { size: 12 })} Saved`;
            toast('Saved under My Study Sets on Home.');
          } catch (err) {
            toast(err?.message || 'Could not save study set.');
            btn.disabled = false;
          }
        });
      });
    };

    renderBody(fallbackRow, Date.now(), true);
    if (!dlg.open) dlg.showModal();

    try {
      let res;
      if (signedIn && (id || nickname)) {
        const qs = id ? `id=${encodeURIComponent(id)}` : `nickname=${encodeURIComponent(nickname)}`;
        res = await request(`/member?${qs}`);
      } else if (nickname) {
        const raw = await fetch(`${api}/member/public?nickname=${encodeURIComponent(nickname)}`);
        if (!raw.ok) throw new Error('Profile unavailable');
        res = await raw.json();
      }
      if (dlg.open && res?.member) {
        renderBody(res.member, Number(res.now) || Date.now(), false);
      } else if (dlg.open && fallbackRow) {
        renderBody(fallbackRow, Date.now(), false);
      }
    } catch (err) {
      if (dlg.open) {
        if (fallbackRow) renderBody(fallbackRow, Date.now(), false);
        else renderBody(null, Date.now(), false, err?.message || 'Could not load profile.');
      }
    }
  }

  function bindMemberTriggers(mount, rows, opts = {}) {
    if (!mount) return;
    const byId = new Map();
    const byNick = new Map();
    for (const r of (rows || [])) {
      if (r?.id) byId.set(String(r.id), r);
      if (r?.nickname) byNick.set(String(r.nickname).toLowerCase(), r);
    }
    const triggerOpen = (el) => {
      const id = el.dataset.openMemberId || '';
      const nick = el.dataset.openMemberNick || '';
      const fallbackRow = (id && byId.get(id)) || (nick && byNick.get(nick.toLowerCase())) || null;
      openMemberProfile({ id, nickname: nick, fallbackRow, ...opts });
    };
    mount.querySelectorAll('[data-open-member-nick]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-challenge-member-id]')) return;
        const inner = e.target.closest('[data-open-member-nick]');
        if (inner && inner !== el) return;
        triggerOpen(el);
      });
      if (el.tagName !== 'BUTTON') {
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            triggerOpen(el);
          }
        });
      }
    });
  }

  function demoCardsHtml(interactive = false) {
    return `
      <div class="community-demo-stack">
        <section class="panel room-hub-panel">
          <div class="row-between" style="margin:0 0 10px;flex-wrap:wrap;gap:8px">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <h2 style="margin:0">Study together &amp; Live Duels</h2>
                <span class="badge gold">Live Beta · Elo Arena</span>
              </div>
              <p class="muted" style="margin:3px 0 0;font-size:13px">Sign in to challenge classmates to 5m Study Duels (Accounting, Economics, Maths, Mixed) or join open 25m/50m/75m Study Pods.</p>
            </div>
          </div>
          <div class="room-open-list">
            <div class="room-open-item is-duel">
              <div class="room-open-info">
                ${avatarHtml('Jonas', '', 28)}
                <div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <strong>Jonas</strong>
                    <span class="lb-title-tag lb-title-fm">FM</span>
                    <small class="muted">1384 Elo</small>
                    <span class="badge">${uiIco('swords', { size: 12 })} Duel · 1/2</span>
                  </div>
                  <small class="muted">Accounting &amp; Finance (EXC 3430) · 5m · 6 Qs</small>
                </div>
              </div>
              <span class="badge">Sign in to accept</span>
            </div>
            <div class="room-open-item is-group">
              <div class="room-open-info">
                ${avatarHtml('Mira', '', 28)}
                <div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                    <strong>Mira</strong>
                    <span class="badge">${uiIco('book', { size: 12 })} Pod · 3/8</span>
                  </div>
                  <small class="muted">50m Study Pod · EXC 3420 Economics</small>
                </div>
              </div>
              <span class="badge">Sign in to join</span>
            </div>
          </div>
        </section>
        ${chessLeaderboardHtml({ rows: DEMO_LEADERBOARD_ROWS, offset: 0, now: Date.now(), isDemo: true, tab: activeBoardTab })}
      </div>`;
  }

  const publicBoardCache = new Map();

  async function fetchPublicLeaderboard(offset = 0, { force = false } = {}) {
    const cleanOffset = Math.max(0, Math.min(1000, Number(offset) || 0));
    const cached = publicBoardCache.get(cleanOffset);
    if (!force && cached && Date.now() - cached.fetchedAt < 15_000) return cached.data;
    try {
      const res = await request('/leaderboard/public?offset=' + cleanOffset, null, '');
      const data = {
        live: true,
        ranks: Array.isArray(res?.ranks) ? res.ranks : [],
        hasMoreRanks: Boolean(res?.hasMoreRanks),
        totalMembers: Number(res?.totalMembers || (res?.ranks?.length || 0)),
        activeNow: Number(res?.activeNow || 0),
        now: Number(res?.now || Date.now()),
      };
      publicBoardCache.set(cleanOffset, { fetchedAt: Date.now(), data });
      return data;
    } catch {
      return {
        live: false,
        ranks: DEMO_LEADERBOARD_ROWS,
        hasMoreRanks: false,
        totalMembers: 0,
        activeNow: 0,
        now: Date.now(),
      };
    }
  }

  async function renderPublicCommunity(root, offset = 0, { forceRefresh = false } = {}) {
    lastCommunityViewState = { kind: 'public', offset };
    const data = await fetchPublicLeaderboard(0, { force: forceRefresh });
    if (token || !root.isConnected) return;
    const isLive = Boolean(data.live);
    let loadedRows = [...(data.ranks || [])];
    let nextOffset = loadedRows.length;
    let hasMore = Boolean(data.hasMoreRanks) && nextOffset <= 1000;
    let totalMembers = Number(data.totalMembers || 0);
    let boardNow = data.now;
    const liveBadges = isLive
      ? `<span class="badge good">Public · Live</span>${totalMembers ? `<span class="badge">${totalMembers} students</span>` : ''}${data.activeNow ? `<span class="badge lb-live-pulse"><span class="live-dot" aria-hidden="true"></span> ${data.activeNow} studying now</span>` : ''}`
      : '<span class="badge">Leaderboard Preview</span>';
    root.innerHTML = `
      <section class="panel community-public-hero" id="community-public-view">
        <div class="community-public-hero-top">
          <div>
            <div class="community-public-badges">${liveBadges}</div>
            <h1 id="community-demo-title" tabindex="-1" style="margin:6px 0 4px">Study-OS Community</h1>
            <p class="muted" style="margin:0;max-width:60ch">${isLive
              ? 'Live university study rankings across Norway. Sign up free to claim your rank, sync progress across devices, and join 1v1 duels &amp; study pods.'
              : 'Explore the Chess-style leaderboard, upcoming ELO arena, and Ed Discussion course forums. Sign up free to appear on the live leaderboard.'}</p>
          </div>
          <div class="row-actions" style="flex-shrink:0">
            <button type="button" class="primary-btn" id="community-join-live">Join leaderboard — Free →</button>
          </div>
        </div>
      </section>
      <div id="community-leaderboard-mount">${chessLeaderboardHtml({
        rows: loadedRows,
        meId: '',
        offset: 0,
        now: boardNow,
        isDemo: !isLive,
        isPublicGuest: true,
        tab: activeBoardTab,
        hasMoreRanks: hasMore,
        totalMembers,
      })}</div>
      <section class="panel room-hub-panel">
        <div class="row-between" style="margin:0 0 8px;flex-wrap:wrap;gap:8px">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h2 style="margin:0">Study Pods, 1v1 Duels &amp; Global Chat</h2>
              <span class="badge gold">Members · 18:00–22:30 Oslo or Break</span>
            </div>
            <p class="muted" style="margin:4px 0 0;font-size:13px">Challenge classmates to 5-minute timed duels, study in 25m/50m/75m pods, or chat during breaks.</p>
          </div>
          <button type="button" class="ghost-btn" id="community-join-rooms">Sign in to join →</button>
        </div>
      </section>
      ${edDiscussionSectionHtml()}`;

    const openAuth = async () => {
      const signedIn = await requireProfile({ allowDemo: true, forcePrompt: true });
      if (!signedIn) return;
      await window.StudyRooms?.restore?.();
      await render(0);
    };
    root.querySelector('#community-join-live')?.addEventListener('click', openAuth);
    root.querySelector('#community-join-rooms')?.addEventListener('click', openAuth);

    const repaintPublicBoard = () => {
      const mount = root.querySelector('#community-leaderboard-mount');
      if (!mount) return;
      mount.innerHTML = chessLeaderboardHtml({
        rows: loadedRows,
        meId: '',
        offset: 0,
        now: boardNow,
        isDemo: !isLive,
        isPublicGuest: true,
        tab: activeBoardTab,
        hasMoreRanks: hasMore,
        totalMembers,
      });
      bindPublicBoard();
    };

    const bindPublicBoard = () => {
      const mount = root.querySelector('#community-leaderboard-mount');
      if (!mount) return;
      mount.querySelectorAll('[data-lb-tab]').forEach((btn) => {
        btn.onclick = () => {
          activeBoardTab = btn.dataset.lbTab || 'overall';
          repaintPublicBoard();
        };
      });
      mount.querySelectorAll('[data-lb-col-sort]').forEach((btn) => {
        btn.onclick = () => {
          const col = btn.dataset.lbColSort || 'overall';
          activeBoardTab = col === 'overall' ? 'overall' : (activeBoardTab === col ? 'overall' : col);
          repaintPublicBoard();
        };
      });
      const refreshBtn = mount.querySelector('#community-stats');
      if (refreshBtn) refreshBtn.onclick = () => renderPublicCommunity(root, 0, { forceRefresh: true });
      const moreBtn = mount.querySelector('#community-ranks-more');
      if (moreBtn) {
        moreBtn.onclick = async () => {
          if (moreBtn.disabled) return;
          moreBtn.disabled = true;
          moreBtn.textContent = 'Loading…';
          try {
            if (nextOffset > 1000) {
              hasMore = false;
              repaintPublicBoard();
              return;
            }
            const nextData = await fetchPublicLeaderboard(nextOffset, { force: forceRefresh });
            if (token || !mount.isConnected) return;
            const merged = mergeUniqueBoardRows(loadedRows, nextData.ranks);
            loadedRows = merged.rows;
            nextOffset += (nextData.ranks || []).length;
            boardNow = nextData.now || boardNow;
            if (nextData.totalMembers) totalMembers = Math.max(totalMembers, Number(nextData.totalMembers) || 0);
            hasMore = Boolean(nextData.hasMoreRanks) && merged.added > 0 && nextOffset <= 1000;
            repaintPublicBoard();
          } catch {
            moreBtn.disabled = false;
            repaintPublicBoard();
          }
        };
      }
      const collapseBtn = mount.querySelector('#community-ranks-collapse');
      if (collapseBtn) {
        collapseBtn.onclick = () => {
          const hadExtra = loadedRows.length > LEADERBOARD_PAGE_SIZE;
          loadedRows = loadedRows.slice(0, LEADERBOARD_PAGE_SIZE);
          nextOffset = loadedRows.length;
          hasMore = hadExtra || hasMore;
          repaintPublicBoard();
          const panel = mount.querySelector('.lb-arena-panel');
          if (panel && panel.getBoundingClientRect().top < 64) {
            panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        };
      }
      if (isLive) {
        bindMemberTriggers(mount, loadedRows, { isPublicGuest: true, onRequireAuth: openAuth });
      }
    };
    bindPublicBoard();
    mountEdDiscussionSection(root);
  }

  function renderDemo(root) {
    renderPublicCommunity(root, 0).catch(() => {});
  }

  function renderLocked(root, me = null) {
    lastCommunityViewState = { kind: 'locked', me };
    const roomRunning = window.StudyRooms?.running();
    root.innerHTML = `
      <section class="panel" id="community-locked" aria-labelledby="community-locked-title">
        <h1 id="community-locked-title">Study community</h1>
        <div class="community-preview-lock">
          <div class="community-preview-blur" inert aria-hidden="true">${demoCardsHtml()}</div>
          <div class="community-break-gate">
            <h2>${roomRunning ? 'Your study room is active' : 'Community pauses during active exercises'}</h2>
            <p>${roomRunning
              ? 'Finish your study room to return to the leaderboard, chat, and messages.'
              : 'Live chat and community stay open whenever you’re on Notes, Home, Metrics, or breaks (and 18:00–22:30 Oslo). Exit your exercise or start a break to open live chat.'}</p>
            ${roomRunning
              ? '<button type="button" class="primary-btn" id="community-return-to-room">Return to study room</button>'
              : '<button type="button" class="primary-btn" id="community-start-break">Start a break</button>'}
          </div>
        </div>
      </section>
      <section class="panel" id="community-shared-inbox" hidden></section>
      ${edDiscussionSectionHtml()}
      ${me ? `<section class="panel">
        <div class="community-identity">
          ${avatarHtml(me.nickname, me.avatar, 48)}
          <div>
            <strong>${esc(tr('Signed in as', 'Logget inn som'))} ${esc(me.nickname)}</strong>${isPublicBadgeVal(me.school) ? ` <span class="leaderboard-school-pill">${esc(me.school)}</span>` : ''}${isPublicBadgeVal(me.major) ? ` <span class="leaderboard-major-pill" data-no-i18n>${esc(formatMajorDisplay(me.major))}</span>` : ''}${me.isAdmin ? ' <span class="badge admin-badge">Admin</span>' : ''}
            ${me.bio ? `<p class="community-bio-sub">${esc(me.bio)}</p>` : ''}
          </div>
        </div>
        ${profileBreakStripHtml(me)}
        ${profileEditorHtml(me)}
        <div class="row-actions" style="margin-top:12px">
          <button type="button" class="ghost-btn" id="community-logout">Sign out</button>
          <button type="button" class="ghost-btn" id="community-delete">Delete my profile</button>
        </div>
      </section>
      ${feedbackPanelHtml()}
      ${adminPanelHtml(me)}
      ${privacyNote}` : ''}`;
    root.querySelector('#community-return-to-room')?.addEventListener('click', () => window.StudyApp.navigate('room'));
    root.querySelector('#community-start-break')?.addEventListener('click', () => {
      workClock.triggerBreak();
      if (canUse()) {
        document.getElementById('break-modal').close();
        root.querySelector('#community-demo-title')?.focus();
      }
    });
    mountEdDiscussionSection(root);
    if (!me) return;
    mountSharedInboxSection(root);
    profileActions(root);
    bindProfileEditor(root, me, () => render());
    bindFeedbackPanel(root);
    bindAdminPanel(root, me);
  }

  function presenceLabel(row, now) {
    if (row.mode === 'break') return 'On break · ' + clockSec(Math.max(0, Math.ceil((row.break_ends_at - now) / 1000)));
    if (row.mode === 'working') return 'Studying · ' + clockSec(Math.min(4500, row.elapsed_seconds + Math.floor((now - row.updated_at) / 1000)));
    if (row.mode === 'paused') return 'Paused · ' + clockSec(row.elapsed_seconds);
    return '—';
  }

  const SEEN_SHARES_KEY = 'study-os-seen-shares-v1';
  let lastSharePollAt = 0;
  let sharePollInFlight = false;
  let sharesEndpointUnavailable = false;
  let activeSharePopupId = '';

  function readSeenShares() {
    try {
      const arr = JSON.parse(localStorage.getItem(SEEN_SHARES_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function markShareSeen(id) {
    if (!id) return;
    const set = readSeenShares();
    set.add(String(id));
    try { localStorage.setItem(SEEN_SHARES_KEY, JSON.stringify([...set].slice(-120))); } catch {}
  }

  function extractPlaylistShare(text) {
    const raw = String(text || '');
    const m = raw.match(/(https?:\/\/[^\s]+[?&]play=[^\s]+|\/\?[^\s]*play=[^\s]+)/i);
    if (!m) return null;
    const url = m[1].replace(/[).,;!?]+$/, '');
    const cleanText = raw.replace(m[1], '').replace(/\n{2,}/g, '\n').trim();
    const isPod = /[?&]join_room=[A-F0-9]{8}\b/i.test(url);
    return { url, cleanText, isPod };
  }

  function roomInviteChipHtml(text) {
    const share = extractPlaylistShare(text);
    if (share) {
      return `<div class="chat-playlist-card">
        <span class="chat-playlist-tag">${uiIco('book', { size: 13 })} ${share.isPod ? 'Study Together + Playlist' : 'Study Playlist'}</span>
        <button type="button" class="primary-btn" style="padding:4px 11px;font-size:12px" data-chat-open-playlist="${esc(share.url)}">${share.isPod ? 'Open & Join Pod →' : 'Open Playlist →'}</button>
      </div>`;
    }
    const m = String(text || '').match(/(?:join_room=|\broom\s+)([A-F0-9]{8})\b/i);
    if (!m) return '';
    const roomCode = m[1].toUpperCase();
    return `<div style="margin-top:6px"><button type="button" class="primary-btn" style="padding:4px 11px;font-size:12px" data-chat-join-room="${esc(roomCode)}">Join Room ${esc(roomCode)} →</button></div>`;
  }

  function displayMessageBody(text) {
    const share = extractPlaylistShare(text);
    return share ? (share.cleanText || 'Shared a Study-OS playlist') : String(text || '');
  }

  function bindChatJoinButtons(container) {
    container?.querySelectorAll('[data-chat-join-room]').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        await window.StudyRooms?.joinByCode?.(btn.dataset.chatJoinRoom);
        if (btn.isConnected) btn.disabled = false;
      };
    });
    container?.querySelectorAll('[data-chat-open-playlist]').forEach((btn) => {
      btn.onclick = async () => {
        const parsed = window.StudyApp?.parseSharedPlaylistUrl?.(btn.dataset.chatOpenPlaylist);
        if (!parsed) {
          toast('Could not open that playlist link.');
          return;
        }
        btn.disabled = true;
        try {
          await window.StudyApp.openSharedPlaylistPrompt(parsed);
        } finally {
          if (btn.isConnected) btn.disabled = false;
        }
      };
    });
  }

  function hideSharePopup() {
    const host = document.getElementById('share-floating-host');
    if (host) {
      host.innerHTML = '';
      host.hidden = true;
    }
    activeSharePopupId = '';
  }

  function showIncomingSharePopup(row) {
    const host = document.getElementById('share-floating-host');
    if (!host || !row?.id) return;
    if (window.StudyRunner?.isInExam?.()) return; // Never interrupt an active exam
    if (activeSharePopupId === row.id && !host.hidden) return;
    const share = extractPlaylistShare(row.message);
    if (!share) return;
    activeSharePopupId = row.id;
    const label = share.cleanText.replace(/^(?:📚\s*)?(?:Shared playlist|Study Together invite)\s*:\s*/i, '') || 'Study-OS Playlist';
    const ageMin = Math.max(0, Math.round((Date.now() - Number(row.createdAt || Date.now())) / 60_000));
    const ageTxt = ageMin < 1 ? 'Just now' : ageMin < 60 ? `${ageMin}m ago` : ageMin < 1440 ? `${Math.round(ageMin / 60)}h ago` : `${Math.round(ageMin / 1440)}d ago`;

    host.innerHTML = `
      <div class="share-live-card" role="status" aria-live="polite">
        <div class="duel-card-top">
          ${avatarHtml(row.senderName, row.senderAvatar, 34)}
          <div class="duel-card-copy">
            <div class="share-card-eyebrow">${uiIco('book', { size: 12 })} ${share.isPod ? 'Study Together Invite' : 'Playlist Shared With You'} · ${esc(ageTxt)}</div>
            <strong>${esc(row.senderName)} sent you a set</strong>
            <small class="muted">${esc(label.slice(0, 110))}</small>
          </div>
          <button type="button" class="mini-tool-btn" id="share-pop-dismiss-x" aria-label="Dismiss" style="align-self:flex-start">×</button>
        </div>
        <div class="duel-card-actions">
          <button type="button" class="primary-btn" id="share-pop-open" style="padding:6px 12px;font-size:12.5px">${share.isPod ? 'Preview & Join Pod →' : 'Preview & Start →'}</button>
          <button type="button" class="ghost-btn" id="share-pop-later" style="padding:6px 11px;font-size:12px">Save in chat</button>
        </div>
      </div>
    `;
    host.hidden = false;

    const dismiss = () => {
      markShareSeen(row.id);
      hideSharePopup();
    };
    host.querySelector('#share-pop-dismiss-x')?.addEventListener('click', dismiss);
    host.querySelector('#share-pop-later')?.addEventListener('click', () => {
      dismiss();
      toast('Saved in Community → Messages.');
    });
    host.querySelector('#share-pop-open')?.addEventListener('click', async () => {
      dismiss();
      const parsed = window.StudyApp?.parseSharedPlaylistUrl?.(share.url);
      if (parsed) await window.StudyApp.openSharedPlaylistPrompt(parsed);
    });
  }

  function inspectIncomingShares(rows) {
    if (!Array.isArray(rows) || !rows.length) return;
    const seen = readSeenShares();
    const cutoff = Date.now() - 7 * 86_400_000;
    const fresh = rows.find((r) =>
      r?.id
      && !seen.has(String(r.id))
      && Number(r.createdAt || 0) >= cutoff
      && extractPlaylistShare(r.message)
    );
    if (fresh) showIncomingSharePopup(fresh);
  }

  const EXAM_BRIEFING_SEEN_KEY = 'study-os-exam-briefing-seen-v1';
  let latestExamBriefing = null;
  let examBriefingShownId = '';
  let latestBriefingBannerChecked = false;

  function readSeenBriefings() {
    try {
      const raw = JSON.parse(localStorage.getItem(EXAM_BRIEFING_SEEN_KEY) || '[]');
      return new Set(Array.isArray(raw) ? raw.map(String) : []);
    } catch { return new Set(); }
  }

  function markBriefingSeenLocal(id) {
    if (!id) return;
    try {
      const s = readSeenBriefings();
      s.add(String(id));
      localStorage.setItem(EXAM_BRIEFING_SEEN_KEY, JSON.stringify([...s].slice(-40)));
    } catch {}
  }

  function isRunnerOrExamActive() {
    return Boolean(
      window.StudyRunner?.isInExam?.()
      || document.body.classList.contains('in-runner')
      || document.getElementById('study-tour-overlay')?.classList.contains('is-visible')
    );
  }

  function ensureExamBriefingReopenChip(briefing) {
    if (!briefing?.id || !briefing?.data || briefing.data.kind === 'nudge') return;
    if (briefing.expiresAt && Number(briefing.expiresAt) > 0 && Date.now() > Number(briefing.expiresAt)) return;
    const d = briefing.data;
    const examCode = d.examCode || briefing.examCode || 'Exam';
    const drillIds = Array.isArray(d.drillQuestionIds) ? d.drillQuestionIds.filter(Boolean) : [];
    const gapsCount = Array.isArray(d.gaps) ? d.gaps.length : 0;

    // 1. Primary persistent bar inside #view-home (works on Desktop, Web & Mobile, survives renderHome!)
    const bar = document.getElementById('exam-briefing-home-bar');
    if (bar) {
      bar.hidden = false;
      const summaryCopy = d.barSummary
        || (gapsCount
          ? `${gapsCount} priority gap${gapsCount === 1 ? '' : 's'} & exam-day traps tailored to your history`
          : 'High-yield traps, look-alike pairs & exam-day rules');
      bar.innerHTML = `
        <div class="eb-home-bar-copy">
          <span class="briefing-live-dot" aria-hidden="true"></span>
          <span class="badge good">${esc(examCode)} Briefing</span>
          <span class="eb-home-bar-text"><strong>${esc(d.barTitle || 'Pre-Exam Debrief Ready')}</strong> — ${esc(summaryCopy)}</span>
        </div>
        <div class="eb-home-bar-actions">
          <button type="button" class="primary-btn eb-home-bar-btn" id="eb-home-open-btn">Open Debrief</button>
          ${drillIds.length ? `<button type="button" class="ghost-btn eb-home-bar-btn" id="eb-home-drill-btn">Drill ${drillIds.length} Gaps →</button>` : ''}
        </div>`;
      bar.querySelector('#eb-home-open-btn')?.addEventListener('click', () => {
        openExamBriefingDialog(latestExamBriefing, { manual: true });
      });
      bar.querySelector('#eb-home-drill-btn')?.addEventListener('click', async () => {
        if (window.StudyApp?.launchSharedPlaylist && drillIds.length) {
          await window.StudyApp.launchSharedPlaylist({
            courseId: d.courseId || briefing.courseId || 'ob-2537',
            mode: 'practice',
            questionIds: drillIds,
            title: `${examCode} Gap Drill`,
          });
        }
      });
      return;
    }

    // Fallback chip if bar container is absent
    const host = document.querySelector('#view-home .home-hero-actions') || document.querySelector('#view-home .home-hero');
    if (!host) return;
    let btn = document.getElementById('btn-home-exam-briefing');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-home-exam-briefing';
      btn.className = 'ghost-btn exam-briefing-reopen-btn';
      btn.innerHTML = `<span class="briefing-live-dot" aria-hidden="true"></span><span>${esc(examCode)} Briefing</span>`;
      btn.addEventListener('click', () => openExamBriefingDialog(latestExamBriefing, { manual: true }));
      host.appendChild(btn);
    }
  }

  function openExamBriefingDialog(briefing, { manual = false } = {}) {
    if (!briefing?.id || !briefing?.data) return;
    if (!manual && isRunnerOrExamActive()) return; // Never interrupt active exam or practice run
    const d = briefing.data;
    const isNudge = d.kind === 'nudge';
    if (!isNudge) {
      latestExamBriefing = briefing;
      ensureExamBriefingReopenChip(briefing);
    }

    const stats = d.stats || {};
    let dlg = document.getElementById('exam-briefing-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'exam-briefing-dialog';
      dlg.className = 'exam-briefing-sheet';
      dlg.setAttribute('closedby', 'any');
      dlg.setAttribute('aria-labelledby', 'exam-briefing-title');
      document.body.appendChild(dlg);
      if (!('closedBy' in HTMLDialogElement.prototype)) {
        const outside = (e) => {
          const r = dlg.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        dlg.addEventListener('pointerdown', (e) => { pressedOutside = outside(e); });
        dlg.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e)) dlg.close(); });
      }
    }

    const dismissBriefing = (syncServer = true) => {
      markBriefingSeenLocal(briefing.id);
      if (syncServer && api && token) {
        request('/briefings/dismiss', { id: briefing.id }).catch(() => {});
      }
    };

    if (isNudge) {
      const safeImg = typeof d.imageUrl === 'string' && /^(?:https:\/\/|\.\/|data:image\/svg\+xml;)/i.test(d.imageUrl.trim())
        ? d.imageUrl.trim()
        : '';
      dlg.innerHTML = `
        <div class="eb-nudge-card">
          ${safeImg
            ? `<img class="eb-nudge-img" src="${esc(safeImg)}" alt="">`
            : `<div class="eb-nudge-emoji" aria-hidden="true">${esc(d.emoji || '👀')}</div>`}
          <h2 id="exam-briefing-title" style="margin:0;font-size:20px;line-height:1.25">${esc(d.headline || briefing.title || 'Quick Study-OS Note')}</h2>
          <p class="eb-nudge-msg">${esc(d.message || '')}</p>
          ${d.fromLabel ? `<span class="eb-nudge-from">— ${esc(d.fromLabel)}</span>` : ''}
          <div style="margin-top:4px">
            <button type="button" class="primary-btn" id="eb-done-btn">${esc(d.buttonLabel || 'Got it!')}</button>
          </div>
        </div>
      `;
      const closeAndAck = () => {
        dismissBriefing(true);
        if (dlg.open) dlg.close();
      };
      dlg.querySelector('#eb-done-btn')?.addEventListener('click', closeAndAck);
      dlg.addEventListener('cancel', () => dismissBriefing(true), { once: true });
      examBriefingShownId = briefing.id;
      if (!dlg.open) dlg.showModal();
      return;
    }

    const gaps = Array.isArray(d.gaps) ? d.gaps : [];
    const models = Array.isArray(d.modelAnswers) ? d.modelAnswers : [];
    const cheat = Array.isArray(d.cheatSheet) ? d.cheatSheet : [];
    const solid = Array.isArray(d.solidTopics) ? d.solidTopics : [];
    const drillIds = Array.isArray(d.drillQuestionIds) ? d.drillQuestionIds.filter(Boolean) : [];
    const doneCount = Number(stats.courseDone ?? stats.econDone ?? 0);
    const revisitCount = Number(stats.courseRevisit ?? stats.econRevisit ?? 0);
    const topicsCovered = Number(stats.topicsCovered || 0);
    const topicsTotal = Number(stats.topicsTotal || 9);
    const topicLabel = d.topicLabel || 'Topic';
    const topicShort = d.topicShort || 'T';
    const cueLabel = d.cueLabel || 'Key formula:';
    const sec1Title = d.section1Title || '1. What You’re Missing or Weak On';
    const sec1Sub = d.section1Sub || 'Ranked by exam weight & your history';
    const sec2Title = d.section2Title || '2. Full-Mark Written Answer Blueprints (For Your Gaps)';
    const sec2Sub = d.section2Sub || 'Include these exact points & terms for 100%';
    const sec3Title = d.section3Title || '3. Final Must-Remember Formulas & Rules';
    const sec3Sub = d.section3Sub || 'Quick last-minute scan';
    const modelPromptLabel = d.modelPromptLabel || 'Exam-style prompt:';
    const modelTrapLabel = d.modelTrapLabel || 'Avoid losing marks:';
    const refBtnLabel = d.refButtonLabel || 'Open Formula Sheet';
    const examRules = d.examRules && typeof d.examRules === 'object' ? d.examRules : null;
    const rulesPills = Array.isArray(examRules?.pills) ? examRules.pills : [];

    const rulesStripHtml = examRules ? `
      <div class="eb-rules-strip" role="note" aria-label="Exam-day rules">
        <div class="eb-rules-top">
          <strong>${esc(examRules.headline || 'Exam-Day Rules')}</strong>
          ${rulesPills.length ? `<div class="eb-rules-pills">${rulesPills.map((p) => `<span class="eb-rule-pill">${esc(p)}</span>`).join('')}</div>` : ''}
        </div>
        ${examRules.warning ? `<div class="eb-rules-warn">${esc(examRules.warning)}</div>` : ''}
      </div>` : '';

    const gapBadgeCls = (k) => (k === 'fix_first' ? 'eb-badge-danger' : k === 'untouched' ? 'eb-badge-warn' : 'eb-badge-info');

    dlg.innerHTML = `
      <header class="eb-head">
        <div class="eb-head-copy">
          <div class="eb-eyebrow-row">
            <span class="badge good">${esc(d.examCode || briefing.examCode || 'Exam')} · ${doneCount > 0 ? 'Tailored For You' : 'Exam Survival Briefing'}</span>
            <span class="eb-stat-pill">${doneCount} done · ${topicsCovered}/${topicsTotal} ${esc(topicLabel.toLowerCase())}s${revisitCount ? ` · ${revisitCount} revisit` : ''}</span>
          </div>
          <h2 id="exam-briefing-title">${esc(d.headline || briefing.title || 'Personal Pre-Exam Briefing')}</h2>
          <p class="muted eb-subtitle">${esc(d.subtitle || '')}</p>
        </div>
        <button type="button" class="runner-icon-btn eb-close-btn" id="eb-close-x" aria-label="Close briefing">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </header>
      <div class="eb-body">
        ${rulesStripHtml}
        <section class="eb-section">
          <div class="eb-sec-head">
            <h3>${esc(sec1Title)}</h3>
            <span class="muted">${esc(sec1Sub)}</span>
          </div>
          <div class="eb-gap-list">
            ${gaps.map((g) => `
              <article class="eb-gap-card eb-gap-${esc(g.gapKind || 'thin')}">
                <div class="eb-gap-top">
                  <strong>${esc(topicLabel)} ${esc(g.number)} · ${esc(g.title)}</strong>
                  <span class="eb-badge ${gapBadgeCls(g.gapKind)}">${esc(g.badge)}</span>
                </div>
                <p class="eb-gap-reason">${esc(g.reason)}</p>
                ${Array.isArray(g.missedTitles) && g.missedTitles.length ? `<div class="eb-missed-row"><span class="muted">Recent revisit Qs:</span> ${g.missedTitles.map((t) => `<span class="eb-missed-chip">${esc(t)}</span>`).join('')}</div>` : ''}
                ${g.formula ? `<div class="eb-formula-line"><b>${esc(cueLabel)}</b> <span>${esc(g.formula)}</span></div>` : ''}
                ${g.keyRule ? `<p class="eb-rule-line">${esc(g.keyRule)}</p>` : ''}
                ${g.trap ? `<div class="eb-trap-line"><b>Exam trap:</b> ${esc(g.trap)}</div>` : ''}
              </article>
            `).join('')}
          </div>
          ${solid.length ? `<div class="eb-solid-strip"><b>Already solid:</b> ${solid.map((s) => `<span class="eb-solid-chip">✓ ${esc(s)}</span>`).join('')}</div>` : ''}
        </section>

        <section class="eb-section">
          <div class="eb-sec-head">
            <h3>${esc(sec2Title)}</h3>
            <span class="muted">${esc(sec2Sub)}</span>
          </div>
          <div class="eb-model-list">
            ${models.map((m, idx) => `
              <details class="eb-model-card" ${idx < 2 ? 'open' : ''}>
                <summary class="eb-model-sum">
                  <span class="eb-model-k">${esc(topicShort)}${esc(m.topicNumber)} · ${esc(m.topicTitle)}</span>
                  <span class="eb-model-tag">${esc(m.tag || 'Full-mark model')}</span>
                </summary>
                <div class="eb-model-inner">
                  <p class="eb-model-q"><strong>${esc(modelPromptLabel)}</strong> ${esc(m.question)}</p>
                  <ol class="eb-model-pts">
                    ${(Array.isArray(m.points) ? m.points : []).map((pt) => `<li>${esc(pt)}</li>`).join('')}
                  </ol>
                  ${m.trap ? `<div class="eb-trap-line"><b>${esc(modelTrapLabel)}</b> ${esc(m.trap)}</div>` : ''}
                </div>
              </details>
            `).join('')}
          </div>
        </section>

        ${cheat.length ? `
          <section class="eb-section">
            <div class="eb-sec-head">
              <h3>${esc(sec3Title)}</h3>
              <span class="muted">${esc(sec3Sub)}</span>
            </div>
            <div class="eb-cheat-grid">
              ${cheat.map((c) => `
                <div class="eb-cheat-item">
                  <strong>${esc(c.topic)}</strong>
                  <div class="eb-cheat-formula">${esc(c.formula)}</div>
                  <small class="muted">${esc(c.trap)}</small>
                </div>
              `).join('')}
            </div>
          </section>
        ` : ''}
      </div>
      <footer class="eb-foot">
        <div class="eb-foot-left">
          ${drillIds.length ? `<button type="button" class="primary-btn" id="eb-drill-btn">Drill My Gaps (${drillIds.length} Qs) →</button>` : ''}
          ${d.refFile ? `<button type="button" class="ghost-btn" id="eb-notes-btn">${esc(refBtnLabel)}</button>` : ''}
        </div>
        <button type="button" class="ghost-btn" id="eb-done-btn">Got it — Good luck!</button>
      </footer>
    `;

    const closeAndAck = () => {
      dismissBriefing(true);
      if (dlg.open) dlg.close();
    };
    dlg.querySelector('#eb-close-x')?.addEventListener('click', closeAndAck);
    dlg.querySelector('#eb-done-btn')?.addEventListener('click', closeAndAck);
    dlg.addEventListener('cancel', () => dismissBriefing(true), { once: true });

    dlg.querySelector('#eb-notes-btn')?.addEventListener('click', () => {
      closeAndAck();
      if (window.StudyApp?.navigate && d.refFile) {
        window.StudyApp.navigate('references', { refFile: d.refFile, heading: d.refHeading || '' });
      } else {
        const notesBtn = document.querySelector('.tab-btn[data-nav="references"]');
        if (notesBtn) notesBtn.click();
      }
    });

    dlg.querySelector('#eb-drill-btn')?.addEventListener('click', async () => {
      closeAndAck();
      if (window.StudyApp?.launchSharedPlaylist && drillIds.length) {
        await window.StudyApp.launchSharedPlaylist({
          courseId: d.courseId || briefing.courseId || 'ob-2537',
          mode: 'practice',
          questionIds: drillIds,
          title: `${d.examCode || briefing.examCode || 'Exam'} Gap Drill`,
        });
      }
    });

    examBriefingShownId = briefing.id;
    if (!dlg.open) dlg.showModal();
  }

  function inspectIncomingBriefing(briefing) {
    if (!briefing?.id || !briefing?.data) return;
    if (briefing.data.kind !== 'nudge') {
      latestExamBriefing = briefing;
      ensureExamBriefingReopenChip(briefing);
    }
    if (examBriefingShownId === briefing.id) return;
    if (readSeenBriefings().has(String(briefing.id))) return;
    if (isRunnerOrExamActive()) return;
    // Let initial UI settle cleanly before presenting modal
    setTimeout(() => {
      if (examBriefingShownId === briefing.id || readSeenBriefings().has(String(briefing.id))) return;
      if (isRunnerOrExamActive()) return;
      openExamBriefingDialog(briefing);
    }, 650);
  }

  async function pollSharesNow() {
    if (!api || !token || sharePollInFlight || sharesEndpointUnavailable) return null;
    sharePollInFlight = true;
    lastSharePollAt = Date.now();
    try {
      const res = await request('/shares');
      if (res && Array.isArray(res.incoming)) {
        inspectIncomingShares(res.incoming);
      }
      if (res && res.briefing) {
        inspectIncomingBriefing(res.briefing);
      } else if (!latestBriefingBannerChecked && !latestExamBriefing) {
        latestBriefingBannerChecked = true;
        // Silently restore persistent Home reopen bar if user dismissed modal earlier today
        request('/briefings/latest').then((bRes) => {
          if (bRes?.briefing?.data && bRes.briefing.data.kind !== 'nudge') {
            latestExamBriefing = bRes.briefing;
            ensureExamBriefingReopenChip(bRes.briefing);
          }
        }).catch(() => {});
      }
      return res;
    } catch (err) {
      if (err?.status === 404) sharesEndpointUnavailable = true;
      return null;
    } finally {
      sharePollInFlight = false;
    }
  }

  async function mountSharedInboxSection(root) {
    const el = root?.querySelector('#community-shared-inbox');
    if (!el || !api || !token) return;
    const res = await pollSharesNow();
    if (!el.isConnected || !res?.recent?.length) return;
    const myId = currentProfile?.id || '';
    el.hidden = false;
    el.innerHTML = `
      <div class="row-between" style="margin-bottom:8px">
        <h2 style="margin:0;font-size:16px">Shared Playlists &amp; Study Invites</h2>
        <span class="badge">${res.recent.length} saved</span>
      </div>
      <ul class="community-messages">${res.recent.slice(0, 12).map((row) => {
        const isOut = myId && row.sender === myId;
        const peerName = isOut ? row.recipientName : row.senderName;
        const peerAvatar = isOut ? row.recipientAvatar : row.senderAvatar;
        return `<li>
          <div class="row-between"><span class="community-member-inline">${avatarHtml(peerName, peerAvatar, 22)}<strong>${isOut ? 'To ' + esc(row.recipientName) : 'From ' + esc(row.senderName)}</strong></span>
          <small>${esc(new Date(row.createdAt).toLocaleString())}</small></div>
          <p>${esc(displayMessageBody(row.message))}</p>${roomInviteChipHtml(row.message)}
        </li>`;
      }).join('')}</ul>`;
    bindChatJoinButtons(el);
  }

  async function listClassmates() {
    if (!api || !token) return [];
    const res = await duelRequest('/opponents');
    return Array.isArray(res?.opponents) ? res.opponents : [];
  }

  async function sendPlaylistToMember({ recipientId, title, url, note = '' }) {
    if (!api || !token) return { ok: false, error: 'Sign in first to send directly to a classmate.' };
    try {
      const res = await request('/shares', {
        recipient: recipientId,
        title: String(title || 'Shared Playlist').slice(0, 100),
        url: String(url || '').slice(0, 900),
        note: String(note || '').slice(0, 180),
      });
      return { ok: true, id: res?.id, recipientName: res?.recipientName || '', via: 'shares' };
    } catch (err) {
      // Fallback to /message if the Worker hasn't been redeployed with /shares yet
      if (err?.status === 404) {
        const prefix = /[?&]join_room=[A-F0-9]{8}\b/i.test(url) ? 'Study Together invite' : 'Shared playlist';
        const msg = `${prefix}: ${String(title || 'Playlist').slice(0, 90)}${note ? ` — “${String(note).slice(0, 140)}”` : ''}\n${url}`;
        try {
          await request('/message', { recipient: recipientId, message: msg.slice(0, 1500) });
          return { ok: true, via: 'message' };
        } catch (err2) {
          return { ok: false, fallbackCopy: err2?.status === 423, error: err2?.message || 'Could not send message right now.' };
        }
      }
      return { ok: false, error: err?.message || 'Could not send playlist.' };
    }
  }

  async function refreshChat(root) {
    const list = root.querySelector('#community-chat-list');
    if (chatLoading || !list || !canUse()) return;
    chatLoading = true;
    lastChatAt = Date.now();
    try {
      const { messages } = await request('/chat');
      if (list.isConnected) {
        list.innerHTML = messages.map((message) => `
          <li><div class="row-between"><span class="community-member-inline">${avatarHtml(message.nickname, message.avatar, 24)}<strong>${esc(message.nickname)}</strong></span>
            <small>${esc(new Date(message.createdAt).toLocaleString())}</small></div>
            <p>${esc(displayMessageBody(message.message))}</p>${roomInviteChipHtml(message.message)}</li>`).join('') || '<li>No messages yet.</li>';
        bindChatJoinButtons(list);
      }
    } finally {
      chatLoading = false;
    }
  }

  async function renderStudySets(root, me) {
    const panel = root.querySelector('#community-study-sets');
    const { sets } = await request('/sets');
    if (!panel.isConnected) return;
    panel.innerHTML = `
      <p>Create a Study Set on Home with Gemini 4 Hydrogen or your own AI, then share it here or send a direct link to classmates. Practice on custom sets earns no leaderboard or Elo points.</p>
      <p id="community-set-status" role="status"></p>
      <ul class="community-messages">${sets.map((set) => `
        <li><div class="community-member-inline">${avatarHtml(set.nickname, set.avatar, 22)}<strong>${esc(set.title)}</strong> <small>${set.card_count} Qs · ${esc(set.nickname)}</small></div>
          <div class="row-actions">
            <button type="button" class="primary-btn" style="padding:5px 11px;font-size:12.5px" data-practice-community-set="${esc(set.id)}">Practice →</button>
            <button type="button" class="ghost-btn" data-save-community-set="${esc(set.id)}">Save to my sets</button>
            ${set.owner === me.id ? `<button type="button" class="ghost-btn" data-remove-community-set="${esc(set.id)}">Remove from Community</button>` : ''}
          </div></li>`).join('') || '<li>No shared sets yet.</li>'}</ul>`;
    const status = panel.querySelector('#community-set-status');
    for (const button of panel.querySelectorAll('[data-practice-community-set], [data-save-community-set], [data-remove-community-set]')) {
      button.onclick = async () => {
        button.disabled = true;
        try {
          if (button.dataset.practiceCommunitySet) {
            const raw = await request('/sets?id=' + encodeURIComponent(button.dataset.practiceCommunitySet));
            const normalized = window.StudySets.normalizeSet ? window.StudySets.normalizeSet(raw) : raw;
            window.StudySets.save(normalized);
            window.StudySets.launchSet(normalized);
          } else if (button.dataset.saveCommunitySet) {
            const raw = await request('/sets?id=' + encodeURIComponent(button.dataset.saveCommunitySet));
            const normalized = window.StudySets.normalizeSet ? window.StudySets.normalizeSet(raw) : raw;
            window.StudySets.save(normalized);
            toast('Saved under My Study Sets on Home.');
          } else {
            await request('/sets', { action: 'remove', id: button.dataset.removeCommunitySet });
            await renderStudySets(root, me);
          }
        } catch (error) {
          status.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      };
    }
  }

  // ---------------------------------------------------------------------------
  // ED DISCUSSION HUB (Accessible inside Community even during focus blocks)
  // ---------------------------------------------------------------------------
  const LOCAL_ED_LINKS_KEY = 'study-os-ed-links-v1';
  let cachedApprovedCourses = null;
  let cachedApprovedAt = 0;

  function loadLocalEdLinks() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LOCAL_ED_LINKS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLocalEdLinks(list) {
    try {
      localStorage.setItem(LOCAL_ED_LINKS_KEY, JSON.stringify((list || []).slice(0, 30)));
    } catch {}
  }

  function parseEdCourseInput(rawUrl) {
    const val = String(rawUrl || '').trim();
    if (!val) return null;
    const candidate = /^https?:\/\//i.test(val) ? val : `https://${val}`;
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      const host = u.hostname.toLowerCase();
      if (!/^(?:(?:eu|us|au)\.)?edstem\.org$/.test(host)) return null;
      const pathMatch = u.pathname.match(/^(?:\/(eu|us|au))?\/courses\/([1-9][0-9]{0,19})(?:\/|$)/i);
      if (!pathMatch) return null;
      const pathRegion = (pathMatch[1] || '').toLowerCase();
      const edHost = host === 'edstem.org' && pathRegion ? `${pathRegion}.edstem.org` : host;
      return { edHost, edCourseId: pathMatch[2] };
    } catch {
      return null;
    }
  }

  function edDiscussionSectionHtml() {
    return `
      <section class="panel ed-hub-panel" id="community-ed-section" aria-labelledby="community-ed-title">
        <div class="row-between ed-hub-header">
          <div>
            <div class="ed-hub-title-row">
              <h2 id="community-ed-title" style="margin:0">Ed Discussion</h2>
              <span class="badge" id="ed-hub-count-badge">Loading…</span>
            </div>
            <p class="muted" style="margin:4px 0 0">Jump straight into synced course Q&amp;A forums, browse Ed categories, ask questions, or turn discussion topics into practice sets. Always open during focus blocks.</p>
          </div>
          <div class="row-actions" style="gap:7px">
            <button type="button" class="primary-btn" id="ed-hub-sync-btn">Sync Ed Discussion</button>
            <a class="ghost-btn" id="ed-hub-open-portal" href="https://eu.edstem.org/" target="_blank" rel="noopener">Open Ed ↗</a>
          </div>
        </div>
        <div class="ed-hub-controls" id="ed-hub-controls" hidden>
          <input type="search" id="ed-hub-search" class="ed-hub-search" placeholder="Filter by course code, name, school, or Ed topic…" aria-label="Filter Ed Discussion courses" />
          <div class="ed-hub-filter-pills" id="ed-hub-school-pills"></div>
        </div>
        <div id="community-ed-feed"></div>
        <div class="ed-course-grid" id="community-ed-grid">
          <p class="muted" style="margin:6px 0">Loading synced Ed Discussion course forums…</p>
        </div>
        <details class="ed-pin-details" id="ed-hub-pin-details">
          <summary>+ Pin an Ed Discussion course link (EU / US / AU)</summary>
          <form class="ed-pin-form" id="ed-hub-pin-form">
            <label class="field-label">
              Ed Discussion course URL
              <input type="url" name="url" placeholder="https://eu.edstem.org/courses/3304" required />
            </label>
            <div class="ed-pin-row">
              <label class="field-label">
                Course code (optional)
                <input type="text" name="code" placeholder="e.g. EXC 3420" maxlength="24" />
              </label>
              <label class="field-label">
                Course name (optional)
                <input type="text" name="title" placeholder="e.g. Economics I" maxlength="120" />
              </label>
            </div>
            <div class="row-actions" style="gap:8px;margin-top:6px">
              <button type="submit" class="primary-btn">Pin Course</button>
              <span class="muted" id="ed-hub-pin-status" role="status"></span>
            </div>
          </form>
        </details>
      </section>`;
  }

  async function loadApprovedCoursesCached() {
    if (!api) return [];
    if (cachedApprovedCourses && Date.now() - cachedApprovedAt < 60_000) {
      return cachedApprovedCourses;
    }
    try {
      const list = await approvedCourses();
      cachedApprovedCourses = Array.isArray(list) ? list : [];
      cachedApprovedAt = Date.now();
      return cachedApprovedCourses;
    } catch {
      return cachedApprovedCourses || [];
    }
  }

  async function mountEdDiscussionSection(root) {
    const section = root?.querySelector('#community-ed-section');
    if (!section) return;
    const grid = section.querySelector('#community-ed-grid');
    const feedEl = section.querySelector('#community-ed-feed');
    const badge = section.querySelector('#ed-hub-count-badge');

    const paintEdFeed = () => {
      if (!feedEl || !window.StudyApp?.renderEdFeedInto) return;
      const snap = window.StudyApp?.getEdSnapshot?.();
      const hasLinkedCourses = Array.isArray(snap?.courses) && snap.courses.length > 0;
      window.StudyApp.renderEdFeedInto(feedEl, {
        limit: 8,
        title: 'Recent Ed Discussion posts',
        emptyHint: hasLinkedCourses
          ? 'Ed courses are linked, but no recent posts were returned on the last sync (extension thread fetch on eu.edstem.org requires an active course session — open a course on Ed and re-sync, or click Open Forum ↗ below).'
          : '',
      });
    };
    paintEdFeed();
    if (token && window.StudyApp?.syncCloudProgress) {
      window.StudyApp.syncCloudProgress().then(() => paintEdFeed()).catch(() => {});
    }
    const controls = section.querySelector('#ed-hub-controls');
    const searchEl = section.querySelector('#ed-hub-search');
    const schoolPills = section.querySelector('#ed-hub-school-pills');
    const portalLink = section.querySelector('#ed-hub-open-portal');
    const pinForm = section.querySelector('#ed-hub-pin-form');
    const pinStatus = section.querySelector('#ed-hub-pin-status');

    section.querySelector('#ed-hub-sync-btn')?.addEventListener('click', () => {
      if (window.StudyApp?.openBiSyncHub) window.StudyApp.openBiSyncHub();
      else toast('Install & open the Study-OS Sync extension on your Ed Discussion tab.');
    });

    let activeSchool = 'all';
    let query = '';
    const catalog = window.StudyApp?.getCatalog?.() || [];
    const catalogByCode = new Map();
    for (const c of catalog) {
      const norm = String(c.code || '').toUpperCase().replace(/[\s-]+/g, '');
      if (norm) catalogByCode.set(norm, c);
    }

    const userSchool = (currentProfile?.school || readLocalSchool().school || '').trim();

    let remoteEdCourses = [];
    const buildMergedList = () => {
      const merged = [];
      const seen = new Set();
      for (const local of loadLocalEdLinks()) {
        const key = `${local.edHost}:${local.edCourseId}`;
        if (!local.edCourseId || seen.has(key)) continue;
        seen.add(key);
        merged.push({ ...local, pinned: true });
      }
      for (const c of remoteEdCourses) {
        if (!/^[1-9][0-9]{0,19}$/.test(String(c.edCourseId || ''))) continue;
        const edHost = /^(?:(?:eu|us|au)\.)?edstem\.org$/.test(c.edHost || '') ? c.edHost : 'eu.edstem.org';
        const key = `${edHost}:${c.edCourseId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push({
          code: c.code || '',
          title: c.title || `Ed Course #${c.edCourseId}`,
          school: c.school || '',
          edCourseId: String(c.edCourseId),
          edHost,
          topics: Array.isArray(c.topics) ? c.topics : [],
          contributorCount: Number(c.contributorCount || 1),
          lastSeenAt: Number(c.lastSeenAt || 0),
          verified: Boolean(c.verified),
          pinned: false,
        });
      }
      return merged;
    };

    const paintGrid = () => {
      if (!section.isConnected) return;
      const all = buildMergedList();
      if (portalLink && all.length) {
        portalLink.href = `https://${all[0].edHost}/`;
      }
      if (badge) {
        badge.textContent = all.length
          ? `${all.length} linked forum${all.length === 1 ? '' : 's'}`
          : 'Not synced yet';
        badge.classList.toggle('live', all.length > 0);
      }

      const schools = [...new Set(all.map((c) => c.school).filter(Boolean))];
      if (controls) controls.hidden = all.length < 2;
      if (schoolPills) {
        if (schools.length > 1) {
          schoolPills.innerHTML = [
            `<button type="button" class="ed-filter-pill ${activeSchool === 'all' ? 'active' : ''}" data-ed-school="all">All schools</button>`,
            ...schools.map((s) => `<button type="button" class="ed-filter-pill ${activeSchool === s ? 'active' : ''}" data-ed-school="${esc(s)}">${esc(s)}</button>`),
          ].join('');
          schoolPills.querySelectorAll('[data-ed-school]').forEach((btn) => {
            btn.onclick = () => {
              activeSchool = btn.dataset.edSchool || 'all';
              paintGrid();
            };
          });
        } else {
          schoolPills.innerHTML = '';
        }
      }

      const qNorm = query.trim().toLowerCase();
      const filtered = all.filter((c) => {
        if (activeSchool !== 'all' && c.school !== activeSchool) return false;
        if (!qNorm) return true;
        const hay = `${c.code} ${c.title} ${c.school} ${(c.topics || []).join(' ')}`.toLowerCase();
        return hay.includes(qNorm);
      });

      if (!all.length) {
        grid.innerHTML = `
          <div class="ed-empty-card">
            <strong>No Ed Discussion courses linked yet</strong>
            <p class="muted">Open your signed-in Ed Discussion tab (<code>eu.edstem.org</code>, <code>us.edstem.org</code>, or <code>au.edstem.org</code>) and click <strong>Sync Ed Discussion</strong> with the Study-OS extension — or pin any Ed course URL below.</p>
          </div>`;
        return;
      }

      if (!filtered.length) {
        grid.innerHTML = `<p class="muted" style="margin:6px 0">No Ed Discussion forums match “${esc(query)}”.</p>`;
        return;
      }

      grid.innerHTML = filtered.map((c, idx) => {
        const normCode = String(c.code || '').toUpperCase().replace(/[\s-]+/g, '');
        const matchedLocal = normCode ? catalogByCode.get(normCode) : null;
        const topics = Array.isArray(c.topics) ? c.topics : [];
        const topicsHtml = topics.length
          ? `<div class="community-course-topics">${topics.slice(0, 6).map((t) => `<span class="topic-mini-chip">${esc(t)}</span>`).join('')}${topics.length > 6 ? `<span class="topic-mini-chip">+${topics.length - 6}</span>` : ''}</div>`
          : '';
        const forumUrl = `https://${c.edHost}/courses/${c.edCourseId}/discussion/`;
        const askUrl = `https://${c.edHost}/courses/${c.edCourseId}/discussion/new`;
        return `
          <article class="ed-course-card">
            <div class="ed-course-top">
              <div class="row-actions" style="gap:6px;flex-wrap:wrap">
                <span class="course-code-pill">${esc(c.code || `Ed #${c.edCourseId}`)}</span>
                ${c.school ? `<span class="course-school-pill">${esc(c.school)}</span>` : ''}
              </div>
              <span class="badge ${c.verified ? 'good' : ''}">${c.pinned ? 'Pinned' : c.verified ? 'Verified' : 'Synced'}</span>
            </div>
            <h3 class="ed-course-title">${esc(c.title)}</h3>
            <p class="muted ed-course-meta">${esc(c.edHost)}${!c.pinned ? ` · ${c.contributorCount} student${c.contributorCount === 1 ? '' : 's'} synced${(() => { const a = window.StudyUI?.formatSyncAge?.(c.lastSeenAt); return a ? ` · <span class="course-sync-age" title="${esc(a.full)}">${esc(a.short)}</span>` : ''; })()}` : ''}${topics.length ? ` · ${topics.length} categor${topics.length === 1 ? 'y' : 'ies'}` : ''}</p>
            ${topicsHtml}
            <div class="ed-course-actions">
              <a class="primary-btn" href="${esc(forumUrl)}" target="_blank" rel="noopener">Open Forum ↗</a>
              <a class="ghost-btn" href="${esc(askUrl)}" target="_blank" rel="noopener">Ask Question ↗</a>
              ${matchedLocal ? `<button type="button" class="ghost-btn" data-ed-practice="${esc(matchedLocal.courseId)}">Practice →</button>` : ''}
              <button type="button" class="ghost-btn" data-ed-ai-set="${idx}">Study Set</button>
              ${c.pinned ? `<button type="button" class="ghost-btn" data-ed-unpin="${esc(c.edHost + ':' + c.edCourseId)}" title="Remove pinned link">Remove</button>` : ''}
            </div>
          </article>`;
      }).join('');

      grid.querySelectorAll('[data-ed-practice]').forEach((btn) => {
        btn.onclick = () => window.StudyApp?.navigate?.('course', { courseId: btn.dataset.edPractice });
      });
      grid.querySelectorAll('[data-ed-ai-set]').forEach((btn) => {
        btn.onclick = () => {
          const course = filtered[Number(btn.dataset.edAiSet)];
          if (!course || !window.StudySets?.openGenerator) return;
          window.StudySets.openGenerator({
            courseCode: course.code || '',
            courseTitle: course.title || '',
            school: course.school || userSchool || '',
            topics: Array.isArray(course.topics) ? course.topics : [],
          });
        };
      });
      grid.querySelectorAll('[data-ed-unpin]').forEach((btn) => {
        btn.onclick = () => {
          const targetKey = btn.dataset.edUnpin;
          const next = loadLocalEdLinks().filter((item) => `${item.edHost}:${item.edCourseId}` !== targetKey);
          saveLocalEdLinks(next);
          toast('Removed pinned Ed Discussion course.');
          paintGrid();
        };
      });
    };

    if (searchEl) {
      searchEl.oninput = () => {
        query = searchEl.value || '';
        paintGrid();
      };
    }

    if (pinForm) {
      pinForm.onsubmit = (ev) => {
        ev.preventDefault();
        const fd = new FormData(pinForm);
        const parsed = parseEdCourseInput(fd.get('url'));
        if (!parsed) {
          if (pinStatus) pinStatus.textContent = 'Enter a valid Ed Discussion course URL (e.g. https://eu.edstem.org/courses/3304).';
          return;
        }
        const code = String(fd.get('code') || '').trim().toUpperCase().slice(0, 24);
        const title = String(fd.get('title') || '').trim().slice(0, 120) || (code ? `${code} Discussion` : `Ed Discussion #${parsed.edCourseId}`);
        const existing = loadLocalEdLinks().filter((item) => `${item.edHost}:${item.edCourseId}` !== `${parsed.edHost}:${parsed.edCourseId}`);
        existing.unshift({
          edHost: parsed.edHost,
          edCourseId: parsed.edCourseId,
          code,
          title,
          school: userSchool || '',
          topics: [],
        });
        saveLocalEdLinks(existing);
        pinForm.reset();
        if (pinStatus) pinStatus.textContent = 'Pinned to your Ed Discussion hub.';
        toast('Pinned Ed Discussion course.');
        paintGrid();
      };
    }

    // Paint local pins immediately, then merge live synced community Ed courses
    paintGrid();
    remoteEdCourses = await loadApprovedCoursesCached();
    paintGrid();
  }

  function renderDashboard(root, dashboardData, offset) {
    lastCommunityViewState = { kind: 'dashboard', data: dashboardData, offset };
    const { me, ranks, hasMoreRanks, messages, blocked, now } = dashboardData;
    let loadedRows = [...(ranks || [])];
    let nextOffset = loadedRows.length;
    let hasMore = Boolean(hasMoreRanks);
    let boardNow = now;
    inspectIncomingShares((messages || []).filter((row) => row.recipient === me.id));
    const welcomeRemMin = !workClock.canUseBreakTools() && Number(me.welcomeCommunityUntil || 0) > Date.now()
      ? Math.max(1, Math.ceil((Number(me.welcomeCommunityUntil) - Date.now()) / 60_000))
      : 0;
    const welcomeBannerHtml = welcomeRemMin > 0
      ? `<div class="community-welcome-banner" role="status">
          <span class="badge good">Welcome preview · ${welcomeRemMin}m left</span>
          <span>Explore the live leaderboard, study pods &amp; chat right after sign-in. Normally Community opens on breaks or 18:00–22:30 Oslo to protect study focus.</span>
        </div>`
      : '';
    root.innerHTML = `
      ${welcomeBannerHtml}
      <section class="panel" id="community-social">
        <div class="row-between">
          <div class="community-identity">
            ${avatarHtml(me.nickname, me.avatar, 48)}
            <div>
              <h1 style="margin-bottom:2px">Study community</h1>
              <p class="muted" style="margin:0">${esc(tr('Signed in as', 'Logget inn som'))} <strong id="community-signed-in">${esc(me.nickname)}</strong>${isPublicBadgeVal(me.school) ? ` <span class="leaderboard-school-pill">${esc(me.school)}</span>` : ''}${isPublicBadgeVal(me.major) ? ` <span class="leaderboard-major-pill" data-no-i18n>${esc(formatMajorDisplay(me.major))}</span>` : ''}${me.isAdmin ? ' <span class="badge admin-badge">Admin</span>' : ''}</p>
              ${me.bio ? `<p class="community-bio-sub">${esc(me.bio)}</p>` : ''}
            </div>
          </div>
          <div class="row-actions">
            <button type="button" class="ghost-btn" id="community-copy-key">Copy profile key</button>
            <button type="button" class="ghost-btn" id="community-logout">Sign out</button>
          </div>
        </div>
        ${profileBreakStripHtml(me)}
        ${profileEditorHtml(me)}
        <p class="muted" style="margin-top:8px">Keep your profile key to use your account on another device.</p>
        <p id="community-status" role="status"></p>
      </section>
      ${adminPanelHtml(me)}
      ${window.StudyRooms.lobbyHtml()}
      <div id="community-leaderboard-mount">${chessLeaderboardHtml({ rows: loadedRows, meId: me.id, offset: 0, now: boardNow, isDemo: false, tab: activeBoardTab, hasMoreRanks: hasMore })}</div>
      ${edDiscussionSectionHtml()}
      ${blocked.length ? `<details class="panel">
        <summary>Blocked members (${blocked.length})</summary>
        ${blocked.map((p) => `<p>${esc(p.nickname)} <button type="button" class="ghost-btn" data-unblock-profile="${esc(p.id)}">Unblock</button></p>`).join('')}
      </details>` : ''}
      <details id="community-set-panel" class="panel">
        <summary>Shared study sets</summary>
        <div id="community-study-sets"></div>
      </details>
      ${feedbackPanelHtml()}
      ${privacyNote}
      <button type="button" class="ghost-btn" id="community-delete">Delete my profile</button>`;
    const status = root.querySelector('#community-status');
    const doAction = (element, handler) => {
      if (!element) return;
      element.onclick = async () => {
        element.disabled = true;
        try { await handler(); } catch (error) { status.textContent = error.message; }
        finally { element.disabled = false; }
      };
    };
    const repaintDashboardBoard = () => {
      const mount = root.querySelector('#community-leaderboard-mount');
      if (!mount) return;
      mount.innerHTML = chessLeaderboardHtml({ rows: loadedRows, meId: me.id, offset: 0, now: boardNow, isDemo: false, tab: activeBoardTab, hasMoreRanks: hasMore });
      bindLeaderboardControls();
    };
    const bindLeaderboardControls = () => {
      const mount = root.querySelector('#community-leaderboard-mount');
      if (!mount) return;
      mount.querySelectorAll('[data-lb-tab]').forEach((btn) => {
        btn.onclick = () => {
          activeBoardTab = btn.dataset.lbTab || 'overall';
          repaintDashboardBoard();
        };
      });
      mount.querySelectorAll('[data-lb-col-sort]').forEach((btn) => {
        btn.onclick = () => {
          const col = btn.dataset.lbColSort || 'overall';
          activeBoardTab = col === 'overall' ? 'overall' : (activeBoardTab === col ? 'overall' : col);
          repaintDashboardBoard();
        };
      });
      doAction(mount.querySelector('#community-stats'), () => render(0));
      const moreBtn = mount.querySelector('#community-ranks-more');
      if (moreBtn) {
        moreBtn.onclick = async () => {
          if (moreBtn.disabled) return;
          moreBtn.disabled = true;
          moreBtn.textContent = 'Loading…';
          try {
            const nextPage = await request('/dashboard?offset=' + nextOffset);
            if (!mount.isConnected) return;
            const merged = mergeUniqueBoardRows(loadedRows, nextPage.ranks);
            loadedRows = merged.rows;
            nextOffset += (nextPage.ranks || []).length;
            boardNow = nextPage.now || boardNow;
            hasMore = Boolean(nextPage.hasMoreRanks) && merged.added > 0;
            repaintDashboardBoard();
          } catch (error) {
            status.textContent = error?.message || 'Could not load more rankings.';
            moreBtn.disabled = false;
            repaintDashboardBoard();
          }
        };
      }
      const collapseBtn = mount.querySelector('#community-ranks-collapse');
      if (collapseBtn) {
        collapseBtn.onclick = () => {
          const hadExtra = loadedRows.length > LEADERBOARD_PAGE_SIZE;
          loadedRows = loadedRows.slice(0, LEADERBOARD_PAGE_SIZE);
          nextOffset = loadedRows.length;
          hasMore = hadExtra || hasMore;
          repaintDashboardBoard();
          const panel = mount.querySelector('.lb-arena-panel');
          if (panel && panel.getBoundingClientRect().top < 64) {
            panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        };
      }
      bindMemberTriggers(mount, loadedRows, {
        isPublicGuest: false,
        onJumpDm: (memberId, memberName) => {
          window.StudyAiTutor?.openChat?.({ peerId: memberId, peerName: memberName || '' });
        },
        onBlockChanged: () => render(0),
      });
    };
    bindLeaderboardControls();
    doAction(root.querySelector('#community-copy-key'), async () => {
      await navigator.clipboard.writeText(token);
      status.textContent = 'Profile key copied. Keep it somewhere private.';
    });
    profileActions(root);
    bindProfileEditor(root, me, () => render(0));
    bindFeedbackPanel(root);
    bindAdminPanel(root, me);
    window.StudyRooms.bindLobby(root);
    mountEdDiscussionSection(root);
    root.querySelector('#community-set-panel').ontoggle = (event) => {
      if (event.currentTarget.open) {
        renderStudySets(root, me).catch((error) => { status.textContent = error.message; });
      }
    };
    for (const button of root.querySelectorAll('[data-block-profile], [data-unblock-profile]')) {
      doAction(button, async () => {
        await request('/block', { profile: button.dataset.blockProfile || button.dataset.unblockProfile,
          blocked: Boolean(button.dataset.blockProfile) });
        await render(0);
      });
    }
  }

  async function render(offset = 0) {
    if (!api) return;
    const root = document.getElementById('community-root');
    if (!token) {
      await renderPublicCommunity(root, offset);
      return;
    }
    const generation = token;
    if (!canUse()) renderLocked(root, currentProfile);
    try {
      await syncStats().catch(() => {});
      if (generation !== token) return;
      const state = timerStatus();
      if (!canUse()) {
        const profile = await request('/profile');
        if (generation !== token) return;
        currentProfile = profile;
        window.StudyApp?.syncSettingsRows?.();
        if (!canUse()) {
          renderLocked(root, profile);
          return;
        }
      }
      await syncPresence(state);
      if (generation !== token) return;
      const result = await request('/dashboard?offset=' + offset);
      if (generation !== token) return;
      currentProfile = result.me;
      window.StudyApp?.syncSettingsRows?.();
      if (canUse()) renderDashboard(root, result, offset);
      else renderLocked(root, result.me);
    } catch (error) {
      if (generation !== token) return;
      if (error.status === 401) {
        useProfile('');
        await render(offset);
      } else if (error.status === 423) {
        renderLocked(root, currentProfile);
      } else {
        root.innerHTML = `<section class="panel"><h1>Study community</h1><p>Community is unavailable. Open the Community tab to retry.</p></section>${edDiscussionSectionHtml()}`;
        mountEdDiscussionSection(root);
      }
    }
  }
  const canShareSet = () => Boolean(api && token);
  async function shareSet(set) {
    if (!canShareSet() || !canUse()) throw new Error('Exit your active exercise (or take a break / 18:00–22:30 Oslo) to share in Community.');
    await syncPresence();
    if (!canUse()) throw new Error('Sharing pauses during active exercises and study rooms.');
    if (Array.isArray(set?.questions) && set.questions.length) {
      return request('/sets', {
        title: set.title,
        courseCode: set.courseCode || '',
        questions: set.questions,
      });
    }
    return request('/sets', { title: set.title, cards: set.cards });
  }

  async function updateProfileSchool(school, canvasOrigin = '', major = undefined) {
    const cleanSchool = String(school || '').trim().slice(0, 48);
    const cleanOrigin = normalizeCanvasUrl(canvasOrigin);
    saveLocalSchool(cleanSchool, cleanOrigin);
    const body = { school: cleanSchool, canvasOrigin: cleanOrigin };
    let cleanMajor;
    if (major !== undefined) {
      cleanMajor = String(major || '').trim().slice(0, 64);
      saveLocalMajor(cleanMajor);
      body.major = cleanMajor;
    }
    // Optimistically update in-memory profile so offline/failed requests still reflect the user's choice immediately
    if (currentProfile && typeof currentProfile === 'object') {
      currentProfile = {
        ...currentProfile,
        school: cleanSchool,
        canvasOrigin: cleanOrigin,
        ...(major !== undefined ? { major: cleanMajor } : {}),
      };
    }
    if (api && token) {
      try {
        const updated = await request('/profile', body);
        const prof = updated?.profile || updated;
        if (prof && typeof prof === 'object') {
          currentProfile = { ...(currentProfile || {}), ...prof };
        }
      } catch {}
    }
    window.StudyApp?.onSchoolChanged?.();
  }

  function renderSettingsSchoolMajor() {
    const mount = document.getElementById('settings-school-major-box');
    if (!mount) return;
    const localSch = readLocalSchool();
    const curSchool = currentProfile?.school || localSch.school || '';
    const curOrigin = currentProfile?.canvasOrigin || localSch.canvasOrigin || '';
    const curMajor = currentProfile?.major || readLocalMajor() || '';

    mount.innerHTML = `
      <form id="settings-school-major-form" class="settings-school-major-form">
        ${schoolFieldHtml(curSchool, curOrigin)}
        ${majorFieldHtml(curMajor)}
        <div class="settings-school-major-foot">
          <small class="muted" id="settings-school-major-status"></small>
          <button type="submit" class="ghost-btn settings-sm-save-btn">Save</button>
        </div>
      </form>`;
    bindSchoolPickers(mount);
    const form = mount.querySelector('#settings-school-major-form');
    const status = mount.querySelector('#settings-school-major-status');
    const persistForm = async (quiet = false) => {
      const fd = new FormData(form);
      const { school, canvasOrigin } = extractSchoolFields(fd);
      const major = extractMajorField(fd);
      await updateProfileSchool(school, canvasOrigin, major);
      if (status) {
        const summary = [
          school ? (isPreferNotToSay(school) ? tr('School hidden', 'Universitet skjult') : school) : '',
          major ? (isPreferNotToSay(major) ? tr('Major hidden', 'Studieretning skjult') : formatMajorDisplay(major)) : '',
        ].filter(Boolean).join(' · ');
        status.textContent = summary ? `${tr('Saved', 'Lagret')} · ${summary}` : tr('Cleared', 'Tømt');
      }
      if (!quiet) toast(tr('School & major updated', 'Universitet og studieretning oppdatert'));
    };
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      persistForm(false);
    });
    // Auto-save selections smoothly on combobox change
    form.querySelectorAll('[data-combo-input]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const isCustomSchool = inp.name === 'schoolInput'
          && inp.value.trim()
          && !isPreferNotToSay(inp.value.trim())
          && !SCHOOL_CATALOG.some((s) => s.name.toLowerCase() === inp.value.trim().toLowerCase());
        if (!isCustomSchool) persistForm(true);
      });
    });
  }

  function refreshForLangChange() {
    const seqKey = `${window.StudyI18n?.getLang?.() || 'en'}:${window.StudyI18n?.getMode?.() || 'auto'}:${Date.now() >> 4}`;
    if (lastLangRefreshSeq === seqKey) return;
    lastLangRefreshSeq = seqKey;

    if (typeof activeAuthLangRefresh === 'function') {
      try { activeAuthLangRefresh(); } catch {}
    }
    if (typeof activeMemberProfileRefresh === 'function') {
      try { activeMemberProfileRefresh(); } catch {}
    }
    if (typeof activeFeedbackRefresh === 'function') {
      try { activeFeedbackRefresh(); } catch {}
    }

    const settingsDlg = document.getElementById('settings-dialog');
    const smMount = document.getElementById('settings-school-major-box');
    if (smMount && (settingsDlg?.open || smMount.childElementCount > 0)) {
      renderSettingsSchoolMajor();
    }

    const viewEl = document.getElementById('view-community');
    const root = document.getElementById('community-root');
    if (viewEl && !viewEl.hidden && root) {
      const profileEditorWasOpen = Boolean(root.querySelector('#community-profile-editor')?.open);
      if (lastCommunityViewState?.kind === 'dashboard' && lastCommunityViewState.data) {
        renderDashboard(root, lastCommunityViewState.data, lastCommunityViewState.offset || 0);
        const pe = root.querySelector('#community-profile-editor');
        if (pe && profileEditorWasOpen) pe.open = true;
      } else if (lastCommunityViewState?.kind === 'locked') {
        renderLocked(root, lastCommunityViewState.me || currentProfile);
        const pe = root.querySelector('#community-profile-editor');
        if (pe && profileEditorWasOpen) pe.open = true;
      } else if (lastCommunityViewState?.kind === 'public') {
        renderPublicCommunity(root, lastCommunityViewState.offset || 0, { forceRefresh: false }).catch(() => {});
      } else if (api) {
        render(0).catch(() => {});
      }
    }
  }

  window.addEventListener('studyos:langchange', () => {
    refreshForLangChange();
  });

  async function generateAiSet(payload) {
    if (!api || !token) throw new Error('Sign in to build study sets with built-in Gemini 4 Hydrogen, or use the "External LLM" tab.');
    return request('/ai/generate-set', payload);
  }

  async function generateAiSchedule(payload) {
    if (!api || !token) throw new Error('Sign in to plan with Gemini 4 Hydrogen, or use Quick auto-plan.');
    return request('/ai/generate-schedule', payload);
  }

  async function roomRequest(path = '', data) {
    if (canUse()) await syncPresence();
    return request('/rooms' + path, data);
  }

  async function duelRequest(path = '', data) {
    return request('/duels' + path, data);
  }

  async function aiRequest(path = '', data) {
    return request('/ai' + path, data);
  }

  async function journalRequest(path = '', data) {
    return request('/journal' + path, data);
  }

  async function aiStream(path = '', data, onDelta) {
    if (!api) throw new Error('Adamlite API is not configured.');
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${api}/ai${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...(data || {}), stream: true }),
    });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const err = new Error(errBody?.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    if (!ct.includes('text/event-stream') || !res.body) {
      const json = await res.json();
      if (json?.reply && typeof onDelta === 'function') onDelta(json.reply);
      return json;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let full = '';
    let meta = {};
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        let parsed;
        try { parsed = JSON.parse(raw); } catch { continue; }
        if (parsed.error) throw new Error(parsed.error);
        if (parsed.delta) {
          full += parsed.delta;
          if (typeof onDelta === 'function') onDelta(parsed.delta, full);
        }
        if (parsed.done) meta = parsed;
      }
    }
    return { ...meta, reply: full };
  }

  return {
    enabled: Boolean(api),
    SCHOOL_CATALOG,
    MAJOR_CATALOG,
    formatMajorDisplay,
    refreshForLangChange,
    schoolConfigFor,
    readLocalSchool,
    saveLocalSchool,
    readLocalMajor,
    saveLocalMajor,
    bindTypeaheadSelect,
    renderSettingsSchoolMajor,
    updateProfileSchool,
    generateAiSet,
    generateAiSchedule,
    hasProfile: () => !api || Boolean(token),
    isSignedIn: () => Boolean(api && token),
    isAdmin: () => Boolean(currentProfile?.isAdmin),
    getCurrentProfile: () => currentProfile,
    getProfile: () => currentProfile,
    ensureProfileLoaded: async () => {
      if (!api || !token) return null;
      if (currentProfile?.id) return currentProfile;
      const key = token;
      try {
        const prof = await request('/profile', null, key);
        if (token === key && prof?.id) currentProfile = prof;
        return currentProfile;
      } catch {
        return null;
      }
    },
    ensureOwnershipVerified,
    avatarHtml,
    render,
    queueStatsSync,
    clockTick,
    canShareSet,
    shareSet,
    requireProfile,
    handleOAuthCallback,
    handleDesktopAuthCallback,
    handleDesktopAuthRelay,
    parseDesktopAuthRequest,
    startDesktopWebAuthRedirect,
    resumePendingOAuthJoin,
    roomRequest,
    duelRequest,
    aiRequest,
    aiStream,
    journalRequest,
    openSecuritySheet,
    createLinkCode: () => request('/auth/link-code', {}),
    signOut,
    fetchCloudBackup,
    pushCloudBackup,
    fetchTimeEdit,
    fetchExtensionTimeEdit,
    approvedCourses,
    proposeCourses,
    listReferenceSheets: async () => {
      if (!api) return [];
      try {
        const res = await fetch(`${api}/reference-sheets`);
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.sheets) ? data.sheets : [];
      } catch {
        return [];
      }
    },
    getReferenceSheet: async (courseKey) => {
      if (!api || !courseKey) return null;
      const res = await fetch(`${api}/reference-sheets/${encodeURIComponent(courseKey)}`);
      if (!res.ok) return null;
      const data = await res.json();
      return data?.sheet || null;
    },
    generateReferenceSheet: (payload) => request('/reference-sheets/generate', payload),
    submitExamBlueprint: (payload) => request('/courses/blueprint', payload),
    submitContribution: (payload) => request('/contributions/submit', payload),
    listApprovedContributions: async () => {
      if (!api) return [];
      try {
        const res = await fetch(`${api}/contributions/approved`);
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data?.sets) ? data.sets : [];
      } catch {
        return [];
      }
    },
    getAdminContributions: () => request('/admin/contributions'),
    adminActionContribution: (payload) => request('/admin/contributions', payload),
    openFeedbackDialog,
    openMemberProfile,
    submitFeedback,
    listMaterials,
    uploadMaterial,
    deleteMaterial,
    openMaterial,
    postChatMessage: (message, opts = {}) => request('/chat', {
      message: String(message || '').trim(),
      isAnon: Boolean(opts?.isAnon),
      replyToId: opts?.replyToId || '',
      attachmentId: opts?.attachmentId || '',
    }),
    registerChatE2eeKey: (pubJwk) => request('/chat/e2ee-key', { pubJwk }),
    uploadChatAttachment: (payload) => request('/chat/upload', payload),
    fetchChatAttachment: (id) => request(`/chat/attachment?id=${encodeURIComponent(String(id || ''))}`),
    startAnonDm: (messageId) => request('/chat/anon-dm/start', { messageId: String(messageId || '') }),
    fetchAnonDmThreads: () => request('/chat/anon-dm'),
    fetchAnonDmMessages: (threadId) => request(`/chat/anon-dm/messages?threadId=${encodeURIComponent(String(threadId || ''))}`),
    sendAnonDmMessage: (payload) => request('/chat/anon-dm/send', payload),
    toggleAnonDmReveal: (threadId, reveal = true) => request('/chat/anon-dm/reveal', { threadId, reveal: Boolean(reveal) }),
    reportChatMessage: (payload) => request('/chat/report', payload),
    blockAnonPeer: (payload) => request('/chat/block-anon', payload),
    adminChatModeration: () => request('/admin/chat/moderation'),
    adminModerateChat: (payload) => request('/admin/chat/moderate', payload),
    toggleChatReaction: ({ scope = 'global', messageId = '', emoji = '' }) => request('/chat/react', {
      scope: String(scope || 'global'),
      messageId: String(messageId || ''),
      emoji: String(emoji || ''),
    }),
    searchChatGifs: ({ q = '', category = '', page = 1 } = {}) => request(
      `/chat/gifs?q=${encodeURIComponent(String(q || ''))}&category=${encodeURIComponent(String(category || ''))}&page=${Math.max(1, Math.min(20, Math.floor(Number(page || 1) || 1)))}`
    ),
    fetchInbox: () => (api && token ? syncPresence(timerStatus()).catch(() => {}).then(() => request('/inbox')) : Promise.resolve(null)),
    markAgentNotesRead: () => (api && token ? request('/inbox/agent-notes/read', {}) : Promise.resolve(null)),
    sendAdminNudge: (payload) => request('/admin/nudge', payload),
    sendDirectMessage: (recipient, message) => request('/message', { recipient: String(recipient || '').trim(), message: String(message || '').trim() }),
    parseMessageDisplay: (text) => {
      const share = extractPlaylistShare(text);
      const roomMatch = !share ? String(text || '').match(/(?:join_room=|\broom\s+)([A-F0-9]{8})\b/i) : null;
      return {
        cleanText: share ? (share.cleanText || 'Shared a Study-OS playlist') : String(text || ''),
        share,
        roomCode: roomMatch ? roomMatch[1].toUpperCase() : '',
      };
    },
    formatLastActive,
    listClassmates,
    sendPlaylistToMember,
    pollSharesNow,
    openExamBriefing: async () => {
      if (latestExamBriefing) {
        openExamBriefingDialog(latestExamBriefing, { manual: true });
        return true;
      }
      if (!api || !token) return false;
      try {
        const res = await request('/briefings/latest');
        if (res?.briefing) {
          openExamBriefingDialog(res.briefing, { manual: true });
          return true;
        }
      } catch {}
      return false;
    },
    saveAdminMemberKey: (memberKey) => request('/admin/settings', { memberKey: String(memberKey || '').trim() }),
    redeemAccessCode,
    setPendingAccessCode,
    getPendingAccessCode,
    clearPendingAccessCode,
    isInActiveExercise,
    notifyViewChange,
    gradeWiseflowReceipt: (payload) => request('/exam-grader/grade', payload),
    flagWiseflowGradeKey: (questionHash) => request('/exam-grader/flag', { questionHash }),
    adminVerifyWiseflowGradeKey: (payload) => request('/admin/exam-grader/verify', payload),
    adminWiseflowGradeStats: () => request('/admin/exam-grader/stats'),
  };
})();
