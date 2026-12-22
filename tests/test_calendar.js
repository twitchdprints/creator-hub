const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('static/app.js', 'utf8');

const start = src.indexOf('function eventModal(id,date){');
const end = src.indexOf('function projectBulkTasks(', start);

assert(start >= 0 && end > start);

const modalSource = src.slice(start, end);
const handlerStart = src.indexOf("case 'delete-event':");
const handlerEnd = src.indexOf("case 'prev-month':", handlerStart);

assert(handlerStart >= 0 && handlerEnd > handlerStart);

let fields = '';
let footer = '';
let saveModal;
let selectedDate;
let nextId = 0;
let approved = true;
let saveOK = true;
let closed = 0;
let saves = 0;

const dialog = {
    open: true,
    contains: b => b.inside,
    close() {
        this.open = false;
        closed++;
    }
};

const state = {
    events: [
        {id:'test', title:'Test event'},
        {id:'keep', title:'Keep event'}
    ],
    projects: [{id:'project', title:'Keep project'}],
    sessions: [{id:'session', name:'Keep session'}]
};

const ctx = createCalendarTestContext({
    state,
    field: (label,name,value) => {
        if(name==='date') selectedDate=value;
        return '';
    },
    uid: () => 'created-'+(++nextId),
    selectField: () => '',
    moduleField: () => '<select name="projectId"></select>',
    eventTypes: ['Planning'],
    today: () => '2026-12-16',
    esc: String,
    openModal: (title, html, save, leading='') => {
        fields = html;
        footer = leading;
        saveModal = save;
    },
    confirm: () => approved,
    $: () => dialog,
    update: async fn => {
        saves++;
        if (!saveOK) return false;
        fn(state);
        return true;
    }
});

vm.runInContext(modalSource, ctx);

vm.runInContext(
    "async function remove(id,b){switch('delete-event'){" +
    src.slice(handlerStart, handlerEnd) + "}}",
    ctx
);

(async () => {
    ctx.eventModal('test');
    assert(!fields.includes('Delete event'));
    assert(footer.includes('Delete event'));
    assert(footer.includes('type="button"'));
    assert(footer.includes('data-id="test"'));

    ctx.eventModal(null);
    assert(!fields.includes('Delete event'));
    assert.equal(footer,'');

    const button = {inside:true, isConnected:true};

    approved = false;
    await ctx.remove('test', button);
    assert.equal(saves, 0);
    assert.equal(closed, 0);
    assert.equal(state.events.length, 2);

    approved = true;
    saveOK = false;
    await ctx.remove('test', button);
    assert.equal(closed, 0);
    assert.equal(state.events.length, 2);

    saveOK = true;
    await ctx.remove('test', button);
    assert.equal(closed, 1);
    assert.deepEqual(state.events.map(e=>e.id), ['keep']);
    assert.equal(state.projects.length, 1);
    assert.equal(state.sessions.length, 1);

    dialog.open = true;
    await ctx.remove('keep', {
        inside:false, isConnected:true
    });
    assert.equal(state.events.length, 0);
    assert.equal(closed, 1);


    // Create a standalone event from a selected date.
    ctx.eventModal(null,'2026-12-21');
    assert.equal(selectedDate,'2026-12-21');
    assert.equal(footer,'');

    assert(await saveModal({
        title:'  Calendar QA event  ',
        date:'2026-12-21',
        type:'Planning',
        notes:'Test notes',
        projectId:''
    }));

    const created=state.events[0];
    assert.equal(created.title,'Calendar QA event');
    assert.equal(created.date,'2026-12-21');
    assert.equal(created.projectId,undefined);

    // Create a project-linked event.
    ctx.eventModal(null,'2026-12-22');

    assert(await saveModal({
        title:'Linked QA event',
        date:'2026-12-22',
        type:'Planning',
        notes:'',
        projectId:'project'
    }));

    assert.equal(state.events.length,2);
    const linked=state.events[1];
    assert.equal(linked.projectId,'project');

    // Reschedule without replacing the event ID.
    ctx.eventModal(linked.id);
    assert.equal(selectedDate,'2026-12-22');
    assert(footer.includes('Delete event'));

    assert(await saveModal({
        title:linked.title,
        date:'2026-12-23',
        type:linked.type,
        notes:linked.notes,
        projectId:linked.projectId
    }));

    const moved=state.events.find(e=>e.id===linked.id);
    assert.equal(moved.date,'2026-12-23');
    assert.equal(moved.projectId,'project');
    assert.equal(state.events.length,2);

    // Failed save must preserve the existing record.
    saveOK=false;
    ctx.eventModal(linked.id);

    assert.equal(await saveModal({
        ...moved,date:'2026-12-24'
    }),false);

    assert.equal(
        state.events.find(e=>e.id===linked.id).date,
        '2026-12-23'
    );

    saveOK=true;

    // New-event dialogs must not inherit Delete.
    ctx.eventModal(null);
    assert.equal(footer,'');
    assert.equal(selectedDate,'2026-12-16');

    assert.equal(state.projects.length,1);
    assert.equal(state.sessions.length,1);
    assert.equal(state.events.length,2);

    console.log('PASS calendar creation, selected date, project association, rescheduling and failed save');

    console.log('PASS calendar modal deletion, cancellation, failed save, agenda deletion and unrelated record preservation');
})().catch(e => {
    console.error(e);
    process.exitCode = 1;
});


