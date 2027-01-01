'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/v30.js','utf8');
const clone = x => JSON.parse(JSON.stringify(x));

const fields = source.split('\n').find(
    line => line.startsWith('const ai33Fields=')
);

const start = source.indexOf('const ai35Technical=');
const end = source.indexOf('function ai35Serialize(',start);

assert(fields);
assert(start>=0 && end>start);

const context = vm.createContext({
    projectIsArchived: p => p?.archived===true
});

vm.runInContext(
    fields+'\n'+source.slice(start,end),
    context
);

const preset = {
    id:'preset-one',
    name:'Cinematic B-Roll',
    camera:'Canon EOS R50 V',
    lens:'Sigma 18-50mm',
    fps:'24',
    shutter:'1/50',
    aperture:'f/2.8',
    iso:'800',
    wb:'',
    lighting:'Do not apply',
    movement:'Do not apply',
    duration:'Do not apply',
    nd:'VND 2–5 stops',
    mist:'1/4',
    cpl:'QA polarizer',
    lut:'QA LUT',
    audio:'QA audio',
    exposure:'+1',
    notes:'Preset notes'
};

function fixture(){
    return {
        id:'project-one',
        title:'Synthetic production',
        defaultCameraPreset:{
            presetId:'historical',
            settings:{
                preset:'Historical preset',
                body:'Historical camera'
            }
        },
        checklist:[
            {id:'check-one',text:'Charge batteries',done:true}
        ],
        shots:[
            {
                id:'shot-one',
                text:'Establishing shot',
                done:true,
                camera:{
                    fps:'60',
                    iso:'',
                    aperture:'f/4',
                    wb:'5600K',
                    lighting:'Soft light',
                    movement:'Push in',
                    duration:'5 seconds',
                    exposure:'-1'
                }
            },
            {
                id:'shot-two',
                text:'Detail shot',
                done:false
            },
            {
                id:'shot-three',
                text:'Unselected shot',
                done:false,
                camera:{iso:'400'}
            }
        ]
    };
}

const plan = (p,ids,mode='fill',library=preset) =>
    context.bulkCameraPresetPlan(p,ids,library,mode);

const apply = (p,preview) =>
    context.bulkCameraPresetApply(p,preview);

let passed=0;

function test(name,fn){
    fn();
    passed++;
    console.log('PASS:',name);
}

test('Planning does not mutate project or preset',()=>{
    const p=fixture();
    const before=clone({p,preset});

    assert(plan(p,['shot-one']).ok);
    assert.deepEqual({p,preset},before);
});

test('Empty shot selection rejected',()=>{
    assert.equal(plan(fixture(),[]).ok,false);
});

test('Invalid assignment mode rejected',()=>{
    assert.equal(
        plan(fixture(),['shot-one'],'unknown').ok,
        false
    );
});

test('Invalid preset rejected',()=>{
    assert.equal(
        plan(fixture(),['shot-one'],'fill',{}).ok,
        false
    );
});

test('Archived project planning rejected',()=>{
    const p=fixture();
    p.archived=true;

    assert.equal(plan(p,['shot-one']).ok,false);
});

test('Missing selected shot rejects entire plan',()=>{
    assert.equal(
        plan(fixture(),['shot-one','missing']).ok,
        false
    );
});

test('Duplicate selection does not duplicate changes',()=>{
    const p=fixture();
    const preview=plan(p,['shot-one','shot-one']);

    assert.equal(preview.selectedCount,1);
});

test('Fill mode preserves existing technical settings',()=>{
    const p=fixture();
    const preview=plan(p,['shot-one']);

    assert(apply(p,preview));
    assert.equal(p.shots[0].camera.fps,'60');
    assert.equal(p.shots[0].camera.aperture,'f/4');
    assert.equal(p.shots[0].camera.iso,'800');
});

test('Replace mode updates matching technical settings',()=>{
    const p=fixture();

    assert(apply(
        p,plan(p,['shot-one'],'replace')
    ));

    assert.equal(p.shots[0].camera.fps,'24');
    assert.equal(p.shots[0].camera.aperture,'f/2.8');
    assert.equal(p.shots[0].camera.iso,'800');
});

test('Empty preset values never erase existing settings',()=>{
    const p=fixture();

    assert(apply(
        p,plan(p,['shot-one'],'replace')
    ));

    assert.equal(p.shots[0].camera.wb,'5600K');
});

test('Shot-specific and unsupported fields remain protected',()=>{
    const p=fixture();

    assert(apply(
        p,plan(p,['shot-one'],'replace')
    ));

    const camera=p.shots[0].camera;

    assert.equal(camera.lighting,'Soft light');
    assert.equal(camera.movement,'Push in');
    assert.equal(camera.duration,'5 seconds');
    assert.equal(camera.exposure,'-1');

    assert(!Object.hasOwn(camera,'notes'));

    for(const key of ['nd','mist','cpl','lut','audio'])
        assert.equal(camera[key],preset[key],key);
});

test('Expanded fill preserves each existing setting',()=>{
    const p=fixture();

    const keys=['nd','mist','cpl','lut','audio'];

    for(const key of keys)
        p.shots[0].camera[key]='Existing '+key;

    assert(apply(
        p,plan(p,['shot-one','shot-two'],'fill')
    ));

    for(const key of keys){
        assert.equal(
            p.shots[0].camera[key],
            'Existing '+key
        );

        assert.equal(
            p.shots[1].camera[key],
            preset[key]
        );
    }
});

