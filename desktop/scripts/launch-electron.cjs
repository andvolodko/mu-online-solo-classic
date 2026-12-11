const { spawn } = require('child_process');
const path = require('path');

require('./check-assets.cjs');

const electronBin = require('electron');
const appRoot = path.resolve(__dirname, '..');
const args = [appRoot, ...process.argv.slice(2)];

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBin, args, {
  stdio: 'inherit',
  env
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});
