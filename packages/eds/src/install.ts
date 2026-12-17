#!/usr/bin/env node
import { ensureBinary, INSTALL_HINT } from './installer';
import { isInstalledAsDependency } from './lib';

const main = async (): Promise<void> => {
  // Defense in depth: the postinstall shim already skips the monorepo
  // workspace, but never download the binary on an accidental direct run.
  if (!isInstalledAsDependency()) {
    console.info('eds: skipping binary install outside of node_modules');
    return;
  }

  try {
    await ensureBinary({ checksumsTimeoutMs: 15_000 });
  } catch (error) {
    // Best-effort: some package managers block install scripts (pnpm 10 by
    // default), and the launcher installs the binary on first run anyway.
    console.error(`eds: installation failed: ${error instanceof Error ? error.message : String(error)}`);
    console.error('eds: the binary will be downloaded on first run.');
    console.error(`eds: ${INSTALL_HINT}`);
  }
};

main().catch((error: unknown) => {
  console.error(`eds: installation failed: ${error instanceof Error ? error.message : String(error)}`);
});
