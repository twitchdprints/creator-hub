const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('static/v30.js', 'utf8');
const start = src.indexOf("let aiProjectScope=");
const end = src.indexOf("document.addEventListener('click'", start);

assert(start >= 0 && end > start);

let currentRoute = 'project/p1';
let approved = false;
let renders = 0;

const ctx = vm.createContext({
    state: {
        projects: [
            {id:'p1', title:'Project Alpha'},
            {id:'p2', title:'Project Beta'}
        ],
        ai_chats: [
            {id:'general', title:'General'},
            {id:'alpha-old', projectId:'p1', updated:'2026-12-15'},
            {id:'alpha-new', projectId:'p1', updated:'2026-12-17'},
            {id:'beta', projectId:'p2', updated:'2026-12-16'},
            {id:'archived', projectId:'deleted'}
        ]
    },
    aiBusy:false,
    ai32Unsaved:false,
    ai32Draft:'',
    ai32Search:'',
    ai32Id:'',
    aiQuestion:'',
    aiExperiment:'',
    aiNotes:false,
    aiWorkspace:true,
    ai32Sync:()=>{},
    aiPage:()=>'<form>Shared assistant interface</form>',
    esc:String,
    toast:()=>{},
    confirm:()=>approved,
    render:()=>{renders++;},
    route:()=>currentRoute,
    $:()=>null
});

vm.runInContext(src.slice(start,end),ctx);

const run = code => vm.runInContext(code,ctx);
const ids = () => Array.from(
    run('ai32Chats().map(c=>c.id)')
);

assert.deepEqual(ids(), ['general','archived']);

assert.equal(ctx.aiProjectSwitch('p1'),true);
assert.deepEqual(ids(), ['alpha-old','alpha-new']);
assert.equal(ctx.ai32Id,'alpha-new');
assert.equal(ctx.aiWorkspace,false);

ctx.aiProjectToggle('p1');
assert.equal(run('aiProjectOpen'),true);
assert.equal(ctx.aiProjectView(),true);
assert(ctx.aiProjectPanel('p1').includes('Shared assistant interface'));
assert.equal(ctx.aiProjectPanel('p2'),'');

ctx.aiProjectToggle('p1');
assert.equal(run('aiProjectOpen'),false);
assert.equal(ctx.ai32Id,'alpha-new');

ctx.aiProjectToggle('p1');
assert.equal(ctx.ai32Id,'alpha-new');

ctx.aiBusy=true;
assert.equal(ctx.aiProjectSwitch('p2'),false);
ctx.aiBusy=false;

ctx.ai32Unsaved=true;
assert.equal(ctx.aiProjectSwitch('p2'),false);
assert.equal(ctx.ai32Id,'alpha-new');

approved=true;
assert.equal(ctx.aiProjectSwitch('p2'),true);
assert.deepEqual(ids(),['beta']);
assert.equal(ctx.ai32Id,'beta');

assert.equal(ctx.aiProjectSwitch('missing'),false);
assert.equal(ctx.aiProjectSwitch(''),true);
assert.deepEqual(ids(),['general','archived']);

assert.equal(ctx.state.ai_chats.length,5);
assert(renders>0);

console.log('PASS project assistant UI, conversation isolation, resume, visibility and unsaved response protection');

// Assistant visibility persistence across refreshes.
const storage = new Map();

ctx.sessionStorage = {
    setItem: (k,v) => storage.set(k,v),
    getItem: k => storage.get(k) || null,
    removeItem: k => storage.delete(k)
};

const resetPanel = () => run(`
    aiProjectRestored=false;
    aiProjectOpen=false;
    aiProjectScope='';
    ai32Id='';
`);

ctx.aiProjectToggle('p1');

assert.equal(
    storage.get('unbound.assistant.open'),
    'p1'
);

resetPanel();
ctx.aiProjectRestore('project/p1');

assert.equal(run('aiProjectOpen'),true);
assert.equal(ctx.ai32Id,'alpha-new');

ctx.aiProjectToggle('p1');

assert.equal(storage.size,0);

resetPanel();
ctx.aiProjectRestore('project/p1');

assert.equal(run('aiProjectOpen'),false);

