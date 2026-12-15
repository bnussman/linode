import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ["./src/search.ts"],
  dts: true,
  deps: {
    dts: {
      neverBundle: ['@tanstack/react-query'],
    },
  },
  loader: {
    '.peggy': 'text',
   }
})
