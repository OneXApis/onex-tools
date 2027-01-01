'use strict';
(() => {
  if (!window.__TAURI__ && !window.workspaceTest) return;
  const api = window.api;
  const t = (vi, en) => document.documentElement.lang === 'en' ? en : vi;
  function el(parent, tag, text, cls) {
    const x = document.createElement(tag);
    if (text != null) x.textContent = text;
    if (cls) x.className = cls;
    parent.append(x);
    return x;
  }
  const dialog = el(document.body, 'dialog', null, 'wide desk');
  dialog.setAttribute('aria-label','AI Switch Workspace');
  const header = el(dialog,'header',null,'dhead');
  const brand=el(header,'div',null,'hubbrand');
  brand.append(window.icon('hub',22));
  el(brand,'b','Hub');
  const nav = el(header,'div',null,'deskrow');
  const body = el(dialog,'div',null,'dbody');
  const notice = el(dialog,'div',null,'pad');
  notice.setAttribute('role','status');
  const launch = document.querySelector('#btnDesk');
  launch.replaceChildren(window.icon('hub',22));
  el(launch,'span','Hub');
  launch.setAttribute('aria-label','Hub');
  launch.hidden=false;
  let provider='', query='', sort='first', version;
  const label=p=>({codex:'Codex',claude:'Claude Code',gemini:'Gemini'}[p]||p);
  function action(parent,icon,text,fn,primary=false){
    const b=button(parent,text,fn,primary);
    b.prepend(window.icon(icon,16));
    return b;
  }
  function title(parent,heading,hint){
    const box=el(parent,'div',null,'hubtitle');
    el(box,'h2',heading);
    if(hint)el(box,'div',hint,'muted');
    return box;
  }
  function stats(items){
    const grid=el(body,'div',null,'hubstats');
    for(const [name,value,detail] of items){
      const card=el(grid,'div');
      el(card,'span',name,'muted');el(card,'strong',value);
      el(card,'small',detail,'muted');
    }
  }
  let state, page=0, period=7, metric='seven_day';
  const date = n => new Date(n*86400000).toISOString().slice(0,10);
  function button(parent, label, fn, primary=false) {
    const b=el(parent,'button',label,primary?'btn pri':'btn');
    b.type='button';
    b.onclick=async () => {
      notice.textContent='';
      b.disabled=true;
      try { await fn(); } catch(e) { notice.textContent=e.message; }
      finally { b.disabled=false; }
    };
    return b;
  }
  action(header,'close','',()=>dialog.close()).setAttribute('aria-label','Close');
  async function call(promise) {
    const r=await promise;
    if (!r.ok) throw new Error(r.error);
    return r.data;
  }
  const note = s => el(body,'p',s,'muted');
  const row = () => el(body,'div',null,'deskrow');
  function field(parent,label,value='',type='text') {
    const l=el(parent,'label',label,'deskfield');
    const x=el(l,type==='area'?'textarea':Array.isArray(type)?'select':'input');
    if (Array.isArray(type)) for (const item of type) el(x,'option',item).value=item;
    else if(type!=='area') x.type=type;
    if(type==='checkbox') x.checked=!!value;
    else x.value=value;
    return x;
  }
  async function save(kind,key,value) {
    await call(api.edit(kind,key,value));
    await refresh();
    notice.textContent=t('Đã lưu trên máy','Saved locally');
  }
  function remove(r,kind,key) {
    const del=action(r,'trash',t('Xoá','Delete'),async()=>{
      const result=await window.confirmBox({title:t('Xoá mục này?','Delete this item?'),body:key,okLabel:t('Xoá','Delete'),danger:true});
      if(result.ok)return save(kind,key,null);
    });
    del.classList.add('hubdelete');
  }
  const time=sec=>new Date(sec*1000).toLocaleString(document.documentElement.lang,{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'});
  const getWindow=(item,key)=>item.usage?.windows.find(w=>w.key===key);
  function usage(){
    const now=Math.floor(Date.now()/1000);
    const valid=w=>w&&!w.reset&&w.resetsAt>now;
    const fresh=w=>valid(w)&&now-w.at>=0&&now-w.at<=7200;
    const panels=state.providers.filter(p=>state.rows.some(x=>x.provider===p));
    if(!panels.includes(provider))provider=panels.includes('codex')?'codex':panels[0];
    const top=row();
    title(top,t('Hạn mức tài khoản','Account usage'),t('Mở phiên riêng mà không đổi tài khoản chính.','Launch a separate session without switching your main account.'));
    action(top,'refresh',t('Đọc lại dữ liệu','Reload data'),refresh);
    if(!provider){
      title(el(body,'div',null,'deskcard'),t('Chưa có tài khoản','No accounts yet'),t('Thêm tài khoản ở màn hình chính để xem hạn mức tại đây.','Add a profile in the main window to see its usage.'));
      button(row(),t('Về danh sách','Back to accounts'),()=>dialog.close());return;
    }
    const tools=row();
    for(const p of panels){
      const b=action(tools,p,label(p),()=>{provider=p;query='';render();},provider===p);
      b.setAttribute('aria-pressed',provider===p);
    }
    const items=state.rows.filter(x=>x.provider===provider);   // lõi đã xếp theo thứ tự nên dùng
    const best=items.find(x=>x.best);
    const tightest=x=>Math.max(...(x.usage?.windows||[]).filter(w=>valid(w)&&!w.key.startsWith('seven_day_')).map(w=>w.pct));
    const avg=key=>{
      const live=items.map(x=>getWindow(x,key)).filter(fresh);
      return [key==='five_hour'?t('Đã dùng · 5 giờ','Used · 5h'):t('Đã dùng · 7 ngày','Used · 7d'),
        live.length?Math.round(live.reduce((n,w)=>n+w.pct,0)/live.length)+'%':'—',
        live.length?t('Trung bình ','Mean of ')+live.length+'/'+items.length+t(' tài khoản',' accounts'):t('Chưa có mẫu mới','No fresh data')];
    };
    stats([[t('Đề xuất','Recommended'),best?.name||'—',!best?t('Không còn tài khoản dùng được','No usable account'):isFinite(tightest(best))?t('Đã dùng ','Used ')+Math.round(tightest(best))+'%':t('Chưa có số liệu','No usage data')],avg('five_hour'),avg('seven_day')]);
    const filters=row();
    const search=el(filters,'input');search.type='search';search.value=query;
    search.placeholder=t('Tìm tài khoản…','Find account…');search.setAttribute('aria-label',search.placeholder);
    const by=el(filters,'select');by.setAttribute('aria-label',t('Sắp xếp','Sort'));
    for(const [k,s] of [['first',t('Nên dùng trước','Use first')],['name',t('Tên A–Z','Name A–Z')],['reset',t('Sắp reset','Next reset')]])el(by,'option',s).value=k;
    by.value=sort;
    const area=el(body,'div',null,'hubaccounts');
    const reset=x=>Math.min(...(x.usage?.windows.filter(valid).map(w=>w.resetsAt)||[]));
    function show(){
      area.replaceChildren();
      const filtered=items.filter(x=>x.name.toLowerCase().includes(query.trim().toLowerCase()));
      if(sort==='name') filtered.sort((a,b)=>a.name.localeCompare(b.name));
      if(sort==='reset') filtered.sort((a,b)=>reset(a)-reset(b));
      if(!filtered.length)el(area,'p',t('Không tìm thấy tài khoản.','No matches.'),'muted');
      for(const x of filtered){
        const box=el(area,'article',null,'hubaccount');
        const line=el(box,'div',null,'hubline');
        const who=el(line,'div',null,'hubwho');
        el(who,'strong',x.name);
        const status=x.relogin?t('Đăng nhập lại','Sign in again'):x.limited?t('Hết hạn mức','Limited'):x.active?t('Đang dùng','Active'):x===best?t('Đề xuất','Best choice'):'';
        if(status)el(who,'span',status,x.relogin||x.limited?'hubchip warn':'hubchip');
        el(who,'small',x.plan||'','muted');
        for(const key of ['five_hour','seven_day']){
          const w=getWindow(x,key);
          const cell=el(line,'div',null,'hubmeter');
          const head=el(cell,'div');
          el(head,'b',key==='five_hour'?'5h':'7d');
          el(head,'span',valid(w)?t('Đã dùng ','')+Math.round(w.pct)+t('%','% used'):'—');
          const track=el(cell,'div',null,'hubtrack');
          if(valid(w)){
            const fill=el(track,'span',null,!fresh(w)?'old':w.pct>=95?'low':w.pct>=80?'mid':'');
            fill.style.width=Math.max(w.pct>0?2:0,Math.min(100,w.pct))+'%';
          }
          el(cell,'small',!w?t('Chưa đo','No sample'):!valid(w)?t('Chờ mẫu sau reset','Awaiting new sample'):(!fresh(w)?t('Cũ · ','Stale · '):'')+'Reset '+time(w.resetsAt),'muted');
        }
        const actions=el(line,'div',null,'hubactions');
        if(provider!=='gemini'){
          const open=action(actions,'play',t('Mở riêng','Launch'),async()=>{
            await call(api.launch(provider,x.name,true,''));
            notice.textContent=t('Đã mở phiên riêng · ','Launched · ')+x.name;
          },x===best);
          open.disabled=!!(x.relogin||x.limited);
          const preset=action(actions,'folder','',()=>{page=1;render();workspace('',{provider,profile:x.name});});
          preset.title=t('Tạo workspace từ tài khoản này','Make workspace from this profile');
          preset.setAttribute('aria-label',preset.title);
        }
        const details=el(box,'details',null,'hubhistory');
        const last=x.usage?.at;
        el(details,'summary',t('Lịch sử','History')+(last?'  ·  '+t('Số liệu lúc ','Updated ')+time(last):''));
        const controls=el(details,'div',null,'deskrow');
        const graph=el(details,'div');
        function draw(){
          controls.replaceChildren();graph.replaceChildren();
          for(const n of [7,30])button(controls,n+t(' ngày',' days'),()=>{period=n;draw();},period===n);
          for(const [k,s] of [['five_hour','5h'],['seven_day','7d']])button(controls,s,()=>{metric=k;draw();},metric===k);
          const w=getWindow(x,metric);
          const bars=el(graph,'div',null,'deskbars');
          for(let day=state.report.day-period+1;day<=state.report.day;day++){
            const v=x.days[day]?.[metric]??(w&&!w.reset&&Math.floor(w.at/86400)===day?w.pct:null);
            const bar=el(bars,'div');
            bar.title=date(day)+' · '+(v==null?'—':Math.round(v)+'%');
            if(v!=null)el(bar,'span').style.height=Math.max(2,Math.min(100,v))+'%';
          }
          if(!bars.querySelector('span')){bars.hidden=true;el(graph,'p',t('Chưa có mẫu trong giai đoạn này.','No samples for this period.'));}
          el(graph,'small',date(state.report.day-period+1)+' → '+date(state.report.day)+t(' · Mức dùng cao nhất mỗi ngày (UTC)',' · Daily peak used (UTC)'),'muted');
          if(fresh(w)&&w.forecast?.hitAt>now)el(graph,'p',t('Dự kiến hết lúc ','Projected exhaustion ')+time(w.forecast.hitAt));
        }
        details.ontoggle=()=>{if(details.open)draw();};
      }
    }
    search.oninput=()=>{query=search.value;show();};by.onchange=()=>{sort=by.value;show();};show();
    note(t('Thứ tự đề xuất: tài khoản đã ghim, rồi limit tuần sắp reset, rồi tài khoản đã dùng ít nhất. Auto Switch và gợi ý khi hết limit cũng theo thứ tự này. Đọc lại chỉ lấy dữ liệu trên máy.','Suggested order: pinned, then weekly limit resetting soon, then least used. Auto Switch and limit suggestions follow the same order. Reload reads local data.'));
  }
  function workspace(id='',w={}) {
    body.replaceChildren();body.scrollTop=0;
    const top=row();
    title(top,t('Workspace theo dự án','Project workspaces'),t('Lưu thư mục, tài khoản và model để mở lại dự án trong phiên riêng. Tài khoản chính vẫn giữ nguyên.','Save a folder, profile and model to reopen a project in an isolated session. Your main account stays unchanged.'));
    const saved=Object.entries(state.data.workspaces);
    if(saved.length&&!id&&!w.profile&&!w.new)action(top,'plus',t('Tạo mới','New'),()=>workspace('',{new:true}),true);
    if(!id&&!w.profile&&!w.new)for(const [key,x] of saved) {
      const r=row();
      r.classList.add('hubentry');
      const info=title(r,key+' · '+x.provider+' / '+(x.profile||x.endpoint),x.dir);
      el(info,'small',[x.model,x.standard?'OneX Standard':'',Object.keys(x.mcp).length+' MCP'].filter(Boolean).join('  ·  '),'muted');
      action(r,'play',t('Mở','Run'),async()=>{
        const result=await window.confirmBox({title:t('Mở workspace ','Open workspace ')+key+'?',body:label(x.provider)+' · '+(x.profile||x.endpoint),lines:[x.dir,x.model,x.standard?'OneX Standard':x.skills.join(', '),...Object.values(x.mcp)].filter(Boolean),okLabel:t('Mở','Run')});
        if(result.ok)await call(api.work(key));
      });
      action(r,'edit',t('Sửa','Edit'),()=>workspace(key,x));
    }
    if(saved.length&&!id&&!w.profile&&!w.new)return;
    el(body,'h2',id||t('Workspace mới','New workspace'));
    const g=el(body,'div',null,'deskgrid');
    const key=field(g,t('Tên workspace','Workspace name'),id);
    key.readOnly=!!id;key.placeholder='my-project';
    const dir=field(g,t('Thư mục tuyệt đối','Absolute directory'),w.dir);
    const browse=action(dir.parentElement.parentElement,'folder',t('Chọn thư mục','Browse'),async()=>{
      const picked=await call(api.pickFolder(document.documentElement.lang));
      if(picked&&!picked.cancelled){
        dir.value=picked.dir;
        if(!key.value)key.value=picked.dir.split(/[\\/]/).filter(Boolean).pop().replace(/[^a-z0-9_.-]/gi,'-').slice(0,64);
        registryInfo();
      }
    });
    browse.classList.add('hubbrowse');
    const provider=field(g,'CLI',w.provider||state.providers.find(p=>p!=='gemini'),state.providers.filter(p=>p!=='gemini'));
    const profile=field(g,t('Tài khoản','Profile'),'', ['']);
    const model=field(g,'Model',w.model);
    note(t('@best chọn tài khoản được đề xuất lúc mở, dừng nếu không còn tài khoản nào dùng được.','@best opens the suggested account and stops if none is usable.'));
    const setProfiles=()=>{
      profile.replaceChildren();
      for(const s of ['','@best',...state.rows.filter(x=>x.provider===provider.value).map(x=>x.name)]) el(profile,'option',s).value=s;
      profile.value=w.profile||'';
      profile.options[0].textContent=t('Chọn tài khoản…','Choose profile…');
      profile.options[1].textContent=t('Tự chọn · @best','Automatic · @best');
      extra.hidden=provider.value!=='claude';registryInfo();
    };
    const extra=el(body,'section',null,'deskcard');
    const standard=field(extra,'OneX Standard · '+(state.standard?state.skills.length+' skills':t('Chưa có plugin','Missing plugin')),w.standard,'checkbox');
    const registry=el(body,'p','','muted');
    if(state.standard)el(extra,'p',state.standardAgents+' agents · '+(state.standardHooks?t('Đã tìm thấy hooks','Hooks found'):t('Thiếu hooks','Hooks missing')),'muted');
    else standard.disabled=true;
    const registryInfo=()=>{
      const repo=dir.value.trim().split(/[\\/]/).filter(Boolean).pop();
      const similar=state.registry.find(s=>s!==repo&&s.replace(/[-_]/g,'')===repo?.replace(/[-_]/g,''));
      const scope=provider.value==='claude'?t('Plugin Claude','Claude plugin'):t('Chỉ kiểm tra registry, không chạy hook Claude','Registry check only, Claude hooks inactive');
      registry.textContent=!repo?'':'OneX Standard · '+scope+' · '+(state.registry.includes(repo)
        ?t('Có cấu hình theo tên thư mục trong registry · ','Folder name found in registry · ')
        :t('Chưa khớp registry theo tên thư mục. Kiểm tra tên repo và quy tắc cục bộ · ','No folder-name match. Check repo name and local rules · '))+repo+(similar&&!state.registry.includes(repo)?t(' · Tên gần giống, cần xác minh ',' · Check similar name ')+similar:'');
    };
    dir.oninput=registryInfo;
    registryInfo();
    const picks=el(extra,'details');
    el(picks,'summary',t('Chỉ nạp hướng dẫn skill, không kèm hook','Load skill instructions only, without hooks'));
    const list=el(picks,'div',null,'deskgrid');
    const checks=state.skills.map(s=>[s,field(list,s,w.skills?.includes(s),'checkbox')]);
    standard.onchange=()=>{picks.hidden=standard.checked;};
    standard.onchange();
    const advanced=el(extra,'details');
    advanced.open=!!(w.endpoint||Object.keys(w.mcp||{}).length);
    el(advanced,'summary',t('Máy chủ MCP và API tuỳ chỉnh','MCP servers and custom API'));
    const mcp=field(advanced,'MCP · '+t('mỗi dòng tên=url HTTPS','one name=HTTPS URL per line'),Object.entries(w.mcp||{}).map(a=>a.join('=')).join('\n'),'area');
    el(advanced,'p',t('Tuỳ chọn API tương thích Claude. Để trống tài khoản khi dùng API. Chỉ điền tên biến, không nhập khoá.','Optional Claude-compatible API. Leave profile blank for API mode. Enter the variable name only, never a key.'),'muted');
    const e=el(advanced,'div',null,'deskgrid');
    const endpoint=field(e,'HTTPS endpoint',w.endpoint);
    const env=field(e,'AISW_…_KEY',w.key_env);
    provider.onchange=setProfiles;setProfiles();
    const r=row();
    r.classList.add('hubfooter');
    if(id)remove(r,'workspaces',id);
    if(saved.length)button(r,t('Huỷ','Cancel'),()=>workspace());
    action(r,'save',t('Lưu workspace','Save workspace'),()=>{
      if(!provider.value)throw Error(t('Chỉ hỗ trợ Claude hoặc Codex.','Requires Claude or Codex.'));
      const v={dir:dir.value.trim(),profile:profile.value,provider:provider.value,model:model.value.trim()};
      if(!extra.hidden){
        const entries=mcp.value.trim().split(/\r?\n/).filter(Boolean).map(s=>s.split('=').map(x=>x.trim()));
        if(entries.some(a=>a.length!==2)||new Set(entries.map(a=>a[0])).size!==entries.length) throw Error('MCP · name=https://host/path');
        Object.assign(v,{standard:standard.checked,skills:standard.checked?[]:checks.filter(a=>a[1].checked).map(a=>a[0]),mcp:Object.fromEntries(entries),endpoint:endpoint.value.trim(),key_env:env.value.trim()});
      }
      if(!v.profile&&!v.endpoint)throw Error(t('Hãy chọn tài khoản hoặc nhập API.','Choose a profile or set an API.'));
      if(!id&&Object.hasOwn(state.data.workspaces,key.value.trim()))throw Error(t('Tên này đã có. Chọn Sửa để thay đổi.','Name already exists. Select Edit instead.'));
      return save('workspaces',key.value.trim(),v);
    },true);
  }
  function costs() {
    const rows=Object.entries(state.data.costs);
    const total=rows.reduce((n,[,v])=>n+(v.input*v.input_rate+v.output*v.output_rate)/1e6,0);
    title(body,t('Chi phí ước tính','Estimated costs'),t('30 ngày gần nhất · Số liệu nhập thủ công','Last 30 days · Manual entries'));
    stats([[t('Chi phí','Cost'),'$'+total.toFixed(4),'USD'],['Tokens',rows.reduce((n,[,v])=>n+v.input+v.output,0).toLocaleString(),t('Đầu vào và đầu ra','Input and output')],[t('Dự án','Projects'),new Set(rows.map(([,v])=>v.project)).size,rows.length+t(' bản ghi',' entries')]]);
    if(rows.length)for(const key of ['project','model','day']){
      const summary=el(body,'details',null,'deskcard');
      summary.open=key==='project';
      el(summary,'summary',key==='day'?'UTC':key==='project'?t('Dự án','Project'):'Model');
      const totals=new Map();
      for(const [,v] of rows){
        const label=key==='day'?date(v.day):v[key];
        const item=totals.get(label)||{tokens:0,usd:0};
        item.tokens+=v.input+v.output;
        item.usd+=(v.input*v.input_rate+v.output*v.output_rate)/1e6;
        totals.set(label,item);
      }
      for(const [label,v] of [...totals].sort((a,b)=>b[1].usd-a[1].usd)){
        el(summary,'p',label+' · '+v.tokens.toLocaleString()+' tokens · $'+v.usd.toFixed(4));
        const track=el(summary,'div',null,'hubtrack');
        el(track,'span').style.width=(total?100*v.usd/total:0)+'%';
      }
    }
    for(const [id,v] of rows){
      const r=row();
      el(r,'span',[date(v.day),v.project,v.model,v.input+' in',v.output+' out','$'+((v.input*v.input_rate+v.output*v.output_rate)/1e6).toFixed(4)].join(' · '));
      remove(r,'costs',id);
    }
    note(t('Nhập tổng token và đơn giá USD mỗi triệu token.','Enter totals and USD per million tokens.'));
    const g=el(body,'div',null,'deskgrid');
    const day=field(g,'UTC',date(state.report.day),'date');
    const project=field(g,t('Dự án','Project')),model=field(g,'Model');
    const nums=['input','output','input_rate','output_rate'].map((k,i)=>[k,field(g,[t('Token vào','Input tokens'),t('Token ra','Output tokens'),t('USD / 1M token vào','USD / 1M input'),t('USD / 1M token ra','USD / 1M output')][i],'','number')]);
    const estimate=el(body,'strong');
    g.oninput=()=>{
      const [a,b,c,d]=nums.map(([,x])=>Number(x.value));
      estimate.textContent=t('Ước tính · $','Estimate · $')+((a*c+b*d)/1e6).toFixed(4);
    };
    action(row(),'save',t('Lưu chi phí','Save cost'),async()=>{
      if(nums.some(([,x])=>!x.value)) throw Error(t('Thiếu số liệu','Missing values'));
      const v={day:Date.parse(day.value)/86400000,project:project.value,model:model.value,...Object.fromEntries(nums.map(([k,x])=>[k,Number(x.value)]))};
      const key=[v.day,v.project.length,v.project,v.model].join('-');
      if(Object.hasOwn(state.data.costs,key)&&!(await window.confirmBox({title:t('Thay bản ghi hiện tại?','Replace this entry?'),body:v.project+' · '+v.model+' · '+date(v.day),okLabel:t('Thay thế','Replace')})).ok)return;
      return save('costs',key,v);
    },true);
  }
  function team(){
    const v=state.report;
    title(body,t('Báo cáo nhóm','Team reports'),t('Dữ liệu nhập thủ công. Mỗi bí danh giữ một báo cáo, có thể khác ngày.','One manual report per alias. Dates may differ.'));
    const reports=Object.values(state.data.team);
    const sum=k=>reports.reduce((n,r)=>n+r[k],0);
    stats([[t('Thành viên','Members'),reports.length,t('Đã nhập','Imported')],[t('Hết hạn mức','Limited'),sum('limited')+'/'+sum('accounts'),t('Tài khoản','Accounts')],[t('Chi phí','Costs'),'$'+sum('usd').toFixed(4),(sum('input')+sum('output')).toLocaleString()+' tokens']]);
    for(const [id,x] of Object.entries(state.data.team)){
      const r=row();r.classList.add('hubentry');
      title(r,id+' · '+date(x.day),[x.limited+'/'+x.accounts+t(' hết hạn mức',' limited'),x.input+x.output+' tokens','$'+x.usd.toFixed(4)].join(' · '));remove(r,'team',id);
    }
    const box=el(body,'section',null,'deskcard');
    title(box,t('Báo cáo của tôi','My report')+' · '+date(v.day)+' UTC',[v.accounts+t(' tài khoản',' accounts'),v.limited+t(' hết hạn mức',' limited'),v.input+v.output+' tokens','$'+v.usd.toFixed(4)].join(' · '));
    el(box,'p',t('Chỉ chia sẻ khi được đồng ý. Bản sao gồm ngày và các số tổng hợp, không có tên tài khoản.','Share only with consent. Includes date and totals, excludes profile names.'),'muted');
    action(box,'copy',t('Sao chép báo cáo','Copy report'),async()=>{
      await call(api.copyText(JSON.stringify(v)));notice.textContent=t('Đã sao chép báo cáo','Report copied');
    });
    const g=el(body,'div',null,'deskgrid');
    const alias=field(g,t('Bí danh','Alias'));
    const json=field(g,t('Dán báo cáo của thành viên','Paste a member report'),'','area');
    action(row(),'import',t('Nhập báo cáo','Import report'),async()=>{
      let data;
      try{data=JSON.parse(json.value);}catch{throw Error(t('Báo cáo không đúng định dạng.','Invalid report format.'));}
      if(!data||typeof data!=='object'||Array.isArray(data))throw Error(t('Thiếu dữ liệu báo cáo.','Missing report data.'));
      if(Object.hasOwn(state.data.team,alias.value)&&!(await window.confirmBox({title:t('Thay báo cáo đã nhập?','Replace existing report?'),body:alias.value,okLabel:t('Thay thế','Replace')})).ok)return;
      return save('team',alias.value,data);
    },true);
  }
  function render(){
    nav.replaceChildren();body.replaceChildren();body.scrollTop=0;notice.textContent='';
    [t('Hạn mức','Usage'),'Workspace',t('Chi phí','Costs'),t('Nhóm','Team'),t('Cập nhật','Updates')].forEach((name,i)=>{
      const b=action(nav,['chart','folder','cost','team','refresh'][i],name,()=>{page=i;render();},i===page);
      b.setAttribute('aria-pressed',i===page);
    });
    [usage,workspace,costs,team,updates][page]();
  }
  function updates(){
    const card=el(body,'section',null,'deskcard');
    title(card,'AI Switch · '+version.version,t('Bản thử nghiệm Hub','Hub preview'));
    el(card,'p',version.signedUpdates?t('Cần GitHub CLI có quyền đọc repo OneX.','Requires GitHub CLI with OneX repository access.'):t('Cài đặt tự động và quay lại bản trước chưa sẵn sàng. Bản này cần khóa xác minh của OneX trên Windows x64.','Automatic installation and rollback require a OneX verification key on Windows x64.'),'muted');
    action(card,'export',t('Xem bản phát hành trên GitHub','View GitHub releases'),()=>call(api.openRelease('https://github.com/OneXApis/onex-tools/releases')));
    if(!version.signedUpdates)return;
    for(const [action,label] of [['install',t('Tìm và cài bản mới','Find and install update')],['rollback',t('Quay lại bản trước','Roll back')]]){
      button(row(),label,async()=>{
        if(!(await window.confirmBox({title:label+'?',body:t('Ứng dụng sẽ đóng khi bộ cài mở.','The app will close when the installer opens.'),okLabel:label})).ok)return;
        notice.textContent=t('Đang kiểm tra…','Checking…');
        notice.textContent=await call(api.signedUpdate(action));
      });
    }
  }
  async function refresh(){
    [state,version]=await Promise.all([call(api.dashboard()),call(api.appInfo())]);
    render();
  }
  window.openProfileWorkspace=async(provider,profile)=>{
    page=1;
    await launch.onclick();
    if(!notice.textContent)workspace('',{provider,profile});
  };
  launch.onclick=async()=>{
    notice.textContent=t('Đang tải…','Loading…');body.replaceChildren();nav.replaceChildren();dialog.showModal();
    try{await refresh();}catch(e){notice.textContent=e.message;}
  };
})();