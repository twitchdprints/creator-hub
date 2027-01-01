'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/v30.js','utf8');
const worksheet = fs.readFileSync('static/worksheet34.js','utf8');

function line(prefix,text=source){
    const result=text.split('\n').find(
        value=>value.startsWith(prefix)
    );
    assert(result,'Missing source: '+prefix);
    return result;
}

function section(start,end){
    const a=source.indexOf(start);
    const b=source.indexOf(end,a);
    assert(a>=0 && b>a,start);
    return source.slice(a,b);
}

const context=vm.createContext({
    esc:value=>String(value)
        .replace(/&/g,'&amp;')
        .replace(/</g,'&lt;')
        .replace(/>/g,'&gt;')
        .replace(/"/g,'&quot;'),
    field:(label,key,value)=>
        `<label for="f-${key}">${label}</label>`+
        `<input name="${key}" id="f-${key}" value="${value}">`,
    ai31Lines:value=>String(value).split(/\r?\n/),
    ai31Cells:value=>value.trim()
        .replace(/^\||\|$/g,'')
        .split('|').map(x=>x.trim()),
    ai31Separator:value=>/^[\s|:\-]+$/.test(value)
});

vm.runInContext(
    line('const ai33Fields=')+'\n'+
    section(
        'const ai33FieldGroups =',
        'function ai33Workload(){'
    )+'\n'+
    line('function ai33Shot(')+'\n'+
    line('const ai35Order=')+'\n'+
    line('function ai35Serialize(')+'\n'+
    section(
        'function ai35Table(',
        'function ai35PresetTools('
    ),
    context
);

const fields=JSON.parse(
    line('const ai33Fields=')
        .replace('const ai33Fields=','')
        .replace(/;$/,'')
);

const keys=fields.map(([key])=>key);

const originalKeys=[
    'focal','fps','shutter','aperture',
    'lighting','movement','duration','body',
    'lens','resolution','iso','wb','profile',
    'focus','stabilization','orientation',
    'preset','exposure','nd'
];

const expandedKeys=['mist','lut','audio','cpl'];

const clone=value=>JSON.parse(JSON.stringify(value));

let passed=0;

function test(name,fn){
    fn();
    passed++;
    console.log('PASS:',name);
}

const row=count=>[
    'Synthetic shot',
    ...keys.slice(0,count-1).map(k=>'QA '+k)
].join(' | ');

test('Legacy positional field order unchanged',()=>{
    assert.deepEqual(
        keys,
        [...originalKeys,...expandedKeys]
    );
    assert.equal(new Set(keys).size,23);
});

test('Plain description remains supported',()=>{
    assert.deepEqual(
        clone(context.ai33Shot('Simple shot')),
        {text:'Simple shot'}
    );
});

test('Legacy eight-column shot imports correctly',()=>{
    const shot=context.ai33Shot(row(8));

    for(const key of originalKeys.slice(0,7))
        assert.equal(shot.camera[key],'QA '+key);

    for(const key of keys.slice(7))
        assert.equal(shot.camera[key],'');
});

test('Legacy twenty-column shot imports correctly',()=>{
    const shot=context.ai33Shot(row(20));

    for(const key of originalKeys)
        assert.equal(shot.camera[key],'QA '+key);

    for(const key of expandedKeys)
        assert.equal(shot.camera[key],'');
});

test('Intermediate column counts remain compatible',()=>{
    for(let count=8;count<=24;count++){
        const shot=context.ai33Shot(row(count));

        for(let i=0;i<keys.length;i++){
            assert.equal(
                shot.camera[keys[i]],
                i<count-1?'QA '+keys[i]:''
            );
        }
    }
});

test('Expanded twenty-four-column import retains all settings',()=>{
    const shot=context.ai33Shot(row(24));

    for(const key of keys)
        assert.equal(shot.camera[key],'QA '+key);
});

test('Structured rows reject unsupported column counts',()=>{
    for(const count of [2,3,4,5,6,7]){
        assert.throws(
            ()=>context.ai33Shot(row(count))
        );
    }

    assert.throws(
        ()=>context.ai33Shot(row(24)+' | extra')
    );
});

test('Expanded setting lengths are bounded',()=>{
    for(const key of expandedKeys){
        const values=Array(23).fill('');
        const index=keys.indexOf(key);

        values[index]='x'.repeat(250);

        assert.equal(
            context.ai33Shot(
                ['Boundary',...values].join('|')
            ).camera[key].length,
            250
        );

        values[index]='x'.repeat(251);

        assert.throws(
            ()=>context.ai33Shot(
                ['Oversized',...values].join('|')
            )
        );
    }
});

test('Empty descriptions are rejected',()=>{
    assert.throws(
        ()=>context.ai33Shot(
            [' ',...Array(23).fill('')].join('|')
        )
    );
});

test('Expanded serialization round trip preserves settings',()=>{
    const original=context.ai33Shot(row(24));

    const serialized=context.ai35Serialize(original);

    assert.equal(serialized.split('|').length,24);

    assert.deepEqual(
        clone(context.ai33Shot(serialized)),
        clone(original)
    );
});

test('Serialization preserves independent filter positions',()=>{
    const shot={
        text:'Optical filters',
        camera:{
            nd:'VND 2–5 stops',
            mist:'Black Mist 1/4',
            cpl:'Circular polarizer'
        }
    };

    const restored=context.ai33Shot(
        context.ai35Serialize(shot)
    );

    for(const key of ['nd','mist','cpl'])
        assert.equal(
            restored.camera[key],
            shot.camera[key]
        );
});

test('Named Markdown table imports expanded settings',()=>{
    const markdown=[
        '| Shot | FPS | ND / VND filter | Mist filter | LUT | Audio | CPL filter |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        '| Detail | 24 | VND | 1/4 | QA LUT | Mic | QA CPL |'
    ].join('\n');

    const rows=context.ai35Table(markdown);

    assert.equal(rows.length,1);

    const camera=context.ai33Shot(rows[0]).camera;

    assert.equal(camera.fps,'24');
    assert.equal(camera.nd,'VND');
    assert.equal(camera.mist,'1/4');
    assert.equal(camera.lut,'QA LUT');
    assert.equal(camera.audio,'Mic');
    assert.equal(camera.cpl,'QA CPL');
});

test('Named import recognizes filter and audio aliases',()=>{
    const markdown=[
        '| Shot | FPS | VND filter | Mist | Lookup table | Audio setup | Circular polarizing filter |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        '| Detail | 24 | ND8 | 1/8 | Test LUT | Mic | CPL |'
    ].join('\n');

    const rows=context.ai35Table(markdown);

    assert.equal(rows.length,1);

    const camera=context.ai33Shot(rows[0]).camera;

    assert.equal(camera.nd,'ND8');
    assert.equal(camera.mist,'1/8');
    assert.equal(camera.lut,'Test LUT');
    assert.equal(camera.audio,'Mic');
    assert.equal(camera.cpl,'CPL');
});

test('Worksheet and editor field definitions match',()=>{
    const printable=JSON.parse(
        line('const fields=',worksheet)
            .replace('const fields=','')
            .replace(/;$/,'')
    );

    assert.deepEqual(printable,fields);
});

test('Displayed import order contains twenty-four columns',()=>{
    const order=vm.runInContext('ai35Order',context);
    assert.equal(order.split('|').length,24);
});

test('Grouped editors contain every setting exactly once',()=>{
    for(const prefix of ['','ai34-edit-']){
        const html=context.ai33GroupedFields({},prefix);

        assert.equal(
            (html.match(/<fieldset /g)||[]).length,
            4
        );

        for(const key of keys){
            assert.equal(
                html.split(`name="${prefix}${key}"`)
                    .length-1,
                1,
                key
            );
        }
    }
});

console.log(
    `=== WF-005 COMPATIBILITY TESTS PASSED: ${passed} ===`
);
