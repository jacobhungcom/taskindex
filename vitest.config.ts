import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [cloudflareTest({
    wrangler: { configPath: './wrangler.jsonc' },
    // These win over .dev.vars: `npm run setup` writes a SETUP_CODE there, and the tests cover running without one.
    miniflare: { bindings: { ADMIN_TOKEN: 'test-admin-token', DEFAULT_USERNAME: 'owner', SETUP_CODE: '' } }
  })],
  test: { include: ['test/**/*.test.ts'], testTimeout: 10_000 }
});
