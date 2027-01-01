const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/v30.js', 'utf8');

function section(start, end) {
    const a = source.indexOf(start);
    const b = source.indexOf(end, a + start.length);
    assert.ok(a >= 0 && b > a, 'Expected source section missing');
    return source.slice(a, b);
}

const notices = [];
const context = vm.createContext({
    aiBusy: false,
    ai32Current: () => null,
    aiLast: '',
    toast: message => notices.push(message),
    ai36ProjectMetadata: () => ({
            productionType: '',
            format: '',
            date: '',
            issues: []
        }),
        ai36PlanDraft: () => {
        throw Error('Reached normal production review');
    },
    ai35Marked: () => {
        throw Error('Reached normal production review');
    },
    state: {projects: []},
    esc: String,
    field: () => '',
    selectField: () => '',
    types: ['YouTube video'],
    productionTypes: ['Photography', 'Videography', 'Hybrid'],
    openModal: (title, html) => {
        assert.equal(title, 'Review and approve project tasks');
        assert.match(html, /value="new"/);
        assert.match(html, /disabled selected/);
        assert(!html.includes('value="calendar"'));
        throw Error('Reached normal task review');
    }
});

vm.runInContext(
    section('function ai32Incomplete(', 'function ai32Chats('),
    context
);

vm.runInContext(
    section('function aiProjectApprovalScope(', "document.addEventListener('input'"),
    context
);

vm.runInContext(
    section('function ai33Draft(', 'function ai33ShotDetails('),
    context
);

const incomplete = context.ai32Incomplete;

const completePlan = [
    '[[TITLE]]',
    'Product unboxing',
    '[[END]]',
    '[[CALENDAR]]',
    '2026-12-20 | Filming | Unboxing |',
    '[[END]]'
].join('\n');

const truncatedPlan = [
    '[[CALENDAR]]',
    '2026-12-20 | Filming | Unboxing |',
    '2026-12-21 | Edit',
    '[Response reached output limit.]'
].join('\n');

assert.equal(incomplete(completePlan), false);
assert.equal(incomplete(truncatedPlan), true);
assert.equal(incomplete(''), false);
assert.equal(incomplete('Manual project notes'), false);
assert.equal(incomplete('[[SHOTCARDS]]\nHero shot'), true);
assert.equal(incomplete('[[CHECKLIST]]\nCharge battery'), true);
assert.equal(incomplete('[[TITLE]]\nTitle\n[[CALENDAR]]'), true);
assert.equal(incomplete('[[TITLE]]\r\nTitle\r\n[[END]]'), false);
assert.equal(incomplete('[Response reached output limit.]'), true);

assert.equal(
    context.ai32CleanAnswer('Draft\n[Response reached output limit.]'),
    'Draft'
);

context.aiLast = truncatedPlan;

context.ai33Draft();
context.aiApproval();

assert.equal(notices.length, 2);

assert.throws(
    () => context.ai33Draft(completePlan),
    /Reached normal production review/
);

assert.throws(
    () => context.ai33Draft(''),
    /Reached normal production review/
);

assert.throws(
    () => context.aiApproval(''),
    /Reached normal task review/
);

console.log('PASS AI truncation detection, legacy response protection, complete plan review and manual workflow access');
