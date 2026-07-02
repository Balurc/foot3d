from __future__ import annotations

from io import BytesIO
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import streamlit as st
from matplotlib.patches import Arc, Rectangle


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "football-data" / "whoscored" / "combined"
TEAM_NAME = "France"

BACKGROUND = "#151515"
PANEL = "#1F1F1F"
PANEL_2 = "#242424"
INK = "#F5F2EA"
MUTED = "#A9A49A"
LINE = "#DCD6CA"
RED = "#D3132A"
GOLD = "#D7B56D"


st.set_page_config(
    page_title="World Cup 2026 Shot Map",
    page_icon="⚽",
    layout="wide",
    initial_sidebar_state="expanded",
)


def inject_css() -> None:
    st.markdown(
        f"""
        <style>
        :root {{
            --bg: {BACKGROUND};
            --panel: {PANEL};
            --panel-2: {PANEL_2};
            --ink: {INK};
            --muted: {MUTED};
            --line: rgba(245, 242, 234, .16);
            --red: {RED};
            --gold: {GOLD};
        }}

        html, body, [data-testid="stAppViewContainer"], [data-testid="stHeader"] {{
            background: var(--bg);
            color: var(--ink);
        }}

        [data-testid="stSidebar"] {{
            background: #101010;
            border-right: 1px solid var(--line);
        }}

        [data-testid="stToolbar"], [data-testid="stDecoration"] {{
            display: none;
        }}

        button[data-testid="stBaseButton-elementToolbar"] {{
            display: none;
        }}

        [data-testid="stSidebar"] * {{
            color: var(--ink);
        }}

        [data-testid="stSidebar"] [role="radiogroup"] label {{
            border-radius: 6px;
            padding: .45rem .55rem;
            margin-bottom: .25rem;
        }}

        [data-testid="stSidebar"] [role="radiogroup"] label:has(input:checked) {{
            background: rgba(211, 19, 42, .18);
            border: 1px solid rgba(211, 19, 42, .45);
        }}

        .block-container {{
            padding-top: 1.3rem;
            padding-bottom: 2rem;
            max-width: 1480px;
        }}

        .app-kicker {{
            color: var(--gold);
            font-size: .78rem;
            letter-spacing: .14em;
            text-transform: uppercase;
            font-weight: 700;
            margin-bottom: .2rem;
        }}

        .app-title {{
            font-size: clamp(2.1rem, 4vw, 4.2rem);
            line-height: .95;
            font-weight: 850;
            letter-spacing: 0;
            margin: 0;
        }}

        .app-subtitle {{
            color: var(--muted);
            font-size: 1rem;
            margin-top: .6rem;
            max-width: 760px;
        }}

        .metric-rail {{
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 8px;
            padding: 1rem;
        }}

        .metric-label {{
            color: var(--muted);
            font-size: .72rem;
            letter-spacing: .12em;
            text-transform: uppercase;
            font-weight: 700;
            margin-bottom: .05rem;
        }}

        .metric-value {{
            color: var(--ink);
            font-size: 2rem;
            font-weight: 850;
            line-height: 1.0;
            margin-bottom: .85rem;
        }}

        .metric-value.red {{
            color: var(--red);
        }}

        .section-label {{
            color: var(--muted);
            font-size: .78rem;
            letter-spacing: .12em;
            text-transform: uppercase;
            font-weight: 750;
            margin: 1.25rem 0 .5rem;
        }}

        .stSelectbox label, .stMultiSelect label, .stSlider label, .stRadio label {{
            color: var(--muted) !important;
            font-size: .75rem !important;
            letter-spacing: .08em;
            text-transform: uppercase;
        }}

        [data-testid="stMetric"] {{
            background: transparent;
        }}

        [data-testid="stDataFrame"] {{
            border: 1px solid var(--line);
            border-radius: 8px;
            overflow: hidden;
        }}

        .stDownloadButton button, .stButton button {{
            background: var(--red);
            color: white;
            border: 1px solid rgba(255,255,255,.18);
            border-radius: 6px;
            font-weight: 800;
        }}

        .stDownloadButton button:hover, .stButton button:hover {{
            background: #F12B3F;
            color: white;
            border-color: rgba(255,255,255,.4);
        }}
        </style>
        """,
        unsafe_allow_html=True,
    )


@st.cache_data(show_spinner=False)
def load_data() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    events = pd.read_parquet(DATA_DIR / "events.parquet")
    qualifiers = pd.read_parquet(DATA_DIR / "event_qualifiers.parquet")
    matches = pd.read_parquet(DATA_DIR / "matches.parquet")

    for col in ["match_id", "id", "teamId", "playerId", "x", "y", "endX", "endY", "minute", "second", "expandedMinute"]:
        if col in events.columns:
            events[col] = pd.to_numeric(events[col], errors="coerce")
    qualifiers["event_pk"] = pd.to_numeric(qualifiers["event_pk"], errors="coerce")
    qualifiers["match_id"] = pd.to_numeric(qualifiers["match_id"], errors="coerce")
    matches["match_id"] = pd.to_numeric(matches["match_id"], errors="coerce")
    return events, qualifiers, matches


