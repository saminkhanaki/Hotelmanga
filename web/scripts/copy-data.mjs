// Publishes the planner index at /data/index.json (copied at build, never committed twice).
import { mkdirSync, copyFileSync } from 'node:fs';
mkdirSync(new URL('../public/data/', import.meta.url), { recursive: true });
copyFileSync(new URL('../../data/index.json', import.meta.url), new URL('../public/data/index.json', import.meta.url));
