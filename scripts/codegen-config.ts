import type { CodegenConfig } from '@graphql-codegen/cli';
import type { ClientPresetConfig } from '@graphql-codegen/client-preset';
import { getOperationAST } from 'graphql';

const config: CodegenConfig = {
  overwrite: true,
  schema: './schema.graphql',
  documents: ['src/**/*.ts'],

  ignoreNoDocuments: true,

  generates: {
    'src/graphql/generated/': {
      preset: 'client-preset',
      presetConfig: {
        gqlTagName: 'graphql',
        fragmentMasking: false,

        // Stored on each operation document as `__meta__`, so the client knows the
        // operation without parsing the document at runtime
        onExecutableDocumentNode: (documentNode) => {
          const operation = getOperationAST(documentNode);
          return {
            operationName: operation?.name?.value,
            operationType: operation?.operation,
          };
        },
      } satisfies ClientPresetConfig,
      config: {
        importExtension: '.js',
        // Emit documents as strings instead of ASTs, so the client sends them as they are
        // instead of printing them with the `graphql` library, which then isn't bundled.
        // scripts/codegen-print-documents.js reprints them to the form the client sent before.
        documentMode: 'string',
        skipTypename: false, // Include __typename
        withHooks: false, // Disable React hooks
      },
    },
  },
  // No formatting hook: generated files are gitignored, and formatting them only
  // bloats the published dist (and every bundle of it) with whitespace.
};

export default config;
