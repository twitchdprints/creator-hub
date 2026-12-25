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