ctx.aiProjectRemember('p1');
resetPanel();
ctx.aiProjectRestore('project/p2');

assert.equal(run('aiProjectOpen'),false);

// Storage unavailable: manual workflow still works.
ctx.sessionStorage = {
    getItem:()=>{throw Error('Storage blocked');},
    setItem:()=>{throw Error('Storage blocked');},
    removeItem:()=>{throw Error('Storage blocked');}
};

resetPanel();
ctx.aiProjectRestore('project/p1');
ctx.aiProjectToggle('p1');

assert.equal(run('aiProjectOpen'),true);

console.log('PASS assistant visibility persistence, closed state, project isolation and blocked storage');

// Project-aware approval destinations.
const approvalStart = src.indexOf(
    'function aiProjectApprovalScope('
);
const approvalEnd = src.indexOf(
    'function aiApproval(', approvalStart
);

assert(approvalStart >= 0 && approvalEnd > approvalStart);

vm.runInContext(
    src.slice(approvalStart, approvalEnd), ctx
);

ctx.ai32Current = () => null;

run("aiProjectScope='p1'");

assert.equal(
    ctx.aiProjectApprovalScope('Generated plan'), 'p1'
);

for(const plan of [true,false]){
    const html = ctx.aiProjectApprovalOptions('p1',plan);
    assert(html.includes('Project Alpha'));
    assert(html.includes('selected'));
    assert(!html.includes('Project Beta'));
    assert(!html.includes('Create new project'));
    assert(!html.includes('Calendar only'));
}

run("aiProjectScope='p2'");

assert.equal(
    ctx.aiProjectApprovalScope('Generated plan'), 'p2'
);

assert(!ctx.aiProjectApprovalOptions('p2',true)
    .includes('Project Alpha'));

run("aiProjectScope=''");

assert.equal(ctx.aiProjectApprovalScope('Manual plan'),'');

const general = ctx.aiProjectApprovalOptions('',true);

assert(general.includes('Project Alpha'));
assert(general.includes('Project Beta'));
assert(general.includes('Create new project'));
assert(general.includes('Calendar only'));

// Deleted project conversations must not silently
// redirect generated recommendations.
ctx.ai32Current = () => ({projectId:'deleted'});

assert.equal(
    ctx.aiProjectApprovalScope('Archived plan'),'deleted'
);

assert.equal(
    ctx.aiProjectApprovalOptions('deleted',true),''
);

console.log('PASS project approval destinations, general workflow and archived project isolation');

// Conversation presentation must not mutate saved history.
const orderStart = src.indexOf(
    'let aiConversationOrder='
);
const orderEnd = src.indexOf(
    'function aiPage(', orderStart
);

assert(orderStart >= 0 && orderEnd > orderStart);

const orderStorage = new Map();
const conversationDetails=[
    {open:false},{open:false}
];

const conversationPanel={
    innerHTML:'',
    scrollTop:100,
    scrollHeight:900,
    clientHeight:300,
    querySelectorAll:()=>conversationDetails
};

const history = [
    {question:'FIRST_QUESTION',answer:'First answer',mode:'chat'},
    {question:'SECOND_QUESTION',answer:'Second answer',mode:'chat'},
    {question:'LATEST_QUESTION',answer:'Latest answer',mode:'chat'}
];

const originalHistory = JSON.stringify(history);

const orderContext = vm.createContext({
    ai32ResponseDiagnostic:()=>null,
    aiHistory:history,
    aiProjectScope:'',
    ai32Id:'conversation-1',
    aiModes:{chat:'Ask anything'},
    esc:String,
    ai31Markdown:String,
    ai32CleanAnswer:String,
    ai32Incomplete:()=>false,
    $:()=>conversationPanel,
    localStorage:{
        getItem:k=>orderStorage.get(k)||null,
        setItem:(k,v)=>orderStorage.set(k,v)
    }
});

vm.runInContext(
    src.slice(orderStart,orderEnd),
    orderContext
);

let html = orderContext.ai32ConversationMarkup();

// Fresh browser profiles use chronological order.
assert(html.indexOf('FIRST_QUESTION') <
       html.indexOf('LATEST_QUESTION'));

