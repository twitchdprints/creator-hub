const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('static/v30.js', 'utf8');
const lines = src.split('\n');

const fieldsSource = lines.find(
    x => x.startsWith('const ai33Fields=')
);
const editorSource = lines.find(
    x => x.startsWith('function ai33EditShot(')
);

assert(fieldsSource && editorSource);

const previous = {
    id: 'shot1',
    text: 'Previous shot',
    camera: {iso: '800'}
};

const shot = {
    id: 'shot2',
    text: 'Original description',
    done: true,
    camera: {iso: '400'}
};

const project = {
    id: 'project1',
    shots: [previous, shot]
};

const state = {projects: [project]};

let html = '';
let save;
let presetPrevious;
let boundPrevious;
let writes = 0;

const ctx = vm.createContext({
    esc: value => String(value),
    field: (label, name, value) =>
        `<input name="${name}" value="${value}">`,
    openModal: (title, fields, callback) => {
        assert.equal(title, 'Edit shot');
        html = fields;
        save = callback;
    },
    ai35PresetTools: (prefix, previous) => {
        presetPrevious = previous;
        return '<div>Preset tools</div>';
    },
    ai35BindPreset: (prefix, suffix, previous) => {
        boundPrevious = previous;
    },
    toast: () => {},
    update: async fn => {
        writes++;
        fn(state);
        return true;
    }
});

const groupStart = src.indexOf('const ai33FieldGroups =');
const groupEnd = src.indexOf('function ai33Workload(){',groupStart);

assert(groupStart >= 0 && groupEnd > groupStart);

vm.runInContext(
    fieldsSource + '\n' +
    src.slice(groupStart,groupEnd) + '\n' +
    editorSource,
    ctx
);

(async () => {
    const keys = Array.from(
        vm.runInContext('ai33Fields.map(x=>x[0])', ctx)
    );

    assert.equal(keys.length, 23);
    assert.deepEqual(keys.slice(-4), [
        'mist','lut','audio','cpl'
    ]);
    assert.equal(new Set(keys).size, 23);

    ctx.ai33EditShot(project, shot);

    assert(html.includes('unbound-shot-grid'));
    assert.equal((html.match(/<fieldset /g)||[]).length,4);

    for(const group of [
        'Camera & capture',
        'Color & filters',
        'Focus & recording',
        'Creative direction'
    ]){
        assert(html.includes(group),group);
    }
    assert(html.includes('name="text"'));

    for (const key of keys) {
        assert(html.includes(`name="${key}"`), key);
    }

    assert.equal(presetPrevious, previous);
    assert.equal(boundPrevious, previous);

    const form = Object.fromEntries(
        keys.map(k => [k, 'Test ' + k])
    );

    form.text = 'Updated shot';
    form.iso = '1600';
    form.nd = 'VND 2–5 stops';
    form.mist = 'Black Mist 1/4';
    form.cpl = 'Circular polarizer';
    form.lut = 'QA LUT';
    form.audio = 'External microphone';

    assert.equal(await save(form), true);
    assert.equal(shot.text, 'Updated shot');
    assert.equal(shot.camera.iso, '1600');
    assert.equal(Object.keys(shot.camera).length, 23);
    assert.equal(shot.camera.nd,'VND 2–5 stops');
    assert.equal(shot.camera.mist,'Black Mist 1/4');
    assert.equal(shot.camera.cpl,'Circular polarizer');
    assert.equal(shot.camera.lut,'QA LUT');
    assert.equal(shot.camera.audio,'External microphone');
    assert.equal(shot.done, true);
    assert.equal(shot.id, 'shot2');
    assert.equal(previous.camera.iso, '800');

    assert.equal(await save({...form, text: ''}), false);
    assert.equal(await save({...form, iso: 'x'.repeat(251)}), false);
    for(const key of ['mist','lut','audio','cpl']){
        assert.equal(
            await save({...form,[key]:'x'.repeat(251)}),
            false
        );
    }

    assert.equal(writes, 1);

    console.log('PASS grouped shot editor, 23 fields, independent filters, preset wiring, validation and shot preservation');
})().catch(e => {
    console.error(e);
    process.exitCode = 1;
});
