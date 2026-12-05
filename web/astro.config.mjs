import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Static output; deployed by Cloudflare Pages (root directory: web).
export default defineConfig({
  site: 'https://hotelmanga.com',
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [sitemap()],
});
