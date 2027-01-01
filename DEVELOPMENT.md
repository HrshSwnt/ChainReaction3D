# Development Guide

## Project Structure

```
src/
├── main.ts               # Creates the parts below and connects them
├── theme.ts              # Player colours
├── game/                 # Rules. Pure functions, no DOM or Three.js
│   ├── types.ts
│   ├── board.ts          # Grid queries, critical mass, legal cells
│   ├── reaction.ts       # Chain reactions, resolved in waves
│   ├── engine.ts         # Turns, elimination, winning, undo
│   ├── ai.ts             # Move choice
│   ├── names.ts          # Random names and the "(AI)" label
│   └── testing.ts        # Board notation and seeded random for tests
├── app/
│   ├── controller.ts     # Runs a game: turns, AI pacing, when input counts
│   └── settings.ts       # Options and their defaults
├── input/
│   └── boardInput.ts     # Pointer events to cell taps and hovers
├── render/
│   ├── renderer.ts       # Scene, camera, bloom, grid, hover rings
│   ├── ballLayer.ts      # Ball meshes and move animations
│   ├── boardLayout.ts    # Cell and world coordinates
│   └── animator.ts       # Timed animations driven by the render loop
├── ui/
│   ├── domUI.ts          # Which panel is visible
│   ├── setupPanel.ts
│   ├── hud.ts
│   ├── gameOverPanel.ts
│   ├── dom.ts            # Small DOM helpers
│   └── styles.css
└── audio/
    └── manager.ts        # Synthesised sound effects
```

Tests sit next to the code they cover, as `*.test.ts`.

## How a Move Flows

1. `boardInput` turns a tap into a cell and calls `GameController.tapCell`.
2. The controller calls `playMove`, which returns the next `GameState` and the list of
   explosion waves. The previous state is never modified.
3. `BallLayer.animateMove` plays the waves, moving the existing meshes from cell to cell.
4. When it finishes, the controller adopts the new state and continues with any AI turns.

The controller knows the board, UI and audio only through the `BoardView`, `GameUI` and
`GameAudio` interfaces, so its tests use simple stand-ins.

Starting or leaving a game increments a session number. Anything still waiting on an
animation or AI delay compares it afterwards and stops if it has changed.

## Running the Game

```bash
# Development
npm run dev
# Opens at http://localhost:3000

# Production build
npm run build
# Outputs to dist/

# Preview production
npm run preview
```

## Game Rules Implementation

### Critical Mass
A cell explodes when it holds as many balls as it has neighbours, on every board size:
- Corner: 2
- Edge: 3
- Elsewhere: 4

### Chain Reactions
1. Add the ball to the cell.
2. Every cell at critical mass explodes at the same moment. This is one wave.
3. Each exploding cell loses one ball per neighbour, and each neighbour gains one and
   changes to the player's colour. Balls are never created or lost.
4. Repeat until no cell is at critical mass, or the player owns every ball.

The second stopping condition matters: a won board can hold too many balls to ever settle,
so its final position may show cells above their limit. During play, no cell at rest does.

### Turns and Winning
- A player with no balls is out, once they have had their first turn. Their turns are skipped.
- The last player left wins. Draws cannot happen, because balls never leave the board.

## Customizing

### Player Colors
Edit `src/theme.ts`. Colors are matched to players by position in the list.

### Random Names
Add to the list in `src/game/names.ts`. Players can type anything, so always insert names
with `textContent`, never through an HTML string.

### Adjusting AI Difficulty
`chooseMove()` in `src/game/ai.ts` plays out each legal move and scores the result with
`evaluateBoard()`. Change the weights there, or search further ahead for a stronger AI.

### Changing Visual Style
- Colors: `src/ui/styles.css`
- Lighting, bloom and background: `src/render/renderer.ts`
- Ball materials and animation timing: `src/render/ballLayer.ts`
- Space kept clear for the HUD: the padding on `#game-canvas` in `src/ui/styles.css`

## Deployment

The project auto-deploys to GitHub Pages on push to `main`:

1. Push to GitHub
2. GitHub Actions tests and builds the project
3. Deploys `dist/` to Pages
4. Live at <https://hrshswnt.github.io/ChainReaction3D/>

The repository's Pages source must be set to **GitHub Actions** (Settings → Pages). A fork
needs this done once before its first deploy.

## Testing

```bash
npm test            # Run once
npm run test:watch  # Re-run on change
npm run check       # Type check, then test
```

The tests cover the rules (including full random games on every board size), the AI, turn
handling, and that the balls drawn after each move match the real board. Pull requests run
them too.

They do not cover layout or appearance, so check these by hand after visual changes:
- [ ] The setup menu fits without scrolling on desktop and upright phones, with 6 players
- [ ] The HUD does not cover the board, in wide, square and tall windows
- [ ] AMOLED mode
- [ ] Sound effects
- [ ] Touch input

## Performance Tips

- Three.js uses orthographic camera (faster than perspective)
- Bloom pass can be expensive on mobile
- Ball count is limited by board size
- Consider reducing bloom on low-end devices

## Future Improvements

See README.md for the full list of planned features:
- Multiplayer (WebRTC)
- Turn timers
- Hint system
- Power-ups
- Levels and progression
- Sound effects and music