test('Expanded replacement previews exact changes',()=>{
    const p=fixture();
    const keys=['nd','mist','cpl','lut','audio'];

    for(const key of keys)
        p.shots[0].camera[key]='Existing '+key;

    const preview=plan(p,['shot-one'],'replace');

    for(const key of keys){
        const change=preview.entries[0].changes.find(
            c=>c.key===key
        );

        assert(change,key);
        assert.equal(change.before,'Existing '+key);
        assert.equal(change.after,preset[key]);
    }

    assert(apply(p,preview));

    for(const key of keys)
        assert.equal(p.shots[0].camera[key],preset[key]);
});

test('Empty expanded preset values never erase settings',()=>{
    const p=fixture();
    const keys=['nd','mist','cpl','lut','audio'];
    const library={...preset};

    for(const key of keys){
        p.shots[0].camera[key]='Existing '+key;
        library[key]='';
    }

    assert(apply(
        p,plan(p,['shot-one'],'replace',library)
    ));

    for(const key of keys)
        assert.equal(
            p.shots[0].camera[key],
            'Existing '+key
        );
});

test('Legacy shots receive optional camera settings',()=>{
    const p=fixture();

    assert(apply(p,plan(p,['shot-two'])));
    assert.equal(p.shots[1].camera.body,preset.camera);
    assert.equal(p.shots[1].camera.iso,'800');
});

test('Multiple selected shots receive independent settings',()=>{
    const p=fixture();

    assert(apply(
        p,plan(p,['shot-one','shot-two'])
    ));

    p.shots[0].camera.iso='6400';

    assert.equal(p.shots[1].camera.iso,'800');
});

test('Unselected shots remain unchanged',()=>{
    const p=fixture();
    const original=clone(p.shots[2]);

    assert(apply(
        p,plan(p,['shot-one','shot-two'],'replace')
    ));

    assert.deepEqual(p.shots[2],original);
});

test('Shot identity descriptions completion and order retained',()=>{
    const p=fixture();
    const metadata=shots=>shots.map(
        ({camera,...rest})=>rest
    );
    const original=clone(metadata(p.shots));

    assert(apply(
        p,plan(p,['shot-one','shot-two'],'replace')
    ));

    assert.deepEqual(metadata(p.shots),original);
});

test('Project defaults checklist and library remain unchanged',()=>{
    const p=fixture();
    const original=clone({
        defaults:p.defaultCameraPreset,
        checklist:p.checklist,
        preset
    });

    assert(apply(
        p,plan(p,['shot-one','shot-two'])
    ));

    assert.deepEqual({
        defaults:p.defaultCameraPreset,
        checklist:p.checklist,
        preset
    },original);
});

test('Preview reports accurate before and after values',()=>{
    const p=fixture();
    const preview=plan(p,['shot-one'],'replace');

    const fps=preview.entries[0].changes.find(
        change=>change.key==='fps'
    );

    assert.deepEqual(clone(fps),{
        key:'fps',
        before:'60',
        after:'24'
    });

    assert.equal(preview.selectedCount,1);
    assert.equal(preview.affectedCount,1);
    assert.equal(
        preview.changeCount,
        preview.entries[0].changes.length
    );
});

test('Identical settings generate no changes',()=>{
    const p=fixture();

    assert(apply(
        p,plan(p,['shot-one'],'replace')
    ));

    const preview=plan(p,['shot-one'],'replace');
    const before=clone(p);

    assert.equal(preview.changeCount,0);
    assert.equal(preview.affectedCount,0);
    assert.equal(apply(p,preview),false);
    assert.deepEqual(clone(p),before);
});

test('Whitespace-only settings can be filled',()=>{
    const p=fixture();
    p.shots[0].camera.iso='   ';

    assert(apply(p,plan(p,['shot-one'])));
    assert.equal(p.shots[0].camera.iso,'800');
});

test('Stale settings reject entire application atomically',()=>{
    const p=fixture();
    const preview=plan(
        p,['shot-one','shot-two'],'replace'
    );

    p.shots[1].camera={iso:'3200'};

    const before=clone(p);

    assert.equal(apply(p,preview),false);
    assert.deepEqual(clone(p),before);
});

test('Deleted selected shot rejects entire application',()=>{
    const p=fixture();
    const preview=plan(
        p,['shot-one','shot-two']
    );

    p.shots.splice(1,1);

    const before=clone(p);

    assert.equal(apply(p,preview),false);
    assert.deepEqual(clone(p),before);
});

test('Renamed selected shot rejects stale preview',()=>{
    const p=fixture();
    const preview=plan(p,['shot-one']);

    p.shots[0].text='Renamed shot';

    const before=clone(p);

    assert.equal(apply(p,preview),false);
    assert.deepEqual(clone(p),before);
});

test('Archived project rejects previously valid preview',()=>{
    const p=fixture();
    const preview=plan(p,['shot-one']);

    p.archived=true;

    const before=clone(p);

    assert.equal(apply(p,preview),false);
    assert.deepEqual(clone(p),before);
});

test('Preview cannot be applied to a different project',()=>{
    const p=fixture();
    const preview=plan(p,['shot-one']);

    p.id='another-project';

    const before=clone(p);

    assert.equal(apply(p,preview),false);
    assert.deepEqual(clone(p),before);
});

console.log(
    `=== WF-004 ENGINE TESTS PASSED: ${passed} ===`
);
