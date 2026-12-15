import { createFileRoute, notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { source } from '@/lib/source';
import { docsClient } from '@/lib/collections';
import { openapi } from '@/lib/openapi';
import { OpenAPIPage } from '@/components/api-page';
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  MarkdownCopyButton,
  ViewOptionsPopover,
} from 'fumadocs-ui/layouts/docs/page';
import { getPageImageUrl, gitConfig } from '@/lib/shared';
import { staticFunctionMiddleware } from '@tanstack/start-static-server-functions';
import { Suspense, use } from 'react';
import { useMDXComponents } from '@/components/mdx';
import type { Document } from 'fumadocs-openapi';

const documents = new Map<string, Document>();

const getDocument = createServerFn({
  method: 'GET',
})
  .validator((id: string) => id)
  .middleware([staticFunctionMiddleware])
  .handler(async ({ data: id }) => (await openapi.getSchema(id)).bundled);

export const Route = createFileRoute('/docs/$')({
  component: Page,
  loader: async ({ params }) => {
    const slugs = params._splat?.split('/') ?? [];
    const data = await loader({ data: slugs });
    if (data.type === 'docs') {
      await docsClient.getPage(data.path)?.preload();
    } else {
      const { document: id, payload } = data.props;
      payload.bundled = documents.get(id) ?? (await getDocument({ data: id }));
    }
    return data;
  },
  head: ({ loaderData }) => ({
    meta:
      loaderData?.type === 'docs'
        ? [{ property: 'og:image', content: loaderData.imageUrl }]
        : [],
  }),
});

const loader = createServerFn({
  method: 'GET',
})
  .validator((slugs: string[]) => slugs)
  .middleware([staticFunctionMiddleware])
  .handler(async ({ data: slugs }) => {
    const page = source.getPage(slugs);
    if (!page) throw notFound();

    if (page.type === 'openapi') {
      return {
        type: 'openapi',
        title: page.data.title,
        props: page.data.getOpenAPIPageProps(),
      };
    }

    return {
      type: 'docs',
      path: page.path,
      title: page.data.title,
      description: page.data.description,
      markdownUrl: `${page.url}.md`,
      imageUrl: getPageImageUrl(page).url,
    };
  });

function Content({
  path,
  title,
  description,
  markdownUrl,
}: {
  path: string;
  title: string;
  description?: string;
  markdownUrl: string;
}) {
  const page = docsClient.getPage(path);
  if (!page) throw new Error(`unknown page: ${path}`);

  const { toc } = use(page.load());
  const MDX = page.body;

  return (
    <DocsPage toc={toc}>
      <DocsTitle>{title}</DocsTitle>
      <DocsDescription>{description}</DocsDescription>
      <div className="flex flex-row gap-2 items-center border-b -mt-4 pb-6">
        <MarkdownCopyButton markdownUrl={markdownUrl} />
        <ViewOptionsPopover
          markdownUrl={markdownUrl}
          githubUrl={`https://github.com/${gitConfig.user}/${gitConfig.repo}/blob/${gitConfig.branch}/content/docs/${encodeURI(path)}`}
        />
      </div>
      <DocsBody>
        <MDX components={useMDXComponents()} />
      </DocsBody>
    </DocsPage>
  );
}

function Page() {
  const data = Route.useLoaderData();

  if (data.type === 'openapi') {
    if (typeof window !== 'undefined') {
      documents.set(data.props.document, data.props.payload.bundled!);
    }

    return (
      <DocsPage full>
        <DocsTitle>{data.title}</DocsTitle>
        <DocsBody>
          <OpenAPIPage {...data.props} />
        </DocsBody>
      </DocsPage>
    );
  }

  return (
    <Suspense>
      <Content {...data} />
    </Suspense>
  );
}
