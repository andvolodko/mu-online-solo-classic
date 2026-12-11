const fs = require('fs');
const path = require('path');

const webDir = path.resolve(__dirname, '..', '..', 'web');
const requiredFiles = [
  'index.html',
  'app.js',
  'preloader.js',
  'bg_timer.js',
  'server_worker.js',
  'muserver.js',
  'muserver.wasm',
  'muserver.data',
  'shell_login.js',
  'shell_login.wasm',
  'shell_login.data'
];

let failed = false;
for (const file of requiredFiles) {
  const fullPath = path.join(webDir, file);
  if (!fs.existsSync(fullPath)) {
    console.error(`[check-assets] Missing required file: web/${file}`);
    failed = true;
  }
}

const dataPackPath = path.join(webDir, 'shell_login.data');
if (fs.existsSync(dataPackPath)) {
  const stat = fs.statSync(dataPackPath);
  const head = Buffer.alloc(64);
  const fd = fs.openSync(dataPackPath, 'r');
  const read = fs.readSync(fd, head, 0, 64, 0);
  fs.closeSync(fd);
  const prefix = head.subarray(0, read).toString('utf8');

  if (prefix.startsWith('version https://git-lfs.github.com/spec') || stat.size < 10 * 1024 * 1024) {
    console.error('[check-assets] web/shell_login.data is a Git LFS pointer or incomplete (' + stat.size + ' bytes).');
    console.error('[check-assets] Run one of the following from the repository root before running/building Desktop:');
    console.error('  git lfs pull');
    console.error('  node web/fetch-assets.cjs');
    failed = true;
  } else {
    console.log(`[check-assets] OK: web/shell_login.data (${(stat.size / (1024 * 1024)).toFixed(1)} MB)`);
  }
}

if (failed) {
  process.exit(1);
}
