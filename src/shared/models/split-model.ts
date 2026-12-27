import { MATERIAL_FILE_EXTENSION, materialToJson } from '../materials';
import { PREFAB_FILE_EXTENSION } from '../project';
import { updateTextureSettings, type TextureSettingsByPath } from '../texture-settings';
import { toFileName, uniqueName } from './file-names';
import {
  GlbWriter,
  ModelError,
  bufferViewBytes,
  type Gltf,
  type GltfAnimation,
  type GltfNode,
  type Model,
} from './gltf';
import { ANIM_FILE_EXTENSION, MESH_FILE_EXTENSION } from './model-files';
import { convertMaterial, samplerSettings } from './model-materials';
import { transformOfNode, type NodeTransform } from './node-transform';

/** A file that a model is split into. */
export interface ModelFile {
  /** Below `public`. */
  path: string;
  contents: Uint8Array | string;
  /**
   * The name that the file gets in an empty folder. It comes from the name of the part in the model,
   * so it tells which part it is when the model is split again.
   */
  key: string;
  /** For a mesh, the names of the materials of its slots, in the order of the file. */
  slots?: string[];
}

/** What a model was split into before, to keep what objects and files refer to. */
export interface PreviousSplit {
  /** See {@link SplitModel.rootNode}. */
  rootNode: string | null;
  /** The slots of the meshes, by the key of their file. */
  slots: ReadonlyMap<string, readonly string[]>;
}

export interface SplitModel {
  files: ModelFile[];
  /** The settings of the images, by their path below `public`. */
  textures: TextureSettingsByPath;
  /** The prefab with the objects of the model. Null if it has nothing that can be seen. */
  prefab: string | null;
  /** The name of the node that is the root of the prefab. Null if there is an object around all. */
  rootNode: string | null;
  /** What of the model could not be kept, for the user. */
  warnings: string[];
}

export interface SplitOptions {
  /** The name of the model, which its prefab gets. */
  name: string;
  /** The folder that the files go into, below `public`. */
  folder: string;
  /** Makes the id of an object. */
  createId: () => string;
  /** Set if the model was split before. */
  previous?: PreviousSplit;
}

/** What a model may ask for. Anything else that it cannot do without is refused. */
const KNOWN_EXTENSIONS =
  /^(?:KHR_(?:materials|lights|texture_transform|mesh_quantization)|EXT_texture_(?:webp|avif))/;

const COMPRESSION_NAMES: ReadonlyMap<string, string> = new Map([
  ['KHR_draco_mesh_compression', 'Draco mesh compression'],
  ['EXT_meshopt_compression', 'Meshopt compression'],
  ['KHR_meshopt_compression', 'Meshopt compression'],
  ['KHR_texture_basisu', 'Basis texture compression'],
]);

const IMAGE_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/avif', 'avif'],
]);

interface WrittenMesh {
  path: string;
  /** For each slot, which primitive of the mesh in the model it is. */
  order: number[];
}

/** A node of the model, as the object it becomes. */
interface ModelObject {
  id: string;
  name: string;
  parent: ModelObject | null;
  children: ModelObject[];
  /** Null for the object around several nodes. */
  node: number | null;
  transform: NodeTransform;
}

/**
 * Splits a model into a file for each mesh, material, image and animation clip, and a prefab that
 * puts them together.
 */
export function splitModel(model: Model, options: SplitOptions): SplitModel {
  return new ModelSplitter(model, options).split();
}

class ModelSplitter {
  private readonly json: Gltf;
  private readonly files: ModelFile[] = [];
  /** Names of files in use, in lower case, since some systems do not tell them apart. */
  private readonly fileNames = new Set<string>();
  private readonly warnings = new Set<string>();
  private textures: TextureSettingsByPath = {};
  private readonly objects = new Map<number, ModelObject>();
  private readonly imagePaths = new Map<number, string | null>();
  private readonly meshes = new Map<string, WrittenMesh>();
  private rootNode: string | null = null;

