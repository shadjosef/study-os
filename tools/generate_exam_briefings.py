#!/usr/bin/env python3
"""Generate tailored Pre-Exam Briefings for all Study-OS users active in the last 24h
and publish them to D1 `exam_briefings` so each user gets an automatic personal popup report.

Usage:
  python3 tools/generate_exam_briefings.py --course econ-2522 --exam-code "EXC 3420" --hours 24 --publish
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
COMMUNITY_DIR = ROOT / "community"
BANK_PATH = ROOT / "data" / "courses" / "econ-2522" / "bank.json"
DEFAULT_D1_ID = "47e503cc-ea37-4299-85e2-5915a36cb3f4"

# Curated BI Oslo EXC 3460 / ORG 3460 (100% MCQ, 50 Qs) high-yield exam pack (Lessons 1–14)
OB_TOPIC_EXAM_WEIGHT = {
    "12": 100,  # Motivation, Job Design & Organizational Justice
    "5": 98,    # Leadership Part 1 — Theories & Styles
    "14": 96,   # Conflict, Power, Politics & Negotiation
    "4": 95,    # Groups and Teams
    "3": 94,    # Perception, Personality & Individual Differences
    "2": 92,    # Organizational Culture
    "6": 91,    # Leadership Part 2 — Charisma, Followership & Dark Side
    "10": 90,   # Organizational Structure & HR Systems
    "13": 89,   # Decision Making, Biases & Organizational Learning
    "7": 87,    # Attitudes, Emotions & Workplace Stress
    "8": 86,    # Communication & Organizational Change
    "11": 84,   # Technology, Algorithmic Management & Work
    "9": 82,    # Diversity and Creativity
    "1": 80,    # Introduction to OB (Luthans, Fayol, Mintzberg)
}

OB_TOPIC_MUST_REMEMBER = {
    "1": {
        "formula": "Luthans: Effective = 44% Communication (unit output) vs Successful = 48% Networking (fast promotion). Fayol: Planning = defining goals vs Organizing = coordinating tasks.",
        "key_rule": "Behavior = f(Person, Situation) — OB is a contingency science across Micro (individual), Meso (group/leader), and Macro (culture/structure). Task performance = formal role duties; OCB = discretionary unrequired helping.",
        "trap": "Do NOT mix up Luthans' Effective vs Successful manager, or Planning (setting goals/strategy) vs Organizing (structuring tasks/reporting lines) — tested directly on the Nov 19 BI mock!",
    },
    "2": {
        "formula": "Schein Iceberg: Artifacts (visible) → Espoused Values (posters/mission) → Basic Assumptions (unspoken taken-for-granted beliefs). Groysberg: Learning (Flex+Indep) vs Purpose (Flex+Interdep).",
        "key_rule": "Culture is DESCRIPTIVE (how things work here), whereas Job Satisfaction is EVALUATIVE (how employees feel about it). Strong culture builds consistency & substitutes for formal rules — yet becomes a major BARRIER to change and mergers.",
        "trap": "BI loves testing 'company tenure vs industry experience' (a newly hired CFO with 20 yrs industry experience still lacks company tenure/socialization) and strong culture acting as a change barrier.",
    },
    "3": {
        "formula": "Kelley Attribution: Internal = Low Distinctiveness + Low Consensus + High Consistency. External = High Distinctiveness + High Consensus + High Consistency.",
        "key_rule": "Distinctiveness = same person across DIFFERENT tasks; Consensus = DIFFERENT people on the same task; Consistency = same person over TIME. Situation Strength = how tightly rules suppress ALL traits; Trait Activation (TAT) = which specific cue triggers a relevant trait.",
        "trap": "FAE = over-blaming traits when judging OTHERS; Self-Serving Bias = crediting wins to self & losses to luck. Also check Holland RIASEC congruence (Realistic, Investigative, Artistic, Social, Enterprising, Conventional).",
    },
    "4": {
        "formula": "Work Group = neutral synergy + individual accountability. Work Team = positive synergy + individual & MUTUAL accountability. Edmondson: Psych Safety + High Accountability = Learning Zone.",
        "key_rule": "Tuckman 5 stages (Forming–Storming–Norming–Performing–Adjourning) apply to ongoing groups; Punctuated Equilibrium applies to temporary deadline teams that jump into action at the exact 50% midpoint.",
        "trap": "Groupthink = suppressing dissent to preserve UNANIMITY; Groupshift (polarization) = discussion pushing views toward EXTREMES. High safety + LOW accountability = Comfort Zone (not Learning Zone!).",
    },
    "5": {
        "formula": "Fiedler Contingency = leader LPC style is FIXED (change situation). Hersey–Blanchard SLII = leader ADAPTS style (Telling/Selling/Participating/Delegating) to follower readiness R1–R4.",
        "key_rule": "Substitutes (e.g., high expertise, intrinsic task feedback) positively REPLACE the boss; Neutralizers (e.g., indifference to rewards) BLOCK leader influence without replacing it. Transformational leadership builds on (does not replace) transactional leadership.",
        "trap": "Ability trust lapses heal quickly with an apology & fix; INTEGRITY/deception breaches rarely fully recover. Never claim Fiedler lets leaders switch styles!",
    },
    "6": {
        "formula": "Einarsen Destructive Leadership: Tyrannical (+Org / −Sub), Supportive–Disloyal (−Org / +Sub), Derailed (−Org / −Sub). Skogstad includes passive Laissez-Faire; Krasikova requires active commission.",
        "key_rule": "Charismatic Awe (Menges) can suppress follower emotional expression ('blank faces', lowering recall & hiding bad news) — contrast with Individualized Consideration. Socialized charisma serves the collective; Personalized charisma is self-serving & authoritarian.",
        "trap": "Watch Einarsen's exact 2×2 axes: Tyrannical still drives ORG goals while abusing subordinates; Supportive–Disloyal treats subordinates warmly while stealing/undermining the ORG!",
    },
    "7": {
        "formula": "EVLN: Exit (Active/Destructive), Voice (Active/Constructive), Loyalty (Passive/Constructive), Neglect (Passive/Destructive). Surface Acting (fake outside → burnout) vs Deep Acting (change inner feeling).",
        "key_rule": "Affective Events Theory (AET): workplace events trigger emotional reactions that shape job satisfaction & spontaneous behavior. Challenge stressors (deadlines/workload) can motivate; Hindrance stressors (red tape, role ambiguity, office politics) are uniformly toxic.",
        "trap": "Spillover = work↔home transfer WITHIN the same person; Crossover = transfer BETWEEN people (e.g. to spouse or teammates). Voice vs Loyalty are both constructive — Voice is ACTIVE, Loyalty is PASSIVE.",
    },
    "8": {
        "formula": "Lewin: Unfreeze → Move → Refreeze. Kotter 8 Steps: Urgency → Coalition → Vision → Communicate → Empower → Short-Term Wins → Consolidate → Anchor. Adaptive Space bridges Exploration & Operations.",
        "key_rule": "Channel richness (Daft & Lengel): Face-to-face (highest — best for non-routine/ambiguous issues) → Video → Phone → Email/Reports (lowest — best for routine data). Participation = genuine co-design; Cooptation = cheap symbolic seat purely to buy endorsement.",
        "trap": "Do NOT confuse Participation (real expert influence) with Cooptation (symbolic buy-in). On BI's Nov 19 mock, remember Adaptive Space connects entrepreneurial exploration with operational execution!",
    },
    "9": {
        "formula": "Disparate Treatment = intentional discrimination vs Disparate Impact = facially neutral policy causing unequal group harm. Amabile Creativity = Expertise + Creative Thinking Skills + Intrinsic Motivation.",
        "key_rule": "Surface-level diversity (age, gender, ethnicity) cues stereotypes early; deep-level diversity (values, personality) matters most over time. Faultlines split a team into subgroups when multiple traits align (e.g., all senior engineers are one demographic).",
        "trap": "Even POSITIVE stereotypes ('good at math') hurt performance via choking under pressure! And demographic diversity alone does NOT guarantee creativity without psychological safety & inclusion.",
    },
    "10": {
        "formula": "Work Specialization = WHO does WHAT vs Formalization = HOW rigidly rules dictate work. Matrix Structure breaks Unity of Command (dual reporting) → slower, coordination-heavy.",
        "key_rule": "Mechanistic structure (high specialization, rigid rules, centralized) fits stable efficiency/cost-minimization; Organic structure (cross-functional teams, low formalization, decentralized) fits innovation & dynamic environments.",
        "trap": "Highly skilled experts (surgeons, professors) have HIGH work specialization yet LOW formalization! Also contrast BARS (behavior-anchored scales) vs Forced Ranking (stack-ranking peers → hurts teamwork).",
    },
    "11": {
        "formula": "Autonomy Paradox (Mazmanian) = voluntary mobile flexibility becomes 24/7 always-on norm. Invisible Cage / Pacifying Algorithms = opaque platform ratings force anticipatory self-policing.",
        "key_rule": "Algorithmic management uses automated direction, real-time evaluation/ratings, and automated discipline (6 Rs: restricting, recommending, recording, rating, replacing, rewarding). Transparency & human appeal loops reduce alienation.",
        "trap": "Autonomy Paradox arises from VOLUNTARY professional flexibility turning into collective expectation; Invisible Cage arises from OPAQUE algorithmic control/ratings forcing compliance!",
    },
    "12": {
        "formula": "Vroom Expectancy: Motivation = E (Effort→Perf) × I (Perf→Reward) × V (Valence) — if ANY term = 0, motivation = 0! JCM MPS = ((Skill + Identity + Significance)/3) × Autonomy × Feedback.",
        "key_rule": "Job Enlargement = horizontal (more routine tasks; weak gain) vs Job Enrichment = vertical (adds Autonomy & Feedback → jumps MPS!). Justice: Distributive (outcome), Procedural (fair rules/voice), Interpersonal (respect), Informational (candid why).",
        "trap": "Negative Reinforcement STRENGTHENS desired behavior by REMOVING an aversive stimulus (e.g. turning off a seatbelt beep) — it is NOT Punishment (which suppresses behavior by ADDING a penalty)!",
    },
    "13": {
        "formula": "Rational Decision = MAXIMIZE (complete info) vs Bounded Rationality (Simon) = SATISFICE (first 'good enough' option). Prospect Theory: Risk-averse for sure GAINS, risk-seeking to avoid sure LOSSES.",
        "key_rule": "Escalation of Commitment = sticking with a failing project due to sunk costs/ego even when future evidence says stop. Confirmation bias seeks supporting proof; Anchoring fixates on initial numbers; Availability overweights vivid recent memories.",
        "trap": "Outcome Bias = judging a decision's quality solely by its lucky/unlucky result (ignoring what was known at decision time); Hindsight Bias = falsely claiming 'I knew it all along!' AFTER seeing the result.",
    },
    "14": {
        "formula": "French & Raven: Formal (Legitimate, Reward, Coercive) vs Personal (Expert, Referent — strongest commitment!). Negotiation: Distributive (fixed pie, win–lose) vs Integrative (expand pie, win–win).",
        "key_rule": "Dependence Postulate: B depends on A when A controls resources that are Important, Scarce, and Nonsubstitutable. BATNA = Best Alternative To a Negotiated Agreement (your walk-away power). Relationship conflict is almost always dysfunctional.",
        "trap": "Impression Management: Self-promotion works in unstructured INTERVIEWS yet BACKFIRES in performance APPRAISALS (where Ingratiation works!). Arbitrator = BINDING decision; Mediator = neutral non-binding facilitator; Conciliator = informal comm link.",
    },
}

OB_TOPIC_TRAP_PAIRS = {
    "1": {
        "question": "Effective vs. Successful Manager (Luthans) & Planning vs. Organizing (Fayol)",
        "full_mark_points": [
            "Effective Manager = high unit performance & employee satisfaction → spends 44% of time on Communication and 26% on HRM.",
            "Successful Manager = fastest promotion up the hierarchy → spends 48% of time on Networking (and only 11% on HRM!).",
            "Planning = defining goals, strategy, and plans to integrate activities; Organizing = determining WHAT tasks are done, WHO does them, and WHO reports to whom.",
            "Task Performance = core formal duties in the job description vs. OCB = voluntary, unrequired helping that supports the social/psychological environment.",
        ],
        "examiner_trap": "A vignette describing a manager who gets promoted quickly via lunches and internal politics is Luthans' SUCCESSFUL manager — NOT Effective!",
    },
    "2": {
        "question": "Culture Iceberg (Espoused vs. Basic Assumptions), Groysberg & Strong Culture Trade-Off",
        "full_mark_points": [
            "Culture is DESCRIPTIVE (shared norms/meaning); Job Satisfaction is EVALUATIVE (positive/negative attitude toward the job).",
            "Espoused Values = mission statements & posters on the wall; Basic Assumptions = deeply embedded, unspoken taken-for-granted survival beliefs.",
            "Groysberg Culture Styles: Learning (Tesla — Flexible + Independent) vs. Purpose (Whole Foods — Flexible + Interdependent); Caring (Interdep) vs. Results (Indep).",
            "Strong culture reduces turnover & substitutes for formalization, BUT creates a major liability during rapid change, M&A mergers, or diversity integration.",
        ],
        "examiner_trap": "Watch 'new CFO with 15 years industry experience': industry experience ≠ company tenure, so they have NOT yet been socialized into internal subcultures.",
    },
    "3": {
        "question": "Kelley’s Attribution Matrix, FAE vs. Self-Serving Bias & Situation Strength vs. TAT",
        "full_mark_points": [
            "Distinctiveness = does THIS person act the same across DIFFERENT tasks? (High = unusual only on this task → External; Low = acts this way everywhere → Internal).",
            "Consensus = do OTHER people act the same on this exact task? (High = everyone fails → External; Low = only this person fails → Internal).",
            "Consistency = does THIS person act this way repeatedly over TIME? (High = pattern; Low = one-off fluke → External).",
            "Situation Strength = rigid cues suppress ALL personality traits; Trait Activation Theory (TAT) = specific work cues trigger a SPECIFIC relevant trait.",
        ],
        "examiner_trap": "Read mixed Kelley cues carefully! Low Consensus + High Consistency + HIGH Distinctiveness means only they failed and they fail this specific task repeatedly — NOT across all tasks.",
    },
    "4": {
        "question": "Groupthink vs. Groupshift, Work Group vs. Team & Edmondson Psychological Safety",
        "full_mark_points": [
            "Groupthink = pressure for unanimity suppresses critical evaluation & minority dissent; Groupshift (Polarization) = group discussion shifts members' initial stance toward a more EXTREME position.",
            "Work Group = shares info, neutral/negative synergy, individual accountability; Work Team = collective effort, POSITIVE synergy, individual AND mutual accountability.",
            "Tuckman 5 stages (Forming→Storming→Norming→Performing→Adjourning) vs. Punctuated Equilibrium (temporary project groups experience an abrupt transition at the exact 50% time midpoint).",
            "Edmondson 2×2: High Safety + High Accountability = Learning Zone; High Safety + LOW Accountability = Comfort Zone; Low Safety + High Accountability = Anxiety Zone.",
        ],
        "examiner_trap": "Do NOT pick 'Comfort Zone' when a vignette describes high safety plus ambitious performance standards — that's the Learning Zone!",
    },
    "5": {
        "question": "Fiedler (Fixed) vs. Hersey–Blanchard (Adaptable) & Substitutes vs. Neutralizers",
        "full_mark_points": [
            "Fiedler Contingency assumes leader style (LPC score: task vs. relationship) is FIXED — you must match the leader to the situation or change the situation.",
            "Hersey–Blanchard Situational Leadership (SLII) assumes the leader ADAPTS style across R1–R4: Telling (unable/unwilling), Selling (unable/willing), Participating (able/unwilling), Delegating (able/willing).",
            "Leadership Substitutes (professional training, cohesive team, clear task feedback) make formal leadership unnecessary; Neutralizers actively BLOCK leader influence without replacing it.",
            "Trust repair (Mayer/Tomlinson): competence/ability mistakes recover well after an apology; integrity breaches (lying/deception) cause lasting distrust.",
        ],
        "examiner_trap": "Any option saying 'Fiedler recommends training the leader to change their style' is an instant FALSE distractor!",
    },
    "6": {
        "question": "Einarsen Destructive Leadership 2×2, Charismatic Awe & Skogstad vs. Krasikova",
        "full_mark_points": [
            "Tyrannical Leadership = PRO-organization (+Org) but ANTI-subordinate (−Sub): hits targets by bullying/humiliating staff.",
            "Supportive–Disloyal Leadership = ANTI-organization (−Org) but PRO-subordinate (+Sub): pampers staff while letting them steal/slack off.",
            "Derailed Leadership = ANTI-organization (−Org) AND ANTI-subordinate (−Sub): bullies staff AND undermines company goals/commits fraud.",
            "Skogstad classifies passive Laissez-Faire abdication as destructive; Krasikova restricts destructive leadership to active 'sins of commission'. Menges: charismatic awe can freeze follower emotions ('blank faces').",
        ],
        "examiner_trap": "A boss who gives unauthorized paid days off and lets friends skirt rules to stay popular is SUPPORTIVE–DISLOYAL (not Laissez-Faire or Tyrannical!).",
    },
    "7": {
        "question": "EVLN Matrix, Surface vs. Deep Acting, Stressors & Spillover vs. Crossover",
        "full_mark_points": [
            "EVLN 2×2: Voice = Active + Constructive (suggesting fixes); Loyalty = Passive + Constructive (quietly waiting/trusting); Exit = Active + Destructive (quitting); Neglect = Passive + Destructive (absenteeism/errors).",
            "Surface Acting = faking outward display while feeling differently (high emotional dissonance → exhaustion/burnout); Deep Acting = genuinely modifying inner feelings (far healthier).",
            "Challenge Stressors (time pressure, high responsibility) can boost engagement; Hindrance Stressors (office politics, red tape, role ambiguity) uniformly harm performance.",
            "Spillover = work stress affects YOUR own home mood (intra-individual); Crossover = your work stress transfers to your SPOUSE or coworkers (inter-individual).",
        ],
        "examiner_trap": "Watch Active vs. Passive in EVLN: silently defending the company while waiting for things to improve is LOYALTY, not Voice!",
    },
    "8": {
        "question": "Participation vs. Cooptation, Channel Richness & Adaptive Space",
        "full_mark_points": [
            "Participation = involving affected employees genuinely in designing change so they contribute expertise & own the outcome.",
            "Cooptation = giving a vocal resister a symbolic committee role or title purely to buy their endorsement cheaply (blends manipulation & participation).",
            "Adaptive Space (Arena/Uhl-Bien) = structured bridge linking Entrepreneurial exploration (new ideas) with Operational systems (scale & execution).",
            "Rich channels (face-to-face) handle ambiguity & emotion best; lean channels (email/bulletins) fit routine, standardized data.",
        ],
        "examiner_trap": "If management invites a union skeptic onto a board purely to silence criticism without giving real decision power, pick COOPTATION — not Participation!",
    },
    "9": {
        "question": "Disparate Treatment vs. Disparate Impact, Faultlines & Amabile Creativity",
        "full_mark_points": [
            "Disparate Treatment = intentional unequal treatment based on a protected trait; Disparate Impact = a facially neutral policy/test that disproportionately harms a protected group.",
            "Surface-level diversity (age, gender, race) drives initial bias; Deep-level diversity (values, personality, attitudes) drives long-run team compatibility.",
            "Faultlines occur when multiple demographic/role attributes align (e.g., all 3 newcomers are young remote contractors), splitting the team into 'us vs. them' subgroups.",
            "Amabile’s 3-Component Model of Creativity = Domain Expertise + Creative-Thinking Skills + Intrinsic Task Motivation.",
        ],
        "examiner_trap": "Remember R&J 19e Myth or Science: POSITIVE stereotypes ('women are naturally better communicators' / 'great at math') STILL harm performance via pressure & choking!",
    },
    "10": {
        "question": "Work Specialization vs. Formalization, Matrix vs. Team & BARS vs. Forced Ranking",
        "full_mark_points": [
            "Work Specialization = dividing tasks into separate jobs ('WHO does WHAT'); Formalization = strictness of written rules ('HOW rigidly work is prescribed').",
            "Professionals (doctors, professors, software architects) combine HIGH specialization with LOW formalization (high autonomy!).",
            "Matrix Structure combines functional + product departments → dual reporting breaks Unity of Command (slower, role ambiguity) vs. Team Structure (decentralized, faster).",
            "BARS (Behaviorally Anchored Rating Scales) links ratings to concrete critical-incident behaviors vs. Forced Ranking (stack-ranking peers → undermines collaboration).",
        ],
        "examiner_trap": "Never equate high specialization with high formalization — BI exams specifically test experts with high specialization and LOW formalization!",
    },
    "11": {
        "question": "Autonomy Paradox (Mazmanian) vs. Invisible Cage / Algorithmic Management",
        "full_mark_points": [
            "Autonomy Paradox (Mazmanian): knowledge workers use smartphones/remote flexibility to gain individual freedom, yet collectively escalate expectations into a 24/7 always-on norm that shrinks real autonomy.",
            "Invisible Cage / Pacifying Algorithms (Rahman / Kellogg): platform/gig workers face opaque, shifting algorithmic scores, causing them to self-police behavior anxiously to avoid hidden penalties.",
            "Kellogg's 6 Rs of Algorithmic Control: Restricting, Recommending (direction); Recording, Rating (evaluation); Replacing, Rewarding (discipline).",
            "Algorithmic transparency, clear appeal channels, and human-in-the-loop oversight mitigate perceived injustice and resistance.",
        ],
        "examiner_trap": "Voluntary professional email-checking at night = AUTONOMY PARADOX; opaque Uber/Upwork rating penalties = INVISIBLE CAGE!",
    },
    "12": {
        "question": "Negative Reinforcement vs. Punishment, JCM Enrichment vs. Enlargement & 4 Justices",
        "full_mark_points": [
            "Negative Reinforcement INCREASES desired behavior by REMOVING an unpleasant stimulus; Punishment DECREASES undesired behavior by ADDING an aversive consequence.",
            "Job Enlargement = horizontal expansion (more similar routine tasks → limited motivation); Job Enrichment = vertical expansion (more Autonomy & Feedback → multiplies JCM MPS!).",
            "4 Organizational Justice Types: Distributive (fairness of outcome), Procedural (fair process/voice), Interpersonal (dignity & respect), Informational (honest, timely explanations).",
            "Vroom Expectancy = E × I × V (multiplicative: fixing Effort→Performance fails if Performance→Reward Instrumentality = 0!).",
        ],
        "examiner_trap": "A manager who explains candidly WHY bonuses were cut demonstrates INFORMATIONAL justice (part of Interactional Justice) — NOT Procedural Justice!",
    },
    "13": {
        "question": "Outcome Bias vs. Hindsight Bias, Bounded Rationality & Prospect Theory Framing",
        "full_mark_points": [
            "Outcome Bias = evaluating the quality of a past decision purely by its lucky/unlucky outcome rather than the info available when the choice was made.",
            "Hindsight Bias = falsely believing AFTER knowing the outcome that you 'knew it all along' and would have predicted it.",
            "Rational Model assumes complete info to MAXIMIZE; Bounded Rationality (Simon) constructs simplified models and SATISFICES (picks the first 'good enough' option).",
            "Prospect Theory Framing: people are RISK-AVERSE for sure gains ('200 of 600 saved') yet RISK-SEEKING to avoid sure losses ('400 of 600 die') — identical math, flipped choice!",
        ],
        "examiner_trap": "Do NOT confuse Outcome Bias ('praising a reckless trader because the bet got lucky') with Hindsight Bias ('claiming you predicted the crash afterward')!",
    },
    "14": {
        "question": "IM (Interviews vs. Appraisals), Power Bases & Mediator vs. Arbitrator vs. Conciliator",
        "full_mark_points": [
            "Impression Management (IM): Self-promotion works well in unstructured job INTERVIEWS, yet BACKFIRES in performance APPRAISALS — where Ingratiation works better!",
            "Personal Power (Expert & Referent) drives commitment; Formal Coercive power breeds resistance; Reward/Legitimate usually yield compliance.",
            "Distributive Bargaining = fixed pie (win–lose, hide info, anchoring) vs. Integrative Bargaining = expand the pie via shared interests (win–win, trust, info sharing). BATNA sets your resistance point.",
            "Third-Party Roles: Mediator = neutral non-binding facilitator (suggests options); Arbitrator = holds BINDING authority to dictate settlement; Conciliator = trusted informal communication link.",
        ],
        "examiner_trap": "Remember the IM flip! Self-promotion helps get HIRED (interviews) but hurts performance REVIEWS (appraisals). And ONLY an Arbitrator imposes a binding ruling!",
    },
}

# Curated BI Oslo EXC 3420 / SØK 3420 high-yield exam concepts, formulas, & full-mark blueprints
TOPIC_EXAM_WEIGHT = {
    "6": 100,  # Unemployment, Real Wages & WS-PS Model (guaranteed Part 2 essay/graph!)
    "3": 96,   # Optimal Choice, MRS, MRT & Working Hours (Income vs Substitution effect!)
    "5": 94,   # Supply, Demand, Price-Taking, Surplus, Taxes/Tariffs & DWL
    "9": 92,   # Inflation, CPI, Conflicting Claims, Bargaining Gap & Phillips Curve
    "4": 88,   # The Firm, Incomplete Contracts, Employment Rent & Labour Discipline
    "7": 86,   # Lorenz Curve, Gini Coefficient, Trade Unions & Norwegian Frontfag
    "8": 84,   # Business Cycles, GDP (Mainland vs Total), Value Added & Consumption Smoothing
    "2": 80,   # Technology, Isocost, Opportunity Cost, Economic Rent & Innovation Rents
    "1": 78,   # Rich/Poor Ratio, PPP, Production Functions (Diminishing AP/MP) & Malthus
}

TOPIC_MUST_REMEMBER = {
    "1": {
        "formula": "AP = Y / L,  MP = dY / dL  (diminishing AP: MP < AP).  Rich/Poor ratio = Top 10% / Bottom 10%.",
        "key_rule": "Adding a flat NOK transfer (+30,000 NOK to everyone) REDUCES the rich/poor ratio (denominator rises faster proportionally than numerator), even though the absolute NOK gap is unchanged. Comparing living standards across countries requires GDP per capita adjusted for PPP (Purchasing Power Parity).",
        "trap": "Do NOT confuse absolute NOK difference with the 90/10 ratio, and remember diminishing AP means each extra worker lowers average output when land/capital is fixed.",
    },
    "2": {
        "formula": "Total Cost C = wL + pR  ⇒  Isocost slope = -w / p.  Economic rent = Benefit from chosen option − Reservation option (next best alternative).",
        "key_rule": "A technology is dominated if another uses strictly less of at least one input and no more of any other. Higher relative wage w/p steepens isocost lines → firms switch to capital/energy-intensive tech and earn temporary innovation rents until rivals copy (creative destruction).",
        "trap": "Never forget opportunity cost = explicit cost + forgone reservation wage/next-best alternative. Economic profit = 0 in long-run equilibrium still means normal return (opportunity cost is covered).",
    },
    "3": {
        "formula": "Optimal choice: MRS = MRT  (slope of indifference curve = slope of feasible frontier / budget constraint: w = real wage).",
        "key_rule": "Wage increase triggers TWO opposing effects on free time: (1) Substitution effect → free time is more expensive (higher opportunity cost) → work MORE, less free time. (2) Income effect → higher income lets you afford more normal goods (including free time) → work LESS, more free time. Net effect depends on which dominates.",
        "trap": "At a wage increase, ALWAYS separate and define BOTH the substitution effect (rotation along same IC) and income effect (parallel shift to higher IC) — stating only one loses half the written marks.",
    },
    "4": {
        "formula": "Employment rent = (wage w − disutility of effort e − reservation wage/unemployment benefit b) × expected duration of unemployment.",
        "key_rule": "Labour contracts are INCOMPLETE (effort cannot be verified/enforced in court → principal-agent problem). Firms pay an efficiency wage above the worker's reservation option so the worker has something to lose (employment rent) and chooses high effort (best-response curve).",
        "trap": "Higher unemployment benefits (b) OR shorter expected unemployment duration LOWERS employment rent → firm must raise the wage to elicit the same effort (shifts WS curve UP).",
    },
    "5": {
        "formula": "Competitive equilibrium: P = MC (price-taker).  Total Surplus = CS + PS.  Tax/Tariff DWL ≈ ½ · t · ΔQ.",
        "key_rule": "Price-takers maximize profit where P = MC (horizontal demand curve). At equilibrium (WTP = MC), total surplus is maximized (Pareto efficient). A unit tax or tariff drives a wedge between buyer price and seller price, reducing quantity and creating deadweight loss (DWL); the more INELASTIC side bears the larger tax incidence.",
        "trap": "Distinguish movement ALONG a curve (price change) from a SHIFT of the curve (income, input costs, tech, expectations). Don't forget consumer surplus = area below D and above P.",
    },
    "6": {
        "formula": "Unemployment rate u = U / LF,  Employment rate = E / Working-age pop,  Participation rate = LF / Working-age pop.  PS real wage: w/P = λ(1 − μ).",
        "key_rule": "WS–PS Equilibrium (where Wage-Setting curve meets horizontal Price-Setting curve): real wage equals PS real wage λ(1 − μ) (productivity λ times (1 − markup μ)). Involuntary unemployment ALWAYS exists at equilibrium because without unemployment, employment rent would be zero and workers would shirk.",
        "trap": "Stronger competition LOWERS markup μ → shifts PS curve UP → HIGHER equilibrium real wage AND HIGHER employment (lower unemployment). Higher productivity λ also shifts PS UP. A demand shock moves you OFF WS–PS (cyclical unemployment) rather than shifting PS.",
    },
    "7": {
        "formula": "Gini coefficient G = A / (A + B)  ∈ [0, 1]  (0 = perfect equality, 1 = one person holds all income).",
        "key_rule": "Lorenz curve plots cumulative % of population (x-axis, poorest to richest) against cumulative % of income (y-axis). Trade unions have TWO effects: (1) Bargaining effect (pushes WS curve UP → higher wage, lower employment) vs (2) Voice effect (better workplace conditions/lower disutility of effort → shifts WS DOWN). Norwegian frontfag model: export-exposed manufacturing negotiates FIRST so wage growth stays aligned with productivity & international competitiveness.",
        "trap": "On BI Oslo exams, ALWAYS connect frontfag to coordinated/inclusive unions internalizing the macroeconomic effect of wage demands (preventing wage-price spirals and preserving export competitiveness).",
    },
    "8": {
        "formula": "GDP = C + I + G + (X − M) = sum of value added.  Okun's Law: Δu ≈ −β · (g_GDP − g_trend).",
        "key_rule": "Value added avoids double-counting intermediate goods. Norway uses Mainland GDP (Fastlands-BNP) to exclude volatile petroleum/shipping swings. Households try to smooth consumption over time (diminishing marginal utility of consumption), but credit constraints, weakness of will (present bias), and limited co-insurance prevent full smoothing. Investment (I) is FAR more volatile than consumption (C) due to coordination/confidence games.",
        "trap": "Never count used goods, financial transfers (e.g. nav/pensions), or intermediate inputs in GDP. Explain WHY investment fluctuates more than consumption (expectations + lumpiness + credit).",
    },
    "9": {
        "formula": "Inflation π = (CPI_t − CPI_{t-1}) / CPI_{t-1}.  Phillips Curve: π_t = π^e_t + bargaining gap.",
        "key_rule": "CPI measures a fixed basket of consumer goods (includes imports, excludes exports/capital goods); GDP deflator covers ALL domestically produced goods/services (excludes imports). Conflicting claims: when employment exceeds WS–PS equilibrium, workers demand higher real wages than firms' PS real wage → positive bargaining gap → firms pass higher wages into prices → wage-price spiral if inflation expectations (π^e) adapt upward. Disinflation = slower positive inflation; Deflation = negative inflation (falling price level).",
        "trap": "NEVER confuse disinflation (inflation falling from 5% to 2% — prices still rising!) with deflation (negative inflation — prices falling, raising real debt burdens and delaying spending).",
    },
}

# Gold-standard full-mark blueprint examples per topic (used when bank solution is long/messy or as concise exam-hall models)
TOPIC_MODEL_ANSWERS = {
    "1": {
        "question": "Explain diminishing average product of labour and why a flat +30,000 NOK transfer to everyone lowers the 90/10 rich/poor ratio.",
        "full_mark_points": [
            "Define production function Y = f(L) with a fixed factor (e.g. land/capital): as L rises, each extra worker has less fixed input to work with, so marginal product MP falls and pulls average product AP = Y/L down (whenever MP < AP).",
            "Write the 90/10 ratio R = Income_rich / Income_poor. Adding a constant c > 0 yields (Income_rich + c) / (Income_poor + c).",
            "Because Income_poor < Income_rich, the percentage increase c / Income_poor is strictly larger than c / Income_rich — so the ratio FALLS even though the absolute NOK gap (Income_rich − Income_poor) stays constant.",
        ],
        "examiner_trap": "Stating 'the gap stays the same so inequality is unchanged' — BI graders test the difference between absolute NOK gap and relative ratio.",
    },
    "2": {
        "question": "Show using isocost lines why rising wages relative to energy prices incentivize firms to adopt a capital/energy-intensive technology.",
        "full_mark_points": [
            "Write total cost C = wL + pR and rearrange to R = C/p − (w/p)L; slope of the isocost line is −w/p.",
            "When wages rise relative to energy (w/p increases), isocost lines become STEEPER.",
            "A technology using less labour and more energy/capital now lies on a LOWER isocost line (strictly cheaper), generating positive innovation rent = Cost(old) − Cost(new) until competing firms imitate (creative destruction).",
        ],
        "examiner_trap": "Forgetting to state the exact isocost slope (−w/p) or omitting 'innovation rent' and 'reservation/opportunity cost'.",
    },
    "3": {
        "question": "A worker's hourly wage increases. Explain optimal choice (MRS = MRT) and decompose the effect on working hours into income and substitution effects.",
        "full_mark_points": [
            "At the optimum, the indifference curve is tangent to the feasible frontier / budget constraint: MRS = MRT (= real wage w). MRS is the marginal rate of substitution (willingness to trade consumption for free time); MRT is the marginal rate of transformation (opportunity cost of free time).",
            "Substitution effect: higher wage raises the opportunity cost of free time → free time becomes relatively more expensive → worker substitutes toward consumption (LESS free time, MORE hours worked).",
            "Income effect: higher wage shifts the budget constraint outward (higher real income at any hours worked) → assuming free time is a normal good, worker demands MORE free time (FEWER hours worked).",
            "Conclusion: total hours worked rise ONLY if the substitution effect dominates the income effect; if the income effect dominates, hours worked fall.",
        ],
        "examiner_trap": "Forgetting to state that free time is assumed to be a normal good, or reversing the direction of the substitution vs income effect.",
    },
    "4": {
        "question": "Why are employment contracts incomplete, and how does the labour discipline (employment rent) model explain involuntary unemployment?",
        "full_mark_points": [
            "Define incomplete contract: employers cannot specify or legally enforce exact worker effort/care in a contract because effort is asymmetric/unverifiable to courts (principal-agent problem).",
            "Define employment rent = (w − e − b) × expected unemployment duration: the net benefit of keeping the job over losing it and falling back to reservation option b.",
            "To motivate effort, the firm sets wage w ABOVE the reservation wage (best-response curve tangent to isocost of effort). Because all firms must pay above market-clearing wages, aggregate labour demand falls short of labour supply → involuntary unemployment persists in equilibrium.",
        ],
        "examiner_trap": "Claiming unemployment only happens because workers refuse jobs — in CORE, involuntary unemployment is structurally needed to create positive employment rent.",
    },
    "5": {
        "question": "Analyze the welfare effects of a per-unit tax (or import tariff) in a competitive market using CS, PS, tax revenue, and deadweight loss.",
        "full_mark_points": [
            "Before tax: competitive equilibrium P* = MC maximizes total surplus (CS + PS) because every trade with WTP ≥ MC occurs.",
            "With a per-unit tax t: buyer price rises to P_b, seller net price falls to P_s = P_b − t, and quantity drops from Q* to Q_t.",
            "CS falls and PS falls; part of the loss transfers to government tax revenue (t · Q_t), while lost mutually beneficial trades (Q* − Q_t) create deadweight loss DWL = ½ · t · (Q* − Q_t).",
            "Tax incidence: whichever side (buyers or sellers) is MORE INELASTIC bears the larger share of the tax burden regardless of who legally remits the tax.",
        ],
        "examiner_trap": "Counting government tax revenue as part of deadweight loss — tax revenue is a transfer, ONLY the triangle of foregone trades is DWL.",
    },
    "6": {
        "question": "Using the WS–PS model, explain what happens to the equilibrium real wage and unemployment rate if (a) product market competition increases, or (b) unemployment benefits rise.",
        "full_mark_points": [
            "Define both curves: Wage-Setting (WS) curve slopes UP (higher employment reduces unemployment duration/rent, so firms must pay a higher real wage to prevent shirking). Price-Setting (PS) curve is horizontal at w/P = λ(1 − μ), where λ is labour productivity and μ is firms' profit markup.",
            "(a) Stronger competition reduces markup μ → firms keep a smaller share of output → PS curve shifts UP. Movement along WS yields a HIGHER equilibrium real wage AND HIGHER employment (lower unemployment).",
            "(b) Higher unemployment benefits (b) raise workers' reservation option → reduces employment rent at any wage → WS curve shifts UP. Equilibrium real wage stays FIXED at λ(1 − μ) (determined by PS), while equilibrium employment FALLS (higher structural unemployment).",
        ],
        "examiner_trap": "Shifting the PS curve when unemployment benefits change — benefits ONLY shift WS, leaving the equilibrium real wage unchanged at PS = λ(1 − μ)!",
    },
    "7": {
        "question": "Explain the Lorenz curve & Gini coefficient, and discuss how trade unions and the Norwegian frontfag model affect wages and employment.",
        "full_mark_points": [
            "Lorenz curve plots cumulative population share (poorest to richest) vs cumulative income share; a 45° line is perfect equality. Gini G = A / (A + B) where A is the area between the 45° line and Lorenz curve (G = 0 equality, G = 1 total inequality).",
            "Union bargaining effect: collective bargaining pushes wage above the firm's unilateral offer (shifts WS UP → higher real wage if markup falls or lower employment if PS fixed).",
            "Union voice effect: constructive voice lowers disutility of effort and raises productivity λ (shifts WS DOWN and/or PS UP → can raise employment!).",
            "Norwegian frontfag model: export-exposed industries negotiate first; inclusive/coordinated unions internalize economy-wide inflation and employment effects, keeping wage growth aligned with productivity and competitiveness.",
        ],
        "examiner_trap": "Describing unions ONLY as harmful monopolies — BI Oslo exams specifically reward contrasting the bargaining effect vs voice effect + inclusive frontfag coordination.",
    },
    "8": {
        "question": "Why is GDP measured via value added, why do households fail to fully smooth consumption, and why is investment more volatile than consumption?",
        "full_mark_points": [
            "Value added (= sales revenue − cost of intermediate inputs) prevents double-counting raw materials across production stages; in Norway, Mainland GDP strips out oil/gas & ocean shipping to gauge domestic cycle health.",
            "Consumption smoothing: because of diminishing marginal utility of consumption, households prefer stable consumption across booms and recessions (saving in booms, borrowing in downturns).",
            "Barriers to full smoothing: (1) Credit constraints (banks won't lend during job loss), (2) Weakness of will / present bias (under-saving in good times), (3) Limited co-insurance across households hit by aggregate shocks.",
            "Investment volatility: unlike daily consumption, capital goods can be postponed, depend heavily on shared business confidence/expectations (coordination game), and face credit tightening in downturns.",
        ],
        "examiner_trap": "Just saying 'people spend less in recessions' without naming credit constraints, weakness of will, and diminishing marginal utility of consumption.",
    },
    "9": {
        "question": "Distinguish CPI vs GDP deflator, disinflation vs deflation, and explain how a positive bargaining gap triggers inflation in the Phillips curve.",
        "full_mark_points": [
            "CPI tracks a fixed basket of consumer goods/services (includes imported consumer goods, excludes exports/capital goods); GDP deflator covers ALL domestically produced output (excludes imports).",
            "Disinflation = a FALL in the inflation rate while still positive (e.g. 5% → 2%; prices still rise, just more slowly). Deflation = negative inflation (general price level falls → raises real debt burdens and induces buyers to delay purchases).",
            "Conflicting claims / Phillips curve (π_t = π^e_t + bargaining gap): when employment is above WS–PS equilibrium, workers' demanded real wage exceeds the PS real wage firms offer (positive bargaining gap). Firms pass rising nominal wages into prices → inflation rises above expected inflation; if π^e adapts upward, inflation accelerates into a wage-price spiral.",
        ],
        "examiner_trap": "Calling a drop from 6% to 3% inflation 'deflation' — instant mark loss! And always link the bargaining gap back to WS > PS.",
    },
}


def build_wrangler_config() -> Path:
    local_cfg = COMMUNITY_DIR / "wrangler.json"
    if local_cfg.exists():
        return local_cfg
    cfg = json.loads((COMMUNITY_DIR / "wrangler.example.json").read_text(encoding="utf-8"))
    cfg["name"] = "shadjosef-study-os"
    for db in cfg.get("d1_databases") or []:
        db["database_id"] = DEFAULT_D1_ID
    tmp_cfg = COMMUNITY_DIR / ".wrangler-briefing-tmp.json"
    tmp_cfg.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
    return tmp_cfg


def run_d1(sql: str, cfg_path: Path) -> list[dict]:
    cmd = [
        "npx", "wrangler", "d1", "execute", "study-os-community",
        "--remote", "--config", str(cfg_path), "--json", "--command", sql,
    ]
    res = subprocess.run(cmd, cwd=str(COMMUNITY_DIR), capture_output=True, text=True, check=True)
    data = json.loads(res.stdout)
    return data[0].get("results", []) if data else []


def load_bank(path: Path) -> tuple[dict, dict[str, dict], dict[str, list[dict]]]:
    bank = json.loads(path.read_text(encoding="utf-8"))
    topics_by_id = {str(t["id"]): t for t in (bank.get("topics") or [])}
    qs_by_id = {}
    qs_by_topic: dict[str, list[dict]] = {tid: [] for tid in topics_by_id}
    for q in bank.get("questions") or []:
        qid = q.get("id")
        if not qid:
            continue
        qs_by_id[qid] = q
        tid = str(q.get("topicId") or "")
        if tid in qs_by_topic:
            qs_by_topic[tid].append(q)
    return bank, topics_by_id, qs_by_topic


def clean_md_snippet(text: str, max_len: int = 240) -> str:
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    s = re.sub(r"^Grading guide:\s*", "", s, flags=re.I)
    s = re.sub(r"^Question\s+\d+:\s*", "", s, flags=re.I)
    if len(s) > max_len:
        s = s[: max_len - 1].rsplit(" ", 1)[0] + "…"
    return s


def is_exam_q(q: dict, course_id: str = "") -> bool:
    tags = [str(x).lower() for x in (q.get("tags") or [])]
    origin = str(q.get("origin") or "").lower()
    if course_id == "ob-2537":
        return q.get("kind") == "mcq" and origin in ("original_exam", "lecture", "mock_exam")
    return origin == "original_exam" or "exam" in tags or "exam-priority" in tags


def get_course_pack(course_id: str) -> dict:
    if course_id == "ob-2537":
        return {
            "weights": OB_TOPIC_EXAM_WEIGHT,
            "must_remember": OB_TOPIC_MUST_REMEMBER,
            "models": OB_TOPIC_TRAP_PAIRS,
            "fallback_order": ("12", "5", "14", "4", "3", "2", "6", "10", "13", "7", "8", "11", "9", "1"),
            "mcq_only": True,
            "topic_label": "Lesson",
            "topic_short": "L",
            "cue_label": "Key exam cue:",
            "exam_label": "EXC 3460 · Organizational Behavior & Leadership (BI Oslo)",
            "ref_file": "EXC3460-Obsidian/EXC3460 - Organizational Behavior and Leadership.md",
            "ref_heading": "15. Exam Strategy, Wiseflow Format, and Look-Alike Trap Manual",
            "ref_btn_label": "Open OB Trap Manual",
            "section1_title": "1. Your Priority OB Chapters to Review Before 14:00",
            "section1_sub": "Ranked by exam weight & your EXC 3460 history",
            "section2_title": "2. Look-Alike MCQ Trap Pairs (Matched to Your Gaps)",
            "section2_sub": "Exact twin concepts BI Oslo loves to contrast on WISEflow",
            "section3_title": "3. Rapid 60-Second Pre-Hall Cheat Strip",
            "section3_sub": "Last-minute cues before walking in at 14:00",
            "model_prompt_label": "Twin trap pair:",
            "model_trap_label": "WISEflow distractor trap:",
            "model_tag": "Look-alike MCQ trap",
            "exam_rules": {
                "headline": "Today’s EXC 3460 Final Exam · WISEflow Rules",
                "pills": [
                    "Mon Dec 14 · 14:00–17:00",
                    "50 MCQs × 2 pts = 100 pts",
                    "A ≥ 43/50 (85%)",
                    "Pass ≥ 23/50 (45%)",
                    "Closed book",
                ],
                "warning": "Zero negative marking — NEVER click \"I prefer not to answer\" on WISEflow! Eliminate wrong options and answer all 50 questions.",
            },
        }
    return {
        "weights": TOPIC_EXAM_WEIGHT,
        "must_remember": TOPIC_MUST_REMEMBER,
        "models": TOPIC_MODEL_ANSWERS,
        "fallback_order": ("6", "3", "5", "9", "4", "7", "8", "2", "1"),
        "mcq_only": False,
        "topic_label": "Topic",
        "topic_short": "T",
        "cue_label": "Key formula:",
        "exam_label": "EXC 3420 · Economics I (BI Oslo)",
        "ref_file": "EXC3420-Obsidian/EXC3420 - Economics I.md",
        "ref_heading": "",
        "ref_btn_label": "Open Formula Sheet",
        "section1_title": "1. What You're Missing or Weak On",
        "section1_sub": "Ranked by exam weight & your history",
        "section2_title": "2. Full-Mark Written Answer Blueprints (For Your Gaps)",
        "section2_sub": "Include these exact points & terms for 100%",
        "section3_title": "3. Final Must-Remember Formulas & Rules",
        "section3_sub": "Quick last-minute scan",
        "model_prompt_label": "Exam-style prompt:",
        "model_trap_label": "Avoid losing marks:",
        "model_tag": "Full-mark model",
        "exam_rules": None,
    }


def clean_topic_title(raw: str) -> str:
    return re.sub(r"^(?:Lesson|Topic)\s+\d+\s*[:·—–-]\s*", "", str(raw or ""), flags=re.I).strip()


def build_user_briefing(
    user: dict,
    payload: dict | None,
    topics_by_id: dict[str, dict],
    qs_by_id: dict[str, dict],
    qs_by_topic: dict[str, list[dict]],
    course_id: str,
    exam_code: str,
) -> dict:
    pack = get_course_pack(course_id)
    weights_map = pack["weights"]
    must_rem_map = pack["must_remember"]
    models_map = pack["models"]
    fallback_order = pack["fallback_order"]
    mcq_only = bool(pack["mcq_only"])

    records = {}
    if isinstance(payload, dict):
        prog = payload.get("progress")
        if isinstance(prog, dict) and isinstance(prog.get("records"), dict):
            records = prog["records"]
        elif isinstance(payload.get("records"), dict):
            records = payload["records"]

    topic_stats = {}
    all_revisit_qs: list[dict] = []
    all_done_ids: set[str] = set()
    course_attempts_total = 0
    course_done_total = 0
    course_revisit_total = 0

    for tid, tmeta in topics_by_id.items():
        tqs = qs_by_topic.get(tid, [])
        done_qs = []
        revisit_qs = []
        unattempted_exam_qs = []
        for q in tqs:
            if mcq_only and q.get("kind") != "mcq":
                continue
            qid = q["id"]
            rec = records.get(qid)
            st = str(rec.get("status", "")) if isinstance(rec, dict) else ""
            if isinstance(rec, dict):
                course_attempts_total += max(1, int(rec.get("attemptCount") or 0))
            if st == "done":
                done_qs.append(q)
                all_done_ids.add(qid)
                course_done_total += 1
            elif st in ("revisit", "in_progress", "flagged"):
                revisit_qs.append(q)
                all_revisit_qs.append(q)
                course_revisit_total += 1
            else:
                if is_exam_q(q, course_id):
                    unattempted_exam_qs.append(q)

        scoped_tqs = [q for q in tqs if (not mcq_only or q.get("kind") == "mcq")]
        total_t = len(scoped_tqs)
        exam_t = sum(1 for q in scoped_tqs if is_exam_q(q, course_id))
        exam_done_t = sum(1 for q in done_qs if is_exam_q(q, course_id))
        cov_pct = round(100 * len(done_qs) / total_t) if total_t else 0
        exam_cov_pct = round(100 * exam_done_t / exam_t) if exam_t else cov_pct

        base_weight = weights_map.get(tid, 75)
        if len(done_qs) == 0 and len(revisit_qs) == 0:
            gap_kind = "untouched"
            urgency = base_weight + 35
        elif len(revisit_qs) >= 2 or (len(revisit_qs) >= 1 and len(revisit_qs) >= len(done_qs)):
            gap_kind = "fix_first"
            urgency = base_weight + 45 + min(25, len(revisit_qs) * 8)
        elif exam_cov_pct < 25:
            gap_kind = "thin"
            urgency = base_weight + 20 - exam_cov_pct
        elif len(revisit_qs) >= 1:
            gap_kind = "polish"
            urgency = base_weight + 10 + len(revisit_qs) * 4
        else:
            gap_kind = "solid"
            urgency = base_weight - 40 - min(30, exam_cov_pct // 3)

        unattempted_exam_qs.sort(key=lambda x: (0 if x.get("origin") == "original_exam" else 1 if x.get("origin") == "lecture" else 2, str(x.get("id"))))

        topic_stats[tid] = {
            "topicId": tid,
            "number": int(tmeta.get("number") or tid),
            "title": clean_topic_title(tmeta.get("title") or f"{pack['topic_label']} {tid}"),
            "done": len(done_qs),
            "revisit": len(revisit_qs),
            "total": total_t,
            "examDone": exam_done_t,
            "examTotal": exam_t,
            "examCovPct": exam_cov_pct,
            "gapKind": gap_kind,
            "urgency": urgency,
            "revisitSample": [
                {
                    "id": q["id"],
                    "title": q.get("title", ""),
                    "kind": q.get("kind", ""),
                    "snippet": clean_md_snippet(q.get("promptMarkdown") or "", 135),
                }
                for q in revisit_qs[:3]
            ],
            "unattemptedSample": unattempted_exam_qs,
        }

    ranked = sorted(topic_stats.values(), key=lambda x: (-x["urgency"], x["number"]))
    max_gaps = 4 if course_id == "ob-2537" else 5
    weak_or_missing = [t for t in ranked if t["gapKind"] in ("fix_first", "untouched", "thin", "polish")][:max_gaps]
    if not weak_or_missing:
        weak_or_missing = ranked[:3]
    solid_topics = [t for t in sorted(topic_stats.values(), key=lambda x: x["number"]) if t["gapKind"] == "solid"]

    t_lbl = pack["topic_label"]
    t_short = pack["topic_short"]

    gaps_out = []
    for t in weak_or_missing:
        tid = t["topicId"]
        mr = must_rem_map.get(tid, {})
        if t["gapKind"] == "fix_first":
            badge = f"Fix first · {t['revisit']} missed/revisit"
            reason = f"You missed or flagged {t['revisit']} Q{'s' if t['revisit'] != 1 else ''} here ({t['done']} mastered)."
        elif t["gapKind"] == "untouched":
            badge = "Untouched · 0 done"
            reason = f"You haven't practiced {t_lbl} {t['number']} yet — high probability on today's {exam_code} paper."
        elif t["gapKind"] == "thin":
            badge = f"Low coverage · {t['done']}/{t['total']}"
            reason = f"Only {t['examDone']}/{t['examTotal']} exam-style Qs completed here — quick scan will save marks."
        else:
            badge = f"Quick polish · {t['revisit']} revisit"
            reason = f"Strong base ({t['done']} done), just clean up {t['revisit']} lingering revisit Q{'s' if t['revisit'] != 1 else ''}."

        gaps_out.append({
            "topicId": tid,
            "number": t["number"],
            "title": t["title"],
            "gapKind": t["gapKind"],
            "badge": badge,
            "reason": reason,
            "done": t["done"],
            "revisit": t["revisit"],
            "total": t["total"],
            "missedTitles": [x["title"] for x in t["revisitSample"]],
            "formula": mr.get("formula", ""),
            "keyRule": mr.get("key_rule", ""),
            "trap": mr.get("trap", ""),
        })

    model_answers = []
    seen_model_topics = set()
    for t in weak_or_missing:
        tid = t["topicId"]
        if tid in seen_model_topics:
            continue
        seen_model_topics.add(tid)
        curated = models_map.get(tid)
        if curated:
            model_answers.append({
                "topicNumber": t["number"],
                "topicTitle": t["title"],
                "tag": "Missed topic" if t["revisit"] > 0 else ("Untouched topic" if t["done"] == 0 else pack["model_tag"]),
                "question": curated["question"],
                "points": curated["full_mark_points"],
                "trap": curated["examiner_trap"],
            })
        if len(model_answers) >= 4:
            break
    for fallback_tid in fallback_order[:4]:
        if len(model_answers) >= 4:
            break
        if fallback_tid in seen_model_topics or fallback_tid not in models_map:
            continue
        seen_model_topics.add(fallback_tid)
        tm = topics_by_id.get(fallback_tid, {})
        curated = models_map[fallback_tid]
        model_answers.append({
            "topicNumber": int(fallback_tid),
            "topicTitle": clean_topic_title(tm.get("title", f"{t_lbl} {fallback_tid}")),
            "tag": pack["model_tag"],
            "question": curated["question"],
            "points": curated["full_mark_points"],
            "trap": curated["examiner_trap"],
        })

    ordered_tids = [t["topicId"] for t in weak_or_missing] + [
        tid for tid in fallback_order if tid not in {t["topicId"] for t in weak_or_missing}
    ]
    cheat_sheet = []
    for tid in ordered_tids[:6]:
        tm = topics_by_id.get(tid, {})
        mr = must_rem_map.get(tid, {})
        if not mr:
            continue
        cheat_sheet.append({
            "topic": f"{t_short}{tid} · {clean_topic_title(tm.get('title', ''))}",
            "formula": mr.get("formula", ""),
            "trap": mr.get("trap", ""),
        })

    # Pick targeted MCQ drill IDs (up to 12 for OB MCQ sprint, up to 5 for Econ mixed)
    drill_target = 12 if course_id == "ob-2537" else 5
    drill_ids: list[str] = []
    seen_drill: set[str] = set()
    for t in weak_or_missing:
        for q in t["revisitSample"]:
            if q["id"] not in seen_drill:
                drill_ids.append(q["id"])
                seen_drill.add(q["id"])
            if len(drill_ids) >= drill_target:
                break
        if len(drill_ids) >= drill_target:
            break
    for q in all_revisit_qs:
        if len(drill_ids) >= max(3, drill_target - 4):
            break
        if q["id"] not in seen_drill:
            drill_ids.append(q["id"])
            seen_drill.add(q["id"])
    for t in weak_or_missing:
        for q in t["unattemptedSample"]:
            if len(drill_ids) >= drill_target:
                break
            if q["id"] not in seen_drill and q["id"] not in all_done_ids:
                drill_ids.append(q["id"])
                seen_drill.add(q["id"])
        if len(drill_ids) >= drill_target:
            break
    if len(drill_ids) < min(6, drill_target):
        for t in weak_or_missing:
            for q in qs_by_topic.get(t["topicId"], []):
                if mcq_only and q.get("kind") != "mcq":
                    continue
                if len(drill_ids) >= drill_target:
                    break
                if q["id"] not in seen_drill:
                    drill_ids.append(q["id"])
                    seen_drill.add(q["id"])

    topics_covered = sum(1 for t in topic_stats.values() if t["done"] > 0)
    topics_total = len(topics_by_id)
    nick = user.get("nickname") or "Student"
    overall_acc = int(user.get("accuracy") or 0)

    if course_id == "ob-2537":
        if course_done_total >= 150:
            headline = f"Final polish for {nick} — lock in an A on today’s EXC 3460 exam"
            subtitle = f"You already solved {course_done_total} {exam_code} MCQs across {topics_covered}/{topics_total} lessons. Here are your exact remaining blind spots & look-alike traps before 14:00."
            bar_summary = f"{course_done_total} MCQs done · {len(gaps_out)} final polish traps & {len(drill_ids)}-Q sprint"
        elif course_done_total >= 30:
            headline = f"Pre-exam gap check for {nick} — highest-ROI fixes before 14:00"
            subtitle = f"Based on your {course_done_total} completed {exam_code} MCQs ({topics_covered}/{topics_total} lessons), clean up these exact weak chapters & twin traps before walking in."
            bar_summary = f"{len(gaps_out)} priority gaps · {course_revisit_total} revisit Qs & {len(drill_ids)}-Q sprint"
        elif course_done_total > 0:
            headline = f"Rapid {exam_code} briefing for {nick} — core traps & {len(drill_ids)}-Q warmup"
            subtitle = f"You started {course_done_total} {exam_code} MCQs ({topics_covered}/{topics_total} lessons). Scan these high-yield look-alike pairs and WISEflow rules before 14:00."
            bar_summary = f"High-yield {exam_code} look-alike traps & {len(drill_ids)}-Q warmup ready"
        else:
            headline = f"Pre-exam survival briefing for {nick} — top {exam_code} traps & rules"
            subtitle = f"No synced {exam_code} runs yet, so here is a crisp 60-second BI Oslo briefing with the exact look-alike MCQ traps and WISEflow rules for today’s 14:00 exam."
            bar_summary = f"60-sec BI Oslo survival sheet, look-alike traps & {len(drill_ids)}-Q warmup"
    else:
        if course_done_total >= 120:
            headline = f"Final polish for {nick} — lock in the last gaps for an A"
            subtitle = f"You already crushed {course_done_total} {exam_code} questions across {topics_covered}/{topics_total} topics. Here are your exact remaining traps & full-mark written blueprints."
        elif course_done_total >= 25:
            headline = f"Last-hour gap check for {nick} — highest-ROI fixes first"
            subtitle = f"Based on your {course_done_total} completed {exam_code} questions ({topics_covered}/{topics_total} topics touched), focus on these exact missing topics & model answers before walking in."
        elif course_done_total > 0:
            headline = f"Rapid exam briefing for {nick} — core topics & full-mark answers"
            subtitle = f"You started {course_done_total} {exam_code} questions ({topics_covered}/{topics_total} topics). Read these high-yield formulas and full-mark blueprints to maximize Part 1 & Part 2 points."
        else:
            headline = f"Pre-exam survival briefing for {nick} — top {exam_code} formulas & model answers"
            subtitle = f"No completed {exam_code} runs synced yet, so we built a high-yield BI Oslo briefing with the exact full-mark answers and exam traps that appear every semester."
        bar_summary = f"{len(gaps_out)} priority gaps & {len(drill_ids)}-Q drill ready"

    return {
        "version": 2,
        "nickname": nick,
        "courseId": course_id,
        "examCode": exam_code,
        "examLabel": pack["exam_label"],
        "headline": headline,
        "subtitle": subtitle,
        "barTitle": f"{exam_code} Pre-Exam Debrief",
        "barSummary": bar_summary,
        "topicLabel": t_lbl,
        "topicShort": t_short,
        "cueLabel": pack["cue_label"],
        "section1Title": pack["section1_title"],
        "section1Sub": pack["section1_sub"],
        "section2Title": pack["section2_title"],
        "section2Sub": pack["section2_sub"],
        "section3Title": pack["section3_title"],
        "section3Sub": pack["section3_sub"],
        "modelPromptLabel": pack["model_prompt_label"],
        "modelTrapLabel": pack["model_trap_label"],
        "refButtonLabel": pack["ref_btn_label"],
        "examRules": pack["exam_rules"],
        "generatedAtIso": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "stats": {
            "courseDone": course_done_total,
            "courseRevisit": course_revisit_total,
            "econDone": course_done_total,
            "econRevisit": course_revisit_total,
            "topicsCovered": topics_covered,
            "topicsTotal": topics_total,
            "overallAccuracy": overall_acc,
            "totalDoneAllCourses": int(user.get("completed") or 0),
        },
        "gaps": gaps_out,
        "solidTopics": [f"{t_short}{t['number']} {t['title']} ({t['done']})" for t in solid_topics],
        "modelAnswers": model_answers,
        "cheatSheet": cheat_sheet,
        "drillQuestionIds": drill_ids,
        "refFile": pack["ref_file"],
        "refHeading": pack["ref_heading"],
    }


def sql_quote(val: str) -> str:
    return "'" + str(val).replace("'", "''") + "'"


def should_receive_briefing(user: dict, payload: dict | None, course_id: str, exam_code: str) -> tuple[bool, str]:
    school = (user.get("school") or "").strip().lower()
    activity = (user.get("activity") or "").strip().lower()
    recs = ((payload.get("progress") or {}).get("records") or {}) if isinstance(payload, dict) else {}
    prefix = f"{course_id}:"
    has_course_recs = any(str(k).startswith(prefix) for k in recs)
    exam_tokens = [exam_code.lower(), exam_code.lower().replace(" ", "")]
    if course_id == "ob-2537":
        exam_tokens.extend(["ob & leadership", "org"])
    has_course_act = any(tok in activity for tok in exam_tokens if tok)

    if has_course_recs or has_course_act:
        return True, "course_activity"
    if school and "bi" in school:
        return True, "bi_oslo_student"
    if school and "bi" not in school:
        return False, f"other_school:{user.get('school')}"
    return False, "no_school_and_no_course_activity"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--course", default="ob-2537")
    ap.add_argument("--exam-code", default="EXC 3460")
    ap.add_argument("--hours", type=int, default=48)
    ap.add_argument("--publish", action="store_true", help="Write generated briefings to remote D1 exam_briefings")
    ap.add_argument("--batch-id", default="exc3460-2026-12-14-preexam")
    ap.add_argument("--expires-oslo", default="2026-12-14T17:30", help="Expiry wall time in Europe/Oslo (YYYY-MM-DDTHH:MM)")
    ap.add_argument("--dump-sample", default="", help="Optional path to dump sample briefings (tailored + generic) as JSON")
    args = ap.parse_args()

    bank_path = ROOT / "data" / "courses" / args.course / "bank.json"
    _, topics_by_id, qs_by_topic = load_bank(bank_path)
    qs_by_id = {q["id"]: q for tlist in qs_by_topic.values() for q in tlist}

    now_ms = int(time.time() * 1000)
    cutoff_ms = now_ms - args.hours * 3600 * 1000
    try:
        exp_dt = datetime.fromisoformat(args.expires_oslo).replace(tzinfo=ZoneInfo("Europe/Oslo"))
        expires_ms = int(exp_dt.timestamp() * 1000)
    except Exception:
        expires_ms = now_ms + 12 * 3600 * 1000

    cfg_path = build_wrangler_config()
    cleanup_cfg = cfg_path.name == ".wrangler-briefing-tmp.json"
    try:
        users = run_d1(f"""
            SELECT p.id, p.nickname, p.school, p.major, p.completed, p.attempts, p.accuracy, p.study_minutes,
                   pr.mode, pr.activity, pr.updated_at AS pres_at, sb.updated_at AS backup_at
            FROM profiles p
            LEFT JOIN presence pr ON pr.profile = p.id
            LEFT JOIN study_backups sb ON sb.profile_id = p.id
            WHERE COALESCE(pr.updated_at, 0) >= {cutoff_ms}
               OR COALESCE(sb.updated_at, 0) >= {cutoff_ms}
               OR COALESCE((SELECT MAX(last_used_at) FROM profile_sessions ps WHERE ps.profile_id = p.id), 0) >= {cutoff_ms}
            ORDER BY MAX(COALESCE(pr.updated_at,0), COALESCE(sb.updated_at,0)) DESC;
        """, cfg_path)

        print(f"Found {len(users)} users active in the last {args.hours}h (expires Oslo {args.expires_oslo} -> {expires_ms}).")

        backups_by_id: dict[str, dict] = {}
        uid_list = [u["id"] for u in users]
        for i in range(0, len(uid_list), 4):
            chunk = uid_list[i : i + 4]
            in_clause = ",".join(sql_quote(u) for u in chunk)
            rows = run_d1(f"SELECT profile_id, payload FROM study_backups WHERE profile_id IN ({in_clause});", cfg_path)
            for r in rows:
                try:
                    backups_by_id[r["profile_id"]] = json.loads(r["payload"])
                except Exception:
                    backups_by_id[r["profile_id"]] = {}

        sql_statements = []
        summary = []
        samples = {}
        for u in users:
            uid = u["id"]
            nick = u["nickname"]
            payload = backups_by_id.get(uid, {})

            ok_user, reason = should_receive_briefing(u, payload, args.course, args.exam_code)
            if not ok_user:
                print(f"  SKIP {nick:18s} ({reason})")
                continue

            briefing = build_user_briefing(u, payload, topics_by_id, qs_by_id, qs_by_topic, args.course, args.exam_code)
            bid = f"{args.batch_id}:{hashlib.sha256(uid.encode()).hexdigest()[:12]}"
            title = briefing["headline"]
            b_json = json.dumps(briefing, ensure_ascii=False, separators=(",", ":"))
            sql_statements.append(
                f"INSERT OR REPLACE INTO exam_briefings (id, profile_id, course_id, exam_code, title, briefing_json, created_at, dismissed_at, expires_at) "
                f"VALUES ({sql_quote(bid)}, {sql_quote(uid)}, {sql_quote(args.course)}, {sql_quote(args.exam_code)}, "
                f"{sql_quote(title)}, {sql_quote(b_json)}, {now_ms}, 0, {expires_ms});"
            )
            st = briefing["stats"]
            t_short = briefing.get("topicShort", "T")
            top_gaps = ", ".join(f"{t_short}{g['number']}({g['gapKind']})" for g in briefing["gaps"][:3])
            summary.append(
                f"  OK {nick:18s} | {reason:15s} | done={st['courseDone']:3d} | rev={st['courseRevisit']:2d} | cov={st['topicsCovered']:2d}/{st['topicsTotal']} | drill={len(briefing['drillQuestionIds']):2d} | topGaps={top_gaps}"
            )
            if "tailored" not in samples and st["courseDone"] >= 30:
                samples["tailored"] = {"id": bid, "courseId": args.course, "examCode": args.exam_code, "title": title, "expiresAt": expires_ms, "data": briefing}
            if "generic" not in samples and st["courseDone"] == 0:
                samples["generic"] = {"id": bid, "courseId": args.course, "examCode": args.exam_code, "title": title, "expiresAt": expires_ms, "data": briefing}

        for line in summary:
            print(line)
        print(f"Generated {len(sql_statements)} tailored {args.exam_code} briefings.")

        if args.dump_sample and samples:
            Path(args.dump_sample).write_text(json.dumps(samples, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"Wrote sample briefings ({list(samples.keys())}) to {args.dump_sample}")

        if args.publish and sql_statements:
            with tempfile.NamedTemporaryFile("w", suffix=".sql", delete=False, encoding="utf-8") as tf:
                tf.write("\n".join(sql_statements) + "\n")
                sql_file = Path(tf.name)
            try:
                cmd = [
                    "npx", "wrangler", "d1", "execute", "study-os-community",
                    "--remote", "--config", str(cfg_path), "--yes", "--file", str(sql_file),
                ]
                res = subprocess.run(cmd, cwd=str(COMMUNITY_DIR), capture_output=True, text=True, check=True)
                print("Published all briefings to remote D1 exam_briefings successfully!")
                if res.stdout:
                    print(res.stdout[-400:])
            finally:
                sql_file.unlink(missing_ok=True)
    finally:
        if cleanup_cfg:
            cfg_path.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
