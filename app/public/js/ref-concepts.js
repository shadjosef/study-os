'use strict';

/**
 * Study-OS Semantic Concept Cross-Link Graph & Hover/Click Bridge Popover
 *
 * Visualizes internal mental connections across chapters right inside Reference notes:
 *  - Curated high-yield domain graph for EXC 3460 (Organizational Behavior & Leadership)
 *  - Automatic dynamic TOC concept linker for every other course reference sheet
 *  - Subtle dotted inline concept highlights (first mention per section, cross-chapter only)
 *  - Interactive hover/click Concept Bridge Card showing HOW two chapters connect,
 *    neighbor concept chips to walk the mental web, and 1-click jump to the target section
 *  - Compact "Connected Concepts" chip strip appended cleanly to each section
 */
window.StudyRefConcepts = (() => {
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const normText = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/^#+\s*/, '')
      .replace(/[`*_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  // Curated EXC 3460 (BI Oslo · Organizational Behavior & Leadership) Domain Graph
  const OB_GRAPH = [
    {
      id: 'ebm',
      title: 'Evidence-Based Management (EBM)',
      chapter: 'Ch. 1.2',
      chapterNum: '1',
      heading: '1.2 Systematic Study, Evidence-Based Management (EBM), and Intuition',
      essence: 'Combines 4 evidence pillars (science, org data, stakeholders, expertise) to beat gut-feeling bias.',
      terms: ['evidence-based management', 'systematic study', 'contingency variables'],
      links: [
        { to: 'bounded-rationality', why: 'EBM counteracts intuition errors, availability bias, and confirmation bias in managerial decisions (Ch. 13).' },
        { to: 'attribution', why: 'Systematic data checks prevent Fundamental Attribution Error when diagnosing low performance (Ch. 3.2).' },
        { to: 'big-five', why: 'EBM selects validated Big Five & structured interviews over weak MBTI personality types (Ch. 3.4).' },
      ],
    },
    {
      id: 'org-culture',
      title: 'Organizational Culture & Schein Iceberg',
      chapter: 'Ch. 2.1–2.3',
      chapterNum: '2',
      heading: '2.1 Organizational Culture as Social Control ("How We Do Things Around Here")',
      essence: 'Shared norms, values, and assumptions acting as social control: Artifacts → Espoused Values → Basic Assumptions.',
      terms: ['organizational culture', 'organisational culture', 'culture iceberg', 'espoused values', 'socialization', 'counterculture', 'subculture'],
      links: [
        { to: 'po-fit', why: 'Selection & socialization align newcomers to firm values (Person–Organization Fit, Ch. 3.5 — PepsiCo vs. Luxury Hotel).' },
        { to: 'full-range-leadership', why: 'Leaders create and shift culture via visible role-modeling, what they measure, and what they reward (Ch. 5.5).' },
        { to: 'group-norms', why: 'Micro-level team norms and path dependence scale up into macro organizational culture (Ch. 4.3).' },
        { to: 'change-kotter', why: 'Strong culture stabilizes daily work yet becomes the #1 inertia barrier during transformation (Ch. 10.4).' },
      ],
    },
    {
      id: 'attribution',
      title: 'Kelley Attribution Theory & Perception',
      chapter: 'Ch. 3.2',
      chapterNum: '3',
      heading: '3.2 Kelley\'s Attribution Theory and Bias Traps',
      essence: 'Judges behavior as Internal vs. External via Distinctiveness, Consensus, and Consistency; watch FAE & Self-Serving Bias.',
      terms: ['attribution theory', 'fundamental attribution error', 'selective perception', 'pygmalion effect', 'halo effect', 'self-serving bias'],
      links: [
        { to: 'bounded-rationality', why: 'Perception shortcuts feed directly into biased managerial decision-making and stereotyping (Ch. 13.2).' },
        { to: 'lmx', why: 'Leaders\' early attributions and Pygmalion expectations sort followers into In-Group vs. Out-Group LMX dyads (Ch. 5.4).' },
        { to: 'task-rel-conflict', why: 'Misattributing task disagreements to personal malice turns constructive Task Conflict into Relationship Conflict (Ch. 14.1).' },
      ],
    },
    {
      id: 'big-five',
      title: 'Big Five Personality & Dark Triad',
      chapter: 'Ch. 3.4',
      chapterNum: '3',
      heading: '3.4 Personality Frameworks: Big Five vs. MBTI & Dark Triad',
      essence: 'OCEAN traits (Conscientiousness = #1 job performance predictor); Dark Triad = Machiavellianism, Narcissism, Psychopathy.',
      terms: ['big five', 'conscientiousness', 'extraversion', 'dark triad', 'machiavellianism', 'narcissism', 'mbti', 'trait activation'],
      links: [
        { to: 'behavioral-leadership', why: 'Extraversion & Conscientiousness predict leader emergence (Trait view), whereas Behavioral theory argues leadership is trainable (Ch. 5.2).' },
        { to: 'full-range-leadership', why: 'Openness, Extraversion & Emotional Stability correlate with Transformational leadership behaviors (Ch. 5.5).' },
        { to: 'charisma-dark-side', why: 'High Narcissism & Machiavellianism turn charismatic charm into toxic, self-serving Dark-Side leadership (Ch. 6.3).' },
        { to: 'power-bases', why: 'Dark Triad personalities lean heavily on political manipulation and Coercive power tactics (Ch. 14.3).' },
      ],
    },
    {
      id: 'po-fit',
      title: 'Person–Job & Person–Organization Fit',
      chapter: 'Ch. 3.5',
      chapterNum: '3',
      heading: '3.5 Values (Rokeach), Fit (P–J & P–O), Situation Strength & Trait Activation',
      essence: 'P–J Fit matches skills to tasks; P–O Fit matches personal values to culture; Strong Situations mute personality differences.',
      terms: ['person-organization fit', 'p–o fit', 'p-o fit', 'person-job fit', 'p–j fit', 'situation strength'],
      links: [
        { to: 'org-culture', why: 'Strong organizational cultures rely on P–O Fit during hiring and socialization to sustain shared values (Ch. 2.2).' },
        { to: 'diversity-creativity', why: 'Over-hiring strictly for identical P–O Fit risks homogeneity and suppresses cognitive diversity & innovation (Ch. 9.2).' },
        { to: 'stress-burnout', why: 'Value misalignment (low P–O Fit) drives cognitive dissonance, emotional exhaustion, and turnover (Ch. 7).' },
      ],
    },
    {
      id: 'group-norms',
      title: 'Group Properties: Roles, Norms & Social Loafing',
      chapter: 'Ch. 4.3',
      chapterNum: '4',
      heading: '4.3 Six Group Properties: Roles, Norms, Status, Size, Cohesiveness & Diversity',
      essence: 'Pivotal vs. peripheral norms, Asch conformity, Social Loafing remedies, and Cohesiveness × High Performance Norms.',
      terms: ['social loafing', 'cohesiveness', 'pivotal norms', 'path dependence', 'team charter', 'psychological contract', 'ostracism'],
      links: [
        { to: 'org-culture', why: 'Early team norms create Path Dependence that hardens into lasting organizational culture (Ch. 2.1).' },
        { to: 'psych-safety', why: 'START SMART Team Charters make psychological contracts explicit and lay the bedrock for Psychological Safety (Ch. 4.6).' },
        { to: 'power-bases', why: 'Status Characteristics Theory explains how informal rank and norms amplify referent/expert influence (Ch. 14.3).' },
        { to: 'job-design-jcm', why: 'Individual identifiability and clear accountability counteract Social Loafing inside autonomous teams (Ch. 12.4).' },
      ],
    },
    {
      id: 'groupthink',
      title: 'Groupthink & Groupshift',
      chapter: 'Ch. 4.4',
      chapterNum: '4',
      heading: '4.4 Group Decision-Making Traps: Groupthink vs. Groupshift',
      essence: 'Groupthink = conformity pressure suppressing dissent; Groupshift = group discussion polarizing attitudes toward extremes.',
      terms: ['groupthink', 'groupshift', 'devil\'s advocate', 'nominal group'],
      links: [
        { to: 'psych-safety', why: 'Psychological Safety eliminates fear of speaking up, breaking Groupthink\'s illusion of unanimity (Ch. 4.6).' },
        { to: 'bounded-rationality', why: 'Groupthink amplifies Confirmation Bias and Escalation of Commitment at the team level (Ch. 13.2).' },
        { to: 'charisma-dark-side', why: 'Over-awe toward a charismatic leader breeds follower deference and severe Groupthink (Ch. 6.2–6.3).' },
      ],
    },
    {
      id: 'psych-safety',
      title: 'Psychological Safety (Edmondson)',
      chapter: 'Ch. 4.6',
      chapterNum: '4',
      heading: '4.6 Psychological Safety × Accountability (Edmondson, 1999)',
      essence: 'Shared belief that the team is safe for interpersonal risk-taking (questions, admitting mistakes) — needs High Accountability to hit the Learning Zone.',
      terms: ['psychological safety', 'learning zone', 'comfort zone', 'anxiety zone'],
      links: [
        { to: 'groupthink', why: 'High Psychological Safety directly prevents Groupthink by normalizing constructive dissent (Ch. 4.4).' },
        { to: 'authentic-servant', why: 'Servant, Ethical, and Authentic leaders actively model vulnerability and build high-safety climates (Ch. 5.6).' },
        { to: 'diversity-creativity', why: 'Workforce diversity only converts into breakthrough creativity when Psychological Safety is high (Ch. 9.2–9.3).' },
        { to: 'task-rel-conflict', why: 'Lets teams debate ideas vigorously (Task Conflict) without sliding into personal attacks (Relationship Conflict, Ch. 14.1).' },
        { to: 'communication', why: 'Lowers upward filtering and silence so bad news actually reaches leaders early (Ch. 8.3).' },
      ],
    },
    {
      id: 'behavioral-leadership',
      title: 'Trait vs. Behavioral Leadership',
      chapter: 'Ch. 5.2',
      chapterNum: '5',
      heading: '5.2 Trait Theories vs. Behavioral Theories (Ohio State & Michigan)',
      essence: 'Trait = who leaders ARE (predicts emergence > effectiveness); Behavioral = what leaders DO (Initiating Structure vs. Consideration — trainable!).',
      terms: ['initiating structure', 'consideration', 'ohio state', 'trait theories', 'behavioral theories'],
      links: [
        { to: 'big-five', why: 'Trait theory directly draws on Big Five (Extraversion, Conscientiousness, Openness) from Ch. 3.4.' },
        { to: 'contingency-leadership', why: 'Contingency models (Fiedler, SLT, Path-Goal) prove NO single behavior fits every situation (Ch. 5.3).' },
        { to: 'full-range-leadership', why: 'Initiating Structure maps to Transactional clarity; Consideration evolves into Individualized Consideration in Transformational leadership (Ch. 5.5).' },
      ],
    },
    {
      id: 'contingency-leadership',
      title: 'Contingency Leadership (Fiedler, SLT, Path-Goal)',
      chapter: 'Ch. 5.3',
      chapterNum: '5',
      heading: '5.3 Contingency Models: Fiedler, Hersey–Blanchard, and Path–Goal',
      essence: 'Fiedler (fixed LPC → match job); Hersey–Blanchard SLT (adapt style to follower Ability × Willingness); Path-Goal (clear obstacles to goals).',
      terms: ['fiedler', 'situational leadership', 'hersey', 'blanchard', 'path-goal', 'path–goal', 'least preferred coworker'],
      links: [
        { to: 'expectancy-theory', why: 'Path-Goal Theory is literally built on Vroom\'s Expectancy Theory: leaders clarify the Effort → Performance → Reward path (Ch. 12.3).' },
        { to: 'behavioral-leadership', why: 'Extends Ohio State task/people behaviors by adding situational moderators (Ch. 5.2).' },
        { to: 'ebm', why: 'Classic illustration of OB Contingency Variables ruling out universal "always" rules (Ch. 1.3).' },
      ],
    },
    {
      id: 'lmx',
      title: 'Leader–Member Exchange (LMX)',
      chapter: 'Ch. 5.4',
      chapterNum: '5',
      heading: '5.4 Leader–Member Exchange (LMX) Theory',
      essence: 'Leaders form unique dyads: high-trust In-Group (more autonomy, support, OCB) vs. formal Out-Group.',
      terms: ['leader-member exchange', 'leader–member exchange', 'lmx', 'in-group', 'out-group'],
      links: [
        { to: 'attribution', why: 'Early similarity biases and Pygmalion expectations heavily steer who enters the LMX In-Group (Ch. 3.2–3.3).' },
        { to: 'equity-justice', why: 'Perceived unfairness between In-Group and Out-Group triggers distributive/interactional injustice resentment (Ch. 12.5).' },
        { to: 'full-range-leadership', why: 'Eva et al. (2024) found 12 leadership styles collapse largely onto shared leader–follower relationship quality (LMX, Ch. 5.5).' },
      ],
    },
    {
      id: 'full-range-leadership',
      title: 'Full-Range Leadership (Laissez-Faire → Transformational)',
      chapter: 'Ch. 5.5',
      chapterNum: '5',
      heading: '5.5 Full-Range Leadership Model (Laissez-Faire, Transactional, Transformational)',
      essence: 'Bass & Avolio Effectiveness × Activity ladder: Laissez-Faire → MBE-P → MBE-A → Contingent Reward → 4 I\'s Transformational.',
      terms: ['full-range leadership', 'transformational leadership', 'transactional leadership', 'laissez-faire', 'contingent reward', 'idealized influence', 'intellectual stimulation'],
      links: [
        { to: 'big-five', why: 'Each leadership style ties to distinct trait profiles: Extraversion/Openness/Emotional Stability support Transformational 4 I\'s (Ch. 3.4).' },
        { to: 'behavioral-leadership', why: 'Combines structured task behaviors (Transactional) with developmental people behaviors (Transformational, Ch. 5.2).' },
        { to: 'charisma-dark-side', why: 'Idealized Influence overlaps with Charisma — without ethics, high charm risks Dark-Side abuse (Ch. 6.1–6.3).' },
        { to: 'sdt-motivation', why: 'Transformational leadership boosts autonomous intrinsic motivation; Transactional contingent rewards target controlled extrinsic drive (Ch. 12.1).' },
        { to: 'power-bases', why: 'Transformational relies on Referent & Expert power; Transactional uses Reward & Legitimate power (Ch. 14.3).' },
        { to: 'org-culture', why: 'Transformational leaders actively reshape organizational culture and vision during change (Ch. 2.7 / 10.4).' },
      ],
    },
    {
      id: 'authentic-servant',
      title: 'Authentic, Ethical & Servant Leadership + Trust',
      chapter: 'Ch. 5.6',
      chapterNum: '5',
      heading: '5.6 Positive Ethics-Anchored Styles & Substitutes for Leadership',
      essence: 'Authentic (self-aware, transparent), Ethical (moral person + manager), Servant (followers first), plus 3-Level Trust progression.',
      terms: ['servant leadership', 'authentic leadership', 'ethical leadership', 'substitutes for leadership', 'identification-based trust', 'knowledge-based trust', 'deterrence-based trust'],
      links: [
        { to: 'psych-safety', why: 'Authentic candor and Servant humility directly build Psychological Safety and learning climates (Ch. 4.6).' },
        { to: 'charisma-dark-side', why: 'Ethical anchors separate socialized positive leaders from personalized Dark-Side charismatics (Ch. 6.3).' },
        { to: 'equity-justice', why: 'Consistent fairness and integrity earn Knowledge-Based and Identification-Based Trust (Ch. 12.5).' },
      ],
    },
    {
      id: 'charisma-dark-side',
      title: 'Charisma, Followership & Dark-Side Leadership',
      chapter: 'Ch. 6.1–6.5',
      chapterNum: '6',
      heading: '6.1 Charismatic Leadership (Weber & Robbins & Judge)',
      essence: 'Vision + personal risk + sensitivity to followers — yet triggers awe-induced deference (Menges), suppression, and unchecked ego (Theranos/FTX).',
      terms: ['charismatic leadership', 'charisma', 'destructive leadership', 'toxic triangle', 'followership', 'awe', 'personalized charismatic'],
      links: [
        { to: 'full-range-leadership', why: 'Charisma sits inside Transformational Idealized Influence, but can become destructive when self-serving (Ch. 5.5).' },
        { to: 'big-five', why: 'Dark Triad traits (Narcissism, Machiavellianism, Psychopathy) fuel destructive leaders in the Toxic Triangle (Ch. 3.4).' },
        { to: 'groupthink', why: 'Awe and conformist followers suppress critical dissent, causing catastrophic Groupthink (Ch. 4.4).' },
      ],
    },
    {
      id: 'stress-burnout',
      title: 'Attitudes, Emotions, Job Satisfaction & Stress',
      chapter: 'Ch. 7',
      chapterNum: '7',
      heading: '7. Lesson 7: Work Environment, Attitudes, Emotions, and Stress',
      essence: 'Cognitive Dissonance, Affective Events Theory, Emotional Labor (surface vs. deep acting), Challenge vs. Hindrance stressors.',
      terms: ['cognitive dissonance', 'affective events theory', 'emotional labor', 'surface acting', 'deep acting', 'hindrance stressor', 'challenge stressor', 'job satisfaction', 'organizational commitment'],
      links: [
        { to: 'ai-offloading', why: 'Techno-overload and 24/7 smartphone invasion act as Hindrance Stressors causing burnout (Ch. 11.4).' },
        { to: 'job-design-jcm', why: 'High Autonomy and Feedback buffer stress and lift Job Satisfaction + Affective Commitment (Ch. 12.5).' },
        { to: 'equity-justice', why: 'Unfair procedures and abusive supervision are primary negative Affective Events driving CWB/turnover (Ch. 12.3).' },
      ],
    },
    {
      id: 'communication',
      title: 'Communication, Channels & Filtering',
      chapter: 'Ch. 8',
      chapterNum: '8',
      heading: '8. Lesson 8: Communication and Organizational Change',
      essence: 'Channel Richness (face-to-face for ambiguous/emotional issues vs. written for routine), upward filtering, selective listening.',
      terms: ['channel richness', 'filtering', 'information overload', 'communication apprehension', 'active listening'],
      links: [
        { to: 'psych-safety', why: 'High Psychological Safety stops upward Filtering so employees report problems honestly (Ch. 4.6).' },
        { to: 'structure', why: 'Tall mechanistic hierarchies multiply vertical levels, amplifying distortion and Filtering (Ch. 10.3).' },
        { to: 'negotiation', why: 'Perspective-taking and connective listening unlock Integrative (win-win) negotiation outcomes (Ch. 14.5).' },
      ],
    },
    {
      id: 'diversity-creativity',
      title: 'Workforce Diversity, Inclusion & Creativity',
      chapter: 'Ch. 9',
      chapterNum: '9',
      heading: '9. Lesson 9: Diversity and Creativity',
      essence: 'Surface-level vs. Deep-level diversity; Faultlines; cognitive diversity lifts innovation ONLY under inclusive leadership & safety.',
      terms: ['surface-level diversity', 'deep-level diversity', 'faultlines', 'inclusion', 'creative'],
      links: [
        { to: 'psych-safety', why: 'Psychological Safety is the bridge turning Deep-Level Diversity into innovation instead of friction (Ch. 4.6).' },
        { to: 'groupthink', why: 'Diverse viewpoints directly break homogenous Groupthink during complex decisions (Ch. 4.4).' },
        { to: 'change-kotter', why: 'Inclusive teams fuel Exploration and planned change adoption (Ch. 8.6 & 10.5).' },
      ],
    },
    {
      id: 'structure',
      title: 'Organizational Structure (Mechanistic vs. Organic)',
      chapter: 'Ch. 10.1–10.3',
      chapterNum: '10',
      heading: '10.3 Strategy, Size, Perrow Technology, Environment & Mechanistic–Organic Fit',
      essence: '7 elements (specialization, departmentalization, chain of command, span of control, centralization, formalization, boundary spanning); Mechanistic = efficiency, Organic = innovation.',
      terms: ['mechanistic', 'organic structure', 'formalization', 'centralization', 'span of control', 'matrix structure', 'bureaucracy'],
      links: [
        { to: 'org-culture', why: 'Structure sets formal rules; Culture supplies informal social control — strong culture can substitute for high formalization (Ch. 2.1).' },
        { to: 'communication', why: 'Tall centralized chains slow decisions and worsen upward Filtering (Ch. 8).' },
        { to: 'change-kotter', why: 'Mechanistic inertia resists radical change; planned change models align culture, communication, and structure (Ch. 8.6).' },
      ],
    },
    {
      id: 'change-kotter',
      title: 'Change Management: Lewin, Kotter & Resistance',
      chapter: 'Ch. 8.5–8.6',
      chapterNum: '8',
      heading: '8.6 Four Approaches to Managing Planned Change (Lewin, Kotter, Action Research, Appreciative Inquiry)',
      essence: 'Lewin (Unfreeze → Move → Refreeze), Kotter 8 Steps (start with Urgency!), Action Research, Appreciative Inquiry & overcoming resistance.',
      terms: ['kotter', 'lewin', 'unfreeze', 'resistance to change', 'adaptive space', 'ambidextrous'],
      links: [
        { to: 'org-culture', why: 'Refreezing change permanently requires updating Culture norms, rewards, and symbols (Ch. 2.7).' },
        { to: 'full-range-leadership', why: 'Transformational leaders create urgency, inspire vision, and guide followers through transition (Ch. 5.5).' },
        { to: 'structure', why: 'Adaptive Space connects flexible Organic innovation pockets with Mechanistic core operations (Ch. 10.3–10.5).' },
      ],
    },
    {
      id: 'ai-offloading',
      title: 'Technology, Algorithmic Management & AI Offloading',
      chapter: 'Ch. 11.4',
      chapterNum: '11',
      heading: '11.4 AI Augmentation vs. Automation & Techno-Stress (Official Tech Q4)',
      essence: 'Kellogg 6 R\'s, Brynjolfsson augmentation vs. automation, Cognitive Offloading skill atrophy, Amara\'s Law, Techno-Stress.',
      terms: ['algorithmic management', 'cognitive offloading', 'technostress', 'techno-stress', 'kellogg', 'amara\'s law', 'collingridge'],
      links: [
        { to: 'sdt-motivation', why: 'Wu et al. (2025): post-GenAI solo work triggers ~3× faster drop in intrinsic motivation and >2× boredom (Ch. 12.2 & 12.6).' },
        { to: 'job-design-jcm', why: 'Algorithmic Restricting/Recording undermines JCM Autonomy and Skill Variety unless designed for augmentation (Ch. 12.5).' },
        { to: 'stress-burnout', why: 'Techno-Overload, Techno-Invasion, and Techno-Insecurity act as classic Hindrance Stressors (Ch. 7).' },
        { to: 'bounded-rationality', why: 'Over-trusting AI outputs causes automation bias and erodes independent judgment (Ch. 13.1).' },
      ],
    },
    {
      id: 'sdt-motivation',
      title: 'SDT, Goal-Setting & Self-Efficacy',
      chapter: 'Ch. 12.2',
      chapterNum: '12',
      heading: '12.2 Contemporary Process & Cognitive Theories (SDT, Goal-Setting, Self-Efficacy)',
      essence: 'SDT 3 basic needs (Autonomy, Competence, Relatedness), Locke Goal-Setting (specific + difficult + feedback), and Bandura Self-Efficacy (4 sources).',
      terms: ['self-determination theory', 'intrinsic motivation', 'extrinsic motivation', 'cognitive evaluation', 'goal-setting', 'self-efficacy', 'vicarious modeling'],
      links: [
        { to: 'full-range-leadership', why: 'Transformational leaders nurture Autonomy & Competence; pure Transactional pay relies on extrinsic control (Ch. 5.5).' },
        { to: 'job-design-jcm', why: 'JCM Autonomy directly fulfills SDT\'s core Autonomy need for lasting intrinsic engagement (Ch. 12.5).' },
        { to: 'ai-offloading', why: 'Over-relying on GenAI erodes perceived competence & autonomy, crashing intrinsic motivation afterward (Wu et al. 2025, Ch. 11.4).' },
      ],
    },
    {
      id: 'expectancy-theory',
      title: 'Vroom Expectancy Theory (M = E × I × V)',
      chapter: 'Ch. 12.4',
      chapterNum: '12',
      heading: '12.4 Vroom\'s Expectancy Theory (M = E × I × V)',
      essence: 'Motivation = Expectancy (E→P) × Instrumentality (P→R) × Valence (value of R) — multiplicative (any 0 kills effort!).',
      terms: ['expectancy theory', 'instrumentality', 'valence'],
      links: [
        { to: 'contingency-leadership', why: 'Path-Goal leadership works directly by raising Expectancy (coaching/removing obstacles) and Instrumentality (clear rewards, Ch. 5.3).' },
        { to: 'full-range-leadership', why: 'Transactional Contingent Reward operates cleanly on Instrumentality (deliver X → get Y, Ch. 5.5).' },
        { to: 'equity-justice', why: 'Even if Expectancy is high, unfair reward ratios destroy perceived Valence & effort (Ch. 12.3).' },
      ],
    },
    {
      id: 'job-design-jcm',
      title: 'Job Characteristics Model (Hackman & Oldham)',
      chapter: 'Ch. 12.5',
      chapterNum: '12',
      heading: '12.5 Job Characteristics Model (JCM) & Applied Job Design (R&J Ch. 8)',
      essence: 'MPS = ((Skill Variety + Task Identity + Task Significance)/3) × Autonomy × Feedback — Autonomy & Feedback are multipliers!',
      terms: ['job characteristics model', 'job crafting', 'job enrichment', 'skill variety', 'task identity', 'task significance', 'motivating potential'],
      links: [
        { to: 'sdt-motivation', why: 'JCM\'s Autonomy multiplier aligns 1-to-1 with Self-Determination Theory\'s Autonomy need (Ch. 12.2).' },
        { to: 'ai-offloading', why: 'Algorithmic management shrinks Autonomy & Task Identity; AI augmentation expands Skill Variety (Ch. 11.4).' },
        { to: 'stress-burnout', why: 'Job Enrichment & Job Crafting turn routine jobs into motivating challenges and cut withdrawal/turnover (Ch. 7).' },
      ],
    },
    {
      id: 'equity-justice',
      title: 'Equity Theory & Organizational Justice',
      chapter: 'Ch. 12.3',
      chapterNum: '12',
      heading: '12.3 Reinforcement, Equity Theory & Four-Way Organizational Justice (Slide 51)',
      essence: 'Distributive (outcome), Procedural (process), Interpersonal (dignity), Informational (explanations) — Procedural + Interactional buffer tough outcomes.',
      terms: ['equity theory', 'organizational justice', 'distributive justice', 'procedural justice', 'interactional justice'],
      links: [
        { to: 'lmx', why: 'Favoritism toward LMX In-Group members triggers distributive & procedural justice backlash from Out-Group peers (Ch. 5.4).' },
        { to: 'authentic-servant', why: 'Ethical and Transparent leadership sustains Procedural & Interactional Justice and builds trust (Ch. 5.6).' },
        { to: 'expectancy-theory', why: 'Broken procedural justice collapses Instrumentality ("even if I perform, politics decides rewards", Ch. 12.4).' },
      ],
    },
    {
      id: 'bounded-rationality',
      title: 'Bounded Rationality, Heuristics & Decision Biases',
      chapter: 'Ch. 13.1–13.3',
      chapterNum: '13',
      heading: '13.1 Rational, Bounded Rationality (Satisficing), and Intuitive Models',
      essence: 'People satisfice instead of optimizing; prone to Anchoring, Availability, Confirmation Bias, Framing, and Escalation of Commitment.',
      terms: ['bounded rationality', 'satisficing', 'escalation of commitment', 'confirmation bias', 'anchoring', 'availability bias', 'overconfidence bias', 'hindsight bias'],
      links: [
        { to: 'ebm', why: 'Evidence-Based Management is the structured antidote to heuristic shortcuts and intuition traps (Ch. 1.2).' },
        { to: 'groupthink', why: 'Individual Confirmation Bias & Escalation of Commitment compound dramatically inside cohesive Groupthink teams (Ch. 4.4).' },
        { to: 'negotiation', why: 'First offers exploit Anchoring; gain vs. loss Framing shifts risk appetite at the bargaining table (Ch. 14.5).' },
      ],
    },
    {
      id: 'task-rel-conflict',
      title: 'Task vs. Relationship Conflict & Handling Modes',
      chapter: 'Ch. 14.1–14.2',
      chapterNum: '14',
      heading: '14.1 Defining Conflict, Functional vs. Dysfunctional, and 3 Conflict Types',
      essence: 'Low-to-moderate Task Conflict sparks creativity; Relationship Conflict is almost ALWAYS dysfunctional.',
      terms: ['task conflict', 'relationship conflict', 'process conflict', 'thomas-kilmann', 'thomas–kilmann', 'collaborating', 'competing'],
      links: [
        { to: 'psych-safety', why: 'Psychological Safety keeps debate focused on ideas (Task) without escalating into personal defensiveness (Relationship, Ch. 4.6).' },
        { to: 'attribution', why: 'Hostile attributions turn innocent work disagreements into toxic Relationship Conflict (Ch. 3.2).' },
        { to: 'negotiation', why: 'Collaborating (high assertiveness + high cooperativeness) maps straight to Integrative Bargaining (Ch. 14.5).' },
      ],
    },
    {
      id: 'power-bases',
      title: 'Power Bases (French & Raven) & Politics',
      chapter: 'Ch. 14.3',
      chapterNum: '14',
      heading: '14.3 Power Bases (French & Raven), Dependence Postulate (Maya), and 9 Influence Tactics',
      essence: 'Formal (Coercive, Reward, Legitimate) vs. Personal (Expert, Referent — strongest links to satisfaction & commitment!).',
      terms: ['coercive power', 'reward power', 'legitimate power', 'expert power', 'referent power', 'bases of power', 'political skill', 'influence tactics'],
      links: [
        { to: 'full-range-leadership', why: 'Transformational leaders win commitment via Referent & Expert power; Transactional uses Reward/Legitimate; Coercive yields mere compliance (Ch. 5.5).' },
        { to: 'big-five', why: 'Dark Triad traits correlate with manipulative politics and Coercive power misuse (Ch. 3.4).' },
        { to: 'group-norms', why: 'Informal group Status and Norms confer Referent influence even without formal rank (Ch. 4.3).' },
      ],
    },
    {
      id: 'negotiation',
      title: 'Negotiation: Distributive vs. Integrative & BATNA',
      chapter: 'Ch. 14.5',
      chapterNum: '14',
      heading: '14.5 Distributive vs. Integrative Bargaining, BATNA & 5 Negotiation Steps',
      essence: 'Distributive = fixed pie (win-lose); Integrative = expand the pie (win-win); BATNA = your walk-away power; Perspective-taking beats intuition.',
      terms: ['distributive bargaining', 'integrative bargaining', 'batna', 'perspective taking', 'zopa'],
      links: [
        { to: 'bounded-rationality', why: 'First offers harness Anchoring; framing proposals as gains vs. losses shapes concessions (Ch. 13.1).' },
        { to: 'task-rel-conflict', why: 'Integrative Bargaining is the practical execution of the Collaborating conflict-handling mode (Ch. 14.1).' },
        { to: 'communication', why: 'Active listening and information sharing expose shared interests needed for Integrative deals (Ch. 8).' },
      ],
    },
  ];

  const OB_BY_ID = new Map(OB_GRAPH.map((n) => [n.id, n]));

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'CODE', 'PRE', 'KBD', 'SAMP', 'MARK', 'A', 'BUTTON',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SVG', 'MATH', 'TEXTAREA', 'INPUT',
  ]);

  let popoverEl = null;
  let hideTimer = 0;
  let hoverTimer = 0;
  let activeJumpCb = null;
  let activePeekCb = null;
  let activeGraphNodes = null;
  let activeSourceNodeId = '';
  let globalEventsBound = false;

  function isObContext(fileHint = '', toc = []) {
    const f = String(fileHint || '').toLowerCase();
    if (f.includes('3460') || f.includes('organizational behavior') || f.includes('ob-2537')) return true;
    return (toc || []).some((h) => /full-range leadership|robbins\s*&\s*judge|psychological safety/i.test(String(h?.title || '')));
  }

  function buildDynamicGraphFromToc(toc = []) {
    const items = (toc || []).filter((h) => h && h.level >= 2 && h.level <= 3 && String(h.title || '').trim().length >= 5);
    const nodes = [];
    let curCh = '';
    const chPrefixRe = /^(?:kapittel|kap\.?|forelesning|modul|tema|del|lesson|chapter|topic|ch\.?)?\s*(\d+)(?:\.(\d+))?\b/i;
    const stripPrefixRe = /^(?:kapittel|kap\.?|forelesning|modul|tema|del|lesson|chapter|topic|ch\.?)?\s*\d+(?:\.\d+)?[\s.:–—-]*/i;
    const metaStartRe = /^(lesson|chapter|overview|summary|intro|part|exam|strategy|roadmap|kapittel|forelesning|modul|oversikt|sammendrag|oppsummering|introduksjon|eksamen|pensum)\b/i;
    for (const h of items) {
      const raw = String(h.title || '').replace(/^#+\s*/, '').trim();
      const chMatch = raw.match(chPrefixRe);
      if (h.level === 2) curCh = chMatch ? chMatch[1] : raw.slice(0, 12);
      const clean = raw.replace(stripPrefixRe, '').replace(/\s*\([^)]*\)\s*$/g, '').trim();
      if (clean.length < 5 || clean.length > 74) continue;
      // Extract meaningful distinct phrases separated by :, &, —, /, Norwegian og/eller, or vs.
      const parts = clean
        .split(/\s*(?:[:—–|,&/]|(?:\s+(?:vs\.?|og|eller)\s+))\s*/i)
        .map((p) => p.trim())
        .filter((p) => p.length >= 5 && p.length <= 42 && !metaStartRe.test(p));
      if (!parts.length) continue;
      const id = `toc-${h.line}-${nodes.length}`;
      nodes.push({
        id,
        title: clean,
        chapter: chMatch ? (chMatch[2] ? `Ch. ${chMatch[1]}.${chMatch[2]}` : `Ch. ${chMatch[1]}`) : 'Ref',
        chapterNum: chMatch ? chMatch[1] : curCh,
        heading: h.title,
        essence: `Reference section: ${raw}`,
        terms: [...new Set(parts.map((p) => p.toLowerCase()))].slice(0, 3),
        links: [],
      });
    }
    return nodes;
  }

  function resolveGraph(fileHint = '', toc = []) {
    if (isObContext(fileHint, toc)) {
      return { nodes: OB_GRAPH, byId: OB_BY_ID, isCurated: true };
    }
    const dyn = buildDynamicGraphFromToc(toc);
    return { nodes: dyn, byId: new Map(dyn.map((n) => [n.id, n])), isCurated: false };
  }

  function resolveHeadingChapterNum(heading = '') {
    const m = String(heading || '').trim().match(/^(?:kapittel|kap\.?|forelesning|modul|tema|del|lesson|chapter|topic|ch\.?)?\s*(\d+)(?:\.\d+)?\b/i);
    return m ? m[1] : '';
  }

  function resolveSourceNode(graph, currentHeading = '') {
    const hNorm = normText(currentHeading);
    if (!hNorm || !graph?.nodes?.length) return null;
    for (const n of graph.nodes) {
      const nh = normText(n.heading);
      if (nh === hNorm || nh.includes(hNorm) || hNorm.includes(nh)) return n;
    }
    const chNum = resolveHeadingChapterNum(currentHeading);
    if (chNum) {
      const sameCh = graph.nodes.filter((n) => n.chapterNum === chNum);
      for (const n of sameCh) {
        if (n.terms.some((t) => hNorm.includes(t))) return n;
      }
      if (sameCh.length === 1) return sameCh[0];
    }
    return null;
  }

  function findConnectionReason(graph, sourceNode, targetNode) {
    if (!sourceNode || !targetNode || sourceNode.id === targetNode.id) return '';
    const fwd = (sourceNode.links || []).find((l) => l.to === targetNode.id);
    if (fwd?.why) return fwd.why;
    const rev = (targetNode.links || []).find((l) => l.to === sourceNode.id);
    if (rev?.why) return rev.why;
    return '';
  }

  function getConnectedNodesForSection(heading = '', textSample = '', { file = '', toc = [] } = {}) {
    const graph = resolveGraph(file, toc);
    const curCh = resolveHeadingChapterNum(heading);
    const srcNode = resolveSourceNode(graph, heading);
    const out = [];
    const seen = new Set();

    // 1. Direct curated domain links from this section's node
    if (srcNode && Array.isArray(srcNode.links)) {
      for (const lk of srcNode.links) {
        const target = graph.byId.get(lk.to);
        if (!target || seen.has(target.id)) continue;
        if (curCh && target.chapterNum === curCh && normText(target.heading) === normText(heading)) continue;
        seen.add(target.id);
        out.push({ node: target, why: lk.why });
      }
    }

    // 2. Cross-chapter concepts mentioned in the section's text
    const low = String(textSample || '').toLowerCase();
    if (low) {
      for (const n of graph.nodes) {
        if (seen.has(n.id)) continue;
        if (srcNode && n.id === srcNode.id) continue;
        if (curCh && n.chapterNum && n.chapterNum === curCh) continue;
        if (n.terms.some((term) => term.length >= 4 && low.includes(term))) {
          seen.add(n.id);
          out.push({ node: n, why: findConnectionReason(graph, srcNode, n) });
        }
        if (out.length >= 7) break;
      }
    }
    return { graph, srcNode, connections: out.slice(0, 7) };
  }

  function buildTermMatcher(nodes, excludeChapterNum = '', excludeNodeId = '') {
    const termToNode = new Map();
    const patterns = [];
    for (const n of nodes) {
      if (n.id === excludeNodeId) continue;
      if (excludeChapterNum && n.chapterNum && n.chapterNum === excludeChapterNum) continue;
      for (const term of n.terms || []) {
        const clean = String(term || '').trim().toLowerCase();
        if (clean.length < 4 || termToNode.has(clean)) continue;
        termToNode.set(clean, n);
        patterns.push(clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      }
    }
    if (!patterns.length) return null;
    patterns.sort((a, b) => b.length - a.length);
    let regex;
    try {
      regex = new RegExp(`(?<![\\p{L}\\p{N}])(${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
    } catch {
      regex = new RegExp(`\\b(${patterns.join('|')})\\b`, 'gi');
    }
    return {
      termToNode,
      regex,
    };
  }

  function decorateProseSection(sectionBodyEl, heading = '', { file = '', toc = [], onJump = null, onPeek = null } = {}) {
    if (!sectionBodyEl || typeof document === 'undefined' || !document.createTreeWalker) return 0;
    if (sectionBodyEl.dataset.conceptsDecorated === '1') {
      sectionBodyEl._conceptJumpCb = onJump;
      sectionBodyEl._conceptPeekCb = onPeek;
      return 0;
    }
    sectionBodyEl.dataset.conceptsDecorated = '1';

    const graph = resolveGraph(file, toc);
    if (!graph.nodes.length) return 0;
    const curCh = resolveHeadingChapterNum(heading);
    const srcNode = resolveSourceNode(graph, heading);
    const matcher = buildTermMatcher(graph.nodes, curCh, srcNode?.id || '');

    let linkedCount = 0;
    const linkedNodeIds = new Set();

    if (matcher) {
      const textNodes = [];
      const walker = document.createTreeWalker(sectionBodyEl, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!node.nodeValue || node.nodeValue.trim().length < 4) return NodeFilter.FILTER_REJECT;
          let p = node.parentElement;
          while (p && p !== sectionBodyEl) {
            if (
              SKIP_TAGS.has(p.tagName)
              || p.classList?.contains('katex')
              || p.classList?.contains('ref-src-cite')
              || p.classList?.contains('ref-concept-link')
              || p.classList?.contains('ref-concept-strip')
            ) {
              return NodeFilter.FILTER_REJECT;
            }
            p = p.parentElement;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let n;
      while ((n = walker.nextNode())) textNodes.push(n);

      for (const tNode of textNodes) {
        if (linkedCount >= 10) break;
        const text = tNode.nodeValue || '';
        matcher.regex.lastIndex = 0;
        let match;
        let lastIdx = 0;
        let frag = null;
        while ((match = matcher.regex.exec(text))) {
          const hit = match[0];
          const node = matcher.termToNode.get(hit.toLowerCase());
          if (!node || linkedNodeIds.has(node.id)) continue;
          linkedNodeIds.add(node.id);
          linkedCount += 1;
          if (!frag) frag = document.createDocumentFragment();
          if (match.index > lastIdx) {
            frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
          }
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ref-concept-link';
          btn.dataset.conceptId = node.id;
          btn.dataset.conceptSrc = srcNode?.id || '';
          btn.dataset.conceptHeading = node.heading;
          btn.textContent = hit;
          btn.title = `${node.title} (${node.chapter}) — hover or click to see connection`;
          frag.appendChild(btn);
          lastIdx = match.index + hit.length;
          if (linkedCount >= 10) break;
        }
        if (frag) {
          if (lastIdx < text.length) frag.appendChild(document.createTextNode(text.slice(lastIdx)));
          tNode.parentNode?.replaceChild(frag, tNode);
        }
      }
    }

    // Append compact "Connected Concepts" chip strip at the bottom of the section
    const { connections } = getConnectedNodesForSection(heading, sectionBodyEl.textContent || '', { file, toc });
    if (connections.length && !sectionBodyEl.querySelector(':scope > .ref-concept-strip')) {
      const strip = document.createElement('div');
      strip.className = 'ref-concept-strip';
      strip.setAttribute('role', 'region');
      strip.setAttribute('aria-label', 'Connected concepts across chapters');
      const chips = connections.map(({ node }) =>
        `<button type="button" class="ref-concept-chip" data-concept-id="${esc(node.id)}" data-concept-src="${esc(srcNode?.id || '')}" data-concept-heading="${esc(node.heading)}" title="${esc(`${node.title} (${node.chapter})`)}">
           <span class="ref-concept-chip-ch">${esc(node.chapter)}</span>
           <span>${esc(node.title)}</span>
         </button>`
      ).join('');
      strip.innerHTML = `<span class="ref-concept-strip-lbl">Connections</span><div class="ref-concept-strip-chips">${chips}</div>`;
      sectionBodyEl.appendChild(strip);
    }

    sectionBodyEl._conceptGraph = graph;
    sectionBodyEl._conceptJumpCb = onJump;
    sectionBodyEl._conceptPeekCb = onPeek;
    ensureGlobalPopoverListeners();
    return linkedCount;
  }

  function attach(containerEl, { file = '', toc = [], heading = '', onJump = null, onPeek = null } = {}) {
    if (!containerEl) return 0;
    let total = 0;
    const streamSecs = containerEl.querySelectorAll('.ref-stream-section');
    if (streamSecs.length) {
      streamSecs.forEach((sec) => {
        const body = sec.querySelector('.ref-stream-body');
        const lbl = sec.querySelector('.ref-stream-label')?.textContent || heading || '';
        if (body) total += decorateProseSection(body, lbl, { file, toc, onJump, onPeek });
      });
    } else {
      const chapterBlocks = containerEl.querySelectorAll('.ref-chapter-block');
      if (chapterBlocks.length) {
        chapterBlocks.forEach((blk) => {
          if (blk.dataset.rendered === '1' || blk.children.length > 0) {
            const h = blk.querySelector('h2, h3')?.textContent || heading || '';
            total += decorateProseSection(blk, h, { file, toc, onJump, onPeek });
          }
        });
      } else {
        const h = heading || containerEl.querySelector('h2, h3')?.textContent || '';
        total += decorateProseSection(containerEl, h, { file, toc, onJump, onPeek });
      }
    }
    return total;
  }

  function ensurePopover() {
    if (popoverEl && popoverEl.isConnected) return popoverEl;
    popoverEl = document.createElement('aside');
    popoverEl.id = 'ref-concept-popover';
    popoverEl.className = 'ref-concept-card';
    popoverEl.setAttribute('role', 'dialog');
    popoverEl.setAttribute('aria-label', 'Concept connection preview');
    popoverEl.hidden = true;
    document.body.appendChild(popoverEl);

    popoverEl.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    popoverEl.addEventListener('mouseleave', () => scheduleHide(220));
    popoverEl.addEventListener('click', (ev) => {
      const peekBtn = ev.target?.closest?.('[data-concept-peek]');
      if (peekBtn) {
        const h = peekBtn.dataset.conceptPeek || '';
        const nid = peekBtn.dataset.conceptPeekId || '';
        const node = activeGraphNodes?.byId?.get(nid) || null;
        const srcNode = activeSourceNodeId ? (activeGraphNodes?.byId?.get(activeSourceNodeId) || null) : null;
        const why = activeGraphNodes && node ? findConnectionReason(activeGraphNodes, srcNode, node) : '';
        hidePopover();
        if (typeof activePeekCb === 'function') activePeekCb({ heading: h, node, srcNode, why });
        else if (typeof activeJumpCb === 'function') activeJumpCb(h);
        return;
      }
      const jumpBtn = ev.target?.closest?.('[data-concept-jump]');
      if (jumpBtn) {
        const h = jumpBtn.dataset.conceptJump || '';
        hidePopover();
        if (typeof activeJumpCb === 'function') activeJumpCb(h);
        return;
      }
      const pivotBtn = ev.target?.closest?.('[data-concept-pivot]');
      if (pivotBtn && activeGraphNodes) {
        const nextId = pivotBtn.dataset.conceptPivot || '';
        const nextNode = activeGraphNodes.byId.get(nextId);
        if (nextNode) {
          renderPopoverContent(nextNode, activeGraphNodes, activeSourceNodeId);
        }
        return;
      }
      if (ev.target?.closest?.('[data-concept-close]')) {
        hidePopover();
      }
    });
    return popoverEl;
  }

  function renderPopoverContent(node, graph, srcNodeId = '') {
    const pop = ensurePopover();
    const srcNode = srcNodeId ? graph.byId.get(srcNodeId) : null;
    const why = findConnectionReason(graph, srcNode, node);
    const neighborChips = (node.links || [])
      .map((lk) => {
        const nb = graph.byId.get(lk.to);
        if (!nb) return '';
        return `<button type="button" class="ref-concept-nb-chip" data-concept-pivot="${esc(nb.id)}" title="${esc(lk.why)}">
          <span class="ref-concept-chip-ch">${esc(nb.chapter)}</span>
          <span>${esc(nb.title)}</span>
        </button>`;
      })
      .filter(Boolean)
      .slice(0, 5)
      .join('');

    const footHtml = typeof activePeekCb === 'function'
      ? `<button type="button" class="mini-tool-btn ref-concept-jump-quiet" data-concept-jump="${esc(node.heading)}" title="Replace main pane with ${esc(node.chapter)}">Open →</button>
         <button type="button" class="primary-btn ref-concept-jump-btn" data-concept-peek="${esc(node.heading)}" data-concept-peek-id="${esc(node.id)}" title="Open ${esc(node.chapter)} side-by-side without leaving your section">Side peek ◫</button>`
      : `<button type="button" class="primary-btn ref-concept-jump-btn" data-concept-jump="${esc(node.heading)}">Open ${esc(node.chapter)} →</button>`;

    pop.innerHTML = `
      <div class="ref-concept-card-top">
        <span class="ref-concept-ch-badge">${esc(node.chapter)}</span>
        <strong class="ref-concept-card-title">${esc(node.title)}</strong>
        <button type="button" class="mini-tool-btn" data-concept-close aria-label="Close">×</button>
      </div>
      <p class="ref-concept-essence">${esc(node.essence)}</p>
      ${why ? `<div class="ref-concept-why"><span>How it connects</span><p>${esc(why)}</p></div>` : ''}
      ${neighborChips ? `<div class="ref-concept-neighbors"><span class="ref-concept-nb-lbl">Also links to</span><div class="ref-concept-nb-row">${neighborChips}</div></div>` : ''}
      <div class="ref-concept-card-foot">
        ${footHtml}
      </div>
    `;
  }

  function showPopoverFor(triggerEl) {
    const host = triggerEl.closest('[data-concepts-decorated="1"]');
    const graph = host?._conceptGraph;
    if (!graph) return;
    const node = graph.byId.get(triggerEl.dataset.conceptId || '');
    if (!node) return;
    activeGraphNodes = graph;
    activeSourceNodeId = triggerEl.dataset.conceptSrc || '';
    activeJumpCb = host._conceptJumpCb || null;
    activePeekCb = host._conceptPeekCb || null;

    const pop = ensurePopover();
    renderPopoverContent(node, graph, activeSourceNodeId);
    pop.hidden = false;

    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pw = Math.min(340, vw - 20);
    pop.style.width = `${pw}px`;
    const ph = pop.offsetHeight || 190;

    let top = rect.bottom + 8;
    if (top + ph > vh - 12 && rect.top - ph - 8 >= 10) {
      top = rect.top - ph - 8;
    }
    const left = Math.max(10, Math.min(vw - pw - 10, rect.left - 12));
    pop.style.top = `${Math.max(10, Math.min(vh - ph - 10, Math.round(top)))}px`;
    pop.style.left = `${Math.round(left)}px`;
  }

  function hidePopover() {
    clearTimeout(hideTimer);
    clearTimeout(hoverTimer);
    if (popoverEl) popoverEl.hidden = true;
  }

  function scheduleHide(ms = 220) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (popoverEl && !popoverEl.matches(':hover')) hidePopover();
    }, ms);
  }

  function ensureGlobalPopoverListeners() {
    if (globalEventsBound || typeof document === 'undefined') return;
    globalEventsBound = true;

    document.addEventListener('mouseover', (ev) => {
      const trig = ev.target?.closest?.('.ref-concept-link, .ref-concept-chip');
      if (!trig) return;
      clearTimeout(hideTimer);
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => showPopoverFor(trig), 140);
    });

    document.addEventListener('mouseout', (ev) => {
      const trig = ev.target?.closest?.('.ref-concept-link, .ref-concept-chip');
      if (!trig) return;
      clearTimeout(hoverTimer);
      scheduleHide(240);
    });

    document.addEventListener('click', (ev) => {
      const trig = ev.target?.closest?.('.ref-concept-link, .ref-concept-chip');
      if (trig) {
        ev.preventDefault();
        ev.stopPropagation();
        clearTimeout(hoverTimer);
        clearTimeout(hideTimer);
        const host = trig.closest('[data-concepts-decorated="1"]');
        const graph = host?._conceptGraph;
        const node = graph?.byId?.get(trig.dataset.conceptId || '') || null;
        if (node && typeof host?._conceptPeekCb === 'function' && window.innerWidth >= 900) {
          const srcNode = trig.dataset.conceptSrc ? (graph.byId.get(trig.dataset.conceptSrc) || null) : null;
          const why = findConnectionReason(graph, srcNode, node);
          hidePopover();
          host._conceptPeekCb({ heading: node.heading, node, srcNode, why });
          return;
        }
        showPopoverFor(trig);
        return;
      }
      if (popoverEl && !popoverEl.hidden && !popoverEl.contains(ev.target)) {
        hidePopover();
      }
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && popoverEl && !popoverEl.hidden) {
        hidePopover();
      }
    });

    document.addEventListener('scroll', () => {
      if (popoverEl && !popoverEl.hidden) hidePopover();
    }, { capture: true, passive: true });
  }

  function resolveHeadingInToc(toc = [], desiredHeading = '', node = null) {
    const raw = String(desiredHeading || node?.heading || '').trim();
    if (!raw || !Array.isArray(toc) || !toc.length) return raw;
    const wantNorm = normText(raw);
    const exact = toc.find((h) => normText(h.title) === wantNorm);
    if (exact) return exact.title;
    const partial = toc.find((h) => {
      const nt = normText(h.title);
      return nt.includes(wantNorm) || wantNorm.includes(nt);
    });
    if (partial) return partial.title;
    const numMatch = raw.match(/^(\d+(?:\.\d+)?)\b/);
    const wantNum = numMatch ? numMatch[1] : (node?.chapterNum || '');
    const wantCh = wantNum ? wantNum.split('.')[0] : '';
    const tokens = [
      ...raw.toLowerCase().replace(/[^a-z0-9æøå ]+/g, ' ').split(/\s+/).filter((w) => w.length >= 4),
      ...((node?.terms || []).flatMap((t) => String(t).toLowerCase().split(/\s+/).filter((w) => w.length >= 4))),
    ];
    let best = null;
    let bestScore = 0;
    for (const h of toc) {
      const tl = normText(h.title);
      let s = 0;
      if (wantNum && new RegExp(`^${wantNum.replace('.', '\\.')}(?:\\b|\\s|\\.)`).test(tl)) s += 8;
      else if (wantCh && new RegExp(`^${wantCh}\\.\\d+\\b`).test(tl)) s += 3;
      for (const tok of new Set(tokens)) {
        if (tl.includes(tok)) s += 3;
      }
      if (s > bestScore) {
        bestScore = s;
        best = h;
      }
    }
    return bestScore >= 6 && best ? best.title : raw;
  }

  return {
    attach,
    decorateProseSection,
    getConnectedNodesForSection,
    resolveHeadingInToc,
    resolveGraph,
    hidePopover,
    OB_GRAPH,
  };
})();
