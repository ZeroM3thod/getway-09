import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'cpanel-deploy');

console.log('1. Building frontend with Vite...');
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
execFileSync(process.execPath, [viteBin, 'build'], { cwd: rootDir, stdio: 'inherit' });

console.log('2. Preparing clean cpanel-deploy directory...');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

console.log('3. Bundling Express server into cpanel-deploy/server.mjs...');
await esbuild.build({
  entryPoints: [path.join(rootDir, 'server.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  outfile: path.join(outDir, 'server.mjs'),
  external: ['express', 'dotenv', 'vite'],
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  minify: false,
  legalComments: 'none',
});

console.log('4. Copying built frontend dist/ into cpanel-deploy/dist/...');
fs.cpSync(path.join(rootDir, 'dist'), path.join(outDir, 'dist'), {
  recursive: true,
  force: true,
});

console.log('5. Writing loader.cjs, lean package.json, and .env.example...');
fs.copyFileSync(path.join(rootDir, 'loader.cjs'), path.join(outDir, 'loader.cjs'));
fs.copyFileSync(path.join(rootDir, '.env.example'), path.join(outDir, '.env.example'));

const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const cpanelPkg = {
  name: 'payment-gateway-kit',
  private: true,
  version: rootPkg.version || '1.0.0',
  type: 'module',
  scripts: {
    start: 'node server.mjs',
  },
  dependencies: {
    dotenv: rootPkg.dependencies?.dotenv || '^17.2.3',
    express: rootPkg.dependencies?.express || '^4.21.2',
  },
};
fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify(cpanelPkg, null, 2) + '\n');

console.log('6. Verifying server.mjs syntax...');
execFileSync(process.execPath, ['--check', path.join(outDir, 'server.mjs')], { stdio: 'inherit' });

console.log('Done! Upload the contents of cpanel-deploy/ to your cPanel Node.js application root.');
