import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SyntaxKind, type ParameterDeclaration } from 'typescript/ast';
import * as ts from 'typescript/async';

interface SymbolSource {
  file: string;
  line: number;
}

const exampleInputNames = ['path', 'query', 'body'] as const;

const docsRoot = fileURLToPath(new URL('../', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entryPoint = join(repositoryRoot, 'packages/api/src/index.ts');
const referenceDirectory = join(docsRoot, 'src/components');
const typeFlags =
  ts.SymbolFlags.Class |
  ts.SymbolFlags.Enum |
  ts.SymbolFlags.Interface |
  ts.SymbolFlags.TypeAlias;

async function getSymbolSource(
  symbol: ts.Symbol,
  project: ts.Project,
): Promise<SymbolSource | undefined> {
  const declaration = await symbol.declarations[0]?.resolve(project);
  if (!declaration) return undefined;

  const sourceFile = declaration.getSourceFile();
  return {
    file: relative(repositoryRoot, sourceFile.fileName),
    line: sourceFile.getLineAndCharacterOfPosition(declaration.pos).line + 1,
  };
}

async function getSymbolDescription(
  symbol: ts.Symbol,
  checker: ts.Checker,
): Promise<string> {
  return (await symbol.getDocumentationComment(checker))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('{', '&#123;')
    .replaceAll('}', '&#125;');
}

function getSymbolKind(symbol: ts.Symbol): string {
  if (symbol.flags & ts.SymbolFlags.Function) return 'Function';
  if (symbol.flags & ts.SymbolFlags.Class) return 'Class';
  if (symbol.flags & ts.SymbolFlags.Interface) return 'Interface';
  if (symbol.flags & ts.SymbolFlags.TypeAlias) return 'Type';
  if (symbol.flags & ts.SymbolFlags.Enum) return 'Enum';
  if (symbol.flags & ts.SymbolFlags.Variable) return 'Variable';
  return 'Export';
}

function formatPropertyName(name: string): string {
  return /^[$A-Z_a-z][$\w]*$/.test(name) ? name : JSON.stringify(name);
}

async function getExampleValue(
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

async function generateFunctionExample(
  symbol: ts.Symbol,
  type: ts.Type,
  checker: ts.Checker,
  project: ts.Project,
): Promise<string | undefined> {
  const [signature] = await checker.getSignaturesOfType(
    type,
    ts.SignatureKind.Call,
  );
  const [parameter] = signature ? await signature.getParameters() : [];
  if (!signature) return undefined;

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

  return `import { ${symbol.name} } from "@bnussman/linode-api";\n\nconst data = ${symbol.name}(${argument});\n\nconsole.log(data);`;
}

async function formatTypeSignature(
  api: ts.API,
  signature: string,
): Promise<string> {
  const sourceFile = await api.createSourceFile(
    'api-reference.ts',
    `type __Doc = ${signature};`,
    { scriptKind: ts.ScriptKind.TS },
  );
  let formatted: string;

  try {
    formatted = (await api.printer.printFile(sourceFile.sourceFile))
      .replace(/^type __Doc =\s*/, '')
      .replace(/;\s*$/, '')
      .trim();
  } finally {
    await sourceFile.dispose();
  }

  return formatted.replaceAll('```', '~~~');
}

async function generateSymbolSection(
  symbol: ts.Symbol,
  checker: ts.Checker,
  project: ts.Project,
  api: ts.API,
): Promise<string> {
  const declaration = await symbol.declarations[0]?.resolve(project);
  const type =
    symbol.flags & typeFlags
      ? await checker.getDeclaredTypeOfSymbol(symbol)
      : declaration
        ? await checker.getTypeOfSymbolAtLocation(symbol, declaration)
        : await checker.getTypeOfSymbol(symbol);
  const signature = await formatTypeSignature(
    api,
    await checker.typeToString(
      type,
      declaration,
      ts.TypeFormatFlags.NoTruncation |
        ts.TypeFormatFlags.InTypeAlias |
        ts.TypeFormatFlags.UseFullyQualifiedType,
    ),
  );
  const example = await generateFunctionExample(
    symbol,
    type,
    checker,
    project,
  );
  const description = await getSymbolDescription(symbol, checker);
  const source = await getSymbolSource(symbol, project);
  const sourceLink = source
    ? `\n\n_Source: [${source.file}:${source.line}](https://github.com/bnussman/linode/blob/main/${source.file}#L${source.line})_`
    : '';

  return `### \`${symbol.name}\`

**${getSymbolKind(symbol)}**

${description ? `${description}\n\n` : ''}\`\`\`ts
${signature}
\`\`\`${sourceLink}${example ? `\n\n**Example**\n\n\`\`\`ts twoslash\n${example}\n\`\`\`` : ''}`;
}

export async function generateClientDocs(): Promise<void> {
  const api = new ts.API();
  let program: ts.Program | undefined;

  try {
    program = await api.createProgram([entryPoint], {
      allowJs: true,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
    });

    const project = program.getProject();
    const checker = project.checker;
    const sourceFile = await program.getSourceFile(entryPoint);
    if (!sourceFile) {
      throw new Error(`Unable to load package entry point: ${entryPoint}`);
    }

    const moduleSymbol = await checker.getSymbolAtLocation(sourceFile);
    if (!moduleSymbol) {
      throw new Error(`Unable to inspect package entry point: ${entryPoint}`);
    }

    const moduleExports = await checker.getExportsOfModule(moduleSymbol);
    const exports = (
      await Promise.all(
        moduleExports.map((symbol) =>
          symbol.flags & ts.SymbolFlags.Alias
            ? checker.getAliasedSymbol(symbol)
            : symbol,
        ),
      )
    )
      .filter(
        (symbol, index, symbols) =>
          symbols.findIndex((candidate) => candidate.name === symbol.name) ===
          index,
      )
      .sort((left, right) => left.name.localeCompare(right.name));

    const symbols: ts.Symbol[] = [];
    for (const symbol of exports) {
      const source = await getSymbolSource(symbol, project);
      if (source?.file.endsWith('/zod.gen.ts')) continue;
      if (symbol.flags & typeFlags) continue;
      if (
        source?.file.endsWith('/sdk.gen.ts') ||
        source?.file.endsWith('/client.gen.ts')
      ) {
        symbols.push(symbol);
      }
    }

    const sections = await Promise.all(
      symbols.map((symbol) =>
        generateSymbolSection(symbol, checker, project, api),
      ),
    );

    await mkdir(referenceDirectory, { recursive: true });
    await writeFile(
      join(referenceDirectory, 'api-client-reference.mdx'),
      `${sections.join('\n\n')}\n`,
      'utf8',
    );
  } finally {
    try {
      await program?.dispose();
    } finally {
      await api.close();
    }
  }
}
