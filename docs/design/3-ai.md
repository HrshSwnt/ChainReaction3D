# 3. AI players

All AI players in a game have the same level. They see only what people can see: not what luck brings
next, nor which power-ups others have saved (a game can keep those secret, so they never look).

| Level | Attention | Looks ahead | Effort |
| --- | --- | --- | --- |
| `veryEasy` | 0.04 | – | |
| `easy` | 0.25 | – | |
| `medium` | 1 | – | |
| `hard` | 1 | 3 turns | 150,000 |
| `veryHard` | 1 | 6 turns | 150,000 |
| `grandmaster` | 1 | [to the end](#grandmasters) | 3,000,000 |

**Attention** is the chance of noticing each possible move. **Effort** counts balls and explosions that
are tried out, instead of time. So a level plays equally well on a slow phone and a fast computer, and
two versions of the game can be compared by how long the same work takes.

The order in which random numbers are used is part of this description. It only matters for getting the
same choices as in `data/`. During real games, any random numbers will do.

`notice(list)`: with an attention of 1, the whole list. Otherwise go through it, and keep each item for
which `random() < attention`.

## Choosing an action

What an AI player does when it is the mover, except for [grandmasters](#grandmasters) on their own turn:

1. In Classic, or if it moves for someone else, [choose a ball](#choosing-a-ball).
2. If it can pick from an offer, pick one. `notice` the two. If it notices none,
   take the first. If one, take that. If both, [compare them](#picking-a-power-up).
3. Otherwise see whether [using a power-up](#using-a-power-up) is worth it. If so, do that. If not, choose
   a ball.

After picking or using something it is still its turn, so it chooses again.

An AI player that moves for a person whose time ran out always plays at `medium`, and only ever places a
ball.

### Choosing a ball

- At `hard` and `veryHard`, unless it moves for someone else, [look ahead](#looking-ahead). The bonus of
  each move is 0 in Classic. In Party, it is what the [party is worth](#what-the-party-is-worth) after
  playing that move for real, with a saved power-up worth 25 instead of 6.
- With an attention of 1, [choose the best for right now](#the-best-move-for-right-now).
- Otherwise `notice` all legal moves, in order. Then take one legal move at random: number
  `floor(random() × count)`. Choose the best for right now among the noticed ones, or if there are none,
  from only that one.

## The best move for right now

For each move to choose from, in order: play it, [score](#scoring) the result for the AI player, and add
`random() × 0.5`. The highest wins, and the first of those if several are equal.

"Play" here and below is the real rules, but with `zones` set to `none` and no new special cells, so that
it does not find out what comes next. A zone that is already on the board stays.

**When moving for someone else** (the victim), it picks what is worst for them and best for itself. The
score is then:

- Its own score, if it has won or is out.
- Otherwise its own score, minus what the [board is worth](#what-a-board-is-worth) to the victim. If the
  victim is out, add 100,000 instead.

After that, take the 10 best moves. If it would be the AI player's own turn after one of these, also try
each legal move of its own, in order, that makes a cell explode. Score the results in the same way,
without adding anything random. The move counts as much as the best of these, if that is more. The highest
of the 10 wins.

## Scoring

What a state is worth to a player: 1,000,000 if they won. −1,000,000 if they are out. Otherwise what the
board plus what the party is worth.

### What a board is worth

It assumes that an opponent moves next. Add up, for every cell:

- Nothing if it is empty, or in a `clear` zone that has not closed yet. Those balls are as good as gone.
- An opponent's cell: minus its number of balls.
- An own cell: its number of balls, and then
  - With `t` threats, minus `t × (5 − mass)`.
  - Without any, plus `4 − mass`, and 2 more if it is primed.

`mass` is the critical mass. A cell is **primed** if it has at least `mass − 1` balls. A **threat** is a
neighbour that belongs to an opponent and is primed. Cells in a wall cannot be threatened or be threats.

If there is a `clear` zone that has not closed yet and the player has no cell outside it, subtract 500.

### What the party is worth

Nothing in Classic. Otherwise:

- 6 for each power-up saved. A full bar (an offer) counts as one more, but never more than there is [room](2-party.md) for.
- 5 for each locked crate on an own cell.
- 0.25 for each point on the bar, unless it is full.

## Looking ahead

This tries every move, every reply and so on, as if everyone else were against the player. Most of the
time goes into this. It is worth having its own compact copy of the board: version 2.4.1 uses one array
each for owners, balls, critical masses and special numbers, and one such board for every turn ahead.

It knows about shields, grounded players, who has to skip, special cells, the zone on the board and when rounds end. It
ignores everything that luck or power-ups could bring, and crates.

```
search(state, turns, effort, bonus):
  for each legal move, in order:
    board1 = play(board0, move)
    move.bonus = bonus(move) + random() × 0.5
    move.score = rate(board1, me, nobody, round now) + move.bonus
  sort moves by score, highest first
  if there are fewer than two moves: return the first, if any
  best = moves[0]
  step = 2 if two players are not out at the start, or else 1
  for depth = 2, 2 + step, … while depth ≤ turns and |best.score| < 500,000:
    highest = −∞
    for each move, in the order of the last sorting:
      board1 = play(board0, move)
      value = judge(board1, turn 1, next(board1), depth − 1, highest − move.bonus, ∞)
      if effort ≤ 0: return best
      move.score = value + move.bonus
      if move.score > highest: highest = move.score; best = move
    sort moves by score, highest first
  return best

judge(board, turn, now, depth, low, high):
  if I am out: return turn − 1,000,000
  if nobody else is left: return 1,000,000 − turn
  if depth = 0: return rate(board, me, now.player, now.round)
  value = −∞ if now.player is me, or else ∞
  for each move in list(board, now, depth):
    if effort ≤ 0: stop
    after = play(board, move)
    result = judge(after, turn + 1, next(after), depth − 1, low, high)
    if now.player is me: value = max(value, result); low = max(low, value)
    else: value = min(value, result); high = min(high, value)
    if low ≥ high: stop
  if nothing was tried: return rate(board, me, now.player, now.round)
  return value

list(board, now, depth):
  moves that now.player can make, in order: first those into primed cells, then the rest
  if depth = 1: return them
  for each: score = rate(play(board, move), now.player, nobody, now.round)
  return them sorted by score, highest first
```

`best` starts as the best move without looking ahead. What was found out before the effort ran out in the
middle of a depth does count, because `best` already changed.

**play** places a ball with its reaction, as in the rules. It costs 1 effort for the ball and 1 for each
explosion. The effort is used up everywhere, including for the first round of moves and for sorting. Two
things are easy to get wrong:

- The reaction stops once no balls of others are left that could be captured. During a closed wall, count
  for each other player what they had outside it before the ball was placed. If that is nothing, count all
  their balls instead, and those can never be captured. So then the reaction goes on.
- Shields only count until everyone had one turn, since they end when their owner's turn starts. A
  shield of player `p` still stands during the turn of player `q` if `p` is the one who is thinking, or if
  `(p − me) mod players > (q − me) mod players`. It also needs the cell to still belong to `p`.

**next** finds whose turn is next, and the round, as in [ending a turn](2-party.md#ending-a-turn):
players who are out are passed over, a `clear` zone clears when its round comes, and in Party mode whoever
cannot move is passed over. So is whoever is `due` to skip, once. Grounded players and shields only count as
long as it has not been my turn again. If only one player is left, stop.

**rate** is what the [board is worth](#what-a-board-is-worth), with these changes: 1,000,000 if the
player is the only one left and −1,000,000 if they are out. If it is their own turn next, none of their
cells is threatened. Whether a zone is closed depends on the round given. Crates, bars and saved
power-ups are not part of it, which is what the bonus is for.

## Grandmasters

Trying everything gets slow quickly, and everyone else is not really against one player. So grandmasters do something else:
they play the game on from here many times, with the real rules, and more and more often in the ways that turned out
well. The version in TypeScript would take too long, so there they play like `veryHard`. So they also do everywhere when they move for
someone else.

They remember a tree of actions. Each node has an action, who did it, a **prior** (how promising it looked), how
often it was tried (`visits`), and the `total` of that player's chances of winning after it.

```
plan(state, effort):
  expand(root, state)
  while effort > 0, and the root has several actions, none of which wins at once:
    now = a copy of state
    in Party: the luck of now starts at floor(random() × 4294967296)
      for each other player: draw each saved power-up again, from all seven, and any offer as well,
      with the second one from the other six
    node = root
    loop:
      if now is over, or 200 actions were played: chances = estimate(now); stop
      if node has not been expanded: chances = expand(node, now); stop
      node = select(node, now). If there is none: chances = estimate(now); stop
      play the action of node on now
    add 1 to the visits of the root and of every node on the way, and the chances of its player to its total
  return the root's action with the most visits, then the highest prior, then the first

expand(node, now):
  list every action: both picks if the player can pick. Otherwise every allowed use of each kind
  of power-up, in order, and then every ball
  for each: after = play(now, action); value = estimate(after) for the current player
  prior = e^((value − highest value) / 0.4), divided by the sum of all of these
  return estimate(after) of the first action with the highest value

select(node, now):
  average = the totals of all its actions, divided by node.visits. 0.5 if that is 0
  for each action that is allowed now:
    value = total / visits, or average if it was never tried
    value = value + √(node.visits + 1) × prior / (1 + visits)
  return the first with the highest value
```

**play** is the real rules, with everything that luck brings. It costs 1 effort, and 1 for each explosion. That also counts in
`expand`. Since the luck is another each time, an action may not be allowed any more, or what is at stake may have changed. That is
fine: what is remembered is how things go on average.

**estimate** says how likely each player is to win. That is 1 for a winner. Otherwise, for everyone who is not out, their strength is what
the [board](#what-a-board-is-worth) and the [party](#what-the-party-is-worth) are worth to them, except that:

- They lose nothing for the balls of others, nor for having nothing outside a zone that will clear.
- Nobody threatens the cells of whoever has the turn.

Their chance is `e^((strength − highest strength) × 0.05)`, divided by the sum of all of these.

This is how often one grandmaster wins when everyone else plays at `veryHard`:

| Board | Players | Classic | Party | By chance |
| --- | --- | --- | --- | --- |
| 7×7 | 2 | 95% | 71% | 50% |
| 7×7 | 4 | 54% | 43% | 25% |
| 9×9 | 3 | 67% | – | 33% |

These are 192 games each in Party, 96 in Classic and 48 on the largest board, so they can be off by 5 to 14 points. Luck
decides more in Party.

To get the same numbers in every language, `e^x` is `(1 + max(x, −700) / 1024)^1024`, by squaring ten times. Totals
and priors are kept as 32-bit floats. [`plans.json`](data/plans.json) has what grandmasters choose with an effort of 20,000.

## Power-ups

### Using a power-up

Go through the seven kinds in order, skipping those it has not saved or cannot use this turn. For each,
make a [shortlist](#shortlist) and `notice` its entries. For each of those:

1. If this is the first one, work out how good things [look](#how-things-look) without using anything.
2. [Try it](#trying), and work out how good things look after it.
3. If that is more than the best so far, it is the new best.

If nothing is better than using nothing, it keeps them.

### Picking a power-up

For each of the two: pick it, ignoring whether a power-up was already used this turn. For each way on the
shortlist to use it, try it and work out how things look. The higher best wins, or the first if they are
equal. A power-up without any use counts as −∞.

### Shortlist

The most promising ways to use a power-up, of those that are allowed:

- `scatter`: the only one.
- `grounded`, `skip`: the next player in turn for whom it is allowed.
- `shield`: for each cell, in order: its balls, plus 10 if it is threatened, plus `random() × 0.5`.
- `double`, `fuse`, `steal`: for each cell, in order: try it, score the result for the player, and add
  `random() × 0.5`.

For the last two, keep the three highest.

### Trying

Use the power-up with made-up luck: set the state of the luck to `floor(random() × 4294967296)`. Also leave
out new zones and special cells, as above.

### How things look

- If it is not the player's turn any more, or the game is over: the score.
- At `hard` and `veryHard`: the score of the best move when looking 3 turns ahead
  with an effort of 40,000, including its bonus.
- Otherwise play the best move for right now, and then the next player's. Then take the score.
