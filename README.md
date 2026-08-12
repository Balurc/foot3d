# Foot3D

Interactive 3D football analytics experiments built from WhoScored event data.

The current release visualizes France 0-2 Spain at the 2026 World Cup as an
animated event-pressure landscape. It combines a 3D pitch, progressive match
timeline, score state, player action callouts, cards, substitutions, recent
attacking-pressure share, and a full-time summary.

## Run locally

```bash
cd visualizations/france-spain-3d-pressure
npm install
python3 -m http.server 8765
```

Then open `http://127.0.0.1:8765/`.

## How to read it

- Surface height represents the concentration of recent attacking events.
- Blue and red show which team has the stronger recent attacking signal.
- The ivory frontier separates the teams' stronger pressure regions.
- The timeline, score, goals, cards, and substitutions reveal progressively.
- Selected actions use player portraits and pitch paths.

This is an event-based attacking-pressure model, not tracking-based pitch
control, possession probability, or a direct measure of dominance. Quiet
possession and off-ball structure are not represented.

## Data

The repository includes only the processed match payload required by the app.
Raw WhoScored match files, caches, local source portraits, generated QA images,
and external reference repositories remain local and are excluded from Git.

## Verification

```bash
node --check visualizations/france-spain-3d-pressure/app.js
football-data/.venv/bin/python -m pytest -p no:rerunfailures \
  football-data/tests/test_match_pressure_terrain.py -q
```

## Next

The next planned feature is a possession sequence explorer for replaying and
comparing the passes, inferred carries, players, zones, and outcomes behind
selected attacks.
