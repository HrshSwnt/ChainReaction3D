# 2. Party mode

Party mode is the [rules](1-rules.md) plus luck. Each part can be left out: `hasCrates`, `zones`
(`mixed`, `closed`, `clear`, `freeze` or `none`) and `hasSpecialCells`. The power bar and power-ups are
always there.

## Luck

All luck comes from one generator, which starts at the game's seed, a whole number from 0 to
4294967295. Its state is part of the game, so the same actions always have the same luck. It is called
mulberry32. All numbers are 32 bits, and results that do not fit lose their highest bits:

```
state = state + 0x6D2B79F5
t = (state XOR (state >> 15)) × (state OR 1)
t = (t + (t XOR (t >> 7)) × (t OR 61)) XOR t
result = (t XOR (t >> 14)) / 4294967296
```

`>>` moves bits to the right and fills up with zeros. The result is from 0 up to but not including 1.

- **Draw a number** from `low` to `high`: `low + floor(result × (high − low + 1))`.
- **Draw from a list**: draw a number from 0 to its length − 1, and take that item.

Each draw moves the generator on by one step. So a version must make the same draws in the same order,
with lists in the same order. Cells are listed in order of their number.

## What a Party game remembers

| | At the start |
| --- | --- |
| State of the luck | the seed |
| `round`: rounds completed | 0 |
| `turnsLeft`: turns left in this round | number of players |
| `points` on each power bar | 0 |
| `offers`: two power-ups to pick from, for each player | none |
| `saved` power-ups of each player | none |
| Whether the current player used a power-up this turn | no |
| `crates`: cell, and whether locked | none |
| `shields`: cell and player | none |
| `grounded`: players who can only add to their own cells | none |
| `clearsLeft`: how many more zones may clear | 2 |
| `zone`: kind, area, `closesAt` and `opensAt` | none |
| `quietTurns`: turns in a row without a reaction, for each player | 0 |
| `missed`: who just missed their turn for having no move | none |

## What happens in a turn

When a ball is placed:

