'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {collectFiles} = require('../scripts/publish-release');

test('signed update binds installer name and digest, publisher excludes PEM',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aisw-sign-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const name='AI-Switch-Setup-1.2.3-x64.exe';
  const exe=path.join(dir,name),pem=path.join(dir,'ephemeral.pem');
  const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(pem,privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600});
  fs.writeFileSync(exe,'fixture');
  const pub=Buffer.from(publicKey.export({format:'jwk'}).x,'base64url').toString('hex');
  execFileSync(process.execPath,[require.resolve('../scripts/sign-update.js'),exe,pem],{env:{...process.env,AISW_UPDATE_ED25519:pub}});
  assert.deepEqual(collectFiles(dir).map(f=>f.name).sort(),[name,name+'.sig']);
  const digest=crypto.createHash('sha256').update('fixture').digest();
  const message=Buffer.concat([Buffer.from('OneXApis/onex-tools '+name+'\n'),digest]);
  assert.ok(crypto.verify(null,message,publicKey,fs.readFileSync(exe+'.sig')));
});
