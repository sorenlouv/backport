// Post-process GraphQL codegen output: reprint every document string with graphql's `print()`.
//
// Why: with `documentMode: 'string'` (see scripts/codegen-config.ts) the client sends each
// generated document as it is. Codegen wraps the printed operation in indentation and
// newlines, and joins fragment definitions with a single newline. Reprinting makes the
// query sent exactly `print()` of the document: compact, and identical to what the client
// sent when it printed document ASTs at runtime.
//
// When: Invoked automatically after codegen via the npm "codegen" script
// (see package.json). Also runs as part of `npm run build`.

import { readFileSync, writeFileSync } from 'node:fs';
import { parse, print } from 'graphql';

const filePath = 'src/graphql/generated/graphql.ts';
const content = readFileSync(filePath, 'utf8');

// the template literal passed to the constructor, e.g. new TypedDocumentString(`query Foo { bar }`, ...)
const documentPattern = /(new TypedDocumentString\()`((?:[^`\\]|\\[\s\S])*)`/g;

const updated = content.replaceAll(
  documentPattern,
  (_match, prefix, literal) => {
    // codegen escapes backslashes and nothing else
    const document = literal.replaceAll(/\\([\s\S])|\$\{/g, (escape, char) => {
      if (char !== '\\') {
        throw new Error(`Unexpected "${escape}" in a document in ${filePath}`);
      }
      return char;
    });

    // escape for the template literal
    const printed = print(parse(document)).replaceAll(
      /\\|`|\$\{/g,
      (char) => `\\${char}`,
    );

    return `${prefix}\`${printed}\``;
  },
);

if (updated !== content) {
  writeFileSync(filePath, updated);
  console.log(`Printed documents in ${filePath}`);
}