def france_shots(events: pd.DataFrame, qualifiers: pd.DataFrame, matches: pd.DataFrame) -> pd.DataFrame:
    shot_mask = events.get("isShot", pd.Series(False, index=events.index)).fillna(False).astype(bool)
    shots = events.loc[shot_mask & events["team_name"].eq(TEAM_NAME)].copy()
    shot_qualifiers = qualifiers.loc[
        qualifiers["qualifier_type"].isin(
            [
                "BigChance",
                "SetPiece",
                "FastBreak",
                "FromCorner",
                "RightFoot",
                "LeftFoot",
                "Head",
                "RegularPlay",
                "DirectFreekick",
                "Penalty",
            ]
        )
    ].copy()
    flags = (
        shot_qualifiers.assign(flag=1)
        .pivot_table(
            index=["match_id", "event_pk"],
            columns="qualifier_type",
            values="flag",
            aggfunc="max",
            fill_value=0,
        )
        .reset_index()
    )
    flags.columns = [str(col) for col in flags.columns]
    shots = shots.merge(flags, how="left", left_on=["match_id", "id"], right_on=["match_id", "event_pk"])

    for col in ["BigChance", "SetPiece", "FastBreak", "FromCorner", "RightFoot", "LeftFoot", "Head", "RegularPlay"]:
        if col not in shots.columns:
            shots[col] = 0
        shots[col] = shots[col].fillna(0).astype(int)

    shots["is_goal"] = shots.get("isGoal", False).fillna(False).astype(bool)
    shots["is_on_target"] = shots["type_displayName"].isin(["Goal", "SavedShot", "ShotOnPost"])
    shots["body_part"] = np.select(
        [shots["RightFoot"].eq(1), shots["LeftFoot"].eq(1), shots["Head"].eq(1)],
        ["Right foot", "Left foot", "Header"],
        default="Other",
    )
    shots["shot_context"] = np.select(
        [shots["SetPiece"].eq(1), shots["FastBreak"].eq(1), shots["FromCorner"].eq(1)],
        ["Set piece", "Fast break", "Corner"],
        default="Open play",
    )
    shots["stage"] = np.where(shots["match_id"].ge(1980000), "Knockout", "Group")
    shots["shot_distance_yds"] = np.sqrt(
        (120 - shots["x"] * 1.2) ** 2 + (40 - shots["y"] * 0.8) ** 2
    )

    match_labels = matches.copy()
    match_labels["home_team"] = match_labels["home_team"].replace({"Republic of Korea": "South Korea"})
    match_labels["away_team"] = match_labels["away_team"].replace({"Republic of Korea": "South Korea"})
    match_labels["match_label"] = (
        match_labels["start_date"].astype(str).str[:10]
        + " | "
        + match_labels["home_team"].astype(str)
        + " "
        + match_labels["home_score"].astype(str)
        + "-"
        + match_labels["away_score"].astype(str)
        + " "
        + match_labels["away_team"].astype(str)
    )
    shots = shots.merge(match_labels[["match_id", "match_label", "home_team", "away_team"]], on="match_id", how="left")
    shots["result"] = np.where(shots["is_goal"], "Goal", shots["type_displayName"].fillna("Shot"))
    return shots.sort_values(["match_id", "expandedMinute", "second", "player_name"]).reset_index(drop=True)


def draw_pitch(ax: plt.Axes) -> None:
    ax.set_facecolor(BACKGROUND)
    ax.set_xlim(0, 100)
    ax.set_ylim(50, 101.5)
    ax.axis("off")

    lw = 1.8
    ax.add_patch(Rectangle((0, 50), 100, 50, fill=False, edgecolor=LINE, linewidth=lw))
    ax.plot([0, 100], [50, 50], color=LINE, linewidth=lw)

    ax.add_patch(Rectangle((21.1, 83), 57.8, 17, fill=False, edgecolor=LINE, linewidth=lw))
    ax.add_patch(Rectangle((36.8, 94.2), 26.4, 5.8, fill=False, edgecolor=LINE, linewidth=lw))
    ax.plot([44, 56], [100.4, 100.4], color=LINE, linewidth=3.0, solid_capstyle="round")
    ax.scatter([50], [88.5], s=15, color=LINE, zorder=3)
    ax.add_patch(Arc((50, 88.5), 22.5, 22.5, angle=0, theta1=205, theta2=335, color=LINE, linewidth=lw))
    ax.add_patch(Arc((50, 50), 26, 26, angle=0, theta1=0, theta2=180, color=LINE, linewidth=lw))


