import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const publicData = path.join(root, 'public', 'data');
const tempData = path.join(root, '.build-public-data');

function localBin(name) {
  const executable = process.platform === 'win32' ? `${name}.cmd` : name;
  return path.join(root, 'node_modules', '.bin', executable);
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(`${path.basename(command)} exited with code ${result.status}`);
  }
}

let movedData = false;

try {
  if (fs.existsSync(publicData)) {
    if (fs.existsSync(tempData)) {
      throw new Error(`${path.basename(tempData)} already exists. Restore or remove it before building.`);
    }

    fs.renameSync(publicData, tempData);
    movedData = true;
    console.log('Temporarily moved public/data out of the web build.');
  }

  run(localBin('tsc'), ['-b']);
  run(localBin('vite'), ['build']);
} finally {
  if (movedData) {
    if (fs.existsSync(publicData)) {
      throw new Error('Cannot restore public/data because a new public/data path already exists.');
    }

    fs.renameSync(tempData, publicData);
    console.log('Restored public/data.');
  }
}
