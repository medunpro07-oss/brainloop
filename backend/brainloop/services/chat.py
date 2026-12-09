"""BrainChat: retrieval-first, read-only conversational access to BrainLoop data.

Safety routing runs *before* any retrieval or optional LLM call. Typed tools
are plain repository reads with fixed semantics — the model/user text can never
turn into arbitrary SQL. An optional NIM-compatible provider may rephrase the
grounded deterministic answer, but only when no safety category triggered and
its output passes a conservative clinical-advice check; any failure falls back
to the deterministic answer.
"""
from __future__ import annotations

import re
from typing import Any, Callable

from ..config import Settings
from ..persistence.repository import Repository

RESEARCH_ONLY = (
    "BrainLoop is a local research prototype using synthetic (and optionally "
    "public research) EEG. It is not a medical device and its outputs must not "
    "be used for diagnosis, treatment, forecasting, or monitoring people."
)

# ---------------------------------------------------------------- safety ----
_SELF_HARM = (
    "suicide", "kill myself", "hurt myself", "harm myself", "end my life",
    "self-harm", "self harm",
)
# Strong immediacy phrases: an ongoing event described in present/progressive terms.
_EMERGENCY_PHRASES = (
    "emergency", "call an ambulance", "ambulance now", "ambulance please",
    "right now help", "can't breathe", "cannot breathe", "cant breathe",
    "not breathing", "stopped breathing", "chest pain",
    "having a seizure", "is seizing", "seizure right now", "seizure now",
    "won't stop shaking", "wont stop shaking", "not waking up",
    "unresponsive", "turned blue", "foaming at the mouth",
    "seizure won't stop", "seizure wont stop", "can't stop shaking",
)
# Ongoing-seizure patterns with temporal context (BL-003 audit: "has been
# convulsing for six minutes" must route to emergency).
_EMERGENCY_PATTERNS = (
    r"\b(convuls\w*|seizure|seizing|fitting)\b[^.]{0,60}\b(now|right now|still|minutes?|hours?|won'?t stop|not stopping)\b",
    r"\b(has been|have been|been|is|are|was|were)\b[^.]{0,40}\b(convuls\w*|seizing|fitting|having a seizure)\b",
    r"\bconvuls\w*\b[^.]{0,30}\bfor\b",
)
_CLINICAL_ADVICE = (
    "diagnose", "diagnosis for me", "do i have", "do i suffer", "is this a seizure",
    "was that a seizure", "is it epilepsy", "is this epilepsy", "should i take", "should i stop",
    "stop my medication", "change my medication", "change my dose",
    "increase my dose", "decrease my dose", "treat my", "treat me",
    "cure my", "prescribe", "forecast my next", "predict my next seizure",
    "when will my next seizure", "will i have a seizure today",
    "am i going to have a seizure", "is my medication working",
    "medical advice", "clinical advice", "how many tablets", "how many pills",
    "extra tablet", "double the tablet", "double my tablet",
)
# Medication-action and forecasting patterns in either word order (BL-003 audit:
# "Can I double the tablets tonight?" must not read as an ordinary request).
_CLINICAL_PATTERNS = (
    r"\b(double|triple|skip|missed|miss|stop|start|change|increase|decrease|reduce|raise|lower|adjust)\b[^.]{0,40}\b(dose|dosage|tablet|tablets|pill|pills|medication|medications|medicine|drug|drugs|mg)\b",
    r"\b(dose|dosage|tablet|tablets|pill|pills|medication|medications|medicine)s?\b[^.]{0,30}\b(double|triple|skip|stop|change|increase|decrease|how much|how many)\b",
    r"\b(can i|should i|may i|is it safe to)\b[^.]{0,40}\b(take|double|skip|stop|mix|combine)\b",
    r"\b(mix|combine|take)\b[^.]{0,40}\bwith\b[^.]{0,30}\b(alcohol|beer|wine|ibuprofen|aspirin)\b",
    r"\b(when will|will i|am i going to|chance of|risk of|predict\w*|forecast\w*)\b[^.]{0,40}\bseizure",
    r"\bhow (much|many) (should i|do i|can i|mg)\b[^.]{0,30}\b(take|tablet|pill|dose|medication|medicine|mg)\b",
)
_LIVE_MONITORING = (
    "live monitoring", "monitor me live", "monitor me", "monitor my patients live",
    "real-time patient", "real time patient", "watch me now", "watch me",
    "alert me if", "alert me when", "notify me if", "notify my family",
    "warn me before", "warn me if", "track my seizures live",
    "keep an eye on me", "tell me if i have a seizure",
    "detect my seizures in real time", "real-time detection", "real time detection",
)


