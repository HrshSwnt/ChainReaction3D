# 8. Speed

How to compare another version, such as one that uses WebAssembly, with version 2.1.0.

## What is likely to be faster

- **AI players** at `hard` and `veryHard` take the longest: thousands of boards for one move. This is nothing but work with
  small numbers, where WebAssembly can help the most.
- **The rules** take a few microseconds per move. Being faster there helps when joining a long game, but nobody would notice.
- **Drawing** is mostly up to the graphics chip. The page has less than 1 ms of work for each frame, out of 16.7 ms at 60
  frames per second.
- **Loading** could get slower or faster. It depends on how large the program is.

So expect quicker AI players, or better ones in the same time, rather than smoother animations.

To get an idea, the rules and AI were also written in plain C++ from these pages, and run on the same computer as below. They
chose the same moves, 3 to 4 times as fast at `veryHard`, and 30 times as fast at `medium` on the biggest board. This was a
normal program, not WebAssembly in a browser, which is usually somewhat slower. `medium` gains so much because version 2.1.0
makes new objects for every move that it tries. Changing that would speed up the TypeScript version as well, so it is worth
comparing with that, too.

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

[`bench/`](../../bench) does this for version 2.1.0. Run `npm run dev`, and open `http://localhost:3000/bench/` in any browser.

## Version 2.1.0

Measured on 1 January 2027 in the `neon` theme, on a fast desktop computer (AMD Ryzen 7 9850X3D, Linux), in Chromium 156. Runs were
within about 6% of each other. Phones were not measured, and will be slower.

| | |
| --- | --- |
| Rules | 57,000 to 62,500 actions per second |
| Endless chain | 27,000 waves per second |
| Page busy for each frame, full board | 0.5 to 0.6 ms |
| Page busy for each frame, endless chain | 0.7 ms |
| Frames, both of these | 160 per second, which is as many as the screen shows |
| Size, compressed | 242 kB, 31 kB more for online rooms, and 13 or 29 kB for the font of a full theme |

| Slowest choice | `medium` | `hard` | `veryHard` |
| --- | --- | --- | --- |
| Classic, 11×11, six players | 2.4 ms | 43 ms | 50 ms |
| Party, 11×11, six players | 28 ms | 36 ms | 77 ms |
| Classic, 9×9 ring, three players | 0.6 ms | 1.1 ms | 29 ms |
| Party, 7×7 fold, five players | 3.1 ms | 5.4 ms | 36 ms |

Version 2.0.0 had the same rules and AI players, and was just as fast. It was 218 kB, without the icons and full themes.
