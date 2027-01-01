const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/v30.js', 'utf8');

function extract(start, end) {
    const a = source.indexOf(start);
    const b = source.indexOf(end, a + start.length);

    assert(a >= 0 && b > a);

    return source.slice(a, b);
}

const context = vm.createContext({});

vm.runInContext(
    extract(
        'function ai32Incomplete(',
        'function ai32IncompleteReason('
    ),
    context
);

vm.runInContext(
    extract(
        'function ai36ImportAvailability(',
        'function aiPage('
    ),
    context
);

const availability = context.ai36ImportAvailability;

const complete = [
    '[[TITLE]]',
    'Synthetic production',
    '[[END]]',
    '[[CHECKLIST]]',
    'Prepare camera',
    '[[END]]'
].join('\n');

const malformed = [
    '[[TITLE]]',
    'Synthetic production',
    '[[CHECKLIST]]',
    'Prepare camera',
    '[[END]]'
].join('\n');

const unfinished = [
    '[[CHECKLIST]]',
    'Prepare camera'
].join('\n');

function check(label, answer, turn, blocked) {
    const result = availability(answer, turn);

    assert.equal(result.blocked, blocked, label);

    if (blocked) {
        assert.match(result.message, /unavailable/i);
        assert.match(result.message, /continue the conversation/i);
        assert.match(result.message, /manually reviewed draft/i);
    } else {
        assert.match(result.message, /review shots/i);
        assert.match(result.message, /until you confirm/i);
    }

    console.log('PASS: ' + label);
}

check(
    'Complete structured response enables normal import',
    complete,
    {answer: complete},
    false
);

check(
    'Legacy unstructured response remains importable',
    'Prepare the camera.',
    {answer: 'Prepare the camera.'},
    false
);

check(
    'Recoverable structural error disables normal import',
    malformed,
    {answer: malformed},
    true
);

check(
    'Unfinished final section disables normal import',
    unfinished,
    {answer: unfinished},
    true
);

check(
    'Legacy output limit marker disables normal import',
    '[Response reached output limit.]',
    null,
    true
);

for (const reason of [
    'max_output_tokens',
    'content_filter',
    'local_character_limit',
    'provider_not_completed',
    'provider_incomplete'
]) {
    check(
        'Provider interruption disables import: ' + reason,
        complete,
        {answer: complete, incompleteReason: reason},
        true
    );
}

check(
    'Unknown provider interruption remains protected',
    complete,
    {
        answer: complete,
        incompleteReason: 'unknown_provider_reason'
    },
    true
);

check(
    'Previous incomplete answer does not disable current complete answer',
    complete,
    {
        answer: unfinished,
        incompleteReason: 'max_output_tokens'
    },
    false
);

check(
    'Current malformed answer remains blocked after conversation switch',
    malformed,
    {answer: complete},
    true
);

check(
    'Legacy complete answer without turn metadata supported',
    complete,
    null,
    false
);

check(
    'Complete response with null diagnostic supported',
    complete,
    {answer: complete, incompleteReason: null},
    false
);

const turn = {
    answer: malformed,
    question: 'Create a plan'
};

const before = JSON.stringify(turn);

availability(malformed, turn);

assert.equal(JSON.stringify(turn), before);

console.log('PASS: Original conversation metadata unchanged');

for (const id of ['ai-approve', 'ai33-plan']) {
    const button = source.match(
        new RegExp('<button[^>]*id="' + id + '"[^>]*>')
    );

    assert(button);
    assert(button[0].includes(
        "importAvailability.blocked?'disabled':''"
    ));
    assert(button[0].includes(
        'aria-describedby="ai-import-guidance"'
    ));
}

console.log('PASS: Both import buttons use native disabled conditions');

assert(source.includes(
    'id="ai-import-guidance"'
));

assert(source.includes(
    '${esc(importAvailability.message)}'
));

console.log('PASS: Persistent import guidance is safely rendered');

assert(source.includes('${ai36RecoveryActionMarkup()}'));

for (const id of [
    'ai31-copy',
    'ai-save-report',
    'ai33-empty',
    'ai-import-paste'
]) {
    const button = source.match(
        new RegExp('<button[^>]*id="' + id + '"[^>]*>')
    );

    assert(button, id);
    assert(!button[0].includes('importAvailability.blocked'));
}

console.log('PASS: Recovery and manual response actions remain independent');

console.log('=== RC16 IMPORT AVAILABILITY TESTS PASSED ===');
