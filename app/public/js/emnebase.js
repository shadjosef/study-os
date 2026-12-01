'use strict';

(() => {
  const DATA_URL = './emnebase.json';
  const PAGE_SIZE = 60;
  const ANON_SEED_KEY = 'studyos-anon-grade-seed-v1';
  const MY_GRADES_KEY = 'studyos-my-logged-grades-v1';
  const API_BASE = (document.documentElement.dataset.communityApi || 'https://shadjosef-study-os.shadjosef-study-os.workers.dev').replace(/\/+$/, '');

  let payload = null;
  let instByCode = new Map();
  let liveSummary = {};
  let selectedUni = 'all';
  let sortBy = 'popular';
  let practiceOnly = false;
  let query = '';
  let shownLimit = PAGE_SIZE;

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const normCode = (raw) => String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '');

  function getOfficialCourseLinks(course) {
    const code = String(course?.code || '').trim();
    const inst = String(course?.inst || '');
    if (!code && inst !== '8241') return null;
    const enc = encodeURIComponent(code);
    switch (inst) {
      case '8241':
        return {
          examUrl: 'https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/',
          examLabel: 'BI Portal · Tidligere eksamensoppgaver',
          syllabusUrl: `https://www.bi.no/finn/?q=${enc}`,
          syllabusLabel: 'BI emnebeskrivelse',
        };
      case '1150':
        return {
          examUrl: `https://www.ntnu.no/studier/emner/${enc}`,
          examLabel: 'NTNU · Emneside & tidligere eksamener',
          syllabusUrl: `https://www.ntnu.no/studier/emner/${enc}#tab=omEmnet`,
          syllabusLabel: 'NTNU emnebeskrivelse',
        };
      case '1110':
        return {
          examUrl: `https://www.uio.no/studier/emner/alle/?query=${enc}`,
          examLabel: 'UiO · Emneside & eksamensoppgaver',
          syllabusUrl: `https://www.uio.no/studier/emner/alle/?query=${enc}`,
          syllabusLabel: 'UiO emnebeskrivelse',
        };
      case '1120':
        return {
          examUrl: `https://www.uib.no/emne/${enc}`,
          examLabel: 'UiB · Emneside & eksamen',
          syllabusUrl: `https://www.uib.no/emne/${enc}`,
          syllabusLabel: 'UiB emnebeskrivelse',
        };
      case '1171':
        return {
          examUrl: `https://www.uia.no/studier/emner/?q=${enc}`,
          examLabel: 'UiA · Emnebeskrivelse & eksamen',
          syllabusUrl: `https://www.uia.no/studier/emner/?q=${enc}`,
          syllabusLabel: 'UiA emnebeskrivelse',
        };
      case '1240':
        return {
          examUrl: `https://www.nhh.no/en/search/?q=${enc}`,
          examLabel: 'NHH · Emneside & eksamen',
          syllabusUrl: `https://www.nhh.no/en/search/?q=${enc}`,
          syllabusLabel: 'NHH emnebeskrivelse',
        };
      case '1175':
        return {
          examUrl: `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}`,
          examLabel: 'OsloMet · Emneplan & eksamen',
          syllabusUrl: `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}`,
          syllabusLabel: 'OsloMet emneplan',
        };
      case '1130':
        return {
          examUrl: `https://uit.no/utdanning/emner?search=${enc}`,
          examLabel: 'UiT · Emnekatalog & eksamen',
          syllabusUrl: `https://uit.no/utdanning/emner?search=${enc}`,
          syllabusLabel: 'UiT emnekatalog',
        };
      default:
        return null;
    }
  }

  function isSafeBiPortalUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return false;
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== 'https:' || u.username || u.password) return false;
      const h = u.hostname.toLowerCase();
      return h === 'portal.bi.no' || h === 'bi.no' || h === 'www.bi.no' || h === 'canvas.bi.no' || h.endsWith('.bi.no');
    } catch { return false; }
  }

  function getSyncedPortalExamLinks(courseCode) {
    try {
      const ws = JSON.parse(localStorage.getItem('study-os-web-state-v1') || 'null');
      const links = Array.isArray(ws?.portalSnapshot?.pastExamLinks) ? ws.portalSnapshot.pastExamLinks : [];
      const target = normCode(courseCode);
      if (!target) return [];
      return links
        .filter((lk) => lk && typeof lk === 'object' && normCode(lk.courseCode) === target && isSafeBiPortalUrl(lk.url))
        .slice(0, 6);
    } catch {
      return [];
    }
  }

  function getOrCreateAnonSeed() {
    try {
      const existing = localStorage.getItem(ANON_SEED_KEY);
      if (existing && /^[A-Za-z0-9_-]{16,96}$/.test(existing)) return existing;
      const bytes = new Uint8Array(24);
      crypto.getRandomValues(bytes);
      const seed = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(ANON_SEED_KEY, seed);
      return seed;
    } catch {
      return `ephem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
    }
  }

  function getSavedCommunityToken() {
    let raw = '';
    try {
      raw = localStorage.getItem('study-os-community-profile') || '';
    } catch {}
    if (!raw) {
      try {
        raw = window.StudyCommunity?.getToken?.() || '';
      } catch {}
    }
    const tok = typeof raw === 'string' ? raw.trim() : '';
    return /^soc1_[0-9a-f]{64}$/.test(tok) ? tok : '';
  }

  function getLocalGradeRecord(course) {
    try {
      const all = JSON.parse(localStorage.getItem(MY_GRADES_KEY) || '{}');
      const rec = all[`${course.inst}:${normCode(course.code)}`] || null;
      return rec && !rec.deleted ? rec : null;
    } catch {
      return null;
    }
  }

  function saveLocalGradeRecord(course, rec) {
    try {
      const all = JSON.parse(localStorage.getItem(MY_GRADES_KEY) || '{}');
      all[`${course.inst}:${normCode(course.code)}`] = rec;
      localStorage.setItem(MY_GRADES_KEY, JSON.stringify(all));
    } catch {}
  }

  function letterFromAvg(avg) {
    if (avg == null) return 'B/IB';
    if (avg >= 4.5) return 'A';
    if (avg >= 3.5) return 'B';
    if (avg >= 2.5) return 'C';
    if (avg >= 1.5) return 'D';
    if (avg >= 0.5) return 'E';
    return 'F';
  }

  function computeOfficialPercentile(course, grade) {
    const g = String(grade || '').toUpperCase();
    if (course.scale === 'A-F' && Array.isArray(course.dist) && course.dist.length === 6) {
      const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      const idx = labels.indexOf(g);
      if (idx < 0) return null;
      const total = course.dist.reduce((a, b) => a + b, 0);
      if (total <= 0) return null;
      const strictlyBetter = course.dist.slice(0, idx).reduce((a, b) => a + b, 0);
      const same = course.dist[idx];
      const strictlyWorse = course.dist.slice(idx + 1).reduce((a, b) => a + b, 0);
      const topPct = Math.max(1, Math.min(100, Math.round(((strictlyBetter + same * 0.5) / total) * 100)));
      const beatPct = Math.max(0, Math.min(99, Math.round((strictlyWorse / total) * 100)));
      const samePct = Math.round((same / total) * 100);
      return {
        total,
        topPct,
        beatPct,
        samePct,
        grade: g,
        headline: g === 'F'
          ? `Stryk (F) utgjorde ${samePct}% av kandidatene i ${course.code} (HK-dir DBH).`
          : `Karakter ${g} plasserer deg i topp ${topPct}% i ${course.code} — bedre enn ${beatPct}% av ${total.toLocaleString('nb-NO')} kandidater.`,
        detail: `${samePct}% fikk også ${g}. Offisielt snitt siste år: ${course.grade}${course.avg != null ? ` (${course.avg.toFixed(2)})` : ''}, stryk ${Number(course.failPct || 0).toFixed(1)}%.`,
      };
    }
    const pass = course.dist?.[0] || 0;
    const fail = course.dist?.[1] || 0;
    const total = pass + fail;
    if (total <= 0) return null;
    const passPct = Math.round((pass / total) * 100);
    return {
      total,
      grade: g,
      headline: g === 'PASS'
        ? `Bestått! ${passPct}% av ${total.toLocaleString('nb-NO')} kandidater bestod ${course.code}.`
        : `Ikke bestått — ${100 - passPct}% strøk i ${course.code} (${total.toLocaleString('nb-NO')} kandidater).`,
      detail: 'Offisiell HK-dir DBH-statistikk for bestått/ikke bestått.',
    };
  }

  function buildHistogramHtml(course, customDist = null) {
    if (customDist && !Array.isArray(customDist)) {
      if ('A' in customDist) {
        const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
        const vals = labels.map((l) => Number(customDist[l] || 0));
        const total = Math.max(1, vals.reduce((a, b) => a + b, 0));
        const maxVal = Math.max(1, ...vals);
        return `<div class="eb-hist" aria-label="Karakterfordeling A til F">
          ${vals.map((cnt, i) => {
            const pct = Math.round((cnt / total) * 100);
            const h = Math.max(2, Math.round((cnt / maxVal) * 28));
            return `<div class="eb-bar-col" title="${labels[i]}: ${cnt} (${pct}%)">
              <div class="eb-bar-track"><div class="eb-bar${i === 5 ? ' is-f' : ''}" style="height:${h}px"></div></div>
              <span class="eb-bar-lbl">${labels[i]}</span>
            </div>`;
          }).join('')}
        </div>`;
      }
      const pass = Number(customDist.PASS || 0);
      const fail = Number(customDist.FAIL || 0);
      const tot = Math.max(1, pass + fail);
      return `<div class="eb-hist" aria-label="Bestått og ikke bestått">
        <div class="eb-bar-col" title="Bestått: ${pass} (${Math.round((pass / tot) * 100)}%)">
          <div class="eb-bar-track"><div class="eb-bar" style="height:${Math.max(2, Math.round((pass / tot) * 28))}px"></div></div>
          <span class="eb-bar-lbl">B</span>
        </div>
        <div class="eb-bar-col" title="Ikke bestått: ${fail} (${Math.round((fail / tot) * 100)}%)">
          <div class="eb-bar-track"><div class="eb-bar is-f" style="height:${Math.max(2, Math.round((fail / tot) * 28))}px"></div></div>
          <span class="eb-bar-lbl">IB</span>
        </div>
      </div>`;
    }

    if (course.scale === 'A-F' && Array.isArray(course.dist) && course.dist.length === 6) {
      const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      const total = Math.max(1, course.dist.reduce((a, b) => a + b, 0));
      const maxVal = Math.max(1, ...course.dist);
      return `<div class="eb-hist" aria-label="Karakterfordeling A til F">
        ${course.dist.map((cnt, i) => {
          const pct = Math.round((cnt / total) * 100);
          const h = Math.max(2, Math.round((cnt / maxVal) * 28));
          return `<div class="eb-bar-col" title="${labels[i]}: ${cnt} (${pct}%)">
            <div class="eb-bar-track"><div class="eb-bar${i === 5 ? ' is-f' : ''}" style="height:${h}px"></div></div>
            <span class="eb-bar-lbl">${labels[i]}</span>
          </div>`;
        }).join('')}
      </div>`;
    }
    const pass = course.dist?.[0] || 0;
    const fail = course.dist?.[1] || 0;
    const tot = Math.max(1, pass + fail);
    const passH = Math.max(2, Math.round((pass / tot) * 28));
    const failH = Math.max(2, Math.round((fail / tot) * 28));
    return `<div class="eb-hist" aria-label="Bestått og ikke bestått">
      <div class="eb-bar-col" title="Bestått: ${pass} (${Math.round((pass / tot) * 100)}%)">
        <div class="eb-bar-track"><div class="eb-bar" style="height:${passH}px"></div></div>
        <span class="eb-bar-lbl">B</span>
      </div>
      <div class="eb-bar-col" title="Ikke bestått: ${fail} (${Math.round((fail / tot) * 100)}%)">
        <div class="eb-bar-track"><div class="eb-bar is-f" style="height:${failH}px"></div></div>
        <span class="eb-bar-lbl">IB</span>
      </div>
    </div>`;
  }

  function renderCard(c) {
    const hasPractice = Boolean(c.practice);
    const pensum = Array.isArray(c.pensum) && c.pensum.length ? c.pensum[0] : null;
    const highFail = Number(c.failPct || 0) >= 15;
    const avgTxt = c.avg != null ? `Snitt ${c.grade} (${c.avg.toFixed(2)})` : c.grade;
    const live = liveSummary[`${c.inst}:${normCode(c.code)}`] || null;
    const mySaved = getLocalGradeRecord(c);
    const metaParts = [
      c.credits ? `${c.credits} stp` : '',
      c.sem || '',
      c.scale || '',
      c.dept || '',
    ].filter(Boolean);

    const ratingChips = [];
    if (live?.difficulty != null) ratingChips.push(`<span class="eb-rating-chip">Nivå <strong>${live.difficulty.toFixed(1)}/5</strong></span>`);
    if (live?.workload != null) ratingChips.push(`<span class="eb-rating-chip">Arbeidsmengde <strong>${live.workload.toFixed(1)}/5</strong></span>`);
    if (live?.relevance != null) ratingChips.push(`<span class="eb-rating-chip">Relevans <strong>${live.relevance.toFixed(1)}/5</strong></span>`);
    if (live?.totalReports) ratingChips.push(`<span class="eb-rating-chip">${live.totalReports} anonyme svar</span>`);
    if (mySaved?.grade) ratingChips.push(`<span class="eb-rating-chip" style="color:var(--accent)">Din: <strong>${esc(mySaved.grade === 'PASS' ? 'Bestått' : mySaved.grade === 'FAIL' ? 'IB' : mySaved.grade)}</strong></span>`);

    const officialLinks = getOfficialCourseLinks(c);
    const practiceBtn = hasPractice
      ? `<a class="primary-btn" href="${esc(c.practice.appUrl)}" rel="nofollow">Øv gratis (${c.practice.questions}) →</a>`
      : `<a class="ghost-btn" href="./?view=course" rel="nofollow">Synk via Canvas →</a>`;

    return `<article class="eb-card">
      <div class="eb-card-main">
        <div class="eb-card-badges">
          <span class="eb-code-pill">${esc(c.code)}</span>
          <span class="eb-uni-pill">${esc(c.school)}</span>
          ${hasPractice ? `<span class="eb-practice-badge">★ Study-OS Øvingsbank</span>` : ''}
          ${hasPractice ? `<span class="eb-uni-pill" title="Bygget på offisiell emnebeskrivelse, Canvas-moduler og HK-dir DBH">✓ Emnebeskrivelse &amp; DBH</span>` : ''}
        </div>
        <h2 class="eb-title">${esc(c.name)}</h2>
        <p class="eb-sub">${esc(metaParts.join(' · '))}${officialLinks ? ` · <a href="${esc(officialLinks.examUrl)}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:600;text-decoration:none">Offisiell eksamen ↗</a>` : ''}</p>
        ${pensum ? `<p class="eb-pensum-hint">Pensum: <strong>${esc(pensum.title)}</strong>${pensum.freeOerUrl ? '<span class="eb-free-tag">0 kr Open Access</span>' : ''}</p>` : ''}
        ${ratingChips.length ? `<div class="eb-ratings-row">${ratingChips.join('')}</div>` : ''}
      </div>
      <button type="button" class="eb-stats-btn" data-open-grades="${esc(c.id)}" title="Se 5-års utvikling og sammenlign din karakter anonymt">
        ${buildHistogramHtml(c)}
        <div class="eb-grade-summary">
          <span class="eb-grade-letter" title="${esc(avgTxt)}">${esc(c.grade)}</span>
          <span class="eb-fail-pct${highFail ? ' is-high' : ''}">Stryk ${Number(c.failPct || 0).toFixed(1)}%</span>
          <span class="eb-cand-cnt">${Number(c.total || 0).toLocaleString('nb-NO')} kand.</span>
        </div>
      </button>
      <div class="eb-actions">
        ${practiceBtn}
        <button type="button" class="ghost-btn" data-open-grades="${esc(c.id)}">${mySaved ? 'Min karakter &amp; trend' : 'Logg karakter / trend'}</button>
        <button type="button" class="ghost-btn" data-open-pensum="${esc(c.id)}">Pensum &amp; priser</button>
      </div>
    </article>`;
  }

  function getFiltered() {
    if (!payload) return [];
    const q = query.trim().toLowerCase();
    let list = payload.courses.filter((c) => {
      if (selectedUni !== 'all' && c.inst !== selectedUni) return false;
      if (practiceOnly && !c.practice) return false;
      if (q) {
        const hay = `${c.code} ${c.name} ${c.school} ${c.dept || ''} ${(c.pensum || []).map((p) => `${p.title} ${p.author} ${p.isbn}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list = [...list];
    if (sortBy === 'fail_desc') {
      list.sort((a, b) => (b.failPct - a.failPct) || (b.total - a.total));
    } else if (sortBy === 'hardest') {
      list.sort((a, b) => ((a.avg ?? 9) - (b.avg ?? 9)) || (b.failPct - a.failPct));
    } else if (sortBy === 'easiest') {
      list.sort((a, b) => ((b.avg ?? -1) - (a.avg ?? -1)) || (a.failPct - b.failPct));
    } else if (sortBy === 'practice_first') {
      list.sort((a, b) => ((b.practice ? 1 : 0) - (a.practice ? 1 : 0)) || (b.total - a.total));
    } else {
      list.sort((a, b) => (b.total - a.total) || a.code.localeCompare(b.code));
    }
    return list;
  }

  function renderList() {
    const listEl = document.getElementById('eb-list');
    const countEl = document.getElementById('eb-match-count');
    const moreBtn = document.getElementById('eb-load-more');
    if (!listEl || !payload) return;

    const matches = getFiltered();
    const yrs = payload.years || ['2021', '2025'];
    if (countEl) {
      countEl.textContent = `Viser ${Math.min(shownLimit, matches.length)} av ${matches.length} emner · Offisielle HK-dir DBH-tall (${yrs[0]}–${yrs[yrs.length - 1]})`;
    }
    if (!matches.length) {
      listEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">Ingen emner matchet søket. Prøv en annen emnekode eller bytt universitet — eller koble til <a href="./">Study-OS Canvas Sync</a> for å synke ditt eget emne.</p></div>`;
      if (moreBtn) moreBtn.hidden = true;
      return;
    }

    listEl.innerHTML = matches.slice(0, shownLimit).map(renderCard).join('');
    if (moreBtn) {
      moreBtn.hidden = matches.length <= shownLimit;
      moreBtn.textContent = `Vis flere emner (${matches.length - shownLimit} igjen)`;
    }

    listEl.querySelectorAll('[data-open-pensum]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const course = payload.courses.find((x) => x.id === btn.dataset.openPensum);
        if (course) openPensumModal(course);
      });
    });
    listEl.querySelectorAll('[data-open-grades]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const course = payload.courses.find((x) => x.id === btn.dataset.openGrades);
        if (course) openGradeModal(course);
      });
    });
  }

  function renderLiveCohortBlock(course, stats) {
    if (!stats) {
      return '<p class="muted" style="margin:0;font-size:12.5px">Laster anonyme studenttall…</p>';
    }
    const terms = Array.isArray(stats.terms) ? stats.terms : [];
    const kMin = Number(stats.kThreshold || 5);
    const ratings = stats.ratings || {};
    const ratingHtml = ratings.unlocked
      ? `<div class="eb-ratings-row" style="margin-top:2px">
          ${ratings.difficulty != null ? `<span class="eb-rating-chip">Nivå <strong>${ratings.difficulty.toFixed(1)}/5</strong></span>` : ''}
          ${ratings.workload != null ? `<span class="eb-rating-chip">Arbeidsmengde <strong>${ratings.workload.toFixed(1)}/5</strong></span>` : ''}
          ${ratings.relevance != null ? `<span class="eb-rating-chip">Relevans <strong>${ratings.relevance.toFixed(1)}/5</strong></span>` : ''}
          <span class="eb-rating-chip">(${ratings.count} vurderinger)</span>
        </div>`
      : '';

    if (!terms.length) {
      return `<p class="muted" style="margin:0;font-size:12.5px">Ingen anonyme studentkarakterer logget for ${esc(course.code)} ennå. Vær blant de første 5 for å låse opp sanntidsfordelingen for årets kull!</p>`;
    }

    const rowsHtml = terms.slice(0, 3).map((t) => {
      const termLabel = t.term.replace('-H', ' Høst').replace('-V', ' Vår');
      if (!t.unlocked) {
        const pct = Math.min(100, Math.round((t.total / kMin) * 100));
        return `<div style="display:grid;gap:5px">
          <div style="display:flex;justify-content:space-between;font-size:12.5px">
            <strong>${esc(termLabel)}</strong>
            <span class="muted">${t.total} / ${kMin} anonyme svar (låses opp ved ${kMin})</span>
          </div>
          <div class="eb-k-bar-track"><div class="eb-k-bar-fill" style="width:${pct}%"></div></div>
        </div>`;
      }
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div>
          <strong style="font-size:13px">${esc(termLabel)} · Live fra ${t.total} studenter</strong>
          <div class="muted" style="font-size:12px">
            Snitt <strong>${esc(t.grade)}</strong>${t.avg != null ? ` (${t.avg.toFixed(2)})` : ''} · Stryk <strong>${Number(t.failPct || 0).toFixed(1)}%</strong>${t.avgScorePct != null ? ` · Snittscore ${t.avgScorePct}%` : ''}
          </div>
        </div>
        ${buildHistogramHtml(course, t.dist)}
      </div>`;
    }).join('<hr style="border:0;border-top:1px solid var(--line);margin:2px 0">');

    return `${rowsHtml}${ratingHtml}`;
  }

  async function fetchCourseLiveGrades(course, slotEl) {
    if (!slotEl) return;
    try {
      const res = await fetch(`${API_BASE}/grades/course?inst=${encodeURIComponent(course.inst)}&code=${encodeURIComponent(normCode(course.code))}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const stats = await res.json();
      slotEl.innerHTML = renderLiveCohortBlock(course, stats);
    } catch {
      slotEl.innerHTML = '<p class="muted" style="margin:0;font-size:12.5px">Kunne ikke hente sanntidstall akkurat nå — offisiell HK-dir DBH-persentil fungerer fortsatt umiddelbart under.</p>';
    }
  }

  function openGradeModal(course) {
    let dlg = document.getElementById('eb-grade-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'eb-grade-dialog';
      dlg.className = 'eb-dialog';
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
      document.body.appendChild(dlg);
    }

    const hist = Array.isArray(course.hist) ? course.hist : [];
    const trendHtml = hist.length
      ? `<div class="eb-trend-grid">
          ${hist.map(([yr, avg, fail, tot]) => `
            <div class="eb-trend-col">
              <span class="eb-trend-yr">${esc(yr)}</span>
              <span class="eb-trend-grade">${esc(avg != null ? letterFromAvg(avg) : 'B/IB')}</span>
              <span class="eb-trend-meta">${avg != null ? `Snitt ${Number(avg).toFixed(2)}` : 'Bestått/IB'}<br>Stryk ${Number(fail || 0).toFixed(1)}%<br>${Number(tot || 0)} kand.</span>
            </div>
          `).join('')}
        </div>`
      : '<p class="muted" style="margin:0;font-size:12.5px">Ingen flerårig årsfordeling tilgjengelig for dette emnet.</p>';

    const saved = getLocalGradeRecord(course) || {};
    const isAf = course.scale === 'A-F';
    const gradeOptions = isAf
      ? ['A', 'B', 'C', 'D', 'E', 'F'].map((g) => ({ value: g, label: g, fail: g === 'F' }))
      : [{ value: 'PASS', label: 'Bestått', fail: false }, { value: 'FAIL', label: 'Ikke bestått', fail: true }];

    let chosenGrade = saved.grade || '';
    const defaultTerm = saved.term || '2026-H';
    const officialLinks = getOfficialCourseLinks(course);
    const syncedPortalLinks = course.inst === '8241' ? getSyncedPortalExamLinks(course.code) : [];
    const provenanceChips = [
      '<span class="eb-uni-pill">✓ HK-dir DBH (offisielle tall)</span>',
      course.practice ? '<span class="eb-practice-badge">✓ Offisiell emnebeskrivelse</span>' : '',
      course.practice ? `<span class="eb-practice-badge">✓ ${course.practice.questions} verifiserte øvingsoppgaver</span>` : '',
      syncedPortalLinks.length ? `<span class="eb-practice-badge">✓ ${syncedPortalLinks.length} BI Portal-lenker synket</span>` : '',
    ].filter(Boolean).join('');

    dlg.innerHTML = `
      <div class="eb-dlg-head">
        <div>
          <span class="eyebrow">${esc(course.school)} · ${esc(course.code)} · HK-dir DBH</span>
          <h2 style="margin:2px 0 0;font-size:17px">${esc(course.name)}</h2>
          <p class="muted" style="margin:3px 0 0;font-size:12.5px">Snitt <strong>${esc(course.grade)}</strong>${course.avg != null ? ` (${course.avg.toFixed(2)} / 5.0)` : ''} · Stryk <strong>${Number(course.failPct || 0).toFixed(1)}%</strong> · ${Number(course.total || 0).toLocaleString('nb-NO')} kandidater</p>
        </div>
        <button type="button" class="ghost-btn" id="eb-grade-close" aria-label="Lukk">Lukk</button>
      </div>
      <div class="eb-dlg-body">
        <div class="eb-card-badges" aria-label="Datakilder">${provenanceChips}</div>
        ${officialLinks ? `
          <section class="eb-section-box">
            <h3 class="eb-section-title">
              <span>Offisielle eksamensoppgaver &amp; emnebeskrivelse</span>
              <span class="muted" style="font-weight:500;font-size:11.5px">${esc(course.school)}</span>
            </h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <a class="ghost-btn" style="font-size:12.5px;padding:6px 11px" href="${esc(officialLinks.examUrl)}" target="_blank" rel="noopener">${esc(officialLinks.examLabel)} ↗</a>
              ${officialLinks.syllabusUrl !== officialLinks.examUrl ? `<a class="ghost-btn" style="font-size:12.5px;padding:6px 11px" href="${esc(officialLinks.syllabusUrl)}" target="_blank" rel="noopener">${esc(officialLinks.syllabusLabel)} ↗</a>` : ''}
            </div>
            ${syncedPortalLinks.length ? `
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
                ${syncedPortalLinks.map((lk) => `<a class="eb-rating-chip" style="text-decoration:none;color:var(--accent)" href="${esc(lk.url)}" target="_blank" rel="noopener">${esc([lk.year, lk.semester, lk.kind === 'guide' ? 'Sensorveiledning' : 'Eksamen'].filter(Boolean).join(' · ') || lk.label)} ↗</a>`).join('')}
              </div>` : ''}
          </section>` : ''}
        <section class="eb-section-box">
          <h3 class="eb-section-title">
            <span>Offisiell 5-års utvikling (HK-dir DBH)</span>
            <span class="muted" style="font-weight:500;font-size:11.5px">NLOD åpne tall</span>
          </h3>
          ${trendHtml}
        </section>

        <section class="eb-section-box">
          <h3 class="eb-section-title">
            <span>Live studentkull (anonymt før DBH publiseres)</span>
            <span class="eb-price-pill">k-anonymitet ≥ 5</span>
          </h3>
          <div id="eb-live-cohort-slot"><p class="muted" style="margin:0;font-size:12.5px">Laster anonyme studenttall…</p></div>
        </section>

        <form class="eb-section-box" id="eb-grade-form">
          <h3 class="eb-section-title">
            <span>Sammenlign &amp; logg din eksamenskarakter (100% anonymt)</span>
          </h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <label for="eb-term-sel" style="font-size:12px;font-weight:650;color:var(--muted)">Semester</label>
            <select id="eb-term-sel" class="eb-select" style="min-height:36px;padding:6px 10px;font-size:13px">
              <option value="2026-H"${defaultTerm === '2026-H' ? ' selected' : ''}>Høst 2026</option>
              <option value="2026-V"${defaultTerm === '2026-V' ? ' selected' : ''}>Vår 2026</option>
              <option value="2025-H"${defaultTerm === '2025-H' ? ' selected' : ''}>Høst 2025</option>
              <option value="2025-V"${defaultTerm === '2025-V' ? ' selected' : ''}>Vår 2025</option>
              <option value="2024-H"${defaultTerm === '2024-H' ? ' selected' : ''}>Høst 2024</option>
            </select>
            <input type="number" id="eb-score-pct" min="0" max="100" step="0.5" placeholder="Valgfri poeng %" value="${saved.scorePct != null ? esc(saved.scorePct) : ''}" style="width:136px;min-height:36px;padding:6px 10px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font-size:13px">
          </div>

          <div class="eb-grade-pills" id="eb-grade-pills" role="group" aria-label="Velg eksamenskarakter">
            ${gradeOptions.map((o) => `<button type="button" class="eb-grade-choice${o.fail ? ' is-fail' : ''}${chosenGrade === o.value ? ' active' : ''}" data-grade-val="${esc(o.value)}">${esc(o.label)}</button>`).join('')}
          </div>

          <div id="eb-percentile-slot"></div>

          <div class="eb-rate-grid">
            <div class="eb-rate-item">
              <label for="eb-rate-diff">Nivå (valgfritt)</label>
              <select id="eb-rate-diff">
                <option value="">Hopp over</option>
                <option value="1">1 · Veldig lett</option>
                <option value="2">2 · Ganske lett</option>
                <option value="3">3 · Passende</option>
                <option value="4">4 · Krevende</option>
                <option value="5">5 · Svært vanskelig</option>
              </select>
            </div>
            <div class="eb-rate-item">
              <label for="eb-rate-work">Arbeidsmengde</label>
              <select id="eb-rate-work">
                <option value="">Hopp over</option>
                <option value="1">1 · Liten</option>
                <option value="2">2 · Litt liten</option>
                <option value="3">3 · Passende</option>
                <option value="4">4 · Stor</option>
                <option value="5">5 · Svært stor</option>
              </select>
            </div>
            <div class="eb-rate-item">
              <label for="eb-rate-rel">Relevans</label>
              <select id="eb-rate-rel">
                <option value="">Hopp over</option>
                <option value="1">1 · Lav</option>
                <option value="2">2 · Noe lav</option>
                <option value="3">3 · Middels</option>
                <option value="4">4 · Bra</option>
                <option value="5">5 · Svært relevant</option>
              </select>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <button type="submit" class="primary-btn" id="eb-grade-submit">${saved.grade ? 'Oppdater anonym karakter' : 'Lagre anonym karakter'}</button>
            <span id="eb-grade-status" class="muted" style="font-size:12px"></span>
          </div>
          <p class="eb-privacy-note">
            Personvern: Lagres kun med en kryptert enveis-hash (HMAC-SHA-256) slik at du kan endre karakteren din uten dobbeltelling — ingen profil-ID, e-post, navn eller IP lagres i karaktertabellen. Kull-fordeling vises først når minst 5 studenter har rapportert.
          </p>
        </form>
      </div>
    `;

    const percSlot = dlg.querySelector('#eb-percentile-slot');
    const liveSlot = dlg.querySelector('#eb-live-cohort-slot');
    const statusEl = dlg.querySelector('#eb-grade-status');
    const submitBtn = dlg.querySelector('#eb-grade-submit');

    const updatePercentilePreview = (g) => {
      if (!percSlot) return;
      if (!g) {
        percSlot.innerHTML = '';
        return;
      }
      const res = computeOfficialPercentile(course, g);
      if (!res) {
        percSlot.innerHTML = '';
        return;
      }
      percSlot.innerHTML = `<div class="eb-percentile-box">
        <strong>${esc(res.headline)}</strong>
        <div class="muted" style="font-size:12px;margin-top:3px">${esc(res.detail)}</div>
      </div>`;
    };

    if (chosenGrade) updatePercentilePreview(chosenGrade);

    dlg.querySelector('#eb-grade-close')?.addEventListener('click', () => dlg.close());
    dlg.querySelectorAll('[data-grade-val]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenGrade = btn.dataset.gradeVal || '';
        dlg.querySelectorAll('[data-grade-val]').forEach((b) => b.classList.toggle('active', b === btn));
        updatePercentilePreview(chosenGrade);
      });
    });

    dlg.querySelector('#eb-grade-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!chosenGrade) {
        if (statusEl) statusEl.textContent = 'Velg karakteren din først.';
        return;
      }
      const term = dlg.querySelector('#eb-term-sel')?.value || '2026-H';
      const rawScore = (dlg.querySelector('#eb-score-pct')?.value || '').trim();
      const diffVal = dlg.querySelector('#eb-rate-diff')?.value || '';
      const workVal = dlg.querySelector('#eb-rate-work')?.value || '';
      const relVal = dlg.querySelector('#eb-rate-rel')?.value || '';
      const body = {
        inst: course.inst,
        courseCode: normCode(course.code),
        term,
        grade: chosenGrade,
        clientSeed: getOrCreateAnonSeed(),
      };
      if (rawScore !== '') body.scorePct = Number(rawScore);
      if (diffVal) body.difficulty = Number(diffVal);
      if (workVal) body.workload = Number(workVal);
      if (relVal) body.relevance = Number(relVal);

      if (submitBtn) submitBtn.disabled = true;
      if (statusEl) statusEl.textContent = 'Lagrer anonymt…';
      try {
        const headers = { 'Content-Type': 'application/json' };
        const tok = getSavedCommunityToken();
        if (tok) headers.Authorization = `Bearer ${tok}`;
        const res = await fetch(`${API_BASE}/grades/report`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);

        saveLocalGradeRecord(course, {
          grade: chosenGrade,
          term,
          ...(rawScore !== '' ? { scorePct: Number(rawScore) } : {}),
          credits: course.credits || 7.5,
          title: course.name,
          school: course.school,
          updatedAt: new Date().toISOString(),
        });
        if (liveSlot && out.stats) {
          liveSlot.innerHTML = renderLiveCohortBlock(course, out.stats);
          liveSummary[`${course.inst}:${normCode(course.code)}`] = {
            totalReports: out.stats.totalReports || 1,
            difficulty: out.stats.ratings?.difficulty ?? null,
            workload: out.stats.ratings?.workload ?? null,
            relevance: out.stats.ratings?.relevance ?? null,
          };
          renderList();
        }
        if (statusEl) statusEl.textContent = 'Lagret anonymt ✓ (kan oppdateres senere ved klage)';
      } catch (err) {
        if (statusEl) statusEl.textContent = err?.message || 'Kunne ikke lagre akkurat nå.';
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    if (!dlg.open) dlg.showModal();
    fetchCourseLiveGrades(course, liveSlot);
  }

  function buildPriceSources(searchTerm, instObj, freeOerUrl, oerNote) {
    const qEnc = encodeURIComponent(searchTerm);
    const oriaBase = instObj?.oria || 'https://bibsys-almaprimo.hosted.exlibrisgroup.com';
    const oriaUrl = instObj?.oria
      ? `${oriaBase}/discovery/search?query=any,contains,${qEnc}`
      : `https://oria.no/?q=${qEnc}`;

    const rows = [];
    if (freeOerUrl) {
      rows.push({
        name: 'Gratis åpen lærebok (Open Access)',
        sub: oerNote || '100% lovlig og gratis på nett',
        badge: '0 kr · Open Access',
        free: true,
        url: freeOerUrl,
      });
    }
    rows.push(
      {
        name: `Oria · ${instObj?.short || 'Universitetsbiblioteket'}`,
        sub: 'Lån fysisk bok eller les e-bok gratis via biblioteket ditt',
        badge: '0 kr · Bibliotek',
        free: true,
        url: oriaUrl,
      },
      {
        name: 'Nasjonalbiblioteket (NB.no)',
        sub: 'Sjekk om pensumboka er digitalisert og åpen for norske IP-er',
        badge: '0 kr · Nettbibliotek',
        free: true,
        url: `https://www.nb.no/search?q=${qEnc}&mediatype=b%C3%B8ker`,
      },
      {
        name: 'Bookis (Brukt pensum)',
        sub: 'Kjøp brukt direkte fra andre norske studenter',
        badge: 'Brukt · Sjekk pris ↗',
        free: false,
        url: `https://bookis.com/no/search?query=${qEnc}`,
      },
      {
        name: 'Finn.no Torget (Brukt)',
        sub: 'Søk brukt pensum lokalt i din studieby',
        badge: 'Brukt · Finn.no ↗',
        free: false,
        url: `https://www.finn.no/recommerce/forsale/search?q=${qEnc}`,
      },
      {
        name: 'Akademika (Studentbokhandel)',
        sub: 'Ny pensumbok med studentpris og pensumgaranti',
        badge: 'Ny · Sjekk pris ↗',
        free: false,
        url: `https://www.akademika.no/search?q=${qEnc}`,
      },
      {
        name: 'Adlibris / Norli (Prissammenligning)',
        sub: 'Sammenlign nypris på Adlibris (ofte billigst på engelske lærebøker)',
        badge: 'Ny · Adlibris ↗',
        free: false,
        url: `https://www.adlibris.com/no/sok?q=${qEnc}`,
      }
    );
    return rows;
  }

  async function lookupNbLive(searchTerm, slotEl) {
    if (!slotEl || !searchTerm.trim()) return;
    slotEl.innerHTML = '<span class="muted" style="font-size:12.5px">Sjekker Nasjonalbiblioteket (api.nb.no) direkte…</span>';
    try {
      const url = `https://api.nb.no/catalog/v1/items?q=${encodeURIComponent(searchTerm)}&mediaType=b%C3%B8ker&size=3`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const items = data?._embedded?.items || [];
      if (!items.length) {
        slotEl.innerHTML = '<span class="muted" style="font-size:12.5px">Ingen direkte treff i NB.no på dette søket — bruk Oria, Bookis eller Finn.no under.</span>';
        return;
      }
      const best = items.find((i) => i.accessInfo?.viewability === 'ALL') || items[0];
      const meta = best.metadata || {};
      const title = meta.title || searchTerm;
      const authors = (meta.creators || []).slice(0, 2).join(', ');
      const year = meta.originInfo?.issued || '';
      const isbn = (meta.identifiers?.isbn13 || [])[0] || '';
      const isFreeOnline = best.accessInfo?.viewability === 'ALL';
      const thumb = best._links?.thumbnail_small?.href || '';
      const nbLink = best._links?.presentation?.href || `https://www.nb.no/search?q=${encodeURIComponent(isbn || title)}`;

      slotEl.innerHTML = `<div class="eb-nb-box">
        ${thumb ? `<img class="eb-nb-thumb" src="${esc(thumb)}" alt="" loading="lazy">` : ''}
        <div style="flex:1;min-width:0">
          <div style="font-weight:700">${esc(title)}${year ? ` (${esc(year)})` : ''}</div>
          <div class="muted" style="font-size:12px">${esc([authors, isbn ? `ISBN ${isbn}` : ''].filter(Boolean).join(' · '))}</div>
          <div style="margin-top:4px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <span class="eb-price-pill${isFreeOnline ? ' is-free' : ''}">${isFreeOnline ? '0 kr · Åpen digitalt på NB.no ✓' : 'Katalogisert hos NB.no (sjekk Oria for lån)'}</span>
            <a href="${esc(nbLink)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:650;color:var(--accent)">Åpne på NB.no ↗</a>
          </div>
        </div>
      </div>`;
    } catch {
      slotEl.innerHTML = '';
    }
  }

  function openPensumModal(course) {
    let dlg = document.getElementById('eb-pensum-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'eb-pensum-dialog';
      dlg.className = 'eb-dialog';
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
      document.body.appendChild(dlg);
    }

    const instObj = instByCode.get(course.inst) || null;
    const officialLinks = getOfficialCourseLinks(course);
    const primaryBook = Array.isArray(course.pensum) && course.pensum.length ? course.pensum[0] : null;
    const defaultQuery = primaryBook
      ? (primaryBook.isbn || primaryBook.title)
      : `${course.code} ${course.name}`;

    const renderSources = (qStr) => {
      const useOer = Boolean(primaryBook?.freeOerUrl && qStr === defaultQuery);
      const rows = buildPriceSources(qStr, instObj, useOer ? primaryBook.freeOerUrl : '', primaryBook?.note || '');
      if (officialLinks) {
        rows.unshift({
          name: officialLinks.examLabel,
          sub: `Offisiell emnebeskrivelse og tidligere eksamensoppgaver hos ${course.school}`,
          badge: '0 kr · Offisiell ↗',
          free: true,
          url: officialLinks.examUrl,
        });
      }
      return rows.map((r) => `
        <a class="eb-source-row" href="${esc(r.url)}" target="_blank" rel="noopener">
          <div>
            <div style="font-weight:650;font-size:13.5px">${esc(r.name)}</div>
            <div class="muted" style="font-size:12px">${esc(r.sub)}</div>
          </div>
          <span class="eb-price-pill${r.free ? ' is-free' : ''}">${esc(r.badge)}</span>
        </a>
      `).join('');
    };

    dlg.innerHTML = `
      <div class="eb-dlg-head">
        <div>
          <span class="eyebrow">${esc(course.school)} · ${esc(course.code)}</span>
          <h2 style="margin:2px 0 0;font-size:17px">${esc(course.name)}</h2>
          <p class="muted" style="margin:3px 0 0;font-size:12.5px">Snitt <strong>${esc(course.grade)}</strong> · Stryk <strong>${Number(course.failPct || 0).toFixed(1)}%</strong> · ${Number(course.total || 0).toLocaleString('nb-NO')} kandidater (HK-dir DBH)</p>
        </div>
        <button type="button" class="ghost-btn" id="eb-dlg-close" aria-label="Lukk">Lukk</button>
      </div>
      <div class="eb-dlg-body">
        <div>
          <label for="eb-book-q" style="display:block;font-size:12.5px;font-weight:650;margin-bottom:6px">Søk pensumbok eller ISBN (finner gratis bibliotek, brukt &amp; nypris)</label>
          <form class="eb-book-form" id="eb-book-form">
            <input type="search" id="eb-book-q" value="${esc(defaultQuery)}" placeholder="Tittel eller ISBN-13 (f.eks. 9781292411552)…">
            <button type="submit" class="primary-btn">Søk bok</button>
          </form>
        </div>
        <div id="eb-nb-slot"></div>
        <div class="eb-source-grid" id="eb-sources-slot">${renderSources(defaultQuery)}</div>
        <p class="muted" style="margin:0;font-size:12px;line-height:1.45">
          Har du allerede din egen kjøpte PDF? Dra og slipp den privat inn i <a href="./">Study-OS</a> for lokal side-ved-side-lesing mens du løser oppgaver (filer forlater aldri nettleseren din).
        </p>
      </div>
    `;

    dlg.querySelector('#eb-dlg-close')?.addEventListener('click', () => dlg.close());
    const form = dlg.querySelector('#eb-book-form');
    const qInp = dlg.querySelector('#eb-book-q');
    const sourcesSlot = dlg.querySelector('#eb-sources-slot');
    const nbSlot = dlg.querySelector('#eb-nb-slot');
    form?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const val = (qInp?.value || '').trim();
      if (!val) return;
      if (sourcesSlot) sourcesSlot.innerHTML = renderSources(val);
      lookupNbLive(val, nbSlot);
    });

    if (!dlg.open) dlg.showModal();
    lookupNbLive(primaryBook ? (primaryBook.isbn || primaryBook.title) : course.name, nbSlot);
  }

  function renderUniPills() {
    const pillsEl = document.getElementById('eb-uni-pills');
    if (!pillsEl || !payload) return;
    const total = payload.courses.length;
    const uniBtns = (payload.institutions || []).map((inst) =>
      `<button type="button" class="eb-pill${selectedUni === inst.code ? ' active' : ''}" data-eb-uni="${esc(inst.code)}">${esc(inst.short)} <span class="eb-pill-cnt">${inst.count}</span></button>`
    ).join('');
    pillsEl.innerHTML = `
      <button type="button" class="eb-pill${selectedUni === 'all' ? ' active' : ''}" data-eb-uni="all">Alle <span class="eb-pill-cnt">${total}</span></button>
      ${uniBtns}
      <button type="button" class="eb-pill eb-pill-practice${practiceOnly ? ' active' : ''}" id="eb-practice-only">★ Med Study-OS øving</button>
    `;

    pillsEl.querySelectorAll('[data-eb-uni]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedUni = btn.dataset.ebUni || 'all';
        shownLimit = PAGE_SIZE;
        renderUniPills();
        renderList();
      });
    });
    pillsEl.querySelector('#eb-practice-only')?.addEventListener('click', () => {
      practiceOnly = !practiceOnly;
      shownLimit = PAGE_SIZE;
      renderUniPills();
      renderList();
    });
  }

  async function loadLiveSummary() {
    try {
      const res = await fetch(`${API_BASE}/grades/summary`);
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.courses && typeof data.courses === 'object') {
        liveSummary = data.courses;
        renderList();
      }
    } catch {}
  }

  async function init() {
    const searchEl = document.getElementById('eb-search');
    const sortEl = document.getElementById('eb-sort');
    const moreBtn = document.getElementById('eb-load-more');
    const listEl = document.getElementById('eb-list');

    // Support URL query params (?uni=ntnu&q=BBAN4001&report=1)
    const sp = new URLSearchParams(window.location.search);
    const qParam = (sp.get('q') || '').trim();
    const uniParam = (sp.get('uni') || '').trim().toLowerCase();
    const openReport = sp.get('report') === '1';
    if (qParam && searchEl) {
      query = qParam;
      searchEl.value = qParam;
    }

    try {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      payload = await res.json();
      instByCode = new Map((payload.institutions || []).map((i) => [i.code, i]));
      if (uniParam) {
        const hit = (payload.institutions || []).find((i) => i.slug === uniParam || i.short.toLowerCase() === uniParam || i.code === uniParam);
        if (hit) selectedUni = hit.code;
      }
      renderUniPills();
      renderList();
      loadLiveSummary();

      if (openReport && qParam) {
        const matches = getFiltered();
        const exact = matches.find((c) => normCode(c.code) === normCode(qParam)) || matches[0];
        if (exact) openGradeModal(exact);
      }
    } catch {
      if (listEl) {
        listEl.innerHTML = '<div class="panel seo-card"><p class="muted" style="margin:0">Kunne ikke laste emnedata akkurat nå. Prøv å oppdatere siden.</p></div>';
      }
    }

    let searchTimer = null;
    searchEl?.addEventListener('input', () => {
      query = searchEl.value;
      shownLimit = PAGE_SIZE;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderList, 90);
    });
    sortEl?.addEventListener('change', () => {
      sortBy = sortEl.value || 'popular';
      shownLimit = PAGE_SIZE;
      renderList();
    });
    moreBtn?.addEventListener('click', () => {
      shownLimit += PAGE_SIZE;
      renderList();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
