from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from build_match_pressure_terrain import (
    PLAYING_PERIODS,
    add_qualifier_flags,
    load_match,
    player_asset_path,
)


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT.parent / "visualizations" / "france-spain-3d-pressure" / "data" / "possession-sequences.json"

CONTROL_TYPES = {"BallRecovery", "Claim", "Interception", "KeeperPickup", "KeeperSweeper", "Smother"}
RESTART_SATISFIERS = {31, 34, 212}
SHOT_TYPES = {"Goal", "MissedShots", "SavedShot"}
ADMIN_TYPES = {
    "Card",
    "End",
    "FormationSet",
    "OffsideGiven",
    "OffsideProvoked",
    "Start",
    "SubstitutionOff",
    "SubstitutionOn",
}


def qualifier_names(value: object) -> set[str]:
    if not isinstance(value, (list, tuple, np.ndarray)):
        return set()
    names: set[str] = set()
    for item in value:
        if isinstance(item, dict):
            qualifier_type = item.get("type", {})
            name = qualifier_type.get("displayName") if isinstance(qualifier_type, dict) else None
            if name:
                names.add(str(name))
    return names


def prepare_sequence_events(events: pd.DataFrame, qualifiers: pd.DataFrame) -> pd.DataFrame:
    output = events.loc[events["period_value"].isin(PLAYING_PERIODS)].copy()
    numeric_columns = [
        "id", "eventId", "teamId", "playerId", "x", "y", "endX", "endY",
        "minute", "expandedMinute", "second",
    ]
    for column in numeric_columns:
        output[column] = pd.to_numeric(output[column], errors="coerce")
    output["event_seconds"] = output["expandedMinute"].fillna(output["minute"]).fillna(0) * 60 + output["second"].fillna(0)
    output["elapsed_minute"] = output["event_seconds"] / 60
    output["display_minute"] = output["minute"].fillna(output["expandedMinute"]).fillna(0).astype(int)
    output["is_success"] = output["outcomeType_displayName"].eq("Successful")
    output["is_shot_bool"] = output["type_displayName"].isin(SHOT_TYPES)
    output["is_goal_bool"] = output["type_displayName"].eq("Goal")
    output["qualifier_names"] = output["qualifiers"].apply(qualifier_names)
    output = add_qualifier_flags(output, qualifiers)
    output = output.sort_values(["period_value", "event_seconds", "eventId"], kind="stable").reset_index(drop=True)
    output["source_order"] = np.arange(len(output))
    return output


def is_controlled_action(row: pd.Series) -> bool:
    event_type = str(row["type_displayName"])
    if event_type == "Pass":
        return bool(row["is_success"])
    if event_type in CONTROL_TYPES:
        return bool(row["is_success"])
    if event_type in {"TakeOn", "Tackle"}:
        return bool(row["is_success"])
    return False


def is_restart(row: pd.Series) -> bool:
    satisfiers = row.get("satisfiedEventsTypes")
    if isinstance(satisfiers, (list, tuple, np.ndarray)):
        if RESTART_SATISFIERS.intersection(int(item) for item in satisfiers):
            return True
    names = row.get("qualifier_names", set())
    return bool({"CornerTaken", "FreekickTaken", "Penalty"}.intersection(names))


def find_sequence_start(events: pd.DataFrame, terminal_index: int) -> int:
    terminal = events.iloc[terminal_index]
    team_id = terminal["teamId"]
    period = terminal["period_value"]
    terminal_seconds = float(terminal["event_seconds"])

    for index in range(terminal_index - 1, -1, -1):
        row = events.iloc[index]
        if row["period_value"] != period or terminal_seconds - float(row["event_seconds"]) > 120:
            return index + 1
        if row["teamId"] == team_id and is_restart(row):
            return index
        if row["teamId"] != team_id and is_controlled_action(row):
            return index + 1
    return 0


