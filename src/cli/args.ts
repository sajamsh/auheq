/** Lightweight argument parsing for the CLI. */

export type CommandName = 'plan' | 'organize' | 'index' | 'migrate' | 'verify' | 'help';

export interface CliOptions {
  readonly command: CommandName;
  readonly rootDir: string;
  readonly configPath: string;
  readonly manifestPath?: string;
  readonly dryRun: boolean;
  /** Optional exact title/slug/path lookup for the `index` command. */
  readonly find?: string;
  /** Optional category filter for the `organize` command. */
  readonly category?: string;
}

const COMMANDS: readonly CommandName[] = ['plan', 'organize', 'index', 'migrate', 'verify', 'help'];

export class CliArgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliArgError';
  }
}

export function parseArgs(argv: readonly string[]): CliOptions {
  let command: CommandName = 'help';
  let rootDir = process.cwd();
  let configPath = 'config/default.json';
  let manifestPath: string | undefined;
  let find: string | undefined;
  let category: string | undefined;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root' || arg === '--config' || arg === '--manifest' || arg === '--find' || arg === '--category') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) {
        throw new CliArgError(`Missing value for ${arg}`);
      }
      if (arg === '--root') rootDir = value;
      else if (arg === '--config') configPath = value;
      else if (arg === '--manifest') manifestPath = value;
      else if (arg === '--find') find = value;
      else category = value;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      command = 'help';
    } else if (!arg.startsWith('-') && command === 'help') {
      if (!COMMANDS.includes(arg as CommandName)) {
        throw new CliArgError(`Unknown command: ${arg}`);
      }
      command = arg as CommandName;
    } else {
      throw new CliArgError(`Unexpected argument: ${arg}`);
    }
  }
  return { command, rootDir, configPath, manifestPath, find, category, dryRun };
}

export function usageText(): string {
  return [
    'Usage: node src/cli/index.ts <command> [options]',
    '',
    'Commands:',
    '  plan      Generate content-manifest.json from root-level baseline files (no moves)',
    '  organize  Dry-run plan for slug normalization, categorization and duplicate detection',
    '  index     Build/query the content index and report duplicate groups',
    '  migrate   Move baseline files to content/2026 and write the manifest',
    '  verify    Verify migrated files against the manifest checksums',
    '  help      Show this help text',
    '',
    'Options:',
    '  --root <dir>       Workspace root (default: current working directory)',
    '  --config <path>    Config file relative to root (default: config/default.json)',
    '  --manifest <path>  Manifest path override relative to root',
    '  --find <title>     Locate a document by title, slug or path (`index`)',
    '  --category <name>  Restrict the organize plan to one category',
    '  --dry-run          Preview migration without moving files',
  ].join('\n');
}
