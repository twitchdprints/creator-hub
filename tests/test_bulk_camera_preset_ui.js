'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/v30.js','utf8');
const app = fs.readFileSync('static/app.js','utf8');

const clone = x => JSON.parse(JSON.stringify(x));

const fields = source.split('\n').find(
    line => line.startsWith('const ai33Fields=')
);

const start = source.indexOf('const ai35Technical=');
const end = source.indexOf('function ai35Serialize(',start);

assert(fields);
assert(start>=0 && end>start);

const context = vm.createContext({
    projectIsArchived: p => p?.archived===true,
    esc: value => String(value)
        .replace(/&/g,'&amp;')
        .replace(/</g,'&lt;')
        .replace(/>/g,'&gt;')
        .replace(/"/g,'&quot;')
        .replace(/'/g,'&#39;')
});

vm.runInContext(
    fields+'\n'+source.slice(start,end),
    context
);

const preset = {
    id:'qa-preset',
    name:'QA Cinematic',
    camera:'QA Canon EOS R50 V',
    fps:'24',
    iso:'800',
    shutter:'1/50',
    nd:'VND 2–5 stops',
    mist:'QA mist',
    cpl:'QA polarizer',
    lut:'QA LUT',
    audio:'QA microphone'
};

function fixture(){
    return {
        id:'qa-project',
        shots:[
            {
                id:'first',
                text:'Establishing shot',
                done:true,
                camera:{
                    fps:'60',
                    iso:'',
                    lighting:'Soft light'
                }
            },
            {
                id:'second',
                text:'Detail shot',
                done:false
            }
        ]
    };
}

const plan = (project,mode='fill',ids=['first','second']) =>
    context.bulkCameraPresetPlan(
        project,ids,preset,mode
    );

const render = preview =>
    context.bulkCameraPresetPreview(preview);

let passed=0;

function test(name,fn){
    fn();
    passed++;
    console.log('PASS:',name);
}

test('Invalid preview displays explanatory message',()=>{
    const html=render({
        ok:false,
        error:'Choose valid shots.'
    });

    assert(html.includes('Choose valid shots.'));
});

test('Fill mode clearly identified',()=>{
    assert(render(plan(fixture())).includes(
        'Fill missing settings only'
    ));
});

test('Replace mode includes explicit warning',()=>{
    const html=render(plan(fixture(),'replace'));

    assert(html.includes(
        'Replace matching technical settings'
    ));

    assert(html.includes(
        'Existing matching technical settings may'
    ));
});

test('Preview displays preset and shot names',()=>{
    const html=render(plan(fixture()));

    for(const text of [
        'QA Cinematic',
        'Establishing shot',
        'Detail shot'
    ]) assert(html.includes(text));
});

test('Preview displays before and after values',()=>{
    const html=render(plan(fixture(),'replace'));

    for(const text of [
        '60','24','800','Not set'
    ]) assert(html.includes(text));
});

test('Expanded settings appear in bulk preview',()=>{
    const html=render(plan(fixture(),'replace'));

    for(const value of [
        'ND / VND filter',
        'Mist filter',
        'CPL filter',
        'LUT',
        'Audio',
        'QA polarizer',
        'QA microphone'
    ]){
        assert(html.includes(value),value);
    }
});

test('Fill preview excludes existing frame rate',()=>{
    const preview=plan(fixture(),'fill',['first']);

    assert(!preview.entries[0].changes.some(
        c=>c.key==='fps'
    ));
});

test('Preview excludes unselected shots',()=>{
    const html=render(
        plan(fixture(),'fill',['first'])
    );

    assert(!html.includes('Detail shot'));
});

test('Preview reports no changes correctly',()=>{
    const project=fixture();

    assert(context.bulkCameraPresetApply(
        project,plan(project,'replace')
    ));

    const preview=plan(project,'replace');
    const html=render(preview);

    assert.equal(preview.changeCount,0);
    assert(html.includes('No changes needed.'));
    assert(html.includes('Nothing needs to be updated.'));
});

test('Protected settings are not offered for replacement',()=>{
    const preview=plan(fixture(),'replace');

    for(const entry of preview.entries){
        for(const change of entry.changes){
            assert(![
                'lighting','movement','duration',
                'exposure','notes'
            ].includes(change.key));
        }
    }
});

test('Untrusted shot and preset text is escaped',()=>{
    const project=fixture();

    project.shots[0].text='<script>shot</script>';

    const preview=context.bulkCameraPresetPlan(
        project,
        ['first'],
        {...preset,name:'<script>preset</script>'},
        'fill'
    );

    const html=render(preview);

    assert(!html.includes('<script>'));
    assert(html.includes('&lt;script&gt;'));
});

test('Untrusted setting values are escaped',()=>{
    const project=fixture();

    project.shots[0].camera.iso='<img src=x>';

    const html=render(plan(project,'replace'));

    assert(!html.includes('<img src=x>'));
    assert(html.includes('&lt;img src=x&gt;'));
});

test('Rendering does not mutate preview or project',()=>{
    const project=fixture();
    const preview=plan(project);

    const before=clone({project,preview});

    render(preview);

    assert.deepEqual(
        clone({project,preview}),before
    );
});

test('Changed preset produces a different preview',()=>{
    const project=fixture();
    const before=plan(project);

    const after=context.bulkCameraPresetPlan(
        project,
        ['first','second'],
        {...preset,iso:'3200'},
        'fill'
    );

    assert.notEqual(
        JSON.stringify(before),
        JSON.stringify(after)
    );
});

test('Changed shot settings produce a different preview',()=>{
    const project=fixture();
    const before=plan(project);

    project.shots[0].camera.iso='1600';

    assert.notEqual(
        JSON.stringify(before),
        JSON.stringify(plan(project))
    );
});

test('Changed assignment method produces a different preview',()=>{
    const project=fixture();

    assert.notEqual(
        JSON.stringify(plan(project,'fill')),
        JSON.stringify(plan(project,'replace'))
    );
});

test('Changed selection produces a different preview',()=>{
    const project=fixture();

    assert.notEqual(
        JSON.stringify(plan(project)),
        JSON.stringify(plan(project,'fill',['first']))
    );
});

const bulkStart=app.indexOf('function projectBulkTasks(');
const bulkEnd=app.indexOf('function taskEdit(',bulkStart);

assert(bulkStart>=0 && bulkEnd>bulkStart);

const bulk=app.slice(bulkStart,bulkEnd);

test('Bulk workflow requires a current preview',()=>{
    assert(bulk.includes('!preview||!fresh.ok'));
    assert(bulk.includes(
        'JSON.stringify(preview)!==JSON.stringify(fresh)'
    ));
});

test('Preview invalidation is wired to form controls',()=>{
    assert(bulk.includes('invalidatePreview'));
    assert(bulk.includes('list.addEventListener'));
    assert(bulk.includes('presetSelect.addEventListener'));
    assert(bulk.includes('modeSelect.addEventListener'));
});

test('Confirmation precedes application and save',()=>{
    const confirmation=bulk.indexOf('if(!confirm(');
    const application=bulk.indexOf(
        'bulkCameraPresetApply(candidate,fresh)'
    );
    const save=bulk.indexOf(
        'target.shots=candidate.shots'
    );

    assert(confirmation>=0);
    assert(application>confirmation);
    assert(save>application);
});

test('Legacy bulk actions remain available',()=>{
    for(const action of [
        'complete','incomplete','delete'
    ]) {
        assert(bulk.includes(
            'value="'+action+'"'
        ));
    }
});

console.log(
    `=== WF-004 PREVIEW TESTS PASSED: ${passed} ===`
);
