// The road and canal chain: click to start, each click builds a segment and carries on from its end.
import assert from 'node:assert/strict';
import { createChain } from './road-chain.mjs';

const lot = (x, z) => z * 60 + x;

{
  const chain = createChain();
  assert.equal(chain.state, 'idle');
  assert.equal(chain.hover(lot(5, 5)), null, 'nothing to preview before the first click');
  assert.equal(chain.click(lot(5, 5)).action, 'start');
  assert.equal(chain.state, 'chaining');
  assert.deepEqual(chain.hover(lot(9, 5)), { mode: 9, pins: [lot(5, 5)], target: lot(9, 5) });
  assert.deepEqual(chain.hover(lot(9, 5), { shift: true }).mode, 6, 'Shift frees the angle');
  const first = chain.click(lot(9, 5));
  assert.equal(first.action, 'build');
  assert.deepEqual(first.plan, { mode: 9, pins: [lot(5, 5)], target: lot(9, 5) });
  chain.built(lot(9, 5));
  assert.deepEqual(chain.hover(lot(9, 9)).pins, [lot(9, 5)], 'the next segment starts where the last ended');
  assert.equal(chain.click(lot(9, 9)).action, 'build');
  chain.built(lot(9, 9));
  assert.equal(chain.click(lot(9, 9)).action, 'end', 'a click on the current end stops the chain');
  assert.equal(chain.state, 'idle');
}

{
  const chain = createChain();
  chain.setMode('curve');
  chain.click(lot(5, 5));
  assert.deepEqual(chain.hover(lot(8, 5)), { mode: 9, pins: [lot(5, 5)], target: lot(8, 5) }, 'before the bend, a curve previews straight');
  assert.equal(chain.click(lot(8, 5)).action, 'bend');
  assert.deepEqual(chain.hover(lot(8, 9)), { mode: 7, pins: [lot(5, 5), lot(8, 5)], target: lot(8, 9) });
  const swept = chain.click(lot(8, 9));
  assert.equal(swept.action, 'build');
  assert.deepEqual(swept.plan.pins, [lot(5, 5), lot(8, 5)]);
  chain.built(lot(8, 9));
  assert.equal(chain.click(lot(10, 12)).action, 'bend', 'each curve takes its own bend');
}

{
  const chain = createChain();
  chain.setMode('freeform');
  chain.click(lot(5, 5));
  assert.deepEqual(chain.hover(lot(9, 5)), { mode: 10, pins: [lot(5, 5)], target: lot(9, 5) }, 'the first freeform segment has no heading');
  chain.click(lot(9, 5));
  chain.built(lot(9, 5));
  assert.deepEqual(chain.hover(lot(12, 9)), { mode: 10, pins: [lot(5, 5), lot(9, 5)], target: lot(12, 9) }, 'later ones carry the last heading');
}

{
  const chain = createChain();
  chain.click(lot(5, 5));
  chain.click(lot(9, 5)); chain.built(lot(9, 5));
  chain.click(lot(9, 9)); chain.built(lot(9, 9));
  chain.undo();
  assert.equal(chain.state, 'chaining');
  assert.deepEqual(chain.hover(lot(12, 9)).pins, [lot(9, 5)], 'undo carries on from the previous end');
  chain.undo();
  assert.deepEqual(chain.hover(lot(12, 9)).pins, [lot(5, 5)], 'back to the start after undoing every segment');
  chain.undo();
  assert.equal(chain.state, 'idle', 'undoing past the start ends the chain');
}

{
  const chain = createChain();
  chain.click(lot(5, 5));
  chain.cancel();
  assert.equal(chain.state, 'idle');
  assert.equal(chain.hover(lot(9, 5)), null);
}

{
  // Touch is decided per tap, from the pointer, not from the window's width.
  const chain = createChain();
  assert.equal(chain.click(lot(5, 5), { touch: true }).action, 'start');
  assert.equal(chain.click(lot(9, 5), { touch: true }).action, 'preview', 'a tap shows the segment');
  assert.deepEqual(chain.hover(lot(30, 30)).target, lot(9, 5), 'on touch the tapped end stays put');
  assert.equal(chain.click(lot(9, 7), { touch: true }).action, 'preview', 'tapping elsewhere moves the end');
  const tapped = chain.click(lot(9, 7), { touch: true });
  assert.equal(tapped.action, 'build', 'tapping the same end again builds');
  assert.equal(tapped.plan.target, lot(9, 7));
}

{
  // The chain counts the segments it built, so undo steps back only through its own.
  const chain = createChain();
  chain.click(lot(5, 5));
  assert.equal(chain.segments, 0);
  assert.equal(chain.click(lot(20, 20)).action, 'build', 'a mouse click builds straight away, whatever the window');
  chain.built(lot(9, 5));
  assert.equal(chain.segments, 1);
  assert.deepEqual(chain.hover(lot(12, 12)).pins, [lot(9, 5)], 'the chain carries on from the reported end, not the click');
}

console.log('Road chain checks passed');
