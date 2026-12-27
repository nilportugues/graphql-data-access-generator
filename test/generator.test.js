const assert = require("node:assert");
const fs = require("fs-extra");
const path = require("path");
const { test } = require("node:test");
const schemas = require("./schemas");
const { check, generate, generator, tmpDir, withServer } = require("./helpers");

const results = {};
const run = async (name) =>
  (results[name] = results[name] || check(await generate(schemas[name])));

for (const name of Object.keys(schemas)) {
  test(`${name}: the generated code compiles and is valid`, () => run(name));
}

/** Body of the first fragment in the code, without the ones it depends on */
const body = (code) => code.trim().split("\n}\n")[0];

test("each variant expands the relations it should", async () => {
  const { fragments } = await run("basic");
  assert.match(body(fragments.User), /posts \{\s+\.\.\.PostNoNesting\s+\}/);
  assert.match(body(fragments.UserNoNesting), /tags\s+labels\s+createdAt\s+\}$/);
  assert.match(body(fragments.PostDeepNesting), /\.\.\.User\s/);
});

test("DeepNesting goes all the way down when there are no cycles", async () => {
  const { fragments } = check(
    await generate(`
      type Query { a: A }
      type A { b: B }
      type B { c: C }
      type C { d: D }
      type D { id: ID }
    `)
  );
  assert.match(fragments.ADeepNesting, /fragment DDeepNesting on D/);
});

test("members of unions and interfaces are selected", async () => {
  const { fragments, queries } = await run("abstractTypes");
  assert.match(queries.SEARCH, /\.\.\.SearchResult\n/);
  assert.match(fragments.SearchResult, /User_age: age/);
  assert.match(fragments.SearchResult, /Product_age: age/);
  assert.match(fragments.SearchResult, /\n    label\n/);
  assert.match(fragments.Holder, /\.\.\.NodeNoNesting/);
});

test("names in more than one file are all exported by the index", async () => {
  const { index, queries, subscriptions } = await run("customRoots");
  assert.strictEqual(index.USERS, queries.USERS);
  assert.strictEqual(index.USERS_SUBSCRIPTION, subscriptions.USERS);
});

test("names equal but for case get a suffix", async () => {
  const { queries } = await run("nameCollisions");
  assert.match(queries.USER, /^query user\{/);
  assert.match(queries.USER_2, /^query USER_2\{/);
  assert.match(queries.USER_3, /^query User\{/);
});

test("only the Directus helper fields are left out", async () => {
  const { fragments } = await run("directus");
  assert.match(fragments.Note, /call_func/);
  assert.doesNotMatch(fragments.Note, /createdAt_func/);
  assert(!("datetime_functions" in fragments));
});

test("random schemas", async () => {
  let seed = 1;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const pick = (list) => list[random(list.length)];
  const wrap = (t) => pick([t, `${t}!`, `[${t}]`, `[${t}!]!`, `[[${t}]!]`]);

  for (let round = 0; round < 25; round++) {
    const objects = [...Array(2 + random(8))].map((_, i) => `T${i}`);
    const all = [...objects, "Un", "If", "Int", "String", "En", "Query"];
    const names = ["a", "b", "c", "d", "e"];
    const args = () => pick(["", "", "", "(x: Int)", "(x: Int!)", "(x: Int! = 1)"]);
    const fields = () =>
      names
        .slice(0, 1 + random(5))
        .map((name) => `${name}${args()}: ${wrap(pick(all))}`)
        .join(" ");
    const shared = `i: ${wrap(pick(all))} j${args()}: ${wrap(pick(all))}`;
    const implementers = objects.filter(() => random(2));
    const sdl = `
      enum En { A }
      interface If { ${shared} }
      union Un = ${objects.filter((o, i) => i === 0 || random(2)).join(" | ")}
      type Query { ${fields()} }
      type Mutation { ${fields()} }
      ${objects
        .map((name) =>
          implementers.includes(name)
            ? `type ${name} implements If { ${shared} ${fields()} }`
            : `type ${name} { ${fields()} }`
        )
        .join("\n")}
    `;
    try {
      check(await generate(sdl));
    } catch (err) {
      err.message += `\n${sdl}`;
      throw err;
    }
  }
});

test("running it again removes old code, and nothing else", async () => {
  const dir = tmpDir();
  const { destinationPath } = await generate(schemas.basic, dir);
  fs.writeFileSync(path.join(destinationPath, "mine.ts"), "export {};");
  await generate(schemas.scalarsOnly, dir);
  assert(!fs.existsSync(path.join(destinationPath, "mutations")));
  assert(fs.existsSync(path.join(destinationPath, "mine.ts")));
});

test("the paths can have any extension, folder or character", async () => {
  const dir = path.join(tmpDir(), "[id] (app)", "new");
  const schemaFile = path.join(dir, "generated", "schema.txt");
  check(await generate(schemas.basic, dir, { schemaFile }));
  assert(fs.existsSync(schemaFile));
});

test("the headers are sent", async () => {
  let headers;
  await withServer(
    (req, res) => {
      headers = req.headers;
      res.end("{}");
    },
    (graphqlUrl) =>
      assert.rejects(
        generator({
          graphqlUrl,
          headers: { Authorization: "Bearer x" },
          schemaFile: path.join(tmpDir(), "s"),
          destinationPath: tmpDir(),
        })
      )
  );
  assert.strictEqual(headers.authorization, "Bearer x");
});

test("errors are explained and keep the previous code", async () => {
  const { dir, destinationPath } = await generate(schemas.basic);
  const schemaFile = path.join(dir, "schema.graphql");
  for (const [status, response, expected] of [
    [401, '{"errors":[{"message":"Bad token"}]}', /HTTP 401.*Bad token/],
    [502, "<html>Bad gateway</html>", /did not return JSON.*HTTP 502/],
    [200, '{"data":null}', /no schema/],
    [200, "null", /no schema/],
  ]) {
    await withServer(
      (req, res) => {
        res.statusCode = status;
        res.end(response);
      },
      (graphqlUrl) =>
        assert.rejects(
          generator({ graphqlUrl, schemaFile, destinationPath }),
          expected
        )
    );
  }
  assert(fs.existsSync(path.join(destinationPath, "queries/index.ts")));
  await assert.rejects(generator({}), /"graphqlUrl" is required/);
});
