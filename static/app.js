'use strict';
const $=s=>document.querySelector(s), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const statuses=['Planning','Filming','Editing','Ready','Published'], types=['YouTube video','YouTube Short','TikTok','Instagram Reel','Other'], cats=['Camera','Lens','Audio','Lighting','Support','Storage','3D printing','Computer','Other'], conditions=['Ready','Needs attention','In use','Retired'], eventTypes=['Filming','Editing','Publishing','Planning','Rest / Recovery','Other'];
const icons={archive:'<rect x="3" y="3" width="18" height="5" rx="1"/><path d="M5 8v13h14V8M10 12h4"/>',dashboard:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',projects:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',equipment:'<path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10H2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="m10 2 4 0 1 3 3 1 3 3-1 3 1 3-3 3-3 1-1 3h-4l-1-3-3-1-3-3 1-3-1-3 3-3 3-1z"/>',check:'<path d="m5 12 4 4L19 6"/>',activity:'<path d="M3 12h4l3-7 4 14 3-7h4"/>'};
const icon=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[n]||icons.projects}</svg>`;
const nav=[['dashboard','Overview'],['projects','Projects'],['calendar','Calendar'],['equipment','Equipment'],['presets','Camera'],['experiments','A/B tests'],['analytics','Analytics'],['prints','3D printing'],['sessions','Filming plan'],['ai',"Creator's Assistant"],['settings','Settings']];
let state={projects:[],equipment:[],events:[]},version=0,loaded=false,saving=false,filter='All',search='',equipFilter='All',equipSearch='',month=new Date(),modalSave=null,toastTimer;
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
const dateKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const dateObj=s=>new Date(s+'T12:00:00');
const pretty=s=>s&&Number.isFinite(dateObj(s).getTime())?dateObj(s).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'No date set';
const today=()=>dateKey(new Date());
const copy=x=>JSON.parse(JSON.stringify(x));
function statusText(msg,cls=''){const e=$('#save-status');e.textContent=msg;e.className='save-status '+cls;}
function toast(msg,error=false){if(error&&$('#modal')?.open){ai34ModalMessage(msg,true);}const e=$('#toast');e.textContent=msg;e.className='show'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.className='',4500);}

// UI-004C — Server session and local display preference.
const studioAccess = (() => {
    const key = 'unbound.displayPreference';
    const layouts = ['management', 'tv', 'tablet'];

    let permission = null;
    let preference = 'management';

    const sharedKey = 'unbound.sessionChange';
    const lockKey = 'unbound.reauthenticationRequired';

    let sharedStamp = null;
    let locked = false;
    let epoch = 0;

    try {
        sharedStamp = localStorage.getItem(sharedKey) ?? null;
    } catch (_) {}

    try {
        locked = sessionStorage.getItem(lockKey) === '1';
    } catch (_) {}

    try {
        const stored = localStorage.getItem(key);
        if (layouts.includes(stored)) preference = stored;
    } catch (_) {}

    function remember(value) {
        if (!layouts.includes(value)) return false;
        preference = value;
        try {
            localStorage.setItem(key, value);
        } catch (_) {}
        return true;
    }

    function accept(mode) {
        if (locked) return false;

        if (!['management', 'display'].includes(mode))
            return false;

        if (permission !== null && permission !== mode)
            return false;

        permission = mode;
        return true;
    }


    // Browser coordination only. Authentication remains server-side.
    function requireLogin() {
        locked = true;
        permission = null;
        epoch++;

        try {
            sessionStorage.setItem(lockKey, '1');
        } catch (_) {}
    }

    function publishSessionChange() {
        sharedStamp = Date.now().toString(36) +
            '-' + Math.random().toString(36).slice(2);

        try {
            localStorage.setItem(sharedKey, sharedStamp);
        } catch (_) {}
    }

    function observeSessionChange() {
        let current;

        try {
            current = localStorage.getItem(sharedKey) ?? null;
        } catch (_) {
            return false;
        }

        if (current === sharedStamp) return false;

        sharedStamp = current;
        requireLogin();

        return true;
    }

    // Call only after successful server authentication.
    function confirmLogin(mode) {
        if (!['management', 'display'].includes(mode))
            return false;

        locked = false;
        permission = mode;
        epoch++;

        try {
            sessionStorage.removeItem(lockKey);
        } catch (_) {}

        publishSessionChange();

        return true;
    }

    function confirmLogout() {
        requireLogin();
        publishSessionChange();
    }

    return {
        accept,
        remember,
        requireLogin,
        observeSessionChange,
        confirmLogin,
        confirmLogout,
        requiresLogin() { return locked; },
        sessionEpoch() { return epoch; },
        sharedKey() { return sharedKey; },
        reset() { permission = null; epoch++; },
        permission() { return permission; },
        preference() { return preference; },
        canWrite() { return permission === 'management'; },
        isDisplay() { return permission === 'display'; },
        layout() {
            if (permission === 'management')
                return 'management';
            if (permission === 'display')
                return preference === 'tv' ? 'tv' : 'tablet';
            return null;
        },
        loginMode(layout) {
            if (!layouts.includes(layout)) return null;
            return layout === 'management'
                ? 'management' : 'display';
        },
        loginOptions() {
            return [
                ['management', 'Management'],
                ['tv', 'Studio TV — Read-only'],
                ['tablet', 'Studio Tablet — Read-only']
            ].map(([value, label]) =>
                `<option value="${value}"
                    ${preference === value ? 'selected' : ''}>
                    ${label}
                </option>`
            ).join('');
        }
    };
})();


async function load(show=false) {
    if(saving || reviewSavePending) return;

    if(studioAccess.requiresLogin()){
        if(typeof loginView === 'function'){
            loginView();
        }else{
            document.addEventListener(
                'DOMContentLoaded',
                () => {
                    if(studioAccess.requiresLogin())
                        loginView();
                },
                {once:true}
            );
        }

        return;
    }

    const epoch = studioAccess.sessionEpoch();

    const current = () =>
        epoch === studioAccess.sessionEpoch() &&
        !studioAccess.requiresLogin();

    overviewRefresh.manualStarted();
    statusText('Connecting…');

    try{
        const r = await fetch('/api/state',{
            cache:'no-store'
        });

        if(!current()) return;

        if(r.status===401){
            studioAccess.requireLogin();
            loginView();
            return;
        }

        if(!r.ok)
            throw Error('Could not connect to server.');

        const x = await r.json();

        if(!current()) return;

        if(!studioAccess.accept(x.mode)){
            studioAccess.requireLogin();
            loginView();
            return;
        }

        document.body.classList.remove('signed-out');

        state=x.state;
        version=x.version;
        loaded=true;

        overviewRefresh.refreshed();
        statusText('● Saved locally','ok');

        render();

        if(show) toast('Workspace refreshed.');

    }catch(e){
        if(!current()) return;

        statusText('Offline','error');

        if(!loaded)
            $('#content').innerHTML=`
                <div class="notice">
                    Could not connect to the Unbound server.
                    Start the server, then click Refresh.
                </div>`;

        toast(e.message,true);

    }finally{
        overviewRefresh.manualFinished();
    }
}

// RC.14: synchronize server-owned project metadata.
function applySavedProjectMetadata(workspace, metadata){
    if(!metadata || typeof metadata !== 'object')
        return workspace;

    for(const project of workspace.projects || []){
        if(!Object.prototype.hasOwnProperty.call(
            metadata, project.id
        )) continue;

        const stamp = metadata[project.id];

        if(typeof stamp === 'string'){
            project.modifiedAt = stamp;
        }else if(stamp === null){
            delete project.modifiedAt;
        }
    }

    return workspace;
}

// Compare creative content independently of server-owned
// modification timestamps during uncertain save recovery.
function reviewSaveComparable(workspace){
    const comparable = JSON.parse(JSON.stringify(workspace));

    for(const project of comparable.projects || [])
        delete project.modifiedAt;

    return comparable;
}

async function update(mutator,message='Saved.',archiveAction=null,chatAssociation=null,reviewComplete=null,backupRestore=false,equipmentAction=null) {if(!studioAccess.canWrite()){toast('Management access required.',true);return false;}if(!loaded||saving||reviewSavePending){toast('Please wait for the current save or reconnect.',true);return false;}let next=copy(state);mutator(next);
if(reviewComplete)return reviewSaveStart(
    next,message,chatAssociation,reviewComplete
);
saving=true;overviewRefresh.invalidate();statusText('Saving…');try{const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version,state:next,...(archiveAction?{archiveAction}:{}),...(chatAssociation?{chatAssociation}:{}),...(backupRestore?{backupRestore:true}:{}),...(equipmentAction?{equipmentAction}:{})})});const x=await r.json();if(r.status===401){loginView();return false;}if(!r.ok)throw Error(x.error||'Save failed.');state=applySavedProjectMetadata(next,x.projectModifiedAt);version=x.version;statusText('● Saved locally','ok');render();toast(message);return true;}catch(e){statusText('Not saved','error');toast(e.message,true);render();return false;}finally{saving=false;overviewRefresh.schedule();}}

// WF-001E: verify uncertain review saves without writing again.
function reviewSaveCanonical(value){
    return JSON.stringify(value,(_,v)=>{
        if(v&&typeof v==='object'&&!Array.isArray(v)){
            return Object.fromEntries(
                Object.keys(v).sort().map(k=>[k,v[k]])
            );
        }
        return v;
    });
}

function reviewSaveOutcome(attempt,current){
    if(!attempt||!current||
        !Number.isInteger(attempt.version)||
        !Number.isInteger(current.version)||
        !attempt.state||!current.state||
        current.version<attempt.version){
        return 'unavailable';
    }

    if(current.version===attempt.version){
        return 'unconfirmed';
    }

    if(reviewSaveCanonical(reviewSaveComparable(current.state))===
        reviewSaveCanonical(reviewSaveComparable(attempt.state))){
        return 'confirmed';
    }

    return 'conflict';
}

async function reviewSaveReadback(attempt){
    try{
        const response=await fetch('/api/state',{
            cache:'no-store'
        });

        if(!response.ok){
            return {
                outcome:'unavailable',
                authRequired:response.status===401
            };
        }

        const current=await response.json();
        return {
            outcome:reviewSaveOutcome(attempt,current),
            current
        };
    }catch{
        return {outcome:'unavailable'};
    }
}

// Preserve the exact serialized request for an explicit retry.
function reviewSaveRequest(version,state,chatAssociation=null){
    return JSON.stringify({
        version,
        state,
        ...(chatAssociation?{chatAssociation}:{})
    });
}

async function reviewSaveTransmit(body,replay=false){
    const attempt=JSON.parse(body);
    let error='Save outcome could not be confirmed.';

    try{
        const response=await fetch('/api/state',{
            method:'PUT',
            headers:{'Content-Type':'application/json'},
            body
        });

        if(response.status===401){
            return {
                outcome:'unavailable',
                authRequired:true
            };
        }

        const result=await response.json();

        if(response.ok&&result.version===attempt.version+1){
            return {
                outcome:'confirmed',
                current:{
                    version:result.version,
                    state:applySavedProjectMetadata(
                        attempt.state,
                        result.projectModifiedAt
                    )
                }
            };
        }

        error=result.error||error;

        // A first request explicitly rejected by the server
        // did not commit. A replay still requires verification.
        if(!replay&&response.status>=400&&response.status<500){
            return {
                outcome:'rejected',
                status:response.status,
                error
            };
        }
    }catch(e){
        error=e.message||error;
    }

    const verified=await reviewSaveReadback(attempt);

    return {...verified,error};
}

// Called only after the user explicitly requests recovery.
// Never regenerate identifiers or advance the original version.
async function reviewSaveRetry(body,sessionValid=null){
    const attempt=JSON.parse(body);

    if(sessionValid && !sessionValid()){
        return {
            outcome:'unavailable',
            authRequired:true
        };
    }

    const verified=await reviewSaveReadback(attempt);

    if(sessionValid && (
        !sessionValid() ||
        (verified.current &&
         verified.current.mode!=='management')
    )){
        return {
            outcome:'unavailable',
            authRequired:true,
            error:'Management session changed during verification.'
        };
    }

    if(verified.outcome!=='unconfirmed'){
        return verified;
    }

    return reviewSaveTransmit(body,true);
}

// WF-001E: retain an unresolved review request in memory.
let reviewSavePending=null;

function reviewSaveControls(pending,locked){
    const fields=$('#modal-fields');
    const button=$('#modal-submit');

    if(fields)fields.inert=locked;

    const needsAuth=locked&&pending.authRequired;
    const existing=$('#review-save-auth');

    if(needsAuth&&!existing){
        $('#modal-leading-actions')?.insertAdjacentHTML(
            'beforeend',
            `<div id="review-save-auth" class="form-field">
                <label for="review-save-password">
                    Sign in again to recover your save
                </label>
                <input id="review-save-password"
                    type="password"
                    autocomplete="current-password">
            </div>`
        );
    }else if(!needsAuth){
        existing?.remove();
    }

    if(button)button.textContent=locked
        ? needsAuth?'Sign in / retry save':'Verify / retry save'
        : pending.label;
}

function reviewSaveClear(pending){
    reviewSavePending=null;
    reviewSaveControls(pending,false);
}


async function reviewSaveAuthenticate(pending){
    if(!pending.authRequired &&
       studioAccess.canWrite()) return;

    pending.authRequired=true;

    if(!studioAccess.requiresLogin())
        studioAccess.requireLogin();

    const input=$('#review-save-password');

    if(!input?.value){
        throw Error('Enter your workspace password.');
    }

    const password=input.value;
    input.value='';

    const epoch=studioAccess.sessionEpoch();

    const response=await fetch('/api/login',{
        method:'POST',
        headers:{
            'Content-Type':'application/json'
        },
        body:JSON.stringify({
            password,
            mode:'management'
        })
    });

    if(!response.ok){
        throw Error(
            'Sign-in failed. Please try again.'
        );
    }

    const result=await response.json();

    if(epoch!==studioAccess.sessionEpoch()){
        throw Error(
            'Session changed during authentication. Sign in again.'
        );
    }

    if(result.mode!=='management'){
        throw Error(
            'Management access is required to recover this save.'
        );
    }

    if(!studioAccess.confirmLogin(result.mode)){
        throw Error('Invalid recovery permissions.');
    }

    pending.authRequired=false;
    reviewSaveControls(pending,true);
}

async function reviewSaveRun(pending,retry=false){
    if(saving)return false;

    saving=true;
    overviewRefresh.invalidate();
    statusText(retry?'Verifying save…':'Saving…');

    try{
        let result;

        try{
            if(retry)await reviewSaveAuthenticate(pending);

            const epoch=studioAccess.sessionEpoch();

            const sessionValid=() =>
                studioAccess.canWrite() &&
                studioAccess.sessionEpoch()===epoch;

            if(!sessionValid()){
                pending.authRequired=true;
                throw Error('Management access required.');
            }

            result=retry
                ? await reviewSaveRetry(
                    pending.body,sessionValid
                )
                : await reviewSaveTransmit(pending.body);

            if(!sessionValid()){
                result={
                    outcome:'unavailable',
                    authRequired:true,
                    error:'Session changed. Verify the original save after signing in.'
                };
            }
        }catch(e){
            result={
                outcome:'unavailable',
                authRequired:pending.authRequired,
                error:e.message
            };
        }

        if(result.outcome==='confirmed'){
            state=result.current.state;
            version=result.current.version;

            reviewSaveClear(pending);

            statusText('● Saved locally','ok');
            ai34ModalMessage('',false);
            render();
            toast(pending.message);

            return true;
        }

        if(result.outcome==='rejected'){
            reviewSaveClear(pending);

            statusText('Not saved','error');

            ai34ModalMessage(
                result.error||'The server rejected the save.',
                true
            );

            return false;
        }

        pending.authRequired=Boolean(
            result.authRequired ||
            !studioAccess.canWrite()
        );

        if(pending.authRequired &&
           !studioAccess.requiresLogin())
            studioAccess.requireLogin();

        reviewSaveControls(pending,true);
        statusText('Save unconfirmed','error');

        const message=pending.authRequired
            ? result.error||'Your session expired. Sign in again to verify the original save.'
            : result.outcome==='conflict'
            ? 'Workspace changed. Retry is blocked unless the original save can be verified. Review the latest workspace before creating another project.'
            : 'Save not confirmed. Your original request is retained. Use Verify / retry save when connected.';

        ai34ModalMessage(message,true);

        return false;
    }finally{
        saving=false;
        overviewRefresh.schedule();
    }
}

function reviewSaveStart(next,message,association,complete){
    if(reviewSavePending||saving)return false;

    const pending={
        body:reviewSaveRequest(version,next,association),
        message,
        complete,
        label:$('#modal-submit')?.textContent||'Save'
    };

    reviewSavePending=pending;
    return reviewSaveRun(pending);
}

async function reviewSaveClose(){
    const pending=reviewSavePending;

    if(!pending){
        $('#modal').close();
        return;
    }

    if(saving)return;

    if(!confirm(
        'Verify the original save before closing? No new save will be sent.'
    ))return;

    saving=true;
    overviewRefresh.invalidate();
    statusText('Verifying save…');

    try{
        const epoch=studioAccess.sessionEpoch();

        let result;

        if(!studioAccess.canWrite()){
            result={
                outcome:'unavailable',
                authRequired:true
            };
        }else{
            result=await reviewSaveReadback(
                JSON.parse(pending.body)
            );

            if(!studioAccess.canWrite() ||
               studioAccess.sessionEpoch()!==epoch ||
               (result.current &&
                result.current.mode!=='management')){
                result={
                    outcome:'unavailable',
                    authRequired:true
                };
            }
        }

        if(result.outcome==='confirmed'){
            state=result.current.state;
            version=result.current.version;

            reviewSaveClear(pending);

            statusText('● Saved locally','ok');
            ai34ModalMessage('',false);
            $('#modal').close();
            render();
            toast(pending.message);
            pending.complete();

            return;
        }

        if(result.outcome==='conflict'){
            if(confirm(
                'The workspace has changed and the original save cannot be confirmed. Close this review and inspect the latest workspace? Unsaved review edits will be discarded. Check for the original project before creating another.'
            )){
                state=result.current.state;
                version=result.current.version;

                reviewSaveClear(pending);

                statusText('● Saved locally','ok');
                ai34ModalMessage('',false);
                $('#modal').close();
                render();

                toast('Latest workspace loaded. Check the original project before creating another.');

                return;
            }
        }

        pending.authRequired=Boolean(
            result.authRequired ||
            !studioAccess.canWrite()
        );

        if(pending.authRequired &&
           !studioAccess.requiresLogin())
            studioAccess.requireLogin();

        reviewSaveControls(pending,true);
        statusText('Save unconfirmed','error');

        ai34ModalMessage(
            pending.authRequired
                ? 'Sign in again to verify the original save.'
                : 'The original save remains unconfirmed. Your request has been retained. Verify again when connected.',
            true
        );
    }finally{
        saving=false;
        overviewRefresh.schedule();
    }
}

// UI-003: Browser-local, read-only Overview refresh.
const overviewRefresh = (() => {
    const key = 'unbound.overviewRefreshSeconds';
    const allowed = ['0', '30', '60', '120', '300'];

    let seconds = '0';
    let timer = null;
    let controller = null;
    let generation = 0;
    let manualLoads = 0;
    let lastRefresh = null;
    let warning = '';

    try {
        const stored = localStorage.getItem(key);
        if (allowed.includes(stored)) seconds = stored;
    } catch (_) {}

    function invalidate() {
        generation++;
        clearTimeout(timer);
        timer = null;
        if (controller) controller.abort();
    }

    // Studio refresh is independent of Management preferences.
    function interval() {
        return studioAccess.isDisplay() ? '30' : seconds;
    }

    function eligible() {
        if (interval() === '0' || !loaded || saving ||
            manualLoads || document.hidden ||
            route() !== 'dashboard' || $('#modal')?.open) {
            return false;
        }

        if (typeof aiBusy !== 'undefined' && aiBusy)
            return false;

        const active = document.activeElement;

        if (active?.closest('#content, #nav') &&
            !(studioAccess.isDisplay() &&
              active === $('#content')) &&
            active.matches(
                'input, select, textarea, [contenteditable="true"], :focus-visible'
            )) return false;

        return true;
    }

    function schedule() {
        clearTimeout(timer);
        timer = null;

        if (interval() === '0' || !loaded || controller ||
            manualLoads || document.hidden ||
            route() !== 'dashboard') return;

        timer = setTimeout(tick, Number(interval()) * 1000);
    }

    function updateStatus() {
        const el = $('#overview-refresh-status');
        if (!el) return;

        const effective = interval();

        const mode = effective === '0'
            ? 'Auto-refresh off'
            : 'Auto-refresh: every ' + effective + ' seconds';

        const last = lastRefresh
            ? lastRefresh.toLocaleTimeString()
            : 'Not yet refreshed';

        el.textContent = mode + ' · Last refreshed: ' + last +
            (warning ? ' · ' + warning : '');
    }

    function refreshed() {
        lastRefresh = new Date();
        warning = '';
        updateStatus();
    }

    async function tick() {
        timer = null;

        if (!eligible() || controller) {
            schedule();
            return;
        }

        const request = new AbortController();
        controller = request;

        const epoch = generation;
        const originalState = state;
        const originalVersion = version;

        const current = () =>
            epoch === generation &&
            state === originalState &&
            version === originalVersion &&
            eligible();

        const timeout = setTimeout(
            () => request.abort(), 15000
        );

        try {
            const response = await fetch('/api/state', {
                cache: 'no-store',
                signal: request.signal
            });

            if (!current()) return;

            if (response.status === 401) {
                studioAccess.requireLogin();
                invalidate();
                mountNasBackupMonitor(false);
                loginView();
                return;
            }

            if (!response.ok)
                throw Error('Refresh unavailable');

            const data = await response.json();

            if (!current() || request.signal.aborted)
                return;

            if (!Number.isSafeInteger(data.version) ||
                data.version < version ||
                !data.state ||
                !Array.isArray(data.state.projects) ||
                !Array.isArray(data.state.equipment)) {
                throw Error('Invalid workspace response');
            }

            if (!studioAccess.accept(data.mode)) {
                studioAccess.requireLogin();
                invalidate();
                mountNasBackupMonitor(false);
                loginView();
                return;
            }

            refreshed();

            // Avoid unnecessary rerenders and NAS monitor resets.
            if (data.version !== version) {
                state = data.state;
                version = data.version;
                render();
            }
        } catch (_) {
            if (current()) {
                warning = 'Refresh unavailable; retrying';
                updateStatus();
            }
        } finally {
            clearTimeout(timeout);
            if (controller === request) controller = null;
            schedule();
        }
    }

    function settingsPanel() {
        const labels = {
            '0': 'Off',
            '30': '30 seconds',
            '60': '60 seconds',
            '120': '2 minutes',
            '300': '5 minutes'
        };

        return `<section class="panel">
            <div class="panel-head">
                <h2>Overview auto-refresh</h2>
            </div>
            <div class="form-field">
                <label for="overview-refresh-interval">
                    Refresh interval
                </label>
                <select id="overview-refresh-interval">
                    ${allowed.map(v =>
                        `<option value="${v}"
                        ${seconds === v ? 'selected' : ''}>
                        ${labels[v]}</option>`
                    ).join('')}
                </select>
            </div>
            <p class="muted small-text">
                Refresh Overview data automatically on this
                browser. Editing pages are not refreshed.
            </p>
            <p id="overview-refresh-preference"
               role="status"></p>
        </section>`;
    }

    function set(value, persist = true) {
        if (!allowed.includes(value)) return;

        invalidate();
        seconds = value;
        warning = '';

        let saved = true;

        if (persist) {
            try {
                localStorage.setItem(key, seconds);
            } catch (_) {
                saved = false;
            }
        }

        const select = $('#overview-refresh-interval');
        if (select) select.value = seconds;

        const status = $('#overview-refresh-preference');

        if (status) {
            status.textContent = saved
                ? 'Preference saved on this browser.'
                : 'Preference applied for this session only.';
        }

        updateStatus();
        schedule();
    }

    document.addEventListener('change', event => {
        if (event.target.id === 'overview-refresh-interval')
            set(event.target.value);
    });

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) invalidate();
        else schedule();
    });

    window.addEventListener('hashchange', invalidate);

    window.addEventListener('storage', event => {
        if (event.key === key || event.key === null)
            set(
                allowed.includes(event.newValue)
                    ? event.newValue : '0',
                false
            );
    });

    return {
        settingsPanel,
        invalidate,
        refreshed,
        schedule,
        rendered() {
            updateStatus();
            schedule();
        },
        manualStarted() {
            manualLoads++;
            invalidate();
        },
        manualFinished() {
            manualLoads--;
            schedule();
        }
    };
})();

function overviewPreset(){
  const presets={
    '#projects/all':'All',
    '#projects/production':'In production',
    '#projects/published':'Published',
    '#projects/archived':'Archived',
    '#projects/lifetime':'All (including archived)',
    '#projects/published-history':'Published (including archived)'
  };
  if(presets[location.hash]){
    filter=presets[location.hash];
    search='';
  }
  if(location.hash==='#equipment/all'){
    equipFilter='All';
    equipSearch='';
  }
}
overviewPreset();
window.addEventListener('hashchange',overviewPreset);

const route=()=>{
  const r=decodeURIComponent(location.hash.slice(1)||'dashboard');
  if(['projects/all','projects/production','projects/published','projects/archived','projects/lifetime','projects/published-history'].includes(r))
    return 'projects';
  if(r==='equipment/all')return 'equipment';
  return r;
};
function go(r){location.hash=r;}
function head(k,title,desc,action=''){return `<div class="page-head"><div><div class="eyebrow">${esc(k)}</div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div>${action}</div>`;}
const btn=(text,action,cls='primary',id='',glyph='')=>`<button class="btn ${cls}" data-action="${action}"${id?` data-id="${esc(id)}"`:''}>${glyph?icon(glyph):''}${esc(text)}</button>`;
const status=s=>`<span class="status ${statuses.includes(s)?s.toLowerCase():''}">${esc(s)}</span>`;
const empty=(i,t,d,action='')=>`<div class="empty">${icon(i)}<strong>${esc(t)}</strong><p>${esc(d)}</p>${action}</div>`;
const taskStats=p=>{const all=[...p.shots,...p.checklist];return {total:all.length,done:all.filter(t=>t.done).length};};
function bar(pct){return `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><svg viewBox="0 0 100 7" preserveAspectRatio="none"><rect width="${pct}" height="7" rx="2"/></svg></div>`;}
function progress(p){const {total,done}=taskStats(p);return `<div><div class="progress-row"><span class="muted">Production tasks</span><strong>${done}/${total}</strong></div>${bar(total?Math.round(done/total*100):0)}</div>`;}
function entries(){return [...state.projects.filter(p=>p.date).map(p=>({id:p.id,title:p.title,date:p.date,type:'Publish • '+p.type,project:true,notes:''})),...state.events.map(e=>({...e,project:false})),...state.sessions.map(e=>({id:e.id,title:e.name,date:e.date,type:'Filming · '+e.start+' · '+e.minutes+' min',session:true,linkedProject:e.project,notes:e.notes}))].sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title));}
function calendarEntryArchived(e){
    const id=e.project===true
        ?e.id
        :e.linkedProject||e.projectId||'';

    return projectIsArchived(
        state.projects.find(p=>p.id===id)
    );
}

function calendarProjectLabel(e){
  const id=e.project===true
    ?e.id
    :e.linkedProject||e.projectId||'';

  const p=id&&state.projects.find(x=>x.id===id);

  if(!p){
    return '<span class="cal-project muted">'+
      (id?'Project unavailable':'Unassigned')+
      '</span>';
  }

  return '<a class="cal-project cal-project-link" href="#project/'+
    encodeURIComponent(p.id)+'">'+
    esc(p.title)+' ↗</a>';
}

function eventRow(e){
    const archived=state.projects.some(p=>
        p.archived===true&&p.id===(
            e.project===true?e.id:e.linkedProject||e.projectId
        )
    );
    const d=dateObj(e.date);return `<div class="list-row ai34-agenda-row ${ai34Color(e)}"><div class="datebox"><strong>${Number.isFinite(d.getTime())?d.getDate():'–'}</strong><small>${Number.isFinite(d.getTime())?d.toLocaleDateString(undefined,{month:'short'}):''}</small></div><div class="grow cal-event-content">${calendarProjectLabel(e)}${e.project===true?'':'<strong>'+esc(e.title)+'</strong>'}<small><span class="ai34-agenda-category">${esc(e.project||e.session?e.type:ai34Category(e))}</span> · ${esc(pretty(e.date))}</small></div>${archived
        ?btn('View archive','open-project','ghost small',e.project===true?e.id:e.linkedProject||e.projectId)
        :btn(e.project?'Open':'Edit',e.project?'open-project':e.session?'v2-edit':'edit-event','ghost small',e.session?'sessions:'+e.id:e.id)}${archived||e.project||e.session?'':`<button class="icon-btn" data-action="delete-event" data-id="${esc(e.id)}" aria-label="Delete event">✕</button>`}</div>`;}
function dashboard(){const allProjects=state.projects,p=allProjects.filter(x=>!projectIsArchived(x)),active=p.filter(x=>['Filming','Editing','Ready'].includes(x.status)),published=allProjects.filter(x=>x.status==='Published'),due=entries().filter(e=>!calendarEntryArchived(e)).filter(e=>e.date>=today()&&(!e.project||p.find(x=>x.id===e.id)?.status!=='Published')).slice(0,5);const metric=(label,val,note,i,target)=>`<a class="metric overview-link" href="#${target}"><div class="metric-top">${label}<span class="metric-icon">${icon(i)}</span></div><div class="metric-value">${val}</div><div class="metric-note">${note}</div></a>`;
return head('YOUR CREATIVE WORKSPACE','Creator overview','Plan, film, edit and publish — one project at a time.')+`<p class="muted small-text" id="overview-refresh-status"></p>`+dashboard21()+`<div class="metrics">${metric('Total projects',allProjects.length,'Lifetime projects','projects','projects/lifetime')}${metric('In production',active.length,'Filming, editing or ready','activity','projects/production')}${metric('Published',published.length,'Lifetime completed videos','check','projects/published-history')}${metric('Equipment',state.equipment.length,'Items in your inventory','equipment','equipment/all')}</div><div class="overview-layout"><div class="overview-columns"><div class="overview-column overview-production"><section class="panel"><div class="panel-head"><h2>Production pipeline</h2><a class="text-link" href="#projects">All projects ↗</a></div><div class="pipeline">${statuses.map(s=>{const n=p.filter(x=>x.status===s).length;return `<div class="pipeline-row"><span>${s}</span>${bar(p.length?Math.round(n/p.length*100):0)}<span>${n}</span></div>`;}).join('')}</div></section></div><div class="overview-column overview-schedule"><section class="panel"><div class="panel-head"><h2>Upcoming schedule</h2><a class="text-link" href="#calendar">Calendar ↗</a></div>${due.length?due.map(eventRow).join(''):empty('calendar','Nothing scheduled','Add a publish date or calendar event.',btn('+ Add event','new-event','ghost small'))}</section></div><div class="overview-column overview-recent"><section class="panel"><div class="panel-head"><h2>Recent projects</h2><a class="text-link" href="#projects">View all ↗</a></div>${p.length?p.slice().reverse().slice(0,5).map(x=>`<div class="list-row"><div class="metric-icon">${icon('projects')}</div><div class="grow"><strong>${esc(x.title)}</strong><small>${esc(x.type)} · ${esc(pretty(x.date))}</small></div>${status(x.status)}${btn('Open','open-project','ghost small',x.id)}</div>`).join(''):allProjects.length
        ?empty(
            'archive',
            'No active projects',
            allProjects.length===1
                ?'Your completed project is safely archived.'
                :'Your '+allProjects.length+' completed projects are safely archived.',
            '<div class="archive-empty-actions"><a class="btn ghost small" href="#projects/archived">View archive</a>'+btn('+ New project','new-project','ghost small')+'</div>'
        )
        :empty('projects','Start your first project','Create a project and organize the shots, checklist and delivery date.',btn('+ New project','new-project','ghost small'))}</section></div><div class="overview-column overview-printers"></div></div></div>`;}
const options=(arr,selected)=>arr.map(x=>`<option${x===selected?' selected':''}>${esc(x)}</option>`).join('');

function projectIsArchived(p){
    return p?.archived===true;
}

function projectArchiveDate(p){
    const stamp=new Date(p.archivedAt||'');
    return Number.isFinite(stamp.getTime())
        ?stamp.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})
        :'Date unavailable';
}

function projectMatchesFilter(p,selected){
    if(selected==='Archived')return projectIsArchived(p);
    if(selected==='All (including archived)')return true;
    if(selected==='Published (including archived)')
        return p.status==='Published';
    if(projectIsArchived(p))return false;

    if(selected==='In production')
        return ['Filming','Editing','Ready'].includes(p.status);

    return selected==='All'||p.status===selected;
}

function projectArchiveButton(p){
    if(projectIsArchived(p))
        return btn('Restore','restore-project','ghost',p.id);

    if(p.status==='Published')
        return btn('Archive','archive-project','ghost archive-action',p.id,'archive');

    return '';
}

function projectCardActions(p){
    const open=btn('Open project','open-project','primary',p.id);

    if(projectIsArchived(p))
        return open+projectArchiveButton(p);

    return open+
        btn('Edit','edit-project','ghost',p.id)+
        projectArchiveButton(p)+
        btn('Delete','delete-project','danger',p.id);
}

async function projectArchive(id,action){
    const p=state.projects.find(x=>x.id===id);

    if(!p||!['archive','restore'].includes(action))
        return false;

    const archiving=action==='archive';

    if(archiving&&(projectIsArchived(p)||p.status!=='Published'))
        return false;

    if(!archiving&&!projectIsArchived(p))
        return false;

    if(aiBusy||ai32Unsaved){
        toast('Finish the current Assistant request or save its draft first.',true);
        return false;
    }

    const question=archiving
        ?'Archive "'+p.title+'"?\n\nProject content and publishing history will be preserved. Restore the project to resume editing.'
        :'Restore "'+p.title+'"?\n\nThe project will return to the workspace with its Published status intact.';

    if(!confirm(question))return false;

    const ok=await update(s=>{
        const target=s.projects.find(x=>x.id===id);

        if(archiving){
            target.archived=true;
            target.archivedAt=new Date().toISOString();
        }else{
            delete target.archived;
            delete target.archivedAt;
        }
    },archiving?'Project archived.':'Project restored.',{
        projectId:id,
        action
    });

    if(ok){
        filter=archiving?'Archived':'Published';
        search='';
        const destination=archiving
            ?'projects/archived'
            :'projects/published';

        if(location.hash==='#'+destination)render();
        else go(destination);
    }

    return ok;
}

// RC.14: local project sorting preference.
const projectSortPreference = (() => {
    const key = 'unbound.projectSort';
    const allowed = ['default', 'modified'];
    let value = 'default';

    try {
        const stored = localStorage.getItem(key);
        if (allowed.includes(stored)) value = stored;
    } catch {}

    return {
        get: () => value,
        set(next) {
            if (!allowed.includes(next)) return;
            value = next;

            try {
                localStorage.setItem(key, value);
            } catch {}
        }
    };
})();

function projectModifiedSortKey(project) {
    const stamp = project.modifiedAt;

    if (
        typeof stamp !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/.test(stamp)
    ) return null;

    if (!Number.isFinite(Date.parse(stamp))) return null;

    // Normalize fractional precision without losing microseconds.
    const parts = stamp.slice(0, -1).split('.');

    return parts[0] + '.' +
        (parts[1] || '').padEnd(6, '0') + 'Z';
}

function sortProjectRecords(records, mode) {
    const result = [...records];

    if (mode !== 'modified') return result;

    return result.sort((a, b) => {
        const first = projectModifiedSortKey(a);
        const second = projectModifiedSortKey(b);

        if (first === second) return 0;
        if (first === null) return 1;
        if (second === null) return -1;

        return first > second ? -1 : 1;
    });
}

function projectSortControl(id) {
    const mode = projectSortPreference.get();

    return `<select id="${id}" aria-label="Sort projects">
        <option value="default"
            ${mode === 'default' ? 'selected' : ''}>
            Default order
        </option>
        <option value="modified"
            ${mode === 'modified' ? 'selected' : ''}>
            Last modified
        </option>
    </select>`;
}

function projectCards(){const p=sortProjectRecords(state.projects.filter(x=>projectMatchesFilter(x,filter)&&`${x.title} ${x.description} ${x.type} ${projectProductionType(x)}`.toLowerCase().includes(search.toLowerCase())),projectSortPreference.get());return p.length?`<div class="card-grid">${p.map(x=>`<article class="project-card"><div class="card-top"><span class="muted small-text">${esc(projectClassificationLabel(x))}</span>${status(x.status)}${projectIsArchived(x)?status('Archived'):''}</div><h2>${esc(x.title)}</h2><p class="card-description">${esc(x.description||'No description added.')}</p><div class="muted small-text">Publish: ${esc(pretty(x.date))}</div>${projectIsArchived(x)?`<p class="muted small-text">Archived: ${esc(projectArchiveDate(x))} · Read-only</p>`:''}${progress(x)}<div class="card-bottom project-card-actions">${projectCardActions(x)}</div></article>`).join('')}</div>`:empty('projects','No matching projects',state.projects.length?'Try changing your search or filter.':'Add your first production to start planning.',btn('+ New project','new-project','ghost small'));}
function projects(){return head('PRODUCTION','Projects','Manage ideas, shot lists, deadlines and production status.',btn('+ New project','new-project'))+`<div class="toolbar"><input class="search" id="project-search" aria-label="Search projects" placeholder="Search projects…" value="${esc(search)}"><select id="project-filter" aria-label="Filter project status">${options(['All','In production',...statuses,'Archived','All (including archived)','Published (including archived)'],filter)}</select>${projectSortControl("project-sort")}</div><div id="project-results">${projectCards()}</div>`;}
function tasks(p,k,label,placeholder){return `<section class="panel ${k==='shots'&&ai34Expanded?'ai34-expanded':''}"><div class="panel-head"><h2>${label}</h2><span class="muted small-text">${p[k].filter(t=>t.done).length}/${p[k].length} done</span></div>${k==='shots'&&p.shots.length?ai34ShotTools(p):''}${p[k].length?`<div class="card-bottom" style="margin:0 0 10px"><button type="button" class="btn ghost small" data-action="project-bulk-tasks" data-id="${esc(p.id)}" data-kind="${k}">Bulk select / manage</button></div>`:''}${p[k].length?p[k].map((t,i)=>`<div class="task ${t.done?'done':''}"><input type="checkbox" id="task-${esc(t.id)}" data-task="${esc(t.id)}" data-kind="${k}" data-project="${esc(p.id)}" ${t.done?'checked':''}><label for="task-${esc(t.id)}">${esc(t.text)}${k==='shots'?ai33ShotDetails(t):''}</label>${k==='shots'&&ai34Expanded?ai34MoveButtons(p,t,i):''}<button class="icon-btn" data-action="edit-task" data-id="${esc(p.id)}" data-kind="${k}" data-task="${esc(t.id)}" aria-label="Edit task">✎</button><button class="icon-btn" data-action="delete-task" data-id="${esc(p.id)}" data-kind="${k}" data-task="${esc(t.id)}" aria-label="Delete task">✕</button></div>`).join(''):'<p class="muted small-text">Nothing added yet.</p>'}<form class="task-form" data-project="${esc(p.id)}" data-kind="${k}"><input name="task" required maxlength="500" aria-label="${label} item" placeholder="${placeholder}"><button class="btn primary" type="submit">+ Add</button></form>${k==='checklist'&&!p[k].length?`<div class="detail-meta">${btn('Add starter checklist','starter-checklist','ghost small',p.id)}</div>`:''}</section>`;}

function archivedTasks(p,key,label){
    return `<section class="panel">
        <div class="panel-head">
            <h2>${esc(label)}</h2>
            <span class="muted small-text">
                ${p[key].filter(t=>t.done).length}/${p[key].length} done
            </span>
        </div>
        ${p[key].length?p[key].map(t=>`
            <div class="task ${t.done?'done':''}">
                <span aria-label="${t.done?'Complete':'Incomplete'}">
                    ${t.done?'✓':'○'}
                </span>
                <div class="grow">
                    ${esc(t.text)}
                    ${key==='shots'?ai33ShotDetails(t):''}
                </div>
            </div>`).join(''):
            '<p class="muted">Nothing added yet.</p>'}
    </section>`;
}


function archivedConversationHistory(p){
    const chats=(state.ai_chats||[])
        .filter(c=>c.projectId===p.id)
        .slice()
        .sort((a,b)=>b.updated.localeCompare(a.updated));

    function turns(c){
        try{
            const items=JSON.parse(c.turns);
            return Array.isArray(items)?items:null;
        }catch{
            return null;
        }
    }

    return `<section class="panel">
        <div class="panel-head">
            <h2>Creator's Assistant history</h2>
            <span class="muted small-text">Read-only</span>
        </div>
        ${chats.length?chats.map(c=>{
            const items=turns(c);

            return `<details>
                <summary>
                    ${esc(c.title)}
                    <span class="muted small-text">
                        ${items?items.length+(items.length===1?' turn':' turns'):'History unavailable'}
                    </span>
                </summary>
                ${items?items.map(t=>`
                    <div class="notice">
                        <small class="muted">${esc(t.date)}</small>
                        <p><strong>Question</strong></p>
                        <div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(t.question)}</div>
                        <p><strong>Assistant</strong></p>
                        <div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(t.answer)}</div>
                    </div>`).join('')||
                    '<p class="muted">No saved turns.</p>':
                    '<p class="muted">Saved history could not be displayed.</p>'}
            </details>`;
        }).join(''):
        '<p class="muted">No saved project conversations.</p>'}
    </section>`;
}


function archivedScheduleHistory(p){
    const events=(state.events||[])
        .filter(e=>e.projectId===p.id);

    const sessions=(state.sessions||[])
        .filter(e=>e.project===p.id);

    return `<section class="panel">
        <div class="panel-head">
            <h2>Production schedule history</h2>
            <span class="muted small-text">Read-only</span>
        </div>
        ${events.map(e=>`
            <div class="list-row">
                <div class="grow">
                    <strong>${esc(e.title)}</strong>
                    <small>${esc(e.date)} · ${esc(e.type)}</small>
                    <p class="detail-note">${esc(e.notes||'')}</p>
                </div>
            </div>`).join('')}
        ${sessions.map(e=>`
            <div class="list-row">
                <div class="grow">
                    <strong>${esc(e.name)}</strong>
                    <small>
                        ${esc(e.date)} · ${esc(e.start)}
                        · ${esc(e.minutes)} min
                    </small>
                    <p class="muted small-text">
                        Film ${esc(e.work)} min /
                        Rest ${esc(e.rest)} min
                    </p>
                    <p class="detail-note">${esc(e.notes||'')}</p>
                </div>
            </div>`).join('')}
        ${!events.length&&!sessions.length
            ?'<p class="muted">No associated schedule records.</p>'
            :''}
    </section>`;
}

const productionTypes=[
    'Photography',
    'Videography',
    'Hybrid'
];

function projectProductionType(p){
    return productionTypes.includes(p?.productionType)
        ? p.productionType
        : '';
}

function projectClassificationLabel(p){
    const classification=projectProductionType(p);
    return classification
        ? classification+' · '+p.type
        : p.type;
}

function projectChecklistLabel(p){
    const classification=projectProductionType(p);
    if(classification==='Photography')
        return 'Photography checklist';
    if(classification==='Hybrid')
        return 'Production checklist';
    return 'Filming checklist';
}

function archivedProjectDetail(p){
    return `<a class="text-link" href="#projects/archived">
        ← Archived projects
        </a>
        <div class="page-head detail">
            <div>
                <div class="eyebrow">${esc(projectClassificationLabel(p).toUpperCase())}</div>
                <h1>${esc(p.title)}</h1>
                <div class="detail-meta">
                    ${status(p.status)}
                    ${status('Archived')}
                </div>
                <p>Published: ${esc(pretty(p.date))}</p>
                <p>Archived: ${esc(projectArchiveDate(p))}</p>
            </div>
            <div class="detail-actions">
                <button class="btn ghost"
                    data-ai33-print="${esc(p.id)}">Print plan</button>
                ${btn('Restore project','restore-project','primary',p.id)}
            </div>
        </div>
        <div class="notice">
            This project is archived and read-only.
            Restore it to resume editing.
        </div>
        <div class="split">
            <section class="panel">
                <div class="panel-head"><h2>Project notes</h2></div>
                <p class="detail-note muted">${esc(p.description||'No notes added.')}</p>
            </section>
            <section class="panel">
                <div class="panel-head"><h2>Production status</h2></div>
                ${status(p.status)}
                ${progress(p)}
            </section>
        </div>
        <div class="split">
            ${archivedTasks(p,'shots','Shot list')}
            ${archivedTasks(p,'checklist',projectChecklistLabel(p))}
        </div>
        <div class="archive-history-stack">
            ${archivedScheduleHistory(p)}
            ${archivedConversationHistory(p)}
        </div>`;
}

function detail(id){const p=state.projects.find(x=>x.id===id);if(!p)return head('PRODUCTION','Project not found','This project may have been removed.')+`<a class="text-link" href="#projects">Back to projects</a>`;if(projectIsArchived(p))return archivedProjectDetail(p);return `<a class="text-link" href="#projects">← All projects</a><div class="page-head detail"><div><div class="eyebrow">${esc(projectClassificationLabel(p).toUpperCase())}</div><h1>${esc(p.title)}</h1><div class="detail-meta">${status(p.status)}<span class="muted">Publish: ${esc(pretty(p.date))}</span></div></div><div class="detail-actions"><button class="btn ghost" data-ai33-print="${esc(p.id)}">Print plan</button>
    <button type="button" class="btn ghost"
        id="ai-project-toggle" data-id="${esc(p.id)}"
        aria-expanded="${aiProjectOpen&&aiProjectScope===p.id}">
        Creator's Assistant
    </button> ${btn('Edit project','edit-project','ghost',p.id)} ${projectArchiveButton(p)} ${btn('Delete','delete-project','danger',p.id)}</div></div><div class="split"><section class="panel"><div class="panel-head"><h2>Project notes</h2></div><p class="detail-note muted">${esc(p.description||'Add notes, creative direction or a production outline.')}</p></section><section class="panel"><div class="panel-head"><h2>Production status</h2></div><select id="detail-status" data-id="${esc(p.id)}" aria-label="Production status">${options(statuses,p.status)}</select>${progress(p)}</section></div><div class="split">${tasks(p,'shots','Shot list','Add a shot…')}${tasks(p,'checklist',projectChecklistLabel(p),'Add a checklist item…')}</div>`;}
// Equipment investment calculations
function gearCostCents(value){
  if(value===undefined||value===null)return null;
  const s=String(value).trim();
  if(!s)return null;
  if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(s))return null;
  const [whole,fraction='']=s.split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}

function gearMoney(cents){
  return new Intl.NumberFormat('en-US',{
    style:'currency',
    currency:'USD'
  }).format(cents/100);
}

function gearInvestment(items){
  const categories=new Map();
  let total=0,missing=0,priced=0;

  for(const item of items){
    const name=item.category||'Uncategorized';
    if(!categories.has(name)){
      categories.set(name,{
        name,count:0,total:0,missing:0
      });
    }

    const row=categories.get(name);
    const cents=gearCostCents(item.purchaseCost);
    row.count++;

    if(cents===null){
      missing++;
      row.missing++;
    }else{
      total+=cents;
      row.total+=cents;
      priced++;
    }
  }

  return {
    total,missing,priced,
    count:items.length,
    categories:[...categories.values()]
      .sort((a,b)=>a.name.localeCompare(b.name))
  };
}

// EQ-001 — Equipment lifecycle and investment.
let gearArchiveFilter =
  typeof location!=='undefined' &&
  location.hash==='#equipment/all'?'all':'active';

function gearIsArchived(item){
  return item.archived === true;
}

function gearMatchesArchive(item,mode){
  return mode === 'all' ||
    (mode === 'active' && !gearIsArchived(item)) ||
    (mode === 'archived' && gearIsArchived(item));
}

function gearLifecycleInvestment(items){
  return {
    active: gearInvestment(
      items.filter(item=>!gearIsArchived(item))
    ),
    archived: gearInvestment(
      items.filter(gearIsArchived)
    ),
    lifetime: gearInvestment(items)
  };
}

let gearPriceFilter='all';

function gearMatchesPrice(item,mode){
  const recorded=gearCostCents(item.purchaseCost)!==null;
  return mode==='all'||
    (mode==='missing'&&!recorded)||
    (mode==='priced'&&recorded);
}

function gearInvestmentPanel(){
  const lifecycle=gearLifecycleInvestment(state.equipment);
  const data=lifecycle.lifetime;

  return `<section class="panel investment-panel"
    aria-labelledby="investment-heading">
    <div class="panel-head">
      <h2 id="investment-heading">Equipment investment</h2>
      <span class="muted small-text">USD · Active and retained equipment</span>
    </div>

    <div class="investment-summary">
      <button type="button" class="investment-action"
        data-gear-mode="active-investment">
        <span class="muted small-text">Active investment</span>
        <strong class="investment-total">${gearMoney(lifecycle.active.total)}</strong>
      </button>
      <button type="button" class="investment-action"
        data-gear-mode="all">
        <span class="muted small-text">Lifetime investment</span>
        <strong class="investment-total">${gearMoney(data.total)}</strong>
      </button>
      <button type="button" class="investment-action"
        data-gear-mode="all">
        <span class="muted small-text">Equipment items</span>
        <strong>${data.count}</strong>
        <small>${lifecycle.active.count} active · ${lifecycle.archived.count} archived</small>
      </button>
      <button type="button" class="investment-action"
        data-gear-mode="priced">
        <span class="muted small-text">Prices recorded</span>
        <strong>${data.priced}</strong>
      </button>
      <button type="button" class="investment-action"
        data-gear-mode="missing">
        <span class="muted small-text">Missing prices</span>
        <strong>${data.missing}</strong>
      </button>
    </div>

    ${data.categories.length?`
      <div class="investment-categories">
      ${data.categories.map(c=>`
        <button type="button"
          class="investment-category investment-action"
          data-gear-category="${esc(c.name)}"
          aria-pressed="${equipFilter===c.name}">

          <div>
            <strong>${esc(c.name)}</strong>
            <small>
              ${c.count} item${c.count===1?'':'s'}
              ${c.missing?' · '+c.missing+' unpriced':''}
            </small>
          </div>
          <strong class="investment-amount">
            ${c.count===c.missing?'—':gearMoney(c.total)}
          </strong>
        </button>
      `).join('')}
      </div>`:''}

    ${data.missing?`
      <p class="muted small-text investment-note">
        Totals include recorded purchase costs only.
      </p>`:''}
  </section>`;
}

// EQ-001 — Equipment lifecycle controls.
function gearArchiveSelect(id){
  return `<select id="${esc(id)}"
    aria-label="Filter equipment archive status">
    <option value="active"
      ${gearArchiveFilter==='active'?'selected':''}>Active</option>
    <option value="archived"
      ${gearArchiveFilter==='archived'?'selected':''}>Archived</option>
    <option value="all"
      ${gearArchiveFilter==='all'?'selected':''}>All equipment</option>
  </select>`;
}

function gearLifecycleActions(item){
  if(gearIsArchived(item)){
    return btn('Restore','restore-equipment','ghost',item.id)
      +btn('Delete permanently','delete-equipment','danger',item.id);
  }

  return btn('Edit item','edit-equipment','ghost',item.id)
    +btn('Archive','archive-equipment','ghost',item.id);
}

async function gearLifecycleAction(id,action){
  const item=state.equipment.find(x=>x.id===id);

  if(!item||!studioAccess.canWrite())return false;

  const archived=gearIsArchived(item);

  if(action==='archive'&&archived)return false;
  if(action!=='archive'&&!archived)return false;
  if(!['archive','restore','delete'].includes(action))return false;

  const prompts={
    archive:'Archive '+item.name+'? Historical records and purchase costs will be preserved.',
    restore:'Restore '+item.name+' to active equipment?',
    delete:'Permanently delete '+item.name+'? This removes its inventory record and recorded purchase cost. This action cannot be undone.'
  };

  if(!confirm(prompts[action]))return false;

  const messages={
    archive:'Equipment archived.',
    restore:'Equipment restored.',
    delete:'Equipment permanently deleted.'
  };

  return update(s=>{
    if(action==='delete'){
      s.equipment=s.equipment.filter(x=>x.id!==id);
      return;
    }

    const target=s.equipment.find(x=>x.id===id);

    if(action==='archive'){
      target.archived=true;
      target.archivedAt=new Date().toISOString();
    }else{
      delete target.archived;
      delete target.archivedAt;
    }
  },messages[action],null,null,null,false,{
    equipmentId:id,
    action
  });
}

function equipmentCards(){const a=state.equipment.filter(x=>gearMatchesArchive(x,gearArchiveFilter)&&gearMatchesPrice(x,gearPriceFilter)&&(equipFilter==='All'||(x.category||'Uncategorized')===equipFilter)&&`${x.name} ${x.notes}`.toLowerCase().includes(equipSearch.toLowerCase()));
const filtered=gearInvestment(a);
const labels=[];
if(gearArchiveFilter==='archived')labels.push('Archived equipment');
if(gearArchiveFilter==='all')labels.push('All equipment');
if(equipFilter!=='All')labels.push(equipFilter);
if(gearPriceFilter==='missing')labels.push('Missing prices');
if(gearPriceFilter==='priced')labels.push('Prices recorded');
if(equipSearch)labels.push('Search results');

const summary=`<div class="gear-filter-summary">
  <div role="status" aria-live="polite">
    <strong>${esc(labels.join(' · ')||'Active equipment')}</strong>
    <small>${a.length} item${a.length===1?'':'s'} ·
    ${filtered.priced?gearMoney(filtered.total)+' invested':'No recorded costs'}</small>
  </div>
  ${labels.length?'<button type="button" class="btn ghost small" data-gear-mode="clear">Clear filters</button>':''}
