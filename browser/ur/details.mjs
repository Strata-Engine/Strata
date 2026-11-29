import { layoutDetailsText, readString } from './core.mjs?v=9';

const names = ['Overview', 'Parcel', 'Services', 'Policy', 'Finance', 'Livability', 'Safety', 'Activity', 'Council', 'Market'];
const parentTab = [2, 0, 7, 0, 2, 1, 8, 4, 4, 4];
const panelHeight = 392;
const shadow = 4;
const nativeHeader = 46;
const quadWords = 16;

function element(tag, className, text = '') {
  const result = document.createElement(tag);
  result.className = className;
  if (text) result.textContent = text;
  return result;
}

function button(className, text) {
  const result = element('button', className, text);
  result.type = 'button';
  return result;
}

function viewport(compact) {
  const screenWidth = document.documentElement.clientWidth;
  const screenHeight = document.documentElement.clientHeight;
  // Keep the desktop's full set of controls at readable sizes. Narrow
  // phones scroll a 588-pixel panel instead of scaling its text down.
  const w = Math.min(4096, compact ? Math.max(620, screenWidth) : screenWidth);
  const h = compact ? 640 : Math.min(4096, screenHeight);
  const width = Math.min(w - 32, 720);
  return {
    w, h, width, x: (w - width) / 2, y: Math.max(124, (h - panelHeight) / 2),
    visibleWidth: compact ? Math.min(width + shadow, screenWidth - 16) : width + shadow,
  };
}

function paint(context, canvas, core, layout) {
  const ratio = Math.min(devicePixelRatio || 1, 3);
  const width = layout.width + shadow;
  const height = panelHeight + shadow;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.setTransform(ratio, 0, 0, ratio, -layout.x * ratio, -layout.y * ratio);
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  const strings = core.ur_details_strings();
  const quads = new Float32Array(core.memory.buffer, core.ur_details_quads(), core.ur_details_count() * quadWords);
  const controls = [];
  const content = [];
  let accent;
  let councilPending = false;
  for (let i = 0; i < quads.length; i += quadWords) {
    const [x, y, right, bottom, , , , , r, g, b, alpha, kind, offset, size, wrap] = quads.subarray(i, i + quadWords);
    const inBody = x >= layout.x && x < layout.x + layout.width &&
      y >= layout.y + nativeHeader && y < layout.y + panelHeight;
    if (kind === 5 && inBody && offset > 0 && right > x && bottom > y) {
      controls.push({ left: x, top: y, right, bottom, label: readString(core, strings + offset), enabled: size !== 0 });
    }
    context.fillStyle = `rgba(${r * 255}, ${g * 255}, ${b * 255}, ${alpha})`;
    if (kind === 0) {
      if (x === layout.x + 1 && y === layout.y && right - x === layout.width - 2 && bottom - y === 2) {
        accent = context.fillStyle;
      }
      context.fillRect(x, y, right - x, bottom - y);
    } else if (kind === 4 && offset > 0) {
      const text = readString(core, strings + offset);
      if (inBody) content.push(text);
      if (text === 'Council •' && y >= layout.y && y < layout.y + nativeHeader) councilPending = true;
      const { lines, ascent, lineHeight } = layoutDetailsText(text, size, wrap, context);
      for (const [row, line] of lines.entries()) {
        context.fillText(line, x, y + ascent + row * lineHeight);
      }
    }
  }
  return { accent, controls, content, councilPending };
}

function hitBounds(control, controls, layout, compact) {
  const { left, top, right, bottom } = control;
  if (!compact) return { left, top, right, bottom };
  const extra = Math.max(0, (44 - (bottom - top)) / 2);
  let expandedTop = Math.max(layout.y + nativeHeader, top - extra);
  let expandedBottom = Math.min(layout.y + panelHeight, bottom + extra);
  for (const other of controls) {
    if (other.left >= right || other.right <= left) continue;
    if (other.bottom <= top) expandedTop = Math.max(expandedTop, (other.bottom + top) / 2);
    if (other.top >= bottom) expandedBottom = Math.min(expandedBottom, (other.top + bottom) / 2);
  }
  return { left, top: expandedTop, right, bottom: expandedBottom };
}

