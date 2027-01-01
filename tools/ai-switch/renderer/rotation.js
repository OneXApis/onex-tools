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
    desktop.className=v&&!v.emailMatches?'desktopMismatch':'muted';
    desktop.textContent=!v?lang('Chưa xác minh được Codex đang chạy','Running Codex unverified'):!v.emailMatches?lang('Khác email · Mở lại Codex hoặc đăng nhập lại','Email mismatch · Reopen Codex or sign in again'):lang('Email daemon khớp','Daemon email matches')+(v.threadLoaded===true?lang(' · Đã nạp mã phiên',' · Session loaded'):'');
  }
  const daemon=el('div',{class:'daemonRow'},desktop,btn('refresh',lang('Đối chiếu','Verify'),'ghost',{onclick:checkDesktop}));
  window.refreshSummary=()=>{
    if(!quotaAvailable()||!lastOverview)return;
    const profiles=groupProfiles(lastOverview.profiles).map(g=>g.main).filter(x=>x.plan!=='api');
    const now=Date.now()/1000;
    const rows=profiles.map(x=>x.usage?.windows?.filter(w=>!w.reset&&w.resetsAt>now&&now-w.at<180)||[]);
    const wins=rows.flat();
    const cards=el('div',{class:'quotaCards'});
    const card=(label,value)=>cards.append(el('div',{},el('small',{class:'muted'},label),el('b',{},value)));
    card(lang('Đã cập nhật','Fresh data'),rows.filter(a=>a.length).length+' / '+rows.length);
    for(const [key,label] of [['five_hour',lang('5 giờ','5 hours')],['seven_day',lang('Tuần','Week')]]){
      const w=wins.filter(x=>x.key===key);
      const total=w.reduce((s,x)=>s+100-x.pct,0);
      card(label+lang(' · TB còn',' · avg left'),w.length?Math.round(total/w.length)+'%':'—');
      if(w.length)cards.lastChild.append(el('small',{class:'muted'},Math.round(total)+' / '+(w.length*100)+lang(' điểm',' points')));
    }
    const hit=Math.min(...wins.map(x=>x.forecast?.hitAt).filter(x=>x>now));
    card(lang('Dự kiến chạm trần đầu tiên','First projected limit'),isFinite(hit)?new Date(hit*1000).toLocaleString([], {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'—');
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
    fields.append(el('p',{},lang('Chỉ chọn tài khoản của bạn được phép dùng chung ngữ cảnh. Khi hết hạn mức, AI Switch đổi tài khoản mặc định trên máy.','Select only your own accounts allowed to share context. Switching changes the default account on this computer.')));
    if(p==='codex')fields.append(el('p',{class:'help'},lang('Theo dõi mỗi phút khi AI Switch đang mở. Codex Desktop có thể cần mở lại hoặc đăng nhập lại. Không tự đóng cửa sổ đang chạy.','Checks every minute while AI Switch is running. Codex Desktop may need a restart or sign-in. It will not be closed automatically.')));
    const checks=[];
    for(const x of lastOverview.profiles){
      const check=el('input',{type:'checkbox'});
      check.checked=!!(x.active||watching&&current.names.includes(x.name));
      check.disabled=!!(watching||x.active||x.health?.state==='relogin'||x.plan==='api'||x.limited!=null);
      const caption=x.active?lang('Đang dùng','Active'):x.limited!=null?lang('Hết hạn mức','Limited'):x.health?.state==='relogin'?lang('Đăng nhập lại','Sign in'):x.plan||'';
      fields.append(el('label',{class:'autoProfile'},check,el('b',{},x.name),el('small',{class:'muted'},caption)));
      checks.push([check,x.name]);
    }
    const options={};
    if(!policy.disableHealthCheck){
      if(p==='gemini')fields.append(el('p',{class:'help'},lang('Thử nghiệm trên Windows với Gemini CLI 0.74.1. Kiểm tra mỗi phút, chỉ đổi mặc định khi tất cả nhóm model báo hết. Mở lại phiên để nhận tài khoản mới.','Experimental on Windows with Gemini CLI 0.74.1. Checks every minute and changes the default only when all model groups are depleted. Reopen existing sessions.')));
      const prefs=el('fieldset',{class:'autoPrefs'},el('legend',{},lang('Theo dõi nền','Background monitoring')));
      for(const [key,label] of [['early',lang('Chuyển khi còn 5% hoặc ít hơn','Switch at 5% remaining or less')],['returnHome',lang('Quay lại tài khoản ban đầu sau khi hạn mức được cấp lại','Return to the initial account after reset')],['remember',lang('Tiếp tục theo dõi khi mở lại ứng dụng','Resume monitoring on startup')]]){
        if(p==='gemini'&&key!=='remember')continue;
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
    const selected=()=>checks.filter(([c])=>c.checked).map(([,n])=>n);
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
      for(const b of actions)b.disabled=!active||selected().length<2;
      if(!active)note.textContent=lang('Lưu tài khoản đang dùng trước khi bật.','Save the active profile first.');
      else if(selected().length<2&&!watching)note.textContent=lang('Chọn ít nhất một tài khoản dự phòng.','Select at least one backup.');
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
      if(!policy.disableHealthCheck){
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