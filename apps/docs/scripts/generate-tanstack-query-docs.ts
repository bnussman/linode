import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript/async';
import { getExampleArgument } from './example-values';

interface SymbolSource {
  file: string;
  line: number;
}

type TanStackQueryCategory =
  | 'query-keys'
  | 'query-options'
  | 'mutation-options';

const categories: TanStackQueryCategory[] = [
  'query-keys',
  'query-options',
  'mutation-options',
];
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

function getCategory(symbol: ts.Symbol): TanStackQueryCategory | undefined {
  if (symbol.name === 'QueryKey' || symbol.name.endsWith('QueryKey')) {
    return 'query-keys';
  }

  if (symbol.name.endsWith('Mutation')) {
    return 'mutation-options';
  }

  if (symbol.name.endsWith('Options')) {
    return 'query-options';
  }

  return undefined;
}

function getExample(
  symbolName: string,
  category: TanStackQueryCategory,
  argument: string,
): string {
  if (category === 'query-options') {
    const hook = symbolName.endsWith('InfiniteOptions')
      ? 'useInfiniteQuery'
      : 'useQuery';
    return `import { ${hook} } from '@tanstack/react-query';
import { ${symbolName} } from '@bnussman/linode-api';

const { data, isLoading, error } = ${hook}(${symbolName}(${argument}));`;
  }

  if (category === 'mutation-options') {
    return `import { useMutation } from '@tanstack/react-query';
import { ${symbolName} } from '@bnussman/linode-api';

const { mutateAsync, isPending, error } = useMutation(${symbolName}(${argument}));`;
  }

  return `import { QueryClient } from '@tanstack/react-query';
import { ${symbolName} } from '@bnussman/linode-api';

const queryClient = new QueryClient();

queryClient.invalidateQueries({
  queryKey: ${symbolName}(${argument}),
});`;
}

async function generateSymbolSection(
  symbol: ts.Symbol,
  checker: ts.Checker,
  project: ts.Project,
  category: TanStackQueryCategory,
): Promise<string> {
  const declaration = await symbol.declarations[0]?.resolve(project);
  const type = declaration
    ? await checker.getTypeOfSymbolAtLocation(symbol, declaration)
    : await checker.getTypeOfSymbol(symbol);
  const argument = await getExampleArgument(type, checker, project);
  const source = await getSymbolSource(symbol, project);
  const sourceLink = source
    ? `\n\n_Source: [${source.file}:${source.line}](https://github.com/bnussman/linode/blob/main/${source.file}#L${source.line})_`
    : '';

  return `### \`${symbol.name}\`

\`\`\`ts
${getExample(symbol.name, category, argument)}
\`\`\`${sourceLink}`;
}

export async function generateTanStackQueryDocs(): Promise<void> {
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
      if (!source?.file.endsWith('/@tanstack/react-query.gen.ts')) continue;
      symbols.push(symbol);
    }

    const groupedSymbols = new Map<TanStackQueryCategory, ts.Symbol[]>(
      categories.map((category) => [category, []]),
    );
    for (const symbol of symbols) {
      const category = getCategory(symbol);
      if (category) groupedSymbols.get(category)?.push(symbol);
    }

    await mkdir(referenceDirectory, { recursive: true });
    for (const category of categories) {
      const sections = await Promise.all(
        (groupedSymbols.get(category) ?? []).map((symbol) =>
          generateSymbolSection(symbol, checker, project, category),
        ),
      );
      await writeFile(
        join(referenceDirectory, `api-${category}-reference.mdx`),
        `${sections.join('\n\n')}\n`,
        'utf8',
      );
    }
  } finally {
    try {
      await program?.dispose();
    } finally {
      await api.close();
    }
  }
}