orderContext.ai32SetConversationOrder('newest');
html=conversationPanel.innerHTML;

assert(html.indexOf('LATEST_QUESTION') <
       html.indexOf('FIRST_QUESTION'));

assert.equal(conversationPanel.scrollTop,0);

assert(html.includes('Latest exchange'));
assert(html.includes('<details class="ai-turn">'));

orderContext.ai32SetConversationOrder('oldest');

html = conversationPanel.innerHTML;

assert(html.indexOf('FIRST_QUESTION') <
       html.indexOf('LATEST_QUESTION'));

assert.equal(
    orderStorage.get('unbound.conversation.order'),
    'oldest'
);

assert.equal(conversationPanel.scrollTop,600);

conversationPanel.scrollTop=175;
conversationDetails[0].open=true;

const previous=orderContext.aiComposerCaptureViewport();

conversationPanel.scrollTop=0;
conversationDetails[0].open=false;

orderContext.aiComposerRestoreViewport(previous);

assert.equal(conversationPanel.scrollTop,175);
assert.equal(conversationDetails[0].open,true);

console.log('PASS reading position and expanded history retained');

// A new response should move to the newest exchange.
history.push({
    question:'FOLLOW_UP',
    answer:'New response',
    mode:'chat'
});

orderContext.aiComposerRestoreViewport(previous);

assert.equal(conversationPanel.scrollTop,600);

history.pop();

console.log('PASS new response scrolls to latest exchange');

orderContext.ai32SetConversationOrder('newest');
orderContext.ai32SetConversationOrder('invalid');

assert.equal(
    orderStorage.get('unbound.conversation.order'),
    'newest'
);

assert.equal(conversationPanel.scrollTop,0);

assert.equal(JSON.stringify(history),originalHistory);

// Existing preferences and unavailable storage.
for(const saved of ['newest','oldest','invalid',null]){
    const fresh=vm.createContext({
        localStorage:{
            getItem:()=>saved
        }
    });

    vm.runInContext(
        src.slice(orderStart,orderEnd),
        fresh
    );

    assert.equal(
        vm.runInContext('aiConversationOrder',fresh),
        saved==='newest'?'newest':'oldest'
    );
}

const blockedOrder=vm.createContext({
    localStorage:{
        getItem(){throw Error('Storage blocked');}
    }
});

vm.runInContext(
    src.slice(orderStart,orderEnd),
    blockedOrder
);

assert.equal(
    vm.runInContext('aiConversationOrder',blockedOrder),
    'oldest'
);

console.log('PASS saved order and blocked-storage compatibility');

console.log('PASS conversation ordering, collapsed history, saved preference and chronological data preservation');

