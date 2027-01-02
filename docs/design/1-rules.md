# 1. Rules

These apply to both modes. [Party mode](2-party.md) adds to them, and says where.

## Boards

A board is a square outline of `size` × `size` cells, where `size` is 5, 7, 9 or 11. Depending on the
shape, some places have no cell. They are gaps, which are nobody's neighbour.

With `last = size − 1`, there is a cell at `(x, y)` if:

| Shape | Condition |
| --- | --- |
| `square`, `fold` | always |
| `l` | `x ≤ last/2` or `y ≥ last/2` |
| `ring` | `min(x, y, last − x, last − y) < 2` |
| `cross` | `x` or `y` is from `n` to `last − n`, where `n = floor(size / 3)` |
| `diamond` | `abs(x − last/2) + abs(y − last/2) ≤ last/2 + 1` |
| `bridge` | `x < w` or `x > last − w` or `y = last/2`, where `w = max(2, last/2 − 1)` |
| `corner` | `y ≤ last/2` or `x < last/2` |

### Neighbours

The neighbours of a cell are the cells directly left, right, above and below, **in that order**,
without gaps. The order never changes who wins, but it does decide the order of explosions in a wave.

The corner board is three sides of a box, laid out flat, which needs a cut. Cells on both sides of the
cut are neighbours as well. That neighbour comes last. With `middle = last/2`:

- `(middle − 1, y)` with `y > middle` has the neighbour `(y, middle)`
- `(x, middle)` with `x > middle` has the neighbour `(middle − 1, x)`

### Where cells are in space

Only needed for drawing. Each cell is a cube. Square, L, ring, cross, diamond and bridge are flat: the
cell at `(x, y)` is at `(x, 0, y)` in space, where the middle number is the height. They can be seen
from the top.

Fold and corner bend over the edges of a box. With `middle = last/2`:

- `overRight = max(0, x − middle)` on the corner board, or else 0
- `overFront = max(0, y − middle)`
- The cube is at `(x − overRight, 0 − overRight − overFront, y − overFront)`

Fold has two sides that can be played on, top and front. Corner has three: top, front and right. Cubes
along an edge belong to both sides. Two cells are neighbours exactly if their cubes touch.

## Balls

Each cell has an owner and a number of balls, or is empty. All balls in a cell belong to its owner.

A cell's **critical mass** is how many neighbours it has: on a square board 2 in corners, 3 along the
edges and 4 elsewhere. With that many balls, it explodes.

## A turn

The current player places one ball, in an empty cell or one they own. Then the reaction happens:

1. Give the cell to the player and add the ball.
2. If the cell has reached its critical mass, it is the first wave. Otherwise nothing more happens.
3. All cells of a wave explode at the same moment:
   - First, each loses one ball per neighbour. With none left, it has no owner.
   - Then, each neighbour of each exploding cell gains one ball and changes to the player. Every time
     this takes a cell from an opponent counts as one **capture**.
4. If nobody else owns a cell now, the reaction stops, even if more cells are full.
5. The next wave is every cell that the last wave touched and that has reached its critical mass. Go on
   with step 3, until there is none.

The order in a wave: the cells that exploded in the previous one come first, in their order, and then
those that balls reached, in order of when the first ball did.

Step 4 is needed because a board with a lot of balls may never settle. That is why a board that was
just won can have cells with too many balls. While the game goes on, no cell at rest does.

Nothing is random here. Balls are never made or lost.

## Who is next

- A player is **out** if they have placed a ball before and now own none. Before their first ball,
  nobody is out.
- As soon as only one player is not out, they win and the game is over. The current player and mover
  then stay as they were.
- Otherwise the turn goes to the next player by id, going round, who is not out.
- There are no draws.

`first` is who has the first turn.

## Actions

Everything that is done in a game is an action, recorded with who the mover was. Playing the recorded
actions again from the start always leads to the same state. Online play, undo and scores rely on that.

| Action | What it does |
| --- | --- |
| Place | A ball in a cell, as above |
| Skip | The turn passes on without a ball. Not allowed if the player has never placed one, since they could then never be out |
| Hand over | The next player who is not out becomes the mover. The current player stays the same |
| Hint | Changes nothing except the record |
| Use, pick | Only in Party mode: see [there](2-party.md#power-ups) |

Nothing is allowed once the game is over. After a hand-over, only placing a ball and asking for a hint
are. Whatever is not allowed changes nothing at all.

A hint lasts until the mover has placed their ball. Look back through the record as long as the mover
was the same and the action was a hint, use or pick. If there is a hint among those, they already have
one and cannot ask again.

## Undo

Undo goes back to just before the last thing a person did, including anything done for them because
their time ran out. Hints do not count as something they did. This also takes back what AI players did
since.

1. Find the last action that is not a hint and whose mover is a person. If there is none, undo is not
   possible.
2. Play everything before it again, from the start.
3. If whoever is the mover now had asked for more hints in the game that was undone than in the one
   after undo, add one hint for them (if they do not have one already). Otherwise undo would give
   endless hints.
