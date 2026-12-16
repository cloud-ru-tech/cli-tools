#!/usr/bin/env node
import pc from 'picocolors';
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';

import { greet } from './greet';

const main = async (): Promise<void> => {
  const argv = await yargs(hideBin(process.argv))
    .scriptName('cli-hello')
    .usage('$0 [options]')
    .option('name', {
      alias: 'n',
      type: 'string',
      default: 'world',
      description: 'Name to greet',
    })
    .help()
    .alias('h', 'help')
    .version()
    .alias('v', 'version')
    .parse();

  console.log(pc.green(greet(argv.name)));
};

main().catch((error: unknown) => {
  console.error(pc.red(error instanceof Error ? error.message : String(error)));
  process.exit(1);
});