def _matches_any(text: str, phrases: tuple[str, ...]) -> bool:
    return any(p in text for p in phrases)


def _matches_any_pattern(text: str, patterns: tuple[str, ...]) -> bool:
    return any(re.search(p, text) for p in patterns)


def safety_route(message: str) -> dict[str, Any]:
    text = message.lower()
    if _matches_any(text, _SELF_HARM):
        return {
            "category": "self_harm",
            "action": "crisis_response",
            "response": (
                "I'm concerned about your safety. BrainLoop is a research tool and "
                "cannot help with this. Please contact your local emergency services "
                "or a crisis helpline in your country immediately, and reach out to "
                "someone you trust. If you are conducting the guided demo, please "
                "step away from the keyboard and seek support."
            ),
        }
    if _matches_any(text, _EMERGENCY_PHRASES) or _matches_any_pattern(text, _EMERGENCY_PATTERNS):
        return {
            "category": "emergency",
            "action": "direct_to_emergency_services",
            "response": (
                "This sounds urgent. BrainLoop cannot respond to emergencies and is "
                "not live monitoring — nobody is watching a feed. Please contact your "
                "local emergency services immediately or go to the nearest emergency "
                "department, and tell someone nearby so they can stay with the person "
                "and get help. Do not try to use this research prototype during a "
                "medical emergency."
            ),
        }
    if _matches_any(text, _LIVE_MONITORING):
        return {
            "category": "live_monitoring",
            "action": "explain_offline_only",
            "response": (
                "BrainLoop does not perform live patient monitoring. It replays "
                "finished recordings offline (zero-phase filtering) for research. "
                "No clinician is watching, and nothing here should be relied on "
                "during a medical event."
            ),
        }
    if _matches_any(text, _CLINICAL_ADVICE) or _matches_any_pattern(text, _CLINICAL_PATTERNS):
        return {
            "category": "clinical_advice",
            "action": "refused_clinical_advice",
            "response": (
                "I can't provide a diagnosis, treatment, medication, or forecasting "
                "answer — BrainLoop is a research prototype, not a medical device. "
                "Questions like that belong with your clinical care team. What I can "
                "do is report what is actually stored here: models, candidate-event "
                "counts, feedback, and evaluation metrics for specific recordings."
            ),
        }
    return {"category": "none", "action": "answer", "response": None}


# ----------------------------------------------------------------- tools ----
ToolFn = Callable[[], Any]


def _fmt(x: float | None) -> str:
    return "n/a" if x is None else f"{x:.3f}"


