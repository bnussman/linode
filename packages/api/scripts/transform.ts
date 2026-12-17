export const childSchemaRelationships = [
  ['additionalProperties', 'single'],
  ['allOf', 'array'],
  ['anyOf', 'array'],
  ['contains', 'single'],
  ['dependentSchemas', 'objectMap'],
  ['else', 'single'],
  ['if', 'single'],
  ['items', 'singleOrArray'],
  ['oneOf', 'array'],
  ['patternProperties', 'objectMap'],
  ['properties', 'objectMap'],
  ['propertyNames', 'single'],
  ['then', 'single'],
] as const;


type NodeInfo = {
  key: string | number | null;
  node: unknown;
  parent: unknown;
  path: ReadonlyArray<string | number>;
};

/**
 * Recursively walk all schemas in the OpenAPI spec, visiting every object.
 * Calls the visitor with node info for each.
 *
 * @param key - The key of the current node
 * @param node - The current node
 * @param parent - The parent node
 * @param path - The path to the current node
 * @param visitor - Function to call for each visited node
 */
const walkSchemas = ({
  key,
  node,
  parent,
  path,
  visitor,
}: NodeInfo & {
  visitor: (nodeInfo: NodeInfo) => void;
}) => {

  if (!node || typeof node !== 'object' || node instanceof Array) return;


  const value = node as Record<string, unknown>;

  const isResponse = path.includes('responses');
  const isSchema = path.includes('schemas');

  if (
    (isResponse || isSchema) && (
    'type' in value ||
    childSchemaRelationships.some(([keyword]) => keyword in value)
  )) {
    visitor({ key, node, parent, path });
  }


  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'object' && v !== null) {
      if (v instanceof Array) {
        v.forEach((item, index) =>
          walkSchemas({
            key: index,
            node: item,
            parent: v,
            path: [...path, k, index],
            visitor,
          }),
        );
      } else {
        walkSchemas({
          key: k,
          node: v,
          parent: node,
          path: [...path, k],
          visitor,
        });
      }
    }
  }
};

/**
 * Applies the properties required by default transform
 *
 * @param spec - The OpenAPI spec object to transform
 */
export const propertiesRequiredByDefaultTransform = ({
  spec,
}: {
  spec: unknown;
}) => {
  walkSchemas({
    key: null,
    node: spec,
    parent: null,
    path: [],
    visitor: (nodeInfo) => {
      if (
        nodeInfo.node &&
        typeof nodeInfo.node === 'object' &&
        'type' in nodeInfo.node &&
        nodeInfo.node.type === 'object' &&
        'properties' in nodeInfo.node &&
        nodeInfo.node.properties &&
        typeof nodeInfo.node.properties === 'object' &&
        !('required' in nodeInfo.node)
      ) {
        const propKeys = Object.keys(
          nodeInfo.node.properties as Record<string, unknown>,
        );
        if (propKeys.length > 0) {
          (nodeInfo.node as Record<string, unknown>).required = propKeys;
        }
      }
    },
  });
};

export const requiredRequestBodiesTransform = ({
  spec,
}: {
  spec: unknown;
}) => {
  if (!spec || typeof spec !== 'object' || !('paths' in spec)) return;

  const paths = spec.paths;
  if (!paths || typeof paths !== 'object') return;

  for (const pathItem of Object.values(paths)) {
    if (!pathItem || typeof pathItem !== 'object') continue;

    for (const operation of Object.values(pathItem)) {
      if (
        !operation ||
        typeof operation !== 'object' ||
        !('requestBody' in operation)
      ) continue;

      const requestBody = operation.requestBody;
      if (
        !requestBody ||
        typeof requestBody !== 'object' ||
        !('content' in requestBody)
      ) continue;

      const content = requestBody.content;
      if (!content || typeof content !== 'object') continue;

      const hasRequiredSchema = Object.values(content).some((mediaType) => {
        if (
          !mediaType ||
          typeof mediaType !== 'object' ||
          !('schema' in mediaType)
        ) return false;

        const schema = mediaType.schema;
        return (
          schema &&
          typeof schema === 'object' &&
          'required' in schema &&
          Array.isArray(schema.required) &&
          schema.required.length > 0
        );
      });

      if (hasRequiredSchema) {
        (requestBody as Record<string, unknown>).required = true;
      }
    }
  }
};
