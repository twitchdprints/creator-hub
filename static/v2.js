// V2 modules; loaded before app.js, used after workspace initialization.
const extraKeys=['presets','experiments','analytics','prints','sessions','categories','branding','monetization','yt_daily','yt_videos','ai_reports','ai_profile','ai_chats','ai_rates'];
const specs={
 presets:{title:'Camera settings',tag:'CAMERA LIBRARY',desc:'Save repeatable camera shooting setups for your next production.',singular:'camera preset',fields:[['name','Preset name','text',true],['camera','Camera','text',true],['lens','Lens','text'],['resolution','Resolution','text',false,'4K'],['fps','Frame rate','text'],['shutter','Shutter speed','text'],['aperture','Aperture','text'],['iso','ISO','text'],['wb','White balance','text'],['profile','Picture profile / Log','text'],['focus','Focus mode','text'],['stabilization','Stabilization','text'],['nd','ND / VND filter','text'],['mist','Black mist filter','text'],['cpl','CPL filter','text'],['lut','Color grading LUT','text'],['focal','Focal length','text'],['audio','Audio settings','text'],['orientation','Orientation / aspect ratio','text'],['notes','Notes','textarea']]},
 experiments:{title:'Thumbnail & title tests',tag:'OPTIMIZATION',desc:'Track two variants, impressions, clicks and your decision. Enter results from YouTube Studio or your own tests.',singular:'A/B test',fields:[['name','Test name','text',true],['project','Video / project','project'],['variantA','Variant A — title and thumbnail reference','textarea',true],['variantB','Variant B — title and thumbnail reference','textarea',true],['impressionsA','A impressions','number'],['clicksA','A clicks','number'],['impressionsB','B impressions','number'],['clicksB','B clicks','number'],['winner','Decision',['Undecided','A','B','Inconclusive']],['notes','Watch-time share / test notes','textarea']]},
 analytics:{title:'YouTube analytics',tag:'CHANNEL PERFORMANCE',desc:'Record Studio reporting periods or fetch public lifetime channel statistics. Private Studio metrics are entered manually.',singular:'analytics snapshot',fields:[['date','Recorded date','date',true],['period','Reporting period','text',true,'Last 28 days'],['views','Views','number'],['subscribers','Subscribers (total at snapshot)','number'],['watchHours','Watch hours','decimal'],['impressions','Impressions','number'],['ctr','Impressions CTR (%)','decimal'],['notes','Notes / source','textarea']]},
 prints:{title:'3D printing projects',tag:'MAKER WORKSPACE',desc:'Track print jobs, filament, costs and files for the TwitchdPrints workshop.',singular:'print project',fields:[['name','Project name','text',true],['printer','Printer','text'],['material','Filament / material','text'],['status','Print status',['Idea','Designing','Slicing','Printing','Completed','Failed','Paused']],['grams','Filament (grams)','decimal'],['hours','Print time (hours)','decimal'],['cost','Estimated cost (USD)','decimal'],['file','STL / STEP / G-code file path','text'],['notes','Print settings / notes','textarea']]},
 sessions:{title:'Filming schedules',tag:'PACE YOUR PRODUCTION',desc:'Plan work and rest blocks at a pace you choose. Sessions appear in the content calendar.',singular:'filming session',fields:[['name','Session name','text',true],['project','Video / project','project'],['date','Date','date',true],['start','Start time','time',true,'10:00'],['minutes','Total session minutes (including rest)','number',true,'60'],['work','Filming block minutes','number',true,'15'],['rest','Rest block minutes','number',true,'10'],['notes','Shot priorities / adjustments','textarea']]}
};
function moduleField(f,x){const [key,label,kind,required,def]=f;const v=x?.[key]??def??(kind==='date'?today():'');if(Array.isArray(kind))return selectField(label,key,kind,v||kind[0]);if(kind==='project')return `<div class="form-field"><label for="f-${key}">${label}</label><select name="${key}" id="f-${key}"><option value="">No linked project</option>${state.projects.filter(p=>p.archived!==true).map(p=>`<option value="${esc(p.id)}" ${p.id===v?'selected':''}>${esc(p.title)}</option>`).join('')}${v&&!state.projects.some(p=>p.id===v)?`<option value="${esc(v)}" selected>Previously linked project</option>`:''}</select></div>`;if(kind==='number'||kind==='decimal')return `<div class="form-field"><label for="f-${key}">${label}</label><input id="f-${key}" name="${key}" type="number" min="${required?1:0}" step="${kind==='decimal'?'any':'1'}" ${required?'required':''} value="${esc(v)}"></div>`;return field(label,key,v,kind,required);}
function moduleProjectArchived(x){
    return Boolean(x?.project&&state.projects.some(
        p=>p.id===x.project&&p.archived===true
    ));
}

