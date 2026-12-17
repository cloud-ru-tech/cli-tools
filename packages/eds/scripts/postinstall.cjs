#!/usr/bin/env node
'use strict';

// Committed plain-JS shim: `postinstall` runs before any build (and on
// consumers without any build), so it cannot live in `dist/` alone.
//
// pnpm runs `postinstall` of workspace packages too, so the binary is only
// installed for a real consumer install (`.../node_modules/@cloud-ru/cli-eds/...`),
// never during `pnpm install` in the cli-tools monorepo itself.
const fs = require('node:fs');
const path = require('node:path');

const packageRoot = path.resolve(__dirname, '..');

if (!packageRoot.split(path.sep).includes('node_modules')) {
  process.exit(0);
}

const entry = path.join(packageRoot, 'dist', 'cjs', 'install.js');

if (!fs.existsSync(entry)) {
  console.error(
    'eds: installation failed: dist/cjs/install.js is missing; the binary will be downloaded on first run.',
  );
  process.exit(0);
}

require(entry);
