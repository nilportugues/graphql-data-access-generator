const path = require("path");
const fs = require("fs-extra");
const fetch = require("node-fetch");
const {
  getIntrospectionQuery,
  printSchema,
  buildClientSchema,
} = require("graphql");

/**
 * Download the schema of a GraphQL endpoint and save it as SDL.
 */
module.exports = async function downloadSchema(
  filepath,
  graphqlUrl,
  headers = {}
) {
  const response = await fetch(graphqlUrl, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: getIntrospectionQuery(), variables: {} }),
    redirect: "follow",
  });

  const status = `HTTP ${response.status}`;
  const body = await response.text();
  let result;
  try {
    result = JSON.parse(body);
  } catch (err) {
    throw new Error(
      `${graphqlUrl} did not return JSON (${status}): ${body.slice(0, 200)}`
    );
  }

  if (!result || !result.data || !result.data.__schema) {
    const reason =
      result && Array.isArray(result.errors) && result.errors.length > 0
        ? result.errors.map((e) => (e && e.message) || String(e)).join("; ")
        : "the response has no schema";
    throw new Error(
      `Could not download the schema from ${graphqlUrl} (${status}): ${reason}`
    );
  }

  const schema = printSchema(buildClientSchema(result.data));
  fs.mkdirpSync(path.dirname(filepath));
  fs.writeFileSync(filepath, schema);
};
