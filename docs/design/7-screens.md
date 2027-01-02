# 7. Menus, looks and sound

## Screens

```
Title ─→ Main menu ─→ Game ⇄ Pause
              │          └─→ Result ─→ next game, or back to the menu or room
              ├─→ Play Online ─→ Room ─→ Game
              ├─→ Help ─→ Tutorial
              └─→ Settings
```

A link to a room opens Play Online with the code filled in. Everything has to fit without scrolling on phones, both
upright and sideways. Only the help scrolls. On small screens, leave out words next to icons before making anything
smaller.

### Title

The name of the game and "Tap to start", over the [game behind the menus](4-playing.md#the-game-behind-the-menus). It is
only there because browsers allow sound only after a tap, and music should start with the menu. Leave it out if sound is
already allowed, if music is turned off, or for a link to a room.

### Main menu

| Part | What is in it |
| --- | --- |
| Top | The name, Help, Settings |
| Players | How many (2 to 6), and what counts for the score. Below, everyone's name in their colour, with their total and trophies once there are any |
| Mode | Classic or Party. In Party: Hide power-ups, Crates, Zones, Special cells |
| Board size | 5×5 to 11×11, the shape, and a small picture of it |
| AI players | How many, and how good they are |
| Turn timer | How long, and what happens when time runs out |
| Hints | A switch. While it is on, how many, and whether for everyone or only players who are behind |
| Bottom | How many games, what changes between them, and Start |
| Below | Clear Score, End Series (only when there is something to clear or end), Play Online |

Start says what it does: "Start Game", "Start Series" or "Start Game 3 of 5". Choices that cannot be made right now are
greyed out, such as more AI players than players.

### Play Online and the room

To enter: your name, a room code with Join, and Create a Room.

The room shows its code with a button to copy the link, and everyone in it: 👑 is the host and ⭐ the co-host. The host has
the same choices as in the main menu, in the same places. Guests see them as one sentence. By tapping someone, the host
can make them the co-host, or hand the room over to them.

What can go wrong, in words: no free code, no such room, no connection, room full, different versions of the game, joined
from another tab, lost the host.

### During a game

- Whose turn it is, in their colour, with the seconds left (red from 10 seconds) or dots while an AI player thinks.
- One short note, whichever comes first: only own cells (grounded), a hint is shown, moving for someone else, someone had
  no move, someone skipped, the zone, the number of the game in a series.
- All players, in order of turns. The current one stands out, and those who are out are crossed out. In Party, also their
  power bar and saved power-ups, and 🔒 if they are grounded. With hidden power-ups, others only show ❓ for each.
- Buttons: Say, Pause, Undo (one device only), Hint (with how many are left), Exit or Leave (a door), ⚙️ for settings, and
  🧭 when the view has changed. Leaving a room asks "Really leave?" for 3 seconds.
- In Party, a tray with the power bar and power-ups of whoever uses this device. On a shared device, that is the person
  whose turn it is. If there is only one person, it is always theirs. It shows one of: the two to pick from, the saved ones,
  or what to do while aiming.

The board keeps clear of all of this. On wide screens, it stays in the middle, between what is at the sides. On upright
screens, it is between the top and the list of players. On sideways phones, the controls are beside it.

### Pause

Covers the board. It says who paused and how long until the game goes on (in a room), and has the score, theme, all
preferences, Resume and Exit or Leave.

### Result

Who won, over the board that is still exploding, and the scores: last game, series and total, best first. People can still
send messages. Then, depending on the situation:

- During a series: what comes next if the board changes, the countdown, Ready or Start Now, Hold, End Series.
- Otherwise: Play Again, Back to Menu or Back to Room, Clear Score. After a series, also the awards.
- Guests in a room can only say that they are ready, or go back to the room.

### Help and settings

Help has the rules in short, the two courses of the tutorial, and a text about every option (`help` in `texts.json`).
Settings has the eight themes, each in its own colours, and the switches for the 2D grid, sound effects, music and tap to
confirm. Everything applies right away.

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

`themes.json` has four dark and four light ones. `neon` is the first. Each player has about the same hue in all of them,
because people in a room can have different themes. The theme can change at any moment, even during an animation.

## What is remembered

On the device: theme, 2D grid, sound effects, music, tap to confirm. Only as long as the tab is open: the secret for rooms.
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
| A message | 880 Hz 0.08 s, then 1175 Hz 0.1 s after 0.07 s |
| A power-up | Triangle waves: 330 Hz 0.12 s, 494 Hz 0.12 s after 0.07 s, 740 Hz 0.25 s after 0.14 s |
| A ball is destroyed | Noise, 0.15 s, at 0.25. 1480 Hz triangle, 0.25 s |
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
