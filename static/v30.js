// V3 AI interface. Responses are plain text; only explicit local edits use the existing save API.
let aiHistory=[], aiLast='', aiBusy=false, aiMode='chat', aiQuestion='', aiWorkspace=true, aiNotes=false, aiExperiment='';
const aiModes={chat:'Ask anything',analytics:'Channel analysis',ideas:'Content ideas',script:'Script / voiceover',shots:'Cinematic shot list',camera:'Camera advisor',schedule:'Filming & rest plan',thumbnail:'Thumbnail / title advisor',report:'Weekly creator report',backups:'Backup health'};
// V3.1 phase 2: local named chats, search, exports and editable token rates.
let ai32Id='',ai32Draft='',ai32Search='',ai32Unsaved=false,ai32Status=null;

// P0-001: protect project imports from incomplete responses.
function ai32Incomplete(source) {
  if (/^[ \t]*\[Response reached output limit\.\][ \t\r]*$/im.test(String(source || '')))
    return true;

  let open = false;
  for (const raw of ai32NormalizeMarkers(source, true).split('\n')) {
    const line = raw.trim();
    if (/^\[Response reached output limit\.\]$/i.test(line))
      return true;
    if (/^\[\[(TITLE|DESCRIPTION|SHOTS|SHOTCARDS|CHECKLIST|CALENDAR)\]\]$/i.test(line)) {
      if (open) return true;
      open = true;
    } else if (/^\[\[END\]\]$/i.test(line)) {
      open = false;
    }
  }
  return open;
}

function ai32NormalizeMarkers(source, omitFences = false) {
    const result = [];
    let fence = null;

    for (const raw of String(source || '').split(/\r?\n/)) {
        const line = raw.trim();
        const match = line.match(/^(`{3,}|~{3,})(.*)$/);

        if (fence) {
            if (match &&
                match[1][0] === fence[0] &&
                match[1].length >= fence.length &&
                !match[2].trim()) {
                fence = null;
            }

            result.push(omitFences ? '' : raw);
            continue;
        }

        if (match) {
            fence = match[1];
            result.push(omitFences ? '' : raw);
            continue;
        }

        const heading = raw.match(
            /^([ \t]*#{1,6}[ \t]+.+?)[ \t]+(\[\[(?:TITLE|DESCRIPTION|SHOTS|SHOTCARDS|CHECKLIST|CALENDAR)\]\])[ \t]*$/i
        );

        if (heading) {
            result.push(heading[1], heading[2]);
        } else {
            result.push(raw);
        }
    }

    return result.join('\n');
}

// RC.16: propose marker-only recovery without modifying
// the original response or weakening the import guard.
function ai32RecoverStructure(source, providerReason = null) {
    const original = String(source || '');

    const blocked = reason => ({
        status: 'blocked',
        reason,
        original,
        draft: null,
        repairs: []
    });

    if (providerReason ||
        /^[ \t]*\[Response reached output limit\.\][ \t\r]*$/im.test(original)) {
        return blocked('provider_interrupted');
    }

    if (!ai32Incomplete(original)) {
        return {
            status: 'unchanged',
            reason: null,
            original,
            draft: original,
            repairs: []
        };
    }

    // Recovery deliberately excludes fenced examples and
    // ambiguous inline marker placement.
    const lines = original.split(/\r?\n/);
    const result = [];
    const repairs = [];
    const seen = new Set();

    const markerPattern =
        /^\[\[(TITLE|DESCRIPTION|SHOTS|SHOTCARDS|CHECKLIST|CALENDAR|END)\]\]$/i;

    let active = '';
    let bodyCount = 0;

    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const line = raw.trim();

        if (/^(`{3,}|~{3,})/.test(line))
            return blocked('ambiguous_fence');

        const marker = line.match(markerPattern);

        if (!marker) {
            if (/\[\[(?:TITLE|DESCRIPTION|SHOTS|SHOTCARDS|CHECKLIST|CALENDAR|END)\]\]/i.test(line))
                return blocked('ambiguous_marker');

            if (active && line) bodyCount++;

            result.push(raw);
            continue;
        }

        const name = marker[1].toUpperCase();

        if (name === 'END') {
            if (!active)
                return blocked('unexpected_end');

            active = '';
            bodyCount = 0;
            result.push(raw);
            continue;
        }

        if (seen.has(name))
            return blocked('repeated_section');

        if (
            (name === 'SHOTS' && seen.has('SHOTCARDS')) ||
            (name === 'SHOTCARDS' && seen.has('SHOTS'))
        ) {
            return blocked('ambiguous_shot_sections');
        }

        if (active) {
            if (!bodyCount)
                return blocked('empty_unclosed_section');

            repairs.push({
                section: active,
                beforeLine: i + 1
            });

            result.push('[[END]]');
        }

        seen.add(name);
        active = name;
        bodyCount = 0;
        result.push(raw);
    }

    // Never manufacture a closing marker at response end.
    if (active)
        return blocked('unfinished_final_section');

    if (!repairs.length)
        return blocked('unrecoverable_structure');

    const draft = result.join('\n');

    if (ai32Incomplete(draft))
        return blocked('validation_failed');

    return {
        status: 'recoverable',
        reason: 'missing_intermediate_closures',
        original,
        draft,
        repairs
    };
}

function ai32CleanAnswer(source) {
  return String(source || '').split(/\r?\n/)
    .filter(line => !/^\[Response reached output limit\.\]$/i.test(line.trim()))
    .join('\n');
}


function ai32IncompleteReason(reason) {
  switch(reason) {
    case 'max_output_tokens':
      return 'AI output token budget reached.';
    case 'content_filter':
      return 'Provider content filtering interrupted the response.';
    case 'local_character_limit':
      return 'Application response character limit reached.';
    case 'provider_not_completed':
      return 'Provider did not complete the response.';
    default:
      return 'Incomplete response: reason unavailable.';
  }
}

// RC.16: distinguish provider interruptions from
// locally detected structured formatting problems.
function ai32ResponseDiagnostic(turn) {
    const answer = String(turn?.answer || '');
    const reason = turn?.incompleteReason;

    if (reason) {
        return {
            kind: 'provider',
            message: ai32IncompleteReason(reason),
            guidance:
                'Continue the conversation before importing.'
        };
    }

    if (!ai32Incomplete(answer))
        return null;

    if (/^[ \t]*\[Response reached output limit\.\][ \t\r]*$/im.test(answer)) {
        return {
            kind: 'legacy',
            message: ai32IncompleteReason(),
            guidance:
                'Continue the conversation before importing.'
        };
    }

    const result = ai32RecoverStructure(answer);

    if (result.status === 'recoverable') {
        const validated = ai36ValidateRecovery(answer);

        if (validated.status === 'recoverable') {
            return {
                kind: 'recoverable',
                message: 'Recoverable formatting issue.',
                guidance:
                    'Missing section closures can be recovered locally. Review required before importing.'
            };
        }

        return {
            kind: 'invalid_content',
            message:
                'Formatting issue with invalid production content.',
            guidance:
                'Request corrected production content before importing.'
        };
    }

    if (result.reason === 'unfinished_final_section') {
        return {
            kind: 'unfinished',
            message:
                'Structured response has an unfinished final section.',
            guidance:
                'Continue the conversation before importing.'
        };
    }

    return {
        kind: 'invalid_structure',
        message:
            'Structured response formatting is incomplete or ambiguous.',
        guidance:
            'Request a corrected response before importing.'
    };
}

function ai32ExportAnswer(turn) {
    const answer = String(turn?.answer || '');
    const diagnostic = ai32ResponseDiagnostic(turn);

    if (!diagnostic)
        return answer;

    if (
        diagnostic.kind === 'provider' ||
        diagnostic.kind === 'legacy'
    ) {
        return ai32CleanAnswer(answer)
            + '\n\nDiagnostic: ' + diagnostic.message
            + '\n[Response reached output limit.]';
    }

    return answer
        + '\n\nDiagnostic: ' + diagnostic.message
        + '\n' + diagnostic.guidance
        + '\nOriginal structured response preserved.';
}

function ai32ImportWarning() {
  return 'Incomplete response. Request a complete plan or use a manually reviewed draft.';
}

let aiProjectScope='',aiProjectOpen=false;

function ai32Chats(){
    return (state.ai_chats||[]).filter(c=>
        aiProjectScope
        ? c.projectId===aiProjectScope
        : !c.projectId||!state.projects.some(p=>p.id===c.projectId)
    );
}

function aiProjectSwitch(id){
    if(id===aiProjectScope)return true;
    if(aiBusy){
        toast('Finish the current AI request first.',true);
        return false;
    }
    if(ai32Unsaved&&!confirm('Discard the unsaved conversation view?'))
        return false;
    if(id&&!state.projects.some(p=>p.id===id))
        return false;

    aiProjectScope=id;
    ai32Unsaved=false;
    ai32Draft='';
    ai32Search='';
    aiQuestion='';
    aiExperiment='';
    aiNotes=false;
    aiWorkspace=false;

    ai32Id=id
        ? ai32Chats().slice().sort((a,b)=>
            b.updated.localeCompare(a.updated))[0]?.id||''
        : '';

    ai32Sync();
    return true;
}


let aiProjectRestored=false;

function aiProjectRemember(id){
    try{
        if(id){
            sessionStorage.setItem('unbound.assistant.open',id);
            if(aiProjectScope===id){
                sessionStorage.setItem(
                    'unbound.assistant.selection',
                    JSON.stringify({
                        projectId:id,
                        chatId:ai32Id||''
                    })
                );
            }
        }else{
            sessionStorage.removeItem('unbound.assistant.open');
            sessionStorage.removeItem('unbound.assistant.selection');
        }
    }catch{}
}

function aiProjectRestore(r){
    if(aiProjectRestored)return;
    aiProjectRestored=true;
    try{
        const id=r.startsWith('project/')?r.slice(8):'';
        if(id&&sessionStorage.getItem('unbound.assistant.open')===id){
            if(!state.projects.some(
                p=>p.id===id&&p.archived!==true
            ))return;

            let selection=null;
            try{
                selection=JSON.parse(
                    sessionStorage.getItem(
                        'unbound.assistant.selection'
                    )||'null'
                );
            }catch{}

            if(aiProjectSwitch(id)){
                aiProjectOpen=true;

                if(selection?.projectId===id){
                    if(selection.chatId===''){
                        ai32Id='';
                    }else if(ai32Chats().some(
                        c=>c.id===selection.chatId
                    )){
                        ai32Id=selection.chatId;
                    }
                }

                ai32Sync();
                aiProjectRemember(id);
            }
        }
    }catch{}
}

// WF-001: the main Assistant route opens General conversations.
function aiProjectRoute(r){
    if(r!=='ai'||!aiProjectScope)return true;

    if(aiProjectSwitch('')){
        aiProjectOpen=false;
        aiProjectRemember('');
        return true;
    }

    // Preserve an active request or an unsaved response
    // when the user declines to leave the project.
    const id=aiProjectScope;

    if(state.projects.some(
        p=>p.id===id&&p.archived!==true
    )){
        aiProjectOpen=true;
        aiProjectRemember(id);
        go('project/'+id);
        return false;
    }

    // Preserve the current conversation view if its
    // original project is no longer available.
    return true;
}

function aiProjectToggle(id){
    if(aiProjectScope===id&&aiProjectOpen){
        aiProjectOpen=false;
        aiProjectRemember('');
        render();
        $('#ai-project-toggle')?.focus();
        return;
    }
    if(!aiProjectSwitch(id))return;
    aiProjectOpen=true;
    aiProjectRemember(id);
    render();
    const panel=$('#unbound-project-assistant');
    panel?.scrollIntoView({block:'start'});
    panel?.focus({preventScroll:true});
}

function aiProjectView(){
    return route()==='ai'||(
        aiProjectOpen&&aiProjectScope&&
        route()==='project/'+aiProjectScope
    );
}

function aiProjectBanner(inProject){
    if(!aiProjectScope)return '';
    const p=state.projects.find(x=>x.id===aiProjectScope);
    return `<section class="panel">
        <div class="panel-head">
            <h2>Creator's Assistant</h2>
            ${inProject
                ? '<button type="button" class="btn ghost small" id="ai-project-close">Close assistant</button>'
                : '<button type="button" class="btn ghost small" id="ai-project-general">General conversations</button>'}
        </div>
        <p>Project: ${esc(p?.title||'Project no longer available')}</p>
        <p class="muted small-text">Project conversations are saved separately. No changes are applied automatically.</p>
    </section>`;
}

function aiProjectPanel(id){
    if(!aiProjectOpen||aiProjectScope!==id||
       !state.projects.some(p=>p.id===id))return '';
    aiProjectRemember(id);
    return `<div id="unbound-project-assistant"
        tabindex="-1">${aiPage(true)}</div>`;
}

document.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b||!loaded)return;
    if(b.id==='ai-project-toggle')
        aiProjectToggle(b.dataset.id);
    if(b.id==='ai-project-close')
        aiProjectToggle(aiProjectScope);
    if(b.id==='ai-project-general'&&aiProjectSwitch('')){
        aiProjectOpen=false;
        aiProjectRemember('');
        render();
    }
});

