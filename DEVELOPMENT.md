# Development Guide

## Project Structure

```
ChainReaction3D/
├── src/
│   ├── game/           # Core game logic
│   │   ├── types.ts    # TypeScript types and interfaces
│   │   ├── board.ts    # Board state and game rules
│   │   └── engine.ts   # Game engine, moves, AI
│   ├── render/         # 3D rendering
│   │   └── renderer.ts # Three.js renderer with bloom
│   ├── ui/             # User interface
│   │   ├── gameui.ts   # UI panels and controls
│   │   └── styles.css  # Styling
│   ├── audio/          # Sound effects
│   │   └── manager.ts  # Web Audio API wrapper
│   ├── main.ts         # Entry point
│   └── vite-env.d.ts   # Vite type declarations
├── .github/workflows/  # GitHub Actions
│   └── deploy.yml      # Auto-deploy to Pages
├── index.html          # HTML template
├── package.json        # Dependencies
├── tsconfig.json       # TypeScript config
├── vite.config.ts      # Vite config
└── README.md          # Project documentation
```

## Key Components

### Game Logic (`src/game/`)
- **Board** - 2D grid with cells containing balls
- **Engine** - Handles moves, chain reactions, win conditions
- **AI** - Simple heuristic-based AI (can be improved)

### Renderer (`src/render/`)
- **Three.js** - Orthographic camera for clean grid view
- **Bloom** - UnrealBloomPass for glowing balls
- **Animation** - Smooth scale and position transitions

### UI (`src/ui/`)
- **Setup Panel** - Game configuration before start
- **HUD** - Current player, controls, player list
- **Game Over** - Winner announcement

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

### Threshold System
- Board size determines explosion threshold
- 5×5, 4×4 → 2 balls
- 6×6 → 3 balls  
- 7×7, 8×8 → 4 balls
- 9×9+ → 5 balls

### Chain Reactions
1. Place ball on cell
2. If count >= threshold, detonate
3. Detonation captures adjacent opponent cells
4. Captured cells may chain-detonate
5. Continue until no more chains

### Win Condition
- Last player with balls on board wins
- Draw if board clears completely

## Customizing

### Adding New Colors
Edit `src/game/types.ts`:
```typescript
export const PLAYER_COLORS = {
  // ... existing colors
  purple: { hex: '#aa00ff', emissive: '#3a0057', name: 'Purple' },
};
```

### Adjusting AI Difficulty
Edit `getAIMove()` in `src/game/engine.ts`:
- Increase/decrease scoring weights
- Add lookahead for better strategy
- Implement minimax for stronger AI

### Changing Visual Style
- Colors: `src/ui/styles.css`
- 3D appearance: `src/render/renderer.ts`
- Bloom settings: `UnrealBloomPass` parameters

## Deployment

The project auto-deploys to GitHub Pages on push to `main`:

1. Push to GitHub
2. GitHub Actions builds the project
3. Deploys `dist/` to Pages
4. Access at `https://yourusername.github.io/ChainReaction3D/`

## Testing

Manual testing checklist:
- [ ] Board sizes (5×5 to 11×11)
- [ ] Player counts (2-6)
- [ ] AI players (0-3)
- [ ] Chain reactions
- [ ] Undo functionality
- [ ] Win detection
- [ ] AMOLED mode
- [ ] Sound effects
- [ ] Mobile touch
- [ ] Tap-to-confirm mode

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