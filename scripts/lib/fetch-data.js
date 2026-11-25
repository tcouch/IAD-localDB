// Fetches just the data/ folder of the original IAD repo (no images, no
// node_modules) with a shallow, sparse, blob-filtered git checkout.
// Re-running reuses the checkout and only downloads what changed.
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const git = (cwd, ...args) =>
    execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();

/**
 * @param {object} opts
 * @param {string} opts.repo  Git URL of the source repo
 * @param {string} opts.ref   Branch, tag or commit SHA
 * @param {string} opts.dir   Local checkout directory
 * @returns {{ dataDir: string, commit: string }}
 */
export function fetchData({ repo, ref, dir }) {
    if (!fs.existsSync(path.join(dir, '.git'))) {
        fs.mkdirSync(dir, { recursive: true });
        git(dir, 'init', '-q');
        git(dir, 'remote', 'add', 'origin', repo);
        git(dir, 'sparse-checkout', 'set', 'data');
    } else {
        git(dir, 'remote', 'set-url', 'origin', repo);
    }
    console.log(`Fetching data/ from ${repo} @ ${ref}...`);
    try {
        git(dir, 'fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', ref);
    } catch {
        // git has already printed the reason (bad ref, no network, ...)
        console.error(`Could not fetch ${ref} from ${repo}. Set IAD_DATA_DIR to build from a local data/ folder.`);
        process.exit(1);
    }
    git(dir, 'checkout', '-q', '--force', '--detach', 'FETCH_HEAD');
    return { dataDir: path.join(dir, 'data'), commit: git(dir, 'rev-parse', 'HEAD') };
}
