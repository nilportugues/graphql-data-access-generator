// Every schema here reproduces a shape that has broken the generator.
module.exports = {
  // Plain CRUD schema: scalars, enums, relations, and self references.
  basic: `
    enum Role { ADMIN USER }
    scalar Date
    type Query { user(id: ID!): User users(limit: Int = 10, roles: [Role!]): [User!]! me: User }
    type Mutation { createUser(input: UserInput!): User! deleteUser(id: ID!): Boolean! }
    type Subscription { userCreated: User }
    input UserInput { name: String! role: Role }
    type User { id: ID! name: String role: Role! tags: [String] labels: [String!]! createdAt: Date! posts: [Post!]! manager: User }
    type Post { id: ID! title: String! author: User! matrix: [[Int!]!]! related: [[Post]] comments: [Comment] }
    type Comment { id: ID! post: Post author: User }
  `,

  // Root types that are not called Query/Mutation/Subscription (Hasura), with
  // the same field in the query and the subscription.
  customRoots: `
    schema { query: query_root mutation: mutation_root subscription: subscription_root }
    type query_root { users(limit: Int): [users!]! }
    type mutation_root { insert_users(name: String): users }
    type subscription_root { users(limit: Int): [users!]! }
    type users { id: Int! name: String }
  `,

  rootsNamedConfusingly: `
    schema { query: MutationQuery mutation: QueryMutation }
    type MutationQuery { a: String }
    type QueryMutation { b: String }
  `,

  // Root fields that return scalars, enums or lists of them: no fragments.
  scalarsOnly: `
    enum Color { RED }
    type Query { version: String! colors: [Color!]! add(a: Int!, b: Int!): Int }
  `,

  // Interfaces and unions, at the root and nested, with members whose fields
  // share a name but not a type.
  abstractTypes: `
    interface Node { id: ID }
    interface Named implements Node { id: ID name: String }
    union SearchResult = User | Product | Tag | Empty
    type Query { node(id: ID!): Node nodes: [Node!]! search(q: String!): [SearchResult!]! named: Named holder: Holder }
    type User implements Node & Named { id: ID! name: String age: Int! owner: User meta: UserMeta }
    type Product implements Node { id: ID! name: String! age: String owner: Tag meta: ProductMeta node: Node }
    type Tag { label: String result: SearchResult }
    type Empty { nested: Tag! }
    type UserMeta { v: Int }
    type ProductMeta { v: String }
    type Holder { best: SearchResult! node: Node all: [SearchResult] }
  `,

  // An interface that nothing implements and an alias that is already taken.
  abstractCorners: `
    interface Orphan { id: ID }
    union U = A | B
    type A { x: Int B_x: Boolean A_x: Int }
    type B { x: String }
    type Query { orphan: Orphan u: U }
  `,

  // Relay: types with nothing but relations, and payloads that expose Query.
  relay: `
    type Query { query: Query! users(first: Int, after: String): UserConnection! }
    type Mutation { createUser(name: String): CreateUserPayload }
    type CreateUserPayload { clientMutationId: String user: User query: Query }
    type UserConnection { edges: [UserEdge!]! pageInfo: PageInfo! }
    type UserEdge { node: User! }
    type PageInfo { hasNextPage: Boolean! }
    type User { id: ID! friends(first: Int): UserConnection! }
    type OnlyQuery { query: Query }
  `,

  // Nested fields that cannot be selected without arguments.
  requiredArgs: `
    type Query { user: User wrapper: Wrapper }
    type User { id: ID! avatar(size: Int!): String thumb(size: Int! = 10): String friend(id: ID!): User }
    type Wrapper { only(x: Int!): String }
  `,

  // Names that differ only in case, or that clash with each other once
  // upper-cased or suffixed.
  nameCollisions: `
    enum Order { asc ASC }
    type Query { user: user User: User USER_2: String seo: SEO a: A order: Order }
    type user { id: ID other: User }
    type User { name: String other: user }
    type UserNoNesting { x: Int user: User }
    type SEO { title: String }
    type A { a: Int }
  `,

  // Type names that the TypeScript plugin wants for its own helpers.
  helperTypes: `
    type Query { m(x: Int): Maybe s: Scalars e: Exact q: QueryMArgs }
    type Maybe { id: ID }
    type Scalars { id: ID }
    type Exact { id: ID }
    type QueryMArgs { id: ID }
  `,

  // Type names that are reserved words in JavaScript or GraphQL.
  reservedWords: `
    type Query { delete: delete on: on class: class cls: [class] any: Holder }
    type delete { id: ID }
    type on { id: ID class: class }
    type class { id: ID on: on }
    type Holder { d: delete }
  `,

  // Directus helpers: "*_func: *_functions" is noise, other uses are not.
  directus: `
    type Query { note: Note stats: my_functions }
    type Note { id: ID createdAt: String createdAt_func: datetime_functions call_func: String }
    type datetime_functions { year: Int }
    type my_functions { total: Int }
  `,

  deprecated: `
    type Query { old: String @deprecated(reason: "no") fresh: Thing }
    type Mutation { gone: String @deprecated }
    type Thing { id: ID was: Int @deprecated }
  `,

  descriptions: `
    "Uses \`backticks\`, \${interpolation} and */ comment ends"
    type Query {
      """
      # import Foo from 'bar.graphql'
      Block with \`ticks\` and \${x}
      """
      a("arg \`doc\`" b: String = "\${x}"): T
    }
    "\${T}"
    type T { "\${id}" id: ID }
  `,
};
