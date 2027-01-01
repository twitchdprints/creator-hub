'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(
    'static/v30.js', 'utf8'
);

const start = source.indexOf(
    'function ai32Incomplete('
);

const end = source.indexOf(
    'function ai32CleanAnswer('
);

assert(start >= 0 && end > start);

const ctx = vm.createContext({});

vm.runInContext(
    source.slice(start, end),
    ctx
);

const incomplete = ctx.ai32Incomplete;

assert.equal(typeof incomplete, 'function');

const camera = [
    'Demo product detail',
    '35mm',
    '23.98 fps',
    '1/50',
    'f/4',
    'Soft LED',
    'Static tripod',
    '5 sec',
    'Demo camera',
    'Demo lens',
    '4K',
    '400 starting point',
    '5600K',
    'Standard',
    'Manual',
    'Tripod',
    'Landscape',
    '',
    '',
    '',
    'Demo mist filter',
    'Demo LUT',
    'Demo microphone',
    'Demo CPL filter'
];

assert.equal(camera.length, 24);

const shot = camera.join(' | ');

const title = [
    '[[TITLE]]',
    'Synthetic product review'
];

const description = [
    '[[DESCRIPTION]]',
    'Synthetic cinematic production.'
];

const shots = [
    '[[SHOTCARDS]]',
    shot
];

const checklist = [
    '[[CHECKLIST]]',
    'Prepare camera',
    'Review lighting'
];

const calendar = [
    '[[CALENDAR]]',
    '2030-01-01 | Planning | Prepare | Test fixture'
];

const close = '[[END]]';

const fixtures = [

    {
        name: 'Balanced complete production plan',
        lines: [
            ...title, close,
            ...description, close,
            ...shots, close,
            ...checklist, close,
            ...calendar, close
        ],
        blocked: false
    },

    {
        name: 'Production failure pattern A',
        lines: [
            ...title,
            ...description,
            ...shots, close,
            ...checklist, close,
            ...calendar, close
        ],
        blocked: true
    },

    {
        name: 'Production failure pattern B',
        lines: [
            ...title,
            ...description,
            ...shots,
            ...checklist, close
        ],
        blocked: true
    },

    {
        name: 'Successful shot-only workaround',
        lines: [
            ...shots, close
        ],
        blocked: false
    },

    {
        name: 'Genuinely unfinished final block',
        lines: [
            ...title, close,
            ...shots
        ],
        blocked: true
    },

    {
        name: 'Provider truncation marker',
        lines: [
            ...shots, close,
            '[Response reached output limit.]'
        ],
        blocked: true
    },

    {
        name: 'Malformed structure with provider truncation',
        lines: [
            ...title,
            ...shots, close,
            '[Response reached output limit.]'
        ],
        blocked: true
    },

    {
        name: 'Legacy unstructured response',
        lines: [
            'A short production recommendation.',
            'Prepare your camera and lighting.'
        ],
        blocked: false
    },

    {
        name: 'Markers inside fenced example',
        lines: [
            '```text',
            '[[TITLE]]',
            'Example only',
            '```'
        ],
        blocked: false
    },

    {
        name: 'Repeated nested section',
        lines: [
            ...title,
            ...title,
            close
        ],
        blocked: true
    }

];

for (const fixture of fixtures) {
    const text = fixture.lines.join('\n');

    assert.equal(
        incomplete(text),
        fixture.blocked,
        fixture.name
    );

    console.log(
        'PASS:',
        fixture.name,
        '—',
        fixture.blocked
            ? 'blocked by current guard'
            : 'accepted by current guard'
    );
}

console.log(
    '\nPASS: 10 structural baseline scenarios verified'
);

console.log(
    'Production formatting failure reproduced locally.'
);

const recover = ctx.ai32RecoverStructure;

assert.equal(typeof recover, 'function');

const recoveryCases = [
    ['Balanced complete production plan', 'unchanged', 0],
    ['Production failure pattern A', 'recoverable', 2],
    ['Production failure pattern B', 'recoverable', 3],
    ['Successful shot-only workaround', 'unchanged', 0],
    ['Genuinely unfinished final block', 'blocked', 0],
    ['Provider truncation marker', 'blocked', 0],
    ['Malformed structure with provider truncation', 'blocked', 0],
    ['Legacy unstructured response', 'unchanged', 0],
    ['Markers inside fenced example', 'unchanged', 0],
    ['Repeated nested section', 'blocked', 0]
];

for (const [name, expected, count] of recoveryCases) {
    const fixture = fixtures.find(f => f.name === name);
    const original = fixture.lines.join('\n');
    const result = recover(original);

    assert.equal(result.status, expected, name);
    assert.equal(result.original, original, name);
    assert.equal(result.repairs.length, count, name);

    if (expected === 'recoverable') {
        assert.equal(incomplete(original), true);
        assert.equal(incomplete(result.draft), false);

        const originalContent = original.split('\n')
            .filter(line => line !== '[[END]]');

        const recoveredContent = result.draft.split('\n')
            .filter(line => line !== '[[END]]');

        assert.deepEqual(recoveredContent, originalContent);

        assert.equal(
            recover(result.draft).status,
            'unchanged'
        );
    }

    if (expected === 'unchanged')
        assert.equal(result.draft, original);

    if (expected === 'blocked')
        assert.equal(result.draft, null);

    console.log('PASS: Recovery —', name);
}

const malformed = fixtures[2].lines.join('\n');

for (const reason of [
    'max_output_tokens',
    'content_filter',
    'provider_incomplete',
    'provider_not_completed',
    'local_character_limit'
]) {
    assert.equal(
        recover(malformed, reason).status,
        'blocked'
    );

    console.log('PASS: Provider guard —', reason);
}

const extra = [
    {
        name: 'Empty unclosed section',
        text: [
            '[[TITLE]]',
            '[[DESCRIPTION]]',
            'Notes',
            '[[END]]'
        ].join('\n'),
        reason: 'empty_unclosed_section'
    },
    {
        name: 'Missing final closure after intermediate recovery',
        text: [
            ...title,
            ...description,
            ...shots
        ].join('\n'),
        reason: 'unfinished_final_section'
    },
    {
        name: 'Ambiguous fenced malformed response',
        text: [
            ...title,
            '```text',
            'Example',
            '```',
            ...description,
            close
        ].join('\n'),
        reason: 'ambiguous_fence'
    },
    {
        name: 'Ambiguous inline marker',
        text: [
            ...title,
            'Notes [[DESCRIPTION]]',
            ...shots,
            close
        ].join('\n'),
        reason: 'ambiguous_marker'
    },
    {
        name: 'Ambiguous shot sections',
        text: [
            '[[SHOTS]]',
            'Demo opening',
            ...shots,
            close
        ].join('\n'),
        reason: 'ambiguous_shot_sections'
    }
];

for (const item of extra) {
    const result = recover(item.text);

    assert.equal(result.status, 'blocked', item.name);
    assert.equal(result.reason, item.reason, item.name);
    assert.equal(result.draft, null);
    assert.equal(result.original, item.text);

    console.log('PASS:', item.name);
}

console.log(
    '\nPASS: 20 additional recovery scenarios verified'
);

console.log(
    'PASS: Original creative content and import guard preserved'
);
