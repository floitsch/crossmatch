# Crossmatch

**[Play Crossmatch](https://crossmatch.floitsch.workers.dev/)**

A regular expression crossword on a hex grid. Each cell belongs to three lines, and every line must match its regular expression from beginning to end. The three-direction format is inspired by the 2013 MIT Mystery Hunt puzzle. [A Regular Crossword](https://nedbatchelder.com/blog/201302/a_regular_crossword)

Choose **Install** to add Crossmatch to your device. On iPhone or iPad, use Safari’s **Share → Add to Home Screen**. After an online visit, puzzles and local progress work offline. Posting times and viewing the leaderboard require a connection.

## Play locally

Run `npm run dev` and open <http://127.0.0.1:8000> to play with a local scores database. Use `npm start` to serve the game with Python 3 when you only need solo play and links. Tests use Node.js 22 or newer.

- **Daily** offers Normal and Difficult on side-length 3 boards with 19 hexes. A challenge opens at midnight in the player's local time zone. The calendar date and difficulty determine the board, so players on the same calendar date get the same puzzle. The date picker and direct links accept today and earlier dates.
- **Practice** generates Normal and Difficult boards with side lengths 3 to 6. The size-6 board opens at a larger scale on desktop. Use **Fit board** to see it all at once. The URL records the seed, size and difficulty. Progress is saved in the current browser.
- All clues sit along their lines around the board. Select a hex to highlight its three clues, or select a clue to jump to its line. Use **Zoom in** for a closer view on smaller screens. Enter letters with the on-screen keys or physical keyboard and move with the arrow keys. On a touch screen, hold or double-tap a hex to pick a letter or erase it. **Undo** (Ctrl+Z or Cmd+Z) reverses the last letter change. **Hint** shows a forced letter and the clue deductions that yielded it.
- The selected hex highlights any clue part with a fixed position. For a variable-length clue, open **Pencil marks** and select a clue part to associate it with the selected hex. The shading previews what follows from your marks. Select the same pair again to erase the mark, or clear all marks on that line.
- Time starts when you interact with a puzzle or select **Start timer**. The timer saves your active time, pauses when you leave the page or go three minutes without a puzzle action, and stops at the first correct solve. Each **Hint** that reveals a deduction counts toward your result. **High scores** lists the best times for the exact puzzle, with the hint count beside each time when available. Posting is optional, with a guest entry available. The Worker verifies the finished grid and uses the browser-reported result.
- **Share** opens a link you can copy for the current puzzle. After a timed solve, you can include your time and hint count in the link. The recipient opens their own copy of the puzzle.

## Generator and solver

```js
import { generatePuzzle, dailyPuzzle } from './generator.js';
import { createSolver } from './engine.js';

const puzzle = generatePuzzle({ size: 4, difficulty: 'normal', seed: 'example' });
const solver = createSolver(puzzle);
const entries = [];
const next = solver.analyze(entries).forced[0];
if (next) entries[next.cell] = next.letter;

const daily = dailyPuzzle('difficult'); // Today's local calendar date.
```

The puzzle contains its size, alphabet and clue strings. The solver starts with the visible alphabet for each blank hex. In each pass it computes which letters each clue supports given the current possibilities on that line. It intersects those letter sets at the crossings and repeats. A cell with one surviving letter is forced. A board that reaches all singletons by these deductions has exactly one solution, since every deduction preserves every valid completion and the completed board matches the clues.

The generator starts with a seeded target and builds a mix of character classes, alternatives, quantifiers and repeated-letter clues around it. It strengthens clues where deductions stall, then verifies the resulting puzzle by running the same solver available to players from a blank grid. Difficult generation favors longer chains of deductions and fewer immediately forced letters.

The clue compiler in `regex.js` covers uppercase literals, wildcards, character classes and ranges, alternation, noncapturing groups, quantifiers on single-character atoms, and single-character captures with numbered backreferences. It compiles each clue to fixed-length alternatives with letter sets and shared slots, allowing it to project the possible letters without enumerating whole grids. The browser also checks completed lines with JavaScript's regular expression engine.

Run `npm test` to check symbolic matching, deduction, seeded generation and daily calendar behavior.

When changing client assets, update the cache version and URLs in `sw.js` so offline pages load a consistent release.

## Deploy

Run `npm run deploy` from the project directory with an active Wrangler login or a `CLOUDFLARE_API_TOKEN` set in the environment. Apply the scores schema with `npx wrangler@4 d1 migrations apply crossmatch-scores --remote` before deploying. The asset allowlist in `.assetsignore` limits publication to the game’s HTML, CSS and JavaScript.

The GitHub Actions workflow runs the tests, provisions the `crossmatch-scores` D1 database on the first deploy, and applies migrations before deploying after each push to `main`. Save an API token with Workers Scripts and D1 edit permissions scoped to the configured account as the `CLOUDFLARE_API_TOKEN` repository secret under **Settings → Secrets and variables → Actions**. [Cloudflare setup](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
