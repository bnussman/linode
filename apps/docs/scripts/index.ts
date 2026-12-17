import { generateClientDocs } from './generate-client-docs';
import { generateSchemaDocs } from './generate-schema-docs';
import { generateTanStackQueryDocs } from './generate-tanstack-query-docs';
import { generateTypeDocs } from './generate-type-docs';

await generateClientDocs();
await generateSchemaDocs();
await generateTanStackQueryDocs();
await generateTypeDocs();

console.log('Generated src/components');
