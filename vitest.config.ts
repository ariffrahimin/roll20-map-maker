import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __EDITOR_VERSION__: '""' },
  test: { include: ['tests/unit/**/*.test.ts', 'private-packs/*/*.test.ts'], environment: 'node' },
});
