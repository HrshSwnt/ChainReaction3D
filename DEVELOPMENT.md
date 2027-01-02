# Development Guide

## Project Structure

```
docs/design/              # How the whole game works, for building it in another language
└── data/                 # Recorded games and other data to check such a version with
docs/plans/               # What could come later, and what to think of first
public/                   # Copied to the site as it is: licences of icons and fonts
bench/                    # A page that measures how fast the game is
wasm/                     # The rules and AI players in C++ and in Rust, which can be chosen in the settings
src/
├── designData.test.ts    # Keeps docs/design/data up to date
├── main.ts               # Creates the parts below and connects them
├── theme.ts              # Themes: colours for the page, board and players, and how everything is drawn
├── reducedMotion.ts      # Whether the device asks for less movement
├── game/                 # Rules. Pure functions, no DOM or Three.js
│   ├── types.ts
│   ├── board.ts          # Grid queries, critical mass, legal cells
│   ├── reaction.ts       # Chain reactions, resolved in waves
│   ├── engine.ts         # Turns, elimination, winning, undo
│   ├── party.ts          # Party mode: power bars and crates
│   ├── powerUps.ts       # Party mode: what each power-up does, and where a ball can go
│   ├── zones.ts          # Party mode: where and when a zone is closed, and what it does to balls
│   ├── specialCells.ts   # Party mode: unstable and sturdy cells, and blocks
│   ├── partyAI.ts        # What the AI does with its turn, including power-ups
│   ├── random.ts         # Repeatable luck
│   ├── ai.ts             # The best move for right now, and what boards are worth
│   ├── search.ts         # The best move when looking ahead
│   ├── difficulty.ts     # How well each level of AI plays
│   ├── score.ts          # Points for a finished game, and who is ahead
│   ├── awards.ts         # What stood out in a series, and who gets an award for it
│   ├── timeUp.ts         # What happens when time runs out
│   ├── emotes.ts         # The messages and emotes that can be sent
│   ├── aiEmotes.ts       # What AI players say, and when
│   ├── names.ts          # Random names and the "(AI)" label
│   ├── shapes.ts         # Which cells each shape of board has, and where they are in space
│   ├── notation.ts       # Boards and whole games written as text, for lessons and tests
│   ├── classicGames.json # Whole games that Classic mode must always play the same
│   └── testing.ts        # Seeded random and fingerprints for tests
├── engines/              # Runs the rules and AI players in TypeScript, C++ or Rust
│   ├── engine.ts         # What an engine does, and the one in TypeScript
│   ├── wasmEngine.ts     # The ones in C++ and Rust
│   ├── thinker.ts        # Has grandmasters think in the background
│   ├── thinker.worker.ts # Where they do
│   └── current.ts        # The chosen one, which the rest of the game calls
├── app/
│   ├── controller.ts     # Runs a game: turns, when input counts, what is shown
│   ├── session.ts        # Where moves come from: this device, the AI or the network
│   ├── tutorial.ts       # Steps through the lessons
│   ├── demoGame.ts       # The AI game behind the menus, on the chosen board
│   ├── lessons.ts        # Text and starting board of each lesson
│   ├── helpCards.ts      # Every topic and card of the help
│   ├── demo.ts           # Works out what the small boards in the help show
│   ├── local.ts          # Games on one device: settings, score and series
│   ├── online.ts         # Entering rooms, starting games in them, leaving
│   ├── turnClock.ts      # Countdown for one turn
│   ├── gate.ts           # Keeps AI players waiting during a pause
│   └── settings.ts       # Options, and their defaults
├── match/                # Several games in a row, on one device or online
│   ├── contest.ts        # The score and the series
│   ├── scoreKeeper.ts    # Everyone's points, and whose turn it is to go first
│   ├── order.ts          # Who takes turns when
│   ├── surprise.ts       # Picks another board or mode for the next game of a series
│   └── vote.ts           # Games to vote on in a room, and counting the votes
├── net/                  # Online play. No DOM
│   ├── hostRoom.ts       # Host's side: seats, checking and passing on moves
│   ├── guestRoom.ts      # Guest's side: following the host, reconnecting
│   ├── protocol.ts       # Messages, and checks on incoming ones
│   ├── connection.ts     # Connection interfaces and keep-alive pings
│   ├── peerTransport.ts  # The real connections, using PeerJS
│   ├── roomCode.ts       # Room codes and links
│   └── testing.ts        # In-memory connections for tests
├── input/
│   └── boardInput.ts     # Pointer events to taps, hovers, drags and pinches
├── render/
│   ├── renderer.ts       # Scene, lights, bloom, render loop
│   ├── boardCamera.ts    # Fits, turns and zooms the board, finds the cell under a point
│   ├── boardGrid.ts      # The cubes or plain grid, and markers for hovered, selected and hinted ones
│   ├── ballLayer.ts      # Ball meshes, and animations of moves and power-ups
│   ├── partyLayer.ts     # Crates and shields
│   ├── zoneLayer.ts      # The zone, in the style of its kind
│   ├── specialLayer.ts   # Special cells, and the numbers above them
│   ├── numbers.ts        # What those numbers look like
│   ├── frame.ts          # The edges of a cube, for crates and sturdy cells
│   ├── halo.ts           # The glow of balls on light themes, and stars in the full themes
│   ├── toon.ts           # Flat tones instead of smooth light, for the full themes
│   ├── boardLayout.ts    # Cell and world coordinates
│   └── animator.ts       # Timed animations driven by the render loop
├── ui/
│   ├── domUI.ts          # Which panel is visible
│   ├── setupPanel.ts     # Main menu
│   ├── onlinePanel.ts    # Online menu and room
│   ├── gameForm.ts       # What both of those have in common: all options and the start row
│   ├── orderDialog.ts    # Changes the order of turns
│   ├── votePanel.ts      # The cards to vote for the next game
│   ├── voteNotice.ts     # Mentions a vote in windows that cover it
│   ├── standings.ts      # Table of points
│   ├── awardList.ts      # Awards at the end of a series
│   ├── seriesSetting.ts  # Number of games, and what counts
│   ├── confirmDialog.ts  # Asks before something that cannot be taken back
│   ├── modeSetting.ts    # Classic or Party, with a summary of the Party options
│   ├── partyDialog.ts    # The window with the Party options, and their descriptions
│   ├── boardSetting.ts   # Board size and shape choices
│   ├── aiSetting.ts      # Number of AI players and their difficulty
│   ├── choiceGroup.ts    # Row of buttons with one selected
│   ├── toggle.ts         # On/off switch
│   ├── preferenceToggles.ts # 2D grid, sounds, music and tap to confirm
│   ├── quitButton.ts     # Leaves a game, after asking if it is online
│   ├── helpDialog.ts     # The help: a list of topics, and their cards
│   ├── helpPicture.ts    # What is above the text of a card
│   ├── miniBoard.ts      # A small board that plays a demonstration
│   ├── helpMark.ts       # The question mark beside an option
│   ├── lessonDialog.ts   # Every lesson, with a tick on those done
│   ├── timerSetting.ts   # Turn length and time-out choices
│   ├── hintSetting.ts    # Number of hints, and who gets them
│   ├── hud.ts
│   ├── playerList.ts     # Players in the HUD, with power bars and speech bubbles
│   ├── powerTray.ts      # Buttons for your own power-ups, and for aiming them
│   ├── powerUpTexts.ts   # Icon, name and instructions of each power-up
│   ├── playerDialog.ts   # What a host can do with another player
│   ├── settingsDialog.ts # Theme, 2D grid, sounds, music and tap to confirm
│   ├── pageTheme.ts      # Passes a theme's colours to the style sheet
│   ├── titleArt.ts       # The name of the game, which writes itself
│   ├── titleScreen.ts    # Asks for a tap first, where the browser needs one to allow sound
│   ├── toast.ts          # Short messages that go away by themselves
│   ├── emotePicker.ts    # Choosing something to say
│   ├── emoteSpot.ts      # Bubbles with what players say, in the player list and the score table
│   ├── pausePanel.ts     # Covers the board during a pause, with the settings and a way out
│   ├── choiceMarker.ts   # Slides to the chosen one of a row of buttons
│   ├── countdown.ts      # Keeps a time left on screen up to date
│   ├── motion.ts         # Unfolding, popping and counting, for all menus
│   ├── gameOverPanel.ts
│   ├── tutorialPanel.ts  # Lesson text beside or below the board
│   ├── dom.ts            # Small DOM helpers
│   ├── icons/            # Every icon, as lines and as pixels
│   ├── styles.css
│   └── themeStyles.css   # Fonts, and what the full themes change
└── audio/
    ├── manager.ts        # Synthesised sound effects
    ├── music.ts          # Plays the music, and fades it in and out
    ├── composer.ts       # Writes the music, one step at a time
    ├── energy.ts         # How lively the music is
    └── instruments.ts    # Plays notes with the Web Audio API
```

