import { createFileRoute, Link } from '@tanstack/react-router';
import { HomeLayout } from 'fumadocs-ui/layouts/home';
import { Card, Cards } from 'fumadocs-ui/components/card';
import { baseOptions } from '@/lib/layout.shared';

export const Route = createFileRoute('/')({
  component: Home,
});

function Home() {
  return (
    <HomeLayout {...baseOptions()}>
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-16">
        <div className="max-w-2xl text-center">
          <h1 className="text-3xl font-medium sm:text-4xl">
            Linode Typescript SDK
          </h1>
          <p className="mt-4 text-base text-fd-muted-foreground sm:text-lg">
            <u>Unofficial</u> TypeScript packages for building with the Linode API.
          </p>
          <Link
            to="/docs/$"
            params={{
              _splat: '',
            }}
            className="mt-6 inline-flex rounded-lg bg-fd-primary px-4 py-2 text-sm font-medium text-fd-primary-foreground"
          >
            Get started
          </Link>
        </div>

        <Cards className="mt-12 w-full max-w-2xl">
          <Card
            title="@bnussman/linode-api"
            description="Typed clients, schemas, and API helpers for the Linode API."
            href="/docs/api"
          />
          <Card
            title="@bnussman/linode-search"
            description="Turn human-readable searches into Linode API filters."
            href="/docs/search"
          />
          <Card
            title="OpenAPI reference"
            description="Browse the Linode API documentation and try out endpoints in your browser."
            href="/docs/openapi/profile/get-profile"
            className="col-span-full"
          />
        </Cards>
      </div>
    </HomeLayout>
  );
}
