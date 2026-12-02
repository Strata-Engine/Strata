import { makeRenderer } from './render.mjs?v=28';
import { poseCount as rendererPoses } from './desktop-render.mjs?v=23';
import { parcelRay, regionCamera, trafficCamera } from './camera.mjs?v=5';
import { loadToolArt, makeToolbar, readCatalog, readString } from './toolbar.mjs?v=5';
import { makeDetails } from './details.mjs?v=1';
import { makeGameMenu } from './game-menu.mjs?v=6';
import { failMapLoading, finishMapLoading, isMapLoading, showMapLoading } from './loading-screen.mjs';
import { autosaveSlot, captureSaveThumbnail, describeSavedCity, listSavedCities, localSaveTime,
  maxCityFileBytes, maxSaveBytes, readSavedCity, savePayload, withSavePreview, writeSavedCity } from './city-save.mjs';
import { bindCommands, bindSaves, bindSnapshot, dayProgress, instantiateUr, readCalendar, readOverview, withDeadline } from './core.mjs?v=9';
import { facilityAction, readFacilityControls, readInspector } from './inspector.mjs?v=2';
import { archVertices, archRecordWords, joinWords, spriteVertices, windSector } from './water.mjs';
import { weatherFloats } from './weather.mjs';
import { createChain } from './road-chain.mjs';

const canvas = document.querySelector('#world');
const status = document.querySelector('#status');
const city = document.querySelector('#city');
const overview = document.querySelector('#city-overview');
const cityResidents = document.querySelector('#city-residents');
const cityJobs = document.querySelector('#city-jobs');
const cityJobseekers = document.querySelector('#city-jobseekers');
const cityTreasury = document.querySelector('#city-treasury');
const cityNet = document.querySelector('#city-net');
const cityRevenue = document.querySelector('#city-revenue');
const housingDemand = document.querySelector('#city-housing-demand');
const shopDemand = document.querySelector('#city-shop-demand');
const jobDemand = document.querySelector('#city-job-demand');
const starterGuide = document.querySelector('#starter-guide');
const starterTitle = document.querySelector('#starter-title');
const starterInstruction = document.querySelector('#starter-instruction');
const starterDetail = document.querySelector('#starter-detail');
const starterDismiss = document.querySelector('#starter-dismiss');
const parcel = document.querySelector('#parcel');
const speedButtons = [...document.querySelectorAll('#game-speed [data-speed]')];
const emergencyStatus = document.querySelector('#emergency-status');
const undoButton = document.querySelector('#undo');
const desktopActions = undoButton.parentElement;
const toolDock = document.querySelector('.tool-dock');
const narrow = matchMedia('(max-width: 719px), (max-width: 1000px) and (pointer: coarse)');
const saveButton = document.querySelector('#save-city');
const loadButton = document.querySelector('#menu-load-file');
const exportButton = document.querySelector('#export-city');
const cityFile = document.querySelector('#city-file');
const inspectButton = document.querySelector('#inspect');
const inspector = document.querySelector('#inspector');
const toolbarPanel = document.querySelector('#toolbar');
const inspectorTitle = document.querySelector('#inspector-title');
const inspectorSubtitle = document.querySelector('#inspector-subtitle');
const inspectorRows = document.querySelector('#inspector-rows');
const inspectorActions = document.querySelector('#inspector-actions');
const facilityOperation = document.querySelector('#facility-operation');
const staffingControls = document.querySelector('#staffing-controls');
const staffingDecrease = document.querySelector('#staffing-decrease');
const staffingIncrease = document.querySelector('#staffing-increase');
const webMenu = document.querySelector('#menu-web');
const webActions = document.querySelector('#menu-web-actions');
const gameMenuButton = document.querySelector('#menu-open');
const detailsButton = document.querySelector('#details-open');
const detailsHost = document.querySelector('#details');
const demand = document.querySelector('#city-demand');
const layerLegend = document.querySelector('#layer-legend');
const planControls = document.querySelector('#plan-controls');
const planTool = document.querySelector('#plan-tool');
const planHelp = document.querySelector('#plan-help');
const planImpacts = document.querySelector('#plan-impacts');
const planClearance = document.querySelector('#plan-clearance');
const planProfile = document.querySelector('#plan-profile');
const planOptions = document.querySelector('#plan-options');
const planMessage = document.querySelector('#plan-message');
const cursorLabel = document.querySelector('#cursor-label');
const planBuild = document.querySelector('#plan-build');
const planRemove = document.querySelector('#plan-remove');
const planConfirm = document.querySelector('#plan-confirm');
const planCancel = document.querySelector('#plan-cancel');
const planSnap = document.querySelector('#plan-snap');
const planAdjustments = document.querySelector('#plan-adjustments');
const streetModes = ['Quick bend', 'Waypoints', 'Block', 'Grid', 'Replace corridor', 'Straight', 'Diagonal', 'Curve', 'Freeform'];
const crossings = [[124, 'Bridge'], [125, 'Suspension'], [126, 'Drawbridge'],
  [50, 'Overpass'], [51, 'Underpass'], [52, 'Tunnel']];
const maxPins = 24;
const tunnelLayer = 35;
const foundedNotice = 'Harbour founded.';
const defaultCamera = narrow.matches ? { ...regionCamera, zoom: 270 } : regionCamera;
let initialCamera = defaultCamera;
const camera = { ...initialCamera };