function ai32Current(){return ai32Chats().find(c=>c.id===ai32Id);}
function ai32Turns(c){try{return JSON.parse(c?.turns||'[]');}catch{return [];}}
function ai32Sync(){if(ai32Unsaved)return;const c=ai32Current();aiHistory=ai32Turns(c);aiLast=aiHistory.at(-1)?.answer||'';}
function ai32Options(){const q=ai32Search.trim().toLowerCase();const cs=ai32Chats().slice().sort((a,b)=>b.updated.localeCompare(a.updated));return '<option value="" '+(!ai32Id?'selected':'')+'>New conversation</option>'+cs.filter(c=>c.id===ai32Id||!q||(c.title+' '+c.turns).toLowerCase().includes(q)).map(c=>`<option value="${esc(c.id)}" ${c.id===ai32Id?'selected':''}>${esc(c.title)}</option>`).join('');}
function ai32Toolbar(){return `<details id="ai-history-panel" class="panel ai32-history ai-secondary-panel" ${aiHistoryPanelOpen?'open':''}><summary>Saved conversations</summary><div class="ai-secondary-body"><div class="panel-head ai-history-actions"><button type="button" class="btn primary small" id="ai32-new" ${aiBusy?'disabled':''}>+ New chat</button></div><div class="ai32-controls"><input id="ai32-search" aria-label="Search conversations" placeholder="Search titles or messages…" value="${esc(ai32Search)}"><select id="ai32-choose" aria-label="Choose conversation" ${aiBusy?'disabled':''}>${ai32Options()}</select></div><div class="card-bottom"><button type="button" class="btn ghost small" id="ai32-rename" ${!ai32Current()||aiBusy?'disabled':''}>Rename</button><button type="button" class="btn ghost small" id="ai32-export" ${!aiHistory.length||aiBusy?'disabled':''}>Export Markdown</button><button type="button" class="btn danger small" id="ai32-delete" ${!ai32Current()||aiBusy?'disabled':''}>Delete chat</button></div><p class="muted small-text">${(state.ai_chats||[]).length}/60 total conversations · up to 40 turns per chat. Chats are saved in the workspace and its backups. Bounded excerpts from the last four turns may be sent with consent when asking follow-up questions. The most recent answer receives additional context capacity.${ai32Unsaved?' Latest response was NOT saved: export or save as report before refreshing.':''}</p></div></details>`;}
function ai32Select(id){if(aiBusy)return;if(ai32Unsaved&&!confirm('This response is not saved. Discard the unsaved conversation view?')){render();return;}ai32Id=id;ai32Draft='';ai32Unsaved=false;aiQuestion='';aiExperiment='';aiNotes=false;ai32Sync();render();}
function ai32Rename(){const c=ai32Current();if(!c||aiBusy)return;openModal('Rename conversation',field('Title','title',c.title,'text',true),async f=>{const title=f.title.trim();if(!title||title.length>160){toast('Use a title of 1–160 characters.',true);return false;}return update(s=>{const t=s.ai_chats.find(x=>x.id===c.id);if(t)t.title=title;},'Conversation renamed.');});}
function ai32Export(){if(!aiHistory.length)return;const c=ai32Current(),title=c?.title||'Unbound AI conversation';const text='# '+title+'\n\n'+aiHistory.map(h=>'## You — '+(aiModes[h.mode]||h.mode)+'\n\n'+h.question+'\n\n## Creator assistant\n\n'+ai32ExportAnswer(h)).join('\n\n---\n\n');const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=(title.replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,80)||'creator-chat')+'.md';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function ai32Costs(x){const el=$('#ai32-cost');if(!el)return;ai32Status=x;const rates=state.ai_rates||[];let total=0,unpriced=0,unknown=0;const rows=(x.usageByModel||[]).map(m=>{const rate=rates.find(r=>r.model===m.model);const cost=rate?m.inputTokens*Number(rate.input)/1e6+m.outputTokens*Number(rate.output)/1e6:null;if(cost===null)unpriced++;else total+=cost;unknown+=m.unreported;return `<div class="ai32-cost-row"><span>${esc(m.model)} · ${m.inputTokens.toLocaleString()} in / ${m.outputTokens.toLocaleString()} out</span><strong>${cost===null?'Set rates':'$'+cost.toFixed(4)}</strong></div>`;});el.innerHTML=`<div class="ai32-cost-row"><strong>Estimated monthly cost (USD)</strong><strong>${rows.length&&unpriced===rows.length?'Not configured':'$'+total.toFixed(4)}${unpriced&&unpriced!==rows.length?' (partial)':''}</strong></div>${rows.join('')||'<p class="muted">No recorded usage this month.</p>'}<p class="muted small-text">${unknown?unknown+' request(s) without reported token counts. ':''}Based on manually entered rates and reported tokens; excludes caching discounts, other charges and unreported usage. Not your actual OpenAI bill.</p>`;}
function ai32Rates(){if(aiBusy)return;const models=[...new Set([ai32Status?.model,...(ai32Status?.usageByModel||[]).map(x=>x.model),...(state.ai_rates||[]).map(x=>x.model)].filter(Boolean))];if(!models.length){toast('Refresh AI connection status first.',true);return;}openModal('API cost rates (USD per million tokens)',`<p class="muted">Enter current input and output rates from your OpenAI pricing page. Leave both blank for a model to omit its estimate. These do not change billing or request limits.</p>${models.map((m,i)=>{const r=state.ai_rates.find(x=>x.model===m);return `<h3>${esc(m)}</h3><div class="form-field"><label>Input USD / million</label><input type="number" min="0" max="100000" step="any" name="in${i}" value="${esc(r?.input||'')}"></div><div class="form-field"><label>Output USD / million</label><input type="number" min="0" max="100000" step="any" name="out${i}" value="${esc(r?.output||'')}"></div>`;}).join('')}`,async f=>{const next=[];for(let i=0;i<models.length;i++){const a=String(f['in'+i]??'').trim(),b=String(f['out'+i]??'').trim();if(!a&&!b)continue;if(!a||!b||![a,b].every(v=>Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=100000)){toast('Enter both nonnegative rates, or leave both blank.',true);return false;}next.push({id:state.ai_rates.find(r=>r.model===models[i])?.id||uid(),model:models[i],input:a,output:b});}return update(s=>s.ai_rates=next,'Cost rates saved.');});}


/* Conversation presentation only; saved history stays chronological. */
let aiConversationOrder='oldest';

try{
    const savedOrder=localStorage.getItem(
        'unbound.conversation.order'
    );
    if(['newest','oldest'].includes(savedOrder))
        aiConversationOrder=savedOrder;
}catch{}

function ai32ConversationMarkup(){
    if(!aiHistory.length)
        return '<p class="muted">Select a mode and ask a question. The assistant does not change records on its own.</p>';

    const turns=aiHistory.map((h,i)=>({h,i}));

    if(aiConversationOrder==='newest')turns.reverse();

    return turns.map(({h,i})=>{
        const latest=i===aiHistory.length-1;
        const diagnostic=ai32ResponseDiagnostic(h);

        if(
            diagnostic?.kind==='recoverable' &&
            !latest
        ){
            diagnostic.guidance=
                'Formatting may be recoverable, but recovery review is currently available only for the latest response.';
        }
        const content=`<strong>You · ${esc(aiModes[h.mode]||h.mode)}</strong>
            <p>${esc(h.question)}</p>
            <strong class="ai-accent">Creator's Assistant</strong>
            <div class="ai-answer ai31-formatted">
                ${ai31Markdown(ai32CleanAnswer(h.answer))}
                ${diagnostic?'<p class="muted" role="status">'+esc(diagnostic.message)+' '+esc(diagnostic.guidance)+'</p>':''}
            </div>`;

        return latest
            ? `<div class="ai-turn"><p class="muted small-text">Latest exchange</p>${content}</div>`
            : `<details class="ai-turn"><summary>Earlier exchange · ${esc(h.question.slice(0,90))}</summary>${content}</details>`;
    }).join('');
}

function ai32SetConversationOrder(value){
    if(!['newest','oldest'].includes(value))return;

    aiConversationOrder=value;

    try{
        localStorage.setItem('unbound.conversation.order',value);
    }catch{}

    const panel=$('#ai-conversation');

    if(panel){
        panel.innerHTML=ai32ConversationMarkup();
        aiComposerRestoreViewport(null);
    }
}


// UI-008: preserve reading position within a conversation.
function aiComposerViewKey(){
    const latest=aiHistory.at(-1);

    return JSON.stringify([
        aiProjectScope,
        ai32Id,
        aiConversationOrder,
        aiHistory.length,
        latest?.question||'',
        latest?.answer||''
    ]);
}

function aiComposerCaptureViewport(){
    const panel=$('#ai-conversation');

    if(!panel||typeof panel.aiComposerKey!=='string')
        return null;

    return {
        key:panel.aiComposerKey,
        top:panel.scrollTop,
        expanded:Array.from(
            panel.querySelectorAll('details.ai-turn'),
            detail=>detail.open
        )
    };
}

function aiComposerRestoreViewport(previous){
    const panel=$('#ai-conversation');
    if(!panel)return;

    const key=aiComposerViewKey();

    if(previous&&previous.key===key){
        const details=panel.querySelectorAll(
            'details.ai-turn'
        );

        details.forEach((detail,index)=>{
            detail.open=previous.expanded[index]===true;
        });

        panel.scrollTop=previous.top;
    }else{
        panel.scrollTop=
            aiConversationOrder==='oldest'&&aiHistory.length
            ? Math.max(
                0,panel.scrollHeight-panel.clientHeight
            )
            : 0;
    }

    panel.aiComposerKey=key;
}


// UI-008: retain pending controls across interface renders.
function aiComposerSyncPending(){
    if(!aiBusy)return;

    const form=$('#ai-form');
    if(!form)return;

    form.querySelectorAll(
        'input,textarea,select,button'
    ).forEach(control=>{
        control.disabled=true;
    });

    const button=form.querySelector(
        'button[type=submit]'
    );

    if(button)
        button.textContent='Generating…';

    const status=$('#ai-result');

    if(status)
        status.textContent='Waiting for AI response…';
}

let aiComposerConfigOpen=false;
let aiUsagePanelOpen=false;
let aiHistoryPanelOpen=false;

// RC.16: communicate unavailable imports before interaction.
// Existing import guards remain authoritative.
function ai36ImportAvailability(source, turn) {
    const reason = turn && turn.answer === source
        ? turn.incompleteReason
        : null;

    const blocked = Boolean(reason) || ai32Incomplete(source);

    return {
        blocked,
        message: blocked
            ? 'Normal import is unavailable for this response. Use the recovery review if offered, continue the conversation for a complete plan, or create a manually reviewed draft.'
            : 'Review shots and checklist items before adding them to your project. Nothing is imported until you confirm.'
    };
}

