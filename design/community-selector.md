# Community selector — issue #60

## Scope and handoff

The Community door opens a local cinematic selector, not a gameplay level. The
selector previews a published layout as a miniature 3D board. Arrow navigation
changes the selected preview; Jump enters the real puzzle using the ordinary
world builder and teleport transition. Random selects and previews a random
published level across the entire catalog, not just the current page.

The first page is the 10 levels with the most likes (ties: fewer dislikes,
newer publication, then ID). Search matches the level name, author, or exact
published ID/share code; the result list is paginated. A signed-in player's vote is a
single absolute value (like, dislike, or neutral), with a second tap toggling
the same vote off. A failed storage write does not change the live tally.
Community plays never count toward the official-level leaderboard.

## Public catalog vs. private editor

Issue #59 owns creating, verifying a solve, and publishing a custom level.
The existing player-scoped `levels` storage remains private; saving a draft
does **not** expose it in the community catalog.

The editor publication handler in `src/server/publication.ts` replays the submitted
playtest for the exact layout and calls `publishVerifiedCommunityLevel(record)`
from `src/server/community.ts`. A successful write updates the live catalog immediately.
The record is defined in `src/shared/community.ts`:

- `id`: unique public revision ID (1–80 letters, digits, underscore, hyphen)
- `owner`: authenticated creator wallet
- `name`, `author`: safe display names
- `code`: valid SM1 layout, at most 31 × 31
- `publishedAt`: positive UTC timestamp in milliseconds

An existing public ID cannot be overwritten with a different owner/name/code.
Use a new ID when publishing a different layout/revision. The editor can request publication only with a verifiable playtest transcript;
private draft saves never publish.

The catalog stores immutable levels under `community-v1-level-<id>` and one
vote record per wallet/level under `community-v1-vote-<id>:<wallet>`. Catalog
requests send at most ten summaries (no codes); the selected level is fetched
separately. Writes are serialized, persisted before acknowledgement, and
the catalog merges timestamped records on refresh, so independent votes do
not overwrite each other.

## Preview and camera ownership

The temporary display lives in an enclosed ice observatory above the actual
level area (within the existing 8 × 8 parcel footprint). It has an opaque
floor, ceiling and walls, the game's cave wall modules, crystal formations and
an illuminated stone dais. It has no colliders, triggers, gameplay timers or
score changes.

Small puzzles reuse the game models; larger puzzles use primitive previews and
floor-run merging. When browsing, the board remains in view while the server
responds: the dais runes accelerate, compatible pieces glide and lift into
their new positions in a directional wave, removed pieces sink, and new pieces
rise into place. Jump is available when the reassembly is complete. A bounded
number of animated pieces and batched entity creation limit the mobile cost.

The selector reserves the native HUD's upper-left corner, groups its three
header actions together, and includes pagination in the information card to
avoid overlap. On leave, the chamber, preview entities and camera are removed,
native mobile controls and avatar visibility are restored, and the normal
portal fade handles teleport.

## Verification

```sh
node tools/run.mjs tools/check-community.ts
npm run build
python3 tools/community-ui-sprites.py --check
```

To populate **local SDK preview storage only**, with the preview stopped:

```sh
node tools/run.mjs tools/seed-community-preview.ts --seed
```

This creates 12 clearly marked example levels and sample votes as
`preview-community-*`, without contacting production or replacing existing
player progress. Remove only those fixture levels and their votes with:

```sh
node tools/run.mjs tools/seed-community-preview.ts --clear
```

Desktop/mobile playtest checklist:
- Enter the Community door, confirm the cinematic camera and top ten.
- Cycle both ways, inspect miniature geometry and transitions.
- Search by creator/name/ID, empty results, clear search, page navigation.
- Like, repeat to undo, dislike, reconnect and confirm the persisted vote.
- Jump and Random into the selected/random puzzle; solve/restart and return.
- Leave selector for the lobby; verify camera, joystick, avatar, NPC dialogue.
- Test all three languages and the empty/unavailable catalog states.

The public catalog will remain empty in production until issue #59 publishes
verified community levels. No demo fixtures are shipped by the runtime.
