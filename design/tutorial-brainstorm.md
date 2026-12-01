# Slide Maze: tutorial and onboarding brainstorm

Status: brainstorm for the team, nothing built yet. Written 2026-11-04 from a read of the current build. Launch target is the week of 2026-12-07, 15 levels.

The goal is simple: a brand-new player who has never seen the game should be pushing their first block within about 20 seconds, understand "it slides until something stops it" within a minute, and never feel lost when a new tile type shows up.

---

## 1. Where we are today

What a new player gets right now:

- They spawn in the lobby with a **PLAY** button, a level-select terminal and a "Leaderboard coming soon" board. No explanation of anything.
- PLAY loads level 1 ("First Slide"). The level itself is a good teacher (one block, one plate, two pushes), but nothing tells the player that **walking into a block pushes it**, that **it keeps sliding**, or that **the plate must be covered to open the door**.
- Help available: an **Options > Hint** button that shows a 7-second text banner, plus Restart. Players have to know to look for it.
- Existing feedback we can build on: a toast banner, an "Exit unlocked! Head for the door" banner, particles (trail, stop burst, plate-on, confetti, wind streak, hole burst), sound effects (slide, stop, snow, plate, arrow, wind), a shoulder-push emote with input lock, glowing blocks.
- Mechanics introduced by level order: slide + plate (1), static cubes (2), holes (3), multiple plates (4), snow (11), arrows (12), fans/wind statues (13), fillable pit (14). Steps (`#`) you can climb are present from level 1 but never explained.

Biggest gaps, in order of pain:

1. Nobody explains the **core verb** (walk into block = push, and it slides).
2. Nobody explains the **goal** (plates, then door). The door is easy to miss at the edge of the level.
3. **Failure is silent**: a block lost in a hole resets the level with no "here is what happened".
4. **New tiles arrive cold** at levels 11 to 14. Only the level design teaches them.
5. **Mobile players** get no controls hint at all.
6. Hint is passive and generic.
7. The in-game **level editor** has no onboarding.

---

## 2. Principles

- **Teach by doing, not by reading.** One idea per moment, a few words max, then get out of the way.
- **In-world before HUD.** Highlights, arrows, glow and animation in the 3D scene beat text banners. The camera is far away and phones are small, so big readable shapes win.
- **The first levels are the tutorial.** Don't add a separate tutorial level. Layer light guidance on levels 1 to 3, and keep every later level clean.
- **Be skippable and replayable.** Veterans must be able to ignore everything, and anyone should be able to bring it back from Options.
- **Show help when the player is stuck, not on a timer.** Idle, repeated restarts and wrong-direction pushes are the triggers.
- **Stay in the art direction.** Cool cyan for helpers and glow, warm orange only for movables and interactables, no readable runes (see `gemini-style.md`).
- **Works on mobile first.** Every cue must read on a phone screen with a thumb joystick.

---

## 3. Layer 1: the lobby and the first 30 seconds

Idea: make the lobby the "welcome mat" instead of an empty room.

- **Title moment.** Short camera drift or an animated reveal of the SLIDE MAZE title with ice particles. Plays once, never blocks input for more than a couple of seconds.
- **A guide character or object.** Options to discuss: a small ice spirit, a statue, or just a floating glowing orb that talks in short lines and then follows the player a few steps. A guide gives us a place to put tips without more banners. If art budget is tight, the **wind statue** from the concept art could double as the mascot.
- **Controls card (first visit only).** Desktop: WASD to move, walk into a block to push. Mobile: joystick to move, walk into a block to push. Shown as a small card near PLAY with a "Got it" button. Platform is already detected in `src/hud/platform.ts`.
- **A tiny practice pad in the lobby.** A 3x3 patch with one loose block and one plate so players can try pushing before PLAY. If they push it on the plate, a satisfying "plate on" chime and confetti, then a glowing arrow toward PLAY. Low commitment, great first-10-seconds hook. Could replace the text controls card entirely.
- **PLAY button pulse** until pressed for the first time. Gentle bounce or glow.
- **Level terminal** gets a short "Pick a level" glow so players learn it is clickable.

Open question: do we want the practice pad (extra art/logic) or put all teaching into level 1 (cheaper)? See priorities in section 10.

---

## 4. Layer 2: guided levels 1 to 3

Light coach marks that appear in sequence, driven by what the player actually does. Each step has a **trigger** to appear, a **cue**, and a **completion condition** that dismisses it.

### Level 1, "First Slide" (the core verb, about 20 seconds)

| Step | Trigger | Cue | Done when |
|---|---|---|---|
| 1. Meet the block | Level loads | Pulsing orange outline on the block. Text: "Walk into the block to push it" | Player pushes it once |
| 2. It slides | Block starts moving | Slow motion or a brief ice-trail emphasis, text: "It keeps sliding until something stops it" | Block stops |
| 3. Goal | Block stops | Plate pulses amber, short beam of light pointing at it. Text: "Park a block on the plate" | Plate covered |
| 4. The door | Plate covered / exit unlocks | Camera nudge or arrow toward the door, door runes brighten. Text: "Exit unlocked, walk through" | Level complete |