  constructor(
    private readonly model: Model,
    private readonly options: SplitOptions,
  ) {
    this.json = model.json;
  }

  split(): SplitModel {
    this.checkExtensions();
    const root = this.buildObjects();
    const materials = this.writeMaterials();
    const clips = (this.json.animations ?? []).flatMap((animation, i) =>
      this.writeClip(animation, i),
    );
    const components = new Map<ModelObject, object[]>();
    for (const object of this.objects.values()) {
      const renderer = this.meshRenderer(object, materials);
      if (renderer) components.set(object, [renderer]);
    }
    const hasMeshes = components.size > 0;
    if (!hasMeshes && clips.length === 0) throw new ModelError('There is nothing in it.');
    if (hasMeshes && clips.length > 0) {
      const anim = { type: 'anim', clip: firstClip(clips) };
      components.set(root, [...(components.get(root) ?? []), anim]);
    }
    const prefab = hasMeshes ? this.writePrefab(root, components) : null;
    return {
      files: this.files,
      textures: this.textures,
      prefab,
      rootNode: this.rootNode,
      warnings: [...this.warnings],
    };
  }

  private checkExtensions(): void {
    for (const extension of this.json.extensionsRequired ?? []) {
      if (KNOWN_EXTENSIONS.test(extension)) continue;
      const name = COMPRESSION_NAMES.get(extension);
      throw new ModelError(
        name
          ? `It uses ${name}, which cannot be read yet. Export it without.`
          : `It needs ${extension}, which is not supported.`,
      );
    }
  }

  // --- Objects ---------------------------------------------------------------------------

  /** Makes an object of each node in the scene, below one that stands for the whole model. */
  private buildObjects(): ModelObject {
    const { nodes = [], scenes } = this.json;
    const children = new Set(nodes.flatMap((node) => node.children ?? []));
    const top =
      scenes?.[this.json.scene ?? 0]?.nodes ?? [...nodes.keys()].filter((i) => !children.has(i));

    const root = this.createObject(null, null);
    for (const node of top) this.addNode(node, root);
    if (this.options.previous) return this.keepRoot(root, this.options.previous.rootNode);
    this.nameObjects(root);

    // A model that is one object does not need another one around it. But the position of a prefab
    // is where it was placed, so it cannot be one that the model or a clip gives it.
    const [only] = root.children;
    if (root.children.length === 1 && only && this.canBeRoot(only)) {
      this.rootNode = this.nodeNameOf(only);
      only.parent = null;
      only.name = this.options.name;
      return only;
    }
    return root;
  }

  /**
   * Keeps the object at the top that the prefab had before, as scripts and changes of placed objects
   * are on it. So a model that was a single object gets new ones inside of that, if it can.
   * @param rootNode See {@link SplitModel.rootNode}.
   */
  private keepRoot(root: ModelObject, rootNode: string | null): ModelObject {
    const { children } = root;
    const isAlone = children.length === 1;
    const named = children.find((object) => this.nodeNameOf(object) === rootNode);
    const main = rootNode === null ? undefined : (named ?? (isAlone ? children[0] : undefined));
    // What is inside of an object is scaled with it, and the others were not.
    const isScaled = main?.transform.scale.some((n) => n !== 1) ?? false;
    if (!main || !this.canBeRoot(main) || (isScaled && !isAlone)) {
      this.nameObjects(root);
      return root;
    }
    this.rootNode = this.nodeNameOf(main);
    main.parent = null;
    main.name = this.options.name;
    for (const object of children) {
      if (object === main) continue;
      object.parent = main;
      main.children.push(object);
    }
    this.nameObjects(main);
    return main;
  }

  /** The name of the node of an object in the model, before it is made unique. */
  private nodeNameOf({ node }: ModelObject): string {
    return this.nodeName(node === null ? undefined : this.json.nodes?.[node]);
  }

