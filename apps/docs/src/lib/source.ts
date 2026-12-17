import { llms, loader, type LoaderPlugin } from 'fumadocs-core/source';
import { createElement } from 'react';
import { openapi } from './openapi';
import { docs } from './collections';
import { docsRoute } from './shared';

function createIcon(paths: string[]) {
  return createElement(
    'svg',
    {
      'aria-hidden': true,
      fill: 'none',
      height: 16,
      stroke: 'currentColor',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      strokeWidth: 2,
      viewBox: '0 0 24 24',
      width: 16,
    },
    ...paths.map((d) => createElement('path', { d })),
  );
}

const openapiLabelPlugin: LoaderPlugin = {
  name: 'openapi-label',
  transformPageTree: {
    folder(node, folderPath) {
      if (folderPath === 'openapi') {
        node.name = 'OpenAPI';
      } else if (folderPath.startsWith('openapi/')) {
        node.name = getOpenAPIGroup(folderPath.slice('openapi/'.length));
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
    case 'maintenance':
      return 'Account';
    case 'databases':
      return 'Databases';
    case 'domains':
      return 'Domains';
    case 'images':
      return 'Images';
    case 'iam':
      return 'IAM';
    case 'linodes':
      return 'Linodes';
    case 'kubernetes':
    case 'lke':
      return 'Kubernetes';
    case 'resource-locks':
    case 'locks':
      return 'Resource Locks';
    case 'longview':
      return 'Longview';
    case 'managed':
      return 'Managed';
    case 'monitoring':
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
    case 'placement-groups':
      return 'Placement Groups';
    case 'profile':
      return 'Profile';
    case 'regions':
      return 'Regions';
    case 'support':
      return 'Support';
    case 'stackscripts':
      return 'StackScripts';
    case 'tags':
      return 'Tags';
    case 'volumes':
      return 'Volumes';
    case 'vpc':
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
    icon: (name) => {
      switch (name) {
        case 'package':
          return createIcon([
            'M11 21.73a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.73V7a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 7v9a2 2 0 0 0 1 1.73z',
            'M12 22V12',
            'M3.29 7 12 12l8.71-5',
            'm7.5 4.27 9 5.15',
          ]);
        case 'book':
          return createIcon([
            'M4 19.5A2.5 2.5 0 0 1 6.5 17H20',
            'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
          ]);
      }
    },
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