function aiPage(inProject=false){ai32Sync();const importAvailability=ai36ImportAvailability(aiLast,aiHistory.at(-1));return aiProjectBanner(inProject)+(inProject?'':head('AI-ASSISTED PRODUCTION',"Creator's Assistant",'Plan, create and review your content with your personal AI assistant.'))+`<details id="ai-usage-panel" class="panel ai-secondary-panel" ${aiUsagePanelOpen?'open':''}><summary>AI connection &amp; usage</summary><div class="ai-secondary-body"><div class="panel-head ai-usage-actions"><div><button class="btn ghost small" id="ai32-rates">Set cost rates</button> <button class="btn ghost small" id="ai-status-refresh">Refresh status</button></div></div><p id="ai-status" class="muted" role="status">Checking AI configuration…</p><p class="muted small-text">Uses the OpenAI API, not your ChatGPT subscription. Local request caps limit calls, not dollar spending. Data is sent to OpenAI only on consent or if weekly reports are enabled.</p><div id="ai32-cost"></div></div></details>${ai32Toolbar()}<div class="ai32-layout ai-composer-layout"><section class="panel"><div class="panel-head">
    <h2>Conversation</h2>
    <div class="form-field">
        <label for="ai-conversation-order">Conversation order</label>
        <select id="ai-conversation-order">
            <option value="newest" ${aiConversationOrder==='newest'?'selected':''}>Newest first</option>
            <option value="oldest" ${aiConversationOrder==='oldest'?'selected':''}>Oldest first</option>
        </select>
    </div>
</div>
<form id="ai-form"><details id="ai-request-config" class="ai-request-config" ${aiComposerConfigOpen?'open':''}><summary>Request configuration</summary><div class="ai-request-config-body"><button type="button" class="btn ghost small" id="ai31-profile-edit">Creator profile</button><div class="form-field"><label for="ai-mode">Assistant mode</label><select id="ai-mode">${Object.entries(aiModes).map(([k,v])=>`<option value="${k}" ${k===aiMode?'selected':''}>${v}</option>`).join('')}</select></div>${ai33Workload()}<label><input type="checkbox" id="ai-workspace" ${aiWorkspace?'checked':''}> ${aiProjectScope?'Include selected project and its shots and checklist':'Include limited workspace summary'}</label><p class="muted small-text">${aiProjectScope?'Shares the selected project only, including bounded shot and checklist details.':'Project titles, gear, presets, scheduling, print and A/B test summaries, public analytics, Studio goals and backup statuses.'} No API keys, original footage or file paths.</p><label><input type="checkbox" id="ai31-profile-share" ${state.ai_profile.length?'':'disabled'}> Include saved creator profile</label><p class="muted small-text">Optional. Edit your profile above; it is not sent unless you select this box.</p><label><input type="checkbox" id="ai-notes" ${aiNotes?'checked':''}> Also include project descriptions and notes</label>${aiProjectScope?'':`<div class="form-field"><label for="ai-experiment">A/B test images (thumbnail mode only; optional)</label><select id="ai-experiment"><option value="">Do not send images</option>${state.experiments.map(x=>`<option value="${esc(x.id)}" ${x.id===aiExperiment?'selected':''}>${esc(x.name)}</option>`).join('')}</select></div>`}</div></details><div id="ai-conversation" class="ai-conversation" tabindex="0" role="region" aria-label="Conversation history">${ai32ConversationMarkup()}</div>${aiLast?`<div class="ai-response-actions">
    ${ai36RecoveryActionMarkup()}
    <p class="small-text"><strong>Import into your project</strong></p>
    <div class="card-bottom">
        <button type="button" class="btn primary" id="ai-approve" aria-describedby="ai-import-guidance" ${importAvailability.blocked?'disabled':''}>Review &amp; Import Tasks</button>
        <button type="button" class="btn ghost" id="ai33-plan" aria-describedby="ai-import-guidance" ${importAvailability.blocked?'disabled':''}>Review Production Plan</button>
    </div>
    <p id="ai-import-guidance" class="muted small-text">${esc(importAvailability.message)}</p>
    <p class="small-text"><strong>Response actions</strong></p>
    <div class="card-bottom">
        <button type="button" class="btn ghost" id="ai31-copy">Copy Response</button>
        <button type="button" class="btn ghost" id="ai-save-report">Save as Report</button>
    </div>
</div>`:''}
<div class="ai-composer"><div class="form-field"><label for="ai-question">Your request</label><textarea id="ai-question" maxlength="4000" rows="3" aria-describedby="ai-question-count" required placeholder="${aiHistory.length?'Continue the conversation…':'What should I film next?'}">${esc(aiQuestion)}</textarea></div><p id="ai-question-count" class="muted small-text">${aiQuestion.length} / 4000 characters</p><label><input type="checkbox" id="ai-consent" required> I agree to send this request, recent conversation and selected data to OpenAI.</label><div class="card-bottom"><button class="btn primary" type="submit" ${aiBusy?'disabled':''}>${aiBusy?'Generating…':'Send'}</button><button class="btn ghost" type="button" id="ai-clear" ${aiBusy?'disabled':''}>New chat</button></div><p id="ai-result" role="status" class="muted"></p></div></form></section></div><section class="panel"><div class="panel-head"><h2>Saved creator reports</h2><div><button class="btn ghost small" type="button" id="ai33-empty">New production plan</button> <button class="btn ghost small" type="button" id="ai-import-paste">Import pasted tasks</button></div></div><p class="muted">Saved reports are included in workspace backups. Weekly reports are generated only if explicitly enabled during setup.</p>${state.ai_reports.slice().reverse().map(r=>`<article class="ai-turn"><div class="panel-head"><h3>${esc(r.title)}</h3><button class="btn danger small" data-ai-delete="${esc(r.id)}">Delete</button></div><p class="muted">${esc(r.date.slice(0,10))}</p><details><summary>Read report</summary><div class="ai-answer ai31-formatted">${ai31Markdown(r.text)}</div></details></article>`).join('')||'<p class="muted">No saved reports yet.</p>'}</section>`;}
async function aiStatus(){const el=$('#ai-status');if(!el)return;try{const r=await fetch('/api/ai/status');const x=await r.json();if(!r.ok)throw Error(x.error||'Status unavailable');el.textContent=(x.configured?'Key configured':'API key not configured. Run setup-ai.py on your Pi.')+' · '+x.model+' · '+x.dailyUsed+'/'+x.dailyLimit+' requests today · '+x.monthlyUsed+'/'+x.monthlyLimit+' this month · '+x.monthlyInputTokens.toLocaleString()+' input / '+x.monthlyOutputTokens.toLocaleString()+' output tokens reported this month · Weekly report '+(x.weekly?'enabled':'off')+'. '+x.message;ai32Costs(x);if(x.simulation){el.textContent='SIMULATED AI — local fixed test fixtures. No OpenAI calls, no API credits. Weekly reports off.';const cost=$('#ai32-cost');if(cost)cost.textContent='Simulation is excluded from API usage and spending.';const consent=$('#ai-consent');if(consent?.parentElement?.lastChild)consent.parentElement.lastChild.textContent=' I agree to run a local simulated request (no data sent to OpenAI).';}}catch(e){el.textContent=e.message;}}
function aiReset(){ai33Level='flexible';ai32Id='';ai32Draft='';ai32Search='';ai32Unsaved=false;ai32Status=null;aiHistory=[];aiLast='';aiQuestion='';aiExperiment='';aiNotes=false;}
function aiApprovalLines(source){return source.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!/^[-*_]{3,}$/.test(x)&&!/^#{1,6}\s/.test(x)).map(x=>{if(x.startsWith('|')){const cells=x.split('|').slice(1);if(cells[cells.length-1].trim()==='')cells.pop();const c=cells.map(v=>v.trim());if(!/^\d+$/.test(c[0]||''))return '';return 'Shot '+c[0]+': '+c.slice(1).filter(Boolean).join(' · ');}return x.replace(/^\s*(?:\d+[.)]|[-*])\s+/,'').replace(/^\[[ xX]\]\s*/, '');}).filter(Boolean);}
// V3.1: Safe formatting and explicit project imports. No raw model HTML.
function ai31Inline(value){return esc(value).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`\n]+)`/g,'<code>$1</code>');}
function ai31Cells(line){return line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>x.trim());}
function ai31Separator(line){return /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);}
function ai31Lines(text){return String(text??'').replace(/\r\n?/g,'\n').replace(/\\([*#])/g,'$1').split('\n');}
function ai31Markdown(text){
 const lines=ai31Lines(text),out=[];let i=0;
 while(i<lines.length){const l=lines[i].trim();if(l.toUpperCase()==='[[SHOTCARDS]]'){i++;while(i<lines.length&&!/^\[\[[A-Z]+\]\]$/i.test(lines[i].trim())){const row=lines[i++].trim();if(!row)continue;try{const t=ai33Shot(row.replace(/^\d+[.)]\s+/,''));out.push('<div class="ai35-shot-preview"><strong>'+esc(t.text)+'</strong>'+ai33ShotDetails(t)+'</div>');}catch{out.push('<p>'+ai31Inline(row)+'</p>');}}continue;}if(!l||/^\[\[(?:SHOTS|CHECKLIST|END)\]\]$/i.test(l)){i++;continue;}
  if(l.includes('|')&&i+1<lines.length&&ai31Separator(lines[i+1])){const h=ai31Cells(l);i+=2;const rows=[];while(i<lines.length&&lines[i].trim().startsWith('|')){const cells=ai31Cells(lines[i]);if(cells.length!==h.length)break;rows.push(cells);i++;}out.push('<div class="ai31-table"><table><thead><tr>'+h.map(c=>'<th>'+ai31Inline(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+ai31Inline(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>');continue;}
  const heading=l.match(/^#{1,6}\s+(.+)$/);if(heading){out.push('<h3>'+ai31Inline(heading[1])+'</h3>');i++;continue;}
  if(/^[-*_]{3,}$/.test(l)){out.push('<hr>');i++;continue;}
  const item=l.match(/^(?:[-*]\s+|\d+[.)]\s+)(.*)$/);if(item){const ordered=/^\d/.test(l),tag=ordered?'ol':'ul',items=[];while(i<lines.length){const m=lines[i].trim().match(ordered?/^\d+[.)]\s+(.*)$/:/^[-*]\s+(.*)$/);if(!m)break;items.push('<li>'+ai31Inline(m[1])+'</li>');i++;}out.push('<'+tag+'>'+items.join('')+'</'+tag+'>');continue;}
  out.push('<p>'+ai31Inline(l)+'</p>');i++;
 }return out.join('');
}
function ai31Candidates(source,kind,manual=false){
 const lines=ai31Lines(source),result=[];let section='';
 const add=x=>{x=x.trim();if(x&&!result.includes(x))result.push(x);};
 for(const raw of lines){const line=raw.trim();if(!line)continue;
  const marker=line.match(/^\[\[(SHOTS|CHECKLIST)\]\]$/i);if(marker){section=marker[1].toLowerCase();continue;}if(/^\[\[END\]\]$/i.test(line)){section='';continue;}
  const heading=line.replace(/^#{1,6}\s*/,'').replace(/\*\*/g,'').replace(/:$/,'');
  if(/^(?:cinematic )?shot list\b/i.test(heading)&&!/^\d/.test(line)){section='shots';continue;}
  if(/^(?:production |filming )?checklist\b/i.test(heading)){section='checklist';continue;}
  if(/^#{1,6}\s/.test(line)||/^(?:filming sessions?|filming schedule|equipment|overall style|action steps|wrap up)\b/i.test(heading)){section='';continue;}
  if(/^[-*_]{3,}$/.test(line)||ai31Separator(line))continue;
  if(line.startsWith('|')){const c=ai31Cells(line);if(kind==='shots'&&(section==='shots'||manual)&&/^\d+$/.test(c[0])&&c.length>=3)add('Shot '+c[0]+': '+c.slice(1).filter(Boolean).join(' · '));continue;}
  const check=line.match(/^(?:[-*]\s+)?\[[ xX]\]\s+(.+)$/);if(check){if(kind==='checklist'&&section!=='shots')add(check[1]);continue;}
  const numbered=line.match(/^\d+[.)]\s+(.+)$/),bullet=line.match(/^[-*]\s+(.+)$/);
  if(section===kind&&(numbered||bullet)){add((numbered||bullet)[1]);continue;}
  if(manual&&!section)add((numbered||bullet||[])[1]||line);
 }
 return result;
}
function ai31Profile(){
 if(aiBusy)return;const old=state.ai_profile[0];
 openModal('Creator profile',`<p class="muted">Saved in your workspace and included in normal backups. Share it with OpenAI only when you select the profile checkbox for a request. Avoid medical details, passwords and private identifiers.</p><div class="form-field"><label for="ai31-profile-text">Brand, goals and working preferences</label><textarea id="ai31-profile-text" name="profile" maxlength="3000" rows="9" placeholder="Brand voice, content categories, preferred look, editing style, work/rest preferences…">${esc(old?.text||'')}</textarea></div><button type="button" class="btn ghost small" id="ai31-profile-template">Use starter profile</button>`,async f=>{const text=f.profile.trim();if(text.length>3000)return false;return update(s=>s.ai_profile=text?[{id:old?.id||uid(),text}]:[],'Creator profile saved.');});
 $('#ai31-profile-template').onclick=()=>{const box=$('#ai31-profile-text');if(box.value&&!confirm('Replace the current draft with the starter profile?'))return;box.value='Describe your brand, content categories, audience and creative goals. Specify preferred visual style, filming format, and editing workflow. Plan flexible work and rest blocks according to your preferences. Use saved equipment and presets; do not invent gear or analytics.';};
}
function ai31Copy(){if(!aiLast)return;openModal('Copy AI response',field('Response','ai31-copy',aiLast,'textarea'),async()=>true);const box=$('#f-ai31-copy');box.readOnly=true;box.focus();box.select();}

function aiProjectApprovalScope(source){
    return aiProjectScope||
        (source?ai32Current()?.projectId||'':'');
}

function aiProjectApprovalOptions(linked,plan=false){
    const projects=state.projects.filter(
        p=>p.archived!==true&&(!linked||p.id===linked)
    );

    const options=projects.map(p=>
        `<option value="${esc(p.id)}" ${linked?'selected':''}>${esc(p.title)}</option>`
    ).join('');

    if(linked)return options;
    const placeholder='<option value="" disabled selected>Select a destination…</option>';
    return placeholder+
        '<option value="new">Create new project</option>'+
        (plan?'<option value="calendar">Calendar only</option>':'')+
        options;
}

function aiAssociationCandidate(source,fromCurrent){
    if(!fromCurrent||!source||aiProjectScope)return null;
    const chat=ai32Current();
    if(!chat||chat.projectId||ai32Unsaved||aiBusy)return null;
    if(ai32Turns(chat).at(-1)?.answer!==source)return null;
    return {
        id:chat.id,
        title:chat.title,
        snapshot:JSON.stringify(chat)
    };
}

function aiAssociationControls(candidate){
    if(!candidate)return '';
    return `<div class="form-field">
        <label><input type="checkbox"
            id="ai-associate-chat"
            name="associate" value="yes">
            Associate this conversation with the project
        </label>
        <p class="muted small-text">
            ${esc(candidate.title)} will move from General
            to the selected project's Creator's Assistant.
            Conversation history is preserved.
        </p>
    </div>`;
}

function aiAssociationBind(destination){
    const checkbox=$('#ai-associate-chat');
    if(!checkbox||!destination)return;
    const sync=()=>{
        checkbox.disabled=!destination.value||
            destination.value==='calendar';
        if(checkbox.disabled)checkbox.checked=false;
    };
    destination.addEventListener('change',sync);
    sync();
}

function aiAssociationIntent(candidate,requested,projectId,unchanged=true){
    if(requested!=='yes')return null;
    if(!candidate||!unchanged||!projectId||
        projectId==='calendar'||aiProjectScope||
        aiBusy||ai32Unsaved){
        throw Error('Conversation cannot be associated. Review the saved conversation or deselect association.');
    }
    const chat=ai32Current();
    if(!chat||chat.id!==candidate.id||chat.projectId||
        JSON.stringify(chat)!==candidate.snapshot){
        throw Error('Conversation changed. Reopen the review before associating it.');
    }
    return {chatId:chat.id,projectId};
}

function aiAssociationApply(workspace,intent){
    if(!intent)return;
    workspace.ai_chats.find(
        c=>c.id===intent.chatId
    ).projectId=intent.projectId;
}

function aiAssociationOpen(intent){
    if(!intent)return;
    if(!aiProjectSwitch(intent.projectId))return;
    ai32Id=intent.chatId;
    ai32Sync();
    aiProjectOpen=true;
    aiProjectRemember(intent.projectId);
    go('project/'+intent.projectId);
    render();
}

function aiApproval(source=aiLast){
 if(aiBusy)return;
 if(ai32Incomplete(source)){toast(ai32ImportWarning(),true);return;}
 const linked=aiProjectApprovalScope(source);
 const associationCandidate=aiAssociationCandidate(
     source,arguments.length===0
 );
 if(linked&&state.projects.some(
        p=>p.id===linked&&p.archived===true
    )){
        toast('Restore the linked project before approving production tasks.',true);
        return;
    }
    if(linked&&!state.projects.some(p=>p.id===linked)){
    toast('The linked project no longer exists.',true);
    return;
 }
 // Track the source used to build the reviewed task rows.
 let lastBuiltSource=null;

 // General task review can create its own project.
 openModal('Review and approve project tasks',`<p class="muted">Shot lists and checklists are extracted separately. Camera fields are populated from structured AI output when available; review before saving. Select and edit only the items you want. Nothing is added until Save and confirmation.</p><div class="form-field"><label for="ai-ap-project">Project</label><select id="ai-ap-project" name="project">${aiProjectApprovalOptions(linked)}</select></div>${linked?'':`<fieldset id="ai-ap-new-project" hidden disabled><legend>New project details</legend>${field('Project title','title','')}${selectField('Production type','productionType',productionTypes,'Videography')}${selectField('Content type','type',types,types[0])}${field('Target publish date (optional)','date','','date')}${field('Description / creative notes','description','','textarea')}</fieldset>`}${aiAssociationControls(associationCandidate)}<div class="form-field"><label for="ai-ap-kind">Task type</label><select id="ai-ap-kind" name="kind"><option value="shots">Shot list</option><option value="checklist">Production checklist</option></select></div><details ${source?'':'open'}><summary>Edit or paste source text</summary><textarea id="ai-ap-source" rows="6" aria-label="Source text">${esc(source)}</textarea><label><input type="checkbox" id="ai-ap-manual"> Treat unclassified lines as manual task candidates</label><button type="button" class="btn ghost small" id="ai-ap-rebuild">Rebuild selection</button></details><div class="card-bottom" style="flex-wrap:wrap"><button type="button" class="btn ghost small" id="ai-ap-all">Select all</button><button type="button" class="btn ghost small" id="ai-ap-none">Deselect all</button><span class="muted" id="ai-ap-count" role="status"></span></div><div id="ai-ap-items" style="max-height:42vh;overflow:auto"></div>`,async f=>{
 if(ai32Incomplete($('#ai-ap-source').value)){toast(ai32ImportWarning(),true);return false;}
 if(!f.project){toast('Select a project destination before saving.',true);return false;}
 if(!['shots','checklist'].includes(f.kind)){toast('Choose a valid task type.',true);return false;}
 const rows=Array.from($('#ai-ap-items').querySelectorAll('.ai-ap-row'));const lines=rows.filter(row=>row.querySelector('input').checked).map(row=>row);
 let tasks;try{tasks=lines.map(row=>ai35ReadRow(row,f.kind));}catch(e){toast(e.message,true);return false;}
 if(!tasks.length||tasks.length>100){toast('Select 1–100 nonempty items, each at most 500 characters.',true);return false;}
 if(linked&&f.project!==linked){
    toast('Choose the linked project.',true);
    return false;
 }
 const creating=f.project==='new'&&!linked;
 const target=creating?null:state.projects.find(p=>p.id===f.project&&p.archived!==true);
 if(!creating&&!target){toast('Choose an active project.',true);return false;}
 const title=creating?(f.title||'').trim():target.title;
 if(creating&&(!title||!productionTypes.includes(f.productionType)||!types.includes(f.type)||(f.date&&!ai33Date(f.date)))){
     toast('Enter a valid project title, production type, format and optional date.',true);
     return false;
 }
 const existing=new Set(creating?[]:target[f.kind].map(t=>t.text.trim().toLowerCase()));
 const unique=tasks.filter(x=>{
     const key=x.text.trim().toLowerCase();
     if(existing.has(key))return false;
     existing.add(key);
     return true;
 });
 if(!unique.length){toast('All selected items already exist in this list.',true);return false;}
 const projectId=creating?uid():target.id;
 let association;
 try{
     const originalSource=source.replace(/\r\n/g,'\n');
     const unchanged=$('#ai-ap-source').value.replace(/\r\n/g,'\n')===
         originalSource&&lastBuiltSource===originalSource;
     association=aiAssociationIntent(
         associationCandidate,f.associate,projectId,unchanged
     );
 }catch(e){toast(e.message,true);return false;}
 const action=creating?'Create new project '+title+' with ':'Add tasks to '+title+': ';
 const associationNotice=association
     ? '\nAlso associate conversation: '+associationCandidate.title+'?'
     : '';
 if(!confirm(action+unique.length+' reviewed tasks? '+(lines.length-unique.length)+' exact duplicates skipped.'+associationNotice))return false;
 const items=unique.map(t=>({...t,id:uid(),done:false}));
 const ok=await update(s=>{
     if(creating){
         s.projects.push({
             id:projectId,
             title,
             type:f.type,
             productionType:f.productionType,
             status:'Planning',
             date:f.date||'',
             description:f.description||'',
             shots:f.kind==='shots'?items:[],
             checklist:f.kind==='checklist'?items:[]
         });
     }else{
         s.projects.find(p=>p.id===projectId)[f.kind].push(...items);
     }
     aiAssociationApply(s,association);
 },creating?'Project and approved tasks saved.':'Approved tasks saved.',null,association,()=>{
     if(association)aiAssociationOpen(association);
     else if(creating)go('project/'+projectId);
 });
 if(ok&&association)aiAssociationOpen(association);
 else if(ok&&creating)go('project/'+projectId);
 return ok;
 });
 const project=$('#ai-ap-project'),newFields=$('#ai-ap-new-project');
 if(associationCandidate)aiAssociationBind(project);
 if(newFields){
     const sync=()=>{
         const creating=project.value==='new';
         newFields.hidden=!creating;
         newFields.disabled=!creating;
     };
     project.addEventListener('change',sync);
     sync();
 }
 const list=$('#ai-ap-items'),kind=$('#ai-ap-kind');const boxes=()=>Array.from(list.querySelectorAll('input[type=checkbox]'));
 const refresh=()=>{$('#ai-ap-count').textContent=boxes().filter(x=>x.checked).length+' of '+boxes().length+' selected';};
 let lastKind=kind.value;const build=()=>{lastKind=kind.value;
 lastBuiltSource=$('#ai-ap-source').value.replace(/\r\n/g,'\n');if(ai32Incomplete($('#ai-ap-source').value)){list.textContent=ai32ImportWarning();refresh();return;}const lines=ai35ApprovalRows($('#ai-ap-source').value,kind.value,$('#ai-ap-manual').checked);list.innerHTML=lines.map((x,i)=>ai35Row(x,i,kind.value)).join('')||'<p class="muted">No matching tasks. Paste a shot list or checklist, or enable manual candidates and rebuild.</p>';refresh();};
 const select=checked=>{boxes().forEach(x=>x.checked=checked);refresh();};
 $('#ai-ap-all').onclick=()=>select(true);$('#ai-ap-none').onclick=()=>select(false);$('#ai-ap-rebuild').onclick=()=>{if(confirm('Rebuild candidates? Current edits and selections will be cleared.'))build();};kind.onchange=()=>{if(!boxes().length||confirm('Switch task type? Current edits and selections will be cleared.'))build();else kind.value=lastKind;};list.addEventListener('change',refresh);build();
}



document.addEventListener('input',e=>{if(e.target.id==='ai-question'){aiQuestion=e.target.value;const count=$('#ai-question-count');if(count)count.textContent=aiQuestion.length+' / 4000 characters';}if(e.target.id==='ai32-search'){ai32Search=e.target.value;const c=$('#ai32-choose');if(c)c.innerHTML=ai32Options();}});

document.addEventListener('toggle', e => {
    if (!e.target.isConnected) return;

    if (e.target.id === 'ai-request-config') {
        aiComposerConfigOpen = e.target.open;
    } else if (e.target.id === 'ai-usage-panel') {
        aiUsagePanelOpen = e.target.open;
    } else if (e.target.id === 'ai-history-panel') {
        aiHistoryPanelOpen = e.target.open;
    }
}, true);
document.addEventListener('change',e=>{const t=e.target;if(t.id==='ai-conversation-order'){
        ai32SetConversationOrder(t.value);
        return;
    }if(t.id==='ai32-choose'){ai32Select(t.value);return;}if(t.id==='ai-mode')aiMode=t.value;if(t.id==='ai-workspace')aiWorkspace=t.checked;if(t.id==='ai-notes')aiNotes=t.checked;if(t.id==='ai-experiment')aiExperiment=t.value;});
document.addEventListener('submit',async e=>{
 if(e.target.id!=='ai-form')return;e.preventDefault();if(aiBusy||!loaded||!studioAccess.canWrite())return;
 if(ai32Unsaved){toast('Export or save the unsaved response as a report, then start a new chat.',true);return;}
 if(!aiProjectScope&&ai32Current()?.projectId){
        toast('Archived project conversations are read-only.',true);
        return;
    }
    aiQuestion=$('#ai-question').value;
    const q=aiQuestion.trim();if(!q||!$('#ai-consent').checked)return;
 const mode=$('#ai-mode').value;const existing=ai32Current();const ident=existing?.id||(ai32Draft=ai32Draft||uid());
 const body={question:q,mode,consent:true,projectId:aiProjectScope,workload:ai33Level,workspace:$('#ai-workspace').checked,notes:$('#ai-notes').checked,profile:$('#ai31-profile-share').checked,experiment:aiProjectScope?'':$('#ai-experiment').value,chatId:ident,chatNew:!existing,history:aiHistory.slice(-4).map(({question,answer},index,recent)=>{
     const limit=index===recent.length-1?12000:2500;
     const q=Array.from(question);
     const a=Array.from(answer);
     return {
         question:q.slice(0,4000).join(''),
         answer:a.slice(0,limit).join(''),
         ...(q.length>4000?{questionClipped:true}:{}),
         ...(a.length>limit?{answerClipped:true}:{})
     };
 })};
 const requestEpoch=studioAccess.sessionEpoch();

    const requestCurrent=()=>loaded&&
        studioAccess.canWrite()&&
        studioAccess.sessionEpoch()===requestEpoch;

    aiBusy=true;
    let notice='';
    aiComposerSyncPending();
 for(const id of ['ai32-new','ai32-choose','ai32-rename','ai32-delete','ai32-export','ai-clear']){const el=$('#'+id);if(el)el.disabled=true;}
 try{const r=await fetch('/api/ai/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const x=await r.json();
    if(!requestCurrent())return;
    if(!r.ok)throw Error(x.error||'AI request failed');
 ai32Id=ident;aiQuestion='';aiLast=x.answer+(x.incomplete?'\n[Response reached output limit.]':'');aiHistory.push({question:q,answer:aiLast,mode,...(x.incomplete&&x.incompleteReason?{incompleteReason:x.incompleteReason}:{})});ai32Unsaved=true;
 if(x.chatSaved){const expected=aiHistory.length;await load();if(!requestCurrent())return;const saved=ai32Turns(ai32Current());if(saved.length>=expected&&saved.at(-1)?.question===q&&saved.at(-1)?.answer===aiLast&&saved.at(-1)?.incompleteReason===aiHistory.at(-1)?.incompleteReason){ai32Unsaved=false;ai32Draft='';ai32Sync();}}
 notice=(ai32Unsaved?'Response received but not confirmed saved. Export it or save as report before refreshing.':'Conversation saved on your Pi.')+(x.simulation?' · Simulated response; no API credits.':' · '+(x.inputTokens??'—')+' input / '+(x.outputTokens??'—')+' output tokens.');
  if(x.incomplete)notice+=' · '+ai32IncompleteReason(x.incompleteReason);
 }catch(err){
        if(requestCurrent()){
            notice=err.message;
            if(!aiProjectView())
                toast(err.message,true);
        }
    }finally{
        aiBusy=false;

        if(loaded&&aiProjectView()){
            render();

            if(requestCurrent()&&$('#ai-result'))
                $('#ai-result').textContent=notice;
        }
    }
});
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||!loaded)return;if(b.id==='ai31-profile-edit')ai31Profile();if(b.id==='ai31-copy')ai31Copy();if(b.id==='ai-status-refresh')await aiStatus();if(b.id==='ai-clear'||b.id==='ai32-new')ai32Select('');if(b.id==='ai32-rates')ai32Rates();if(b.id==='ai32-rename')ai32Rename();if(b.id==='ai32-export')ai32Export();if(b.id==='ai32-delete'&&!aiBusy){const c=ai32Current();if(c&&confirm('Permanently delete this conversation from the workspace? Existing backups may still contain it.')){if(await update(s=>s.ai_chats=s.ai_chats.filter(t=>t.id!==c.id),'Conversation deleted.'))ai32Select('');}}if(b.id==='ai-approve')aiApproval();if(b.id==='ai-import-paste')aiApproval('');if(b.id==='ai-save-report'&&aiLast){const text=aiLast;await update(s=>s.ai_reports.push({id:uid(),date:new Date().toISOString(),week:'',title:'AI creator response',text}),'Report saved.');}if(b.dataset.aiDelete&&confirm('Delete this saved report?'))await update(s=>s.ai_reports=s.ai_reports.filter(r=>r.id!==b.dataset.aiDelete),'Report deleted.');});

// V3.1 phase 3: review-first production tools.
const ai33Levels={flexible:'Use saved preferences',recovery:'Recovery / rest',light:'Light',moderate:'Moderate',productive:'Productive'};
let ai33Level='flexible';
const ai33Fields=[["focal","Focal length"],["fps","Frame rate"],["shutter","Shutter"],["aperture","Aperture"],["lighting","Lighting"],["movement","Movement"],["duration","Clip duration"],["body","Camera body"],["lens","Lens"],["resolution","Resolution"],["iso","ISO"],["wb","White balance"],["profile","Color profile"],["focus","Focus mode"],["stabilization","Stabilization"],["orientation","Recording orientation"],["preset","Camera preset"],["exposure","Exposure compensation"],["nd","ND / VND filter"],["mist","Mist filter"],["lut","LUT"],["audio","Audio"],["cpl","CPL filter"]];

// WF-005 — Presentation order is independent of import order.
const ai33FieldGroups = [
    ['Camera & capture', [
        'body','lens','focal','resolution','fps',
        'shutter','aperture','iso','exposure'
    ]],
    ['Color & filters', [
        'wb','profile','nd','mist','cpl','lut'
    ]],
    ['Focus & recording', [
        'focus','stabilization','orientation','audio','preset'
    ]],
    ['Creative direction', [
        'lighting','movement','duration'
    ]]
];

function ai33GroupedFields(camera = {}, prefix = ''){
    const labels = Object.fromEntries(ai33Fields);

    return '<div class="wf005-camera-groups">' +
        ai33FieldGroups.map(([title,keys]) =>
            '<fieldset class="wf005-camera-group">' +
            '<legend>' + esc(title) + '</legend>' +
            '<div class="wf005-camera-grid">' +
            keys.map(key =>
                field(
                    labels[key],
                    prefix + key,
                    camera?.[key] || ''
                )
            ).join('') +
            '</div></fieldset>'
        ).join('') +
        '</div>';
}

function ai33Workload(){return `<div class="form-field"><label for="ai33-workload">Workload for this request</label><select id="ai33-workload">${Object.entries(ai33Levels).map(([k,v])=>`<option value="${k}" ${k===ai33Level?'selected':''}>${esc(v)}</option>`).join('')}</select><p class="muted small-text">A flexible planning preference, not a health recommendation. Rest whenever needed.</p></div>`;}
function ai33Lines(s){return String(s||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);}
function ai33Block(s,name){let on=false,out=[];for(const l of ai33Lines(s)){if(l.toUpperCase()===`[[${name}]]`){on=true;continue;}if(/^\[\[[A-Z]+\]\]$/i.test(l)){on=false;continue;}if(on)out.push(l.replace(/^\d+[.)]\s+/,''));}return out;}
function ai33Shot(line){let parts=line.split('|').map(x=>x.trim());if(parts.length===1){if(!parts[0]||parts[0].length>500)throw Error('Each shot description must be 1–500 characters.');return {text:parts[0]};}if(parts.length<8||parts.length>ai33Fields.length+1||!parts[0]||parts[0].length>500||parts.slice(1).some(x=>x.length>250))throw Error('Invalid structured shot. Use the legacy 8 columns or up to 24 columns in the displayed order; leave unknown fields blank.');return {text:parts[0],camera:Object.fromEntries(ai33Fields.map(([k],i)=>[k,parts[i+1]||'']))};}
function ai33Date(s){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
function ai33Event(line,i){return ai34Event(line,i);}

// WF-001F: conservative local recovery of unstructured plans.
// Recovery produces draft candidates only; it never saves records.

function ai36MarkdownSections(source) {
    const sections = [];
    let current = null;
    let structured = false;
    let fence = null;

    for (const raw of String(source || '').split(/\r?\n/)) {
        const line = raw.trim();

        const fenceMatch = line.match(/^(`{3,}|~{3,})(.*)$/);

        if (fence) {
            if (fenceMatch &&
                fenceMatch[1][0] === fence[0] &&
                fenceMatch[1].length >= fence.length &&
                !fenceMatch[2].trim()) {
                fence = null;
            }
            continue;
        }

        if (fenceMatch) {
            fence = fenceMatch[1];
            current = null;
            continue;
        }

        if (/^\[\[END\]\]$/i.test(line)) {
            structured = false;
            current = null;
            continue;
        }

        if (/^\[\[(TITLE|DESCRIPTION|SHOTS|SHOTCARDS|CHECKLIST|CALENDAR)\]\]$/i.test(line)) {
            structured = true;
            current = null;
            continue;
        }

        if (structured) continue;

        if (/^[-*_]{3,}$/.test(line)) {
            current = null;
            continue;
        }

        const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
        const bold = line.match(/^\*\*([^*]+)\*\*\s*:?\s*(.*)$/);

        if (heading || bold) {
            const name = (heading ? heading[1] : bold[1])
                .replace(/\*\*/g, '')
                .replace(/:\s*$/, '')
                .trim();

            current = {heading: name, lines: []};

            if (bold && bold[2].trim())
                current.lines.push(bold[2].trim());

            sections.push(current);
            continue;
        }

        if (current) current.lines.push(raw);
    }

    return sections;
}

function ai36Paragraph(section) {
    const lines = section.lines
        .map(line => line.trim())
        .filter(Boolean);

    if (!lines.length) return '';

    if (lines.some(line =>
        /^(?:[-*+]\s+|\d+[.)]\s+|\||\[\[)/.test(line)
    )) return '';

    return lines.join(' ');
}

function ai36UniqueCandidate(values, source) {
    const distinct = [...new Set(
        values.map(value => value.trim()).filter(Boolean)
    )];

    return {
        value: distinct.length === 1 ? distinct[0] : '',
        source: distinct.length === 1 ? source : '',
        ambiguous: distinct.length > 1
    };
}

function ai36MarkdownMetadata(source) {
    const sections = ai36MarkdownSections(source);

    const explicitTitles = [];
    const planTitles = [];
    const projectDescriptions = [];
    const descriptions = [];

    for (const section of sections) {
        const heading = section.heading;

        if (/^project title$/i.test(heading)) {
            explicitTitles.push(ai36Paragraph(section));
        }

        const plan = heading.match(
            /^(?:complete\s+)?production plan for\s+(.+)$/i
        );

        if (plan) {
            let title = plan[1].trim();

            if (/^".*"$/.test(title) ||
                /^“.*”$/.test(title)) {
                title = title.slice(1, -1);
            }

            if (title) planTitles.push(title);
        }

        if (/^project (?:description|notes)$/i.test(heading)) {
            projectDescriptions.push(ai36Paragraph(section));
        } else if (/^description$/i.test(heading)) {
            descriptions.push(ai36Paragraph(section));
        }
    }

    return {
        title: explicitTitles.some(Boolean)
            ? ai36UniqueCandidate(explicitTitles, 'Project title')
            : ai36UniqueCandidate(planTitles, 'Production plan heading'),

        description: projectDescriptions.some(Boolean)
            ? ai36UniqueCandidate(projectDescriptions, 'Project description')
            : ai36UniqueCandidate(descriptions, 'Labeled description')
    };
}

// RC.16: only extract explicitly labeled metadata.
// Do not infer classification, format or publishing dates
// from narrative descriptions or calendar events.
function ai36ProjectMetadata(source, allowedTypes, allowedFormats) {
    const sections = ai36MarkdownSections(source);

    const candidates = {
        productionType: [],
        format: [],
        date: []
    };

    for (const section of sections) {
        const heading = section.heading.trim();
        const value = ai36Paragraph(section).trim();

        if (!value)
            continue;

        if (/^(?:project )?production type$/i.test(heading))
            candidates.productionType.push(value);

        else if (/^project format$/i.test(heading))
            candidates.format.push(value);

        else if (/^target publish date$/i.test(heading))
            candidates.date.push(value);
    }

    const issues = [];

    function resolve(values, label, normalize) {
        if (!values.length)
            return '';

        const normalized = values.map(normalize);

        if (normalized.some(value => !value)) {
            issues.push(
                label + ': unsupported or invalid value. Review manually.'
            );
            return '';
        }

        const unique = [...new Set(normalized)];

        if (unique.length !== 1) {
            issues.push(
                label + ': conflicting values. Review manually.'
            );
            return '';
        }

        return unique[0];
    }

    const exact = (value, allowed) =>
        allowed.find(item =>
            item.toLowerCase() === value.toLowerCase()
        ) || '';

    const productionType = resolve(
        candidates.productionType,
        'Production type',
        value => exact(value, allowedTypes)
    );

    const format = resolve(
        candidates.format,
        'Project format',
        value => exact(value, allowedFormats)
    );

    const date = resolve(
        candidates.date,
        'Target publish date',
        value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
            ai33Date(value) ? value : ''
    );

    return {
        productionType,
        format,
        date,
        issues
    };
}

function ai36EditingCandidates(source) {
    const result = [];

    for (const section of ai36MarkdownSections(source)) {
        if (!/^(?:(?:CapCut|DaVinci Resolve|Video)\s+)?editing (?:workflow|checklist|tasks)$/i.test(section.heading))
            continue;

        for (const raw of section.lines) {
            const match = raw.match(
                /^(?:\d+[.)]\s+|[-*+]\s+)(?:\[[ xX]\]\s+)?(.+)$/
            );

            if (!match) continue;

            const text = match[1].trim();

            if (text && !result.includes(text))
                result.push(text);
        }
    }

    return result;
}


function ai36MarkdownCalendar(source) {
    const events = [];
    const issues = [];

    const categories = [
        'Filming', 'Editing', 'Publishing',
        'Planning', 'Rest / Recovery', 'Other'
    ];

    for (const section of ai36MarkdownSections(source)) {
        if (!/^(?:(?:production|filming|shooting|editing|publishing)\s+)?schedule$|^(?:production\s+)?calendar(?:\s+events)?$/i.test(section.heading))
            continue;

        const lines = section.lines;

        for (let i = 0; i < lines.length - 1; i++) {
            if (!lines[i].includes('|') ||
                !ai31Separator(lines[i + 1])) continue;

            const headers = ai31Cells(lines[i]).map(
                x => x.replace(/\*\*/g, '').trim().toLowerCase()
            );

            const dateIndex = headers.indexOf('date');
            const titleIndex = headers.findIndex(
                x => ['task', 'title', 'event', 'activity'].includes(x)
            );
            const notesIndex = headers.indexOf('notes');
            const typeIndex = headers.findIndex(
                x => ['type', 'category'].includes(x)
            );

            if (dateIndex < 0 || titleIndex < 0) continue;

            if (new Set(headers).size !== headers.length ||
                headers.filter(x =>
                    ['task', 'title', 'event', 'activity'].includes(x)
                ).length !== 1 ||
                headers.filter(x =>
                    ['type', 'category'].includes(x)
                ).length > 1 ||
                ai31Cells(lines[i + 1]).length !== headers.length) {
                issues.push('Ambiguous schedule table headers.');
                continue;
            }

            let j = i + 2;

            for (; j < lines.length &&
                lines[j].trim().startsWith('|'); j++) {

                const cells = ai31Cells(lines[j]).map(
                    x => x.replace(/\*\*/g, '').trim()
                );

                const row = j - i - 1;

                try {
                    if (cells.length !== headers.length)
                        throw Error('Incorrect number of columns.');

                    const date = cells[dateIndex];
                    const title = cells[titleIndex];
                    const notes = notesIndex >= 0
                        ? cells[notesIndex] : '';

                    if (!ai33Date(date))
                        throw Error('Invalid or missing date.');

                    if (!title)
                        throw Error('Missing event title.');

                    let event;

                    if (typeIndex >= 0 && cells[typeIndex]) {
                        const category = categories.find(
                            x => x.toLowerCase() ===
                                cells[typeIndex].toLowerCase()
                        );

                        if (!category)
                            throw Error('Unrecognized event category.');

                        event = ai34Event(
                            [date, category, title, notes].join(' | ')
                        );
                    } else {
                        const explicit = categories.find(
                            x => x.toLowerCase() === title.toLowerCase()
                        );

                        if (explicit) {
                            event = ai34Event(
                                [date, explicit, title, notes].join(' | ')
                            );
                        } else if (
                            /re.?shoot|film|shoot|capture/i.test(title) &&
                            /edit|grading|post.production/i.test(title)
                        ) {
                            event = ai34Event(
                                [date, 'Other', title, notes].join(' | ')
                            );

                            issues.push(
                                'Schedule row ' + row +
                                ': mixed filming and editing; review category.'
                            );
                        } else {
                            const inferred = ai34Event(
                                [date, title, notes].join(' | ')
                            );

                            event = ai34Event(
                                [date, inferred.type, title, notes].join(' | ')
                            );
                        }
                    }

                    if (!events.some(existing =>
                        ['date', 'type', 'title', 'notes'].every(
                            key => existing[key] === event[key]
                        )
                    )) {
                        events.push(event);
                    }

                } catch (error) {
                    issues.push(
                        'Schedule row ' + row + ': ' + error.message
                    );
                }
            }

            i = j - 1;
        }
    }

    return {events, issues};
}

function ai36LocalDate(now = new Date()) {
    return [
        String(now.getFullYear()).padStart(4, '0'),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0')
    ].join('-');
}

function ai36PastEvents(events, today = ai36LocalDate()) {
    return events.filter(
        event => ai33Date(event.date) && event.date < today
    );
}


function ai36ShotEquipment(value) {
    const bodies = [];
    const lenses = [];
    const remaining = [];

    const parts = String(value || '')
        .split(/\s+\+\s+/)
        .map(x => x.trim())
        .filter(Boolean);

    for (const part of parts) {
        if (
            /^Canon EOS R(?:P|\d+)?(?: V| Mark (?:II|III|IV|V))?$/i.test(part)
        ) {
            bodies.push(part);
        } else if (
            /^(?:Sigma|Canon|Tamron|Sony|Nikon|Fujifilm|Panasonic|Laowa|Viltrox|Samyang|Tokina)\s+(?:(?:RF|EF|FE|XF|Z)\s*)?\d+(?:\s*[-–—]\s*\d+)?mm(?:\s+f\/?\d+(?:\.\d+)?)?$/i.test(part)
        ) {
            lenses.push(part);
        } else {
            remaining.push(part);
        }
    }

    return {
        body: ai36UniqueCandidate(bodies, 'Equipment column'),
        lens: ai36UniqueCandidate(lenses, 'Equipment column'),
        remaining
    };
}

function ai36MarkdownShots(source) {
    const shots = [];
    const equipmentNotes = [];
    const issues = [];

    for (const section of ai36MarkdownSections(source)) {
        if (!/shot list|shot cards|cinematic shots/i.test(section.heading))
            continue;

        const draft = '#' + section.heading + '\n' +
            section.lines.join('\n');

        const recovered = ai35Table(
            draft,
            (shot, cells, headers) => {
                const names = headers.map(
                    x => x.replace(/\*\*/g, '').trim().toLowerCase()
                );

                const equipmentIndex = names.indexOf('equipment');
                const sceneIndex = names.indexOf('scene');

                if (equipmentIndex < 0) return;

                const raw = cells[equipmentIndex] || '';

                if (!raw.trim()) return;

                const equipment = ai36ShotEquipment(raw);

                const label = sceneIndex >= 0
                    ? cells[sceneIndex]
                    : shot.text;

                equipmentNotes.push({
                    scene: label,
                    equipment: raw,
                    remaining: equipment.remaining
                });

                for (const key of ['body', 'lens']) {
                    const candidate = equipment[key];

                    if (candidate.ambiguous) {
                        issues.push(
                            label + ': multiple possible ' +
                            key + ' assignments; review required.'
                        );
                        continue;
                    }

                    if (!candidate.value) continue;

                    if (!shot.camera[key]) {
                        shot.camera[key] = candidate.value;
                    } else if (
                        shot.camera[key].toLowerCase() !==
                        candidate.value.toLowerCase()
                    ) {
                        issues.push(
                            label + ': conflicting ' + key +
                            ' assignment; explicit field retained.'
                        );
                    }
                }
            }
        );

        shots.push(...recovered);
    }

    return {shots, equipmentNotes, issues};
}


function ai36WithoutFences(source) {
    const result = [];
    let fence = null;

    for (const raw of String(source || '').split(/\r?\n/)) {
        const match = raw.trim().match(/^(`{3,}|~{3,})(.*)$/);

        if (fence) {
            if (match &&
                match[1][0] === fence[0] &&
                match[1].length >= fence.length &&
                !match[2].trim()) {
                fence = null;
            }
            continue;
        }

        if (match) {
            fence = match[1];
            result.push('');
            continue;
        }

        result.push(raw);
    }

    return result.join('\n');
}


function ai36LegacySource(source, allowed = []) {
    const result = [];
    let block = '';

    for (const raw of String(source || '').split(/\r?\n/)) {
        const line = raw.trim();

        const start = line.match(
            /^\[\[(TITLE|DESCRIPTION|SHOTS|SHOTCARDS|CHECKLIST|CALENDAR)\]\]$/i
        );

        if (start) {
            block = start[1].toUpperCase();

            if (allowed.includes(block))
                result.push(raw);

            continue;
        }

        if (/^\[\[END\]\]$/i.test(line)) {
            if (!block || allowed.includes(block))
                result.push(raw);

            block = '';
            continue;
        }

        if (!block || allowed.includes(block))
            result.push(raw);
    }

    return result.join('\n');
}

function ai36StructuredChecklist(source) {
    const present = ai33Lines(source).some(
        line => /^\[\[CHECKLIST\]\]$/i.test(line)
    );

    if (!present) return null;

    return ai33Block(source, 'CHECKLIST')
        .map(line => line.replace(
            /^(?:[-*]\s+)?(?:\[[ xX]\]\s+)?/,
            ''
        ).trim())
        .filter(Boolean);
}

function ai36PlanDraft(source, today = ai36LocalDate()) {
    if (ai32Incomplete(source))
        throw Error(ai32ImportWarning());

    source = ai32NormalizeMarkers(source);
    const clean = ai36WithoutFences(source);
    const metadata = ai36MarkdownMetadata(source);
    const diagnostics = [];
    const issues = [];

    const hasBlock = name =>
        ai33Lines(clean).some(
            line => line.toUpperCase() === '[[' + name + ']]'
        );

    const record = (field, origin, count) => {
        diagnostics.push({field, origin, count});
    };

    function metadataField(name, label, candidate, join) {
        if (hasBlock(name)) {
            const lines = ai33Block(clean, name);
            const value = join ? lines.join(' ') : lines[0] || '';

            record(label, 'Structured block', value ? 1 : 0);
            return value;
        }

        if (candidate.ambiguous)
            issues.push(label + ': multiple possible values.');

        record(
            label,
            candidate.source || 'Not detected',
            candidate.value ? 1 : 0
        );

        return candidate.value;
    }

    const title = metadataField(
        'TITLE', 'Project title', metadata.title, false
    );

    const description = metadataField(
        'DESCRIPTION', 'Project notes', metadata.description, true
    );

    let shots = [];
    let equipmentNotes = [];

    if (hasBlock('SHOTCARDS')) {
        shots = ai33Block(clean, 'SHOTCARDS');
        record('Shot cards', 'Structured block', shots.length);
    } else {
        const recovered = ai36MarkdownShots(source);

        if (recovered.shots.length) {
            shots = recovered.shots;
            equipmentNotes = recovered.equipmentNotes;
            issues.push(...recovered.issues);
            record('Shot cards', 'Markdown table', shots.length);
        } else {
            const legacySource = ai36LegacySource(clean, ['SHOTS']);
            const legacy = ai35Marked(legacySource);

            shots = legacy.length
                ? legacy
                : ai31Candidates(legacySource, 'shots').map(
                    text => text.replace(/\|/g, ' / ')
                );

            record(
                'Shot cards',
                shots.length ? 'Legacy extraction' : 'Not detected',
                shots.length
            );
        }
    }

    record(
        'Equipment information',
        equipmentNotes.length ? 'Equipment column' : 'Not detected',
        equipmentNotes.length
    );

    let checks = [];

    if (hasBlock('CHECKLIST')) {
        checks = ai36StructuredChecklist(clean);

        record('Checklist', 'Structured block', checks.length);
    } else {
        const existing = ai31Candidates(ai36LegacySource(clean), 'checklist');
        const editing = ai36EditingCandidates(source);

        checks = [...new Set([...existing, ...editing])];

        record(
            'Checklist',
            existing.length && editing.length
                ? 'Checklist and editing workflow'
                : existing.length
                    ? 'Checklist extraction'
                    : editing.length
                        ? 'Editing workflow'
                        : 'Not detected',
            checks.length
        );
    }

    let events = [];

    if (hasBlock('CALENDAR')) {
        events = ai33Block(clean, 'CALENDAR');

        record('Calendar events', 'Structured block', events.length);
    } else {
        const recovered = ai36MarkdownCalendar(source);

        events = recovered.events.map(
            e => [e.date, e.type, e.title, e.notes].join(' | ')
        );

        issues.push(...recovered.issues);

        record(
            'Calendar events',
            events.length ? 'Production schedule' : 'Not detected',
            events.length
        );
    }

    const parsedEvents = [];

    events = events.map((line, i) => {
        try {
            const event = ai34Event(line, i);
            parsedEvents.push(event);

            return [
                event.date, event.type, event.title, event.notes
            ].join(' | ');
        } catch (error) {
            issues.push(error.message);
            return line;
        }
    });

    const pastEvents = ai36PastEvents(parsedEvents, today);

    if (pastEvents.length)
        issues.push(
            pastEvents.length +
            ' calendar event(s) have past dates. Review before saving.'
        );

    let incompleteSettings = 0;

    shots.forEach((line, i) => {
        try {
            const shot = ai33Shot(line);

            if (['shutter', 'iso', 'wb'].some(
                key => !shot.camera?.[key]
            )) incompleteSettings++;
        } catch (error) {
            issues.push('Shot ' + (i + 1) + ': ' + error.message);
        }
    });

    if (incompleteSettings)
        issues.push(
            incompleteSettings +
            ' shot(s) have unspecified shutter, ISO or white balance.'
        );

    return {
        title,
        description,
        shots,
        checks,
        events,
        equipmentNotes,
        diagnostics,
        issues,
        pastEvents,
        incompleteSettings
    };
}


// RC.16: validate recovered content before offering
// an explicitly reviewed import. Never save workspace data.
function ai36ValidateRecovery(source, providerReason = null) {
    const recovery = ai32RecoverStructure(
        source,
        providerReason
    );

    if (recovery.status !== 'recoverable')
        return recovery;

    const reject = (reason, detail) => ({
        ...recovery,
        status: 'blocked',
        reason,
        detail,
        draft: null,
        repairs: []
    });

    try {
        const draft = recovery.draft;
        const sections = new Map();
        let current = '';

        for (const raw of draft.split(/\r?\n/)) {
            const line = raw.trim();

            const marker = line.match(
                /^\[\[(TITLE|DESCRIPTION|SHOTS|SHOTCARDS|CHECKLIST|CALENDAR)\]\]$/i
            );

            if (marker) {
                current = marker[1].toUpperCase();
                sections.set(current, []);
                continue;
            }

            if (/^\[\[END\]\]$/i.test(line)) {
                current = '';
                continue;
            }

            if (current && line)
                sections.get(current).push(line);
        }

        const title = sections.get('TITLE') || [];
        const description = sections.get('DESCRIPTION') || [];
        const shots = sections.get('SHOTCARDS') ||
                      sections.get('SHOTS') || [];
        const checks = sections.get('CHECKLIST') || [];
        const events = sections.get('CALENDAR') || [];

        if (sections.has('TITLE') && (
            title.length !== 1 ||
            !title[0].trim() ||
            title[0].length > 200
        )) {
            return reject(
                'invalid_title',
                'Review the project title.'
            );
        }

        if (description.join(' ').length > 3000) {
            return reject(
                'invalid_description',
                'Project notes exceed the supported limit.'
            );
        }

        if (
            shots.length > 60 ||
            checks.length > 60 ||
            events.length > 60
        ) {
            return reject(
                'section_limit',
                'A section exceeds the 60-item limit.'
            );
        }

        if (!shots.length && !checks.length && !events.length) {
            return reject(
                'no_importable_content',
                'No shots, checklist items or events found.'
            );
        }

        for (const [i, row] of shots.entries()) {
            try {
                // Structured camera rows retain all 24 columns,
                // including optional empty values.
                if (
                    sections.has('SHOTCARDS') &&
                    row.split('|').length !== 24
                ) {
                    throw Error(
                        'Expected 24 camera shot columns.'
                    );
                }

                ai33Shot(row);
            } catch (error) {
                return reject(
                    'invalid_shot',
                    'Shot ' + (i + 1) + ': ' + error.message
                );
            }
        }

        for (const [i, row] of checks.entries()) {
            const text = row.replace(
                /^(?:[-*](?:\s+|$))?(?:\[[ xX]\](?:\s+|$))?/,
                ''
            ).trim();

            if (!text || text.length > 500) {
                return reject(
                    'invalid_checklist',
                    'Review checklist item ' + (i + 1) + '.'
                );
            }
        }

        for (const [i, row] of events.entries()) {
            try {
                const fields = row.split('|').map(
                    value => value.trim()
                );

                if (
                    fields.length !== 4 ||
                    !fields[2]
                ) {
                    throw Error(
                        'Expected four fields and a title.'
                    );
                }

                ai34Event(row, i);
            } catch (error) {
                return reject(
                    'invalid_calendar',
                    'Calendar item ' + (i + 1) +
                    ': ' + error.message
                );
            }
        }

        const parsed = ai36PlanDraft(draft);

        if (
            parsed.shots.length !== shots.length ||
            parsed.checks.length !== checks.length ||
            parsed.events.length !== events.length
        ) {
            return reject(
                'extraction_mismatch',
                'Extracted item counts differ from the source.'
            );
        }

        return {
            ...recovery,
            counts: {
                shots: shots.length,
                checks: checks.length,
                events: events.length
            }
        };

    } catch (error) {
        return reject(
            'content_validation_failed',
            'Recovered content could not be validated.'
        );
    }
}

// RC.16: recovery is an explicit, local review action.
function ai36CurrentRecovery() {
    const turn = aiHistory.at(-1);

    if (
        aiBusy ||
        !turn ||
        !aiLast ||
        turn.answer !== aiLast
    ) {
        return null;
    }

    if (!ai32Incomplete(turn.answer))
        return null;

    const result = ai36ValidateRecovery(
        turn.answer,
        turn.incompleteReason || null
    );

    if (result.status !== 'recoverable')
        return null;

    const chat = ai32Current();

    return {
        ...result,
        identity: JSON.stringify([
            aiProjectScope,
            ai32Id,
            ai32Unsaved,
            aiHistory.length,
            turn.question,
            turn.date || '',
            turn.incompleteReason || '',
            chat ? JSON.stringify(chat) : ''
        ])
    };
}

function ai36RecoveryActionMarkup() {
    const result = ai36CurrentRecovery();

    if (!result)
        return '';

    const counts = result.counts;

    return `<div class="notice">
        <p><strong>Recoverable formatting issue</strong></p>
        <p class="small-text">
            ${result.repairs.length} missing section closures
            can be recovered locally.
            Original response preserved.
        </p>
        <p class="small-text">
            ${counts.shots} shots ·
            ${counts.checks} checklist items ·
            ${counts.events} calendar events
        </p>
        <button type="button"
            class="btn primary"
            id="ai36-review-recovery">
            Review recovered plan
        </button>
        <p class="muted small-text">
            No additional AI request.
            Review all content before saving.
        </p>
    </div>`;
}

function ai36ReviewRecovery() {
    if (aiBusy || saving)
        return;

    const result = ai36CurrentRecovery();

    if (!result) {
        toast(
            'Recovery is unavailable for this response.',
            true
        );
        return;
    }

    ai33Draft(aiLast, true);
}

function ai36RecoverySummary(recovery) {
    if (!recovery)
        return '';

    return `<section class="panel"
        aria-label="Recovered response details">
        <h3>Recovered production draft</h3>
        <p>
            ${recovery.repairs.length} missing section closures
            restored. No creative content added or removed
            during structural recovery.
        </p>
        <details>
            <summary>Formatting corrections</summary>
            <ul>
                ${recovery.repairs.map(item =>
                    '<li>' + esc(item.section) +
                    ' closed before original line ' +
                    esc(String(item.beforeLine)) +
                    '</li>'
                ).join('')}
            </ul>
        </details>
        <p class="muted small-text">
            The original conversation is unchanged.
            Recovery does not guarantee that every
            requested production item was generated.
            Review all fields before saving.
        </p>
    </section>`;
}

function ai36DiagnosticMarkup(draft) {
    const rows = draft.diagnostics.map(item => {
        const label = item.field === 'Equipment information'
            ? 'Markdown equipment rows'
            : item.field;

        return '<li><strong>' + esc(label) +
            ':</strong> ' + esc(String(item.count)) +
            ' — ' + esc(item.origin) + '</li>';
    }).join('');

    const warnings = draft.issues.length
        ? '<div class="ai36-import-warnings">' +
          '<h3>Review required</h3><ul>' +
          draft.issues.map(issue =>
              '<li>' + esc(issue) + '</li>'
          ).join('') +
          '</ul></div>'
        : '';

    const equipment = draft.equipmentNotes.length
        ? '<details class="ai36-equipment-notes">' +
          '<summary>Original equipment assignments (' +
          esc(String(draft.equipmentNotes.length)) +
          ')</summary>' +
          '<p class="muted small-text">' +
          'Reference information from the original response. ' +
          'Accessories are not automatically assigned to camera fields.' +
          '</p><ul>' +
          draft.equipmentNotes.map(item =>
              '<li><strong>' + esc(item.scene) +
              ':</strong> ' + esc(item.equipment) +
              '</li>'
          ).join('') +
          '</ul></details>'
        : '';

    return '<section class="panel ai36-import-diagnostics" ' +
        'aria-label="Production plan extraction summary">' +
        '<h3>Import summary</h3>' +
        '<p class="muted small-text">' +
        'Recovered locally from the source response. ' +
        'Counts describe the initial draft. ' +
        'Review and edit all fields before saving.' +
        '</p>' +
        '<ul>' + rows + '</ul>' +
        warnings + equipment +
        '<p class="muted small-text">' +
        'No additional AI request. Nothing is saved until approved.' +
        '</p></section>';
}

function ai33Draft(source=aiLast,recover=false){
    if(aiBusy)return;

    const originalSource=source;
    let recovery=null;

    if(recover){
        recovery=ai36CurrentRecovery();

        if(!recovery||recovery.original!==originalSource){
            toast('Recovery is unavailable for this response.',true);
            return;
        }

        source=recovery.draft;
    }

    if(ai32Incomplete(source)){
        toast(ai32ImportWarning(),true);
        return;
    }

    const linked=aiProjectApprovalScope(originalSource);
    const associationCandidate=aiAssociationCandidate(
        originalSource,recover||arguments.length===0
    );
    if(linked&&state.projects.some(
        p=>p.id===linked&&p.archived===true
    )){
        toast('Restore the linked project before approving production tasks.',true);
        return;
    }
    if(linked&&!state.projects.some(p=>p.id===linked)){
        toast('The linked project no longer exists.',true);
        return;
    }
    const draft=ai36PlanDraft(source);
    const metadata=source.trim()
        ? ai36ProjectMetadata(
            source,productionTypes,types
        )
        : {
            productionType:'',
            format:'',
            date:'',
            issues:[]
        };

    const metadataSummary=source.trim()
        ? `<div class="notice">
            <strong>Project metadata</strong>
            <p class="small-text">
                Production type:
                ${esc(metadata.productionType||'Not detected')}
                · Format:
                ${esc(metadata.format||'Not detected')}
                · Publish date:
                ${esc(metadata.date||'Not specified')}
            </p>
            ${metadata.issues.map(issue=>
                '<p class="small-text">'+esc(issue)+'</p>'
            ).join('')}
            <p class="muted small-text">
                Confirm the metadata for a new project.
                Existing project metadata is preserved.
            </p>
        </div>`
        : '';

    const {shots,checks,events,title,description:desc}=draft;openModal('Review production plan',`<p class="muted">Create a new project, add tasks to an existing one, or add calendar events only. Review every line before saving. Nothing is sent to OpenAI.</p><div class="form-field"><label>Destination</label><select name="destination">${aiProjectApprovalOptions(linked,true)}</select></div>${aiAssociationControls(associationCandidate)}${recovery?ai36RecoverySummary(recovery):''}${metadataSummary}${ai36DiagnosticMarkup(draft)}${field('New project title','title',title)}${selectField('New project production type','productionType',['',...productionTypes],metadata.productionType)}${selectField('New project format','type',['',...types],metadata.format)}${field('New project target publish date (optional)','date',metadata.date,'date')}${field('New project notes','description',desc,'textarea')}<p class="muted small-text">For an existing project, title, production type, format, publish date and notes above are ignored. Plain descriptions and legacy 8-column shots are accepted. Expanded shots use the order below; leave unknown values blank. All values are recommendations, not measured exposure.</p>${field('Shots: '+ai35Order,'shots',shots.join('\n'),'textarea').replace('maxlength="10000"','maxlength="120000"')}${field('Checklist (one item per line)','checklist',checks.join('\n'),'textarea')}<p class="muted small-text">Calendar rows: YYYY-MM-DD | Filming, Editing, Publishing, Planning, Rest / Recovery or Other | title | notes. Common AI categories are normalized; check the dates, titles and categories before saving. No dates are guessed.</p>${field('Calendar events (optional)','events',events.join('\n'),'textarea')}<button type="button" class="btn ghost small" id="ai34-normalize">Normalize calendar rows</button>`,async f=>{try{const dest=f.destination;
    if(recovery){
        const current=ai36CurrentRecovery();

        if(
            !current||
            current.original!==originalSource||
            current.draft!==recovery.draft||
            current.identity!==recovery.identity
        ){
            throw Error(
                'The conversation changed. Reopen recovery review.'
            );
        }
    }

    if(!dest)throw Error('Select a destination before saving.');
    if(linked&&dest!==linked)
        throw Error('Choose the linked project.');if(!['new','calendar'].includes(dest)&&!state.projects.some(p=>p.id===dest&&p.archived!==true))throw Error('Project is unavailable or archived.');if(dest==='new'&&(!f.title.trim()||!productionTypes.includes(f.productionType)||!types.includes(f.type)||f.date&&!ai33Date(f.date)))throw Error('Enter a valid project title, production type, format and optional date.');const shots=dest==='calendar'?[]:ai33Lines(f.shots).map(ai33Shot),checks=dest==='calendar'?[]:ai33Lines(f.checklist),events=ai33Lines(f.events).map(ai33Event);const canonical=events.map(e=>[e.date,e.type,e.title,e.notes].join(' | ')).join('\n');if(ai33Lines(f.events).join('\n')!==ai33Lines(canonical).join('\n')){$('#modal-fields [name=events]').value=canonical;ai34ModalMessage('Calendar rows normalized. Review the changes, then click Save again.',false);return false;}if(shots.length>60||checks.length>60||events.length>60||checks.some(x=>x.length>500))throw Error('Limit each section to 60 items and checklist lines to 500 characters.');if(dest!=='new'&&!shots.length&&!checks.length&&!events.length)throw Error('Add at least one item.');const projectId=dest==='new'?uid():dest;const association=aiAssociationIntent(associationCandidate,f.associate,projectId);const name=dest==='new'?f.title.trim():state.projects.find(p=>p.id===dest)?.title||'Calendar';if(!confirm(`Save ${dest==='new'?'new project '+name:name} with up to ${shots.length} shots, ${checks.length} checklist items and ${events.length} calendar events? Exact duplicate tasks/events will be skipped.${association?'\nAlso associate conversation: '+associationCandidate.title+'?':''}`))return false;const ok=await update(s=>{if(dest==='new')s.projects.push({id:projectId,title:name,type:f.type,productionType:f.productionType,status:'Planning',date:f.date,description:f.description,shots:[],checklist:[]});const p=s.projects.find(p=>p.id===projectId);if(p){for(const t of shots){if(!p.shots.some(x=>x.text.trim().toLowerCase()===t.text.toLowerCase()))p.shots.push({...t,id:uid(),done:false});}for(const text of checks){if(!p.checklist.some(x=>x.text.trim().toLowerCase()===text.toLowerCase()))p.checklist.push({id:uid(),text,done:false});}}for(const ev of events){
  const linkedId=dest==='calendar'?'':projectId;
  const duplicate=s.events.some(x=>
    (x.projectId||'')===linkedId&&
    ['title','date','type','notes'].every(k=>x[k]===ev[k])
  );
  if(!duplicate){
    const item={...ev,id:uid()};
    if(linkedId)item.projectId=linkedId;
    s.events.push(item);
  }
}
    aiAssociationApply(s,association);
    },'Production plan saved.',null,association,()=>{
        if(association)aiAssociationOpen(association);
        else go(dest==='calendar'?'calendar':'project/'+projectId);
    });
    if(ok&&association)aiAssociationOpen(association);
    else if(ok)go(dest==='calendar'?'calendar':'project/'+projectId);
    return ok;}catch(e){toast(e.message,true);return false;}});
    if(associationCandidate)aiAssociationBind(
        $('#modal-fields [name=destination]')
    );
}
function ai33ShotDetails(t){if(!t.camera)return '';return `<span class="ai33-shot-settings">${ai33Fields.filter(([k])=>t.camera[k]).map(([k,label])=>`<span><b>${esc(label)}:</b> ${esc(t.camera[k])}</span>`).join('')}</span>`;}
function ai33EditShot(p,t){openModal('Edit shot',field('Shot description','text',t.text,'text',true)+ai35PresetTools('ai35-project',p.shots[p.shots.findIndex(x=>x.id===t.id)-1])+'<div class="unbound-shot-grid">'+ai33GroupedFields(t.camera)+'</div>',f=>{if(!f.text.trim()||ai33Fields.some(([k])=>f[k].length>250)){toast('Enter a description; settings must be at most 250 characters each.',true);return false;}return update(s=>{const x=s.projects.find(z=>z.id===p.id).shots.find(z=>z.id===t.id);x.text=f.text.trim();x.camera=Object.fromEntries(ai33Fields.map(([k])=>[k,f[k].trim()]));},'Shot updated.');});ai35BindPreset('ai35-project','',p.shots[p.shots.findIndex(x=>x.id===t.id)-1]);}
function ai33Print(id){if(!state.projects.some(p=>p.id===id))return;window.open('/worksheet34.html#'+encodeURIComponent(id),'_blank','noopener');}
document.addEventListener('change',e=>{if(e.target.id==='ai33-workload')ai33Level=e.target.value;});
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||!loaded||saving)return;if(b.id==='ai33-plan')ai33Draft();if(b.id==='ai36-review-recovery')ai36ReviewRecovery();if(b.id==='ai33-empty')ai33Draft('');if(b.dataset.ai33Print)ai33Print(b.dataset.ai33Print);});

// V3.1.4 production usability
let ai34Filter='All',ai34Expanded=false;
const ai34Categories=['All',...['Filming','Editing','Publishing','Planning','Rest / Recovery','Other']];
function ai34Category(e){if(e.project)return 'Publishing';if(e.session)return 'Filming';return ai34Categories.includes(e.type)&&e.type!=='All'?e.type:'Other';}
function ai34Color(e){return {'Filming':'film','Editing':'edit','Publishing':'publish','Planning':'plan','Rest / Recovery':'rest','Other':'other-kind'}[ai34Category(e)];}
function ai34CalendarTools(){return `<div class="toolbar ai34-toolbar"><button type="button" class="btn primary" data-action="new-event">+ Add event</button><label for="ai34-filter">Show</label><select id="ai34-filter">${options(ai34Categories,ai34Filter)}</select><button type="button" class="btn ghost small" id="ai34-calendar-bulk">Manage events</button></div><p class="muted small-text calendar-create-hint">Select a date number to add an event for that day.</p><div class="ai34-legend">${ai34Categories.slice(1).map(t=>`<span class="ai34-chip ${ai34Color({type:t,title:''})}">${esc(t)}</span>`).join('')}</div>`;}
function ai34Event(line,i=0){const parts=line.split('|').map(x=>x.trim());const fail=msg=>{throw Error(`Calendar row ${i+1}: ${msg}`);};if(parts.length<2||parts.length>4||!ai33Date(parts[0]))fail('Use a real date (YYYY-MM-DD) and 2–4 pipe-separated fields.');const [date,raw,third='',fourth='']=parts;if(!raw)fail('Enter an event type.');const k=raw.toLowerCase();let type=eventTypes.find(t=>t.toLowerCase()===k),title=third,notes=fourth;if(!type){if(/^(rest|recovery)(\s*[/&-]\s*(rest|recovery))?(\s+day)?$/.test(k)){type='Rest / Recovery';title=third||'Rest day';}else if(/re.?shoot|film|shoot|capture/.test(k)){type='Filming';title=raw;notes=[third,fourth].filter(Boolean).join(' — ');}else if(/edit|grading|review|post.production/.test(k)){type='Editing';title=raw;notes=[third,fourth].filter(Boolean).join(' — ');}else if(/upload|publish|release/.test(k)){type='Publishing';title=raw;notes=[third,fourth].filter(Boolean).join(' — ');}else if(/prep|plan|script|research/.test(k)){type='Planning';title=raw;notes=[third,fourth].filter(Boolean).join(' — ');}else{type='Other';title=raw;notes=[third,fourth].filter(Boolean).join(' — ');}}if(type==='Rest / Recovery'&&!title)title='Rest day';if(!title||title.length>200||notes.length>1000)fail('Title required (max 200 characters); notes max 1000.');return {date,type,title,notes};}
function ai34Normalize(){const input=$('#modal-fields [name="events"]');if(!input)return;try{input.value=ai33Lines(input.value).map(ai34Event).map(e=>[e.date,e.type,e.title,e.notes].join(' | ')).join('\n');ai34ModalMessage('Calendar rows normalized. Review the dates and categories before saving.',false);}catch(e){ai34ModalMessage(e.message,true);}}
function ai34ModalMessage(msg,error=true){const e=$('#ai34-modal-error');if(!e)return;e.textContent=msg;e.className=error?'ai34-message error':'ai34-message';e.hidden=!msg;}
function ai34BulkCalendar(){const prefix=`${month.getFullYear()}-${String(month.getMonth()+1).padStart(2,'0')}`;const rows=state.events.filter(e=>!calendarEntryArchived(e)&&e.date.startsWith(prefix)&&(ai34Filter==='All'||ai34Category(e)===ai34Filter)).sort((a,b)=>a.date.localeCompare(b.date));if(!rows.length){toast('No matching editable events this month.');return;}openModal('Manage calendar events',`<p class="muted">Only editable events in the displayed month and filter are listed. Archived project history is excluded. Project publish dates and filming sessions are not affected.</p><div class="toolbar"><button type="button" class="btn ghost small" id="ai34-all">Select all</button><button type="button" class="btn ghost small" id="ai34-none">Deselect all</button><span id="ai34-count" role="status"></span></div><div class="ai34-bulk-list">${rows.map((e,i)=>`<div class="task"><input type="checkbox" id="ai34-event-${i}" value="${esc(e.id)}" name="ai34-event"><label for="ai34-event-${i}">${esc(e.date)} · ${esc(e.title)}<small class="muted"> · ${esc(ai34Category(e))}</small></label></div>`).join('')}</div><p class="muted">Save will delete the selected events after confirmation.</p>`,async()=>{const ids=new Set(boxes().filter(b=>b.checked).map(b=>b.value));if(!ids.size){ai34ModalMessage('Select at least one event.');return false;}if(state.events.some(e=>ids.has(e.id)&&calendarEntryArchived(e))){
        ai34ModalMessage('A selected event now belongs to an archived project. Reopen the event manager.',true);
        return false;
    }
    if(!confirm(`Delete ${ids.size} selected calendar events?`))return false;return update(s=>s.events=s.events.filter(e=>!ids.has(e.id)),'Selected calendar events deleted.');});const boxes=()=>[...document.querySelectorAll('#modal-fields [name="ai34-event"]')];const count=()=>{$('#ai34-count').textContent=`${boxes().filter(b=>b.checked).length} / ${boxes().length} selected`;};$('#ai34-all').onclick=()=>{boxes().forEach(b=>b.checked=true);count();};$('#ai34-none').onclick=()=>{boxes().forEach(b=>b.checked=false);count();};boxes().forEach(b=>b.onchange=count);count();}
function ai34Seconds(s){const m=String(s||'').trim().match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)$/i);if(m)return Number(m[1]);const n=String(s||'').trim().match(/^(\d+):([0-5]\d)$/);return n?Number(n[1])*60+Number(n[2]):null;}
function ai34Duration(p){const a=p.shots.map(t=>ai34Seconds(t.camera?.duration));const sum=Math.round(a.reduce((s,n)=>s+(n??0),0));return a.some(n=>n!==null)?`${Math.floor(sum/60)}:${String(sum%60).padStart(2,'0')} known clip duration · ${a.filter(n=>n===null).length} unspecified`:'Clip durations not specified';}
function ai34ShotTools(p){return `<div class="ai34-shot-tools"><button type="button" class="btn ghost small" id="ai34-expand">${ai34Expanded?'Compact view':'Expanded view'}</button><button type="button" class="btn primary small" data-ai34-film="${esc(p.id)}">Filming mode</button><span class="muted small-text">${esc(ai34Duration(p))}</span></div>`;}
function ai34MoveButtons(p,t,i){return `<span class="ai34-move"><button type="button" class="icon-btn" data-ai34-move="up" data-p="${esc(p.id)}" data-t="${esc(t.id)}" aria-label="Move shot up" ${i===0?'disabled':''}>↑</button><button type="button" class="icon-btn" data-ai34-move="down" data-p="${esc(p.id)}" data-t="${esc(t.id)}" aria-label="Move shot down" ${i===p.shots.length-1?'disabled':''}>↓</button></span>`;}
// V3.1.4 filming-mode edit hotfix
// V3.1.4 filming-mode edit hotfix
function ai34Film(id){
 const p=state.projects.find(x=>x.id===id);
 if(!p?.shots.length){toast('Add a shot first.');return;}
 let current=p.shots.findIndex(t=>!t.done);if(current<0)current=0;
 openModal('Filming mode','<div id="ai34-film-body"></div>',()=>false);
 const modal=$('#modal'),body=$('#ai34-film-body');modal.classList.add('ai34-film');
 const active=()=>modal.open&&$('#ai34-film-body')===body;
 function getShot(){const q=state.projects.find(x=>x.id===id);if(!q?.shots.length){if(active())modal.close();return null;}current=Math.max(0,Math.min(current,q.shots.length-1));return {q,t:q.shots[current]};}
 function show(){
  if(!active())return;const result=getShot();if(!result)return;const {q,t}=result;
  ai34ModalMessage('',false);
  body.innerHTML=`<p class="muted">${esc(q.title)} · ${q.shots.filter(x=>x.done).length}/${q.shots.length} complete</p><div class="ai34-film-title"><span class="eyebrow">SHOT ${current+1} / ${q.shots.length}</span><h2>${esc(t.text)}</h2></div>${ai33ShotDetails(t)||'<p class="muted">No camera settings saved.</p>'}<button type="button" class="btn ghost ai34-edit-shot" id="ai34-edit-shot">Edit shot / camera settings</button><div class="ai34-film-actions"><button type="button" class="btn ghost" id="ai34-prev" ${current===0?'disabled':''}>Previous</button><button type="button" class="btn ghost" id="ai34-next" ${current===q.shots.length-1?'disabled':''}>Next</button><button type="button" class="btn primary" id="ai34-complete">${t.done?'Mark incomplete':'Mark complete'}</button></div><p class="muted small-text">Completion saves to the project. Rest whenever needed.</p>`;
  $('#ai34-edit-shot').onclick=()=>{if(!saving)edit(t.id);};
  $('#ai34-prev').onclick=()=>{if(!saving){current--;show();}};
  $('#ai34-next').onclick=()=>{if(!saving){current++;show();}};
  $('#ai34-complete').onclick=async()=>{
   if(saving)return;const b=$('#ai34-complete');b.disabled=true;
   try{if(await update(s=>{const target=s.projects.find(x=>x.id===id)?.shots.find(x=>x.id===t.id);if(target)target.done=!t.done;},'Shot updated.')){if(!t.done&&current<q.shots.length-1)current++;if(active())show();}}
   finally{b.disabled=false;}
  };
 }
 function edit(shotId){
  if(!active())return;const result=getShot();if(!result)return;const {q,t}=result;if(t.id!==shotId)return;
  ai34ModalMessage('',false);
  body.innerHTML=`<div class="ai34-film-title"><span class="eyebrow">EDIT SHOT ${current+1} / ${q.shots.length}</span><h2>Edit shot</h2></div><p class="muted">Changes save to this project. Completion status and shot order stay the same.</p><div class="ai34-film-edit-fields">${field('Shot description','ai34-edit-text',t.text,'textarea',true)}${ai35PresetTools('ai35-film',q.shots[current-1])}${ai33GroupedFields(t.camera,'ai34-edit-')}</div><div class="ai34-film-edit-error ai34-message error" id="ai34-edit-error" role="alert" hidden></div><div class="ai34-film-actions ai34-film-edit-actions"><button type="button" class="btn ghost" id="ai34-edit-cancel">Discard edits / back to shot</button><button type="button" class="btn primary" id="ai34-edit-save">Save shot</button></div>`;
  ai35BindPreset('ai35-film','ai34-edit-',q.shots[current-1]);
  const text=$('#f-ai34-edit-text');text.maxLength=500;
  for(const [k] of ai33Fields)$('#f-ai34-edit-'+k).maxLength=250;
  const error=msg=>{const e=$('#ai34-edit-error');if(e){e.textContent=msg;e.hidden=!msg;}};
  $('#ai34-edit-cancel').onclick=()=>{if(!saving)show();};
  $('#ai34-edit-save').onclick=async()=>{
   if(saving||!active())return;error('');ai34ModalMessage('',false);
   const desc=text.value.trim();const camera=Object.fromEntries(ai33Fields.map(([k])=>[k,$('#f-ai34-edit-'+k).value.trim()]));
   if(!desc||desc.length>500||Object.values(camera).some(v=>v.length>250)){error('Enter a shot description (1–500 characters). Camera settings must be 250 characters or fewer.');return;}
   if(!state.projects.find(x=>x.id===id)?.shots.some(x=>x.id===shotId)){error('This shot is no longer available. Reopen filming mode.');return;}
   const controls=[...body.querySelectorAll('input,textarea,button')];controls.forEach(el=>el.disabled=true);
   try{
    const ok=await update(s=>{const x=s.projects.find(z=>z.id===id).shots.find(z=>z.id===shotId);x.text=desc;x.camera={...(x.camera||{}),...camera};},'Shot changes saved.');
    if(!active())return;
    if(ok){show();}else{error('Changes were not saved. Your edits are still here. Check the connection or server error and try again.');}
   }finally{controls.forEach(el=>el.disabled=false);}
  };
  text.focus();
 }
 show();
}

document.addEventListener('change',e=>{if(e.target.id==='ai34-filter'){ai34Filter=e.target.value;render();}});
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||!loaded||saving)return;if(b.id==='ai34-calendar-bulk')ai34BulkCalendar();if(b.id==='ai34-normalize')ai34Normalize();if(b.id==='ai34-expand'){ai34Expanded=!ai34Expanded;render();}if(b.dataset.ai34Film)ai34Film(b.dataset.ai34Film);if(b.dataset.ai34Move){const p=state.projects.find(x=>x.id===b.dataset.p);const i=p?.shots.findIndex(x=>x.id===b.dataset.t)??-1;const j=i+(b.dataset.ai34Move==='up'?-1:1);if(i<0||j<0||j>=p.shots.length)return;await update(s=>{const a=s.projects.find(x=>x.id===p.id).shots;[a[i],a[j]]=[a[j],a[i]];},'Shot order saved.');}});


