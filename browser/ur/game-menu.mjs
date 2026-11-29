const levels = ['Low', 'Modest', 'Medium', 'High', 'Very high'];
const seaNames = ['Calm', 'Mild', 'Normal', 'Rough', 'Harsh'];
const setup = [
  ['Main island size', 0, 2, levels],
  ['Number of islands', 1, 4, ['1', '2', '3', '4']],
  ['Temperature', 0, 2, ['Cool', 'Mild', 'Varied', 'Warm', 'Hot']],
  ['Rainfall', 0, 2, ['Dry', 'Drier', 'Varied', 'Wetter', 'Wet']],
  ['Mountains', 0, 2, levels],
  ['Founding population', 0, 1, ['16', '24', '32', '40', '48']],
  ['Resource abundance', 0, 2, levels],
  ['Sea storms', 0, 2, seaNames],
];
const lights = [
  ['Sky light', 0, ['Flat', 'Ray traced, with one bounce']],
  ['Sky light rays', 1, ['1 a pixel', '2 a pixel', '4 a pixel']],
  ['Trace detail', 1, ['Low: one pixel in 16 traced', 'Medium: one in 4', 'High: every pixel']],
  ['Reflections', 0, ['Off', 'Mirror rays on smooth surfaces']],
  ['Street light shadows', 0, ['Off', 'Street lamps cast shadows']],
  ['Car light shadows', 0, ['Off', 'Headlights and beacons cast shadows']],
  ['Building light shadows', 0, ['Off', 'Every lit window is a lamp and casts shadows']],
  ['Light reach', 0, ['4 m', '8 m', '12 m', '16 m']],
];
const maxSeed = 2147483646;
const lightingKey = 'ur-lighting';

function savedLighting() {
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(lightingKey));
    if (!Array.isArray(stored)) {
      const detail = localStorage.getItem('ur-trace-detail');
      if (/^[012]$/.test(detail ?? '')) stored = [0, 1, Number(detail)];
    }
  } catch { /* A storage failure leaves the desktop defaults in use. */ }
  return lights.map(([, initial, choices], i) => {
    const value = stored?.[i];
    return Number.isInteger(value) && value >= 0 && value < choices.length ? value : initial;
  });
}

function slider(id, name, min, value, names, enabled = true) {
  const row = document.createElement('div');
  row.className = 'setting-row';
  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = name;
  const track = document.createElement('div');
  track.className = 'setting-slider';
  const input = document.createElement('input');
  Object.assign(input, { id, type: 'range', min, max: min + names.length - 1, value, disabled: !enabled });
  if (!enabled) input.title = 'Unavailable in the current view.';
  const output = document.createElement('output');
  output.htmlFor = id;
  function update() {
    output.value = names[input.valueAsNumber - min];
    input.setAttribute('aria-valuetext', output.value);
  }
  input.addEventListener('input', update);
  update();
  track.append(input, output);
  row.append(label, track);
  return { row, input, update };
}

