import type { Beam2D, LoadCase } from '@edubeam/fem';
import { elementEndForces, elementLoadShapes, type FreeBodySystem, type PointForce } from './freeBody';

/**
 * The balance of an element cut free: two forces and a moment at each end and what is put on it.
 *
 * Forces are along the element's own axes or the global ones, moments counter-clockwise, and the
 * moment sum is taken about the element's first node. In either system the second axis is a quarter
 * turn clockwise from the first on screen, so a force's moment about the first node is the same
 * expression in both: its first component times the arm along the second axis, less the other.
 */
export interface EquilibriumLoad {
  key: string;
  fx: number;
  fz: number;
  /** Its own moment, for a point moment - or a load whose resultant is a couple alone. */
  m: number;
  /** Where it acts, from the first node. */
  x: number;
  z: number;
}

export interface ElementEquilibrium {
  ends: [PointForce, PointForce];
  /** The second node, from the first. */
  arm: { x: number; z: number };
  loads: EquilibriumLoad[];
  sum: PointForce;
}

/** The resultant of an intensity going linearly over a length, and how far along it acts. */
const resultant = (a: number, b: number, length: number) => {
  const force = ((a + b) * length) / 2;
  // about the start of the stretch
  const first = ((a + 2 * b) * length * length) / 6;
  return { force, first };
};

export const elementEquilibrium = (element: Beam2D, loadCase: LoadCase, system: FreeBodySystem): ElementEquilibrium => {
  const geo = element.computeGeo();
  const along = system === 'local' ? { x: 1, z: 0 } : { x: geo.dx / geo.l, z: geo.dz / geo.l };
  const at = (x: number) => ({ x: x * along.x, z: x * along.z });
  const ends = elementEndForces(element, loadCase, system);

  const loads = elementLoadShapes(element, loadCase, system).flatMap((shape, i): EquilibriumLoad[] => {
    if (shape.kind === 'point') return [{ key: `load${i}`, fx: shape.fx, fz: shape.fz, m: shape.m, ...at(shape.at) }];

    const length = shape.to - shape.from;
    // each component has a resultant of its own, at its own place
    return (['fx', 'fz'] as const).flatMap((axis): EquilibriumLoad[] => {
      const [a, b] = [shape.start[axis], shape.end[axis]];
      const largest = Math.max(Math.abs(a), Math.abs(b));
      if (largest === 0) return [];

      const key = `load${i}${axis}`;
      const { force, first } = resultant(a, b, length);
      const component = (value: number) => (axis === 'fx' ? { fx: value, fz: 0 } : { fx: 0, fz: value });

      // equal and opposite ends: no force left over, only its moment
      if (Math.abs(force) < 1e-12 * largest * length) {
        const per = component(first);
        return [{ key, fx: 0, fz: 0, m: per.fx * along.z - per.fz * along.x, x: 0, z: 0 }];
      }

      return [{ key, ...component(force), m: 0, ...at(shape.from + first / force) }];
    });
  });

  const arm = at(geo.l);
  const acting = [{ ...ends[0], x: 0, z: 0 }, { ...ends[1], ...arm }, ...loads];

  return {
    ends,
    arm,
    loads,
    sum: {
      fx: acting.reduce((sum, a) => sum + a.fx, 0),
      fz: acting.reduce((sum, a) => sum + a.fz, 0),
      m: acting.reduce((sum, a) => sum + a.m + a.fx * a.z - a.fz * a.x, 0),
    },
  };
};
