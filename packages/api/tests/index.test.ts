import { deleteAlertDefinition, getLinodeInstance, GetLinodeInstanceResponse, postCloneVolume, postDetachVolume, postLkeCluster } from "../src";
import { http, HttpResponse } from 'msw'
import { server } from "./msw";
import { zPostLinodeInstanceBody } from '../src';
import { describe, test, expect, expectTypeOf } from "bun:test";
import { OpenAPIV3_1 } from "openapi-types";
import { transformOperationDescriptions } from "../scripts/transform-operation-descriptions";
import { requiredRequestBodiesTransform } from "../scripts/transform";

describe("OpenAPI transformations", () => {
  test("marks request bodies with required fields as required", () => {
    const requestBody: {
      required?: boolean;
      content: {
        "application/json": {
          schema: {
            required: string[];
            properties: { label: { type: string } };
          };
        };
      };
    } = {
      content: {
        "application/json": {
          schema: {
            required: ["label"],
            properties: { label: { type: "string" } },
          },
        },
      },
    };
    const spec = {
      paths: {
        "/example": {
          post: {
            requestBody,
          },
        },
      },
    };

    requiredRequestBodiesTransform({ spec });

    expect(requestBody.required).toBe(true);
  });

  test("removes CLI examples and quoted emojis from operation descriptions", () => {
    const spec: OpenAPIV3_1.Document = {
      openapi: "3.1.0",
      info: { title: "Test API", version: "1.0.0" },
      paths: {
        "/example": {
          get: {
            description:
              "Operation details.\n\n**CLI**\n\n*First example*\n\n```shell\nlinode-cli example get\n```\n\n*Second example*\n\n```shell\nlinode-cli example get --all\n```\n\n[Learn more](https://example.com/cli)",
            responses: { "200": { description: "OK" } },
          },
        },
        "/unchanged": {
          get: {
            description:
              "An operation without CLI content.\n\n> 📘\n>\n> Keep this informational text.\n\n> 🚧 Take care.\n\n> 👍\n>\n> ❗️ This cannot be undone.",
            responses: { "200": { description: "OK" } },
          },
        },
      },
    };

    transformOperationDescriptions({ spec });

    expect(spec.paths?.["/example"]?.get?.description).toBe(
      "Operation details.\n\n[Learn more](https://example.com/cli)",
    );
    expect(spec.paths?.["/unchanged"]?.get?.description).toBe(
      "An operation without CLI content.\n\n> \n>\n> Keep this informational text.\n\n> Take care.\n\n> \n>\n> This cannot be undone.",
    );
  });
});

describe("TypeScript types", () => {
  test("requires a body for postLkeCluster", () => {
    if (false) {
      // @ts-expect-error postLkeCluster requires a body
      postLkeCluster();
      // @ts-expect-error postLkeCluster body requires its fields
      postLkeCluster({ body: {} });
    }
  });

  test("return type when fetching a Linode", async () => {
    const mockLinode = { id: 1, label: 'linode-1' } as GetLinodeInstanceResponse;

    server.use(
      http.get('https://api.linode.com/v4/linode/instances/:id', () => {
        return HttpResponse.json(mockLinode);
      })
    )

    const linode = await getLinodeInstance({ path: { linodeId: 1 } });

    expect(linode).toStrictEqual(mockLinode);
    expectTypeOf(linode).toExtend<{ id: number, label: string }>();
  });

  test("can override the base URL", async() => {
    getLinodeInstance({
      baseUrl: 'https://api.linode.com/v4beta',
      path: {
        linodeId: 0
      }
    })
  });
});


describe("Validation Schemas", () => {
  test("should not throw if all required params as passed", () => {
    const payload = { region: 'us-east', type: 'g6-standard-1' };

    expect(() => zPostLinodeInstanceBody.parse(payload)).not.toThrow();
  });

  test("should throw if required params are missing", () => {
    const payload = { type: 'g6-standard-1' };

    const { error } = zPostLinodeInstanceBody.safeParse(payload);

    expect(error).toBeDefined();

    const regionFieldError = error?.issues.find(issue => issue.path[0] === 'region');

    expect(regionFieldError).toBeDefined();

    expect(regionFieldError?.message).toBe('Invalid input: expected string, received undefined');

    // Region is the only other required field
    expect(error?.issues).toHaveLength(1);
  });
});