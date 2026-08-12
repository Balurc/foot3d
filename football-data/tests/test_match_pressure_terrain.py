from __future__ import annotations

import importlib.util
from pathlib import Path
import sys

import numpy as np
import pandas as pd
import pytest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "build_match_pressure_terrain.py"
SPEC = importlib.util.spec_from_file_location("build_match_pressure_terrain", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)


def test_causal_timeline_has_no_future_event_leakage() -> None:
    events = pd.DataFrame(
        [{"team_name": "Spain", "elapsed_minute": 42.0, "channel": 75.0, "weight": 2.0}]
    )
    times = np.arange(0, 91, 1.0)

    pressure = MODULE.causal_pressure_timeline(events, "Spain", times, MODULE.SurfaceConfig())

    assert pressure[times < 42].sum() == 0
    assert times[np.argmax(pressure)] == pytest.approx(42.0)
    assert pressure[times > 47].sum() == 0


def test_spain_coordinates_are_rotated_into_team_fixed_orientation() -> None:
    x, y = MODULE.team_fixed_coordinates("Spain", 88.0, 25.0)

    assert x == pytest.approx(12.0)
    assert y == pytest.approx(75.0)


def test_player_asset_path_handles_accents_and_aliases() -> None:
    assert MODULE.player_asset_path("France", "Kylian Mbappé") == "./assets/players/france/kylian-mbappe.png"
    assert MODULE.player_asset_path("Spain", "Fabián Ruiz") == "./assets/players/spain/ruiz.png"


def test_backward_movement_has_no_positive_xt() -> None:
    movements = pd.DataFrame([{"x": 85.0, "y": 50.0, "endX": 25.0, "endY": 50.0}])

    output = MODULE.add_expected_threat(movements)

    assert output.iloc[0]["xT_positive"] == 0


def test_qualifier_flags_are_joined_by_event_primary_key() -> None:
    events = pd.DataFrame([{"id": 10, "eventId": 1}, {"id": 11, "eventId": 2}])
    qualifiers = pd.DataFrame(
        [
            {"event_pk": 10, "event_id": 1, "qualifier_type": "KeyPass"},
            {"event_pk": 10, "event_id": 1, "qualifier_type": "BigChance"},
        ]
    )

    output = MODULE.add_qualifier_flags(events, qualifiers)

    assert bool(output.loc[0, "KeyPass"])
    assert bool(output.loc[0, "BigChance"])
    assert not bool(output.loc[1, "KeyPass"])
