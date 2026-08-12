import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createIcons, icons } from "lucide";


const root = document.getElementById("pressure-app");
const canvas = document.getElementById("pressure-scene");
const loadingState = document.getElementById("loading-state");
const errorState = document.getElementById("webgl-error");
const clockLabel = document.getElementById("match-clock");
const periodLabel = document.getElementById("match-period");
const timeline = document.getElementById("timeline");
const timelineCanvas = document.getElementById("timeline-chart");
const goalLabels = document.getElementById("goal-labels");
const playToggle = document.getElementById("play-toggle");
const resetCameraButton = document.getElementById("reset-camera");
const downloadButton = document.getElementById("download-image");
const showMethodButton = document.getElementById("show-method");
const closeMethodButton = document.getElementById("close-method");
const methodPanel = document.getElementById("method-panel");
const methodDescription = document.getElementById("method-description");
const franceSummary = document.getElementById("france-summary");
const spainSummary = document.getElementById("spain-summary");
const liveMinute = document.getElementById("live-minute");
const liveDescription = document.getElementById("live-description");
const tooltip = document.getElementById("surface-tooltip");
const tooltipTitle = document.getElementById("tooltip-title");
const tooltipDetail = document.getElementById("tooltip-detail");
const tooltipMedia = document.getElementById("tooltip-media");
const franceLogo = document.getElementById("france-logo");
const spainLogo = document.getElementById("spain-logo");
const pressureShare = document.getElementById("pressure-share");
const francePressureShare = document.getElementById("france-pressure-share");
const spainPressureShare = document.getElementById("spain-pressure-share");
const francePressureFill = document.getElementById("france-pressure-fill");
const spainPressureFill = document.getElementById("spain-pressure-fill");
const pressureShareDivider = document.getElementById("pressure-share-divider");
const lowActivityLabel = document.getElementById("low-activity-label");
const liveEvent = document.getElementById("live-event");
const fullTimeSummary = document.getElementById("full-time-summary");
const franceScorers = document.getElementById("france-scorers");
const spainScorers = document.getElementById("spain-scorers");
const summaryRows = document.getElementById("summary-rows");
const scoreboard = document.getElementById("scoreboard");
const matchScore = document.getElementById("match-score");
const timelineCallout = document.getElementById("timeline-callout");
const timelineCalloutMedia = document.getElementById("timeline-callout-media");
const timelineCalloutTitle = document.getElementById("timeline-callout-title");
const timelineCalloutDetail = document.getElementById("timeline-callout-detail");
const showSequencesButton = document.getElementById("show-sequences");
const closeSequencesButton = document.getElementById("close-sequences");
const sequencePanel = document.getElementById("sequence-panel");
const sequenceIntro = document.getElementById("sequence-intro");
const sequenceSelect = document.getElementById("sequence-select");
const sequenceKicker = document.getElementById("sequence-kicker");
const sequenceTitle = document.getElementById("sequence-title");
const sequenceTeam = document.getElementById("sequence-team");
const sequenceDuration = document.getElementById("sequence-duration");
const sequencePasses = document.getElementById("sequence-passes");
const sequencePlayers = document.getElementById("sequence-players");
const sequenceProgression = document.getElementById("sequence-progression");
const sequenceType = document.getElementById("sequence-type");
const sequenceOutcome = document.getElementById("sequence-outcome");
const sequencePhaseNote = document.getElementById("sequence-phase-note");
const sequenceStartZone = document.getElementById("sequence-start-zone");
const sequenceEndZone = document.getElementById("sequence-end-zone");
const previousSequenceButton = document.getElementById("previous-sequence");
const nextSequenceButton = document.getElementById("next-sequence");
const playSequenceButton = document.getElementById("play-sequence");

const COLORS = {
  France: new THREE.Color("#245dcc"),
  Spain: new THREE.Color("#d32931"),
  ivory: new THREE.Color("#eee9dc"),
  gold: new THREE.Color("#e2ad37"),
  line: new THREE.Color("#9fa7ad"),
};
const WORLD = {
  width: 56,
  depth: 36.27,
  halfWidth: 28,
  halfDepth: 18.135,
  maxHeight: 8.6,
  gridX: 55,
  gridY: 37,
};
const FRONTIER_STABILITY = 0.55;
const FRONTIER_SIGMA = 15;
const PLAYBACK_MINUTES_PER_SECOND = 2.2;
const START_DISPLAY_MINUTE = 0;

let data;
let scene;
let camera;
let renderer;
let controls;
let raycaster;
let pointer;
let surfaceMesh;
let contourMesh;
let frontierLine;
let surfaceGrid = [];
let franceField;
let spainField;
let activePressureEvents = [];
let goalObjects = [];
let surfaceMarkings = [];
let pitchSpots = [];
let currentMinute = START_DISPLAY_MINUTE;
let isPlaying = false;
let lastFrame = performance.now();
let lastSurfaceMinute = -10;
let lastPlaybackMinute = START_DISPLAY_MINUTE;
let calloutGroup;
let calloutState;
let fullTimeMode = false;
let timelineHitZones = [];
let timelineCalloutState;
let sequenceData;
let sequenceMode = false;
let selectedSequenceIndex = 0;
let sequenceGroup;
let sequencePlaybackStart = 0;
let sequencePlaying = false;
let sequenceObjects = [];
const textureLoader = new THREE.TextureLoader();
const textureCache = new Map();
const CALLOUT_DURATION_MS = 2400;
const TIMELINE_CALLOUT_DURATION_MS = 2600;
const SEQUENCE_ACTION_INTERVAL_MS = 360;


function lerp(a, b, amount) {
  return a + (b - a) * amount;
}


function pitchToWorld(x, y) {
  return {
    x: lerp(-WORLD.halfWidth, WORLD.halfWidth, x / 100),
    z: lerp(WORLD.halfDepth, -WORLD.halfDepth, y / 100),
  };
}


function worldToPitch(x, z) {
  return {
    x: (x + WORLD.halfWidth) / WORLD.width * 100,
    y: (WORLD.halfDepth - z) / WORLD.depth * 100,
  };
}


function makeLine(points, color = COLORS.line, opacity = 1) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
  });
  return new THREE.Line(geometry, material);
}


function lineFromPitchPoints(points, height = 0.11, color = COLORS.line, opacity = 0.62) {
  const line = makeLine(points.map(([x, y]) => {
    const world = pitchToWorld(x, y);
    return new THREE.Vector3(world.x, height, world.z);
  }), color, opacity);
  line.userData.pitchPoints = points;
  surfaceMarkings.push(line);
  return line;
}


function rectanglePoints(x1, y1, x2, y2) {
  return [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]];
}


function arcPoints(cx, cy, radiusX, radiusY, start = 0, end = Math.PI * 2, segments = 72) {
  return Array.from({ length: segments + 1 }, (_, index) => {
    const angle = start + (end - start) * index / segments;
    return [cx + Math.cos(angle) * radiusX, cy + Math.sin(angle) * radiusY];
  });
}


