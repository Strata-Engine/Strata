# A tint for each figure: design

Status: built, all of it (tint, flash, traced figures, the match's hit flash).
Date: 2026-12-31. The images of its goldens (`figure-tint`, `-night`,
`-mirror`) are still to be made on the Mac, and the GPU budget is unmeasured.
Where the code differs from the text below, "As built" at the end says how.
Rulings: `docs/animation-ledger.md`.
Follows: `2026-11-11-animation-design.md`.

## Intent

Every figure of a rig shares one palette. So a game cannot flash the one that
was hit, grey out one that is stunned, or give two sides the same body in
different colours. A second rig per colour works, but it uses up rigs (256)
and cannot fade.

## Goals

- One colour and strength per figure, set at any time.
- A flash that fades by itself.
- A traced figure's tint shows in reflections too (section 4).

## Non-goals

- Different palettes per figure, or a tint per part.
- Outlines and see-through figures.

## The design

### 1. The API

    Strata.Anim.tint(a, fig, r, g, b, strength)             -- linear colour, strength 0..1
    Strata.Anim.flash(a, fig, r, g, b, strength, seconds)   -- fades to the tint beneath
    Strata.Anim.clear_tint(a, fig)

A hit flash is one line:

    Strata.Anim.flash(a, fig, 1.0, 1.0, 1.0, 0.8, 0.12)

A flash lies over the tint and does not replace it. A new flash replaces the
old one. Out-of-range numbers are clamped, and a figure id that is gone is
ignored, as elsewhere in `Anim`.

### 2. The kernel

`AnFig` gets a tint, a flash colour and strength, and the flash's time left
and length. `an_update` counts the time down for every figure, also for those
the camera culled. Drawing uses

    s = flash strength * (time left / length)
    colour = mix(tint colour, flash colour, s)
    strength = max(tint strength, s)

They are left out of `an_hash`. They change no mark, socket or hit, and two
runs that differ only in colour must still agree.

`an_place` clears all of it, so a new figure never starts with an old one's tint.

### 3. To the shader

`FigInst.flags` has 32 bits and uses one. The tint takes the rest:

| bits | what |
|---|---|
| 0 | moved since last frame |
| 1-7 | strength, 0..127 |
| 8-15, 16-23, 24-31 | r, g, b, square-root coded |

`FigInst` stays 32 bytes. `figure.vert` passes the word on as a new flat
output at location 8. Locations 6 and 7 are taken by `quad.vert`, which shares
the fragment shader, so `quad.vert` writes 0 there.

`gbuffer.frag` mixes it into the palette colour before it is written:

    albedo = mix(albedo, tint, strength)

The light pass needs no change, so a tinted figure is lit like any other. A
white flash in a dark cave is therefore dark. To make a flash read at night,
strength above one half also raises the emission the G-buffer already carries:

    emission = max(emission, (strength - 0.5) * 2 * FLASH_GLOW)

`FLASH_GLOW` starts at 0.3 and is judged by eye.

`an_draw_list` gives each part a flags word with the figure's id in it. It gets
one more array beside that, the packed tints. `an_x_draw_list` has a weak
stand-in in `strata_vk.c` for games without figures; both change together.

### 4. Rays

Up to 64 traced figures are seen by the light pass's rays. A ray that hits one
reads the rig's palette. The figure's group row in the body table has a spare
integer (`dims.w`). It holds the same packed word, `figure_ray` passes it on,
and `Hit` gains `uint tint`. So a flash shows in a mirror.

Figures that are not traced cast only a shadow, which has no colour.

## Budget

| | target |
|---|---|
| 500 figures of 16 parts, CPU | no measurable change |
| GPU geometry pass | under 0.05 ms more |

## Testing

- `anim_test`: a flash fades to exactly the tint after its time. The hash is
  the same with and without. A culled figure's flash runs out on time.
- The packing round-trips to within one step.
- All figure goldens are unchanged with no tint set.
- A new golden: four figures of one rig, untinted, red at half strength,
  flashing, and flashing at night. One stands before a mirror.

## Order of work

1. The kernel, the packed word, the two shaders, the golden.
2. Traced figures.
3. The viewer's match flashes a figure on a hit.

## Risks

- The light pass keeps history per pixel. It stores light, not colour, so a
  flash should leave no trail. The emission is the exception: a glowing flash
  near a wall may linger for a few frames. If it shows, drop the emission to
  the figure's own pixels.

## As built

- **The mix.** Section 2's formula fades a white flash on an untinted figure
  through grey, because the tint colour under it is black at strength 0. The
  kernel folds the two layers exactly: with tint strength `t` and flash
  strength `s`, `strength = 1 - (1 - t)(1 - s)` and
  `colour = (tint * t * (1 - s) + flash * s) / strength`.
- **Clearing.** `an_place` moves a figure and is called every frame, so it
  must not clear the colour. `an_spawn` does.
- **The shader.** No new output at location 8, and `quad.vert` is untouched:
  the word fits in spare bits of `v_w1` (strength) and `v_face` (colour).
  `cross.vert` and `loose.vert` share the fragment shader as well and would
  have needed the output too.
- **`FLASH_GLOW` is 0.15.** At 0.3 a white flash was a flat silhouette at
  night and burnt out by day.
- **The glow lights nothing.** Mirror rays see it. The rays that gather light
  into the per-pixel memory do not, so a flash leaves no light on a wall.
  They do take the tint's colour.
- A seen figure's glow needs light mode 4 or up, as all emission does.
