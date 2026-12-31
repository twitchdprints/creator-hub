'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js', 'utf8');

function section(start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);

    assert.ok(first >= 0, 'Missing start: ' + start);
    assert.ok(last > first, 'Missing end: ' + end);

    return source.slice(first, last);
}

const context = vm.createContext({});

vm.runInContext(
    section(
        'const productionTypes=',
        'function archivedProjectDetail(p)'
    ) +
    section(
        "const starter=['Charge camera batteries'",
        'function addSamples()'
    ),
    context
);

const legacy = {
    id: 'legacy-project',
    title: 'Legacy production',
    type: 'YouTube video',
    status: 'Planning',
    shots: [],
    checklist: []
};

const photo = {
    ...legacy,
    productionType: 'Photography',
    type: 'Other'
};

const video = {
    ...legacy,
    productionType: 'Videography'
};

const hybrid = {
    ...legacy,
    productionType: 'Hybrid'
};

const checklist = project =>
    Array.from(context.projectStarterChecklist(project));

let passed = 0;

function test(name, fn) {
    fn();
    passed++;
    console.log('PASS:', name);
}

test('Legacy project remains unclassified', () => {
    assert.equal(
        context.projectProductionType(legacy), ''
    );

    assert.equal(
        context.projectClassificationLabel(legacy),
        'YouTube video'
    );

    assert.equal(
        Object.hasOwn(legacy, 'productionType'),
        false
    );
});

test('All three classifications recognized', () => {
    for (const project of [photo, video, hybrid]) {
        assert.equal(
            context.projectProductionType(project),
            project.productionType
        );
    }
});

test('Invalid classifications safely ignored', () => {
    for (const value of [
        '', null, true, 123, [], {}, 'Unknown'
    ]) {
        assert.equal(
            context.projectProductionType({
                ...legacy,
                productionType: value
            }),
            ''
        );
    }
});

test('Classification and content labels remain separate', () => {
    assert.equal(
        context.projectClassificationLabel(photo),
        'Photography · Other'
    );

    assert.equal(
        context.projectClassificationLabel(video),
        'Videography · YouTube video'
    );

    assert.equal(
        context.projectClassificationLabel(hybrid),
        'Hybrid · YouTube video'
    );
});

test('Production-aware checklist headings', () => {
    assert.equal(
        context.projectChecklistLabel(photo),
        'Photography checklist'
    );

    assert.equal(
        context.projectChecklistLabel(video),
        'Filming checklist'
    );

    assert.equal(
        context.projectChecklistLabel(hybrid),
        'Production checklist'
    );

    assert.equal(
        context.projectChecklistLabel(legacy),
        'Filming checklist'
    );
});

test('Original videography checklist preserved', () => {
    assert.deepEqual(checklist(video), [
        'Charge camera batteries',
        'Format / prepare memory cards',
        'Check audio and lighting',
        'Confirm exposure and white balance',
        'Capture required B-roll',
        'Back up footage'
    ]);
});

test('Legacy checklist matches videography', () => {
    assert.deepEqual(
        checklist(legacy),
        checklist(video)
    );
});

test('Photography checklist contains relevant tasks', () => {
    const items = checklist(photo);

    assert.equal(items.length, 7);
    assert.ok(items.includes('Capture required photographs'));
    assert.ok(items.includes('Back up photographs'));
    assert.ok(!items.includes('Capture required B-roll'));
});

test('Hybrid checklist covers photo and video', () => {
    const items = checklist(hybrid);

    assert.equal(items.length, 7);
    assert.ok(items.includes('Capture required photographs'));
    assert.ok(items.includes('Capture required video and B-roll'));
    assert.ok(items.includes('Back up photographs and footage'));
});

test('Starter checklists return independent copies', () => {
    for (const project of [legacy, photo, video, hybrid]) {
        const original = checklist(project);

        const draft = context.projectStarterChecklist(project);
        draft.push('Creator-defined task');

        assert.deepEqual(
            checklist(project),
            original
        );
    }
});

test('Classification helpers do not mutate project records', () => {
    const project = {
        ...photo,
        checklist: [
            {
                id: 'custom-task',
                text: 'Keep my custom task',
                done: true
            }
        ]
    };

    const before = JSON.stringify(project);

    context.projectProductionType(project);
    context.projectClassificationLabel(project);
    context.projectChecklistLabel(project);
    context.projectStarterChecklist(project);

    assert.equal(
        JSON.stringify(project),
        before
    );
});

console.log(
    `=== WF-002 FRONTEND TESTS PASSED: ${passed} ===`
);