function createPitch() {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD.width + 3.6, WORLD.depth + 3.6),
    new THREE.MeshStandardMaterial({ color: "#070b10", roughness: 0.95, metalness: 0.02 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.09;
  scene.add(shadow);

  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD.width, WORLD.depth),
    new THREE.MeshStandardMaterial({ color: "#101821", roughness: 0.92, metalness: 0.02 }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0;
  scene.add(base);

  const markings = new THREE.Group();
  markings.add(lineFromPitchPoints(rectanglePoints(0, 0, 100, 100), 0.12, COLORS.ivory, 0.65));
  markings.add(lineFromPitchPoints([[50, 0], [50, 100]]));
  markings.add(lineFromPitchPoints(arcPoints(50, 50, 8.71, 13.45)));
  markings.add(lineFromPitchPoints(rectanglePoints(0, 21.15, 15.71, 78.85)));
  markings.add(lineFromPitchPoints(rectanglePoints(84.29, 21.15, 100, 78.85)));
  markings.add(lineFromPitchPoints(rectanglePoints(0, 36.76, 5.24, 63.24)));
  markings.add(lineFromPitchPoints(rectanglePoints(94.76, 36.76, 100, 63.24)));
  markings.add(lineFromPitchPoints(arcPoints(10.48, 50, 8.71, 13.45, -0.92, 0.92, 28)));
  markings.add(lineFromPitchPoints(arcPoints(89.52, 50, 8.71, 13.45, Math.PI - 0.92, Math.PI + 0.92, 28)));
  scene.add(markings);

  const spotGeometry = new THREE.SphereGeometry(0.10, 12, 8);
  const spotMaterial = new THREE.MeshBasicMaterial({ color: COLORS.ivory, transparent: true, opacity: 0.68 });
  for (const [x, y] of [[50, 50], [10.48, 50], [89.52, 50]]) {
    const world = pitchToWorld(x, y);
    const spot = new THREE.Mesh(spotGeometry, spotMaterial);
    spot.position.set(world.x, 0.13, world.z);
    spot.userData.pitchPoint = { x, y };
    pitchSpots.push(spot);
    scene.add(spot);
  }

  createGoalFrame(0, 50, -1);
  createGoalFrame(100, 50, 1);
}


function createGoalFrame(x, y, direction) {
  const centre = pitchToWorld(x, y);
  const goalWidth = WORLD.depth * 7.32 / 68;
  const goalHeight = 1.22;
  const goalDepth = 1.15;
  const xBack = centre.x + direction * goalDepth;
  const z1 = centre.z - goalWidth / 2;
  const z2 = centre.z + goalWidth / 2;
  const points = [
    new THREE.Vector3(centre.x, 0.08, z1), new THREE.Vector3(centre.x, goalHeight, z1),
    new THREE.Vector3(centre.x, goalHeight, z1), new THREE.Vector3(centre.x, goalHeight, z2),
    new THREE.Vector3(centre.x, goalHeight, z2), new THREE.Vector3(centre.x, 0.08, z2),
    new THREE.Vector3(centre.x, goalHeight, z1), new THREE.Vector3(xBack, 0.08, z1),
    new THREE.Vector3(centre.x, goalHeight, z2), new THREE.Vector3(xBack, 0.08, z2),
    new THREE.Vector3(xBack, 0.08, z1), new THREE.Vector3(xBack, 0.08, z2),
  ];
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const frame = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color: COLORS.gold, transparent: true, opacity: 0.82 }),
  );
  scene.add(frame);
}


function createSurface() {
  const vertices = [];
  const colors = [];
  const indices = [];
  surfaceGrid = [];

  for (let row = 0; row < WORLD.gridY; row += 1) {
    const y = row / (WORLD.gridY - 1) * 100;
    for (let column = 0; column < WORLD.gridX; column += 1) {
      const x = column / (WORLD.gridX - 1) * 100;
      const world = pitchToWorld(x, y);
      vertices.push(world.x, 0.16, world.z);
      const baseColor = x < 50 ? COLORS.France : COLORS.Spain;
      colors.push(baseColor.r, baseColor.g, baseColor.b);
      surfaceGrid.push({ x, y });
    }
  }

  for (let row = 0; row < WORLD.gridY - 1; row += 1) {
    for (let column = 0; column < WORLD.gridX - 1; column += 1) {
      const current = row * WORLD.gridX + column;
      const nextRow = current + WORLD.gridX;
      indices.push(current, nextRow, current + 1, nextRow, nextRow + 1, current + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  surfaceMesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.47,
      metalness: 0.09,
      transparent: true,
      opacity: 0.74,
      side: THREE.DoubleSide,
    }),
  );
  scene.add(surfaceMesh);
  contourMesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: COLORS.ivory,
      wireframe: true,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
    }),
  );
  contourMesh.position.y = 0.025;
  scene.add(contourMesh);
  franceField = new Float32Array(surfaceGrid.length);
  spainField = new Float32Array(surfaceGrid.length);

  const frontierGeometry = new THREE.BufferGeometry();
  frontierGeometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(WORLD.gridY * 3), 3));
  frontierLine = new THREE.Line(
    frontierGeometry,
    new THREE.LineBasicMaterial({ color: COLORS.ivory, transparent: true, opacity: 0.92, depthWrite: false }),
  );
  scene.add(frontierLine);
}


function loadTexture(path) {
  if (!path) return null;
  if (!textureCache.has(path)) {
    const texture = textureLoader.load(path);
    texture.colorSpace = THREE.SRGBColorSpace;
    textureCache.set(path, texture);
  }
  return textureCache.get(path);
}


function createPortraitSprite(path, team, scale = 3.2) {
  const material = new THREE.SpriteMaterial({
    map: loadTexture(path),
    color: "#ffffff",
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const portrait = new THREE.Sprite(material);
  portrait.scale.set(scale, scale, 1);
  portrait.renderOrder = 20;

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(scale * 0.51, scale * 0.58, 48),
    new THREE.MeshBasicMaterial({
      color: team === "France" ? COLORS.France : COLORS.Spain,
      transparent: true,
      opacity: 0.96,
      depthTest: false,
      side: THREE.DoubleSide,
    }),
  );
  ring.renderOrder = 19;
  ring.quaternion.copy(camera.quaternion);
  return { portrait, ring };
}


function actionLabel(event) {
  const name = event.player.split(" ").slice(-1)[0].toUpperCase();
  return `${event.displayMinute}  ${name} · ${event.category.toUpperCase()}`;
}


function calloutPriority(event) {
  if (event.isGoal) return 100;
  if (event.category === "Big chance") return 92;
  if (event.category === "Shot") return 86;
  if (event.category === "Box entry") return 72 + Math.min(10, event.weight * 2);
  if (event.category === "Key pass") return 70;
  if (event.category === "Take-on") return 58;
  if (event.category === "Final-third entry" && event.weight >= 0.42) return 52;
  return 0;
}


function sampledSurfacePath(event, samples = 28) {
  const endX = event.hasMovement ? event.endX : event.x;
  const endY = event.hasMovement ? event.endY : event.y;
  return Array.from({ length: samples }, (_, index) => {
    const amount = index / (samples - 1);
    const x = lerp(event.x, endX, amount);
    const y = lerp(event.y, endY, amount);
    const world = pitchToWorld(x, y);
    return new THREE.Vector3(world.x, surfaceHeightAt(x, y) + 0.38, world.z);
  });
}


function clearCallout() {
  if (!calloutGroup) return;
  scene.remove(calloutGroup);
  calloutGroup.traverse((object) => {
    if (object.geometry) object.geometry.dispose();
    if (object.material && object.type !== "Sprite") object.material.dispose();
  });
  calloutGroup = null;
  calloutState = null;
}


function activateCallout(event, now = performance.now()) {
  if (!event || !calloutPriority(event)) return;
  clearCallout();
  const group = new THREE.Group();
  const points = sampledSurfacePath(event);
  const start = points[0];
  const end = points[points.length - 1];
  const teamColor = event.team === "France" ? COLORS.France : COLORS.Spain;

  if (event.hasMovement) {
    const pathMaterial = event.category === "Take-on"
      ? new THREE.LineDashedMaterial({ color: COLORS.ivory, dashSize: 0.45, gapSize: 0.27, transparent: true, opacity: 0.96, depthTest: false })
      : new THREE.LineBasicMaterial({ color: COLORS.ivory, transparent: true, opacity: 0.94, depthTest: false });
    const path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), pathMaterial);
    if (path.computeLineDistances) path.computeLineDistances();
    path.renderOrder = 16;
    group.add(path);

    const accentPoints = points.map((point) => point.clone().add(new THREE.Vector3(0, 0.07, 0)));
    const accent = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(accentPoints),
      new THREE.LineBasicMaterial({ color: teamColor, transparent: true, opacity: 0.78, depthTest: false }),
    );
    accent.renderOrder = 17;
    group.add(accent);

    const tangent = end.clone().sub(points[points.length - 3]).normalize();
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.36, 1.05, 20),
      new THREE.MeshBasicMaterial({ color: COLORS.gold, depthTest: false }),
    );
    arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    arrow.position.copy(end).add(tangent.clone().multiplyScalar(-0.15));
    arrow.renderOrder = 18;
    group.add(arrow);
  } else {
    const pulse = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 0.79, 48),
      new THREE.MeshBasicMaterial({ color: event.isGoal ? COLORS.gold : teamColor, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false }),
    );
    pulse.rotation.x = Math.PI / 2;
    pulse.position.copy(start);
    pulse.renderOrder = 18;
    pulse.userData.isPulse = true;
    group.add(pulse);
  }

  const { portrait, ring } = createPortraitSprite(event.playerAsset, event.team);
  const portraitPosition = start.clone().add(new THREE.Vector3(0, 3.15, 0));
  portrait.position.copy(portraitPosition);
  ring.position.copy(portraitPosition).add(new THREE.Vector3(0, 0, -0.01));
  group.add(ring, portrait);

  const stem = makeLine([
    start.clone().add(new THREE.Vector3(0, 0.2, 0)),
    portraitPosition.clone().add(new THREE.Vector3(0, -1.55, 0)),
  ], COLORS.ivory, 0.62);
  stem.material.depthTest = false;
  stem.renderOrder = 15;
  group.add(stem);

  const label = makeTextSprite(actionLabel(event), "#f4f0e6", 26);
  label.position.copy(portraitPosition).add(new THREE.Vector3(0, -2.2, 0));
  label.scale.multiplyScalar(0.72);
  label.renderOrder = 21;
  group.add(label);

  scene.add(group);
  calloutGroup = group;
  calloutState = { event, startedAt: now, expiresAt: now + CALLOUT_DURATION_MS, portrait, ring, label, stem, points };
}


