// Copies the kuromoji (IPADIC) dictionary into public/kuromoji/<version>/ so the app can
// download it once and cache it. Writes src/generated/kuromojiMeta.json.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(ROOT, 'node_modules', '@patdx', 'kuromoji');
if (!existsSync(pkgDir)) throw new Error('Missing @patdx/kuromoji: run npm install');
const { version: pkgVersion } = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const version = 'k' + pkgVersion.replace(/\W/g, '');

const outRoot = path.join(ROOT, 'public', 'kuromoji');
rmSync(outRoot, { recursive: true, force: true });
const out = path.join(outRoot, version);
mkdirSync(out, { recursive: true });

let bytes = 0;
const files = readdirSync(path.join(pkgDir, 'dict')).filter((f) => f.endsWith('.dat.gz'));
for (const f of files) {
  copyFileSync(path.join(pkgDir, 'dict', f), path.join(out, f));
  bytes += statSync(path.join(out, f)).size;
}
mkdirSync(path.join(ROOT, 'src', 'generated'), { recursive: true });
writeFileSync(
  path.join(ROOT, 'src', 'generated', 'kuromojiMeta.json'),
  JSON.stringify({ version, files, bytes }, null, 2) + '\n',
);
console.log(`kuromoji ${version}: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB`);
