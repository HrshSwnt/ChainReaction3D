# 6. The board on screen

This page describes the `sleek` style, which most themes have. [Two other styles](#other-styles) draw the same
things differently. Numbers are what version 2.4.0 uses. Sizes are in cells unless they say otherwise, and times in seconds.

## Layout

Every cell is a see-through cube, and balls float inside. [Rules](1-rules.md#where-cells-are-in-space) has where
each cube is. Center the board on the middle of the box around all cubes, and then move it
up by half a cell. So a flat board has its floor at height 0.

One cell is `8 × √2 / hypot(w, h, d)` units wide, where `w` and `d` are the width and depth of that box and `h`
is its height minus one, in cells. So every board is about as large as an 8 by 8 square, and seen from the same
distance.

- **Open sides** have no wall, so that the balls can be seen. That is the top, and on boards that bend also the
  front and right, for cubes that are on that surface.
- **Lines** along the cubes: full strength around open sides, 50% elsewhere (25% on boards that bend).
- **Floors and walls**: a tint of 10% and 16% (7% for walls on boards that bend). Draw what two cubes share only
  once, or it looks brighter.
- On boards that bend, the lines around open sides are mixed with 30% of the text colour.

### 2D grid

A plain grid from straight above, without walls. Lines are mixed with 20% of the text colour. Balls look the same.
Since height does not show, flying balls get up to 35% larger, and falling ones start 70% larger. Boards that bend
always stay in 3D.

## Balls

- The radius is 0.21.
- One ball is in the middle. More are spread evenly around it, at 0.95 radii for two balls and 1.15 for more.
  The circle leans: the height is half of the sideways offset.
- They turn around the middle at `0.4 + 2.2 × f²` radians per second, where `f` is the number of balls out of one
  less than the critical mass, at most 1. Each cell starts at another angle: `1.7x + 2.9y`.
- With one ball missing (**primed**), they glow and pulse: 6% larger and smaller, 7 radians per second.
- When their number changes, they glide to their new place. Each frame covers `1 − e^(−14t)` of the way.

**Glow:** on dark themes, bright parts bleed into their surroundings (bloom, with a strength of 0.14). Balls add
4% of their own colour as light at rest, 50% when primed and 100% in flight. On light themes, adding light does
not show. There, each ball has a soft halo in its own colour behind it, 3.2 times as wide as the ball: 45% strong
at rest, and 100% otherwise. Its colour is fully saturated, with a lightness of at least 55%.

**Light:** one lamp from above, to the left and far side, at `(−4, 10, −5)`, plus even light from everywhere.
Strength 1.7 and 0.35 on dark themes, 2.6 and 2 on light ones.

Frozen balls are grey (`#8d99a6` on dark themes, `#a3adb8` on light ones) with 28% of their own colour. They do
not turn, glow or pulse.

## Camera

| Board | Distance | Leaning back | Turned |
| --- | --- | --- | --- |
| Flat | 13 | 12° | 0° |
| Fold | 20 | 45° | 25° |
| Corner | 20 | 54.7°, along the diagonal of a cube | −45°, so that it faces the corner |
| 2D grid | 200 | 0° | 0° |

The camera looks at the middle from `(−sin(turn) × sin(lean), cos(lean), cos(turn) × sin(lean)) × distance`.
The distance is in units, and always stays the same. To make the board fit, change the angle of view: find where
the corners of all cubes are on screen, and fit them into the space between the controls, as large as possible. So
cubes look equally deep on every screen.

**Turning:** 0.007 radians per pixel. Flat boards can lean back 0° to 60° and turn all the way round. On boards
that bend, every side always has to face the viewer by at least 0.35 (1 is straight on, 0 is edge-on).

**Zooming:** 1 to 4 times, around the pointer or fingers. Once zoomed in, the board can be moved until its edge
reaches the edge of the space it has to fit into. The 2D grid cannot be turned, so dragging moves it.

A button brings the view back, and is only there when it changed. That takes about half a second: each frame
covers `1 − e^(−9t)` of the way, by the shortest turn.

## Input

| Input | Result |
| --- | --- |
| Tap or click | Choose a cell |
| Move the mouse over a cell | Mark it, if a ball could go there |
| Drag more than 10 pixels | Turn the board. It is not a tap any more |
| Two fingers | Zoom and move |
| Right mouse button, or Shift and drag | Move |
| Scroll | Zoom by `e^(−0.0015 × pixels)` |

To find the cell under a pointer, go by what people aim at: the balls. For each open side of each cell, take the
plane through the middle of the cell. Choose the cell whose middle is closest to where the pointer hits its plane,
but only if the pointer also hits its cube.

## Animations

People have to be able to follow a reaction. So every ball that is seen is a ball that moved in the rules, and
one wave is shown after the other.

| What | Time | How |
| --- | --- | --- |
| Placing a ball | 0.18 | Grows, a little too large and back |
| One wave | 0.32 | Balls fly to the neighbours, in an arc 0.75 high. A ring spreads from each exploding cell, with a radius from 0.2 to 0.8, and fades |
| Each next wave | × 0.94 | Down to 0.14 |
| Endless chain | 0.55 | Always the same. Fast flashes behind a result would be unpleasant |
| Ball from a power-up | 0.35 | Falls from 3 above. Each one starts 0.12 after the last |
| Shield, steal, grounded, handed over balls | 0.45 | A ring closes in on the cells, with a radius from 0.9 to 0.45 |
| A ball is destroyed | 0.6 | Breaks into 16 pieces at 0.47 from the middle of the cell it hit |
| A ball vanishes | 0.45 | Rises and shrinks |
| A crate lands | 0.6 | Falls from 4 above and bounces |
| Crates and shields change | 0.35 | Fade and grow |

Colours and owners change as the balls arrive, not before. If a ball is missing because a cell was unstable, a
new one grows while it flies.

After a move, everything else that happened is shown at once: crates, shields, special cells, zones, and balls
that vanished or changed hands. Only the ring that closes in on balls that changed hands is waited for.

If the page was out of sight, no step is longer than 0.25 seconds. If the device asks for less movement, leave out
the endless chain, pulsing of zones and hints, flickering, and the game behind the menus.

## Marks

- The cell under the mouse: its lines in the text colour, 40% strong. A selected cell is at 100%, and targets of
  a power-up at 60%. The floor has the same colour, at 12% of that (35% on light themes).
- A hint: the same in its own colour (`hint` in `themes.json`), pulsing between 50% and 100% every 1.4 seconds. The
  floor is at 45% of that.

## Party mode

**Crates** are wooden frames 0.7 wide (`#d0a77d`, or `#8b5e34` on light themes) with see-through sides, which turn
slowly. While locked, they are grey, fainter and still.

**Shields** are see-through bubbles in the player's colour with a radius of 0.47, in a net of triangles.

**Zones** have a border 0.09 wide on the floor. On boards that bend it is on the surface. Once announced, it
pulses between 35% and 100% every 1.6 seconds. Once closed, it stays at 100%, and there is a see-through fence
around it and a look of its own inside. Changes take 0.4 seconds.

| Zone | Colour, dark and light themes | Inside |
| --- | --- | --- |
| `closed` | the theme's `danger` | Diagonal stripes, 0.25 wide |
| `clear` | `#ffab40`, `#b35900` | A light fill, and a lid on top |
| `freeze` | `#bfe6ff`, `#3f7fa8` | A light fill |

**Special cells** have a look of their own, and a small disc with the number that is left. It is always in front of
the balls: on a block in the middle, and otherwise in the corner at the far right. It jumps when it goes down.

| Cell | Colour, dark and light themes | Look |
| --- | --- | --- |
| `unstable` | `#ff5330`, `#d83a12` | Only the corners of a cube, and flickering sides |
| `sturdy` | `#7d8ca3`, `#66788f` | A heavy frame |
| `block` | `#717b8f`, `#8f98a8` | A solid cube with more cracks each time. In the end it breaks into 27 pieces |

The number goes down for each explosion as the balls leave, and for a block as each ball hits it.

## Other styles

Each theme has a `style` in `themes.json`: `sleek`, `pixel` or `cel`. Layout, camera, input and timing are the same in
all of them. The style can change at any moment, even during an animation.

**Flat tones**, in both `pixel` and `cel`. Instead of smooth light, balls and everything solid have three tones of their own
colour: 30% in the shade, 58% where the light only grazes them, and 100%. With `n · l` as how directly a place faces the
light (1 is straight at it), the tones change at 0 and 0.5. The light comes from `(−0.55, 0.7, −0.5)`, lower than usual, so
that balls seen from above still have a shady side. What glows is less dark: glowing at full strength takes away 45% of the
shade. Balls also have a small white spot where the light would reflect.

There is no bloom and no halo. A ball that is primed or flying has a **star** behind it instead, in the colour of a halo:
11 points, from 1.25 to 1.75 times the ball's radius, with sharp edges.

**Pixel art** (`pixel`): draw everything at a low resolution and enlarge it without smoothing. Aim for 24 pixels along each
side of a cell, or 13 for the game behind the menus. Each one covers a whole number of the screen's pixels, and at least 2.
No edge is smoothed, also not between tones. The numbers on special cells have digits made of pixels, on a square.

**Comic** (`cel`): every ball has an outline in the theme's `border` colour, 13% larger than the ball. The lines around open
sides are 0.045 wide. Marks have lines of that width too, just inside the others (91% of the size of the cube). Floors have
a tint of 16% and walls of 30%.
