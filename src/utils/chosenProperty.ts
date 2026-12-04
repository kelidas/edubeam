/** The label chosen, while something still goes by it; or else the first one, undefined where there is none */
export const existingOr = (
  items: readonly { readonly label: string | number }[],
  chosen: string | null
): string | undefined => {
  const item = items.find(({ label }) => String(label) === chosen) ?? items[0];
  return item === undefined ? undefined : String(item.label);
};