  private createObject(node: number | null, parent: ModelObject | null): ModelObject {
    const source = node === null ? undefined : this.json.nodes?.[node];
    const transform = transformOfNode(source ?? {});
    const name = node === null ? this.options.name : this.nodeName(source);
    return { id: this.options.createId(), name, parent, children: [], node, transform };
  }

  private nodeName(node: GltfNode | undefined): string {
    const mesh = node?.mesh === undefined ? undefined : this.json.meshes?.[node.mesh];
    return node?.name?.trim() || mesh?.name?.trim() || 'Object';
  }

  private addNode(index: number, parent: ModelObject): void {
    const node = this.json.nodes?.[index];
    if (!node) throw new ModelError('It is damaged: one of its objects is missing.');
    if (this.objects.has(index)) throw new ModelError('It is damaged: an object is in itself.');
    const object = this.createObject(index, parent);
    this.objects.set(index, object);
    parent.children.push(object);
    for (const child of node.children ?? []) this.addNode(child, object);
  }

  /**
   * Gives objects names that tell them apart: from those next to them for clips, which find objects
   * by their path, and from all others for bones, which meshes find by only their name.
   */
  private nameObjects(root: ModelObject): void {
    const bones = new Set((this.json.skins ?? []).flatMap((skin) => skin.joints));
    const isBone = ({ node }: ModelObject): boolean => node !== null && bones.has(node);
    const taken = new Set<string>([root.name]);
    for (const object of this.objects.values()) {
      if (isBone(object)) object.name = uniqueName(object.name, taken);
    }
    const visit = (parent: ModelObject): void => {
      const siblings = new Set(parent.children.filter(isBone).map((object) => object.name));
      for (const object of parent.children) {
        // A bone with the same name elsewhere would otherwise be mixed up with this object.
        if (!isBone(object)) {
          const others = bones.size > 0 ? new Set([...taken, ...siblings]) : siblings;
          object.name = uniqueName(object.name, others);
          siblings.add(object.name);
        }
        visit(object);
      }
    };
    visit(root);
  }

  private canBeRoot({ node, transform }: ModelObject): boolean {
    if (node === null) return true;
    const isMoved = [...transform.position, ...transform.rotation].some((n) => n !== 0);
    const isBone = (this.json.skins ?? []).some((skin) => skin.joints.includes(node));
    const isAnimated = (this.json.animations ?? []).some((animation) =>
      animation.channels.some((channel) => channel.target.node === node),
    );
    return !isMoved && !isBone && !isAnimated;
  }

  // --- Meshes ----------------------------------------------------------------------------

  private meshRenderer(object: ModelObject, materials: (string | null)[]): object | null {
    const node = object.node === null ? undefined : this.json.nodes?.[object.node];
    const mesh = node?.mesh === undefined ? undefined : this.json.meshes?.[node.mesh];
    if (!node || node.mesh === undefined || !mesh || mesh.primitives.length === 0) return null;
    const { path, order } = this.writeMesh(node.mesh, node.skin, object);
    const slots = order.map((primitive) => {
      const material = mesh.primitives[primitive]?.material;
      return material === undefined ? null : (materials[material] ?? null);
    });
    const rootBone = node.skin === undefined ? null : this.rootBone(node.skin);
    return {
      type: 'mesh-renderer',
      mesh: path,
      ...(slots.some((slot) => slot !== null) ? { materials: slots } : {}),
      ...(rootBone ? { rootBone: rootBone.id } : {}),
    };
  }

  /** The lowest object that all bones of a skin are in, or that is one of them. */
  private rootBone(skin: number): ModelObject | null {
    const joints = this.json.skins?.[skin]?.joints ?? [];
    let common: ModelObject[] | null = null;
    for (const joint of joints) {
      const path: ModelObject[] = [];
      for (let o = this.objects.get(joint) ?? null; o; o = o.parent) path.unshift(o);
      if (path.length === 0) {
        this.warnings.add('Some bones are not in its scene, so a mesh may be deformed wrongly.');
        continue;
      }
      common = common ? common.filter((object, i) => path[i] === object) : path;
    }
    return common?.at(-1) ?? null;
  }

