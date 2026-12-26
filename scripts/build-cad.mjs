import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const cadDir = join(rootDir, 'cad');
const outModelsDir = join(rootDir, 'public', 'models');
const outQaDir = join(rootDir, 'cad', 'qa');

mkdirSync(outModelsDir, { recursive: true });
mkdirSync(outQaDir, { recursive: true });

const filterArg = process.argv[2];

const scripts = readdirSync(cadDir)
  .filter((f) => f.endsWith('.sculta'))
  .filter((f) => (!filterArg ? true : f.includes(filterArg)))
  .sort();

if (scripts.length === 0) {
  console.error('No matching .sculta scripts found in cad/');
  process.exit(1);
}

const nameMap = {
  '01_exterior_body': 'lancer_body',
  '02_wheels_brakes': 'lancer_wheels',
  '03_engine_drivetrain': 'lancer_engine',
  '04_suspension_chassis': 'lancer_suspension',
  '05_interior_rhd': 'lancer_interior',
  '06_brick_lancer': 'lancer_bricks',
};

let failed = false;

for (const file of scripts) {
  const stem = basename(file, '.sculta');
  const outName = nameMap[stem] ?? stem;
  const scriptPath = join(cadDir, file);
  const glbPath = join(outModelsDir, `${outName}.glb`);
  const qaPath = join(outQaDir, `${outName}_quad.png`);

  console.log(`\n[CAD] Building ${file} -> public/models/${outName}.glb ...`);
  try {
    const stdout = execFileSync(
      'sculta',
      [
        'eval',
        '--strict',
        '--scene',
        '--out',
        glbPath,
        '--render',
        qaPath,
        '--view',
        'quad',
        scriptPath,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const sizeKb = (statSync(glbPath).size / 1024).toFixed(1);
    const lines = stdout.trim().split('\n');
    const summaryTail = lines.slice(-6).join('\n');
    console.log(summaryTail);
    console.log(`[CAD] OK ${outName}.glb (${sizeKb} KB) + QA render cad/qa/${outName}_quad.png`);
  } catch (err) {
    failed = true;
    console.error(`[CAD] FAILED ${file}:`);
    if (err.stdout) console.error(err.stdout.toString());
    if (err.stderr) console.error(err.stderr.toString());
  }
}

if (failed) {
  process.exit(1);
}
console.log('\n[CAD] All modules built cleanly (WT=ok NM=0).');
