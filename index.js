const path = require("path");
const fs = require("fs-extra");
const { buildSchema } = require("graphql");
const downloadSchema = require("./graphql/download-schema");
const generateFragments = require("./graphql/generate-fragments");
const {
  generateOperations,
  generateIndex,
} = require("./graphql/generate-code");
const generateTypes = require("./graphql/generate-types");

module.exports = async function main({
  graphqlUrl,
  headers,
  destinationPath,
  schemaFile,
} = {}) {
  for (const [name, value] of Object.entries({
    graphqlUrl,
    destinationPath,
    schemaFile,
  })) {
    if (!value) throw new Error(`The option "${name}" is required`);
  }

  //1 - Download the schema
  await downloadSchema(schemaFile, graphqlUrl, headers);
  const schema = buildSchema(fs.readFileSync(schemaFile, "utf-8"));

  //2 - Generate everything in memory: an error must not lose the previous code
  const fragments = generateFragments(schema);
  const operations = generateOperations(schema, fragments.names);
  const types = await generateTypes(schema);

  const files = {
    "fragments/index.ts": fragments.code,
    "types.ts": types.code,
    "index.ts": generateIndex(operations, types.exports),
  };
  for (const { folder, code } of operations) {
    files[`${folder}/index.ts`] = code;
  }

  //3 - Replace the previous code, leaving alone whatever else is in there
  for (const name of ["mutations", "queries", "subscriptions", "fragments"]) {
    fs.removeSync(path.join(destinationPath, name));
  }
  for (const [name, code] of Object.entries(files)) {
    fs.outputFileSync(path.join(destinationPath, name), code);
  }
};