</div>`;

return summary+(a.length?`<div class="card-grid">${a.map(x=>`<article class="equipment-card"><div class="card-top"><span class="metric-icon">${icon('equipment')}</span><span class="status">${gearIsArchived(x)?'Archived · ':''}${esc(x.condition)}</span></div><h2>${esc(x.name)}</h2><span class="muted small-text">${esc(x.category)}</span>
<div class="gear-purchase-cost">${gearCostCents(x.purchaseCost)===null?'<span class="muted small-text">Price not recorded</span>':gearMoney(gearCostCents(x.purchaseCost))}</div>
<p class="card-description">${esc(x.notes||'No notes added.')}</p><div class="card-bottom">${gearLifecycleActions(x)}</div></article>`).join('')}</div>`:empty('equipment','No matching equipment',state.equipment.length?'Try changing your search or filter.':'Catalog your cameras, lenses, lights and other gear.',btn('+ Add gear','new-equipment','ghost small')));}
function equipment(){return head('GEAR LIBRARY','Equipment inventory','Keep track of your gear, condition and notes.',btn('+ Add gear','new-equipment'))+gearInvestmentPanel()+`<div class="toolbar">${btn('Manage categories','21-categories','ghost')} ${btn('Bulk import','21-import','ghost','equipment')}</div><div class="toolbar"><input class="search" id="equipment-search" aria-label="Search equipment" placeholder="Search equipment…" value="${esc(equipSearch)}"><select id="equipment-filter" aria-label="Filter equipment category">${options(['All',...equipmentCategories()],equipFilter)}</select>${gearArchiveSelect('equipment-archive-filter')}</div><div id="equipment-results">${equipmentCards()}</div>`;}
function calendar(){const y=month.getFullYear(),m=month.getMonth(),first=new Date(y,m,1),start=new Date(y,m,1-first.getDay()),all=entries().filter(e=>ai34Filter==='All'||ai34Category(e)===ai34Filter),days=Array.from({length:42},(_,i)=>new Date(start.getFullYear(),start.getMonth(),start.getDate()+i));const monthEvents=all.filter(e=>e.date.startsWith(`${y}-${String(m+1).padStart(2,'0')}`));return head('SCHEDULING','Content calendar','See publish dates, filming sessions and production milestones.')+`<section class="panel calendar-panel"><div class="panel-head"><div class="calendar-controls"><button class="icon-btn" data-action="prev-month" aria-label="Previous month">‹</button><h2>${first.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</h2><button class="icon-btn" data-action="next-month" aria-label="Next month">›</button></div>${btn('Today','today-month','ghost small')}</div>${ai34CalendarTools()}<div class="calendar-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>`<div class="weekday">${d}</div>`).join('')}${days.map(d=>{const key=dateKey(d);return `<div class="day ${d.getMonth()!==m?'other':''} ${key===today()?'today':''}"><button class="daynum" data-action="new-event" data-id="${key}" aria-label="Add event on ${key}">${d.getDate()}</button>${all.filter(e=>e.date===key).map(e=>`<button class="event-chip ${e.project?'':'custom'} ${ai34Color(e)}" title="${esc(e.title)}" data-action="${calendarEntryArchived(e)||e.project?'open-project':e.session?'v2-edit':'edit-event'}" data-id="${esc(calendarEntryArchived(e)?(e.project===true?e.id:e.linkedProject||e.projectId):e.session?'sessions:'+e.id:e.id)}">${esc(e.title)}</button>`).join('')}</div>`;}).join('')}</div></section><section class="panel agenda"><div class="panel-head"><h2>Monthly agenda</h2><span class="muted small-text">${monthEvents.length} scheduled</span></div>${monthEvents.length?monthEvents.map(eventRow).join(''):empty('calendar','No scheduled content','Click a day to add an event or assign a publish date to a project.')}</section>`;}
function settings(){return head('WORKSPACE','Settings & backups','Your data stays on the computer hosting Unbound.')+`<div class="notice">Password login is enabled; HTTP is not encrypted. Use a trusted private network only. Never expose port 8787 directly to the internet.</div><div class="settings-grid">${UnboundTheme.settingsPanel()}${overviewRefresh.settingsPanel()}<section class="panel"><div class="panel-head"><h2>Export workspace</h2></div><p>Download a JSON backup of all workspace modules (excluding credentials).</p>${btn('Download backup','export')}</section><section class="panel"><div class="panel-head"><h2>Restore workspace</h2></div><p>Import a previously exported backup. V2.1 backups replace all workspace records; older backups replace only the modules they contain. Export first.</p>${btn('Import backup','import','ghost')}</section><section class="panel"><div class="panel-head"><h2>Sample workspace</h2></div><p>Add example projects and gear inspired by TwitchdPrints. Existing records are preserved.</p>${btn('Add sample data','sample','ghost')}</section><section class="panel"><div class="panel-head"><h2>Local storage</h2></div><p>Data is saved in the server’s SQLite database and shared across browsers connected to this server. Use Refresh to see changes made on another device.</p><p>Projects: ${state.projects.length} · Equipment: ${state.equipment.length} · Events: ${state.events.length}</p></section>${backupPanel()}${brandingPanel()}</div>`;}

/* UI-007 — Mobile navigation */

function syncMobileNavigation(navElement, tab, previousScroll) {
    if (!navElement || !navElement.ownerDocument ||
        !navElement.parentNode ||
        typeof window.matchMedia !== 'function') return;

    if (!navElement._unboundMobileNav) {
        const doc = navElement.ownerDocument;
        const mobile = window.matchMedia('(max-width: 760px)');
        const reducedMotion = window.matchMedia(
            '(prefers-reduced-motion: reduce)'
        );

        const shell = doc.createElement('div');
        shell.className = 'mobile-nav-shell';

        function makeArrow(direction) {
            const button = doc.createElement('button');
            const label = direction < 0
                ? 'Scroll navigation left'
                : 'Scroll navigation right';

            button.type = 'button';
            button.className = 'mobile-nav-arrow';
            button.setAttribute('aria-label', label);
            button.setAttribute('aria-controls', 'nav');
            button.title = label;
            button.disabled = true;

            const path = direction < 0
                ? 'M15 18l-6-6 6-6'
                : 'M9 18l6-6-6-6';

            button.innerHTML =
                `<svg viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true">
                    <path d="${path}"/>
                </svg>`;

            button.addEventListener('click', () => {
                if (!mobile.matches || button.disabled) return;

                navElement.scrollBy({
                    left: direction * Math.max(
                        44, Math.floor(navElement.clientWidth * 0.8)
                    ),
                    behavior: reducedMotion.matches
                        ? 'instant' : 'smooth'
                });
            });

            return button;
        }

        const left = makeArrow(-1);
        const right = makeArrow(1);

        navElement.parentNode.insertBefore(shell, navElement);
        shell.append(left, navElement, right);

        let lastTab = null;
        let lastWidth = navElement.clientWidth;
        let wasMobile = mobile.matches;

        function updateArrows() {
            const maximum = Math.max(
                0, navElement.scrollWidth - navElement.clientWidth
            );

            left.disabled = !mobile.matches ||
                navElement.scrollLeft <= 2;

            right.disabled = !mobile.matches ||
                navElement.scrollLeft >= maximum - 2;
        }

        function revealActive() {
            if (!mobile.matches) return;

            const active = navElement.querySelector(
                '[aria-current="page"]'
            );

            if (!active) return;

            const viewport = navElement.getBoundingClientRect();
            const item = active.getBoundingClientRect();
            const start = viewport.left + navElement.clientLeft;
            const end = start + navElement.clientWidth;

            if (item.left < start) {
                navElement.scrollLeft += item.left - start;
            } else if (item.right > end) {
                navElement.scrollLeft += item.right - end;
            }
        }

        function onResize() {
            if (mobile.matches &&
                (!wasMobile ||
                 lastWidth !== navElement.clientWidth)) {
                revealActive();
            }

            lastWidth = navElement.clientWidth;
            wasMobile = mobile.matches;
            updateArrows();
        }

        navElement.addEventListener(
            'scroll', updateArrows, { passive: true }
        );

        window.addEventListener('resize', onResize);

        if (typeof window.ResizeObserver === 'function') {
            const observer = new window.ResizeObserver(onResize);
            observer.observe(navElement);
        }

        navElement._unboundMobileNav = {
            refresh(nextTab, scrollPosition) {
                const changed = nextTab !== lastTab;

                if (mobile.matches) {
                    if (Number.isFinite(scrollPosition)) {
                        navElement.scrollLeft = scrollPosition;
                    }

                    if (changed || !wasMobile) {
                        revealActive();
                    }
                }

                lastTab = nextTab;
                lastWidth = navElement.clientWidth;
                wasMobile = mobile.matches;
                updateArrows();
            }
        };
    }

    navElement._unboundMobileNav.refresh(tab, previousScroll);
}


// UI-004C — Shared read-only Overview.
function studioReadOnly(markup) {
    const template = document.createElement('template');
    template.innerHTML = markup;

    for (const control of
        template.content.querySelectorAll('[data-action]')) {

        const action = control.dataset.action;
        let destination = '';
        let label = '';

        if (action === 'open-project' && control.dataset.id) {
            destination = '#project/' +
                encodeURIComponent(control.dataset.id);
            label = 'Open';
        } else if (
            action === 'edit-event' || action === 'v2-edit'
        ) {
            destination = '#calendar';
            label = 'View schedule';
        }

        if (destination) {
            const link = document.createElement('a');
            link.className = 'btn ghost small';
            link.href = destination;
            link.textContent = label;
            control.replaceWith(link);
        } else {
            control.remove();
        }
    }

    for (const control of template.content.querySelectorAll(
        'form, input, select, textarea, [contenteditable]'
    )) {
        control.remove();
    }


    // Keep read-only instructions consistent with permissions.
    const wording = new Map([
        [
            'Add your first production to start planning.',
            'No projects have been added to this workspace.'
        ],
        [
            'Add your first print project.',
            'No print projects have been recorded.'
        ],
        [
            'Add your first filming session.',
            'No filming sessions have been scheduled.'
        ],
        [
            'No snapshots yet. Open Analytics to collect public statistics.',
            'No channel snapshots have been recorded.'
        ],
        [
            'Record Studio reporting periods or fetch public lifetime channel statistics. Private Studio metrics are entered manually.',
            'View recorded channel statistics and reporting periods.'
        ],
        [
            'Track print jobs, filament, costs and files for the TwitchdPrints workshop.',
            'View recorded print jobs, materials, costs and files.'
        ],
        [
            'Plan work and rest blocks at a pace you choose. Sessions appear in the content calendar.',
            'View scheduled filming sessions and planned work and rest blocks.'
        ]
    ]);

    const walker = document.createTreeWalker(
        template.content,
        NodeFilter.SHOW_TEXT
    );

    while (walker.nextNode()) {
        const node = walker.currentNode;
        const replacement = wording.get(
            node.textContent.trim()
        );

        if (replacement !== undefined)
            node.textContent = replacement;
    }

    return template.content;
}



function studioOverview() {
    return studioReadOnly(dashboard());
}

// UI-004C — Read-only project browsing.
function studioProjectResults() {
    const results = $('#studio-project-results');

    if (results) {
        results.replaceChildren(
            studioReadOnly(projectCards())
        );
    }
}

function studioProjectList() {
    return head(
        'STUDIO DISPLAY',
        'Projects',
        'Browse your production workspace in read-only mode.'
    ) + `
        <div class="toolbar">
            <input class="search"
                id="studio-project-search"
                aria-label="Search projects"
                placeholder="Search projects..."
                value="${esc(search)}">

            <select id="studio-project-filter"
                aria-label="Filter project status">
                ${options([
                    'All',
                    'In production',
                    ...statuses,
                    'Archived',
                    'All (including archived)',
                    'Published (including archived)'
                ], filter)}
            </select>
            ${projectSortControl('studio-project-sort')}
        </div>

        <div id="studio-project-results"></div>`;
}

function studioProjectDetail(id) {
    const p = state.projects.find(x => x.id === id);

    if (!p) {
        return head(
            'STUDIO DISPLAY',
            'Project not found',
            'This project may have been removed.'
        ) + `
            <a class="btn ghost" href="#projects">
                Back to projects
            </a>`;
    }

    return `
        <a class="text-link" href="#projects">
            ← Back to projects
        </a>

        <div class="page-head detail">
            <div>
                <div class="eyebrow">
                    ${esc(projectClassificationLabel(p))}
                </div>
                <h1>${esc(p.title)}</h1>
                <div class="detail-meta">
                    ${status(p.status)}
                    ${projectIsArchived(p)
                        ? status('Archived') : ''}
                    <span class="muted">
                        Publish: ${esc(pretty(p.date))}
                    </span>
                </div>
            </div>
            <span class="muted small-text">
                Read-only
            </span>
        </div>

        <div class="split">
            <section class="panel">
                <div class="panel-head">
                    <h2>Project notes</h2>
                </div>
                <p class="detail-note muted">
                    ${esc(p.description || 'No notes added.')}
                </p>
            </section>

            <section class="panel">
                <div class="panel-head">
                    <h2>Production status</h2>
                </div>
                ${status(p.status)}
                ${progress(p)}
            </section>
        </div>

        <div class="split">
            ${archivedTasks(p, 'shots', 'Shot list')}
            ${archivedTasks(
                p, 'checklist', projectChecklistLabel(p)
            )}
        </div>

        ${archivedScheduleHistory(p)}`;
}

function studioRenderProjects(r) {
    if (r === 'projects') {
        $('#crumb').textContent = 'Projects';

        $('#content').innerHTML = studioProjectList();

        studioProjectResults();

        $('#studio-project-search').oninput = event => {
            search = event.target.value;
            studioProjectResults();
        };

        $('#studio-project-filter').onchange = event => {
            filter = event.target.value;
            studioProjectResults();
        };

        $('#studio-project-sort').onchange = event => {
            projectSortPreference.set(event.target.value);
            studioProjectResults();
        };

        return true;
    }

    if (r.startsWith('project/')) {
        $('#crumb').textContent = 'Project details';

        $('#content').replaceChildren(
            studioReadOnly(
                studioProjectDetail(r.slice(8))
            )
        );

        return true;
    }

    return false;
}


// UI-004C — Interactive read-only calendar.
function studioCalendarEvents() {
    const first = new Date(
        month.getFullYear(), month.getMonth(), 1
    );

    const prefix = dateKey(first).slice(0, 7);

    return entries().filter(e =>
        String(e.date || '').startsWith(prefix + '-')
    );
}

function studioAgendaRow(e, i) {
    const d = dateObj(e.date);

    return `
        <div class="list-row ai34-agenda-row ${ai34Color(e)}">
            <div class="datebox">
                <strong>${d.getDate()}</strong>
                <small>${esc(d.toLocaleDateString(
                    undefined,{month:'short'}
                ))}</small>
            </div>

            <div class="grow cal-event-content">
                ${calendarProjectLabel(e)}

                ${e.project === true
                    ? ''
                    : '<strong>'+esc(e.title)+'</strong>'}

                <small>
                    <span class="ai34-agenda-category">
                        ${esc(e.project || e.session
                            ? e.type : ai34Category(e))}
                    </span>
                    · ${esc(pretty(e.date))}
                </small>
            </div>

            <button type="button"
                class="btn ghost small"
                data-studio-entry="${i}"
                aria-label="View details: ${esc(e.title)}">
                View details
            </button>
        </div>`;
}

function studioCalendar(events = studioCalendarEvents()) {
    const year = month.getFullYear();
    const m = month.getMonth();

    const first = new Date(year, m, 1);
    const start = new Date(
        year, m, 1 - first.getDay()
    );

    const days = Array.from({length: 42}, (_, i) =>
        new Date(
            start.getFullYear(),
            start.getMonth(),
            start.getDate() + i
        )
    );

    return head(
        'STUDIO DISPLAY',
        'Content calendar',
        'Browse your production schedule in read-only mode.'
    ) + `
        <section class="panel calendar-panel">
            <div class="panel-head">
                <div class="calendar-controls">
                    <button type="button"
                        class="icon-btn"
                        id="studio-prev-month"
                        aria-label="Previous month">‹</button>

                    <h2>${esc(first.toLocaleDateString(
                        undefined,
                        {month:'long', year:'numeric'}
                    ))}</h2>

                    <button type="button"
                        class="icon-btn"
                        id="studio-next-month"
                        aria-label="Next month">›</button>
                </div>

                <button type="button"
                    class="btn ghost small"
                    id="studio-today">Today</button>
            </div>

            <div class="calendar-grid">
                ${['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
                    .map(day =>
                        `<div class="weekday">${day}</div>`
                    ).join('')}

                ${days.map(day => {
                    const key = dateKey(day);

                    return `
                        <div class="day
                            ${day.getMonth()!==m?'other':''}
                            ${key===today()?'today':''}">

                            <span class="daynum">
                                ${day.getDate()}
                            </span>

                            ${events.map((e,i) =>
                                e.date===key
                                    ? `<button type="button"
                                        class="event-chip
                                            ${ai34Color(e)}"
                                        data-studio-entry="${i}"
                                        title="${esc(e.title)}">
                                        ${esc(e.title)}
                                       </button>`
                                    : ''
                            ).join('')}
                        </div>`;
                }).join('')}
            </div>
        </section>

        <section class="panel agenda">
            <div class="panel-head">
                <h2>Monthly agenda</h2>
                <span class="muted small-text">
                    ${events.length} scheduled
                </span>
            </div>

            ${events.map(studioAgendaRow).join('') ||
                '<p class="muted">Nothing scheduled this month.</p>'}
        </section>

        <dialog id="studio-calendar-dialog"
            aria-labelledby="studio-event-title">

            <div class="panel-head">
                <span class="eyebrow">EVENT DETAILS</span>

                <button type="button"
                    id="studio-event-close"
                    class="btn ghost small"
                    autofocus>Close</button>
            </div>

            <h2 id="studio-event-title"></h2>
            <div id="studio-event-details"></div>

            <p class="muted small-text">Read-only</p>
        </dialog>`;
}

function studioRenderCalendar(r) {
    if (r !== 'calendar') return false;

    $('#crumb').textContent = 'Calendar';
    const events = studioCalendarEvents();
    $('#content').innerHTML = studioCalendar(events);

    function changeMonth(offset) {
        month = new Date(
            month.getFullYear(),
            month.getMonth() + offset,
            1
        );

        studioRenderCalendar('calendar');
    }

    $('#studio-prev-month').onclick = () =>
        changeMonth(-1);

    $('#studio-next-month').onclick = () =>
        changeMonth(1);

    $('#studio-today').onclick = () => {
        month = new Date();
        studioRenderCalendar('calendar');
    };

    const dialog = $('#studio-calendar-dialog');

    $('#studio-event-close').onclick = () => {
        dialog.close();
    };

    for (const button of $('#content').querySelectorAll(
        '[data-studio-entry]'
    )) {
        button.onclick = () => {
            const e = events[Number(button.dataset.studioEntry)];

            if (!e) return;

            $('#studio-event-title').textContent = e.title;

            $('#studio-event-details').innerHTML = `
                <div class="studio-event-meta">
                    <span>${esc(pretty(e.date))}</span>
                    <span>${esc(e.type || 'Other')}</span>
                </div>

                <div class="studio-event-section">
                    <small class="muted">Associated project</small>
                    ${calendarProjectLabel(e)}
                    ${calendarEntryArchived(e)
                        ? '<small>Archived project</small>'
                        : ''}
                </div>

                <div class="studio-event-section">
                    <small class="muted">Production notes</small>
                    <p class="studio-event-notes">${esc(
                        e.notes || 'No notes added.'
                    )}</p>
                </div>`;

            dialog.querySelectorAll('a[href]').forEach(link => {
                link.addEventListener('click', () => dialog.close());
            });

            if (!dialog.open) dialog.showModal();
        };
    }

    return true;
}


// UI-004C — Read-only equipment inventory.
function studioEquipmentResults() {
    const results = $('#studio-equipment-results');

    if (results) {
        results.replaceChildren(
            studioReadOnly(equipmentCards())
        );
    }
}

function studioRenderEquipment() {
    $('#crumb').textContent = 'Equipment';

    $('#content').innerHTML = head(
        'STUDIO DISPLAY',
        'Equipment inventory',
        'Browse your gear in read-only mode.'
    ) + `
        <div id="studio-equipment-summary"></div>

        <div class="toolbar">
            <input class="search"
                id="studio-equipment-search"
                aria-label="Search equipment"
                placeholder="Search equipment..."
                value="${esc(equipSearch)}">

            <select id="studio-equipment-filter"
                aria-label="Filter equipment category">
                ${options(
                    ['All', ...equipmentCategories()],
                    equipFilter
                )}
            </select>
        </div>

        <div class="toolbar">
            ${gearArchiveSelect('studio-equipment-archive-filter')}
        </div>
        <div id="studio-equipment-results"></div>`;

    $('#studio-equipment-summary').replaceChildren(
        studioReadOnly(gearInvestmentPanel())
    );

    gearRefreshResults(false);

    $('#studio-equipment-search').oninput = event => {
        equipSearch = event.target.value;
        gearRefreshResults(false);
    };

    $('#studio-equipment-filter').onchange = event => {
        gearPriceFilter = 'all';
        equipFilter = event.target.value;
        gearRefreshResults(false);
    };
}

// UI-004C — Shared read-only module destinations.
function studioRenderModules(r) {
    if (r === 'equipment') {
        studioRenderEquipment();
        return true;
    }

    const allowed = [
        'analytics',
        'prints',
        'sessions'
    ];

    if (!allowed.includes(r) || !specs[r])
        return false;

    $('#crumb').textContent =
        nav.find(n => n[0] === r)?.[1]
        || 'Studio Display';

    $('#content').replaceChildren(
        studioReadOnly(modulePage(r))
    );

    if (r === 'analytics')
        status21();

    return true;
}

// UI-004C — Restricted Studio navigation.
function studioNavigation(tab) {
    const allowed = [
        'dashboard', 'projects', 'calendar',
        'equipment', 'analytics', 'prints',
        'sessions'
    ];

    return nav.filter(([key]) =>
        allowed.includes(key)
    ).map(([key, label]) => `
        <a href="#${key}"
            class="nav-item ${tab===key?'active':''}"
            ${tab===key?'aria-current="page"':''}>
            ${icon(key)}
            <span>${esc(label)}</span>
        </a>`
    ).join('');
}

function studioSetNavigation(open) {
    const expanded = Boolean(
        open && studioAccess.isDisplay()
    );

    document.body.classList.toggle(
        'studio-nav-open', expanded
    );

    const button = $('#studio-nav-toggle');

    if (button) {
        button.setAttribute(
            'aria-expanded', String(expanded)
        );

        button.textContent = expanded
            ? 'Close menu' : 'Menu';
    }

    return expanded;
}

function render(){if(!loaded)return;
    document.body.classList.toggle(
        'studio-display', studioAccess.isDisplay()
    );
    document.body.classList.toggle(
        'studio-tv',
        studioAccess.isDisplay() &&
        studioAccess.layout()==='tv'
    );
    if(studioAccess.isDisplay()){
        const r = route();
        const tab = r.startsWith('project/')
            ? 'projects' : r;

        renderLogo();

        const navigation = $('#nav');
        const previousScroll = navigation.scrollLeft;

        navigation.innerHTML = studioNavigation(tab);

        navigation.onclick = event => {
            if (event.target.closest('a[href]')) {
                studioSetNavigation(false);
            }
        };

        studioSetNavigation(
            document.body.classList.contains(
                'studio-nav-open'
            )
        );

        $('#studio-nav-toggle').onclick = () => {
            studioSetNavigation(
                !document.body.classList.contains(
                    'studio-nav-open'
                )
            );
        };

        syncMobileNavigation(
            navigation, tab, previousScroll
        );
        $('#studio-mode-label').textContent =
            studioAccess.layout()==='tv'
                ? 'Studio TV'
                : 'Studio Tablet';

        if(r==='dashboard'){
            $('#crumb').textContent='Overview';
            $('#content').replaceChildren(studioOverview());

            mountNasBackupMonitor(true);
        } else if (
            studioRenderProjects(r) ||
            studioRenderCalendar(r) ||
            studioRenderModules(r)
        ) {
            mountNasBackupMonitor(false);
        } else {
            const tab = r.startsWith('project/')
                ? 'projects' : r;

            const title = nav.find(n=>n[0]===tab)?.[1]
                || 'Studio Display';

            $('#crumb').textContent=title;
            $('#content').innerHTML=`
                <section class="panel">
                    <div class="eyebrow">READ-ONLY</div>
                    <h1>${esc(title)}</h1>
                    <p>This destination requires Management access.</p>
                    <a class="btn ghost" href="#dashboard">
                        Return to Overview
                    </a>
                </section>`;

            mountNasBackupMonitor(false);
        }

        statusText('Read-only','ok');
        overviewRefresh.rendered();
        return;
    }
    if(!studioAccess.canWrite())return;

    $('#nav').onclick = null;

    const assistantViewport=aiComposerCaptureViewport();

    renderLogo();const r=route(),tab=r.startsWith('project/')?'projects':r;aiProjectRestore(r);if(!aiProjectRoute(r))return;const navScroll=$('#nav').scrollLeft;$('#nav').innerHTML=nav.map(([k,t])=>`<a href="#${k}" class="nav-item ${tab===k?'active':''}" ${tab===k?'aria-current="page"':''}>${icon(k)}<span>${t}</span></a>`).join('');syncMobileNavigation($('#nav'),tab,navScroll);$('#crumb').textContent=nav.find(n=>n[0]===tab)?.[1]||'Overview';$('#content').innerHTML=r.startsWith('project/')?detail(r.slice(8))+(projectIsArchived(state.projects.find(p=>p.id===r.slice(8)))?'':aiProjectPanel(r.slice(8))):(specs[r]?modulePage(r):({dashboard,projects,calendar,equipment,settings,ai:aiPage}[r]||dashboard)());if(r==='settings')backupStatus();if(r==='analytics')status21();if(aiProjectView()){
        aiComposerRestoreViewport(assistantViewport);
        aiComposerSyncPending();
        aiStatus();
    }mountNasBackupMonitor(r==='dashboard');overviewRefresh.rendered();}
const field=(label,name,value='',kind='text',required=false)=>`<div class="form-field"><label for="f-${name}">${label}</label>${kind==='textarea'?`<textarea id="f-${name}" name="${name}" maxlength="10000" ${required?'required':''}>${esc(value)}</textarea>`:`<input id="f-${name}" name="${name}" type="${kind}" value="${esc(value)}" ${required?'required':''} ${kind==='text'?'maxlength="500"':''}>`}</div>`;
const selectField=(label,name,arr,val)=>`<div class="form-field"><label for="f-${name}">${label}</label><select id="f-${name}" name="${name}">${options(arr,val)}</select></div>`;
function openModal(title,fields,save,leadingActions=''){$('#modal').classList.remove('ai34-wide','ai34-film','unbound-shot-editor');
if(title==='Edit shot')$('#modal').classList.add('unbound-shot-editor');if(title==='Review production plan')$('#modal').classList.add('ai34-wide');ai34ModalMessage('',false);$('#modal-title').textContent=title;$('#modal-fields').innerHTML=fields;$('#modal-leading-actions').innerHTML=leadingActions;modalSave=save;$('#modal').showModal();$('#modal-fields').querySelector('input,select,textarea')?.focus();}
// WF-003 — Optional project default camera preset.
function projectDefaultPresetField(project){
    const current = project?.defaultCameraPreset;
    const presets = (state.presets||[])
        .filter(preset => projectPresetSnapshot(preset));

    const choices = [
        `<option value="" ${current?'':'selected'}>
            No default preset
        </option>`
    ];

    if(current){
        choices.push(
            `<option value="keep" selected>
                Keep saved default — ${esc(current.settings.preset)}
            </option>`
        );
    }

    for(const preset of presets){
        choices.push(
            `<option value="${esc('library:'+preset.id)}">
                ${esc(preset.name)} — ${esc(preset.camera)}
            </option>`
        );
    }

    return `<div class="form-field">
        <label for="f-projectPresetChoice">
            Default camera preset (optional)
        </label>
        <select id="f-projectPresetChoice"
                name="projectPresetChoice">
            ${choices.join('')}
        </select>
        <small class="muted">
            Applies to future manual shots only.
            Existing shots stay unchanged.
            Selecting a library preset captures its current settings.
        </small>
        ${current?`<small class="muted">
            Saved default: ${esc(current.settings.preset)}
            · ${esc(current.settings.body)}
        </small>`:''}
        ${!presets.length?`<small class="muted">
            No usable presets in the camera library.
        </small>`:''}
    </div>`;
}

function projectDefaultPresetSelection(project,choice,presets){
    if(choice===''){
        return {ok:true,snapshot:null};
    }

    if(choice==='keep'){
        return project?.defaultCameraPreset
            ? {ok:true,snapshot:copy(project.defaultCameraPreset)}
            : {ok:false};
    }

    if(typeof choice!=='string'||!choice.startsWith('library:')){
        return {ok:false};
    }

    const id=choice.slice(8);
    const preset=(presets||[]).find(p=>p.id===id);
    const snapshot=projectPresetSnapshot(preset);

    return snapshot
        ? {ok:true,snapshot}
        : {ok:false};
}

function projectModal(id){const p=state.projects.find(x=>x.id===id);if(projectIsArchived(p)){toast('Restore this project before editing.',true);return;}openModal(p?'Edit project':'New project',field('Project title','title',p?.title,'text',true)+
    selectField(
        'Production type',
        'productionType',
        ['Unclassified',...productionTypes],
        p ? projectProductionType(p)||'Unclassified'
          : 'Videography'
    )+projectDefaultPresetField(p)+`<div class="form-row">${selectField('Content type','type',types,p?.type||types[0])}${selectField('Production status','status',statuses,p?.status||statuses[0])}</div>`+field('Target publish date','date',p?.date,'date')+field('Description / creative notes','description',p?.description,'textarea'),async f=>{if(!f.title.trim())return false;const record={...p,...f,title:f.title.trim(),id:p?.id||uid(),shots:p?.shots||[],checklist:p?.checklist||[]};

    if(f.productionType==='Unclassified'){
        delete record.productionType;
    }else if(!productionTypes.includes(f.productionType)){
        toast('Choose a valid production type.',true);
        return false;
    }

    const selection=projectDefaultPresetSelection(
        p,f.projectPresetChoice,state.presets
    );

    if(!selection.ok){
        toast('Choose a valid camera preset or no default.',true);
        return false;
    }

    delete record.projectPresetChoice;

    if(selection.snapshot){
        record.defaultCameraPreset=selection.snapshot;
    }else{
        delete record.defaultCameraPreset;
    }

    const ok=await update(s=>{if(p)s.projects=s.projects.map(x=>x.id===p.id?record:x);else s.projects.push(record);},p?'Project updated.':'Project created.');if(ok&&!p)go('project/'+record.id);return ok;});}
function equipModal(id){const p=state.equipment.find(x=>x.id===id);
if(p&&gearIsArchived(p)){
  toast('Restore archived equipment before editing it.',true);
  return;
}openModal(p?'Edit gear':'Add equipment',field('Equipment name','name',p?.name,'text',true)+`<div class="form-row">${selectField('Category','category',equipmentCategories(),p?.category||equipmentCategories()[0])}${selectField('Condition','condition',conditions,p?.condition||conditions[0])}</div>`+`<div class="form-field">
<label for="gear-purchase-cost">Purchase cost (USD, optional)</label>
<input id="gear-purchase-cost" name="purchaseCost"
type="text" inputmode="decimal" maxlength="12"
placeholder="435.00"
value="${esc(p?.purchaseCost??'')}">
<small class="muted">Leave blank if unknown. Enter 0 for free equipment.</small>
</div>`+field('Notes / accessories / serial number','notes',p?.notes,'textarea'),f=>{if(!f.name.trim())return false;const cost=String(f.purchaseCost??'').trim();
const cents=gearCostCents(cost);
if(cost&&cents===null){
  toast('Enter a valid purchase cost, for example 435.00.',true);
  return false;
}
const item={...p,...f,name:f.name.trim(),id:p?.id||uid()};
if(cents===null)delete item.purchaseCost;
else item.purchaseCost=Math.floor(cents/100)+'.'+String(cents%100).padStart(2,'0');
return update(s=>{if(p)s.equipment=s.equipment.map(x=>x.id===p.id?item:x);else s.equipment.push(item);},'Equipment saved.');});}
function eventModal(id,date){
    const p=state.events.find(x=>x.id===id);
    if(p&&calendarEntryArchived(p)){
        toast('Restore the project before editing its calendar history.',true);
        return;
    }
    const projectField=moduleField(
        ['projectId','Project (optional)','project'],p
    );
    const leadingActions=p?`<button type="button"
        class="btn danger"
        data-action="delete-event"
        data-id="${esc(p.id)}">Delete event</button>`:'';

    openModal(
        p?'Edit calendar event':'Add calendar event',
        projectField+
        field('Event title','title',p?.title,'text',true)+
        `<div class="form-row">${
            field('Date','date',p?.date||date||today(),'date',true)
        }${
            selectField('Event type','type',eventTypes,
                p?.type||eventTypes[0])
        }</div>`+
        field('Notes','notes',p?.notes,'textarea'),
        f=>{
            if(!f.title.trim())return false;
            const item={
                ...p,...f,title:f.title.trim(),id:p?.id||uid()
            };
            if(!item.projectId)delete item.projectId;
            return update(s=>{
                if(p)s.events=s.events.map(
                    x=>x.id===p.id?item:x
                );
                else s.events.push(item);
            },'Calendar event saved.');
        },
        leadingActions
    );
}

function projectBulkTasks(id,kind){
    if(!['shots','checklist'].includes(kind))return;

    const p=state.projects.find(x=>x.id===id);

    if(!p||projectIsArchived(p)||!p[kind].length)return;

    const label=kind==='shots'?'shots':'checklist items';

    let preview=null;

    const presets=(state.presets||[]).filter(
        item=>projectPresetSnapshot(item)
    );

    openModal('Manage '+label,`
        <p class="muted">
            Select items to manage. These selection boxes
            do not change completion status.
        </p>

        <div class="card-bottom"
             style="flex-wrap:wrap;gap:8px;margin:10px 0">
            <button type="button" class="btn ghost small"
                    id="project-bulk-all">Select all</button>
            <button type="button" class="btn ghost small"
                    id="project-bulk-none">Deselect all</button>
            <span class="muted" id="project-bulk-count"
                  role="status"></span>
        </div>

        <div id="project-bulk-list"
             style="max-height:42vh;overflow:auto">
            ${p[kind].map(t=>`
                <div class="task">
                    <input type="checkbox" name="bulk-item"
                           value="${esc(t.id)}"
                           id="bulk-${esc(t.id)}">
                    <label for="bulk-${esc(t.id)}">
                        ${esc(t.text)}
                        ${t.done
                            ?' <span class="muted small-text">(Complete)</span>'
                            :''}
                    </label>
                </div>
            `).join('')}
        </div>

        <div class="form-field" style="margin-top:15px">
            <label for="project-bulk-action">
                Action for selected items
            </label>
            <select id="project-bulk-action"
                    name="bulkAction" required>
                <option value="">Choose an action...</option>
                <option value="complete">Mark complete</option>
                <option value="incomplete">Mark incomplete</option>
                <option value="delete">Delete selected</option>
                ${kind==='shots'
                    ?'<option value="preset">Apply camera preset</option>'
                    :''}
            </select>
        </div>

        ${kind==='shots'?`
            <div id="project-bulk-preset-tools" hidden>
                <div class="form-field">
                    <label for="project-bulk-preset">
                        Camera preset
                    </label>
                    <select id="project-bulk-preset"
                            name="bulkPreset">
                        <option value="">Choose preset...</option>
                        ${presets.map(item=>`
                            <option value="${esc(item.id)}">
                                ${esc(item.name)} —
                                ${esc(item.camera)}
                            </option>
                        `).join('')}
                    </select>
                </div>

                ${!presets.length
                    ?'<p class="muted">No usable camera presets. Add one in the preset library first.</p>'
                    :''}

                <div class="form-field">
                    <label for="project-bulk-mode">
                        Application method
                    </label>
                    <select id="project-bulk-mode"
                            name="bulkMode">
                        <option value="fill">
                            Fill missing settings only
                        </option>
                        <option value="replace">
                            Replace matching technical settings
                        </option>
                    </select>
                </div>

                <p class="muted small-text">
                    Empty preset settings never erase existing
                    values. Existing creative shot information
                    remains protected.
                </p>

                <button type="button" class="btn ghost"
                        id="project-bulk-preview">
                    Preview changes
                </button>

                <div id="project-bulk-preview-result"
                     aria-live="polite"></div>
            </div>
        `:''}
    `,async f=>{
        const ids=selectedIds();

        if(!ids.length){
            toast('Select at least one item.',true);
            return false;
        }

        const current=state.projects.find(x=>x.id===id);

        if(!current||projectIsArchived(current)){
            toast('Choose an active project.',true);
            return false;
        }

        if(f.bulkAction==='preset'&&kind==='shots'){
            const preset=(state.presets||[]).find(
                item=>item.id===f.bulkPreset
            );

            const fresh=bulkCameraPresetPlan(
                current,ids,preset,f.bulkMode
            );

            if(!preview||!fresh.ok||
                JSON.stringify(preview)!==JSON.stringify(fresh)){
                invalidatePreview();
                toast(
                    'Preview the current changes before saving.',
                    true
                );
                return false;
            }

            if(!fresh.changeCount){
                toast('Nothing needs to be updated.',true);
                return false;
            }

            const method=fresh.mode==='fill'
                ?'Fill missing settings'
                :'Replace matching technical settings';

            if(!confirm(
                method+' for '+fresh.affectedCount+
                ' selected shots? '+fresh.changeCount+
                ' setting changes will be saved.'
            )){
                return false;
            }

            const candidate=copy(current);

            if(!bulkCameraPresetApply(candidate,fresh)){
                invalidatePreview();
                toast('Preview is no longer valid.',true);
                return false;
            }

            return update(s=>{
                const target=s.projects.find(x=>x.id===id);
                target.shots=candidate.shots;
            },fresh.affectedCount+' shots updated.');
        }

        if(!['complete','incomplete','delete']
            .includes(f.bulkAction)){
            toast('Choose an action.',true);
            return false;
        }

        const selected=new Set(ids);

        const count=current[kind].filter(
            t=>selected.has(t.id)
        ).length;

        if(!count){
            toast('No selected items remain.',true);
            return false;
        }

        if(f.bulkAction==='delete'&&!confirm(
            'Permanently delete '+count+' selected '+label+
            '? Unselected items will be kept.'
        ))return false;

        return update(s=>{
            const target=s.projects.find(x=>x.id===id);

            if(f.bulkAction==='delete'){
                target[kind]=target[kind].filter(
                    t=>!selected.has(t.id)
                );
            }else{
                target[kind].forEach(t=>{
                    if(selected.has(t.id))
                        t.done=f.bulkAction==='complete';
                });
            }
        },count+' '+label+' '+(
            f.bulkAction==='delete'?'removed.':'updated.'
        ));
    });

    const list=$('#project-bulk-list');

    const boxes=()=>Array.from(
        list.querySelectorAll('input[name="bulk-item"]')
    );

    const selectedIds=()=>boxes()
        .filter(x=>x.checked)
        .map(x=>x.value);

    const invalidatePreview=()=>{
        preview=null;

        const result=$('#project-bulk-preview-result');

        if(result)result.innerHTML='';
    };

    const refresh=()=>{
        $('#project-bulk-count').textContent=
            selectedIds().length+' of '+boxes().length+
            ' selected';

        invalidatePreview();
    };

    const select=checked=>{
        boxes().forEach(x=>x.checked=checked);
        refresh();
    };

    $('#project-bulk-all').onclick=()=>select(true);
    $('#project-bulk-none').onclick=()=>select(false);

    list.addEventListener('change',refresh);

    if(kind==='shots'){
        const action=$('#project-bulk-action');
        const tools=$('#project-bulk-preset-tools');
        const presetSelect=$('#project-bulk-preset');
        const modeSelect=$('#project-bulk-mode');

        action.addEventListener('change',()=>{
            tools.hidden=action.value!=='preset';
            invalidatePreview();
        });

        presetSelect.addEventListener(
            'change',invalidatePreview
        );

        modeSelect.addEventListener(
            'change',invalidatePreview
        );

        $('#project-bulk-preview').onclick=()=>{
            if(saving)return;

            const current=state.projects.find(
                item=>item.id===id
            );

            const preset=(state.presets||[]).find(
                item=>item.id===presetSelect.value
            );

            const plan=bulkCameraPresetPlan(
                current,
                selectedIds(),
                preset,
                modeSelect.value
            );

            preview=plan.ok?plan:null;

            $('#project-bulk-preview-result').innerHTML=
                bulkCameraPresetPreview(plan);
        };
    }

    refresh();
}
function taskEdit(id,kind,tid){const p=state.projects.find(x=>x.id===id),t=p?.[kind]?.find(x=>x.id===tid);if(!t)return;if(kind==='shots'){ai33EditShot(p,t);return;}openModal('Edit task',field('Task','text',t.text,'text',true),f=>f.text.trim()?update(s=>{s.projects.find(x=>x.id===id)[kind].find(x=>x.id===tid).text=f.text.trim();},'Task updated.'):false);}
const starter=['Charge camera batteries','Format / prepare memory cards','Check audio and lighting','Confirm exposure and white balance','Capture required B-roll','Back up footage'];

const photographyStarter=[
    'Charge camera batteries',
    'Prepare memory cards',
    'Prepare subject and composition',
    'Check lighting and exposure',
    'Verify focus and white balance',
    'Capture required photographs',
    'Back up photographs'
];

const hybridStarter=[
    'Charge batteries and prepare storage',
    'Prepare subject, composition and lighting',
    'Verify photography camera settings',
    'Verify video camera and audio settings',
    'Capture required photographs',
    'Capture required video and B-roll',
    'Back up photographs and footage'
];

function projectStarterChecklist(p){
    const classification=projectProductionType(p);

    if(classification==='Photography')
        return [...photographyStarter];

    if(classification==='Hybrid')
        return [...hybridStarter];

    return [...starter];
}

function addSamples(){const task=text=>({id:uid(),text,done:false});return update(s=>{s.projects.push({id:uid(),title:'Sample: Product showcase short',type:'YouTube Short',status:'Editing',date:'',description:'Example project: urban product B-roll and close-ups.',shots:['Wide hero shot','Detail of sole','Slow product reveal'].map(task),checklist:starter.map(task)},{id:uid(),title:'Sample: Studio setup tour',type:'YouTube video',status:'Planning',date:'',description:'Example project: show the workspace and creator workflow.',shots:['Hardware overview','Dashboard screen capture'].map(task),checklist:starter.map(task)});s.equipment.push(...[['Example mirrorless camera','Camera'],['Example zoom lens','Lens'],['Example external drive','Storage']].map(([name,category])=>({id:uid(),name:'Sample: '+name,category,condition:'Ready',notes:'Example inventory entry; edit or delete as needed.'})));},'Sample data added.');}
function download(){const b=new Blob([JSON.stringify({format:'twitchdprints-creator-hub',version:3,exportedAt:new Date().toISOString(),state},null,2)],{type:'application/json'}),url=URL.createObjectURL(b),a=document.createElement('a');a.href=url;a.download=`twitchdprints-backup-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Backup downloaded.');}
$('#modal-form').addEventListener('submit',async e=>{
    e.preventDefault();

    if(!modalSave||saving)return;

    const b=$('#modal-submit');
    b.disabled=true;

    try{
        ai34ModalMessage('',false);

        if(reviewSavePending){
            const pending=reviewSavePending;

            if(await reviewSaveRun(pending,true)){
                $('#modal').close();
                pending.complete();
            }

            return;
        }

        const f=Object.fromEntries(new FormData(e.target));

        if(await modalSave(f))$('#modal').close();
    }finally{
        b.disabled=false;
    }
});

$('#modal').addEventListener('cancel',e=>{
    if(!reviewSavePending)return;

    e.preventDefault();
    reviewSaveClose();
});

window.addEventListener('beforeunload',e=>{
    if(!reviewSavePending)return;

    e.preventDefault();
    e.returnValue='';
});
// WF-003 — Independent settings for newly created manual shots.
function projectManualTask(project,kind,text,id){
    const task={id,text,done:false};

    if(kind==='shots'&&project.defaultCameraPreset){
        task.camera=copy(
            project.defaultCameraPreset.settings
        );
    }

    return task;
}

document.addEventListener('submit',async e=>{
    if(!e.target.matches('.task-form'))return;

    e.preventDefault();

    const form=e.target;
    const text=new FormData(form).get('task').trim();
    const kind=form.dataset.kind;
    const projectId=form.dataset.project;

    if(!text||text.length>500)return;

    if(!['shots','checklist'].includes(kind))return;

    const project=state.projects.find(
        x=>x.id===projectId
    );

    if(!project||projectIsArchived(project)){
        toast('Choose an active project.',true);
        return;
    }

    await update(s=>{
        const target=s.projects.find(
            x=>x.id===projectId
        );

        target[kind].push(
            projectManualTask(target,kind,text,uid())
        );
    },'Task added.');
});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-action]');if(!b)return;const {action,id,kind,task}=b.dataset;if(action==='close-modal'){reviewSaveClose();return;}if(action==='refresh'){await load(true);return;}if(!loaded||saving)return;switch(action){case 'new-project':projectModal();break;case 'edit-project':projectModal(id);break;case 'open-project':go('project/'+id);break;case 'archive-project':await projectArchive(id,'archive');break;case 'restore-project':await projectArchive(id,'restore');break;case 'delete-project':{
    const project=state.projects.find(x=>x.id===id);
    if(!project)break;
    if(projectIsArchived(project)){toast('Restore this project before deleting.',true);break;}
    if(confirm('Delete "'+project.title+'"?\n\nThis permanently removes the project, its shot list, checklist and project publish date. Saved assistant conversations and standalone calendar events are retained.')){
        if(await update(s=>s.projects=s.projects.filter(x=>x.id!==id),'Project deleted.'))go('projects');
    }
    break;
}case 'new-equipment':equipModal();break;case 'edit-equipment':equipModal(id);break;case 'archive-equipment':
await gearLifecycleAction(id,'archive');break;
case 'restore-equipment':
await gearLifecycleAction(id,'restore');break;
case 'delete-equipment':
await gearLifecycleAction(id,'delete');break;case 'new-event':eventModal(null,id);break;case 'edit-event':eventModal(id);break;case 'delete-event':
if(calendarEntryArchived(state.events.find(x=>x.id===id)||{})){
    toast('Restore the project before deleting its calendar history.',true);
    break;
}
if(confirm('Delete this calendar event?')){
    const dialog=$('#modal');
    const inside=dialog.contains(b);
    const ok=await update(s=>s.events=s.events.filter(x=>x.id!==id),'Event deleted.');
    if(ok&&inside&&dialog.open&&b.isConnected)dialog.close();
}
break;case 'prev-month':month=new Date(month.getFullYear(),month.getMonth()-1,1);render();break;case 'next-month':month=new Date(month.getFullYear(),month.getMonth()+1,1);render();break;case 'today-month':month=new Date();render();break;case 'project-bulk-tasks':projectBulkTasks(id,kind);break;case 'edit-task':taskEdit(id,kind,task);break;case 'delete-task':await update(s=>{const p=s.projects.find(x=>x.id===id);p[kind]=p[kind].filter(t=>t.id!==task);},'Task removed.');break;case 'starter-checklist':{
        const p=state.projects.find(x=>x.id===id);

        if(!p||projectIsArchived(p)||p.checklist.length)
            break;

        await update(s=>{
            const target=s.projects.find(x=>x.id===id);

            if(!target||projectIsArchived(target)||
                target.checklist.length)return;

            target.checklist.push(
                ...projectStarterChecklist(target).map(
                    text=>({id:uid(),text,done:false})
                )
            );
        },'Starter checklist added.');
        break;
    }case 'export':download();break;case 'import':$('#import-file').click();break;case 'sample':if(confirm('Add sample projects and equipment?'))await addSamples();break;}});
document.addEventListener('change',async e=>{const t=e.target;if(t.id==='project-sort'){
        projectSortPreference.set(t.value);
        $('#project-results').innerHTML=projectCards();
    }else if(t.id==='project-filter'){filter=t.value;$('#project-results').innerHTML=projectCards();}else if(t.id==='equipment-filter'){equipFilter=t.value;$('#equipment-results').innerHTML=equipmentCards();}else if(t.id==='detail-status'){if(!await update(s=>s.projects.find(x=>x.id===t.dataset.id).status=t.value,'Status updated.'))render();}else if(t.matches('[data-task][type=checkbox]')){if(!await update(s=>s.projects.find(x=>x.id===t.dataset.project)[t.dataset.kind].find(x=>x.id===t.dataset.task).done=t.checked,'Checklist updated.'))render();}});
document.addEventListener('input',e=>{if(e.target.id==='project-search'){search=e.target.value;$('#project-results').innerHTML=projectCards();}else if(e.target.id==='equipment-search'){equipSearch=e.target.value;$('#equipment-results').innerHTML=equipmentCards();}});
$('#import-file').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{if(f.size>20*1024*1024)throw Error('Backup exceeds 20 MB.');const x=JSON.parse(await f.text());if(x.format!=='twitchdprints-creator-hub'||![1,2,3].includes(x.version)||!x.state)throw Error('Not a supported Unbound / Creator Hub backup.');if(confirm('Restore the records in this backup? Export your existing records first if needed.'))await update(s=>{s.projects=x.state.projects;s.equipment=x.state.equipment;s.events=x.state.events;if(x.version>=2)for(const k of extraKeys)if(Array.isArray(x.state[k]))s[k]=x.state[k];if(x.version===3)for(const k of extraKeys)if(!Array.isArray(x.state[k]))s[k]=[];},'Backup restored.',null,null,null,true);}catch(err){toast(err.message,true);}});
window.addEventListener('hashchange',()=>{
    if(studioAccess.isDisplay())
        studioSetNavigation(false);

    render();
    window.scrollTo(0,0);

    if(studioAccess.isDisplay())
        $('#content').focus({preventScroll:true});
});load();



/* Unbound — UI-005 workstation backup monitor */
function mountWorkstationBackupMonitor(parent) {
    const panel = document.createElement('section');
    panel.className = 'workstation-backup';

    panel.innerHTML = `
        <div class="panel-head">
            <div class="backup-heading">
                <svg class="backup-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="13" rx="2"/><path d="M2 20h20M8 16l-2 4M16 16l2 4"/></svg>
                <div>
                <h2>Lenovo Legion 7i → NAS</h2>
                <small class="muted" data-ws="mode">
                    Read-only backup monitoring
                </small>
                </div>
            </div>
            <span class="status nas-backup-status"
                  data-ws="status" role="status">
                Connecting
            </span>
        </div>

        <p class="muted" data-ws="message">
            Retrieving workstation status...
        </p>

        <div class="backup-activity">
        <div class="workstation-transfer"
             data-ws="transferArea" hidden>
            <small class="muted" data-ws="transferLabel">Reported data copied</small>
            <strong data-ws="bytes">--</strong>

        </div>

        <div data-ws="progressArea" hidden>
            <progress class="nas-backup-progress"
                      data-ws="progress"
                      max="5" value="0"
                      aria-label="Backup folders completed">
            </progress>
            <p class="muted small-text"
               data-ws="progressText"></p>
        </div>

            <small class="muted" data-ws="transferNote" hidden>Updated as folder summaries become available.</small>
            <small class="muted"
                   data-ws="activityNote" hidden></small>
            <small class="muted"
                   data-ws="metricsNote" hidden></small>
        </div>

        <div class="mini-metrics backup-metric-cubes">
            <div>
                <span data-ws="speedLabel">NAS write speed</span>
                <strong data-ws="speed">--</strong>
            </div>
            <div><span data-ws="etaLabel">Time remaining</span>
                <strong data-ws="eta">--</strong>
            </div>
            <div><span data-ws="filesLabel">Files transferred</span>
                <strong data-ws="files">--</strong>
            </div>
            <div><span data-ws="folderLabel">Current folder</span>
                <strong data-ws="folder">--</strong>
            </div>
        </div>

        <div class="nas-backup-details">
            <div>
                <span data-ws="lastLabel">Last successful live backup</span>
                <strong data-ws="last">Not available</strong>
            </div>
            <div>
                <span>Next scheduled backup</span>
                <strong data-ws="next">Not available</strong>
            </div>
        </div>

        <details class="workstation-folder-details"
                 data-ws="details" hidden>
            <summary>Folder details</summary>
            <div data-ws="folders"></div>
        </details>

        <p class="muted small-text" data-ws="heartbeat"></p>
    `;

    parent.prepend(panel);

    const el = key =>
        panel.querySelector('[data-ws="' + key + '"]');

    const put = (key, value) => {
        el(key).textContent = value;
    };

    const labels = {
        running: 'Running',
        completed: 'Completed',
        warning: 'Warning',
        failed: 'Failed',
        interrupted: 'Interrupted',
        queued: 'Queued',
        unknown: 'Unknown',
        unavailable: 'Unavailable'
    };

    const label = state =>
        Object.prototype.hasOwnProperty.call(labels, state)
            ? labels[state] : 'Unavailable';

    function formatDate(value) {
        if (!value) return 'Not available';
        const date = new Date(value);
        return Number.isFinite(date.getTime())
            ? date.toLocaleString()
            : 'Not available';
    }


    function setMetrics(names, values) {
        const keys = ['speed', 'eta', 'files', 'folder'];

        keys.forEach((key, i) => {
            put(key + 'Label', names[i]);
            put(key, values[i]);

            el(key + 'Label').title =
                key === 'speed' &&
                names[i] === 'NAS write speed'
                    ? 'Write throughput on the NAS share'
                    : '';
        });
    }

    const historicalLabels = [
        'Data copied', 'Duration', 'Folders', 'Result'
    ];

    const liveLabels = [
        'NAS write speed', 'Time remaining',
        'Files reported copied', 'Current folder'
    ];

    function validCount(value) {
        return Number.isSafeInteger(value) && value >= 0;
    }

    function metricBytes(value) {
        if (!validCount(value)) return '--';

        const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
        let size = value;
        let unit = 0;

        while (size >= 1024 && unit < units.length - 1) {
            size /= 1024;
            unit++;
        }

        return size.toFixed(unit ? 2 : 0) + ' ' + units[unit];
    }

    function metricDuration(value) {
        if (!validCount(value)) return '--';

        const hours = Math.floor(value / 3600);
        const minutes = Math.floor(value / 60) % 60;
        const seconds = value % 60;

        return (hours ? hours + 'h ' : '') +
            minutes + 'm ' + seconds + 's';
    }

    function successSummary(x) {
        const h = x.last_success_summary;

        if (x.simulated || x.mode === 'simulation' ||
            !h || h.result !== 'completed' ||
            !Number.isFinite(Date.parse(h.finished_at))) {
            return null;
        }

        if (x.last_success_at &&
            Date.parse(x.last_success_at) !==
            Date.parse(h.finished_at)) {
            return null;
        }

        return h;
    }

    function renderMetrics(x, activity) {
        const running = x.status === 'running' && !x.stale;
        let note = '';

        if (running) {
            const rows = Array.isArray(x.folders)
                ? x.folders.filter(f =>
                    ['completed', 'warning', 'failed']
                        .includes(f.status))
                : [];

            const files = rows.length &&
                rows.every(f => validCount(f.files_copied)) &&
                !x.simulated && x.mode === 'live'
                    ? rows.reduce((n, f) => n + f.files_copied, 0)
                    : null;

            setMetrics(liveLabels, [
                activity.speed,
                '--',
                validCount(files) ? files.toLocaleString() : '--',
                x.current_folder || '--'
            ]);

            note = x.simulated
                ? 'Example live activity'
                : 'Current run - reported activity';

        } else {
            const h = successSummary(x);

            const folders = h &&
                validCount(h.folders_completed) &&
                validCount(h.folders_total) &&
                h.folders_total > 0 &&
                h.folders_completed <= h.folders_total
                    ? h.folders_completed + '/' + h.folders_total
                    : '--';

            setMetrics(historicalLabels, [
                h ? metricBytes(h.bytes_copied) : '--',
                h ? metricDuration(h.duration_seconds) : '--',
                folders,
                h ? 'Successful' : '--'
            ]);

            note = h
                ? 'Last successful backup statistics'
                : 'Last successful backup statistics unavailable';

            if (h && validCount(h.files_copied)) {
                note += ' | ' +
                    h.files_copied.toLocaleString() + ' files copied';
            }

            if (h && validCount(h.files_failed)) {
                note += ' | ' +
                    h.files_failed.toLocaleString() + ' failed';
            }
        }

        if (x.history_error) {
            note += ' | History storage unavailable';
        }

        put('metricsNote', note);
        el('metricsNote').hidden = false;
    }

    function unavailable(message) {
        put('mode', 'Read-only backup monitoring');
        put('status', 'Unavailable');
        el('status').dataset.state = 'unavailable';
        put('message', message);
        put('last', 'Not available');
        put('next', 'Not available');
        put('heartbeat', '');
        put('activityNote', '');
        el('activityNote').hidden = true;
        setMetrics(historicalLabels, ['--', '--', '--', '--']);
        put('metricsNote', 'Backup statistics unavailable');
        el('metricsNote').hidden = false;
        el('transferArea').hidden = true;
        el('transferNote').hidden = true;
        el('progressArea').hidden = true;
        el('details').hidden = true;
        el('folders').textContent = '';
    }


    function activityPresentation(x) {
        const result = { speed: '--', note: '' };

        if (x.status !== 'running' ||
            x.mode !== 'live' || x.stale) {
            return result;
        }

        const parts = [];
        const activity = x.activity || {};
        const speed = activity.share_write_mbps;

        if (Number.isFinite(speed) &&
            speed >= 0 && speed <= 100000) {
            result.speed = speed.toFixed(1) + ' Mbps';
        }

        const started = Date.parse(x.started_at);
        const heartbeat = Date.parse(x.heartbeat_at);

        if (Number.isFinite(started) &&
            Number.isFinite(heartbeat) &&
            heartbeat >= started) {

            const minutes = Math.floor(
                (heartbeat - started) / 60000
            );

            const hours = Math.floor(minutes / 60);

            parts.push(
                'Elapsed at last report: ' +
                hours + 'h ' + (minutes % 60) + 'm'
            );
        }

        const logWrite = Date.parse(
            activity.last_log_write_at
        );

        if (Number.isFinite(logWrite) &&
            logWrite >= started &&
            logWrite <= heartbeat) {
            parts.push(
                'Last log update: ' +
                new Date(logWrite).toLocaleString()
            );
        }

        result.note = parts.join(' · ');

        if (x.simulated && result.note) {
            result.note = 'Example: ' + result.note;
        }

        return result;
    }


    function taskMismatchWarning(x) {
        if (x.task_state_mismatch !== true ||
            x.status !== 'running' ||
            x.mode !== 'live' ||
            x.stale ||
            !x.current_folder) {
            return '';
        }

        return 'Robocopy is active, but the scheduled ' +
               'backup task is no longer running. ' +
               'Do not start another backup.';
    }

    function display(x) {
        if (!x || typeof x !== 'object') {
            unavailable('Invalid workstation status.');
            return;
        }

        const simulation = x.simulated === true ||
                           x.mode === 'simulation';

        put('mode', x.simulated
            ? 'Sandbox simulation — example data'
            : x.mode === 'simulation'
                ? 'Dry run — no files transferred'
                : 'Workstation backup');

        const mismatch = taskMismatchWarning(x);

        put('status', mismatch
            ? 'Task mismatch' : label(x.status));

        el('status').dataset.state =
            simulation ? 'unavailable'
                : mismatch ? 'warning' : x.status;

        const messages = {
            running: x.current_folder
                ? 'Processing: ' + x.current_folder
                : 'Backup in progress.',
            completed: 'All configured folders completed.',
            warning: 'Backup completed with warnings.',
            failed: 'Backup failed. Review the workstation log.',
            interrupted: 'Backup stopped before completion.',
            unavailable: x.stale
                ? 'Status is stale. Current activity is unknown.'
                : 'Workstation telemetry is not available.'
        };

        const message = mismatch ||
                        messages[x.status] ||
                        messages.unavailable;

        put('message', simulation
            ? 'Simulation: ' + message
            : message);


        put('lastLabel', x.simulated
            ? 'Example last successful backup'
            : 'Last successful live backup');

        const history = successSummary(x);

        const compactCompleted =
            x.status === 'completed' &&
            history &&
            Number.isSafeInteger(history.bytes_copied) &&
            history.bytes_copied >= 0 &&
            Number.isInteger(history.folders_completed) &&
            Number.isInteger(history.folders_total) &&
            history.folders_total > 0 &&
            history.folders_completed === history.folders_total;
        put('last', formatDate(x.last_success_at ||
            (history && history.finished_at)));
        put('next', formatDate(x.next_scheduled_at));

        put('heartbeat', x.heartbeat_at
            ? 'Last report: ' + formatDate(x.heartbeat_at)
            : '');

        const activity = activityPresentation(x);

        put('activityNote', activity.note);
        el('activityNote').hidden = !activity.note;

        renderMetrics(x, activity);

        put('transferLabel', x.status === 'running'
            ? 'Reported data copied'
            : 'Latest run - reported data copied');

        const bytes = x.bytes_reported;

        const hasBytes =
            Number.isSafeInteger(bytes) && bytes >= 0 &&
            x.mode !== 'simulation' &&
            x.status !== 'unavailable';

        el('transferArea').hidden = !hasBytes || !!compactCompleted;
        el('transferNote').hidden = !hasBytes || !!compactCompleted;

        if (hasBytes) {
            const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

            let size = bytes;
            let unit = 0;

            while (size >= 1024 && unit < units.length - 1) {
                size /= 1024;
                unit++;
            }

            put('bytes',
                (x.simulated ? 'Example: ' : '≈ ') +
                size.toFixed(unit ? 2 : 0) +
                ' ' + units[unit]);
        }

        const validProgress =
            x.status !== 'unavailable' &&
            Number.isInteger(x.folders_total) &&
            x.folders_total > 0 &&
            Number.isInteger(x.folders_completed) &&
            x.folders_completed >= 0 &&
            x.folders_completed <= x.folders_total;

        el('progressArea').hidden = !validProgress || !!compactCompleted;

        if (validProgress) {
            el('progress').max = x.folders_total;
            el('progress').value = x.folders_completed;

            put('progressText',
                x.folders_completed + ' of ' +
                x.folders_total +
                ' folders completed (including warnings)');
        }

        const folders = Array.isArray(x.folders)
            ? x.folders : [];

        el('details').hidden =
            !folders.length || x.status === 'unavailable';

        const list = el('folders');
        list.textContent = '';

        for (const folder of folders) {
            const row = document.createElement('div');
            row.className = 'workstation-folder-row';

            const name = document.createElement('span');
            name.textContent = folder.name;

            const result = document.createElement('strong');
            result.textContent = label(folder.status);

            if (!simulation &&
                Number.isInteger(folder.files_copied)) {
                result.textContent += ' · ' +
                    folder.files_copied.toLocaleString() +
                    ' copied';
            }

            if (!simulation &&
                Number.isInteger(folder.files_failed)) {
                result.textContent += ' · ' +
                    folder.files_failed.toLocaleString() +
                    ' failed';
            }

            row.append(name, result);
            list.append(row);
        }
    }

    let stopped = false;
    let timer;
    let controller;

    async function refresh() {
        if (stopped || !panel.isConnected) return;

        if (document.hidden) {
            timer = setTimeout(refresh, 30000);
            return;
        }

        controller = new AbortController();

        const timeout = setTimeout(
            () => controller.abort(), 8000
        );

        try {
            const response = await fetch(
                '/api/workstation-backup/status',
                {
                    cache: 'no-store',
                    credentials: 'same-origin',
                    signal: controller.signal
                }
            );

            if (!response.ok) throw Error('Unavailable');

            const data = await response.json();

            if (!stopped && panel.isConnected) {
                display(data);
            }
        } catch (error) {
            if (!stopped && panel.isConnected) {
                unavailable('Unable to retrieve workstation status.');
            }
        } finally {
            clearTimeout(timeout);

            if (!stopped && panel.isConnected) {
                timer = setTimeout(refresh, 30000);
            }
        }
    }

    refresh();

    return () => {
        stopped = true;
        clearTimeout(timer);
        if (controller) controller.abort();
        panel.remove();
    };
}


/* Unbound — NAS cloud backup monitor */
function mountNasBackupMonitor(show) {
    if (mountNasBackupMonitor.cleanup) {
        mountNasBackupMonitor.cleanup();
    }

    if (!show) return;

    const content = document.getElementById('content');
    if (!content) return;

    const panel = document.createElement('section');
    panel.className = 'panel nas-backup-panel';

    panel.innerHTML = `
        <div class="panel-head">
            <div class="backup-heading">
                <svg class="backup-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18h12a4 4 0 0 0 0-8h-1A6 6 0 0 0 6 9a4.5 4.5 0 0 0 1 9Z"/></svg>
                <div>
                <h2>NAS Cloud Backup</h2>
                <small class="muted" data-nas="mode">
                    Google Drive
                </small>
                </div>
            </div>
            <span class="status nas-backup-status"
                  data-nas="status" role="status">
                Connecting
            </span>
        </div>

        <p class="muted" data-nas="message">
            Retrieving backup status...
        </p>

        <div class="backup-activity" data-nas="progressArea" hidden>
            <small class="muted">Current folder transfer</small>
            <div class="nas-backup-total"
                 data-nas="total"></div>

            <progress class="nas-backup-progress"
                      data-nas="progress"
                      max="100" value="0"
                      aria-label="Backup transfer progress">
            </progress>

            <p class="muted small-text"
               data-nas="percent"></p>


        </div>



        <div class="mini-metrics backup-metric-cubes">
            <div><span data-nas="speedLabel">Transfer speed</span>
                <strong data-nas="speed">--</strong>
            </div>
            <div><span data-nas="etaLabel">Time remaining</span>
                <strong data-nas="eta">--</strong>
            </div>
            <div><span data-nas="filesLabel">Files transferred</span>
                <strong data-nas="files">--</strong>
            </div>
            <div><span data-nas="folderLabel">Current folder</span>
                <strong data-nas="folder">--</strong>
            </div>
        </div>

        <div class="nas-backup-details">
            <div>
                <small class="muted"
                       data-nas="metricsNote"></small>
            </div>
            <div>
                <span>Last observed successful backup</span>
                <strong data-nas="last">Not available</strong>
            </div>
            <div>
                <span>Next scheduled backup</span>
                <strong data-nas="next">Not available</strong>
            </div>
        </div>


        <p class="muted small-text">
            <span data-nas="updated"></span>
            Refreshes every 30 seconds.
        </p>
    `;

    // UI-004B: place backups in available dashboard space.
    const backupHost =
        content.querySelector('.overview-layout') || content;
    backupHost.append(panel);

    const cloudPanel = document.createElement('section');
    cloudPanel.className = 'overview-cloud-backup';

    while (panel.firstChild) {
        cloudPanel.appendChild(panel.firstChild);
    }

    panel.appendChild(cloudPanel);

    const el = key =>
        panel.querySelector('[data-nas="' + key + '"]');

    const put = (key, value) => {
        el(key).textContent = value;
    };

    const formatBytes = n => {
        if (!Number.isFinite(n) || n < 0) return '--';
        if (n === 0) return '0 B';

        const units = ['B','KiB','MiB','GiB','TiB'];

        let i = 0;
        while (n >= 1024 && i < units.length - 1) {
            n /= 1024;
            i++;
        }

        return n.toFixed(i ? 2 : 0) + ' ' + units[i];
    };

    let stopped = false;
    let timer;
    let controller;

    const stopWorkstation =
        mountWorkstationBackupMonitor(panel);

    const stopKlipper = mountKlipperMonitor(
        content.querySelector('.overview-printers') || content
    );

    mountNasBackupMonitor.cleanup = () => {
        stopKlipper();
        stopWorkstation();
        stopped = true;
        clearTimeout(timer);
        if (controller) controller.abort();
    };


    const liveLabels = [
        'Transfer speed', 'Time remaining',
        'Files transferred', 'Current folder'
    ];

    const historyLabels = [
        'Data copied', 'Duration', 'Folders', 'Result'
    ];

    function setNasMetrics(names, values) {
        ['speed', 'eta', 'files', 'folder']
            .forEach((key, i) => {
                put(key + 'Label', names[i]);
                put(key, values[i]);
            });
    }

    function validCount(n) {
        return Number.isSafeInteger(n) && n >= 0;
    }

    function formatDuration(n) {
        if (!validCount(n)) return '--';

        const hours = Math.floor(n / 3600);
        const minutes = Math.floor(n / 60) % 60;
        const seconds = n % 60;

        return (hours ? hours + 'h ' : '') +
            minutes + 'm' +
            (seconds ? ' ' + seconds + 's' : '');
    }

    function renderNasMetrics(x) {
        const running = ['running', 'uploading']
            .includes(x.state);

        let note = '';

        if (running) {
            const p = x.progress || {};

            const files = validCount(p.filesCompleted) &&
                validCount(p.filesTotal) &&
                p.filesCompleted <= p.filesTotal
                    ? p.filesCompleted.toLocaleString() +
                      '/' + p.filesTotal.toLocaleString()
                    : '--';

            setNasMetrics(liveLabels, [
                Number.isFinite(p.speedMbps) &&
                    p.speedMbps >= 0
                        ? p.speedMbps.toFixed(1) + ' Mbps'
                        : '--',
                p.eta && p.eta !== '-' ? p.eta : '--',
                files,
                p.folder || '--'
            ]);

            note = x.simulated
                ? 'Example live transfer statistics'
                : 'Current folder transfer statistics';

            if (x.liveJournalError) {
                note += ' | Live statistics unavailable';
            }

        } else {
            const candidate = x.lastSuccessSummary;

            const h = !x.simulated && !x.historyOutdated &&
                candidate &&
                candidate.result === 'completed' &&
                candidate.source === 'journal' &&
                Number.isFinite(
                    Date.parse(candidate.finishedAt)
                )
                    ? candidate : null;

            const folders = h &&
                validCount(h.foldersCompleted) &&
                validCount(h.foldersTotal) &&
                h.foldersTotal > 0 &&
                h.foldersCompleted <= h.foldersTotal
                    ? h.foldersCompleted + '/' + h.foldersTotal
                    : '--';

            setNasMetrics(historyLabels, [
                h && validCount(h.bytesCopied)
                    ? '≈ ' + formatBytes(h.bytesCopied)
                    : '--',
                h ? formatDuration(h.durationSeconds) : '--',
                folders,
                h ? 'Successful' : '--'
            ]);

            note = h
                ? 'Last journal-verified success: ' +
                    new Date(h.finishedAt).toLocaleString()
                : 'Historical statistics unavailable';

            if (h && validCount(h.filesCopied)) {
                note += ' | ' +
                    h.filesCopied.toLocaleString() +
                    ' files copied';
            } else if (h) {
                note += ' | Final file count unavailable';
            }
        }

        if (x.historyOutdated) {
            note += ' | Newer successful backup reported; ' +
                'statistics not yet verified';
        }

        if (x.historyError) {
            note += ' | History storage unavailable';
        }

        if (x.journalError) {
            note += ' | Journal unavailable';
        }

        put('metricsNote', note);
    }

    function unavailable(message) {
        el('progressArea').hidden = true;
        setNasMetrics(
            historyLabels, ['--', '--', '--', '--']
        );
        put('metricsNote', 'Backup statistics unavailable');
        el('status').dataset.state = 'unavailable';
        put('status', 'Unavailable');
        put('message', message);
        put('last', 'Not available');
        put('next', 'Not available');
        put('updated', '');
    }

    async function refresh() {
        if (stopped || !panel.isConnected) return;

        controller = new AbortController();

        const timeout = setTimeout(
            () => controller.abort(), 20000
        );

        try {
            const response = await fetch(
                '/api/nas-backup/status',
                {
                    cache: 'no-store',
                    credentials: 'same-origin',
                    signal: controller.signal
                }
            );

            if (response.status === 401) {
                throw new Error('Sign in to view backup status.');
            }

            if (!response.ok) {
                throw new Error('Backup status unavailable.');
            }

            const x = await response.json();

            if (stopped || !panel.isConnected) return;

            const labels = {
                uploading: 'Uploading',
                running: 'Running',
                idle: 'Idle',
                failed: 'Failed',
                unavailable: 'Unavailable'
            };

            put('mode', x.simulated
                ? 'Google Drive - Sandbox simulation'
                : 'Google Drive - Twitchd-NAS');

            cloudPanel.dataset.simulated =
                String(x.simulated === true);

            put('status', labels[x.state] || 'Unavailable');
            el('status').dataset.state =
                labels[x.state] ? x.state : 'unavailable';

            put('last', x.lastSuccess || 'Not available');
            put('next', x.nextRun || 'Not scheduled or unavailable');

            const messages = {
                uploading: 'Media backup in progress.',
                running: 'Waiting for transfer statistics.',
                idle: 'No backup currently running.',
                failed: 'Backup failed. Check NAS service status.',
                unavailable: 'NAS backup service is unavailable.'
            };

            put('message', messages[x.state] || messages.unavailable);

            const p = ['running', 'uploading']
                .includes(x.state) ? x.progress : null;

            const validProgress = p &&
                Number.isFinite(p.percent) &&
                p.percent >= 0 && p.percent <= 100 &&
                Number.isFinite(p.totalBytes) &&
                p.totalBytes > 0 &&
                Number.isFinite(p.transferredBytes) &&
                p.transferredBytes >= 0;

            el('progressArea').hidden = !validProgress;
            renderNasMetrics(x);

            if (validProgress) {
                const percent = p.percent;

                put('total',
                    formatBytes(p.transferredBytes) +
                    ' / ' + formatBytes(p.totalBytes));

                el('progress').value = percent;

                put('percent',
                    percent.toFixed(2) +
                    '% transferred in current folder');


            }

            put('updated', Number.isFinite(x.updatedAt)
                ? 'Last checked: ' +
                  new Date(x.updatedAt * 1000)
                    .toLocaleTimeString() + '. '
                : '');

        } catch (error) {
            if (!stopped && panel.isConnected) {
                unavailable(
                    error.message === 'Sign in to view backup status.'
                    ? error.message
                    : 'Unable to retrieve backup status.'
                );
            }
        } finally {
            clearTimeout(timeout);

            if (!stopped && panel.isConnected) {
                timer = setTimeout(refresh, 30000);
            }
        }
    }

    refresh();
}


// Interactive equipment investment dashboard
function gearSyncSelection(){
  document.querySelectorAll('[data-gear-category]').forEach(b=>{
    b.setAttribute('aria-pressed',
      String(equipFilter===b.dataset.gearCategory));
  });

  document.querySelectorAll('.investment-action[data-gear-mode]').forEach(b=>{
    const mode=b.dataset.gearMode;
    const unfiltered=equipFilter==='All'&&
      gearPriceFilter==='all'&&!equipSearch;

    const active=mode==='active-investment'
      ? gearArchiveFilter==='active'&&unfiltered
      : mode==='all'
        ? gearArchiveFilter==='all'&&unfiltered
        : gearArchiveFilter==='all'&&gearPriceFilter===mode;
    b.setAttribute('aria-pressed',String(active));
  });
}

function gearRefreshResults(scroll){
  if(studioAccess.isDisplay()){
    const results=$('#studio-equipment-results');
    if(!results)return;

    const search=$('#studio-equipment-search');
    const select=$('#studio-equipment-filter');
    const archiveSelect=$('#studio-equipment-archive-filter');
    if(archiveSelect)archiveSelect.value=gearArchiveFilter;

    if(search)search.value=equipSearch;
    if(select)select.value=equipFilter;

    studioEquipmentResults();
    gearSyncSelection();

    if(scroll){
      const reduced=window.matchMedia(
        '(prefers-reduced-motion: reduce)'
      ).matches;

      results.scrollIntoView({
        behavior:reduced?'auto':'smooth',
        block:'start'
      });
    }

    return;
  }

  const results=document.getElementById('equipment-results');
  if(!results)return;

  const search=document.getElementById('equipment-search');
  const select=document.getElementById('equipment-filter');
  const archiveSelect=document.getElementById('equipment-archive-filter');
  if(archiveSelect)archiveSelect.value=gearArchiveFilter;

  if(search)search.value=equipSearch;
  if(select)select.value=equipFilter;

  results.innerHTML=equipmentCards();
  gearSyncSelection();

  if(scroll){
    const reduced=window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    results.scrollIntoView({
      behavior:reduced?'auto':'smooth',
      block:'start'
    });
  }
}

document.addEventListener('click',e=>{
  const b=e.target.closest('[data-gear-category],[data-gear-mode]');
  if(!b)return;

  const category=b.dataset.gearCategory;
  const mode=b.dataset.gearMode;

  if(mode==='clear'){
    gearArchiveFilter='active';
  }else if(mode==='active-investment'){
    gearArchiveFilter='active';
  }else{
    gearArchiveFilter='all';
  }

  if(category!==undefined){
    equipFilter=equipFilter===category?'All':category;
    gearPriceFilter='all';
  }else{
    equipFilter='All';
    gearPriceFilter=mode==='clear'||mode==='all'||mode==='active-investment'
      ?'all'
      :gearPriceFilter===mode?'all':mode;
  }

  equipSearch='';
  gearRefreshResults(mode!=='clear');
});

document.addEventListener('change',e=>{
  if(e.target.id==='equipment-filter'){
    gearPriceFilter='all';
    equipFilter=e.target.value;
    gearRefreshResults(false);
  }
});

document.addEventListener('input',e=>{
  if(e.target.id==='equipment-search'){
    gearSyncSelection();
  }
});

window.addEventListener('hashchange',()=>{
  if(location.hash==='#equipment/all'){
    gearArchiveFilter='all';
    gearPriceFilter='all';
    gearRefreshResults(false);
  }
});

// EQ-001 — Equipment lifecycle filter.
document.addEventListener('change',event=>{
  if(![
    'equipment-archive-filter',
    'studio-equipment-archive-filter'
  ].includes(event.target.id))return;

  const mode=event.target.value;

  if(!['active','archived','all'].includes(mode))return;

  gearArchiveFilter=mode;
  gearRefreshResults(false);
});

/* UI-006A — Read-only Klipper monitor */

function mountKlipperMonitor(parent) {
    const panel = document.createElement('section');
    panel.className = 'panel klipper-panel';
    panel.hidden = true;

    panel.innerHTML = `
        <div class="klipper-head">
            <svg class="klipper-icon" data-k="icon" viewBox="0 0 100 100"
                 aria-hidden="true">
                <g stroke="currentColor" stroke-width="2.5"
                   fill="none" stroke-linejoin="round">
                    <path d="M14 18 H78 V91 H14 Z
                             M14 18 L30 5 H94 V78 L78 91
                             M78 18 L94 5 M30 5 V18
                             M94 78 L78 65 M20 39 H72
                             M46 39 V53
                             M22 76 H70 L85 64 H37 Z"/>
                    <rect x="38" y="35" width="16"
                          height="14" rx="2" fill="currentColor"/>
                    <path d="M42 50 H50 L46 57 Z"
                          fill="currentColor"/>
                </g>
            </svg>
            <div class="klipper-title">
                <h2>VZBot 330 AWD</h2>
                <small class="muted">CoreXY · Klipper</small>
            </div>
            <span class="status" data-k="status"
                  role="status">Connecting</span>
        </div>

        <div class="klipper-metrics">
            <div>Nozzle<strong data-k="nozzle">--</strong></div>
            <div>Bed<strong data-k="bed">--</strong></div>
            <div>Progress<strong data-k="percent">--</strong></div>
        </div>

        <progress data-k="progress" max="100" value="0"
                  aria-label="Printer progress" hidden></progress>

        <p data-k="message" class="muted small-text" hidden></p>

        <details>
            <summary>Printer details</summary>
            <div class="klipper-details">
                <div>File: <span data-k="filename">--</span></div>
                <div>Layers: <span data-k="layers">--</span></div>
                <div>Temperature targets:
                    <span data-k="targets">--</span>
                </div>
                <div>Observed: <span data-k="observed">--</span></div>
                <small class="muted">Read-only · 30-second refresh</small>
            </div>
        </details>
    `;

    parent.append(panel);

    const el = key => panel.querySelector('[data-k="' + key + '"]');
    const put = (key, value) => { el(key).textContent = value; };
    const temp = n => Number.isFinite(n) ? n.toFixed(1) + '°C' : '--';

    let stopped = false;
    let timer;
    let controller;

    function unavailable(message) {
        panel.hidden = false;
        put('status', 'Unavailable');
        el('status').dataset.state = 'unavailable';
        el('icon').dataset.state = 'unavailable';

        for (const key of [
            'nozzle', 'bed', 'percent', 'filename',
            'layers', 'targets', 'observed'
        ]) put(key, '--');

        el('progress').hidden = true;
        el('message').hidden = false;
        put('message', message);
    }

    function render(data) {
        panel.hidden = false;

        const online = data.connection === 'online';
        let state = online ? data.state : data.connection;

        // Preserve active jobs, paused states and faults.
        if (online && ['standby', 'complete', 'cancelled'].includes(state)) {
            const heating = (actual, target) =>
                Number.isFinite(actual) &&
                Number.isFinite(target) &&
                target > 0 && target - actual > 5;

            if (heating(data.nozzle_c, data.nozzle_target_c) ||
                heating(data.bed_c, data.bed_target_c)) {
                state = 'heating';
            } else if (
                (data.nozzle_target_c > 0 || data.bed_target_c > 0) &&
                [
                    [data.nozzle_c, data.nozzle_target_c],
                    [data.bed_c, data.bed_target_c]
                ].every(([actual, target]) =>
                    Number.isFinite(target) &&
                    (target === 0 ||
                     (target > 0 && Number.isFinite(actual) &&
                      Math.abs(actual - target) <= 5))
                )
            ) {
                state = 'preheated';
            } else if (
                data.nozzle_target_c === 0 &&
                data.bed_target_c === 0 &&
                (data.nozzle_c > 50 || data.bed_c > 40)
            ) {
                state = 'cooldown';
            }
        }

        const label = String(state || 'unknown');

        put('status', label.charAt(0).toUpperCase() + label.slice(1));
        el('status').dataset.state = online ? label : 'unavailable';
        el('icon').dataset.state = el('status').dataset.state;

        put('nozzle', online ? temp(data.nozzle_c) : '--');
        put('bed', online ? temp(data.bed_c) : '--');

        const validProgress = online &&
            Number.isFinite(data.progress_percent) &&
            data.progress_percent >= 0 &&
            data.progress_percent <= 100;

        put('percent', validProgress ?
            data.progress_percent.toFixed(1) + '%' : '--');

        el('progress').hidden = !validProgress ||
            !['printing', 'paused'].includes(data.state);

        el('progress').value = validProgress ?
            data.progress_percent : 0;

        put('filename', online && data.filename ? data.filename : '--');

        put('layers', online &&
            Number.isFinite(data.current_layer) &&
            Number.isFinite(data.total_layer) ?
            data.current_layer + ' / ' + data.total_layer : '--');

        put('targets', online ?
            temp(data.nozzle_target_c) + ' / ' +
            temp(data.bed_target_c) : '--');

        const observed = new Date(data.observed_at || '');
        put('observed', Number.isFinite(observed.getTime()) ?
            observed.toLocaleString() : '--');

        put('message', data.message || '');
        el('message').hidden = !data.message;
    }

    async function refresh() {
        if (stopped || !panel.isConnected) return;

        if (document.hidden) {
            timer = setTimeout(refresh, 30000);
            return;
        }

        controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);

        try {
            const response = await fetch('/api/klipper/status', {
                signal: controller.signal,
                cache: 'no-store'
            });

            if (stopped || !panel.isConnected) return;

            if (response.status === 401) {
                panel.hidden = true;
                stopped = true;
                return;
            }

            if (!response.ok) throw new Error('Request failed');

            const data = await response.json();

            if (stopped || !panel.isConnected) return;

            if (data.connection === 'disabled') {
                panel.hidden = true;
                stopped = true;
                return;
            }

            render(data);

        } catch (error) {
            if (!stopped && panel.isConnected) {
                unavailable('Printer telemetry unavailable');
            }
        } finally {
            clearTimeout(timeout);

            if (!stopped && panel.isConnected) {
                timer = setTimeout(refresh, 30000);
            }
        }
    }

    refresh();

    return () => {
        stopped = true;
        clearTimeout(timer);
        if (controller) controller.abort();
        panel.remove();
    };
}
