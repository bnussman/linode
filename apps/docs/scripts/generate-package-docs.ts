import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from '../../../packages/api/node_modules/typescript/lib/typescript.js';

interface PackageDocsConfig {
  entryPoint: string;
  outputDirectory: string;
}

interface CategoryConfig {
  slug: 'api' | 'tanstack-query' | 'schemas' | 'types';
  title: string;
  description: string;
}

interface TanStackQueryCategoryConfig {
  slug: 'query-keys' | 'query-options' | 'mutation-options';
  title: string;
  description: string;
}

interface SymbolSource {
  file: string;
  line: number;
}

const docsRoot = fileURLToPath(new URL('../', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

const categories: CategoryConfig[] = [
  {
    slug: 'api',
    title: 'Client',
    description: 'SDK functions and runtime client exports.',
  },
  {
    slug: 'tanstack-query',
    title: 'TanStack Query',
    description: 'TanStack Query helpers for API operations.',
  },
  {
    slug: 'schemas',
    title: 'Schemas',
    description: 'Zod schemas for API data and requests.',
  },
  {
    slug: 'types',
    title: 'Types',
    description: 'TypeScript interfaces and type aliases.',
  },
];

const tanstackQueryCategories: TanStackQueryCategoryConfig[] = [
  {
    slug: 'query-keys',
    title: 'Query Keys',
    description: 'Query key factories for identifying API queries.',
  },
  {
    slug: 'query-options',
    title: 'Query Options',
    description: 'Query options for use with TanStack Query.',
  },
  {
    slug: 'mutation-options',
    title: 'Mutation Options',
    description: 'Mutation options for API operations.',
  },
];

const packages: PackageDocsConfig[] = [
  {
    entryPoint: join(repositoryRoot, 'packages/api/src/index.ts'),
    outputDirectory: join(docsRoot, 'content/docs/api'),
  },
];

function getSymbolKind(symbol: ts.Symbol): string {
  if (symbol.flags & ts.SymbolFlags.Function) return 'Function';
  if (symbol.flags & ts.SymbolFlags.Class) return 'Class';
  if (symbol.flags & ts.SymbolFlags.Interface) return 'Interface';
  if (symbol.flags & ts.SymbolFlags.TypeAlias) return 'Type';
  if (symbol.flags & ts.SymbolFlags.Enum) return 'Enum';
  if (symbol.flags & ts.SymbolFlags.Variable) return 'Variable';
  return 'Export';
}

function getSymbolDescription(
  symbol: ts.Symbol,
  checker: ts.TypeChecker,
): string {
  const description = ts.displayPartsToString(
    symbol.getDocumentationComment(checker),
  );

  return description
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('{', '&#123;')
    .replaceAll('}', '&#125;');
}

function getSymbolSource(symbol: ts.Symbol): SymbolSource | undefined {
  const declaration = symbol.declarations?.[0];
  if (!declaration) return undefined;

  const sourceFile = declaration.getSourceFile();
  const line = sourceFile.getLineAndCharacterOfPosition(declaration.pos).line + 1;

  return {
    file: relative(repositoryRoot, sourceFile.fileName),
    line,
  };
}

function formatTypeSignature(signature: string): string {
  const sourceFile = ts.createSourceFile(
    'api-reference.ts',
    `type __Doc = ${signature};`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const formatted = ts
    .createPrinter({ newLine: ts.NewLineKind.LineFeed })
    .printFile(sourceFile)
    .replace(/^type __Doc =\s*/, '')
    .replace(/;\s*$/, '')
    .trim();

  return formatted.replaceAll('```', '~~~');
}

function getCategory(
  symbol: ts.Symbol,
  source: SymbolSource | undefined,
): CategoryConfig['slug'] {
  if (source?.file.endsWith('/zod.gen.ts')) return 'schemas';

  if (
    symbol.flags &
    (ts.SymbolFlags.Class |
      ts.SymbolFlags.Enum |
      ts.SymbolFlags.Interface |
      ts.SymbolFlags.TypeAlias)
  ) {
    return 'types';
  }

  if (
    source?.file.endsWith('/sdk.gen.ts') ||
    source?.file.endsWith('/client.gen.ts')
  ) {
    return 'api';
  }

  if (source?.file.endsWith('/@tanstack/react-query.gen.ts')) {
    return 'tanstack-query';
  }

  return 'types';
}

function getPackageExports(
  config: PackageDocsConfig,
): {
  checker: ts.TypeChecker;
  exports: ts.Symbol[];
} {
  const compilerOptions: ts.CompilerOptions = {
    allowJs: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
  };
  const program = ts.createProgram({
    rootNames: [config.entryPoint],
    options: compilerOptions,
  });
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(config.entryPoint);

  if (!sourceFile) {
    throw new Error(`Unable to load package entry point: ${config.entryPoint}`);
  }

  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  if (!moduleSymbol) {
    throw new Error(`Unable to inspect package entry point: ${config.entryPoint}`);
  }

  const exports = checker
    .getExportsOfModule(moduleSymbol)
    .map((symbol) =>
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol,
    )
    .filter(
      (symbol, index, symbols) =>
        symbols.findIndex((candidate) => candidate.name === symbol.name) ===
        index,
    )
    .sort((left, right) => left.name.localeCompare(right.name));

  return { checker, exports };
}

function generateSymbolSection(
  symbol: ts.Symbol,
  checker: ts.TypeChecker,
): string {
  const declaration = symbol.declarations?.[0];
  const type =
    symbol.flags &
    (ts.SymbolFlags.Class |
      ts.SymbolFlags.Enum |
      ts.SymbolFlags.Interface |
      ts.SymbolFlags.TypeAlias)
      ? checker.getDeclaredTypeOfSymbol(symbol)
      : declaration
        ? checker.getTypeOfSymbolAtLocation(symbol, declaration)
        : checker.getTypeOfSymbol(symbol);
  const signature = formatTypeSignature(
    checker.typeToString(
      type,
      declaration,
      ts.TypeFormatFlags.NoTruncation |
        ts.TypeFormatFlags.InTypeAlias |
        ts.TypeFormatFlags.UseFullyQualifiedType,
    ),
  );
  const description = getSymbolDescription(symbol, checker);
  const source = getSymbolSource(symbol);
  const sourceLink = source
    ? `\n\n_Source: [${source.file}:${source.line}](https://github.com/bnussman/linode/blob/main/${source.file}#L${source.line})_`
    : '';

  return `## \`${symbol.name}\`

**${getSymbolKind(symbol)}**

${description ? `${description}\n\n` : ''}\`\`\`ts
${signature}
\`\`\`${sourceLink}`;
}

function generateCategoryPage(
  config: PackageDocsConfig,
  category: CategoryConfig | TanStackQueryCategoryConfig,
  symbols: ts.Symbol[],
  checker: ts.TypeChecker,
): string {
  const sections = symbols.map((symbol) =>
    generateSymbolSection(symbol, checker),
  );

  return `---
title: ${category.title}
description: ${category.description}
---

${category.description}

${sections.join('\n\n')}
`;
}

function generateTanStackQueryIndexPage(): string {
  const cards = tanstackQueryCategories
    .map(
      (category) =>
        `  <Card
    title="${category.title}"
    description="${category.description}"
    href="/docs/api/tanstack-query/${category.slug}"
  />`,
    )
    .join('\n');

  return `---
title: TanStack Query
description: TanStack Query helpers for API operations.
---

Generated helpers for querying and mutating Linode API resources with TanStack Query.

<Cards>
${cards}
</Cards>
`;
}

function getTanStackQueryCategory(
  symbol: ts.Symbol,
): TanStackQueryCategoryConfig['slug'] | undefined {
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

for (const config of packages) {
  const { checker, exports } = getPackageExports(config);
  const groupedExports = new Map<CategoryConfig['slug'], ts.Symbol[]>(
    categories.map((category) => [category.slug, []]),
  );

  for (const symbol of exports) {
    const category = getCategory(symbol, getSymbolSource(symbol));
    groupedExports.get(category)?.push(symbol);
  }

  await mkdir(config.outputDirectory, { recursive: true });

  for (const category of categories) {
    if (category.slug === 'tanstack-query') {
      const tanstackQueryDirectory = join(
        config.outputDirectory,
        'tanstack-query',
      );
      const tanstackQueryExports =
        groupedExports.get(category.slug) ?? [];
      const groupedTanStackQueryExports = new Map<
        TanStackQueryCategoryConfig['slug'],
        ts.Symbol[]
      >(tanstackQueryCategories.map((item) => [item.slug, []]));

      for (const symbol of tanstackQueryExports) {
        const subcategory = getTanStackQueryCategory(symbol);
        if (subcategory) {
          groupedTanStackQueryExports.get(subcategory)?.push(symbol);
        }
      }

      await rm(join(config.outputDirectory, 'tanstack-query.mdx'), {
        force: true,
      });
      await mkdir(tanstackQueryDirectory, { recursive: true });
      await writeFile(
        join(tanstackQueryDirectory, 'index.mdx'),
        generateTanStackQueryIndexPage(),
        'utf8',
      );

      for (const subcategory of tanstackQueryCategories) {
        await writeFile(
          join(tanstackQueryDirectory, `${subcategory.slug}.mdx`),
          generateCategoryPage(
            config,
            subcategory,
            groupedTanStackQueryExports.get(subcategory.slug) ?? [],
            checker,
          ),
          'utf8',
        );
      }

      continue;
    }

    await writeFile(
      join(config.outputDirectory, `${category.slug}.mdx`),
      generateCategoryPage(
        config,
        category,
        groupedExports.get(category.slug) ?? [],
        checker,
      ),
      'utf8',
    );
  }

  console.log(`Generated ${relative(docsRoot, config.outputDirectory)}`);
}