// V3.1.5 structured camera imports
const ai35Order='description | focal length | fps | shutter | aperture | lighting | movement | duration | camera body | lens | resolution | ISO | white balance | color profile | focus | stabilization | orientation | preset | exposure compensation | ND / VND filter | mist filter | LUT | audio | CPL filter';
const ai35Technical=ai33Fields.map(([k])=>k).filter(k=>!['lighting','movement','duration'].includes(k));
// WF-003 — Shared library-to-shot camera settings mapping.
function cameraPresetSettings(preset){
    if(!preset || typeof preset !== 'object'){
        return {};
    }

    const values = {
        ...preset,
        body: preset.camera,
        preset: preset.name
    };

    return Object.fromEntries(
        ai35Technical
            .filter(key =>
                typeof values[key] === 'string' &&
                values[key].trim()
            )
            .map(key => [
                key,
                values[key].slice(0,250)
            ])
    );
}

function projectPresetSnapshot(preset){
    if(
        !preset ||
        typeof preset.id !== 'string' ||
        !preset.id.trim() ||
        preset.id.length > 200
    ){
        return null;
    }

    const settings = cameraPresetSettings(preset);

    // Only fields supported by the current preset library.
    const keys = [
        'focal','fps','shutter','aperture',
        'body','lens','resolution','iso','wb',
        'profile','focus','stabilization',
        'orientation','preset','nd',
        'mist','lut','audio','cpl'
    ];

    const snapshot = Object.fromEntries(
        keys
            .filter(key => settings[key]?.trim())
            .map(key => [
                key,
                settings[key].trim()
            ])
    );

    if(!snapshot.preset || !snapshot.body){
        return null;
    }

    return {
        presetId: preset.id,
        settings: snapshot
    };
}

