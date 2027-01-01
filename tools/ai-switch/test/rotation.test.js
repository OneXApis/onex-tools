'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const test=require('node:test');
const cli=process.env.AISW_ROTATION_BIN || path.resolve(__dirname,'../rust/target/debug/aisw'+(process.platform==='win32'?'.exe':''));
test('Gemini background probe only returns complete model fractions',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'gemini-probe-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'bundle'));
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({type:'module',version:'0.74.1'}));
 fs.writeFileSync(path.join(root,'bundle','core-FAKE.js'),`
 export const AuthType={LOGIN_WITH_GOOGLE:'google'};
 export function getOauthClient(_,cfg){if(!cfg.isBrowserLaunchSuppressed()||cfg.isInteractive())throw Error();return {}}
 export class CodeAssistServer{
 loadCodeAssist(){return {currentTier:{},cloudaicompanionProject:'test'}}
 retrieveUserQuota({project}){if(project!=='test')throw Error();return {buckets:JSON.parse(process.env.MOCK).map(remainingFraction=>({modelId:'fake',remainingFraction}))}}
 }`);
 const script=fs.readFileSync(path.resolve(__dirname,'../rust/core/src/gemini-quota.mjs'),'utf8');
 for(const mock of [[0,0],[0,0.5],[],[null,0],[2]]){
 const r=spawnSync(process.execPath,['--input-type=module','-e',script,root],{env:{...process.env,MOCK:JSON.stringify(mock)},encoding:'utf8',timeout:5000});
 if(mock.length&&mock.every(n=>Number.isFinite(n)&&n<=1)){assert.equal(r.status,0);assert.deepEqual(JSON.parse(r.stdout),mock)}
 else {assert.equal(r.status,2);assert.equal(r.stdout,'')}
 }
});
const fake=String.raw`
const fs=require('fs'),path=require('path');
const p=process.env.TEST_PROVIDER;
const h=process.env.AI_SWITCH_HOME;
const dir=p==='codex'?process.env.CODEX_HOME||path.join(h,'.codex'):path.join(h,'.gemini');
const id=JSON.parse(fs.readFileSync(path.join(dir,p==='codex'?'auth.json':'google_accounts.json'))).fake;
const out=v=>console.log(JSON.stringify(v));
if(process.argv.includes('app-server')){
  require('readline').createInterface({input:process.stdin}).on('line',l=>{
    const q=JSON.parse(l);if(!q.id)return;
    const pct=id==='a'&&process.env.TEST_FULL?'100':id==='b'?10:80;
    const result=q.id===1?{}:q.id===2?{account:{type:'chatgpt',email:id+'@example.org'}}:
      {ordinaryUsageAllowed:pct!=100,rateLimits:{primary:{usedPercent:Number(pct),windowDurationMins:300,resetsAt:Math.floor(Date.now()/1000)+600}}};
    out({id:q.id,result});
  });
}else{
 const sid='01234567-1234-4123-9123-0123456789ab';
 const prompt=fs.readFileSync(0,'utf8').trim();
 fs.appendFileSync(path.join(h,'calls'),JSON.stringify([id,prompt,process.argv.includes(sid)])+'\n');
 out(p==='codex'?{type:'thread.started',thread_id:sid}:{type:'init',session_id:sid});
 if(prompt==='one'){
 out(p==='codex'?{type:'turn.failed',error:{code:'usage_limit_reached'}}:{type:'result',status:'error',error:{code:'QUOTA_EXHAUSTED'}});
 process.exitCode=1;
 }else out(p==='codex'?{type:'turn.completed'}:{type:'result',status:'success'});
}
`;
for(const p of ['codex','gemini'])for(const full of p==='codex'?[false,true]:[false]){
 test('rotation '+p+(full?' before first turn':' after quota'),{skip:!fs.existsSync(cli)},t=>{
 const h=fs.mkdtempSync(path.join(os.tmpdir(),'rotation-'));
 t.after(()=>fs.rmSync(h,{force:true,recursive:true}));
 const write=(d,n,v)=>{fs.mkdirSync(d,{recursive:true});fs.writeFileSync(path.join(d,n),JSON.stringify(v));};
 const stub=path.join(h,'mock.cjs');fs.writeFileSync(stub,fake);
 for(const id of ['a','b','c']){
 const email=id+'@example.org',d=path.join(h,'.'+p+'-profiles',id);
 write(d,'account.json',{email,id:p==='codex'?'team':email,plan:'team'});
 for(const target of id==='a'?[d,path.join(h,'.'+p)]:[d]){
 if(p==='codex')write(target,'auth.json',{fake:id,tokens:{account_id:'team',id_token:'x.'+Buffer.from(JSON.stringify({email})).toString('base64url')+'.x',refresh_token:'fake'}});
 else{write(target,'google_accounts.json',{fake:id,active:email});write(target,'oauth_creds.json',{refresh_token:'fake'});}
 }
 }
 const env={...process.env,AI_SWITCH_HOME:h,TEST_PROVIDER:p,TEST_FULL:full?'yes':'',CODEX_HOME:path.join(h,'.codex'),['AI_SWITCH_'+p.toUpperCase()+'_BIN']:process.execPath,['AI_SWITCH_'+p.toUpperCase()+'_BASEARGS']:JSON.stringify([stub])};
 const result=spawnSync(cli,['auto','-p',p,'a','b'],{cwd:h,env,input:full?'two\n/exit\n':'one\ntwo\n/exit\n',timeout:35000,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 const calls=fs.readFileSync(path.join(h,'calls'),'utf8').trim().split('\n').map(x=>JSON.parse(x));
 assert.deepEqual(calls,full?[['b','two',false]]:[['a','one',false],['b','two',true]]);
 assert.match(result.stderr,/a → b/);
 const logs=JSON.parse(fs.readFileSync(path.join(h,'.ai-switch',p+'-history.json')));
 assert.equal(logs.length,1);
 assert.deepEqual([logs[0].from,logs[0].to,logs[0].reason],['a','b','quota']);
 assert.deepEqual(Object.keys(logs[0]).sort(),['at','from','reason','to']);
 });
}