function updateCallout(now) {
  if (!calloutState) return;
  if (now >= calloutState.expiresAt || fullTimeMode) {
    clearCallout();
    return;
  }
  const progress = Math.min(1, (now - calloutState.startedAt) / CALLOUT_DURATION_MS);
  calloutState.ring.quaternion.copy(camera.quaternion);
  const event = calloutState.event;
  const refreshedPoints = sampledSurfacePath(event);
  const base = refreshedPoints[0];
  const portraitBase = base.clone().add(new THREE.Vector3(0, 3.15, 0));
  calloutState.portrait.position.copy(portraitBase);
  calloutState.ring.position.copy(portraitBase).add(new THREE.Vector3(0, 0, -0.01));
  calloutState.label.position.copy(portraitBase).add(new THREE.Vector3(0, -2.2, 0));
  const stemPositions = calloutState.stem.geometry.attributes.position;
  stemPositions.setXYZ(0, base.x, base.y + 0.2, base.z);
  stemPositions.setXYZ(1, portraitBase.x, portraitBase.y - 1.55, portraitBase.z);
  stemPositions.needsUpdate = true;
  for (const object of calloutGroup.children) {
    if (object.userData.isPulse) object.scale.setScalar(1 + 0.42 * Math.sin(progress * Math.PI * 5));
  }
  if (event.category === "Take-on" && refreshedPoints.length > 1) {
    const pointIndex = Math.min(refreshedPoints.length - 1, Math.floor(progress * refreshedPoints.length));
    const point = refreshedPoints[pointIndex].clone().add(new THREE.Vector3(0, 3.15, 0));
    calloutState.portrait.position.copy(point);
    calloutState.ring.position.copy(point).add(new THREE.Vector3(0, 0, -0.01));
    calloutState.label.position.copy(point).add(new THREE.Vector3(0, -2.2, 0));
  }
}


function maybeActivatePlaybackCallout(previousMinute, nextMinute, now) {
  if (!isPlaying || nextMinute <= previousMinute) return;
  const crossed = data.events
    .filter((event) => event.elapsedMinute > previousMinute && event.elapsedMinute <= nextMinute && calloutPriority(event))
    .sort((a, b) => calloutPriority(b) - calloutPriority(a));
  if (crossed[0]) activateCallout(crossed[0], now);
}


function administrativeEventKey(event, type) {
  return `${type}-${event.team}-${event.elapsedMinute}-${event.player || event.playerOff}`;
}


function clearTimelineCallout() {
  timelineCallout.hidden = true;
  timelineCallout.classList.remove("france-event", "spain-event");
  timelineCalloutMedia.innerHTML = "";
  timelineCalloutState = null;
}


function addTimelineCalloutImage(path) {
  if (!path) return;
  const image = document.createElement("img");
  image.src = path;
  image.alt = "";
  timelineCalloutMedia.appendChild(image);
}


function activateTimelineCallout(event, type, now = performance.now()) {
  clearTimelineCallout();
  timelineCallout.classList.add(event.team === "France" ? "france-event" : "spain-event");
  const left = Math.max(9, Math.min(91, event.elapsedMinute / data.match.maxElapsedMinute * 100));
  timelineCallout.style.left = `${left}%`;
  if (type === "card") {
    addTimelineCalloutImage(event.playerAsset);
    timelineCalloutTitle.textContent = `${event.displayMinute} · Yellow card`;
    timelineCalloutDetail.textContent = `${event.player} · ${event.team}`;
  } else {
    addTimelineCalloutImage(event.playerOffAsset);
    const arrow = document.createElement("i");
    arrow.textContent = "→";
    timelineCalloutMedia.appendChild(arrow);
    addTimelineCalloutImage(event.playerOnAsset);
    timelineCalloutTitle.textContent = `${event.displayMinute} · ${event.team} substitution`;
    timelineCalloutDetail.textContent = `${event.playerOff} off · ${event.playerOn} on`;
  }
  timelineCallout.hidden = false;
  timelineCalloutState = {
    key: administrativeEventKey(event, type),
    event,
    type,
    expiresAt: now + TIMELINE_CALLOUT_DURATION_MS,
  };
}


function maybeActivateTimelineCallout(previousMinute, nextMinute, now) {
  if (!isPlaying || nextMinute <= previousMinute) return;
  const crossed = [
    ...data.timelineEvents.cards.map((event) => ({ event, type: "card" })),
    ...data.timelineEvents.substitutions.map((event) => ({ event, type: "substitution" })),
  ]
    .filter(({ event }) => event.elapsedMinute > previousMinute && event.elapsedMinute <= nextMinute)
    .sort((a, b) => a.event.elapsedMinute - b.event.elapsedMinute);
  if (crossed[0]) activateTimelineCallout(crossed[0].event, crossed[0].type, now);
}


function updateTimelineCallout(now) {
  if (timelineCalloutState && (now >= timelineCalloutState.expiresAt || fullTimeMode)) clearTimelineCallout();
}


function pathSamples(event) {
  if (!event.hasMovement) return [[event.x, event.y]];
  return Array.from({ length: 5 }, (_, index) => {
    const amount = index / 4;
    return [lerp(event.x, event.endX, amount), lerp(event.y, event.endY, amount)];
  });
}


function recentEvents(minute) {
  const windowMinutes = data.method.rollingWindowMinutes;
  return data.events.filter((event) => event.elapsedMinute <= minute && event.elapsedMinute >= minute - windowMinutes);
}


function pressureDecay(event, minute) {
  const delta = Math.max(0, minute - event.elapsedMinute);
  return Math.pow(0.5, delta / data.method.temporalHalfLifeMinutes);
}


function channelPressure(team, y) {
  let pressure = 0;
  for (const event of activePressureEvents) {
    if (event.team !== team) continue;
    const decay = pressureDecay(event, currentMinute);
    const distance = (y - event.y) / FRONTIER_SIGMA;
    pressure += event.weight * decay * Math.exp(-0.5 * distance * distance);
  }
  return pressure;
}


