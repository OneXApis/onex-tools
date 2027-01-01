'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const test=require('node:test');
const cli=process.env.AISW_ROTATION_BIN || process.env.AISW_NATIVE || path.resolve(__dirname,'../rust/target/debug/aisw'+(process.platform==='win32'?'.exe':''));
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
test('aisw auto: khác workspace phải có --cross-workspace, lệnh thử thì không cần',{skip:!fs.existsSync(cli)},t=>{
 const h=fs.mkdtempSync(path.join(os.tmpdir(),'rotation-'));
 t.after(()=>fs.rmSync(h,{force:true,recursive:true}));
 const write=(d,n,v)=>{fs.mkdirSync(d,{recursive:true});fs.writeFileSync(path.join(d,n),JSON.stringify(v));};
 const stub=path.join(h,'mock.cjs');fs.writeFileSync(stub,fake);
 for(const [id,space] of [['a','acme'],['b','other']]){
  const email=id+'@example.org',d=path.join(h,'.codex-profiles',id);
  write(d,'account.json',{email,id:space,plan:'team'});
  for(const target of id==='a'?[d,path.join(h,'.codex')]:[d])write(target,'auth.json',{fake:id,tokens:{account_id:space,id_token:'x.'+Buffer.from(JSON.stringify({email})).toString('base64url')+'.x',refresh_token:'fake'}});
 }
 const env={...process.env,AI_SWITCH_HOME:h,TEST_PROVIDER:'codex',TEST_FULL:'',CODEX_HOME:path.join(h,'.codex'),AI_SWITCH_CODEX_BIN:process.execPath,AI_SWITCH_CODEX_BASEARGS:JSON.stringify([stub])};
 const run=(...a)=>spawnSync(cli,a,{cwd:h,env,input:'/exit\n',timeout:35000,encoding:'utf8'});
 const no=run('auto','-p','codex','a','b');
 assert.equal(no.status,2,no.stderr);assert.match(no.stderr,/--cross-workspace/);
 const yes=run('auto','-p','codex','a','b','--cross-workspace');
 assert.equal(yes.status,0,yes.stderr);
 const pre=run('auto-preview','-p','codex','a','b','--json');
 assert.equal(pre.status,0,pre.stderr);assert.equal(JSON.parse(pre.stdout).next,'b');
});
