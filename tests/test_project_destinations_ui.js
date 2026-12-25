const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/v30.js', 'utf8');

const start = source.indexOf(
    'function aiProjectApprovalOptions('
);
const end = source.indexOf(
    'function aiApproval(', start
);

assert(start >= 0 && end > start);

const context = vm.createContext({
    state: {projects: []},
    esc: String
});

vm.runInContext(source.slice(start, end), context);

const options = context.aiProjectApprovalOptions;

const active = {
    id: 'stitch-fix',
    title: 'Stitch Fix Unboxing',
    archived: false
};

const archived = {
    id: 'old-project',
    title: 'Archived production',
    archived: true
};

const unbound = {
    id: 'unbound',
    title: 'Unbound Development Video'
};

function assertPlaceholder(html) {
    assert.match(
        html,
        /^<option value="" disabled selected>/
    );
    assert.equal(
        (html.match(/\bselected\b/g) || []).length,
        1
    );
}

// Reproduce the original single-project situation.
context.state.projects = [active, archived];

let html = options('', false);

assertPlaceholder(html);
assert(html.includes('Stitch Fix Unboxing'));
assert(!html.includes('Archived production'));

console.log('PASS single active project is not auto-selected');

// Multiple active projects.
context.state.projects = [active, archived, unbound];

html = options('', false);

assertPlaceholder(html);
assert(html.includes('Stitch Fix Unboxing'));
assert(html.includes('Unbound Development Video'));

console.log('PASS multiple projects require explicit selection');

// General production planning.
html = options('', true);

assertPlaceholder(html);
assert(html.includes('value="new"'));
assert(html.includes('value="calendar"'));

console.log('PASS new project and calendar choices remain available');

// Linked project stays selected.
for (const plan of [false, true]) {
    html = options('unbound', plan);

    assert.match(html, /value="unbound"\s+selected/);
    assert(!html.includes('stitch-fix'));
    assert(!html.includes('value="new"'));
    assert(!html.includes('value="calendar"'));
}

console.log('PASS linked project isolation');

// Archived and missing linked projects.
assert.equal(options('old-project', true), '');
assert.equal(options('missing-project', false), '');

console.log('PASS archived and missing linked projects excluded');

// No active projects.
context.state.projects = [archived];

html = options('', true);

assertPlaceholder(html);
assert(html.includes('value="new"'));
assert(html.includes('value="calendar"'));
assert(!html.includes('old-project'));

console.log('PASS new project available without active projects');

context.state.projects = [];

assertPlaceholder(options('', false));
assertPlaceholder(options('', true));

console.log('PASS empty workspace destination handling');

console.log('=== WF-001B DESTINATION TESTS PASSED ===');