export function makeDetails(host, core, { draw, click, selectTab, close, pick, canPick }) {
  const mobile = matchMedia('(max-width: 751px), (max-height: 540px), (pointer: coarse)');
  const header = element('div', 'details-mobile-heading');
  const title = element('h2', 'details-title', 'Details');
  const controls = element('div', 'details-mobile-actions');
  const pickButton = button('details-pick', 'Pick on map');
  const closeButton = button('details-close', 'Close');
  const tabs = element('div', 'details-tabs');
  const scroll = element('div', 'details-scroll');
  const surface = element('div', 'details-paint');
  const canvas = element('canvas', 'details-canvas');
  const hitLayer = element('div', 'details-hit-layer');
  const accessibleText = element('p', 'details-accessible-text');
  const scrollHint = element('p', 'details-scroll-hint', 'Swipe across to see more.');
  const context = canvas.getContext('2d');
  header.append(title, controls);
  controls.append(pickButton, closeButton);
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Details tabs');
  scroll.id = 'details-content';
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'tabpanel');
  scroll.setAttribute('aria-label', 'Details content');
  canvas.setAttribute('aria-hidden', 'true');
  surface.append(canvas, hitLayer);
  scroll.append(surface, accessibleText);
  host.replaceChildren(header, tabs, scrollHint, scroll);

  let layout;
  let frame = 0;
  let hoverX = -1, hoverY = -1;
  let drag;
  let activation;
  const controlButtons = [];
  const selectors = names.map((name, index) => {
    const tab = button('details-tab', name);
    tab.id = `details-tab-${index}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', scroll.id);
    tab.addEventListener('click', () => {
      hoverX = hoverY = -1;
      selectTab(index);
      scroll.scrollTo(0, 0);
      refresh();
    });
    tabs.append(tab);
    return tab;
  });

  function currentTab() {
    const nativeTab = core.ur_details_tab();
    return nativeTab >= 0 && nativeTab < names.length ? nativeTab : (parentTab[nativeTab - names.length] ?? 0);
  }

  function updateTabs() {
    const active = currentTab();
    for (const [index, tab] of selectors.entries()) {
      tab.setAttribute('aria-selected', String(index === active));
      tab.tabIndex = index === active ? 0 : -1;
    }
    scroll.setAttribute('aria-labelledby', selectors[active].id);
    const nativeTab = core.ur_details_tab();
    const supportsMap = [1, 6, 8, 12, 14, 15].includes(nativeTab);
    pickButton.hidden = !pick || !supportsMap || !canPick?.(nativeTab);
  }

  function updateControls(controls, compact) {
    for (const [index, control] of controls.entries()) {
      let entry = controlButtons[index];
      if (!entry) {
        const hit = button('details-hit');
        entry = { hit };
        hit.addEventListener('click', event => dispatchAt(entry.x, entry.y, event.detail === 0));
        hitLayer.append(hit);
        controlButtons.push(entry);
      }
      const { left, top, right, bottom } = hitBounds(control, controls, layout, compact);
      entry.x = (control.left + control.right) / 2;
      entry.y = (control.top + control.bottom) / 2;
      entry.hit.setAttribute('aria-label', control.label);
      entry.hit.disabled = !control.enabled;
      entry.hit.style.left = `${left - layout.x}px`;
      entry.hit.style.top = `${top - layout.y}px`;
      entry.hit.style.width = `${right - left}px`;
      entry.hit.style.height = `${bottom - top}px`;
    }
    while (controlButtons.length > controls.length) controlButtons.pop().hit.remove();
  }

  function render() {
    frame = 0;
    if (host.hidden) return;
    const compact = mobile.matches;
    layout = viewport(compact);
    host.dataset.compact = String(compact);
    host.style.setProperty('--details-top', `${layout.y}px`);
    host.style.setProperty('--details-width', `${layout.visibleWidth}px`);
    host.style.setProperty('--details-header', `${nativeHeader}px`);
    canvas.style.width = `${layout.width + shadow}px`;
    canvas.style.height = `${panelHeight + shadow}px`;
    scrollHint.hidden = !compact || layout.visibleWidth >= layout.width + shadow;
    if (draw(layout.w, layout.h, hoverX, hoverY) && context) {
      const { accent, controls, content, councilPending } = paint(context, canvas, core, layout);
      host.style.setProperty('--details-accent', accent || 'var(--accent)');
      const councilLabel = councilPending ? 'Council •' : 'Council';
      if (selectors[8].textContent !== councilLabel) selectors[8].textContent = councilLabel;
      updateControls(controls, compact);
      const description = content.join('\n');
      if (accessibleText.textContent !== description) accessibleText.textContent = description;
    }
    updateTabs();
  }

  function refresh() {
    if (!host.hidden && !frame) frame = requestAnimationFrame(render);
  }

  function coordinates(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: layout.x + event.clientX - rect.left, y: layout.y + event.clientY - rect.top };
  }

  function dispatchAt(x, y, keyboard = false) {
    hoverX = x;
    hoverY = y;
    const previous = core.ur_details_tab();
    click(layout.w, layout.h, x, y);
    if (core.ur_details_tab() !== previous) {
      hoverX = hoverY = -1;
      scroll.scrollTo(0, 0);
      if (keyboard && !host.hidden) scroll.focus({ preventScroll: true });
    }
    refresh();
  }

  tabs.addEventListener('keydown', event => {
    const index = selectors.indexOf(event.target);
    if (index < 0) return;
    let next;
    switch (event.key) {
      case 'ArrowLeft': next = (index + names.length - 1) % names.length; break;
      case 'ArrowRight': next = (index + 1) % names.length; break;
      case 'Home': next = 0; break;
      case 'End': next = names.length - 1; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    selectors[next].focus();
    selectors[next].click();
  });
  canvas.addEventListener('pointerdown', event => {
    activation = null;
    drag = event.button === 0 && event.isPrimary ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
  });
  surface.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 7) drag = null;
    if (!layout || event.pointerType === 'touch') return;
    const { x, y } = coordinates(event);
    hoverX = x;
    hoverY = y;
    refresh();
  });
  surface.addEventListener('pointerleave', () => {
    hoverX = hoverY = -1;
    refresh();
  });
  canvas.addEventListener('pointercancel', () => { drag = activation = null; });
  canvas.addEventListener('pointerup', event => {
    activation = drag?.id === event.pointerId && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <= 7;
    drag = null;
  });
  canvas.addEventListener('click', event => {
    if (!activation || !layout) return;
    activation = null;
    const { x, y } = coordinates(event);
    dispatchAt(x, y);
  });
  closeButton.addEventListener('click', close);
  pickButton.addEventListener('click', () => pick?.());
  window.addEventListener('resize', refresh);

  return {
    show() {
      if (host.hidden) {
        host.hidden = false;
        scroll.scrollTo(0, 0);
      }
      refresh();
      document.fonts.load('12px "Ur Noto Sans"').then(refresh, () => {});
    },
    hide() {
      host.hidden = true;
      hoverX = hoverY = -1;
    },
    refresh,
    isOpen: () => !host.hidden,
  };
}
