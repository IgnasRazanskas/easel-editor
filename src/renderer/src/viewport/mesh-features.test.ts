import { BoxGeometry, CylinderGeometry, PlaneGeometry, SphereGeometry } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import { findTopology, weldVertices, type MeshTopology } from './mesh-features';

/** The parts of the geometry the engine makes for a built-in mesh, which repeats its corners. */
function partsOf(geometry: { positions?: number[]; indices?: number[] }) {
  const welded = weldVertices(geometry.positions!);
  const topology = findTopology(welded, geometry.indices!);
  return { ...welded, ...topology };
}

const points = (list: ArrayLike<number>): number[][] => {
  const result: number[][] = [];
  for (let i = 0; i < list.length; i += 3) {
    result.push([0, 1, 2].map((axis) => Number(list[i + axis]!.toFixed(4)) + 0));
  }
  return result;
};
const lengthsOf = ({ edges }: MeshTopology): number[] => {
  const lengths: number[] = [];
  for (let i = 0; i < edges.length; i += 6) {
    const along = [0, 1, 2].map((axis) => edges[i + 3 + axis]! - edges[i + axis]!);
    lengths.push(Number(Math.hypot(...along).toFixed(4)));
  }
  return lengths;
};

describe('weldVertices', () => {
  it('makes one of the corners that faces repeat', () => {
    const { vertices, ids } = weldVertices([0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0.000001, 0]);
    expect(points(vertices)).toEqual([
      [0, 0, 0],
      [1, 0, 0],
    ]);
    expect([...ids]).toEqual([0, 1, 0, 1]);
  });

  it('compares with the size of the mesh, so a tiny one keeps its vertices', () => {
    expect(weldVertices([0, 0, 0, 1e-6, 0, 0, 0, 1e-6, 0]).vertices).toHaveLength(9);
    expect(weldVertices([3, 3, 3, 3, 3, 3]).vertices).toHaveLength(3);
    expect(weldVertices([]).vertices).toHaveLength(0);
  });
});

describe('findTopology', () => {
  it('finds the 6 faces and 12 edges of a cube, without the diagonals', () => {
    const cube = partsOf(new BoxGeometry());
    expect(cube.vertices).toHaveLength(8 * 3);
    expect(lengthsOf(cube)).toEqual(Array(12).fill(1));
    expect(points(cube.faceCenters).sort()).toEqual(
      [
        [0.5, 0, 0],
        [-0.5, 0, 0],
        [0, 0.5, 0],
        [0, -0.5, 0],
        [0, 0, 0.5],
        [0, 0, -0.5],
      ].sort(),
    );
    // Both triangles of a side are in the same face.
    expect(new Set(cube.faceOf).size).toBe(6);
    expect(cube.faceOf[0]).toBe(cube.faceOf[1]);
  });

  it('sees a plane of many triangles as one face with four edges', () => {
    const plane = partsOf(new PlaneGeometry());
    expect(plane.faceOf.length).toBeGreaterThan(2);
    expect(points(plane.faceCenters)).toEqual([[0, 0, 0]]);
    expect(lengthsOf(plane)).toEqual([1, 1, 1, 1]);
  });

  it('keeps the facets and rims of round meshes apart', () => {
    const sides = 20;
    const cylinder = partsOf(new CylinderGeometry({ capSegments: sides, heightSegments: 5 }));
    // The two caps and a face for each side; an edge along each side and around each cap.
    expect(cylinder.faceCenters).toHaveLength((sides + 2) * 3);
    expect(cylinder.edges).toHaveLength(sides * 3 * 6);

    const sphere = partsOf(new SphereGeometry({ latitudeBands: 16, longitudeBands: 16 }));
    expect(sphere.faceCenters).toHaveLength(16 * 16 * 3);
  });

  it('keeps a fine circle of edges, which hardly turn one by one', () => {
    const count = 2000;
    const positions: number[] = [];
    for (let i = 0; i < count; i++) {
      for (const at of [null, i, i + 1]) {
        const angle = ((at ?? 0) / count) * Math.PI * 2;
        const radius = at === null ? 0 : 1;
        positions.push(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      }
    }
    const disk = findTopology(weldVertices(positions), null);
    expect(disk.faceCenters).toHaveLength(3);
    expect(disk.edges.length / 6).toBeGreaterThan(500);
  });

  it('puts the center in the middle of the area, not of the corners', () => {
    // A square with an extra corner on one side, which would pull an average towards it.
    const square = [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0, 0, 1, 0];
    const { faceCenters, edges } = findTopology(weldVertices(square), [0, 1, 4, 1, 2, 4, 2, 3, 4]);
    expect(points(faceCenters)).toEqual([[1, 1, 0]]);
    expect(edges).toHaveLength(4 * 6);
  });

  it('leaves out triangles without an area', () => {
    const { faceOf, faceCenters, edges } = findTopology(
      weldVertices([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.5, 0, 0]),
      [0, 1, 2, 0, 3, 1, 1, 1, 2],
    );
    expect(faceCenters).toHaveLength(3);
    expect(faceOf[0]).toBe(0);
    expect(edges).toHaveLength(3 * 6);
  });
});
