import { chmodSync, copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, posix, resolve, sep, win32 } from 'node:path';

import { ensureBinary } from './installer';

const STANDALONE_HINT =
  'You can also use the standalone installer: https://github.com/cloud-ru/evolution-devservices-cli#installation';

export const USAGE = `Usage: npx -y @cloud-ru/cli-eds install [options]

Installs the eds binary into a directory on your PATH.

Options:
  -b, --bin-dir <dir>  installation directory (default: $EDS_BIN_DIR or ~/.local/bin)
  -h, --help           show this help

Environment variables:
  EDS_BIN_DIR            installation directory when --bin-dir is not passed
  EDS_VERSION            install a specific eds version (e.g. 0.4.0)
  EDS_NO_UPDATE_CHECK=1  use the cached binary without checking for updates`;

export type ParsedInstallArgs = {
  binDir?: string;
  help: boolean;
};

export type InstallToPathOptions = {
  binDir?: string;
  env?: NodeJS.ProcessEnv;
  platform?: string;
};

export type InstallResult = {
  binDir: string;
  destination: string;
  version: string | null;
  inPath: boolean;
};

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const expandHome = (value: string): string => {
  if (value === '~') {
    return homedir();
  }
  if (value.startsWith(`~${sep}`) || value.startsWith('~/')) {
    return join(homedir(), value.slice(2));
  }
  return value;
};

export function parseInstallArgs(argv: string[]): ParsedInstallArgs {
  let binDir: string | undefined;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '-h' || arg === '--help') {
      help = true;
      continue;
    }

    if (arg === '-b' || arg === '--bin-dir') {
      const value = argv[index + 1];
      if (!value || value.startsWith('-')) {
        throw new Error(`${arg} requires a directory path`);
      }
      binDir = value;
      index += 1;
      continue;
    }

    if (arg.startsWith('--bin-dir=')) {
      const value = arg.slice('--bin-dir='.length);
      if (!value) {
        throw new Error('--bin-dir requires a directory path');
      }
      binDir = value;
      continue;
    }

    throw new Error(`unknown option: ${arg}`);
  }

  return { binDir, help };
}

export function defaultBinDir(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.EDS_BIN_DIR?.trim();
  return fromEnv ? resolve(expandHome(fromEnv)) : join(homedir(), '.local', 'bin');
}

export function binaryName(platform: string = process.platform): string {
  return platform === 'win32' ? 'eds.exe' : 'eds';
}

export function isDirInPath(dir: string, pathValue: string, platform: string = process.platform): boolean {
  const pathApi = platform === 'win32' ? win32 : posix;
  const normalize = (value: string): string => {
    const resolved = pathApi.resolve(value);
    return platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  const target = normalize(dir);

  return pathValue
    .split(platform === 'win32' ? ';' : ':')
    .map(entry => entry.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean)
    .some(entry => normalize(entry) === target);
}

export function pathHint(binDir: string, platform: string = process.platform): string {
  if (platform === 'win32') {
    return `Add ${binDir} to your PATH, for example in PowerShell:\n  $env:PATH = "${binDir};$env:PATH"`;
  }

  const home = homedir();
  const display = binDir === home || binDir.startsWith(`${home}${sep}`) ? `~${binDir.slice(home.length)}` : binDir;
  return (
    `Add ${binDir} to your PATH, for example add this line to ~/.zshrc or ~/.bashrc:\n` +
    `  export PATH="${display}:$PATH"`
  );
}

const copyBinary = (source: string, destination: string): void => {
  if (existsSync(destination) && statSync(destination).isDirectory()) {
    throw new Error(`${destination} is a directory`);
  }

  const temp = `${destination}.${process.pid}.tmp`;
  try {
    copyFileSync(source, temp);
    if (process.platform !== 'win32') {
      chmodSync(temp, 0o755);
    }
    renameSync(temp, destination);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
};

const versionFromBinaryPath = (binary: string): string | null => {
  const version = basename(dirname(binary));
  return version && version !== 'unknown' ? version : null;
};

export async function installToPath(options: InstallToPathOptions = {}): Promise<InstallResult> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const binDir = resolve(expandHome(options.binDir ?? defaultBinDir(env)));
  const source = await ensureBinary({ ignoreCacheTtl: true });
  const destination = join(binDir, binaryName(platform));

  mkdirSync(binDir, { recursive: true });
  try {
    copyBinary(source, destination);
  } catch (error) {
    throw new Error(`cannot write ${destination}: ${errorMessage(error)}`);
  }

  return {
    binDir,
    destination,
    version: versionFromBinaryPath(source),
    inPath: isDirInPath(binDir, env.PATH ?? '', platform),
  };
}

export async function runInstallCommand(argv: string[]): Promise<number> {
  let parsed: ParsedInstallArgs;
  try {
    parsed = parseInstallArgs(argv);
  } catch (error) {
    console.error(`eds: ${errorMessage(error)}`);
    console.error(USAGE);
    return 1;
  }

  if (parsed.help) {
    console.info(USAGE);
    return 0;
  }

  try {
    const result = await installToPath({ binDir: parsed.binDir });
    const version = result.version ? ` (v${result.version})` : '';
    console.info(`eds: installed ${result.destination}${version}`);
    if (!result.inPath) {
      console.info(`eds: ${result.binDir} is not in your PATH`);
      console.info(pathHint(result.binDir));
    }
    console.info('eds: run `eds version` to verify the installation');
    return 0;
  } catch (error) {
    console.error(`eds: installation failed: ${errorMessage(error)}`);
    console.error(`eds: ${STANDALONE_HINT}`);
    return 1;
  }
}
