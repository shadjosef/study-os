/* Study-OS Number-Anchored Recall Skeleton (`window.StudyRefSkeleton`).
 *
 * Scoped to the Notes tab (`#view-references`): transforms any Reference Sheet
 * into a collapsed-by-default active-recall framework outline where students
 * see ONLY the structural count badge (e.g. `3`, `4`, `5`, `3+4`) and framework
 * title first, recite every numbered item from memory, then expand to verify,
 * inspect the Exam/MCQ trap, mark `Nailed` / `Retry`, or jump directly back to
 * that exact section in Notes.
 *
 * Strict Anti-Hallucination Provenance Model:
 *   1. `curated`: Syllabus-verified skeletons (e.g. BI Oslo EXC 3460 — 62
 *      frameworks across Lessons 1–14, mapped verbatim to Notes headings).
 *   2. `auto`: Deterministic Markdown extractor pulling ONLY explicit numbered
 *      lists, named concept tables, or count-matched bold bullet frameworks
 *      from the loaded sheet — NEVER fabricating fake counts from prose.
 *   3. `custom`: Student-added or verified-JSON-imported frameworks stored
 *      locally per sheet (`localStorage`), plus a strict anti-hallucination
 *      AI extraction prompt helper when a sheet has no skeleton yet.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.StudyRefSkeleton = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STATE_STORAGE_KEY = 'study-os-ref-skeleton-state-v1';
  const CUSTOM_STORAGE_KEY = 'study-os-ref-skeleton-custom-v1';
  const SPLIT_PREF_KEY = 'study-os-ref-skeleton-split-pref-v1';
  const SPLIT_RATIO_KEY = 'study-os-ref-skeleton-split-ratio-v1';

  // ─── Curated, Syllabus-Verified Skeletons ──────────────────────────────────
  /** @type {Record<string, { label: string, subtitle: string, frameworks: Array<any> }>} */
  const CURATED_SKELETONS = {
    'exc3460-obsidian/exc3460 - organizational behavior and leadership.md': {
      label: 'Curated · BI Oslo Autumn 2026',
      subtitle: 'All frameworks verified against BI Oslo EXC 3460 lectures, async cases & Robbins & Judge 19e.',
      frameworks: [
        // LESSON 1
        {
          id: 'ob-l1-levels', sectionNum: 1, sectionLabel: 'L1', sectionTitle: 'Lesson 1 · Intro to OB', count: '3',
          heading: '1.1 Defining Organizational Behaviour and Its Three Levels',
          title: 'Three Nested Levels of OB (+ 3 Organization Hallmarks)',
          items: [
            '1. Individual (Micro): personality, perception, attitudes, motivation, decision-making',
            '2. Group / Team (Meso): dynamics, teams, psych safety, leadership, communication, power, conflict',
            '3. Organizational System (Macro): culture, structure, technology/algorithms, HR, change',
            '3 Org Hallmarks: (1) Social unit, (2) Goal-directed, (3) Structured & coordinated activity',
          ],
          trap: 'A demographic group ("all 50-year-olds in Oslo") is NOT an organization. Blaming only a waiter for bad café service = Fundamental Attribution Error.',
        },
        {
          id: 'ob-l1-disciplines', sectionNum: 1, sectionLabel: 'L1', sectionTitle: 'Lesson 1 · Intro to OB', count: '4',
          heading: '1.1 Defining Organizational Behaviour and Its Three Levels',
          title: 'Four Contributing Disciplines to OB',
          items: [
            '1. Psychology → Individual level (learning, perception, personality, stress, motivation)',
            '2. Social Psychology → Group level (attitude change, communication, trust, power, conflict)',
            '3. Sociology → Group & Org System (teams, formal org theory, technology, culture, change)',
            '4. Anthropology → Group & Org System (comparative values, cross-cultural analysis, org culture)',
          ],
          trap: 'Psychology = Individual; Social Psychology = Group; Sociology & Anthropology = Group + Organization System.',
        },
        {
          id: 'ob-l1-ebm', sectionNum: 1, sectionLabel: 'L1', sectionTitle: 'Lesson 1 · Intro to OB', count: '4+5',
          heading: '1.2 Systematic Study, Evidence-Based Management (EBM), and Intuition',
          title: 'Evidence-Based Management (EBM): 4 Sources & 5-Step Diagnosis',
          items: [
            '4 EBM Sources: (1) Scientific research, (2) Org data, (3) Stakeholder input, (4) Professional expertise',
            '5-Step Diagnosis: Listen → Observe → Analyze data → Compare with research → Synthesize root causes',
          ],
          trap: 'Contingency Rule: NEVER pick universal "always" OB claims — X → Y depends on Contingency Variable Z. MBWA is Mostly MYTH.',
        },
        {
          id: 'ob-l1-fayol', sectionNum: 1, sectionLabel: 'L1', sectionTitle: 'Lesson 1 · Intro to OB', count: '4',
          heading: "1.4 Managers' Work: Fayol, Mintzberg, Katz, and Luthans",
          title: "Fayol's Four Management Functions",
          items: [
            '1. Planning: define goals, overall strategy, coordinate plans',
            '2. Organizing: what tasks, who does them, grouping, reporting lines, decision authority',
            '3. Leading: motivate, direct, choose communication channels, resolve conflicts',
            '4. Controlling: monitor performance, compare to goals, correct deviations',
          ],
          trap: 'Setting goals/strategy = Planning; resolving conflicts & motivating = Leading.',
        },
        {
          id: 'ob-l1-mintzberg', sectionNum: 1, sectionLabel: 'L1', sectionTitle: 'Lesson 1 · Intro to OB', count: '10',
          heading: "1.4 Managers' Work: Fayol, Mintzberg, Katz, and Luthans",
          title: "Mintzberg's Ten Managerial Roles (in 3 Categories)",
          items: [
            'Interpersonal (3): Figurehead, Leader, Liaison',
            'Informational (3): Monitor, Disseminator, Spokesperson',
            'Decisional (4): Entrepreneur, Disturbance Handler, Resource Allocator, Negotiator',
          ],
          trap: 'Disseminator sends info INWARD; Spokesperson represents the unit OUTWARD.',
        },
        {
          id: 'ob-l1-katz-luthans', sectionNum: 1, sectionLabel: 'L1', sectionTitle: 'Lesson 1 · Intro to OB', count: '3+4',
          heading: "1.4 Managers' Work: Fayol, Mintzberg, Katz, and Luthans",
          title: "Katz's 3 Management Skills + Luthans' 4 Activities (Effective vs Successful)",
          items: [
            'Katz 3 Skills: Technical (entry), Human/People (vital at ALL levels), Conceptual (top executives)',
            'Luthans 4 Activities: Traditional Mgmt, Communication, HRM, Networking',
            'Successful (fast promotion): 48% Networking | Effective (unit performance & satisfaction): 44% Communication + 26% HRM',
          ],
          trap: 'Fastest promoted (Successful = 48% Networking) ≠ highest team performance (Effective = 44% Communication).',
        },

        // LESSON 2
        {
          id: 'ob-l2-maint', sectionNum: 2, sectionLabel: 'L2', sectionTitle: 'Lesson 2 · Organizational Culture', count: '3+3',
          heading: '2.2 Culture Creation, Maintenance, and Socialization',
          title: '3 Culture Maintenance Mechanisms + 3 Socialization Stages',
          items: [
            "3 Maintenance Mechanisms (after Founder's Philosophy): (1) Selection criteria, (2) Top management actions, (3) Socialization",
            '3 Socialization Stages: (1) Prearrival → (2) Encounter (highest reality shock!) → (3) Metamorphosis',
            '2 Bundles: Institutionalized (Formal/Collective/Fixed/Serial/Divestiture → conformity) vs Individualized (Informal/Individual/Variable/Random/Investiture → innovation)',
          ],
          trap: 'Culture is DESCRIPTIVE (what norms exist); Job Satisfaction is EVALUATIVE (how you feel about it). Strong culture can HURT during change/M&A.',
        },
        {
          id: 'ob-l2-schein', sectionNum: 2, sectionLabel: 'L2', sectionTitle: 'Lesson 2 · Organizational Culture', count: '3',
          heading: '2.3 The Culture Iceberg, Workspaces, Ceremonies & Tall vs. Flat Hierarchies',
          title: "Schein's Three Levels of Culture (Iceberg)",
          items: [
            '1. Artifacts (visible above water): offices, dress codes, rituals, jargon, org charts',
            '2. Espoused Beliefs & Values (mid-layer): stated mission, slogans, ethics codes (compare vs Enacted Values!)',
            '3. Basic Underlying Assumptions (invisible bedrock): unconscious, taken-for-granted survival beliefs',
          ],
          trap: 'When Espoused Values (wall posters) clash with Enacted Values (what gets rewarded), employees ALWAYS follow Enacted Values.',
        },
        {
          id: 'ob-l2-cvf', sectionNum: 2, sectionLabel: 'L2', sectionTitle: 'Lesson 2 · Organizational Culture', count: '4',
          heading: '2.1 Organizational Culture as Social Control ("How We Do Things Around Here")',
          title: 'Competing Values Framework (CVF) — 4 Cultures',
          items: [
            '1. Clan (Internal + Flexibility): family-like, collaborative → high attitudes/innovation, weaker short-term profit',
            '2. Adhocracy (External + Flexibility): entrepreneurial, creative → high innovation, weaker efficiency',
            '3. Market (External + Stability): competitive, goal-driven → high quality, customer satisfaction & profit',
            '4. Hierarchy (Internal + Stability): rule-bound, structured → high quality, efficiency & revenue growth',
          ],
          trap: 'Check the two axes first: Internal vs External focus × Flexibility vs Stability control.',
        },
        {
          id: 'ob-l2-groysberg', sectionNum: 2, sectionLabel: 'L2', sectionTitle: 'Lesson 2 · Organizational Culture', count: '8',
          heading: '2.6 Groysberg et al. (2018): Eight Culture Styles',
          title: 'Groysberg et al. (2018) Eight Culture Styles',
          items: [
            'Flex + Interdependent: (1) Caring (Disney), (2) Purpose (Whole Foods)',
            'Flex + Independent: (3) Learning (Tesla), (4) Enjoyment (Zappos)',
            'Stability + Independent: (5) Results (GSK), (6) Authority (Huawei)',
            "Stability + Interdependent: (7) Safety (Lloyd's), (8) Order (SEC)",
          ],
          trap: '4 Culture Types in firms: Dominant culture, Departmental subcultures, Counter-cultures (reject dominant), Professional cultures. Org tenure ≠ industry tenure!',
        },
        {
          id: 'ob-l2-levers', sectionNum: 2, sectionLabel: 'L2', sectionTitle: 'Lesson 2 · Organizational Culture', count: '4',
          heading: '2.7 Four Culture-Change Levers (& Async Reflection)',
          title: 'Four Coordinated Culture-Change Levers',
          items: [
            '1. Leadership (visible modeling & crisis behavior)',
            '2. Communication & Behavior (new stories, rewarding new habits/dissent)',
            '3. HR Practices (rewriting hiring, onboarding, promotion, appraisal metrics)',
            '4. Symbols (offices, titles, rituals, ceremonies — e.g. Dynegy marble desk → cubicle)',
          ],
          trap: 'Changing surface symbols alone without HR incentives and leadership modeling fails. "Culture is forever" = FALSE.',
        },

        // LESSON 3
        {
          id: 'ob-l3-perc-factors', sectionNum: 3, sectionLabel: 'L3', sectionTitle: 'Lesson 3 · Perception & Personality', count: '3+3',
          heading: '3.1 Perception Mechanics: Bottom-Up, Top-Down, and Selective Blindness',
          title: '3 Perception Factors + 3 Third-Place Qualities (De Molli)',
          items: [
            '3 Factors Shaping Perception: Perceiver (motives/expectations), Target (salience/contrast), Situation (context)',
            'Gestalt Figure-Ground + Bottom-Up (data) vs Top-Down (schemas → Invisible Gorilla inattentional blindness)',
            '3 Third-Place Qualities (De Molli & De Paoli, 2021): (1) Emotional proximity, (2) Feeling at home, (3) Feeling in a bubble',
            'Workspace stats: High ceilings (3m > 2m) boost abstract creativity; natural light +78% wellness / +70% perf; biophilic +15% creativity',
          ],
          trap: 'People react to what they PAY ATTENTION TO, not objective reality. High ceilings stimulate abstract/creative thought.',
        },
        {
          id: 'ob-l3-kelley', sectionNum: 3, sectionLabel: 'L3', sectionTitle: 'Lesson 3 · Perception & Personality', count: '3',
          heading: "3.2 Kelley's Attribution Theory and Bias Traps",
          title: "Kelley's Attribution Theory (3 Covariation Cues)",
          items: [
            '1. Distinctiveness: behaves this way ONLY on this task (High → External) or across ALL tasks (Low → Internal)?',
            '2. Consensus: do PEERS behave the same way (High → External) or ONLY this person (Low → Internal)?',
            '3. Consistency: happens EVERY time over time (High → stable cause) or rare fluke (Low → temporary external)?',
          ],
          trap: 'Pure Internal = Low Distinctiveness + Low Consensus + High Consistency. Pure External = High + High + High. High Dist + Low Cons + High Consist = Person-in-specific-context.',
        },
        {
          id: 'ob-l3-attr-bias', sectionNum: 3, sectionLabel: 'L3', sectionTitle: 'Lesson 3 · Perception & Personality', count: '3',
          heading: "3.2 Kelley's Attribution Theory and Bias Traps",
          title: 'Three Attribution Biases (Who Judges Whom?)',
          items: [
            '1. Fundamental Attribution Error (FAE): judging OTHERS → underestimate situation, overestimate internal traits',
            '2. Actor–Observer Effect: same event → observer blames your traits; YOU (actor) see situational constraints',
            '3. Self-Serving Bias: judging OUR OWN outcomes → credit success to internal skill, blame failure on external luck',
          ],
          trap: 'Self-Serving = OUR OWN success/failure split; FAE = judging OTHER people’s behavior.',
        },
        {
          id: 'ob-l3-shortcuts', sectionNum: 3, sectionLabel: 'L3', sectionTitle: 'Lesson 3 · Perception & Personality', count: '5',
          heading: '3.3 Shortcuts in Judging Others & The Pygmalion Self-Fulfilling Prophecy',
          title: 'Five Perceptual Shortcuts (+ Pygmalion vs Golem)',
          items: [
            '1. Selective Perception (spot what matches your interests/role)',
            '2. Halo / Horns Effect (1 positive or negative trait colors everything — neutral trait does NOT trigger it!)',
            '3. Contrast Effect (judged relative to person just interviewed before them)',
            '4. Projection (attributing your own feelings/traits to others)',
            '5. Stereotyping (judging by group — even positive stereotypes cause choking under pressure!)',
            'Self-Fulfilling Prophecy: Pygmalion/Rosenthal (high expectations → high perf) vs Golem (low → collapse)',
          ],
          trap: 'Interview decisions barely change after the first 4–5 minutes. Structured mechanical scoring beats subjective judgment by 50%.',
        },
        {
          id: 'ob-l3-big5', sectionNum: 3, sectionLabel: 'L3', sectionTitle: 'Lesson 3 · Perception & Personality', count: '5',
          heading: '3.4 Personality Frameworks: Big Five vs. MBTI & Dark Triad',
          title: 'Big Five Personality (OCEAN) + HEXACO & Recruiting Rule',
          items: [
            'O — Openness (Explorer ↔ Preserver): training proficiency, adaptability, creativity',
            'C — Conscientiousness (Focused ↔ Flexible): #1 STRONGEST predictor of overall job performance!',
            'E — Extraversion (Extravert ↔ Introvert): #1 STRONGEST predictor of leadership emergence',
            'A — Agreeableness (Adapter ↔ Challenger): high OCB/service, LOWER career earnings',
            'N — Emotional Stability (Resilient ↔ Reactive): higher job/life satisfaction, lower burnout',
            'HEXACO adds Honesty-Humility (H). MBTI/DiSC lack hiring validity! Rule: TRAIT → BEHAVIOUR → JOB REQUIREMENT.',
          ],
          trap: 'Conscientiousness = #1 job performance; Extraversion = #1 leadership emergence; Agreeableness = lower earnings; High Self-Monitors = faster promotions but LOWER org commitment!',
        },

        // LESSON 4
        {
          id: 'ob-l4-tuckman', sectionNum: 4, sectionLabel: 'L4', sectionTitle: 'Lesson 4 · Groups & Teams', count: '5',
          heading: '4.2 Group Development: Tuckman vs. Punctuated Equilibrium',
          title: "Tuckman's 5 Group Stages (vs. Punctuated Equilibrium)",
          items: [
            '1. Forming (uncertainty over purpose/leadership)',
            '2. Storming (conflict over control & tasks → hierarchy crystallizes)',
            '3. Norming (cohesion & shared norms solidify)',
            '4. Performing (energy fully on task execution)',
            '5. Adjourning (wrap up & disband)',
            'VS. Punctuated Equilibrium (Gersick): Temporary DEADLINE groups → Phase 1 inertia → sharp 50% MIDPOINT transition → Phase 2 → final burst!',
          ],
          trap: 'Temporary group + fixed deadline + Phase 1 inertia + sudden midpoint shift = ALWAYS Punctuated Equilibrium, never Tuckman.',
        },
        {
          id: 'ob-l4-props', sectionNum: 4, sectionLabel: 'L4', sectionTitle: 'Lesson 4 · Groups & Teams', count: '6',
          heading: '4.3 Six Group Properties: Roles, Norms, Status, Size, Cohesiveness & Diversity',
          title: 'Six Group Properties (+ Social-Loafing Remedies)',
          items: [
            '1. Roles (role perception, psychological contract, role conflict; burnout peaks at age 25)',
            '2. Norms (pivotal vs peripheral; Asch conformity drops ~75% with 1 ally; Team Charter "START SMART" 3 parts)',
            '3. Status (power, contribution ability, valued personal characteristics)',
            '4. Size (Social Loafing [Ringelmann] vs Social Facilitation; small 5–7 = fast action, large = fact-finding)',
            '5. Cohesiveness (interacts with Performance Norms!)',
            '6. Diversity (surface vs deep-level faultlines)',
            'Social-Loafing Key Remedies (Simms & Nichols): individual identifiability, small size, clear standard, "Reward, don\'t punish"!',
          ],
          trap: 'Intergroup threat/competition INCREASES internal cohesiveness. Contingent rewards deter social loafing; punishment does NOT.',
        },
        {
          id: 'ob-l4-coh-norms', sectionNum: 4, sectionLabel: 'L4', sectionTitle: 'Lesson 4 · Groups & Teams', count: '4',
          heading: '4.3 Six Group Properties: Roles, Norms, Status, Size, Cohesiveness & Diversity',
          title: 'Cohesiveness × Performance Norms (2×2 Matrix)',
          items: [
            '1. High Cohesiveness + High Perf Norms → HIGH productivity (best)',
            '2. Low Cohesiveness + High Perf Norms → MODERATE productivity',
            '3. Low Cohesiveness + Low Perf Norms → LOW-TO-MODERATE productivity',
            '4. High Cohesiveness + Low Perf Norms → LOW productivity (tightly bonded slacking — worst!)',
          ],
          trap: 'High cohesiveness is ONLY good when performance norms are high; with low norms it creates the WORST productivity.',
        },
        {
          id: 'ob-l4-group-traps', sectionNum: 4, sectionLabel: 'L4', sectionTitle: 'Lesson 4 · Groups & Teams', count: '2+4',
          heading: '4.4 Group Decision-Making Traps: Groupthink vs. Groupshift',
          title: 'Groupthink vs Groupshift + 4 Steps of Nominal Group Technique (NGT)',
          items: [
            "Groupthink (Janis): consensus pressure kills dissent (self-censorship, mindguards). Fix: <10 people, leader speaks LAST, Devil's Advocate",
            'Groupshift (Polarization): discussion pushes group toward a MORE EXTREME version of its initial leaning (riskier OR more cautious)',
            'NGT 4 Steps: (1) Silent independent writing → (2) Round-robin listing (no critique) → (3) Clarify → (4) Silent voting/ranking',
          ],
          trap: 'Junior managers hiding doubts because senior execs sound excited = Groupthink (self-censorship). Minority influence wins via CONSISTENCY.',
        },
        {
          id: 'ob-l4-wg-wt', sectionNum: 4, sectionLabel: 'L4', sectionTitle: 'Lesson 4 · Groups & Teams', count: '4+3',
          heading: '4.5 Work Groups vs. Work Teams & Team Effectiveness Model (R&J Ch. 10)',
          title: 'Work Group vs Work Team (4 Dimensions) + 3 Team Effectiveness Pillars',
          items: [
            '4 Contrast Axes: Goal (share info vs collective perf), Synergy (neutral/neg vs POSITIVE), Accountability (individual vs indiv + MUTUAL), Skills (random vs complementary)',
            '3 Team Tests: Complexity (>1 person better), Common purpose, Interdependence (Soccer = Team; Bowling = Work Group)',
            '3 Team Effectiveness Pillars: Context (resources, trust, rewards) + Composition (C/O/A, size 5–9, 13 roles) + Process (shared mental models, reflexivity, collective mindfulness)',
          ],
          trap: '5 Team Types: Problem-solving, Self-managed, Cross-functional, Virtual, Multiteam systems. Collective mindfulness boosts psych safety.',
        },
        {
          id: 'ob-l4-psych-safety', sectionNum: 4, sectionLabel: 'L4', sectionTitle: 'Lesson 4 · Groups & Teams', count: '4',
          heading: '4.6 Psychological Safety × Accountability (Edmondson, 1999)',
          title: "Edmondson's Psychological Safety × Accountability Zones (2×2)",
          items: [
            '1. Apathy Zone (Low Safety + Low Standards): disengagement, minimum compliance',
            '2. Comfort Zone (High Safety + Low Standards): nice & friendly, polite complacency, mediocre output',
            '3. Anxiety Zone (Low Safety + High Standards): fear, hidden mistakes, burnout (Theranos/NASA!)',
            '4. Learning & High-Performance Zone (High Safety + High Standards): candid dissent, fast error detection',
          ],
          trap: 'Psychological safety is NOT "being nice" or lowering standards — without high accountability it is just the Comfort Zone! #1 predictor in Google Project Aristotle.',
        },

        // LESSON 5
        {
          id: 'ob-l5-behav', sectionNum: 5, sectionLabel: 'L5', sectionTitle: 'Lesson 5 · Leadership Part 1', count: '2+2',
          heading: '5.2 Trait Theories vs. Behavioral Theories (Ohio State & Michigan)',
          title: 'Behavioral Theories (Ohio State 2 vs Michigan 2) + Romance of Leadership',
          items: [
            'Ohio State (2): Initiating Structure (task/roles/deadlines) & Consideration (trust/warmth/respect)',
            'Michigan (2): Production-oriented vs Employee-oriented (stronger link to productivity & satisfaction)',
            'Romance of Leadership (Meindl et al., 1985): people over-attribute extreme wins AND losses to leaders (2%→10%→25% sales study; reverse causality)',
          ],
          trap: 'Management = copes with COMPLEXITY (order/budgets); Leadership (Kotter) = copes with CHANGE (vision/alignment). Primary Colours: 0 of ~100 execs scored 5/5 in all 3 domains.',
        },
        {
          id: 'ob-l5-fiedler', sectionNum: 5, sectionLabel: 'L5', sectionTitle: 'Lesson 5 · Leadership Part 1', count: '3',
          heading: '5.3 Contingency Models: Fiedler, Hersey–Blanchard, and Path–Goal',
          title: "Fiedler's Contingency Model (FIXED LPC + 3 Control Dimensions)",
          items: [
            'Style is FIXED (LPC): Low LPC = Task-oriented; High LPC = Relationship-oriented → replace leader or change situation!',
            '3 Situational Control Dimensions (in weight order): (1) Leader-Member Relations (most important), (2) Task Structure, (3) Position Power',
            'Fit Law across Octants I–VIII: Low LPC (Task) wins at EXTREMES (I–III Very High & VIII Very Low); High LPC (Relationship) wins in MODERATE control (IV–VII)',
          ],
          trap: 'Fiedler = FIXED style; Hersey-Blanchard = ADAPTABLE style. Task-oriented wins at BOTH high AND low control extremes!',
        },
        {
          id: 'ob-l5-slt', sectionNum: 5, sectionLabel: 'L5', sectionTitle: 'Lesson 5 · Leadership Part 1', count: '4',
          heading: '5.3 Contingency Models: Fiedler, Hersey–Blanchard, and Path–Goal',
          title: 'Hersey–Blanchard Situational Leadership (SLII — 4 Styles)',
          items: [
            '1. Telling / Directing (High Task, Low Rel): NOT competent yet, BUT COMMITTED (enthusiastic beginner)',
            '2. Selling / Coaching (High Task, High Rel): SOME competence, LOW commitment/motivation (discouraged learner)',
            '3. Participating / Supporting (Low Task, High Rel): COMPETENT, variable commitment/insecure → share voice',
            '4. Delegating (Low Task, Low Rel): COMPETENT AND COMMITTED → turn over responsibility',
          ],
          trap: 'Watch the Telling vs Selling flip! Telling = enthusiastic novice (low skill, HIGH commitment); Selling = discouraged learner (some skill, LOW commitment).',
        },
        {
          id: 'ob-l5-pathgoal', sectionNum: 5, sectionLabel: 'L5', sectionTitle: 'Lesson 5 · Leadership Part 1', count: '4',
          heading: '5.3 Contingency Models: Fiedler, Hersey–Blanchard, and Path–Goal',
          title: "House's Path–Goal Theory (4 Styles)",
          items: [
            '1. Directive (best for ambiguous/unclear tasks)',
            '2. Supportive (best for stressful, frustrating, or routine tasks)',
            '3. Participative (best for experienced/expert subordinates)',
            '4. Achievement-Oriented (sets challenging stretch goals for high-ability staff)',
          ],
          trap: 'Crisis leadership (R&J): Glass Cliff ("think crisis–think female"); lean on transactional clarity + accept responsibility with SADNESS (not denial/anger).',
        },
        {
          id: 'ob-l5-fullrange', sectionNum: 5, sectionLabel: 'L5', sectionTitle: 'Lesson 5 · Leadership Part 1', count: '1+3+4',
          heading: '5.5 Full-Range Leadership Model (Laissez-Faire, Transactional, Transformational)',
          title: "Full-Range Leadership Model (Laissez-Faire + 3 Transactional + 4 I's)",
          items: [
            'Passive (1): Laissez-Faire (avoids decisions, abdicates)',
            'Transactional (3): MBE-Passive (intervenes after failure), MBE-Active (monitors errors), Contingent Reward (strongest transactional trust builder)',
            "Transformational 4 I's: (1) Idealized Influence, (2) Inspirational Motivation, (3) Intellectual Stimulation, (4) Individualized Consideration",
          ],
          trap: 'Augmentation Effect: Transformational builds ON TOP OF Transactional (not instead of it!). Individualized Consideration = listening mode.',
        },
        {
          id: 'ob-l5-trust-subs', sectionNum: 5, sectionLabel: 'L5', sectionTitle: 'Lesson 5 · Leadership Part 1', count: '3+3',
          heading: '5.6 Positive Ethics-Anchored Styles & Substitutes for Leadership',
          title: 'Trust (3 Levels + 3 Pillars) + Substitutes vs Neutralizers + Meta-Evidence',
          items: [
            '3 Trust Levels: (1) Deterrence-based (fragile) → (2) Knowledge-based → (3) Identification-based (strongest)',
            '3 Trust Pillars: Integrity, Benevolence, Ability (apology repairs ABILITY failure, rarely repairs INTEGRITY breach!)',
            'Substitutes (expertise/SOPs/teams replace leader positively) vs Neutralizers (distance/no budget block leader)',
            'Critical Studies: Eva (2025) 12 measures share affective LMX core; Haslam (2024) 8 Zombie Leadership axioms; Arnulf (2014 BI!) 60–86% semantic overlap',
          ],
          trap: 'Mandatory + hands-on leadership training beats voluntary lectures. Saying nothing after a trust breach NEVER works.',
        },

        // LESSON 6
        {
          id: 'ob-l6-weber-charisma', sectionNum: 6, sectionLabel: 'L6', sectionTitle: 'Lesson 6 · Leadership Part 2', count: '3+4',
          heading: '6.1 Charismatic Leadership (Weber & Robbins & Judge)',
          title: "Weber's 3 Authority Types + R&J's 4 Charismatic Leader Behaviors",
          items: [
            'Weber 3 Authorities: (1) Traditional (custom/monarchy), (2) Legal-Rational (rules/bureaucracy), (3) Charismatic (extraordinary gift)',
            'R&J 4 Charismatic Behaviors: (1) Vision & articulation, (2) Personal risk/self-sacrifice, (3) Sensitivity to follower needs, (4) Unconventional behavior',
            'Socialized Charisma (collective, empowering) vs Personalized Charisma (ego-driven, authoritarian)',
          ],
          trap: 'Charisma is BOTH born (traits) AND trainable (framing, metaphors, voice/posture).',
        },
        {
          id: 'ob-l6-menges', sectionNum: 6, sectionLabel: 'L6', sectionTitle: 'Lesson 6 · Leadership Part 2', count: '3+4',
          heading: '6.2 Menges, Kilduff, Kern & Bruch (2015): Awe and the Awestruck Effect',
          title: 'Menges et al. (2015) Awestruck Effect: 3-Step Cascade + 4 Tactics + 4 Traps',
          items: [
            '3-Step Cascade: Charisma → Awe → (1) Attention narrows → (2) The self shrinks → (3) Deference rises',
            '4 Awe Tactics (Theranos): (1) Rhetorical tactics, (2) Exceptional performance, (3) Problem reframing, (4) Self-sacrifice',
            '4 Empirical Traps: Illusion of learning (felt 68% vs 56% recall; normal 55% vs 60%), negative-emotion charisma (fear/anger), 2× cheating, Emotional Suppression ("hearts stirred, faces blank")',
          ],
          trap: '"Inspire in the morning → won\'t hear bad news in the afternoon." Individualized Consideration beats Charisma for upward bad news!',
        },
        {
          id: 'ob-l6-fire-kelley', sectionNum: 6, sectionLabel: 'L6', sectionTitle: 'Lesson 6 · Leadership Part 2', count: '3+5',
          heading: '6.4 Followership: Blom & Alvesson and Kelley (1988/1992)',
          title: "Charisma on Fire (3) + Kelley's 5 Followership Styles (+ Blom & Alvesson)",
          items: [
            'Klein & House "Charisma on Fire" (3): Spark (leader) + Fuel (susceptible followers) + Oxygen (crisis/weak governance)',
            'Blom & Alvesson "Leadership On Demand": followers INITIATE (seek ambiguity relief) or INHIBIT (ignore managers)',
            'Kelley 5 Followership Styles (Independent/Dependent × Active/Passive): (1) Exemplary (Indep+Active), (2) Alienated (Indep+Passive), (3) Conformist "Yes-People" (Dep+Active → enables Groupthink!), (4) Passive "Sheep" (Dep+Passive), (5) Pragmatist (Moderate)',
          ],
          trap: 'Conformists (active + dependent uncritical) are the #1 enablers of destructive leaders & Groupthink.',
        },
        {
          id: 'ob-l6-einarsen', sectionNum: 6, sectionLabel: 'L6', sectionTitle: 'Lesson 6 · Leadership Part 2', count: '4',
          heading: '6.5 Destructive Leadership (Einarsen), Dark Triad & The Toxic Triangle',
          title: "Einarsen's Destructive Leadership 2×2 (+ Laissez-Faire Debate)",
          items: [
            '1. Constructive (+Org / +Sub): supports firm goals AND employee well-being',
            '2. Tyrannical (+Org / −Sub): hits corporate quotas by bullying/overworking staff',
            "3. Supportive-Disloyal (−Org / +Sub): spoils staff with perks/slacking at the organization's expense",
            '4. Derailed (−Org / −Sub): harms BOTH (bullying + fraud/sabotage/embezzlement)',
            'Laissez-Faire Debate: Skogstad (2007) = YES destructive (passive indirect aggression → ambiguity & peer bullying); Krasikova (2013) = NO (Sins of Commission = destructive vs Sins of Omission = laissez-faire)',
          ],
          trap: 'Tyrannical = pro-org/anti-staff; Supportive-Disloyal = anti-org/pro-staff; Abusive Supervision = hostile verbal/nonverbal (EXCLUDES physical contact!).',
        },
        {
          id: 'ob-l6-dark-toxic', sectionNum: 6, sectionLabel: 'L6', sectionTitle: 'Lesson 6 · Leadership Part 2', count: '3+3+3',
          heading: '6.5 Destructive Leadership (Einarsen), Dark Triad & The Toxic Triangle',
          title: 'Dark Triad (3) + HDS Derailer Clusters (3 / 11 traits) + Toxic Triangle (3)',
          items: [
            'Dark Triad (3): Machiavellianism (ends justify means), Narcissism (grandiose/fragile ego, low EQ), Psychopathy (no empathy/remorse; 21% in Snakes in Suits)',
            'HDS (11 derailers emerging UNDER STRESS, 3 Horney Clusters): Moving Away (5, public sector), Moving Against (4, private sector), Moving Towards (2: Diligent, Dutiful)',
            'Toxic Triangle (Padilla, 2007 — 3): (1) Destructive Leaders + (2) Susceptible Followers (Conformers + Colluders) + (3) Conducive Environments',
          ],
          trap: 'Fix exaggerated normal traits with COACHING; fix Dark Triad with SELECTION/SCREENING. Conformers = weak/vulnerable; Colluders = share agenda for personal gain.',
        },

        // LESSON 7
        {
          id: 'ob-l7-abc-comm', sectionNum: 7, sectionLabel: 'L7', sectionTitle: 'Lesson 7 · Attitudes, Emotions & Stress', count: '3+3',
          heading: '7.1 Job Attitudes (ABC Model), Moderators, and Major OB Attitudes (R&J Ch. 3)',
          title: 'ABC Attitude Components (3) + Organizational Commitment (3)',
          items: [
            'ABC Model (3): Affective (feeling), Behavioral (intention to act), Cognitive (belief/description)',
            '5 Major Job Attitudes: Job Satisfaction (1 global item = valid as facet sum!), Job Involvement, Psych Empowerment, Org Commitment, POS/Engagement',
            '3 Commitment Types: (1) Affective ("WANT to" — best!), (2) Continuance ("NEED to / cost to leave"), (3) Normative ("OUGHT to / moral duty")',
          ],
          trap: 'Cognitive Dissonance (Festinger) moderated by 3 factors: importance, personal control, rewards. Happy workers → profits MEDIATED by engagement.',
        },
        {
          id: 'ob-l7-evln', sectionNum: 7, sectionLabel: 'L7', sectionTitle: 'Lesson 7 · Attitudes, Emotions & Stress', count: '4',
          heading: '7.2 Cognitive Dissonance & Responses to Dissatisfaction (EVLN, *R&J Ch. 3 p. 130*)',
          title: 'EVLN — Four Responses to Job Dissatisfaction (2×2)',
          items: [
            '1. Exit (Active + Destructive): resigning, job hunting, requesting transfer',
            '2. Voice (Active + Constructive): suggesting fixes, discussing issues with boss',
            '3. Loyalty (Passive + Constructive): optimistically waiting & defending firm publicly',
            '4. Neglect (Passive + Destructive): chronic lateness, absenteeism, reduced effort, errors',
          ],
          trap: 'Loyalty = Passive + Constructive; Neglect = Passive + Destructive.',
        },
        {
          id: 'ob-l7-emotions', sectionNum: 7, sectionLabel: 'L7', sectionTitle: 'Lesson 7 · Attitudes, Emotions & Stress', count: '2+3',
          heading: '7.3 Emotions, Moods, Affective Events Theory (AET), and Emotional Labor (R&J Ch. 4)',
          title: 'Emotional Labor (Surface vs Deep) + AET + Cascading EI (3)',
          items: [
            'Surface Acting (fake displayed smile; felt emotion unchanged) → exhaustion, burnout, insomnia (hits introverts harder!)',
            'Deep Acting (modify true felt emotion via reappraisal) → higher satisfaction & customer rapport',
            'AET: Work Events (hassles/uplifts) → Emotional Reactions → Affect-driven behavior & Job Satisfaction → Judgment-driven behavior',
            'Cascading EI (3): Perceive (Conscientiousness) → Understand (Cognitive Ability) → Regulate (Emotional Stability)',
          ],
          trap: 'Emotions = short, intense, object-directed; Moods = milder, longer background. Positivity offset: mild positive default, yet dwell 5× longer on negative events!',
        },
        {
          id: 'ob-l7-stress', sectionNum: 7, sectionLabel: 'L7', sectionTitle: 'Lesson 7 · Attitudes, Emotions & Stress', count: '4+3',
          heading: '7.4 Stressors, JDCS, COR, Effort–Reward Imbalance & JD-R (Lesson 7 + R&J Ch. 18)',
          title: '4 Stress Models (JDCS, JD-R, COR, ERI) + 3 Burnout Dimensions',
          items: [
            'Challenge Stressors (deadlines/workload → can motivate) vs Hindrance Stressors (red tape/role ambiguity/politics → ALWAYS negative)',
            '4 Stress Models: (1) JDCS (High Demands + Low Control + Low Support = High Strain), (2) JD-R (Health-Impairment Demands vs Motivational Resources), (3) COR (loss hurts more than gain helps), (4) ERI (high effort / low reward)',
            'Maslach Burnout (3): (1) Emotional Exhaustion, (2) Cynicism/Depersonalization, (3) Reduced Personal Efficacy',
          ],
          trap: 'Spillover = inside ONE person (work ↔ home); Crossover = between TWO people (stressing spouse/peers). Inverted-U stress curve has WEAK empirical support!',
        },

        // LESSON 8
        {
          id: 'ob-l8-comm-space', sectionNum: 8, sectionLabel: 'L8', sectionTitle: 'Lesson 8 · Communication & Change', count: '4+3',
          heading: '8.2 Non-Verbal Communication, Proxemics (Hall), and the Allen (2007) Distance Curve',
          title: "Hall's 4 Proxemics Zones + Allen's Distance Curve (3 Comm Types)",
          items: [
            'Watzlawick Axiom 1: "You cannot not communicate." Non-verbal overrides verbal when they conflict.',
            'Hall 4 Spatial Zones: Intimate (0–0.5m), Personal (0.5–1m), Social (1–4m), Public (4m+)',
            'Allen Curve (drops steeply past 20–50m, <0.05 past 40m) — 3 Types: (I) Coordination (survives distance), (II) Information, (III) Inspiration (collapses past ~30m!)',
          ],
          trap: 'Grapevine is ~75% accurate (fix by sharing confirmed facts promptly). Active Listening = Sensing → Processing → Responding; Reflective = affirm feelings + restate + reformulate.',
        },
        {
          id: 'ob-l8-channels', sectionNum: 8, sectionLabel: 'L8', sectionTitle: 'Lesson 8 · Communication & Change', count: '4',
          heading: '8.4 Channel Richness, Automatic vs. Controlled Processing & Digital Media Matrix',
          title: 'Channel Richness Matrix (4 Channels) + 5 Comm Barriers',
          items: [
            '1. In-Person / Video (Highest): conflict, ambiguity, persuasion, Type III brainstorming',
            '2. Phone (High): quick care <30m when impression management in person is difficult',
            '3. Email (Med-Low): multi-recipient updates, post-meeting decisions, SOPs (bad for conflict!)',
            '4. IM / Slack (Low-Med): FYI pings, live availability, co-editing (triggers techno-overload)',
            'Lesson 8 5 Barriers: Gender, Power/status filtering, Physical surroundings, Language/jargon, Cultural diversity (High vs Low context)',
          ],
          trap: '3 Modern R&J Barriers: Information overload (multicommunication), Communication apprehension, Crisis.',
        },
        {
          id: 'ob-l8-resistance', sectionNum: 8, sectionLabel: 'L8', sectionTitle: 'Lesson 8 · Communication & Change', count: '5+5+8',
          heading: '8.5 Change & Communication + Sources of Resistance (R&J Ch. 16)',
          title: 'Resistance to Change (5 Indiv + 5 Org) + 8 Overcoming Tactics',
          items: [
            '5 Individual Sources: Habit, Security, Economic factors, Fear of unknown, Selective info processing',
            '5 Org Sources: Structural inertia, Limited focus of change, Group inertia, Threat to expertise, Threat to power',
            '8 Tactics: (1) Communication, (2) Participation (genuine co-design), (3) Support/commitment, (4) Positive relationships, (5) Fair implementation (procedural/info justice), (6) Manipulation & Cooptation, (7) Select change-open hires, (8) Coercion',
          ],
          trap: 'Participation = genuine expertise input; Cooptation = symbolic title/seat purely to buy off critics! Radical change usually comes from OUTSIDERS.',
        },
        {
          id: 'ob-l8-change-models', sectionNum: 8, sectionLabel: 'L8', sectionTitle: 'Lesson 8 · Communication & Change', count: '3+8+4',
          heading: '8.6 Four Approaches to Managing Planned Change (Lewin, Kotter, Action Research, Appreciative Inquiry)',
          title: '4 Planned Change Approaches: Lewin (3), Kotter (8), Action Research (5), AI (4-D)',
          items: [
            '1. Lewin 3 Steps: Unfreezing (decreasing restraining forces beats pushing driving forces!) → Movement → Refreezing',
            '2. Kotter 8 Steps: [Unfreeze: 1 Urgency, 2 Coalition, 3 Vision, 4 Communicate] → [Move: 5 Empower, 6 Short-term wins, 7 Consolidate] → [Refreeze: 8 Anchor in culture]',
            '3. Action Research (5): Diagnosis → Analysis → Feedback → Action → Evaluation',
            '4. Appreciative Inquiry (4-D strengths focus): Discovery → Dreaming → Designing → Destiny',
          ],
          trap: 'Kotter Steps 1–4 = Unfreezing; 5–7 = Movement; Step 8 = Refreezing. 3 Kotter Comm Failures: top-down memos only, vision unlinked to daily actions, leader actions contradict words.',
        },

        // LESSON 9
        {
          id: 'ob-l9-div-hofstede', sectionNum: 9, sectionLabel: 'L9', sectionTitle: 'Lesson 9 · Diversity & Creativity', count: '2+6+9',
          heading: "9.1 Surface-Level vs. Deep-Level Diversity and Hofstede's 6 Dimensions",
          title: 'Surface vs Deep Diversity + Hofstede (6) vs GLOBE (9)',
          items: [
            'Surface-Level (demographics: age, gender, race, tenure, disability) vs Deep-Level (values, personality, cognitive styles → drives long-term trust)',
            'Hofstede 6: Power Distance (low in Norway!), Individualism, Uncertainty Avoidance, Masculinity/Femininity, Long-Term Orientation, Indulgence vs Restraint',
            'GLOBE 9: splits Collectivism into Institutional & In-Group + adds Assertiveness, Performance Orientation, Humane Orientation, Gender Egalitarianism, Future Orientation',
            '3 Diversity Management Levers: Task-focused leader, "Us vs Them" → "We", Intergroup Contact Hypothesis',
          ],
          trap: 'Disparate Treatment = intentional; Disparate Impact = neutral rule with unequal harm. Faultlines = aligned demographic traits splitting subgroups.',
        },
        {
          id: 'ob-l9-creativity', sectionNum: 9, sectionLabel: 'L9', sectionTitle: 'Lesson 9 · Diversity & Creativity', count: '2+3+4+3',
          heading: '9.3 Defining Creativity (Mumford, 2003) & Refuting the Three Myths',
          title: 'Mumford (2) + 3 Myths + Wallas (4 Stages) + Amabile (3 Components)',
          items: [
            'Mumford (2003): Creativity = Novelty × Usefulness (domain-specific; Innovation = implementing it!)',
            '3 Refuted Myths: (1) Lone eureka → 4-stage journey; (2) Talent flourishes anywhere → 6-factor Ecosystem (Person × Knowledge × Networks × Place × Time × Opportunities); (3) Solo creator → Social & diverse',
            'Wallas 4 Stages: (1) Preparation/Recognition → (2) Incubation → (3) Illumination → (4) Verification',
            'Amabile 3 Components: (1) Domain-relevant skills, (2) Creativity-relevant processes (set-breaking/analogies: Pritt Stick), (3) Intrinsic task motivation',
          ],
          trap: 'R&J 3-Stage Model: Causes → 4 Creative Behavior Steps (Problem formulation, Info gathering, Idea generation, Idea evaluation) → Outcomes.',
        },

        // LESSON 10
        {
          id: 'ob-l10-elements', sectionNum: 10, sectionLabel: 'L10', sectionTitle: 'Lesson 10 · Structure & HR Systems', count: '7',
          heading: '10.1 Seven Elements of Organizational Structure (R&J Ch. 15)',
          title: 'Seven Elements of Organizational Structure (+ 5 Departmentalizations)',
          items: [
            '1. Work Specialization (Inverted-U: human diseconomies past peak)',
            '2. Departmentalization (5 bases: Functional, Product/Service, Geographical, Process, Customer)',
            '3. Chain of Command (Unity of Command = 1 boss → broken by Matrix!)',
            '4. Span of Control (Wide = flatter/cheaper/autonomous [span 8 → 585 mgrs vs span 4 → 1,365])',
            '5. Centralization vs Decentralization (where decisions are made)',
            '6. Formalization (standardized rules/SOPs)',
            '7. Boundary Spanning (Internal across silos & External across ecosystems — Espoo, Finland)',
          ],
          trap: 'High Specialization does NOT mean high Formalization! A surgeon/biotech scientist = High Specialization + LOW Formalization.',
        },
        {
          id: 'ob-l10-designs', sectionNum: 10, sectionLabel: 'L10', sectionTitle: 'Lesson 10 · Structure & HR Systems', count: '6',
          heading: '10.2 Classic & Contemporary Organizational Designs (Matrix vs. Team & Bureaucracy vs. Hierarchical)',
          title: 'Six Organizational Designs (Simple to Virtual/Boundaryless)',
          items: [
            '1. Simple (flat, centralized in 1 owner; collapses past ~50–100 staff — NordTech 40→600)',
            '2. Hierarchical / Bureaucracy (standardized, functional, narrow spans — "covers weak management")',
            '3. Matrix (Functional + Product = DUAL chain of command, slower boss negotiation, role stress)',
            '4. Team Structure (decentralized shared peer authority, fast & agile — Pixar)',
            '5. Virtual / Modular (small core outsourcing functions → max flexibility, low control/loyalty)',
            '6. Boundaryless / Circular (Circular = still hierarchy drawn as rings!)',
          ],
          trap: 'Matrix vs Team: Matrix = DUAL authority & slower decisions; Team = SHARED decentralized authority & faster decisions. Adaptive Space (Uhl-Bien & Arena) bridges Exploitation & Exploration.',
        },
        {
          id: 'ob-l10-determinants', sectionNum: 10, sectionLabel: 'L10', sectionTitle: 'Lesson 10 · Structure & HR Systems', count: '5',
          heading: '10.3 Strategy, Size, Perrow Technology, Environment & Mechanistic–Organic Fit',
          title: 'Five Structural Determinants (Strategy, Size, Perrow 2×2, Env 3D, Institutions)',
          items: [
            '1. Strategy: Innovation → Organic; Cost-Minimization → Mechanistic; Imitation → Hybrid',
            '2. Size: >2,000 → more mechanistic (diminishing marginal effect past ~2,000)',
            '3. Technology (R&J: inputs → outputs) & Perrow 2×2 (Variability × Analyzability): Routine (Low/Analyz → Mech), Engineering (High/Analyz), Craft (Low/Unanalyz), Nonroutine (High/Unanalyz → Organic!)',
            '4. Environment 3D: Capacity (Abundant/Scarce), Volatility (Stable/Dynamic), Complexity (Simple/Complex) → Scarce+Dynamic+Complex = Organic',
            '5. Institutions (regulatory/cultural isomorphism)',
          ],
          trap: 'Changing a hospital workflow with ZERO new machines still counts as a Technology change (R&J broad definition).',
        },
        {
          id: 'ob-l10-hr', sectionNum: 10, sectionLabel: 'L10', sectionTitle: 'Lesson 10 · Structure & HR Systems', count: '3+5',
          heading: '10.4 Human Resource Systems & Selection Bridge (R&J Ch. 17)',
          title: 'HR Selection (3 Stages) + 5 Performance Appraisal Methods',
          items: [
            'Selection (3): Initial → Substantive (Cognitive/Intelligence = #1 job perf predictor; Work Samples, Assessment Centers, SJTs, Structured Interviews 2× better than unstructured) → Contingent',
            '5 Appraisal Methods: (1) Written essays, (2) Critical incidents, (3) Graphic rating scales, (4) BARS (Critical Incidents + Graphic Scales!), (5) Forced comparisons/ranking (hurts teamwork!)',
          ],
          trap: 'RJP (Realistic Job Preview) cuts voluntary turnover. Central Tendency = rating everyone average; BARS anchors scale numbers to concrete behaviors.',
        },

        // LESSON 11
        {
          id: 'ob-l11-solow', sectionNum: 11, sectionLabel: 'L11', sectionTitle: 'Lesson 11 · Technology & Algorithmic Work', count: '4',
          heading: '11.2 Productivity J-Curve, Autonomy Paradox (Mazmanian), and Transparency Paradox (Bernstein)',
          title: "Brynjolfsson's 4 Solow Paradox Explanations (+ Dynamo & J-Curve)",
          items: [
            '1. Mismeasurement (stats miss quality/speed/variety)',
            '2. Lags + Organizational Transformation (payoffs need years + redesigned workflows/structure)',
            "3. Redistribution (one firm's gain = rival's loss → 0 aggregate gain)",
            '4. Mismanagement (creates slack when incentives/workflows stay unchanged)',
            'Paul David Dynamo (1890s→1920s) & Productivity J-Curve: IT/AI alone = ~0 ROI without organizational complements!',
          ],
          trap: 'Reject Technological Determinism! Outcomes = organizational choice (Trist Coal Mines, Barley CT Scanners, Orlikowski Sociomateriality).',
        },
        {
          id: 'ob-l11-paradox-epm', sectionNum: 11, sectionLabel: 'L11', sectionTitle: 'Lesson 11 · Technology & Algorithmic Work', count: '2+5',
          heading: '11.2 Productivity J-Curve, Autonomy Paradox (Mazmanian), and Transparency Paradox (Bernstein)',
          title: 'Autonomy Paradox + EPM Meta-Analysis (5 Outcomes) + Transparency Paradox',
          items: [
            'Autonomy Paradox (Mazmanian et al., 2013): voluntary mobile email ("anywhere, anytime") escalates into collective norm ("everywhere, all the time") → SHRINKS autonomy',
            'EPM Meta-Analysis (König 2025 / Ravid 2023): (1) Performance = NO relation, (2) CWB = small +, (3) Stress = small +, (4) Job attitudes = small −, (5) Perceived Privacy Invasion = LARGE!',
            'Transparency Paradox (Bernstein, 2012): constant visibility triggers hiding; privacy zones raise output',
          ],
          trap: "EPM's ONLY large effect = Perceived Privacy Invasion; net performance effect = ZERO! Late-night smartphones lower next-day engagement.",
        },
        {
          id: 'ob-l11-kellogg', sectionNum: 11, sectionLabel: 'L11', sectionTitle: 'Lesson 11 · Technology & Algorithmic Work', count: '6',
          heading: "11.3 Kellogg's 6 R's, The Invisible Cage (Rahman, 2021), and The Pacifying Algorithm (Rahman et al., 2024)",
          title: "Kellogg et al. (2020) — 6 R's of Algorithmic Control (3 Pairs)",
          items: [
            'Algorithmic Direction (2): Restricting & Recommending',
            'Algorithmic Evaluation (2): Recording & Rating',
            'Algorithmic Discipline (2): Replacing & Rewarding',
          ],
          trap: 'Memorize the exact pairs: Direction = Restrict/Recommend; Evaluation = Record/Rate; Discipline = Replace/Reward.',
        },
        {
          id: 'ob-l11-rahman-stress', sectionNum: 11, sectionLabel: 'L11', sectionTitle: 'Lesson 11 · Technology & Algorithmic Work', count: '2+4+5',
          heading: "11.3 Kellogg's 6 R's, The Invisible Cage (Rahman, 2021), and The Pacifying Algorithm (Rahman et al., 2024)",
          title: 'Rahman Invisible Cage (2) + Pacifying Algorithm (4) + Technostressors (5)',
          items: [
            'Rahman (2021) Invisible Cage (2 freelancer reactions to opaque scores): (1) Experimenting (reverse-engineering), (2) Pulling back (off-platform)',
            'Pacifying Algorithm Anticipatory Compliance (4 practices): (1) Undervaluing own work, (2) Staying under the radar, (3) Holding back contacting clients, (4) Keeping emotions in check',
            '5 Technostressors (Tarafdar): Overload, Invasion (both top burnout drivers!), Complexity, Insecurity, Uncertainty',
          ],
          trap: "Amara's Law = overestimate short run, underestimate long run. Collingridge Dilemma = early easy to govern/unclear impact vs late embedded/hard to govern. Dietvorst: letting humans tweak algorithms cuts Algorithm Aversion.",
        },

        // LESSON 12
        {
          id: 'ob-l12-needs', sectionNum: 12, sectionLabel: 'L12', sectionTitle: 'Lesson 12 · Motivation, JCM & Justice', count: '5+2+3',
          heading: '12.1 Defining Motivation & Early Needs Theories (Maslow, Herzberg, McClelland)',
          title: '3 Early Needs Theories: Maslow (5), Herzberg (2), McClelland (3)',
          items: [
            'Motivation Definition (3): Intensity, Direction, Persistence (4-column taxonomy: Content, Context, Process, Justice)',
            'Maslow (5): Physiological → Safety → Social → Esteem → Self-Actualization (never drew a pyramid!)',
            'Herzberg (2): Hygiene (extrinsic: pay/policy/conditions → removes Dissatisfaction to NEUTRAL) vs Motivators (intrinsic: achievement/work itself/growth → Satisfaction!)',
            'McClelland (3): nAch (moderate 50/50 risk, rapid feedback — great solo, NOT auto-best CEO!), nPow (Institutional > Personalized), nAff (best top execs = High Inst. nPow + Low nAff)',
          ],
          trap: 'Opposite of Job Satisfaction in Herzberg is NO DISSATISFACTION (neutral), NOT dissatisfaction! Pay is a Hygiene factor.',
        },
        {
          id: 'ob-l12-sdt-goals-eff', sectionNum: 12, sectionLabel: 'L12', sectionTitle: 'Lesson 12 · Motivation, JCM & Justice', count: '3+3+4',
          heading: '12.2 Contemporary Process & Cognitive Theories (SDT, Goal-Setting, Self-Efficacy)',
          title: 'SDT (3 Needs) + Goal-Setting (3 Dark Sides) + Bandura Self-Efficacy (4 Sources)',
          items: [
            'SDT 3 Innate Needs: Autonomy, Competence, Relatedness (CET: controlling extrinsic rewards crowd out intrinsic motivation; Hagger 2026: Controlled motivation → NO adaptive gain, MORE burnout!)',
            'Goal-Setting: Specific + Difficult + Feedback (Learning goals beat performance goals on novel tasks). "Goals Gone Wild" (3): Cheating (Wells Fargo 3.5M), Tunnel vision, Less learning',
            'Bandura 4 Efficacy Sources (ranked): (1) Enactive Mastery (strongest!), (2) Vicarious Modeling, (3) Verbal Persuasion, (4) Arousal',
          ],
          trap: 'Vancouver (2001/2002): TOO MUCH self-efficacy can lower subsequent effort via complacency! Wu (2025): removing GenAI drops intrinsic motivation ~3× more. Grant (2007): 5-min face-to-face beneficiary contact (+171% funds), reading a letter did nothing!',
        },
        {
          id: 'ob-l12-reinf-justice', sectionNum: 12, sectionLabel: 'L12', sectionTitle: 'Lesson 12 · Motivation, JCM & Justice', count: '4+4',
          heading: '12.3 Reinforcement, Equity Theory & Four-Way Organizational Justice (Slide 51)',
          title: 'Skinner Operant Conditioning (4) + Organizational Justice (4 Dimensions)',
          items: [
            '4 Operant Quadrants: Positive Reinforcement (add good → ↑), Negative Reinforcement (REMOVE unpleasant → ↑, NOT punishment!), Punishment (add bad → ↓), Extinction (remove reward → fades)',
            '4 Justice Dimensions: (1) Distributive (outcome), (2) Procedural (process/rules/voice), (3) Interpersonal (dignity/respect — under Interactional), (4) Informational (honest WHY — under Interactional)',
          ],
          trap: 'Negative Reinforcement = removes bad stimulus to INCREASE desired behavior! Equity Theory limit: overpaid workers rationalize and barely change behavior.',
        },
        {
          id: 'ob-l12-vroom-jcm', sectionNum: 12, sectionLabel: 'L12', sectionTitle: 'Lesson 12 · Motivation, JCM & Justice', count: '3+5',
          heading: "12.4 Vroom's Expectancy Theory (M = E × I × V)",
          title: 'Vroom Expectancy (3) + Hackman & Oldham JCM (5 Core → 3 Psych States)',
          items: [
            'Vroom: $M = E \\times I \\times V$ — Expectancy (Effort→Perf) × Instrumentality (Perf→Reward) × Valence (Value of reward) → ZERO-VETO if any = 0!',
            'JCM 5 Core → 3 Psych States: [Skill Variety + Task Identity + Task Significance]/3 → Meaningfulness; Autonomy → Responsibility; Feedback → Knowledge of results',
            '$\\text{MPS} = \\frac{SV+TI+TS}{3} \\times \\text{Autonomy} \\times \\text{Feedback}$ → Autonomy or Feedback = 0 kills MPS to 0! Moderated by Growth-Need Strength (GNS).',
          ],
          trap: 'Job Enlargement = horizontal (weak); Job Enrichment = vertical (autonomy + feedback = strong). Representative Participation (works councils) has the WEAKEST individual motivation effect!',
        },

        // LESSON 13
        {
          id: 'ob-l13-models', sectionNum: 13, sectionLabel: 'L13', sectionTitle: 'Lesson 13 · Decision Making & Learning', count: '3',
          heading: '13.1 Rational, Bounded Rationality (Satisficing), and Intuitive Models',
          title: 'Three Decision-Making Models (+ 6 Rational Steps & System 1/2)',
          items: [
            '1. Rational Maximizing (6 Steps: Define → Criteria → Weights → Alternatives → Evaluate → Pick highest, Univ C 3.90)',
            '2. Bounded Rationality / Satisficing (Herbert Simon): limited time/info/cognition → pick FIRST option clearing threshold (Univ B 3.70) — rational adaptation, NOT laziness!',
            '3. Intuitive (System 1: fast/automatic/emotional vs System 2: slow/analytical) — works in high-feedback expert domains',
          ],
          trap: 'Emotions are NOT the opposite of rationality (Damasio: damaged emotion regions cause decision paralysis!).',
        },
        {
          id: 'ob-l13-biases', sectionNum: 13, sectionLabel: 'L13', sectionTitle: 'Lesson 13 · Decision Making & Learning', count: '4+6+3',
          heading: '13.3 Cognitive Biases and Sunk Cost Escalation (Lesson 13 + R&J Ch. 6)',
          title: "Lesson 13's 4 Core Biases + 6 R&J Biases + 3 Ethical Criteria",
          items: [
            "Lesson 13's 4 Core Biases: (1) Anchoring (NOK 2,500 sneaker anchor), (2) Confirmation (Alex/Sarah cases), (3) Overconfidence / Dunning-Kruger (Confidence ≠ Accuracy), (4) Escalation of Commitment / Sunk Costs (NOK 500k startup)",
            '6 R&J Siblings: Availability (vivid/recent), Representativeness (ignore base rates), Randomness Error, Outcome Bias (judge decision by lucky result!), Risk Aversion/Framing (risk-seeking to avoid sure LOSS!), Hindsight ("knew it all along")',
            '3 Ethical Criteria: (1) Utilitarianism (greatest good — rises in non-native language!), (2) Rights (whistleblowers), (3) Justice/Deonance',
          ],
          trap: "Don't swap: Confirmation (seek confirming proof) vs Escalation (double down on sunk cost) vs Outcome Bias (grade decision by result) vs Hindsight (claim predictability AFTER result).",
        },
        {
          id: 'ob-l13-learning', sectionNum: 13, sectionLabel: 'L13', sectionTitle: 'Lesson 13 · Decision Making & Learning', count: '4+4',
          heading: '13.4 Why Experience $\\neq$ Learning (4 Barriers & Learning Formula)',
          title: 'Organizational Learning Formula (4 Terms) + 4 Barriers (+ Single/Double Loop)',
          items: [
            'Learning Formula (4): Experience + Accurate Feedback + Honest Reflection + Behavioral Change',
            '4 Barriers to Learning: (1) Delayed/ambiguous feedback, (2) Short-term rewards for repeating habits, (3) Pressure to agree/conform, (4) Self-justification defending past choices',
            'Argyris & Schön (2): Single-loop (fix error inside existing rules) vs Double-loop (question/change the underlying rules!)',
          ],
          trap: 'Experience ALONE ≠ Learning (repeating a failed launch while blaming customers = experience without learning!).',
        },

        // LESSON 14
        {
          id: 'ob-l14-conflict', sectionNum: 14, sectionLabel: 'L14', sectionTitle: 'Lesson 14 · Conflict, Power & Negotiation', count: '3+5+5',
          heading: '14.2 Robbins & Judge Five-Stage Conflict Process & Thomas–Kilmann Styles',
          title: '3 Conflict Types + 5-Stage Process + 5 Thomas–Kilmann Styles',
          items: [
            '3 Conflict Types (Twitter Case): (1) Task (what → functional at low-moderate levels w/ trust), (2) Process (how → keep low), (3) Relationship (interpersonal → ALWAYS dysfunctional!). 3 Loci: Dyadic, Intragroup, Intergroup',
            '5-Stage Process: I Potential Opposition → II Cognition & Personalization (Perceived vs Felt) → III Intentions → IV Behavior → V Outcomes',
            '5 Thomas–Kilmann Styles (Assertive × Cooperative): Competing (Hi/Lo), Collaborating (Hi/Hi), Avoiding (Lo/Lo), Accommodating (Lo/Hi), Compromising (Mid/Mid)',
          ],
          trap: 'Conflict escalates via INTERPRETATION of facts ("Same message, different reactions"). Task conflict needs psych safety/trust to stay functional.',
        },
        {
          id: 'ob-l14-power', sectionNum: 14, sectionLabel: 'L14', sectionTitle: 'Lesson 14 · Conflict, Power & Negotiation', count: '5+3',
          heading: '14.3 Power Bases (French & Raven), Dependence Postulate (Maya), and 9 Influence Tactics',
          title: "French & Raven's 5 Power Bases + 3 Dependence Factors (Maya)",
          items: [
            'Formal Power (3): Coercive (fear/punishment), Reward (valued outcomes), Legitimate (title) → compliance or resistance',
            'Personal Power (2): Expert (rare skill/knowledge), Referent (admiration/charisma) → STRONGEST commitment & performance!',
            'Dependence Postulate (3): Power ~ Importance × Scarcity × Non-Substitutability (Maya sole backend engineer → remedies: cross-train, document, retain)',
          ],
          trap: 'Power requires NO shared goals (only Dependence), unlike Leadership (requires goal compatibility). Small-group networks: Wheel (central leader, fast/accurate, low sat), Chain, All-channel (high sat, no single leader).',
        },
        {
          id: 'ob-l14-tactics', sectionNum: 14, sectionLabel: 'L14', sectionTitle: 'Lesson 14 · Conflict, Power & Negotiation', count: '9',
          heading: '14.3 Power Bases (French & Raven), Dependence Postulate (Maya), and 9 Influence Tactics',
          title: 'Nine Influence Tactics (Soft vs Hard + Direction Rules)',
          items: [
            '4 Softer Tactics: (1) Rational Persuasion (ONLY tactic consistently effective UPWARD!), (2) Inspirational Appeals, (3) Consultation, (4) Personal Appeals (lateral best)',
            '5 Other/Harder Tactics: (5) Ingratiation, (6) Exchange, (7) Coalitions, (8) Legitimating, (9) Pressure (least effective → triggers resistance!)',
          ],
          trap: 'Sequencing Rule: ALWAYS start with SOFTER personal-power tactics before escalating to harder ones. Self-promotion helps in unstructured interviews, BACKFIRES in appraisals (Ingratiation wins!).',
        },
        {
          id: 'ob-l14-negot', sectionNum: 14, sectionLabel: 'L14', sectionTitle: 'Lesson 14 · Conflict, Power & Negotiation', count: '2+5+3',
          heading: '14.5 Distributive vs. Integrative Bargaining, BATNA & 5 Negotiation Steps',
          title: 'Distributive vs Integrative (2) + 5 Negotiation Steps + 3 Third-Party Roles',
          items: [
            '2 Strategies: Distributive (fixed pie, win-lose, low info) vs Integrative (expand pie across unequally weighted issues [Spotify fee + playlist + exclusivity], win-win, high info). BATNA = walk-away floor; ZOPA needs Buyer ≥ Seller resistance',
            '5 Negotiation Steps: (1) Prep & Planning (BATNA!), (2) Ground Rules, (3) Clarification & Justification, (4) Bargaining & Problem Solving, (5) Closure & Implementation',
            '3 Third-Party Roles: Mediator (neutral non-binding facilitator), Arbitrator (BINDING authority to dictate settlement), Conciliator (trusted informal communication link)',
          ],
          trap: 'Perspective taking (how they THINK) beats empathizing & intuition! Anger works in distributive bargaining ONLY when equal/higher power + genuine. Lying rises over email/phone & with groups.',
        },
      ],
    },
  };

  // ─── Safe Escaping & Rich Text Helpers ─────────────────────────────────────
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeDocKey(rawKey) {
    return String(rawKey || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .toLowerCase();
  }

  function slugId(prefix, text, idx) {
    const clean = String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    return `${prefix}-${idx}-${clean || 'fw'}`;
  }

  function cleanInlineMarkdown(raw) {
    return String(raw || '')
      .replace(/\[\[src:\s*[^\]]+\]\]/gi, '')
      .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\[([^\]]+)\]\((?:https?:\/\/|obsidian:\/\/)[^)]+\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function highlightTermsInHtml(html, rawQuery) {
    const terms = String(rawQuery || '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2)
      .slice(0, 5);
    if (!terms.length || !html) return html;
    const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp(`(${escaped.join('|')})`, 'gi');
    // Only highlight text outside HTML tags so KaTeX/markup stays 100% intact
    return html.replace(/(<[^>]+>)|([^<]+)/g, (m, tag, text) => {
      if (tag) return tag;
      return text.replace(re, '<mark class="rsk-hl">$1</mark>');
    });
  }

  function renderInlineHtml(raw, highlightQuery = '') {
    const cleaned = cleanInlineMarkdown(raw);
    if (!cleaned) return '';
    // Protect inline math $...$ before escaping HTML so KaTeX renders cleanly
    const mathTokens = [];
    const withMathTokens = cleaned.replace(/(?<!\\)\$([^$\n]+?)\$/g, (full, tex) => {
      const idx = mathTokens.length;
      mathTokens.push(tex.trim());
      return `@@MATH_${idx}@@`;
    });
    let html = esc(withMathTokens);
    html = html
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
    if (highlightQuery) {
      html = highlightTermsInHtml(html, highlightQuery);
    }
    if (mathTokens.length) {
      html = html.replace(/@@MATH_(\d+)@@/g, (_m, iStr) => {
        const tex = mathTokens[Number(iStr)] || '';
        if (typeof window !== 'undefined' && window.katex && typeof window.katex.renderToString === 'function') {
          try {
            return window.katex.renderToString(tex, { displayMode: false, throwOnError: false, strict: false });
          } catch {}
        }
        return `<code>${esc(tex)}</code>`;
      });
    }
    return html;
  }

  // ─── Strict Anti-Hallucination Markdown Framework Extractor ────────────────
  // Headings that represent navigation, indices, worked problems, checklists, or
  // admin metadata — NEVER genuine recall frameworks.
  const SKIP_SECTION_RE = new RegExp(
    '\\b(?:'
    + 'course\\s+index|semester\\s+roadmap|roadmap|table\\s+of\\s+contents|dual\\s+course\\s+index'
    + '|how\\s+to\\s+use|companion\\s+notes|coverage\\s+and\\s+sources|verification|setup|source\\s+check'
    + '|exam\\s+strategy|exact\\s+exam\\s+rules|official\\s+bi\\s+course\\s+content|complete\\s+official'
    + '|topic\\s+map|checklist|winter\\s+break\\s+scope|canvas\\s+verification|study\\s+and\\s+updates'
    + '|reading\\s+list|vocabulary|glossary|worked\\s+(?:exam\\s+)?(?:examples?|decompositions?|divisions?|problems?|cases?|solutions?)'
    + '|step-by-step\\s+solution|practice\\s+(?:tasks?|problems?|sets?|questions?|and\\s+verification)'
    + '|active\\s+recall|quick\\s+check|self-check|scenario-cue|myth\\s+or\\s+science|master\\s+cross-chapter'
    + '|past\\s+exam\\s+inventory|syllabus\\s+exclusions?|change\\s*log|updates\\s+log|maintenance'
    + '|start\\s+here|pick\\s+something|what\\s+the\\s+available|mock\\s+question\\s*\\d*|question\\s+\\d+'
    + '|case\\s+\\d+[a-z]?|diagnostic\\s+d\\d+'
    + ')\\b',
    'i',
  );

  const GENERIC_LEADIN_RE = /^(?:procedure|steps?|method|algorithm|recipe|process|overview|summary|rules?|formula(?:s)?|key\s+points?|notes?|protocol|workflow|checklist)$/i;

  // Skip tables whose first column is administrative, chronological, or numeric example rows
  const SKIP_TABLE_FIRST_COL_RE = new RegExp(
    '^(?:'
    + 'ch\\.?|chapter|#|no\\.?|nr\\.?|week|uke|date|dato|lecture|lesson|session|topic|module'
    + '|year|month|day|period|time|t|n|q\\d*|question|problem|task|exercise|part|case|example'
    + '|university|firm|company|country|student|person|option|alternative|scenario|row|step\\s*#'
    + '|score|grade|karakter|points?|pct|%|english|norwegian|norsk|term\\s*\\(en\\)|source|file|pdf'
    + '|exam|semester|date\\s*&\\s*time'
    + ')$',
    'i',
  );

  const COUNT_WORD_MAP = {
    two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7, sju: 7, 'åtte': 8, ni: 9, ti: 10,
  };

  const FRAMEWORK_NOUN_RE = /\b(?:types?|stages?|steps?|pillars?|principles?|criteria|dimensions?|components?|factors?|rules?|laws?|models?|styles?|modes?|levels?|phases?|sources?|bases?|methods?|categories|mechanisms?|properties|conditions?|assumptions?|axioms?|approaches?|strategies?|tiers?|effects?|biases?|theorems?|identities|ratios?|statements?|tests?|forms?|perspectives?|articles?|rights?|functions?|roles?|traps?|barriers?|drivers?|levers?|causes?|determinants?|elements?|structures?|designs?|mechanisms?|heuristics?|gates?|layers?|concepts?|paradigms?|pillars?|zones?|quadrants?|tactics?|forces?|conditions?|regimes?|channels?|constraints?|objectives?|inputs?|outputs?)\b/i;

  function stripSectionPrefix(title) {
    return cleanInlineMarkdown(title)
      .replace(/^\d+(?:\.\d+)*\.?\s+/, '')
      .replace(/\s*\([^)]{1,90}\)\s*$/g, (m) => {
        // Keep short meaningful acronyms/subtitles like (CVF) or (Regulation (EU) 2024/1689),
        // strip pure textbook/past-exam/slide provenance tags.
        return /\b(?:R&J|Ch\.|Lesson|Lecture|Slide|Unit|EMEA|CORE|p\.|pp\.|Fall\s+20|Spring\s+20|Autumn\s+20|V20\d\d|H20\d\d|Mock|Part\s+\d|Topic\s+\d+\s+Ex)\b/i.test(m) ? '' : m;
      })
      .trim();
  }

  function resolveCandidateTitle(leadIn, subHeading, h2Heading) {
    const baseHeading = stripSectionPrefix(subHeading || h2Heading || '');
    const cleanLead = cleanInlineMarkdown(leadIn || '');
    if (!cleanLead || SKIP_SECTION_RE.test(cleanLead)) return subHeading || h2Heading || '';
    if (GENERIC_LEADIN_RE.test(cleanLead)) {
      return baseHeading ? `${baseHeading} — ${cleanLead}` : cleanLead;
    }
    return cleanLead;
  }

  function extractSectionNumber(h2Title) {
    const clean = cleanInlineMarkdown(h2Title);
    const m = clean.match(/^(?:(?:lesson|topic|chapter|module|unit|part|del|kapittel)\s+)?(\d+)\b/i)
      || clean.match(/\b(?:lesson|topic|chapter|module|unit)\s+(\d+)\b/i);
    return m ? Number(m[1]) : null;
  }

  function parseTableCells(line) {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    // Split on unescaped pipes
    const cells = [];
    let cur = '';
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
        cur += '|';
        i++;
      } else if (trimmed[i] === '|') {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += trimmed[i];
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function isNumericOrLinkCell(cell) {
    const plain = cleanInlineMarkdown(cell).replace(/\*\*/g, '').replace(/`/g, '').trim();
    if (!plain) return true;
    if (/^(?:https?:\/\/|obsidian:\/\/)/i.test(plain)) return true;
    if (/^[+-]?\d+(?:[.,:/–-]\d+)*(?:\s*(?:%|NOK|USD|EUR|kr|m|km|h|min|pts?))?$/i.test(plain)) return true;
    if (/^(?:Q\d+|P\d+|Ch\.?\s*\d+|L\d+|Topic\s*\d+|Week\s*\d+|20\d\d)$/i.test(plain)) return true;
    return false;
  }

  function findExplicitCountInText(text) {
    const clean = cleanInlineMarkdown(text);
    const numMatch = clean.match(/\b([2-9]|10)\s+(?:[a-z-]+\s+){0,2}(?:types?|stages?|steps?|pillars?|principles?|criteria|dimensions?|components?|factors?|rules?|laws?|models?|styles?|modes?|levels?|phases?|sources?|bases?|methods?|categories|mechanisms?|properties|conditions?|assumptions?|axioms?|approaches?|strategies?|tiers?|effects?|biases?|theorems?|identities|ratios?|statements?|tests?|forms?|perspectives?|articles?|rights?|functions?|roles?|barriers?|drivers?|levers?|determinants?|elements?|designs?|quadrants?|tactics?|forces?|channels?|constraints?|layers?|zones?)\b/i);
    if (numMatch) return Number(numMatch[1]);
    const wordMatch = clean.match(/\b(two|three|four|five|six|seven|eight|nine|ten|to|tre|fire|fem|seks|syv|sju|åtte|ni|ti)(?:-|\s+)(?:tier|step|stage|part|way|level|factor|point|column|pillar|dimension|component|element|type|rule|law|model|style|phase|source|base|method|criterion|criteria|principle|bias|effect|theorem|ratio|statement|approach|strategy|tactic|lever|barrier|zone|quadrant|channel|force|role|function|property|properties|condition|assumption|axiom)/i);
    if (wordMatch) return COUNT_WORD_MAP[wordMatch[1].toLowerCase()] || null;
    return null;
  }

  function trimItemText(text, maxLen = 220) {
    const t = cleanInlineMarkdown(text);
    if (t.length <= maxLen) return t;
    return `${t.slice(0, maxLen - 1).trimEnd()}…`;
  }

  /**
   * Deterministically extracts ONLY genuine, structurally explicit frameworks
   * from raw Markdown without inventing counts from ordinary prose.
   *
   * @param {string} markdown
   * @param {{ maxFrameworks?: number }} [opts]
   * @returns {Array<object>}
   */
  function extractFrameworksFromMarkdown(markdown, opts = {}) {
    const maxFrameworks = Number(opts.maxFrameworks) || 90;
    const text = String(markdown || '').replace(/\r\n/g, '\n');
    if (!text.trim()) return [];

    const lines = text.split('\n');
    const frameworks = [];
    const seenKeys = new Set();

    let inCodeFence = false;
    let curH2 = '';
    let curH2Num = null;
    let curH2Skip = false;
    let curSubHeading = '';
    let curSubSkip = false;
    let curSectionTrap = '';
    let lastLeadIn = '';

    const sectionBucket = [];

    const flushTrapToRecent = (trapText) => {
      if (!trapText || !sectionBucket.length) return;
      for (const fw of sectionBucket) {
        if (!fw.trap) fw.trap = trapText;
      }
    };

    const pushFramework = (fw) => {
      if (frameworks.length >= maxFrameworks) return;
      const cleanTitle = stripSectionPrefix(fw.title);
      if (!cleanTitle || cleanTitle.length < 4) return;
      if (SKIP_SECTION_RE.test(cleanTitle)) return;
      if (!Array.isArray(fw.items) || fw.items.length < 2 || fw.items.length > 10) return;

      const dedupeKey = `${String(fw.heading || '').toLowerCase()}::${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
      if (seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);

      const secNum = curH2Num;
      const secTitle = curH2 ? stripSectionPrefix(curH2) : 'Overview';
      const secLabel = secNum != null ? `Ch.${secNum}` : (secTitle.slice(0, 12) || 'Note');
      const entry = {
        id: slugId('auto', cleanTitle, frameworks.length + 1),
        sectionNum: secNum,
        sectionLabel: secLabel,
        sectionTitle: secNum != null ? `${secNum}. ${secTitle}` : secTitle,
        heading: fw.heading || curSubHeading || curH2 || '',
        count: String(fw.items.length),
        title: cleanTitle,
        items: fw.items.map((it) => trimItemText(it, 230)),
        trap: fw.trap || curSectionTrap || '',
        origin: 'auto',
        extractKind: fw.extractKind || 'list',
      };
      frameworks.push(entry);
      sectionBucket.push(entry);
    };

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // Track fenced code blocks strictly so code is never parsed as markdown
      if (/^```/.test(trimmed)) {
        inCodeFence = !inCodeFence;
        i++;
        continue;
      }
      if (inCodeFence) {
        i++;
        continue;
      }

      // Headings
      const hMatch = line.match(/^(#{2,4})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const rawTitle = hMatch[2].trim();
        lastLeadIn = '';
        if (level === 2) {
          curH2 = rawTitle;
          curH2Num = extractSectionNumber(rawTitle);
          curH2Skip = SKIP_SECTION_RE.test(rawTitle);
          curSubHeading = '';
          curSubSkip = false;
          curSectionTrap = '';
          sectionBucket.length = 0;
        } else {
          curSubHeading = rawTitle;
          curSubSkip = curH2Skip || SKIP_SECTION_RE.test(rawTitle);
          curSectionTrap = '';
          sectionBucket.length = 0;
        }
        i++;
        continue;
      }

      if (curH2Skip || curSubSkip) {
        i++;
        continue;
      }

      // Obsidian Callouts: extract [!warning]/[!danger]/[!caution] as authentic Exam Trap; skip [!example]/[!question]
      const calloutMatch = trimmed.match(/^>\s*\[!([a-zA-Z_-]+)\][+-]?\s*(.*)$/);
      if (calloutMatch) {
        const kind = calloutMatch[1].toLowerCase();
        const calloutTitle = cleanInlineMarkdown(calloutMatch[2] || '');
        const bodyLines = [];
        i++;
        while (i < lines.length && /^>/.test(lines[i].trim())) {
          const inner = lines[i].trim().replace(/^>\s?/, '').trim();
          if (inner) bodyLines.push(inner);
          i++;
        }
        if ((kind === 'warning' || kind === 'danger' || kind === 'caution' || kind === 'important')
            && /trap|pitfall|mistake|common error|exam|distinction|warning|don't|never|vs\.?/i.test(`${calloutTitle} ${bodyLines[0] || ''}`)) {
          const combined = cleanInlineMarkdown(bodyLines.slice(0, 2).join(' '));
          if (combined.length >= 16 && combined.length <= 280) {
            curSectionTrap = trimItemText(combined, 240);
            flushTrapToRecent(curSectionTrap);
          }
        }
        lastLeadIn = '';
        continue;
      }

      // Skip ordinary blockquotes
      if (/^>/.test(trimmed)) {
        i++;
        continue;
      }

      // Track concise bold lead-in lines immediately preceding a list or table
      if (/^\*\*[^*]{4,95}\*\*\s*:?\s*$/.test(trimmed) || /^(?:The\s+)?(?:\d+|two|three|four|five|six|seven|eight|nine|ten)\s+[^.]{4,85}:\s*$/i.test(trimmed)) {
        lastLeadIn = trimmed.replace(/^\*\*|\*\*$/g, '').replace(/:\s*$/, '').trim();
        i++;
        continue;
      }

      // ─── Detector A: Explicit Contiguous Ordered List (1. ... 2. ... N.) ───
      if (/^\s*1\.\s+\S/.test(line) && !/^\s{3,}/.test(line)) {
        const rawItems = [];
        let expectedNum = 1;
        let j = i;
        while (j < lines.length) {
          const m = lines[j].match(/^\s*(\d+)\.\s+(.+)$/);
          if (m && !/^\s{3,}/.test(lines[j]) && Number(m[1]) === expectedNum) {
            rawItems.push(m[2].trim());
            expectedNum++;
            j++;
          } else if (/^\s{2,}\S/.test(lines[j]) && rawItems.length && !/^\s*[-*+]\s/.test(lines[j])) {
            // Wrapped continuation line of the same numbered item
            rawItems[rawItems.length - 1] += ' ' + lines[j].trim();
            j++;
          } else {
            break;
          }
        }

        // Strict verification: 2..10 genuine items, not inline syllabus dump, not mostly links/numbers
        if (rawItems.length >= 2 && rawItems.length <= 10) {
          const linkishCount = rawItems.filter((it) => /(?:obsidian:\/\/|https?:\/\/)/i.test(it)).length;
          const inlineDump = rawItems.some((it) => /\s·\s+\d+\.\s/.test(it));
          const shortCalc = rawItems.filter((it) => it.length < 8).length;
          if (!inlineDump && linkishCount === 0 && shortCalc < Math.ceil(rawItems.length / 2)) {
            const titleCandidate = resolveCandidateTitle(lastLeadIn, curSubHeading, curH2);
            pushFramework({
              title: titleCandidate,
              heading: curSubHeading || curH2,
              items: rawItems.map((it, idx) => `${idx + 1}. ${it}`),
              extractKind: 'ordered_list',
            });
          }
        }
        lastLeadIn = '';
        i = Math.max(j, i + 1);
        continue;
      }

      // ─── Detector B: Structured Concept / Model Markdown Table ─────────────
      if (/^\|.+\|$/.test(trimmed) && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
        const headers = parseTableCells(trimmed);
        const rows = [];
        let j = i + 2;
        while (j < lines.length && /^\|.+\|$/.test(lines[j].trim())) {
          const cells = parseTableCells(lines[j].trim());
          if (cells.length >= 2 && cells.some((c) => c.length > 0)) {
            rows.push(cells);
          }
          j++;
        }

        const firstHeader = cleanInlineMarkdown(headers[0] || '').replace(/\*\*/g, '').trim();
        const headerIsValid = headers.length >= 2 && headers.length <= 5
          && firstHeader.length >= 2
          && !SKIP_TABLE_FIRST_COL_RE.test(firstHeader);

        if (headerIsValid && rows.length >= 2 && rows.length <= 9) {
          const col1Vals = rows.map((r) => cleanInlineMarkdown(r[0] || '').replace(/\*\*/g, '').trim());
          const col2Vals = rows.map((r) => cleanInlineMarkdown(r[1] || '').trim());
          const numericCol1 = col1Vals.filter((v) => isNumericOrLinkCell(v)).length;
          const uniqueCol1 = new Set(col1Vals.map((v) => v.toLowerCase())).size;
          const linkRows = rows.filter((r) => r.some((c) => /obsidian:\/\//i.test(c))).length;
          const emptyCol2 = col2Vals.filter((v) => !v || v === '—' || v === '-').length;
          const avgCol1Len = col1Vals.reduce((s, v) => s + v.length, 0) / col1Vals.length;

          // Only accept genuine concept tables (distinct named concepts in col 1, real explanations in col 2)
          if (
            numericCol1 === 0
            && linkRows === 0
            && emptyCol2 === 0
            && uniqueCol1 === rows.length
            && avgCol1Len >= 3 && avgCol1Len <= 62
          ) {
            const formattedItems = rows.map((r, idx) => {
              const c1 = cleanInlineMarkdown(r[0] || '').replace(/\*\*/g, '');
              const c2 = cleanInlineMarkdown(r[1] || '');
              const c3 = headers.length === 3 ? cleanInlineMarkdown(r[2] || '') : '';
              const suffix = c3 && c3 !== '—' && c3 !== '-' && (c1.length + c2.length + c3.length) < 190
                ? ` — ${c3}`
                : '';
              return `${idx + 1}. **${c1}**: ${c2}${suffix}`;
            });
            const titleCandidate = resolveCandidateTitle(lastLeadIn, curSubHeading, curH2);
            pushFramework({
              title: titleCandidate,
              heading: curSubHeading || curH2,
              items: formattedItems,
              extractKind: 'concept_table',
            });
          }
        }
        lastLeadIn = '';
        i = Math.max(j, i + 1);
        continue;
      }

      // ─── Detector C: Strict Bold-Term Bulleted Framework under Count/Model Heading ───
      if (/^[-*]\s+\*\*[^*]{2,70}(?:[:—–-]\*\*|\*\*\s*[:—–-])/.test(line)) {
        const bullets = [];
        let j = i;
        while (j < lines.length) {
          const bm = lines[j].match(/^[-*]\s+(.+)$/);
          if (bm) {
            bullets.push(bm[1].trim());
            j++;
          } else {
            break;
          }
        }
        if (bullets.length >= 2 && bullets.length <= 9) {
          const boldTermCount = bullets.filter((b) => /^\*\*[^*]{2,70}(?:[:—–-]\*\*|\*\*\s*[:—–-])/.test(b)).length;
          const linkishCount = bullets.filter((b) => /(?:obsidian:\/\/|https?:\/\/)/i.test(b)).length;
          const contextLabel = lastLeadIn || curSubHeading || '';
          const explicitCount = findExplicitCountInText(contextLabel);
          const hasFrameworkNoun = FRAMEWORK_NOUN_RE.test(contextLabel);

          // Strict anti-hallucination gate:
          // Either an explicit stated count matches the exact bullet count,
          // OR ALL bullets are bold-headed definitions under a structural plural heading!
          const countMatches = explicitCount != null && explicitCount === bullets.length;
          const strictModelBullets = hasFrameworkNoun && boldTermCount === bullets.length && bullets.length >= 3 && bullets.length <= 7;

          if (linkishCount === 0 && (countMatches || strictModelBullets)) {
            pushFramework({
              title: contextLabel || curH2,
              heading: curSubHeading || curH2,
              items: bullets.map((b, idx) => `${idx + 1}. ${b}`),
              extractKind: 'structured_bullets',
            });
          }
        }
        lastLeadIn = '';
        i = Math.max(j, i + 1);
        continue;
      }

      if (trimmed) {
        // Non-empty prose resets a stale lead-in unless it's short
        if (trimmed.length > 105) lastLeadIn = '';
      }
      i++;
    }

    return frameworks;
  }

  // ─── Storage Helpers (Per-Sheet Progress & Custom Frameworks) ──────────────
  function readJsonStorage(key, fallback) {
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJsonStorage(key, val) {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  function loadStatusMap(docKey) {
    const all = readJsonStorage(STATE_STORAGE_KEY, {});
    const map = all[docKey];
    return map && typeof map === 'object' ? { ...map } : {};
  }

  function saveStatusMap(docKey, map) {
    const all = readJsonStorage(STATE_STORAGE_KEY, {});
    all[docKey] = map;
    writeJsonStorage(STATE_STORAGE_KEY, all);
  }

  function loadCustomFrameworks(docKey) {
    const all = readJsonStorage(CUSTOM_STORAGE_KEY, {});
    const arr = all[docKey];
    return Array.isArray(arr) ? arr.filter((x) => x && x.id && x.title && Array.isArray(x.items) && x.items.length >= 2) : [];
  }

  function saveCustomFrameworks(docKey, list) {
    const all = readJsonStorage(CUSTOM_STORAGE_KEY, {});
    if (!list.length) delete all[docKey];
    else all[docKey] = list;
    writeJsonStorage(CUSTOM_STORAGE_KEY, all);
  }

  // ─── Strict Validator for User-Created & AI-Imported Framework JSON ────────
  /**
   * Validates & sanitizes a single framework object or JSON array string.
   * Refuses entries missing a real title or with fewer than 2 concrete items.
   *
   * @param {string|Array<object>} input
   * @returns {{ valid: Array<object>, rejected: Array<string>, error: string }}
   */
  function parseAndValidateFrameworkImport(input) {
    let parsed = input;
    if (typeof input === 'string') {
      let raw = input.trim();
      if (!raw) return { valid: [], rejected: [], error: 'Paste a JSON array of frameworks first.' };
      const fence = raw.match(/```(?:json)?\s*([\s\S]+?)```/i);
      if (fence) raw = fence[1].trim();
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        return { valid: [], rejected: [], error: `Invalid JSON: ${err?.message || 'parse error'}` };
      }
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray(parsed.frameworks)) {
      parsed = parsed.frameworks;
    }
    if (!Array.isArray(parsed)) {
      return { valid: [], rejected: [], error: 'Expected a JSON array of framework objects: [{ "title": "...", "count": "4", "items": [...] }].' };
    }

    const valid = [];
    const rejected = [];
    const ts = Date.now().toString(36);

    parsed.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        rejected.push(`Entry #${idx + 1}: not an object.`);
        return;
      }
      const title = cleanInlineMarkdown(entry.title || '').slice(0, 140);
      if (title.length < 3) {
        rejected.push(`Entry #${idx + 1}: missing framework title.`);
        return;
      }
      const rawItems = Array.isArray(entry.items)
        ? entry.items
        : typeof entry.items === 'string'
        ? entry.items.split('\n')
        : [];
      const items = rawItems
        .map((it) => trimItemText(String(it || ''), 240))
        .filter((it) => it.length >= 2);
      if (items.length < 2) {
        rejected.push(`"${title}": skipped (needs at least 2 concrete numbered items — never invent single-item prose cards).`);
        return;
      }
      if (items.length > 15) {
        rejected.push(`"${title}": skipped (more than 15 items — split into smaller recall chunks).`);
        return;
      }
      const rawCount = String(entry.count || '').trim().replace(/[^0-9+×x-]/g, '').slice(0, 10);
      const count = rawCount || String(items.length);
      const sectionTitle = cleanInlineMarkdown(entry.sectionTitle || entry.section || 'Custom Frameworks').slice(0, 80);
      const secNum = Number.isFinite(Number(entry.sectionNum)) ? Number(entry.sectionNum) : extractSectionNumber(sectionTitle);
      const sectionLabel = cleanInlineMarkdown(entry.sectionLabel || (secNum != null ? `L${secNum}` : 'Custom')).slice(0, 12);
      const heading = cleanInlineMarkdown(entry.heading || '').slice(0, 140);
      const trap = trimItemText(entry.trap || '', 260);

      valid.push({
        id: slugId(`custom-${ts}`, title, idx + 1),
        sectionNum: secNum,
        sectionLabel,
        sectionTitle,
        heading,
        count,
        title,
        items,
        trap,
        origin: 'custom',
      });
    });

    if (!valid.length && !rejected.length) {
      return { valid: [], rejected: [], error: 'The JSON array was empty — no frameworks added.' };
    }
    return { valid, rejected, error: '' };
  }

  function buildStrictExtractionPrompt(docCtx) {
    const code = docCtx?.code ? `${docCtx.code} — ` : '';
    const title = docCtx?.title || 'this course';
    const headings = Array.isArray(docCtx?.toc)
      ? docCtx.toc.filter((h) => h.level === 2 || h.level === 3).slice(0, 45).map((h) => `${'  '.repeat(Math.max(0, h.level - 2))}- ${h.title}`).join('\n')
      : '';
    return [
      `Create a Number-Anchored Recall Skeleton JSON for ${code}${title} using ONLY my attached lecture slides, textbook, and course notes.`,
      '',
      'STRICT ANTI-HALLUCINATION RULES:',
      '1. Extract ONLY authentic, syllabus-verifiable numbered frameworks, taxonomies, multi-stage processes, 2×2 matrices, named lists, or formula families that genuinely exist in the course material.',
      '2. NEVER invent artificial counts or force ordinary narrative prose paragraphs into fake numbered lists. If a topic has no genuine numbered framework, OMIT IT.',
      '3. Keep each item concise (one crisp line) and include a 1-line "trap" ONLY when there is a real exam/MCQ look-alike distinction.',
      '4. Match "heading" to the closest exact section heading from the notes list below when possible.',
      '',
      'Return ONLY valid JSON matching this schema:',
      '```json',
      '[',
      '  {',
      '    "section": "Lesson 1 · Topic Name",',
      '    "sectionNum": 1,',
      '    "count": "4",',
      '    "title": "Exact Framework Name",',
      '    "heading": "Exact matching heading from notes (or empty string)",',
      '    "items": [',
      '      "1. First item — crisp definition",',
      '      "2. Second item — crisp definition",',
      '      "3. Third item — crisp definition",',
      '      "4. Fourth item — crisp definition"',
      '    ],',
      '    "trap": "High-yield exam look-alike distinction (optional)"',
      '  }',
      ']',
      '```',
      headings ? `\nCurrent note headings for reference:\n${headings}` : '',
    ].filter(Boolean).join('\n');
  }

  // ─── Resolve Skeleton for Any Loaded Reference Sheet ───────────────────────
  /**
   * Resolves the active Recall Skeleton for a loaded document (built-in,
   * community, or private), tagging weak sections from live Study-OS telemetry.
   *
   * @param {{
   *   docKey?: string,
   *   courseId?: string,
   *   code?: string,
   *   title?: string,
   *   markdown?: string,
   *   toc?: Array<{level:number, title:string}>,
   *   weakSections?: Array<number>|Set<number>,
   *   customFrameworks?: Array<object>,
   * }} docCtx
   */
  function resolveSkeleton(docCtx = {}) {
    const key = normalizeDocKey(docCtx.docKey || docCtx.file || docCtx.title || '');
    const curatedPack = CURATED_SKELETONS[key] || null;
    const customList = Array.isArray(docCtx.customFrameworks)
      ? docCtx.customFrameworks
      : loadCustomFrameworks(key);

    const weakSet = new Set();
    if (docCtx.weakSections) {
      for (const n of docCtx.weakSections) {
        const num = Number(n);
        if (Number.isFinite(num)) weakSet.add(num);
      }
    }

    let mode = 'empty';
    let baseList = [];
    let label = 'No Verified Frameworks Detected';
    let subtitle = 'No explicit numbered lists or concept tables were found in this note. Study-OS refuses to invent fake counts from prose — add verified frameworks manually or import JSON below.';

    if (curatedPack) {
      mode = 'curated';
      label = curatedPack.label;
      subtitle = curatedPack.subtitle;
      baseList = curatedPack.frameworks.map((fw) => ({ ...fw, origin: 'curated' }));
    } else if (docCtx.markdown) {
      const extracted = extractFrameworksFromMarkdown(docCtx.markdown);
      if (extracted.length) {
        mode = 'auto';
        label = 'Auto-Extracted from Notes';
        subtitle = 'Pulled strictly from explicit numbered lists & concept tables in this note (nothing fabricated from prose). Add or import missing syllabus models anytime.';
        baseList = extracted;
      }
    }

    if (!baseList.length && customList.length) {
      mode = 'custom_only';
      label = 'Custom · Student Verified';
      subtitle = 'Using your locally verified frameworks for this sheet.';
    }

    const merged = [...baseList, ...customList.map((fw) => ({ ...fw, origin: 'custom' }))].map((fw) => {
      const isWeak = fw.sectionNum != null && weakSet.has(Number(fw.sectionNum));
      return { ...fw, weak: isWeak };
    });

    return {
      docKey: key,
      mode,
      label,
      subtitle,
      baseCount: baseList.length,
      customCount: customList.length,
      weakCount: merged.filter((f) => f.weak).length,
      frameworks: merged,
    };
  }

  // ─── Interactive Notes-Tab Controller ──────────────────────────────────────
  function createController(options) {
    const paneEl = options?.paneEl;
    const notesBodyEl = options?.notesBodyEl;
    const notesColEl = options?.notesColEl || notesBodyEl;
    const stageEl = options?.stageEl || null;
    const dividerEl = options?.dividerEl || null;
    const notesBarEl = options?.notesBarEl || null;
    const notesBarTitleEl = options?.notesBarTitleEl || null;
    const toggleBtnEl = options?.toggleBtnEl;
    const onJumpToHeading = typeof options?.onJumpToHeading === 'function' ? options.onJumpToHeading : null;
    const onPracticeSection = typeof options?.onPracticeSection === 'function' ? options.onPracticeSection : null;
    const onModeChange = typeof options?.onModeChange === 'function' ? options.onModeChange : null;
    const onSplitChange = typeof options?.onSplitChange === 'function' ? options.onSplitChange : null;
    const notify = typeof options?.toast === 'function' ? options.toast : () => {};

    const readSplitPref = () => {
      try {
        if (typeof localStorage === 'undefined') return true;
        const v = localStorage.getItem(SPLIT_PREF_KEY);
        return v === null ? true : v === '1';
      } catch {
        return true;
      }
    };
    const writeSplitPref = (on) => {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(SPLIT_PREF_KEY, on ? '1' : '0');
      } catch {}
    };
    const readSplitRatio = () => {
      try {
        const raw = typeof localStorage !== 'undefined' ? Number(localStorage.getItem(SPLIT_RATIO_KEY)) : NaN;
        return Number.isFinite(raw) && raw >= 28 && raw <= 66 ? raw : 42;
      } catch {
        return 42;
      }
    };
    const applySplitRatio = (pct) => {
      const clamped = Math.max(28, Math.min(66, Math.round(pct * 10) / 10));
      if (stageEl) {
        stageEl.style.setProperty('--rsk-left-share', `${clamped}fr`);
        stageEl.style.setProperty('--rsk-right-share', `${Math.round((100 - clamped) * 10) / 10}fr`);
      }
      return clamped;
    };

    let isOpen = false;
    let splitOpen = false;
    let focusedId = ''; // Single unified active-row highlight (shared by keyboard & pointer!)
    let activeOpenId = ''; // Single-accordion: at most 1 card expanded at a time!
    let kbdNavActive = false;
    let lastPointerX = -1;
    let lastPointerY = -1;
    let activeSyncedId = '';
    let activeSyncedHeading = '';
    let currentDocCtx = null;
    let resolved = resolveSkeleton({});
    let statusMap = {};
    let activeFilter = 'all';
    let searchQuery = '';
    let isShuffled = false;
    let shuffledIds = [];
    let showAddForm = false;
    let showImportPanel = false;

    const canSplitNow = () => (typeof window !== 'undefined' ? window.innerWidth >= 1120 : false);

    applySplitRatio(readSplitRatio());

    const syncStageDom = ({ silentSplit = false } = {}) => {
      const effectiveSplit = Boolean(isOpen && splitOpen && canSplitNow());
      if (notesColEl) notesColEl.hidden = isOpen && !effectiveSplit;
      if (notesBodyEl && notesBodyEl !== notesColEl) notesBodyEl.hidden = isOpen && !effectiveSplit;
      if (paneEl) paneEl.hidden = !isOpen;
      if (dividerEl) dividerEl.hidden = !effectiveSplit;
      if (stageEl) stageEl.classList.toggle('is-split', effectiveSplit);
      if (notesBarEl) notesBarEl.hidden = !effectiveSplit;
      if (notesBarTitleEl) {
        notesBarTitleEl.textContent = activeSyncedHeading
          ? cleanInlineMarkdown(activeSyncedHeading)
          : (currentDocCtx?.title || 'Reference Notes');
      }
      if (!silentSplit && onSplitChange) onSplitChange(effectiveSplit);
    };

    const syncToggleButton = () => {
      if (!toggleBtnEl) return;
      const total = resolved.frameworks.length;
      toggleBtnEl.classList.toggle('is-active', isOpen);
      toggleBtnEl.setAttribute('aria-pressed', isOpen ? 'true' : 'false');
      const countEl = toggleBtnEl.querySelector('[data-ref-skeleton-count]');
      if (countEl) {
        countEl.textContent = total > 0 ? String(total) : '+';
        countEl.hidden = false;
      }
      const modeHint = resolved.mode === 'curated'
        ? `${total} verified frameworks`
        : total > 0
        ? `${total} extracted frameworks`
        : 'build custom recall skeleton';
      toggleBtnEl.title = isOpen
        ? 'Return to full reference notes'
        : `Number-Anchored Recall Skeleton (${modeHint})`;
    };

    const syncHeadingToNotes = (fw, { forceOpenSplit = false } = {}) => {
      if (!fw || !fw.heading || !onJumpToHeading) return;
      if (forceOpenSplit && canSplitNow() && !splitOpen) {
        splitOpen = true;
        writeSplitPref(true);
      }
      activeSyncedId = fw.id;
      activeSyncedHeading = fw.heading;
      syncStageDom({ silentSplit: false });
      if (splitOpen && canSplitNow()) {
        requestAnimationFrame(() => onJumpToHeading(fw.heading, { inSplit: true }));
      }
    };

    const setSplitOpen = (nextSplit, { heading = '', fwId = '', silent = false, persist = true } = {}) => {
      const want = Boolean(nextSplit) && canSplitNow();
      if (want && !isOpen) isOpen = true;
      splitOpen = want;
      if (persist && canSplitNow()) writeSplitPref(want);
      if (heading) activeSyncedHeading = heading;
      if (fwId) activeSyncedId = fwId;
      if (!splitOpen) {
        activeSyncedId = '';
        activeSyncedHeading = '';
      }
      syncStageDom({ silentSplit: silent });
      syncToggleButton();
      if (isOpen) render();
      if (splitOpen && heading && onJumpToHeading) {
        requestAnimationFrame(() => onJumpToHeading(heading, { inSplit: true }));
      }
    };

    const setOpen = (nextOpen, { silent = false } = {}) => {
      const target = Boolean(nextOpen);
      isOpen = target;
      if (isOpen) {
        // On desktop (>=1120px), honor user's Split Notes preference (default ON for 1-click dual view!)
        splitOpen = canSplitNow() && readSplitPref() && resolved.frameworks.length > 0;
        if (splitOpen && !activeSyncedHeading && resolved.frameworks.length) {
          const seed = resolved.frameworks.find((f) => f.id === activeOpenId) || resolved.frameworks[0];
          if (seed?.heading) {
            activeSyncedId = seed.id;
            activeSyncedHeading = seed.heading;
          }
        }
      } else {
        splitOpen = false;
        activeSyncedId = '';
        activeSyncedHeading = '';
      }
      syncStageDom({ silentSplit: false });
      syncToggleButton();
      if (isOpen) render();
      if (!silent && onModeChange) onModeChange(isOpen);
    };

    const refreshData = (keepUiState = true) => {
      resolved = resolveSkeleton(currentDocCtx || {});
      statusMap = loadStatusMap(resolved.docKey);
      if (!keepUiState) {
        activeFilter = 'all';
        searchQuery = '';
        isShuffled = false;
        shuffledIds = [];
        showAddForm = false;
        showImportPanel = false;
        splitOpen = false;
        focusedId = '';
        activeOpenId = '';
        activeSyncedId = '';
        activeSyncedHeading = '';
      } else {
        // Keep filter valid if weak/custom disappeared
        if (activeFilter === 'weak' && resolved.weakCount === 0) activeFilter = 'all';
        if (activeFilter === 'custom' && resolved.customCount === 0) activeFilter = 'all';
      }
      syncStageDom({ silentSplit: false });
      syncToggleButton();
      if (isOpen) render();
    };

    const setDocument = (docCtx, { preserveOpen = false } = {}) => {
      currentDocCtx = docCtx || {};
      refreshData(false);
      if (!preserveOpen && isOpen) {
        setOpen(false);
      } else {
        syncToggleButton();
        if (isOpen) render();
      }
    };

    const getOrderedFrameworks = () => {
      if (!isShuffled) return resolved.frameworks;
      const byId = new Map(resolved.frameworks.map((f) => [f.id, f]));
      const out = [];
      for (const id of shuffledIds) {
        const hit = byId.get(id);
        if (hit) {
          out.push(hit);
          byId.delete(id);
        }
      }
      for (const rest of byId.values()) out.push(rest);
      return out;
    };

    const getSectionRanges = () => {
      const nums = [...new Set(resolved.frameworks.map((f) => f.sectionNum).filter((n) => n != null))].sort((a, b) => a - b);
      if (nums.length < 9) return [];
      const min = nums[0];
      const max = nums[nums.length - 1];
      const span = max - min + 1;
      const step = Math.ceil(span / 3);
      const ranges = [];
      for (let start = min; start <= max; start += step) {
        const end = Math.min(max, start + step - 1);
        ranges.push({ key: `range:${start}-${end}`, label: `${resolved.mode === 'curated' ? 'L' : 'Ch.'}${start}–${end}`, start, end });
      }
      return ranges;
    };

    const getFilteredList = () => {
      const terms = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
      return getOrderedFrameworks().filter((fw) => {
        if (activeFilter === 'weak' && !fw.weak) return false;
        if (activeFilter === 'retry' && statusMap[fw.id] !== 'retry') return false;
        if (activeFilter === 'unseen' && statusMap[fw.id]) return false;
        if (activeFilter === 'custom' && fw.origin !== 'custom') return false;
        if (activeFilter.startsWith('range:')) {
          const [s, e] = activeFilter.slice(6).split('-').map(Number);
          if (fw.sectionNum == null || fw.sectionNum < s || fw.sectionNum > e) return false;
        }
        if (terms.length) {
          const hay = `${fw.title} ${fw.sectionTitle} ${fw.items.join(' ')} ${fw.trap || ''}`.toLowerCase();
          for (const t of terms) {
            if (!hay.includes(t)) return false;
          }
        }
        return true;
      });
    };

    const getMatchWhere = (fw, rawQuery) => {
      const terms = String(rawQuery || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.length) return '';
      const titleLow = `${fw.title} ${fw.sectionTitle}`.toLowerCase();
      if (terms.every((t) => titleLow.includes(t))) return '';
      const trapLow = String(fw.trap || '').toLowerCase();
      if (trapLow && terms.some((t) => trapLow.includes(t)) && !terms.every((t) => fw.items.join(' ').toLowerCase().includes(t))) {
        return 'in trap';
      }
      return 'in items';
    };

    const renderCardHtml = (fw) => {
      const st = statusMap[fw.id] || '';
      const expanded = activeOpenId === fw.id;
      const isFocused = focusedId === fw.id;
      const isSynced = Boolean(splitOpen && canSplitNow() && activeSyncedId === fw.id);
      const cardCls = `rsk-card${st === 'nailed' ? ' is-nailed' : st === 'retry' ? ' is-retry' : ''}${expanded ? ' is-open' : ''}${isFocused ? ' is-kbd-focus' : ''}${isSynced ? ' is-notes-synced' : ''}`;
      const sectionPill = fw.weak
        ? `<span class="rsk-pill rsk-pill-weak" title="Flagged weak from your live Study-OS progress">${esc(fw.sectionLabel)}</span>`
        : `<span class="rsk-pill">${esc(fw.sectionLabel)}</span>`;
      const originPill = fw.origin === 'custom'
        ? '<span class="rsk-pill rsk-pill-custom">Custom</span>'
        : '';
      const matchWhere = !expanded ? getMatchWhere(fw, searchQuery) : '';
      const matchPill = matchWhere
        ? `<span class="rsk-pill rsk-pill-match" title="Matches hidden text inside this collapsed framework — press Enter to reveal">${esc(matchWhere)}</span>`
        : '';
      const statusMark = st === 'nailed'
        ? '<span class="rsk-mark is-nailed" aria-label="Nailed">✓</span>'
        : st === 'retry'
        ? '<span class="rsk-mark is-retry" aria-label="Marked for retry">↻</span>'
        : '';
      const showNotesBtn = Boolean(fw.heading && onJumpToHeading && (!splitOpen || !canSplitNow()));

      return `
        <div class="${cardCls}" data-rsk-card="${esc(fw.id)}">
          <button type="button" class="rsk-card-head" data-rsk-toggle="${esc(fw.id)}" aria-expanded="${expanded ? 'true' : 'false'}">
            <span class="rsk-count-badge">${esc(fw.count)}</span>
            <span class="rsk-card-title">${renderInlineHtml(fw.title, searchQuery)}</span>
            <span class="rsk-card-meta">
              ${matchPill}
              ${originPill}
              ${sectionPill}
              ${statusMark}
              <span class="rsk-chev" aria-hidden="true">${expanded ? '−' : '+'}</span>
            </span>
          </button>
          ${expanded ? `
            <div class="rsk-card-body">
              <div class="rsk-card-actions rsk-card-actions-top">
                <div class="rsk-card-actions-left">
                  ${showNotesBtn ? `
                    <button type="button" class="rsk-link-btn rsk-notes-jump-btn" data-rsk-jump="${esc(fw.heading)}" data-rsk-jump-id="${esc(fw.id)}">Notes ↗</button>
                  ` : ''}
                  ${currentDocCtx?.courseId && onPracticeSection ? `
                    <button type="button" class="rsk-link-btn rsk-practice-btn" data-rsk-practice-id="${esc(fw.id)}" title="Practice matching tasks for this section">Practice ${esc(fw.sectionLabel || 'Topic')} →</button>
                  ` : ''}
                  ${fw.origin === 'custom' ? `
                    <button type="button" class="rsk-link-btn is-danger" data-rsk-delete="${esc(fw.id)}">Remove</button>
                  ` : ''}
                </div>
                <div class="rsk-card-actions-right">
                  <button type="button" class="rsk-mark-btn${st === 'nailed' ? ' is-nailed' : ''}" data-rsk-mark="${esc(fw.id)}" data-rsk-status="nailed" title="Mark nailed and move on (Key: 1)">
                    ✓ Nailed
                  </button>
                  <button type="button" class="rsk-mark-btn${st === 'retry' ? ' is-retry' : ''}" data-rsk-mark="${esc(fw.id)}" data-rsk-status="retry" title="Mark for retry and move on (Key: 2)">
                    ↻ Retry
                  </button>
                </div>
              </div>
              <ul class="rsk-items">
                ${fw.items.map((it) => `<li>${renderInlineHtml(it, searchQuery)}</li>`).join('')}
              </ul>
              ${fw.trap ? `
                <div class="rsk-trap">
                  <span class="rsk-trap-label">Exam Trap</span>
                  <span>${renderInlineHtml(fw.trap, searchQuery)}</span>
                </div>
              ` : ''}
            </div>
          ` : ''}
        </div>
      `;
    };

    const renderAddFormHtml = () => {
      if (!showAddForm) return '';
      const headingOpts = Array.isArray(currentDocCtx?.toc)
        ? currentDocCtx.toc.filter((h) => h.level === 2 || h.level === 3).slice(0, 60)
        : [];
      return `
        <form class="rsk-drawer" id="rsk-add-form">
          <div class="rsk-drawer-head">
            <strong>Add Verified Framework</strong>
            <button type="button" class="rsk-link-btn" data-rsk-action="close-drawers">Close</button>
          </div>
          <p class="rsk-drawer-hint">Add a genuine numbered model, stages, matrix, or formula family from your syllabus. Stored locally for this sheet.</p>
          <div class="rsk-form-grid">
            <label class="rsk-field rsk-field-sm">
              <span>Count</span>
              <input type="text" name="count" placeholder="4 or 3+4" maxlength="10" autocomplete="off">
            </label>
            <label class="rsk-field rsk-field-lg">
              <span>Framework Title *</span>
              <input type="text" name="title" placeholder="e.g., Four Pillars of Organizational Justice" required maxlength="140">
            </label>
            <label class="rsk-field rsk-field-md">
              <span>Chapter / Lesson</span>
              <input type="text" name="section" placeholder="e.g., Lesson 12 · Motivation" maxlength="80">
            </label>
            ${headingOpts.length ? `
              <label class="rsk-field rsk-field-md">
                <span>Link to Note Heading (optional)</span>
                <select name="heading">
                  <option value="">None</option>
                  ${headingOpts.map((h) => `<option value="${esc(h.title)}">${esc(h.title.slice(0, 72))}</option>`).join('')}
                </select>
              </label>
            ` : ''}
          </div>
          <label class="rsk-field">
            <span>Numbered Items * (one per line, minimum 2)</span>
            <textarea name="items" rows="4" required placeholder="1. Distributive — fairness of outcomes&#10;2. Procedural — fairness of process & voice&#10;3. Interpersonal — dignity & respect&#10;4. Informational — honest explanation of why"></textarea>
          </label>
          <label class="rsk-field">
            <span>Exam / MCQ Trap (optional)</span>
            <input type="text" name="trap" placeholder="e.g., Interpersonal + Informational together = Interactional Justice" maxlength="260">
          </label>
          <div class="rsk-drawer-foot">
            <span class="rsk-form-err" id="rsk-add-err" hidden></span>
            <button type="submit" class="primary-btn rsk-submit-btn">Save Framework</button>
          </div>
        </form>
      `;
    };

    const renderImportPanelHtml = () => {
      if (!showImportPanel) return '';
      const hasCustom = resolved.customCount > 0;
      return `
        <div class="rsk-drawer" id="rsk-import-panel">
          <div class="rsk-drawer-head">
            <strong>Build &amp; Import Verified Frameworks</strong>
            <button type="button" class="rsk-link-btn" data-rsk-action="close-drawers">Close</button>
          </div>
          <p class="rsk-drawer-hint">
            Want a full syllabus skeleton for a course without a curated pack yet? Copy our strict anti-hallucination prompt, run it with your slides/textbook in any AI, then paste the validated JSON array below.
          </p>
          <div class="rsk-import-steps">
            <button type="button" class="ghost-btn rsk-chip-btn" data-rsk-action="copy-prompt">1. Copy Strict Anti-Hallucination Prompt</button>
            ${hasCustom ? `<button type="button" class="ghost-btn rsk-chip-btn" data-rsk-action="export-custom">Export My Custom JSON (${resolved.customCount})</button>` : ''}
            ${hasCustom ? `<button type="button" class="ghost-btn rsk-chip-btn is-danger" data-rsk-action="clear-custom">Clear Custom</button>` : ''}
          </div>
          <label class="rsk-field">
            <span>2. Paste Verified Framework JSON Array</span>
            <textarea id="rsk-import-json" rows="5" placeholder='[{"section":"Topic 1","count":"3","title":"Three Pillars of ...","items":["1. ...","2. ...","3. ..."],"trap":"..."}]'></textarea>
          </label>
          <div class="rsk-drawer-foot">
            <span class="rsk-form-err" id="rsk-import-err" hidden></span>
            <button type="button" class="primary-btn rsk-submit-btn" data-rsk-action="apply-import">Verify &amp; Import</button>
          </div>
        </div>
      `;
    };

    const render = () => {
      if (!paneEl) return;
      const total = resolved.frameworks.length;
      let nailed = 0;
      let retry = 0;
      for (const fw of resolved.frameworks) {
        if (statusMap[fw.id] === 'nailed') nailed++;
        else if (statusMap[fw.id] === 'retry') retry++;
      }
      const unmarked = Math.max(0, total - nailed - retry);
      const pct = total > 0 ? Math.round((nailed / total) * 100) : 0;

      const modeBadgeCls = resolved.mode === 'curated'
        ? 'is-curated'
        : resolved.mode === 'auto'
        ? 'is-auto'
        : resolved.mode === 'custom_only'
        ? 'is-custom'
        : 'is-empty';

      const ranges = getSectionRanges();
      const filterChips = [
        { key: 'all', label: `All (${total})` },
        ...(resolved.weakCount > 0 ? [{ key: 'weak', label: `Weak Focus (${resolved.weakCount})` }] : []),
        { key: 'retry', label: `Retry (${retry})` },
        { key: 'unseen', label: `Unmarked (${unmarked})` },
        ...(resolved.customCount > 0 ? [{ key: 'custom', label: `Custom (${resolved.customCount})` }] : []),
        ...ranges.map((r) => ({ key: r.key, label: r.label })),
      ];

      const list = getFilteredList();
      let listHtml = '';

      if (total === 0) {
        listHtml = `
          <div class="rsk-empty-card">
            <div class="rsk-empty-icon" aria-hidden="true">◎</div>
            <h3>No Verified Numbered Frameworks Yet</h3>
            <p>
              Study-OS scanned this sheet for explicit numbered lists and named concept tables and found none — and deliberately refuses to invent artificial counts from ordinary prose.
            </p>
            <div class="rsk-empty-actions">
              <button type="button" class="primary-btn" data-rsk-action="toggle-add">+ Add a Framework</button>
              <button type="button" class="ghost-btn" data-rsk-action="toggle-import">Build via Strict AI Prompt →</button>
              <button type="button" class="ghost-btn" data-rsk-action="back-to-notes">← Back to Notes</button>
            </div>
          </div>
        `;
      } else if (!list.length) {
        listHtml = `<div class="rsk-empty-filter">No frameworks match this filter. <button type="button" class="rsk-link-btn" data-rsk-filter="all">Show all ${total}</button></div>`;
      } else if (isShuffled) {
        listHtml = `<div class="rsk-group-list">${list.map(renderCardHtml).join('')}</div>`;
      } else {
        const groups = new Map();
        for (const fw of list) {
          const gKey = fw.sectionTitle || 'Frameworks';
          if (!groups.has(gKey)) groups.set(gKey, { title: gKey, weak: false, items: [] });
          const g = groups.get(gKey);
          if (fw.weak) g.weak = true;
          g.items.push(fw);
        }
        listHtml = [...groups.values()].map((g) => {
          const doneInGroup = g.items.filter((x) => statusMap[x.id] === 'nailed').length;
          return `
            <section class="rsk-group">
              <div class="rsk-group-head">
                <h3 class="rsk-group-title${g.weak ? ' is-weak' : ''}">${esc(g.title)}</h3>
                <span class="rsk-group-progress">${doneInGroup}/${g.items.length}</span>
              </div>
              <div class="rsk-group-list">
                ${g.items.map(renderCardHtml).join('')}
              </div>
            </section>
          `;
        }).join('');
      }

      const prevScrollTop = paneEl.scrollTop;
      const splitActiveNow = Boolean(splitOpen && canSplitNow());
      paneEl.innerHTML = `
        <div class="rsk-wrap">
          <section class="rsk-hero rsk-hero-compact">
            <div class="rsk-compact-row">
              <div class="rsk-compact-left">
                <span class="rsk-provenance ${modeBadgeCls}" title="${esc(resolved.subtitle)}">${esc(resolved.label)}</span>
                ${total > 0 ? `
                  <span class="rsk-score-inline"><strong>${nailed}/${total}</strong> nailed${retry > 0 ? ` · <span class="rsk-score-retry">${retry} retry</span>` : ''}</span>
                ` : ''}
              </div>
              <div class="rsk-compact-right">
                ${total > 0 ? `
                  <button type="button" class="rsk-split-toggle-btn${splitActiveNow ? ' is-active' : ''}" data-rsk-action="toggle-split" aria-pressed="${splitActiveNow ? 'true' : 'false'}" title="Toggle side-by-side Notes pane (Key: N)">
                    <svg viewBox="0 0 24 24" width="12.5" height="12.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <rect x="3" y="4" width="18" height="16" rx="2.5"></rect><line x1="11" y1="4" x2="11" y2="20"></line>
                    </svg>
                    <span>${splitActiveNow ? 'Split Notes' : 'Show Notes'}</span>
                  </button>
                  <button type="button" class="rsk-tool-btn${isShuffled ? ' is-active' : ''}" data-rsk-action="shuffle" title="Interleave frameworks across chapters">${isShuffled ? 'Grouped' : 'Shuffle'}</button>
                ` : ''}
                <button type="button" class="rsk-tool-btn${showAddForm ? ' is-active' : ''}" data-rsk-action="toggle-add" title="Add a custom verified framework">+ Add</button>
                <button type="button" class="rsk-tool-btn${showImportPanel ? ' is-active' : ''}" data-rsk-action="toggle-import" title="Copy strict anti-hallucination prompt or import JSON">AI Import</button>
                ${total > 0 && (nailed > 0 || retry > 0) ? `
                  <button type="button" class="rsk-tool-btn is-muted" data-rsk-action="reset" title="Reset nailed & retry marks for this sheet">Reset</button>
                ` : ''}
              </div>
            </div>

            ${total > 0 ? `
              <div class="rsk-progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Recall skeleton mastery">
                <div class="rsk-progress-fill" style="width:${pct}%"></div>
              </div>
              <div class="rsk-controls">
                <div class="rsk-filters" role="group" aria-label="Filter frameworks">
                  ${filterChips.map((c) => `
                    <button type="button" class="rsk-filter-chip${activeFilter === c.key ? ' is-active' : ''}" data-rsk-filter="${esc(c.key)}">${esc(c.label)}</button>
                  `).join('')}
                </div>
                <div class="rsk-search-wrap">
                  <input type="search" class="rsk-search" id="rsk-search-input" placeholder="Search all (⌘F / /)…" aria-label="Search all frameworks including collapsed items and traps" value="${esc(searchQuery)}">
                  ${searchQuery.trim() ? `<span class="rsk-search-badge">${list.length}</span>` : ''}
                </div>
              </div>
              <div class="rsk-kbd-hint">Keys: <kbd>⌘F</kbd>/<kbd>/</kbd> search all · <kbd>↑</kbd><kbd>↓</kbd>/<kbd>W</kbd><kbd>S</kbd> select · <kbd>→</kbd>/<kbd>D</kbd>/<kbd>Enter</kbd> reveal · <kbd>←</kbd>/<kbd>A</kbd> close · <kbd>1</kbd> Nailed · <kbd>2</kbd> Retry · <kbd>N</kbd> Split</div>
            ` : ''}
          </section>

          ${renderAddFormHtml()}
          ${renderImportPanelHtml()}

          <div class="rsk-body">
            ${listHtml}
          </div>
        </div>
      `;
      if (prevScrollTop > 0) paneEl.scrollTop = prevScrollTop;

      // Restore search focus/cursor smoothly and support ↓/↑/Enter/Esc straight from search!
      const searchEl = paneEl.querySelector('#rsk-search-input');
      if (searchEl) {
        searchEl.addEventListener('input', (ev) => {
          const el = /** @type {HTMLInputElement} */ (ev.target);
          searchQuery = el.value;
          const matches = getFilteredList();
          focusedId = searchQuery.trim() && matches.length ? matches[0].id : focusedId;
          const pos = el.selectionStart || searchQuery.length;
          render();
          const fresh = /** @type {HTMLInputElement | null} */ (paneEl.querySelector('#rsk-search-input'));
          if (fresh) {
            fresh.focus();
            try { fresh.setSelectionRange(pos, pos); } catch {}
          }
        });
        searchEl.addEventListener('keydown', (ev) => {
          const matches = getFilteredList();
          if (ev.key === 'ArrowDown' && matches.length) {
            ev.preventDefault();
            const curIdx = matches.findIndex((f) => f.id === focusedId);
            focusedId = matches[curIdx < 0 ? 0 : Math.min(matches.length - 1, curIdx + 1)].id;
            render();
            const fresh = /** @type {HTMLInputElement | null} */ (paneEl.querySelector('#rsk-search-input'));
            fresh?.focus();
            paneEl.querySelector(`[data-rsk-card="${CSS.escape(focusedId)}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
          } else if (ev.key === 'ArrowUp' && matches.length) {
            ev.preventDefault();
            const curIdx = matches.findIndex((f) => f.id === focusedId);
            focusedId = matches[curIdx <= 0 ? 0 : curIdx - 1].id;
            render();
            const fresh = /** @type {HTMLInputElement | null} */ (paneEl.querySelector('#rsk-search-input'));
            fresh?.focus();
            paneEl.querySelector(`[data-rsk-card="${CSS.escape(focusedId)}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
          } else if (ev.key === 'Enter' && matches.length) {
            ev.preventDefault();
            const pick = matches.find((f) => f.id === focusedId) || matches[0];
            focusedId = pick.id;
            activeOpenId = pick.id;
            kbdNavActive = true;
            paneEl.classList.add('is-kbd-nav');
            if (splitOpen && canSplitNow()) syncHeadingToNotes(pick);
            render();
            paneEl.querySelector(`[data-rsk-card="${CSS.escape(pick.id)}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
          } else if (ev.key === 'Escape') {
            ev.preventDefault();
            if (searchQuery) {
              searchQuery = '';
              render();
            } else {
              /** @type {HTMLElement} */ (searchEl).blur();
            }
          }
        });
      }

      const addForm = paneEl.querySelector('#rsk-add-form');
      if (addForm) {
        addForm.addEventListener('submit', (ev) => {
          ev.preventDefault();
          const fd = new FormData(/** @type {HTMLFormElement} */ (addForm));
          const title = String(fd.get('title') || '').trim();
          const count = String(fd.get('count') || '').trim();
          const section = String(fd.get('section') || '').trim() || 'Custom Frameworks';
          const heading = String(fd.get('heading') || '').trim();
          const trap = String(fd.get('trap') || '').trim();
          const items = String(fd.get('items') || '').split('\n').map((s) => s.trim()).filter(Boolean);
          const check = parseAndValidateFrameworkImport([{ title, count, section, heading, items, trap }]);
          const errEl = paneEl.querySelector('#rsk-add-err');
          if (check.error || !check.valid.length) {
            if (errEl) {
              errEl.textContent = check.error || check.rejected[0] || 'Please enter a title and at least 2 items.';
              errEl.hidden = false;
            }
            return;
          }
          const existing = loadCustomFrameworks(resolved.docKey);
          saveCustomFrameworks(resolved.docKey, [...existing, ...check.valid]);
          showAddForm = false;
          refreshData(true);
          notify(`Added "${check.valid[0].title}" to this sheet's Recall Skeleton.`);
        });
      }
    };

    const handlePaneClick = async (ev) => {
      const target = /** @type {HTMLElement | null} */ (ev.target);
      if (!target) return;

      const filterBtn = target.closest('[data-rsk-filter]');
      if (filterBtn) {
        activeFilter = filterBtn.getAttribute('data-rsk-filter') || 'all';
        render();
        return;
      }

      const markBtn = target.closest('[data-rsk-mark]');
      if (markBtn) {
        const id = markBtn.getAttribute('data-rsk-mark') || '';
        const st = markBtn.getAttribute('data-rsk-status') || '';
        const nextSt = statusMap[id] === st ? '' : st;
        statusMap[id] = nextSt;
        // Auto-collapse after marking Nailed OR Retry so the next framework glides right under your cursor!
        if (nextSt && activeOpenId === id) activeOpenId = '';
        saveStatusMap(resolved.docKey, statusMap);
        render();
        return;
      }

      const practiceBtn = target.closest('[data-rsk-practice-id]');
      if (practiceBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const fwId = practiceBtn.getAttribute('data-rsk-practice-id') || '';
        const fw = resolved.frameworks.find((f) => f.id === fwId);
        if (fw && onPracticeSection && currentDocCtx?.courseId) {
          onPracticeSection(currentDocCtx.courseId, fw.sectionNum, fw);
        }
        return;
      }

      const jumpBtn = target.closest('[data-rsk-jump]');
      if (jumpBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const heading = jumpBtn.getAttribute('data-rsk-jump') || '';
        const fwId = jumpBtn.getAttribute('data-rsk-jump-id') || '';
        if (canSplitNow()) {
          setSplitOpen(true, { heading, fwId });
        } else {
          setOpen(false);
          if (onJumpToHeading && heading) onJumpToHeading(heading, { inSplit: false });
        }
        return;
      }

      const delBtn = target.closest('[data-rsk-delete]');
      if (delBtn) {
        const id = delBtn.getAttribute('data-rsk-delete') || '';
        const next = loadCustomFrameworks(resolved.docKey).filter((x) => x.id !== id);
        saveCustomFrameworks(resolved.docKey, next);
        if (activeOpenId === id) activeOpenId = '';
        delete statusMap[id];
        saveStatusMap(resolved.docKey, statusMap);
        refreshData(true);
        notify('Removed custom framework.');
        return;
      }

      const toggleCardBtn = target.closest('[data-rsk-toggle]');
      if (toggleCardBtn) {
        const id = toggleCardBtn.getAttribute('data-rsk-toggle') || '';
        const opening = activeOpenId !== id;
        focusedId = id;
        // Single-accordion: opening a framework auto-collapses the previous one!
        activeOpenId = opening ? id : '';
        if (opening) {
          const fw = resolved.frameworks.find((f) => f.id === id);
          if (fw && splitOpen && canSplitNow()) {
            syncHeadingToNotes(fw);
          }
        }
        render();
        return;
      }

      const actionBtn = target.closest('[data-rsk-action]');
      if (!actionBtn) return;
      const act = actionBtn.getAttribute('data-rsk-action');
      if (act === 'back-to-notes') {
        const lastHeading = activeSyncedHeading;
        setOpen(false);
        if (lastHeading && onJumpToHeading) {
          requestAnimationFrame(() => onJumpToHeading(lastHeading, { inSplit: false }));
        }
      } else if (act === 'toggle-split') {
        if (splitOpen) {
          setSplitOpen(false);
        } else {
          const seedFw = resolved.frameworks.find((f) => f.id === activeOpenId) || resolved.frameworks[0] || null;
          setSplitOpen(true, { heading: seedFw?.heading || '', fwId: seedFw?.id || '' });
        }
      } else if (act === 'reset') {
        statusMap = {};
        activeOpenId = '';
        saveStatusMap(resolved.docKey, statusMap);
        render();
        notify('Reset Recall Skeleton self-check marks for this sheet.');
      } else if (act === 'shuffle') {
        isShuffled = !isShuffled;
        if (isShuffled) {
          shuffledIds = resolved.frameworks.map((f) => f.id);
          for (let k = shuffledIds.length - 1; k > 0; k--) {
            const r = Math.floor(Math.random() * (k + 1));
            [shuffledIds[k], shuffledIds[r]] = [shuffledIds[r], shuffledIds[k]];
          }
          activeOpenId = '';
        }
        render();
      } else if (act === 'toggle-add') {
        showAddForm = !showAddForm;
        if (showAddForm) showImportPanel = false;
        render();
      } else if (act === 'toggle-import') {
        showImportPanel = !showImportPanel;
        if (showImportPanel) showAddForm = false;
        render();
      } else if (act === 'close-drawers') {
        showAddForm = false;
        showImportPanel = false;
        render();
      } else if (act === 'copy-prompt') {
        const prompt = buildStrictExtractionPrompt(currentDocCtx);
        try {
          await navigator.clipboard.writeText(prompt);
          notify('Copied strict anti-hallucination framework prompt to clipboard.');
        } catch {
          notify('Could not copy automatically — check clipboard permissions.');
        }
      } else if (act === 'export-custom') {
        const custom = loadCustomFrameworks(resolved.docKey);
        const payload = JSON.stringify(custom.map(({ sectionTitle, sectionNum, count, title, heading, items, trap }) => ({
          section: sectionTitle, sectionNum, count, title, heading, items, trap,
        })), null, 2);
        try {
          await navigator.clipboard.writeText(payload);
          notify(`Copied ${custom.length} custom framework(s) as JSON.`);
        } catch {
          notify('Could not access clipboard.');
        }
      } else if (act === 'clear-custom') {
        saveCustomFrameworks(resolved.docKey, []);
        refreshData(true);
        notify('Cleared custom frameworks for this sheet.');
      } else if (act === 'apply-import') {
        const ta = /** @type {HTMLTextAreaElement | null} */ (paneEl?.querySelector('#rsk-import-json'));
        const errEl = paneEl?.querySelector('#rsk-import-err');
        const result = parseAndValidateFrameworkImport(ta?.value || '');
        if (result.error || !result.valid.length) {
          if (errEl) {
            errEl.textContent = result.error || result.rejected[0] || 'No valid frameworks found.';
            errEl.hidden = false;
          }
          return;
        }
        const existing = loadCustomFrameworks(resolved.docKey);
        saveCustomFrameworks(resolved.docKey, [...existing, ...result.valid]);
        showImportPanel = false;
        refreshData(true);
        const skippedNote = result.rejected.length ? ` (${result.rejected.length} low-quality entry skipped)` : '';
        notify(`Imported ${result.valid.length} verified framework(s)${skippedNote}.`);
      }
    };

    if (paneEl) {
      paneEl.addEventListener('click', handlePaneClick);
      // Spotlight / Linear single-cursor modality:
      // Real mouse movement (>4px) hands the SINGLE highlight smoothly to the hovered card
      // and unlocks pointer mode; arrow keys lock out parked cursor hover until mouse moves again.
      paneEl.addEventListener('pointermove', (ev) => {
        if (ev.pointerType && ev.pointerType !== 'mouse') return;
        const dx = lastPointerX < 0 ? 99 : Math.abs(ev.clientX - lastPointerX);
        const dy = lastPointerY < 0 ? 99 : Math.abs(ev.clientY - lastPointerY);
        if (kbdNavActive && dx < 4 && dy < 4) return;
        lastPointerX = ev.clientX;
        lastPointerY = ev.clientY;
        if (kbdNavActive) {
          kbdNavActive = false;
          paneEl.classList.remove('is-kbd-nav');
        }
        const cardEl = /** @type {HTMLElement | null} */ (ev.target)?.closest?.('[data-rsk-card]');
        const hoverId = cardEl?.getAttribute('data-rsk-card') || '';
        if (hoverId && hoverId !== focusedId) {
          const prevEl = focusedId ? paneEl.querySelector(`[data-rsk-card="${CSS.escape(focusedId)}"]`) : null;
          prevEl?.classList.remove('is-kbd-focus');
          focusedId = hoverId;
          cardEl.classList.add('is-kbd-focus');
        }
      }, { passive: true });
      paneEl.addEventListener('pointerleave', () => {
        if (kbdNavActive || !focusedId) return;
        const prevEl = paneEl.querySelector(`[data-rsk-card="${CSS.escape(focusedId)}"]`);
        prevEl?.classList.remove('is-kbd-focus');
        focusedId = '';
      });
    }

    // Keyboard power navigation while Recall Skeleton is active:
    // ↑↓ / WS / JK selects without expanding (no answer spoilers!), →/D expands & syncs Notes,
    // ←/A/Esc collapses, Enter/Space toggles, 1 = Nailed, 2 = Retry (collapses & selects next),
    // N = Split Notes, / = Focus keyword filter.
    if (typeof document !== 'undefined') {
      const onKeyDown = (ev) => {
        if (!isOpen || !paneEl || !paneEl.isConnected || paneEl.hidden) return;
        if (document.querySelector('dialog[open]')) return;

        // Cmd+F / Ctrl+F intercepts native find (which cannot see inside collapsed frameworks!)
        // and focuses the Skeleton full-text search box. Pressing Cmd+F a second time while
        // already inside the search box falls through to native browser find if desired.
        if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'f') {
          const searchEl = /** @type {HTMLInputElement | null} */ (paneEl.querySelector('#rsk-search-input'));
          if (searchEl && document.activeElement !== searchEl) {
            ev.preventDefault();
            searchEl.focus();
            searchEl.select?.();
            return;
          }
        }

        const tag = (ev.target?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.target?.isContentEditable) {
          return;
        }
        if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

        const k = ev.key;
        const kLow = k.length === 1 ? k.toLowerCase() : k;

        if (k === '/') {
          const searchEl = /** @type {HTMLInputElement | null} */ (paneEl.querySelector('#rsk-search-input'));
          if (searchEl) {
            ev.preventDefault();
            searchEl.focus();
            searchEl.select?.();
          }
          return;
        }

        const list = getFilteredList();
        if (!list.length) return;

        const scrollFocusedIntoView = (id) => {
          if (!id) return;
          paneEl.querySelector(`[data-rsk-card="${CSS.escape(id)}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        };

        const enterKbdNav = () => {
          kbdNavActive = true;
          paneEl.classList.add('is-kbd-nav');
          if (document.activeElement && document.activeElement !== document.body) {
            /** @type {HTMLElement} */ (document.activeElement).blur?.();
          }
        };

        const currentTargetId = focusedId || activeOpenId;

        if (k === 'ArrowDown' || kLow === 's' || kLow === 'j') {
          ev.preventDefault();
          enterKbdNav();
          const curIdx = list.findIndex((f) => f.id === currentTargetId);
          const nextIdx = curIdx < 0 ? 0 : Math.min(list.length - 1, curIdx + 1);
          focusedId = list[nextIdx].id;
          render();
          scrollFocusedIntoView(focusedId);
        } else if (k === 'ArrowUp' || kLow === 'w' || kLow === 'k') {
          ev.preventDefault();
          enterKbdNav();
          const curIdx = list.findIndex((f) => f.id === currentTargetId);
          const prevIdx = curIdx < 0 ? 0 : Math.max(0, curIdx - 1);
          focusedId = list[prevIdx].id;
          render();
          scrollFocusedIntoView(focusedId);
        } else if (k === 'ArrowRight' || kLow === 'd') {
          ev.preventDefault();
          enterKbdNav();
          const targetId = currentTargetId || list[0].id;
          focusedId = targetId;
          if (activeOpenId !== targetId) {
            activeOpenId = targetId;
            const fw = list.find((f) => f.id === targetId);
            if (fw && splitOpen && canSplitNow()) syncHeadingToNotes(fw);
            render();
            scrollFocusedIntoView(focusedId);
          }
        } else if (k === 'ArrowLeft' || kLow === 'a' || k === 'Escape') {
          if (!activeOpenId) return;
          ev.preventDefault();
          enterKbdNav();
          focusedId = activeOpenId;
          activeOpenId = '';
          render();
          scrollFocusedIntoView(focusedId);
        } else if (k === 'Enter' || k === ' ') {
          // Only hijack Enter/Space when focused on the skeleton list (not a filter/tool button)
          const activeEl = document.activeElement;
          if (activeEl && activeEl !== document.body && activeEl.closest?.('.rsk-hero, .rsk-drawer, .rsk-split-notes-bar, .ref-reader-bar')) {
            return;
          }
          ev.preventDefault();
          enterKbdNav();
          const targetId = currentTargetId || list[0].id;
          focusedId = targetId;
          const opening = activeOpenId !== targetId;
          activeOpenId = opening ? targetId : '';
          if (opening) {
            const fw = list.find((f) => f.id === targetId);
            if (fw && splitOpen && canSplitNow()) syncHeadingToNotes(fw);
          }
          render();
          scrollFocusedIntoView(focusedId);
        } else if ((k === '1' || k === '2') && currentTargetId) {
          ev.preventDefault();
          enterKbdNav();
          const curIdx = list.findIndex((f) => f.id === currentTargetId);
          const nextSt = k === '1' ? 'nailed' : 'retry';
          statusMap[currentTargetId] = statusMap[currentTargetId] === nextSt ? '' : nextSt;
          saveStatusMap(resolved.docKey, statusMap);
          activeOpenId = ''; // Always collapse cleanly after marking
          const nextList = getFilteredList();
          if (nextList.length) {
            const nextIdx = Math.min(Math.max(0, curIdx + (nextList.some((f) => f.id === currentTargetId) ? 1 : 0)), nextList.length - 1);
            focusedId = nextList[nextIdx].id;
          } else {
            focusedId = '';
          }
          render();
          scrollFocusedIntoView(focusedId);
        } else if (kLow === 'n') {
          if (!canSplitNow()) return;
          ev.preventDefault();
          const seedFw = resolved.frameworks.find((f) => f.id === (activeOpenId || focusedId)) || list[0];
          setSplitOpen(!splitOpen, { heading: seedFw?.heading || '', fwId: seedFw?.id || '' });
        }
      };
      document.addEventListener('keydown', onKeyDown);
    }

    // Draggable Split Divider (reuses Study-OS .runner-divider pointer-capture pattern)
    if (dividerEl && stageEl) {
      let dragging = false;
      dividerEl.addEventListener('pointerdown', (ev) => {
        if (!splitOpen || !canSplitNow()) return;
        dragging = true;
        stageEl.classList.add('is-resizing');
        try { dividerEl.setPointerCapture(ev.pointerId); } catch {}
        ev.preventDefault();
      });
      dividerEl.addEventListener('pointermove', (ev) => {
        if (!dragging) return;
        const rect = stageEl.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = ((ev.clientX - rect.left) / rect.width) * 100;
        const saved = applySplitRatio(pct);
        try { localStorage.setItem(SPLIT_RATIO_KEY, String(saved)); } catch {}
      });
      const stopDrag = () => {
        if (!dragging) return;
        dragging = false;
        stageEl.classList.remove('is-resizing');
      };
      dividerEl.addEventListener('pointerup', stopDrag);
      dividerEl.addEventListener('pointercancel', stopDrag);
      dividerEl.addEventListener('dblclick', () => {
        const reset = applySplitRatio(42);
        try { localStorage.setItem(SPLIT_RATIO_KEY, String(reset)); } catch {}
      });
    }
    if (notesBarEl) {
      notesBarEl.addEventListener('click', (ev) => {
        const target = /** @type {HTMLElement | null} */ (ev.target);
        const btn = target?.closest?.('[data-rsk-split-action]');
        if (!btn) return;
        const act = btn.getAttribute('data-rsk-split-action');
        if (act === 'close-split') {
          setSplitOpen(false);
        } else if (act === 'full-notes') {
          const h = activeSyncedHeading;
          setOpen(false);
          if (h && onJumpToHeading) {
            requestAnimationFrame(() => onJumpToHeading(h, { inSplit: false }));
          }
        }
      });
    }
    if (toggleBtnEl) {
      toggleBtnEl.addEventListener('click', () => setOpen(!isOpen));
    }

    syncToggleButton();

    return {
      setDocument,
      setOpen,
      setSplitOpen,
      isOpen: () => isOpen,
      isSplit: () => Boolean(isOpen && splitOpen && canSplitNow()),
      getResolved: () => resolved,
      render,
    };
  }

  return {
    CURATED_SKELETONS,
    extractFrameworksFromMarkdown,
    parseAndValidateFrameworkImport,
    buildStrictExtractionPrompt,
    resolveSkeleton,
    createController,
  };
}));