Extras for level 1:

- A **ghost preview** of the push direction when the player is adjacent to the block: faint arrow along the slide line ending at where the block would stop. This is the single most powerful teaching tool for the sliding rule. It could stay on for levels 1 to 3 only, then fade out so advanced levels remain a puzzle.
- Show the **step ledge** (`#`) as climbable the first time the player bumps into it ("You can climb onto the low steps"). Alternatively add a sacrificial first-level layout that forces a step climb.

### Level 2, "Stoppers"

- Cue the static cubes: brief cyan outline, text "Cubes stop sliding blocks".
- Optional: ghost preview now shows the block stopping against the cube.

### Level 3, "Mind the Gap"

- Cue the holes: brief red-tinged edge glow and text "Holes swallow blocks". Show the *consequence* once: if the player loses a block, play a clear "oops" moment (see section 7).

After level 3 the guidance is off by default. The ghost preview and coach marks never return except through Hint.

---

## 5. Layer 3: new-mechanic introductions

Each new tile gets a **mini introduction moment**: a one-time spotlight when the level loads (or when the player first gets close), then it's up to the level design. The patterns are the same each time so the team builds one system and reuses it.

Pattern: **spotlight the new tile** (camera nudge or glow ring), **one-line label** (billboard text in the 3D world, not HUD), and optional **auto-demo** (a block slides through it once on its own, at level start).

| Mechanic | Intro level | One-liner | Auto-demo idea | Common confusion to cover |
|---|---|---|---|---|
| Two plates | 4 | "Cover every plate at once" | Door shows a counter (0/2) | Players stop after the first plate |
| Snow | 11 | "Snow stops a sliding block" | Demo block slides onto snow and halts with a puff | Looks like ice at a glance |
| Arrows | 12 | "Arrows turn a block" | Demo block bends along an arrow | Direction of the turn |
| Fans / wind statues | 13 | "Wind pushes blocks along its lane" | Wind streak lights up the 3 tile lane | Lane length and what stops it |
| Fillable pit | 14 | "A pit swallows one block and becomes floor" | Demo block fills a pit, the floor seals | Players think the block is lost forever |
| Steps (`#`) | 1 | "Climb the low steps" | See level 1 | Blocks stop at steps but players don't |
| Wall (`W`) | later levels | "Walls block you too" | None | Players try to climb |

Door counter and plate-progress feedback is worth building even without a tutorial, because it reinforces the goal on every level (a small "2 / 3 plates" pill in the top bar, or glowing rune ring on the door that fills in).

Possible add-on: a **mechanics codex** reachable from Options. A grid of tile icons with a looping 3-second animation each. Unlocks as you meet the tile. Doubles as a reference for the level editor.

---

## 6. Layer 4: help systems during play

Replace the passive 7-second text hint with something smarter:

- **Idle nudge.** After ~20 seconds without a push (adjustable), the Hint button pulses. After ~40 seconds, a tiny hint appears on its own, only on levels with guidance.
- **Tiered hints.** Tier 1: highlight the block to move first. Tier 2: show the direction. Tier 3: replay the solver's next push as a ghost. The solver (`src/game/solver.ts`) already knows a solution, so hints can be exact instead of generic.
- **Repeated reset detection.** Restart three times in a row or lose two blocks: offer "Want a hint?" with one tap.
- **Stuck state detection.** If a level has become unsolvable (a block pushed into a corner or lost), say so: "That block is stuck, restart?" with a one-tap Restart. This saves players from grinding on a dead level.
- **Undo.** Not strictly tutorial, but a one-step or multi-step undo changes how scary exploration feels and cuts the "silent failure" pain. Worth raising with the design team.
- **Hint cost.** Decide whether hints affect the score or the leaderboard (leaning no for tutorial levels, optional for later ones).

---

## 7. Failure and success moments (the juice)

Tutorial value hides here: every state change should be loud enough that a player understands what just happened.

Failure:

- **Block falls into a hole:** slow tumble animation, a clear "thunk" far below, brief screen shake or camera dip, then a gentle level reset with text "That block fell. Try again". Currently the level silently resets.
- **Player falls:** same, shorter.
- **Soft fail on first occurrence:** the first time, freeze for a beat and highlight the hole the block fell into.

Success:

- **Plate covered:** already has a particle and a sound. Add a ring pulse on the door ("something happened over there").
- **Door unlocks:** door runes flare cyan, a brief light beam at the door, optional tiny camera nudge. Players currently have to find the door themselves.
- **Level complete:** confetti and the complete panel already exist. Consider a "perfect solve" star if the move count matches the solver's best.
- **First-ever level complete:** small celebration, then "Next level" glows.

Smaller touches:

- Button press animations, sound on every tutorial step done, and a soft "ding" when a coach mark advances.
- Idle character animation (look at the block, point at the door) if we add a guide.

---

## 8. Level select and progression

