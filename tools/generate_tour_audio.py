#!/usr/bin/env python3
"""Generate studio-quality Gemini 4 TTS voiceover MP3s for the Study-OS Interactive Walkthrough.

Calls the deployed Study-OS Community Worker `POST /ai/tts` (backed by Google's flagship
`gemini-4-live` native audio model over WebSocket, with automatic Gemini 3.8/3.1 TTS fallback),
applies broadcast loudness normalization (-16 LUFS) and dead-silence trimming via ffmpeg,
and writes compact MP3 clips + manifest.json to `app/public/audio/tour/{en,nb}/step-<id>.mp3`.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
AUDIO_ROOT = ROOT_DIR / "app" / "public" / "audio" / "tour"
DEFAULT_API = "https://shadjosef-study-os.shadjosef-study-os.workers.dev"
DEFAULT_MODEL = "gemini-4-live"
DEFAULT_VOICE = "Kore"

# Scripts are carefully timed to match each step's multi-frame zoomy cinema transitions.
TOUR_SCRIPTS: list[dict[str, str]] = [
    {
        "id": "home",
        "en": (
            "Welcome to Study O S — your exam command center. "
            "At the top, your highest-impact study block is queued automatically from your exam dates and memory decay, ready in one click. "
            "Need to jump straight to any topic or past paper? Press Command K anywhere for sub-millisecond search."
        ),
        "nb": (
            "Velkommen til Study O S — kommandosenteret ditt før eksamen. "
            "Øverst ligger den viktigste studieøkten din klar med ett klikk, prioritert etter eksamensdato og repetisjon. "
            "Vil du hoppe rett til et tema eller en tidligere eksamen? Trykk Kommando K når som helst for lynraskt søk."
        ),
    },
    {
        "id": "reference-o",
        "en": (
            "Here is the single biggest speed upgrade in Study O S. "
            "Inside any question or mock exam, press the letter O on your keyboard. "
            "Your course reference sheet expands smoothly side by side — auto-filtered to the exact Needed sections, complete with a visual Chapter Map and arrow-key search. "
            "Then tap keys one through five to answer multiple choice instantly, and press N for Next."
        ),
        "nb": (
            "Her er det største hurtigtrikset i hele Study O S. "
            "Inne i hvilken som helst oppgave eller prøveeksamen trykker du bare bokstaven O på tastaturet. "
            "Da åpnes referansearket side om side — filtrert til akkurat de Nødvendige seksjonene, med visuelt Kapittelkart og piltast-søk. "
            "Bruk tastene én til fem for å svare lynraskt på flervalg, og trykk N for neste oppgave."
        ),
    },
    {
        "id": "timer",
        "en": (
            "Lock into clean fifty or seventy-five minute focus waves from the top bar, paired with warm noise masking. "
            "Every time you finish a wave and take an earned break, Study O S opens a visual Session Debrief — "
            "showing your accuracy ring, Beat A I pace, and wave trend compared directly against your seven-day benchmark."
        ),
        "nb": (
            "Start rene fokusøkter på femti eller syttifem minutter rett fra topplinjen, gjerne med rolig bakgrunnslyd. "
            "Hver gang du tar en opptjent pause, viser Study O S en visuell oppsummering — "
            "med nøyaktighetsring, tempo mot KI-målet og trendkurve rett mot sjudagers-snittet ditt."
        ),
    },
    {
        "id": "exams",
        "en": (
            "In the Exams hub, sit realistic timed WISEflow mock papers in either strict Blind Mode or Guided Practice. "
            "Every course shows permitted exam aids and dictionary rules upfront, tracks your personal best grade on the B I scale, "
            "and lets you click Retry Failed to clear only the red questions you missed."
        ),
        "nb": (
            "I Eksamen-fanen tar du realistiske tidsstyrte WISEflow-prøver i streng Blind-modus eller Øvingsmodus. "
            "Hvert emne viser tillatte hjelpemidler og ordbokregler, lagrer bestenoteringen din på karakterskalaen, "
            "og lar deg klikke Prøv feil på nytt for å rydde opp i kun de røde oppgavene."
        ),
    },
    {
        "id": "notes",
        "en": (
            "The Notes tab holds your complete living reference sheets with crisp math rendering. "
            "Search the outline using up and down arrows plus Enter to jump instantly, toggle inline source citations off for calm reading, "
            "and click any dotted concept link to open a Concept Bridge showing how theories connect across chapters."
        ),
        "nb": (
            "Notatfanen samler komplette, levende referanseark med skarp matematikkvisning. "
            "Bruk piltastene og Enter i søkefeltet for å hoppe direkte til rett seksjon, skru av kildehenvisninger for rolig lesing, "
            "og klikk på stiplede begreper for å se hvordan teoriene henger sammen på tvers av kapitler."
        ),
    },
    {
        "id": "metrics",
        "en": (
            "Your Metrics dashboard keeps every number purely objective — no fluffy check-ins. "
            "Track your Universal Productivity Index, spaced-repetition forgetting curve, twelve-week consistency heatmap, "
            "and topic mastery matrix so you always see which chapters move your exam grade fastest."
        ),
        "nb": (
            "Metrikk-oversikten viser kun objektive tall — ingen unødvendig synsing. "
            "Følg produktivitetsindeksen din, glemmekurven i repetisjonssystemet, tolv-ukers aktivitetskart "
            "og mestringsmatrisen, slik at du alltid ser hvilke kapitler som løfter karakteren raskest."
        ),
    },
    {
        "id": "community",
        "en": (
            "During earned breaks, jump into Community to see who is studying live. "
            "Click Active, Hours, or Accuracy right in the leaderboard header to re-sort instantly, "
            "join Study Together pods with classmates, or share any custom question playlist in one click."
        ),
        "nb": (
            "I opptjente pauser kan du åpne Fellesskap og se hvem som leser akkurat nå. "
            "Klikk på Aktiv, Timer eller Nøyaktighet i topplisten for å sortere direkte, "
            "bli med i lesegrupper med medstudenter, eller del oppgavesett med ett klikk."
        ),
    },
    {
        "id": "tools",
        "en": (
            "Finally, press T anytime for Adamlite A I — giving Socratic hints, handwriting checks from your tablet, and strict written answer audits. "
            "And open Settings to pair the Canvas, TimeEdit, and WISEflow browser extension, or replay this studio walkthrough anytime. "
            "You are all set — let us go crush your next exam."
        ),
        "nb": (
            "Til slutt kan du trykke T når som helst for Adamlite KI — med sokratiske hint, håndskriftsjekk fra nettbrettet og streng vurdering av skriftlige svar. "
            "I Innstillinger kobler du til Canvas-, TimeEdit- og WISEflow-utvidelsen, og kan spille av denne omvisningen igjen når som helst. "
            "Alt er klart — lykke til med neste eksamen!"
        ),
    },
    {
        "id": "feature-pad",
        "en": (
            "Welcome to Study O S Live Pad Studio. "
            "Scan the high-contrast Q R code once — or bookmark study o s dot no slash snap dot html on your iPad or Android tablet for zero-Q R auto-pair. "
            "Write math, accounting, or graphs at one hundred twenty hertz with your stylus; your ink mirrors live onto your computer, "
            "and one tap on Ask Adamlite checks every step and transcribes your working straight into your answer box."
        ),
        "nb": (
            "Velkommen til Study O S Live Pad Studio. "
            "Skann Q R-koden én gang — eller bokmerk study o s punktum no skråstrek snap punktum html på iPad eller Android-nettbrett for automatisk tilkobling uten Q R. "
            "Skriv matte, regnskap eller grafer i hundre og tjue hertz med pennen; håndskriften speiles direkte til PC-en, "
            "og med ett klikk på Spør Adamlite får du sjekket hvert steg og overført utregningen rett inn i svarfeltet."
        ),
    },
    {
        "id": "feature-ref-peek",
        "en": (
            "Here is the fastest way to connect theories while reviewing. "
            "Press O inside any question to open your Reference sheet side by side. "
            "Once you answer, the question prompt tucks neatly beneath the Worked Solution so your Reference gets the full screen. "
            "Click any dotted concept link or Connection chip to slide open the linked chapter right beside your current section — with a clickable breadcrumb trail so you never lose your place."
        ),
        "nb": (
            "Her er den raskeste måten å se sammenhenger i pensum mens du øver. "
            "Trykk O i hvilken som helst oppgave for å åpne Referansearket side om side. "
            "Når du har svart, foldes oppgaveteksten pent ned under løsningsforslaget slik at referansen får hele bredden. "
            "Klikk på et stiplet begrep eller en tilkobling for å åpne det koblede kapittelet rett ved siden av — med klikkbar brødsmulesti så du aldri mister tråden."
        ),
    },
]


def load_admin_token() -> str:
    tok_path = Path.home() / ".config" / "study-os" / "admin-token"
    if not tok_path.is_file():
        raise FileNotFoundError(f"Missing admin token at {tok_path}")
    return tok_path.read_text(encoding="utf-8").strip()


def probe_duration_sec(mp3_path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(mp3_path),
        ],
        text=True,
    ).strip()
    return round(float(out), 2)


def synthesize_one(
    *,
    api_url: str,
    token: str,
    step_id: str,
    lang: str,
    text: str,
    model: str,
    voice: str,
    out_path: Path,
    strict_model: bool = False,
) -> dict:
    payload = json.dumps(
        {
            "text": text,
            "lang": lang,
            "voice": voice,
            "model": model,
            "strictModel": strict_model,
            "bypassCache": True,
        }
    ).encode("utf-8")

    word_count = max(1, len(text.split()))
    min_dur = max(4.0, word_count / 5.2)
    max_dur = max(16.0, word_count / 1.45)

    last_err: Exception | None = None
    used_model = model
    dur = 0.0
    for attempt in range(1, 7):
        try:
            req = urllib.request.Request(
                f"{api_url.rstrip('/')}/ai/tts",
                data=payload,
                method="POST",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Origin": "http://127.0.0.1:8765",
                    "Content-Type": "application/json",
                    "User-Agent": "Mozilla/5.0 StudyOS-Desktop/1.5",
                },
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                wav_bytes = resp.read()
                used_model = resp.headers.get("X-StudyOS-TTS-Model") or model
            if len(wav_bytes) < 2000:
                raise RuntimeError(f"Audio response too small ({len(wav_bytes)} bytes)")
            out_path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(suffix=".wav", delete=True) as tmp:
                tmp.write(wav_bytes)
                tmp.flush()
                subprocess.run(
                    [
                        "ffmpeg",
                        "-y",
                        "-v",
                        "error",
                        "-i",
                        tmp.name,
                        "-af",
                        "silenceremove=start_periods=1:start_duration=0.02:start_threshold=-48dB,"
                        "areverse,silenceremove=start_periods=1:start_duration=0.05:start_threshold=-48dB,areverse,"
                        "loudnorm=I=-16:TP=-1.5:LRA=11",
                        "-ar",
                        "24000",
                        "-ac",
                        "1",
                        "-c:a",
                        "libmp3lame",
                        "-b:a",
                        "64k",
                        str(out_path),
                    ],
                    check=True,
                )
            dur = probe_duration_sec(out_path)
            if dur < min_dur or dur > max_dur:
                raise RuntimeError(
                    f"Clip duration {dur:.2f}s outside expected [{min_dur:.1f}s..{max_dur:.1f}s] for {word_count} words"
                )
            break
        except urllib.error.HTTPError as exc:
            last_err = exc
            if attempt < 6:
                wait_s = 22.0 if exc.code in (429, 502, 503) else 4.0 * attempt
                print(f"    ⏳ {lang}/{step_id} HTTP {exc.code} — cooling {wait_s:.0f}s (attempt {attempt}/6)", flush=True)
                time.sleep(wait_s)
        except Exception as exc:
            last_err = exc
            if attempt < 6:
                time.sleep(4.0 * attempt)
    else:
        raise RuntimeError(f"Failed TTS for {lang}/{step_id}: {last_err}")

    size = out_path.stat().st_size
    return {
        "id": step_id,
        "lang": lang,
        "file": f"{lang}/step-{step_id}.mp3",
        "model": used_model,
        "voice": voice,
        "durationSec": dur,
        "bytes": size,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Generate Gemini TTS tour audio clips")
    ap.add_argument("--api", default=DEFAULT_API)
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--voice", default=DEFAULT_VOICE)
    ap.add_argument("--langs", default="en,nb")
    ap.add_argument("--only", default="", help="Comma-separated step IDs to regenerate")
    ap.add_argument("--workers", type=int, default=1)
    ap.add_argument("--delay", type=float, default=7.0)
    ap.add_argument("--skip-existing", action="store_true")
    ap.add_argument("--strict-model", action="store_true")
    args = ap.parse_args()

    token = load_admin_token()
    langs = [x.strip() for x in args.langs.split(",") if x.strip()]
    only = {x.strip() for x in args.only.split(",") if x.strip()}

    tasks = []
    for item in TOUR_SCRIPTS:
        if only and item["id"] not in only:
            continue
        for lang in langs:
            text = item.get(lang)
            if not text:
                continue
            out_path = AUDIO_ROOT / lang / f"step-{item['id']}.mp3"
            if args.skip_existing and out_path.is_file() and out_path.stat().st_size > 12_000:
                continue
            tasks.append((item["id"], lang, text, out_path))

    results: list[dict] = []
    t0 = time.time()
    if args.workers <= 1:
        for i, (sid, lang, text, out_path) in enumerate(tasks):
            if i > 0 and args.delay > 0:
                time.sleep(args.delay)
            res = synthesize_one(
                api_url=args.api,
                token=token,
                step_id=sid,
                lang=lang,
                text=text,
                model=args.model,
                voice=args.voice,
                out_path=out_path,
                strict_model=args.strict_model,
            )
            results.append(res)
            print(
                f"  ✓ {res['lang']}/step-{res['id']}.mp3 | {res['durationSec']:5.2f}s | "
                f"{res['bytes'] // 1024:3d} KB | {res['model']} ({res['voice']})",
                flush=True,
            )
    else:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
            futs = {
                pool.submit(
                    synthesize_one,
                    api_url=args.api,
                    token=token,
                    step_id=sid,
                    lang=lang,
                    text=text,
                    model=args.model,
                    voice=args.voice,
                    out_path=out_path,
                ): (sid, lang)
                for sid, lang, text, out_path in tasks
            }
            for fut in concurrent.futures.as_completed(futs):
                res = fut.result()
                results.append(res)
                print(
                    f"  ✓ {res['lang']}/step-{res['id']}.mp3 | {res['durationSec']:5.2f}s | "
                    f"{res['bytes'] // 1024:3d} KB | {res['model']} ({res['voice']})",
                    flush=True,
                )

    manifest_path = AUDIO_ROOT / "manifest.json"
    existing_clips: dict[str, dict] = {}
    if manifest_path.is_file():
        try:
            old = json.loads(manifest_path.read_text(encoding="utf-8"))
            for c in old.get("clips", []):
                existing_clips[f"{c['lang']}:{c['id']}"] = c
        except Exception:
            pass
    for r in results:
        existing_clips[f"{r['lang']}:{r['id']}"] = r

    order = [s["id"] for s in TOUR_SCRIPTS]
    ordered = sorted(
        existing_clips.values(),
        key=lambda c: (c["lang"], order.index(c["id"]) if c["id"] in order else 99),
    )
    manifest = {
        "engine": "Gemini 4 Live TTS",
        "model": args.model,
        "voice": args.voice,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "totalBytes": sum(int(c.get("bytes", 0)) for c in ordered),
        "clips": ordered,
    }
    AUDIO_ROOT.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"Done! {len(results)} clips synthesized in {time.time() - t0:.1f}s "
        f"(total {manifest['totalBytes'] // 1024} KB). Manifest: {manifest_path}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
