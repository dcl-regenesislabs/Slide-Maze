import { Material, MaterialTransparencyMode } from '@dcl/sdk/ecs'
import { Color3, Color4 } from '@dcl/sdk/math'
import { mobile } from '../hud/platform'

// Desktop can render unlit PNGs as opaque even with alphaTest set. Explicitly
// select cutout rendering and reuse the artwork for emission in the dark lobby.
export function lobbyCutout(src: string, alphaTest: number) {
  const texture = Material.Texture.Common({ src })
  if (mobile()) {
    return { material: { $case: 'unlit' as const, unlit: { texture, diffuseColor: Color4.White(), alphaTest, castShadows: false } } }
  }
  return {
    material: {
      $case: 'pbr' as const,
      pbr: {
        texture,
        transparencyMode: MaterialTransparencyMode.MTM_ALPHA_TEST,
        alphaTest,
        albedoColor: Color4.White(),
        emissiveTexture: texture,
        emissiveColor: Color3.White(),
        emissiveIntensity: 1,
        metallic: 0,
        roughness: 1,
        castShadows: false
      }
    }
  }
}