- **First open of the terminal:** brief highlight on level 1 and a lock icon explanation on the rest ("Finish a level to unlock the next one"). `DEV_UNLOCK_ALL` is still on, so remember to turn it off for launch before testing this.
- **Progress feedback:** stars or checkmarks per level (the menu already shows a sub-label with progress).
- **"Continue" button** in the lobby after the first session: PLAY becomes "CONTINUE LEVEL N".
- **Reward for finishing the tutorial stretch** (levels 1 to 5): a small cosmetic, banner or a visual unlock in the lobby. Keep it light.

---

## 9. Editor tutorial

The in-game editor is powerful and has no onboarding. Ideas:

- A short, skippable **first-open walkthrough**: pick a tool, place a tile, place a block, place a plate, place the exit, press Test. Highlight each button in turn.
- A **"validate" checklist** in the panel ("has start", "has plate", "has exit", "is solvable") so the next step is always obvious. The solver already exists.
- **Starter templates** (empty room, one-block puzzle) so players don't begin from a blank grid.
- **Tooltip on hover** for each tile in the palette using the codex icons.
- The level code share flow already has a Copy button; add a one-line explanation of what the code is for.

Editor onboarding is lower priority than the main game tutorial but matters for the "My levels / submissions / voting" plans.

---

## 10. Suggested priorities

**P0 (do before launch):**

1. Controls card for desktop and mobile, shown once.
2. Level 1 coach marks (4 steps above) and the ghost push preview for levels 1 to 3.
3. Door unlock cue (rune flare, ring pulse) and plate progress counter.
4. Hole failure feedback instead of a silent reset.
5. New-tile intro labels for snow, arrows, fans and pit (text + highlight, auto-demo can wait).

**P1 (should have):**

6. Smarter hints driven by the solver; idle nudge on the Hint button.
7. Stuck-state detection with one-tap Restart.
8. "How to play" replay and the mechanics codex.
9. Lobby practice pad and a pulsing PLAY button.
10. Continue button and first-time level-select highlight.

**P2 (nice to have):**

11. Guide character or mascot with idle animations.
12. Title reveal camera move.
13. Auto-demo blocks for every new mechanic.
14. Editor walkthrough and templates.
15. Perfect-solve stars.

---

## 11. Technical notes for the team

Things already in the project that help (verify before relying on them, the code moves fast):

- `src/hud/hud.tsx` has the banner/toast/hint components and `session.hintText` / `session.toastText` fields, which are the easiest place to attach coach marks.
- `src/game/fx.ts` has the particle helpers (trail, stop burst, plate-on, confetti, wind streak, hole burst) to reuse for demos.
- `src/game/sfx.ts` has `playSfx` and the sound-panel volumes. Tutorial sounds should respect them.
- `src/game/solver.ts` can produce a solution to power tiered hints and the ghost preview.
- `src/game/lobby.ts` is greybox, so lobby tutorial pieces should be kept modular for when the final art lands.
- `src/hud/platform.ts` detects mobile for the controls card text.
- In-world labels use `TextShape` with a billboard, as in the lobby. Good for "Snow stops blocks" style captions.
- Decentraland has `VirtualCamera` and `InputModifier` for short cutscenes and freezing the player. Check the camera-control and advanced-input skills before designing a flyover, and keep any lock short.
- **Persisting "tutorial seen" flags.** The headless server already stores per-player data for "My levels" (`src/game/levelStore.ts`, `src/server/server.ts`). A `tutorialSeen` record can go there so returning players are never nagged. Fall back to a session-only flag if the server is unavailable.
- Keep tutorial text in one data file (step id, trigger, text, target) so a non-programmer can tune wording and the localisation story stays simple.
- Don't hand-edit `main.composite`. Everything should be spawned at runtime like the level entities.

---

## 12. Open questions for the team

1. Do we want a **guide character**, or is a purely environmental tutorial enough?
2. **Practice pad in the lobby** or all teaching in level 1?
3. Do hints and undo affect the leaderboard score?
4. Should tutorial steps ever **pause the timer** on levels 1 to 3?
5. Is a short **camera flyover** worth the risk of motion sickness and the DCL camera constraints?
6. How much **text** is acceptable? Suggested budget: under 8 words per cue, and nothing wider than a phone screen.
7. What do we **measure**? Suggested playtest metrics: time to first push, time to finish level 1, number of restarts per level for levels 1 to 4, how many players open Hint, where players quit. Run the first test with someone who has never seen the game, ideally on a phone.
8. Does the exit door get a visual overhaul so players can find it on their own (glow, beacon, arrow overlay)?

---

## 13. Asset and art needs

- Highlight outline or shader style for blocks and tiles (orange for movables, cyan for helpers).
- Ghost arrow / path preview mesh (thin cyan arrow with a landing marker).
- Door rune flare animation and beam.
- Plate progress counter graphic for the door.
- Tile icons (about 12) for the codex and the editor palette.
- Guide character model and idle animations (if approved).
- A handful of short sounds: coach mark advance, hint ding, hole fall, door unlock.
