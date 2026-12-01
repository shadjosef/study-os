'use strict';

window.StudyExamRecall = (() => {
  const EXAM_KEY = 'exc3430-2026-fall';
  const CAMPAIGN_UNTIL = Date.parse('2026-12-21T00:00:00+01:00');
  const SEEN_KEY = 'study-os-exam-recall-seen-v1';
  const BANNER_DISMISSED_KEY = 'study-os-exam-recall-banner-v1';
  const SHARE_URL = 'https://studyos.no/?exam_recall=exc3430-2026';

  const SLOTS = [
    {
      id: 'Q1',
      label: 'Q1 · Short Answer (~20 words)',
      title: 'Purpose / Point of Accounting',
      status: 'draft',
      statusLabel: 'Confirm wording',
      known: 'Short written question (approx. 20 words max): What is the point / purpose of accounting? (Providing relevant, useful financial information to users for economic decision-making.)',
      needed: 'Do you remember the exact prompt wording or word limit?',
    },
    {
      id: 'Q2',
      label: 'Q2 · Short Answer (~20 words)',
      title: 'The Accounting Equation',
      status: 'draft',
      statusLabel: 'Confirm wording',
      known: 'Short written question (approx. 20 words max): State / explain the accounting equation (Assets = Equity + Liabilities).',
      needed: 'Did it ask for the basic equation, expanded equation, or a short explanation?',
    },
    {
      id: 'MCQ',
      label: 'Q3–Q6 · Multiple Choice (4 pts each)',
      title: '4-Point Concept MCQs (Business Entity & Others)',
      status: 'needs',
      statusLabel: 'Need other MCQs',
      known: 'Recalled MCQ: What convention distinguishes the business from its owners / managers? Options included Business Entity (correct!), Historical Cost, Profit / Prudence.',
      needed: 'What were the other 4-point MCQs, their answer choices, and how many MCQs were there in total?',
    },
    {
      id: 'Q7',
      label: 'Q7 · Financial Statement',
      title: 'Missing Figures (Cash, Equity & Non-Current Asset)',
      status: 'needs',
      statusLabel: 'Need numbers',
      known: 'Given a Statement of Financial Position with missing Cash, Equity, and one Non-Current Asset — solve using Assets = Equity + Liabilities and subtotals.',
      needed: 'Remember any exact line items, totals, or missing amounts?',
    },
    {
      id: 'Q8',
      label: 'Q8 · Costing & ABC',
      title: 'Overhead Rate, Full Cost (2 Products) & 2 ABC True/False',
      status: 'needs',
      statusLabel: 'Verify numbers + T/F ✓',
      known: 'Total overhead ~600 (e.g. 300 indirect, 50 indirect material, 150 indirect labour, …); labour wage 15 (3,000 / 200 hrs); total machine hours 100. Product 1: 4 labour hrs, 5 machine hrs, 30 material. Product 2: 5 labour hrs, 50 material. Ended with 2 T/F: (a) Is ABC an alternative to full costing? (False — ABC is a full-costing method!) (b) Is ABC good for service businesses? (True!).',
      needed: 'Was the overhead base machine hours (600/100 = 6/hr) or labour hours (600/200 = 3/hr)? What were the exact overhead lines and Product 2 machine hours?',
    },
    {
      id: 'Q9',
      label: 'Q9 · Open Slot',
      title: 'Help Identify Question 9',
      status: 'needs',
      statusLabel: 'Missing!',
      known: 'Not recalled yet — could be an extra MCQ block, ratios, CVP/break-even, cash flow, or depreciation.',
      needed: 'What topic and numbers appeared here?',
    },
    {
      id: 'Q10',
      label: 'Q10 · 3-Part Financial Statement Task',
      title: 'Inventory/Receivables Changes + 2 Transactions (2.5 Irrecoverable)',
      status: 'needs',
      statusLabel: 'Need numbers',
      known: '3-part task from a financial statement looking at changes in Inventory & Trade Receivables, plus 2 transactions including 2.5 irrecoverable (bad debt write-off).',
      needed: 'What was the second transaction and what were the opening/closing balances?',
    },
    {
      id: 'Q11',
      label: 'Q11 (11/12) · Investment Appraisal & RI',
      title: 'Discount Factors (10%), Net Cash Flow, NPV & Residual Income',
      status: 'worked',
      statusLabel: 'Worked ✓ · Verify',
      known: 'Discount rate 10%, Initial outlay = 80, Residual value at t3 = 20, linear depreciation = 20/yr. Profit: t1 = −1, t2 = 10, t3 = 50. Tasks: 3 discount factors, Net Cash Flow, NPV (+29.68), Residual Income (−9, +4, +46), and NPV of Residual Income (+29.68).',
      needed: 'Double-check our worked table in the Solutions tab and note any extra subpart or rounding rule!',
    },
    {
      id: 'Q12',
      label: 'Q12 (12/12) · Project X vs Project Y',
      title: 'NPV (150 vs 120), IRR vs 10%, Back-to-Back Y & Run-Once Choice',
      status: 'worked',
      statusLabel: 'Worked ✓ · Verify',
      known: 'Cost of capital 10%. Project X: NPV = 150 (4 yrs). Project Y: NPV = 120 (2 yrs). Tasks: (1) Is IRR above/below/= 10% for X and Y? (2) Combined NPV if Y runs back-to-back (120 + 120/1.10² = 219.17)? (3) Best choice if each can only be run once (Project X)?',
      needed: 'Confirm exact wording and whether there were any extra sub-questions!',
    },
    {
      id: 'GENERAL',
      label: 'General / Exam Structure',
      title: 'Points Split, Question Order & Overall Notes',
      status: 'draft',
      statusLabel: 'Optional',
      known: '12 questions total, 01.12.2026 09:00–12:00 WISEflow FLOWmulti.',
      needed: 'Any notes on point weights, rounding instructions, or tricky wording.',
    },
  ];

  const SLOT_OPTIONS = [
    ['Q1', 'Q1 · Purpose of accounting (~20 words)'],
    ['Q2', 'Q2 · Accounting equation (~20 words)'],
    ['MCQ', 'Q3–Q6 · 4-pt Multiple Choice (Business Entity & others)'],
    ['Q3', 'Q3 · Specific question 3'],
    ['Q4', 'Q4 · Specific question 4'],
    ['Q5', 'Q5 · Specific question 5'],
    ['Q6', 'Q6 · Specific question 6'],
    ['Q7', 'Q7 · Financial statement missing Cash / Equity / NCA'],
    ['Q8', 'Q8 · Overhead 600, full cost & ABC True/False'],
    ['Q9', 'Q9 · Missing question 9'],
    ['Q10', 'Q10 · Inventory/Receivables + 2.5 irrecoverable'],
    ['Q11', 'Q11 · 10% Discount factors, CF, NPV & Residual Income'],
    ['Q12', 'Q12 · Project X (150, 4y) vs Y (120, 2y)'],
    ['GENERAL', 'General · Point split, order, or overall notes'],
  ];

  const esc = (s) => (window.StudyUI?.esc ? window.StudyUI.esc(s) : String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  const toast = (m) => window.StudyUI?.toast?.(m);

  let state = {
    tab: 'board',
    selectedSlot: 'MCQ',
    entries: [],
    slotCounts: {},
    loading: false,
    loaded: false,
    error: '',
    submitting: false,
  };

  function getApiBase() {
    const raw = (document.documentElement.dataset.communityApi || '').trim();
    return raw ? raw.replace(/\/+$/, '') : '';
  }

  function isCampaignActive() {
    return Date.now() < CAMPAIGN_UNTIL;
  }

  function timeAgo(ts) {
    const sec = Math.max(1, Math.round((Date.now() - Number(ts || 0)) / 1000));
    if (sec < 60) return 'just now';
    const min = Math.round(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.round(min / 60);
    if (hr < 48) return `${hr}h ago`;
    return `${Math.round(hr / 24)}d ago`;
  }

  async function fetchEntries(force = false) {
    const api = getApiBase();
    if (!api) return;
    if (state.loading && !force) return;
    state.loading = true;
    state.error = '';
    try {
      const res = await fetch(`${api}/exam-recall?exam=${encodeURIComponent(EXAM_KEY)}`, { method: 'GET' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Could not load student notes.');
      state.entries = Array.isArray(body.entries) ? body.entries : [];
      state.slotCounts = body.slotCounts || {};
      state.loaded = true;
    } catch (err) {
      state.error = err?.message || 'Could not reach server.';
    } finally {
      state.loading = false;
      renderModal();
      updateBannerCount();
    }
  }

  async function submitEntry(slot, note, author, anonymous) {
    const api = getApiBase();
    if (!api) {
      toast('Live submissions require studyos.no connection.');
      return false;
    }
    state.submitting = true;
    renderModal();
    try {
      const headers = { 'Content-Type': 'application/json' };
      const token = localStorage.getItem('study-os-community-profile') || '';
      if (token && !anonymous) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${api}/exam-recall`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ examKey: EXAM_KEY, slot, note, author, anonymous }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Could not save note.');
      if (body.entry && !state.entries.some((e) => e.id === body.entry.id)) {
        state.entries.unshift(body.entry);
        state.slotCounts[body.entry.slot] = (state.slotCounts[body.entry.slot] || 0) + 1;
      }
      toast(body.duplicate ? 'Already saved — thanks!' : 'Saved to the Autumn 2026 collective board — thank you!');
      updateBannerCount();
      return true;
    } catch (err) {
      toast(err?.message || 'Submission failed — try again.');
      return false;
    } finally {
      state.submitting = false;
      renderModal();
    }
  }

  function entriesForCard(cardId) {
    if (cardId === 'MCQ') {
      return state.entries.filter((e) => ['MCQ', 'Q3', 'Q4', 'Q5', 'Q6'].includes(e.slot));
    }
    return state.entries.filter((e) => e.slot === cardId);
  }

  function buildMarkdownExport() {
    const lines = [
      '# EXC 3430 / BØK 3430 · Autumn 2026 Exam Reconstruction (01.12.2026)',
      `Collected ${state.entries.length} student note(s) via studyos.no/?exam_recall=exc3430-2026`,
      '',
    ];
    for (const s of SLOTS) {
      lines.push(`## ${s.label} — ${s.title}`);
      lines.push(`- **Draft recall:** ${s.known}`);
      const list = entriesForCard(s.id);
      if (list.length) {
        for (const e of list) {
          lines.push(`- **[${e.slot} · ${e.author}]:** ${e.note}`);
        }
      } else {
        lines.push('- *(No extra student notes yet)*');
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  function solutionsTabHtml() {
    return `
      <div class="er-sol-note">
        <strong>Early Student-Recall Solutions</strong> — verified mathematically against the numbers recalled so far. Check against the official BI solution when published, and submit any number corrections in the Tracker tab!
      </div>

      <article class="er-sol-card">
        <div class="er-sol-head">
          <span class="badge good">Q11 · 11 of 12</span>
          <h3>Discount Factors (10%), Cash Flows, NPV &amp; Residual Income</h3>
        </div>
        <p class="muted" style="margin:0 0 10px;font-size:13px">
          Given: Discount rate <strong>10%</strong>, Initial outlay = <strong>80</strong>, Residual value at t3 = <strong>20</strong>, linear depreciation = <code>(80 − 20) / 3 = 20 / year</code>, Profit: <code>t1 = −1</code>, <code>t2 = 10</code>, <code>t3 = 50</code>.
        </p>
        <div class="er-table-wrap">
          <table class="er-table">
            <thead>
              <tr><th>t</th><th>DF (10%)</th><th>Profit</th><th>Net CF</th><th>PV(CF)</th><th>Open BV</th><th>Charge</th><th>RI</th><th>PV(RI)</th></tr>
            </thead>
            <tbody>
              <tr><td><strong>t0</strong></td><td>1.0000</td><td>—</td><td>−80</td><td>−80.00</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>
              <tr><td><strong>t1</strong></td><td><code>0.9091</code></td><td>−1</td><td><strong>19</strong></td><td>17.27</td><td>80</td><td>8.0</td><td><strong>−9</strong></td><td>−8.18</td></tr>
              <tr><td><strong>t2</strong></td><td><code>0.8264</code></td><td>10</td><td><strong>30</strong></td><td>24.79</td><td>60</td><td>6.0</td><td><strong>+4</strong></td><td>+3.31</td></tr>
              <tr><td><strong>t3</strong></td><td><code>0.7513</code></td><td>50</td><td><strong>90</strong></td><td>67.62</td><td>40</td><td>4.0</td><td><strong>+46</strong></td><td>+34.56</td></tr>
              <tr class="er-total-row"><td colspan="4"><strong>NPV (Cash Flows)</strong></td><td><strong>+29.68</strong></td><td colspan="3"><strong>NPV (Residual Income)</strong></td><td><strong>+29.68 ✓</strong></td></tr>
            </tbody>
          </table>
        </div>
        <p class="muted" style="margin:8px 0 0;font-size:12.5px">
          <strong>Key exam check:</strong> By the Clean-Surplus / Preinreich–Lücke theorem, <strong>NPV(Residual Income) = NPV(Cash Flows) = +29.68</strong> (exact identity!).
        </p>
      </article>

      <article class="er-sol-card">
        <div class="er-sol-head">
          <span class="badge good">Q12 · 12 of 12</span>
          <h3>Project X (NPV 150, 4 yrs) vs Project Y (NPV 120, 2 yrs) at 10%</h3>
        </div>
        <ul class="er-sol-list">
          <li><strong>1. Is IRR above, below, or equal to 10%?</strong><br>
            <strong>Both Project X and Project Y have IRR &gt; 10%.</strong> Whenever NPV &gt; 0 at the 10% cost of capital, the internal rate of return must exceed 10%.</li>
          <li><strong>2. NPV of Project Y run back-to-back (2 cycles over 4 years):</strong><br>
            Cycle 1 at <code>t0</code> has NPV = <code>120</code>. Cycle 2 starts at <code>t2</code> (value = <code>120</code> at <code>t2</code>), so you must discount it back 2 years at 10%:
            <code>120 + 120 / (1.10)² = 120 + 99.17 = </code><strong>219.17</strong> <em>(common trap: writing 240 without discounting Cycle 2!).</em></li>
          <li><strong>3. Which project should investors choose if each can only be run ONCE?</strong><br>
            <strong>Project X</strong> — for mutually exclusive one-off projects, choose the higher single-cycle NPV (<code>150 &gt; 120</code>). <em>(Only if repeatable back-to-back would Y win: 219.17 &gt; 150.)</em></li>
        </ul>
      </article>

      <article class="er-sol-card">
        <div class="er-sol-head">
          <span class="badge">Q8 T/F &amp; MCQ Checks</span>
          <h3>ABC True/False &amp; Owner vs Business Convention</h3>
        </div>
        <ul class="er-sol-list">
          <li><strong>Q8 T/F (a) — “ABC is an alternative to full costing”:</strong> <strong>False.</strong> Activity-Based Costing <em>is</em> a method of full (absorption) costing — it still allocates overheads to reach full cost, just using multiple activity cost pools/drivers instead of a single blanket overhead rate.</li>
          <li><strong>Q8 T/F (b) — “ABC is well suited for service businesses”:</strong> <strong>True.</strong> Service businesses have high indirect/overhead costs and diverse customer activities, where ABC shines.</li>
          <li><strong>MCQ — Distinction between owners/managers and the business:</strong> <strong>Business Entity convention</strong> (treats the business as a separate accounting unit from its owners' personal transactions).</li>
        </ul>
      </article>
    `;
  }

  function boardTabHtml() {
    const savedAuthor = (() => {
      try {
        const nick = window.StudyCommunity?.getProfile?.()?.nickname;
        if (nick) return nick;
      } catch {}
      return '';
    })();

    const slotOptionsHtml = SLOT_OPTIONS.map(([val, lbl]) =>
      `<option value="${esc(val)}"${state.selectedSlot === val ? ' selected' : ''}>${esc(lbl)}</option>`
    ).join('');

    const cardsHtml = SLOTS.map((s) => {
      const list = entriesForCard(s.id);
      const isSelected = state.selectedSlot === s.id || (s.id === 'MCQ' && ['Q3', 'Q4', 'Q5', 'Q6'].includes(state.selectedSlot));
      const badgeCls = s.status === 'worked' ? 'good' : (s.status === 'needs' ? 'warn' : '');
      const notesHtml = list.length
        ? `<div class="er-card-notes">${list.slice(0, 6).map((e) => `
            <div class="er-note-item">
              <div class="er-note-meta"><strong>${esc(e.author)}</strong>${e.slot !== s.id ? ` · <span class="badge">${esc(e.slot)}</span>` : ''} · <span>${esc(timeAgo(e.createdAt))}</span></div>
              <div class="er-note-body">${esc(e.note)}</div>
            </div>`).join('')}${list.length > 6 ? `<div class="muted" style="font-size:12px">+ ${list.length - 6} more in Live Notes Feed</div>` : ''}</div>`
        : '';
      return `
        <article class="er-q-card${isSelected ? ' is-selected' : ''}" data-er-pick="${esc(s.id)}">
          <div class="er-q-head">
            <div>
              <span class="er-q-num">${esc(s.label)}</span>
              <h4>${esc(s.title)}</h4>
            </div>
            <div class="er-q-badges">
              <span class="badge ${badgeCls}">${esc(s.statusLabel)}</span>
              ${list.length ? `<span class="badge good">${list.length} note${list.length === 1 ? '' : 's'}</span>` : ''}
            </div>
          </div>
          <p class="er-q-known">${esc(s.known)}</p>
          <div class="er-q-foot">
            <span class="er-q-need">Needed: ${esc(s.needed)}</span>
            <button type="button" class="ghost-btn er-add-btn" data-er-add="${esc(s.id)}">+ Add detail</button>
          </div>
          ${notesHtml}
        </article>`;
    }).join('');

    return `
      <form id="er-submit-form" class="er-form">
        <div class="er-form-row">
          <label class="er-field" style="flex:1.4;min-width:210px">
            <span>Which question do you remember?</span>
            <select id="er-slot-select" name="slot">${slotOptionsHtml}</select>
          </label>
          <label class="er-field" style="flex:1;min-width:150px">
            <span>Name (optional)</span>
            <input type="text" id="er-author-input" name="author" maxlength="24" value="${esc(savedAuthor)}" placeholder="Anonymous">
          </label>
        </div>
        <label class="er-field">
          <span>Numbers, exact wording, MCQ choices, or corrections (no sign-in needed)</span>
          <textarea id="er-note-input" name="note" rows="3" maxlength="2000" required placeholder="e.g. For Q8, Product 2 had X machine hours, and overhead broke down into…"></textarea>
        </label>
        <div class="er-form-actions">
          <label class="er-anon-check"><input type="checkbox" id="er-anon-chk"> Post anonymously</label>
          <button type="submit" class="primary-btn" id="er-submit-btn"${state.submitting ? ' disabled' : ''}>${state.submitting ? 'Saving…' : 'Submit memory →'}</button>
        </div>
      </form>
      <div class="er-grid">${cardsHtml}</div>
    `;
  }

  function feedTabHtml() {
    if (!state.entries.length) {
      return `
        <div class="er-empty">
          <strong>Be the first classmate to add a detail!</strong>
          <p class="muted">Pick any question in the 12-Question Tracker tab and drop the numbers or MCQs you remember.</p>
        </div>`;
    }
    return `
      <div class="row-between" style="margin-bottom:10px;gap:8px;flex-wrap:wrap">
        <span class="muted" style="font-size:13px">Showing ${state.entries.length} live student contribution${state.entries.length === 1 ? '' : 's'} (newest first).</span>
        <button type="button" class="ghost-btn" id="er-export-md">Copy Markdown Summary</button>
      </div>
      <div class="er-feed-list">
        ${state.entries.map((e) => `
          <div class="er-note-item">
            <div class="er-note-meta">
              <span class="badge">${esc(e.slot)}</span>
              <strong>${esc(e.author)}</strong>
              <span>· ${esc(timeAgo(e.createdAt))}</span>
            </div>
            <div class="er-note-body">${esc(e.note)}</div>
          </div>`).join('')}
      </div>
    `;
  }

  function renderModal() {
    const dlg = document.getElementById('exam-recall-dialog');
    const body = document.getElementById('exam-recall-body');
    if (!dlg || !body) return;

    const totalNotes = state.entries.length;
    const countLabel = state.loading && !state.loaded
      ? 'Loading live notes…'
      : `${totalNotes} student note${totalNotes === 1 ? '' : 's'} collected`;

    body.innerHTML = `
      <div class="er-head">
        <div>
          <span class="eyebrow">EXC 3430 / BØK 3430 · Autumn 2026 Collective Recall (01.12.2026)</span>
          <h2 id="exam-recall-title" class="er-title">Help recreate today&rsquo;s 12-question Accounting exam</h2>
          <p class="muted er-sub">Just finished the exam? Drop any numbers, MCQs, or wording you remember for future cohorts — and check early worked solutions for <strong>Q11 &amp; Q12</strong> right now.</p>
        </div>
        <button type="button" class="mini-tool-btn" id="er-close-x" aria-label="Close">×</button>
      </div>

      <div class="er-toolbar">
        <div class="er-tabs" role="tablist">
          <button type="button" role="tab" aria-selected="${state.tab === 'board'}" class="er-tab${state.tab === 'board' ? ' active' : ''}" data-er-tab="board">12-Q Tracker &amp; Submit</button>
          <button type="button" role="tab" aria-selected="${state.tab === 'solutions'}" class="er-tab${state.tab === 'solutions' ? ' active' : ''}" data-er-tab="solutions">Worked Solutions (Q11–Q12 &amp; T/F)</button>
          <button type="button" role="tab" aria-selected="${state.tab === 'feed'}" class="er-tab${state.tab === 'feed' ? ' active' : ''}" data-er-tab="feed">Live Notes (${totalNotes})</button>
        </div>
        <div class="er-toolbar-right">
          <span class="badge good">${esc(countLabel)}</span>
          <button type="button" class="ghost-btn er-share-btn" id="er-copy-share">↗ Share link</button>
        </div>
      </div>

      ${state.error ? `<div class="er-err">${esc(state.error)}</div>` : ''}

      <div class="er-content">
        ${state.tab === 'solutions' ? solutionsTabHtml() : state.tab === 'feed' ? feedTabHtml() : boardTabHtml()}
      </div>
    `;

    body.querySelector('#er-close-x')?.addEventListener('click', () => close());
    body.querySelector('#er-copy-share')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(SHARE_URL);
        toast('Copied invite link (studyos.no/?exam_recall=exc3430-2026) — drop it in your class chat!');
      } catch {
        window.prompt('Share this link with your Accounting classmates:', SHARE_URL);
      }
    });
    body.querySelectorAll('[data-er-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = btn.dataset.erTab || 'board';
        renderModal();
      });
    });
    body.querySelectorAll('[data-er-add]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.selectedSlot = btn.dataset.erAdd || 'MCQ';
        const sel = body.querySelector('#er-slot-select');
        if (sel) sel.value = state.selectedSlot;
        body.querySelectorAll('.er-q-card').forEach((c) => {
          c.classList.toggle('is-selected', c.dataset.erPick === state.selectedSlot);
        });
        const ta = body.querySelector('#er-note-input');
        if (ta) {
          ta.scrollIntoView({ behavior: 'smooth', block: 'center' });
          ta.focus();
        }
      });
    });
    body.querySelector('#er-slot-select')?.addEventListener('change', (ev) => {
      state.selectedSlot = ev.target.value || 'MCQ';
    });
    body.querySelector('#er-submit-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const slot = body.querySelector('#er-slot-select')?.value || state.selectedSlot;
      const noteEl = body.querySelector('#er-note-input');
      const authorEl = body.querySelector('#er-author-input');
      const anonEl = body.querySelector('#er-anon-chk');
      const note = String(noteEl?.value || '').trim();
      if (note.length < 4) {
        toast('Write a quick note (at least 4 characters).');
        noteEl?.focus();
        return;
      }
      const ok = await submitEntry(slot, note, String(authorEl?.value || '').trim(), Boolean(anonEl?.checked));
      if (ok && noteEl) noteEl.value = '';
    });
    body.querySelector('#er-export-md')?.addEventListener('click', async () => {
      const md = buildMarkdownExport();
      try {
        await navigator.clipboard.writeText(md);
        toast('Copied full Markdown summary to clipboard!');
      } catch {
        window.prompt('Copy Markdown summary:', md.slice(0, 1500));
      }
    });
  }

  function updateBannerCount() {
    const badge = document.getElementById('er-banner-count');
    if (badge && state.loaded && state.entries.length > 0) {
      badge.textContent = `${state.entries.length} note${state.entries.length === 1 ? '' : 's'} live`;
      badge.hidden = false;
    }
  }

  function open({ tab = 'board', slot = '' } = {}) {
    const dlg = document.getElementById('exam-recall-dialog');
    if (!dlg) return;
    if (tab) state.tab = tab;
    if (slot) state.selectedSlot = slot;
    try { localStorage.setItem(SEEN_KEY, '1'); } catch {}
    renderModal();
    if (!dlg.open) dlg.showModal();
    fetchEntries();
  }

  function close() {
    const dlg = document.getElementById('exam-recall-dialog');
    if (dlg?.open) dlg.close();
  }

  function bindBanner() {
    const bar = document.getElementById('exam-recall-banner');
    if (!bar || !isCampaignActive()) return;
    let dismissed = false;
    try { dismissed = localStorage.getItem(BANNER_DISMISSED_KEY) === '1'; } catch {}
    if (!dismissed) {
      bar.hidden = false;
      const tourBar = document.getElementById('first-visit-tour-bar');
      if (tourBar) tourBar.hidden = true;
    }
    bar.querySelector('#er-banner-open')?.addEventListener('click', () => open({ tab: 'board' }));
    bar.querySelector('#er-banner-sol')?.addEventListener('click', () => open({ tab: 'solutions' }));
    bar.querySelector('#er-banner-dismiss')?.addEventListener('click', () => {
      bar.hidden = true;
      try { localStorage.setItem(BANNER_DISMISSED_KEY, '1'); } catch {}
    });
  }

  function init({ isStaticWeb = false, hasDeepLink = false } = {}) {
    if (!isCampaignActive()) return;
    const params = new URLSearchParams(window.location.search);
    const explicit = Boolean(params.get('exam_recall'));
    if (explicit) {
      const clean = new URLSearchParams(window.location.search);
      clean.delete('exam_recall');
      const nextUrl = clean.toString() ? `${window.location.pathname}?${clean.toString()}` : window.location.pathname;
      try { window.history.replaceState({}, '', nextUrl); } catch {}
    }

    bindBanner();
    if (explicit) {
      open({ tab: 'board' });
      return;
    }

    // Calm one-time auto-popup on desktop public web Home (never interrupts mobile cold visits, deep links, or E2E)
    if (!isStaticWeb || hasDeepLink || navigator.webdriver || window.innerWidth < 760) return;
    let seen = false;
    try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch {}
    if (seen) {
      fetchEntries();
      return;
    }
    setTimeout(() => {
      const home = document.getElementById('view-home');
      const anyOpenDialog = document.querySelector('dialog[open]');
      if (home && !home.hidden && !anyOpenDialog) {
        open({ tab: 'board' });
      }
    }, 900);
  }

  return { init, open, close, fetchEntries };
})();
