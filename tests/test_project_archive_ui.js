const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('static/app.js', 'utf8');

function section(start, end) {
    const a = src.indexOf(start);
    const b = src.indexOf(end, a);
    assert(a >= 0 && b > a);
    return src.slice(a, b);
}

const projects = [
    {
        id: 'active',
        title: 'Active production',
        status: 'Editing'
    },
    {
        id: 'published',
        title: 'Published production',
        status: 'Published'
    },
    {
        id: 'archived',
        title: 'Archived production',
        status: 'Published',
        archived: true,
        archivedAt: '2026-12-22T16:00:00.000Z'
    }
];

const ctx = vm.createContext({
    state: {projects},
    btn: (text, action) => action
});

vm.runInContext(
    section(
        'function projectIsArchived(',
        'function projectCards('
    ),
    ctx
);

vm.runInContext(
    section(
        'function calendarEntryArchived(',
        'function calendarProjectLabel('
    ),
    ctx
);

function matching(filter) {
    ctx.selectedFilter = filter;

    return JSON.parse(vm.runInContext(
        'JSON.stringify(state.projects.filter(p=>projectMatchesFilter(p,selectedFilter)).map(p=>p.id))',
        ctx
    ));
}

assert.deepEqual(matching('All'), ['active','published']);
assert.deepEqual(matching('In production'), ['active']);
assert.deepEqual(matching('Published'), ['published']);
assert.deepEqual(matching('Archived'), ['archived']);

assert.deepEqual(
    matching('All (including archived)'),
    ['active','published','archived']
);

assert.deepEqual(
    matching('Published (including archived)'),
    ['published','archived']
);

assert.equal(
    vm.runInContext(
        'projectArchiveButton(state.projects[0])', ctx
    ), ''
);

assert.equal(
    vm.runInContext(
        'projectArchiveButton(state.projects[1])', ctx
    ), 'archive-project'
);

const archivedActions = vm.runInContext(
    'projectCardActions(state.projects[2])', ctx
);

assert(archivedActions.includes('restore-project'));
assert(archivedActions.includes('open-project'));
assert(!archivedActions.includes('edit-project'));
assert(!archivedActions.includes('delete-project'));

for (const event of [
    {project:true, id:'archived'},
    {projectId:'archived'},
    {linkedProject:'archived'}
]) {
    ctx.event = event;
    assert.equal(
        vm.runInContext('calendarEntryArchived(event)', ctx),
        true
    );
}

for (const event of [
    {projectId:'active'},
    {projectId:'published'},
    {projectId:'missing'},
    {}
]) {
    ctx.event = event;
    assert.equal(
        vm.runInContext('calendarEntryArchived(event)', ctx),
        false
    );
}

assert(src.includes("p=allProjects.filter(x=>!projectIsArchived(x))"));
assert(src.includes("published=allProjects.filter"));
assert(src.includes("metric('Total projects',allProjects.length"));
assert(src.includes("filter(e=>!calendarEntryArchived(e))"));
assert(src.includes("'projects/lifetime'"));
assert(src.includes("'projects/published-history'"));

console.log(
    'PASS archive filters, lifetime counts, project controls and calendar associations'
);