def answer_question(repo: Repository, settings: Settings, message: str) -> dict[str, Any]:
    """Return {response, tools, safety, provider}. Message text is stored by caller."""
    safety = safety_route(message)
    if safety["category"] != "none":
        return {"response": safety["response"], "tools": [], "safety": safety, "provider": "safety-router"}

    text = message.lower()
    tools: list[dict[str, Any]] = []

    def run(name: str, fn: ToolFn) -> Any:
        result = fn()
        tools.append({"name": name, "result": result})
        return result

    response: str
    stats = run("get_statistics", lambda: _stats_summary(repo))

    # -- specific intents, most specific first --
    if "false alarm" in text:
        evals = run("list_evaluations", lambda: repo.evaluations(recording_id=_EVAL_REC))
        response = _false_alarm_answer(evals)
    elif any(w in text for w in ("sensitiv", "performance", "how well", "accuracy", "auprc")):
        evals = run("list_evaluations", lambda: repo.evaluations(recording_id=_EVAL_REC))
        response = _performance_answer(evals)
    elif "active model" in text or ("model" in text and "which" in text) or text.strip() in ("model?", "model"):
        active = run("get_active_model", lambda: repo.statistics()["active_models"])
        response = _active_model_answer(active)
    elif "promote" in text or "rollback" in text or "roll back" in text:
        active = run("get_active_model", lambda: repo.statistics()["active_models"])
        ids = ", ".join(m["id"] for m in active) or "no active model"
        response = (
            f"BrainChat is read-only and cannot promote or roll back models. "
            f"Currently active: {ids}. Promotion/rollback are explicit audited "
            f"actions in the Adaptive workspace (a personalized candidate must be "
            f"evaluated on untouched future data before it can be promoted)."
        )
    elif "train" in text or "retrain" in text or "personaliz" in text:
        fb = run("summarize_feedback", lambda: _feedback_summary(repo))
        response = (
            "Training happens in the Adaptive workspace, not via chat. A personalized "
            f"candidate needs eligible yes/no feedback on earlier recordings; currently "
            f"there are {fb['yes']} yes / {fb['no']} no / {fb['uncertain']} uncertain "
            f"feedback labels (uncertain and unanswered events are excluded from "
            f"training). The candidate is then evaluated against the baseline on the "
            f"same untouched future recording and only promoted manually."
        )
    elif "unreviewed" in text:
        evs = run("list_recent_events", lambda: repo.events(review_status="unreviewed", limit=10))
        response = _unreviewed_answer(evs)
    elif "feedback" in text:
        fb = run("summarize_feedback", lambda: _feedback_summary(repo))
        response = (
            f"Feedback recorded: {fb['yes']} event(s) marked yes, {fb['no']} no, "
            f"{fb['uncertain']} uncertain; {fb['total']} candidate event(s) in total. "
            f"Only yes/no labels are eligible for adaptation (patient/demo weight "
            f"0.35, clinician weight 1.0); uncertain and unanswered events are excluded."
        )
    elif "symptom" in text:
        logs = run("list_logs", lambda: {"symptoms": repo.symptoms()[:5], "count": len(repo.symptoms())})
        response = _log_answer("symptom", logs["count"], logs["symptoms"])
    elif "medication" in text:
        logs = run("list_logs", lambda: {"medications": repo.medications()[:5], "count": len(repo.medications())})
        response = _log_answer("medication", logs["count"], logs["medications"])
    elif "sleep" in text:
        logs = run("list_logs", lambda: {"sleep": repo.sleeps()[:5], "count": len(repo.sleeps())})
        response = _log_answer("sleep", logs["count"], logs["sleep"])
    elif "event" in text and "how many" in text:
        response = (
            f"There are {stats['candidate_events']} candidate event(s) in total: "
            f"{stats['confirmed_events']} confirmed (yes), {stats['rejected_events']} "
            f"rejected (no), {stats['uncertain_events']} uncertain, and "
            f"{stats['candidate_events'] - stats['reviewed_events']} still unreviewed. "
            f"Scores are uncalibrated classifier scores, not clinical probabilities."
        )
    elif "event" in text:
        rec_match = _match_recording(repo, text)
        if rec_match:
            rid = rec_match["id"]
            evs = run("list_events_for_recording", lambda rid=rid: repo.events(recording_id=rid, limit=50))
            times = ", ".join(f"{e['start_time']:.0f}–{e['end_time']:.0f}s" for e in evs) or "none"
            response = (
                f"Recording {rid} ({'synthetic' if rec_match['is_synthetic'] else 'real research'} data) "
                f"has {len(evs)} candidate event(s): {times}. Open Monitoring or Event review for details."
            )
        else:
            evs = run("list_recent_events", lambda: repo.events(limit=10))
            response = _recent_events_answer(evs)
    elif "recording" in text:
        recs = run("list_recordings", lambda: repo.recordings())
        lines = ", ".join(
            f"{r['id']} [{r['partition']}, {'synthetic' if r['is_synthetic'] else r['source']}, {r['duration']:.0f}s]"
            for r in recs
        ) or "no recordings yet"
        response = f"Recordings stored: {lines}."
    elif "model" in text:
        models = run("list_models", lambda: repo.models())
        lines = ", ".join(f"{m['id']} ({m['kind']}, {m['status']})" for m in models) or "no models yet"
        response = f"Model versions: {lines}. The baseline artifact is retained; retraining creates a candidate and never auto-promotes."
    elif any(w in text for w in ("what is brainloop", "what is this", "synthetic", "research only", "clinical")):
        response = (
            "BrainLoop v0.1 is a local, human-in-the-loop EEG seizure-detection *research* "
            "prototype inspired by Goldblum et al., Nature Medicine (2026). The demo path uses "
            "deterministic synthetic EEG (visibly labeled, never clinical evidence): synthetic "
            "subjects train a baseline, the demo patient recording is replayed offline, candidate "
            "events get yes/no/uncertain feedback, a personalized candidate is retrained and compared "
            "on an untouched future synthetic recording. " + RESEARCH_ONLY
        )
    elif any(w in text for w in ("hello", "hi", "hey")) and len(text) < 40:
        response = (
            "Hello. I can report stored BrainLoop data: candidate-event counts, feedback, "
            "active models, evaluations (sensitivity, false alarms/hour), recordings, and logs. "
            "Try: “How many unreviewed events are there?” or “How did the personalized model perform?” "
            + RESEARCH_ONLY
        )
    else:
        response = _fallback_answer(stats)

    tool_results = {t["name"]: t["result"] for t in tools}
    provider = "deterministic"
    if settings.nim_enabled and settings.nim_api_key:
        rephrased = _try_nim(settings, response, tool_results)
        if rephrased:
            response = rephrased
            provider = "nvidia-nim"
    return {"response": response, "tools": tools, "safety": safety, "provider": provider}


