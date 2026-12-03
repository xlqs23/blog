import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jobs = new Map();

async function prepare(directory) {
  const source = path.join(directory, 'src/lib/diagram-reader.mjs');
  const output = path.join(directory, 'public/diagram-assets');
  const inputs = await Promise.all([fs.readFile(source), fs.readFile(path.join(directory, 'package-lock.json')), fs.readFile(fileURLToPath(import.meta.url))]);
  const signature = createHash('sha256'); for (const input of inputs) signature.update(input);
  const version = signature.digest('hex');
  const stamp = path.join(output, '.version');
  const names = ['diagram-reader.js', 'diagram-engine.js'];
  if ((await fs.readFile(stamp, 'utf8').catch(() => '')) === version && (await Promise.all(names.map(name => fs.access(path.join(output, name)).then(() => true, () => false)))).every(Boolean)) return output;
  const common = { absWorkingDir: directory, platform: 'browser', format: 'esm', bundle: true, minify: true, target: 'es2022', write: false, legalComments: 'eof', logLevel: 'silent' };
  const reader = await build({ ...common, entryPoints: [source], external: ['./diagram-engine.js'], outfile: path.join(output, names[0]) });
  const engine = await build({ ...common, stdin: { contents: 'export { default } from "mermaid";', resolveDir: directory, sourcefile: 'diagram-engine-entry.js' }, outfile: path.join(output, names[1]) });
  await fs.mkdir(output, { recursive: true });
  for (const file of [...reader.outputFiles, ...engine.outputFiles]) {
    const temporary = `${file.path}.${process.pid}.tmp`;
    await fs.writeFile(temporary, file.contents);
    await fs.rename(temporary, file.path);
  }
  await fs.writeFile(stamp, version);
  return output;
}

export function ensureDiagramBundle(directory = repository) {
  directory = path.resolve(directory);
  if (!jobs.has(directory)) jobs.set(directory, prepare(directory).finally(() => jobs.delete(directory)));
  return jobs.get(directory);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await ensureDiagramBundle();
  console.log('Local diagram assets are ready.');
}
