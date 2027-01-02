# The rules and AI players in WebAssembly

The rules and AI players for both modes, written again in C++ and in Rust. The game runs on C++ unless
someone chooses another one under **Engine** in the settings. Three.js still draws the board, and the menus and online rooms are
the same TypeScript either way. How fast they are is in [the design](../docs/design/8-speed.md#in-c-and-rust).

```
cpp/            # No libraries at all, not even the standard one
rust/           # Only the standard library
build/          # The finished files, which are in git so that tests need no compilers
build.sh        # Makes those files again
rules.ts        # Calls either of them from TypeScript
describeRules.ts # Checks either of them, for cpp.test.ts and rust.test.ts
```

Both have the same parts and take the same steps, so that the comparison is about the language.

## In the game

[`src/engines`](../src/engines) has one interface for all three. A game is always the same plain data, whichever engine made it.
So the WebAssembly ones are given the whole state before each action (`readState`), and keep nothing in between. That
makes it possible to switch in the middle of a game, and for everyone in a room to use another one. If a file cannot be loaded,
or stops working, TypeScript carries on.

## Building

Needed only after changing C++ or Rust. It takes `clang++` with `wasm-ld`, and Rust with the `wasm32-unknown-unknown` target.

```bash
npm run build:wasm
```

If `cargo` is not found, add it to the path first: `export PATH="$HOME/.cargo/bin:$PATH"`. The tests check the files in
`build/`, so build before testing, and commit those files along with the code.

## Checking

`npx vitest run wasm` has both versions play the [recorded games](../docs/design/data/games.json) and compares the state after
every action, as well as the scores, undoing and all boards. Then they play random games side by side with the TypeScript
version, where they have to allow and refuse the same actions, and have the same waves.

AI players have to choose what they did in the recorded games and in [`choices.json`](../docs/design/data/choices.json), and the
same as in TypeScript in random games. A wrong choice is rare even with a mistake in looking ahead, so another test compares
what moves are found to be worth, which has to be exactly equal.

Grandmasters only exist here (`planner.cpp` and `planner.rs`), so those two are compared with each other, through
[`plans.json`](../docs/design/data/plans.json). In the game they think in a worker (`src/engines/thinker.ts`), with an engine of
its own. Their tree takes up to 72 MB, which stays reserved until the page is closed.

## Calling them

Both files have the same functions, and hold one game at a time. Everything is a whole number. Cells are `y × size + x`. Shapes,
power-ups, zones and special cells are numbered in the order of the lists in [`types.ts`](../src/game/types.ts) and
[`shapes.ts`](../src/game/shapes.ts), except that special cells start at 1.

| Function | What it does |
| --- | --- |
| `getBuffer()` | Where 4,096 numbers of 32 bits are, which both sides read and write |
| `start(size, shape, players, first)` | Starts a Classic game |
| `startParty(seed)` | Right after that, makes it a Party game, with the seven options in the buffer |
| `play(kind, target)` | Plays an action. 1 if it was allowed, otherwise 0 |
| `playAll(count)` | Plays that many pairs of kind and target from the buffer. How many were allowed in a row |
| `readState(size, shape, players)` | Goes on from a state in the buffer, in the same order as `writeState` has it |
| `getActionCount()` | How many actions there were, without those before `readState` |
| `undo(people)` | Takes back the last action of a person, with a bit for each player who is one |
| `setLuck(seed)` | Where the random numbers of AI players start |
| `chooseAction(level)` | What an AI player would do: the kind plus 16 × the target. Levels go from 0 to 5 |
| `planAction(effort)` | What a grandmaster would do who thinks for shorter or longer. Only for tests |
| `chooseMove()` | The best cell for right now, without power-ups or looking ahead |
| `rateBestMove(turns, effort)` | What looking ahead finds the best move to be worth. Only for tests |
| `writeState()`, `writeBoard(size, shape)`, `writeScores()` | Fill the buffer. How many numbers they wrote |
| `getWaves()`, `getWavesLength()` | The waves of the last action, as numbers of 16 bits |
| `writeLanded()` | Fills the buffer with the cells where the last power-up made balls appear. How many there are |
| `startChain()`, `playChain(waves)` | The reaction that goes on after the game is won |
| `startFullChain(size, shape, extra)` | The same on a full board, for measuring |

Kinds of action are 0 to place a ball, 1 to skip, 2 to hand over, 3 for a hint, 4 to pick a power-up, and from 5 on to use one.

`start`, and the functions that write a board, expect a size and shape that the game has: they do not check. `chooseAction` needs a game that is not over.
