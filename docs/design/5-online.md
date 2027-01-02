# 5. Online rooms

Two to six people play together from their own devices, without a game server. One device is the **host**
and referees: it gives out seats, checks every action and runs the AI players. The others are **guests**.
Everyone connects only to the host. All devices work out the board by themselves, from the same actions.

## Connections

A connection has to deliver messages reliably and in order. Version 2.4.1 uses WebRTC data channels with
[PeerJS](https://peerjs.com/), whose free public server only introduces devices to each other.

- A room has a code of 5 characters out of `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. If it is taken, try another.
- The host registers with the id `chain-reaction-3d-` plus the code. Guests connect to that id.
- A link to a room is the address of the page plus `#room=CODE`. People can also type the code. Spaces,
  dashes and small letters are fine, and so is the whole link.
- Give up connecting after 15 seconds. If the host loses the server, it tries again every 3 seconds. Games go
  on without the server, but nobody new can join meanwhile.
- Both sides send the text `ping` every 3 seconds. Anything received shows that the other side is there.
  After more than 4 of these intervals with nothing, the connection counts as lost. Count intervals instead
  of time, so that a device that was asleep gets another chance.

## Who is who

Each guest and host makes up a random secret, the **token**, and keeps it as long as the browser tab is open.
It is how someone gets their seat back, even after reloading the page. Only the host and whoever is next in
line to be the host know the tokens of others.

At first, people have the first seats: the host first, then guests in order of joining. AI players have the
others. The host can [change that](4-playing.md#the-order-of-turns). If someone joins and there is no seat, the number of AI players goes down. With six people, the room is full.

Names are cut to 12 characters. A second Joe becomes "Joe 2", and the name is made shorter if needed. If
someone joins with the same name as an AI player, ignoring capitals, the AI player gets another name.

## Messages

All messages are objects with a `type`. Version 2.4.1 speaks version **21** of this protocol. Another version
of the game can only join its rooms if all of this is the same, including what is in
[the rules](1-rules.md) and [Party mode](2-party.md). Change the number with any change that would make two
versions disagree.

**From guests:**

| `type` | Other fields | Meaning |
| --- | --- | --- |
| `hello` | `version`, `name`, `token` | The first message. Within 10 seconds, or the host hangs up |
| `action` | `gameId`, `sync`, `index`, `action` | What I did. `index` is how many actions came before it |
| `pause` | `gameId`, `paused` | Pause or resume |
| `emote` | `gameId`, `emote` | Say something |
| `ready` | | I have seen the result of the last game |
| `vote` | `voteId`, `choice` | I want the game with that index, from 0 to 2 |
| `leave` | | I am leaving for good |

**From the host:**

| `type` | Other fields | Meaning |
| --- | --- | --- |
| `lobby` | `lobby` | The room, sent after every change. The first one means "welcome" |
| `game` | `game` | A whole game so far. Forget what you had and go on from here |
| `action` | `gameId`, `index`, `action` | The next action. Also sent to whoever did it |
| `away` | `players` | The seats of everyone who is not connected |
| `pause` | `gameId`, `pausedBy`, `pauseMsLeft`, `pausesLeft` | The game paused, or goes on if `pausedBy` is null |
| `emote` | `gameId`, `player`, `emote` | The player in that seat said something |
| `rejected` | `reason` | `full`, `version`, or `replaced` (the same person joined from elsewhere) |
| `scoreCleared` | | The host cleared the score |
| `succession` | `succession` | You are next in line to be the host, or null if not any more |
| `handOff` | `isLeaving` | I am not the host from now on, and may be leaving |

### Actions

| In a message | Action |
| --- | --- |
| `17` | Place a ball in the cell with that number |
| `"skip"`, `"handOver"`, `"hint"` | As named |
| `"pick:fuse"` | Pick that power-up |
| `"double:17"`, `"fuse:17"`, `"steal:17"`, `"shield:17"` | Use it on that cell |
| `"grounded:2"`, `"skip:2"` | Use it on that player. Without a number, `"skip"` is a turn without a ball |
| `"scatter"` | Use it |

### The room

`lobby` has all [options](4-playing.md#options), and:

- `players`: names of the people, host first. `aiNames`: as many as `aiCount`.
- `order`: who has each seat in the next game, as indexes in `players` and then `aiNames`, as if they were one
  list. With two people and an AI player, `[2, 0, 1]` has the AI player go first, then the host.
- `you`: the receiver's seat. `first`: the seat of whoever starts the next game.
- `coHost`: where the co-host is in `players`, or null.
- `inGame`: whether a game is running.
- `scores`: one for each seat, and for everyone who left but has points. Each has `name`, `isAI`, `game` (or
  null), `series` and `room` (each with `points` and `wins`), `trophies`, `feats` (`chain`, `captures`,
  `comeback` or null) and `seat` (or null for those who left).
- `series`: `length` and `played`, or null.
- `break`: null, or `msLeft` until the next game (null if it is on hold) and `ready`, the seats of everyone
  who has seen the result.
- `startsVote`: whether a [vote](4-playing.md#votes) comes before the next game. It is not if `hasVotes` is off, or if the
  host decided against it this time.
- `vote`: null, or the vote that is going on: `id`, which counts the votes in this room. `choices`, each with `mode`,
  `boardSize`, `boardShape`, `hasCrates`, `zones` and `hasSpecialCells`. `votes`, the seats of everyone who voted for each.
  `winner`, an index or null while people can vote. `msLeft` until the voting ends or, with a winner, the game starts.

### A game

`game` has all options as they were when it started, the fields of `pause`, and:

- `gameId`: counts the games in this room.
- `sync`: counts how often this guest has been sent a whole game.
- `seed`: for Party mode, or else null. `first`: who starts. `hintSeats`: who gets hints, or null for all.
  `trailing`: who gets [help](2-party.md#catching-up) for being last in the series, in order.
- `you`: the receiver's seat. `names` of everyone, in order of seats. `aiSeats`: which of them are AI
  players. `away`: seats that are not connected.
- `actions`: everything so far. Play them from the start to get the state.
- `turnMsLeft`: how much time is left in this turn.

### Checking messages

Messages come from other people's devices. Check every field before using it: its type, that whole numbers are
0 or more and not out of range, that choices are ones that exist, and that lists are not too long. Ignore
anything else. `messages.json` has examples.

Limits: 6 seats, 20 scores, names of 12 characters (100 in `hello`, which the host then shortens), tokens of 1
to 100 characters, cell numbers of up to 3 digits after a `:`.

## Playing

**A guest** who does something shows it right away and sends it. When the host's `action` arrives, it is the
same. If it is another one, or any action that the rules do not allow, connect again to get the whole game.

Actions can arrive while earlier ones are still being animated. Keep them by `index` until it is their turn.

**The host** keeps what guests sent in the same way, for at most 8 actions per guest. It ignores:

- Anything with another `gameId`, or with a `sync` that is not the guest's latest.
- Actions with an `index` that has already happened.

When it is a guest's turn and there is an action with the right `index`, check that the rules allow it. Skip
and hand-over are only allowed if they are what happens when [time runs out](4-playing.md#timer), and a hint
only if the guest has any left. If it is not allowed, send that guest the whole game again. Otherwise pass it
on to everyone.

### Time

Each device runs the timer for its own player, and does what happens when time runs out. So a slow connection
costs nobody any time. The host waits for 5 seconds longer and then does it for them. If that guest was
connected all along, they get the whole game again, because they may have done something else.

Whoever joins in the middle of a turn gets what is left of it from `turnMsLeft`.

### Hidden pages

Browsers stop drawing when a page is out of sight. Skip animations then, so that others do not have to wait.

### Pauses

Anyone can pause, 3 times per game. Only they and the host can resume, and after 2 minutes the host's device
does. If they leave for good, the game goes on right away. While paused, nobody is late.

## Leaving and coming back

Someone who loses the connection keeps their seat. Everyone sees that they are away. If it is their turn, the
AI plays for them (the [best move for right now](3-ai.md#the-best-move-for-right-now)), but only once they have
been away for 20 seconds. When they come back with the same token, they get the whole game and take over again.
Someone who leaves on purpose is replaced right away, but at least 500 ms after their turn starts.

A guest who lost the host tries again every 2 seconds, for 2 minutes. If they are told that the room is full or
has another version, they stop.

People who join during a game wait in the room for the next one. Once a game is over, anyone who is still gone
loses their place. In a series, they keep it until the end unless they left on purpose.

## Changing hosts

The host always has someone ready to take over: the co-host, if there is one and they are connected. Otherwise
whoever joined first. If a game is running, people who are in it come before others. Whenever anything in it
changes, send them a `succession`:

- `members`: everyone's `name`, `token` and whether they left (`hasLeft`), host first.
- `order`: who takes turns in which order, as tokens and numbers of AI players (from 0). Whoever is not in it comes last.
  Empty if the host never changed it.
- `seats`: who has each seat in the running game, in the same way. Null without a game.
- `pausesUsed` by seat, and `lastGameId`.
- `scores`: as in the room, without `seat` but with `owner` (the token, or the number of the AI player) and
  `lastStart` (when they last had the first turn, as a number that counts up). `series`.
- `past`: `mode`, `boardSize` and `boardShape` of each game of the series.

**When the host leaves or makes someone else the host**, it sends `handOff`. Whoever is next in line waits for
2 seconds, then registers the same room code and is the host. Others wait for 3.5 seconds and then connect.

**When the host is just gone**, guests try to connect again. Whoever is next in line takes over once the server
says that nobody has the code. That can take a minute, because the server has to notice as well. If it turns
out that the code is taken again, they join as a guest.

The new host goes on with the running game: it has all the actions, and everyone has 20 seconds to come back
(except for those who were away already).
The old host now counts as the last to have joined. Without a game, people have 15 seconds to follow.

If the old host comes back and its code is taken, it joins as a guest.

## Scores and series

The host keeps [the score](4-playing.md#scores) and runs the [series](4-playing.md#series). The countdown to the
next game ends early once everyone who is connected, and the host, is `ready`. People who have been away for
less than 20 seconds are waited for. If fewer than two players are left, the series ends.

The host also runs [votes](4-playing.md#votes), and ignores a `vote` with another `voteId` or after the voting ended. Everyone
counts as done once those who are connected, and those away for less than 20 seconds, have voted. A new host starts the
vote again, with other choices.

A game can start with at least two players, including AI players, and if everyone is connected. During a series,
the AI plays for whoever is missing.

Messages people send go through the host. It ignores those that come less than 2.1 seconds after the last one.
That is less than the 3 seconds they have to wait, because messages can bunch up on the way. People can still
send them after a game, until the next one.
