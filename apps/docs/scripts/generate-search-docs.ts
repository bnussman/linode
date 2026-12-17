/// <reference path="../../../packages/search/src/search.d.ts" />

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAPIFilterFromQuery } from '../../../packages/search/src/search.ts';

const docsRoot = fileURLToPath(new URL('../', import.meta.url));
const searchDirectory = join(docsRoot, 'content/docs/search');

type Options = Parameters<typeof getAPIFilterFromQuery>[1];
type Result = ReturnType<typeof getAPIFilterFromQuery>;

function serializeResult(result: Result): string {
  return JSON.stringify(
    {
      filter: result.filter,
      error: result.error
        ? {
            name: result.error.name,
            message: result.error.message,
          }
        : null,
    },
    null,
    2,
  );
}

function renderSnippet(
  query: string,
  options: Options,
  resultText: string,
): string {
  const optionsText = JSON.stringify(options, null, 2).replaceAll(
    '\n',
    '\n  ',
  );

  return `\`\`\`ts twoslash
import { getAPIFilterFromQuery } from '@bnussman/linode-search';

const result = getAPIFilterFromQuery(
  ${JSON.stringify(query)},
  ${optionsText},
);

console.log(result);
\`\`\`

\`\`\`json
${resultText}
\`\`\``;
}

function generateSnippet(
  query: string,
  options: Options,
  result: Result,
): string {
  if (result.error) {
    throw new Error(
      `Unable to generate successful search example for ${JSON.stringify(query)}: ${result.error.message}`,
    );
  }

  return renderSnippet(query, options, serializeResult(result));
}

function generateErrorSnippet(
  query: string,
  options: Options,
  result: Result,
): string {
  if (!result.error) {
    throw new Error(
      `Unable to generate parse error example for ${JSON.stringify(query)}: expected an error`,
    );
  }

  return renderSnippet(query, options, serializeResult(result));
}

export async function generateSearchDocs(): Promise<void> {
  const containsResult = getAPIFilterFromQuery('label: my-linode', {
    searchableFieldsWithoutOperator: [],
  });
  const usageResult = getAPIFilterFromQuery(
    'tags: production or region = us-east',
    { searchableFieldsWithoutOperator: [] },
  );
  const equalResult = getAPIFilterFromQuery('label = my-linode', {
    searchableFieldsWithoutOperator: [],
  });
  const notEqualResult = getAPIFilterFromQuery('status != active', {
    searchableFieldsWithoutOperator: [],
  });
  const greaterThanResult = getAPIFilterFromQuery('size > 20', {
    searchableFieldsWithoutOperator: [],
  });
  const greaterThanOrEqualResult = getAPIFilterFromQuery('size >= 20', {
    searchableFieldsWithoutOperator: [],
  });
  const lessThanResult = getAPIFilterFromQuery('size < 20', {
    searchableFieldsWithoutOperator: [],
  });
  const lessThanOrEqualResult = getAPIFilterFromQuery('size <= 20', {
    searchableFieldsWithoutOperator: [],
  });
  const andResult = getAPIFilterFromQuery(
    'label: prod and size > 20',
    { searchableFieldsWithoutOperator: [] },
  );
  const orResult = getAPIFilterFromQuery(
    'label: prod or size >= 20',
    { searchableFieldsWithoutOperator: [] },
  );
  const defaultFieldsResult = getAPIFilterFromQuery('my-linode-1', {
    searchableFieldsWithoutOperator: ['label', 'tags'],
  });
  const andWithOrResult = getAPIFilterFromQuery(
    'label: prod and (size >= 20 or size <= 10)',
    { searchableFieldsWithoutOperator: [] },
  );
  const nestedResult = getAPIFilterFromQuery(
    '(label: prod and size >= 20) or (label: staging and size < 50)',
    { searchableFieldsWithoutOperator: [] },
  );
  const parseErrorResult = getAPIFilterFromQuery('label: ', {
    searchableFieldsWithoutOperator: [],
  });

  const indexPage = `---
title: Search
description: Turn human-readable search queries into Linode API filters.
---

## Overview

\`@bnussman/linode-search\` parses human-readable search queries into filters accepted by the Linode API v4.

Forked from https://github.com/linode/manager/tree/develop/packages/search

## Installation

\`\`\`sh
bun install @bnussman/linode-search
\`\`\`

## Usage

${generateSnippet(
  'tags: production or region = us-mia',
  { searchableFieldsWithoutOperator: [] },
  usageResult,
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

## Contains (\`:\` or \`~\`)

The contains operator searches for a substring.

${generateSnippet(
  'label: my-linode',
  { searchableFieldsWithoutOperator: [] },
  containsResult,
)}

## Equal (\`=\`)

The equal operator matches an exact value.

${generateSnippet(
  'label = my-linode',
  { searchableFieldsWithoutOperator: [] },
  equalResult,
)}

## Not equal (\`!=\`)

The not equal operator excludes a value.

${generateSnippet(
  'status != active',
  { searchableFieldsWithoutOperator: [] },
  notEqualResult,
)}

## Greater than (\`>\`)

${generateSnippet(
  'size > 20',
  { searchableFieldsWithoutOperator: [] },
  greaterThanResult,
)}

## Greater than or equal (\`>=\`)

${generateSnippet(
  'size >= 20',
  { searchableFieldsWithoutOperator: [] },
  greaterThanOrEqualResult,
)}

## Less than (\`<\`)

${generateSnippet(
  'size < 20',
  { searchableFieldsWithoutOperator: [] },
  lessThanResult,
)}

## Less than or equal (\`<=\`)

${generateSnippet(
  'size <= 20',
  { searchableFieldsWithoutOperator: [] },
  lessThanOrEqualResult,
)}

## And (\`and\`, \`&\`, \`&&\`, or whitespace)

The and operator combines expressions.

${generateSnippet(
  'label: prod and size > 20',
  { searchableFieldsWithoutOperator: [] },
  andResult,
)}

## Or (\`or\`, \`|\`, or \`||\`)

The or operator matches either expression.

${generateSnippet(
  'label: prod or size >= 20',
  { searchableFieldsWithoutOperator: [] },
  orResult,
)}

## Default fields

When a query has no operator, \`searchableFieldsWithoutOperator\` defines the fields searched with \`+contains\`.

${generateSnippet(
  'my-linode-1',
  { searchableFieldsWithoutOperator: ['label', 'tags'] },
  defaultFieldsResult,
)}

## Complex examples

### And with or

${generateSnippet(
  'label: prod and (size >= 20 or size <= 10)',
  { searchableFieldsWithoutOperator: [] },
  andWithOrResult,
)}

### Nested and and or

${generateSnippet(
  '(label: prod and size >= 20) or (label: staging and size < 50)',
  { searchableFieldsWithoutOperator: [] },
  nestedResult,
)}

## Parse error

An incomplete query returns an empty filter and a \`SyntaxError\`.

${generateErrorSnippet(
  'label: ',
  { searchableFieldsWithoutOperator: [] },
  parseErrorResult,
)}
`;

  await mkdir(searchDirectory, { recursive: true });
  await Promise.all([
    writeFile(join(searchDirectory, 'index.mdx'), indexPage, 'utf8'),
    writeFile(join(searchDirectory, 'examples.mdx'), examplesPage, 'utf8'),
    rm(join(searchDirectory, 'getting-started.mdx'), { force: true }),
  ]);
}
