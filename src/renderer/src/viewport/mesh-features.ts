/** Distinct positions of a mesh, and which of them each of its vertices is at. */
export interface WeldedVertices {
  /** Three numbers for each position. */
  vertices: Float32Array;
  /** For each vertex of the mesh, the index of its position in `vertices`. */
  ids: Uint32Array;
}

/**
 * The edges and faces of a mesh as they are seen, not as they are drawn: triangles that lie flat
 * next to each other are one face, and edges that go straight on are one edge. So a cube has 6
 * faces and 12 edges, and a plane 1 and 4, however many triangles they are made of.
 */
export interface MeshTopology {
  /** Two ends for each edge, of three numbers each. */
  edges: Float32Array;
  /** For each triangle, the index of its face. Triangles without an area are in no real face. */
  faceOf: Uint32Array;
  /** The middle of the area of each face, three numbers for each. */
  faceCenters: Float32Array;
}

/** Positions nearer to each other than this part of the size of the mesh are one. */
const WELD_TOLERANCE = 1e-5;
/** One more than the most cells of the tolerance along an axis, so three fit in one number. */
const CELLS = 2 ** 17;
/** The cosine of a quarter degree: directions nearer to each other than that are the same. */
const SAME_DIRECTION = Math.cos(Math.PI / 720);
const NO_FACE = 0xffffffff;

/** Finds the distinct positions of a mesh, which repeats a corner for each face it is on. */
export function weldVertices(positions: ArrayLike<number>): WeldedVertices {
  const count = Math.floor(positions.length / 3);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count * 3; i++) {
    const axis = i % 3;
    min[axis] = Math.min(min[axis]!, positions[i]!);
    max[axis] = Math.max(max[axis]!, positions[i]!);
  }
  const size = Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!);
  const cell = size > 0 ? size * WELD_TOLERANCE : 1;

  const ids = new Uint32Array(count);
  const vertices: number[] = [];
  const byCell = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    let key = 0;
    for (let axis = 0; axis < 3; axis++) {
      key = key * CELLS + Math.round((positions[i * 3 + axis]! - min[axis]!) / cell);
    }
    let id = byCell.get(key);
    if (id === undefined) {
      id = vertices.length / 3;
      byCell.set(key, id);
      vertices.push(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
    }
    ids[i] = id;
  }
  return { vertices: new Float32Array(vertices), ids };
}

/**
 * Finds the edges and faces of a mesh.
 * @param indices Three vertex indices for each triangle; null if every three vertices make one.
 */
export function findTopology(
  { vertices, ids }: WeldedVertices,
  indices: ArrayLike<number> | null,
): MeshTopology {
  const triangles = Math.floor((indices ? indices.length : ids.length) / 3);
  /** The position at each corner of each triangle. */
  const corners = new Uint32Array(triangles * 3);
  for (let i = 0; i < corners.length; i++) corners[i] = ids[indices ? indices[i]! : i]!;
  const { normals, areas } = measure(vertices, corners);

  // The triangles on each side of each edge.
  const vertexCount = vertices.length / 3;
  const sides = new Map<number, number[]>();
  const sideKey = (triangle: number, side: number): number => {
    const a = corners[triangle * 3 + side]!;
    const b = corners[triangle * 3 + ((side + 1) % 3)]!;
    return Math.min(a, b) * vertexCount + Math.max(a, b);
  };
  for (let t = 0; t < triangles; t++) {
    if (areas[t] === 0) continue;
    for (let side = 0; side < 3; side++) {
      const key = sideKey(t, side);
      const around = sides.get(key);
      if (around) around.push(t);
      else sides.set(key, [t]);
    }
  }

  // Every face grows from one triangle over the neighbours that face the same way as that one.
  const faceOf = new Uint32Array(triangles).fill(NO_FACE);
  let faces = 0;
  for (let first = 0; first < triangles; first++) {
    if (faceOf[first] !== NO_FACE || areas[first] === 0) continue;
    const face = faces++;
    faceOf[first] = face;
    const open = [first];
    for (let t = open.pop(); t !== undefined; t = open.pop()) {
      for (let side = 0; side < 3; side++) {
        for (const next of sides.get(sideKey(t, side)) ?? []) {
          if (faceOf[next] !== NO_FACE || !isSameDirection(normals, first, next)) continue;
          faceOf[next] = face;
          open.push(next);
        }
      }
    }
  }

  /** Two positions for each edge between two faces, or at the border of the mesh. */
  const borders: number[] = [];
  for (const [key, around] of sides) {
    const face = faceOf[around[0]!];
    if (around.length > 1 && around.every((t) => faceOf[t] === face)) continue;
    borders.push(Math.floor(key / vertexCount), key % vertexCount);
  }

  return {
    edges: joinEdges(vertices, borders),
    faceOf,
    faceCenters: centersOf(vertices, corners, areas, faceOf, faces),
  };
}

