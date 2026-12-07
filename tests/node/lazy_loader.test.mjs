import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const LAZY_SRC = fs.readFileSync(path.join(REPO_ROOT, 'app', 'public', 'js', 'lazy-loader.js'), 'utf-8');

test('StudyLazy resolves stamped hashes, deduplicates loads, and replays proxy calls onto real modules', async () => {
  const appended = [];
  const win = {
    document: {
      documentElement: { dataset: { studyMode: 'local' } },
      querySelector(sel) {
        if (sel === 'script[data-lazy-hashes]') {
          return { dataset: { lazyHashes: JSON.stringify({ 'pensum-modal.js': 'a1b2c3d4', 'metrics-charts.js': 'deadbeef' }) } };
        }
        return null;
      },
      createElement(tag) {
        assert.equal(tag, 'script');
        return { src: '', async: true, onload: null, onerror: null };
      },
      head: {
        appendChild(node) {
          appended.push(node);
          queueMicrotask(() => {
            if (node.src.includes('pensum-modal.js')) {
              win.StudyPensumModal = {
                calls: [],
                open(arg) {
                  this.calls.push(arg);
                  return `opened:${arg.code}`;
                },
              };
            }
            node.onload?.();
          });
        },
      },
    },
    setTimeout,
  };
  win.window = win;

  vm.runInNewContext(LAZY_SRC, win);

  assert.equal(win.StudyLazy.resolveUrl('pensum-modal.js'), './js/pensum-modal.js?v=a1b2c3d4');
  assert.equal(win.StudyLazy.resolveUrl('journal.js'), './js/journal.js');
  assert.equal(win.StudyJournal.isAvailable(), true);
  assert.equal(win.StudyPensumModal.__isLazyProxy, true);

  // Two concurrent calls should inject only ONE <script> tag and both resolve with real module results
  const [r1, r2] = await Promise.all([
    win.StudyPensumModal.open({ code: 'EXC3420' }),
    win.StudyPensumModal.open({ code: 'EBA3400' }),
  ]);
  assert.equal(appended.length, 1);
  assert.equal(appended[0].src, './js/pensum-modal.js?v=a1b2c3d4');
  assert.equal(r1, 'opened:EXC3420');
  assert.equal(r2, 'opened:EBA3400');
  assert.equal(win.StudyPensumModal.calls.length, 2);
});
