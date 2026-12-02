// The road and canal chain, as in a city builder's road tool: click a start, and every further click builds
// one segment from the last end to the click and carries on from there. It knows nothing of the game: it
// turns clicks into plans for ur_plan (mode and pins, target), and the page reports each segment it built.
//
// Modes (Ur.Build): 9 snapped straight, 6 any-angle straight (Shift), 7 curve (pins [start, bend]),
// 10 freeform (pins [before, start], curving on from the last heading).

const SNAPPED = 9, ANY_ANGLE = 6, CURVE = 7, TANGENT = 10;

export function createChain() {
  let mode = 'straight';
  // The ends the chain has reached, oldest first: the start, then each built segment's end.
  let ends = [];
  let bend = -1;
  let tapped = -1;

  const chain = {
    get state() { return ends.length ? 'chaining' : 'idle'; },
    get mode() { return mode; },
    get end() { return ends.length ? ends[ends.length - 1] : -1; },
    // Segments this chain built and undo can still take back.
    get segments() { return Math.max(0, ends.length - 1); },
    setMode(next) {
      mode = next;
      bend = -1;
      tapped = -1;
    },
    // The plan for the pending segment toward lot, or null before the chain starts.
    hover(lot, { shift = false } = {}) {
      if (!ends.length) return null;
      return plan(tapped >= 0 ? tapped : lot, shift);
    },
    // A tap (touch) shows its segment first and builds on a second tap at the same end; a click builds.
    click(lot, { shift = false, touch = false } = {}) {
      if (!ends.length) {
        ends = [lot];
        return { action: 'start', plan: null };
      }
      if (lot === chain.end && bend < 0 && tapped < 0) {
        chain.cancel();
        return { action: 'end', plan: null };
      }
      if (mode === 'curve' && bend < 0) {
        bend = lot;
        return { action: 'bend', plan: plan(lot, shift) };
      }
      if (touch && tapped !== lot) {
        tapped = lot;
        return { action: 'preview', plan: plan(lot, shift) };
      }
      return { action: 'build', plan: plan(lot, shift) };
    },
    // The page built the pending segment, which ended at lot (the plan's reported end, after snapping).
    built(lot) {
      ends.push(lot);
      bend = -1;
      tapped = -1;
    },
    // Undo took back the last built segment: carry on from the end before it.
    undo() {
      ends.pop();
      bend = -1;
      tapped = -1;
    },
    cancel() {
      ends = [];
      bend = -1;
      tapped = -1;
    },
  };

  function plan(target, shift) {
    const start = chain.end;
    if (mode === 'curve' && bend >= 0) return { mode: CURVE, pins: [start, bend], target };
    if (mode === 'freeform') {
      const before = ends.length > 1 ? ends[ends.length - 2] : -1;
      return { mode: TANGENT, pins: before >= 0 ? [before, start] : [start], target };
    }
    return { mode: shift ? ANY_ANGLE : SNAPPED, pins: [start], target };
  }

  return chain;
}
