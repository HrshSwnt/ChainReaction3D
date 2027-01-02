# 8. Speed

How to compare another version, such as one that uses WebAssembly, with version 2.2.0.

## What is likely to be faster

- **AI players** at `hard` and `veryHard` take the longest: thousands of boards for one move. This is nothing but work with
  small numbers, where WebAssembly can help the most.
- **The rules** take a few microseconds per move. Being faster there helps when joining a long game, but nobody would notice.
- **Drawing** is mostly up to the graphics chip. The page has less than 1 ms of work for each frame, out of 16.7 ms at 60
  frames per second.
- **Loading** could get slower or faster. It depends on how large the program is.

So expect quicker AI players, or better ones in the same time, rather than smoother animations.

To get an idea, the rules and AI were also written in plain C++ from these pages, and run on the same computer as below. They
chose the same moves. Version 2.1.0 took 3 to 4 times as long at `veryHard`, and 30 times as long at `medium` on the biggest
board. This was a normal program, not WebAssembly in a browser, which is usually somewhat slower. Since then, version 2.2.0
got [much faster](#what-made-it-faster) without another language, so compare with that.

## Measuring

The data has to match first. A version that plays differently does other work, so its times mean nothing.

1. **Rules:** play all 22 games of `games.json` from start to end, only the actions. Actions per second.
2. **AI:** for each entry of `choices.json`, replay the game and then measure only the choice. For each game and level, take
   the slowest of its three.
3. **Endless chain:** an 11×11 square board where every cell holds as many balls as its critical mass, all of one player.
   Start with all cells at once, and never stop for having won. Measure 200 waves. Waves per second.
4. **Frames:** how long the page is busy for each frame, on a full 11×11 board (one ball less in every cell than makes it
   explode) and during the endless chain. Also frames per second, but those are only worth something on a page in view.
5. **Size:** everything that is downloaded to play on one device, compressed.

Run each a few times to warm up, then take the middle of at least 5 runs. Compare versions on the same device and in the same
browser, built for release, with nothing else running. Measure on a phone as well, where it matters more.

Calling from JavaScript into WebAssembly and back costs time. So measure from JavaScript, as the game would use it, and have
one call do as much as possible: a whole AI choice, or a whole move with its waves.

[`bench/`](../../bench) does this for version 2.3.0. Run `npm run dev`, and open `http://localhost:3000/bench/` in any browser.
A phone has to open it with `https`, because Safari runs other pages from the network many times slower.

## Version 2.2.0

Version 2.3.0 added the engines in C++ and Rust, and its rules and AI players in TypeScript are the same.

Measured on 1 January 2027, on a fast desktop computer (AMD Ryzen 7 9850X3D, Linux), in Chromium 156. Version 2.1.0 was measured
before and after that, and differed by less than 7%. [A phone](#on-a-phone) takes about twice as long.

| | 2.2.0 | 2.1.0 |
| --- | --- | --- |
| Rules, actions per second | 236,000 | 62,000 |
| Endless chain, waves per second | 47,600 | 27,000 |
| Page busy for each frame, full board | 0.6 ms | 0.6 ms |
| Page busy for each frame, endless chain | 0.8 ms | 0.8 ms |
| Size, compressed | 251 kB | 242 kB |

Online rooms are another 31 kB, and the font of a full theme 13 or 29 kB. Version 2.1.0 drew both boards at 160 frames per
second, as many as the screen shows, and nothing about drawing has changed.

| Slowest choice, 2.2.0 (2.1.0) | `medium` | `hard` | `veryHard` |
| --- | --- | --- | --- |
| Classic, 11×11, six players | 0.5 ms (2.2) | 6.6 ms (43) | 12 ms (50) |
| Party, 11×11, six players | 7.1 ms (28) | 9.3 ms (35) | 26 ms (76) |
| Classic, 9×9 ring, three players | 0.1 ms (0.6) | 0.5 ms (1.1) | 16 ms (29) |
| Party, 7×7 fold, five players | 0.6 ms (3.1) | 2.6 ms (5.5) | 22 ms (36) |

### In C++ and Rust

[`wasm/`](../../wasm) has the rules and AI players in both languages. They play all recorded games the same and make the same
choices, with the same shortcuts as [below](#what-made-it-faster). Measured from JavaScript, on the same computer and day as
above. Repeated runs differed by about 5% at most.

| Slowest choice | TypeScript | C++ | Rust |
| --- | --- | --- | --- |
| Classic, 11×11, six players, `medium` | 0.46 ms | 0.025 ms (18×) | 0.030 ms (15×) |
| The same, `hard` | 7.3 ms | 2.4 ms (3.0×) | 2.5 ms (3.0×) |
| The same, `veryHard` | 13 ms | 5.1 ms (2.6×) | 5.2 ms (2.5×) |
| Party, 11×11, six players, `medium` | 6.6 ms | 0.33 ms (20×) | 0.39 ms (17×) |
| The same, `hard` | 9.3 ms | 2.4 ms (3.8×) | 2.5 ms (3.8×) |
| The same, `veryHard` | 28 ms | 9.2 ms (3.1×) | 9.5 ms (3.0×) |
| Classic, 9×9 ring, three players, `veryHard` | 16 ms | 5.4 ms (3.0×) | 5.3 ms (3.1×) |
| Party, 7×7 fold, five players, `veryHard` | 23 ms | 7.9 ms (2.9×) | 8.1 ms (2.8×) |

| Rules | TypeScript | C++ | Rust |
| --- | --- | --- | --- |
| Actions per second, one in each call | 243,000 | 2,850,000 (12×) | 2,360,000 (10×) |
| The same, reading the whole state after each | | 290,000 (1.2×) | 281,000 (1.2×) |
| Actions per second, whole games in one call | | 3,160,000 | 2,580,000 |
| Endless chain, waves per second, reading each wave | 45,500 | 366,000 (8×) | 372,000 (8×) |
| The same, 200 waves in one call | | 930,000 (20×) | 940,000 (20×) |
| Size of rules and AI players, compressed | 9 kB | 20 kB | 40 kB |

- **AI players at `hard` and `veryHard` are about 3 times as fast.** The TypeScript version already keeps their boards in plain
  arrays, which browsers turn into fast code.
- **At `medium` they are 11 to 20 times as fast.** There, the TypeScript version makes a new board of objects for every move it
  tries.
- **For the rules alone, reading the result takes most of the gain away.** Turning the state into JavaScript objects takes far
  longer than the action did. So it pays off where a lot happens inside one call, as with AI players.
- **Nobody would notice on a fast computer**, where the slowest choice takes 28 ms in TypeScript. On a phone it is
  [53 ms](#on-a-phone). It would matter for AI players that look further ahead in the same time.
- **C++ and Rust are almost equally fast**, and up to 20% apart in C++'s favour. The Rust file is twice as large.
- Files in WebAssembly need another 3 kB of JavaScript to call them. They are ready in less than 1 ms.

The game can run on either of them. It hands over the whole state before every action, so that engines can be switched at any
time. With that included, `hard` and `veryHard` are still about 3 times as fast, and `medium` 7 to 10 times. A single action
takes longer than in TypeScript, 0.009 instead of 0.004 ms in Party games on the largest board, which nobody can notice.

### Grandmasters

They came in version 2.4.1, and [only exist in C++ and Rust](3-ai.md#grandmasters). Measured on 2 January 2027 on the same
computer, in the positions of `choices.json` for `veryHard`, once each.

| Slowest choice | C++ | Rust |
| --- | --- | --- |
| Classic, 11×11, six players | 1.0 s | 1.3 s |
| Party, 11×11, six players | 1.3 s | 1.6 s |
| Classic, 9×9 ring, three players | 0.4 s | 0.6 s |
| Party, 7×7 fold, five players | 0.7 s | 0.8 s |

That is too long for the page to stand still, so they think in a worker. Then the longest time between two updates of the page
was 14 ms. A phone has not been measured yet, and would take about 2 to 3 seconds if it is as much slower as with the other levels.

### On a phone

Measured once, on the same day, on an iPhone 13 in Safari 27.2.

| Slowest choice | TypeScript | C++ | Rust |
| --- | --- | --- | --- |
| Classic, 11×11, six players, `medium` | 0.77 ms | 0.048 ms (16×) | 0.058 ms (13×) |
| The same, `hard` | 13 ms | 3.5 ms (3.7×) | 4.4 ms (3.0×) |
| The same, `veryHard` | 23 ms | 7.2 ms (3.2×) | 8.8 ms (2.6×) |
| Party, 11×11, six players, `medium` | 11 ms | 0.63 ms (18×) | 0.72 ms (16×) |
| The same, `hard` | 18 ms | 3.3 ms (5.3×) | 3.9 ms (4.5×) |
| The same, `veryHard` | 53 ms | 13 ms (4.0×) | 15 ms (3.5×) |
| Classic, 9×9 ring, three players, `veryHard` | 28 ms | 8.0 ms (3.5×) | 9.3 ms (3.0×) |
| Party, 7×7 fold, five players, `veryHard` | 41 ms | 11 ms (3.6×) | 13 ms (3.2×) |

| Rules and drawing | TypeScript | C++ | Rust |
| --- | --- | --- | --- |
| Actions per second, one in each call | 150,000 | 1,850,000 (12×) | 1,480,000 (10×) |
| The same, reading the whole state after each | | 423,000 (2.8×) | 456,000 (3.0×) |
| Endless chain, waves per second, reading each wave | 34,800 | 192,000 (6×) | 194,000 (6×) |
| Getting ready | | 9 ms | 3 ms |
| Page busy for each frame, full board | 2.2 ms | | |
| Page busy for each frame, endless chain | 3.2 ms | | |

- **The phone takes about twice as long as the computer** for AI players in TypeScript, and gains a little more from
  WebAssembly.
- **C++ is 13 to 27% faster than Rust** for AI players.
- **TypeScript is fast enough here too.** The slowest choice takes as long as about three frames, once in a turn. In C++ it fits
  into one.
- It drew 56 to 58 frames per second. At 60, each frame has 17 ms, so the page is not what limits them.
- These leave out handing over the state before every action, which the game does as well.

### What made it faster

AI players choose exactly the same moves as before. These do the same work with less effort:

- The neighbours of each cell are worked out once for each shape and size, and then shared by all boards.
- A move that makes nothing explode only changes the value of its own cell and those around it. So take the value of the
  board before, and only work out that difference.
- Each board that the search keeps is a single block of memory, so that it can be copied at once.

Most of what is left is in moves that do explode, which is where a compiled language could still help.
