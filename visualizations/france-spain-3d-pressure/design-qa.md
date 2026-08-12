**Design QA**

- Source visual truth: `/Users/baluramachandra/.codex/generated_images/019ec9d7-13b7-76c3-a8ef-8189b2185637/exec-075a8101-0997-4d0f-9f56-72ce9ed65a7b.png`
- Normalized source: `/Users/baluramachandra/Documents/football-analytics/visualizations/france-spain-3d-pressure/qa-source-normalized.png`
- Implementation screenshot: `/Users/baluramachandra/Documents/football-analytics/visualizations/france-spain-3d-pressure/qa-implementation-desktop.png`
- Mobile screenshot: `/Users/baluramachandra/Documents/football-analytics/visualizations/france-spain-3d-pressure/qa-implementation-mobile.png`
- Full comparison: `/Users/baluramachandra/Documents/football-analytics/visualizations/france-spain-3d-pressure/qa-comparison.png`
- Focused comparisons: `qa-comparison-header.png` and `qa-comparison-timeline.png`
- Viewport: 1680 x 945 CSS px, device density 1 for the primary comparison; 390 x 844 CSS px for responsive QA.
- Pixels: source 1672 x 941, normalized to 1680 x 945; implementation 1680 x 945; mobile implementation 390 x 844.
- State: paused at the displayed match clock 68:35 with both Spain goals visible.

**Findings**

- No actionable P0, P1, or P2 differences remain.
- Typography: the editorial uppercase hierarchy, tabular clock, team colours, and restrained control labels are consistent with the source. The system font is slightly less condensed than the generated reference; this is acceptable P3 drift.
- Spacing and layout: masthead, score, pitch, timeline, and controls follow the same vertical sequence and remain fully visible without scroll or overlap. The timeline was raised and the score lockup enlarged after comparison.
- Colours and tokens: near-black, France blue, Spain red, ivory frontier, and gold goal markers match the intended palette. No purple blend is introduced at the frontier.
- Image and 3D quality: the pitch is a live Three.js surface with readable relief, vertex texture, pitch markings, frontier, and goal markers. The number and position of peaks intentionally follow the current event window rather than the decorative symmetry of the mockup.
- Copy and content: competition, stage, score, clock, timeline, and controls are accurate and concise. Actual team-fixed goal coordinates are retained even though the generated concept placed both markers decoratively on the right.

**Interaction Checks**

- Play advanced the clock from 68:35 to 71:04 and pause stopped it.
- Timeline scrubbing updated the displayed clock.
- Reset view, methodology open/close, and PNG generation were exercised.
- PNG export reached `data-export-status="ready"`.
- Browser console checked with no warnings or errors.
- Desktop and mobile had matching viewport and document dimensions with no overflow.
- Canvas regions had nonblack mean luminance of 0.180 desktop and 0.215 mobile, confirming nonblank rendering.

**Comparison History**

1. Initial implementation used raw elapsed time and showed 61:34, with an over-cropped flat field. Fixed by translating the official display clock to elapsed time, reframing the camera, and increasing relief.
2. The second pass had a weak frontier and insufficient surface texture. Fixed with narrower spatial kernels, greater data-driven frontier travel, and a shared dynamic contour mesh.
3. Pitch markings disappeared under the membrane. Fixed by conforming the markings to the live surface height.
4. Mobile period and legend text overlapped. Fixed by moving the legend, then removing the redundant legend in the final fidelity pass.
5. Final side-by-side review found the score too small and timeline too low. Fixed by enlarging the score lockup and aligning the timeline band with the reference.

final result: passed

## Possession Sequence Explorer

- Reference: `/Users/baluramachandra/.codex/generated_images/019ec9d7-13b7-76c3-a8ef-8189b2185637/exec-7b5578c7-9a1a-4a06-8098-fe06b0618e8b.png`
- Implementation: inspected in the local browser at `http://127.0.0.1:8765/`.
- State: Pedro Porro's 57th-minute goal sequence fully revealed at 1280 x 720.
- The Explorer opens from a dedicated route control, flattens and dims the pressure surface, animates numbered event paths, uses dotted lines only for inferred same-player carries, and keeps the metrics in an unframed right rail.
- The selected sequence interval is highlighted on the pressure timeline; the 21st-minute Oyarzabal goal is correctly labelled as a penalty with zero preceding passes.
- Closing the Explorer restores the original pressure view. No error overlay or horizontal document overflow was detected.
- Remaining P3: dense long possessions can create local path and portrait overlap in perspective; selective portraits and progressive reveal keep this readable for the current match.

final result: passed