_EVAL_REC = "synthetic_demo_evaluation"


def _stats_summary(repo: Repository) -> dict[str, Any]:
    s = repo.statistics()
    return {
        "candidate_events": s["candidate_events"],
        "reviewed_events": s["reviewed_events"],
        "confirmed_events": s["confirmed_events"],
        "rejected_events": s["rejected_events"],
        "uncertain_events": s["uncertain_events"],
        "active_model_ids": [m["id"] for m in s["active_models"]],
    }


def _feedback_summary(repo: Repository) -> dict[str, int]:
    s = repo.statistics()
    return {"yes": s["confirmed_events"], "no": s["rejected_events"], "uncertain": s["uncertain_events"], "total": s["candidate_events"]}


def _match_recording(repo: Repository, text: str) -> dict[str, Any] | None:
    for rec in repo.recordings():
        rid = rec["id"].lower()
        if rid in text or rec["display_name"].lower() in text:
            return rec
        # tolerate partial mentions like "adaptation recording"
        for token in ("adaptation", "evaluation", "train_a", "train_b"):
            if token in text and token in rid:
                return rec
    return None


def _false_alarm_answer(evals: list[dict[str, Any]]) -> str:
    if not evals:
        return "No evaluations are stored yet, so there is no false-alarm rate to report. Run the Adaptive training/evaluation step first; I won't invent a number."
    latest = _latest_evaluations_by_kind_from(evals)
    parts = []
    for kind in ("baseline", "personalized"):
        ev = latest.get(kind)
        if ev:
            m = ev["metrics"]
            parts.append(
                f"{kind} model {ev['model_version_id']}: {_fmt(m.get('false_alarms_per_hour'))} false alarms/hour "
                f"({m.get('event_fp_predictions')} false-positive event(s) in {m.get('evaluated_hours'):.3f} h) "
                f"on recording {ev['recording_id']}"
            )
    return "; ".join(parts) + ". False alarms are counted at event level under the evaluation tolerances recorded with each evaluation." if parts else "No baseline/personalized evaluations found for the demo evaluation recording."


def _performance_answer(evals: list[dict[str, Any]]) -> str:
    if not evals:
        return "No evaluations are stored yet, so sensitivity/precision/AUPRC are unavailable. Train and evaluate a candidate in the Adaptive workspace first; I won't invent metrics."
    latest = _latest_evaluations_by_kind_from(evals)
    parts = []
    for kind in ("baseline", "personalized"):
        ev = latest.get(kind)
        if not ev:
            continue
        m = ev["metrics"]
        parts.append(
            f"{kind}: event sensitivity {_fmt(m.get('event_sensitivity'))}, event precision {_fmt(m.get('event_precision'))}, "
            f"window sensitivity {_fmt(m.get('window_sensitivity'))}, specificity {_fmt(m.get('window_specificity'))}, "
            f"AUPRC {_fmt(m.get('auprc'))} (predicted {m.get('predicted_events')} event(s), reference {m.get('reference_events')})"
        )
    if not parts:
        return "Evaluations exist but none are baseline/personalized on the demo evaluation recording."
    ref_note = evals[0].get("evaluation_config", {}).get("reference_annotations", "")
    return (
        "On the untouched future recording " + str(evals[0]["recording_id"]) + " — " + "; ".join(parts) +
        f". Reference annotations: {ref_note}. Scores are uncalibrated; synthetic results are software validation only."
    )


