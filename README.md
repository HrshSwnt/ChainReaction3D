# Chain Reaction 3D

A sleek 3D Chain Reaction board game built with Three.js and Vite.

## Features

- 🎮 **3D Rendering** - Beautiful 3D balls with bloom/glow effects using Three.js
- 🎨 **Multiple Board Sizes** - 5×5, 7×7, 9×9, and 11×11 grids
- 👥 **Flexible Players** - 2-6 players with configurable AI opponents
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
```

## Game Rules

1. Players take turns placing balls on the grid
2. When a cell reaches the threshold (depends on board size), it explodes
3. Exploding cells capture adjacent opponent cells
4. Captured cells may chain-explode if they reach the threshold
5. Last player with balls on the board wins

## Tech Stack

- **Three.js** - 3D rendering with bloom post-processing
- **TypeScript** - Type-safe game logic
- **Vite** - Fast build tool and dev server
- **Vanilla JS** - No framework overhead, pure game loop

## Deployment

This project is configured for GitHub Pages deployment via GitHub Actions. Push to `main` and the workflow will automatically build and deploy.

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