// UI-008: pending request and failed-draft protection.
{
    const assert=require('node:assert/strict');
    const vm=require('node:vm');
    const fs=require('node:fs');
    const source=fs.readFileSync('static/v30.js','utf8');

    const start=source.indexOf(
        'function aiComposerSyncPending('
    );

    const end=source.indexOf(
        'let aiComposerConfigOpen=',start
    );

    assert(start>=0&&end>start);

    const controls=Array.from(
        {length:5},
        ()=>({disabled:false})
    );

    const button=controls[0];
    const status={textContent:''};

    const form={
        querySelectorAll:()=>controls,
        querySelector:()=>button
    };

    const context=vm.createContext({
        aiBusy:false,
        $:selector=>({
            '#ai-form':form,
            '#ai-result':status
        }[selector]||null)
    });

    vm.runInContext(
        source.slice(start,end),
        context
    );

    context.aiComposerSyncPending();

    assert(controls.every(c=>!c.disabled));

    context.aiBusy=true;
    context.aiComposerSyncPending();

    assert(controls.every(c=>c.disabled));
    assert.equal(button.textContent,'Generating…');
    assert.equal(
        status.textContent,
        'Waiting for AI response…'
    );

    controls.forEach(c=>c.disabled=false);

    context.aiComposerSyncPending();

    assert(controls.every(c=>c.disabled));

    console.log(
        'PASS pending controls restored after rerender'
    );

    const submitStart=source.indexOf(
        "document.addEventListener('submit',async e=>{"
    );

    const submitEnd=source.indexOf(
        "document.addEventListener('click',async e=>",
        submitStart
    );

    assert(submitStart>=0&&submitEnd>submitStart);

    function fixture(){
        let submit;
        let resolveResponse;
        let rejectResponse;
        let requests=0;
        let epoch=1;
        let permission=true;

        const draft='  Continue the production plan.  ';

        const fields={
            '#ai-question':{value:draft},
            '#ai-consent':{checked:true},
            '#ai-mode':{value:'chat'},
            '#ai-workspace':{checked:false},
            '#ai-notes':{checked:false},
            '#ai31-profile-share':{checked:false},
            '#ai-result':{textContent:''},
            '#ai-form':form
        };

        const c=vm.createContext({
            document:{
                addEventListener(type,fn){
                    if(type==='submit')submit=fn;
                }
            },
            $:selector=>fields[selector]||null,
            loaded:true,
            aiBusy:false,
            ai32Unsaved:false,
            aiProjectScope:'p1',
            ai32Current:()=>null,
            aiQuestion:'',
            ai32Draft:'',
            ai32Id:'',
            ai33Level:'flexible',
            aiHistory:[],
            aiLast:'',
            uid:()=>'chat-test',
            aiComposerSyncPending:()=>{},
            studioAccess:{
                canWrite:()=>permission,
                sessionEpoch:()=>epoch
            },
            fetch:()=>{
                requests++;

                return new Promise((resolve,reject)=>{
                    resolveResponse=resolve;
                    rejectResponse=reject;
                });
            },
            aiProjectView:()=>true,
            render:()=>{},
            toast:()=>{},
            ai32IncompleteReason:String
        });

        vm.runInContext(
            source.slice(submitStart,submitEnd),
            c
        );

        return {
            c,fields,draft,
            send:()=>submit({
                target:{id:'ai-form'},
                preventDefault(){}
            }),
            requests:()=>requests,
            invalidate:()=>{epoch++},
            deny:()=>{permission=false},
            reject:()=>rejectResponse(
                Error('Network unavailable')
            ),
            respond:x=>resolveResponse({
                ok:true,
                json:async()=>x
            })
        };
    }

    (async()=>{
        const f=fixture();
        const pending=f.send();

        assert.equal(f.c.aiBusy,true);

        await f.send();

        assert.equal(f.requests(),1);

        f.reject();
        await pending;

        assert.equal(f.c.aiBusy,false);
        assert.equal(f.c.aiQuestion,f.draft);

        assert.equal(
            f.fields['#ai-result'].textContent,
            'Network unavailable'
        );

        console.log(
            'PASS duplicate blocked and failed draft retained'
        );

        const stale=fixture();
        const oldRequest=stale.send();

        stale.invalidate();

        stale.respond({
            answer:'Stale response',
            chatSaved:false
        });

        await oldRequest;

        assert.equal(stale.c.aiHistory.length,0);
        assert.equal(stale.c.aiLast,'');
        assert.equal(stale.c.aiBusy,false);

        console.log(
            'PASS invalidated session response ignored'
        );

        const denied=fixture();

        denied.deny();
        await denied.send();

        assert.equal(denied.requests(),0);

        const consent=fixture();

        consent.fields['#ai-consent'].checked=false;
        await consent.send();

        assert.equal(consent.requests(),0);

        console.log(
            'PASS write permission and consent required'
        );

        const unsaved=fixture();
        const request=unsaved.send();

        unsaved.respond({
            answer:'Completed response',
            chatSaved:false,
            simulation:true
        });

        await request;

        assert.equal(unsaved.c.aiHistory.length,1);
        assert.equal(
            unsaved.c.aiLast,
            'Completed response'
        );
        assert.equal(unsaved.c.ai32Unsaved,true);
        assert.equal(unsaved.c.aiQuestion,'');

        await unsaved.send();

        assert.equal(unsaved.requests(),1);

        console.log(
            'PASS unsaved response retained and protected'
        );

        console.log(
            'PASS UI-008 request lifecycle regression suite'
        );
    })().catch(error=>{
        console.error(error);
        process.exitCode=1;
    });
}