export function makeGameMenu(dialog, actions) {
  const find = selector => dialog.querySelector(selector);
  const main = find('#menu-main');
  const challenges = find('#menu-challenges');
  const challengeNotice = find('#challenge-notice');
  const title = find('#menu-title');
  const subtitle = find('#menu-subtitle');
  const notice = find('#menu-notice');
  const regionCode = find('#menu-region-code');
  const newGame = find('#new-city');
  const resume = find('#menu-resume');
  const save = find('#save-city');
  const load = find('#load-city');
  const sea = find('#menu-sea');
  const seed = find('#region-seed');
  let boot = false, page = 'main', confirm = null, busy = false;
  let saved = actions.saved;
  const sliders = setup.map(([name, min, value, names], i) => slider(`setup-${i}`, name, min, value, names));
  find('#setup-rows').replaceChildren(...sliders.map(row => row.row));
  const values = savedLighting();
  const lighting = lights.map(([name, , choices], i) =>
    slider(`light-${i}`, name, 0, values[i], choices, Boolean(actions.lightingAvailable?.[i])));
  find('#lighting-rows').replaceChildren(...lighting.map(row => row.row));
  actions.setLighting?.(values);
  actions.commitLighting?.(values);
  lighting.forEach(({ input }, index) => {
    input.addEventListener('input', () => {
      values[index] = input.valueAsNumber;
      actions.setLighting?.(values);
    });
  });

  function refresh() {
    resume.hidden = save.hidden = sea.hidden = boot;
    save.disabled = !actions.canSave();
    load.disabled = !saved;
    newGame.textContent = confirm === 'new' ? 'Start over without saving' : 'New game';
    load.textContent = confirm === 'load' ? 'Load and replace current city' : 'Load city';
    newGame.toggleAttribute('data-confirm', confirm === 'new');
    load.toggleAttribute('data-confirm', confirm === 'load');
    newGame.toggleAttribute('data-primary', boot);
    if (boot) load.before(newGame);
    else sea.after(newGame);
    const level = actions.seaLevel();
    sea.textContent = `Sea storms · ${seaNames[level]}  (click to cycle)`;
    const currentSeed = actions.regionSeed();
    regionCode.hidden = boot || currentSeed < 0;
    regionCode.textContent = !boot && currentSeed >= 0 ? `Region seed  ${currentSeed.toString(36).toUpperCase()}` : '';
  }

  function show(next) {
    page = next;
    confirm = null;
    notice.textContent = '';
    dialog.dataset.page = next;
    main.hidden = next !== 'main';
    challenges.hidden = next !== 'challenges';
    challengeNotice.textContent = '';
    find('#menu-setup').hidden = next !== 'setup';
    find('#menu-lighting').hidden = next !== 'lighting';
    title.textContent = next === 'setup' ? 'New island region' : next === 'challenges' ? 'New game' :
      next === 'lighting' ? 'Lighting' : boot ? 'UR' : 'Game menu';
    subtitle.hidden = !boot || next !== 'main';
    refresh();
    if (next === 'setup' && matchMedia('(pointer: fine)').matches) seed.focus({ preventScroll: true });
    else title.focus({ preventScroll: true });
  }

  function open(startup = false, message = '') {
    boot = startup;
    dialog.dataset.boot = String(boot);
    show('main');
    document.body.classList.add('game-open');
    if (!dialog.open) dialog.showModal();
    notice.textContent = message;
    actions.changed();
  }

  function close() {
    document.body.classList.remove('game-open');
    dialog.close();
    actions.changed();
  }

  function back() {
    if (busy) return;
    if (page === 'lighting') {
      actions.commitLighting?.(values);
      try { localStorage.setItem(lightingKey, JSON.stringify(values)); } catch { /* The active session keeps the settings. */ }
    }
    if (page === 'setup') show('challenges');
    else if (page !== 'main') show('main');
    else if (!boot) close();
  }

  function newSeed() {
    seed.value = (Date.now() % maxSeed + 1).toString(36).toUpperCase();
  }

  newGame.addEventListener('click', () => {
    if (busy) return;
    if (!boot && confirm !== 'new') {
      confirm = 'new';
      refresh();
      notice.textContent = 'Click New game again to start over.';
      return;
    }
    show('challenges');
  });
  find('#new-region').addEventListener('click', () => {
    if (busy) return;
    for (let i = 0; i < sliders.length; i++) {
      sliders[i].input.value = setup[i][2];
      sliders[i].update();
    }
    newSeed();
    show('setup');
  });
  for (const button of challenges.querySelectorAll('[data-scenario]')) {
    button.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      button.disabled = true;
      try {
        await new Promise(requestAnimationFrame);
        if (actions.startScenario(Number(button.dataset.scenario), button.querySelector('small').textContent)) close();
        else challengeNotice.textContent = 'Could not start the scenario.';
      } finally {
        button.disabled = false;
        busy = false;
      }
    });
  }
  seed.addEventListener('input', () => seed.setCustomValidity(''));
  find('#new-seed').addEventListener('click', () => { newSeed(); seed.setCustomValidity(''); });
  find('#create-region').addEventListener('click', async event => {
    const source = seed.value.trim();
    const value = /^[0-9a-z]+$/i.test(source) ? Number.parseInt(source, 36) : NaN;
    if (!Number.isSafeInteger(value) || value > maxSeed) {
      seed.setCustomValidity(`Enter a region seed from 0 to ${maxSeed.toString(36).toUpperCase()}.`);
      seed.reportValidity();
      return;
    }
    if (busy) return;
    busy = true;
    const button = event.currentTarget;
    button.disabled = true;
    try {
      // Let the browser paint the disabled control before generating terrain.
      await new Promise(requestAnimationFrame);
      const [size, islands, temperature, rainfall, mountains, founders, resources, storms] =
        sliders.map(row => row.input.valueAsNumber);
      if (actions.create(value, size, islands, temperature, 16 + 8 * founders, mountains, rainfall, resources, storms)) close();
      else {
        show('main');
        notice.textContent = 'Could not create the island region.';
      }
    } finally {
      busy = false;
      button.disabled = false;
    }
  });
  resume.addEventListener('click', back);
  save.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    confirm = null;
    try {
      if (await actions.save()) {
        saved = true;
        notice.textContent = 'City saved.';
      } else notice.textContent = 'Could not save the city.';
    } finally {
      busy = false;
      refresh();
    }
  });
  load.addEventListener('click', async () => {
    if (busy) return;
    if (!saved) return;
    if (!boot && confirm !== 'load') {
      confirm = 'load';
      refresh();
      notice.textContent = 'Click Load again to replace the current city.';
      return;
    }
    busy = true;
    try {
      if (await actions.load()) close();
      else {
        confirm = null;
        refresh();
        notice.textContent = 'Could not load the saved city.';
      }
    } finally {
      busy = false;
    }
  });
  sea.addEventListener('click', () => {
    if (busy) return;
    const level = (actions.seaLevel() + 1) % seaNames.length;
    if (!actions.setSea(level)) return;
    confirm = null;
    refresh();
    notice.textContent = `Sea storms: ${seaNames[level]}. The city counts the sea this way from the next day.`;
  });
  find('#menu-lighting-open').addEventListener('click', () => { if (!busy) show('lighting'); });
  find('#menu-quit').addEventListener('click', () => {
    if (busy) return;
    if (!boot) open(true);
    else if (window.opener) window.close();
    else notice.textContent = 'Close this browser tab to quit.';
  });
  for (const button of dialog.querySelectorAll('[data-menu-back]')) button.addEventListener('click', back);
  dialog.addEventListener('cancel', event => { event.preventDefault(); back(); });
  return { open, close, refresh, isOpen: () => dialog.open };
}