Tests sit next to the code they cover, as `*.test.ts`.

## How a Move Flows

1. `boardInput` turns a tap into a cell and calls `GameController.tapCell`.
2. The controller calls `playAction`, which returns the next `GameState` and the list of
   explosion waves. The previous state is never modified.
3. `BallLayer.animateMove` plays the waves, moving the existing meshes from cell to cell.
4. When it finishes, the controller adopts the new state and continues with any AI turns.

The controller knows the board, UI and audio only through the `BoardView`, `GameUI` and
`GameAudio` interfaces, so its tests use simple stand-ins.

Starting or leaving a game aborts the previous one's `AbortSignal`. Anything still waiting on
an animation or someone's move checks it afterwards and stops.

The controller starts a `TurnClock` whenever a person has to move, and plays the result of
`chooseTimeUpAction` if it runs out. The session decides how long they get. AI players are not
timed.

`GameController.askForHint` adds a `'hint'` action, then works out what very hard would do. Only the
device of whoever asked does that. The action leaves the board alone, but being in the record means
that every device counts the same hints, also after reconnecting or a change of host. `undo` carries a
hint along to the earlier turn, or hints would be endless against AI players. Online, the host
refuses hints beyond `hintLimit`.

If hints are only for those who are behind, `findHintSeats` decides who that is from the score when a
game starts. Online, the host sends this with the game (`hintSeats`), so that everyone agrees.

