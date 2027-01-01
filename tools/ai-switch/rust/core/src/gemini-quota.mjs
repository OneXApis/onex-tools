// Runs in an isolated Node process, using the installed Gemini CLI's own OAuth client.
import {pathToFileURL} from 'node:url';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
const write=process.stdout.write.bind(process.stdout);
process.stdout.write=process.stderr.write=()=>true;
try {
 const root=process.argv[1];
 if(JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version!=='0.74.1')throw Error();
 const bundle=join(root,'bundle');
 const modules=readdirSync(bundle).filter(f=>/^core-[A-Z0-9]+\.js$/.test(f));
 if(modules.length!==1)throw Error();
 const {AuthType,getOauthClient,CodeAssistServer}=await import(pathToFileURL(join(bundle,modules[0])).href);
 const client=await getOauthClient(AuthType.LOGIN_WITH_GOOGLE,{
   getProxy:()=>undefined,isBrowserLaunchSuppressed:()=>true,isInteractive:()=>false
 });
 const projectId=process.env.GOOGLE_CLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT_ID;
 const api=new CodeAssistServer(client,projectId,{},'');
 const info=await api.loadCodeAssist({cloudaicompanionProject:projectId,metadata:{ideType:'IDE_UNSPECIFIED',platform:'PLATFORM_UNSPECIFIED',pluginType:'GEMINI'}});
 const project=info.cloudaicompanionProject||projectId;
 if(!project||!info.currentTier)throw Error();
 const {buckets}=await new CodeAssistServer(client,project,{},'').retrieveUserQuota({project});
 const fractions=buckets.filter(b=>b.modelId).map(b=>b.remainingFraction);
 if(!fractions.length||!fractions.every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error();
 write(JSON.stringify(fractions),()=>process.exit(0));
} catch { process.exit(2); }
