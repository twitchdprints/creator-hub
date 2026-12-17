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
const conversationPanel = {innerHTML:'',scrollTop:100};

const history = [
    {question:'FIRST_QUESTION',answer:'First answer',mode:'chat'},
    {question:'SECOND_QUESTION',answer:'Second answer',mode:'chat'},
    {question:'LATEST_QUESTION',answer:'Latest answer',mode:'chat'}
];

const originalHistory = JSON.stringify(history);

const orderContext = vm.createContext({
    aiHistory:history,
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

assert(html.indexOf('LATEST_QUESTION') <
       html.indexOf('FIRST_QUESTION'));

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

assert.equal(conversationPanel.scrollTop,0);

orderContext.ai32SetConversationOrder('newest');
orderContext.ai32SetConversationOrder('invalid');

assert.equal(
    orderStorage.get('unbound.conversation.order'),
    'newest'
);

assert.equal(JSON.stringify(history),originalHistory);

console.log('PASS conversation ordering, collapsed history, saved preference and chronological data preservation');
