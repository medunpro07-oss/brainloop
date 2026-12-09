import numpy as np

from brainloop.modeling.events import EventConfig, OnlineEventTracker, event_identity, scores_to_events
from brainloop.modeling.metrics import EvaluationConfig, event_metrics, normalize_reference_events


def test_event_persistence_merge_and_identity():
    starts = np.arange(12, dtype=float)
    ends = starts + 1
    scores = np.asarray([0, 0, .7, .8, .9, .8, .2, .7, .8, .7, 0, 0])
    events = scores_to_events(starts, ends, scores, EventConfig(threshold=.55, minimum_duration_seconds=4, merge_gap_seconds=2))
    assert len(events) == 1
    assert events[0]["start_time"] == 2
    assert events[0]["end_time"] == 10
    assert events[0]["peak_model_score"] == .9
    assert event_identity("r", "m", 2, 10) == event_identity("r", "m", 2, 10)


def test_online_tracker_emits_once_and_flushes():
    tracker = OnlineEventTracker(EventConfig(threshold=.5, minimum_duration_seconds=2, merge_gap_seconds=1), "r", "m")
    assert tracker.update(0, 1, .9) == []
    assert tracker.update(1, 2, .9) == []
    emitted = tracker.update(2, 3, .1, flush=True)
    assert len(emitted) == 1
    assert tracker.update(3, 4, .1, flush=True) == []


def test_event_metric_definitions_and_tolerances():
    config = EvaluationConfig(preictal_tolerance_seconds=2, postictal_tolerance_seconds=3, merge_gap_seconds=90, split_long_events_seconds=300)
    predicted = [{"start_time": 9, "end_time": 12}, {"start_time": 50, "end_time": 52}]
    metrics = event_metrics(predicted, [(10, 15)], duration_seconds=3600, config=config)
    assert metrics["event_sensitivity"] == 1
    assert metrics["event_precision"] == .5
    assert metrics["false_alarms_per_hour"] == 1
    assert normalize_reference_events([(0, 10), (20, 30)], config) == [(0, 30)]


def _streamed(config, starts, ends, scores):
    tracker = OnlineEventTracker(config, "rec", "model")
    out = []
    for start, end, score in zip(starts, ends, scores):
        out.extend(tracker.update(float(start), float(end), float(score)))
    out.extend(tracker.flush())
    return out


def _tuples(events):
    return [(e["start_time"], e["end_time"], e["peak_model_score"], e["detection_time"]) for e in events]


def test_streaming_matches_batch_audit_reproduction_bl002():
    # Audit reproduction: overlapping 2 s windows / 1 s stride. Batch returns one
    # event 0-10; the old streaming tracker emitted BOTH 0-4 and 0-10.
    config = EventConfig(threshold=.55, minimum_duration_seconds=4, merge_gap_seconds=2)
    starts = np.arange(12, dtype=float)
    ends = starts + 2
    scores = np.array([.9, .9, .9, 0, 0, 0, .9, .9, .9, 0, 0, 0])
    batch = scores_to_events(starts, ends, scores, config)
    streamed = _streamed(config, starts, ends, scores)
    assert _tuples(batch) == [(0.0, 10.0, .9, 2.0)]
    assert _tuples(streamed) == _tuples(batch)
    assert len({e["event_key"] for e in streamed}) == 1  # no duplicate identity


def test_streaming_matches_batch_randomized_bl002():
    rng = np.random.default_rng(20261210)
    for _ in range(250):
        n = int(rng.integers(1, 90))
        width = float(rng.choice([1.0, 2.0, 4.0]))
        stride = float(rng.choice([0.5, 1.0, 2.0]))
        starts = np.arange(n) * stride
        ends = starts + width
        scores = rng.random(n).round(3)
        config = EventConfig(
            threshold=float(rng.choice([.3, .55, .8])),
            minimum_duration_seconds=float(rng.choice([0.0, 2.0, 4.0, 8.0])),
            merge_gap_seconds=float(rng.choice([0.0, 1.0, 2.0, 5.0])),
        )
        assert _tuples(_streamed(config, starts, ends, scores)) == _tuples(scores_to_events(starts, ends, scores, config))


def test_streaming_sparse_windows_same_run_bl002():
    # Non-overlapping sparse windows: consecutive above-threshold indices are one
    # batch run even when the time gap exceeds merge_gap (merge_gap links runs,
    # it does not split runs). Regression for a watermark-only fix attempt.
    config = EventConfig(threshold=.55, minimum_duration_seconds=4, merge_gap_seconds=0)
    starts = np.array([0., 2., 4., 6., 8.])
    ends = starts + 1
    scores = np.array([.1, .9, .9, .9, .9])
    streamed = _streamed(config, starts, ends, scores)
    assert _tuples(streamed) == _tuples(scores_to_events(starts, ends, scores, config))
    assert streamed[0]["start_time"] == 2 and streamed[0]["end_time"] == 9


def test_duplicate_aware_and_emission_latency_metrics_bl008():
    config = EvaluationConfig(preictal_tolerance_seconds=2, postictal_tolerance_seconds=3, merge_gap_seconds=90, split_long_events_seconds=300)
    predicted = [
        {"start_time": 11, "end_time": 14, "detection_time": 13},
        {"start_time": 12, "end_time": 15, "detection_time": 14},  # duplicate detection of same reference
        {"start_time": 50, "end_time": 52, "detection_time": 51},
    ]
    metrics = event_metrics(predicted, [(10, 15)], duration_seconds=3600, config=config)
    assert metrics["duplicate_predictions"] == 1
    assert metrics["references_with_multiple_predictions"] == 1
    # Emission latency uses detection_time (13), NOT predicted start (11):
    # 13 - reference onset 10 = 3 s. Onset offset (retrospective) would be 1 s.
    assert metrics["median_emission_latency_seconds"] == 3
    assert metrics["median_onset_offset_seconds"] == 1
    assert metrics["evaluated_seconds"] == 3600
