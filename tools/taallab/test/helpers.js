// Test helpers: the real dictionary files, read from disk.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createDict } from '../../../assets/js/taallab/dict.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const DICT_DIR = join(root, 'static/taallab/dict');
export const dict = createDict({ load: async (p) => JSON.parse(readFileSync(join(DICT_DIR, p), 'utf8')) });
export const SRC = join(root, 'assets/js/taallab');
