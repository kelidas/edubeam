import {
  BeamConcentratedDeformation,
  BeamConcentratedLoad,
  BeamElementTrapezoidalEdgeLoad,
  BeamElementUniformEdgeLoad,
  BeamTemperatureLoad,
  type Beam2D,
  type BeamElementLoad,
  type LinearStaticSolver,
  type LoadCase,
} from '@edubeam/fem';

/**
 * Where a node lies along a beam, as a fraction of its length from the start node: the node projected
 * onto the beam's axis, kept within the beam.
 */
export const splitRatioAlongBeam = (
  start: readonly number[],
  end: readonly number[],
  point: readonly number[]
): number => {
  const dx = end[0] - start[0];
  const dz = end[2] - start[2];
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared === 0) return 0.5;

  const t = ((point[0] - start[0]) * dx + (point[2] - start[2]) * dz) / lengthSquared;
  return Math.min(Math.max(t, 0), 1);
};

/** What a load carries besides its numbers, on the other piece of it. */
const alike = (load: BeamElementLoad, piece: BeamElementLoad) => {
  piece.active = load.active;
  piece.label = load.label;
};

/** A trapezoidal load over part of a member: on the first part, the second, or cut between them. */
const splitPartial = (
  loadCase: LoadCase,
  load: BeamElementTrapezoidalEdgeLoad,
  first: string,
  second: string,
  at: number,
  length: number
) => {
  const given = [load.from ?? 0, load.to ?? length].map((x) => Math.min(Math.max(x, 0), length));
  const forward = given[0] <= given[1];
  const [from, to] = forward ? given : [given[1], given[0]];
  const [q0, q1] = forward ? [load.startValues, load.endValues] : [load.endValues, load.startValues];
  const pair = (q: readonly number[]): [number, number] => [q[0], q[1]];

  if (to <= at) {
    load.target = first;
    return;
  }
  if (from >= at) {
    load.change(second, pair(q0), pair(q1), load.lcs, from - at, to - at);
    return;
  }

  const t = (at - from) / (to - from);
  const cut = (): [number, number] => [q0[0] + (q1[0] - q0[0]) * t, q0[1] + (q1[1] - q0[1]) * t];
  const end = pair(q1);
  load.change(first, pair(q0), cut(), load.lcs, from, at);
  alike(load, loadCase.createBeamElementTrapezoidalEdgeLoad(second, cut(), end, load.lcs, 0, to - at));
};

/**
 * Replaces `beam` by two beams meeting at `nodeLabel`, `<label>a` from its start node and `<label>b`
 * to its end node, each keeping the end hinge it inherits. Every element load moves with the part
 * of the beam it acts on, so the structure carries exactly the same loads as before:
 *
 * - a uniform load and a temperature load act on the whole length, so both parts get one;
 * - a trapezoidal load is cut at the split, both parts sharing the intensity at that point;
 * - a concentrated load goes to the part its position falls on, measured from that part's start. One
 *   exactly at the split stays at the end of the first part;
 * - so does an imposed deformation;
 * - a trapezoidal load over part of the length goes to the parts it reaches, cut where it spans both;
 * - a load's name, and its being switched off, go with each piece of it;
 * - a mass along the beam, like a uniform load, goes on both parts.
 *
 * Mutates the solver; the caller wraps it in `executeModelMutationWithUndo`.
 */
export const splitBeamAtNode = (solver: LinearStaticSolver, beam: Beam2D, nodeLabel: string): void => {
  const domain = solver.domain;
  const [startLabel, endLabel] = beam.nodes;
  const start = domain.getNode(startLabel).coords;
  const end = domain.getNode(endLabel).coords;
  const ratio = splitRatioAlongBeam(start, end, domain.getNode(nodeLabel).coords);
  // Positions of concentrated loads are distances along the beam in metres.
  const length = Math.hypot(end[0] - start[0], end[2] - start[2]);
  const firstLength = ratio * length;

  const first = `${beam.label}a`;
  const second = `${beam.label}b`;
  const [startHinge, endHinge] = beam.hinges;

  domain.createBeam2D(first, [startLabel, nodeLabel], beam.mat, beam.cs, [startHinge, false]);
  domain.createBeam2D(second, [nodeLabel, endLabel], beam.mat, beam.cs, [false, endHinge]);

  for (const loadCase of solver.loadCases) {
    loadCase.solved = false;

    // Only the loads that were on the beam before the split; the ones created below are already done.
    const loads = loadCase.elementLoadList.filter((load) => load.target === beam.label);

    for (const load of loads) {
      if (load instanceof BeamElementUniformEdgeLoad) {
        load.target = first;
        alike(load, loadCase.createBeamElementUniformEdgeLoad(second, [...load.values], load.lcs));
      } else if (load instanceof BeamElementTrapezoidalEdgeLoad && load.partial()) {
        splitPartial(loadCase, load, first, second, firstLength, length);
      } else if (load instanceof BeamElementTrapezoidalEdgeLoad) {
        const atSplit: [number, number] = [
          load.startValues[0] + (load.endValues[0] - load.startValues[0]) * ratio,
          load.startValues[1] + (load.endValues[1] - load.startValues[1]) * ratio,
        ];
        const endValues: [number, number] = [load.endValues[0], load.endValues[1]];
        load.change(first, [load.startValues[0], load.startValues[1]], [...atSplit], load.lcs);
        alike(load, loadCase.createBeamElementTrapezoidalEdgeLoad(second, [...atSplit], endValues, load.lcs));
      } else if (load instanceof BeamTemperatureLoad) {
        load.target = first;
        alike(load, loadCase.createBeamTemperatureLoad(second, [...load.values]));
      } else if (load instanceof BeamConcentratedLoad || load instanceof BeamConcentratedDeformation) {
        const position = load.values[3];
        if (position <= firstLength) {
          load.target = first;
        } else {
          const values = [...load.values];
          values[3] = position - firstLength;
          load.change(second, values, load.lcs);
        }
      } else {
        // Every element load the solver has is handled above; a new kind should be added there, and
        // until then it at least stays in the model.
        load.target = first;
      }
    }

    // A mass per length acts on the whole length, as a uniform load does: both parts carry it.
    for (const mass of loadCase.elementMassList.filter((m) => m.target === beam.label)) {
      mass.target = first;
      loadCase.createBeamMass(second, mass.mass);
    }
  }

  domain.elements.delete(beam.label);
};

/**
 * Splits `beam` in half: a new node at its middle, numbered as a new node is, and the two halves
 * meeting there with every load and mass shared out as `splitBeamAtNode` shares them. Returns the
 * new node's label. Mutates the solver; the caller wraps it in `executeModelMutationWithUndo`.
 */
export const splitBeamInHalf = (solver: LinearStaticSolver, beam: Beam2D): string => {
  const domain = solver.domain;
  const [a, b] = beam.nodes.map((label) => domain.getNode(label).coords);
  let id = domain.nodes.size + 1;
  while (domain.nodes.has(String(id))) id++;
  const label = String(id);
  domain.createNode(label, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], []);
  splitBeamAtNode(solver, beam, label);
  return label;
};
