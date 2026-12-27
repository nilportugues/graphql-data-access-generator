# GraphQL Data Access Generator

This project's goal is to generate all queries, mutation, subscriptions, fragments and types for any GraphQL schema.

## Installation

This is a development tool, so make sure you install it with `--save-dev` or `-D`.

```
npm install graphql-data-access-generator --save-dev

yarn add -D graphql-data-access-generator
```

## Demo
All code generation can be demo'd by looking into the [example directory](https://github.com/nilportugues/graphql-data-access-generator/tree/main/example)

## Usage

1. Provide a `graphqlUrl` and optionally the required headers to authenticate. 
2. Provide a `schemaFile` location to download the current GraphQL schema.
3. Provide a `destinationPath` where all generated code will be outputed (it will be TypeScript). 

```js
const generator = require('graphql-data-access-generator')

async function main () {
  await generator({
    graphqlUrl: "http://0.0.0.0:8055/graphql",
    schemaFile: "/tmp/schema.graphql",
    headers: { 
      "Authorization": "Bearer graphql-admin" 
    },
    destinationPath: __dirname + "/generated",
  });
}

main()
```

The code from previous runs is replaced. Any other file in `destinationPath` is left alone.

## What is generated

- `queries`, `mutations` and `subscriptions`: one constant for each operation, with its name in upper case. 
- `fragments`: three fragments for each object, interface and union type `T`:
  - `T`: all its fields, and one level of relations. This is the one used by the operations.
  - `TNoNesting`: all its fields, without relations.
  - `TDeepNesting`: all its fields and all levels of relations. GraphQL does not allow recursive fragments, so relations that form a cycle are expanded a limited number of levels.
- `types.ts`: the TypeScript types of the schema.
- `index.ts`: exports everything above, except the fragments.

Some schemas need special treatment for the code to be valid:

- Nested fields with required arguments, and those that return the root types (such as `query: Query`), are not included in the fragments.
- When members of a union or interface have a field with the same name but different types, these get an alias: `Member_field`.
- When a query, a mutation and a subscription share their name, `index.ts` exports the query as `USERS`, and the others as `USERS_MUTATION` and `USERS_SUBSCRIPTION`. 
- Names that only differ in case, or that are reserved words, get a suffix: `USER_2`, `delete_`.

## Development

```
yarn install
yarn test
yarn build
```

## Distribution file

The current bundle size for this repository is around `1MB`. All of it belongs to `dist/index.js`. 

The reason behind this file size is we're using `@vercel/ncc` to generate one file with all the dependencies embedded to the generated `dist/index.js` file. This makes this package have no real dependencies when being installed in your project.

Working with this approach enables us to use this piece of software today and in the future, as we can guarantee it will not collide with different library versions and breaking changes that could potentally be introduced in the future.