  /** Saves a mesh with its bones, once for each skin it is used with. */
  private writeMesh(index: number, skin: number | undefined, object: ModelObject): WrittenMesh {
    const id = `${index}:${skin ?? ''}`;
    const known = this.meshes.get(id);
    if (known !== undefined) return known;
    const mesh = this.json.meshes?.[index];
    if (!mesh) throw new ModelError('It is damaged: a mesh is missing.');

    const name = mesh.name?.trim() || object.name;
    const key = this.uniqueFile(name, MESH_FILE_EXTENSION);
    const order = slotOrder(
      mesh.primitives.map(({ material }) => this.materialName(material)),
      this.options.previous?.slots.get(key) ?? [],
    );
    const writer = new GlbWriter(this.model);
    const vertexData = (attributes: Record<string, number>): Record<string, number> =>
      mapValues(attributes, (accessor) => writer.accessor(accessor, 'vertices'));
    const slots: { name: string }[] = [];
    const sorted = order.flatMap((primitive) => mesh.primitives[primitive] ?? []);
    const primitives = sorted.map(({ attributes, indices, mode, material, targets }) => {
      slots.push({ name: this.materialName(material) });
      return {
        attributes: vertexData(attributes),
        ...(indices === undefined ? {} : { indices: writer.accessor(indices, 'indices') }),
        ...(mode === undefined ? {} : { mode }),
        ...(targets ? { targets: targets.map(vertexData) } : {}),
        material: slots.length - 1,
      };
    });
    const targetNames = mesh.extras?.targetNames;
    const path = this.addFile(
      key,
      writer.build({
        scene: 0,
        scenes: [{ nodes: [0] }],
        ...this.meshNodes(skin, name, writer),
        meshes: [
          {
            name,
            primitives,
            ...(mesh.weights ? { weights: mesh.weights } : {}),
            ...(targetNames ? { extras: { targetNames } } : {}),
          },
        ],
        materials: slots,
      }),
      slots.map((slot) => slot.name),
    );
    const written = { path, order };
    this.meshes.set(id, written);
    return written;
  }

  /** The nodes of a mesh file: the mesh, and its bones with the names their objects have. */
  private meshNodes(
    skin: number | undefined,
    name: string,
    writer: GlbWriter,
  ): Pick<Gltf, 'nodes' | 'skins'> {
    const source = skin === undefined ? undefined : this.json.skins?.[skin];
    if (!source) return { nodes: [{ name, mesh: 0 }] };
    const bones = source.joints.map((joint) => ({
      ...plainNode(this.json.nodes?.[joint] ?? {}),
      name: this.objects.get(joint)?.name ?? `Bone ${joint}`,
    }));
    const { inverseBindMatrices } = source;
    return {
      nodes: [{ name, mesh: 0, skin: 0, children: bones.map((_, i) => i + 1) }, ...bones],
      skins: [
        {
          joints: bones.map((_, i) => i + 1),
          ...(inverseBindMatrices === undefined
            ? {}
            : { inverseBindMatrices: writer.accessor(inverseBindMatrices, 'other') }),
        },
      ],
    };
  }

  // --- Materials and images --------------------------------------------------------------

  private materialName(index: number | undefined): string {
    const material = index === undefined ? undefined : this.json.materials?.[index];
    return material?.name?.trim() || (material ? `Material ${index}` : '');
  }

  /** Saves the materials that meshes use. Returns their paths, in the order they are in. */
  private writeMaterials(): (string | null)[] {
    const { materials = [], meshes = [] } = this.json;
    const used = new Set(meshes.flatMap((mesh) => mesh.primitives.map((p) => p.material)));
    return materials.map((source, i) => {
      if (!used.has(i)) return null;
      const name = this.materialName(i);
      const { material, lost } = convertMaterial(source, (texture) =>
        this.writeTexture(texture, name),
      );
      for (const item of lost) {
        this.warnings.add(`The material ${name} has ${item}, which is not supported.`);
      }
      return this.addFile(this.uniqueFile(name, MATERIAL_FILE_EXTENSION), materialToJson(material));
    });
  }

