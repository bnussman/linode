import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript/async';
import { getOpenAPIGroup } from '../src/lib/openapi-groups';
import {
  findOperationSource,
  getOperationSources,
  writeGroupedDocs,
} from './api-docs';

interface SymbolSource {
  file: string;
  line: number;
}

const docsRoot = fileURLToPath(new URL('../', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const entryPoint = join(repositoryRoot, 'packages/api/src/index.ts');
const referenceDirectory = join(docsRoot, 'src/components');
const schemaDirectory = join(docsRoot, 'content/docs/api/schemas');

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

${description ? `${description}\n\n` : ''}\`\`\`ts
${signature}
\`\`\`${sourceLink}`;
}

function getSchemaOperationName(name: string): string {
  return name
    .replace(/^z(?=[A-Z])/, '')
    .replace(/Schema$/, '')
    .replace(
      /(?:Response|Body|Request|Writable|Data|Error|Errors)+$/,
      '',
    )
    .replace(/^Added/, '')
    .replace(/\d{3}$/, '');
}

export async function generateSchemaDocs(): Promise<void> {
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
      if (source?.file.endsWith('/zod.gen.ts')) symbols.push(symbol);
    }

    const operationSources = await getOperationSources();
    const generatedSections = await Promise.all(
      symbols.map(async (symbol) => {
        const operation = findOperationSource(
          getSchemaOperationName(symbol.name),
          operationSources,
        );

        return {
          category: getOpenAPIGroup(operation?.path ?? ''),
          section: await generateSymbolSection(
            symbol,
            checker,
            project,
            api,
          ),
        };
      }),
    );

    await writeGroupedDocs({
      description: (category) =>
        `Zod schemas for ${category} API operations.`,
      indexComponent: 'api-schemas-reference-index.mdx',
      pageDirectory: schemaDirectory,
      referenceDirectory,
      route: '/docs/api/schemas',
      sections: generatedSections,
    });
  } finally {
    try {
      await program?.dispose();
    } finally {
      await api.close();
    }
  }
}
