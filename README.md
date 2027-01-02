# Chain Reaction 3D

A sleek 3D Chain Reaction board game built with Three.js and Vite.

**[▶ Play it in your browser](https://hrshswnt.github.io/ChainReaction3D/)**

## Features

- **3D Rendering** - Glowing balls that sit inside see-through cubes and leap from one to the next, using Three.js
- **Party Mode** - Earn power-ups, open crates, survive the zones, use special cells and push your luck, on one device or online
- **Tutorial** - Learn the rules, and then Party mode, in short steps on a real board
- **Help** - Short cards with moving boards, and a question mark beside each option
- **Multiple Board Sizes** - 5×5, 7×7, 9×9, and 11×11 grids
- **Board Shapes** - Square, L-shape, ring, cross, diamond and bridge, at every size
- **Bent Boards** - Fold the board over the edge of a box, or wrap it around a corner with three sides
- **Flexible Players** - 2-6 players, with any number of AI opponents
- **AI Difficulty** - Six levels, from very easy to grandmaster
- **Online Multiplayer** - Share a room code or link and play from your own devices
- **Turn Order** - Decide who goes when, or shuffle it, with AI players anywhere in between
- **Votes** - Let everyone in a room pick the next game out of three random ones
- **Player Names** - Everyone gets a random name, which you can change before starting
- **Turn Timer** - 15 to 90 seconds a turn or no limit, with a choice of what happens when time runs out
- **Scores and Series** - Keep score from game to game, and play up to 10 back to back, on one device or online
- **Hints** - Optional help from a very hard AI player, as often as you allow
- **Pausing** - Take a break, on one device or online
- **Messages and Emotes** - Cheer or tease the others, and watch the AI players answer back
- **Movable View** - Drag to turn and tilt the board, pinch or scroll to zoom in
- **2D Grid** - Prefer it simple? Switch the cubes for a plain grid seen from straight above, at any time
- **Endless Finales** - The winning chain reaction carries on behind the result, often forever
- **Living Menu** - AI players battle it out behind the menus, blurred and in the distance
- **Themes** - Four dark and four light ones, including pure black for OLED displays. Switch at any time, even during a game
- **Full Themes** - Play in pixel art or like a comic, with their own fonts, icons and drawing style, each in dark and light
- **Three Engines** - Run the rules and AI players in C++ or Rust through WebAssembly, or in TypeScript. Switch at any time
- **Accessibility** - Tap-to-confirm mode for users who need extra confirmation
- **Undo** - Take back moves if you play accidentally
- **Sound Effects** - Optional audio feedback, which you hear as soon as you turn it on
- **Music** - Made up as you play, calm in menus and livelier the longer a chain reaction gets
- **Responsive** - Works on desktop and mobile with touch support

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

Choose **Learn to Play** in the menu to learn these by playing.

1. Players take turns placing a ball on an empty cell or one they already own
2. A cell explodes when it holds as many balls as it has neighbours: 2 in a corner, 3 on an edge, 4 elsewhere.
   Gaps in shaped boards count as edges too, and bent boards carry on around the bend
3. An exploding cell sends one ball to each neighbour and captures it, along with any balls already there
4. Captured cells explode in turn if they reach their own limit, and a cell can explode more than once
5. A player with no balls left after their first turn is out, and the last player standing wins

Undo returns to your previous turn, taking back any AI moves made since.

**Settings** has the theme, 2D grid, sound effects, music and tap to confirm. It opens from every menu
and, with the gear, during a game. The pause screen has the same options. The browser remembers these.
Most browsers only allow sound after the first tap or key press, so the game opens with **Tap to
start**. Links to a room skip that, and so does turning the music off. Then the name of the game writes
itself above the menu.

Four of the themes are full themes, which change the font, the icons and how everything is drawn:

- **Arcade** (dark) and **Handheld** (light) are pixel art
- **Comic Night** (dark) and **Comic** (light) have thick outlines and flat shading, like a comic

The turn timer allows 15, 30, 60 or 90 seconds a turn, or can be turned off. When someone runs
out of time, one of these happens:

- **Next player moves** - the next player places the ball for them, wherever they like, and then
  takes their own turn. If they run out of time too, the AI makes a good move instead
- **Skip turn** - they miss the turn, except that the AI places their first ball
- **AI moves** - the AI makes a good move for them

AI players show no mercy when they are the next player. They pick a move that hurts whoever ran
out of time and sets up their own turn.

The list beside **AI Players** sets how well all of them play:

- **Very easy** - mostly places balls at random
- **Easy** - overlooks most of its good moves
- **Medium** - finds the best move for right now
- **Hard** - also thinks about what the others could do next
- **Very hard** - looks as many turns ahead as it can
- **Grandmaster** - plays the game on in its head thousands of times before each move. That takes about a
  second on a computer, so it needs the C++ or Rust engine

The AI always plays at medium when it moves for a person, such as when their time runs out.

In games on one device, the timer pauses while the page is out of sight.

**Hints** are off unless you turn them on in the menu, with 2, 3, 5 or unlimited hints for each player
per game. Tap the light bulb on your turn to see what a very hard AI player would do:

- A hint stays until you have placed your ball. In Party mode, it covers power-ups as well.
- Everyone sees that you used a hint, but not what it was.
- Undo does not give hints back, and the turn timer keeps running.
- With a choice such as **3 if behind**, only players who trail the leader when a game starts get
  hints, for all of that game. They are marked with a light bulb in the score. In a series, only its own score
  counts. Nobody trails in the first game, so there are no hints yet.
- In a room, the host decides for everyone. Changing hints between the games of a series asks for
  confirmation, and tells everyone else.

**Pause** stops the timer and the AI players, and hides the board so that nobody gets extra time
to plan. Undo and hints are not available until the game resumes. From here you can also change the
settings above, or leave the game.

**Say** (the smiling face) sends a face or a short message, which pops up beside your name. You can
send one every 3 seconds, also once the game is over. AI players reply, and comment on the game
themselves. **Mute others** hides everyone's messages except your own.

## Party Mode

Choose **Party** at the top of the menu to add luck and power-ups to the rules above. In an
online room, the host chooses the mode for everyone. To try every power-up first, choose
**Learn to Play**.

- **Power bar** - a reaction on your turn earns 3 points while less than half of the board is
  taken, and 1 after that. At 6 points, choose one of two power-ups. From the third turn in a row
  without a reaction, the bar drains faster and faster
- **Crates** - these land on empty cells every 5 rounds. They unlock a round later, and give a
  random power-up to whoever owns the cell, or is first to take it
- **Using them** - save up to two, and use one per turn before placing your ball, or change both
  numbers below
- **Zones** - between crates, part of the board changes for 3 rounds. Its border pulses for a round
  before that. Nobody can place a ball inside, and anyone with no move outside misses their turn

| Zone | What it does |
| --- | --- |
| Closed | Reactions still go through, and so does every power-up except Double |
| Clear | Everything inside vanishes, and the zone becomes a wall that swallows balls. Anyone with no ball outside is out. At most twice per game |
| Freeze | Balls inside turn grey and nothing can touch them. Take someone's last ball outside, and their frozen ones are yours |

- **Special cells** - every 5 rounds, a tenth to a fifth of the board changes, even under balls. The
  number above each cell starts at 3 and drops with every explosion. At zero, the cell is normal
  again. Nothing explodes by itself: a cell that is suddenly full enough waits for one more ball

| Special cell | What it does |
| --- | --- |
| Unstable | Explodes one ball early, but still sends one to every neighbour. The missing ball appears from nowhere |
| Sturdy | Needs one more ball to explode, and keeps it afterwards |
| Block | Nobody can place a ball there. It swallows 3 balls before it breaks, and stays until then |

Crates, zones and special cells arrive before a different player's turn each time, because whoever
moves first after that has an advantage.

| Power-up | What it does |
| --- | --- |
| Double | Place an extra ball |
| Fuse | Blow up one of your cells |
| Steal | Take an opponent's cell next to one of yours |
| Shield | Until your next turn, balls from opponents blow up when they reach one of your cells |
| Grounded | On their next turn, an opponent can only add to their own cells, and cannot set anything off |
| Scatter | Three of your balls land on random empty cells |
| Skip | An opponent misses their next turn. Nobody can be made to skip twice in a row |

Tap the line below **Party** to change what its games are like:

| Option | What it does |
| --- | --- |
| Save up to | How many power-ups you can keep, from 0 to 3. With 0, what you get is for your next turn, and gone once you place your ball |
| Use per turn | How many you can use before placing your ball, from 1 to 3, but never more than you can save |
| Keep secret | Others only see how many you have saved |
| Rubber-banding | From round 3 on, anyone with at most half as many balls as the leader fills their bar faster, never loses points, and is only offered Double, Fuse or Steal. In a series, whoever is last in the score gets twice the points for reactions all game instead |
| Crates, Special cells | Turn these on or off. Without crates, power-ups only come from the power bar |
| Zones | Mixed, always of one type, or none |

## Scores and Series

The score adds up from game to game, on one device and in online rooms alike, and the turn to go
first moves on with every game. To change the order, tap the arrows above the players. Then whoever is
on top starts the next game, and the first turn goes down the list from there. AI players can go anywhere,
and colours follow the order. You get a point for each player who is out before you, so a win is
worth 1 point with two players and 3 with four. Players who go out in the same reaction get the
same. AI players score too. Choose **Score: wins** to count only games won.

Next to the start button, set how many games to play: 1, 3, 5, 7 or 10. With more than one, it is a
series:

- Between games, everyone sees the standings for 10 seconds. On one device, **Start Now** skips the
  rest. In a room, the next game starts early once everyone is ready.
- Surprise boards: with **Any board**, every game after the first picks another shape, and the
  size varies. With **Anything**, it picks Classic or Party as well. The break shows what is next,
  and boards that would be too crowded or take too long for the number of players are left out.
- **Hold** stops the countdown and goes back to the menu or room, for example to change the board.
- **End Series** stops early. The points stay, but nobody wins the series.
- Most points wins a trophy. If that is a tie, whoever won more games does, or else they share it.
- Awards at the end go to the longest chain reaction, the most captured cells, and the best
  comeback: winning a game after having the smallest part of the balls.

**Clear Score** takes everyone back to 0, after asking, and only between games.

On one device, the score lasts until the page is closed or reloaded, and belongs to the seat, so
changing a name keeps it. A game that you leave before the end does not count, and a series carries
on from there. In a room, it lasts for as long as the room is open, and the host decides about all
of this. Players who leave keep their points in case they come back from the same browser tab, and
people who join during a game wait in the room for the next one.

## Playing Online

1. Choose **Play Online**, then **Create a Room**
2. Send friends the room code or link, for up to 6 players including AI
3. Pick the mode, board, any AI players and their difficulty, the turn timer, hints and the number
   of games, then start. Or turn on **Vote on games**, and let everyone decide

The room starts with whatever you had chosen in the main menu, and what you change there as the host
is still chosen when you go back. Your name comes along as well.

No two players share a name. A second Joe to join becomes "Joe 2", and an AI player called Joe
gets a new name if a person called Joe joins.

If someone loses their connection, the game tries to put them back in their seat. After
20 seconds away, the AI plays for them until they return. There is no undo online.

The host's browser runs the game, but the room does not depend on it. If the host leaves, someone
else becomes the host and the game carries on. That is the co-host, marked with a star, or else whoever joined first.
The host, with the crown, can tap a player in the room to make them the co-host, or to hand over to them at once.
This takes about 5 seconds, or up to a couple of minutes if the host's connection drops without
warning. Anyone who reloads the page can join again to get their seat back.

### Votes

With **Vote on games**, three random games come up before every game, also the first. Each has another
board, with Classic and Party among them.

- Everyone has 15 seconds to vote and can change their mind. It ends early once everyone has voted.
- If you have the help or the settings open, **Vote now** appears at the top and takes you to the vote.
- Most votes wins. Luck decides if that is a tie or if nobody votes, so it is fine to ignore it.
- The host then has 5 seconds to **Reject** the winner or **Start Now**. Otherwise, it starts by itself.
- After rejecting or cancelling a vote, the host chooses the next game, or starts a **New Vote**.
- AI players do not vote. Their number, the turn timer, hints and the score stay up to the host.

### Pausing and Privacy

Anyone can pause the game, up to 3 times each per game. Whoever paused it or the host can resume
it, and it resumes by itself after 2 minutes.

Browsers connect directly to each other using WebRTC. That means players in a room can see
each other's IP addresses. PeerJS's free public server introduces the browsers, and its relay
carries the game when a network blocks direct connections.

## Tech Stack

- **Three.js** - 3D rendering with bloom post-processing
- **TypeScript** - Type-safe game logic
- **Vite** - Fast build tool and dev server
- **PeerJS** - WebRTC connections for online play, loaded only when needed
- **Vitest** - Tests for the rules, AI, turn handling and animations
- **No UI framework** - Plain DOM and a single render loop

## Deployment

This project is configured for GitHub Pages deployment via GitHub Actions. Push to `main` and the workflow tests, builds and deploys to <https://hrshswnt.github.io/ChainReaction3D/>.

## Future Enhancements

The latest finished version is 2.4.1. Version 2.4.0, tagged `v2.4.0`, had neither grandmasters nor
Skip, and a weaker Grounded. Version 2.3.0, tagged `v2.3.0`, had fixed rules for power-ups
and all of the help on one page. Version 2.2.0, tagged `v2.2.0`, ran only in TypeScript. Version 2.1.0, tagged `v2.1.0`, had slower AI
players, and neither votes nor a choice of the turn order. Version 2.0.0, tagged `v2.0.0`, came before the
full themes and the new icons. **Classic** mode is
pure strategy, with no luck involved. Its rules are finished, and the version tagged `classic-v1.0.0`
marks them. New rules go into a separate mode.

### Planned for 2.5.0: design your own boards

Draw any shape, on phones and computers alike, save it, and play on it with others.

### Next: play it, and collect ideas

- [ ] Play more games over time, on different phones and with different people, and note what goes wrong
- [ ] Collect requests for features, more than for how it looks

Both decide what comes next, and whether the plan below is worth it.

### Planned for 3.0.0: the whole game in WebAssembly

[The plan](docs/plans/3.0.0-webassembly.md) is to build the board, menus, sound and online rooms again, and to measure
what that brings. It says what limits WebAssembly in a browser today, and when it makes sense to come back to it. In short:

- The board comes first. Most of its gain would come from a renderer of our own instead of Three.js, which is more
  than half of the program code.
- Menus, sound and rooms would not get noticeably faster, and every new feature would have to be built twice.

### Done: version 2.4.1

- [x] AI players that are grandmasters, in C++ and Rust
- [x] A seventh power-up, which makes an opponent skip a turn
- [x] Grounded also keeps an opponent from setting anything off
- [x] C++ as the usual engine, and the next player moves when time runs out, unless changed

### Done: version 2.4.0

- [x] Menus that move and respond
- [x] Party options: how many power-ups to save, how many to use per turn, and help for those far behind
- [x] Help in short cards to go through, and a button for the tutorial in the menu

### Done: Party mode

A more chaotic way to play, where luck matters and power-ups build up during the game.

- [x] Power bar that fills from chain reactions, fastest early on
- [x] Power bar that drains without reactions
- [x] Six power-ups, including a shield that absorbs reactions
- [x] More crates on larger boards
- [x] Party mode in online rooms
- [x] A help entry for each power-up, and Party lessons in the tutorial
- [x] Zones that close, clear or freeze for a few rounds
- [x] Special cells that need more or fewer balls for a while, and blocks that can be broken

### Done: rules and AI players in C++ and Rust

- [x] [A design](docs/design/README.md) that does not depend on a language, with recorded games to check against
- [x] Faster AI players in TypeScript, for a fair comparison
- [x] The rules and AI players [in C++ and in Rust](wasm/README.md), with a switch in the settings
- [x] [Compared on a computer](docs/design/8-speed.md#in-c-and-rust): about 3 times as fast at hard and very hard, and 11
      to 20 times at medium
- [x] [Compared on a phone](docs/design/8-speed.md#on-a-phone): 3 to 5 times as fast at hard and very hard, and 10 to 18
      times at medium

### Done: online rooms

- [x] Score that carries on from game to game
- [x] Series of games back to back
- [x] Awards after a series, such as the longest chain reaction
- [x] Another board or mode for every game of a series
- [x] Scores and series on one device
- [x] Votes on the next game

### Done: everything else

- [x] Hint system showing optimal moves
- [x] A choice of who goes when
- [x] Background music
- [x] One set of icons instead of emoji
- [x] A title that writes itself
- [x] Full themes: pixel art and comic

## Credits

- [Phosphor Icons](https://phosphoricons.com), and [Pixelarticons](https://pixelarticons.com) in the pixel art
  themes (MIT). A few icons in the same styles were drawn for this game
- The fonts [Fredoka](https://github.com/hafontia/Fredoka-One) and
  [Jersey 10](https://github.com/scfried/soft-type-jersey) (SIL Open Font License)

Their licences are in [`public/licenses.txt`](public/licenses.txt), which comes with the game.

## License

MIT
