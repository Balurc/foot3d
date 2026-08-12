from __future__ import annotations

import argparse
import json
import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from scipy.interpolate import RegularGridInterpolator


ROOT = Path(__file__).resolve().parents[1]
COMBINED_DIR = ROOT / "whoscored" / "combined"
MODEL_PATH = ROOT / "models" / "open_xt_12x8_v1.json"
DEFAULT_OUTPUT = ROOT.parent / "visualizations" / "france-spain-3d-pressure" / "data" / "match-pressure.json"

PLAYING_PERIODS = {1, 2, 3, 4}
SET_PIECE_SATISFIERS = {31, 34, 212}
FLAG_QUALIFIERS = {"BigChance", "CornerTaken", "KeyPass"}

PLAYER_ASSET_ALIASES = {
    "aurelientchouameni": "tchouameni",
    "alexbaena": "baena",
    "desiredoue": "doue",
    "fabianruiz": "ruiz",
    "juleskounde": "kounde",
    "kylianmbappe": "kylian-mbappe",
    "manukone": "kone",
    "marcosllorente": "llorente",
    "maxencelacroix": "lacroix",
    "michaelolise": "olise",
    "mikeloyarzabal": "oyarzabal",
    "nicowilliams": "williams",
    "pedroporro": "porro",
    "theohernandez": "theo",
    "unaisimon": "simon",
}

MIN_CARRY_METRES = 3.0
MAX_CARRY_METRES = 60.0
MIN_CARRY_SECONDS = 1.0
MAX_CARRY_SECONDS = 10.0


@dataclass(frozen=True)
class SurfaceConfig:
    time_step_minutes: float = 0.5
    rolling_window_minutes: float = 4.5
    temporal_half_life_minutes: float = 1.35
    spatial_sigma_x: float = 7.5
    spatial_sigma_y: float = 9.5
    reference_grid_x: int = 15
    reference_grid_y: int = 11
    percentile_reference: float = 99.0


def contains_set_piece(value: object) -> bool:
    if not isinstance(value, (list, tuple, set, np.ndarray)):
        return False
    return bool(SET_PIECE_SATISFIERS.intersection(int(item) for item in value))


def load_match(match_id: int) -> tuple[pd.Series, pd.DataFrame, pd.DataFrame]:
    matches = pd.read_parquet(COMBINED_DIR / "matches.parquet")
    match_rows = matches.loc[matches["match_id"].eq(match_id)]
    if len(match_rows) != 1:
        raise ValueError(f"Expected one match row for {match_id}, found {len(match_rows)}")

    events = pd.read_parquet(COMBINED_DIR / "events.parquet")
    events = events.loc[events["match_id"].eq(match_id)].copy()
    if events.empty:
        raise ValueError(f"No events found for match {match_id}")
    if events.loc[events["eventId"].notna()].duplicated(["teamId", "eventId"]).any():
        raise ValueError(f"Duplicate team/event sequence ids found for match {match_id}")

    qualifiers = pd.read_parquet(COMBINED_DIR / "event_qualifiers.parquet")
    qualifiers = qualifiers.loc[qualifiers["match_id"].eq(match_id)].copy()
    return match_rows.iloc[0], events, qualifiers


def add_qualifier_flags(events: pd.DataFrame, qualifiers: pd.DataFrame) -> pd.DataFrame:
    flag_rows = qualifiers.loc[qualifiers["qualifier_type"].isin(FLAG_QUALIFIERS)].copy()
    if flag_rows.empty:
        output = events.copy()
        for flag in FLAG_QUALIFIERS:
            output[flag] = False
        return output

    flags = (
        flag_rows.assign(flag=True)
        .pivot_table(
            index=["event_id", "event_pk"],
            columns="qualifier_type",
            values="flag",
            aggfunc="max",
            fill_value=False,
        )
        .reset_index()
    )
    output = events.merge(
        flags,
        how="left",
        left_on=["eventId", "id"],
        right_on=["event_id", "event_pk"],
        validate="one_to_one",
    )
    for flag in FLAG_QUALIFIERS:
        if flag not in output:
            output[flag] = False
        output[flag] = output[flag].fillna(False).astype(bool)
    return output