def shot_map_png(shots: pd.DataFrame, title: str, subtitle: str) -> bytes:
    fig = plt.figure(figsize=(12.6, 6.9), facecolor=BACKGROUND)
    ax_pitch = fig.add_axes([0.015, 0.04, 0.97, 0.92])

    draw_pitch(ax_pitch)
    ax_pitch.text(
        0.025,
        0.96,
        title,
        transform=ax_pitch.transAxes,
        color=INK,
        fontsize=25,
        fontweight=900,
        ha="left",
        va="top",
    )
    ax_pitch.text(
        0.025,
        0.905,
        subtitle,
        transform=ax_pitch.transAxes,
        color=MUTED,
        fontsize=10.5,
        ha="left",
        va="top",
    )

    if len(shots):
        sizes = np.where(shots["BigChance"].eq(1), 270, 105)
        edge_colors = np.where(shots["BigChance"].eq(1), GOLD, "#E6E1D8")
        face_colors = np.where(shots["is_goal"], RED, BACKGROUND)
        ax_pitch.scatter(
            shots["y"],
            shots["x"],
            s=sizes,
            facecolors=face_colors,
            edgecolors=edge_colors,
            linewidths=np.where(shots["is_goal"], 1.4, 1.2),
            alpha=0.92,
            zorder=5,
        )

    legend_y = 0.91
    ax_pitch.scatter([0.765], [legend_y], transform=ax_pitch.transAxes, s=105, facecolors=BACKGROUND, edgecolors="#E6E1D8", linewidths=1.2, clip_on=False)
    ax_pitch.text(0.79, legend_y, "Shot", transform=ax_pitch.transAxes, color=INK, fontsize=10.5, va="center")
    ax_pitch.scatter([0.765], [legend_y - 0.065], transform=ax_pitch.transAxes, s=270, facecolors=BACKGROUND, edgecolors=GOLD, linewidths=1.4, clip_on=False)
    ax_pitch.text(0.79, legend_y - 0.065, "Big chance", transform=ax_pitch.transAxes, color=INK, fontsize=10.5, va="center")
    ax_pitch.scatter([0.765], [legend_y - 0.13], transform=ax_pitch.transAxes, s=145, facecolors=RED, edgecolors=GOLD, linewidths=1.2, clip_on=False)
    ax_pitch.text(0.79, legend_y - 0.13, "Goal", transform=ax_pitch.transAxes, color=INK, fontsize=10.5, va="center")

    if len(shots):
        ax_pitch.text(0.025, 0.075, "AVG DISTANCE", transform=ax_pitch.transAxes, color=MUTED, fontsize=8.8, fontweight=800)
        ax_pitch.text(0.025, 0.025, f"{shots['shot_distance_yds'].mean():.1f} yds", transform=ax_pitch.transAxes, color=INK, fontsize=18, fontweight=900)
        ax_pitch.text(0.18, 0.075, "SHOTS", transform=ax_pitch.transAxes, color=MUTED, fontsize=8.8, fontweight=800)
        ax_pitch.text(0.18, 0.025, f"{len(shots):,}", transform=ax_pitch.transAxes, color=RED, fontsize=20, fontweight=900)

    buffer = BytesIO()
    fig.savefig(buffer, format="png", dpi=190, facecolor=fig.get_facecolor(), bbox_inches="tight", pad_inches=0.12)
    plt.close(fig)
    buffer.seek(0)
    return buffer.getvalue()


def metric_markup(label: str, value: str | int | float, *, red: bool = False) -> str:
    cls = "metric-value red" if red else "metric-value"
    return f'<div class="metric-label">{label}</div><div class="{cls}">{value}</div>'


def metric_rail(metrics: list[tuple[str, str | int | float, bool]]) -> None:
    html = '<div class="metric-rail">' + "".join(
        metric_markup(label, value, red=red) for label, value, red in metrics
    ) + "</div>"
    st.markdown(html, unsafe_allow_html=True)


