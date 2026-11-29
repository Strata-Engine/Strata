import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindCommands, bindSaves, instantiateUr, readString } from './core.mjs';
import { readInspector } from './inspector.mjs';

const path = process.argv[2] ?? 'browser/.build/ur/core.wasm';
const core = await instantiateUr(readFileSync(path));
const commands = bindCommands(core);
const saves = bindSaves(core);
const camera = { cx: 4, cz: 4, zoom: 60, yaw: 0 };
const saved = () => JSON.parse(new TextDecoder().decode(saves.save(camera)));
const city = () => saved().game.city;
const restore = fixture => saves.load(new TextEncoder().encode(JSON.stringify(fixture)));
const msg = () => readString(core, core.ur_details_message());
const select = tab => {
  assert.equal(core.ur_details_select(tab), 1);
  assert.equal(core.ur_details_tab(), tab);
};
const click = (x, y, w = 752, h = 640) => {
  const originX = (w - Math.min(720, w - 32)) / 2;
  const originY = Math.max((h - 392) / 2, 124);
  assert.equal(core.ur_details_click(w, h, x + originX, y + originY), 1);
  return [...new Int32Array(core.memory.buffer, core.ur_details_result(), 5)];
};
const render = (w = 752, h = 640) => {
  assert.equal(core.ur_details_render(w, h, -1, -1, 0), 1);
  const words = new Float32Array(core.memory.buffer, core.ur_details_quads(), 16 * core.ur_details_count());
  const strings = core.ur_details_strings();
  const quads = [];
  for (let i = 0; i < words.length; i += 16) {
    const [x, y, right, bottom, , , , , r, g, b, alpha, kind, offset, enabled] = words.subarray(i, i + 16);
    const text = kind === 4 || kind === 5 ? readString(core, strings + offset) : '';
    quads.push({ x, y, right, bottom, r, g, b, alpha, kind, enabled, text });
  }
  return quads;
};
const tabText = (w, h) => render(w, h).filter(quad => quad.kind === 4).map(quad => quad.text).join('\n');
const clickControl = (name, w = 752, h = 640) => {
  const quad = render(w, h).find(quad => quad.kind === 5 && quad.enabled && name.test(quad.text));
  assert.ok(quad, 'Missing enabled Details control ' + name);
  assert.equal(core.ur_details_click(w, h, (quad.x + quad.right) / 2, (quad.y + quad.bottom) / 2), 1);
  return [...new Int32Array(core.memory.buffer, core.ur_details_result(), 5)];
};
const financeChart = () => render().filter(quad =>
  quad.kind === 0 && quad.x >= 86 && quad.y >= 258 && quad.bottom <= 348);
const build = (tool, anchor, target = anchor) => {
  assert.equal(commands.plan({ tool, anchor, target, mode: 0, spacing: 4, rise: 6, spot: 0, flags: 0, points: [] }, true), 1);
  assert.equal(new Int32Array(core.memory.buffer, core.ur_plan_result(), 3)[2], 1);
};
assert.equal(commands.start(0), 1);
assert.match(tabText(), /Archipelago survey/);
select(3);
const preTax = city().tax;
assert.equal(click(236, 100)[0], 0);
assert.equal(city().tax, preTax);
assert.equal(commands.found(462), 1);
const undo = core.ur_undo_count();
const tax = city().tax;
select(3);
assert.equal(clickControl(/^Increase Income tax/)[0], 1);
assert.equal(city().tax, tax + 1);
assert.equal(core.ur_undo_count(), undo);
assert.equal(clickControl(/^Increase Income tax/, 620)[0], 1);
assert.equal(city().tax, tax + 2);
for (const width of [620, 752]) {
  const quads = render(width);
  const heading = quads.find(quad => quad.kind === 4 && quad.text === 'Citywide street policies');
  const religion = quads.find(quad => quad.kind === 5 && quad.text === 'Religion');
  assert.ok(heading && religion && heading.y >= religion.bottom, 'street heading must clear the Policy navigation buttons');
}
const groundRule = city().ground_rule;
assert.equal(clickControl(/^Next setting:/, 620)[0], 1);
assert.notEqual(city().ground_rule, groundRule, 'the street-policy button must follow its row');
click(600, 60);
assert.equal(core.ur_details_tab(), 11);
assert.equal(click(255, 301)[0], 1);
assert.equal(city().immigration, 2);
click(600, 60);
assert.equal(core.ur_details_tab(), 0);
click(450, 62);
assert.equal(core.ur_details_tab(), 13);
assert.match(tabText(), /7-day forecast/);
select(2);
click(600, 60);
assert.equal(core.ur_details_tab(), 10);
const tuition = city().education[8];
assert.equal(clickControl(/^Increase tuition for Trade school/i)[0], 1);
assert.equal(city().education[8], tuition + 1);
assert.match(msg(), /tuition set/);