def prepare_events(events: pd.DataFrame, qualifiers: pd.DataFrame) -> pd.DataFrame:
    output = events.loc[events["period_value"].isin(PLAYING_PERIODS)].copy()
    for column in ["id", "eventId", "teamId", "playerId", "x", "y", "endX", "endY", "minute", "expandedMinute", "second"]:
        output[column] = pd.to_numeric(output[column], errors="coerce")
    output["event_seconds"] = output["expandedMinute"].fillna(output["minute"]).fillna(0) * 60 + output["second"].fillna(0)
    output["elapsed_minute"] = output["event_seconds"] / 60
    output["is_success"] = output["outcomeType_displayName"].eq("Successful")
    output["is_shot_bool"] = output["isShot"].fillna(False).astype(bool)
    output["is_goal_bool"] = output["isGoal"].fillna(False).astype(bool)
    output["display_minute"] = output["minute"].fillna(output["expandedMinute"]).fillna(0).astype(int)
    output = add_qualifier_flags(output, qualifiers)
    return output.sort_values(["period_value", "event_seconds", "eventId"], kind="stable").reset_index(drop=True)


def infer_carries(events: pd.DataFrame) -> pd.DataFrame:
    rows: list[dict[str, Any]] = []
    events = events.reset_index(drop=True)
    for index in range(len(events) - 1):
        previous = events.iloc[index]
        if pd.isna(previous["endX"]) or pd.isna(previous["endY"]):
            continue
        if previous["type_displayName"] == "BallTouch":
            continue

        next_index = index + 1
        following = None
        while next_index < len(events):
            candidate = events.iloc[next_index]
            event_type = candidate["type_displayName"]
            outcome = candidate["outcomeType_displayName"]
            same_team = candidate["teamId"] == previous["teamId"]
            if event_type == "TakeOn" or event_type == "Foul":
                next_index += 1
                continue
            if not same_team and event_type == "Challenge" and outcome == "Unsuccessful":
                next_index += 1
                continue
            following = candidate
            break

        if following is None or following["teamId"] != previous["teamId"]:
            continue
        if following["period_value"] != previous["period_value"]:
            continue
        if pd.isna(following["x"]) or pd.isna(following["y"]):
            continue

        dx_metres = 105 * (float(following["x"]) - float(previous["endX"])) / 100
        dy_metres = 68 * (float(following["y"]) - float(previous["endY"])) / 100
        distance_metres = float(np.hypot(dx_metres, dy_metres))
        duration_seconds = float(following["event_seconds"] - previous["event_seconds"])
        if not (MIN_CARRY_METRES <= distance_metres <= MAX_CARRY_METRES):
            continue
        if not (MIN_CARRY_SECONDS <= duration_seconds < MAX_CARRY_SECONDS):
            continue

        rows.append(
            {
                "id": float(previous["id"]) + 0.5,
                "eventId": float(previous["eventId"]) + 0.5,
                "teamId": int(following["teamId"]),
                "team_name": following["team_name"],
                "playerId": following["playerId"],
                "player_name": following["player_name"],
                "period_value": int(following["period_value"]),
                "event_seconds": (float(previous["event_seconds"]) + float(following["event_seconds"])) / 2,
                "elapsed_minute": (float(previous["elapsed_minute"]) + float(following["elapsed_minute"])) / 2,
                "display_minute": int(following["display_minute"]),
                "type_displayName": "Carry",
                "x": float(previous["endX"]),
                "y": float(previous["endY"]),
                "endX": float(following["x"]),
                "endY": float(following["y"]),
                "KeyPass": False,
                "BigChance": False,
                "is_goal_bool": False,
            }
        )
    return pd.DataFrame(rows)


def expected_threat_interpolator() -> RegularGridInterpolator:
    grid = np.asarray(json.loads(MODEL_PATH.read_text(encoding="utf-8")), dtype=float)
    if grid.shape != (8, 12):
        raise ValueError(f"Expected an 8x12 xT grid, found {grid.shape}")
    x_centres = (np.arange(12) + 0.5) * (100 / 12)
    y_centres = (np.arange(8) + 0.5) * (100 / 8)
    return RegularGridInterpolator((y_centres, x_centres), grid, method="linear", bounds_error=False, fill_value=None)