try {
  const url = new URL(location.href);
  const params = url.searchParams;
  const fresh = params.has('new');
  const comparison = params.has('compare');
  if (comparison) {
    document.body.classList.add('comparison');
    canvas.dataset.fixed = 'true';
  }
  const response = fetch(new URL('../assets/core.wasm', import.meta.url), { cache: 'no-cache' });
  const core = await withDeadline(response.then(instantiateUr), 30000, 'Downloading Ur took too long.');
  if (typeof core.ur_suggest_city_name !== 'function') {
    throw new Error('The Ur game and browser files use different versions. Rebuild the browser preview.');
  }
  const commands = bindCommands(core);
  const saves = bindSaves(core);
  const { width, depth, read: snapshot, landings: readLandings } = bindSnapshot(core);
  const rasterSun = params.get('sun') === 'raster';
  const demo = comparison || params.has('traffic') ? 'traffic' :
    params.has('showcase') ? 'starter' : null;
  for (const button of [loadButton, exportButton]) button.hidden = Boolean(demo);
  const preset = { traffic: 2, starter: 1 }[demo] ?? 0;
  if (!commands.start(preset)) throw new Error('Ur could not start.');
  if (demo === 'traffic' && !comparison) core.ur_set_game_speed(1);
  let calendar = readCalendar(core);
  let foundingLots = readLandings();
  const landing = lot => foundingLots[lot] !== 0;
  const materialCount = core.ur_scene_material_count();
  const [render, art] = await Promise.all([
    makeRenderer(canvas, width, depth, rasterSun, materialCount),
    comparison ? Promise.resolve(() => null) : withDeadline(loadToolArt(), 10000, 'Downloading the toolbar took too long.'),
  ]);
  document.documentElement.dataset.renderer = render.backend;
  let selected = null;
  let founded = false;
  let starterTipsHidden = false;
  let failed = false;
  let saving = false;
  let loading = false;
  let settling = false;
  let cityName = '';
  let mode = 0, spacing = 4, rise = 0, spot = 0, flip = false, follow = false, waypoints = false;
  let pins = [], pointer = null, pendingCut = null;
  // Roads and canals build by chaining clicks (road-chain.mjs); Upgrade, Block and Grid keep the planner.
  let chain = createChain(), chainMode = 'straight', chainReport = null, tappedLot = -1, cursorX = 0, cursorY = 0;
  let previewTimer = 0, previewRequest = null;
  let preview = null, layerColors = null, hovered = -1;
  let eruption, eruptionRevision = -1;
  let inspectedLot = -1, inspectedHour = -1, timedInspection = false;
  let bypassSnap = false, snap = true;
  let pickingDetails = false;
  const toolbar = makeToolbar(toolbarPanel, art, chooseTool, narrow, row => {
    if (row.tool !== 103 || row.lock !== 'Choose a patron in Details / Religion') return false;
    showDetails(14);
    return true;
  });
  const activeLayer = () => selected?.kind === 6 ? selected.tool : 0;
  const details = makeDetails(detailsHost, core, {
    draw: (w, h, mx, my) => core.ur_details_render(w, h, mx, my, activeLayer()),
    click: clickDetails,
    selectTab: tab => {
      if (!core.ur_details_select(tab)) return;
      if ([1, 6, 7].includes(tab) && buildingTool()) toolbar.clear();
      draw(hovered);
    },
    close: () => {
      closeDetails();
      detailsButton.focus({ preventScroll: true });
      draw(hovered);
    },
    pick: beginDetailsPick,
    canPick: tab => founded && (tab !== 8 || activeLayer() === 28),
  });
  render.desktop.textures(new Uint8Array(core.memory.buffer, core.ur_scene_textures(), materialCount * 1024),
    new Float32Array(core.memory.buffer, core.ur_scene_emission_ptr(), materialCount * 4));
  // Desktop advances one street hour per real second at 1× speed.
  const day = calendar.daySeconds;
  const clockRate = day / 24;
  let clock = comparison && params.get('compare') === 'night' ? 20 * clockRate :
    demo === 'starter' ? 9 * clockRate : core.ur_initial_clock() / 1000;
  let motionTime = 0;
  let meshPhase = -1, meshTick = 0, meshCutSide = 0, requestedCutSide = 0;
  let meshBatches, lampBatches, waterBatches, archBatches;
  // The sea is meshed a block of parcels at a time, again only where the coast changes.
  const oceanCells = core.ur_ocean_cells(), oceanBlock = core.ur_ocean_block();
  const oceanBlocks = Math.ceil(oceanCells / oceanBlock);
  const oceanFloor = new Array(oceanBlocks).fill(new Uint32Array());
  const oceanSurface = oceanFloor.slice();
  const oceanDirty = new Set();
  let oceanPending = false, oceanDrawn = false, exposureSector = -1, waterSeconds = 0;
  function syncOcean() {
    const count = core.ur_ocean_sync();
    if (!count) return;
    for (const cell of new Uint32Array(core.memory.buffer, core.ur_ocean_changed_ptr(), count)) {
      oceanDirty.add(Math.floor(cell / oceanBlock));
    }
    oceanPending = true;
    exposureSector = -1;
  }
  function meshOcean(block) {
    const floor = [], surface = [];
    const end = Math.min((block + 1) * oceanBlock, oceanCells);
    // A block of dense reef takes more than one pass.
    for (let cell = block * oceanBlock; cell < end; cell = core.ur_ocean_next()) {
      const count = core.ur_scene_ocean(cell);
      const memory = core.memory.buffer;
      floor.push(new Uint32Array(memory, core.ur_scene_ptr(), count * 8).slice());
      surface.push(new Uint32Array(memory, core.ur_scene_water_ptr(), core.ur_scene_water_count() * 8).slice());
    }
    oceanFloor[block] = joinWords(floor);
    oceanSurface[block] = joinWords(surface);
    oceanDirty.delete(block);
  }
  let tunnelCutaway = false;
  const cutSide = () => tunnelCutaway ? 1 + Number(Math.sin(camera.yaw) >= 0) + 2 * Number(Math.cos(camera.yaw) >= 0) : 0;
  const hour = time => Math.floor((time % day) * 24 / day);
  const signalTick = () => Math.floor(motionTime * 2);
  const night = h => h >= 18 || h < 6;
  const poseCount = core.ur_scene_pose_count();
  if (poseCount !== rendererPoses) throw new Error(`The core poses ${poseCount} bodies; the renderer holds ${rendererPoses}.`);
  const dynamicFirst = core.ur_scene_dynamic_first();
  function uploadPoses(first, end) {
    const offset = core.ur_scene_poses() + first * 8 * 4;
    render.desktop.poses(new Float32Array(core.memory.buffer, offset, (end - first) * 8), first);
  }
  const volumeWords = core.ur_scene_volume_words();
  const deckWords = core.ur_scene_deck_words();
  render.desktop.configureSun(volumeWords, deckWords);
  let sceneVersion = 0, sceneUpdating = false, sceneReady = Promise.resolve(true);
  function rebuildScene(relight = false, windowLamps = false, keepReady = false) {
    const version = ++sceneVersion;
    const phase = clock, tick = signalTick();
    const side = requestedCutSide = cutSide();
    const batchSize = core.ur_scene_batch_size();
    const batchCount = Math.ceil(width * depth / batchSize);
    const pending = relight ? meshBatches.slice() : new Array(batchCount);
    const lights = relight ? lampBatches.slice() : new Array(batchCount);
    const waters = relight ? waterBatches.slice() : new Array(batchCount);
    const arches = relight ? archBatches.slice() : new Array(batchCount);
    let coastChecked = relight;
    const volumes = [];
    const decks = [];
    const cutMask = !relight && side ? new Uint8Array(width * depth) : null;
    let jobs = Array.from({ length: batchCount }, (_, batch) => batch);
    if (relight) {
      const changes = core.ur_scene_changes(meshPhase, phase, meshTick, tick, Number(windowLamps));
      const affected = new Uint8Array(core.memory.buffer, changes, batchCount);
      jobs = jobs.filter(batch => affected[batch]);
      if (!jobs.length) {
        meshPhase = phase;
        meshTick = tick;
        return;
      }
    }
    let next = 0;
    let finishScene;
    sceneReady = new Promise(resolve => { finishScene = resolve; });
    const { stats } = snapshot();
    const landingLots = stats[0] < 0 ? foundingLots : null;
    function loadFrame() {
      if (version !== sceneVersion) {
        finishScene(false);
        return;
      }
      if (settling) {
        requestAnimationFrame(loadFrame);
        return;
      }
      try {
        const start = performance.now();
        while (next < jobs.length && performance.now() - start < 6) {
          const batch = jobs[next++];
          const first = batch * batchSize;
          const count = core.ur_scene_batch(first, phase, tick, side);
          const memory = core.memory.buffer;
          pending[batch] = new Uint32Array(memory, core.ur_scene_ptr(), count * 8).slice();
          if (cutMask) cutMask.set(new Uint8Array(memory, core.ur_scene_cut_mask(), batchSize), first);
          waters[batch] = new Uint32Array(memory, core.ur_scene_water_ptr(), core.ur_scene_water_count() * 8).slice();
          arches[batch] = archVertices(new Float32Array(memory, core.ur_scene_arch_ptr(),
            core.ur_scene_arch_count() * archRecordWords));
          const lamps = core.ur_scene_static_count();
          if (render.desktop.usesSunVolumes) {
            volumes.push([first, new Uint32Array(memory, core.ur_scene_volume_ptr(), batchSize * 4 * volumeWords).slice()]);
            if (!relight) {
              const shapes = new Uint32Array(memory, core.ur_scene_decks_ptr(), batchSize * deckWords);
              for (let offset = 0; offset < shapes.length; offset += deckWords) {
                if (shapes[offset]) decks.push(shapes.slice(offset, offset + deckWords));
              }
            }
          }
          lights[batch] = new Float32Array(memory, core.ur_scene_static_ptr(), lamps * 4).slice();
        }
        if (next >= jobs.length && !coastChecked) {
          syncOcean();
          coastChecked = true;
        }
        while (next >= jobs.length && oceanDirty.size && performance.now() - start < 6) {
          meshOcean(oceanDirty.values().next().value);
        }
        if (next < jobs.length || !coastChecked || oceanDirty.size) requestAnimationFrame(loadFrame);
        else {
          uploadPoses(0, dynamicFirst);
          if (render.desktop.usesSunVolumes) render.desktop.sunVolumes(volumes, relight ? null : decks);
          render.desktop.staticLights(lights);
          render.desktop.replace(pending, landingLots);
          render.desktop.water(waters);
          render.desktop.arches(arches);
          if (oceanPending) {
            render.desktop.ocean(oceanFloor.slice(), oceanSurface.slice());
            oceanPending = false;
            oceanDrawn = true;
          }
          if (!relight) render.desktop.cutaway(cutMask);
          meshBatches = pending;
          lampBatches = lights;
          waterBatches = waters;
          archBatches = arches;
          meshPhase = phase;
          meshTick = tick;
          meshCutSide = side;
          sceneUpdating = false;
          if (isMapLoading()) updateFrameScene(0);
          draw(hovered);
          finishScene(true);
          if (comparison && render.desktop.usesSunVolumes) {
            let remaining = 63;
            function settleSun() {
              draw();
              if (--remaining > 0) requestAnimationFrame(settleSun);
              else document.documentElement.dataset.sceneReady = 'true';
            }
            requestAnimationFrame(settleSun);
          } else document.documentElement.dataset.sceneReady = 'true';
        }
      } catch (error) {
        sceneUpdating = false;
        finishScene(false);
        status.textContent = error.message;
        console.error(error);
      }
    }
    sceneUpdating = true;
    if (!relight && !keepReady) delete document.documentElement.dataset.sceneReady;
    requestAnimationFrame(loadFrame);
  }
  function loadMap() {
    showMapLoading('Assembling the island…');
    rebuildScene();
    const building = sceneReady;
    return building.then(ready => {
      if (building === sceneReady) {
        if (ready) finishMapLoading();
        else failMapLoading(status.textContent || 'Ur could not build the island.', () => {
          try { void loadMap(); } catch (error) { stopSimulation(error); }
        });
      }
      return ready;
    });
  }
  if (demo) {
    initialCamera = demo === 'traffic' ? trafficCamera : { ...regionCamera, cx: 76, cz: 156, zoom: 42 };
    Object.assign(camera, initialCamera);
  }

  let lastCaption = '';
  function updateCaption(month) {
    const streetHour = String(hour(clock)).padStart(2, '0');
    const caption = `M${month} · Day ${calendar.day + 1} · ${calendar.weekday}  ${streetHour}:00`;
    if (caption === lastCaption) return;
    city.textContent = lastCaption = caption;
    city.setAttribute('aria-description', caption);
    details.refresh();
  }

  const activeSpeed = () => core.ur_game_paused() ? 0 : core.ur_game_speed();

  function updateSpeedControls() {
    const selected = activeSpeed();
    for (const button of speedButtons) {
      button.disabled = failed || settling || saving || loading;
      button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === selected));
    }
  }

  function setSpeed(value) {
    if (failed || settling || saving || loading || !core.ur_set_game_speed(value)) return;
    lastFrame = undefined;
    updateSpeedControls();
    details.refresh();
  }

  function updateActions(harbour) {
    const locked = failed || settling;
    updateSpeedControls();
    updateEmergencyActions();
    if (!comparison) {
      undoButton.disabled = locked || saving || loading || core.ur_undo_count() === 0;
      loadButton.disabled = Boolean(demo) || locked || saving || loading;
      webMenu.disabled = loadButton.disabled;
      saveButton.disabled = !canSave();
      exportButton.disabled = saveButton.disabled;
      gameMenuButton.disabled = locked || saving || loading;
      detailsButton.disabled = city.disabled = gameMenuButton.disabled;
      inspectButton.disabled = locked || harbour < 0;
      inspectButton.setAttribute('aria-pressed', String(!inspectButton.disabled && !buildingTool()));
    }
  }

  function updateEmergencyActions() {
    const active = core.ur_active_emergencies();
    const events = [];
    if (active & 1) events.push('Evacuation in progress');
    if (active & 2) events.push(active & 4 ? 'Eruption in progress' : 'Volcano quiet');
    const description = events.join(' · ');
    if (emergencyStatus.textContent !== description) emergencyStatus.textContent = description;
    emergencyStatus.hidden = comparison || !active;
  }

  const detailsSelection = () => details.isOpen() ? core.ur_details_parcel() : inspectedLot;

  function draw(hover = -1) {
    const { stats, parcels } = snapshot();
    const [harbour, month] = stats;
    updateCaption(month);
    updateActions(harbour);
    updateEruptionMap();
    if (inspectedLot >= 0) placeInspection(parcels);
    render(parcels, harbour, hover, landing, camera, { preview: planMarks(), layerColors, eruption, inspectedLot: detailsSelection() });
  }

  function updateEruptionMap() {
    const revision = core.ur_eruption_revision();
    if (revision === eruptionRevision) return;
    eruptionRevision = revision;
    eruption = core.ur_active_emergencies() & 4
      ? new Uint8Array(core.memory.buffer, core.ur_eruption_lots(), width * depth).slice()
      : undefined;
  }

  function closeInspection() {
    inspectedLot = -1;
    inspector.hidden = true;
    timedInspection = false;
  }

  function buildingTool() {
    return Boolean(selected && selected.kind < 6);
  }

  function placeInspection(parcels) {
    const w = document.documentElement.clientWidth, h = document.documentElement.clientHeight;
    const rect = canvas.getBoundingClientRect();
    const col = inspectedLot % width, row = Math.floor(inspectedLot / width);
    const dx = col * 8 + 4 - camera.cx, dz = row * 8 + 4 - camera.cz;
    const height = parcels[inspectedLot * 3] * 0.25 - 3;
    const sin = Math.sin(camera.yaw), cos = Math.cos(camera.yaw);
    const scale = rect.width / (2 * camera.zoom);
    const halfTile = 4 * (Math.abs(cos) + Math.abs(sin));
    const x = rect.left + rect.width / 2 + (dx * cos - dz * sin + halfTile) * scale;
    const y = rect.top + rect.height / 2 - (height * 0.795 - (dx * sin + dz * cos - halfTile) * 0.607) * scale;
    const panelWidth = w < 350 ? w - 16 : 326;
    const extra = staffingControls.hidden ? 0 : 50;
    inspector.style.left = `${Math.max(8, x + panelWidth + 20 <= w ? x + 10 : w - panelWidth - 8)}px`;
    inspector.style.top = `${Math.max(125, Math.min(h - 303 - extra, y))}px`;
    inspector.style.visibility = x >= 0 && x <= w + 40 && y >= -40 && y <= h && w > 240 && h > 337 ? '' : 'hidden';
  }

  function refreshInspection(lot = inspectedLot) {
    if (!founded || buildingTool() || lot < 0) {
      closeInspection();
      return;
    }
    const currentHour = hour(clock);
    const { Title: title, 'Inspector header': header, ...details } = readInspector(core, lot, currentHour);
    if (!title) {
      closeInspection();
      return;
    }
    inspectedLot = lot;
    inspectedHour = currentHour;
    timedInspection = Object.hasOwn(details, 'Business hours') || Object.hasOwn(details, 'Power output');
    if (details.Status === title) delete details.Status;
    inspectorTitle.textContent = title;
    const [kind, subtitle] = header?.split('\n') ?? ['tile', ''];
    inspector.dataset.kind = kind;
    inspectorSubtitle.textContent = subtitle;
    if (subtitle) {
      delete details.Parcel;
      delete details.Temperature;
      delete details['Power received'];
    }
    inspectorRows.replaceChildren(...Object.entries(details).flatMap(([label, value]) => {
      const term = document.createElement('dt');
      const definition = document.createElement('dd');
      term.textContent = label;
      definition.textContent = value;
      return [term, definition];
    }));
    const { operation, target, capacity } = readFacilityControls(core);
    inspectorActions.hidden = !operation && capacity === 0;
    facilityOperation.hidden = !operation;
    facilityOperation.textContent = operation;
    staffingControls.hidden = capacity === 0;
    staffingDecrease.disabled = target === 0;
    staffingIncrease.disabled = target >= capacity;
    inspector.hidden = false;
    inspector.dataset.staffing = String(capacity > 0);
    placeInspection(snapshot().parcels);
  }

  function editFacility(action) {
    if (failed || inspectedLot < 0 || buildingTool()) return;
    try {
      if (!commands.facility(inspectedLot, action)) return;
      status.textContent = readString(core, core.ur_facility_message());
      refreshToolbar();
      refreshInspection();
      rebuildScene();
      draw(hovered);
    } catch (error) {
      stopSimulation(error);
    }
  }

  let lastFrame, animationFailed = false;
  // The 32 cloud bodies are meshed once; each frame only poses them.
  render.desktop.cloudMeshes(Array.from({ length: core.ur_cloud_count() }, (_, body) => {
    const count = core.ur_cloud_body(body);
    return new Uint32Array(core.memory.buffer, core.ur_cloud_quads(), count * 8).slice();
  }));
  // [step] is street time; [seconds] is real time, for falling rain and lightning.
  function updateFrameScene(step, seconds = 0) {
    const box = canvas.getBoundingClientRect();
    core.ur_set_view?.(camera.cx, camera.cz, camera.zoom, box.height ? box.width / box.height : 1.6, camera.yaw);
    core.ur_set_water_time?.(waterSeconds);
    const count = core.ur_scene_frame(motionTime, step, clock, meshCutSide, seconds);
    const memory = core.memory.buffer;
    const light = new Float32Array(memory, core.ur_scene_light(), 12);
    uploadPoses(dynamicFirst, poseCount);
    const sea = new Float32Array(memory, core.ur_sea_state(), 4).slice();
    render.desktop.sea(sea, waterSeconds);
    // Wave exposure follows the wind round the compass.
    const sector = windSector(sea[0], sea[1]);
    if (oceanDrawn && !sceneUpdating && sector !== exposureSector) {
      const pointer = core.ur_ocean_exposure(sector);
      if (pointer) {
        render.desktop.exposure(new Float32Array(core.memory.buffer, pointer, oceanCells));
        exposureSector = sector;
      }
    }
    render.desktop.weather(new Float32Array(core.memory.buffer, core.ur_weather(), weatherFloats));
    render.desktop.clouds(new Float32Array(core.memory.buffer, core.ur_cloud_poses(), core.ur_cloud_count() * 8));
    render.desktop.sprites?.(spriteVertices(new Float32Array(core.memory.buffer, core.ur_scene_sprites_ptr(),
      core.ur_scene_sprite_count() * archRecordWords)));
    render.desktop.movingModels?.(archVertices(new Float32Array(core.memory.buffer, core.ur_scene_models_ptr(),
      core.ur_scene_model_count() * archRecordWords)));
    render.desktop.frame(new Uint32Array(memory, core.ur_scene_ptr(), count * 8), light,
      new Float32Array(memory, core.ur_scene_lamps(), light[10] * 8));
  }

  function animate(now) {
    if (animationFailed || failed) return;
    if (!comparison) requestAnimationFrame(animate);
    if (settling && !document.hidden && !isMapLoading() && meshBatches) {
      // The day settles a share per frame; keep drawing the still city so the
      // camera and the page stay smooth while it does.
      lastFrame = undefined;
      try {
        const { stats, parcels } = snapshot();
        render(parcels, stats[0], hovered, landing, camera,
          { preview, layerColors, eruption, inspectedLot: detailsSelection(), paused: true });
      } catch (error) {
        console.error(error);
      }
      return;
    }
    if (settling || document.hidden || isMapLoading() || !meshBatches) { lastFrame = undefined; return; }
    const dt = lastFrame === undefined || gameMenu.isOpen() || pointer || pendingCut || saving || loading
      ? 0 : Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    try {
      const speed = activeSpeed();
      const step = founded ? dt * speed : 0;
      // Waves run in real time at any game speed and stand still while paused.
      if (speed > 0 || !founded) waterSeconds += dt;
      motionTime += step;
      const elapsed = clock + step * clockRate;
      const midnight = elapsed >= day && demo !== 'traffic';
      clock = midnight ? day - 0.001 : elapsed % day;
      const emergency = core.ur_active_emergencies();
      if (dt > 0 && speed > 0 && emergency) {
        core.ur_set_street_clock(clock);
        // Round the endpoints to avoid accumulating sub-millisecond drift.
        const milliseconds = Math.round(now) - Math.round(now - dt * 1000);
        if (core.ur_step_emergencies(milliseconds, 0)) {
          refreshToolbar();
          refreshInspection();
          rebuildScene();
          draw(hovered);
        }
      }
      if (emergency) updateEmergencyActions();
      if (midnight) {
        void settleDay(elapsed - day);
        return;
      }
      updateFrameScene(step, dt);
      const currentHour = hour(clock), meshHour = hour(meshPhase);
      if (timedInspection && currentHour !== inspectedHour) refreshInspection();
      const lightingChanged = currentHour !== meshHour && (night(currentHour) || night(meshHour));
      if ((lightingChanged || signalTick() !== meshTick) && !sceneUpdating && document.documentElement.dataset.sceneReady) {
        rebuildScene(true);
      }
      const { stats, parcels } = snapshot();
      updateCaption(stats[1]);
      updateEruptionMap();
      render(parcels, stats[0], hovered, landing, camera,
        { preview, layerColors, eruption, inspectedLot: detailsSelection(), paused: step === 0 });
    } catch (error) {
      animationFailed = true;
      status.textContent = error.message;
      console.error(error);
    }
  }

  function refreshToolbar() {
    const [harbour, , cash] = snapshot().stats;
    calendar = readCalendar(core);
    founded = harbour >= 0;
    if (comparison) return;
    city.title = `${calendar.weather} · ${calendar.temperature} °C · Soil moisture ${calendar.soilMoisture}%`;
    refreshOverview(cash);
    const rows = founded ? readCatalog(core) : [];
    const next = toolbar.update(rows, founded, cash);
    if ((selected?.group !== next?.group) || (selected?.page !== next?.page) || (selected?.tool !== next?.tool)) {
      chooseTool(next);
    } else if (next) {
      selected = next;
      if (cardLayer(selected)) showLayer(selected);
    }
    details.refresh();
  }

  function refreshOverview(cash) {
    const { step, residents, employed, jobs, housing, shops, work, unemployed, projectedNet, revenue,
      title, instruction, detail } = readOverview(core);
    const money = value => `${value < 0 ? '−' : ''}$${Math.abs(value).toLocaleString()}`;
    cityResidents.textContent = residents.toLocaleString();
    cityJobs.textContent = `${employed.toLocaleString()} / ${jobs.toLocaleString()}`;
    cityJobseekers.textContent = `${unemployed.toLocaleString()} seeking work`;
    cityTreasury.textContent = money(cash);
    cityNet.textContent = `${projectedNet >= 0 ? '+' : ''}${money(projectedNet)}`;
    cityNet.dataset.loss = String(projectedNet < 0);
    cityRevenue.textContent = `Revenue ${money(revenue)}`;
    overview.hidden = !founded;
    housingDemand.value = housing;
    shopDemand.value = shops;
    jobDemand.value = work;
    starterGuide.hidden = starterTipsHidden || (founded && step === 0);
    if (starterGuide.hidden) return;
    const heading = founded ? title : 'Found a harbour';
    if (starterTitle.textContent !== heading) starterTitle.textContent = heading;
    starterInstruction.textContent = founded ? instruction : foundingMessage;
    starterDetail.textContent = !founded ? '' :
      narrow.matches && step === 2 ? 'Tap two parcels inland from the harbour, then tap Build.' : detail;
  }

  function stopSimulation(error) {
    failed = true;
    status.textContent = 'Simulation stopped. Reload to resume your last save or start a new city.';
    updateActions(-1);
    closeInspection();
    canvas.style.pointerEvents = 'none';
    toolbarPanel.hidden = true;
    if (isMapLoading()) failMapLoading(status.textContent);
    console.error(error);
  }

  function canSave() {
    return !demo && !failed && !settling && !saving && !loading;
  }

  async function saveCity(slot, overwrite) {
    if (!canSave()) return false;
    saving = true;
    updateActions(snapshot().stats[0]);
    try {
      core.ur_set_street_clock(clock);
      const savedAt = localSaveTime(new Date());
      const bytes = saves.save(camera);
      let thumbnail = '';
      try {
        const ready = !sceneUpdating || await withDeadline(sceneReady, 2000, 'The scene took too long to refresh.');
        if (ready && meshBatches && !sceneUpdating) {
          updateFrameScene(0);
          draw();
          thumbnail = captureSaveThumbnail(canvas);
        }
      } catch (error) {
        console.warn('Could not capture the save preview.', error);
      }
      const saved = withSavePreview(bytes, savedAt, thumbnail, cityName);
      await writeSavedCity(slot, saved, overwrite);
      if (slot !== autosaveSlot) status.textContent = 'City saved in this browser.';
      return describeSavedCity(saved);
    } catch (error) {
      if (error.name === 'ConstraintError') return 'occupied';
      status.textContent = `Could not ${slot === autosaveSlot ? 'autosave' : 'save the city'}. ${error.message}`;
      return false;
    } finally {
      saving = false;
      updateActions(snapshot().stats[0]);
    }
  }

  function resetCity(cityCamera, message, name) {
    const [harbour] = snapshot().stats;
    cityName = name;
    clock = core.ur_initial_clock() / 1000;
    motionTime = 0;
    lastFrame = undefined;
    foundingLots = readLandings();
    hovered = -1;
    parcel.textContent = '';
    clearDraft();
    closeDetails();
    closeInspection();
    toolbar.clear();
    restoreCamera(cityCamera, harbour);
    refreshToolbar();
    status.textContent = message;
    void loadMap();
  }

  function newRegion(name, ...settings) {
    try {
      if (!core.ur_start_region(...settings)) return false;
      resetCity(null, foundingMessage, name);
      return true;
    } catch (error) {
      stopSimulation(error);
      return false;
    }
  }

  function startScenario(scenario, briefing, name) {
    try {
      if (!core.ur_start_scenario(scenario)) return false;
      const [cx, cz, zoom, yaw] = new Float64Array(core.memory.buffer, core.ur_saved_camera(), 4);
      resetCity({ cx, cz, zoom, yaw }, briefing, name);
      return true;
    } catch (error) {
      stopSimulation(error);
      return false;
    }
  }

  async function loadBrowserCity(slot) {
    if (!canSave()) return false;
    loading = true;
    updateActions(snapshot().stats[0]);
    try {
      const bytes = await readSavedCity(slot);
      if (!bytes) return false;
      const loaded = saves.load(savePayload(bytes));
      resetCity(loaded.camera, 'Saved city resumed.', describeSavedCity(bytes)?.name ?? '');
      return true;
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) stopSimulation(error);
      else status.textContent = `Could not load the city. ${error.message}`;
      return false;
    } finally {
      loading = false;
      updateActions(snapshot().stats[0]);
    }
  }

  function exportCity() {
    if (exportButton.disabled) return;
    try {
      const bytes = saves.save(camera);
      const file = new Blob([cityName ? withSavePreview(bytes, '', '', cityName) : bytes], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      const fileName = cityName.replace(/[<>:"/\\|?*]+/g, '-').replace(/^[\s.-]+|[\s.-]+$/g, '');
      link.download = `ur-${fileName ? fileName + '-' : ''}month-${snapshot().stats[1]}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = 'City file exported.';
    } catch (error) {
      status.textContent = `Could not export the city. ${error.message}`;
    }
  }

  async function loadCityFile() {
    const file = cityFile.files[0];
    cityFile.value = '';
    if (!file || loadButton.disabled) return;
    loading = true;
    updateActions(snapshot().stats[0]);
    try {
      if (!file.size || file.size > maxCityFileBytes) throw new Error('Choose a valid city save file.');
      const raw = new Uint8Array(await file.arrayBuffer());
      const bytes = savePayload(raw);
      if (bytes.byteLength > maxSaveBytes) throw new Error('The city save is larger than 8 MiB.');
      if (failed || (founded && !window.confirm('Replace the current city with this file? Unsaved edits will be lost.'))) return;
      const loaded = saves.load(bytes);
      if (gameMenu.isOpen()) gameMenu.close();
      resetCity(loaded.camera, 'City file loaded.', describeSavedCity(raw)?.name ?? '');
    } catch (error) {
      if (error instanceof WebAssembly.RuntimeError) stopSimulation(error);
      else status.textContent = `Could not load the city. ${error.message}`;
    } finally {
      loading = false;
      updateActions(snapshot().stats[0]);
    }
  }

  function undoCity() {
    if (failed || settling || saving || loading || !core.ur_undo_count()) return;
    try {
      const previousMonth = snapshot().stats[1];
      if (!commands.undo()) return;
      // Undo took back the chain's last segment: it carries on from the end before it.
      if (chaining() && chain.segments > 0) chain.undo();
      tappedLot = -1;
      const [harbour, month] = snapshot().stats;
      clock = core.ur_initial_clock() / 1000;
      motionTime = 0;
      lastFrame = undefined;
      foundingLots = readLandings();
      clearDraft();
      hovered = -1;
      parcel.textContent = '';
      refreshToolbar();
      refreshInspection();
      if (harbour < 0) {
        initialCamera = defaultCamera;
        Object.assign(camera, initialCamera);
        status.textContent = 'Harbour founding undone.';
      } else {
        status.textContent = month < previousMonth ? `City restored to month ${month}.` : 'Last city edit undone.';
      }
      rebuildScene();
      draw();
    } catch (error) {
      stopSimulation(error);
    }
  }

  async function settleDay(remaining) {
    const monthly = calendar.day + 1 === calendar.daysPerMonth;
    const previousStatus = status.textContent;
    try {
      const sandDay = core.ur_sand_day();
      const wasInsolvent = Boolean(core.ur_insolvency_notice());
      if (!commands.beginDay()) throw new Error('The game could not start calendar settlement.');
      settling = true;
      canvas.inert = detailsHost.inert = inspector.inert = toolbarPanel.inert = planControls.inert = true;
      if (monthly) status.textContent = 'Settling the month…';
      clearTimeout(previewTimer);
      previewTimer = 0;
      previewRequest = null;
      updateActions(snapshot().stats[0]);

      let progress = dayProgress.pending;
      while (progress === dayProgress.pending) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const deadline = performance.now() + 8;
        do {
          progress = commands.stepDay();
        } while (progress === dayProgress.pending && performance.now() < deadline);
      }
      if (progress !== dayProgress.settled) throw new Error('Calendar settlement stopped unexpectedly.');

      settling = false;
      clock = core.ur_initial_clock() / 1000 + remaining;
      core.ur_set_street_clock(clock);
      refreshToolbar();
      refreshInspection();
      const settled = monthly ? `Month ${snapshot().stats[1]} settled.` : previousStatus;
      status.textContent = core.ur_sand_day() > sandDay ? 'A coastal storm passed.' : settled;
      if (core.ur_day_scene_changed()) rebuildScene(false, false, true);
      draw(hovered);
      if (!demo) await saveCity(autosaveSlot, true);
      if (!wasInsolvent) {
        const notice = readString(core, core.ur_insolvency_notice());
        if (notice) gameMenu.open(true, notice);
      }
    } catch (error) {
      stopSimulation(error);
    } finally {
      settling = false;
      canvas.inert = detailsHost.inert = inspector.inert = toolbarPanel.inert = planControls.inert = false;
      updateActions(snapshot().stats[0]);
      if (!failed) queuePreview(hovered);
    }
  }

  function focusOnHarbour(harbour) {
    initialCamera = { ...regionCamera, cx: harbour % width * 8 + 4,
      cz: Math.floor(harbour / width) * 8 + 4, zoom: 60 };
    Object.assign(camera, initialCamera);
  }

  function restoreCamera(savedCamera, harbour) {
    if (!savedCamera && harbour >= 0) focusOnHarbour(harbour);
    else {
      initialCamera = savedCamera ?? defaultCamera;
      Object.assign(camera, initialCamera);
    }
  }

  function foundHarbour(lot) {
    try {
      if (!commands.found(lot)) {
        status.textContent = 'Choose a highlighted shoreline parcel.';
        return;
      }
      const { stats } = snapshot();
      clock = core.ur_initial_clock() / 1000;
      focusOnHarbour(stats[0]);
      refreshToolbar();
      status.textContent = starterTipsHidden ? '' : foundedNotice;
      rebuildScene();
      draw(lot);
    } catch (error) {
      stopSimulation(error);
    }
  }

  function setCutaway(active) {
    if (active === tunnelCutaway) return;
    tunnelCutaway = active;
    if (active) {
      layerLegend.textContent = 'Tunnel cutaway. Press T to return to the surface.';
    }
    layerLegend.hidden = !active;
    rebuildScene();
  }

  // A map layer card shows its layer; a utility tool shows the network it
  // builds (water, sewer or power), as the desktop does.
  function cardLayer(card) {
    if (!card) return 0;
    if (card.kind === 6) return card.tool === tunnelLayer ? 0 : card.tool;
    return founded ? core.ur_tool_layer_of(card.tool) : 0;
  }
  // ur_read_layer leaves the network in the scene buffer: copy it before the next batch or frame.
  function showNetwork() {
    const count = core.ur_network_count();
    render.desktop.network?.(new Uint32Array(core.memory.buffer, core.ur_network_ptr(), count * 8).slice());
  }
  function hideNetwork() { render.desktop.network?.(new Uint32Array(0)); }

  function showLayer(card) {
    const id = cardLayer(card);
    if (id !== 0 && core.ur_read_layer(id)) {
      showNetwork();
      layerColors = new Uint8Array(core.memory.buffer, core.ur_layer_colors(), width * depth * 4).slice();
      if (id === 7) {
        for (let offset = 0; offset < layerColors.length; offset += 4) {
          if (layerColors[offset + 3]) layerColors.set([167, 121, 213], offset);
        }
      }
      const parcelLegend = {
        4: 'Amber: low pollution · Orange to red: higher concentrations',
        5: 'Blue marks groundwater',
        38: 'Pale blue: lighter rain · Deeper blue: heavier rain',
      };
      layerLegend.textContent = parcelLegend[id] ?? readString(core, core.ur_layer_legend());
      layerLegend.hidden = !layerLegend.textContent;
    } else {
      layerColors = null;
      hideNetwork();
      layerLegend.hidden = true;
      if (card.kind === 6 && card.tool !== 0) status.textContent = `${card.name} is unavailable in the browser.`;
    }
  }

  const chainTool = () => Boolean(selected) && (selected.kind === 3 || selected.tool === 127);
  const chaining = () => chainTool() && ['straight', 'curve', 'freeform'].includes(chainMode);
  const guided = () => selected?.kind === 2 || (selected?.kind === 3 && mode > 0) ||
    (selected?.kind === 4 && waypoints);
  const freeform = () => selected?.kind === 3 && mode === 8;
  const layout = () => selected?.kind === 3 && (mode === 2 || mode === 3);
  const dragging = () => selected?.kind === 1 || (selected?.kind === 3 && mode === 0) ||
    (selected?.kind === 4 && !waypoints);
  const pinLimit = () => selected?.kind === 2 ? 2 :
    selected?.kind === 3 && mode === 7 ? 3 :
      selected?.kind === 3 && mode >= 2 && mode !== 8 ? 2 : maxPins;
  const enoughPins = () => {
    if (selected?.kind === 3 && (mode === 1 || mode === 4)) return pins.length >= 1;
    return pins.length >= (selected?.kind === 3 && mode === 7 ? 3 : 2);
  };

  function message(text, invalid = false) {
    planMessage.dataset.invalid = String(invalid);
    if (!planHelp.hidden && text === planHelp.textContent) text = '';
    if (selected?.kind === 3 && mode === 0 && text && text !== instructions()) status.textContent = text;
    if (planMessage.textContent !== text) planMessage.textContent = text;
  }

  function instructions() {
    if (chaining()) {
      const start = narrow.matches ? 'Tap to start' : 'Click to start';
      if (chainMode === 'curve') return `${start} · click a bend, then the end · Esc or right-click stops`;
      if (narrow.matches) return 'Tap to start · tap where a segment ends, then tap it again to build · Cancel stops';
      return `${start} · each click builds a segment and carries on · Esc or right-click stops`;
    }
    if (selected?.kind === 2) {
      if (selected.tool === 125) return 'Pin aligned streets up to 448 m apart. Raise the deck to clear ships.';
      if (selected.tool === 126) return 'Center on two water parcels. Both leaves rise for approaching ships.';
      if (selected.tool === 124) return 'Pin two aligned streets. Rise is measured above the higher approach.';
      return 'Set two portals on the same axis. Drag either to adjust.';
    }
    if (selected?.kind === 3 && (mode === 5 || mode === 6)) {
      if (!narrow.matches) return 'Click a start and end · Enter builds and continues from the end';
      if (pins.length === 0) return 'Tap a parcel to start the road.';
      return pins.length === 1 ? 'Tap where the road should end.' : 'Drag a pin to adjust. Tap Build to place the road.';
    }
    if (selected?.kind === 3 && mode === 7) return 'Pin the start, bend handle and end · Drag pins to adjust';
    if (selected?.kind === 3 && mode === 1) return 'Click to add pins · Drag to move · R flips bend · Right-click removes last';
    if (selected?.kind === 3 && mode === 4) return 'Click a street between junctions. Click farther along to extend.';
    if (freeform()) return 'Drag to draw · Release to review · Enter builds';
    if (layout()) return 'Drag out the corners. Drag either corner to resize.';
    if (guided()) return 'Place pins, then choose Build.';
    if (dragging()) return 'Drag across parcels and release to build.';
    if (selected?.kind === 5) return 'Choose a sidewalk spot on a straight street.';
    return 'Click a parcel to build.';
  }

  function updatePlanActions() {
    if (!planHelp.hidden) planHelp.textContent = instructions();
    planBuild.hidden = chaining() ? tappedLot < 0 : !guided() || pendingCut !== null;
    planBuild.disabled = chaining() ? !chainReport?.valid || !chainReport.changed : !enoughPins() || !preview?.valid || !preview.changed;
    planRemove.hidden = !guided() || !pins.length || pendingCut !== null;
    planConfirm.hidden = pendingCut === null;
    planCancel.hidden = chaining() ? chain.state === 'idle' : !guided() && pendingCut === null;
    planCancel.disabled = chaining() ? false : !pins.length && pendingCut === null;
    planSnap.hidden = !guided() || selected?.kind === 4 || pendingCut !== null;
    planSnap.setAttribute('aria-pressed', String(snap));
    for (const control of planOptions.querySelectorAll('input, select, button')) {
      control.disabled = pendingCut !== null || control.dataset.locked === 'true';
    }
  }

  function clearDraft() {
    showGhost(null);
    clearTimeout(previewTimer);
    previewTimer = 0;
    previewRequest = null;
    pins = [];
    pendingCut = null;
    pointer = null;
    preview = null;
    showPlanDetails(null);
    updatePlanActions();
    if (selected?.kind < 6) message(instructions());
  }

  function option(label, control) {
    const item = document.createElement('label');
    item.append(document.createTextNode(label), control);
    return item;
  }

  function choice(label, name, values, value, change) {
    const select = document.createElement('select');
    select.id = name;
    for (const [id, title] of values) select.add(new Option(title, id));
    select.value = value;
    select.addEventListener('change', () => change(Number(select.value)));
    return option(label, select);
  }

  function toggle(label, name, value, change) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = name;
    checkbox.checked = value;
    checkbox.addEventListener('change', () => change(checkbox.checked));
    return option(label, checkbox);
  }

  function stepper(name, suffix, min, max, value, change) {
    const output = document.createElement('output');
    function control(step, glyph, label) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = glyph;
      button.setAttribute('aria-label', label);
      button.addEventListener('click', () => {
        value += step;
        refresh();
        change(value);
        queuePreview(hovered);
      });
      return button;
    }
    const down = control(-1, '−', `Decrease ${name}`);
    const up = control(1, '+', `Increase ${name}`);
    function refresh() {
      output.value = `${value} ${suffix}`;
      down.disabled = value <= min;
      up.disabled = value >= max;
    }
    refresh();
    planAdjustments.append(down, output, up);
  }

  function showPlanOptions() {
    planControls.hidden = !selected || selected.kind >= 6;
    planOptions.replaceChildren();
    planAdjustments.replaceChildren();
    if (planControls.hidden) return;
    planHelp.hidden = !((guided() || chaining()) && selected.kind !== 4);
    planHelp.textContent = planHelp.hidden ? '' : instructions();
    if (!planHelp.hidden && planMessage.textContent === planHelp.textContent) message('');
    planControls.classList.toggle('road-planner', selected.kind === 2 || selected.kind === 3);
    planControls.classList.toggle('quick-planner', selected.kind === 3 && mode === 0);
    planControls.classList.toggle('crossing-planner', selected.kind === 2);
    planControls.classList.toggle('replace-planner', selected.kind === 3 && mode === 4);
    planTool.textContent = selected.name;
    if (selected.kind === 2) {
      const tabs = document.createElement('div');
      tabs.className = 'route-tabs crossing-tabs';
      for (const [tool, label] of crossings) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.crossing = tool;
        button.textContent = label;
        button.dataset.locked = String(!toolbar.crossingEnabled(tool));
        button.disabled = button.dataset.locked === 'true';
        button.setAttribute('aria-pressed', String(selected.tool === tool));
        button.addEventListener('click', () => {
          toolbar.pickCrossing(tool);
          planOptions.querySelector(`[data-crossing="${tool}"]`)?.focus({ preventScroll: true });
        });
        tabs.append(button);
      }
      planOptions.append(tabs);
      if (selected.maxRise > selected.minRise) {
        stepper('rise', 'm rise', selected.minRise, selected.maxRise, rise, value => { rise = value; });
      }
    }
    if (chainTool()) planOptions.append(modeBar());
    if (selected.kind === 3 && !chainTool()) {
      for (const indexes of [[5, 6, 7, 8, 0], [1, 2, 3, 4]]) {
        const tabs = document.createElement('div');
        tabs.className = `route-tabs ${indexes.length === 5 ? 'street-tabs' : 'layout-tabs'}`;
        for (const index of indexes) {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.route = index;
          button.textContent = index === 4 ? 'Replace' : streetModes[index];
          button.setAttribute('aria-pressed', String(index === mode));
          button.addEventListener('click', () => {
            mode = index === 4 && selected.tool === 33 ? 0 : index;
            clearDraft();
            showPlanOptions();
            updatePlanActions();
            planOptions.querySelector(`[data-route="${index}"]`).focus({ preventScroll: true });
            queuePreview(hovered);
          });
          tabs.append(button);
        }
        planOptions.append(tabs);
      }
      if (mode === 3) {
        stepper('spacing', 'parcels', 2, 16, spacing, value => { spacing = value; });
      }
    }
    if (selected.kind === 4) {
      planOptions.append(toggle('Flip bend [R]', 'utility-flip', flip, value => {
        flip = value;
        queuePreview(hovered);
      }));
      if ([18, 26].includes(selected.tool)) {
        planOptions.append(toggle('Follow streets [F]', 'utility-follow', follow, value => {
          follow = value;
          queuePreview(hovered);
        }));
      }
      planOptions.append(toggle('Waypoints [G]', 'utility-waypoints', waypoints, value => {
        waypoints = value;
        clearDraft();
        queuePreview(hovered);
      }));
    }
    if (selected.kind === 5) {
      planOptions.append(choice('Sidewalk spot', 'sidewalk-spot',
        [[0, '1'], [1, '2'], [2, '3'], [3, '4']], spot, value => {
          spot = value;
          queuePreview(hovered);
        }));
    }
  }

  // The road and canal mode bar: how the next segment is placed, with Upgrade and Advanced for streets.
  const chainModes = {
    straight: ['Straight', 'Each click builds a straight segment, snapped to the grid lines and diagonals. Hold Shift for any angle.'],
    curve: ['Curve', 'Click a bend point, then the end: the segment sweeps through the bend.'],
    freeform: ['Freeform', 'Click the end: the segment curves on smoothly from the last one.'],
    upgrade: ['Upgrade', 'Click a street, then click or drag farther along it to change it to this type.'],
  };
  const advancedModes = { block: ['Block', 2], grid: ['Grid', 3] };
  function modeBar() {
    const bar = document.createElement('div');
    bar.className = 'route-tabs mode-bar';
    bar.id = 'plan-modes';
    const names = selected.tool === 127 ? ['straight', 'curve', 'freeform'] : Object.keys(chainModes);
    for (const name of names) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.chainMode = name;
      button.textContent = chainModes[name][0];
      button.title = chainModes[name][1];
      button.setAttribute('aria-pressed', String(chainMode === name));
      button.addEventListener('click', () => setChainMode(name));
      bar.append(button);
    }
    if (selected.tool !== 127) {
      const advanced = document.createElement('select');
      advanced.id = 'plan-advanced';
      advanced.title = 'Lay out a block or a street grid';
      advanced.append(new Option('Advanced ▾', ''), ...Object.entries(advancedModes).map(([key, [label]]) => new Option(label, key)));
      advanced.value = advancedModes[chainMode] ? chainMode : '';
      advanced.addEventListener('change', () => setChainMode(advanced.value || 'straight'));
      bar.append(advanced);
      if (mode === 3) stepper('spacing', 'parcels', 2, 16, spacing, value => { spacing = value; });
    }
    return bar;
  }
  function setChainMode(name) {
    chainMode = name;
    mode = name === 'upgrade' ? 4 : advancedModes[name]?.[1] ?? 0;
    chain.cancel();
    if (chainModes[name] && name !== 'upgrade') chain.setMode(name);
    chainReport = null;
    tappedLot = -1;
    clearDraft();
    showHint(name);
    showPlanOptions();
    updatePlanActions();
    updateCursorLabel();
    planOptions.querySelector(`[data-chain-mode="${name}"]`)?.focus({ preventScroll: true });
    queuePreview(hovered);
  }
  // The first time a mode is chosen, say how it places a segment.
  function showHint(name) {
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem('ur.toolHints') || '{}'); } catch {}
    if (seen[name]) return;
    status.textContent = chainModes[name]?.[1] ?? '';
    seen[name] = 1;
    try { localStorage.setItem('ur.toolHints', JSON.stringify(seen)); } catch {}
  }
  function chainRequest(plan, commit) {
    const lots = commit ? [...plan.pins, plan.target] : plan.pins;
    return { tool: selected.tool, anchor: plan.pins[0], target: plan.target, mode: plan.mode, spacing, rise, spot: 0,
      flags: 0, points: lots.map(lot => ({ lot, flip: false })) };
  }
  function chainClick(lot, shift, touch = false) {
    const step = chain.click(lot, { shift, touch });
    tappedLot = step.action === 'preview' ? lot : -1;
    if (step.action === 'build') buildSegment(step.plan);
    else if (step.action === 'end') cancelChain();
    else {
      updatePlanActions();
      queuePreview(lot);
    }
  }
  function buildSegment(plan) {
    try {
      const report = makePlan(chainRequest(plan, 1), 1);
      if (!report) return;
      if (!report.committed) {
        chainReport = report;
        showPlan(report);
        updateCursorLabel();
        return;
      }
      chain.built(report.end >= 0 ? report.end : plan.target);
      tappedLot = -1;
      chainReport = null;
      showGhost(null);
      refreshToolbar();
      status.textContent = report.explanation || `${selected.name} built.`;
      updatePlanActions();
      rebuildScene();
      queuePreview(hovered);
    } catch (error) {
      stopSimulation(error);
    }
  }
  function cancelChain() {
    chain.cancel();
    chainReport = null;
    showGhost(null);
    tappedLot = -1;
    clearDraft();
    updateCursorLabel();
    draw(hovered);
  }
  // The planned segment as a see-through ghost of what it builds (ur_plan_ghost per parcel); a refused
  // segment keeps the red parcel marks instead. Without a ghost-capable renderer the marks stay.
  const ghostSlot = 30000;
  function showGhost(report) {
    const draw = render.desktop.ghost;
    if (!draw) return;
    if (!report?.valid || !report.changed || !ghosted()) {
      draw(new Uint32Array(0), null);
      return;
    }
    const pieces = [];
    for (let lot = 0; lot < report.tiles.length; lot++) {
      if (!report.tiles[lot]) continue;
      const count = core.ur_plan_ghost(lot);
      if (!count) continue;
      const words = new Uint32Array(core.memory.buffer, core.ur_scene_ptr(), count * 8).slice();
      for (let i = 7; i < words.length; i += 8) words[i] = ghostSlot;
      pieces.push(words);
    }
    core.ur_plan_ghost_done();
    draw(joinWords(pieces), report.tiles);
  }
  // Chained roads and canals, and the crossing tools, show their plan as a ghost.
  const ghosted = () => chaining() || selected?.kind === 2;
  // The parcel marks a plan shows: a ghosted segment needs none.
  function planMarks() {
    return ghosted() && render.desktop.ghost && preview?.valid ? null : preview;
  }
  // Length, cost and slope (a road's steepest step, a canal's most earth moved) beside the cursor.
  function updateCursorLabel() {
    const report = chaining() && chain.state === 'chaining' ? chainReport : null;
    cursorLabel.hidden = !report;
    if (!report) return;
    const canal = selected.tool === 127;
    cursorLabel.dataset.invalid = String(!report.valid);
    cursorLabel.textContent = !report.valid ? report.explanation :
      [`${report.tileCount * 8} m`, `$${report.cost.toLocaleString()}`,
        canal ? `earthworks ${report.rise / 4} m` : `slope ${report.rise}`].join(' · ');
    cursorLabel.style.left = `${cursorX + 18}px`;
    cursorLabel.style.top = `${cursorY + 18}px`;
  }

  function chooseTool(card, retainPins = false) {
    const previousPins = retainPins && selected?.kind === 2 ? pins : [];
    selected = card;
    if (card) closeInspection();
    mode = 0;
    chainMode = 'straight';
    chain = createChain();
    chainReport = null;
    tappedLot = -1;
    spacing = 4;
    rise = card?.rise ?? 0;
    spot = 0;
    flip = false;
    follow = false;
    waypoints = false;
    clearDraft();
    pins = previousPins;
    layerColors = null;
    const cutawayCard = card?.group === 7 && card.tool === tunnelLayer;
    setCutaway(cutawayCard || (tunnelCutaway && (card?.kind === 2 || card?.tool === 54)));
    layerLegend.hidden = !tunnelCutaway;
    if (cardLayer(card) && !cutawayCard) showLayer(card);
    else hideNetwork();
    showPlanOptions();
    updatePlanActions();
    details.refresh();
    draw(hovered);
    queuePreview(hovered);
  }

  function planRequest({ anchor, target, path = pins }) {
    const points = selected.kind === 4 ? path.slice(1) : path;
    return {
      tool: selected.tool, anchor, target, mode: selected.kind === 3 ? mode : 0,
      spacing, rise, spot, flags: Number(flip) | (Number(follow) << 1) | (Number(bypassSnap) << 2),
      points: points.map(point => ({ ...point })),
    };
  }

  function makePlan(request, commit) {
    if (!commands.plan(request, commit)) return null;
    const [valid, changed, committed, cost, blocked, upkeep, rise, tileCount, end] = new Int32Array(core.memory.buffer, core.ur_plan_result(), 9);
    const explanation = readString(core, core.ur_plan_message());
    const tiles = new Uint8Array(core.memory.buffer, core.ur_plan_tiles(), width * depth).slice();
    const impacts = readString(core, core.ur_plan_impacts());
    const clearance = readString(core, core.ur_plan_clearance());
    const profile = core.ur_plan_profile();
    const samples = profile ? new Float32Array(core.memory.buffer, profile, 46 * 3).slice() : null;
    return { valid, changed, committed, cost, blocked, upkeep, rise, tileCount, end, explanation, tiles, impacts, clearance, samples };
  }

  function showPlanDetails(report) {
    for (const [element, value] of [[planImpacts, report?.impacts], [planClearance, report?.clearance]]) {
      if (element.textContent !== (value ?? '')) element.textContent = value ?? '';
      element.hidden = !value;
    }
    const samples = report?.samples;
    planProfile.hidden = !samples;
    if (!samples) return;
    const ctx = planProfile.getContext('2d');
    ctx.clearRect(0, 0, planProfile.width, planProfile.height);
    for (let i = 0; i < samples.length; i += 3) {
      const x = i / 3 * 8.6;
      const ground = samples[i], deck = samples[i + 1];
      ctx.fillStyle = samples[i + 2] > 0 ? 'rgb(20% 37% 34% / .93)' : 'rgb(15% 42% 57% / .93)';
      ctx.fillRect(x, ground, 8.8, 47 - ground);
      ctx.fillStyle = 'rgb(55% 95% 86%)';
      ctx.fillRect(x, deck, 8.8, 2);
    }
  }

  function showPlan(report) {
    preview = report;
    updatePlanActions();
    showPlanDetails(report);
    if (!report) {
      message(instructions());
      return;
    }
    const price = report.cost > 0 ? `$${report.cost.toLocaleString()}` : '';
    const monthly = report.upkeep !== 0 ? `$${report.upkeep.toLocaleString()}/mo change` : '';
    message(report.explanation || [price, monthly].filter(Boolean).join(' · ') || instructions(), !report.valid);
  }

  function finishPlan(input, commit = 1) {
    try {
      const request = commit === 2 ? input : planRequest(input);
      const report = makePlan(request, commit);
      if (!report) return;
      if (report.committed) {
        const name = selected.name;
        const last = pins.at(-1);
        showPlan(report);
        clearDraft();
        if (selected.kind === 3 && (mode === 5 || mode === 6) && last) pins = [last];
        refreshToolbar();
        status.textContent = report.explanation || `${name} built.`;
        updatePlanActions();
        rebuildScene();
      } else {
        if (commit === 1 && report.valid && report.changed && report.explanation && [19, 27].includes(selected.tool)) {
          pendingCut = request;
        }
        showPlan(report);
        updatePlanActions();
      }
      draw(hovered);
    } catch (error) {
      stopSimulation(error);
    }
  }

  function commitPins() {
    if (!selected || !guided() || !enoughPins() || pendingCut) return;
    finishPlan({ anchor: pins[0].lot, target: -1 });
  }

  function removePin() {
    if (!pins.length || pendingCut || pointer) return;
    pins.pop();
    updatePlanActions();
    queuePreview(hovered);
  }

  function queuePreview(lot) {
    if (failed || !selected || selected.kind >= 6 || pendingCut) return;
    previewRequest = lot;
    if (previewTimer) return;
    previewTimer = setTimeout(() => {
      previewTimer = 0;
      if (previewRequest === null || pendingCut || failed || !selected || selected.kind >= 6) return;
      const target = previewRequest;
      previewRequest = null;
      try {
        if (chaining()) {
          const plan = target >= 0 ? chain.hover(target, { shift: bypassSnap }) : null;
          chainReport = plan ? makePlan(chainRequest(plan, 0), 0) : null;
          showPlan(chainReport);
          showGhost(chainReport);
          updateCursorLabel();
          draw(hovered);
          return;
        }
        let request = null;
        if (pointer && (dragging() || freeform() || layout()) && target >= 0) {
          const path = pointer.stroke.length ? pointer.stroke : layout() && !pins.length ?
            [{ lot: pointer.start, flip }, { lot: target, flip }] : pins;
          request = { anchor: pointer.start, target, path };
        } else if (guided() && pins.length) {
          request = { anchor: pins[0].lot, target: pins.length >= pinLimit() ? -1 : target };
        } else if (!guided() && target >= 0) {
          request = { anchor: target, target };
        }
        if ((!request || request.target < 0) && guided() && !enoughPins()) request = null;
        const report = request ? makePlan(planRequest(request), 0) : null;
        showPlan(report);
        showGhost(report);
        draw(hovered);
      } catch (error) {
        stopSimulation(error);
      }
    }, 60);
  }

  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    const u = (event.clientX - rect.left) / rect.width;
    const v = (event.clientY - rect.top) / rect.height;
    if (comparison || u < 0 || u >= 1 || v < 0 || v >= 1) return -1;
    if (!document.documentElement.dataset.sceneReady) return -1;
    const aspect = rect.width / rect.height;
    const lot = render.desktop.pick(u, v, camera, aspect);
    if (lot >= 0) return lot;
    // Shallow shoreline and water use the sea surface for picking.
    const [rawX, rawZ] = parcelRay(camera, u, v, aspect);
    const x = Math.floor(rawX), z = Math.floor(rawZ);
    if (x < 0 || x >= width || z < 0 || z >= depth) return -1;
    const water = z * width + x;
    const pickable = founded ? snapshot().parcels[water * 3] <= 12 : landing(water);
    return pickable ? water : -1;
  }

  function addPin(lot) {
    const existing = pins.findIndex(pin => pin.lot === lot);
    if (existing >= 0) return;
    const point = { lot, flip };
    if (pins.length >= pinLimit()) {
      if (pinLimit() < maxPins) pins[pins.length - 1] = point;
    } else pins.push(point);
  }

  function pointAt(event, lot = pick(event), movingPin = pointer?.pin) {
    if (event.shiftKey !== bypassSnap) {
      bypassSnap = event.shiftKey;
      queuePreview(lot);
    }
    if (lot < 0 || !guided() || selected?.kind === 4 || pendingCut) return lot;
    const straight = selected.kind === 3 && mode === 5;
    const from = (straight && movingPin !== 0 ? pins[0] : pins.at(-1))?.lot ?? -1;
    const aligned = straight ? straightParcel(from, lot) : lot;
    if (!snap || bypassSnap) return aligned;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const match = core.ur_scene_road_snap(aligned, from, rect.width, rect.height,
      camera.cx, camera.cz, camera.zoom, camera.yaw, x, y, Number(straight));
    return match < 0 ? aligned : match;
  }

  function straightParcel(from, to) {
    if (from < 0) return to;
    const fx = from % width, fz = Math.floor(from / width);
    const tx = to % width, tz = Math.floor(to / width);
    return Math.abs(tx - fx) >= Math.abs(tz - fz) ? fz * width + tx : tz * width + fx;
  }

  canvas.addEventListener('contextmenu', event => {
    if (chaining() && chain.state === 'chaining') {
      event.preventDefault();
      cancelChain();
      return;
    }
    if (!guided() || !pins.length || pendingCut) return;
    event.preventDefault();
    removePin();
  });

  const touches = new Map();
  let panning = false;

  function touchCentre() {
    const [first, second] = touches.values();
    if (!second) return { x: first.x, y: first.y, spread: 0 };
    return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2,
      spread: Math.hypot(first.x - second.x, first.y - second.y) };
  }

  function cancelPointer() {
    if (!pointer) return;
    if (pins[pointer.pin]) pins[pointer.pin].lot = pointer.start;
    pointer = null;
    queuePreview(-1);
  }

  function moveTouch(event) {
    const contact = touches.get(event.pointerId);
    if (!contact) return true;
    const previous = touchCentre();
    contact.x = event.clientX;
    contact.y = event.clientY;
    const current = touchCentre();
    if (panning) {
      moveMap(previous, current);
      return true;
    }
    if (pointer?.pin >= 0 || (pointer && (dragging() || layout() || freeform()))) return false;
    if (Math.hypot(contact.x - contact.start.x, contact.y - contact.start.y) < 8) return true;
    cancelPointer();
    panning = true;
    moveMap(contact.start, current);
    return true;
  }

  function endTouch(event) {
    if (event.pointerType !== 'touch') return false;
    const preventPlacement = panning || !touches.has(event.pointerId);
    touches.delete(event.pointerId);
    if (touches.size === 0) panning = false;
    return preventPlacement;
  }

  canvas.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' && moveTouch(event)) return;
    cursorX = event.clientX;
    cursorY = event.clientY;
    if (!cursorLabel.hidden) updateCursorLabel();
    const lot = pointAt(event);
    if (lot === hovered) return;
    hovered = lot;
    parcel.textContent = lot < 0 ? '' : `Parcel ${lot % width}, ${Math.floor(lot / width)}`;
    if (pointer && pointer.id === event.pointerId && lot >= 0) {
      if (pointer.pin >= 0 && !pendingCut) pins[pointer.pin].lot = lot;
      const last = pointer.stroke.at(-1);
      if (last && last.lot !== lot && pointer.stroke.length < maxPins) pointer.stroke.push({ lot, flip });
    }
    queuePreview(lot);
    draw(lot);
  });

  canvas.addEventListener('pointerleave', () => {
    if (settling || pointer) return;
    hovered = -1;
    parcel.textContent = '';
    queuePreview(-1);
    draw();
  });

  canvas.addEventListener('pointerdown', event => {
    if (failed || settling || loading || saving || event.button !== 0 || comparison || pendingCut) return;
    if (event.pointerType === 'touch') {
      const x = event.clientX, y = event.clientY;
      touches.set(event.pointerId, { x, y, start: { x, y, spread: 0 } });
      canvas.setPointerCapture(event.pointerId);
      if (touches.size > 1) {
        cancelPointer();
        panning = true;
      }
      if (panning) return;
    }
    if (pointer) return;
    if (chaining()) {
      const lot = pick(event);
      if (lot < 0) return;
      pointer = { id: event.pointerId, start: lot, pin: -1, stroke: [], chain: true };
      if (event.pointerType !== 'touch') {
        canvas.setPointerCapture(event.pointerId);
        canvas.focus({ preventScroll: true });
      }
      return;
    }
    const raw = pick(event);
    const pin = guided() && !freeform() ? pins.findIndex(point => point.lot === raw) : -1;
    const lot = pin >= 0 ? raw : pointAt(event, raw, pin);
    if (lot < 0) return;
    const stroke = freeform() || selected?.tool === 53 ? [{ lot, flip }] : [];
    pointer = { id: event.pointerId, start: lot, pin, stroke };
    if (event.pointerType !== 'touch') {
      canvas.setPointerCapture(event.pointerId);
      canvas.focus({ preventScroll: true });
    }
    queuePreview(lot);
  });

  canvas.addEventListener('pointerup', event => {
    if (endTouch(event)) return;
    if (pointer?.id !== event.pointerId) return;
    const active = pointer;
    const lot = pointAt(event);
    pointer = null;
    if (lot < 0 || pendingCut) {
      queuePreview(-1);
      return;
    }
    if (!founded) {
      if (lot === active.start) foundHarbour(lot);
      return;
    }
    if (!buildingTool()) {
      if (lot === active.start) {
        try {
          if (details.isOpen() || pickingDetails) {
            if (core.ur_details_pick(lot, activeLayer()) && pickingDetails) showDetails();
            details.refresh();
          } else {
            refreshInspection(lot);
          }
          draw(lot);
        } catch (error) {
          stopSimulation(error);
        }
      }
      return;
    }
    if (selected.kind >= 6) return;
    if (active.chain) {
      chainClick(lot, event.shiftKey, event.pointerType === 'touch');
      return;
    }
    if (active.stroke.length && active.stroke.at(-1).lot !== lot) {
      const end = { lot, flip };
      if (active.stroke.length < maxPins) active.stroke.push(end);
      else active.stroke[active.stroke.length - 1] = end;
    }
    if (guided()) {
      if (freeform()) pins = active.stroke;
      else if (layout() && !pins.length && lot !== active.start) pins = [{ lot: active.start, flip }, { lot, flip }];
      else if (active.pin >= 0) pins[active.pin].lot = lot;
      else addPin(lot);
      updatePlanActions();
      queuePreview(lot);
    } else if (dragging() || lot === active.start) {
      finishPlan({ anchor: dragging() ? active.start : lot, target: lot, path: active.stroke });
    }
  });

  function cancelContact(event) {
    endTouch(event);
    if (pointer?.id === event.pointerId) cancelPointer();
  }
  canvas.addEventListener('pointercancel', cancelContact);
  canvas.addEventListener('lostpointercapture', cancelContact);

  const pickPrompt = 'Tap a parcel on the map.';
  function updateDetailsButton() {
    const visible = details.isOpen();
    detailsButton.setAttribute('aria-expanded', String(visible));
    detailsButton.setAttribute('aria-label', visible ? 'Hide details' : 'Show details');
    detailsButton.textContent = visible ? 'Hide details −' : 'Show details +';
  }

  function closeDetails() {
    pickingDetails = false;
    if (status.textContent === pickPrompt) status.textContent = '';
    details.hide();
    updateDetailsButton();
  }

  function showDetails(tab) {
    if (detailsButton.disabled) return;
    if (tab !== undefined && !core.ur_details_select(tab)) return;
    if (pickingDetails) {
      pickingDetails = false;
      if (status.textContent === pickPrompt) status.textContent = '';
    }
    closeInspection();
    if (buildingTool()) toolbar.clear();
    details.show();
    details.refresh();
    updateDetailsButton();
    draw(hovered);
  }

  function beginDetailsPick() {
    if (!founded || detailsButton.disabled) return;
    if (buildingTool()) toolbar.clear();
    details.hide();
    pickingDetails = true;
    updateDetailsButton();
    status.textContent = pickPrompt;
    draw();
  }

  function focusDetailsLot(lot) {
    const col = lot % width + 0.5;
    const row = Math.floor(lot / width) + 0.5;
    camera.cx = col * 8;
    camera.cz = row * 8;
    redrawCamera();
  }

  function clickDetails(w, h, mx, my) {
    if (detailsButton.disabled) return;
    try {
      if (!core.ur_details_click(w, h, mx, my)) return;
      const [committed, lot, layer, tool, close] =
        new Int32Array(core.memory.buffer, core.ur_details_result(), 5);
      const notice = readString(core, core.ur_details_message());
      if (committed) {
        refreshToolbar();
        rebuildScene(false, false, true);
      }
      if (tool === 0) toolbar.clear();
      if (layer >= 0) toolbar.activate(layer, 7);
      if (tool > 0) toolbar.activate(tool);
      if (close) closeDetails();
      if (lot >= 0) focusDetailsLot(lot);
      if (notice) status.textContent = notice;
      draw(hovered);
    } catch (error) {
      stopSimulation(error);
    }
  }

  const gameMenu = makeGameMenu(document.querySelector('#game-menu'), {
    listSaves: listSavedCities, canSave, create: newRegion, startScenario, save: saveCity, load: loadBrowserCity,
    suggestName: entropy => readString(core, core.ur_suggest_city_name(entropy)),
    seaLevel: () => core.ur_sea_storms(),
    setSea: level => core.ur_set_sea_storms(level),
    regionSeed: () => core.ur_region_seed(),
    lightingAvailable: render.desktop.lightingAvailable,
    setLighting: values => render.desktop.setLighting?.(values),
    commitLighting: values => {
      if (!render.desktop.lightingAvailable?.[6] || !core.ur_set_window_lamps?.(values[6]) || !meshBatches) return;
      if (sceneUpdating) rebuildScene();
      else rebuildScene(true, true);
    },
    changed: () => { lastFrame = undefined; },
  });
  for (const button of speedButtons) {
    button.addEventListener('click', event => {
      setSpeed(Number(button.dataset.speed));
      if (event.detail > 0 && !narrow.matches) canvas.focus({ preventScroll: true });
    });
  }
  starterDismiss.addEventListener('click', () => {
    starterTipsHidden = true;
    starterGuide.hidden = true;
    if (status.textContent === foundedNotice) status.textContent = '';
  });
  document.addEventListener('visibilitychange', () => { lastFrame = undefined; });
  undoButton.addEventListener('click', undoCity);
  gameMenuButton.addEventListener('click', () => gameMenu.open());
  detailsButton.addEventListener('click', () => {
    if (details.isOpen()) {
      closeDetails();
      draw(hovered);
    } else {
      showDetails();
    }
  });
  city.addEventListener('click', () => showDetails(13));
  demand.addEventListener('click', () => showDetails(9));
  demand.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    showDetails(9);
  });
  webMenu.addEventListener('click', () => {
    webActions.hidden = !webActions.hidden;
    webMenu.setAttribute('aria-expanded', String(!webActions.hidden));
  });
  exportButton.addEventListener('click', exportCity);
  loadButton.addEventListener('click', () => cityFile.click());
  cityFile.addEventListener('change', loadCityFile);
  inspectButton.addEventListener('click', () => {
    toolbar.clear();
    canvas.focus({ preventScroll: true });
  });
  function dismissInspection() {
    closeInspection();
    canvas.focus({ preventScroll: true });
    draw(hovered);
  }
  document.querySelector('#inspector-close').addEventListener('click', dismissInspection);
  facilityOperation.addEventListener('click', () => editFacility(facilityAction.toggle));
  staffingDecrease.addEventListener('click', () => editFacility(facilityAction.decrease));
  staffingIncrease.addEventListener('click', () => editFacility(facilityAction.increase));
  planBuild.addEventListener('click', () => (chaining() && tappedLot >= 0 ? chainClick(tappedLot, false, true) : commitPins()));
  planSnap.addEventListener('click', () => {
    snap = !snap;
    updatePlanActions();
    queuePreview(hovered);
  });
  planRemove.addEventListener('click', removePin);
  planConfirm.addEventListener('click', () => {
    if (!pendingCut) return;
    const request = pendingCut;
    pendingCut = null;
    finishPlan(request, 2);
  });
  planCancel.addEventListener('click', () => {
    if (chaining()) cancelChain();
    clearDraft();
    draw(hovered);
  });
  const cameraKeys = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
    q: 'orbit-left', e: 'orbit-right', Home: 'reset', '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out',
  };
  const panDirections = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  function redrawCamera() {
    hovered = -1;
    parcel.textContent = '';
    if (cutSide() !== requestedCutSide) rebuildScene();
    if (failed || animationFailed) draw();
    else if (inspectedLot >= 0) placeInspection(snapshot().parcels);
  }
  function moveMap(previous, current) {
    if (failed || settling || loading || saving || gameMenu.isOpen()) return;
    const rect = canvas.getBoundingClientRect();
    const u0 = (previous.x - rect.left) / rect.width, v0 = (previous.y - rect.top) / rect.height;
    const u1 = (current.x - rect.left) / rect.width, v1 = (current.y - rect.top) / rect.height;
    const factor = previous.spread >= 8 && current.spread >= 8 ? current.spread / previous.spread : 1;
    const aspect = rect.width / rect.height;
    const [x0, z0] = parcelRay(camera, u0, v0, aspect);
    camera.zoom = Math.max(18, Math.min(380, camera.zoom / factor));
    const [x1, z1] = parcelRay(camera, u1, v1, aspect);
    camera.cx = Math.max(0, Math.min(width * 8, camera.cx + (x0 - x1) * 8));
    camera.cz = Math.max(0, Math.min(depth * 8, camera.cz + (z0 - z1) * 8));
    redrawCamera();
  }
  function zoomBy(factor) {
    camera.zoom = Math.max(18, Math.min(380, camera.zoom / factor));
    redrawCamera();
  }
  function moveCamera(action) {
    const move = panDirections[action];
    if (move) {
      const [right, forward] = move;
      const c = Math.cos(camera.yaw), s = Math.sin(camera.yaw);
      const distance = camera.zoom * 0.07;
      camera.cx = Math.max(0, Math.min(width * 8, camera.cx + distance * (right * c + forward * s)));
      camera.cz = Math.max(0, Math.min(depth * 8, camera.cz + distance * (-right * s + forward * c)));
    } else if (action === 'orbit-left' || action === 'orbit-right') {
      camera.yaw += (action === 'orbit-left' ? -1 : 1) * Math.PI / 12;
    } else if (action === 'reset') {
      Object.assign(camera, initialCamera);
    } else {
      const factor = 1.14;
      zoomBy(action === 'zoom-in' ? factor : 1 / factor);
      return;
    }
    redrawCamera();
  }
  function placeUndo() {
    (narrow.matches ? toolDock : desktopActions).append(undoButton);
    planBuild.textContent = narrow.matches ? 'Build' : 'Build [Enter]';
    planSnap.textContent = narrow.matches ? 'Snap' : 'Snap [N]';
    if (!planHelp.hidden) planHelp.textContent = instructions();
  }
  narrow.addEventListener('change', placeUndo);
  placeUndo();
  window.addEventListener('resize', () => {
    if (!settling) draw(hovered);
  });
  canvas.addEventListener('wheel', event => {
    if (comparison || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (event.deltaY) zoomBy(event.deltaY < 0 ? 1.14 : 1 / 1.14);
  }, { passive: false });
  document.addEventListener('keydown', event => {
    if (failed || settling || saving || loading || comparison || isMapLoading() || gameMenu.isOpen() || event.altKey || event.defaultPrevented) return;
    if (event.target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) return;
    if (detailsHost.contains(event.target) && event.key !== 'Escape') return;
    if (event.key.toLowerCase() === 'z' && !event.shiftKey && !undoButton.disabled) {
      event.preventDefault();
      undoCity();
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === ' ' && event.target.tagName !== 'BUTTON') {
      event.preventDefault();
      if (!event.repeat) setSpeed(activeSpeed() ? 0 : core.ur_game_speed());
      return;
    }
    if (key === 'n' && !planSnap.hidden) {
      event.preventDefault();
      planSnap.click();
      return;
    }
    if (selected?.kind === 4 && (key === 'f' || key === 'g')) {
      const target = document.querySelector(key === 'f' ? '#utility-follow' : '#utility-waypoints');
      if (target && !target.disabled) {
        event.preventDefault();
        target.click();
        return;
      }
    }
    if (event.key.toLowerCase() === 't' && founded) {
      event.preventDefault();
      const active = !tunnelCutaway;
      if (selected?.kind === 6) toolbar.clear();
      setCutaway(active);
      draw();
      return;
    }
    if (/^[1-7]$/.test(event.key) && toolbar.shortcut(Number(event.key))) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && chaining() && chain.state === 'chaining') {
      event.preventDefault();
      cancelChain();
      return;
    }
    if (event.key === 'Enter' && chaining() && tappedLot >= 0) {
      event.preventDefault();
      chainClick(tappedLot, false, true);
      return;
    }
    if (event.key === 'Escape' && (pins.length || pointer || pendingCut)) {
      event.preventDefault();
      clearDraft();
      draw(hovered);
      return;
    }
    if (event.key === 'Escape' && (details.isOpen() || pickingDetails)) {
      event.preventDefault();
      closeDetails();
      detailsButton.focus({ preventScroll: true });
      draw(hovered);
      return;
    }
    if (event.key === 'Escape' && inspectedLot >= 0) {
      event.preventDefault();
      dismissInspection();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      gameMenu.open();
      return;
    }
    if (event.key === 'Backspace' && pins.length && !pendingCut) {
      event.preventDefault();
      removePin();
      return;
    }
    if (event.key === 'Enter' && document.activeElement === canvas && guided()) {
      event.preventDefault();
      commitPins();
      return;
    }
    if (!pendingCut && event.key.toLowerCase() === 'r' && (selected?.kind === 4 || (selected?.kind === 3 && mode === 1))) {
      event.preventDefault();
      const point = pins.find((pin, index) => index > 0 && pin.lot === hovered);
      if (point) point.flip = !point.flip;
      else flip = !flip;
      const checkbox = document.querySelector('#utility-flip');
      if (checkbox) checkbox.checked = flip;
      queuePreview(hovered);
      return;
    }
    if (document.activeElement !== canvas) return;
    const action = Object.hasOwn(cameraKeys, event.key) ? cameraKeys[event.key] : null;
    if (!action) return;
    event.preventDefault();
    moveCamera(action);
  });
  const foundingMessage = narrow.matches ? 'Tap a highlighted shoreline parcel to found your harbour.' :
    'Click a highlighted shoreline parcel to found your harbour.';
  status.textContent = '';
  refreshToolbar();
  if (!await loadMap()) throw new Error(status.textContent || 'Ur could not build the island.');
  if (fresh) {
    params.delete('new');
    history.replaceState(null, '', url);
  }
  if (!demo && !fresh) gameMenu.open(true);
  document.documentElement.dataset.ready = 'true';
  animate(performance.now());
} catch (error) {
  status.textContent = error.message;
  throw error;
}
