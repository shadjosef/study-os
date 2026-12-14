'use strict';

// Study-OS Lazy Script Loader — removes ~375 KB of secondary modal/view JS
// from cold startup parse while keeping transparent global proxies so any
// click or view navigation loads and replays the real module on demand.
window.StudyLazy = (() => {
  const inflight = new Map();
  let hashMap = null;

  function getHashMap() {
    if (hashMap) return hashMap;
    hashMap = {};
    try {
      const el = document.querySelector('script[data-lazy-hashes]');
      if (el?.dataset?.lazyHashes) {
        const parsed = JSON.parse(el.dataset.lazyHashes);
        if (parsed && typeof parsed === 'object') hashMap = parsed;
      }
    } catch {}
    return hashMap;
  }

  function resolveUrl(file) {
    const clean = String(file || '').replace(/^\/+/, '');
    const map = getHashMap();
    const ver = map[clean] || map[clean.replace(/^js\//, '')] || '';
    const rel = clean.startsWith('js/') || clean.startsWith('vendor/') ? `./${clean}` : `./js/${clean}`;
    return ver ? `${rel}?v=${encodeURIComponent(ver)}` : rel;
  }

  function load(file) {
    const key = String(file || '').trim();
    if (!key) return Promise.resolve();
    if (inflight.has(key)) return inflight.get(key);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = resolveUrl(key);
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => {
        inflight.delete(key);
        reject(new Error(`Failed to load ${key}`));
      };
      document.head.appendChild(s);
    });
    inflight.set(key, p);
    return p;
  }

  function loadAll(files) {
    return Promise.all((files || []).map((f) => load(f)));
  }

  function makeProxy(globalName, files, methods, syncExtras = {}) {
    if (window[globalName] && !window[globalName].__isLazyProxy) return;
    const fileList = Array.isArray(files) ? files : [files];
    const stub = { __isLazyProxy: true, ...syncExtras };
    for (const method of methods) {
      stub[method] = (...args) =>
        loadAll(fileList).then(() => {
          const real = window[globalName];
          if (real && !real.__isLazyProxy && typeof real[method] === 'function') {
            return real[method](...args);
          }
          return undefined;
        });
    }
    window[globalName] = stub;
  }

  // Transparent proxies for secondary modules loaded on demand
  makeProxy('StudyMetrics', ['metrics-charts.js', 'desktop-control.js'], ['renderDashboard', 'render'], {
    updateLiveTiles() {},
  });

  makeProxy('StudyDesktopControl', 'desktop-control.js', ['mount', 'open', 'refresh'], {
    getLiveStudyCategory() { return ''; },
  });

  makeProxy('StudyPensumModal', 'pensum-modal.js', ['open', 'close']);

  makeProxy('StudyJournal', 'journal.js', ['open', 'close'], {
    isAvailable() {
      if (window.StudyCommunity?.isAdmin?.()) return true;
      return document.documentElement.dataset.studyMode === 'local';
    },
  });

  makeProxy('StudyDuels', 'duels.js', ['openChallengeModal', 'open', 'acceptInvite', 'refresh'], {
    onAuthChanged() {},
  });

  makeProxy('StudySpotlightTour', 'spotlight-tour.js', ['start', 'maybeStartAfterSignup', 'openFeatureGuide', 'reset'], {
    hasSeenFeature(featureId) {
      try {
        return localStorage.getItem(`study-os-feat-tour-v1:${featureId}`) === 'done';
      } catch {
        return false;
      }
    },
    maybeShowFeatureGuide(featureId, opts) {
      try {
        if (localStorage.getItem(`study-os-feat-tour-v1:${featureId}`) === 'done') return false;
      } catch {}
      load('spotlight-tour.js')
        .then(() => {
          const real = window.StudySpotlightTour;
          if (real && !real.__isLazyProxy && typeof real.maybeShowFeatureGuide === 'function') {
            real.maybeShowFeatureGuide(featureId, opts);
          }
        })
        .catch(() => {});
      return true;
    },
  });

  makeProxy('StudyVaultExport', 'vault-export.js', ['openVaultDialog', 'exportVaultZip']);

  makeProxy('StudyPlaybook', 'playbook.js', ['open', 'close']);

  makeProxy('StudyWiseflowGrader', ['wiseflow-receipt-parser.js', 'wiseflow-receipt-grader.js'], ['open', 'close', 'ingestCapturedPayload']);

  makeProxy('StudyPdfCraft', 'pdfcraft-editor.js', ['openSource', 'open', 'close'], {
    isAvailable() {
      return document.documentElement.dataset.pdfcraft === '1';
    },
  });

  makeProxy('StudyExamRecall', 'exam-recall.js', ['open', 'close', 'refresh'], {
    init(opts) {
      // Defer lightweight recall badge check until after first paint / idle
      const run = () => {
        load('exam-recall.js')
          .then(() => {
            if (window.StudyExamRecall && !window.StudyExamRecall.__isLazyProxy) {
              window.StudyExamRecall.init?.(opts);
            }
          })
          .catch(() => {});
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 2500 });
      } else {
        setTimeout(run, 1500);
      }
    },
  });

  return { load, loadAll, resolveUrl };
})();
