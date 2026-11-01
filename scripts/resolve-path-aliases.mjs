import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ? fileURLToPath(new URL(`../${process.argv[2]}/src/`, import.meta.url)) : fileURLToPath(new URL('../dist/', import.meta.url));
const aliases = new Map([
  ['@shared/', 'shared/'],
  ['@database/', 'database/'],
  ['@bot/', 'bot/'],
  ['@dashboard/', 'dashboard/'],
]);

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (entry.isFile() && path.endsWith('.js')) await rewrite(path);
  }));
}

async function rewrite(path) {
  const original = await readFile(path, 'utf8');
  const updated = original.replace(/(['"])(@(?:shared|database|bot|dashboard)\/[^'"\n]+)\1/g, (match, quote, specifier) => {
    const alias = [...aliases].find(([prefix]) => specifier.startsWith(prefix));
    if (!alias) return match;
    const target = specifier.slice(alias[0].length);
    let output = relative(join(path, '..'), join(root, alias[1], target));
    output = output.replaceAll('\\', '/');
    if (!output.startsWith('.')) output = `./${output}`;
    return `${quote}${output}${quote}`;
  });
  if (updated !== original) await writeFile(path, updated);
}

await walk(root);
