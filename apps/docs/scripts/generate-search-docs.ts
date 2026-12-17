/// <reference path="../../../packages/search/src/search.d.ts" />

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAPIFilterFromQuery } from '../../../packages/search/src/search.ts';

const docsRoot = fileURLToPath(new URL('../', import.meta.url));
const searchDirectory = join(docsRoot, 'content/docs/search');

type Options = Parameters<typeof getAPIFilterFromQuery>[1];
type Result = ReturnType<typeof getAPIFilterFromQuery>;

function generateSnippet(
  query: string,
  options: Options,
  result: Result,
): string {
  if (result.error) {
    throw new Error(
      `Unable to generate search example for ${JSON.stringify(query)}: ${result.error.message}`,
    );
  }

  const optionsText = JSON.stringify(options, null, 2).replaceAll(
    '\n',
    '\n  ',
  );

  return `\`\`\`ts
import { getAPIFilterFromQuery } from '@bnussman/linode-search';

const result = getAPIFilterFromQuery(
  ${JSON.stringify(query)},
  ${optionsText},
);

console.log(result);
\`\`\`

\`\`\`json
${JSON.stringify(result, null, 2)}
\`\`\``;
}

export async function generateSearchDocs(): Promise<void> {
  const containsResult = getAPIFilterFromQuery('label: my-linode', {
    searchableFieldsWithoutOperator: [],
  });
  const combinedResult = getAPIFilterFromQuery(
    'label: my-linode-1 and tags: production',
    { searchableFieldsWithoutOperator: [] },
  );
  const defaultFieldsResult = getAPIFilterFromQuery('my-linode-1', {
    searchableFieldsWithoutOperator: ['label', 'tags'],
  });

  const indexPage = `---
title: Search
description: Turn human-readable search queries into Linode API filters.
---

\`@bnussman/linode-search\` parses human-readable search queries into filters accepted by the Linode API v4.

## Explore

<Cards>
  <Card
    title="Getting Started"
    description="Install the package and parse your first search query."
    href="/docs/search/getting-started"
  />
  <Card
    title="Examples"
    description="See common query patterns and their generated API filters."
    href="/docs/search/examples"
  />
</Cards>
`;

  const gettingStartedPage = `---
title: Getting Started
description: Install and use @bnussman/linode-search.
---

## Installation

\`\`\`sh
bun install @bnussman/linode-search
\`\`\`

## Usage

${generateSnippet(
  'tags: production or region: us-east',
  { searchableFieldsWithoutOperator: [] },
  containsResult,
)}

The returned \`filter\` can be passed to a Linode API request as an \`X-Filter\` header.

## Supported operators

| Operator | Aliases | Example | Description |
| --- | --- | --- | --- |
| \`and\` | \`&\`, \`&&\`, whitespace | \`label: prod and size > 20\` | Performs a boolean AND on two expressions. |
| \`or\` | \`\\|\`, \`\\|\\|\` | \`label: prod or size > 20\` | Performs a boolean OR on two expressions. |
| \`>\` | None | \`size > 20\` | Greater than. |
| \`<\` | None | \`size < 20\` | Less than. |
| \`>=\` | None | \`size >= 20\` | Greater than or equal to. |
| \`<=\` | None | \`size <= 20\` | Less than or equal to. |
| \`!=\` | None | \`size != 1024\` | Not equal to. |
| \`=\` | None | \`label = my-linode-1\` | Equal to. |
| \`:\` | \`~\` | \`label: my-linode\` | Contains. |
`;

  const examplesPage = `---
title: Examples
description: Example search queries and their generated API filters.
---

## Contains

The colon operator searches for a substring.

${generateSnippet(
  'label: my-linode',
  { searchableFieldsWithoutOperator: [] },
  containsResult,
)}

## Combine expressions

Use \`and\` or \`or\` to combine expressions.

${generateSnippet(
  'label: my-linode-1 and tags: production',
  { searchableFieldsWithoutOperator: [] },
  combinedResult,
)}

## Search default fields

When a query has no operator, \`searchableFieldsWithoutOperator\` defines the fields searched with \`+contains\`.

${generateSnippet(
  'my-linode-1',
  { searchableFieldsWithoutOperator: ['label', 'tags'] },
  defaultFieldsResult,
)}
`;

  await mkdir(searchDirectory, { recursive: true });
  await Promise.all([
    writeFile(join(searchDirectory, 'index.mdx'), indexPage, 'utf8'),
    writeFile(
      join(searchDirectory, 'getting-started.mdx'),
      gettingStartedPage,
      'utf8',
    ),
    writeFile(join(searchDirectory, 'examples.mdx'), examplesPage, 'utf8'),
  ]);
}