function moduleModal(k,id,prefill){const spec=specs[k],old=state[k].find(x=>x.id===id),x=old||prefill;
    if(moduleProjectArchived(x)){
        toast('Restore the linked project before editing this record.',true);
        return;
    }
    openModal((old?'Edit ':'Add ')+spec.singular,spec.fields.map(f=>moduleField(f,x)).join('')+(k==='experiments'?imageFields(x):''),async f=>{try{const row={...old,...f,id:old?.id||uid()};if(k==='experiments')for(const v of ['A','B']){const file=f['upload'+v];delete row['upload'+v];delete row['remove'+v];row['image'+v]=file?.size?await prepareImage(file):f['remove'+v]?'':old?.['image'+v]||'';}return await update(s=>{if(old)s[k]=s[k].map(v=>v.id===id?row:v);else s[k].push(row);},'Record saved.');}catch(e){toast(e.message,true);return false;}});}
const projectName=id=>state.projects.find(p=>p.id===id)?.title||'No linked project';
function ctr(c,i){return i!==''&&c!==''&&Number(i)>0?(100*Number(c)/Number(i)).toFixed(2)+'%':'—';}
function sessionBlocks(x){let t=Number(x.start.slice(0,2))*60+Number(x.start.slice(3)),end=t+Number(x.minutes),work=true,blocks=[];const fmt=n=>`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;while(t<end&&blocks.length<1440){const stop=Math.min(end,t+Math.max(1,Number(work?x.work:x.rest)));blocks.push(`<div class="time-block ${work?'work':'rest'}"><strong>${fmt(t)}–${fmt(stop)}</strong><span>${work?'Film':'Rest'} · ${stop-t} min</span></div>`);t=stop;work=!work;}return `<div class="time-blocks">${blocks.join('')}</div>`;}
function moduleCard(k,x){const spec=specs[k],title=x.name||x.period;const hidden=['name','project','notes','period'];return `<article class="project-card"><div class="card-top"><span class="muted small-text">${esc(spec.singular)}</span>${x.status?status(x.status):''}</div><h2>${esc(title)}</h2>${x.project?`<p class="muted">${esc(projectName(x.project))}</p>`:''}<dl class="record-fields">${spec.fields.filter(f=>!hidden.includes(f[0])&&x[f[0]]!=='').map(([key,label])=>`<div><dt>${esc(label)}</dt><dd>${esc(x[key])}</dd></div>`).join('')}</dl>${k==='experiments'?imagePreview(x)+`<div class="mini-metrics"><div>A CTR <strong>${ctr(x.clicksA,x.impressionsA)}</strong></div><div>B CTR <strong>${ctr(x.clicksB,x.impressionsB)}</strong></div></div>`:''}${k==='sessions'?sessionBlocks(x):''}${x.notes?`<p class="detail-note muted">${esc(x.notes)}</p>`:''}<div class="card-bottom">${moduleProjectArchived(x)
        ?'<span class="muted small-text">Archived project · Read-only</span>'+btn('View archive','open-project','ghost',x.project)
        :btn('Edit','v2-edit','ghost',k+':'+x.id)+btn('Delete','v2-delete','danger',k+':'+x.id)}</div></article>`;}
function modulePage(k){const spec=specs[k],rows=state[k]||[];let extra='';if(k==='presets')extra=`<section class="panel"><h2>Starting point: cinematic 4K</h2><p class="muted">Example only: 23.98 fps, 1/50 s, f/2.8–5.6, ISO and white balance set for the scene, a supported log profile if grading. Verify camera mode and exposure.</p>${btn('Add example preset','v2-preset','ghost')} ${btn('Bulk import','21-import','ghost','presets')}</section>`;if(k==='analytics')extra=analytics21()+`<section class="panel"><h2>Public channel statistics</h2><p class="muted">Fetch lifetime views, video count and public subscriber count with your YouTube Data API key. Studio watch time, impressions and CTR are manual.</p>${btn('Fetch channel statistics','v2-youtube','ghost')}<div id="youtube-result"></div></section>`;if(k==='experiments')extra='<div class="notice">CTR is descriptive, not proof of a winner. YouTube thumbnail tests may use watch-time share; record the official result in notes. This tool does not change your live videos.</div>';if(k==='sessions')extra='<div class="notice">Work/rest intervals are flexible planning aids, not medical recommendations. Stop or adjust whenever needed.</div>';return head(spec.tag,spec.title,spec.desc,btn('+ Add','v2-new','primary',k))+extra+`<div class="card-grid v2-cards">${rows.length?rows.slice().reverse().map(x=>moduleCard(k,x)).join(''):empty('projects','No records yet','Add your first '+spec.singular+'.',btn('+ Add','v2-new','ghost',k))}</div>`;}
function backupPanel(){return `<section class="panel"><h2>Automatic backups</h2><p>Scheduled local snapshots plus optional NAS and Google Drive copies. Configure destinations in the server’s data/config.json and restart it.</p><div id="backup-result" class="muted">Loading status…</div><div class="card-bottom">${btn('Run backup now','v2-backup','primary')}${btn('Refresh status','v2-backup-status','ghost')}</div></section><section class="panel"><h2>Account</h2><p>Single-user password login. To change the password, stop the server and run the password setup command again.</p>${btn('Sign out','v2-logout','ghost')}</section>`;}
async function backupStatus(){try{const r=await fetch('/api/backup/status');if(!r.ok)throw Error('Sign in or reconnect.');const x=await r.json(),el=$('#backup-result');if(el)el.innerHTML=`<p>Every ${esc(x.intervalHours)} hours · NAS ${x.nasConfigured?'configured':'not configured'} · Drive ${x.driveConfigured?'configured':'not configured'}</p><p>${x.running?'Backup running…':x.lastRun?'Last run: '+esc(new Date(x.lastRun).toLocaleString()):'No run recorded since restart.'}</p>${Object.entries(x.results).map(([k,v])=>`<p>${esc(k)}: ${esc(v)}</p>`).join('')}`;}catch(e){if($('#backup-result'))$('#backup-result').textContent=e.message;}}
function loginView(){
    overviewRefresh.invalidate();
    mountNasBackupMonitor(false);
    studioAccess.reset();document.body.classList.remove(
        'studio-display', 'studio-nav-open'
    );aiReset();loaded=false;state={projects:[],equipment:[],events:[]};renderLogo();$('#nav').innerHTML='';document.body.classList.add('signed-out');$('#content').innerHTML=`<section class="panel login-panel"><div class="eyebrow">PRIVATE WORKSPACE</div><h1>Welcome back</h1><p class="muted">Sign in to your Unbound workspace.</p><form id="login-form">
    <div class="form-field">
        <label for="login-layout">Workspace mode</label>
        <select id="login-layout" name="layout">
            ${studioAccess.loginOptions()}
        </select>
    </div>
    <div class="form-field"><label for="password">Password</label><input type="password" id="password" name="password" required autocomplete="current-password"></div><button class="btn primary" type="submit">Sign in</button><p id="login-error" role="alert"></p></form></section>`;statusText('Sign in');}


// UI-004C — Cross-tab session lifecycle.
let studioSessionTimer = null;

function studioSessionFinishChange() {
    clearTimeout(studioSessionTimer);
    studioSessionTimer = null;

    if (!studioAccess.requiresLogin()) return;

    // Allow an already submitted save to settle.
    if (saving) {
        studioSessionTimer = setTimeout(
            studioSessionFinishChange, 250
        );
        return;
    }

    // Never discard an unresolved production-plan save.
    if (reviewSavePending) {
        reviewSavePending.authRequired = true;

        reviewSaveControls(reviewSavePending, true);

        statusText('Reauthentication required', 'error');

        ai34ModalMessage(
            'Your session changed in another tab. ' +
            'Sign in again to recover the original save.',
            true
        );

        return;
    }

    const modal = $('#modal');
    const hadOpenModal = Boolean(modal?.open);

    if (hadOpenModal) modal.close();

    loginView();

    if (hadOpenModal) {
        toast(
            'Session changed. Unsaved form edits were not saved.',
            true
        );
    }
}

function studioSessionSync() {
    if (!studioAccess.observeSessionChange())
        return false;

    overviewRefresh.invalidate();
    mountNasBackupMonitor(false);

    studioSessionFinishChange();

    return true;
}

window.addEventListener('storage', event => {
    if (event.key === studioAccess.sharedKey() ||
        event.key === null) {
        studioSessionSync();
    }
});

window.addEventListener('focus', studioSessionSync);
window.addEventListener('pageshow', studioSessionSync);

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) studioSessionSync();
});

document.addEventListener('submit', async e => {
    if (e.target.id !== 'login-form') return;

    e.preventDefault();

    const form = e.target;
    const button = form.querySelector('button');
    const selector = form.querySelector(
        '#login-layout'
    );
    const passwordInput = form.querySelector(
        '#password'
    );

    if (button.disabled) return;

    const data = new FormData(form);
    const layout = data.get('layout');
    const mode = studioAccess.loginMode(layout);

    const error = $('#login-error');

    if (!mode) {
        if (error)
            error.textContent = 'Select a workspace mode.';
        return;
    }

    button.disabled = true;
    selector.disabled = true;
    passwordInput.disabled = true;

    if (error) error.textContent = '';

    try {
        const body = JSON.stringify({
            password: data.get('password'),
            mode
        });

        passwordInput.value = '';

        const response = await fetch('/api/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body
        });

        const result = await response.json();

        if (!response.ok)
            throw Error(result.error || 'Sign-in failed.');

        if (result.mode !== mode)
            throw Error('Unexpected session permissions.');

        if (!studioAccess.confirmLogin(result.mode))
            throw Error('Invalid session permissions.');

        studioAccess.remember(layout);

        await load();

    } catch (err) {
        const message = $('#login-error');

        if (message)
            message.textContent = err.message;

    } finally {
        button.disabled = false;
        selector.disabled = false;
        passwordInput.disabled = false;
    }
});

document.addEventListener('click',async e=>{const b=e.target.closest('[data-action^="v2-"]');if(!b||!loaded||saving)return;const a=b.dataset.action,id=b.dataset.id||'', [k,...tail]=id.split(':'),rid=tail.join(':');try{if(a==='v2-new')moduleModal(k);if(a==='v2-edit')moduleModal(k,rid);if(a==='v2-delete'&&moduleProjectArchived(
        state[k]?.find(x=>x.id===rid)
    )){
        toast('Restore the linked project before deleting this record.',true);
        return;
    }
    if(a==='v2-delete'&&confirm('Delete this record?'))await update(s=>s[k]=s[k].filter(x=>x.id!==rid),'Record deleted.');if(a==='v2-preset')moduleModal('presets',null,{name:'Cinematic 4K starting point',camera:'Example camera',lens:'Example lens',resolution:'4K',fps:'23.98',shutter:'1/50',aperture:'f/2.8–5.6',profile:'',notes:'Adjust ISO and white balance to scene.'});if(a==='v2-backup'){const r=await fetch('/api/backup/run',{method:'POST'});if(!r.ok&&r.status!==409)throw Error('Backup request failed.');toast(r.status===409?'Backup already running.':'Backup started. Refresh status for results.');await backupStatus();}if(a==='v2-backup-status')await backupStatus();if(a==='v2-logout'){
        if(reviewSavePending){
            toast('Resolve the pending save before signing out.',true);
            return;
        }

        b.disabled=true;

        const r=await fetch('/api/logout',{
            method:'POST'
        });

        if(!r.ok)
            throw Error('Sign-out failed.');

        studioAccess.confirmLogout();
        loginView();
    }if(a==='v2-youtube'){b.disabled=true;const r=await fetch('/api/youtube');const x=await r.json();if(!r.ok)throw Error(x.error);if($('#youtube-result'))$('#youtube-result').textContent=`${x.title} · ${x.views} lifetime views · ${x.subscribers||'hidden'} subscribers · ${x.videos} videos`;moduleModal('analytics',null,{date:today(),period:'Lifetime (public API)',views:x.views,subscribers:x.subscribers,notes:`Public Data API: ${x.title}; ${x.videos} public videos. Counts may be rounded.`});}}catch(err){toast(err.message,true);}finally{b.disabled=false;}});