// WF-004 — Non-destructive bulk camera preset planning.
function bulkCameraPresetPlan(project,ids,preset,mode){
    if(
        !project ||
        projectIsArchived(project) ||
        !Array.isArray(project.shots) ||
        !Array.isArray(ids) ||
        !ids.length ||
        !['fill','replace'].includes(mode)
    ){
        return {ok:false,error:'Choose valid shots and an application method.'};
    }

    const snapshot=projectPresetSnapshot(preset);

    if(!snapshot){
        return {ok:false,error:'Choose a valid camera preset.'};
    }

    const selected=new Set(ids);
    const shots=project.shots.filter(
        shot=>selected.has(shot.id)
    );

    if(shots.length!==selected.size){
        return {
            ok:false,
            error:'Shot selection changed. Reopen bulk management.'
        };
    }

    const entries=shots.map(shot=>{
        const camera=shot.camera||{};
        const changes=[];

        for(const [key,value] of Object.entries(snapshot.settings)){
            const previous=camera[key]||'';

            if(mode==='fill'&&previous.trim()){
                continue;
            }

            if(previous===value){
                continue;
            }

            changes.push({
                key,
                before:previous,
                after:value
            });
        }

        return {
            id:shot.id,
            text:shot.text,
            changes
        };
    });

    return {
        ok:true,
        projectId:project.id,
        presetId:snapshot.presetId,
        presetName:snapshot.settings.preset,
        mode,
        entries,
        selectedCount:entries.length,
        affectedCount:entries.filter(
            entry=>entry.changes.length
        ).length,
        changeCount:entries.reduce(
            (sum,entry)=>sum+entry.changes.length,0
        )
    };
}

