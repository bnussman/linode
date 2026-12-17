import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript/async';
import { getOpenAPIGroup } from '../src/lib/openapi-groups';
import { getExampleArgument } from './example-values';

interface SymbolSource {
  file: string;
  line: number;
}

interface OperationSource {
  method: string;
  path: string;
}

const docsRoot = fileURLToPath(new URL('../', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entryPoint = join(repositoryRoot, 'packages/api/src/index.ts');
const referenceDirectory = join(docsRoot, 'src/components');
const clientReferenceDirectory = join(
  docsRoot,
  'content/docs/api/client',
);
const openAPIFile = join(repositoryRoot, 'packages/api/openapi.json');
const httpMethodOrder = ['get', 'post', 'put', 'delete'] as const;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeOperationName(name: string): string {
  return name.replaceAll(/[^a-z0-9]/gi, '').toLowerCase();
}

function getHTTPMethodOrder(method: string): number {
  const order = httpMethodOrder.findIndex(
    (candidate) => candidate === method,
  );
  if (order === -1) {
    throw new Error(`Unable to determine HTTP method: ${method}`);
  }

  return order;
}

async function getOperationPaths(): Promise<Map<string, OperationSource>> {
  const openAPI = JSON.parse(
    await readFile(openAPIFile, 'utf8'),
  ) as unknown;
  if (!isRecord(openAPI) || !isRecord(openAPI.paths)) {
    throw new Error(`Unable to inspect OpenAPI paths: ${openAPIFile}`);
  }

  const operationPaths = new Map<string, OperationSource>();
  for (const [path, pathItem] of Object.entries(openAPI.paths)) {
    if (!isRecord(pathItem)) continue;

    for (const [method, operation] of Object.entries(pathItem)) {
      if (!isRecord(operation)) continue;

      const { operationId } = operation;
      if (typeof operationId === 'string') {
        operationPaths.set(normalizeOperationName(operationId), {
          method,
          path,
        });
      }
    }
  }

  return operationPaths;
}

function getCategorySlug(category: string): string {
  return category
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function generateCategoryPage(
  category: string,
  sections: string[],
): string {
  return `---
title: ${category}
description: API client functions for ${category}.
---

${sections.join('\n\n')}\n`;
}

function generateCategoryIndex(categories: string[]): string {
  const cards = categories
    .map(
      (category) =>
        `  <Card
    title="${category}"
    description="API client functions for ${category}."
    href="/docs/api/client/${getCategorySlug(category)}"
  />`,
    )
    .join('\n');

  return `<Cards>\n${cards}\n</Cards>\n`;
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
      if (source?.file.endsWith('/sdk.gen.ts')) {
        symbols.push(symbol);
      }
    }

    const operationPaths = await getOperationPaths();
    const generatedSections = await Promise.all(
      symbols.map(async (symbol) => {
        const operation = operationPaths.get(
          normalizeOperationName(symbol.name),
        );
        if (!operation) {
          throw new Error(
            `Unable to determine OpenAPI path for client function: ${symbol.name}`,
          );
        }

        return {
          name: symbol.name,
          category: getOpenAPIGroup(operation.path),
          method: operation.method,
          section: await generateSymbolSection(symbol, checker, project),
        };
      }),
    );

    generatedSections.sort((left, right) => {
      const methodDifference =
        getHTTPMethodOrder(left.method) - getHTTPMethodOrder(right.method);
      return methodDifference || left.name.localeCompare(right.name);
    });

    const sectionsByCategory = new Map<string, string[]>();
    for (const { category, section } of generatedSections) {
      const sections = sectionsByCategory.get(category) ?? [];
      sections.push(section);
      sectionsByCategory.set(category, sections);
    }

    const categories = [...sectionsByCategory.keys()].sort((left, right) =>
      left.localeCompare(right),
    );

    await mkdir(referenceDirectory, { recursive: true });
    await mkdir(clientReferenceDirectory, { recursive: true });
    await Promise.all([
      ...categories.map((category) =>
        writeFile(
          join(
            clientReferenceDirectory,
            `${getCategorySlug(category)}.mdx`,
          ),
          generateCategoryPage(
            category,
            sectionsByCategory.get(category) ?? [],
          ),
          'utf8',
        ),
      ),
      writeFile(
        join(referenceDirectory, 'api-client-reference-index.mdx'),
        generateCategoryIndex(categories),
        'utf8',
      ),
    ]);
  } finally {
    try {
      await program?.dispose();
    } finally {
      await api.close();
    }
  }
}
