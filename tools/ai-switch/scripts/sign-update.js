'use strict';
// Usage: node scripts/sign-update.js <installer> <path to private Ed25519 PEM outside checkout>
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const [file, pem] = process.argv.slice(2);
const name = path.basename(file);
if (!/^AI-Switch-Setup-\d+\.\d+\.\d+-x64\.exe$/.test(name)) throw Error('Expected Windows x64 installer');
const key = crypto.createPrivateKey(fs.readFileSync(pem));
if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519');
const publicHex = Buffer.from(crypto.createPublicKey(key).export({format:'jwk'}).x,'base64url').toString('hex');
if (publicHex !== process.env.AISW_UPDATE_ED25519) throw Error('Key does not match pinned AISW_UPDATE_ED25519');
const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest();
const signature = crypto.sign(null,Buffer.concat([Buffer.from('OneXApis/onex-tools '+name+'\n'),digest]),key);
fs.writeFileSync(file+'.sig',signature,{flag:'wx'});
