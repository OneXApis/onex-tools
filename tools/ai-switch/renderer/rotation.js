'use strict';
(() => {
  if(!window.__TAURI__)return;
  const lang=(vi,en)=>window.I18N.lang==='en'?en:vi;
  const dialog=el('dialog',{id:'autoDialog','aria-labelledby':'autoTitle'});
  document.body.append(dialog);
  const status=el('p',{class:'help',role:'status'});
  const entry=btn('switch','Auto Switch','',{id:'autoOpen','aria-haspopup':'dialog'});
  $('listTools').append(entry);
  const summary=el('section',{id:'quotaOverview'});
  const desktop=el('span',{class:'muted'});
  let probeId=0;
  async function checkDesktop(){
    const id=++probeId;
    desktop.textContent=lang('Đang đối chiếu…','Checking…');
    const v=await invoke('desktop','codex').catch(()=>null);
    if(id!==probeId)return;
    desktop.className=v&&(!v.emailMatches||v.workspaceUnclear)?'desktopMismatch':'muted';
    desktop.textContent=!v?lang('Chưa kiểm tra được Codex đang mở','Open Codex not checked'):!v.emailMatches?lang('Codex đang mở dùng email khác · Mở lại hoặc đăng nhập lại','The open Codex uses another email · Reopen it or sign in again'):v.workspaceUnclear?lang('Codex đang mở đúng email, nhưng email này có nhiều workspace · Hãy kiểm tra trong Codex','Right email, but it has several workspaces · Check in Codex'):lang('Codex đang mở dùng đúng email','The open Codex uses the right email');
  }
  const daemon=el('div',{class:'daemonRow'},desktop,btn('refresh',lang('Kiểm tra lại','Check again'),'ghost',{onclick:checkDesktop}));
  window.refreshSummary=()=>{
    if(!quotaAvailable()||!lastOverview)return;
    const profiles=groupProfiles(lastOverview.profiles).map(g=>g.main).filter(x=>x.plan!=='api');
    const now=Date.now()/1000;
    const rows=profiles.map(x=>x.usage?.windows?.filter(w=>!w.reset&&w.resetsAt>now&&now-w.at<1800)||[]);
    const wins=rows.flat();
    const cards=el('div',{class:'quotaCards'});
    const card=(label,value)=>cards.append(el('div',{},el('small',{class:'muted'},label),el('b',{},value)));
    card(lang('Tài khoản có số liệu mới','Accounts with fresh data'),rows.filter(a=>a.length).length+' / '+rows.length);
    for(const [key,label] of [['five_hour',lang('5 giờ','5 hours')],['seven_day',lang('Tuần','Week')]]){
      const w=wins.filter(x=>x.key===key);
      card(lang('Đã dùng trung bình · ','Average used · ')+label,w.length?Math.round(w.reduce((s,x)=>s+x.pct,0)/w.length)+'%':'—');
    }
    const hit=Math.min(...wins.map(x=>x.forecast?.hitAt).filter(x=>x>now));
    card(lang('Dự kiến hết sớm nhất','First expected to run out'),isFinite(hit)?new Date(hit*1000).toLocaleString([], {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'—');
    summary.replaceChildren(cards,daemon);
  };
  let current=null;
  const invoke=async(...args)=>{
    const r=await window.api.rotation(...args);
    if(!r.ok)throw Error(r.error);
    return r.data;
  };
  const update=async()=>{
    const p=cur;
    entry.hidden=!['codex','gemini'].includes(p)||p==='codex'&&policy.disableHealthCheck;
    if(entry.hidden)return;
    $('listTools').hidden=false;
    const info=await invoke('status',p);
    if(cur!==p)return;
    current=info;
    if(p==='codex'){
      $('banners').prepend(summary);
      window.refreshSummary();
      void checkDesktop();
    }
    const on=info.names.length>0;
    entry.classList.toggle('autoOn',on);
    entry.querySelector('span').textContent='Auto Switch'+(on?lang(' · Bật',' · On'):'');
    entry.title=info.status||'Auto Switch';
    if(info.status){
      status.textContent=info.status;
      $('banners').prepend(status);
    }
  };
  entry.hidden=true;
  if(lastOverview)void update().catch(()=>{entry.hidden=true;});
  window.refreshRotation=()=>update().catch(()=>{entry.hidden=true;});
  entry.onclick=async()=>{
    if(!lastOverview)return;
    await update();
    const p=cur;
    if(!current||entry.hidden||!lastOverview)return;
    const watching=current.names.length>0;
    const active=lastOverview.profiles.find(x=>x.active);
    const fields=el('div',{class:'dbody'});
    const footer=el('div',{class:'dfoot'});
    const close=()=>dialog.close();
    dialog.replaceChildren(el('header',{class:'dhead'},el('h2',{id:'autoTitle'},'Auto Switch · '+SHORT[p])),fields,footer);
    fields.append(el('p',{},lang('Chọn các tài khoản của chính bạn. Khi tài khoản đang dùng hết hạn mức, AI Switch đổi tài khoản mặc định trên máy sang tài khoản nên dùng tiếp theo.','Choose your own accounts. When the current one runs out, AI Switch changes the default account on this computer to the next suggested one.')));
    if(p==='codex')fields.append(el('p',{class:'help'},lang('Chạy khi AI Switch đang mở, kể cả ở khay. Mất mạng hay chưa có tài khoản dự phòng thì vẫn bật và tự thử lại. Codex Desktop có thể cần mở lại hoặc đăng nhập lại sau khi chuyển.','Runs while AI Switch is open, including in the tray. It stays on and retries when offline or when no backup is available. Codex Desktop may need a restart or sign-in after a switch.')));
    const checks=[];
    // Nội dung hội thoại đi theo tài khoản: tên profile giống nhau nên phải thấy email và workspace trước khi chọn.
    const personal=lang('Cá nhân','Personal');
    const place=x=>p==='codex'?x.workspace||'':(x.email||'').split('@').pop().toLowerCase();
    const where=x=>p!=='codex'?'':x.workspace?'Workspace …'+x.workspace.slice(-6):personal;
    for(const x of lastOverview.profiles){
      const check=el('input',{type:'checkbox'});
      check.checked=!!(x.active||watching&&current.names.includes(x.name));
      check.disabled=!!(watching||x.active||x.health?.state==='relogin'||x.plan==='api'||x.limited!=null);
      const caption=x.active?lang('Đang dùng','Active'):x.limited!=null?lang('Hết hạn mức','Limited'):x.health?.state==='relogin'?lang('Đăng nhập lại','Sign in'):x.plan||'';
      fields.append(el('label',{class:'autoProfile'},check,el('span',{class:'autoWho'},el('b',{},x.name),el('small',{class:'muted'},[x.email,where(x)].filter(Boolean).join(' · '))),el('small',{class:'muted autoState'},caption)));
      checks.push([check,x]);
    }
    const options={};
    const mixBox=el('input',{type:'checkbox',id:'autoMix'});
    const mix=el('label',{class:'autoMix',hidden:true},mixBox,el('span',{},p==='gemini'?lang('Các tài khoản này thuộc nhiều tổ chức (khác đuôi email). Tôi được phép dùng chung nội dung dự án và hội thoại giữa chúng.','These accounts belong to different organisations (different email domains). I am allowed to share project content and conversations between them.'):lang('Các tài khoản này thuộc nhiều workspace. Tôi được phép dùng chung nội dung dự án và hội thoại giữa chúng.','These accounts belong to different workspaces. I am allowed to share project content and conversations between them.')));
    mixBox.onchange=()=>{options.cross=mixBox.checked;};
    fields.append(mix);
    if(p==='gemini')fields.append(el('p',{class:'help'},lang('Gemini không có theo dõi nền: Google không cho công cụ khác đọc hạn mức. Phiên CLI bên dưới tự đổi tài khoản khi chính Gemini CLI báo hết.','Gemini has no background monitoring: Google does not allow other tools to read its quota. The CLI session below switches when Gemini CLI itself reports the limit.')));
    if(p==='codex'&&!policy.disableHealthCheck){
      const prefs=el('fieldset',{class:'autoPrefs'},el('legend',{},lang('Theo dõi nền','Background monitoring')));
      for(const [key,label] of [['early',lang('Chuyển khi còn 5% hoặc ít hơn','Switch at 5% remaining or less')],['returnHome',lang('Quay lại tài khoản ban đầu sau khi hạn mức được cấp lại','Return to the initial account after reset')],['remember',lang('Tiếp tục theo dõi khi mở lại ứng dụng','Resume monitoring on startup')]]){
        const input=el('input',{type:'checkbox'});
        input.checked=!!current.options?.[key];input.disabled=watching;
        input.onchange=()=>{options[key]=input.checked;};
        prefs.append(el('label',{},input,label));
      }
      fields.append(prefs);
    }
    const logs=el('details',{},el('summary',{},lang('Lịch sử tự chuyển','Automatic switch history')+' · '+current.history.length));
    const reasons={quota:lang('Hết hạn mức','Limit reached'),early:lang('Còn ≤5%','≤5% left'),reset:lang('Đã cấp lại','Reset')};
    for(const h of current.history)logs.append(el('p',{class:'help'},new Date(h.at*1000).toLocaleString()+' · '+h.from+' → '+h.to+' · '+(reasons[h.reason]||'')));
    fields.append(logs);
    const note=el('p',{class:'help',role:'status'});
    const selected=()=>checks.filter(([c])=>c.checked).map(([,x])=>x.name);
    const mixed=()=>new Set(checks.filter(([c])=>c.checked).map(([,x])=>place(x))).size>1;
    footer.append(btn('',lang('Đóng','Close'),'',{onclick:close}));
    const run=async(mode,dir='',uuid='')=>{
      for(const x of footer.querySelectorAll('button'))x.disabled=true;
      try{
        await invoke(mode,p,selected(),dir,uuid,options);
        close();
        await update();
        toast(mode==='watch'?lang('Đã bật theo dõi','Monitoring enabled'):mode==='off'?lang('Đã tắt theo dõi','Monitor off'):lang('Đã yêu cầu mở terminal','Terminal requested'));
      }catch(e){note.textContent=e.message;}
      finally{for(const x of footer.querySelectorAll('button'))x.disabled=false;validate();}
    };
    const actions=[];
    function validate(){
      mix.hidden=watching||!mixed();
      if(mix.hidden){mixBox.checked=false;options.cross=false;}
      for(const b of actions)b.disabled=!active||selected().length<2||(!mix.hidden&&!mixBox.checked);
      if(!active)note.textContent=lang('Lưu tài khoản đang dùng trước khi bật.','Save the active profile first.');
      else if(selected().length<2&&!watching)note.textContent=lang('Chọn ít nhất một tài khoản dự phòng.','Select at least one backup.');
      else if(!mix.hidden&&!mixBox.checked)note.textContent=lang('Hãy xác nhận được phép dùng chung nội dung giữa các tài khoản này.','Confirm that sharing between these accounts is allowed.');
    }
    if(watching){
      note.textContent=current.status||lang('Đang theo dõi. Tắt để đổi danh sách hoặc mở phiên CLI.','Monitoring. Turn off to edit the list or start a CLI session.');
      footer.append(btn('switch',lang('Tắt theo dõi','Stop monitoring'),'pri',{onclick:()=>run('off')}));
    }else{
      const cli=el('details',{open:p==='gemini'});
      const dir=el('input',{type:'text',value:active?.dir||'',placeholder:lang('Thư mục dự án','Project folder')});
      const uuid=el('input',{type:'text',placeholder:lang('UUID phiên cũ hoặc để trống','Session UUID or blank')});
      cli.append(el('summary',{},lang('Phiên CLI có nối hội thoại','CLI with session resume')),
        el('p',{class:'help'},lang('Nhập từng lượt trong terminal. Lượt lỗi không gửi lại tự động. Chỉ nối phiên cục bộ khi CLI nhận UUID.','Enter one turn per line. Failed turns are not replayed. Resume requires a local UUID supported by your CLI.')),
        el('label',{},lang('Thư mục','Folder'),dir),
        btn('folder',lang('Chọn thư mục','Browse'),'',{onclick:async()=>{const r=await window.api.pickFolder(window.I18N.lang);if(r.ok&&!r.data.cancelled)dir.value=r.data.dir;}}),
        el('label',{},lang('Mã phiên (tuỳ chọn)','Session ID (optional)'),uuid));
      const chat=btn('play',lang('Mở phiên CLI','Start CLI session'),'pri',{onclick:()=>{
        if(!dir.value.trim()){note.textContent=lang('Hãy chọn thư mục dự án.','Choose a project folder.');return;}
        run('chat',dir.value.trim(),uuid.value.trim());
      }});
      actions.push(chat);cli.append(chat);fields.append(cli);
      if(p==='codex'&&!policy.disableHealthCheck){
        const watch=btn('switch',lang('Bật theo dõi','Enable monitoring'),'pri',{onclick:()=>run('watch')});
        actions.push(watch);footer.append(watch);
      }
    }
    fields.append(note);
    fields.onchange=()=>{if(!watching)note.textContent='';validate();};
    validate();dialog.showModal();
  };
  window.__TAURI__.event.listen('rotation-status',e=>toast(e.payload));
})();