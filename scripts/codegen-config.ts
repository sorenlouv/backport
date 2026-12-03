import type { CodegenConfig } from '@graphql-codegen/cli';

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
      },
      config: {
        skipTypename: false, // Include __typename
        withHooks: false, // Disable React hooks
      },
    },
  },
  // No formatting hook: generated files are gitignored, and formatting them only
  // bloats the published dist (and every bundle of it) with whitespace.
};

export default config;
