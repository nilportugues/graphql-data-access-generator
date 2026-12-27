// Names that cannot be used for a top level `const` in a TypeScript module, or
// (`on`) for a GraphQL fragment.
const RESERVED = new Set(
  (
    "arguments await break case catch class const continue debugger default " +
    "delete do else enum eval export exports extends false finally for " +
    "function if implements import in instanceof interface let module new " +
    "null on package private protected public require return static super " +
    "switch this throw true try typeof undefined var void while with yield"
  ).split(" ")
);

/**
 * Return `name`, or a variation of it that is neither reserved nor in `taken`.
 * The result is added to `taken`.
 * @param name wanted name
 * @param taken Set of the names already in use
 */
const uniqueName = (name, taken) => {
  const base = RESERVED.has(name) ? `${name}_` : name;
  let candidate = base;
  for (let i = 2; taken.has(candidate); i++) {
    candidate = `${base}_${i}`;
  }
  taken.add(candidate);
  return candidate;
};

/** Case-insensitive order, with a stable result for names equal but for case */
const compareNames = (a, b) => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  if (x !== y) return x < y ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

module.exports = { uniqueName, compareNames };
