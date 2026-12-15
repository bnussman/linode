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

function getOpenAPIGroup(path: string) {
  const [root, feature] = path.split('/');

  if (root === 'linode') {
    if (path.includes('/volumes')) return 'Volumes';
    if (feature === 'stackscripts') return 'StackScripts';
    return 'Linodes';
  }

  switch (root) {
    case 'account':
    case 'betas':
    case 'entities':
    case 'iam':
    case 'maintenance':
    case 'profile':
      return 'Account';
    case 'databases':
      return 'Databases';
    case 'domains':
      return 'Domains';
    case 'images':
      return 'Images';
    case 'lke':
      return 'Kubernetes';
    case 'locks':
      return 'Resource Locks';
    case 'longview':
      return 'Longview';
    case 'managed':
      return 'Managed';
    case 'monitor':
      return 'Monitoring';
    case 'network-transfer':
    case 'networking':
      return 'Networking';
    case 'nodebalancers':
      return 'NodeBalancers';
    case 'object-storage':
      return 'Object Storage';
    case 'placement':
      return 'Placement Groups';
    case 'regions':
      return 'Regions';
    case 'support':
      return 'Support';
    case 'tags':
      return 'Tags';
    case 'volumes':
      return 'Volumes';
    case 'vpcs':
      return 'VPC';
    default:
      return 'General';
  }
}

export const source = loader(
  {
    docs: docs.toFumadocsSource(),
    openapi: await openapi.staticSource({
      baseDir: 'openapi',
      groupBy: (entry) =>
        getOpenAPIGroup(
          entry.type === 'operation' ? entry.item.path : entry.item.name,
        ),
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
