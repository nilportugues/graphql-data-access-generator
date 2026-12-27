const {
  getNamedType,
  isAbstractType,
  isCompositeType,
  isInterfaceType,
  isObjectType,
  isRequiredArgument,
} = require("graphql");
const { uniqueName, compareNames } = require("./names");

const VARIANT = {
  DEFAULT: "", // relations are expanded one level
  NO_RELATIONS: "NoNesting", // no relations at all
  DEEP: "DeepNesting", // relations are expanded until they form a cycle
};

const rootTypesOf = (schema) =>
  new Set(
    [
      schema.getQueryType(),
      schema.getMutationType(),
      schema.getSubscriptionType(),
    ].filter(Boolean)
  );

/** Directus adds a `<field>_func: <type>_functions` helper to many fields. */
const isDirectusHelper = (field) =>
  field.name.endsWith("_func") &&
  getNamedType(field.type).name.endsWith("_functions");

/**
 * Group the types that can reach each other (Tarjan's algorithm).
 * @param edges Map of each type to the types its fields lead to
 * @returns Map of each type to the id of its group
 */
const findCycles = (edges) => {
  const index = new Map();
  const low = new Map();
  const group = new Map();
  const stack = [];

  const visit = (type) => {
    index.set(type, index.size);
    low.set(type, index.get(type));
    stack.push(type);
    for (const next of edges.get(type)) {
      if (!index.has(next)) visit(next);
      if (!group.has(next)) {
        low.set(type, Math.min(low.get(type), low.get(next)));
      }
    }
    if (low.get(type) === index.get(type)) {
      let member;
      do {
        member = stack.pop();
        group.set(member, index.get(type));
      } while (member !== type);
    }
  };

  for (const type of edges.keys()) {
    if (!index.has(type)) visit(type);
  }
  return group;
};

/**
 * Generate the fragments of every object, interface and union type.
 * @returns code: contents of the fragments file
 * @returns names: Map of type name to the name of its default fragment
 */