def filter_shots(shots: pd.DataFrame) -> pd.DataFrame:
    cols = st.columns([1.0, 1.3, 1.3, 1.4, 1.1])
    with cols[0]:
        country = st.selectbox("Country", [TEAM_NAME], disabled=True)
    with cols[1]:
        stage = st.selectbox("Stage", ["All", "Group", "Knockout"])
    with cols[2]:
        match_options = ["All matches", *shots["match_label"].dropna().drop_duplicates().tolist()]
        match_label = st.selectbox("Match", match_options)
    with cols[3]:
        player_options = ["All players", *sorted(shots["player_name"].dropna().unique().tolist())]
        player = st.selectbox("Player", player_options)
    with cols[4]:
        outcome = st.selectbox("Outcome", ["All shots", "Goals", "Non-goals", "Big chances"])
    minute_range = st.slider("Minute range", 0, int(max(120, shots["expandedMinute"].max() if len(shots) else 120)), (0, 120))

    filtered = shots.copy()
    if stage != "All":
        filtered = filtered[filtered["stage"].eq(stage)]
    if match_label != "All matches":
        filtered = filtered[filtered["match_label"].eq(match_label)]
    if player != "All players":
        filtered = filtered[filtered["player_name"].eq(player)]
    if outcome == "Goals":
        filtered = filtered[filtered["is_goal"]]
    elif outcome == "Non-goals":
        filtered = filtered[~filtered["is_goal"]]
    elif outcome == "Big chances":
        filtered = filtered[filtered["BigChance"].eq(1)]
    filtered = filtered[filtered["expandedMinute"].between(minute_range[0], minute_range[1], inclusive="both")]
    return filtered


def render_shot_map_page(shots: pd.DataFrame) -> None:
    st.markdown('<div class="app-kicker">World Cup 2026 / France POC</div>', unsafe_allow_html=True)
    st.markdown('<h1 class="app-title">France Shot Map</h1>', unsafe_allow_html=True)
    st.markdown(
        '<div class="app-subtitle">WhoScored event data for France: shots, goals, Big Chance flags, body parts, and attacking context. No xG is used in this POC.</div>',
        unsafe_allow_html=True,
    )

    filtered = filter_shots(shots)
    title = "France / Shot Map"
    selected_matches = filtered["match_id"].nunique() if len(filtered) else 0
    subtitle = f"{len(filtered):,} selected shots / {selected_matches} selected France matches"
    image_bytes = shot_map_png(filtered, title, subtitle)

    main_col, metric_col = st.columns([4.2, 1.15], gap="large")
    with main_col:
        st.image(image_bytes, use_container_width=True)
        st.download_button(
            "Download shot map PNG",
            data=image_bytes,
            file_name="france-shot-map-world-cup-2026.png",
            mime="image/png",
            use_container_width=True,
        )

    with metric_col:
        metric_rail(
            [
                ("Shots", f"{len(filtered):,}", True),
                ("Goals", f"{int(filtered['is_goal'].sum()):,}", False),
                ("Shots on target", f"{int(filtered['is_on_target'].sum()):,}", False),
                ("Big chances", f"{int(filtered['BigChance'].sum()):,}", True),
                ("Set-piece shots", f"{int(filtered['SetPiece'].sum()):,}", False),
                ("Fast-break shots", f"{int(filtered['FastBreak'].sum()):,}", False),
                ("Avg distance", "n/a" if filtered.empty else f"{filtered['shot_distance_yds'].mean():.1f} yds", False),
            ]
        )

    st.markdown('<div class="section-label">Shot Detail</div>', unsafe_allow_html=True)
    table = filtered[
        [
            "match_label",
            "expandedMinute",
            "player_name",
            "result",
            "body_part",
            "shot_context",
            "shot_distance_yds",
            "x",
            "y",
        ]
    ].rename(
        columns={
            "match_label": "Match",
            "expandedMinute": "Minute",
            "player_name": "Player",
            "result": "Outcome",
            "body_part": "Body part",
            "shot_context": "Context",
            "shot_distance_yds": "Distance (yds)",
            "x": "X",
            "y": "Y",
        }
    )
    table["Distance (yds)"] = table["Distance (yds)"].round(1)
    st.dataframe(table, use_container_width=True, hide_index=True)


def render_sidebar() -> str:
    st.sidebar.markdown("### World Cup Lab")
    st.sidebar.caption("Interactive football analytics")
    nav_items = [
        "Shot Map",
        "Chance Creation",
        "Pass Map",
        "Pass Progression",
        "Press / Defensive Map",
        "Territory / Field Tilt",
        "Set Pieces",
        "Player Explorer",
        "Match Centre",
        "Tactical Fingerprint",
    ]
    selected = st.sidebar.radio("Analysis", nav_items, index=0, label_visibility="collapsed")
    st.sidebar.markdown("---")
    st.sidebar.caption("POC scope: France only. Next step: all countries and player highlighting.")
    return selected


def main() -> None:
    inject_css()
    events, qualifiers, matches = load_data()
    shots = france_shots(events, qualifiers, matches)
    selected = render_sidebar()

    if selected == "Shot Map":
        render_shot_map_page(shots)
    else:
        st.markdown('<div class="app-kicker">Coming Soon</div>', unsafe_allow_html=True)
        st.markdown(f'<h1 class="app-title">{selected}</h1>', unsafe_allow_html=True)
        st.markdown(
            '<div class="app-subtitle">This section is intentionally parked while we build and validate the France Shot Map POC first.</div>',
            unsafe_allow_html=True,
        )


if __name__ == "__main__":
    main()
