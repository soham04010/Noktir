import { cpSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const srcDir = resolve('src', 'renderer');
const destDir = resolve('dist', 'renderer');

mkdirSync(destDir, { recursive: true });
cpSync(srcDir, destDir, { recursive: true });