function pressureFrontier(y) {
  const france = channelPressure("France", y);
  const spain = channelPressure("Spain", y);
  return 50 + 42 * (france - spain) / (france + spain + FRONTIER_STABILITY);
}


function updateSurface(force = false) {
  if (!force && Math.abs(currentMinute - lastSurfaceMinute) < 0.055) return;
  lastSurfaceMinute = currentMinute;
  activePressureEvents = sequenceMode ? [] : recentEvents(currentMinute);
  franceField.fill(0);
  spainField.fill(0);
  const sigmaX = data.method.spatialSigmaX;
  const sigmaY = data.method.spatialSigmaY;

  for (const event of activePressureEvents) {
    const samples = pathSamples(event);
    const weight = event.weight * pressureDecay(event, currentMinute) / samples.length;
    const field = event.team === "France" ? franceField : spainField;
    for (const [sampleX, sampleY] of samples) {
      for (let index = 0; index < surfaceGrid.length; index += 1) {
        const grid = surfaceGrid[index];
        const dx = (grid.x - sampleX) / sigmaX;
        const dy = (grid.y - sampleY) / sigmaY;
        field[index] += weight * Math.exp(-0.5 * (dx * dx + dy * dy));
      }
    }
  }

  const positions = surfaceMesh.geometry.attributes.position;
  const colorAttribute = surfaceMesh.geometry.attributes.color;
  const reference = Math.max(0.001, data.surface.normalizationReference);
  for (let index = 0; index < surfaceGrid.length; index += 1) {
    const grid = surfaceGrid[index];
    const total = franceField[index] + spainField[index];
    const height = sequenceMode ? 0.16 : 0.16 + Math.min(WORLD.maxHeight, 7.2 * Math.sqrt(total / reference));
    positions.setY(index, height);

    const frontier = pressureFrontier(grid.y);
    const distance = grid.x - frontier;
    const teamColor = distance < 0 ? COLORS.France : COLORS.Spain;
    const frontierBlend = Math.min(1, Math.abs(distance) / 4.2);
    const color = sequenceMode
      ? new THREE.Color("#111820")
      : COLORS.ivory.clone().lerp(teamColor, frontierBlend);
    const pressureLight = Math.min(0.22, height / WORLD.maxHeight * 0.16);
    color.lerp(COLORS.ivory, pressureLight);
    colorAttribute.setXYZ(index, color.r, color.g, color.b);
  }
  positions.needsUpdate = true;
  colorAttribute.needsUpdate = true;
  surfaceMesh.geometry.computeVertexNormals();
  updatePitchMarkings();

  const frontierPositions = frontierLine.geometry.attributes.position;
  for (let row = 0; row < WORLD.gridY; row += 1) {
    const y = row / (WORLD.gridY - 1) * 100;
    const x = pressureFrontier(y);
    const world = pitchToWorld(x, y);
    frontierPositions.setXYZ(row, world.x, surfaceHeightAt(x, y) + 0.12, world.z);
  }
  frontierPositions.needsUpdate = true;
  frontierLine.visible = !sequenceMode;
}


function updatePitchMarkings() {
  for (const line of surfaceMarkings) {
    const positions = line.geometry.attributes.position;
    line.userData.pitchPoints.forEach(([x, y], index) => {
      const world = pitchToWorld(x, y);
      positions.setXYZ(index, world.x, surfaceHeightAt(x, y) + 0.085, world.z);
    });
    positions.needsUpdate = true;
  }
  for (const spot of pitchSpots) {
    const { x, y } = spot.userData.pitchPoint;
    spot.position.y = surfaceHeightAt(x, y) + 0.09;
  }
}


function surfaceHeightAt(x, y) {
  const column = Math.max(0, Math.min(WORLD.gridX - 1, Math.round(x / 100 * (WORLD.gridX - 1))));
  const row = Math.max(0, Math.min(WORLD.gridY - 1, Math.round(y / 100 * (WORLD.gridY - 1))));
  return surfaceMesh.geometry.attributes.position.getY(row * WORLD.gridX + column);
}


function makeTextSprite(text, color = "#e2ad37", fontSize = 42) {
  const spriteCanvas = document.createElement("canvas");
  const context = spriteCanvas.getContext("2d");
  const padding = 22;
  context.font = `600 ${fontSize}px Inter, Arial, sans-serif`;
  const width = Math.ceil(context.measureText(text).width + padding * 2);
  spriteCanvas.width = width;
  spriteCanvas.height = fontSize + padding * 2;
  context.font = `600 ${fontSize}px Inter, Arial, sans-serif`;
  context.fillStyle = color;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, width / 2, spriteCanvas.height / 2);
  const texture = new THREE.CanvasTexture(spriteCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(width * 0.014, spriteCanvas.height * 0.014, 1);
  return sprite;
}


function selectedSequence() {
  return sequenceData.sequences[selectedSequenceIndex];
}


function sequencePathPoints(action, samples = 18) {
  return Array.from({ length: samples }, (_, index) => {
    const amount = index / (samples - 1);
    const x = lerp(action.x, action.endX, amount);
    const y = lerp(action.y, action.endY, amount);
    const world = pitchToWorld(x, y);
    return new THREE.Vector3(world.x, 0.55, world.z);
  });
}


function disposeSequenceGroup() {
  if (!sequenceGroup) return;
  scene.remove(sequenceGroup);
  sequenceGroup.traverse((object) => {
    if (object.geometry) object.geometry.dispose();
    if (object.material && object.type !== "Sprite") object.material.dispose();
  });
  sequenceGroup = null;
  sequenceObjects = [];
}


function sequenceNode(action, isFinal) {
  const radius = isFinal ? 0.47 : 0.31;
  const node = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 32),
    new THREE.MeshBasicMaterial({
      color: isFinal ? COLORS.gold : COLORS.ivory,
      transparent: true,
      opacity: isFinal ? 1 : 0.92,
      depthTest: false,
      side: THREE.DoubleSide,
    }),
  );
  node.rotation.x = -Math.PI / 2;
  const world = pitchToWorld(action.endX, action.endY);
  node.position.set(world.x, 0.57, world.z);
  node.renderOrder = 25;
  return node;
}