/** The unit normal of each triangle, and twice its area: 0 if its corners are on one line. */
function measure(
  vertices: Float32Array,
  corners: Uint32Array,
): { normals: Float64Array; areas: Float64Array } {
  const normals = new Float64Array(corners.length);
  const areas = new Float64Array(corners.length / 3);
  for (let t = 0; t < areas.length; t++) {
    const a = corners[t * 3]!;
    const b = corners[t * 3 + 1]!;
    const c = corners[t * 3 + 2]!;
    if (a === b || b === c || a === c) continue;
    const at = (vertex: number, axis: number): number => vertices[vertex * 3 + axis]!;
    const ux = at(b, 0) - at(a, 0);
    const uy = at(b, 1) - at(a, 1);
    const uz = at(b, 2) - at(a, 2);
    const vx = at(c, 0) - at(a, 0);
    const vy = at(c, 1) - at(a, 1);
    const vz = at(c, 2) - at(a, 2);
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    const area = Math.hypot(x, y, z);
    // Much thinner than it is long: which way it faces is only noise.
    const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz));
    if (area <= longest * longest * 1e-6) continue;
    areas[t] = area;
    normals[t * 3] = x / area;
    normals[t * 3 + 1] = y / area;
    normals[t * 3 + 2] = z / area;
  }
  return { normals, areas };
}

function isSameDirection(normals: Float64Array, a: number, b: number): boolean {
  const dot =
    normals[a * 3]! * normals[b * 3]! +
    normals[a * 3 + 1]! * normals[b * 3 + 1]! +
    normals[a * 3 + 2]! * normals[b * 3 + 2]!;
  return dot > SAME_DIRECTION;
}

/** Makes one edge of those that go straight on where no other edge meets them. */
function joinEdges(vertices: Float32Array, borders: readonly number[]): Float32Array {
  const count = borders.length / 2;
  const meeting = new Map<number, number[]>();
  borders.forEach((vertex, i) => {
    const edges = meeting.get(vertex);
    if (edges) edges.push(i >> 1);
    else meeting.set(vertex, [i >> 1]);
  });
  const isUsed = new Uint8Array(count);
  const direction = (from: number, to: number): [number, number, number] => {
    const x = vertices[to * 3]! - vertices[from * 3]!;
    const y = vertices[to * 3 + 1]! - vertices[from * 3 + 1]!;
    const z = vertices[to * 3 + 2]! - vertices[from * 3 + 2]!;
    const length = Math.hypot(x, y, z) || 1;
    return [x / length, y / length, z / length];
  };
  /** Goes on from `edge`, which ends in `end`, as long as it stays straight. */
  const follow = (edge: number, start: number, end: number): number => {
    const way = direction(start, end);
    for (;;) {
      const edges = meeting.get(end)!;
      if (edges.length !== 2) return end;
      const next = edges[0] === edge ? edges[1]! : edges[0]!;
      if (isUsed[next]) return end;
      const other = borders[next * 2] === end ? borders[next * 2 + 1]! : borders[next * 2]!;
      const [x, y, z] = direction(end, other);
      // Compared with the first edge, not the last, so a fine circle does not become one edge.
      if (x * way[0] + y * way[1] + z * way[2] < SAME_DIRECTION) return end;
      isUsed[next] = 1;
      edge = next;
      end = other;
    }
  };
  const joined: number[] = [];
  for (let i = 0; i < count; i++) {
    if (isUsed[i]) continue;
    isUsed[i] = 1;
    const a = borders[i * 2]!;
    const b = borders[i * 2 + 1]!;
    for (const end of [follow(i, b, a), follow(i, a, b)]) {
      joined.push(vertices[end * 3]!, vertices[end * 3 + 1]!, vertices[end * 3 + 2]!);
    }
  }
  return new Float32Array(joined);
}

function centersOf(
  vertices: Float32Array,
  corners: Uint32Array,
  areas: Float64Array,
  faceOf: Uint32Array,
  faces: number,
): Float32Array {
  const sums = new Float64Array(faces * 3);
  const totals = new Float64Array(faces);
  for (let t = 0; t < areas.length; t++) {
    const face = faceOf[t]!;
    if (face === NO_FACE) continue;
    const area = areas[t]!;
    totals[face]! += area;
    for (let i = 0; i < 9; i++) {
      const vertex = corners[t * 3 + Math.floor(i / 3)]!;
      sums[face * 3 + (i % 3)]! += (vertices[vertex * 3 + (i % 3)]! * area) / 3;
    }
  }
  return new Float32Array(sums.map((sum, i) => sum / totals[Math.floor(i / 3)]!));
}