The session also decides whether the game is paused. Meanwhile the controller stops the clock and
ignores taps, and the session holds back AI moves. A move already being animated still finishes.

## Engines

Playing an action, and deciding for AI players, goes through `engines/current.ts`. It passes the call to the engine chosen in
the settings: C++ (the usual one), Rust or TypeScript. All of them take and return the same plain data and play exactly alike, so the choice
can change during a game, and does not matter to others in a room. Everything else, such as legal moves, lessons, scores
and drawing, is always TypeScript.

**A change to the rules or AI players has to be made in all three**: in `src/game`, `wasm/cpp` and `wasm/rust`. Then run
`npm run build:wasm`. The tests fail if they differ. More is in [wasm/README.md](wasm/README.md).

## Scores and Menus

`LocalPlay` runs games on one device, and `OnlinePlay` those in a room. Both offer `start`,
`setReady`, `hold`, `endSeries` and `clearScore`, and `main.ts` passes each button to whichever is in
use. Both use a `Contest` for the score and the series, and describe it to the UI as a `Match`
(a room's `Lobby` is one too), so the same panels show it.

`GameOptions` are the choices that mean the same everywhere. They belong in `GameForm`, which puts
them in both menus. `LocalPlay` holds the chosen `GameSettings`. A new room starts with its options,
and the host's changes are copied back, except for the number of AI players. What someone prefers for
themselves, whatever they play, belongs in `PreferenceToggles` instead, which puts it in the settings
and on the pause screen.

On one device, `LocalPlay` keeps a copy of the `Contest` from before each game, and returns to it if
the game is given up.

## Online Play

The host's browser is the referee. Every guest connects to the host, not to each other.

- Actions are deterministic, so only actions are sent and every device works out the same board.
- A guest's own move shows at once and goes to the host, which checks it is legal and that
  guest's turn before passing it on. If it does not fit, the host sends that guest the whole
  game again.
- Each device times its own player and acts when time runs out. If the host hears nothing for
  another 5 seconds (`LATE_MOVE_MS`), it acts for that guest and sends them the game again.
  The host's clock also stands still while it shows a power-up.
- Each time a guest is sent the whole game, it comes with the next `sync` number, which the guest
  repeats with every action. The host ignores actions with an older one, because they were meant
  for a board that the guest no longer has.
  Everyone else's countdown is only for show.
- AI players' moves are chosen by the host, because the AI breaks ties at random. The host names
  them too, as soon as they are added to the room.
- The host decides about pauses too. Guests ask, and the host tells everyone how long is left and
  how many pauses they still have. A move that was already on its way when the game was paused
  still counts.
- Emotes go through the host as well, which speaks for the AI players and drops emotes that
  come too fast. Only ids from `emotes.ts` are accepted, so nobody can send text of their own.
- `Contest` adds up finished games by replaying them (`scoreGame`). A score belongs to the
  person's secret or the AI player's position, so it survives leaving, renaming and a new host.
  Guests are sent scores without the secrets.
- Both points and wins are always counted, so changing what counts needs no recalculation.
- What could earn an award (`findFeats`) is found in the same way, and kept with the score for as
  long as the series lasts. Each device works out who gets the awards from that.
- After a game in a series, the host's device counts down from the moment it has shown the last
  move (`gameEnded`), then starts the next game itself. During a series, someone who loses their
  connection keeps their seat until they leave, and the AI plays for them.
- Surprise boards are picked as soon as a game ends, by changing the room's options. So everyone
  sees what is next, and the host can change it like any other option.
- Anyone in `guests` but not in the running game's `seats` joined after it began. They only get
  the lobby. If nobody else is left when the host goes, they become the host of an open room.
- Both sides ping every 3 seconds. After about 15 seconds of silence a connection counts as
  lost, and the guest keeps trying to return for two minutes.
- A guest's seat is tied to a secret kept in their browser tab, so reloading and joining the
  same room again returns them to it. They are sent everything so far and replay it.
- The host keeps one guest ready to take over: the co-host, or else whoever joined first. Besides
  what every guest knows, that guest gets a `Succession`, which says who has which seat, secret and
  score. They become the host by claiming the room code from the PeerJS server. Only one device can
  hold a code, so everyone else simply reconnects to the same one and ends up with the same host.
- A host who finds their code taken, after being cut off for a while, joins the new host's room.
- If the host and the next in line vanish together, the room is lost.
- `GameSession` hides all this from the controller, which only asks for the next move.

Increase `PROTOCOL_VERSION` in `src/net/protocol.ts` when changing messages **or game rules**.
Otherwise people with an older page open could end up with different boards.

Finding each other relies on PeerJS's free public server. To use another, pass its options to
`new Peer(...)` in `src/net/peerTransport.ts`.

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
A cell explodes when it holds as many balls as it has neighbours, on every board:
- Corner: 2
- Edge: 3
- Elsewhere: 4

### Board Shapes
A gap is `null` in `board.cells`, and is not a neighbour of anything. Use `allPositions` and
`getCells` to go through the cells that exist.

To add a shape, add it to `src/game/shapes.ts` and name it in `src/ui/boardSetting.ts`. Every cell
needs at least two neighbours, all cells must be connected, and the shape must reach all four
sides of its outline. The tests check this at every size. Increase `PROTOCOL_VERSION` as well.

Cells always have flat coordinates, even on the fold and corner boards, which wrap around a box.
`getCube` says where each cell is in space, and `getSides` which way the board faces. Cubes along
an edge of the box belong to both sides. Laying the corner board out flat needs a cut, and
`getCellAcrossCut` joins the cells beside it. The tests check that neighbours are always exactly
the cubes that touch.

`BoardCamera` stops bent boards from turning so far that a side is out of sight, so that every
ball can be seen and every cell can be tapped.

### Chain Reactions
1. Add the ball to the cell.
2. Every cell at critical mass explodes at the same moment. This is one wave.
3. Each exploding cell loses one ball per neighbour, and each neighbour gains one and
   changes to the player's colour. Balls are never created or lost.
4. Repeat until no cell is at critical mass, or the player owns every ball.

The second stopping condition matters: a won board can hold too many balls to ever settle,
so its final position may show cells above their limit. During play, no cell at rest does.

`BoardView.continueReaction` carries on from that position behind the result, until it settles or
another board is shown. In simulated games most wins never settle. This is only for show: the
game is over and its state does not change.

### Turns and Winning
- A player with no balls is out, once they have had their first turn. Their turns are skipped.
- A turn can also be skipped or handed over to the next player. After a hand-over, `moverId` is
  whoever chooses the cell and `currentPlayerId` is still whose ball it is. Everything that asks
  "who are we waiting for?" should use `moverId`.
- `actions` records all of this and can be replayed. `moves` lists only the balls placed.
- A first turn cannot be skipped, because a player with no balls could never be knocked out.
- The last player left wins. Draws cannot happen, because balls never leave the board.

### Party Mode
`GameState.party` is null in Classic games. In a Party game it holds the power bars, crates and
saved power-ups. Picking or using a power-up is an action of its own that does not end the turn.
All luck comes from the seed given to `createGame`, so replaying the actions always gives the same
game. Online, the host sends the seed with the game, and nothing else about crates or power-ups.
That means every device knows what the others have saved and what comes next. `hidePowerUps` only
keeps it off the screen, so someone who digs into the page could still find out.

`GameController` keeps track of the power-up being aimed, and marks the cells it can be used on
with `BoardView.setTargets`. Using one neither restarts the turn timer nor uses up time while its
effect is shown. `PartyLayer.change` compares the crates and shields on screen with the new ones
and animates the difference. The HUD decides what to keep secret, in `getTrayOwner`.

`PartyState.zone` is the zone that is closed or announced, with its kind and the rounds it closes and
opens in. It never changes in between, so "is it closed?" depends only on the round. Zones come
between crates: they are announced when crates unlock, and gone when the next ones land. Without
crates (`hasCrates`), zones and special cells keep the same times.
`getZoneAreas` lists every rectangle with 25% to 40% of a board's cells. `canPlaceNow` is the one place
that decides where a ball can go.

- `clear` and `freeze` zones are walls (`isWalledOff`): reactions lose every ball that reaches one, and
  power-ups cannot be aimed inside. Critical masses stay as they are
- A `clear` zone empties its cells as the round starts, in `startRound`. `MAX_CLEARS` limits how often:
  without a limit, simulated 7×7 games went from about 40 rounds to over 300
- After every move and power-up, `takeFrozenBalls` hands over the frozen balls of anyone who just lost
  their last ball outside. People who had nothing outside when it froze stay in the game
- `endTurn` passes over anyone without a move, or whom a zone just knocked out, and lists the first
  kind in `PartyState.missed`. This is not an action of its own, because it follows from the others
- `BallLayer.settle` then shows what a zone changed, by comparing the balls on screen with the board

`Cell.special` makes a cell unstable, sturdy or a block, and holds its number. It is replaced rather
than changed, so copies of a board can share it, and Classic cells do not have it at all.

- `getCriticalMass` takes it into account. A cell that just changed can hold that many balls already,
  so compare with `>=`. It then waits for the next ball, because only cells that a ball reaches explode
- `wearDown` counts it down. This also keeps reactions finite: unstable cells make balls, so beside a
  zone that divides the board they could otherwise go on forever
- `SpecialLayer` counts down on its own as `BallLayer` animates each explosion. The tests check that it
  always ends up at what the rules say

Whoever moves first after something lands has the first pick. So that this is not always the same
player, `countTurns` makes every fifth round a turn longer. `PartyState.turnsLeft` counts the turns of
players who are out as well. On 5×5 with two medium AI players, this brought the share of games that the
first player wins from about 60% down to 53%. On 7×7 with four players, it went from 34% to 24%.
Use `withoutSurprises` whenever the AI tries something out, so that it cannot see what comes next.

To add a power-up, add it to `POWER_UPS` and `PowerUpUse` in `src/game/types.ts`. The compiler then
points out what is missing: its rules, its texts, how the AI aims it and how it is sent online.
Increase `PROTOCOL_VERSION` as well. The tests ask for a lesson about it too.

Measure a new one as well: give one to a random player in the middle of thousands of games between hard AI players, and see
how much more often they win than without. On 7×7, Double and Fuse bring 7 to 12 points and Skip 4 or none. Grounded
used to cost 12 points with two players and 10 with three, because it only kept people off empty cells. Since it also keeps
them from setting anything off, it brings 1, 0, 3 and 4 points with 2, 3, 4 and 6 players.

The AI tries each power-up, its best ball and the next player's reply, and uses whichever leaves it
best off. `PARTY_VALUES` in `src/game/ai.ts` says what it would rather save. It tries things out
with made-up luck, because using the game's own would tell it the future.

Hard and very hard look at the worst reply instead, and count a saved power-up for more, so they
wait for better moments (`USE_SEARCH` and `AHEAD_VALUES` in `partyAI.ts`). No level looks at which
power-ups the others have saved, because a game can keep those secret.

`classic.test.ts` replays games recorded from the version tagged `classic-v1.0.0`, including what
the AI chose. If it fails, the code is wrong, not the recording.

## Customizing

### Themes
Add to `THEMES` in `src/theme.ts`, and it shows up in the list. Player colors are matched to
players by position. Keep each position's hue, because people playing together online may have
different themes. The tests check that text is readable and that players can be told apart.

The style sheet only uses the variables set in `src/ui/pageTheme.ts`, never colors of its own.

Movement is the same: use `--move-time`, `--move-ease` and `--slide-ease` (for heights), or the helpers in
`src/ui/motion.ts`. Then every style moves in its own way, and nothing moves if the device asks for that.

Light themes have no bloom, because the board itself would glow. Their balls have halos instead,
in a brighter version of the ball's colour so that they do not look like shadows.

A theme's `style` decides how things are drawn. `sleek` is the usual look. `pixel` and `cel` are the full
themes: `themeStyles.css` has their fonts and menus, and `src/render` checks the style for the board.
Pixel art is the same scene at a low resolution, which `Renderer.getRatio` chooses.

### Icons
Use `icon('hint')` for the markup, or write `{hint}` in a text that is shown with `withIcons`. Never use
emoji, which look different on every device. To add one, give it an SVG of both packs in
`src/ui/icons/icons.ts`: Phosphor (duotone) and Pixelarticons. For what they do not have, draw the pixels in
`pixels.ts`. Something that has only an icon needs an `aria-label`.

### The 2D Grid
The 2D grid is the same scene with other lines and a camera straight above, so switching does not
disturb a move. `BoardLayout.isFlat` says which one to draw. Boards that bend ignore the setting.

### Random Names
Add to the list in `src/game/names.ts`. Players can type anything, so always insert names
with `textContent`, never through an HTML string.

### Adjusting AI Difficulty
The levels are in `SKILLS` in `src/game/difficulty.ts`:

- `attention` is the chance of noticing each possible move. The weaker levels pick the best of the
  ones they notice, so they slip up the way people do.
- `search` is how many turns to look ahead, and how much effort to spend on it. Effort is counted in
  balls and explosions rather than time, so a level is as strong on a slow phone as on a fast
  computer. On a fast desktop computer, very hard takes up to 26 ms on the biggest board. Nothing on
  screen moves in the meantime.

`chooseMove()` in `src/game/ai.ts` plays out each legal move and scores the result with
`evaluateBoard()`. Medium does only that, and has to stay as it is because the recorded games in
`classic.test.ts` depend on it.

`searchMove()` in `src/game/search.ts` also tries out the replies, and assumes that everyone else
is out to get it. It has its own compact copy of the rules, which is far faster than the engine.
`search.test.ts` compares the two, so a change to how balls, shields, zones or special cells work has to be made in
both.
Moves without an explosion are rated by what they change, and the tests check that this gives the
same choices.
It knows nothing about the luck in Party mode, or about power-ups that could still be used.

`difficulty.test.ts` has the levels play each other. Each should win most games against the one
below. With more players the steps are smaller, because everyone gets in the way of everyone. They
are smaller in Party games too, because of the luck. Looking 4 turns ahead there would make hard
as good as very hard.

Grandmasters work in another way, and only in `wasm/` ([design](docs/design/3-ai.md#grandmasters)). Looking further ahead
in the way of `searchMove()` did not help: with ten times the effort it won 65% of Classic games with two players
against very hard, and only 19% with four, where 25% is fair. Playing the game on many times wins 95% and 54%. In
Party it is 71% and 43%, because of the luck.
`CurrentEngine.decide` sends their turns to a worker, and lets them play like very hard if there is none or the
engine is TypeScript. `COMMON_DIFFICULTIES` has the levels that are the same in all engines.

When an AI moves for someone who ran out of time, it also counts how bad the board is for them
and looks ahead to its own turn, which comes next.

### Adding Emotes
Add them to `EMOTES` in `src/game/emotes.ts`, and to `REPLIES` in `aiEmotes.ts` for how AI players
answer. Increase `PROTOCOL_VERSION`, because older pages would ignore the new ones.

### Changing the Tutorial
Edit `src/app/lessons.ts`. There is a course for the basics and one for Party mode. Each lesson is a
board and the steps to take on it, and uses the real rules. A step has a text and the only action
that is allowed. The opponent's steps play by themselves. `tutorial.test.ts` checks that the boards
do what the texts say, so update it as well.

Lessons that someone has done are remembered by their title, so a new title takes the tick away.

### Changing the Help
Edit `src/app/helpCards.ts`. A card is about one thing, and has at most 35 words. Give it a small board
where possible: a position and the actions to play from there. `playDemo` uses the real rules, and throws
if an action is not allowed. `helpCards.test.ts` checks all of this.

A question mark beside an option is `helpMark('id')`, or the last argument of `createToggle` and
`ChoiceGroup`. Add the card to `OPTION_CARDS` for it. In a `<label>`, the question mark would become what
the label is for, so the label needs a `for`.

### Changing the Music
There are no recordings. `Composer` decides which notes to play from the chords, a random tune that
changes every 4 bars, and the energy from 0 to 1. `Energy` has a level for menus and one for games,
and every wave of explosions raises it for a while. How each voice sounds, and how loud it is, is in
`instruments.ts`. The tune uses the same five notes as the sound effects, so that they never clash.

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

Browsers store the page for 10 minutes, but each deploy deletes the script and styles of the one
before. A stored page that misses them gets the new one, with the script in `index.html`. If that does
not help, it says so instead of staying blank.

## Testing

```bash
npm test            # Run once
npm run test:watch  # Re-run on change
npm run check       # Type check, then test
```

The tests cover the rules (including full games on every board size and shape), the AI, turn
handling, online play between simulated devices (including dropped connections), and that the
balls drawn after each move match the real board. Pull requests run them too.

`designData.test.ts` compares the game with the files in `docs/design/data`, which are for versions of
the game in other languages. If it fails, the game changed. If that was the plan, write the files again
with `npx vitest run designData -u` and update the text in `docs/design`. In Classic, it never should be.

They do not cover layout, appearance or real WebRTC connections, so check these by hand:
- [ ] Two devices on different networks can play an online game, in Classic and in Party mode
- [ ] The setup menu fits without scrolling on desktop and upright phones, with 6 players
- [ ] The HUD does not cover the board, in wide, square and tall windows and on phones held sideways
- [ ] A room of six with scores, and the standings between games, on a small phone both ways up
- [ ] Every theme, on the board and in the menus, including the font and icons of the full ones
- [ ] The title writes itself once, in every style, and not if the device asks for reduced motion
- [ ] Switching the 2D grid on and off during a game
- [ ] The pause screen, with a score for six players, on a small phone both ways up
- [ ] A changed order of turns, with an AI player in the middle, on one device and in a room
- [ ] A vote before the first game and in a series: a winner, a tie, rejecting, cancelling and a new vote
- [ ] Hints on the board and for power-ups, in the 2D grid, on a bent board and on a light theme
- [ ] Crates, shields and every power-up, on a flat board, the 2D grid and a bent board
- [ ] The chain reaction carries on behind the result
- [ ] Neither that nor the game behind the menus is shown if the device asks for reduced motion
- [ ] Sound effects, and the one that plays when they are turned on
- [ ] "Tap to start" shows in a browser that blocks sound, and the music starts with the tap
- [ ] Music in menus, in a long chain reaction, during a pause and after returning to the page
- [ ] Touch input, including dragging with one finger and pinching with two

## Performance Tips

To measure the speed, run `npm run dev` and open `http://localhost:3000/bench/`. Keep that page in view.
A phone has to open it with `https`. Safari runs pages from a plain `http` address on the network without its fast compilers, so
the results from there do not count.
[The design](docs/design/8-speed.md) has the results in TypeScript, C++ and Rust, and what each of them means.

- The cubes' walls are drawn as whole rows and columns, in a single draw call
- Bloom pass can be expensive on mobile
- Behind the menus, the board is drawn at low resolution, since it is blurred anyway
- Ball count is limited by board size
- 5×5 is too small to tell the cross and the diamond apart
- Consider reducing bloom on low-end devices

## Future Improvements

See README.md for the full list. Party mode has everything in its design, and what is left there
could follow once people have played it.

The current rules are Classic mode, tagged `classic-v1.0.0`, and should not change. Anything new
in Party mode must leave Classic games exactly as they are, including replays of online games.
