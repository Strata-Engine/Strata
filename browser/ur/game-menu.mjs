import { autosaveSlot, cityNameLimit, normalizeCityName } from './city-save.mjs';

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
  const slots = find('#menu-slots');
  const slotRows = find('#slot-rows');
  const slotButtons = Array.from({ length: autosaveSlot }, (_, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.saveSlot = index + 1;
    const image = document.createElement('img');
    image.alt = '';
    image.className = 'save-thumbnail';
    const description = document.createElement('div');
    const title = document.createElement('span');
    const city = document.createElement('span');
    city.className = 'saved-city-name';
    const heading = document.createElement('div');
    heading.append(title, city);
    const summary = document.createElement('small');
    const date = document.createElement('small');
    const time = document.createElement('small');
    description.append(heading, summary, date, time);
    button.append(image, description);
    slotRows.append(button);
    return { button, title, city, summary, date, time, image };
  });
  const slotNotice = find('#slot-notice');
  const challenges = find('#menu-challenges');
  const regionSetup = find('#menu-setup');
  const nameControls = find('#city-name-controls');
  const name = find('#city-name');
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
  let slotMode, occupied = [], confirmSlot = null;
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
    newGame.textContent = confirm === 'new' ? 'Start over without saving' : 'New game';
    newGame.toggleAttribute('data-confirm', confirm === 'new');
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
    slots.hidden = next !== 'slots';
    challenges.hidden = next !== 'challenges';
    challengeNotice.textContent = '';
    regionSetup.hidden = next !== 'setup';
    find('#menu-lighting').hidden = next !== 'lighting';
    title.textContent = next === 'setup' ? 'New island region' : next === 'challenges' ? 'New game' :
      next === 'lighting' ? 'Lighting' : next === 'slots' ? (slotMode === 'save' ? 'Save city' : 'Load city') :
      boot ? 'UR' : 'Game menu';
    subtitle.hidden = !boot || next !== 'main';
    if (next === 'setup') regionSetup.prepend(nameControls);
    if (next === 'challenges') challenges.prepend(nameControls);
    refresh();
    if ((next === 'challenges' || next === 'setup') && matchMedia('(pointer: fine)').matches) {
      name.focus({ preventScroll: true });
      name.select();
    }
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

  function newName() {
    const [entropy] = crypto.getRandomValues(new Uint32Array(1));
    const suggested = actions.suggestName(entropy);
    name.value = suggested === name.value ? actions.suggestName((entropy + 1) >>> 0) : suggested;
    return name.value;
  }

  function chosenName() {
    return normalizeCityName(name.value) || newName();
  }

  function limitNameInput() {
    const characters = [...name.value];
    if (characters.length <= cityNameLimit) return;
    const caret = name.selectionStart;
    name.value = characters.slice(0, cityNameLimit).join('');
    name.setSelectionRange(caret, caret);
  }

  function refreshSlots() {
    const saving = slotMode === 'save';
    for (const [index, { button, title, city, summary, date, time, image }] of slotButtons.entries()) {
      const slot = index + 1;
      const saved = occupied[index];
      const confirming = confirmSlot === slot;
      button.hidden = saving && slot === autosaveSlot;
      button.disabled = busy || saved === undefined || (saving ? !actions.canSave() : !saved);
      button.toggleAttribute('data-confirm', confirming);
      const label = slot === autosaveSlot ? 'Autosave' : `Slot ${slot}`;
      title.textContent = confirming ? `${saving ? 'Overwrite' : 'Load'} ${label}` : label;
      city.textContent = saved?.name ?? '';
      const fields = [];
      if (Number.isInteger(saved?.seed)) fields.push(`Seed ${saved.seed < 0 ? 'Classic' : saved.seed.toString(36).toUpperCase()}`);
      if (Number.isInteger(saved?.cash)) fields.push(`Treasury ${saved.cash < 0 ? '−' : ''}$${Math.abs(saved.cash).toLocaleString()}`);
      summary.textContent = fields.join(' · ') || (saved === undefined ? '' : saved ? 'Saved city' : 'Empty');
      date.textContent = Number.isInteger(saved?.month) && Number.isInteger(saved?.day)
        ? `Month ${saved.month} · Day ${saved.day}` : '';
      time.textContent = saved?.savedAt ? `Saved ${saved.savedAt}` : '';
      image.hidden = !saved?.thumbnail;
      if (saved?.thumbnail) {
        if (image.getAttribute('src') !== saved.thumbnail) image.src = saved.thumbnail;
      } else image.removeAttribute('src');
    }
  }

  async function openSlots(mode) {
    if (busy) return;
    slotMode = mode;
    occupied = [];
    confirmSlot = null;
    busy = true;
    show('slots');
    refreshSlots();
    slotNotice.textContent = 'Checking save slots…';
    try {
      occupied = await actions.listSaves();
      slotNotice.textContent = mode === 'load' && !occupied.some(Boolean) ? 'No saved city yet.' : '';
    } catch {
      slotNotice.textContent = 'Could not check for saved cities.';
    } finally {
      busy = false;
      refreshSlots();
    }
  }

  newGame.addEventListener('click', () => {
    if (busy) return;
    if (!boot && confirm !== 'new') {
      confirm = 'new';
      refresh();
      notice.textContent = 'Click New game again to start over.';
      return;
    }
    newName();
    show('challenges');
  });
  find('#new-city-name').addEventListener('click', () => {
    if (busy) return;
    newName();
    if (matchMedia('(pointer: fine)').matches) {
      name.focus({ preventScroll: true });
      name.select();
    }
  });
  name.addEventListener('input', event => { if (!event.isComposing) limitNameInput(); });
  name.addEventListener('compositionend', limitNameInput);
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
        if (actions.startScenario(Number(button.dataset.scenario), button.querySelector('small').textContent, chosenName())) close();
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
      if (actions.create(chosenName(), value, size, islands, temperature, 16 + 8 * founders, mountains, rainfall, resources, storms)) close();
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
  save.addEventListener('click', () => openSlots('save'));
  load.addEventListener('click', () => openSlots('load'));
  for (const [index, { button }] of slotButtons.entries()) {
    button.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.repeat) event.preventDefault();
    });
    button.addEventListener('click', async () => {
      if (busy || button.disabled) return;
      const slot = index + 1;
      const saving = slotMode === 'save';
      const saved = occupied[index];
      if (saved && (saving || !boot) && confirmSlot !== slot) {
        confirmSlot = slot;
        const name = slot === autosaveSlot ? 'Autosave' : `Slot ${slot}`;
        slotNotice.textContent = saving ? `Select Slot ${slot} again to replace its save.` :
          `Select ${name} again to replace the current city.`;
        refreshSlots();
        return;
      }
      busy = true;
      confirmSlot = null;
      refreshSlots();
      try {
        slotNotice.textContent = '';
        if (saving) {
          const result = await actions.save(slot, Boolean(saved));
          if (result === 'occupied') {
            occupied[index] = {};
            try { occupied = await actions.listSaves(); } catch { /* Keep the occupied state if storage cannot be read. */ }
            slotNotice.textContent = `Slot ${slot} already has a save.`;
          } else if (result) {
            occupied[index] = result;
            slotNotice.textContent = `Saved to Slot ${slot}.`;
          } else slotNotice.textContent = 'Could not save the city.';
        } else if (await actions.load(slot)) close();
        else slotNotice.textContent = 'Could not load the saved city.';
      } finally {
        busy = false;
        refreshSlots();
        if (dialog.open) button.focus({ preventScroll: true });
      }
    });
  }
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
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape' && event.repeat) event.preventDefault();
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); back(); });
  return { open, close, refresh, isOpen: () => dialog.open };
}
