# The design of Chain Reaction 3D

This describes version 2.4.1 completely, without depending on a programming language, a graphics
library or a UI framework. With these pages and the files in [`data/`](data), you can build the game
again in something else and check that it plays the same.

| Page | What is in it |
| --- | --- |
| [1. Rules](1-rules.md) | Boards, chain reactions, turns, winning, undo |
| [2. Party mode](2-party.md) | Luck, power bar, power-ups, crates, zones, special cells |
| [3. AI players](3-ai.md) | Six levels, and exactly how they choose |
| [4. Playing](4-playing.md) | Turns on screen, timer, pauses, hints, messages, the order of turns, scores, series, votes, tutorial |
| [5. Online rooms](5-online.md) | Messages, the host as referee, returning, changing hosts |
| [6. The board on screen](6-board.md) | 3D and 2D layout, camera, input, animations |
| [7. Menus, looks and sound](7-screens.md) | Screens, options, themes, sound effects, music |
| [8. Speed](8-speed.md) | What to measure, and how fast the game is in TypeScript, C++ and Rust |

## The game in short

Two to six players take turns to place a ball on a board of 5×5 to 11×11 cells. A cell with as many
balls as it has neighbours explodes: one ball flies to each neighbour and takes that cell over, which
can make it explode as well. Whoever has no balls left is out, and the last player wins.

**Classic** mode is exactly that, with no luck. **Party** mode adds power-ups, crates, zones and cells
that change for a while. People play on one device or in online rooms, with or without AI players.

## What has to be the same

- **Must match exactly:** the rules, the luck of Party mode, who scores what, and the messages of
  online rooms. Two devices work out the same game separately, so the smallest difference would leave
  them with different boards.
- **Must match to compare speed:** the AI players. They are measured in work done, not time, so both
  versions do the same work only if they choose the same moves. With the same random numbers, they do.
- **Should feel the same:** how long animations take, when input counts, what each screen offers.
  Numbers are given as a starting point.
- **May differ:** how anything is drawn or built, exact spacing, and how the music is synthesised.

Classic's rules are finished. They have not changed since the version tagged `classic-v1.0.0`, and
should not change in another version either.

## Words used here

- **Player id**, or **seat**: 0 to 5, in order of turns. People have the first seats and AI players
  the last ones, unless [the order](4-playing.md#the-order-of-turns) was changed.
- **Cell number**: `y × size + x`. `x` goes right from 0 and `y` goes down from 0. "In order" means by
  cell number, unless something else is said.
- **Current player**: whose turn it is, and whose ball is placed. **Mover**: who decides where. They
  only differ when a turn was handed over.
- **Number** means a 64-bit floating-point number (IEEE 754 double) wherever fractions are involved.
  `floor` rounds down and `round` rounds to the nearest whole number, with halves going up.
- **Sorting** never changes the order of items that compare as equal (a stable sort).
- `random()` is a source of numbers from 0 up to but not including 1. Outside the rules of Party mode,
  any source will do. To get the results in `data/`, use the generator in
  [2. Party mode](2-party.md#luck) with the given seed.

## Checking another version

The data was written by version 2.4.1, and a test keeps it true to the code.

| File | What it is for |
| --- | --- |
| [`random.json`](data/random.json) | The first five random numbers for some seeds, and the generator's state after each, as an unsigned number |
| [`boards.json`](data/boards.json) | Every shape and size: how many balls each cell needs (`.` is a gap), the neighbours of each cell in order, and for bent boards where each cell is in space |
| [`games.json`](data/games.json) | 26 whole games in both modes, with a check after every action |
| [`choices.json`](data/choices.json) | What AI players choose in the middle of big games |
| [`plans.json`](data/plans.json) | What grandmasters choose in those games when they only think for a moment |
| [`messages.json`](data/messages.json) | Messages of online rooms that are valid, and some that must be refused |
| [`lessons.json`](data/lessons.json) | Boards, steps and texts of the tutorial |
| [`texts.json`](data/texts.json) | Names, messages and emotes, AI replies, power-ups, and the help |
| [`themes.json`](data/themes.json) | All colours, and how each theme is drawn |

A name in curly brackets in a text, such as `{hint}`, stands for an [icon](7-screens.md#icons).

A good order is: random numbers, boards, Classic games, Party games, choices, then everything else.

### Recorded games

Each game in `games.json` has:

- `size`, `shape`, `first` (who starts), and `levels`, with the AI level in each seat. The number of
  levels is the number of players. The first `people` seats count as people, which only matters for
  undo. AI levels are used for them as well.
- `party`: null for Classic, or the options of a Party game. Its seed is `seed`.
- `seed`: also where the random numbers for the AI's choices come from, for the whole game. This is a
  separate generator from the one in the Party game, which just starts at the same number.
- `actions`: everything that was done, written [as in messages](5-online.md#actions). `"hint"`,
  `"handOver"` and `"skip"` were put in on purpose. Everything else is what the AI at the mover's level
  chose, so a complete version can find the actions by itself.
- `checks`: one check before the first action and one after each, separated by spaces.
- `middle` and `end`: the state written out after half of the actions (`floor(number of checks / 2)`)
  and after the last.
- `scores` (points and wins) and `feats`: see [Scores](4-playing.md#scores).
- `undone`: what undo leads to after some number of actions: how many actions are left, and the check.

Each entry in `choices.json` is one decision. Replay `after` actions of `game`, and have the AI choose
at `level`, with a new random generator that starts at `seed`. `plans.json` is the same for
[grandmasters](3-ai.md#grandmasters), with `effort` instead of a level.

### Writing down a state

A state is written as one line of text, with these five parts separated by `|`:

1. The board. Rows are separated by `/` and cells by a space. `##` is a gap and `..` an empty cell.
   Otherwise a letter for the owner (`a` is player 0), then the number of balls. Special cells then
   have `u` (unstable), `s` (sturdy) or `b` (block) and the number they are at, such as `..b3`.
2. The current player. 3. The mover. 4. The winner, or `-`.
5. `-` in Classic. In Party, these separated by `;`: the state of the luck as an unsigned number, the
   round, turns left in it, points, offers, saved power-ups, whether a power-up was used this turn (1
   or 0), crates, shields, grounded players, clearing zones left, the zone, quiet turns, who missed
   their turn, and skipping.

In part 5, lists are separated by `,` and an empty list is `-`. Offers and saved power-ups have one
entry per player, with the names joined by `+`, or `-` for none. Crates are `x.y`, with an `L` while
locked. Shields are `x.y.player`. The zone is `kind.x.y.width.height.closesAt.opensAt`, or `-`. Skipping has a
1 for each player who is `due`, a 2 if they are `done`, or else a 0. Lists
keep the order in which things were added.

The check is the 32-bit FNV-1a hash of that line, as 8 lower-case hexadecimal digits: start with
2166136261. For each character, combine with XOR, then multiply by 16777619 and keep the lowest 32 bits.