  /** Saves the image of a texture. Returns its path, or null if it cannot be used. */
  private writeTexture(index: number, material: string): string | null {
    const texture = this.json.textures?.[index];
    const extensions = texture?.extensions ?? {};
    const source =
      extensions['EXT_texture_webp']?.source ??
      extensions['EXT_texture_avif']?.source ??
      texture?.source;
    if (source === undefined) {
      const isBasis = extensions['KHR_texture_basisu'] !== undefined;
      const what = isBasis ? 'an image with Basis compression' : 'an image of an unknown kind';
      this.warnings.add(`The material ${material} has ${what}, which is left out.`);
      return null;
    }
    const known = this.imagePaths.get(source);
    const path = known === undefined ? this.writeImage(source, material) : known;
    this.imagePaths.set(source, path);
    if (path !== null && known === undefined) {
      const sampler = texture?.sampler === undefined ? undefined : texture.sampler;
      const settings = sampler === undefined ? undefined : this.json.samplers?.[sampler];
      this.textures = updateTextureSettings(this.textures, [path], samplerSettings(settings));
    }
    return path;
  }

  private writeImage(index: number, material: string): string | null {
    const image = this.json.images?.[index];
    const contents =
      image?.bufferView === undefined
        ? this.model.images.get(index)
        : bufferViewBytes(this.model, image.bufferView);
    const extension = contents && (imageExtension(contents) ?? mimeExtension(image?.mimeType));
    const isFile = image?.uri !== undefined && !/^data:/i.test(image.uri);
    const fileName = isFile ? image.uri?.split(/[\\/]/).pop() : undefined;
    const name = (image?.name?.trim() || fileName || `${material} image`).replace(
      /\.(?:png|jpe?g|webp|avif)$/i,
      '',
    );
    if (!contents || !extension) {
      this.warnings.add(`The image ${name} is of a kind that cannot be used, so it is left out.`);
      return null;
    }
    // The data of a buffer can change or be very large, so do not keep all of it for an image.
    return this.addFile(this.uniqueFile(name, extension), contents.slice());
  }

  // --- Clips -----------------------------------------------------------------------------

  /** Saves an animation with the objects it moves, which the game finds by their names. */
  private writeClip(animation: GltfAnimation, index: number): string[] {
    const writer = new GlbWriter(this.model);
    const channels = animation.channels.filter(
      ({ target }) => target.node !== undefined && this.objects.has(target.node),
    );
    if (channels.length === 0) return [];

    const nodes: GltfNode[] = [];
    const indices = new Map<ModelObject, number>();
    const top: number[] = [];
    const addObject = (object: ModelObject): number => {
      const known = indices.get(object);
      if (known !== undefined) return known;
      const node: GltfNode = {
        ...plainNode(this.json.nodes?.[object.node ?? -1] ?? {}),
        name: object.name,
      };
      const added = nodes.push(node) - 1;
      indices.set(object, added);
      const { parent } = object;
      // The object around the model is not part of the clip: it can have any name.
      if (parent === null || parent.node === null) top.push(added);
      else {
        const above = nodes[addObject(parent)];
        if (above) above.children = [...(above.children ?? []), added];
      }
      return added;
    };

    const samplers: GltfAnimation['samplers'] = [];
    const copied = new Map<number, number>();
    const result = channels.map(({ sampler, target }) => {
      const object = this.objects.get(target.node ?? -1);
      const source = animation.samplers[sampler];
      if (!object || !source) throw new ModelError('It is damaged: a clip has missing data.');
      const place =
        copied.get(sampler) ??
        samplers.push({
          input: writer.accessor(source.input, 'other'),
          output: writer.accessor(source.output, 'other'),
          ...(source.interpolation ? { interpolation: source.interpolation } : {}),
        }) - 1;
      copied.set(sampler, place);
      return { sampler: place, target: { node: addObject(object), path: target.path } };
    });

    // Blender and others put the name of the skeleton first: `Armature|Walk`.
    const name = animation.name?.split('|').pop()?.trim() || `Clip ${index + 1}`;
    return [
      this.addFile(
        this.uniqueFile(name, ANIM_FILE_EXTENSION),
        writer.build({
          scene: 0,
          scenes: [{ nodes: top }],
          nodes,
          animations: [{ name, channels: result, samplers }],
        }),
      ),
    ];
  }

