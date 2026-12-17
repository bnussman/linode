export function getOpenAPIGroup(path: string) {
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
