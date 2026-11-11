# Authentic Caves Remaster Implementation Plan

**Goal:** Rebuild song selection around five verified Mogao caves, unify the interface in ochre-gold, improve guqin audio, add optional instrument gestures and dynamic cave imagery, lock challenge BPM, and add a next-song result action under 10MB.

**Architecture:** Preserve the Vanilla HTML/CSS/JS game and 100-song catalog. Replace the vertical five-cave stream with one active cave panel selected through a horizontal tab rail; keep each cave's 20 songs in a straight left-aligned list. Attach historical facts and fictional game framing as separate fields, then derive gameplay scenery, song order, and progress display from the active cave.

**Tech Stack:** Vanilla HTML5, CSS3, JavaScript, Web Audio API, localStorage, Playwright, transparent WebP assets.

---

## Task 1: Horizontal authentic cave selector

1. Write failing tests for five horizontal cave tabs, a single visible cave, straight left-aligned rows, verified cave IDs 257/285/220/112/156, historical/game-copy separation, and one shared ochre color.
2. Replace current cave metadata with verified periods, subjects, source links and explicit adaptation labels.
3. Render tabs, previous/next cave controls and one active cave panel; preserve all-open access and 20 songs per cave.
4. Verify mobile and landscape layouts have no horizontal overflow.

## Task 2: Mode rules and result flow

1. Write failing tests proving challenge mode cannot open or change BPM and appreciation mode can.
2. Add an in-game locked-BPM state and explanatory text for challenge mode.
3. Add a `下一首` button to results and a deterministic cross-cave 100-song play order.
4. Verify local challenge records and appreciation no-score behavior still pass.

## Task 3: Clean guqin synthesis and optional techniques

1. Write failing structural/audio tests requiring guqin to avoid random-noise Karplus–Strong buffers and compensate for scheduled polyphony.
2. Replace guqin with a clean modal oscillator string voice, gentle filtering and overlap-aware gain.
3. Add a rechargeable technique pad with touch gestures and keyboard fallback: plucked-string swipe, guqin hold-drag, wind hold and fangxiang double-tap.
4. Award optional technique points only in challenge mode; appreciation mode receives sound and visuals without score.

## Task 4: Cave-specific lightweight scenes

1. Generate four restrained, transparent, ochre mural cutouts: nine-colored deer, celestial musicians, lamp-wheel ensemble, and Zhang Yichao procession; reuse the existing reverse-pipa apsara for Cave 112.
2. Convert assets to compressed WebP and switch scenery by the current song's cave.
3. Add cave-specific CSS motifs without new runtime dependencies.
4. Verify every asset exists and the complete `game.zip` is below 10MB.

## Task 5: Final verification and package

1. Run JavaScript syntax and source-contract checks.
2. Run all Playwright regression and visual-layout checks.
3. Rebuild `game.zip`, inspect archive content and measure size.