select(4);
assert.match(tabText(), /12-month forecast/);
const bars = financeChart();
assert.ok(bars.length >= 12, 'the finance forecast should draw a full year of bars');
assert.equal(clickControl(/^Lines$/)[0], 0);
assert.notDeepEqual(financeChart(), bars, 'Line mode should change the forecast geometry');
assert.equal(clickControl(/^Bars$/)[0], 0);
assert.deepEqual(financeChart(), bars);
clickControl(/^Funding$/, 620);
assert.equal(core.ur_details_tab(), 17);
const funding = city().economy.funding[0];
assert.equal(clickControl(/^Increase Education$/i)[0], 1);
assert.equal(city().economy.funding[0], funding + 10);
assert.match(msg(), /funded at/);
clickControl(/^Back to finance$/);
assert.equal(core.ur_details_tab(), 4);
clickControl(/^Debt$/);
assert.equal(core.ur_details_tab(), 18);
const cash = city().cash;
assert.equal(clickControl(/^Loan \$5,000$/)[0], 1);
assert.equal(city().cash, cash + 5000);
assert.match(msg(), /Loan of/);
assert.equal(clickControl(/^Repay a loan$/)[0], 1);
assert.equal(city().cash, cash);
clickControl(/^Back to finance$/);
clickControl(/^Stocks$/);
assert.equal(core.ur_details_tab(), 19);
assert.match(tabText(), /Incentive|incentive/);
const incentive = city().economy.listing_incentive;
assert.equal(clickControl(/^Listing incentive:/)[0], 1);
assert.equal(city().economy.listing_incentive, !incentive);
click(600, 60);
assert.equal(core.ur_details_tab(), 4);

select(6);
assert.equal(core.ur_details_pick(463, 0), 1);
assert.match(tabText(), /Neighborhood/);
click(650, 65);
assert.match(tabText(), /Citywide/);
select(7);
click(600, 60);
assert.equal(core.ur_details_tab(), 12);
assert.equal(core.ur_details_parcel(), 462);
click(600, 60);
assert.equal(core.ur_details_tab(), 7);

build(1, 463, 468);
const depot = saved();
depot.game.city.plants[523] = 23; // Completed bus depot.
restore(depot);
select(1);
assert.equal(core.ur_details_pick(523, 0), 1);
assert.equal(core.ur_details_parcel(), 523);
assert.equal(readInspector(core, 523, 9)['Staffing target'], '2 / 2');
const staffingUndo = core.ur_undo_count();
assert.equal(clickControl(/^Decrease staffing target$/)[0], 1);
assert.equal(readInspector(core, 523, 9)['Staffing target'], '1 / 2');
assert.equal(core.ur_undo_count(), staffingUndo + 1);
assert.equal(commands.undo(), 1);
assert.equal(readInspector(core, 523, 9)['Staffing target'], '2 / 2');

select(2);
click(470, 62);
assert.equal(core.ur_details_tab(), 14);
assert.equal(clickControl(/^Choose /)[0], 1);
assert.equal(city().religion.state[1], 1);
assert.deepEqual(clickControl(/^Place shrine$/), [0, -1, -1, 103, 1]);

const property = saved();
property.game.city.property_status ??= Array(2640).fill(0);
property.game.city.property_status[524] = 1;
restore(property);
select(1);
assert.equal(core.ur_details_pick(524, 0), 1);
assert.equal(clickControl(/^Take possession$/)[0], 1);
assert.equal(city().property_status[524], 2);
assert.match(msg(), /Title transferred/);
assert.equal(commands.undo(), 1);
assert.equal(city().property_status[524], 1);

const council = saved();
council.game.city.council ??= Array(2640).fill(0);
council.game.city.council[0] = 1;
council.game.city.council[2] = 8;
council.game.city.council[5] = 463 + 1;
council.game.city.council[8] = 1;
council.game.city.council[9] = 1;
restore(council);
select(8);
assert.deepEqual(click(270, 160), [0, 463, 28, 0, 1]);
const beforeGrant = city().tax;
assert.equal(click(50, 160)[0], 1);
assert.equal(city().tax, beforeGrant - 1);
assert.match(msg(), /Council request granted/);
const taxHold = saved();
taxHold.game.city.council[0] = 2;
restore(taxHold);
select(3);
assert.equal(clickControl(/^Increase Income tax/)[0], 1);
assert.equal(city().tax, beforeGrant - 1);
assert.match(msg(), /blocked the tax increase/);

const petition = saved();
petition.game.city.religion.state[0] = 1;
petition.game.city.council[800] = 2;
petition.game.city.council[802] = 46;
petition.game.city.council[970] = 1;
restore(petition);
build(1, 526);
assert.ok(core.ur_undo_count() > 0);
select(8);
click(470, 62);
assert.equal(core.ur_details_tab(), 16);
assert.equal(clickControl(/^Decline request$/)[0], 1);
assert.equal(core.ur_details_tab(), 8);
assert.equal(city().council[800], 0);
assert.equal(core.ur_undo_count(), 0);
assert.match(msg(), /signatories will remember/);

const headings = [
  /City overview|Connect a power source/, /Click a parcel to inspect it/, /City services/,
  /Regional policy/, /City finances/, /Resident livability over time/, /Citywide safety/,
  /Neighborhood activity/, /City council/, /Regional market/, /Education and skills/,
  /Regional population/, /Neighborhood diagnosis/, /Weather history/, /Public religion/,
  /Select a temple on the map/, /There is no pending request/, /Service funding/,
  /Borrowing/, /Stock market/,
];
for (const [tab, heading] of headings.entries()) {
  select(tab);
  assert.match(tabText(), heading, 'desktop Details panel ' + tab);
  assert.match(tabText(620, 640), heading, 'mobile Details panel ' + tab);
}
console.log('Details passed desktop and mobile layouts, forecast charts, city edits, map picks and undo.');