def add_expected_threat(movements: pd.DataFrame) -> pd.DataFrame:
    if movements.empty:
        output = movements.copy()
        output["xT_positive"] = pd.Series(dtype=float)
        return output
    interpolator = expected_threat_interpolator()
    start = np.column_stack([100 - movements["y"].to_numpy(), movements["x"].to_numpy()])
    end = np.column_stack([100 - movements["endY"].to_numpy(), movements["endX"].to_numpy()])
    output = movements.copy()
    output["xT_start"] = interpolator(start)
    output["xT_end"] = interpolator(end)
    output["xT_positive"] = (output["xT_end"] - output["xT_start"]).clip(lower=0)
    return output


def build_pressure_events(events: pd.DataFrame) -> pd.DataFrame:
    passes = events.loc[
        events["type_displayName"].eq("Pass")
        & events["is_success"]
        & events[["x", "y", "endX", "endY"]].notna().all(axis=1)
        & ~events["satisfiedEventsTypes"].apply(contains_set_piece)
    ].copy()
    carries = infer_carries(events)
    movements = pd.concat([passes, carries], ignore_index=True, sort=False)
    movements = add_expected_threat(movements)
    movements["final_third_entry"] = movements["x"].lt(66.67) & movements["endX"].ge(66.67)
    movements["box_entry"] = (
        ~(movements["x"].ge(83) & movements["y"].between(21, 79))
        & movements["endX"].ge(83)
        & movements["endY"].between(21, 79)
    )
    movements["weight"] = (
        movements["xT_positive"] * 18
        + movements["final_third_entry"].astype(float) * 0.25
        + movements["box_entry"].astype(float) * 0.55
        + movements["KeyPass"].fillna(False).astype(float) * 0.60
    )
    movements = movements.loc[movements["weight"].ge(0.08)].copy()
    movements["category"] = np.select(
        [movements["KeyPass"].fillna(False), movements["box_entry"], movements["final_third_entry"], movements["type_displayName"].eq("Carry")],
        ["Key pass", "Box entry", "Final-third entry", "Progressive carry"],
        default="Progressive pass",
    )
    movements["channel"] = movements["endY"].clip(0, 100)
    movements["is_shot_event"] = False
    movements["is_box_entry"] = movements["box_entry"]
    movements["is_high_regain"] = False

    shots = events.loc[events["is_shot_bool"]].copy()
    shots["weight"] = 1.20 + shots["BigChance"].astype(float) * 1.10 + shots["is_goal_bool"].astype(float) * 1.30
    shots["category"] = np.select(
        [shots["is_goal_bool"], shots["BigChance"]],
        ["Goal", "Big chance"],
        default="Shot",
    )
    shots["channel"] = shots["y"].clip(0, 100)
    shots["is_shot_event"] = True
    shots["is_box_entry"] = False
    shots["is_high_regain"] = False

    recoveries = events.loc[events["type_displayName"].isin(["BallRecovery", "Interception", "Tackle"]) & events["x"].ge(60)].copy()
    recoveries["weight"] = 0.35 + (recoveries["x"] - 60).clip(0, 40) / 100
    recoveries["category"] = "High regain"
    recoveries["channel"] = recoveries["y"].clip(0, 100)
    recoveries["is_shot_event"] = False
    recoveries["is_box_entry"] = False
    recoveries["is_high_regain"] = True

    take_ons = events.loc[
        events["type_displayName"].eq("TakeOn") & events["is_success"] & events["x"].ge(55)
    ].copy()
    take_ons["weight"] = 0.35
    take_ons["category"] = "Take-on"
    take_ons["channel"] = take_ons["y"].clip(0, 100)
    take_ons["is_shot_event"] = False
    take_ons["is_box_entry"] = False
    take_ons["is_high_regain"] = False

    columns = [
        "id", "teamId", "team_name", "playerId", "player_name", "period_value", "elapsed_minute",
        "display_minute", "x", "y", "endX", "endY", "channel", "category", "weight", "is_goal_bool",
        "is_shot_event", "is_box_entry", "is_high_regain",
    ]
    output = pd.concat(
        [movements.reindex(columns=columns), shots.reindex(columns=columns), recoveries.reindex(columns=columns), take_ons.reindex(columns=columns)],
        ignore_index=True,
    )
    output["player_name"] = output["player_name"].fillna("Unknown player")
    return output.sort_values(["elapsed_minute", "weight"], ascending=[True, False], kind="stable").reset_index(drop=True)


