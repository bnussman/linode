import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript/async';

interface PackageDocsConfig {
  entryPoint: string;
  outputDirectory: string;
}

interface CategoryConfig {
  slug: 'client' | 'tanstack-query' | 'schemas' | 'types';
  title: string;
  description: string;
  example?: string;
}

interface TanStackQueryCategoryConfig {
  slug: 'query-keys' | 'query-options' | 'mutation-options';
  title: string;
  description: string;
  example: string;
}

interface SymbolSource {
  file: string;
  line: number;
}

const docsRoot = fileURLToPath(new URL('../', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

const categories: CategoryConfig[] = [
  {
    slug: 'client',
    title: 'Client',
    description: 'SDK functions and runtime client exports.',
    example: `import { client, getAccount } from '@bnussman/linode-api';

client.setConfig({
  auth: () => process.env.LINODE_API_TOKEN,
});

const account = await getAccount();`,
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
    example: `import { zPostLinodeInstanceBody } from '@bnussman/linode-api';

const payload = { type: 'g6-standard-1', region: 'us-mia', label: 'my-linode-1' };

const { error } = zPostLinodeInstanceBody.safeParse(payload);

console.log(error);`,
  },
  {
    slug: 'types',
    title: 'Types',
    description: 'TypeScript interfaces and type aliases.',
    example: `import { getAccount, type Account } from '@bnussman/linode-api';

const account: Account = await getAccount();`,
  },
];

const tanstackQueryCategories: TanStackQueryCategoryConfig[] = [
  {
    slug: 'query-keys',
    title: 'Query Keys',
    description: 'Query key factories for identifying API queries.',
    example: `import { QueryClient } from '@tanstack/react-query';
import { getAccountQueryKey } from '@bnussman/linode-api';

const queryClient = new QueryClient();

await queryClient.invalidateQueries({
  queryKey: getAccountQueryKey(),
});`,
  },
  {
    slug: 'query-options',
    title: 'Query Options',
    description: 'Query options for use with TanStack Query.',
    example: `import { useQuery } from '@tanstack/react-query';
import { getAccountOptions } from '@bnussman/linode-api';

const accountQuery = useQuery(getAccountOptions());`,
  },
  {
    slug: 'mutation-options',
    title: 'Mutation Options',
    description: 'Mutation options for API operations.',
    example: `import { useMutation } from '@tanstack/react-query';
import { putAccountMutation } from '@bnussman/linode-api';

const accountMutation = useMutation(putAccountMutation());

accountMutation.mutate({
  body: {
    company: 'Acme',
  },
});`,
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

async function getSymbolDescription(
  symbol: ts.Symbol,
  checker: ts.Checker,
): Promise<string> {
  const description = await symbol.getDocumentationComment(checker);

  return description
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('{', '&#123;')
    .replaceAll('}', '&#125;');
}

async function getSymbolSource(
  symbol: ts.Symbol,
  project: ts.Project,
): Promise<SymbolSource | undefined> {
  const declaration = await symbol.declarations[0]?.resolve(project);
  if (!declaration) return undefined;

  const sourceFile = declaration.getSourceFile();
  const line = sourceFile.getLineAndCharacterOfPosition(declaration.pos).line + 1;

  return {
    file: relative(repositoryRoot, sourceFile.fileName),
    line,
  };
}

async function formatTypeSignature(
  api: ts.API,
  signature: string,
): Promise<string> {
  const retainedSourceFile = await api.createSourceFile(
    'api-reference.ts',
    `type __Doc = ${signature};`,
    { scriptKind: ts.ScriptKind.TS },
  );
  let formatted: string;

  try {
    formatted = (await api.printer.printFile(retainedSourceFile.sourceFile))
      .replace(/^type __Doc =\s*/, '')
      .replace(/;\s*$/, '')
      .trim();
  } finally {
    await retainedSourceFile.dispose();
  }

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
    return 'client';
  }

  if (source?.file.endsWith('/@tanstack/react-query.gen.ts')) {
    return 'tanstack-query';
  }

  return 'types';
}

async function getPackageExports(
  config: PackageDocsConfig,
): Promise<{
  api: ts.API;
  checker: ts.Checker;
  exports: ts.Symbol[];
  program: ts.Program;
  project: ts.Project;
}> {
  const compilerOptions: ts.RawCompilerOptions = {
    allowJs: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
  };
  const api = new ts.API();
  try {
    const program = await api.createProgram(
      [config.entryPoint],
      compilerOptions,
    );
    const project = program.getProject();
    const checker = project.checker;
    const sourceFile = await program.getSourceFile(config.entryPoint);

    if (!sourceFile) {
      throw new Error(
        `Unable to load package entry point: ${config.entryPoint}`,
      );
    }

    const moduleSymbol = await checker.getSymbolAtLocation(sourceFile);
    if (!moduleSymbol) {
      throw new Error(
        `Unable to inspect package entry point: ${config.entryPoint}`,
      );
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

    return { api, checker, exports, program, project };
  } catch (error) {
    await api.close();
    throw error;
  }
}

async function generateSymbolSection(
  symbol: ts.Symbol,
  checker: ts.Checker,
  project: ts.Project,
  api: ts.API,
): Promise<string> {
  const declaration = await symbol.declarations[0]?.resolve(project);
  const type =
    symbol.flags &
    (ts.SymbolFlags.Class |
      ts.SymbolFlags.Enum |
      ts.SymbolFlags.Interface |
      ts.SymbolFlags.TypeAlias)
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
  const description = await getSymbolDescription(symbol, checker);
  const source = await getSymbolSource(symbol, project);
  const sourceLink = source
    ? `\n\n_Source: [${source.file}:${source.line}](https://github.com/bnussman/linode/blob/main/${source.file}#L${source.line})_`
    : '';

  return `### \`${symbol.name}\`

**${getSymbolKind(symbol)}**

${description ? `${description}\n\n` : ''}\`\`\`ts
${signature}
\`\`\`${sourceLink}`;
}

async function generateCategoryPage(
  config: PackageDocsConfig,
  category: CategoryConfig | TanStackQueryCategoryConfig,
  symbols: ts.Symbol[],
  checker: ts.Checker,
  project: ts.Project,
  api: ts.API,
): Promise<string> {
  const sections = await Promise.all(
    symbols.map((symbol) =>
      generateSymbolSection(symbol, checker, project, api),
    ),
  );

  return `---
title: ${category.title}
description: ${category.description}
---

${category.description}

## Example

\`\`\`ts
${category.example}
\`\`\`

## Reference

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
  const { api, checker, exports, program, project } =
    await getPackageExports(config);

  try {
    const groupedExports = new Map<CategoryConfig['slug'], ts.Symbol[]>(
      categories.map((category) => [category.slug, []]),
    );

    for (const symbol of exports) {
      const category = getCategory(
        symbol,
        await getSymbolSource(symbol, project),
      );
      groupedExports.get(category)?.push(symbol);
    }

    await mkdir(config.outputDirectory, { recursive: true });

    for (const category of categories) {
      if (category.slug === 'client') {
        await rm(join(config.outputDirectory, 'api.mdx'), { force: true });
      }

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
            await generateCategoryPage(
              config,
              subcategory,
              groupedTanStackQueryExports.get(subcategory.slug) ?? [],
              checker,
              project,
              api,
            ),
            'utf8',
          );
        }

        continue;
      }

      await writeFile(
        join(config.outputDirectory, `${category.slug}.mdx`),
        await generateCategoryPage(
          config,
          category,
          groupedExports.get(category.slug) ?? [],
          checker,
          project,
          api,
        ),
        'utf8',
      );
    }

    console.log(`Generated ${relative(docsRoot, config.outputDirectory)}`);
  } finally {
    try {
      await program.dispose();
    } finally {
      await api.close();
    }
  }
}
