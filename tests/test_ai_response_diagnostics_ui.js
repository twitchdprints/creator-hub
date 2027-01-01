const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/v30.js', 'utf8');
const start = source.indexOf('function ai32IncompleteReason(');
const end = source.indexOf('function ai32ImportWarning(', start);

assert(start >= 0 && end > start);

const context = vm.createContext({});
vm.runInContext(source.slice(start, end), context);

const reason = context.ai32IncompleteReason;

assert.match(reason('max_output_tokens'), /token budget/i);
assert.match(reason('content_filter'), /content filtering/i);
assert.match(reason('local_character_limit'), /character limit/i);
assert.match(reason('provider_not_completed'), /did not complete/i);
assert.match(reason(undefined), /reason unavailable/i);
assert.match(reason('unknown'), /reason unavailable/i);

console.log('PASS specific diagnostic messages');
console.log('=== WF-001 DIAGNOSTICS UI TESTS PASSED ===');

// WF001_PERSISTENCE_TESTS

function diagnosticSection(start, end) {
    const a = source.indexOf(start);
    const b = source.indexOf(end, a + start.length);
    assert(a >= 0 && b > a);
    return source.slice(a, b);
}

vm.runInContext(
    diagnosticSection(
        'function ai32Incomplete(',
        'function ai32IncompleteReason('
    ),
    context
);

vm.runInContext(
    diagnosticSection(
        'function ai32ConversationMarkup(',
        'function ai32SetConversationOrder('
    ),
    context
);

context.aiModes = {chat: 'Ask anything'};
context.aiConversationOrder = 'newest';
context.esc = String;
context.ai31Markdown = String;

const cases = [
    ['max_output_tokens', /token budget/i],
    ['content_filter', /content filtering/i],
    ['local_character_limit', /character limit/i],
    ['provider_not_completed', /did not complete/i],
    ['provider_incomplete', /reason unavailable/i],
    [undefined, /reason unavailable/i]
];

for (const [reasonCode, expected] of cases) {
    const turn = {
        question: 'Create a production plan',
        answer: 'Partial plan\n[Response reached output limit.]',
        mode: 'chat'
    };

    if (reasonCode !== undefined)
        turn.incompleteReason = reasonCode;

    // Simulate restoring a persisted conversation.
    const restored = JSON.parse(JSON.stringify(turn));
    context.aiHistory = [restored];

    const markup = context.ai32ConversationMarkup();

    assert.match(markup, expected);
    assert.match(markup, /before importing/i);
    assert(!markup.includes('[Response reached output limit.]'));

    const exported = context.ai32ExportAnswer(restored);

    assert.match(exported, expected);
    assert(context.ai32Incomplete(exported));
    assert(exported.includes('[Response reached output limit.]'));

    console.log('PASS persistence and export:', reasonCode || 'legacy');
}

const completeTurn = {
    question: 'Create a plan',
    answer: 'Complete production plan',
    mode: 'chat'
};

context.aiHistory = [completeTurn];

assert(!context.ai32Incomplete(completeTurn.answer));
assert.equal(
    context.ai32ExportAnswer(completeTurn),
    completeTurn.answer
);

assert(!context.ai32ConversationMarkup().includes('before importing'));

console.log('PASS complete response remains unchanged');
console.log('=== PERSISTENT DIAGNOSTICS TESTS PASSED ===');

// RC16 STRUCTURAL DIAGNOSTIC TESTS

vm.runInContext(
    diagnosticSection(
        'function ai32ResponseDiagnostic(',
        'function ai32ExportAnswer('
    ),
    context
);

// These cases isolate diagnostic classification from
// the separately tested content validation engine.
const recoverable = [
    '[[TITLE]]',
    'Synthetic project',
    '[[CHECKLIST]]',
    'Prepare camera',
    '[[END]]'
].join('\n');

context.ai36ValidateRecovery = answer => ({
    status: 'recoverable',
    original: answer
});

function turn(answer, reason) {
    return {
        question: 'Generate production plan',
        answer,
        mode: 'chat',
        ...(reason ? {incompleteReason: reason} : {})
    };
}

let item = turn(recoverable);
let diagnostic = context.ai32ResponseDiagnostic(item);

assert.equal(diagnostic.kind, 'recoverable');
assert.match(diagnostic.message, /recoverable formatting/i);

console.log('PASS: Structural recovery correctly identified');

context.aiHistory = [item];

assert.match(
    context.ai32ConversationMarkup(),
    /recoverable formatting/i
);

assert(
    !context.ai32ConversationMarkup()
        .includes('reason unavailable')
);

console.log('PASS: Misleading provider diagnostic removed');

const exported = context.ai32ExportAnswer(item);

assert(exported.startsWith(recoverable));
assert.match(exported, /recoverable formatting/i);
assert(!exported.includes('[Response reached output limit.]'));
assert(context.ai32Incomplete(exported));

console.log('PASS: Structural export preserves original and import guard');

context.ai36ValidateRecovery = () => ({
    status: 'blocked',
    reason: 'invalid_shot'
});

diagnostic = context.ai32ResponseDiagnostic(item);

assert.equal(diagnostic.kind, 'invalid_content');

console.log('PASS: Invalid recovered content distinguished');

item = turn([
    '[[CHECKLIST]]',
    'Prepare camera'
].join('\n'));

diagnostic = context.ai32ResponseDiagnostic(item);

assert.equal(diagnostic.kind, 'unfinished');

console.log('PASS: Unfinished final section distinguished');

item = turn([
    '[[CHECKLIST]]',
    'First task',
    '[[CHECKLIST]]',
    'Repeated task',
    '[[END]]'
].join('\n'));

diagnostic = context.ai32ResponseDiagnostic(item);

assert.equal(diagnostic.kind, 'invalid_structure');

console.log('PASS: Ambiguous structured response distinguished');

for (const [reasonCode, expected] of cases) {
    if (!reasonCode) continue;

    item = turn(recoverable, reasonCode);
    diagnostic = context.ai32ResponseDiagnostic(item);

    assert.equal(diagnostic.kind, 'provider');
    assert.match(diagnostic.message, expected);

    const exported = context.ai32ExportAnswer(item);

    assert.match(exported, expected);
    assert(context.ai32Incomplete(exported));

    console.log('PASS: Provider diagnostic takes precedence:', reasonCode);
}

context.ai36ValidateRecovery = () => ({
    status: 'recoverable'
});

context.aiHistory = [
    turn(recoverable),
    turn('Complete follow-up response')
];

const historyBefore = JSON.stringify(context.aiHistory);

assert.match(
    context.ai32ConversationMarkup(),
    /only for the latest response/i
);

assert.equal(
    JSON.stringify(context.aiHistory),
    historyBefore
);

console.log('PASS: Earlier response guidance and history preservation');

assert.equal(
    context.ai32ResponseDiagnostic(turn('Complete response')),
    null
);

console.log('PASS: Complete responses remain unaffected');

console.log('=== RC16 STRUCTURAL DIAGNOSTIC TESTS PASSED ===');
