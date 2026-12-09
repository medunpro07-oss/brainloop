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
