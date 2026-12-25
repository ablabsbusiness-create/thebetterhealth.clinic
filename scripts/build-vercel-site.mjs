import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, relative, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const repoRoot = resolve(import.meta.dirname, '..');
const outputRoot = resolve(repoRoot, 'vercel-dist');

const publicEntries = [
  'assets',
  'the-better-kid-clinic',
  'the-better-lungs-clinic',
  'index.html',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'llms.txt',
  'CNAME',
  'tos'
];

const sharedEmrEntries = [
  'download',
  'icons',
  'password',
  'download.html',
  'password.html',
  'site.webmanifest',
  'sw.js'
];

const emrApps = [
  { name: 'kid', dir: 'emr/kid', outputPath: 'emr/kid' },
  { name: 'lungs', dir: 'emr/lungs', outputPath: 'emr/lungs' }
  
];

const textExtensions = new Set([
  '.html',
  '.js',
  '.css',
  '.json',
  '.webmanifest',
  '.xml',
  '.txt'
]);

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });

  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed in ${cwd}`);
  }
}

function copyEntry(entry, destinationBase = outputRoot) {
  const source = resolve(repoRoot, entry);

  if (!existsSync(source)) {
    return;
  }

  cpSync(source, resolve(destinationBase, entry), {
    recursive: true,
    force: true
  });
}

function ensureDependencies(appDir) {
  if (existsSync(resolve(appDir, 'node_modules'))) {
    return;
  }

  const hasPackageLock = existsSync(resolve(appDir, 'package-lock.json'));
  run('npm', [hasPackageLock ? 'ci' : 'install'], appDir);
}

function replaceInTextFiles(dir, replacements) {
  for (const name of readdirSync(dir)) {
    const filePath = join(dir, name);
    const stat = statSync(filePath);

    if (stat.isDirectory()) {
      replaceInTextFiles(filePath, replacements);
      continue;
    }

    if (!textExtensions.has(extname(filePath))) {
      continue;
    }

    let content = readFileSync(filePath, 'utf8');
    let nextContent = content;

    for (const [from, to] of replacements) {
      nextContent = nextContent.split(from).join(to);
    }

    if (nextContent !== content) {
      writeFileSync(filePath, nextContent);
    }
  }
}

rmSync(outputRoot, { recursive: true, force: true });
mkdirSync(outputRoot, { recursive: true });

for (const entry of publicEntries) {
  copyEntry(entry);
}

mkdirSync(resolve(outputRoot, 'emr'), { recursive: true });
for (const entry of sharedEmrEntries) {
  copyEntry(`emr/${entry}`);
}

for (const app of emrApps) {
  const appDir = resolve(repoRoot, app.dir);
  ensureDependencies(appDir);
  run('npm', ['run', 'build'], appDir);

  const target = resolve(outputRoot, app.outputPath);
  mkdirSync(target, { recursive: true });
  cpSync(resolve(appDir, 'dist'), target, { recursive: true, force: true });
}

// Each build has a unique identifier, including redeployments of the same commit.
const emrBuildId = randomUUID();
const freshnessScript = readFileSync(resolve(repoRoot, 'scripts/emr-freshness.js'), 'utf8');
writeFileSync(resolve(outputRoot, 'emr', 'build-version.json'), JSON.stringify({ buildId: emrBuildId }));

// Ask browsers with an older clinic worker to check for the network-only replacement.
// Do not reload open forms or clear application storage containing drafts.
const workerUpdateScript = `<script>
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.getRegistrations().then(registrations => {
      for (const registration of registrations) {
        const scope = new URL(registration.scope);
        if (scope.origin === location.origin && ['/emr/', '/emr/kid/', '/emr/lungs/'].includes(scope.pathname)) {
          registration.update().catch(() => {});
        }
      }
    }).catch(() => {});
  }
</script>`;

function requestLegacyWorkerUpdates(directory) {
  for (const name of readdirSync(directory)) {
    const file = join(directory, name);
    if (statSync(file).isDirectory()) {
      requestLegacyWorkerUpdates(file);
    } else if (name.endsWith('.html')) {
      const html = readFileSync(file, 'utf8');
      if (html.toLowerCase().includes('</head>')) {
        const path = relative(outputRoot, file).split(sep).join('/');
        const isClinicPage = /^emr\/(kid|lungs)\//.test(path);
        const guard = isClinicPage
          ? '<script data-emr-build="' + emrBuildId + '">' + freshnessScript + '</script>'
          : '';
        const withGuard = guard ? html.replace('<head>', '<head>' + guard) : html;
        writeFileSync(file, withGuard.replace('</head>', workerUpdateScript + String.fromCharCode(10) + '</head>'));
      }
    }
  }
}

requestLegacyWorkerUpdates(outputRoot);

console.log(`Built combined Vercel output at ${outputRoot}`);
