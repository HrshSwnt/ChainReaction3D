# 7. Menus, looks and sound

## Screens

```
Title ─→ Main menu ─→ Game ⇄ Pause
              │          └─→ Result ─→ next game, or back to the menu or room
              ├─→ Play Online ─→ Room ─→ Game
              ├─→ Learn to Play ─→ Tutorial
              ├─→ Help
              └─→ Settings
```

A link to a room opens Play Online with the code filled in. Everything has to fit without scrolling on phones, both
upright and sideways, down to 320×480. Nothing scrolls. On small screens, leave out words next to icons before making
anything smaller. On phones with height to spare, buttons and lists get a part of it, to be easier to hit.

### Movement

Nobody should ever have to wait, so everything here takes 0.2 seconds and works from the start.

| What | How it moves |
| --- | --- |
| A button is pressed | Shrinks to 95% at once, and springs back when let go, even after the shortest tap. A press at its very edge still counts |
| Something else is chosen in a row of buttons | The coloured marker slides from the old choice to the new one |
| Another choice in a list | The list does the same as a button |
| Another board | Its small picture and the board behind the menu grow into place |
| Options that depend on others, and names | Unfold and fold away, and what is below makes room |
| Menus, windows and results | Rise by about 20 pixels while they fade in. Windows sink again when they close |
| Points in a result | Count up from what they were before the game |
| The power bar, and the seconds left when a new turn starts | Run quickly to the new value |

Each style has its own way: `sleek` slows down towards the end, `pixel` moves in 4 steps, and `cel` goes a little too far
and then back. Heights never go too far, so that nothing has to scroll for a moment. If the device asks for less movement,
there is none of this, and only colours fade.

### Title

