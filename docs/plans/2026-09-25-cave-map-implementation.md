# Cave Map 100-Song Expansion Implementation Plan

> **For Codex:** Implement task-by-task with test-driven development and fresh verification.

**Goal:** Expand the game to 100 songs and replace the flat song list with an all-open, BPM-grouped cave map supporting locally persisted challenge and appreciation modes.

**Architecture:** Keep the existing single-page Vanilla HTML/CSS/JS structure. Add declarative song/cave data, a resilient versioned local progress store, and mode-aware scoring. Render the existing `.song-item` interaction contract as map nodes so prior gameplay and compatibility tests remain valid.

**Tech Stack:** Vanilla HTML5, CSS3, JavaScript, Web Audio API, Playwright browser tests, Node source-contract tests.

---

### Task 1: Specify the 100-song cave catalog

**Files:**
- Modify: `tests/regression.browser.js`
- Modify: `tests/source_contracts.js`
- Modify: `game.js`

1. Add failing browser assertions for exactly 100 songs, five cave sections, 20 songs per cave, and ascending BPM within each cave.
2. Run tests and confirm failure because the current catalog has 37 songs and no cave map.
3. Add 63 declarative song specifications and five BPM cave definitions; generate charts through the existing deterministic `compose` function.
4. Run catalog and pitch-range tests to green.

### Task 2: Render the cave route map

**Files:**
- Modify: `index.html`
- Modify: `style.css`
- Modify: `game.js`
- Test: `tests/regression.browser.js`

1. Add failing DOM/layout tests for cave headings, alternating map nodes, mode controls, and no horizontal overflow.
2. Replace the flat list renderer with a grouped cave-map renderer while keeping `.song-item[data-song]` compatibility.
3. Style a mobile-first winding mineral-gold route with readable node metadata and compact landscape behavior.
4. Run focused browser tests to green.

### Task 3: Add challenge/appreciation behavior and local records

**Files:**
- Modify: `index.html`
- Modify: `style.css`
- Modify: `game.js`
- Test: `tests/regression.browser.js`

1. Add failing tests showing challenge scores persist and appreciation sessions display no score and do not overwrite records.
2. Implement safe versioned `localStorage` load/save, selected mode persistence, and per-song best score/accuracy/play count.
3. Make scoring and result copy mode-aware; refresh map records after challenge completion.
4. Reload the page in tests and confirm records are restored.

### Task 4: Full compatibility verification and package

**Files:**
- Modify: `game.zip`

1. Run `node --check game.js`.
2. Run `node tests/source_contracts.js`.
3. Run the full Playwright regression suite.
4. Rebuild `game.zip` from `game.js`, `index.html`, `style.css`, and `assets`.
5. Inspect the archive and verify the 100-song/cave-mode code is included.
