import { OpenAPIV3_1 } from "openapi-types";
import { propertiesRequiredByDefaultTransform } from "./transform-1";
import { fixNulls } from "./transform-2";
import { moveApiVersionToServerUrl } from "./transform-3";
import { removeBrokenSchemas } from "./transform-4";
import { requiredRequestBodiesTransform } from "./transform-6";
import { transformOperationDescriptions } from "./transform-5";

const OPEN_API_SPEC_URL = 'https://raw.githubusercontent.com/linode/linode-api-openapi/refs/heads/main/openapi.json';

const response = await fetch(OPEN_API_SPEC_URL);

const spec = await response.json() as OpenAPIV3_1.Document;

propertiesRequiredByDefaultTransform({ spec });
requiredRequestBodiesTransform({ spec });
fixNulls({ spec });
moveApiVersionToServerUrl({ spec });
removeBrokenSchemas({ spec });
transformOperationDescriptions({ spec });

await Bun.write('./openapi.json', JSON.stringify(spec, null, 2));

export { };
