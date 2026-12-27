const fs = require("fs-extra");
const http = require("http");
const os = require("os");
const path = require("path");
const assert = require("node:assert");
const ts = require("typescript");
const {
  buildSchema,
  graphqlSync,
  parse,
  specifiedRules,
  validate,
} = require("graphql");

// GENERATOR=dist tests the published bundle in place of the sources
const generator = require(process.env.GENERATOR === "dist" ? "../dist" : "../index.js");

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "gql-generator-"));

/** Run `callback` with the URL of a server that answers using `handler` */
async function withServer(handler, callback) {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => handler(req, res, body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await callback(`http://127.0.0.1:${server.address().port}/graphql`);
  } finally {
    server.close();
  }
}

/** Generate the code of a schema, served by a real endpoint */
async function generate(sdl, dir = tmpDir(), options = {}) {
  const schema = buildSchema(sdl);
  const destinationPath = path.join(dir, "generated");
  await withServer(
    (req, res, body) =>
      res.end(
        JSON.stringify(graphqlSync({ schema, source: JSON.parse(body).query }))
      ),
    (graphqlUrl) =>
      generator({
        graphqlUrl,
        schemaFile: path.join(dir, "schema.graphql"),
        destinationPath,
        ...options,
      })
  );
  return { dir, destinationPath, schema };
}

/** Compile with strict settings and return the errors, if any */
function typeCheck(destinationPath) {
  const files = fs
    .readdirSync(destinationPath, { recursive: true })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => path.join(destinationPath, file));
  const program = ts.createProgram(files, {
    strict: true,
    isolatedModules: true,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    outDir: path.join(destinationPath, "../js"),
    types: [],
  });
  const { diagnostics } = program.emit();
  return [...ts.getPreEmitDiagnostics(program), ...diagnostics].map(
    (d) =>
      `${d.file && path.basename(path.dirname(d.file.fileName))}: ` +
      ts.flattenDiagnosticMessageText(d.messageText, "\n")
  );
}

/** Check that all the generated code compiles and is valid for the schema */
function check({ destinationPath, schema }) {
  assert.deepStrictEqual(typeCheck(destinationPath), []);
  const load = (name) => {
    const file = path.join(destinationPath, "../js", name, "index.js");
    return fs.existsSync(file) ? { ...require(file) } : {};
  };

  const fragments = load("fragments");
  // Fragments on their own are, of course, not used by any operation
  const rules = specifiedRules.filter((r) => r.name !== "NoUnusedFragmentsRule");
  for (const [name, code] of Object.entries(fragments)) {
    const errors = validate(schema, parse(code), rules).map((e) => e.message);
    assert.deepStrictEqual(errors, [], `fragment ${name}`);
  }

  const index = load(".");
  const result = { fragments, index };
  for (const [folder, type] of [
    ["queries", schema.getQueryType()],
    ["mutations", schema.getMutationType()],
    ["subscriptions", schema.getSubscriptionType()],
  ]) {
    result[folder] = load(folder);
    const documents = Object.values(result[folder]);
    const fields = Object.values(type ? type.getFields() : {});
    assert.strictEqual(
      documents.length,
      fields.filter((f) => !f.deprecationReason).length,
      `all the ${folder} are generated`
    );
    for (const code of documents) {
      const errors = validate(schema, parse(code)).map((e) => e.message);
      assert.deepStrictEqual(errors, [], code);
      assert(Object.values(index).includes(code), "exported by the index");
    }
  }
  return result;
}

module.exports = { check, generate, generator, tmpDir, withServer };
