import { DEFAULT_MATERIAL, type MaterialData, type MaterialMap } from '../materials';
import type { TextureSettings, TextureWrap } from '../texture-settings';
import type { Gltf, GltfMaterial, GltfSampler, GltfTextureInfo } from './gltf';

/** What of glTF materials has no counterpart in the materials of the editor. */
const LOST_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ['KHR_materials_anisotropy', 'anisotropy'],
  ['KHR_materials_clearcoat', 'clear coat'],
  ['KHR_materials_diffuse_transmission', 'transmission'],
  ['KHR_materials_dispersion', 'dispersion'],
  ['KHR_materials_iridescence', 'iridescence'],
  ['KHR_materials_sheen', 'sheen'],
  ['KHR_materials_specular', 'specular color'],
  ['KHR_materials_transmission', 'transmission'],
  ['KHR_materials_volume', 'thickness'],
]);

export interface ConvertedMaterial {
  material: MaterialData;
  /** What the model has that a material file cannot hold. */
  lost: string[];
}

/**
 * Turns a glTF material into one of the editor.
 * @param imagePath Gives the path of the file that a texture was saved to, or null if it could not
 * be saved.
 */
export function convertMaterial(
  source: GltfMaterial,
  imagePath: (texture: number) => string | null,
): ConvertedMaterial {
  const material: MaterialData = { ...DEFAULT_MATERIAL, tiling: [1, 1], offset: [0, 0] };
  const secondUv: MaterialMap[] = [];
  const lost = new Set<string>();
  let transform: string | null = null;

  const useMap = (map: MaterialMap, info: GltfTextureInfo | undefined): boolean => {
    const path = info && imagePath(info.index);
    if (!info || !path) return false;
    material[map] = path;
    const { offset = [0, 0], scale = [1, 1], rotation = 0 } = transformOf(info);
    if (info.texCoord === 1) secondUv.push(map);
    else if ((info.texCoord ?? 0) > 1) lost.add('more than two sets of texture coordinates');
    if (rotation !== 0) lost.add('rotated images');
    const key = JSON.stringify([offset, scale]);
    if (transform !== null && transform !== key) lost.add('tiling that differs between images');
    if (transform === null) {
      transform = key;
      const [u = 1, v = 1] = scale;
      const [x = 0, y = 0] = offset;
      material.tiling = [u, v];
      // glTF starts at the top of an image, the engine at the bottom.
      material.offset = [x, tidy(1 - v - y)];
    }
    return true;
  };

  const pbr = source.pbrMetallicRoughness ?? {};
  const specGloss = source.extensions?.['KHR_materials_pbrSpecularGlossiness'] as
    | {
        diffuseFactor?: number[];
        diffuseTexture?: GltfTextureInfo;
        glossinessFactor?: number;
        specularGlossinessTexture?: GltfTextureInfo;
      }
    | undefined;

  const [r = 1, g = 1, b = 1, a = 1] =
    (specGloss ? specGloss.diffuseFactor : pbr.baseColorFactor) ?? [];
  material.color = [toSrgb(r), toSrgb(g), toSrgb(b)];
  useMap('colorMap', specGloss ? specGloss.diffuseTexture : pbr.baseColorTexture);

  if (specGloss) {
    lost.add('specular color');
    material.gloss = specGloss.glossinessFactor ?? 1;
    if (useMap('glossMap', specGloss.specularGlossinessTexture)) material.glossChannel = 'a';
  } else {
    const roughness = pbr.roughnessFactor ?? 1;
    material.metalness = pbr.metallicFactor ?? 1;
    if (useMap('metalnessMap', pbr.metallicRoughnessTexture)) {
      material.metalnessChannel = 'b';
      useMap('glossMap', pbr.metallicRoughnessTexture);
      material.glossChannel = 'g';
      material.glossInvert = true;
      material.gloss = roughness;
    } else {
      material.gloss = tidy(1 - roughness);
    }
  }

  useMap('normalMap', source.normalTexture);
  if (material.normalMap) material.normalStrength = Math.abs(source.normalTexture?.scale ?? 1);
  useMap('occlusionMap', source.occlusionTexture);

  const [er = 0, eg = 0, eb = 0] = source.emissiveFactor ?? [];
  material.emissive = [toSrgb(er), toSrgb(eg), toSrgb(eb)];
  useMap('emissiveMap', source.emissiveTexture);
  const strength = source.extensions?.['KHR_materials_emissive_strength'] as
    { emissiveStrength?: number } | undefined;
  material.emissiveIntensity = strength?.emissiveStrength ?? 1;

  if (source.alphaMode === 'MASK' || source.alphaMode === 'BLEND') {
    material.opacity = a;
    material.opacityMap = material.colorMap;
    if (secondUv.includes('colorMap')) secondUv.push('opacityMap');
    if (source.alphaMode === 'MASK') material.alphaTest = source.alphaCutoff ?? 0.5;
    else material.blend = 'alpha';
  }
  material.twoSided = source.doubleSided ?? false;
  material.unlit = source.extensions?.['KHR_materials_unlit'] !== undefined;
  material.secondUv = secondUv;
  for (const extension of Object.keys(source.extensions ?? {})) {
    const name = LOST_EXTENSIONS.get(extension);
    if (name) lost.add(name);
  }
  return { material, lost: [...lost] };
}

function transformOf(info: GltfTextureInfo): {
  offset?: number[];
  scale?: number[];
  rotation?: number;
} {
  return info.extensions?.KHR_texture_transform ?? {};
}

/** The images of a glTF that hold colors. The others hold data, such as normals. */
export function colorTextures({ materials = [] }: Gltf): Set<number> {
  const infos = materials.flatMap((material) => [
    material.pbrMetallicRoughness?.baseColorTexture,
    material.emissiveTexture,
    (
      material.extensions?.['KHR_materials_pbrSpecularGlossiness'] as
        { diffuseTexture?: GltfTextureInfo } | undefined
    )?.diffuseTexture,
  ]);
  return new Set(infos.flatMap((info) => (info ? [info.index] : [])));
}

/** The settings of an image that a glTF sampler stands for. */
export function samplerSettings(sampler: GltfSampler | undefined): Partial<TextureSettings> {
  const { minFilter = 9987, magFilter = 9729, wrapS = 10497, wrapT = 10497 } = sampler ?? {};
  const isNearest = magFilter === 9728;
  return {
    filter: isNearest ? 'nearest' : minFilter >= 9986 ? 'trilinear' : 'bilinear',
    mipmaps: minFilter >= 9984,
    wrapU: wrapMode(wrapS),
    wrapV: wrapMode(wrapT),
  };
}

function wrapMode(value: number): TextureWrap {
  if (value === 33071) return 'clamp';
  return value === 33648 ? 'mirror' : 'repeat';
}

/** From the linear colors of glTF to those of a color picker. */
function toSrgb(value: number): number {
  const c = Math.min(Math.max(value, 0), 1);
  return tidy(c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
}

/** Rounds off the noise of calculating with fractions. */
function tidy(value: number): number {
  return Number(value.toFixed(6)) + 0;
}
