import { createRouter as createTanStackRouter, lazyRouteComponent } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  return createTanStackRouter({
    routeTree,
    defaultPreload: 'intent',
    scrollRestoration: true,
    basepath: import.meta.env.BASE_URL,
    // most visits never render it
    defaultNotFoundComponent: lazyRouteComponent(
      () => import('@/components/not-found'),
      'NotFound',
    ),
  });
}