function buildSequenceScene(sequence) {
  disposeSequenceGroup();
  sequenceGroup = new THREE.Group();
  const visibleActions = sequence.actions.filter((action) => (
    action.kind === "carry"
    || (action.kind === "pass" && action.successful)
    || action.kind === "goal"
    || action.kind === "shot"
    || action.kind === "ballrecovery"
    || action.kind === "interception"
    || action.kind === "penaltywon"
  ));
  const portraitIndexes = new Set([0, Math.floor(visibleActions.length / 2), visibleActions.length - 1]);

  visibleActions.forEach((action, index) => {
    const actionGroup = new THREE.Group();
    const isFinal = index === visibleActions.length - 1;
    const isPhaseBreak = Boolean(action.phaseBreak);
    const hasPath = action.kind === "pass" || action.kind === "carry";
    if (hasPath) {
      const pathMaterial = action.kind === "carry"
        ? new THREE.LineDashedMaterial({ color: COLORS.ivory, dashSize: 0.42, gapSize: 0.3, transparent: true, opacity: 0.9, depthTest: false })
        : new THREE.LineBasicMaterial({ color: COLORS.ivory, transparent: true, opacity: 0.88, depthTest: false });
      const points = sequencePathPoints(action);
      const path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), pathMaterial);
      if (action.kind === "carry") path.computeLineDistances();
      path.renderOrder = 23;
      actionGroup.add(path);
    }
    actionGroup.add(sequenceNode(action, isFinal));

    if (isPhaseBreak) {
      const breakLabel = makeTextSprite(`RESTART · ${sequence.restartDelaySeconds.toFixed(0)} SEC LATER`, "#e2ad37", 24);
      const breakWorld = pitchToWorld(action.x, action.y);
      breakLabel.position.set(breakWorld.x, 1.25, breakWorld.z + 2.0);
      breakLabel.scale.multiplyScalar(0.65);
      breakLabel.renderOrder = 28;
      actionGroup.add(breakLabel);
    }

    const number = makeTextSprite(String(index + 1), isFinal ? "#05070a" : "#05070a", 24);
    const endWorld = pitchToWorld(action.endX, action.endY);
    number.position.set(endWorld.x, 0.59, endWorld.z);
    number.scale.multiplyScalar(0.44);
    number.renderOrder = 27;
    actionGroup.add(number);

    if (portraitIndexes.has(index) && action.playerAsset) {
      const { portrait, ring } = createPortraitSprite(action.playerAsset, sequence.team, 2.5);
      portrait.position.set(endWorld.x, 3.15, endWorld.z);
      ring.position.set(endWorld.x, 3.15, endWorld.z - 0.01);
      const stem = makeLine([
        new THREE.Vector3(endWorld.x, 0.72, endWorld.z),
        new THREE.Vector3(endWorld.x, 1.85, endWorld.z),
      ], COLORS.ivory, 0.5);
      stem.material.depthTest = false;
      stem.renderOrder = 22;
      const name = makeTextSprite(action.player.split(" ").slice(-1)[0].toUpperCase(), "#f2eee4", 23);
      name.position.set(endWorld.x, 1.25, endWorld.z);
      name.scale.multiplyScalar(0.58);
      actionGroup.add(stem, ring, portrait, name);
      actionGroup.userData.billboards = [ring];
    }
    actionGroup.visible = false;
    actionGroup.userData.action = action;
    sequenceGroup.add(actionGroup);
    sequenceObjects.push(actionGroup);
  });
  scene.add(sequenceGroup);
}


function updateSequencePanel() {
  const sequence = selectedSequence();
  currentMinute = sequence.endElapsedMinute;
  sequenceKicker.textContent = `Possession sequence · ${sequence.displayMinute}`;
  sequenceTitle.textContent = sequence.title;
  sequenceTeam.textContent = sequence.team;
  sequenceTeam.style.color = sequence.team === "France" ? "#4e80ee" : "#e43d42";
  sequenceDuration.textContent = `${sequence.durationSeconds.toFixed(0)} sec`;
  sequencePasses.textContent = sequence.passCount;
  sequencePlayers.textContent = sequence.playerCount;
  sequenceProgression.textContent = `${sequence.netProgressionMetres.toFixed(0)} m`;
  sequenceType.textContent = sequence.attackType;
  sequenceOutcome.textContent = sequence.outcome;
  sequencePhaseNote.hidden = !sequence.phaseNote;
  sequencePhaseNote.textContent = sequence.phaseNote
    ? `${sequence.phaseNote} · ${sequence.restartDelaySeconds.toFixed(0)} sec restart delay`
    : "";
  sequenceStartZone.textContent = sequence.startZone;
  sequenceEndZone.textContent = sequence.endZone;
  sequenceSelect.value = sequence.id;
  sequencePlaying = false;
  playSequenceButton.innerHTML = '<i data-lucide="play"></i>';
  buildSequenceScene(sequence);
  updateSurface(true);
  updateInterface();
  createIcons({ icons });
}


function startSequencePlayback() {
  sequenceObjects.forEach((object) => { object.visible = false; });
  sequencePlaybackStart = performance.now();
  sequencePlaying = true;
  playSequenceButton.innerHTML = '<i data-lucide="pause"></i>';
  createIcons({ icons });
}


function updateSequencePlayback(now) {
  if (!sequenceMode) return;
  for (const object of sequenceObjects) {
    for (const billboard of object.userData.billboards || []) billboard.quaternion.copy(camera.quaternion);
  }
  if (!sequencePlaying) return;
  const revealed = Math.floor((now - sequencePlaybackStart) / SEQUENCE_ACTION_INTERVAL_MS) + 1;
  sequenceObjects.forEach((object, index) => { object.visible = index < revealed; });
  if (revealed >= sequenceObjects.length) {
    sequencePlaying = false;
    playSequenceButton.innerHTML = '<i data-lucide="rotate-ccw"></i>';
    createIcons({ icons });
  }
}


function enterSequenceMode() {
  sequenceMode = true;
  isPlaying = false;
  clearCallout();
  clearTimelineCallout();
  root.classList.add("sequence-mode");
  sequencePanel.hidden = false;
  sequenceIntro.hidden = false;
  surfaceMesh.material.opacity = 0.62;
  contourMesh.material.opacity = 0.025;
  updateSequencePanel();
  resizeScene();
  resetCamera();
}


function leaveSequenceMode() {
  sequenceMode = false;
  sequencePlaying = false;
  disposeSequenceGroup();
  root.classList.remove("sequence-mode");
  sequencePanel.hidden = true;
  sequenceIntro.hidden = true;
  surfaceMesh.material.opacity = 0.74;
  contourMesh.material.opacity = 0.055;
  updateSurface(true);
  updateInterface();
  resizeScene();
  resetCamera();
}


function createGoals() {
  for (const goal of data.goals) {
    const group = new THREE.Group();
    const pillarHeight = 5.8;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.12, pillarHeight, 16),
      new THREE.MeshBasicMaterial({ color: COLORS.gold, transparent: true, opacity: 0.92 }),
    );
    pillar.position.y = pillarHeight / 2;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.07, 12, 48),
      new THREE.MeshBasicMaterial({ color: COLORS.gold, transparent: true, opacity: 0.75 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.18;
    const label = makeTextSprite(goal.displayMinute);
    label.position.y = pillarHeight + 0.75;
    const light = new THREE.PointLight(COLORS.gold, 16, 8);
    light.position.y = 2.3;
    group.add(pillar, ring, label, light);
    const world = pitchToWorld(goal.x, goal.y);
    group.position.set(world.x, 0, world.z);
    group.visible = false;
    group.userData = { goal, ring };
    scene.add(group);
    goalObjects.push(group);

    const timelineLabel = document.createElement("span");
    timelineLabel.textContent = goal.displayMinute;
    timelineLabel.style.left = `${goal.elapsedMinute / data.match.maxElapsedMinute * 100}%`;
    timelineLabel.dataset.elapsedMinute = goal.elapsedMinute;
    goalLabels.appendChild(timelineLabel);
  }
}


function updateGoalObjects() {
  for (const object of goalObjects) {
    const goal = object.userData.goal;
    object.visible = !sequenceMode && currentMinute >= goal.elapsedMinute;
    object.position.y = surfaceHeightAt(goal.x, goal.y) + 0.04;
    object.userData.ring.scale.setScalar(1 + 0.10 * Math.sin(performance.now() / 360));
  }
}


function scoreAtMinute(minute) {
  const scores = { France: 0, Spain: 0 };
  for (const goal of data.goals) {
    if (goal.elapsedMinute <= minute) scores[goal.team] += 1;
  }
  return scores;
}


function updateScore() {
  const score = scoreAtMinute(currentMinute);
  matchScore.innerHTML = `${score.France}&nbsp;&nbsp;–&nbsp;&nbsp;${score.Spain}`;
  scoreboard.setAttribute("aria-label", `France ${score.France}, Spain ${score.Spain}`);
  for (const label of goalLabels.children) {
    label.hidden = Number(label.dataset.elapsedMinute) > currentMinute;
  }
}


function resetCamera() {
  const mobile = window.innerWidth < 760;
  camera.position.set(0, mobile ? 48 : 27, mobile ? 62 : 57);
  controls.target.set(0, mobile ? -1.2 : -1.4, mobile ? -1 : 0);
  controls.update();
}