function bulkCameraPresetApply(project,plan){
    if(
        !plan?.ok ||
        !project ||
        projectIsArchived(project) ||
        project.id!==plan.projectId ||
        !Array.isArray(project.shots) ||
        !plan.changeCount
    ){
        return false;
    }

    const entries=new Map(
        plan.entries.map(entry=>[entry.id,entry])
    );

    // Verify the entire plan before changing any shot.
    for(const entry of entries.values()){
        const shot=project.shots.find(
            item=>item.id===entry.id
        );

        if(!shot||shot.text!==entry.text){
            return false;
        }

        for(const change of entry.changes){
            if((shot.camera?.[change.key]||'')!==change.before){
                return false;
            }
        }
    }

    // Only modify fields explicitly included in the plan.
    for(const shot of project.shots){
        const entry=entries.get(shot.id);

        if(!entry?.changes.length){
            continue;
        }

        shot.camera={...(shot.camera||{})};

        for(const change of entry.changes){
            shot.camera[change.key]=change.after;
        }
    }

    return true;
}

// WF-004 — Render the exact proposed settings changes.
function bulkCameraPresetPreview(plan){
    if(!plan?.ok){
        return `<p class="muted">${
            esc(plan?.error||'Choose shots and a camera preset.')
        }</p>`;
    }

    const labels=Object.fromEntries(ai33Fields);

    const method=plan.mode==='fill'
        ?'Fill missing settings only'
        :'Replace matching technical settings';

    return `<section class="panel">
        <h3>Preview changes</h3>

        <p>${esc(plan.presetName)}</p>

        <p class="muted small-text">${esc(method)}</p>

        <p>
            <strong>${plan.affectedCount}</strong>
            of ${plan.selectedCount} selected shots affected
            · ${plan.changeCount} setting changes
        </p>

        ${plan.mode==='replace'&&plan.changeCount
            ?`<p class="notice">
                Existing matching technical settings may
                be replaced. Review every change before applying.
            </p>`:''}

        <div class="bulk-preset-preview-list">
            ${plan.entries.map(entry=>`
                <details ${entry.changes.length?'open':''}>
                    <summary>
                        ${esc(entry.text)}
                        · ${entry.changes.length} changes
                    </summary>

                    ${entry.changes.length
                        ?`<dl class="bulk-preset-fields">
                            ${entry.changes.map(change=>`
                                <div>
                                    <dt>${
                                        esc(labels[change.key]||change.key)
                                    }</dt>
                                    <dd class="bulk-preset-comparison">
                                        <div class="bulk-preset-value">
                                            <span class="bulk-preset-value-label">Before</span>
                                            <span>${
                                                esc(change.before.trim()
                                                    ?change.before
                                                    :'Not set')
                                            }</span>
                                        </div>
                                        <span class="bulk-preset-arrow"
                                              aria-hidden="true">→</span>
                                        <div class="bulk-preset-value">
                                            <span class="bulk-preset-value-label">After</span>
                                            <strong>${
                                                esc(change.after)
                                            }</strong>
                                        </div>
                                    </dd>
                                </div>
                            `).join('')}
                        </dl>`
                        :'<p class="muted">No changes needed.</p>'
                    }
                </details>
            `).join('')}
        </div>

        <p class="muted small-text">
            Shot descriptions, lighting, movement, duration,
            completion status and ordering remain unchanged.
        </p>

        ${!plan.changeCount
            ?'<p class="muted">Nothing needs to be updated.</p>'
            :''
        }
    </section>`;
}

