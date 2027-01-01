'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync('static/app.js', 'utf8');
const camera = fs.readFileSync('static/v30.js', 'utf8');

function section(source, start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);

    assert(first >= 0, 'Missing start: ' + start);
    assert(last > first, 'Missing end: ' + end);

    return source.slice(first, last);
}

const clone = x => JSON.parse(JSON.stringify(x));

const library = {
    id: 'preset-cinematic',
    name: 'Cinematic B-Roll',
    camera: 'Canon EOS R50 V',
    lens: 'Sigma 18-50mm',
    resolution: '4K',
    fps: '24',
    shutter: '1/50',
    aperture: 'f/2.8',
    iso: '800',
    wb: '5600K',
    profile: 'Canon Log 3',
    focus: 'Manual',
    stabilization: 'Off',
    orientation: 'Landscape',
    focal: '35mm',
    nd: 'ND8',
    lighting: 'Do not inherit',
    movement: 'Do not inherit',
    duration: 'Do not inherit',
    mist: '1/4',
    cpl: 'Circular polarizer',
    lut: 'Example LUT',
    audio: 'Example audio',
    notes: 'Private preset notes'
};

const secondPreset = {
    ...library,
    id: 'preset-slow',
    name: 'Slow Motion',
    fps: '60',
    shutter: '1/125'
};

const state = {
    presets: [library, secondPreset],
    projects: []
};

const context = vm.createContext({
    state,
    copy: clone,
    esc: value => String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
});

const fields = camera.split('\n').find(
    line => line.startsWith('const ai33Fields=')
);

assert(fields);

vm.runInContext(
    fields + '\n' +
    section(
        camera,
        'const ai35Technical=',
        'function ai35Serialize('
    ) +
    section(
        app,
        'function projectDefaultPresetField(',
        'function projectModal('
    ) +
    section(
        app,
        'function projectManualTask(',
        "document.addEventListener('submit'"
    ),
    context
);

const snapshot = preset =>
    context.projectPresetSnapshot(preset);

const select = (project, choice, presets) =>
    context.projectDefaultPresetSelection(
        project, choice, presets
    );

const createTask = (project, kind, id) =>
    context.projectManualTask(
        project, kind, 'Synthetic task', id
    );

const project = {
    id: 'project-one',
    defaultCameraPreset: snapshot(library)
};

let passed = 0;

function test(name, fn) {
    fn();
    passed++;
    console.log('PASS:', name);
}

test('Library camera fields map to shot settings', () => {
    const settings = snapshot(library).settings;

    assert.equal(settings.body, library.camera);
    assert.equal(settings.preset, library.name);
    assert.equal(settings.fps, '24');
    assert.equal(settings.iso, '800');
    assert.equal(settings.nd, 'ND8');
});

test('Shot-specific and unsupported settings excluded', () => {
    const settings = snapshot(library).settings;

    for (const key of [
        'lighting', 'movement', 'duration',
        'notes',
        'exposure', 'id', 'name', 'camera'
    ]) {
        assert(!Object.hasOwn(settings, key), key);
    }
});

test('Expanded settings independently inherited', () => {
    const settings = snapshot(library).settings;
    const shot = createTask(project,'shots','expanded');

    for(const key of ['nd','mist','cpl','lut','audio']){
        assert.equal(settings[key],library[key]);
        assert.equal(shot.camera[key],library[key]);
    }

    shot.camera.cpl = 'Different polarizer';

    assert.equal(
        project.defaultCameraPreset.settings.cpl,
        library.cpl
    );
});

test('Empty expanded settings remain optional', () => {
    for(const key of ['mist','lut','audio','cpl']){
        const settings = snapshot({
            ...library,
            [key]: '   '
        }).settings;

        assert(!Object.hasOwn(settings,key),key);
    }
});

test('Empty settings omitted and lengths bounded', () => {
    const settings = snapshot({
        ...library,
        iso: '   ',
        lens: 'x'.repeat(300)
    }).settings;

    assert(!Object.hasOwn(settings, 'iso'));
    assert.equal(settings.lens.length, 250);
});

test('Invalid library presets rejected', () => {
    for (const preset of [
        null,
        {},
        {...library, id: ''},
        {...library, id: 'x'.repeat(201)},
        {...library, name: ''},
        {...library, camera: '   '}
    ]) {
        assert.equal(snapshot(preset), null);
    }
});

test('Snapshot independent of library edits', () => {
    const source = clone(library);
    const saved = snapshot(source);

    source.iso = '3200';
    source.name = 'Renamed preset';

    assert.equal(saved.settings.iso, '800');
    assert.equal(saved.settings.preset, library.name);
});

