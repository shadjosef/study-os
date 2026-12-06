'use strict';

(() => {
  const STORAGE_KEY = 'studyos-python-sandbox-v1';
  const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/pyodide.js';
  const PYODIDE_INDEX = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/';

  const isEn = () => (window.StudyI18n?.getLang?.() !== 'nb');
  const t = (en, nb) => (isEn() ? en : nb);

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const EXERCISES = [
    {
      id: 'loops-1',
      module: '1 · Loops',
      tag: 'BI EBA 3400 · UiA DAT-100',
      title: 'Running Revenue Total (for loop)',
      titleNb: 'Akkumulert omsetning (for-løkke)',
      prompt: 'Write a function `positive_total(nums)` that loops through a list of numbers and returns the sum of all strictly positive values (> 0). Ignore zeros and negative refunds.',
      promptNb: 'Skriv funksjonen `positive_total(nums)` som løper gjennom en liste med tall og returnerer summen av alle strengt positive verdier (> 0). Ignorer null og negative refusjoner.',
      hint: 'Initialize `total = 0`, loop `for x in nums:`, and add `x` only when `x > 0`.',
      starter: 'def positive_total(nums):\n    # Write a for loop that sums only values > 0\n    total = 0\n    \n    return total\n\nprint(positive_total([120, -40, 80, 0, 50]))\n',
      solution: 'def positive_total(nums):\n    total = 0\n    for x in nums:\n        if x > 0:\n            total += x\n    return total\n',
      tests: [
        { label: 'Mixed revenues & refunds', expr: 'positive_total([120, -40, 80, 0, 50]) == 250' },
        { label: 'All negative returns 0', expr: 'positive_total([-10, -5, 0]) == 0' },
        { label: 'Empty list returns 0', expr: 'positive_total([]) == 0' },
      ],
    },
    {
      id: 'loops-2',
      module: '1 · Loops',
      tag: 'BI EBA 3400 · UiA MA-155',
      title: 'Years to Double Capital (while loop)',
      titleNb: 'År til dobling av kapital (while-løkke)',
      prompt: 'Write `years_to_target(principal, rate, target)` using a `while` loop that compounds `balance *= (1 + rate)` each year and returns the minimum integer number of years needed to reach `balance >= target`.',
      promptNb: 'Skriv `years_to_target(principal, rate, target)` med en `while`-løkke som regner `balance *= (1 + rate)` hvert år og returnerer minste antall hele år til `balance >= target`.',
      hint: 'Set `years = 0` and `balance = float(principal)`. Loop `while balance < target:` multiplying balance and incrementing `years += 1`.',
      starter: 'def years_to_target(principal, rate, target):\n    years = 0\n    balance = float(principal)\n    # Loop while balance < target\n    \n    return years\n\nprint(years_to_target(1000, 0.08, 2000))\n',
      solution: 'def years_to_target(principal, rate, target):\n    years = 0\n    balance = float(principal)\n    while balance < target:\n        balance *= (1 + rate)\n        years += 1\n    return years\n',
      tests: [
        { label: '1000 at 8% reaches 2000 in 10 yrs', expr: 'years_to_target(1000, 0.08, 2000) == 10' },
        { label: 'Already at target returns 0', expr: 'years_to_target(500, 0.05, 500) == 0' },
        { label: '100 at 10% reaches 121 in 2 yrs', expr: 'years_to_target(100, 0.10, 121) == 2' },
      ],
    },
    {
      id: 'lists-1',
      module: '2 · Lists & Comprehensions',
      tag: 'BI EBA 3400 · UiA DAT-100',
      title: 'Filter High-Margin Products',
      titleNb: 'Filtrer produkter med høy margin',
      prompt: 'Write `above_threshold(values, cutoff)` returning a new list containing each value `v` where `v >= cutoff`, rounded to 2 decimals. Bonus: write it as a list comprehension!',
      promptNb: 'Skriv `above_threshold(values, cutoff)` som returnerer en ny liste med alle verdier `v >= cutoff`, avrundet til 2 desimaler. Bonus: bruk list comprehension!',
      hint: 'Try `[round(v, 2) for v in values if v >= cutoff]`.',
      starter: 'def above_threshold(values, cutoff):\n    # Return values >= cutoff rounded to 2 decimals\n    return []\n\nprint(above_threshold([0.123, 0.456, 0.20, 0.09], 0.20))\n',
      solution: 'def above_threshold(values, cutoff):\n    return [round(v, 2) for v in values if v >= cutoff]\n',
      tests: [
        { label: 'Filters & rounds cleanly', expr: 'above_threshold([0.123, 0.456, 0.20, 0.09], 0.20) == [0.46, 0.2]' },
        { label: 'None pass cutoff', expr: 'above_threshold([1.1, 2.2], 5.0) == []' },
      ],
    },
    {
      id: 'lists-2',
      module: '2 · Lists & Comprehensions',
      tag: 'BI EBA 3400 · UiA IKT-103',
      title: 'Clean & Deduplicate Course Codes',
      titleNb: 'Rens og fjern duplikate emnekoder',
      prompt: 'Write `clean_codes(raw_list)` that strips whitespace, uppercases each string, ignores empty strings, and returns unique codes preserving first-seen order.',
      promptNb: 'Skriv `clean_codes(raw_list)` som fjerner mellomrom, gjør om til STORE BOKSTAVER, hopper over tomme strenger og returnerer unike koder i opprinnelig rekkefølge.',
      hint: 'Keep a `seen = set()` and `out = []`. For each `s`, do `c = s.strip().upper()`, and append if `c and c not in seen`.',
      starter: 'def clean_codes(raw_list):\n    seen = set()\n    out = []\n    \n    return out\n\nprint(clean_codes([" exc3420 ", "EBA3400", "EXC3420", "  ", "bed-100"]))\n',
      solution: 'def clean_codes(raw_list):\n    seen = set()\n    out = []\n    for s in raw_list:\n        c = str(s).strip().upper()\n        if c and c not in seen:\n            seen.add(c)\n            out.append(c)\n    return out\n',
      tests: [
        { label: 'Normalizes, drops blanks & preserves order', expr: 'clean_codes([" exc3420 ", "EBA3400", "EXC3420", "  ", "bed-100"]) == ["EXC3420", "EBA3400", "BED-100"]' },
        { label: 'Empty input', expr: 'clean_codes(["", "   "]) == []' },
      ],
    },
    {
      id: 'func-1',
      module: '3 · Functions',
      tag: 'BI EXC 3430 · UiA BED-100',
      title: 'Net Present Value (NPV) Function',
      titleNb: 'Nåverdi-funksjon (NPV)',
      prompt: 'Write `calc_npv(rate, cashflows)` where `cashflows[0]` is year 0 (usually negative investment) and `cashflows[t]` is discounted by `(1 + rate) ** t`. Return the NPV rounded to 2 decimals.',
      promptNb: 'Skriv `calc_npv(rate, cashflows)` der `cashflows[0]` er år 0 og `cashflows[t]` diskonteres med `(1 + rate) ** t`. Returner NPV avrundet til 2 desimaler.',
      hint: 'Use `enumerate(cashflows)`: `sum(cf / ((1 + rate) ** t) for t, cf in enumerate(cashflows))`.',
      starter: 'def calc_npv(rate, cashflows):\n    # Discount each cashflow by (1 + rate) ** t\n    return 0.0\n\nprint(calc_npv(0.10, [-1000, 400, 400, 500]))\n',
      solution: 'def calc_npv(rate, cashflows):\n    total = 0.0\n    for t, cf in enumerate(cashflows):\n        total += cf / ((1 + rate) ** t)\n    return round(total, 2)\n',
      tests: [
        { label: 'Standard 3-year project at 10%', expr: 'abs(calc_npv(0.10, [-1000, 400, 400, 500]) - 69.87) < 0.02' },
        { label: 'Zero discount rate equals sum', expr: 'calc_npv(0.0, [-500, 300, 300]) == 100.0' },
      ],
    },
    {
      id: 'func-2',
      module: '3 · Functions',
      tag: 'BI Oslo · UiA ECTS',
      title: 'Weighted Norwegian ECTS GPA',
      titleNb: 'Vektet norsk ECTS-karaktersnitt',
      prompt: 'Write `ects_gpa(grades, credits)` mapping `A=5, B=4, C=3, D=2, E=1, F=0` and returning the credit-weighted average rounded to 2 decimals (return `0.0` if total credits is 0).',
      promptNb: 'Skriv `ects_gpa(grades, credits)` som bruker `A=5, B=4, C=3, D=2, E=1, F=0` og returnerer studiepoengsvektet snitt avrundet til 2 desimaler (`0.0` hvis total studiepoeng er 0).',
      hint: 'Use a lookup dict `pts = {"A": 5, "B": 4, "C": 3, "D": 2, "E": 1, "F": 0}` and `zip(grades, credits)`.',
      starter: 'def ects_gpa(grades, credits):\n    pts = {"A": 5, "B": 4, "C": 3, "D": 2, "E": 1, "F": 0}\n    \n    return 0.0\n\nprint(ects_gpa(["A", "B", "C"], [7.5, 7.5, 15.0]))\n',
      solution: 'def ects_gpa(grades, credits):\n    pts = {"A": 5, "B": 4, "C": 3, "D": 2, "E": 1, "F": 0}\n    tot_c = sum(credits)\n    if tot_c <= 0:\n        return 0.0\n    weighted = sum(pts[g.upper()] * c for g, c in zip(grades, credits))\n    return round(weighted / tot_c, 2)\n',
      tests: [
        { label: 'Weighted 7.5/7.5/15.0 semester', expr: 'ects_gpa(["A", "B", "C"], [7.5, 7.5, 15.0]) == 3.75' },
        { label: 'Empty lists return 0.0', expr: 'ects_gpa([], []) == 0.0' },
      ],
    },
    {
      id: 'dict-1',
      module: '4 · Dictionaries & Grouping',
      tag: 'BI EBA 3400 · UiA DAT-100',
      title: 'Frequency Counter Dictionary',
      titleNb: 'Frekvensteller med ordbok (dict)',
      prompt: 'Write `count_grades(grade_list)` that returns a dictionary mapping each uppercase grade letter to how many times it appears.',
      promptNb: 'Skriv `count_grades(grade_list)` som returnerer en ordbok (dict) med antall forekomster av hver karakterbokstav.',
      hint: 'Loop over `grade_list` and do `counts[g] = counts.get(g, 0) + 1`.',
      starter: 'def count_grades(grade_list):\n    counts = {}\n    \n    return counts\n\nprint(count_grades(["A", "B", "A", "C", "A", "B"]))\n',
      solution: 'def count_grades(grade_list):\n    counts = {}\n    for raw in grade_list:\n        g = str(raw).strip().upper()\n        counts[g] = counts.get(g, 0) + 1\n    return counts\n',
      tests: [
        { label: 'Counts A/B/C accurately', expr: 'count_grades(["A", "B", "A", "C", "A", "B"]) == {"A": 3, "B": 2, "C": 1}' },
        { label: 'Handles lowercase input', expr: 'count_grades(["a", "A"]) == {"A": 2}' },
      ],
    },
    {
      id: 'dict-2',
      module: '4 · Dictionaries & Grouping',
      tag: 'BI EBA 3400 · UiA BED-100',
      title: 'Group Sales by Region & Find Leader',
      titleNb: 'Grupper salg per region og finn leder',
      prompt: 'Given `rows` like `[("Oslo", 120), ("Agder", 95), ("Oslo", 80)]`, write `top_region(rows)` returning a tuple `(region_name, total_sales)` for the highest-revenue region.',
      promptNb: 'Gitt `rows` som `[("Oslo", 120), ("Agder", 95), ("Oslo", 80)]`, skriv `top_region(rows)` som returnerer `(region_name, total_sales)` for regionen med høyest totalomsetning.',
      hint: 'Accumulate into `totals[reg] = totals.get(reg, 0) + amt`, then use `max(totals.items(), key=lambda kv: kv[1])`.',
      starter: 'def top_region(rows):\n    totals = {}\n    \n    return ("", 0)\n\nprint(top_region([("Oslo", 120), ("Agder", 95), ("Oslo", 80)]))\n',
      solution: 'def top_region(rows):\n    totals = {}\n    for region, amt in rows:\n        totals[region] = totals.get(region, 0) + amt\n    return max(totals.items(), key=lambda kv: kv[1])\n',
      tests: [
        { label: 'Finds Oslo = 200', expr: 'top_region([("Oslo", 120), ("Agder", 95), ("Oslo", 80)]) == ("Oslo", 200)' },
        { label: 'Finds Kristiansand = 310', expr: 'top_region([("Bergen", 100), ("Kristiansand", 160), ("Kristiansand", 150)]) == ("Kristiansand", 310)' },
      ],
    },
    {
      id: 'data-1',
      module: '5 · Data Parsing & Analytics',
      tag: 'BI EBA 3400 · UiA ME-100',
      title: 'Parse Raw CSV Lines into Clean Mean',
      titleNb: 'Parse rå CSV-linjer til ren snittverdi',
      prompt: 'Given a multi-line CSV string with header `course,score` and occasional missing/NA scores, write `mean_valid_score(csv_text)` returning the mean of all valid numeric scores rounded to 2 decimals.',
      promptNb: 'Gitt en CSV-tekst med overskrift `course,score` og enkelte manglende/NA-verdier, skriv `mean_valid_score(csv_text)` som returnerer snittet av alle gyldige tall avrundet til 2 desimaler.',
      hint: 'Skip the header line (`lines[1:]`), split on `","`, and wrap `float(parts[1])` inside `try / except ValueError: continue`.',
      starter: 'def mean_valid_score(csv_text):\n    vals = []\n    for line in csv_text.strip().splitlines()[1:]:\n        # Split line and parse valid floats\n        pass\n    return round(sum(vals) / len(vals), 2) if vals else 0.0\n\nsample = "course,score\\nEXC3420,84\\nBED100,NA\\nEBA3400,92\\n"\nprint(mean_valid_score(sample))\n',
      solution: 'def mean_valid_score(csv_text):\n    vals = []\n    for line in csv_text.strip().splitlines()[1:]:\n        parts = [p.strip() for p in line.split(",")]\n        if len(parts) < 2:\n            continue\n        try:\n            vals.append(float(parts[1]))\n        except ValueError:\n            continue\n    return round(sum(vals) / len(vals), 2) if vals else 0.0\n',
      tests: [
        { label: 'Skips NA and computes 88.0', expr: 'mean_valid_score("course,score\\nEXC3420,84\\nBED100,NA\\nEBA3400,92\\n") == 88.0' },
        { label: 'Handles decimals & blank lines', expr: 'mean_valid_score("c,s\\nA,70.5\\n\\nB,80.5\\n") == 75.5' },
      ],
    },
    {
      id: 'data-2',
      module: '5 · Data Parsing & Analytics',
      tag: 'BI EBA 3400 · Time Series',
      title: 'Rolling Moving Average (Window k)',
      titleNb: 'Glidende gjennomsnitt (vindu k)',
      prompt: 'Write `moving_avg(series, k)` returning a list of moving averages for every contiguous window of length `k`, rounded to 2 decimals. Example: `moving_avg([10, 20, 30, 40], 2) -> [15.0, 25.0, 35.0]`.',
      promptNb: 'Skriv `moving_avg(series, k)` som returnerer glidende gjennomsnitt for hvert vindu av lengde `k`, avrundet til 2 desimaler.',
      hint: 'Loop `for i in range(len(series) - k + 1):` and take `window = series[i : i + k]`.',
      starter: 'def moving_avg(series, k):\n    out = []\n    \n    return out\n\nprint(moving_avg([10, 20, 30, 40], 2))\n',
      solution: 'def moving_avg(series, k):\n    if k <= 0 or k > len(series):\n        return []\n    return [round(sum(series[i:i + k]) / k, 2) for i in range(len(series) - k + 1)]\n',
      tests: [
        { label: 'Window k=2', expr: 'moving_avg([10, 20, 30, 40], 2) == [15.0, 25.0, 35.0]' },
        { label: 'Window k=3', expr: 'moving_avg([2, 4, 6, 8, 10], 3) == [4.0, 6.0, 8.0]' },
      ],
    },
    {
      id: 'exam-1',
      module: '6 · Exam Sprint & Debugging',
      tag: 'BI EBA 3400 · UiA IKT-103',
      title: 'Debug 3 Classic Exam Pitfalls',
      titleNb: 'Fiks 3 klassiske eksamensfeil i Python',
      prompt: 'The starter function `append_and_sum(item, bucket=[])` has 2 classic exam bugs: (1) mutable default argument, and (2) off-by-one loop `range(len(bucket) - 1)`. Fix it so calling `append_and_sum(5)` twice independently returns `5` each time and sums every element.',
      promptNb: 'Startkoden har 2 klassiske eksamensfeil: (1) muterbar standardparameter `bucket=[]`, og (2) off-by-one-løkke `range(len(bucket) - 1)`. Fiks begge slik at `append_and_sum(5)` fungerer uavhengig hver gang.',
      hint: 'Change signature to `def append_and_sum(item, bucket=None):`, create `if bucket is None: bucket = []`, and loop `for i in range(len(bucket)):` (or `sum(bucket)`).',
      starter: 'def append_and_sum(item, bucket=[]):\n    bucket.append(item)\n    total = 0\n    for i in range(len(bucket) - 1):\n        total += bucket[i]\n    return total\n\nprint(append_and_sum(5), append_and_sum(5))\n',
      solution: 'def append_and_sum(item, bucket=None):\n    if bucket is None:\n        bucket = []\n    bucket.append(item)\n    total = 0\n    for x in bucket:\n        total += x\n    return total\n',
      tests: [
        { label: 'No shared mutable default state', expr: 'append_and_sum(5) == 5 and append_and_sum(7) == 7' },
        { label: 'Sums all elements including last', expr: 'append_and_sum(10, [1, 2, 3]) == 16' },
      ],
    },
    {
      id: 'exam-2',
      module: '6 · Exam Sprint & Debugging',
      tag: 'BI EBA 3400 · Capstone Drill',
      title: 'Mini Portfolio Return & Risk Summary',
      titleNb: 'Porteføljeavkastning & risiko-oppsummering',
      prompt: 'Write `summarize_returns(returns)` taking a list of monthly decimal returns (e.g. `[0.04, -0.02, 0.05]`) and returning a dict `{"compound_pct": ..., "mean_pct": ..., "positive_months": ...}` with percentages rounded to 2 decimals.',
      promptNb: 'Skriv `summarize_returns(returns)` som tar månedlig desimalavkastning og returnerer `{"compound_pct": ..., "mean_pct": ..., "positive_months": ...}` med prosenter avrundet til 2 desimaler.',
      hint: 'Compound factor: start `growth = 1.0`, loop `growth *= (1 + r)`, then `(growth - 1) * 100`.',
      starter: 'def summarize_returns(returns):\n    growth = 1.0\n    \n    return {"compound_pct": 0.0, "mean_pct": 0.0, "positive_months": 0}\n\nprint(summarize_returns([0.04, -0.02, 0.05]))\n',
      solution: 'def summarize_returns(returns):\n    if not returns:\n        return {"compound_pct": 0.0, "mean_pct": 0.0, "positive_months": 0}\n    growth = 1.0\n    pos = 0\n    for r in returns:\n        growth *= (1 + r)\n        if r > 0:\n            pos += 1\n    return {\n        "compound_pct": round((growth - 1.0) * 100.0, 2),\n        "mean_pct": round((sum(returns) / len(returns)) * 100.0, 2),\n        "positive_months": pos,\n    }\n',
      tests: [
        { label: 'Compound & mean % match', expr: 'summarize_returns([0.04, -0.02, 0.05]) == {"compound_pct": 7.02, "mean_pct": 2.33, "positive_months": 2}' },
        { label: 'Empty list handled safely', expr: 'summarize_returns([]) == {"compound_pct": 0.0, "mean_pct": 0.0, "positive_months": 0}' },
      ],
    },
  ];

  let activeIdx = 0;
  let pyodideInstance = null;
  let pyodidePromise = null;
  let running = false;

  function loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        solved: Array.isArray(raw.solved) ? raw.solved : [],
        drafts: raw.drafts && typeof raw.drafts === 'object' ? raw.drafts : {},
      };
    } catch {
      return { solved: [], drafts: {} };
    }
  }

  let prog = loadProgress();

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
    } catch {}
  }

  function ensurePyodide() {
    if (pyodideInstance) return Promise.resolve(pyodideInstance);
    if (pyodidePromise) return pyodidePromise;
    pyodidePromise = new Promise((resolve, reject) => {
      const loadRuntime = async () => {
        try {
          // @ts-ignore - global loadPyodide injected by CDN script
          const py = await window.loadPyodide({ indexURL: PYODIDE_INDEX });
          pyodideInstance = py;
          resolve(py);
        } catch (err) {
          pyodidePromise = null;
          reject(err);
        }
      };
      // @ts-ignore
      if (typeof window.loadPyodide === 'function') {
        void loadRuntime();
        return;
      }
      const script = document.createElement('script');
      script.src = PYODIDE_URL;
      script.async = true;
      script.onload = () => void loadRuntime();
      script.onerror = () => {
        pyodidePromise = null;
        reject(new Error('Could not load Pyodide WebAssembly runtime (check internet connection).'));
      };
      document.head.appendChild(script);
    });
    return pyodidePromise;
  }

  function renderSidebar() {
    const listEl = document.getElementById('py-ex-list');
    const progEl = document.getElementById('py-progress-badge');
    if (progEl) {
      progEl.textContent = `${prog.solved.length} / ${EXERCISES.length} ${t('mastered', 'mestret')}`;
    }
    if (!listEl) return;
    listEl.innerHTML = EXERCISES.map((ex, i) => {
      const done = prog.solved.includes(ex.id);
      const active = i === activeIdx;
      const title = isEn() ? ex.title : ex.titleNb;
      return `
        <button type="button" class="py-ex-item${active ? ' is-active' : ''}${done ? ' is-done' : ''}" data-py-idx="${i}">
          <span class="py-ex-mod">${esc(ex.module)}${done ? ' · PASS' : ''}</span>
          <span class="py-ex-name">${esc(title)}</span>
        </button>
      `;
    }).join('');
  }

  function renderActiveExercise() {
    const ex = EXERCISES[activeIdx];
    if (!ex) return;
    const modEl = document.getElementById('py-active-mod');
    const titleEl = document.getElementById('py-active-title');
    const promptEl = document.getElementById('py-active-prompt');
    const hintBox = document.getElementById('py-hint-box');
    const solBox = document.getElementById('py-solution-box');
    const editor = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('py-editor'));
    const outEl = document.getElementById('py-output');

    if (modEl) modEl.textContent = `${ex.module} · ${ex.tag}`;
    if (titleEl) titleEl.textContent = isEn() ? ex.title : ex.titleNb;
    if (promptEl) promptEl.textContent = isEn() ? ex.prompt : ex.promptNb;
    if (hintBox) {
      hintBox.hidden = true;
      hintBox.textContent = ex.hint;
    }
    if (solBox) {
      solBox.hidden = true;
      solBox.textContent = ex.solution;
    }
    if (editor) {
      editor.value = typeof prog.drafts[ex.id] === 'string' ? prog.drafts[ex.id] : ex.starter;
    }
    if (outEl) {
      outEl.innerHTML = `<span class="muted">${esc(t('Click "Run & Check Tests" (or press Cmd/Ctrl + Enter) to execute real Python 3.12 in your browser.', 'Klikk «Kjør & test» (eller Cmd/Ctrl + Enter) for å kjøre ekte Python 3.12 rett i nettleseren.'))}</span>`;
    }
    renderSidebar();
  }

  async function runCode() {
    if (running) return;
    const ex = EXERCISES[activeIdx];
    const editor = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('py-editor'));
    const outEl = document.getElementById('py-output');
    const runBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('py-run-btn'));
    if (!ex || !editor || !outEl) return;

    running = true;
    if (runBtn) runBtn.disabled = true;
    const code = editor.value;
    prog.drafts[ex.id] = code;
    saveProgress();

    outEl.innerHTML = `<span class="muted">${esc(pyodideInstance ? t('Running Python tests…', 'Kjører Python-tester…') : t('Loading Pyodide Python 3.12 WASM (first run ~3–5s, cached after)…', 'Laster Pyodide Python 3.12 WASM (første gang ~3–5s, bufret etterpå)…'))}</span>`;

    try {
      const py = await ensurePyodide();
      py.globals.set('__user_code__', code);
      py.globals.set('__tests_json__', JSON.stringify(ex.tests));
      const runnerPy = `
import io, json, contextlib, traceback
_buf = io.StringIO()
_ns = {}
_err = ""
_results = []
try:
    with contextlib.redirect_stdout(_buf):
        exec(__user_code__, _ns)
except Exception:
    _err = traceback.format_exc()

if not _err:
    for item in json.loads(__tests_json__):
        try:
            ok = bool(eval(item["expr"], _ns))
            _results.append({"label": item["label"], "ok": ok, "error": "" if ok else f"Failed assertion: {item['expr']}"})
        except Exception as exc:
            _results.append({"label": item["label"], "ok": False, "error": f"{type(exc).__name__}: {exc}"})

json.dumps({"stdout": _buf.getvalue(), "error": _err, "results": _results})
`;
      const rawRes = await py.runPythonAsync(runnerPy);
      const parsed = JSON.parse(String(rawRes || '{}'));
      const stdoutHtml = parsed.stdout
        ? `<div class="py-stdout"><strong>stdout:</strong><pre>${esc(parsed.stdout)}</pre></div>`
        : '';

      if (parsed.error) {
        outEl.innerHTML = `${stdoutHtml}<div class="py-err"><pre>${esc(parsed.error)}</pre></div>`;
      } else {
        const results = Array.isArray(parsed.results) ? parsed.results : [];
        const allPass = results.length > 0 && results.every((r) => r.ok);
        if (allPass && !prog.solved.includes(ex.id)) {
          prog.solved.push(ex.id);
          saveProgress();
          renderSidebar();
        }
        const testsHtml = results.map((r) => (
          `<div class="py-test-row ${r.ok ? 'is-pass' : 'is-fail'}"><strong>${r.ok ? 'PASS' : 'FAIL'}</strong> <span>${esc(r.label)}</span>${r.error ? ` <code>${esc(r.error)}</code>` : ''}</div>`
        )).join('');
        const banner = allPass
          ? `<div class="intl-arb-pill is-strong" style="margin-bottom:8px">${esc(t('All tests passed! Ready for the next exercise.', 'Alle tester bestått! Klar for neste oppgave.'))}</div>`
          : '';
        outEl.innerHTML = `${banner}${testsHtml}${stdoutHtml}`;
      }
    } catch (err) {
      outEl.innerHTML = `<div class="py-err">${esc(String(err?.message || err))}</div>`;
    } finally {
      running = false;
      if (runBtn) runBtn.disabled = false;
    }
  }

  function init() {
    const editor = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('py-editor'));
    if (!editor) return;

    document.addEventListener('click', (ev) => {
      const target = /** @type {HTMLElement | null} */ (ev.target);
      const btn = target?.closest('[data-py-idx]');
      if (btn) {
        activeIdx = Number(btn.getAttribute('data-py-idx')) || 0;
        renderActiveExercise();
      }
    });

    editor.addEventListener('input', () => {
      const ex = EXERCISES[activeIdx];
      if (ex) {
        prog.drafts[ex.id] = editor.value;
        saveProgress();
      }
    });

    editor.addEventListener('keydown', (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
        ev.preventDefault();
        void runCode();
        return;
      }
      if (ev.key === 'Tab') {
        ev.preventDefault();
        const start = editor.selectionStart;
        const end = editor.selectionEnd;
        editor.value = `${editor.value.slice(0, start)}    ${editor.value.slice(end)}`;
        editor.selectionStart = editor.selectionEnd = start + 4;
      }
    });

    document.getElementById('py-run-btn')?.addEventListener('click', () => void runCode());
    document.getElementById('py-hint-btn')?.addEventListener('click', () => {
      const el = document.getElementById('py-hint-box');
      if (el) el.hidden = !el.hidden;
    });
    document.getElementById('py-sol-btn')?.addEventListener('click', () => {
      const el = document.getElementById('py-solution-box');
      if (el) el.hidden = !el.hidden;
    });
    document.getElementById('py-reset-btn')?.addEventListener('click', () => {
      const ex = EXERCISES[activeIdx];
      if (!ex) return;
      delete prog.drafts[ex.id];
      saveProgress();
      renderActiveExercise();
    });
    document.getElementById('py-next-btn')?.addEventListener('click', () => {
      activeIdx = (activeIdx + 1) % EXERCISES.length;
      renderActiveExercise();
    });

    window.addEventListener('study-os-lang-change', renderActiveExercise);
    renderActiveExercise();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