function ai35Serialize(t){if(!t.camera)return t.text.replace(/\|/g,' / ');return [t.text,...ai33Fields.map(([k])=>t.camera[k]||'')].map(x=>String(x).replace(/\|/g,' / ').replace(/[\r\n]+/g,' ')).join(' | ');}
function ai35Marked(source){const cards=ai33Block(source,'SHOTCARDS');if(cards.length)return cards;return ai35Table(source);}
function ai35Table(source,onRow=null){const lines=ai31Lines(source),out=[];let shotSection=false;
 const names={shot:'text',description:'text','shot description':'text','shot name':'text',subject:'text','focal length':'focal',focal:'focal','frame rate':'fps',fps:'fps','shutter speed':'shutter',shutter:'shutter',aperture:'aperture','lighting setup':'lighting',lighting:'lighting','camera movement':'movement',movement:'movement','clip duration':'duration',duration:'duration','notes / duration':'duration','camera body':'body',camera:'body',lens:'lens',resolution:'resolution',iso:'iso','white balance':'wb',wb:'wb','color profile':'profile','colour profile':'profile','focus mode':'focus',focus:'focus','af mode':'focus',stabilization:'stabilization',orientation:'orientation','recording orientation':'orientation',preset:'preset','camera preset':'preset','exposure compensation':'exposure','nd filter':'nd',nd:'nd','vnd':'nd','vnd filter':'nd','nd / vnd filter':'nd','mist filter':'mist',mist:'mist','lut':'lut','lookup table':'lut','audio':'audio','audio settings':'audio','audio setup':'audio','cpl':'cpl','cpl filter':'cpl','circular polarizer':'cpl','circular polarizing filter':'cpl','polarizing filter':'cpl'};
 for(let i=0;i<lines.length-1;i++){const l=lines[i].trim();if(/^#{1,6}\s|^\*\*[^*]+\*\*:?$/.test(l)){shotSection=/shot list|shot cards|cinematic shots/i.test(l);}
  if(!l.includes('|')||!ai31Separator(lines[i+1]))continue;const headers=ai31Cells(l).map(x=>names[x.toLowerCase().replace(/\*\*/g,'').trim()]||'');if(!headers.includes('focal')&&!headers.includes('fps')&&!headers.includes('shutter'))continue;
  let j=i+2;for(;j<lines.length&&lines[j].trim().startsWith('|');j++){const cells=ai31Cells(lines[j]);if(cells.length!==headers.length)break;const t={text:'',camera:{}};headers.forEach((k,n)=>{if(!k)return;const v=cells[n].replace(/\*\*/g,'').trim();if(k==='text'&&!/^\d+$/.test(v))t.text=v;else if(k!=='text')t.camera[k]=v;});if(!t.text)t.text=t.camera.movement||'';if(!t.text&&shotSection)t.text='Shot '+(out.length+1);if(t.text&&Object.values(t.camera).some(Boolean)){if(onRow)onRow(t,cells,ai31Cells(l));out.push(ai35Serialize(t));}}i=j-1;
 }return out;}
function ai35PresetTools(prefix,previous=null){const presets=state.presets||[];return `<div class="ai35-preset-tools"><label for="${prefix}-preset">Apply a saved camera preset</label><select id="${prefix}-preset"><option value="">Choose preset…</option>${presets.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select><button type="button" class="btn ghost small" id="${prefix}-apply">Apply preset</button>${previous?`<button type="button" class="btn ghost small" id="${prefix}-previous">Copy settings from previous shot</button>`:''}<p class="muted small-text">Applies nonempty technical settings to this draft only. Lighting, movement and clip duration stay unchanged.</p></div>`;}
function ai35BindPreset(prefix,inputName,previous=null){const assign=values=>{for(const k of ai35Technical){const el=$('#f-'+inputName+k);if(el&&typeof values[k]==='string'&&values[k].trim())el.value=values[k].slice(0,250);}};const apply=$('#'+prefix+'-apply');if(apply)apply.onclick=()=>{if(saving)return;const p=(state.presets||[]).find(x=>x.id===$('#'+prefix+'-preset').value);if(!p){ai34ModalMessage('Choose a saved camera preset.');return;}if(!confirm('Apply nonempty preset settings to this draft, replacing matching fields?'))return;assign(cameraPresetSettings(p));ai34ModalMessage('Preset applied to draft. Save to keep it.',false);};const prev=$('#'+prefix+'-previous');if(prev)prev.onclick=()=>{if(saving)return;if(!previous?.camera||!ai35Technical.some(k=>previous.camera[k])){ai34ModalMessage('Previous shot has no technical settings.');return;}if(confirm('Copy nonempty technical settings from the previous shot into this draft?')){assign(previous.camera);ai34ModalMessage('Previous settings copied to draft.',false);}};}
function ai35ApprovalRows(source,kind,manual){
    if(ai32Incomplete(source))return [];

    source = ai32NormalizeMarkers(source, true);

    if(kind==='checklist'){

        const checks=ai36StructuredChecklist(source);

        if(checks!==null){
            return checks.map(text=>({text}));
        }
    }

    if(kind==='shots'){
        const marked=ai35Marked(source);
        if(marked.length)return marked.map(line=>{
            try{return ai33Shot(line);}
            catch(e){return {invalid:line,text:''};}
        });
    }

    return ai31Candidates(source,kind,manual)
        .map(text=>({text}));
}
function ai35Row(t,i,kind){return `<div class="ai-ap-row ai35-row"><label class="ai35-select"><input type="checkbox" aria-label="Select item ${i+1}"> Item ${i+1}</label><textarea class="ai35-desc" rows="2" aria-label="Edit description ${i+1}">${esc(t.invalid||t.text)}</textarea>${kind==='shots'?`<details ${t.invalid?'open':''}><summary>${t.invalid?'Invalid structured row — correct before selecting':t.camera?'Edit populated camera settings':'Add camera settings (optional)'}</summary>${t.invalid?'<p class="muted">This row could not be parsed. Edit the description to remove the pipe-separated settings and fill the fields below, or rebuild from a corrected source.</p>':''}<div class="ai35-settings">${ai33Fields.map(([k,l])=>`<label>${esc(l)}<input type="text" maxlength="250" data-ai35-key="${k}" value="${esc(t.camera?.[k]||'')}"></label>`).join('')}</div></details>`:''}</div>`;}
function ai35ReadRow(row,kind){const text=row.querySelector('.ai35-desc').value.trim();if(!text||text.length>500||kind==='shots'&&text.includes('|'))throw Error('Each selected description must be 1–500 characters, without pipe-separated settings. Edit the individual fields instead.');const t={text};if(kind==='shots'){const entries=[...row.querySelectorAll('[data-ai35-key]')].map(el=>[el.dataset.ai35Key,el.value.trim()]);if(entries.some(([,v])=>v.length>250))throw Error('Camera settings must be 250 characters or fewer.');if(entries.some(([,v])=>v))t.camera=Object.fromEntries(entries);}return t;}
