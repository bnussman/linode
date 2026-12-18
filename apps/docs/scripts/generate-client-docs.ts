import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript/async';
import { getExampleArgument } from './example-values';

interface SymbolSource {
  file: string;
  line: number;
}

const docsRoot = fileURLToPath(new URL('../', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entryPoint = join(repositoryRoot, 'packages/api/src/index.ts');
const referenceDirectory = join(docsRoot, 'src/components');
const typeFlags =
  ts.SymbolFlags.Class |
  ts.SymbolFlags.Enum |
  ts.SymbolFlags.Interface |
  ts.SymbolFlags.TypeAlias;
const httpMethodOrder = ['get', 'post', 'put', 'delete'] as const;

function compareClientSymbols(left: ts.Symbol, right: ts.Symbol): number {
  const leftMethod = httpMethodOrder.findIndex((method) =>
    left.name.startsWith(method),
  );
  const rightMethod = httpMethodOrder.findIndex((method) =>
    right.name.startsWith(method),
  );

  return (
    (leftMethod === -1 ? httpMethodOrder.length : leftMethod) -
      (rightMethod === -1 ? httpMethodOrder.length : rightMethod) ||
    left.name.localeCompare(right.name)
  );
}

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
    .replaceAll('{', '&#123;')
    .replaceAll('}', '&#125;');
}

async function generateFunctionExample(
  symbol: ts.Symbol,
  type: ts.Type,
  checker: ts.Checker,
  project: ts.Project,
): Promise<string | undefined> {
  const argument = await getExampleArgument(type, checker, project);
  const [signature] = await checker.getSignaturesOfType(
    type,
    ts.SignatureKind.Call,
  );
  if (!signature) return undefined;

  return `import { ${symbol.name} } from "@bnussman/linode-api";\n\nconst data = await ${symbol.name}(${argument});\n\nconsole.log(data);`;
}

async function generateSymbolSection(
  symbol: ts.Symbol,
  checker: ts.Checker,
  project: ts.Project,
): Promise<string> {
  const declaration = await symbol.declarations[0]?.resolve(project);
  const type =
    symbol.flags & typeFlags
      ? await checker.getDeclaredTypeOfSymbol(symbol)
      : declaration
        ? await checker.getTypeOfSymbolAtLocation(symbol, declaration)
        : await checker.getTypeOfSymbol(symbol);
  const example = await generateFunctionExample(
    symbol,
    type,
    checker,
    project,
  );
  const description = await getSymbolDescription(symbol, checker);
  const source = await getSymbolSource(symbol, project);
  const sourceLink = source
    ? `_Source: [${source.file}:${source.line}](https://github.com/bnussman/linode/blob/main/${source.file}#L${source.line})_`
    : '';

  return `### \`${symbol.name}\`

${description ? `${description}\n\n` : ''}

${example ? `\`\`\`ts twoslash\n${example}\n\`\`\`` : ''}
`;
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
      .sort(compareClientSymbols);

    const symbols: ts.Symbol[] = [];
    for (const symbol of exports) {
      const source = await getSymbolSource(symbol, project);
      if (source?.file.endsWith('/zod.gen.ts')) continue;
      if (symbol.flags & typeFlags) continue;
      if (source?.file.endsWith('/sdk.gen.ts')) {
        symbols.push(symbol);
      }
    }

    const sections = await Promise.all(
      symbols.map((symbol) =>
        generateSymbolSection(symbol, checker, project),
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