ctx.esc = value => String(value ?? '').replace(
    /[&<>"']/g,
    c => ({
        '&':'&amp;',
        '<':'&lt;',
        '>':'&gt;',
        '"':'&quot;',
        "'":'&#39;'
    })[c]
);

ctx.state.ai_chats = [
    {
        id:'archive-chat',
        projectId:'archived',
        title:'Original production conversation',
        updated:'2026-12-22T16:00:00Z',
        turns:JSON.stringify([{
            question:'Original shot plan?',
            answer:'Use a slow push-in. <script>',
            date:'2026-12-22T15:00:00Z'
        }])
    },
    {
        id:'active-chat',
        projectId:'active',
        title:'Unrelated active conversation',
        updated:'2026-12-22T16:00:00Z',
        turns:'[]'
    },
    {
        id:'general-chat',
        projectId:'',
        title:'Unrelated general conversation',
        updated:'2026-12-22T16:00:00Z',
        turns:'[]'
    }
];

vm.runInContext(
    section(
        'function archivedConversationHistory(',
        'function archivedProjectDetail('
    ),
    ctx
);

const historyBefore = JSON.stringify(ctx.state.ai_chats);

const historyView = vm.runInContext(
    'archivedConversationHistory(state.projects[2])',
    ctx
);

assert(historyView.includes('Original production conversation'));
assert(historyView.includes('Original shot plan?'));
assert(historyView.includes('Use a slow push-in.'));
assert(historyView.includes('&lt;script&gt;'));

assert(!historyView.includes('<script>'));
assert(!historyView.includes('Unrelated active conversation'));
assert(!historyView.includes('Unrelated general conversation'));
assert(!historyView.includes('<textarea'));
assert(!historyView.includes('<form'));
assert(!historyView.includes('data-action='));

assert.equal(
    JSON.stringify(ctx.state.ai_chats),
    historyBefore
);

console.log(
    'PASS archived conversation history, privacy, escaping and read-only rendering'
);

(async function testArchiveBulkCalendar(){
    const bulkSrc=fs.readFileSync('static/v30.js','utf8');
    const start=bulkSrc.indexOf('function ai34BulkCalendar(){');
    const end=bulkSrc.indexOf('\nfunction ',start+1);

    assert(start>=0 && end>start);

    const workspace={
        projects:[
            {id:'active'},
            {id:'archived',archived:true}
        ],
        events:[
            {
                id:'editable-event',
                projectId:'active',
                date:'2026-12-22',
                title:'Editable event'
            },
            {
                id:'protected-event',
                projectId:'archived',
                date:'2026-12-22',
                title:'Protected history'
            },
            {
                id:'other-month',
                date:'2027-01-01',
                title:'Other month'
            }
        ]
    };

    let html='',save,saves=0,message='';

    const boxes=[
        {value:'editable-event',checked:true}
    ];

    const elements={};

    const bulkCtx=vm.createContext({
        state:workspace,
        month:new Date(2026,11,22),
        ai34Filter:'All',
        ai34Category:()=> 'Planning',
        esc:String,
        toast:msg=>{message=msg;},
        ai34ModalMessage:msg=>{message=msg;},
        openModal:(title,body,callback)=>{
            html=body;
            save=callback;
        },
        document:{
            querySelectorAll:()=>boxes
        },
        $:id=>elements[id]||(elements[id]={}),
        confirm:()=>true,
        update:async fn=>{
            saves++;
            fn(workspace);
            return true;
        }
    });

    vm.runInContext(
        section(
            'function projectIsArchived(',
            'function projectArchiveDate('
        ),
        bulkCtx
    );

    vm.runInContext(
        section(
            'function calendarEntryArchived(',
            'function calendarProjectLabel('
        ),
        bulkCtx
    );

    vm.runInContext(
        bulkSrc.slice(start,end),
        bulkCtx
    );

    bulkCtx.ai34BulkCalendar();

    assert(html.includes('Editable event'));
    assert(!html.includes('Protected history'));
    assert(!html.includes('Other month'));

    // Project archived after opening the event manager.
    workspace.projects[0].archived=true;

    assert.equal(await save(),false);
    assert.equal(saves,0);
    assert(message.includes('archived'));

    delete workspace.projects[0].archived;

    assert.equal(await save(),true);
    assert.equal(saves,1);

    assert.deepEqual(
        workspace.events.map(e=>e.id),
        ['protected-event','other-month']
    );

    console.log(
        'PASS bulk calendar archive exclusion and stale selection protection'
    );
})().catch(e=>{
    console.error(e);
    process.exitCode=1;
});