function officialMinuteToElapsed(displayMinute) {
  const secondHalf = data.match.periodTiming["2"];
  if (!secondHalf || displayMinute < secondHalf.displayStart) return displayMinute;
  return secondHalf.elapsedStart + (displayMinute - secondHalf.displayStart);
}


function formatClock(elapsedMinute) {
  const timing = data.match.periodTiming;
  const firstHalf = timing["1"];
  const secondHalf = timing["2"];
  let displayMinute = elapsedMinute;
  let period = "First half";
  if (secondHalf && elapsedMinute >= secondHalf.elapsedStart) {
    displayMinute = secondHalf.displayStart + (elapsedMinute - secondHalf.elapsedStart);
    period = displayMinute >= 90 ? "Stoppage time" : "Second half";
  } else if (firstHalf && elapsedMinute > 45) {
    period = "First-half stoppage";
  }
  const wholeMinutes = Math.max(0, Math.floor(displayMinute));
  const seconds = Math.max(0, Math.min(59, Math.floor((displayMinute - wholeMinutes) * 60)));
  return {
    clock: `${String(wholeMinutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`,
    period,
    wholeMinutes,
  };
}


function latestImportantEvent() {
  return data.events
    .filter((event) => event.elapsedMinute <= currentMinute + 0.08 && event.elapsedMinute >= currentMinute - 1.1)
    .sort((a, b) => b.weight - a.weight)[0];
}


function updatePressureShare() {
  const weighted = { France: 0, Spain: 0 };
  for (const event of activePressureEvents) {
    weighted[event.team] += event.weight * pressureDecay(event, currentMinute);
  }
  const total = weighted.France + weighted.Spain;
  const francePercent = total > 0.035 ? Math.round(weighted.France / total * 100) : 50;
  const spainPercent = 100 - francePercent;
  francePressureShare.textContent = `France ${francePercent}%`;
  spainPressureShare.textContent = `${spainPercent}% Spain`;
  francePressureFill.style.width = `${francePercent}%`;
  spainPressureFill.style.width = `${spainPercent}%`;
  pressureShareDivider.style.left = `${francePercent}%`;
  lowActivityLabel.hidden = total >= 0.16;
  pressureShare.setAttribute("aria-label", `Recent attacking pressure: France ${francePercent} percent, Spain ${spainPercent} percent`);
}


function timelineX(minute, width) {
  return minute / data.match.maxElapsedMinute * width;
}


function drawTimelineMarkers(context, width, height, ratio) {
  const baseline = height / 2;
  const teamDirection = { France: -1, Spain: 1 };
  const addHitZone = (x, y, event, type) => {
    timelineHitZones.push({ x: x / ratio, y: y / ratio, radius: 8, event, type });
  };

  for (const card of data.timelineEvents.cards) {
    if (card.elapsedMinute > currentMinute) continue;
    const x = timelineX(card.elapsedMinute, width);
    const direction = teamDirection[card.team];
    const y = baseline + direction * 14 * ratio;
    context.fillStyle = "#e2ad37";
    context.fillRect(x - 2.2 * ratio, y - 4 * ratio, 4.4 * ratio, 8 * ratio);
    addHitZone(x, y, card, "card");
  }

  const stacks = new Map();
  for (const substitution of data.timelineEvents.substitutions) {
    if (substitution.elapsedMinute > currentMinute) continue;
    const x = timelineX(substitution.elapsedMinute, width);
    const direction = teamDirection[substitution.team];
    const stackKey = `${substitution.team}-${Math.round(substitution.elapsedMinute)}`;
    const stack = stacks.get(stackKey) || 0;
    stacks.set(stackKey, stack + 1);
    const y = baseline + direction * (22 + stack * 8) * ratio;
    context.strokeStyle = substitution.team === "France" ? "#6f98f1" : "#f16c72";
    context.lineWidth = 1.4 * ratio;
    context.beginPath();
    context.moveTo(x - 4 * ratio, y + 3 * ratio);
    context.lineTo(x, y - 3 * ratio);
    context.lineTo(x + 4 * ratio, y + 3 * ratio);
    context.stroke();
    context.beginPath();
    context.moveTo(x - 4 * ratio, y - 3 * ratio);
    context.lineTo(x, y + 3 * ratio);
    context.lineTo(x + 4 * ratio, y - 3 * ratio);
    context.stroke();
    addHitZone(x, y, substitution, "substitution");
  }
}


