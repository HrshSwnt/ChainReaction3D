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

[`bench/`](../../bench) does this for version 2.2.0. Run `npm run dev`, and open `http://localhost:3000/bench/` in any browser.

## Version 2.2.0

Measured on 1 January 2027, on a fast desktop computer (AMD Ryzen 7 9850X3D, Linux), in Chromium 156. Version 2.1.0 was measured
before and after that, and differed by less than 7%. Phones were not measured, and will be slower.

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

### What made it faster

AI players choose exactly the same moves as before. These do the same work with less effort:

- The neighbours of each cell are worked out once for each shape and size, and then shared by all boards.
- A move that makes nothing explode only changes the value of its own cell and those around it. So take the value of the
  board before, and only work out that difference.
- Each board that the search keeps is a single block of memory, so that it can be copied at once.

Most of what is left is in moves that do explode, which is where a compiled language could still help.
