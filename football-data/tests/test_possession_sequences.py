from __future__ import annotations

import sys
from pathlib import Path


SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))

from build_possession_sequences import build_payload  # noqa: E402


def test_france_spain_goal_sequences_are_distinguished() -> None:
    payload = build_payload(2002449)
    goals = [sequence for sequence in payload["sequences"] if sequence["isGoal"]]
    assert len(goals) == 2

    penalty = next(sequence for sequence in goals if sequence["terminalPlayer"] == "Mikel Oyarzabal")
    open_play = next(sequence for sequence in goals if sequence["terminalPlayer"] == "Pedro Porro")
    assert penalty["attackType"] == "Penalty"
    assert open_play["attackType"] == "Established build-up"
    assert open_play["passCount"] >= 10
    assert open_play["durationSeconds"] >= 40


def test_sequence_actions_are_ordered_and_carries_are_conservative() -> None:
    payload = build_payload(2002449)
    for sequence in payload["sequences"]:
        elapsed = [action["elapsedMinute"] for action in sequence["actions"]]
        assert elapsed == sorted(elapsed)
        for action in sequence["actions"]:
            if action["kind"] == "carry":
                assert action["inferred"] is True
                assert action["confidence"] == "moderate"
                assert 3 <= action["distanceMetres"] <= 35


def test_sequence_coordinates_fit_pitch() -> None:
    payload = build_payload(2002449)
    for sequence in payload["sequences"]:
        for action in sequence["actions"]:
            for key in ("x", "y", "endX", "endY"):
                assert 0 <= action[key] <= 100
