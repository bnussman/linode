import { OpenAPIV3_1 } from "openapi-types";

const HTTP_METHODS = [
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
] as const;

const CLI_SECTION_REGEX =
  /(?:\n{2,}|^)\*\*CLI\*\*[\s\S]*?(?=\n{2,}\[Learn more\]\([^\n]+\)(?:\n|$)|$)/;

const QUOTED_EMOJI_REGEX =
  /^([ \t]*>[ \t]*)\p{Extended_Pictographic}(?:\uFE0F)?(?:[ \t]+|$)/gmu;

export function transformOperationDescriptions({
  spec,
}: {
  spec: OpenAPIV3_1.Document;
}) {
  for (const pathItem of Object.values(spec.paths ?? {})) {
    if (!pathItem) continue;

    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (operation?.description) {
        operation.description = operation.description
          .replace(CLI_SECTION_REGEX, "")
          .replace(QUOTED_EMOJI_REGEX, "$1");
      }
    }
  }
}