def causal_pressure_timeline(
    pressure_events: pd.DataFrame,
    team: str,
    times: np.ndarray,
    config: SurfaceConfig,
) -> np.ndarray:
    team_events = pressure_events.loc[pressure_events["team_name"].eq(team)]
    pressure = np.zeros(len(times), dtype=float)
    for row in team_events.itertuples(index=False):
        delta = times - float(row.elapsed_minute)
        active = (delta >= 0) & (delta <= config.rolling_window_minutes)
        decay = np.zeros_like(times, dtype=float)
        decay[active] = np.power(0.5, delta[active] / config.temporal_half_life_minutes)
        pressure += float(row.weight) * decay
    return pressure


def team_fixed_coordinates(team: str, x: float, y: float) -> tuple[float, float]:
    """Keep France on the left and Spain on the right throughout playback."""
    if team == "Spain":
        return 100 - x, 100 - y
    return x, y


def normalized_name(value: str) -> str:
    ascii_value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]", "", ascii_value.lower())


def player_asset_path(team: str, player: str) -> str:
    key = normalized_name(player)
    filename = PLAYER_ASSET_ALIASES.get(key, normalized_name(player.split()[-1]))
    return f"./assets/players/{team.lower()}/{filename}.png"


def event_path_samples(row: pd.Series, sample_count: int = 5) -> list[tuple[float, float]]:
    start_x, start_y = team_fixed_coordinates(str(row["team_name"]), float(row["x"]), float(row["y"]))
    if pd.isna(row["endX"]) or pd.isna(row["endY"]):
        return [(start_x, start_y)]
    end_x, end_y = team_fixed_coordinates(str(row["team_name"]), float(row["endX"]), float(row["endY"]))
    return [
        (float(x), float(y))
        for x, y in zip(
            np.linspace(start_x, end_x, sample_count),
            np.linspace(start_y, end_y, sample_count),
            strict=True,
        )
    ]


def spatial_pressure_reference(
    pressure_events: pd.DataFrame,
    times: np.ndarray,
    config: SurfaceConfig,
) -> float:
    grid_x = np.linspace(0, 100, config.reference_grid_x)
    grid_y = np.linspace(0, 100, config.reference_grid_y)
    xx, yy = np.meshgrid(grid_x, grid_y)
    samples: list[np.ndarray] = []
    for time in times:
        active = pressure_events.loc[
            pressure_events["elapsed_minute"].le(time)
            & pressure_events["elapsed_minute"].ge(time - config.rolling_window_minutes)
        ]
        field = np.zeros_like(xx, dtype=float)
        for _, row in active.iterrows():
            delta = time - float(row["elapsed_minute"])
            temporal_weight = np.power(0.5, delta / config.temporal_half_life_minutes)
            path = event_path_samples(row)
            sample_weight = float(row["weight"]) * temporal_weight / len(path)
            for sample_x, sample_y in path:
                field += sample_weight * np.exp(
                    -0.5
                    * (
                        ((xx - sample_x) / config.spatial_sigma_x) ** 2
                        + ((yy - sample_y) / config.spatial_sigma_y) ** 2
                    )
                )
        if np.any(field > 0):
            samples.append(field[field > 0])
    if not samples:
        return 1.0
    return max(float(np.percentile(np.concatenate(samples), config.percentile_reference)), 1e-9)


def display_event(row: pd.Series) -> dict[str, Any]:
    minute = int(row["display_minute"])
    start_x, start_y = team_fixed_coordinates(str(row["team_name"]), float(row["x"]), float(row["y"]))
    has_end = pd.notna(row["endX"]) and pd.notna(row["endY"])
    end_x, end_y = (
        team_fixed_coordinates(str(row["team_name"]), float(row["endX"]), float(row["endY"]))
        if has_end
        else (start_x, start_y)
    )
    return {
        "id": str(row["id"]),
        "team": row["team_name"],
        "player": row["player_name"],
        "playerAsset": player_asset_path(str(row["team_name"]), str(row["player_name"])),
        "elapsedMinute": round(float(row["elapsed_minute"]), 3),
        "displayMinute": f"{minute}'",
        "period": int(row["period_value"]),
        "channel": round(float(row["channel"]), 2),
        "x": round(start_x, 2),
        "y": round(start_y, 2),
        "endX": round(end_x, 2),
        "endY": round(end_y, 2),
        "hasMovement": bool(has_end),
        "category": row["category"],
        "weight": round(float(row["weight"]), 3),
        "isGoal": bool(row["is_goal_bool"]),
    }