function drawTimeline() {
  const bounds = timelineCanvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const ratio = Math.min(window.devicePixelRatio, 2);
  const width = Math.round(bounds.width * ratio);
  const height = Math.round(bounds.height * ratio);
  if (timelineCanvas.width !== width || timelineCanvas.height !== height) {
    timelineCanvas.width = width;
    timelineCanvas.height = height;
  }
  const context = timelineCanvas.getContext("2d");
  timelineHitZones = [];
  context.clearRect(0, 0, width, height);
  const baseline = height / 2;
  const maximum = Math.max(
    ...data.timeline.teams.France,
    ...data.timeline.teams.Spain,
    1,
  );

  context.strokeStyle = "rgba(238, 233, 220, 0.46)";
  context.lineWidth = ratio;
  context.beginPath();
  context.moveTo(0, baseline);
  context.lineTo(width, baseline);
  context.stroke();

  if (sequenceMode) {
    const sequence = selectedSequence();
    const start = timelineX(sequence.startElapsedMinute, width);
    const end = timelineX(sequence.attackEndElapsedMinute ?? sequence.endElapsedMinute, width);
    context.fillStyle = "rgba(226, 173, 55, 0.16)";
    context.fillRect(start, 0, Math.max(3 * ratio, end - start), height);
    context.strokeStyle = "rgba(226, 173, 55, 0.9)";
    context.lineWidth = 1.2 * ratio;
    context.strokeRect(start, 1 * ratio, Math.max(3 * ratio, end - start), height - 2 * ratio);
  }

  const drawTeam = (team, direction, fill, stroke) => {
    const values = data.timeline.teams[team];
    const revealedIndex = Math.min(
      values.length - 1,
      Math.max(0, Math.floor(currentMinute / data.match.maxElapsedMinute * (values.length - 1))),
    );
    const revealedValues = values.slice(0, revealedIndex + 1);
    context.beginPath();
    context.moveTo(0, baseline);
    revealedValues.forEach((value, index) => {
      const x = index / (values.length - 1) * width;
      const y = baseline - direction * (value / maximum) * (height * 0.41);
      context.lineTo(x, y);
    });
    context.lineTo(revealedIndex / (values.length - 1) * width, baseline);
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    context.beginPath();
    revealedValues.forEach((value, index) => {
      const x = index / (values.length - 1) * width;
      const y = baseline - direction * (value / maximum) * (height * 0.41);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.strokeStyle = stroke;
    context.lineWidth = 1.3 * ratio;
    context.stroke();
  };
  drawTeam("France", 1, "rgba(36, 93, 204, 0.42)", "#3974ec");
  drawTeam("Spain", -1, "rgba(211, 41, 49, 0.42)", "#ed3e46");

  for (const goal of data.goals) {
    if (goal.elapsedMinute > currentMinute) continue;
    const x = goal.elapsedMinute / data.match.maxElapsedMinute * width;
    context.strokeStyle = "#e2ad37";
    context.lineWidth = ratio;
    context.beginPath();
    context.moveTo(x, 2 * ratio);
    context.lineTo(x, height - 2 * ratio);
    context.stroke();
    context.beginPath();
    context.arc(x, baseline, 3.2 * ratio, 0, Math.PI * 2);
    context.stroke();
    timelineHitZones.push({ x: x / ratio, y: baseline / ratio, radius: 9, event: goal, type: "goal" });
  }

  drawTimelineMarkers(context, width, height, ratio);

  const playheadX = currentMinute / data.match.maxElapsedMinute * width;
  context.strokeStyle = "rgba(245, 242, 234, 0.92)";
  context.lineWidth = ratio;
  context.beginPath();
  context.moveTo(playheadX, 0);
  context.lineTo(playheadX, height);
  context.stroke();

  if (sequenceMode) {
    const sequence = selectedSequence();
    const label = `${sequence.displayMinute} · ${sequence.durationSeconds.toFixed(0)} SEC`;
    const anchor = Math.max(56 * ratio, Math.min(width - 56 * ratio, timelineX(sequence.attackEndElapsedMinute ?? sequence.endElapsedMinute, width)));
    context.fillStyle = "#e2ad37";
    context.font = `${9 * ratio}px ui-monospace, monospace`;
    context.textAlign = "center";
    context.fillText(label, anchor, 11 * ratio);
    context.textAlign = "left";
  }
}


function populateFullTimeSummary() {
  const addScorer = (container, goal) => {
    const row = document.createElement("div");
    row.className = "scorer-row";
    const image = document.createElement("img");
    image.src = goal.playerAsset;
    image.alt = "";
    const text = document.createElement("span");
    text.innerHTML = `${goal.player} <em>${goal.displayMinute}</em>`;
    if (goal.team === "Spain") row.append(text, image);
    else row.append(image, text);
    container.appendChild(row);
  };
  data.goals.filter((goal) => goal.team === "France").forEach((goal) => addScorer(franceScorers, goal));
  data.goals.filter((goal) => goal.team === "Spain").forEach((goal) => addScorer(spainScorers, goal));

  const metrics = [
    ["Shots", "shots", ""],
    ["Shots on target", "shotsOnTarget", ""],
    ["Big chances", "bigChances", ""],
    ["Pass completion", "passCompletion", "%"],
    ["Box entries", "boxEntries", ""],
    ["Touches in opposition box", "touchesInOppositionBox", ""],
  ];
  for (const [label, key, suffix] of metrics) {
    const row = document.createElement("div");
    row.className = "summary-row";
    row.innerHTML = `<strong>${data.fullTimeSummary.France[key]}${suffix}</strong><span>${label}</span><strong>${data.fullTimeSummary.Spain[key]}${suffix}</strong>`;
    summaryRows.appendChild(row);
  }
}


function setFullTimeMode(active) {
  if (fullTimeMode === active) return;
  fullTimeMode = active;
  fullTimeSummary.hidden = !active;
  pressureShare.hidden = active;
  liveEvent.hidden = true;
  surfaceMesh.material.opacity = active ? 0.35 : 0.74;
  contourMesh.material.opacity = active ? 0.026 : 0.055;
  frontierLine.material.opacity = active ? 0.38 : 0.92;
  if (active) clearCallout();
  setPlayIcon();
}


function setPlayIcon() {
  const icon = fullTimeMode ? "rotate-ccw" : (isPlaying ? "pause" : "play");
  playToggle.innerHTML = `<i data-lucide="${icon}"></i>`;
  playToggle.setAttribute("aria-label", fullTimeMode ? "Replay match" : (isPlaying ? "Pause animation" : "Play animation"));
  createIcons({ icons });
}


function updateInterface() {
  const formatted = formatClock(currentMinute);
  setFullTimeMode(!sequenceMode && currentMinute >= data.match.maxElapsedMinute - 0.01);
  clockLabel.textContent = fullTimeMode ? "FULL TIME" : formatted.clock;
  periodLabel.textContent = fullTimeMode ? "Semi-final · Final score" : formatted.period;
  timeline.value = Math.round(currentMinute / data.match.maxElapsedMinute * 1000);
  updateScore();
  updateSurface();
  updateGoalObjects();
  if (!sequenceMode) updatePressureShare();
  drawTimeline();

  const event = latestImportantEvent();
  if (event) {
    liveMinute.textContent = event.displayMinute;
    liveDescription.textContent = `${event.player} · ${event.category} · ${event.team}`;
  } else {
    liveMinute.textContent = `${formatted.wholeMinutes}'`;
    liveDescription.textContent = formatted.period;
  }
}


function animate(now) {
  const deltaSeconds = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (isPlaying) {
    const previousMinute = currentMinute;
    currentMinute += deltaSeconds * PLAYBACK_MINUTES_PER_SECOND;
    if (currentMinute >= data.match.maxElapsedMinute) {
      currentMinute = data.match.maxElapsedMinute;
      isPlaying = false;
      setPlayIcon();
    }
    maybeActivatePlaybackCallout(previousMinute, currentMinute, now);
    maybeActivateTimelineCallout(previousMinute, currentMinute, now);
  }
  updateInterface();
  updateCallout(now);
  updateTimelineCallout(now);
  updateSequencePlayback(now);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}


function resetMatch({ autoplay = true } = {}) {
  isPlaying = false;
  currentMinute = 0;
  lastPlaybackMinute = 0;
  lastSurfaceMinute = -10;
  activePressureEvents = [];
  clearCallout();
  clearTimelineCallout();
  tooltip.hidden = true;
  methodPanel.hidden = true;
  setFullTimeMode(false);
  updateSurface(true);
  updateInterface();
  resetCamera();
  isPlaying = autoplay;
  setPlayIcon();
}


function positionTooltip(event) {
  tooltip.hidden = false;
  tooltip.style.left = `${Math.max(8, Math.min(window.innerWidth - 248, event.clientX + 14))}px`;
  tooltip.style.top = `${Math.max(8, Math.min(window.innerHeight - 118, event.clientY + 14))}px`;
}


function showTimelineTooltip(pointerEvent) {
  const bounds = timeline.getBoundingClientRect();
  const x = pointerEvent.clientX - bounds.left;
  const y = pointerEvent.clientY - bounds.top;
  const hit = timelineHitZones
    .map((zone) => ({ zone, distance: Math.hypot(zone.x - x, zone.y - y) }))
    .filter(({ zone, distance }) => distance <= zone.radius)
    .sort((a, b) => a.distance - b.distance)[0]?.zone;
  if (!hit) {
    tooltip.hidden = true;
    return;
  }
  tooltipMedia.innerHTML = "";
  tooltipMedia.hidden = false;
  const addImage = (src) => {
    if (!src) return;
    const image = document.createElement("img");
    image.src = src;
    image.alt = "";
    tooltipMedia.appendChild(image);
  };
  if (hit.type === "substitution") {
    addImage(hit.event.playerOffAsset);
    const arrow = document.createElement("i");
    arrow.textContent = "→";
    tooltipMedia.appendChild(arrow);
    addImage(hit.event.playerOnAsset);
    tooltipTitle.textContent = `${hit.event.team} substitution · ${hit.event.displayMinute}`;
    tooltipDetail.textContent = `${hit.event.playerOff} off · ${hit.event.playerOn} on`;
  } else {
    addImage(hit.event.playerAsset);
    tooltipTitle.textContent = `${hit.event.team} · ${hit.event.displayMinute}`;
    tooltipDetail.textContent = hit.type === "goal"
      ? `${hit.event.player} scored`
      : `${hit.event.player} · ${hit.event.cardType} card`;
  }
  positionTooltip(pointerEvent);
}


function onPointerMove(event) {
  if (sequenceMode) {
    tooltip.hidden = true;
    return;
  }
  const bounds = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
  pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(surfaceMesh, false)[0];
  if (!hit) {
    tooltip.hidden = true;
    return;
  }
  const pitch = worldToPitch(hit.point.x, hit.point.z);
  const nearby = activePressureEvents
    .map((item) => ({ item, distance: Math.hypot(item.x - pitch.x, item.y - pitch.y) }))
    .filter(({ distance }) => distance <= 18)
    .sort((a, b) => (b.item.weight - a.item.weight) || (a.distance - b.distance));
  const frontier = pressureFrontier(pitch.y);
  const team = pitch.x < frontier ? "France" : "Spain";
  tooltipTitle.textContent = `${team} side · ${formatClock(currentMinute).clock}`;
  tooltipMedia.hidden = true;
  tooltipDetail.textContent = nearby.length
    ? nearby.slice(0, 2).map(({ item }) => `${item.player}: ${item.category}`).join(" · ")
    : "No qualifying recent event near this point";
  positionTooltip(event);
}


function downloadPng() {
  renderer.render(scene, camera);
  const output = document.createElement("canvas");
  output.width = 1920;
  output.height = 1080;
  const context = output.getContext("2d");
  context.fillStyle = "#05070a";
  context.fillRect(0, 0, output.width, output.height);
  context.drawImage(canvas, 0, 0, output.width, output.height);
  context.fillStyle = "rgba(5, 7, 10, 0.88)";
  context.fillRect(0, 0, output.width, 175);
  context.fillRect(0, 850, output.width, 230);
  context.strokeStyle = "rgba(245, 242, 234, 0.22)";
  context.beginPath();
  context.moveTo(38, 78);
  context.lineTo(1882, 78);
  context.stroke();
  context.fillStyle = "#f5f2ea";
  context.font = "600 18px Arial, sans-serif";
  context.fillText("WORLD CUP 2026", 38, 50);
  context.textAlign = "center";
  context.fillText("SEMI-FINAL · DALLAS", 960, 50);
  context.font = "600 42px Arial, sans-serif";
  const exportScore = scoreAtMinute(currentMinute);
  context.fillStyle = "#4e80ee";
  context.fillText("FRANCE", 750, 133);
  context.fillStyle = "#f5f2ea";
  context.fillText(`${exportScore.France}  –  ${exportScore.Spain}`, 960, 133);
  context.fillStyle = "#e43d42";
  context.fillText("SPAIN", 1170, 133);
  context.textAlign = "right";
  context.font = "500 30px monospace";
  context.fillStyle = "#f5f2ea";
  context.fillText(clockLabel.textContent, 1882, 53);
  context.drawImage(timelineCanvas, 70, 884, 1780, 90);
  context.textAlign = "center";
  context.font = "600 14px monospace";
  context.fillStyle = "#d3d1cb";
  context.fillText("MATCH PRESSURE TIMELINE", 960, 875);
  context.textAlign = "left";
  context.font = "16px Arial, sans-serif";
  context.fillStyle = "#94999e";
  context.fillText("Event pressure frontier · WhoScored event data · Created by @cbalurama", 70, 1036);

  output.toBlob((blob) => {
    if (!blob) {
      downloadButton.dataset.exportStatus = "failed";
      return;
    }
    downloadButton.dataset.exportStatus = "ready";
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = "france-spain-3d-pressure-frontier.png";
    link.href = url;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}


function populateMethodPanel() {
  methodDescription.textContent = data.method.description;
  const describe = (team) => {
    const summary = data.teamSummary[team];
    return `${summary.shots} shots · ${summary.boxEntries} box entries · ${summary.highRegains} high regains`;
  };
  franceSummary.textContent = describe("France");
  spainSummary.textContent = describe("Spain");
}


function installEvents() {
  playToggle.addEventListener("click", () => {
    if (fullTimeMode) {
      resetMatch({ autoplay: true });
    } else {
      isPlaying = !isPlaying;
    }
    setPlayIcon();
  });
  timeline.addEventListener("input", () => {
    currentMinute = Number(timeline.value) / 1000 * data.match.maxElapsedMinute;
    clearCallout();
    clearTimelineCallout();
    updateSurface(true);
  });
  timeline.addEventListener("pointermove", showTimelineTooltip);
  timeline.addEventListener("pointerleave", () => { tooltip.hidden = true; });
  resetCameraButton.addEventListener("click", resetCamera);
  downloadButton.addEventListener("click", downloadPng);
  showMethodButton.addEventListener("click", () => { methodPanel.hidden = false; });
  closeMethodButton.addEventListener("click", () => { methodPanel.hidden = true; });
  showSequencesButton.addEventListener("click", enterSequenceMode);
  closeSequencesButton.addEventListener("click", leaveSequenceMode);
  sequenceSelect.addEventListener("change", () => {
    selectedSequenceIndex = sequenceData.sequences.findIndex((sequence) => sequence.id === sequenceSelect.value);
    updateSequencePanel();
  });
  previousSequenceButton.addEventListener("click", () => {
    selectedSequenceIndex = (selectedSequenceIndex - 1 + sequenceData.sequences.length) % sequenceData.sequences.length;
    updateSequencePanel();
  });
  nextSequenceButton.addEventListener("click", () => {
    selectedSequenceIndex = (selectedSequenceIndex + 1) % sequenceData.sequences.length;
    updateSequencePanel();
  });
  playSequenceButton.addEventListener("click", () => {
    if (sequencePlaying) {
      sequencePlaying = false;
      playSequenceButton.innerHTML = '<i data-lucide="play"></i>';
      createIcons({ icons });
    } else {
      startSequencePlayback();
    }
  });
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", () => { tooltip.hidden = true; });
  window.addEventListener("resize", () => {
    resizeScene();
    resetCamera();
    drawTimeline();
  });
}


function resizeScene() {
  const reservedPanelWidth = sequenceMode && window.innerWidth > 760 ? 360 : 0;
  const width = Math.max(320, root.clientWidth - reservedPanelWidth);
  const height = root.clientHeight;
  canvas.style.width = `${width}px`;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}


async function start() {
  try {
    createIcons({ icons });
    data = await fetch("./data/match-pressure.json").then((response) => {
      if (!response.ok) throw new Error(`Data request failed: ${response.status}`);
      return response.json();
    });
    sequenceData = await fetch("./data/possession-sequences.json").then((response) => {
      if (!response.ok) throw new Error(`Sequence data request failed: ${response.status}`);
      return response.json();
    });
    sequenceData.sequences.forEach((sequence, index) => {
      const option = document.createElement("option");
      option.value = sequence.id;
      option.textContent = `${sequence.displayMinute} ${sequence.team} · ${sequence.title}`;
      sequenceSelect.appendChild(option);
      if (sequence.terminalPlayer === "Pedro Porro" && sequence.isGoal) selectedSequenceIndex = index;
    });
    franceLogo.src = data.match.teamLogos.France;
    spainLogo.src = data.match.teamLogos.Spain;
    franceLogo.alt = "France crest";
    spainLogo.alt = "Spain crest";
    currentMinute = Math.min(officialMinuteToElapsed(START_DISPLAY_MINUTE), data.match.maxElapsedMinute);

    scene = new THREE.Scene();
    scene.background = new THREE.Color("#05070a");
    scene.fog = new THREE.Fog("#05070a", 49, 86);
    camera = new THREE.PerspectiveCamera(39, root.clientWidth / root.clientHeight, 0.1, 150);
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    resizeScene();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.enablePan = false;
    controls.minDistance = 29;
    controls.maxDistance = 68;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minPolarAngle = Math.PI * 0.20;
    raycaster = new THREE.Raycaster();
    pointer = new THREE.Vector2();

    scene.add(new THREE.HemisphereLight("#dfe8f4", "#13090b", 1.25));
    const keyLight = new THREE.DirectionalLight("#fff8e8", 2.6);
    keyLight.position.set(-11, 29, 18);
    scene.add(keyLight);
    const franceLight = new THREE.PointLight("#2d68e8", 34, 35);
    franceLight.position.set(-15, 8, 6);
    scene.add(franceLight);
    const spainLight = new THREE.PointLight("#e42f36", 32, 35);
    spainLight.position.set(15, 8, -5);
    scene.add(spainLight);

    createPitch();
    createSurface();
    createGoals();
    resetCamera();
    populateMethodPanel();
    populateFullTimeSummary();
    installEvents();
    updateSurface(true);
    updateInterface();
    loadingState.hidden = true;
    requestAnimationFrame(animate);
  } catch (error) {
    console.error(error);
    loadingState.hidden = true;
    errorState.hidden = false;
  }
}


start();
