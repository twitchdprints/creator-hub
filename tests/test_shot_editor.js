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

vm.runInContext(fieldsSource + '\n' + editorSource, ctx);

(async () => {
    const keys = Array.from(
        vm.runInContext('ai33Fields.map(x=>x[0])', ctx)
    );

    assert.equal(keys.length, 19);
    assert.equal(new Set(keys).size, 19);

    ctx.ai33EditShot(project, shot);

    assert(html.includes('unbound-shot-grid'));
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

    assert.equal(await save(form), true);
    assert.equal(shot.text, 'Updated shot');
    assert.equal(shot.camera.iso, '1600');
    assert.equal(Object.keys(shot.camera).length, 19);
    assert.equal(shot.done, true);
    assert.equal(shot.id, 'shot2');
    assert.equal(previous.camera.iso, '800');

    assert.equal(await save({...form, text: ''}), false);
    assert.equal(await save({...form, iso: 'x'.repeat(251)}), false);
    assert.equal(writes, 1);

    console.log('PASS compact shot editor, 19 fields, preset wiring, validation and shot preservation');
})().catch(e => {
    console.error(e);
    process.exitCode = 1;
});