def timeline_events(events: pd.DataFrame) -> dict[str, list[dict[str, Any]]]:
    cards = []
    for row in events.loc[events["type_displayName"].eq("Card")].itertuples(index=False):
        cards.append(
            {
                "team": row.team_name,
                "player": row.player_name,
                "playerAsset": player_asset_path(str(row.team_name), str(row.player_name)),
                "elapsedMinute": round(float(row.elapsed_minute), 3),
                "displayMinute": f"{int(row.display_minute)}'",
                "cardType": row.cardType_displayName if isinstance(row.cardType_displayName, str) else "Yellow",
            }
        )

    substitutions = []
    substitution_rows = events.loc[
        events["type_displayName"].isin(["SubstitutionOff", "SubstitutionOn"])
    ].copy()
    for (team, elapsed_minute), group in substitution_rows.groupby(["team_name", "elapsed_minute"], sort=True):
        players_off = group.loc[group["type_displayName"].eq("SubstitutionOff"), "player_name"].tolist()
        players_on = group.loc[group["type_displayName"].eq("SubstitutionOn"), "player_name"].tolist()
        pair_count = max(len(players_off), len(players_on))
        display_minute = int(group["display_minute"].iloc[0])
        for index in range(pair_count):
            player_off = players_off[index] if index < len(players_off) else None
            player_on = players_on[index] if index < len(players_on) else None
            substitutions.append(
                {
                    "team": team,
                    "elapsedMinute": round(float(elapsed_minute), 3),
                    "displayMinute": f"{display_minute}'",
                    "playerOff": player_off,
                    "playerOn": player_on,
                    "playerOffAsset": player_asset_path(str(team), str(player_off)) if player_off else None,
                    "playerOnAsset": player_asset_path(str(team), str(player_on)) if player_on else None,
                }
            )
    return {"cards": cards, "substitutions": substitutions}


def full_time_summary(events: pd.DataFrame, pressure_events: pd.DataFrame, teams: list[str]) -> dict[str, dict[str, Any]]:
    summary: dict[str, dict[str, Any]] = {}
    for team in teams:
        team_events = events.loc[events["team_name"].eq(team)]
        shots = team_events.loc[team_events["is_shot_bool"]]
        passes = team_events.loc[team_events["type_displayName"].eq("Pass")]
        touches_in_box = team_events.loc[
            team_events["isTouch"].fillna(False).astype(bool)
            & team_events["x"].ge(83)
            & team_events["y"].between(21, 79)
        ]
        team_pressure_events = pressure_events.loc[pressure_events["team_name"].eq(team)]
        pass_completion = 100 * passes["is_success"].mean() if len(passes) else 0
        summary[team] = {
            "shots": int(len(shots)),
            "shotsOnTarget": int(shots["type_displayName"].isin(["Goal", "SavedShot"]).sum()),
            "bigChances": int(shots["BigChance"].sum()),
            "passCompletion": round(float(pass_completion)),
            "boxEntries": int(team_pressure_events["is_box_entry"].sum()),
            "touchesInOppositionBox": int(len(touches_in_box)),
        }
    return summary


