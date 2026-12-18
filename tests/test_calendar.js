const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('static/app.js', 'utf8');

const start = src.indexOf('function eventModal(id,date){');
const ending = "'Calendar event saved.');});}";
const end = src.indexOf(ending, start);

assert(start >= 0 && end > start);

const modalSource = src.slice(start, end + ending.length);
const handlerStart = src.indexOf("case 'delete-event':");
const handlerEnd = src.indexOf("case 'prev-month':", handlerStart);

assert(handlerStart >= 0 && handlerEnd > handlerStart);

let fields = '';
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

const ctx = vm.createContext({
    state,
    field: () => '',
    selectField: () => '',
    moduleField: () => '<select name="projectId"></select>',
    eventTypes: ['Planning'],
    today: () => '2026-12-16',
    esc: String,
    openModal: (title, html) => { fields = html; },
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
    assert(fields.includes('Delete event'));
    assert(fields.includes('type="button"'));
    assert(fields.includes('data-id="test"'));

    ctx.eventModal(null);
    assert(!fields.includes('Delete event'));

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

    const labelContext=vm.createContext({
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
