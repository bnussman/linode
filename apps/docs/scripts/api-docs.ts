import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface OperationSource {
  method: string;
  path: string;
}

export interface GeneratedSection {
  category: string;
  section: string;
}

interface WriteGroupedDocsOptions {
  description: (category: string) => string;
  indexComponent: string;
  pageDirectory: string;
  referenceDirectory: string;
  route: string;
  sections: GeneratedSection[];
}

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const openAPIFile = join(repositoryRoot, 'packages/api/openapi.json');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function normalizeOperationName(name: string): string {
  return name.replaceAll(/[^a-z0-9]/gi, '').toLowerCase();
}

export async function getOperationSources(): Promise<
  Map<string, OperationSource>
> {
  const openAPI = JSON.parse(
    await readFile(openAPIFile, 'utf8'),
  ) as unknown;
  if (!isRecord(openAPI) || !isRecord(openAPI.paths)) {
    throw new Error(`Unable to inspect OpenAPI paths: ${openAPIFile}`);
  }

  const operationSources = new Map<string, OperationSource>();
  for (const [path, pathItem] of Object.entries(openAPI.paths)) {
    if (!isRecord(pathItem)) continue;

    for (const [method, operation] of Object.entries(pathItem)) {
      if (!isRecord(operation)) continue;

      const { operationId } = operation;
      if (typeof operationId === 'string') {
        operationSources.set(normalizeOperationName(operationId), {
          method,
          path,
        });
      }
    }
  }

  return operationSources;
}

export function findOperationSource(
  name: string,
  operationSources: Map<string, OperationSource>,
): OperationSource | undefined {
  const normalizedName = normalizeOperationName(name);
  if (!normalizedName) return undefined;

  const exact = operationSources.get(normalizedName);
  if (exact) return exact;

  for (const [operationName, source] of operationSources) {
    const operationNameWithoutMethod = operationName.replace(
      /^(get|post|put|delete)/,
      '',
    );
    if (
      operationName.endsWith(normalizedName) ||
      normalizedName.endsWith(operationName) ||
      operationNameWithoutMethod.startsWith(normalizedName) ||
      normalizedName.startsWith(operationNameWithoutMethod)
    ) {
      return source;
    }
  }

  return undefined;
}

function getCategorySlug(category: string): string {
  return category
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function generateCategoryPage(
  category: string,
  description: (category: string) => string,
  sections: string[],
): string {
  return `---
title: ${category}
description: ${description(category)}
---

${sections.join('\n\n')}\n`;
}

function generateCategoryIndex(
  categories: string[],
  description: (category: string) => string,
  route: string,
): string {
  const cards = categories
    .map(
      (category) =>
        `  <Card
    title="${category}"
    description="${description(category)}"
    href="${route}/${getCategorySlug(category)}"
  />`,
    )
    .join('\n');

  return `<Cards>\n${cards}\n</Cards>\n`;
}

export async function writeGroupedDocs({
  description,
  indexComponent,
  pageDirectory,
  referenceDirectory,
  route,
  sections,
}: WriteGroupedDocsOptions): Promise<void> {
  const sectionsByCategory = new Map<string, string[]>();
  for (const { category, section } of sections) {
    const categorySections = sectionsByCategory.get(category) ?? [];
    categorySections.push(section);
    sectionsByCategory.set(category, categorySections);
  }

  const categories = [...sectionsByCategory.keys()].sort((left, right) =>
    left.localeCompare(right),
  );

  await mkdir(referenceDirectory, { recursive: true });
  await mkdir(pageDirectory, { recursive: true });
  await Promise.all([
    ...categories.map((category) =>
      writeFile(
        join(pageDirectory, `${getCategorySlug(category)}.mdx`),
        generateCategoryPage(
          category,
          description,
          sectionsByCategory.get(category) ?? [],
        ),
        'utf8',
      ),
    ),
    writeFile(
      join(referenceDirectory, indexComponent),
      generateCategoryIndex(categories, description, route),
      'utf8',
    ),
  ]);
}
