/** An equilibrium sum as it is written out under a free body: in symbols, in numbers, the result. */
export interface ShownTerm {
  readonly key: string;
  readonly sign: 1 | -1;
  readonly color: string;
  /** What is unknown is written by its symbol first; a load is its value in both lines. */
  readonly symbol?: { readonly letter: string; readonly sub: string };
  /** As put into the sum: signed, a negative one in brackets. */
  readonly value: string;
  /** What it is multiplied by: the cos or sin of an angle (by its name in the symbols), or an arm. */
  readonly factor?: { readonly fn?: 'cos' | 'sin'; readonly angleSub?: string; readonly value: string };
}

export interface ShownSum {
  readonly symbol: string;
  readonly axis: string;
  /** Which way the sum counts positive, degrees on screen; a moment sum, counter-clockwise, has none. */
  readonly pointing: number | null;
  readonly terms: readonly ShownTerm[];
  readonly total: string;
  readonly unit: string;
}

/** A value as put into a sum: what is known by its size, an unknown signed, a negative one in brackets */
export const substitutedValue = (value: number, shown: (value: number) => string, known = false): string => {
  const rounded = Math.round(value * 100) / 100 || 0;
  return known || rounded >= 0 ? shown(Math.abs(rounded)) : `(−${shown(-rounded)})`;
};
