import { SyntaxKind, type ParameterDeclaration } from 'typescript/ast';
import * as ts from 'typescript/async';

const exampleInputNames = ['path', 'query', 'body'] as const;

function formatPropertyName(name: string): string {
  return /^[$A-Z_a-z][$\w]*$/.test(name) ? name : JSON.stringify(name);
}

export async function getExampleValue(
  type: ts.Type,
  checker: ts.Checker,
  depth = 0,
  indent = 0,
): Promise<string> {
  if (depth >= 5 || type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
    return '{}';
  }
  if (type.flags & ts.TypeFlags.StringLike) {
    return JSON.stringify(
      type.isStringLiteralType() ? type.value : 'example',
    );
  }
  if (type.flags & ts.TypeFlags.NumberLike) {
    return type.isNumberLiteralType() ? String(type.value) : '1';
  }
  if (type.flags & ts.TypeFlags.BooleanLike) {
    return type.isBooleanLiteralType() ? String(type.value) : 'true';
  }
  if (type.flags & ts.TypeFlags.BigIntLike) return '1n';
  const typeName = (await type.getSymbol())?.name;
  if (typeName === 'Blob') return 'new Blob()';
  if (typeName === 'File') return 'new File([], "example.png")';
  if (type.isUnionType()) {
    const candidates = (await type.getTypes()).filter(
      (candidate) =>
        !(candidate.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)),
    );
    const candidate = candidates[0];
    return candidate
      ? getExampleValue(candidate, checker, depth + 1, indent)
      : 'undefined';
  }
  if (
    (await checker.isArrayType(type)) ||
    (await checker.isArrayLikeType(type)) ||
    (await checker.isTupleType(type))
  ) {
    return '[]';
  }

  const properties = await checker.getPropertiesOfType(type);
  const values: string[] = [];
  for (const property of properties) {
    if (property.flags & ts.SymbolFlags.Optional) continue;

    const propertyType = await checker.getTypeOfPropertyOfType(
      type,
      property.name,
    );
    if (!propertyType) continue;
    if (propertyType.flags & ts.TypeFlags.Never) continue;
    const value = await getExampleValue(
      propertyType,
      checker,
      depth + 1,
      indent + 1,
    );
    values.push(
      `${'  '.repeat(indent + 1)}${formatPropertyName(property.name)}: ${value}`,
    );
  }

  return values.length
    ? `{\n${values.join(',\n')}\n${'  '.repeat(indent)}}`
    : '{}';
}

export async function getExampleArgument(
  type: ts.Type,
  checker: ts.Checker,
  project: ts.Project,
): Promise<string> {
  const [signature] = await checker.getSignaturesOfType(
    type,
    ts.SignatureKind.Call,
  );
  const [parameter] = signature ? await signature.getParameters() : [];
  if (!signature) return '';

  const inputs: string[] = [];

  if (parameter) {
    const parameterType = await checker.getParameterType(signature, 0);
    const properties = await checker.getPropertiesOfType(parameterType);

    for (const name of exampleInputNames) {
      const property = properties.find((candidate) => candidate.name === name);
      if (!property || property.flags & ts.SymbolFlags.Optional) continue;

      const propertyType = await checker.getTypeOfPropertyOfType(
        parameterType,
        name,
      );
      if (!propertyType) continue;
      if (propertyType.flags & ts.TypeFlags.Never) continue;
      inputs.push(
        `  ${name}: ${await getExampleValue(propertyType, checker, 0, 1)}`,
      );
    }
  }

  const parameterDeclaration = await parameter?.valueDeclaration?.resolve(
    project,
  );
  const parameterIsOptional =
    parameterDeclaration?.kind === SyntaxKind.Parameter
      ? await checker.isOptionalParameter(
          parameterDeclaration as ParameterDeclaration,
        )
      : Boolean(parameter?.flags & ts.SymbolFlags.Optional);
  const argument = inputs.length
    ? `{\n${inputs.join(',\n')}\n}`
    : !parameter || parameterIsOptional
      ? ''
      : '{}';

  return argument;
}
