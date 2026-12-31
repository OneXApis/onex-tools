'use strict';
// Chạy đúng các file *.test.js trong test/ (Node 20 chạy mọi .js trong thư mục nên coi cả file giả lập fake-*.js là test và báo hỏng).
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const dir = path.join(__dirname, '..', 'test');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).map(f => path.join(dir, f));
const r = spawnSync(process.execPath, ['--test', ...files, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status == null ? 1 : r.status);
