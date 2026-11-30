# Interface, text and input

## The display layer and text

A 2D layer drawn over the finished frame, for a display during play: a
crosshair, a hotbar, bars, numbers, labels. A game builds its whole display
afresh each frame; nothing is kept between frames.

```
let u0 = Strata.Render.ui_begin(1.0)                       -- this frame's display, at the game's scale
let u1 = Strata.Ui.rect(u0, Strata.Ui.centre(), 0.0, 0.0, 2.0, 16.0, (1.0, 1.0, 1.0, 0.9))
let u2 = Strata.Ui.icon(u1, Strata.Ui.bottom(), 0.0, -18.0, 32.0, stone_texture)
let u3 = Strata.Ui.frame(u2, Strata.Ui.bottom(), 0.0, -12.0, 44.0, 44.0, (0, 0, 24, 24), 4, (1.0, 1.0, 1.0, 1.0))
let u4 = Strata.Text.text(u3, Strata.Ui.top_left(), 10.0, 8.0, Strata.Text.default_font(), 14.0, (1.0, 1.0, 1.0, 1.0), "60 fps")
Strata.Render.draw_ui(u4)                                  -- one draw call, in the order built
```

- **Interface pixels.** At scale 1 one interface pixel is one point of the
  window: the display is the same physical size on a retina display and an
  ordinary one, and sharp on both. A larger scale, whole or fractional,
  makes everything larger. Every edge is snapped to a device pixel.
- **Anchors.** An element is placed by one of nine points of the screen and
  an offset; its own matching point sits there. A `bottom()` element is
  placed by the middle of its bottom edge.
- **Images.** `icon` draws a block texture. `Strata.Render.ui_atlas` takes
  one image of a game's own art; `image` draws a region of it and `frame`
  nine-slices one.
- **Text.** `Strata.Text.font` loads a TrueType or OpenType file;
  `default_font()` is built in (Noto Sans, Latin). A glyph is drawn into an
  atlas the first time it is used, as a distance field, and serves every
  size from there. `styled` takes a `TextStyle`: wrap width, alignment,
  outline, shadow. `runs` sets several fonts, sizes or colours on one
  baseline. `measure` gives a string's size before it is drawn.
- **Scripts.** Text is put in reading order (the Unicode bidirectional
  algorithm, by SheenBidi) and shaped by HarfBuzz: kerning, ligatures,
  joined Arabic, Indic conjuncts. A number in a right-to-left line reads
  left to right. A font takes a list of fallback fonts for the characters
  it lacks; a character no font has is drawn as the missing-glyph box.
- **New glyphs are spread over frames.** A frame spends at most 1 ms drawing
  glyphs it has not seen (`Strata.Text.set_raster_budget`); the rest appear
  a frame or two later. A glyph takes about 45 microseconds.

Limits:

- Widgets and layout are the toolkit's (`Strata.Gui`, under Interface toolkit).
- The whole display is rebuilt each frame. The layer holds 16 384 quads;
  more are dropped from the end and `Strata.Render.ui_dropped` says how many.
- Lines break at spaces and between Chinese, Japanese and Korean
  characters. There is no hyphenation and no dictionary breaking, so Thai
  does not wrap well.
- An outline can be about a sixth of the text's size at most.
- Small text is not hinted. It is readable at 8 pixels and softer than the
  system's.
- There is no language tag. Where Chinese and Japanese share a character,
  it is drawn from whichever font comes first in the fallback list; give
  each language's text its own font to get its own forms.
- The script lines were checked by eye for joining, direction and number
  order, not by a native reader and not against another renderer.
- A consumer's `forge.toml` lists `native/strata_text.c` beside the shim
  and links FreeType and HarfBuzz, both from Homebrew (see
  `viewer/forge.toml`). SheenBidi is in `native/sheenbidi` and is compiled
  into that file.