Only "Tap to start", over the [game behind the menus](4-playing.md#the-game-behind-the-menus). It is
only there because browsers allow sound only after a tap, and music should start with the menu. Leave it out if sound is
already allowed, if music is turned off, or for a link to a room. It does not mention the name of the game, which the main
menu reveals.

### Main menu

The name of the game stands above the box with the options, and **writes itself** the first time the menu shows:

- It is drawn with lines, like those of a pen. They follow each other at an even speed for 1.5 seconds, and each one starts
  before the last is done. The colour goes from `accent` on the left to `secondAccent` on the right.
- Then the dots on both letters i drop in and bounce. They are balls, in the colours of two players.
- In `sleek`, the lines glow. In `cel`, they have a thick outline. In `pixel`, the name is made of squares instead, which
  appear one by one from left to right in 1.3 seconds.
- Meanwhile, the box rises into place in 0.6 seconds. It can be used straight away.

Without movement, the name is just there.

| Part | What is in it |
| --- | --- |
| Top | The name, Help, Settings |
| Players | How many (2 to 6), a button for the order of turns, and what counts for the score. Below, everyone's name in their colour, with their total and trophies once there are any |
| Mode | Classic or Party. In Party, a button sums up its options, with what is unusual first, and opens a window for them: Save up to, Use per turn (no more than can be saved), Keep secret, Rubber-banding, Crates, Zones, Special cells |
| Board size | 5×5 to 11×11, the shape, and a small picture of it |
| AI players | How many, and how good they are |
| Turn timer | How long, and what happens when time runs out |
| Hints | A switch. While it is on, how many, and whether for everyone or only players who are behind |
| Bottom | How many games, what changes between them, and Start |
| Below | Clear Score, End Series (only when there is something to clear or end), Learn to Play, Play Online |

Start says what it does: "Start Game", "Start Series" or "Start Game 3 of 5". Choices that cannot be made right now are
greyed out, such as more AI players than players.

**Learn to Play** opens a list of all lessons, those on the basics and those on Party, with a tick on those that have been
done. The first one left is pointed out. Any can be started. The button glows until it has been used once.

**Turn Order** is a window with everyone in a list, in the colour of their place, and a mark at whoever starts the next game.
Two buttons move someone up or down, and another shuffles everyone. What changes counts right away.

### Play Online and the room

To enter: your name, a room code with Join, and Create a Room.

The room shows its code with a button to copy the link, and everyone in it, with icons for the host (a crown) and the co-host (a star). The host has
the same choices as in the main menu, in the same places. Guests see them as one sentence. By tapping someone, the host
can make them the co-host, or hand the room over to them. The room has one more switch, Vote on games. It hides the mode,
the board and what changes between games, because people vote on those.

During a [vote](4-playing.md#votes), everyone has three cards instead of the choices, with a picture of the board, its size and shape,
the mode and what is in it. Dots in the colours of players show who voted for what, and their own choice stands out. Above
is the time left, and then what won and why. The host can cancel, and then start right away or reject. After either, the
choices are back for this game, with a button for a new vote.

Help and settings would cover a vote. While someone can still vote and has not, "Vote now" with the seconds left takes the
place of the title there. It closes the window. Nobody is forced out of what they are reading.

What can go wrong, in words: no free code, no such room, no connection, room full, different versions of the game, joined
from another tab, lost the host.

### During a game

- Whose turn it is, in their colour, with the seconds left (red from 10 seconds) or dots while an AI player thinks.
- One short note, whichever comes first: own cells and no explosions (grounded), a hint is shown, moving for someone else, someone had
  no move or was made to skip, someone skipped, the zone, the number of the game in a series.
- All players, in order of turns. The current one stands out, and those who are out are crossed out. In Party, also their
  power bar and saved power-ups, a lock if they are grounded, the icon of `skip` if they will miss a turn, and a rising line if they get help. With secret power-ups, others only show a question mark for each.
- Buttons: Say, Pause, Undo (one device only), Hint (with how many are left), Exit or Leave (a door), a gear for settings, and a
  compass when the view has changed. Leaving a room asks "Really leave?" for 3 seconds.
- In Party, a tray with the power bar and power-ups of whoever uses this device. On a shared device, that is the person
  whose turn it is. If there is only one person, it is always theirs. It shows one of: the two to pick from, the saved ones,
  or what to do while aiming. It also says how many more can be used this turn, if something is about to be lost, and if
  they are getting help.

The board keeps clear of all of this. On wide screens, it stays in the middle, between what is at the sides. On upright
screens, it is between the top and the list of players. On sideways phones, the controls are beside it.

### Pause

Covers the board. It says who paused and how long until the game goes on (in a room), and has the score, theme, all
preferences, Resume and Exit or Leave.

### Result

Who won, over the board that is still exploding, and the scores: last game, series and total, best first. People can still
send messages. Then, depending on the situation:

- During a vote: the three cards and the host's buttons, as in the room, and a way back to it.
- During a series: what comes next if the board changes, the countdown, Ready or Start Now, Hold, End Series.
- Otherwise: Play Again, Back to Menu or Back to Room, Clear Score. After a series, also the awards.
- Guests in a room can only say that they are ready, or go back to the room.

### Help and settings

Help starts with six topics. Each has a few cards about one thing each, with a picture and at most 35 words (`help` in
`texts.json`). The number of the card and a row of dots show how far along it is. The narrowest
phones only have room for the dots.

- Back and Next, the arrow keys, or a swipe go to another card, from topic to topic. Back on the first card of a topic leads
  to the list. The window always has the same size, so that the buttons stay in place.
- Most pictures are small boards that play `actions` from a position, over and over, written as in `lessons.json`. Use the
  real rules for them. In Party, the bar and the power-ups of player 0 are below. Other pictures are lists that take turns
  (`rows`), or one board shape after another (`shapes`). If the device asks for less movement, balls do not fly.
- `look` changes a board: `flat` is the 2D grid, `turning` shows it from all sides, `themes` goes through some themes, and
  `twoTaps` taps every cell twice.
- Try It starts the `lesson`, where there is one. Only from the menus, because it would end a game or leave a room.
- In a room, leave out cards with `isLocal`.

A small question mark beside an option opens the card about it. Leave it out where the line has no room.

Settings has all themes in three groups (dark, light and full), each in its own colours and font, and the switches for the 2D grid, sound effects, music and tap to
confirm. Everything applies right away. This version can also switch its engine there, between C++, Rust and TypeScript, which
another version does not need.

### Questions first

Ask before clearing the score, ending a series, and changing hints in the middle of a series. Everything else can be undone,
or does not matter enough.

## For everyone

- Everything works with a mouse, with touch and, apart from the board, with a keyboard.
- Players can be told apart by more than colour: their names are always there, in the order of turns.
- Everything a screen reader needs has a text, including icons. It reads out whose turn it is.
- If the device asks for less movement, leave out what [6. The board on screen](6-board.md#animations) lists.
- Text has enough contrast in every theme.

## Themes

`themes.json` has four dark and four light ones, and four full themes. `neon` is the first. Each player has about the same hue in all of them,
because people in a room can have different themes. The theme can change at any moment, even during an animation.

Most themes only change colours. Their `style` is `sleek`. The **full themes** change everything that can be seen: the
[board](6-board.md#other-styles), the menus, the font and the icons. Each style has a dark and a light theme.

| | `sleek` | `pixel` | `cel` |
| --- | --- | --- | --- |
| Themes | the first eight | `arcade`, `handheld` | `comicNight`, `comic` |
| Font | The system's own | Jersey 10 | Fredoka |
| Corners | Round | Square | Round |
| Buttons and boxes | Thin lines | Lighter at the top left and darker at the bottom right, like a raised key | Thick outlines, and a hard shadow that a pressed button moves into |
| Icons | Lines, lightly filled | Pixels | Like `sleek` |
| Balls next to names | Glowing dots | Squares | Dots |

Both fonts are larger or smaller than usual ones. Adjust them so that no line of text gets taller when the theme changes.

## Icons

There are no emoji, because every device draws them differently. All icons come from two packs, one drawn with lines and one
with pixels, and what was missing was drawn in the same styles. They have the colour of the text around them, except for
faces, which are yellow, and the gold of hints, trophies and crowns.

Texts refer to icons by name, in curly brackets: `{hint}` is a light bulb. These names are in use:

| For | Names |
| --- | --- |
| Buttons | `say` `pause` `undo` `hint` `settings` `help` `exit` `view` `more` `order` `up` `down` `shuffle` `learn` |
| Modes, rooms and scores | `party` `players` `surprise` `vote` `host` `coHost` `trophy` `chain` `captures` `comeback` |
| During a game | `noMove` `secret` `heldBack` `done` |
| Power-ups | `double` `fuse` `steal` `shield` `grounded` `scatter` `skip` |
| Zones | `closed` `clear` `freeze` |
| Special cells | `unstable` `sturdy` `block` |
| Emotes | `laugh` `cool` `wow` `cry` `angry` `clap` |

## What is remembered

On the device: theme, 2D grid, sound effects, music, tap to confirm, which lessons have been done, and whether Learn to Play
has been opened. Only as long as the tab is open: the secret for rooms.
Everything else, such as names and scores, is gone when the page is closed. If the browser refuses to remember anything, the
game still works.

## After an update

Pages that are open while there is an update can ask for files that are gone. If a part of the game cannot be loaded, load
the page again, but only once.

## Sound effects

All sounds are made by the program. A tone fades out evenly to nothing over its length. Loudness is from 0 to 1, and then
half of that.

| When | Sound |
| --- | --- |
| A ball is placed | 440 Hz, 0.1 s |
| A wave explodes | Noise, 0.3 s, at 0.2. 110 Hz sawtooth, 0.3 s |
| A wave captures something | 660 Hz, 0.15 s |
| Someone wins | 523 Hz 0.15 s, then 659 Hz 0.15 s after 0.15 s, then 784 Hz 0.3 s after 0.3 s |
| Something is chosen in a menu, a list or a switch | 1319 Hz triangle, 0.04 s, at 0.1 |
| A message | 880 Hz 0.08 s, then 1175 Hz 0.1 s after 0.07 s |
| A power-up | Triangle waves: 330 Hz 0.12 s, 494 Hz 0.12 s after 0.07 s, 740 Hz 0.25 s after 0.14 s |
| A ball is destroyed | Noise, 0.15 s, at 0.25. 1480 Hz triangle, 0.25 s |
| Sound effects are turned on | 587 Hz 0.1 s, then 880 Hz 0.22 s after 0.09 s. Turning them off is silent |
| Something from a crate | Triangle waves: 784 Hz 0.1 s, 1047 Hz 0.2 s after 0.08 s |

Tones are sine waves at 0.3, unless it says otherwise.

## Music

Endless, and made up as it goes. It gets livelier with chain reactions.

**Energy** is from 0 to 1. It rests at 0 in menus and pauses, and at 0.25 in games and lessons. Each wave adds 12% of what is
missing to 1. Then it goes back, half of the way every 5 seconds.

**Time:** 88 beats per minute, in steps of a quarter beat, 16 to a bar. One chord per bar, over and over:

| Bar | Chord | Bass | Pad |
| --- | --- | --- | --- |
| 1, 5 | A minor | 45 | 57 60 64 67 |
| 2, 7 | F major | 41 | 53 57 60 64 |
| 3 | C major | 48 | 55 60 64 67 |
| 4 | G major | 43 | 55 59 62 67 |
| 6 | E minor | 40 | 55 59 62 64 |
| 8 | G with an open fourth | 43 | 55 60 62 67 |

Numbers are MIDI notes, where 69 is 440 Hz.

**Who plays what,** with steps counted from 0:

| Voice | Steps | Loudness |
| --- | --- | --- |
| Pad, the whole chord for a bar | 0 | 0.5 |
| Melody | see below | 0.6 on steps 0, 4, 8, 12, or else 0.4 |
| Bass | 0 and 10 for 6 steps each. From an energy of 0.5, every second step for 2 | 0.7, from an energy of 0.1 |
| Kick | 0 and 8. From an energy of 0.7, every fourth | 1, from an energy of 0.4 |
| Hi-hat | 2, 6, 10, 14. From an energy of 0.75, all | 0.6 on those four, or else 0.3, from an energy of 0.35 |

"From an energy of" means that it fades in over the next 0.15.

**Melody:** the scale is 69 72 74 76 79 81 84 86 88. Every 4 bars, write a new tune of 16 notes: each is 0 to 2 places up or
down from the last. Each has an energy from which it can be heard: 0 on step 0, −0.1 to 0.2 on steps 4, 8 and 12, 0.1 to 0.6
on other even steps, and 0.5 to 1 on odd ones, at random. On steps 0, 4, 8 and 12, take the nearest note of the scale that is
in the chord. Sound effects use notes of the same scale, so nothing clashes.

**Sound:** mostly soft triangle waves, two slightly out of tune for the pad. The melody has an echo after 3 steps, at 35%. A
filter takes the highs off everything but the drums, above 1100 Hz at an energy of 0 and above 6000 Hz at 1.

The volume is 0.3, and 0.12 during a pause. Changes take about 0.4 seconds. The music stops while the page is out of sight.
