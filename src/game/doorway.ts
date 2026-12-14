import type { Vector3 } from '@dcl/sdk/math'

// Measure the player's feet in the door's frame. Include the full passage up
// to the back wall so a fast approach cannot skip a narrow trigger volume.
export function inDoorway(
  player: Vector3, origin: Vector3, direction: Pick<Vector3, 'x' | 'z'>,
  near: number, far: number, halfWidth: number
): boolean {
  const height = player.y - origin.y
  if (height < -0.5 || height > 3) return false
  const x = player.x - origin.x
  const z = player.z - origin.z
  const depth = x * direction.x + z * direction.z
  const across = x * direction.z - z * direction.x
  return depth >= near && depth <= far && Math.abs(across) <= halfWidth
}