def build_payload(match_id: int, config: SurfaceConfig | None = None) -> dict[str, Any]:
    config = config or SurfaceConfig()
    match, raw_events, qualifiers = load_match(match_id)
    events = prepare_events(raw_events, qualifiers)
    pressure_events = build_pressure_events(events)
    teams = [str(match["home_team"]), str(match["away_team"])]

    max_minute = float(np.ceil(events["elapsed_minute"].max() / 5) * 5)
    times = np.arange(0, max_minute + config.time_step_minutes / 2, config.time_step_minutes)
    raw_timelines = {
        team: causal_pressure_timeline(pressure_events, team, times, config)
        for team in teams
    }
    all_values = np.concatenate([timeline.ravel() for timeline in raw_timelines.values()])
    positive_values = all_values[all_values > 0]
    reference = float(np.percentile(positive_values, config.percentile_reference)) if len(positive_values) else 1.0
    reference = max(reference, 1e-9)

    timelines = {
        team: np.round(100 * np.sqrt(timeline / reference), 2).tolist()
        for team, timeline in raw_timelines.items()
    }
    spatial_reference = spatial_pressure_reference(pressure_events, times, config)
    team_summary: dict[str, Any] = {}
    for team in teams:
        team_events = pressure_events.loc[pressure_events["team_name"].eq(team)]
        team_summary[team] = {
            "pressureEvents": int(len(team_events)),
            "pressurePoints": round(float(team_events["weight"].sum()), 2),
            "shots": int(team_events["is_shot_event"].sum()),
            "boxEntries": int(team_events["is_box_entry"].sum()),
            "highRegains": int(team_events["is_high_regain"].sum()),
        }

    goals = pressure_events.loc[pressure_events["is_goal_bool"]].apply(display_event, axis=1).tolist()
    match_timeline_events = timeline_events(events)
    match_summary = full_time_summary(events, pressure_events, teams)
    period_timing = {}
    for period, period_events in events.groupby("period_value"):
        period_timing[str(int(period))] = {
            "elapsedStart": round(float(period_events["elapsed_minute"].min()), 3),
            "elapsedEnd": round(float(period_events["elapsed_minute"].max()), 3),
            "displayStart": int(period_events["display_minute"].min()),
            "displayEnd": int(period_events["display_minute"].max()),
        }
    return {
        "generatedAtUtc": datetime.now(timezone.utc).isoformat(),
        "source": "WhoScored event data",
        "match": {
            "id": match_id,
            "competition": "World Cup 2026",
            "stage": "Semi-final",
            "date": str(match["start_date"])[:10],
            "venue": match["venue_name"],
            "homeTeam": teams[0],
            "awayTeam": teams[1],
            "homeScore": int(match["home_score"]),
            "awayScore": int(match["away_score"]),
            "teamLogos": {
                teams[0]: f"./assets/teams/{teams[0].lower()}.png",
                teams[1]: f"./assets/teams/{teams[1].lower()}.png",
            },
            "maxElapsedMinute": max_minute,
            "periodTiming": period_timing,
        },
        "timeline": {
            "times": np.round(times, 2).tolist(),
            "teams": timelines,
            "normalizationReference": round(reference, 5),
        },
        "surface": {
            "normalizationReference": round(spatial_reference, 5),
            "pitchOrientation": "France left-to-right; Spain right-to-left, fixed for the full match",
        },
        "events": [display_event(row) for _, row in pressure_events.iterrows()],
        "goals": goals,
        "timelineEvents": match_timeline_events,
        "fullTimeSummary": match_summary,
        "teamSummary": team_summary,
        "method": {
            "name": "Event pressure index",
            "description": "A recent-event pressure field built from positive open-play threat, final-third and box entries, key passes, shots, high regains and advanced take-ons. Height is combined pressure; colour and the ivory frontier show which team has the stronger recent signal by channel. This is not tracking-based pitch control or possession probability.",
            "rollingWindowMinutes": config.rolling_window_minutes,
            "temporalHalfLifeMinutes": config.temporal_half_life_minutes,
            "spatialSigmaX": config.spatial_sigma_x,
            "spatialSigmaY": config.spatial_sigma_y,
            "surfaceReferencePercentile": config.percentile_reference,
            "surfaceTransform": "Square-root height scaling after causal temporal decay and spatial Gaussian smoothing",
            "pitchOrientation": "Team-fixed tactical orientation: France attacks right; Spain attacks left",
            "weights": {
                "positiveOpenPlayXT": "18 points per +1.0 xT",
                "finalThirdEntry": 0.25,
                "boxEntry": 0.55,
                "keyPass": 0.60,
                "shot": 1.20,
                "bigChanceBonus": 1.10,
                "goalBonus": 1.30,
                "highRegain": "0.35 to 0.75 by location",
                "advancedTakeOn": 0.35,
            },
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build event-pressure terrain data for a WhoScored match")
    parser.add_argument("--match-id", type=int, default=2002449)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    payload = build_payload(args.match_id)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"Wrote {args.output} with {len(payload['events'])} pressure events "
        f"for {payload['match']['homeTeam']}–{payload['match']['awayTeam']}"
    )


if __name__ == "__main__":
    main()