![The viewer's display](../ui-display.png)
![Text from 8 to 200 pixels](../ui-text-sheet.png)
![Wrapping, alignment, outline, shadow, mixed runs](../ui-text-styles.png)
![Six scripts, mixed direction, kerning and ligatures](../ui-text-scripts.png)

## Interface toolkit

`Strata.Gui` builds menus, settings screens and inventories on top of the
display layer. A game describes a screen afresh each frame as data; Strata
works out the rectangles, what the pointer, keys and pad did, and what to
draw. The values shown stay the game's.

```
let t = Strata.GuiDraw.theme()                                   -- the plain default, measured by Strata.Text
let screen = [Strata.Gui.place(Strata.Ui.centre(), 0.0, 0.0,
  Strata.Gui.panel(Strata.Gui.fixed(480.0), Strata.Gui.fit(), [
    Strata.Gui.label("Settings"),
    Strata.Gui.slider("volume", "Volume", volume, 0.0, 1.0, 0.05),
    Strata.Gui.toggle("shadows", "Shadows", shadows),
    Strata.Gui.choice("quality", "Quality", ["low", "high"], quality),
    Strata.Gui.field("name", "Name", name, 24),
    Strata.Gui.row(Strata.Gui.share(1.0), Strata.Gui.fit(), [Strata.Gui.button("ok", "OK")])]))]
let frame = Strata.GuiDraw.sample(ui_input, 1.0, true)          -- pointer, button, wheel, typing, the ui_ actions
let (gui, r) = Strata.Gui.run(gui0, t, frame, Strata.Ui.width(u0), Strata.Ui.height(u0), screen)
let volume2 = unwrap_or(Strata.Gui.changed(r, "volume"), volume)
let u1 = Strata.GuiDraw.paint(u0, r)
```

- **Layout.** `row`, `column`, `panel` and `scroll` hold children with the
  theme's padding and gap (`with_pad`, `with_gap`). A size is `fixed(px)`,
  `fit()` or `share(weight)` of what the parent has left (across its axis, the
  parent's whole inside; at the top of a layer, a share of the window). A
  layer is placed by one of `Strata.Ui`'s nine anchors; the UI scale is
  `Strata.Ui`'s.
- **Widgets.** `label`, `button`, `toggle`, `slider` (range and step),
  `field` (one line, through `Strata.Controls.text_edit`), `choice` (drops
  down a list over everything), `scroll` (a list with a wheel, a draggable
  bar, and focus kept in view), `space`.
- **Interaction** by a stable string id: `hovered`, `active` (holding the
  pointer: a dragged slider follows it anywhere), `clicked`, `changed`,
  `toggled`, `chose`, `edited`, `submitted`, `went_back`, `rect`, and
  `pointer_over` so the game does not act on the world under a menu.
- **Keys and pad** come through `Strata.Input` actions a game may rebind:
  `Strata.Gui.bindings()` maps `ui_next` (Tab, right bumper), `ui_prev` (left
  bumper, Shift-Tab), `ui_up/down/left/right` (arrows, d-pad, left stick),
  `ui_activate` (Enter, Space, pad south) and `ui_back` (Escape, pad east).
  Focus moves in tree order or to the nearest control in a direction; a
  focused slider steps on left and right; an open list takes up and down.
- **Theme** is a record (`gt_` fields: font, size, padding, gap, control
  height, label column, colours); `Strata.Gui.theme(measure)` is a plain dark
  default.
- **Headless.** `Strata.Gui` calls no C: with `pitch_measure` a test feeds a
  layout and raw input and gets rectangles and events (`test/gui_test.march`).

The viewer's settings screen (F1, or the pad's right stick click;
`viewer/lib/settings.march`) is built with it: four generation settings
applied by regenerating, the light mode, the voxel scale (on the next
start), the readout, and the settings file to read.

![The viewer's settings screen, a list open](../gui-settings.png)

Limits:

- No scissor: text crossing a scroll region's edge is left out, not cut.
- No retained tree, animation, tooltips, drag and drop, or windows the player
  moves; a field is one line, without selection or clipboard.
- Ids must be stable and unique on a screen; the game keeps them so.
- The pad paths are tested on raw states; no physical pad was used.

## Input

`Strata.Ffi.Vk` reads the window raw: is a key held, is a mouse button
held, where the pointer is. `Strata.Input` puts a game's own names over
that. A game lists bindings, each an action, a source and a weight, and
asks each frame about its actions, not about keys:

```
let map = Strata.Input.new([
    ("ahead", Strata.Input.Key(87), 1.0),          -- W
    ("ahead", Strata.Input.Key(83), -1.0),         -- S
    ("ahead", Strata.Input.PadAxis(1), -1.0),      -- left stick; up is negative
    ("jump", Strata.Input.Key(32), 1.0),
    ("jump", Strata.Input.PadButton(0), 1.0),      -- south
    ("fire", Strata.Input.MouseButton(0), 1.0),
    ("fire", Strata.Input.PadAxis(5), 1.0)])       -- right trigger
let input0 = Strata.Input.start(map)
-- each frame, after Strata.Ffi.Vk.poll()
let input = Strata.Input.step(input0, Strata.Render.input(input0, Strata.Ffi.Vk.first_pad()))
Strata.Input.value(input, "ahead")      -- -1 .. 1
Strata.Input.held(input, "fire")
Strata.Input.pressed(input, "jump")     -- true on the frame it went down
Strata.Input.released(input, "jump")    -- and on the frame it came up
```

- **Actions are the game's.** The names are strings of its choosing and the
  bindings are a list it could as well read from a file. The library knows
  no action and ships no default map.
- **Sources.** `Key` and `MouseButton` take GLFW's codes. `PadButton` takes
  GLFW's gamepad buttons, Xbox layout: 0 south, 1 east, 2 west, 3 north,
  4 and 5 the bumpers, 6 back, 7 start, 8 guide, 9 and 10 the stick clicks,
  11 to 14 the d-pad up, right, down, left. `PadAxis` 0 and 1 are the left
  stick's x and y, 2 and 3 the right stick's, -1 to 1 with y positive
  downward; 4 and 5 are the left and right triggers, 0 at rest to 1.
- **Value.** A held key or button adds its weight; an axis adds its reading
  times its weight; the sum is clamped to -1..1. Opposite keys cancel, and a
  key with the stick is still 1.
- **Held, pressed, released.** An action is held while any key or button of
  it is down or an axis of it is at least half way out (`with_press_point`),
  so a trigger works as a button. `pressed` and `released` are the frames
  on which that changed; `step` keeps the frame before to tell.
- **Dead zone.** 0.15 of an axis's throw unless `with_dead_zone` says
  otherwise. Inside it an axis reads exactly 0, and from its edge it rises
  evenly from 0 to 1. A stick's two axes share one round zone (`stick`), so
  a diagonal push keeps its direction; a trigger has its own (`dead_zone`).
- **Headless.** `Strata.Input` is pure: `step` takes a raw state that is
  plain data (`Strata.Input.raw(keys, mouse_buttons, pad_buttons, pad_axes)`),
  so a test or a replay feeds it without a window. `Strata.Render.input`
  fills one from the window, asking only about the keys the map binds.
- **Pads.** `Strata.Ffi.Vk.pad_connected`, `pad_button`, `pad_axis` and
  `first_pad` read up to 16 pads as of the last `poll`. A game with several
  players steps one `Input` a pad.
- **Typing.** `Strata.Ffi.Vk.typed()` is what was typed since the last
  `poll`, in order: Unicode code points, and the keys that type nothing
  (Backspace, Delete, the arrows, Home, End, Enter) as negative key codes,
  repeated as the system repeats them. `Strata.Controls.text_edit(text,
  caret, events, limit)` applies that list to a string and its caret and
  answers the new pair; `Strata.Controls.text_field_at` draws the field
  with the caret where it is. Enter and Escape are left in the list for
  the game.

```
let (name, caret) = Strata.Controls.text_edit(name0, caret0, Strata.Ffi.Vk.typed(), 24)
let u1 = Strata.Controls.text_field_at(u0, 20.0, 20.0, 240.0, 32.0, name, caret, true, back, fore, 16.0)
```

The viewer's controls are one such list (`controls()` in
`viewer/lib/strata_viewer.march`). On a gamepad: left stick walks, right
stick looks, south jumps (rises when flying, east sinks), the right trigger
digs and the left builds, the bumpers step through the hotbar, north
switches flying, the left stick's click sprints. A scripted run reads
Escape and nothing else, so a pad left plugged in cannot change a picture.

Limits:

- A pad is one GLFW has a mapping for; any other joystick is not seen.
  There is no rumble and no gyro.
- Pointer motion and scroll are not bindable: they are per-frame deltas and
  are read from `Strata.Ffi.Vk` as before.
- No chords, double taps or hold timers, and no rebinding screen.
- Typing takes at most 64 events a frame and drops the rest. There is no
  input method support (composed Chinese or Japanese), no selection and no
  clipboard; a field is one line.
- `text_field_at` shows the caret as a bar character put into the text, so
  in right-to-left or shaped text it can part joined letters.
- The gamepad and typing paths in the C shim were built without a physical
  pad and without typing into a window: the mapping, edges, dead zones and
  text editing are covered by tests on raw states, the shim's reading of
  GLFW is not.
