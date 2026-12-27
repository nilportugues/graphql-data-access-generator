const { codegen } = require("@graphql-codegen/core");
const { printSchema, parse } = require("graphql");
const typescriptPlugin = require("@graphql-codegen/typescript");

/** List the { name, isType } of everything exported by the generated types */
const listExports = (code) =>
  [...code.matchAll(/^export (type|enum) (\w+)/gm)].map(([, kind, name]) => ({
    name,
    isType: kind === "type",
  }));

const hasDuplicates = (names) => new Set(names).size !== names.length;

/** Whether two types, or two values of an enum, ended up with the same name */
const hasCollisions = (code) =>
  hasDuplicates(listExports(code).map(({ name }) => name)) ||
  [...code.matchAll(/^export enum \w+ \{\n([^]*?)^\}/gm)].some(([, body]) =>
    hasDuplicates(
      [...body.matchAll(/^  (\S+) = /gm)].map(([, member]) => member)
    )
  );

/**
 * Generate the TypeScript types of the schema
 * @returns code: contents of the types file
 * @returns exports: list of { name, isType }
 */
module.exports = async function generateTypes(schema) {
  const document = parse(printSchema(schema));

  /* Names are converted to PascalCase by default, which can make different
     names equal (`user` and `User`). Only then, use the ones in the schema, and
     as a last resort add a prefix to avoid the plugin's own helper types. */
  const attempts = [
    {},
    { namingConvention: "keep" },
    { namingConvention: "keep", typesPrefix: "Gql_" },
  ];
  for (const config of attempts) {
    const code = await codegen({
      documents: [],
      config: {},
      filename: "types.ts",
      schema: document,
      plugins: [{ typescript: config }],
      pluginMap: { typescript: typescriptPlugin },
    });
    if (!hasCollisions(code)) return { code, exports: listExports(code) };
  }
  throw new Error("The schema has types whose names cannot be told apart");
};
