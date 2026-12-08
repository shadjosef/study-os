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
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COMMUNITY_DIR = ROOT / "community"
BANK_PATH = ROOT / "data" / "courses" / "econ-2522" / "bank.json"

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


def run_d1(sql: str) -> list[dict]:
    cmd = [
        "npx", "wrangler", "d1", "execute", "study-os-community",
        "--remote", "--json", "--command", sql,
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


def is_exam_q(q: dict) -> bool:
    tags = [str(x).lower() for x in (q.get("tags") or [])]
    origin = str(q.get("origin") or "").lower()
    return origin == "original_exam" or "exam" in tags or "exam-priority" in tags


def build_user_briefing(
    user: dict,
    payload: dict | None,
    topics_by_id: dict[str, dict],
    qs_by_id: dict[str, dict],
    qs_by_topic: dict[str, list[dict]],
    course_id: str,
    exam_code: str,
) -> dict:
    records = {}
    if isinstance(payload, dict):
        prog = payload.get("progress")
        if isinstance(prog, dict) and isinstance(prog.get("records"), dict):
            records = prog["records"]
        elif isinstance(payload.get("records"), dict):
            records = payload["records"]

    # Partition econ-2522 records by topic
    topic_stats = {}
    all_revisit_qs: list[dict] = []
    all_done_ids: set[str] = set()
    econ_attempts_total = 0
    econ_done_total = 0
    econ_revisit_total = 0

    for tid, tmeta in topics_by_id.items():
        tqs = qs_by_topic.get(tid, [])
        done_qs = []
        revisit_qs = []
        unattempted_exam_qs = []
        for q in tqs:
            qid = q["id"]
            rec = records.get(qid)
            st = str(rec.get("status", "")) if isinstance(rec, dict) else ""
            if isinstance(rec, dict):
                econ_attempts_total += max(1, int(rec.get("attemptCount") or 0))
            if st == "done":
                done_qs.append(q)
                all_done_ids.add(qid)
                econ_done_total += 1
            elif st in ("revisit", "in_progress", "flagged"):
                revisit_qs.append(q)
                all_revisit_qs.append(q)
                econ_revisit_total += 1
            else:
                if is_exam_q(q):
                    unattempted_exam_qs.append(q)

        total_t = len(tqs)
        exam_t = sum(1 for q in tqs if is_exam_q(q))
        exam_done_t = sum(1 for q in done_qs if is_exam_q(q))
        cov_pct = round(100 * len(done_qs) / total_t) if total_t else 0
        exam_cov_pct = round(100 * exam_done_t / exam_t) if exam_t else cov_pct

        # Urgency score: failed/revisit traps + untouched high-weight exam topics
        base_weight = TOPIC_EXAM_WEIGHT.get(tid, 75)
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

        topic_stats[tid] = {
            "topicId": tid,
            "number": int(tmeta.get("number") or tid),
            "title": tmeta.get("title") or f"Topic {tid}",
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
    weak_or_missing = [t for t in ranked if t["gapKind"] in ("fix_first", "untouched", "thin", "polish")][:5]
    if not weak_or_missing:
        weak_or_missing = ranked[:3]
    solid_topics = [t for t in sorted(topic_stats.values(), key=lambda x: x["number"]) if t["gapKind"] == "solid"]

    # Build missing/weak cards for UI
    gaps_out = []
    for t in weak_or_missing:
        tid = t["topicId"]
        mr = TOPIC_MUST_REMEMBER.get(tid, {})
        if t["gapKind"] == "fix_first":
            badge = f"Fix first · {t['revisit']} missed/revisit"
            reason = f"You missed or flagged {t['revisit']} Q{'s' if t['revisit'] != 1 else ''} here ({t['done']} mastered)."
        elif t["gapKind"] == "untouched":
            badge = "Untouched · 0 done"
            reason = f"You haven't practiced Topic {t['number']} yet — high probability on today's {exam_code} paper."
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

    # Pick 4 tailored full-mark model answers from their exact top gap topics
    model_answers = []
    seen_model_topics = set()
    for t in weak_or_missing:
        tid = t["topicId"]
        if tid in seen_model_topics:
            continue
        seen_model_topics.add(tid)
        curated = TOPIC_MODEL_ANSWERS.get(tid)
        if curated:
            model_answers.append({
                "topicNumber": t["number"],
                "topicTitle": t["title"],
                "tag": "Missed topic" if t["revisit"] > 0 else ("Untouched topic" if t["done"] == 0 else "High-yield exam blueprint"),
                "question": curated["question"],
                "points": curated["full_mark_points"],
                "trap": curated["examiner_trap"],
            })
        if len(model_answers) >= 4:
            break
    # Always ensure at least 3 high-yield full-mark blueprints
    for fallback_tid in ("6", "3", "5", "9"):
        if len(model_answers) >= 4:
            break
        if fallback_tid in seen_model_topics:
            continue
        seen_model_topics.add(fallback_tid)
        tm = topics_by_id.get(fallback_tid, {})
        curated = TOPIC_MODEL_ANSWERS[fallback_tid]
        model_answers.append({
            "topicNumber": int(fallback_tid),
            "topicTitle": tm.get("title", f"Topic {fallback_tid}"),
            "tag": "High-yield exam blueprint",
            "question": curated["question"],
            "points": curated["full_mark_points"],
            "trap": curated["examiner_trap"],
        })

    # Rapid-fire cheat sheet ordered by their gaps first, then remaining core topics
    ordered_tids = [t["topicId"] for t in weak_or_missing] + [
        tid for tid in ("6", "3", "5", "9", "4", "7", "8", "2", "1") if tid not in {t["topicId"] for t in weak_or_missing}
    ]
    cheat_sheet = []
    for tid in ordered_tids[:6]:
        tm = topics_by_id.get(tid, {})
        mr = TOPIC_MUST_REMEMBER.get(tid, {})
        cheat_sheet.append({
            "topic": f"T{tid} · {tm.get('title', '')}",
            "formula": mr.get("formula", ""),
            "trap": mr.get("trap", ""),
        })

    # Pick up to 5 targeted drill question IDs (their exact revisit Qs first, then unattempted past-exam Qs in their gap topics)
    drill_ids: list[str] = []
    for q in all_revisit_qs:
        if q["id"] not in drill_ids:
            drill_ids.append(q["id"])
        if len(drill_ids) >= 3:
            break
    for t in weak_or_missing:
        for q in t["unattemptedSample"]:
            if q["id"] not in drill_ids and q["id"] not in all_done_ids:
                drill_ids.append(q["id"])
                break
        if len(drill_ids) >= 5:
            break

    topics_covered = sum(1 for t in topic_stats.values() if t["done"] > 0)
    nick = user.get("nickname") or "Student"
    overall_acc = int(user.get("accuracy") or 0)

    if econ_done_total >= 120:
        headline = f"Final polish for {nick} — lock in the last gaps for an A"
        subtitle = f"You already crushed {econ_done_total} {exam_code} questions across {topics_covered}/9 topics. Here are your exact remaining traps & full-mark written blueprints."
    elif econ_done_total >= 25:
        headline = f"Last-hour gap check for {nick} — highest-ROI fixes first"
        subtitle = f"Based on your {econ_done_total} completed {exam_code} questions ({topics_covered}/9 topics touched), focus on these exact missing topics & model answers before walking in."
    elif econ_done_total > 0:
        headline = f"Rapid exam briefing for {nick} — core topics & full-mark answers"
        subtitle = f"You started {econ_done_total} {exam_code} questions ({topics_covered}/9 topics). Read these high-yield formulas and full-mark blueprints to maximize Part 1 & Part 2 points."
    else:
        headline = f"Pre-exam survival briefing for {nick} — top {exam_code} formulas & model answers"
        subtitle = f"No completed {exam_code} runs synced yet, so we built a high-yield BI Oslo briefing with the exact full-mark answers and exam traps that appear every semester."

    return {
        "version": 1,
        "nickname": nick,
        "courseId": course_id,
        "examCode": exam_code,
        "examLabel": "EXC 3420 · Economics I (BI Oslo)",
        "headline": headline,
        "subtitle": subtitle,
        "generatedAtIso": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "stats": {
            "econDone": econ_done_total,
            "econRevisit": econ_revisit_total,
            "topicsCovered": topics_covered,
            "topicsTotal": len(topics_by_id),
            "overallAccuracy": overall_acc,
            "totalDoneAllCourses": int(user.get("completed") or 0),
        },
        "gaps": gaps_out,
        "solidTopics": [f"T{t['number']} {t['title']} ({t['done']})" for t in solid_topics],
        "modelAnswers": model_answers,
        "cheatSheet": cheat_sheet,
        "drillQuestionIds": drill_ids,
        "refFile": "EXC3420-Obsidian/EXC3420 - Economics I.md",
    }


def sql_quote(val: str) -> str:
    return "'" + str(val).replace("'", "''") + "'"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--course", default="econ-2522")
    ap.add_argument("--exam-code", default="EXC 3420")
    ap.add_argument("--hours", type=int, default=24)
    ap.add_argument("--publish", action="store_true", help="Write generated briefings to remote D1 exam_briefings")
    ap.add_argument("--batch-id", default="exc3420-2026-12-08-preexam")
    args = ap.parse_args()

    _, topics_by_id, qs_by_topic = load_bank(BANK_PATH)
    qs_by_id = {q["id"]: q for tlist in qs_by_topic.values() for q in tlist}

    now_ms = int(time.time() * 1000)
    cutoff_ms = now_ms - args.hours * 3600 * 1000
    expires_ms = now_ms + 18 * 3600 * 1000  # valid through today evening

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
    """)

    print(f"Found {len(users)} users active in the last {args.hours}h.")

    # Fetch backups in batches of 5 to keep D1 JSON output compact & fast
    backups_by_id: dict[str, dict] = {}
    uid_list = [u["id"] for u in users]
    for i in range(0, len(uid_list), 4):
        chunk = uid_list[i : i + 4]
        in_clause = ",".join(sql_quote(u) for u in chunk)
        rows = run_d1(f"SELECT profile_id, payload FROM study_backups WHERE profile_id IN ({in_clause});")
        for r in rows:
            try:
                backups_by_id[r["profile_id"]] = json.loads(r["payload"])
            except Exception:
                backups_by_id[r["profile_id"]] = {}

    sql_statements = []
    summary = []
    for u in users:
        uid = u["id"]
        nick = u["nickname"]
        school = (u.get("school") or "").strip()
        payload = backups_by_id.get(uid, {})

        # Skip non-BI users who have ZERO econ-2522 records (e.g. UiA user not taking BI EXC 3420)
        recs = ((payload.get("progress") or {}).get("records") or {}) if isinstance(payload, dict) else {}
        has_econ = any(str(k).startswith("econ-2522:") for k in recs)
        if school and "bi" not in school.lower() and not has_econ:
            print(f"  SKIP {nick} (school={school}, no EXC 3420 activity)")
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
        top_gaps = ", ".join(f"T{g['number']}({g['gapKind']})" for g in briefing["gaps"][:3])
        summary.append(
            f"  OK {nick:18s} | econDone={briefing['stats']['econDone']:3d} | rev={briefing['stats']['econRevisit']:2d} | cov={briefing['stats']['topicsCovered']}/9 | topGaps={top_gaps}"
        )

    for line in summary:
        print(line)
    print(f"Generated {len(sql_statements)} tailored EXC 3420 briefings.")

    if args.publish and sql_statements:
        with tempfile.NamedTemporaryFile("w", suffix=".sql", delete=False, encoding="utf-8") as tf:
            tf.write("\n".join(sql_statements) + "\n")
            sql_file = Path(tf.name)
        try:
            cmd = [
                "npx", "wrangler", "d1", "execute", "study-os-community",
                "--remote", "--yes", "--file", str(sql_file),
            ]
            res = subprocess.run(cmd, cwd=str(COMMUNITY_DIR), capture_output=True, text=True, check=True)
            print("Published all briefings to remote D1 exam_briefings successfully!")
            if res.stdout:
                print(res.stdout[-400:])
        finally:
            sql_file.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
