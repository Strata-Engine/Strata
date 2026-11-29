import { readString } from './core.mjs?v=3';
const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const accents = ['#b0d1f0', '#8fc7f2', '#a8db8a', '#fab866', '#73dcc6', '#c2bdfa', '#dbc291', '#b0d1f0'];
const spansByGroup = [1, 7, 5, 4, 9, 6, 7, 8];
const tilePrice = new Set([53, 127, 155]);
const hoverNotes = {
  155: 'Choose a clear shore or a waterfront pedestrian street. Drag along the bank for a continuous planted quay.',
  156: 'Click a straight canal parcel to join its sidewalks with a footbridge.',
};

export { readString };

export function readCatalog(core) {
  const count = core.ur_read_toolbar();
  const data = new Int32Array(core.memory.buffer, core.ur_toolbar_ptr(), count * 12);
  return Array.from({ length: count }, (_, index) => {
    const [group, page, tool, name, icon, lock, cost, upkeep, kind, rise, minRise, maxRise] =
      data.subarray(index * 12, (index + 1) * 12);
    return {
      group, page, tool, name: readString(core, name), icon: readString(core, icon), lock: readString(core, lock),
      cost, upkeep, kind, rise, minRise, maxRise,
    };
  });
}

export async function loadToolArt() {
  const response = await fetch(new URL('../.build/ur/tool-icons.json', import.meta.url));
  if (!response.ok) throw new Error('Could not load the planning tool icons.');
  const { palette, icons } = await response.json();
  const colors = palette.map(([r, g, b, a]) => `rgba(${r * 255},${g * 255},${b * 255},${a})`);
  const cache = new Map();
  return icon => {
    if (cache.has(icon)) return cache.get(icon)?.cloneNode();
    const spans = icons[icon];
    if (!spans) {
      cache.set(icon, null);
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 32;
    canvas.className = 'tool-art';
    canvas.setAttribute('aria-hidden', 'true');
    const painter = canvas.getContext('2d');
    for (let index = 0; index + 3 < spans.length; index += 4) {
      const x = digits.indexOf(spans[index]);
      const y = digits.indexOf(spans[index + 1]);
      const width = digits.indexOf(spans[index + 2]);
      painter.fillStyle = colors[digits.indexOf(spans[index + 3])];
      painter.fillRect(x, y, width, 1);
    }
    const image = new Image(48, 32);
    image.alt = '';
    image.className = 'tool-art';
    image.src = canvas.toDataURL();
    cache.set(icon, image);
    return image.cloneNode();
  };
}

function caption(card) {
  if (card.lock) return 'Locked';
  if (card.kind === 7) return 'Unavailable';
  if (card.kind === 6) return '';
  if (card.tool === 55) return 'Click a park';
  const cost = card.cost > 0 ? `$${card.cost}${card.kind === 2 || tilePrice.has(card.tool) ? '/tile' : ''}` : '';
  const upkeep = card.upkeep > 0 ? `$${card.upkeep}/mo` : '';
  return [cost, upkeep].filter(Boolean).join(' · ');
}

const keyFor = row => `${row.group}/${row.page}/${row.tool}`;
const canUse = row => !row.lock && row.kind !== 7;

export function makeToolbar(root, art, onChoose, narrow, onLocked) {
  const categories = root.querySelector('#tool-categories');
  const drawer = root.querySelector('#tool-drawer');
  const title = root.querySelector('#tool-drawer-title');
  const pages = root.querySelector('#tool-pages');
  const cards = root.querySelector('#tool-cards');
  const note = root.querySelector('#tool-note');
  let rows = [];
  let group = 0;
  let page = 0;
  let chosen = null;
  let founded = false;
  let treasury = 0;
  let expanded = false;

  function fitDrawer() {
    if (drawer.hidden) return;
    const section = rows.find(row => row.group === group && row.page === page && row.tool === -1) ??
      rows.find(row => row.group === group && row.page === -1 && row.tool === -1);
    const span = section?.rise || (group === 1 && page === 1 ? 8 : spansByGroup[group]);
    const tabs = pages.childElementCount;
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    const inside = Math.min(width - 24, Math.max(span * 148, tabs * 96) + 16) - 16;
    const compact = width < 720 || height < 620;
    root.style.setProperty('--tool-span', span);
    root.style.setProperty('--tab-count', tabs);
    root.style.setProperty('--tool-columns', Math.max(1, Math.min(span, Math.floor(inside / (compact ? 121 : 142)))));
    root.style.setProperty('--tab-columns', Math.max(1, Math.min(tabs, Math.floor(inside / 94))));
  }
  window.addEventListener('resize', fitDrawer);

  function button(row, pressed, action, className, hasArt = false) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = className;
    element.dataset.catalogKey = keyFor(row);
    element.setAttribute('aria-pressed', String(pressed));
    const picture = hasArt && art(row.icon);
    if (picture) element.append(picture);
    const name = document.createElement('span');
    name.className = 'tool-name';
    name.textContent = row.name;
    element.append(name);
    if (row.tool >= 0) {
      element.dataset.tool = row.tool;
      element.dataset.kind = row.kind;
      const summary = caption(row);
      if (summary) {
        const details = document.createElement('span');
        details.className = 'tool-caption';
        details.toggleAttribute('data-unaffordable', row.cost > treasury);
        details.textContent = summary;
        element.append(details);
      }
      const usable = canUse(row);
      const reason = usable ? hoverNotes[row.tool] : row.lock || 'This view is unavailable in the browser.';
      if (!usable) {
        element.setAttribute('aria-disabled', 'true');
        element.title = reason;
      }
      if (reason) {
        element.addEventListener('focus', () => { note.textContent = reason; });
        element.addEventListener('mouseenter', () => { note.textContent = reason; });
        element.addEventListener('blur', () => { note.textContent = ''; });
        element.addEventListener('mouseleave', () => { note.textContent = ''; });
      }
    }
    element.addEventListener('click', action);
    return element;
  }

  function draw() {
    const previousFocus = root.contains(document.activeElement) ? document.activeElement.dataset.catalogKey : '';
    categories.replaceChildren(...rows.filter(row => row.page === -1 && row.tool === -1).map(row =>
      button(row, row.group === group, () => {
        if (group === row.group && narrow.matches) {
          expanded = !expanded;
          draw();
          return;
        }
        group = group === row.group ? 0 : row.group;
        expanded = group > 0;
        page = 0;
        select(null);
      }, 'category-button', true)));
    const category = rows.find(row => row.group === group && row.page === -1 && row.tool === -1);
    drawer.hidden = !category || !expanded;
    root.hidden = !founded;
    if (!category) return;
    root.style.setProperty('--tool-accent', accents[group] || accents[0]);
    title.textContent = category.name;
    pages.replaceChildren(...rows.filter(row => row.group === group && row.page >= 0 && row.tool === -1).map(row =>
      button(row, row.page === page, () => {
        page = row.page;
        select(null);
      }, 'page-button')));
    pages.hidden = pages.childElementCount === 0;
    cards.replaceChildren(...rows.filter(row => row.group === group && row.page === page && row.tool >= 0).map(row =>
      button(row, chosen !== null && keyFor(row) === keyFor(chosen), () => {
        if (!canUse(row)) {
          if (!onLocked?.(row)) note.textContent = row.lock || 'This view is unavailable in the browser.';
          return;
        }
        const isActive = chosen && keyFor(row) === keyFor(chosen);
        if (narrow.matches) expanded = false;
        select(isActive && (narrow.matches || (row.kind === 6 && row.tool !== 0)) ? null : row);
      }, 'tool-card', true)));
    fitDrawer();
    note.textContent = '';
    if (previousFocus) root.querySelector(`[data-catalog-key="${previousFocus}"]`)?.focus({ preventScroll: true });
  }

  function select(row, retainPins = false) {
    chosen = row;
    if (row) {
      group = row.group;
      page = row.page;
    }
    draw();
    onChoose(row, retainPins);
  }

  root.querySelector('#tool-close').addEventListener('click', () => {
    expanded = false;
    if (!narrow.matches) group = 0;
    select(null);
    (categories.querySelector('[aria-pressed="true"]') ?? categories.firstElementChild)?.focus({ preventScroll: true });
  });

  return {
    update(nextRows, harbourFounded, cash) {
      const justFounded = !founded && harbourFounded;
      const selectedKey = chosen && keyFor(chosen);
      rows = nextRows;
      treasury = cash;
      founded = harbourFounded;
      if (justFounded && !narrow.matches) {
        const road = rows.find(row => row.group === 1 && row.tool === 1 && canUse(row));
        if (road) {
          group = road.group;
          page = road.page;
          chosen = road;
          expanded = true;
        }
      } else {
        chosen = selectedKey ? rows.find(row => keyFor(row) === selectedKey && canUse(row)) ?? null : null;
      }
      draw();
      return chosen;
    },
    activate(tool, group) {
      const row = rows.find(item => item.tool === tool &&
        (group === undefined ? item.kind < 6 && item.group !== 7 : item.group === group));
      if (!row || !canUse(row)) return false;
      expanded = !narrow.matches && row.group !== 7;
      select(row);
      return true;
    },
    pickCrossing(tool) {
      const row = rows.find(item => item.tool === tool && item.kind === 2);
      if (row && canUse(row) && (!chosen || keyFor(row) !== keyFor(chosen))) select(row, true);
    },
    crossingEnabled(tool) {
      return rows.some(row => row.tool === tool && row.kind === 2 && canUse(row));
    },
    shortcut(tool) {
      if (!founded) return false;
      const row = rows.find(item => item.tool === tool && item.kind < 6 && item.group !== 7);
      if (!row) return false;
      if (!canUse(row)) {
        group = row.group;
        page = row.page;
        expanded = true;
        select(null);
        note.textContent = row.lock;
        return true;
      }
      expanded = !narrow.matches;
      select(row);
      return true;
    },
    clear() {
      if (narrow.matches) expanded = false;
      select(null);
    },
  };
}
