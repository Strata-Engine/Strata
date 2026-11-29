// Reuse native Details layout, text, and hit tests without the desktop renderer.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [sourceDir, outputDir] = process.argv.slice(2);
const source = name => readFileSync(join(sourceDir, `${name}.march`), 'utf8');
const emit = (name, content) => writeFileSync(join(outputDir, `${name}.march`), content);

function browserModule(code) {
  return code.replace(/^  needs Window\n/m, '')
    .replaceAll('Ur.Hud', 'Ur.BrowserHud')
    .replaceAll('Ur.UiTheme', 'Ur.BrowserHudTheme')
    .replaceAll('Ur.ReligionUi', 'Ur.BrowserHudReligion')
    .replaceAll('Strata.Text', 'Strata.BrowserDetailsText');
}

// Mark the desktop's drawn buttons so the browser can give them focus and names.
function markControls(code, controls) {
  for (const { before, position, title, enabled = 'true' } of controls) {
    assert.ok(code.includes(before), `Details control moved: ${before}`);
    code = code.replace(before, `T.control(${before}, ${position}, ${title}, ${enabled})`);
  }
  return code;
}

// Wasm32 truncates boxed Atom tuple fields. Keep the native hit logic and
// encode the returned actions as Ints for Ur.BrowserDetails.
function browserReligionActions(code) {
  const ids = new Map([
    ['none', 0], ['patron', 1], ['festival_policy', 2], ['offering_policy', 3],
    ['offer', 4], ['rededicate', 5], ['offering_choice', 6], ['signer_page', 7], ['place_shrine', 8],
  ]);
  const action = /^  fn action\([^\n]*\) : \(Atom, Int\) do\n[\s\S]+?^  end$/m;
  assert.match(code, action, 'Ur.ReligionUi.action no longer returns (Atom, Int)');
  return code.replace(action, definition => definition.replace(': (Atom, Int) do', ': (Int, Int) do')
    .replace(/\(:(\w+), /g, (_, name) => {
      assert.ok(ids.has(name), `Unknown Ur.ReligionUi action ${name}`);
      return `(${ids.get(name)}, `;
    }));
}

const hudControls = {
  finance_button: [{
    before: 'fitted(a, x +. 9.0, y +. 6.0, width -. 18.0, 11.0, name, true)',
    position: 'x, y, width -. 2.0, 27.0',
    title: 'if name == "-" || name == "+" do "" else name end',
  }],
  education_rows: [{
    before: 'finance_button(a, x +. width -. 114.0, y, 32.0, "-", true)',
    position: 'x +. width -. 114.0, y, 30.0, 27.0',
    title: '"Decrease tuition for " ++ S.education_name(stage)',
  }, {
    before: 'finance_button(a, x +. width -. 81.0, y, 32.0, "+", true)',
    position: 'x +. width -. 81.0, y, 30.0, 27.0',
    title: '"Increase tuition for " ++ S.education_name(stage)',
  }],
  finance: [{
    before: 'label(a, x +. width -. 126.0, y +. 93.0, 11.0, "Show latest", true)',
    position: 'x +. width -. 128.0, y +. 89.0, 92.0, 21.0',
    title: '"Show latest"',
  }],
  finance_marks: [{
    before: 'if selected do U.rect(a, 0, x +. 1.0, plot.bottom +. 1.0, plot.step -. 2.0, 2.0, (0.87, 0.94, 0.92, 1.0)) else a end',
    position: 'x, plot.bottom -. 90.0, plot.step, 110.0',
    title: '(if m.projected do "Forecast for month " else "Report for month " end) ++ int_to_string(m.month)',
  }],
  market_columns: [{
    before: 'if index == selected do U.rect(a, 0, x, y +. 60.0, step -. 2.0, 2.0, (0.8, 0.92, 0.88, 1.0)) else a end',
    position: 'x, y, step, 62.0',
    title: '(if income do "Household income, month " else "Housing occupancy, month " end) ++ int_to_string(S.get(sample, 0))',
  }],
  stock_rows: [{
    before: 'label(a, x +. width *. 0.78, y, 11.0, "$" ++ int_to_string(Ur.Market.market_value(s)), false)',
    position: 'x, y, width -. 10.0, 16.0',
    title: '"Select " ++ Ur.Market.company_name(c, s)',
  }],
  activity_rows: [{
    before: 'U.rect(a, 0, x, y, width -. 36.0, 33.0, (0.09, 0.17, 0.20, 1.0))',
    position: 'x, y, width -. 36.0, 33.0',
    title: 'event.title',
    enabled: 'S.valid(event.lot)',
  }],
  production_partner_button: [{
    before: 'label(a, x +. 5.0, y +. 3.0, 10.0, title ++ " " ++ location, true)',
    position: 'x, y, 102.0, 18.0',
    title: 'title ++ " " ++ location',
  }],
  staffing_stepper: [{
    before: 'label(a, left +. 9.0, y +. 1.0, 14.0, "-", target > 0)',
    position: 'left, y, 28.0, 23.0',
    title: '"Decrease staffing target"',
    enabled: 'target > 0',
  }, {
    before: 'label(a, left +. 41.0, y +. 1.0, 14.0, "+", target < capacity)',
    position: 'left +. 32.0, y, 28.0, 23.0',
    title: '"Increase staffing target"',
    enabled: 'target < capacity',
  }],
  property_panel: [{
    before: 'label(a, left +. 8.0, y +. 5.0, 11.0, title, active)',
    position: 'left, y, 158.0, 26.0',
    title: 'title',
    enabled: 'active',
  }],
  policy_rows: [{
    before: 'label(a, x +. 197.0, y +. 2.0, 13.0, "-", true)',
    position: 'x +. 186.0, y, 32.0, 25.0',
    title: '"Decrease " ++ value',
  }, {
    before: 'label(a, x +. 231.0, y +. 2.0, 13.0, "+", true)',
    position: 'x +. 220.0, y, 32.0, 25.0',
    title: '"Increase " ++ value',
  }],
  district_policy: [{
    before: 'label(a, x +. 481.0, y +. 2.0, 13.0, "-", true)',
    position: 'x +. 470.0, y, 32.0, 25.0',
    title: '"Previous setting: " ++ value',
  }, {
    before: 'label(a, x +. 515.0, y +. 2.0, 13.0, "+", true)',
    position: 'x +. 504.0, y, 32.0, 25.0',
    title: '"Next setting: " ++ value',
  }],
  plus_minus: [{
    before: 'label(label(a, x +. 11.0, y +. 2.0, 13.0, "-", true), x +. 45.0, y +. 2.0, 13.0, "+", true)',
    position: 'x +. 34.0, y, 32.0, 25.0',
    title: '"Increase " ++ subject',
  }, {
    before: 'label(a, x +. 11.0, y +. 2.0, 13.0, "-", true)',
    position: 'x, y, 32.0, 25.0',
    title: '"Decrease " ++ subject',
  }],
};

const hud = source('hud');
const starts = [...hud.matchAll(/^  (p?fn|p?type) (\w+)\b/gm)];
const declarations = new Map(starts.map(([_, kind, name], i) => {
  const start = starts[i].index;
  const end = starts[i + 1]?.index ?? hud.lastIndexOf('\nend');
  const code = hud.slice(start, end).replace(/\n  (?:--|doc )[\s\S]*$/, '').trimEnd();
  return [name, { kind, code }];
}));

const entryPoints = new Set([
  'sidebar', 'menu_width', 'menu_x', 'menu_y', 'panel_tab_at', 'weather_button_at',
  'detail_button_at', 'religion_tab_at', 'religion_at', 'economy_page_at', 'economy_at',
  'finance_click', 'stock_click', 'policy_at', 'tuition_at', 'activity_at', 'diagnosis_row_at',
  'council_at', 'production_partner_at', 'property_at', 'parcel_staffing_at', 'safety_reset',
]);
const required = new Set();
function include(name) {
  if (required.has(name)) return;
  required.add(name);
  const definition = declarations.get(name);
  assert.ok(definition, `Ur.Hud is missing ${name}`);
  const code = definition.code.replace(/"(?:\\.|[^"\\])*"|--[^\n]*/g, ' ');
  for (const [, call] of code.matchAll(/(?<![.\w])(\w+)\s*\(/g)) {
    if (declarations.has(call)) include(call);
  }
}
for (const name of entryPoints) include(name);

const body = [...declarations].filter(([name, { kind }]) => required.has(name) || kind.endsWith('type'))
  .map(([name, { code }]) => {
    if (name === 'religion_at') code = code.replace(': (Atom, Int) do', ': (Int, Int) do');
    if (name === 'plus_minus') code = code.replace('y : Float)', 'y : Float, subject : String)');
    if (name === 'funding_rows') code = code.replace('funding_buttons(width +. 36.0), top)', 'funding_buttons(width +. 36.0), top, S.service_group_name(group))');
    if (name === 'debt_panel') code = code.replace('x +. 346.0, y +. 330.0)', 'x +. 346.0, y +. 330.0, "bond amount")');
    if (name === 'stocks_panel') code = code.replace('x +. 330.0, y +. 84.0)', 'x +. 330.0, y +. 84.0, "listed tax break")');
    const exposed = entryPoints.has(name) ? code.replace(/^  pfn /, '  fn ') : code;
    return markControls(exposed, hudControls[name] ?? []);
  }).join('\n');
const preamble = hud.slice(0, starts[0].index).trimEnd()
  .replace(/^  import (\S+)\.\{([^}]+)\}$/gm, (_, module, members) => {
    const used = members.split(', ').filter(name => new RegExp(`\\b${name}\\b`).test(body));
    return used.length ? `  import ${module}.{${used.join(', ')}}` : '';
  });

// Distinct names preserve Ur.Sea.forecast's record layout during wasm compilation.
const browserHud = browserModule(`${preamble}\n${body}\nend\n`)
  .replace(/(?<![.\w])forecast(?=[ \t]*\()/g, 'finance_forecast');
emit('browser_hud', browserHud);
emit('browser_hud_theme', browserModule(source('ui_theme')));
emit('browser_hud_religion', browserModule(markControls(browserReligionActions(source('religion_ui')), [{
  before: 'fitted(a, x +. 8.0, y +. 6.0, width -. 18.0, 11.0, content, enabled)',
  position: 'x, y, width -. 2.0, 27.0',
  title: 'if content == "Choose" || content == "Selected" do "" else content end',
  enabled: 'enabled',
}, {
  before: 'button(a, x +. width -. 85.0, y +. 3.0, 85.0, if selected do "Selected" else "Choose" end, selected, true)',
  position: 'x +. width -. 85.0, y +. 3.0, 83.0, 27.0',
  title: '(if selected do "Selected " else "Choose " end) ++ patron_title(god)',
}])));
