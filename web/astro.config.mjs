import { defineConfig } from 'astro/config';

// Static output; deployed by Cloudflare Pages (root directory: web).
export default defineConfig({
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
});