def trim_sequence_start(sequence: pd.DataFrame, team_id: int) -> pd.DataFrame:
    team_rows = sequence.loc[sequence["teamId"].eq(team_id) & ~sequence["type_displayName"].isin(ADMIN_TYPES)]
    if team_rows.empty:
        return sequence.tail(1)
    first_index = int(team_rows.index[0])
    return sequence.loc[first_index:]


def metres_between(x1: float, y1: float, x2: float, y2: float) -> float:
    return float(np.hypot((x2 - x1) * 1.05, (y2 - y1) * 0.68))


def zone_name(x: float, y: float) -> str:
    if x >= 83 and 21 <= y <= 79:
        return "Penalty area"
    third = "Own third" if x < 33.33 else "Middle third" if x < 66.67 else "Final third"
    channel = "left" if y < 33.33 else "centre" if y < 66.67 else "right"
    return f"{third} · {channel}"


def fixed_point(team: str, x: float, y: float) -> tuple[float, float]:
    # WhoScored normalizes both teams to attack from left to right.
    return x, y


def action_payload(row: pd.Series, order: int) -> dict[str, Any]:
    team = str(row["team_name"])
    x = float(row["x"])
    y = float(row["y"])
    has_end = pd.notna(row["endX"]) and pd.notna(row["endY"])
    end_x = float(row["endX"]) if has_end else x
    end_y = float(row["endY"]) if has_end else y
    fixed_x, fixed_y = fixed_point(team, x, y)
    fixed_end_x, fixed_end_y = fixed_point(team, end_x, end_y)
    event_type = str(row["type_displayName"])
    kind = "goal" if event_type == "Goal" else "shot" if event_type in SHOT_TYPES else event_type.lower()
    return {
        "order": order,
        "kind": kind,
        "eventType": event_type,
        "player": row["player_name"] if isinstance(row["player_name"], str) else "Unknown player",
        "playerId": int(row["playerId"]) if pd.notna(row["playerId"]) else None,
        "playerAsset": player_asset_path(team, str(row["player_name"])),
        "elapsedMinute": round(float(row["elapsed_minute"]), 3),
        "displayMinute": f"{int(row['display_minute'])}'",
        "x": round(fixed_x, 2),
        "y": round(fixed_y, 2),
        "endX": round(fixed_end_x, 2),
        "endY": round(fixed_end_y, 2),
        "successful": bool(row["is_success"]),
        "inferred": False,
    }


def infer_transition_carry(previous: pd.Series, following: pd.Series, team: str, order: int) -> dict[str, Any] | None:
    same_player = previous["playerId"] == following["playerId"] and pd.notna(previous["playerId"])
    received_pass = previous["type_displayName"] == "Pass" and bool(previous["is_success"])
    if not (same_player or received_pass) or pd.isna(following["playerId"]):
        return None
    if pd.isna(previous["endX"]) or pd.isna(previous["endY"]) or pd.isna(following["x"]) or pd.isna(following["y"]):
        return None
    duration = float(following["event_seconds"] - previous["event_seconds"])
    distance = metres_between(float(previous["endX"]), float(previous["endY"]), float(following["x"]), float(following["y"]))
    if not (1 <= duration <= 10 and 3 <= distance <= 35):
        return None
    x, y = fixed_point(team, float(previous["endX"]), float(previous["endY"]))
    end_x, end_y = fixed_point(team, float(following["x"]), float(following["y"]))
    player = following["player_name"] if isinstance(following["player_name"], str) else "Unknown player"
    return {
        "order": order,
        "kind": "carry",
        "eventType": "Inferred carry",
        "player": player,
        "playerId": int(following["playerId"]),
        "playerAsset": player_asset_path(team, player),
        "elapsedMinute": round((float(previous["elapsed_minute"]) + float(following["elapsed_minute"])) / 2, 3),
        "displayMinute": f"{int(following['display_minute'])}'",
        "x": round(x, 2),
        "y": round(y, 2),
        "endX": round(end_x, 2),
        "endY": round(end_y, 2),
        "successful": True,
        "inferred": True,
        "confidence": "moderate",
        "inferenceReason": "same-player actions" if same_player else "pass reception to next action",
        "distanceMetres": round(distance, 1),
    }


