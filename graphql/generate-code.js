const { getNamedType, isCompositeType } = require("graphql");
const { uniqueName, compareNames } = require("./names");

const INDENT = "    ";

/**
 * Generate the document of one operation
 * @param operation query, mutation or subscription
 * @param field field of the root type
 * @param fragment name of the fragment to select, if the type has one
 */
const generateDocument = (operation, field, fragment) => {
  const variables = field.args.map((arg) => `$${arg.name}: ${arg.type}`);
  const args = field.args.map((arg) => `${arg.name}: $${arg.name}`);
  const list = (items) => (items.length > 0 ? `(${items.join(", ")})` : "");

  let selection = "";
  if (isCompositeType(getNamedType(field.type))) {
    /* Root types have no fragment */
    selection = `{\n${fragment ? `...${fragment}` : "__typename"}\n${INDENT} }`;
  }

  return `${operation} ${field.name}${list(variables)}{
${INDENT}${field.name}${list(args)}${selection}
}
`;
};

/**
 * Generate the file with all the operations of a root type
 * @param operation query, mutation or subscription
 * @param rootType type with one field for each operation
 * @param fragmentNames Map of type name to fragment name
 */
const generateFile = (operation, rootType, fragmentNames) => {
  const fields = Object.values(rootType.getFields()).filter(
    (field) => !field.deprecationReason
  );

  /* `user` and `User` are different fields, but both want to be USER. The
     natural names go first, so that USER_2 is never taken from its owner. */
  const constants = new Map();
  const taken = new Set();
  const repeated = [];
  for (const field of fields) {
    const name = field.name.toUpperCase();
    if (taken.has(name)) repeated.push(field);
    else constants.set(field, uniqueName(name, taken));
  }
  for (const field of repeated) {
    constants.set(field, uniqueName(field.name.toUpperCase(), taken));
  }

  /* A type named SEO clashes with the constant of the field `seo` */
  const used = new Set(
    fields
      .map((field) => fragmentNames.get(getNamedType(field.type).name))
      .filter(Boolean)
  );
  const names = new Set([...taken, ...used]);
  const locals = new Map(
    [...used].map((name) => [
      name,
      taken.has(name) ? uniqueName(`${name}Fragment`, names) : name,
    ])
  );

  const documents = fields.map((field) => {
    const fragment = fragmentNames.get(getNamedType(field.type).name);
    const document = generateDocument(operation, field, fragment);
    const include = fragment ? `\${${locals.get(fragment)}}\n` : "";
    return `export const ${constants.get(field)} = \`${document}${include}\``;
  });

  const imports = [...locals].map(([name, local]) =>
    name === local ? name : `${name} as ${local}`
  );
  if (imports.length > 0) {
    documents.unshift(`import { ${imports.join(", ")} } from '../fragments'`);
  }

  return {
    code: `${documents.join("\n\n") || "export {};"}\n`,
    exports: [...taken],
  };
};

/**
 * Generate the files with all the operations of the schema
 * @returns list of { folder, operation, code, exports }
 */
const generateOperations = (schema, fragmentNames) =>
  [
    ["mutations", "mutation", schema.getMutationType()],
    ["queries", "query", schema.getQueryType()],
    ["subscriptions", "subscription", schema.getSubscriptionType()],
  ]
    .filter(([, , rootType]) => rootType)
    .map(([folder, operation, rootType]) => ({
      folder,
      operation,
      ...generateFile(operation, rootType, fragmentNames),
    }));

/**
 * Generate the index that exports everything but the fragments.
 *
 * `export *` drops (and TypeScript rejects) the names that are in more than one
 * file. Those are exported explicitly: the first file keeps the name and the
 * others add a suffix, such as USERS and USERS_SUBSCRIPTION.
 * @param operations result of generateOperations
 * @param typeExports list of { name, isType } exported by the types file
 */
const generateIndex = (operations, typeExports) => {
  const priority = ["query", "mutation", "subscription"];
  const sources = [...operations]
    .sort(
      (a, b) => priority.indexOf(a.operation) - priority.indexOf(b.operation)
    )
    .map(({ folder, operation, exports }) => ({
      from: `./${folder}`,
      suffix: `_${operation.toUpperCase()}`,
      exports: exports.map((name) => ({ name, isType: false })),
    }));
  sources.push({ from: "./types", suffix: "Type", exports: typeExports });

  const owners = new Map();
  for (const source of sources) {
    for (const item of source.exports) {
      if (!owners.has(item.name)) owners.set(item.name, []);
      owners.get(item.name).push({ source, item });
    }
  }

  const taken = new Set(owners.keys());
  const explicit = [...owners]
    .filter(([, found]) => found.length > 1)
    .sort(([a], [b]) => compareNames(a, b))
    .flatMap(([name, found]) =>
      found.map(({ source, item }, i) => {
        const keyword = item.isType ? "export type" : "export";
        const alias =
          i === 0 ? "" : ` as ${uniqueName(name + source.suffix, taken)}`;
        return `${keyword} { ${name}${alias} } from '${source.from}';`;
      })
    );

  const all = [...operations.map(({ folder }) => folder), "types"].map(
    (file) => `export * from './${file}';`
  );
  return `${[...all, ...explicit].join("\n")}\n`;
};

module.exports = { generateOperations, generateIndex };
