'use strict';
// Đối chiếu bản Rust với bản JavaScript: dựng `aisw` bằng cargo rồi chạy CÙNG bộ test CLI (cli, managed, failover, usage, rotation) vào file Rust.
// Dùng: node scripts/rust-parity.js [--skip-build]
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const manifest = path.join(root, 'rust', 'Cargo.toml');
const exe = path.join(root, 'rust', 'target', 'release', process.platform === 'win32' ? 'aisw.exe' : 'aisw');
const run = (cmd, args, env) => spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }).status;

if (!process.argv.includes('--skip-build') && run('cargo', ['build', '--release', '--manifest-path', manifest]) !== 0) process.exit(1);
if (run('cargo', ['test', '--release', '--manifest-path', manifest]) !== 0) process.exit(1);
process.exit(run(process.execPath, ['--test', 'test/cli.test.js', 'test/managed.test.js', 'test/failover.test.js', 'test/usage.test.js', 'test/rotation.test.js'], { AISW_NATIVE: exe }) === 0 ? 0 : 1);
