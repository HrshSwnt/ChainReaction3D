# Chain Reaction 3D

A sleek 3D Chain Reaction board game built with Three.js and Vite.

**[▶ Play it in your browser](https://hrshswnt.github.io/ChainReaction3D/)**

## Features

- 🎮 **3D Rendering** - Beautiful 3D balls with bloom/glow effects using Three.js
- 🎨 **Multiple Board Sizes** - 5×5, 7×7, 9×9, and 11×11 grids
- 👥 **Flexible Players** - 2-6 players with configurable AI opponents
- ✏️ **Player Names** - Everyone gets a random name, which you can change before starting
- 🌑 **AMOLED Mode** - Pure black background for OLED displays
- ♿ **Accessibility** - Tap-to-confirm mode for users who need extra confirmation
- ↶ **Undo** - Take back moves if you play accidentally
- 🔊 **Sound Effects** - Optional audio feedback
- 📱 **Responsive** - Works on desktop and mobile with touch support

## Quick Start

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build

# Preview production build
npm run preview

# Type check and run the tests
npm run check
```

## Game Rules

1. Players take turns placing a ball on an empty cell or one they already own
2. A cell explodes when it holds as many balls as it has neighbours: 2 in a corner, 3 on an edge, 4 elsewhere
3. An exploding cell sends one ball to each neighbour and captures it, along with any balls already there
4. Captured cells explode in turn if they reach their own limit, and a cell can explode more than once
5. A player with no balls left after their first turn is out, and the last player standing wins

Undo returns to your previous turn, taking back any AI moves made since.

## Tech Stack

- **Three.js** - 3D rendering with bloom post-processing
- **TypeScript** - Type-safe game logic
- **Vite** - Fast build tool and dev server
- **Vitest** - Tests for the rules, AI, turn handling and animations
- **No UI framework** - Plain DOM and a single render loop

## Deployment

This project is configured for GitHub Pages deployment via GitHub Actions. Push to `main` and the workflow tests, builds and deploys to <https://hrshswnt.github.io/ChainReaction3D/>.

## Future Enhancements

- [ ] Peer-to-peer multiplayer via WebRTC
- [ ] Turn timers
- [ ] Hint system showing optimal moves
- [ ] Limited placement zones with turn limits
- [ ] Power bar system from chain reactions
- [ ] Power-ups with various effects
- [ ] Levels with different instant reaction counts
- [ ] Skewed power-up density on larger boards
- [ ] Background music
- [ ] Power bar decay for slower players
- [ ] Buffer blocks that absorb reactions

## License

MIT
