# 4. Playing

How games run, on one device and in rooms. What screens look like is in
[7. Menus, looks and sound](7-screens.md).

## Options

These are the same everywhere. In a room, the host sets them.

| Option | Choices | At first |
| --- | --- | --- |
| `mode` | `classic`, `party` | `classic` |
| `hidePowerUps` | yes, no | no |
| `hasCrates` | yes, no | yes |
| `zones` | `mixed`, `closed`, `clear`, `freeze`, `none` | `mixed` |
| `hasSpecialCells` | yes, no | yes |
| `boardSize` | 5, 7, 9, 11 | 7 |
| `boardShape` | the eight [shapes](1-rules.md#boards) | `square` |
| `aiCount` | 0 to the number of players | 0 |
| `difficulty` | the six [levels](3-ai.md) | `medium` |
| `turnSeconds` | 0 (no limit), 15, 30, 60, 90 | 30 |
| `timeUp` | `next`, `skip`, `ai` | `next` |
| `hintLimit` | 0, 2, 3, 5, `unlimited` | 0 |
| `hintsFor` | `all`, `behind` | `all` |
| `gameCount` | 1, 3, 5, 7, 10 | 1 |
| `surprise` | `none`, `board`, `all` | `none` |
| `hasVotes` (only in rooms) | yes, no | no |
| `scoring` | `points`, `wins` | `points` |

On one device, there is also the number of players (2 to 6, at first 3), including AI players, and
everyone's name. Lowering it lowers the number of AI players as well, if needed. The last names in the
list belong to the AI players.

## The order of turns

At first, players have seats in the order in which they are listed: people, then AI players. Between games,
this can be changed to any other order, with AI players anywhere in it. In a room, only the host can. The
order is by person, so it stays when someone else joins or leaves. Whoever is new comes last.

Seats also decide colours, so those follow the order. Names and scores stay with the person. After a change,
the first turn starts over from the top: the first player starts the next game, and then the others in turn.

Everyone also has preferences of their own, which the device remembers: theme, 2D grid, sound effects,
music, and tap to confirm (off at first).

## Names

Everyone starts with a different random name from the list in `texts.json`. Names have up to 12
characters, without spaces at the ends. A blank name becomes the random one again. AI players are shown
as "Joe (AI)". In a room, people are also marked with "(You)" or "(Away)".

Names are typed by people, so only ever show them as plain text.

## A turn on screen

1. Show whose turn it is. Start the [timer](#timer) if the mover is a person.
2. Wait for an action:
   - A person on this device taps a cell. With tap to confirm, the first tap selects it and a second tap
     on the same cell places the ball.
   - An AI player chooses, but takes at least 500 ms, so that people can follow. Grandmasters need longer, so
     they choose in the background, or nothing would move in the meantime.
   - Anyone else's action comes from the network.
3. Work out the new state, and stop the timer unless the turn goes on.
4. Show it: play the sounds and [animations](6-board.md#animations). Input does not count meanwhile.
5. Only now the new state is the current one. Go on with the next turn.

Leaving, undo or a new game must stop all of this right away, including anything being waited for.

While aiming a power-up, the cells it can be used on are marked and a tap uses it. Scatter needs no aiming,
so it has a button to confirm instead. Aiming can be cancelled. If the current player is grounded, the
cells they can use are marked.

Undo is only there on one device, and not while something is animated, during a pause, or while an AI player
is thinking.

## Timer

If time runs out while a person decides:

| `timeUp` | What happens |
| --- | --- |
| `next` | The turn is handed over, and the next player gets a full turn of time to place the ball |
| `skip` | They skip. If they have not placed a ball before, the same as `ai` |
| `ai` | The [best move for right now](3-ai.md#the-best-move-for-right-now), good for the current player |

If someone's time runs out after a hand-over, the AI makes a move that is good for the current player. If an
AI player was handed the turn, it makes a move that is [bad for them](3-ai.md#the-best-move-for-right-now).

Time stands still during a pause and while a power-up is being shown. Picking or using power-ups and asking
for hints does not start it again. On one device, it also stands still while the game is out of sight. AI
players have no timer.

## Pauses

The timer stops, AI players wait, and the board is hidden so that nobody gets extra time to plan. A move
that is already being animated still finishes. There is no undo or hint meanwhile. On one device, a pause
lasts until someone resumes. In a room, see [there](5-online.md#pauses).

## Hints

If `hintLimit` is not 0, people can ask what a `veryHard` AI player would do now. The hint is an action, so
every device counts the same ones. What it says is worked out only on the device of whoever asked. It marks
the cell or power-up, is worked out again after each power-up, and lasts until the ball is placed. Everyone
else sees that a hint was used.

With `hintsFor` set to `behind`, only people who have less than the best score when the game starts get
them, for all of that game. What counts is the series if one is going on, or else the total. In the first
game of a series, nobody gets any.

## Messages

People can send one of the twelve messages and emoji in `texts.json`, also after the game. Then they have to
wait for 3 seconds. It shows beside the sender's name for 3.5 seconds. On a shared device, it comes from the
person who is the mover, or else from the last person who placed a ball. Messages of everyone else can be
muted.

AI players do the same. After one speaks, all stay quiet for 6 seconds, except that the last word on a game
is always allowed. They speak 900 ms after what they react to. The first of these that fits is what happens.
"One of them" is a random AI player who is not out.

| When | Who | Chance | What, at random |
| --- | --- | --- | --- |
| A game starts | one of them | 60% | `luck`, `cool` |
| Someone else sends a message | one of the others | 75% | the replies in `texts.json` |
| Someone skips | one of them | 40% | `laugh`, `hurry` |
| An AI player is handed a turn | that one | 80% | `thanks`, `laugh` |
| An AI player wins | that one | 90% | `cool`, `laugh`, `played` |
| An AI player is out | that one | 90% | `cry`, `angry`, `played` |
| An AI player moved for someone | that one | 50% | `laugh`, `cool` |
| An AI player lost 4 balls or more in one action | who lost most | 60% | `angry`, `wow`, `cry`, `nice`, `oops` |
| An AI player gained more than 4 with its move | that one | 40% | `laugh`, `cool` |

AI players only reply to people, not to each other.

## Scores

After a game, each player gets one **point** for everyone who was out before them. Players who go out in the
same action get the same. The winner gets a point for every other player, and one **win**. Both are always
counted, and `scoring` only decides which is shown and compared. With equal scores, more wins is better.

Everyone has a score for the last game, for the series and in total, and their trophies. It belongs to the
person (or the seat, on one device) or to the AI player's position, so changing a name keeps it. People who
leave a room keep theirs for when they come back, if they have any points, but with more than 20 scores the
oldest of these are forgotten.

Whoever has waited longest for the first turn goes first. With equal waits, it is the lowest seat. Changing
[the order](#the-order-of-turns) makes all waits equal.

On one device, a game that is given up does not count, and everything is as it was before it. Clearing the
score asks first. It takes everyone back to 0 and a series back to its first game, but keeps whose turn it is
to go first.

### Feats and awards

For each player, over the games of a series:

- `chain`: the most cells that exploded in one reaction of theirs.
- `captures`: how many cells they captured, including by stealing.
- `comeback`: the smallest share of the balls they had in a game that they still won, as a whole
  percentage from 1. This is looked at after every action, once everyone has placed a ball, counting only
  players who are not out. It only counts if it is less than half of an equal share.

What happens in a turn belongs to the current player, even if someone else decided. After a series, there is
an award each for the longest chain, the most captures and the best comeback. Players who did equally
well share it. Awards that nobody earned are left out.

## Series

With a `gameCount` above 1, that many games are played back to back.

- Between games there is a break of 10 seconds, which shows the scores. It starts once the last move has been
  shown. Then the next game starts by itself. On one device, a button skips the rest of it. It waits while the
  game is out of sight.
- **Hold** stops the countdown and goes back to the menu or room, to change something. The next game then
  starts from there.
- **End series** stops it early, after asking. Points stay, and nobody wins it.
- After the last game, whoever has the best score in the series gets a trophy. Everyone with the same points
  and wins gets one. If nobody has any, neither does anyone get a trophy.
- The number of games cannot be changed while a series goes on. Changing hints then asks first.

### Surprise boards

After each game of a series, pick what comes next. This sets the normal options, so it can still be changed.

1. With `all`, the mode: whichever came up least in this series. With `board`, it stays.
2. The shape: whichever came up least, except for the last one.
3. The size: whichever came up least, of those where the number of cells is at least 4 per player and at most
   32 per player and 100 in total.

If several came up equally often, pick one of them at random.

## Votes

In a room, the host can turn on `hasVotes`. Everyone then votes before every game, also the first. Nobody
has to. AI players do not vote.

1. Draw three games. Each has another shape: those that came up least in this series, but not the last one.
   At least one is Classic and one Party. Sizes are picked as for [surprise boards](#surprise-boards). In
   those that are Party, crates and special cells are on or off and the zones any of the five choices, all
   at random.
2. People have 15 seconds, and can change their mind. Everyone sees who voted for what. It ends sooner if all
   have voted. The votes of people who leave or lose the connection do not count.
3. The one with the most votes wins. Luck decides between several, which are all three if nobody voted.
4. The host has 5 seconds to start right away or to reject it. Otherwise, the game starts by itself.

The winner sets the mode, board and, for Party, crates, zones and special cells. All other options stay. In a
series, this takes the place of the break, and there are no surprise boards.

The host can also cancel while people vote. Either way, everyone is told, and the host chooses the next game
in the room as without votes, or starts another vote. That is only for one game.

## The game behind the menus

Six AI players play each other on the board for the next game, a little blurred in the background. In a room, that is
the room's board. Choosing another size or shape starts over on that one at once. The board is as high as the screen, so that
its edges show around the menu. Phones on their side have no room for that, so there it covers the whole screen.
The first balls, one for every two cells, are placed at random without showing them, and never make anything explode.
Then a `medium` AI player moves 450 ms after the end of each animation. After a win, the reaction goes on for 2.5 seconds, and
then there is another game. It stops while out of sight, and is left out if the device asks for less movement.

## Endless chains

After a win, the reaction goes on behind the result, without stopping when one player owns everything. It
starts with every cell that is full. Most never end. This is only for show, and is left out if the device
asks for less movement.

## Tutorial

There is a course for the basics with 6 lessons, and one for Party mode with 14. `lessons.json` has all of
them. Each is a 5×5 board with the real rules, where the learner is player 0 and the opponent player 1.

- `board` has one text per row, [as in the data](README.md#writing-down-a-state). `specials` are special cells.
- `party` has what differs from the start of a Party game with the seed 1, and crates but no zones or new
  special cells. Without it, the lesson is Classic. Both players count as having placed a ball.
- Each step has a text, and the only `action` that is allowed. `"pick"` allows either power-up on offer. Null
  allows anything until a ball is placed. The cell to tap is marked.
- On the opponent's turn, the step's action happens by itself after 1.8 seconds, to leave time to read.
- After the last step, show `done`. If there is a `retry` text, the lesson has to be won. After any other
  result, show that text and offer to try again.

[Learn to Play](7-screens.md#main-menu) lists every lesson, and any of them can come first. The rest of its course follows.
Lessons can be skipped. The tutorial can be left at any time.