def relevant_team_actions(sequence: pd.DataFrame, team_id: int) -> pd.DataFrame:
    allowed = {
        "BallRecovery", "Interception", "Pass", "TakeOn", "Tackle", "BallTouch",
        "BlockedPass", "Clearance", "Foul", "Goal", "MissedShots", "SavedShot",
    }
    rows = sequence.loc[sequence["teamId"].eq(team_id) & sequence["type_displayName"].isin(allowed)].copy()
    movement = rows[["x", "y"]].notna().all(axis=1)
    return rows.loc[movement]


def penalty_attack(events: pd.DataFrame, terminal_index: int) -> tuple[pd.DataFrame, float | None]:
    terminal = events.iloc[terminal_index]
    candidates = events.loc[
        (events.index < terminal_index)
        & events["teamId"].eq(terminal["teamId"])
        & events["type_displayName"].eq("Foul")
        & events["is_success"]
        & events["qualifier_names"].apply(lambda names: "Penalty" in names)
        & events["event_seconds"].ge(float(terminal["event_seconds"]) - 240)
    ]
    if candidates.empty:
        return events.loc[[terminal_index]], None
    foul = candidates.iloc[-1]
    foul_index = int(foul.name)
    start_index = find_sequence_start(events, foul_index)
    sequence = trim_sequence_start(events.loc[start_index:foul_index], int(terminal["teamId"]))
    sequence = pd.concat([sequence, events.loc[[terminal_index]]])
    return sequence, float(terminal["event_seconds"] - foul["event_seconds"])


def attack_type(sequence: pd.DataFrame, actions: pd.DataFrame, terminal: pd.Series) -> str:
    names = terminal["qualifier_names"]
    if "Penalty" in names:
        return "Penalty"
    if any(is_restart(row) for _, row in actions.iterrows()):
        return "Set piece"
    start_x = float(actions.iloc[0]["x"])
    duration = float(terminal["event_seconds"] - actions.iloc[0]["event_seconds"])
    passes = int(actions["type_displayName"].eq("Pass").sum())
    if actions.iloc[0]["type_displayName"] in {"BallRecovery", "Interception", "Tackle"} and start_x >= 66.67:
        return "High-regain attack"
    if start_x < 66.67 and duration <= 15 and passes <= 4 and float(terminal["x"]) >= 75:
        return "Counterattack"
    if start_x < 66.67 and passes >= 5 and duration >= 15:
        return "Established build-up"
    if start_x >= 66.67 and duration >= 8:
        return "Sustained final-third attack"
    return "Open-play attack"


def outcome_name(terminal: pd.Series) -> str:
    return {
        "Goal": "Goal",
        "SavedShot": "Shot saved",
        "MissedShots": "Shot off target",
    }.get(str(terminal["type_displayName"]), str(terminal["type_displayName"]))