module.exports = function generateFragments(schema) {
  const rootTypes = rootTypesOf(schema);

  /* A fragment has no way to provide arguments, so a field that requires them
     cannot be selected. Root types have no fragment: they contain every
     operation of the API. */
  const isSelectable = (field) =>
    !field.args.some(isRequiredArgument) &&
    !rootTypes.has(getNamedType(field.type)) &&
    !isDirectusHelper(field);

  const fieldsOf = (type) =>
    Object.values(type.getFields()).filter(isSelectable);

  /**
   * Split the fields of a type in the ones it has itself, and the ones that
   * need an inline fragment because they belong to one of its members.
   */
  const describe = (type) => {
    const own = isObjectType(type) || isInterfaceType(type) ? fieldsOf(type) : [];
    if (!isAbstractType(type)) return { own, members: [] };

    const inherited = isInterfaceType(type) ? type.getFields() : {};
    const members = schema
      .getPossibleTypes(type)
      .filter((member) => !rootTypes.has(member))
      .map((member) => ({
        member,
        fields: fieldsOf(member).filter((field) => !(field.name in inherited)),
      }));
    return { own, members };
  };

  const isUnusedDirectusType = (() => {
    const used = new Set();
    for (const type of Object.values(schema.getTypeMap())) {
      if (!isObjectType(type) && !isInterfaceType(type)) continue;
      if (type.name.startsWith("__")) continue;
      const fields = rootTypes.has(type)
        ? Object.values(type.getFields())
        : fieldsOf(type);
      fields.forEach((field) => used.add(getNamedType(field.type)));
    }
    return (type) => type.name.endsWith("_functions") && !used.has(type);
  })();

  const types = Object.values(schema.getTypeMap())
    .filter(isCompositeType)
    .filter((type) => !type.name.startsWith("__"))
    .filter((type) => !rootTypes.has(type))
    .filter((type) => !isUnusedDirectusType(type))
    .sort((a, b) => compareNames(a.name, b.name));

  const descriptions = new Map(types.map((type) => [type, describe(type)]));

  const edges = new Map(
    types.map((type) => {
      const { own, members } = descriptions.get(type);
      const children = [...own, ...members.flatMap(({ fields }) => fields)]
        .map((field) => getNamedType(field.type))
        .filter(isCompositeType);
      return [type, new Set(children)];
    })
  );
  const cycles = findCycles(edges);

  /* Default fragments choose their name first, as those are the ones used by
     the operations. */
  const taken = new Set();
  const fragmentNames = {};
  for (const variant of Object.values(VARIANT)) {
    fragmentNames[variant] = new Map(
      types.map((type) => [type, uniqueName(type.name + variant, taken)])
    );
  }

  /* GraphQL forbids fragments that end up including themselves. The default
     variant only includes the one without relations, so it is always a safe way
     out of a cycle. */
  const childVariant = (type, child, variant) => {
    if (variant === VARIANT.DEFAULT || type === child) {
      return VARIANT.NO_RELATIONS;
    }
    return cycles.get(type) === cycles.get(child)
      ? VARIANT.DEFAULT
      : VARIANT.DEEP;
  };

  const buildFragment = (type, variant) => {
    const { own, members } = descriptions.get(type);
    const dependencies = new Set();

    const print = (field, indent, alias) => {
      const label = alias ? `${alias}: ${field.name}` : field.name;
      const child = getNamedType(field.type);
      if (!isCompositeType(child)) return [`${indent}${label}`];

      const spread =
        fragmentNames[childVariant(type, child, variant)].get(child);
      dependencies.add(spread);
      return [`${indent}${label} {`, `${indent}  ...${spread}`, `${indent}}`];
    };

    const isIncluded = (field) =>
      variant !== VARIANT.NO_RELATIONS ||
      !isCompositeType(getNamedType(field.type));

    const lines = own
      .filter(isIncluded)
      .flatMap((field) => print(field, "  "));

    /* Without __typename there is no telling which member was returned. It is
       also the only field guaranteed to exist when there is nothing else. */
    if (isAbstractType(type) || lines.length === 0) {
      lines.unshift("  __typename");
    }

    /* Fields with the same name in different members must have the same type.
       When they do not, each one gets an alias: `<Member>_<field>`. */
    const included = members.map(({ member, fields }) => ({
      member,
      fields: fields.filter(isIncluded),
    }));
    const typesByName = new Map();
    const responseNames = new Set(own.map((field) => field.name));
    for (const field of included.flatMap(({ fields }) => fields)) {
      responseNames.add(field.name);
      if (!typesByName.has(field.name)) typesByName.set(field.name, new Set());
      typesByName.get(field.name).add(String(field.type));
    }
    for (const { member, fields } of included) {
      if (fields.length === 0) continue;
      lines.push(`  ... on ${member.name} {`);
      for (const field of fields) {
        const alias =
          typesByName.get(field.name).size > 1
            ? uniqueName(`${member.name}_${field.name}`, responseNames)
            : undefined;
        lines.push(...print(field, "    ", alias));
      }
      lines.push("  }");
    }

    const name = fragmentNames[variant].get(type);
    return {
      name,
      dependencies,
      code: `fragment ${name} on ${type.name} {\n${lines.join("\n")}\n}\n`,
    };
  };

  const fragments = new Map(
    types
      .flatMap((type) =>
        Object.values(VARIANT).map((variant) => buildFragment(type, variant))
      )
      .sort((a, b) => compareNames(a.name, b.name))
      .map((fragment) => [fragment.name, fragment])
  );

  /** The fragment itself and all the ones it needs, each of them once. */
  const withDependencies = (name) => {
    /* A Set can grow while it is being iterated */
    const found = new Set([name]);
    for (const current of found) {
      fragments.get(current).dependencies.forEach((dep) => found.add(dep));
    }
    return [...found];
  };

  const constants = [...fragments.values()].map(
    ({ name, code }) => `const __${name} = \`${code}\``
  );
  const exported = [...fragments.keys()].map(
    (name) =>
      `export const ${name} = \`\n${withDependencies(name)
        .map((dep) => `\${__${dep}}`)
        .join("\n")}\n\``
  );

  return {
    code: `${[...constants, ...exported].join("\n\n") || "export {};"}\n`,
    names: new Map(
      types.map((type) => [
        type.name,
        fragmentNames[VARIANT.DEFAULT].get(type),
      ])
    ),
  };
};