  // --- Files -----------------------------------------------------------------------------

  private writePrefab(root: ModelObject, components: ReadonlyMap<ModelObject, object[]>): string {
    const objects: object[] = [];
    const visit = (object: ModelObject): void => {
      const { id, name, parent, transform } = object;
      objects.push({
        id,
        name,
        parent: parent?.id ?? null,
        components: [{ type: 'transform', ...transform }, ...(components.get(object) ?? [])],
      });
      object.children.forEach(visit);
    };
    visit(root);
    const data = { format: 'easel-prefab', version: 1, objects };
    return this.addFile(
      this.uniqueFile(this.options.name, PREFAB_FILE_EXTENSION),
      `${JSON.stringify(data, null, 2)}\n`,
    );
  }

  /** The name for a new file, which no other file of the model has. */
  private uniqueFile(name: string, extension: string): string {
    const base = toFileName(name);
    let unique = base;
    for (let i = 1; this.fileNames.has(`${unique}.${extension}`.toLowerCase()); i++) {
      unique = `${base} ${i}`;
    }
    const file = `${unique}.${extension}`;
    this.fileNames.add(file.toLowerCase());
    return file;
  }

  /** @returns The path of the file. */
  private addFile(key: string, contents: Uint8Array | string, slots?: string[]): string {
    const path = this.options.folder ? `${this.options.folder}/${key}` : key;
    this.files.push({ path, contents, key, ...(slots ? { slots } : {}) });
    return path;
  }
}

/**
 * The order in which the primitives of a mesh are written, given the names of their materials. Placed
 * objects choose materials by the number of the slot, so those that were there before keep theirs, and
 * new ones take the place of ones that are gone or come last.
 */
function slotOrder(names: readonly string[], previous: readonly string[]): number[] {
  const rest = [...names.keys()];
  const kept = previous.map((name) => {
    const place = rest.findIndex((primitive) => names[primitive] === name);
    return place < 0 ? undefined : rest.splice(place, 1)[0];
  });
  const filled = kept.map((primitive) => primitive ?? rest.shift());
  return [...filled, ...rest].filter((primitive) => primitive !== undefined);
}

/** The clip that a model starts with: the one for standing still, if there is one. */
function firstClip(clips: readonly string[]): string | null {
  return clips.find((path) => /(?:^|\/)idle\b[^/]*$/i.test(path)) ?? clips[0] ?? null;
}

/** Only where a node is. */
function plainNode({ matrix, translation, rotation, scale }: GltfNode): GltfNode {
  return {
    ...(matrix ? { matrix } : {}),
    ...(translation ? { translation } : {}),
    ...(rotation ? { rotation } : {}),
    ...(scale ? { scale } : {}),
  };
}

function mapValues<T, U>(record: Record<string, T>, map: (value: T) => U): Record<string, U> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value)]));
}

/** Tells the kind of an image by how it begins, which is right even if the model is not. */
function imageExtension(bytes: Uint8Array): string | null {
  const text = String.fromCharCode(...bytes.subarray(0, 16));
  if (text.startsWith('\x89PNG')) return 'png';
  if (text.startsWith('\xff\xd8\xff')) return 'jpg';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
  return text.slice(4, 12) === 'ftypavif' ? 'avif' : null;
}

function mimeExtension(mimeType: string | undefined): string | null {
  return IMAGE_EXTENSIONS.get(mimeType ?? '') ?? null;
}
