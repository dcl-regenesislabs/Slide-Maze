// Budget the actual tile + prop GLBs, leaving substantial headroom for the
// lobby, cave, doors, render effects and mobile collider/draw-call limits.
export const MAX_LEVEL_TRIANGLES = 220_000
export const MAX_LEVEL_MODELS = 1150
const floor = 44
const props:Record<string,number> = {
  B:620, S:256, W:256, P:126, N:60,
  '^':253, '>':253, v:253, '<':253,
  u:844, r:844, d:844, l:844
}
export function levelBudget(rows:readonly string[]) {
  let triangles=0, models=0
  for(const row of rows)for(const cell of row){
    if(cell==='O')continue
    triangles+=cell==='F'?38:floor
    models++
    const prop=props[cell]
    if(prop){triangles+=prop;models++}
  }
  return {triangles,models,ok:triangles<=MAX_LEVEL_TRIANGLES&&models<=MAX_LEVEL_MODELS}
}
