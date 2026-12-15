import { llms, loader, type LoaderPlugin } from 'fumadocs-core/source';
import { openapi } from './openapi';
import { docs } from './collections';
import { docsRoute } from './shared';

const openapiLabelPlugin: LoaderPlugin = {
  name: 'openapi-label',
  transformPageTree: {
    folder(node, folderPath) {
      if (folderPath === 'openapi') {
        node.name = 'OpenAPI';
      }

      return node;
    },
  },
};

export const source = loader(
  {
    docs: docs.toFumadocsSource(),
    openapi: await openapi.staticSource({
      baseDir: 'openapi',
    }),
  },
  {
    baseUrl: docsRoute,
    plugins: [openapi.loaderPlugin(), openapiLabelPlugin],
  },
);

function hasGetText(
  data: object,
): data is { getText: (format: 'processed') => Promise<string> } {
  return 'getText' in data && typeof data.getText === 'function';
}

export const docsLlms = llms(source, {
  renderPage: async (page) => {
    if (page.type === 'openapi') {
      return JSON.stringify(page.data.getSchema().bundled, null, 2);
    }

    if (!hasGetText(page.data)) {
      throw new Error(`unknown page data for ${page.url}`);
    }

    return `# ${page.data.title} (${page.url})

${await page.data.getText('processed')}`;
  },
});