def build_shot_sequence(events: pd.DataFrame, terminal_index: int) -> dict[str, Any]:
    terminal = events.iloc[terminal_index]
    team_id = int(terminal["teamId"])
    team = str(terminal["team_name"])
    is_penalty = "Penalty" in terminal["qualifier_names"]
    restart_delay_seconds = None
    if is_penalty:
        sequence, restart_delay_seconds = penalty_attack(events, terminal_index)
    else:
        start_index = find_sequence_start(events, terminal_index)
        sequence = trim_sequence_start(events.loc[start_index:terminal_index], team_id)
    actions_frame = relevant_team_actions(sequence, team_id)
    if actions_frame.empty:
        actions_frame = events.loc[[terminal_index]]

    payload_actions: list[dict[str, Any]] = []
    previous: pd.Series | None = None
    for _, row in actions_frame.iterrows():
        if previous is not None:
            carry = infer_transition_carry(previous, row, team, len(payload_actions) + 1)
            if carry:
                payload_actions.append(carry)
        action = action_payload(row, len(payload_actions) + 1)
        if row["type_displayName"] == "Foul" and "Penalty" in row["qualifier_names"] and bool(row["is_success"]):
            action["kind"] = "penaltywon"
            action["eventType"] = "Penalty won"
        if is_penalty and row.name == terminal_index:
            action["phaseBreak"] = True
        payload_actions.append(action)
        previous = row

    first = actions_frame.iloc[0]
    final = actions_frame.iloc[-1]
    attacking_end = actions_frame.loc[actions_frame["type_displayName"].eq("Foul")].iloc[-1] if is_penalty and actions_frame["type_displayName"].eq("Foul").any() else final
    duration = max(0.0, float(attacking_end["event_seconds"] - first["event_seconds"]))
    players = [name for name in actions_frame["player_name"].dropna().astype(str).drop_duplicates().tolist()]
    successful_passes = actions_frame["type_displayName"].eq("Pass") & actions_frame["is_success"]
    start_x, start_y = float(first["x"]), float(first["y"])
    end_x, end_y = float(final["x"]), float(final["y"])
    return {
        "id": f"{team.lower()}-{int(terminal['id'])}",
        "team": team,
        "teamId": team_id,
        "title": f"{outcome_name(terminal)} · {terminal['player_name']}",
        "terminalPlayer": terminal["player_name"],
        "terminalPlayerAsset": player_asset_path(team, str(terminal["player_name"])),
        "startElapsedMinute": round(float(first["elapsed_minute"]), 3),
        "endElapsedMinute": round(float(final["elapsed_minute"]), 3),
        "attackEndElapsedMinute": round(float(attacking_end["elapsed_minute"]), 3),
        "displayMinute": f"{int(terminal['display_minute'])}'",
        "durationSeconds": round(duration, 1),
        "passCount": int(successful_passes.sum()),
        "playerCount": len(players),
        "players": players,
        "netProgressionMetres": round((end_x - start_x) * 1.05, 1),
        "startZone": zone_name(start_x, start_y),
        "endZone": zone_name(end_x, end_y),
        "attackType": attack_type(sequence, actions_frame, terminal),
        "outcome": outcome_name(terminal),
        "restartDelaySeconds": round(restart_delay_seconds, 1) if restart_delay_seconds is not None else None,
        "phaseNote": "Penalty won, then converted after the stoppage" if is_penalty and restart_delay_seconds is not None else None,
        "isGoal": bool(terminal["is_goal_bool"]),
        "actions": payload_actions,
    }


def build_payload(match_id: int) -> dict[str, Any]:
    match, events, qualifiers = load_match(match_id)
    prepared = prepare_sequence_events(events, qualifiers)
    terminal_indices = prepared.index[prepared["is_shot_bool"]].tolist()
    sequences = [build_shot_sequence(prepared, index) for index in terminal_indices]
    sequences.sort(key=lambda item: (not item["isGoal"], -item["endElapsedMinute"]))
    return {
        "matchId": match_id,
        "match": {
            "homeTeam": match["home_team"],
            "awayTeam": match["away_team"],
            "score": match["score"],
        },
        "method": {
            "version": "1.0",
            "description": "Shot-ending attacking sequences reconstructed from ordered WhoScored events.",
            "carryRule": "Carries are inferred from a completed pass endpoint to the receiver's next action, or between consecutive actions by the same player, over 3–35 metres and 1–10 seconds.",
            "orientation": "Every sequence is shown with the attacking team moving from left to right, matching WhoScored's normalized coordinates.",
            "limitations": "Opponent clearances without controlled possession do not end a sequence. Attack types are transparent rule-based labels, not tracking-derived tactical classifications.",
        },
        "sequences": sequences,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build shot-ending possession sequences for the 3D explorer.")
    parser.add_argument("--match-id", type=int, default=2002449)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    payload = build_payload(args.match_id)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {len(payload['sequences'])} sequences to {args.output}")


if __name__ == "__main__":
    main()
