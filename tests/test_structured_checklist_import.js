const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync('static/v30.js', 'utf8');
const ctx = vm.createContext({});

function section(start, end) {
    const a = code.indexOf(start);
    const b = code.indexOf(end, a + start.length);
    assert.ok(a >= 0 && b > a);
    return code.slice(a, b);
}

function loadFunction(name) {
    const lines = code.split('\n');

    const start = lines.findIndex(
        line => line.startsWith('function ' + name + '(')
    );

    assert.ok(start >= 0, 'Missing function: ' + name);

    if (lines[start].trimEnd().endsWith('}')) {
        vm.runInContext(lines[start], ctx);
        return;
    }

    const end = lines.findIndex(
        (line, index) => index > start && line.trimEnd() === '}'
    );

    assert.ok(end > start, 'Missing function end: ' + name);

    vm.runInContext(
        lines.slice(start, end + 1).join('\n'),
        ctx
    );
}

for (const name of [
    'ai32Incomplete',
    'ai31Cells',
    'ai31Separator',
    'ai31Lines',
    'ai31Candidates',
    'ai33Lines',
    'ai33Block',
    'ai35ApprovalRows'
]) {
    loadFunction(name);
}

vm.runInContext(
    section(
        'function ai36MarkdownSections(',
        'function ai33Draft('
    ),
    ctx
);

function extract(source, manual = false) {
    return Array.from(
        ctx.ai35ApprovalRows(source, 'checklist', manual),
        row => row.text
    );
}

// Preserve existing unstructured checklist behavior.
assert.deepEqual(
    extract([
        '### Filming checklist',
        '- Charge battery',
        '2. Prepare lighting',
        '- [ ] Clean lens'
    ].join('\n')),
    [
        'Charge battery',
        'Prepare lighting',
        'Clean lens'
    ]
);

console.log('PASS: Legacy checklist extraction');

// Checklist items from the live RC.11.1 AI response.
const expected = [
    'Set up dark background to maintain minimalist style, minimize visual distractions',
    'Ensure lighting is soft, directional with strong shadows for mood, avoid harsh or frontal lights',
    'Use stationary tripod setups for stable, smooth shots, avoid handheld movement to maintain calm tone'
];

const liveFixture = [
    '### Recommended Camera Settings',
    '- Resolution: 4K',
    '- Frame Rate: 23.98 fps',
    '- Shutter Speed: 1/50',
    '',
    '[[SHOTCARDS]]',
    'Hands typing | 50mm | 23.98 | 1/50 | f/2.8',
    '[[END]]',
    '',
    '---',
    '',
    '### Production Checklist',
    '[[CHECKLIST]]',
    ...expected,
    '[[END]]',
    '',
    'Review the plan before filming.'
].join('\n');

assert.equal(ctx.ai32Incomplete(liveFixture), false);

const actual = extract(liveFixture);

console.log('Expected checklist items:', expected.length);
console.log('Detected checklist items:', actual.length);

assert.deepEqual(
    actual,
    expected,
    'Structured plain-text checklist extraction failed'
);

console.log('PASS: Live-response checklist regression');

// Structured blocks must remain isolated from other text.
assert.deepEqual(
    extract(liveFixture, true),
    expected
);

console.log('PASS: Unrelated prose excluded');

// Structured checklist prefixes are normalized.
assert.deepEqual(
    extract([
        '[[CHECKLIST]]',
        '- Charge battery',
        '2. Prepare lighting',
        '- [ ] Clean lens',
        '[x] Check storage',
        '[[END]]'
    ].join('\n')),
    [
        'Charge battery',
        'Prepare lighting',
        'Clean lens',
        'Check storage'
    ]
);

console.log('PASS: Structured checklist prefix normalization');

// An explicitly empty block must not import unrelated tasks.
assert.deepEqual(
    extract([
        '### Filming checklist',
        '- Unrelated task',
        '[[CHECKLIST]]',
        '[[END]]'
    ].join('\n')),
    []
);

console.log('PASS: Explicit empty checklist respected');

// Existing incomplete-response protection.
assert.equal(
    ctx.ai32Incomplete(
        '[[CHECKLIST]]\nCharge battery'
    ),
    true
);

console.log('PASS: Incomplete-response protection');


// Reject incomplete imports directly, even in manual mode.
for (const manual of [false, true]) {
    assert.deepEqual(
        extract('[[CHECKLIST]]\nCharge battery', manual),
        []
    );

    assert.deepEqual(
        extract(
            '[[CHECKLIST]]\nCharge battery\n[[END]]\n'
            + '[Response reached output limit.]',
            manual
        ),
        []
    );
}

console.log('PASS: Incomplete checklist imports blocked');

// Windows line endings and blank lines.
assert.deepEqual(
    extract(liveFixture.replace(/\n/g, '\r\n')),
    expected
);

assert.deepEqual(
    extract([
        '[[CHECKLIST]]',
        '',
        'Charge battery',
        '',
        'Prepare lighting',
        '',
        '[[END]]'
    ].join('\n')),
    ['Charge battery', 'Prepare lighting']
);

console.log('PASS: Windows line endings and blank lines');

console.log('=== STRUCTURED CHECKLIST TESTS PASSED ===');
