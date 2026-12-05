const fs = require('fs');
const path = require('path');

const webRoot = path.resolve(__dirname, '..', '..', 'web');
const standaloneSrc = path.join(webRoot, '.next', 'standalone');
const staticSrc = path.join(webRoot, '.next', 'static');
const publicSrc = path.join(webRoot, 'public');
const envSrc = path.join(webRoot, '.env.local');

const destRoot = path.resolve(__dirname, '..', 'standalone');

if (!fs.existsSync(standaloneSrc)) {
  console.error('Missing apps/web/.next/standalone. Run "npm run build:web" first!');
  process.exit(1);
}

fs.rmSync(destRoot, { recursive: true, force: true });
fs.cpSync(standaloneSrc, destRoot, { recursive: true, dereference: true });

// Copy .next/static & public into the standalone web directory
const nestedWebDir = fs.existsSync(path.join(destRoot, 'apps', 'web'))
  ? path.join(destRoot, 'apps', 'web')
  : destRoot;

if (fs.existsSync(staticSrc)) {
  fs.cpSync(staticSrc, path.join(nestedWebDir, '.next', 'static'), { recursive: true });
}
if (fs.existsSync(publicSrc)) {
  fs.cpSync(publicSrc, path.join(nestedWebDir, 'public'), { recursive: true });
}
if (fs.existsSync(envSrc)) {
  fs.copyFileSync(envSrc, path.join(nestedWebDir, '.env.local'));
}

console.log('Prepared Electron standalone Next.js bundle at:', destRoot);