1. Play the reaction, with [walls](#zones), [shields](#power-ups) and [special cells](#special-cells).
2. [Hand over frozen balls](#zones).
3. If at least one cell exploded, [fill the bar](#power-bar). Otherwise [drain it](#power-bar).
4. [Settle](#settling) shields and crates.
5. If one player is left, they win. Then the zone and all special cells are gone. Stop here.
6. [End the turn](#ending-a-turn).

Skipping drains the bar and then ends the turn.

### Settling

1. Remove shields on cells that no longer belong to the shield's player.
2. Go through the crates in order. Leave those that are locked or on an empty cell. Otherwise the crate
   is gone, and its cell's owner gets a power-up drawn from all six. If they already have two saved,
   they get nothing and nothing is drawn.

The six power-ups, in order: `double`, `fuse`, `steal`, `shield`, `grounded`, `scatter`.

### Ending a turn

`missed` becomes empty (or has only the current player, if a power-up left them without a move). Then
repeat:

1. The turn goes to the next player who is not out. They are also the mover.
2. Nobody has used a power-up this turn. Whoever had the turn before is no longer grounded. Shields of
   whoever has it now are gone.
3. Count the turns. If a round ended, [start the next one](#rounds).
4. If one player is left, they win, as above. Stop.
5. If a zone just cleared the last balls of whoever has the turn, start again at 1.
6. If they have a move, stop. Otherwise drain their bar, add them to `missed`, and start again at 1.

### Rounds

A round is one turn per player, counting players who are out. Whoever moves first after something new
appears has an advantage, so the last round before new crates is one turn longer. That moves everything
after it on to the next player.

When the turn goes from one player to another, `passed` is how many seats further that is, from 1 to
the number of players. If `passed < turnsLeft`, subtract it. Otherwise the round is over:

```
length = players + 1 if (round + 1) mod 5 = 4, or else players
turnsLeft = turnsLeft − passed + length
round = round + 1
```

Then, in this order:

1. Unlock all crates, and [settle](#settling).
2. If there is a zone and `round ≥ opensAt`, it is gone.
3. If there is a `clear` zone and `round = closesAt`, [clear it](#zones).
4. With crates, if `round mod 5 = 0`: [drop crates](#crates).
5. With zones, if `round mod 5 = 1` and `round > 1`: [announce a zone](#zones).
6. With special cells, if `round mod 5 = 3`: [change cells](#special-cells).

## Power bar

A bar is full at 6 points. Only what happens when placing a ball fills it, not reactions from power-ups.

**After a reaction**, the player's quiet turns go back to 0. If they have an offer, nothing else
happens. Otherwise they get 3 points if fewer than half of the cells had an owner **before** this ball
(`owned × 2 < cells`), or else 1. With 6 points or more, they get an offer: draw one power-up from the
six, then another from the other five.

**After a turn without one**, including a missed or skipped one, quiet turns go up by 1. From the third
in a row, and without an offer, the bar loses `quiet turns − 2` points, but never goes below 0.

## Power-ups

On their own turn, before placing a ball, a player can do these in any order:

- **Pick** one of the two on offer, if they have fewer than two saved. It is added to the end of their
  saved ones, the offer is gone, and the bar loses 6 points.
- **Use** one saved power-up per turn. If they have two of the same kind, the first is taken.

Neither ends the turn. A cell inside a wall cannot be aimed at.

| Power-up | Can be aimed at | What it does |
| --- | --- | --- |
| `double` | A cell where the player could place a ball | An extra ball, with its reaction |
| `fuse` | An own cell | Adds as many balls as are missing to its critical mass (0 if it is full), and then it explodes |
| `steal` | An opponent's cell that has no shield and is next to an own cell outside any wall | It belongs to the player now, with its balls. Nothing explodes |
| `shield` | An own cell | Until the player's next turn, balls of opponents that reach the cell are destroyed |
| `grounded` | An opponent with balls who is not grounded yet | On their next turn, they can only place a ball in cells they own |
| `scatter` | – | Three times: draw an empty cell that is not a block or in a wall, and put one ball there. Stops if there is none |

Scatter can only be used if there is such a cell. Grounded also stops its target from using `double` on
an empty cell.

After using one:

1. [Hand over frozen balls](#zones).
2. If anything exploded, quiet turns go back to 0. The bar does not fill.
3. [Settle](#settling) shields and crates.
4. If one player is left, they win.
5. If the player has no move left, drain their bar and [end the turn](#ending-a-turn), with them as the
   first in `missed`. Otherwise their turn goes on.

## Crates

They land on the board. How many: the number of cells divided by 60, rounded up. For each, draw from
the empty cells that are not special and have no crate. If there are none, it is left out.

A new crate is locked until the next round starts. So whoever takes its cell in the meantime gets what
is in it then, and others have a chance to take it back.

## Zones

A zone is a rectangle of the board. It is announced one round before it closes and stays closed for 3
rounds: `closesAt = round + 1` and `opensAt = closesAt + 3`. It is closed while `round ≥ closesAt` and
`round < opensAt`. Nobody can place a ball in a closed zone.

| Kind | What else it does while closed |
| --- | --- |
| `closed` | Nothing. Reactions go through |
| `clear` | Everything in it vanishes as it closes. Then it is a wall |
| `freeze` | It is a wall, with balls in it |

A **wall** destroys every ball that reaches it, and nothing in it changes. Cells next to it still count
it as a neighbour, so they need as many balls as before.

**Announcing:**

1. With `mixed`, draw the kind from `closed`, `clear`, `freeze`. Otherwise it is the chosen one.
2. If it is `clear`: if `clearsLeft` is 0, draw another from `closed`, `freeze`. Otherwise take 1 off.
3. Draw the area. The list has every rectangle that fits into the outline, is at least 2 cells wide and
   high, and covers at least 25% and at most 40% of the board's cells, not counting gaps. It is in order
   of `x`, then `y`, then width, then height, each going up.

**Clearing:** if nobody has a ball outside, the zone is just gone. Otherwise empty its cells, make them
normal, and remove its crates. Then [settle](#settling).

**A reaction beside a wall** also stops once every cell outside the wall is empty or belongs to the
player, and every cell in it is empty, belongs to the player, or belongs to someone who had balls outside
before the ball was placed. Someone who only had balls inside is still in the game, so then it goes on.

**Handing over frozen balls:** in a closed `freeze` zone, after a ball or power-up, find everyone who had
balls outside the zone before it and has none there now. All their balls in the zone go to the player
whose turn it is. So they are out.

## Special cells

Some cells change for a while. Each has a number, which starts at 3. At 0, the cell is normal again.

| Kind | Critical mass | Goes down |
| --- | --- | --- |
| `unstable` | One less | With each explosion |
| `sturdy` | One more | With each explosion |
| `block` | As before, but nobody can place a ball in it | With each ball that it destroys |

- An exploding cell always loses and sends one ball per neighbour. So an unstable cell has one ball too
  few, and ends up with 0 rather than −1. A sturdy one keeps a ball.
- The number goes down when a cell explodes, before any ball lands. The next wave uses the critical mass
  after that.
- A cell can suddenly be full enough when it changes. It then waits until a ball reaches it.
- When a ball reaches a cell, check in this order: a wall, a shield of someone other than the player
  whose reaction it is, a block. Each destroys the ball. Only a block's number goes down. If it reaches 0,
  the rest of the balls in the same wave get in.

**Changing cells:**

1. All special cells except blocks are normal again.
2. Draw how many: from `round(cells × 0.1)` to `round(cells × 0.2)`.
3. For each, draw from the cells that are not special, not in a closed zone and have no crate. They can
   have balls in them. If there are none left, stop. Then decide the kind:
   - If the cell is empty, and there would be no more blocks on the board than a tenth of its cells, draw
     a number from 1 to 5. On a 1, it is a block.
   - Otherwise, with only two neighbours it is sturdy, without a draw.
   - Otherwise draw from `sturdy`, `unstable`.