test('Legacy manual shot has no camera property', () => {
    const shot = createTask({}, 'shots', 'legacy');

    assert.deepEqual(clone(shot), {
        id: 'legacy',
        text: 'Synthetic task',
        done: false
    });
});

test('New manual shot inherits saved settings', () => {
    const shot = createTask(project, 'shots', 'shot-one');

    assert.deepEqual(
        clone(shot.camera),
        clone(project.defaultCameraPreset.settings)
    );
});

test('Checklist tasks do not inherit camera settings', () => {
    const task = createTask(
        project, 'checklist', 'check-one'
    );

    assert(!Object.hasOwn(task, 'camera'));
});

test('New shots have independent settings', () => {
    const first = createTask(project, 'shots', 'first');
    const second = createTask(project, 'shots', 'second');

    first.camera.iso = '1600';

    assert.equal(second.camera.iso, '800');
    assert.equal(
        project.defaultCameraPreset.settings.iso,
        '800'
    );
});

test('Replacing default affects future shots only', () => {
    const target = clone(project);
    const first = createTask(target, 'shots', 'first');

    target.defaultCameraPreset = snapshot(secondPreset);

    const second = createTask(target, 'shots', 'second');

    assert.equal(first.camera.fps, '24');
    assert.equal(second.camera.fps, '60');
});

test('Removing default affects future shots only', () => {
    const target = clone(project);
    const first = createTask(target, 'shots', 'first');

    delete target.defaultCameraPreset;

    const second = createTask(target, 'shots', 'second');

    assert.equal(first.camera.iso, '800');
    assert(!Object.hasOwn(second, 'camera'));
});

test('Keep default works without library record', () => {
    const result = select(project, 'keep', []);

    assert.equal(result.ok, true);

    assert.deepEqual(
        clone(result.snapshot),
        clone(project.defaultCameraPreset)
    );

    result.snapshot.settings.iso = '6400';

    assert.equal(
        project.defaultCameraPreset.settings.iso,
        '800'
    );
});

test('Explicit library selection refreshes snapshot', () => {
    const updated = {...library, iso: '3200'};

    const result = select(
        project,
        'library:' + library.id,
        [updated]
    );

    assert.equal(result.ok, true);
    assert.equal(result.snapshot.settings.iso, '3200');
    assert.equal(
        project.defaultCameraPreset.settings.iso,
        '800'
    );
});

test('No default selection is valid', () => {
    const result = select(project, '', []);

    assert.equal(result.ok, true);
    assert.equal(result.snapshot, null);
});

test('Invalid selection cannot clear saved default', () => {
    for (const choice of [
        undefined, null, true, 'unknown',
        'library:missing'
    ]) {
        assert.equal(
            select(project, choice, state.presets).ok,
            false
        );
    }

    assert.equal(select({}, 'keep', []).ok, false);
});

test('New project selector defaults to no preset', () => {
    const html = context.projectDefaultPresetField({});

    assert(html.includes('value="" selected'));
    assert(html.includes('No default preset'));
    assert(html.includes('library:preset-cinematic'));
});

test('Existing project selector keeps saved default', () => {
    const html = context.projectDefaultPresetField(project);

    assert(html.includes('value="keep" selected'));
    assert(html.includes('Cinematic B-Roll'));
});

test('Deleted library preset remains available as snapshot', () => {
    const original = state.presets;

    try {
        state.presets = [];

        const html =
            context.projectDefaultPresetField(project);

        assert(html.includes('value="keep" selected'));
        assert(html.includes('No usable presets'));
        assert(html.includes('Cinematic B-Roll'));
    } finally {
        state.presets = original;
    }
});

test('Preset labels are safely escaped', () => {
    const original = state.presets;

    try {
        state.presets = [{
            ...library,
            name: '<script>unsafe</script>'
        }];

        const html =
            context.projectDefaultPresetField({});

        assert(!html.includes('<script>'));
        assert(html.includes('&lt;script&gt;'));
    } finally {
        state.presets = original;
    }
});

test('Helpers do not mutate original project or library', () => {
    const before = JSON.stringify({project, library});

    snapshot(library);
    select(project, 'keep', []);
    select(project, 'library:' + library.id, [library]);
    createTask(project, 'shots', 'independent');
    context.projectDefaultPresetField(project);

    assert.equal(
        JSON.stringify({project, library}),
        before
    );
});

console.log(
    `=== WF-003 FRONTEND TESTS PASSED: ${passed} ===`
);
