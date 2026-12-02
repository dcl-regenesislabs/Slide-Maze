# NPC portraits

The dialogue faces (`assets/images/npcs/juno.png`, `kade.png`, `bram.png`) are head shots rendered from the NPC GLBs, so they
always match the in-game characters.

1. Render the head with headless Blender (Mixamo rig, orthographic camera on the head bone, transparent background):

   ```bash
   /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/npc-portrait.py -- assets/models/NPCS/Explorer.glb /tmp/Explorer.png 1.75 0 0.12
   ```

   Arguments after the output path: zoom (1.75), camera yaw in degrees (0 = straight on), camera drop as a fraction of head height (0.12).
2. Composite it on a navy gradient (#0e1e4e to #1e428c, so pale hoods stand out on the blue panel) and mask it to a circle, 512 x 512.
3. Point `portrait` in `src/game/npcData.ts` at the file.

Used with: Explorer.glb = Juno, Rival.glb = Kade, Mason.glb = Bram. If a model changes (new hood, new face), render again.