// Calendar project identification
{
    const labelStart = src.indexOf(
        'function calendarProjectLabel(e){'
    );
    const labelEnd = src.indexOf(
        'function eventRow(e){',labelStart
    );

    assert(labelStart>=0 && labelEnd>labelStart);

    const labelState={
        projects:[
            {id:'p1',title:'Filament Unboxing'},
            {id:'p2',title:'Stitch Fix'}
        ]
    };

    const labelContext=createCalendarTestContext({
        state:labelState,
        esc:s=>String(s).replace(/</g,'&lt;')
    });

    vm.runInContext(
        src.slice(labelStart,labelEnd),
        labelContext
    );

    const label=labelContext.calendarProjectLabel;

    assert.match(
        label({projectId:'p1'}),
        /Filament Unboxing/
    );

    assert.match(
        label({linkedProject:'p2',session:true}),
        /Stitch Fix/
    );

    assert.match(
        label({project:true,id:'p1'}),
        /#project\/p1/
    );

    assert.match(label({}),/Unassigned/);

    assert.match(
        label({projectId:'deleted'}),
        /Project unavailable/
    );

    labelState.projects[0].title='Renamed project';

    assert.match(
        label({projectId:'p1'}),
        /Renamed project/
    );

    labelState.projects[0].title='<script>';

    assert(!label({projectId:'p1'}).includes('<script>'));

    console.log(
        'PASS calendar project links, sessions, publication dates, rename, missing projects and escaping'
    );
}


// Calendar toolbar and shared modal footer wiring.
{
    const html=fs.readFileSync('static/index.html','utf8');
    const tools=fs.readFileSync('static/v30.js','utf8');

    assert(html.includes(
        '<div class="modal-actions"><div id="modal-leading-actions"></div>'
    ));
    assert(tools.includes(
        'data-action="new-event">+ Add event</button>'
    ));
    assert(tools.includes('calendar-create-hint'));
    assert(src.includes(
        "case 'new-event':eventModal(null,id);break;"
    ));
    assert(src.includes(
        "$('#modal-leading-actions').innerHTML=leadingActions;"
    ));

    console.log('PASS calendar toolbar and modal footer wiring');
}

// Calendar category palette regression protection.
{
    const css=fs.readFileSync('static/style.css','utf8');
    const tools=fs.readFileSync('static/v30.js','utf8');

    const start=tools.indexOf('const ai34Categories=');
    const end=tools.indexOf('function ai34CalendarTools(',start);

    assert(start>=0 && end>start);

    const context=createCalendarTestContext({});
    vm.runInContext(tools.slice(start,end),context);

    const palette=[
        ['Filming','film','#609af4'],
        ['Editing','edit','#e4ac5b'],
        ['Publishing','publish','#a184ed'],
        ['Planning','plan','#54b6b6'],
        ['Rest / Recovery','rest','#52b788'],
        ['Other','other-kind','#909098']
    ];

    for(const [type,kind,color] of palette){
        assert.equal(
            context.ai34Color({type,title:'Test event'}),
            kind
        );

        assert(css.includes(
            `.event-chip.${kind}, .ai34-chip.${kind}, `+
            `.ai34-agenda-row.${kind} { `+
            `--ai34-category-color: ${color}; }`
        ));
    }

    assert(css.includes(
        ':root[data-theme="light"] .event-chip.custom'+
        '{color:#14151b;background:var(--ai34-category-color, #909098)}'
    ));

    assert(!css.includes(
        '.event-chip.custom{color:#23394b;background:#dce8f4}'
    ));

    console.log('PASS calendar category mapping, shared palette and Light mode override');
}


// Explicit event category takes precedence over its title.
{
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    const vm = require('node:vm');

    const source = fs.readFileSync(
        path.join(__dirname, '../static/v30.js'), 'utf8'
    );

    const lines = source.split('\n');

    const definitions = [
        'const ai34Categories=',
        'function ai34Category(',
        'function ai34Color('
    ].map(prefix => {
        const line = lines.find(x => x.startsWith(prefix));
        assert.ok(line, prefix);
        return line;
    }).join('\n');

    const api = vm.runInNewContext(
        definitions + '\n({ai34Category, ai34Color})'
    );

    for (const title of [
        'Rest', 'Rest day', 'Recovery', 'Recovery day',
        'REST DAY', 'recovery day', 'Personal appointment'
    ]) {
        const event = {
            id: 'existing-event',
            title,
            type: 'Rest / Recovery'
        };

        assert.equal(api.ai34Category(event), 'Rest / Recovery');
        assert.equal(api.ai34Color(event), 'rest');

        event.type = 'Other';

        assert.equal(api.ai34Category(event), 'Other');
        assert.equal(api.ai34Color(event), 'other-kind');

        event.type = 'Rest / Recovery';

        assert.equal(api.ai34Color(event), 'rest');
    }

    assert.equal(
        api.ai34Category({project: true}), 'Publishing'
    );

    assert.equal(
        api.ai34Category({session: true}), 'Filming'
    );

    console.log(
        'PASS explicit calendar category and category transitions'
    );
}


function createCalendarTestContext(sandbox) {
    const context = vm.createContext(sandbox);
    const appSource = fs.readFileSync('static/app.js', 'utf8');

    for (const [start, end] of [
        [
            'function projectIsArchived(',
            'function projectArchiveDate('
        ],
        [
            'function calendarEntryArchived(',
            'function calendarProjectLabel('
        ]
    ]) {
        const a = appSource.indexOf(start);
        const b = appSource.indexOf(end, a);

        assert(a >= 0 && b > a);
        vm.runInContext(appSource.slice(a, b), context);
    }

    return context;
}