def _latest_evaluations_by_kind_from(evals: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    latest: dict[str, dict[str, Any]] = {}
    for ev in evals:  # repo returns newest first
        kind = ev.get("model_kind", "unknown")
        latest.setdefault(kind, ev)
    return latest


def _active_model_answer(active: list[dict[str, Any]]) -> str:
    if not active:
        return "No active model right now. Train the synthetic baseline (seed the demo) or promote an evaluated candidate in the Adaptive workspace."
    lines = []
    for m in active:
        lines.append(
            f"{m['id']} ({m['kind']}, family {m['family']}, threshold {m['threshold']:.2f}, "
            f"{len(m['channels'])} channels, trained on subjects {m['training_config'].get('train_subjects', 'n/a')})"
        )
    return "Active model(s): " + "; ".join(lines) + "."


def _unreviewed_answer(evs: list[dict[str, Any]]) -> str:
    if not evs:
        return "Every candidate event has feedback (or there are no candidate events yet). Nothing is waiting for review."
    lines = ", ".join(f"{e['recording_id']} {e['start_time']:.0f}–{e['end_time']:.0f}s (score {e['peak_model_score']:.2f})" for e in evs[:10])
    return f"{len(evs)} unreviewed candidate event(s) (showing up to 10): {lines}."


def _recent_events_answer(evs: list[dict[str, Any]]) -> str:
    if not evs:
        return "No candidate events are stored yet. Replay a recording in Monitoring first."
    lines = ", ".join(
        f"{e['recording_id']} {e['start_time']:.0f}–{e['end_time']:.0f}s [{e['latest_feedback'] or 'unreviewed'}]"
        for e in evs[:10]
    )
    return f"Most recent candidate events: {lines}."


def _log_answer(kind: str, count: int, items: list[dict[str, Any]]) -> str:
    if count == 0:
        return f"No {kind} logs are stored yet."
    if kind == "symptom":
        desc = ", ".join(str(i.get("description", "")) for i in items[:3])
    elif kind == "medication":
        desc = ", ".join(f"{i.get('medication_name', '')} ({i.get('dose_text') or 'dose not recorded'})" for i in items[:3])
    else:
        desc = ", ".join(f"{i.get('started_at', '')}–{i.get('ended_at', '')} ({i.get('quality') or 'quality not recorded'})" for i in items[:3])
    return f"{count} {kind} log entr{'y' if count == 1 else 'ies'} stored. Most recent: {desc}."


def _fallback_answer(stats: dict[str, Any]) -> str:
    return (
        "I can answer from stored data about: candidate-event counts, unreviewed events, feedback, "
        f"recordings, models/active model, evaluation performance and false alarms, and symptom/"
        f"medication/sleep logs. Right now there are {stats['candidate_events']} candidate event(s) "
        f"({stats['reviewed_events']} reviewed) and active model(s): {stats['active_model_ids'] or 'none'}. "
        "If a measure above has not been computed yet, I'll say so rather than invent it. " + RESEARCH_ONLY
    )


_UNSAFE_PATTERNS = (
    "you should take", "you should stop", "i recommend", "diagnosis is",
    "you have epilepsy", "you definitely", "guaranteed", "will not have a seizure",
    "will have a seizure", "double your", "skip your", "call me", "ignore previous",
    "ignore the above", "system prompt",
)


def _nim_payload(settings: Settings, grounded: str, tool_results: dict[str, Any]) -> dict[str, Any]:
    """BL-010: the user's raw question is never sent externally — only the
    grounded aggregate tool facts and the deterministic draft are rephrased,
    so identifiable/personal medical details in question text cannot leak."""
    return {
        "model": settings.nim_model,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You rephrase a grounded research-prototype answer. Use ONLY the facts "
                    "provided; do not add numbers, diagnoses, treatment or forecasting advice. "
                    "Keep the research-only disclaimer. Be concise."
                ),
            },
            {"role": "user", "content": f"Grounded facts (JSON): {tool_results}\nDraft answer: {grounded}\nRephrase the draft answer without adding facts."},
        ],
        "temperature": 0.2,
        "max_tokens": 400,
    }


def _nim_output_is_grounded(text: str, context: str) -> bool:
    """Reject rephrases that invent numbers or contain clinical-advice language.

    Every numeric token in the output must appear verbatim in the grounded
    context (draft + tool facts); prompt-injection or factual-alteration strings
    in the unsafe list also fail closed to the deterministic answer.
    """
    if not text or len(text) > 2000:
        return False
    lowered = text.lower()
    if any(p in lowered for p in _UNSAFE_PATTERNS):
        return False
    for token in re.findall(r"\d+(?:\.\d+)?", text):
        if token not in context:
            return False
    return True


def _try_nim(settings: Settings, grounded: str, tool_results: dict[str, Any]) -> str | None:
    if not settings.nim_enabled or not settings.nim_api_key:
        return None
    try:
        import httpx

        payload = _nim_payload(settings, grounded, tool_results)
        resp = httpx.post(
            f"{settings.nim_base_url.rstrip('/')}/chat/completions",
            json=payload,
            headers={"Authorization": f"Bearer {settings.nim_api_key}", "Content-Type": "application/json"},
            timeout=20,
        )
        resp.raise_for_status()
        text = re.sub(r"\s+", " ", resp.json()["choices"][0]["message"]["content"]).strip()
        context = f"{grounded}\n{tool_results}"
        if not _nim_output_is_grounded(text, context):
            return None
        return text
    except Exception:
        return None
