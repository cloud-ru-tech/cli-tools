#!/usr/bin/env node
import { spawn } from 'node:child_process';

import { runInstallCommand } from './install-command';
import { ensureBinary, INSTALL_HINT } from './installer';

const main = async (): Promise<void> => {
  const args = process.argv.slice(2);

  if (args[0] === 'install') {
    process.exitCode = await runInstallCommand(args.slice(1));
    return;
  }

  let binary: string;
  try {
    binary = await ensureBinary();
  } catch (error) {
    console.error(`eds: ${error instanceof Error ? error.message : String(error)}`);
    console.error(`eds: ${INSTALL_HINT}`);
    process.exit(1);
  }

  const child = spawn(binary, args, { stdio: 'inherit' });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => child.kill(signal));
  }

  child.on('error', error => {
    console.error(`eds: failed to start: ${error.message}`);
    process.exitCode = 1;
  });

  child.on('exit', code => {
    process.exitCode = code === null ? 1 : code;
  });
};

export {};

main().catch((error: unknown) => {
  console.error(`eds: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
