// Copy the non-TypeScript assets (trained crop model, logo) next to the build.
import { cpSync } from 'node:fs';
cpSync('src/data', 'dist/data', { recursive: true });
