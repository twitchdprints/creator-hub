const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync('static/v30.js', 'utf8');

const start = code.indexOf('function ai36MarkdownSections(');
const end = code.indexOf('function ai33Draft(', start);

assert.ok(start >= 0 && end > start);

const ctx = vm.createContext({});
vm.runInContext(code.slice(start, end), ctx);

const fixture = fs.readFileSync(
    'tests/fixtures/unbound-production-plan.md',
    'utf8'
);

const metadata = ctx.ai36MarkdownMetadata(fixture);

assert.equal(
    metadata.title.value,
    "I Couldn't Find the Perfect Creator App, So I Built My Own."
);

assert.equal(metadata.title.ambiguous, false);
assert.match(
    metadata.description.value,
    /^Join me on a cinematic, faceless journey/
);

assert.equal(metadata.description.ambiguous, false);

console.log('PASS: Real-world project metadata recovered');

const tasks = ctx.ai36EditingCandidates(fixture);

assert.equal(tasks.length, 8);

assert.equal(
    tasks[0],
    'Import all 4K Canon Log 3 footage and screen recordings.'
);

assert.equal(
    tasks[7],
    'Export social media-ready still frames from key moments.'
);

assert.ok(!tasks.some(t => t.includes('The Problem')));
assert.ok(!tasks.some(t => t.includes('The Build')));

console.log('PASS: Eight editing tasks recovered without story beats');

const ambiguous = ctx.ai36MarkdownMetadata([
    '# Production plan for "First project"',
    '# Production plan for "Second project"'
].join('\n'));

assert.equal(ambiguous.title.value, '');
assert.equal(ambiguous.title.ambiguous, true);

console.log('PASS: Ambiguous titles are not guessed');

const explicit = ctx.ai36MarkdownMetadata([
    '# Production plan for "Working title"',
    '## Project title',
    'Approved project title',
    '## Project description',
    'Explicit project notes',
    '## Description',
    'Public video description'
].join('\n'));

assert.equal(explicit.title.value, 'Approved project title');
assert.equal(explicit.description.value, 'Explicit project notes');

console.log('PASS: Explicit project metadata takes precedence');

const ignored = [
    '```markdown',
    '# Production plan for "Example only"',
    '### Editing workflow',
    '1. Example task',
    '```',
    '[[DESCRIPTION]]',
    '**Description:**',
    'Structured block content',
    '[[END]]',
    '### Narrative structure',
    '1. The opening story beat'
].join('\n');

assert.equal(ctx.ai36MarkdownMetadata(ignored).title.value, '');
assert.equal(ctx.ai36MarkdownMetadata(ignored).description.value, '');
assert.equal(ctx.ai36EditingCandidates(ignored).length, 0);

console.log('PASS: Code, structured content and narrative excluded');

const windows = fixture.replace(/\n/g, '\r\n');

assert.equal(
    ctx.ai36MarkdownMetadata(windows).title.value,
    metadata.title.value
);

assert.equal(ctx.ai36EditingCandidates(windows).length, 8);

console.log('PASS: Windows line endings supported');

console.log('=== WF-001F METADATA TESTS PASSED ===');

// Load the existing production date and calendar validators.
function calendarSection(start, end) {
    const a = code.indexOf(start);
    const b = code.indexOf(end, a + start.length);
    assert.ok(a >= 0 && b > a);
    return code.slice(a, b);
}

ctx.eventTypes = [
    'Filming', 'Editing', 'Publishing',
    'Planning', 'Rest / Recovery', 'Other'
];

vm.runInContext(
    calendarSection('function ai31Cells(', 'function ai31Markdown('),
    ctx
);

vm.runInContext(
    calendarSection('function ai33Date(', 'function ai33Event('),
    ctx
);

vm.runInContext(
    calendarSection('function ai34Event(', 'function ai34Normalize('),
    ctx
);

const schedule = ctx.ai36MarkdownCalendar(fixture);

assert.equal(schedule.events.length, 7);

assert.equal(schedule.events[0].date, '2026-12-16');
assert.equal(schedule.events[0].type, 'Planning');
assert.equal(schedule.events[0].title, 'Shot planning');

assert.equal(
    schedule.events.filter(e => e.date === '2026-12-20').length,
    2
);

assert.equal(
    schedule.events.filter(e => e.type === 'Rest / Recovery').length,
    2
);

assert.equal(schedule.events[2].notes, 'No filming/editing');

assert.equal(schedule.events[5].type, 'Other');
assert.equal(
    schedule.events[5].title,
    'Editing & re-shoot if needed'
);

assert.ok(schedule.issues.some(
    issue => issue.includes('mixed filming and editing')
));

console.log('PASS: All seven original schedule events recovered');
console.log('PASS: Same-day events and rest days preserved');
console.log('PASS: Mixed-purpose event flagged for review');

const past = ctx.ai36PastEvents(schedule.events, '2026-12-25');

assert.equal(past.length, 7);

assert.equal(
    ctx.ai36PastEvents(schedule.events, '2026-12-16').length,
    0
);

assert.equal(schedule.events[0].date, '2026-12-16');

console.log('PASS: Past-date diagnostics without rescheduling');

const invalid = ctx.ai36MarkdownCalendar([
    '### Production Schedule',
    '| Date | Task | Notes |',
    '|------|------|-------|',
    '| 2026-02-30 | Film | Invalid date |',
    '| Tomorrow | Editing | No explicit date |',
    '| 2026-12-26 | | Missing title |',
    '| 2026-12-26 | Film | Too | Many |',
    '| 2026-12-27 | Shoot product | Valid event |',
    '| 2026-12-27 | Shoot product | Valid event |'
].join('\n'));

assert.equal(invalid.events.length, 1);
assert.equal(invalid.issues.length, 4);

console.log('PASS: Invalid rows flagged and exact duplicates skipped');

const explicitCalendar = ctx.ai36MarkdownCalendar([
    '### Calendar',
    '| Date | Category | Title | Notes |',
    '|------|----------|-------|-------|',
    '| 2026-12-28 | Editing | Assemble video | Rough cut |'
].join('\n'));

assert.equal(explicitCalendar.events.length, 1);
assert.equal(explicitCalendar.events[0].type, 'Editing');
assert.equal(explicitCalendar.events[0].title, 'Assemble video');
assert.equal(explicitCalendar.events[0].notes, 'Rough cut');

console.log('PASS: Explicit calendar categories preserved');

const calendarExamples = [
    '### Narrative structure',
    '| Date | Task | Notes |',
    '|------|------|-------|',
    '| 2026-12-28 | Example | Not a schedule |',
    '```markdown',
    '### Production Schedule',
    '| Date | Task | Notes |',
    '|------|------|-------|',
    '| 2026-12-28 | Example | Code block |',
    '```'
].join('\n');

assert.equal(
    ctx.ai36MarkdownCalendar(calendarExamples).events.length,
    0
);

console.log('PASS: Unrelated tables and code examples excluded');
console.log('=== WF-001F CALENDAR TESTS PASSED ===');

vm.runInContext(
    calendarSection('const ai33Fields=', 'function ai33Workload('),
    ctx
);

vm.runInContext(
    calendarSection('function ai33Shot(', 'function ai33Date('),
    ctx
);

vm.runInContext(
    calendarSection('function ai35Serialize(', 'function ai35PresetTools('),
    ctx
);

const recoveredShots = ctx.ai36MarkdownShots(fixture);
const parsedShots = recoveredShots.shots.map(ctx.ai33Shot);

assert.equal(parsedShots.length, 7);

assert.equal(parsedShots[0].camera.body, 'Canon EOS R50 V');
assert.equal(parsedShots[0].camera.lens, 'Sigma 18–50mm');

assert.equal(
    parsedShots[3].camera.body,
    'Canon EOS R50 V'
);

assert.equal(
    parsedShots[5].camera.body,
    'Canon EOS R50 V'
);

assert.equal(parsedShots[1].camera.body, '');
assert.equal(parsedShots[1].camera.lens, '');

assert.equal(parsedShots[0].camera.shutter, '');
assert.equal(parsedShots[0].camera.iso, '');
assert.equal(parsedShots[0].camera.wb, '');

console.log('PASS: Explicit camera and lens information recovered');
console.log('PASS: Missing technical settings remain blank');

assert.equal(recoveredShots.equipmentNotes.length, 7);

assert.ok(
    recoveredShots.equipmentNotes[3].remaining.includes(
        'SmallRig Cage'
    )
);

assert.ok(
    recoveredShots.equipmentNotes[1].remaining.includes(
        'Overhead tripod'
    )
);

console.log('PASS: Accessory information retained for review');

const ambiguousGear = ctx.ai36ShotEquipment(
    'Canon EOS R50 V + Canon EOS R50'
);

assert.equal(ambiguousGear.body.value, '');
assert.equal(ambiguousGear.body.ambiguous, true);

console.log('PASS: Ambiguous camera assignments not guessed');

vm.runInContext(
    calendarSection('function ai33Lines(', 'function ai33Shot('),
    ctx
);

const legacy = ctx.ai35Marked(fixture).map(ctx.ai33Shot);

assert.equal(legacy.length, 7);
assert.equal(legacy[0].camera.body, '');

assert.equal(
    parsedShots[0].text,
    legacy[0].text
);

console.log('PASS: Existing shot descriptions and legacy parser preserved');

const structured = [
    '[[SHOTCARDS]]',
    'Hero shot | 35mm | 24 | 1/50 | f/4 | Soft | Static | 5 sec',
    '[[END]]'
].join('\n');

assert.equal(ctx.ai35Marked(structured).length, 1);

console.log('PASS: Structured shot import remains compatible');

assert.equal(
    ctx.ai36MarkdownShots(
        '```markdown\n' + fixture + '\n```'
    ).shots.length,
    0
);

console.log('PASS: Fenced example shot tables excluded');
console.log('=== WF-001F EQUIPMENT TESTS PASSED ===');

vm.runInContext(
    calendarSection(
        'function ai31Candidates(',
        'function ai31Profile('
    ),
    ctx
);

vm.runInContext(
    calendarSection(
        'function ai32Incomplete(',
        'function ai32Chats('
    ),
    ctx
);


// RC16 CONTENT VALIDATION TESTS
{
    const validate = ctx.ai36ValidateRecovery;

    assert.equal(typeof validate, 'function');

    const camera = [
        'Synthetic product detail',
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
    const event =
        '2030-01-01 | Planning | Prepare equipment | Test';

    function makePlan({
        title = ['Synthetic production'],
        description = ['Synthetic project notes'],
        shots = [shot],
        checks = ['Prepare camera', 'Review lighting'],
        events = [event]
    } = {}) {
        return [
            '[[TITLE]]',
            ...title,
            '[[DESCRIPTION]]',
            ...description,
            '[[SHOTCARDS]]',
            ...shots,
            '[[END]]',
            '[[CHECKLIST]]',
            ...checks,
            '[[END]]',
            '[[CALENDAR]]',
            ...events,
            '[[END]]'
        ].join('\n');
    }

    const original = makePlan();
    const recovered = validate(original);

    assert.equal(
        recovered.status,
        'recoverable',
        JSON.stringify(recovered)
    );

    assert.equal(recovered.original, original);
    assert.equal(recovered.repairs.length, 2);
    assert.equal(recovered.counts.shots, 1);
    assert.equal(recovered.counts.checks, 2);
    assert.equal(recovered.counts.events, 1);

    const plan = ctx.ai36PlanDraft(
        recovered.draft,
        '2027-01-01'
    );

    assert.equal(plan.title, 'Synthetic production');
    assert.equal(plan.description, 'Synthetic project notes');
    assert.equal(plan.shots[0], shot);
    assert.equal(plan.checks.length, 2);
    assert.equal(plan.events.length, 1);

    console.log(
        'PASS: Full production plan recovered'
    );

    const parsedShot = ctx.ai33Shot(plan.shots[0]);

    assert.equal(parsedShot.camera.focal, '35mm');
    assert.equal(parsedShot.camera.iso, '400 starting point');
    assert.equal(parsedShot.camera.mist, 'Demo mist filter');
    assert.equal(parsedShot.camera.lut, 'Demo LUT');
    assert.equal(parsedShot.camera.audio, 'Demo microphone');
    assert.equal(parsedShot.camera.cpl, 'Demo CPL filter');

    console.log(
        'PASS: Expanded camera settings preserved'
    );

    const patternB = original
        .replace(
            '\n[[END]]\n[[CHECKLIST]]',
            '\n[[CHECKLIST]]'
        )
        .replace(
            '\n[[END]]\n[[CALENDAR]]',
            '\n[[CALENDAR]]'
        );

    const recoveredB = validate(patternB);

    assert.equal(recoveredB.status, 'recoverable');
    assert.equal(recoveredB.repairs.length, 4);

    console.log(
        'PASS: Multiple consecutive missing closures recovered'
    );

    const blankOptional = [...camera];

    for (let i = 17; i < 24; i++)
        blankOptional[i] = '';

    const optional = validate(makePlan({
        shots: [blankOptional.join(' | ')]
    }));

    assert.equal(optional.status, 'recoverable');

    console.log(
        'PASS: Optional blank camera settings preserved'
    );

    const cases = [
        [
            'Truncated camera row',
            makePlan({
                shots: [camera.slice(0, 18).join(' | ')]
            }),
            'invalid_shot'
        ],
        [
            'Excess camera columns',
            makePlan({
                shots: [shot + ' | Extra']
            }),
            'invalid_shot'
        ],
        [
            'Empty shot description',
            makePlan({
                shots: [
                    ['', ...camera.slice(1)].join(' | ')
                ]
            }),
            'invalid_shot'
        ],
        [
            'Oversized camera setting',
            makePlan({
                shots: [
                    camera.map(
                        (v, i) => i === 1 ? 'x'.repeat(251) : v
                    ).join(' | ')
                ]
            }),
            'invalid_shot'
        ],
        [
            'Ambiguous project title',
            makePlan({
                title: ['First title', 'Second title']
            }),
            'invalid_title'
        ],
        [
            'Oversized project title',
            makePlan({
                title: ['x'.repeat(201)]
            }),
            'invalid_title'
        ],
        [
            'Oversized project description',
            makePlan({
                description: ['x'.repeat(3001)]
            }),
            'invalid_description'
        ],
        [
            'Invalid calendar date',
            makePlan({
                events: [
                    '2030-02-30 | Planning | Prepare | Test'
                ]
            }),
            'invalid_calendar'
        ],
        [
            'Truncated calendar row',
            makePlan({
                events: ['2030-01-01 | Filming']
            }),
            'invalid_calendar'
        ],
        [
            'Missing calendar title',
            makePlan({
                events: ['2030-01-01 | Planning | | Test']
            }),
            'invalid_calendar'
        ],
        [
            'Empty checklist item',
            makePlan({
                checks: ['- [ ]']
            }),
            'invalid_checklist'
        ],
        [
            'Empty unchecked checkbox',
            makePlan({checks: ['[ ]']}),
            'invalid_checklist'
        ],
        [
            'Empty checked checkbox',
            makePlan({checks: ['[x]']}),
            'invalid_checklist'
        ],
        [
            'Empty uppercase checked checkbox',
            makePlan({checks: ['* [X]']}),
            'invalid_checklist'
        ],
        [
            'Empty bullet item',
            makePlan({checks: ['-']}),
            'invalid_checklist'
        ],
        [
            'Empty asterisk item',
            makePlan({checks: ['*']}),
            'invalid_checklist'
        ],
        [
            'Oversized checklist item',
            makePlan({
                checks: ['x'.repeat(501)]
            }),
            'invalid_checklist'
        ],
        [
            'Shot section capacity exceeded',
            makePlan({
                shots: Array(61).fill(shot)
            }),
            'section_limit'
        ],
        [
            'Checklist section capacity exceeded',
            makePlan({
                checks: Array(61).fill('Demo task')
            }),
            'section_limit'
        ],
        [
            'Calendar section capacity exceeded',
            makePlan({
                events: Array(61).fill(event)
            }),
            'section_limit'
        ],
        [
            'No importable content',
            makePlan({
                shots: [],
                checks: [],
                events: []
            }),
            'no_importable_content'
        ],
        [
            'Missing final closure',
            original.replace(/\[\[END\]\]$/, ''),
            'unfinished_final_section'
        ]
    ];

    for (const [name, text, reason] of cases) {
        const result = validate(text);

        assert.equal(
            result.status,
            'blocked',
            name + ': ' + JSON.stringify(result)
        );

        assert.equal(result.reason, reason, name);
        assert.equal(result.draft, null, name);
        assert.equal(result.original, text, name);

        console.log('PASS: Rejected —', name);
    }

    for (const reason of [
        'max_output_tokens',
        'content_filter',
        'provider_incomplete',
        'provider_not_completed',
        'local_character_limit'
    ]) {
        const result = validate(original, reason);

        assert.equal(result.status, 'blocked');
        assert.equal(result.draft, null);

        console.log(
            'PASS: Recovery denied for provider diagnostic —',
            reason
        );
    }

    const windows = validate(
        original.replace(/\n/g, '\r\n')
    );

    assert.equal(windows.status, 'recoverable');

    console.log('PASS: Windows line endings supported');

    assert.equal(
        ctx.ai32Incomplete(original),
        true
    );

    assert.equal(
        ctx.ai32Incomplete(recovered.draft),
        false
    );

    console.log(
        'PASS: Original incomplete-response protection retained'
    );

    console.log(
        '=== RC16 CONTENT VALIDATION TESTS PASSED ==='
    );
}


// RC16 RECOVERY INTERFACE TESTS
{
    const ui = vm.createContext({
        aiBusy: false,
        saving: false,
        aiProjectScope: '',
        ai32Id: 'demo-chat-a',
        ai32Unsaved: false,
        aiHistory: [],
        aiLast: '',
        esc: value => String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;'),
        ai32Incomplete: ctx.ai32Incomplete,
        ai36ValidateRecovery: ctx.ai36ValidateRecovery
    });

    const helperStart = code.indexOf(
        'function ai36CurrentRecovery('
    );

    const helperEnd = code.indexOf(
        'function ai36DiagnosticMarkup(',
        helperStart
    );

    assert(helperStart >= 0 && helperEnd > helperStart);

    vm.runInContext(
        code.slice(helperStart, helperEnd),
        ui
    );

    const original = [
        '[[TITLE]]',
        'Synthetic product review',
        '[[DESCRIPTION]]',
        'Synthetic production notes',
        '[[CHECKLIST]]',
        'Prepare equipment',
        'Review lighting',
        '[[END]]'
    ].join('\n');

    let chat = {
        id: 'demo-chat-a',
        title: 'Synthetic conversation',
        projectId: '',
        turns: '[]'
    };

    const toasts = [];
    const reviews = [];

    ui.ai32Current = () => chat;
    ui.toast = message => toasts.push(message);
    ui.ai33Draft = (...args) => reviews.push(args);

    function reset() {
        ui.aiBusy = false;
        ui.saving = false;
        ui.aiProjectScope = '';
        ui.ai32Id = 'demo-chat-a';
        ui.ai32Unsaved = false;

        ui.aiHistory = [{
            question: 'Generate a synthetic plan',
            answer: original,
            mode: 'chat',
            date: '2027-01-01T08:00:00+00:00'
        }];

        ui.aiLast = original;

        chat = {
            id: ui.ai32Id,
            title: 'Synthetic conversation',
            projectId: '',
            turns: JSON.stringify(ui.aiHistory)
        };

        toasts.length = 0;
        reviews.length = 0;
    }

    reset();

    const result = ui.ai36CurrentRecovery();

    assert(result);
    assert.equal(result.original, original);
    assert.equal(result.repairs.length, 2);
    assert.equal(result.counts.checks, 2);

    console.log('PASS: Recoverable latest response detected');

    const markup = ui.ai36RecoveryActionMarkup();

    assert.match(markup, /Review recovered plan/);
    assert.match(markup, /Original response preserved/);
    assert.match(markup, /No additional AI request/);
    assert.match(markup, /2 checklist items/);

    console.log('PASS: Explicit recovery action rendered');

    const summary = ui.ai36RecoverySummary(result);

    assert.match(summary, /Recovered production draft/);
    assert.match(summary, /Formatting corrections/);
    assert.match(summary, /TITLE closed/);
    assert.match(summary, /DESCRIPTION closed/);

    console.log('PASS: Recovery details disclosed');

    const before = JSON.stringify(ui.aiHistory);

    ui.ai36ReviewRecovery();

    assert.equal(reviews.length, 1);
    assert.equal(reviews[0][0], original);
    assert.equal(reviews[0][1], true);
    assert.equal(JSON.stringify(ui.aiHistory), before);
    assert.equal(ui.aiLast, original);

    console.log('PASS: Original response routed to explicit review');

    reset();

    const identityA = ui.ai36CurrentRecovery().identity;

    ui.ai32Id = 'demo-chat-b';
    chat = {...chat, id: 'demo-chat-b'};

    const identityB = ui.ai36CurrentRecovery().identity;

    assert.notEqual(identityA, identityB);

    console.log('PASS: Identical answers in different chats distinguished');

    reset();

    const general = ui.ai36CurrentRecovery().identity;

    ui.aiProjectScope = 'demo-project';
    chat = {...chat, projectId: 'demo-project'};

    assert.notEqual(
        general,
        ui.ai36CurrentRecovery().identity
    );

    console.log('PASS: Project scope included in recovery identity');

    reset();

    const saved = ui.ai36CurrentRecovery().identity;

    ui.ai32Unsaved = true;

    assert.notEqual(
        saved,
        ui.ai36CurrentRecovery().identity
    );

    console.log('PASS: Unsaved state included in recovery identity');

    reset();

    const initial = ui.ai36CurrentRecovery().identity;

    chat = {...chat, title: 'Renamed conversation'};

    assert.notEqual(
        initial,
        ui.ai36CurrentRecovery().identity
    );

    console.log('PASS: Changed saved conversation distinguished');

    reset();

    ui.aiBusy = true;

    assert.equal(ui.ai36CurrentRecovery(), null);
    assert.equal(ui.ai36RecoveryActionMarkup(), '');

    ui.ai36ReviewRecovery();

    assert.equal(reviews.length, 0);

    console.log('PASS: Recovery blocked during AI request');

    reset();

    ui.saving = true;
    ui.ai36ReviewRecovery();

    assert.equal(reviews.length, 0);

    console.log('PASS: Recovery blocked during save');

    reset();

    ui.aiHistory[0].incompleteReason = 'max_output_tokens';

    assert.equal(ui.ai36CurrentRecovery(), null);
    assert.equal(ui.ai36RecoveryActionMarkup(), '');

    ui.ai36ReviewRecovery();

    assert.equal(reviews.length, 0);

    console.log('PASS: Provider interruption prevents recovery');

    reset();

    ui.aiLast = 'Different response';

    assert.equal(ui.ai36CurrentRecovery(), null);

    console.log('PASS: Stale latest response rejected');

    reset();

    ui.aiLast = original.replace(/\[\[END\]\]$/, '');
    ui.aiHistory[0].answer = ui.aiLast;

    assert.equal(ui.ai36CurrentRecovery(), null);

    console.log('PASS: Unfinished final section remains blocked');

    reset();

    ui.aiLast = result.draft;
    ui.aiHistory[0].answer = ui.aiLast;

    assert.equal(ui.ai36CurrentRecovery(), null);
    assert.equal(ui.ai36RecoveryActionMarkup(), '');

    console.log('PASS: Complete response needs no recovery action');

    console.log(
        '=== RC16 RECOVERY INTERFACE TESTS PASSED ==='
    );
}


// RC16 PROJECT METADATA TESTS
{
    const classifications = [
        'Photography',
        'Videography',
        'Hybrid'
    ];

    const formats = [
        'YouTube video',
        'YouTube Short',
        'TikTok',
        'Instagram Reel',
        'Other'
    ];

    const extract = source =>
        ctx.ai36ProjectMetadata(
            source,
            classifications,
            formats
        );

    function metadata(type, format, date) {
        return [
            '## Production type',
            type,
            '',
            '## Project format',
            format,
            '',
            '## Target publish date',
            date
        ].join('\n');
    }

    for (const type of classifications) {
        const result = extract(
            metadata(type, 'YouTube video', '2030-01-15')
        );

        assert.equal(result.productionType, type);
        assert.equal(result.format, 'YouTube video');
        assert.equal(result.date, '2030-01-15');
        assert.equal(result.issues.length, 0);

        console.log('PASS: Production classification —', type);
    }

    for (const format of formats) {
        const result = extract(
            metadata('Hybrid', format, '2030-01-15')
        );

        assert.equal(result.format, format);

        console.log('PASS: Supported format —', format);
    }

    let result = extract(
        metadata('hybrid', 'youtube video', '2030-01-15')
    );

    assert.equal(result.productionType, 'Hybrid');
    assert.equal(result.format, 'YouTube video');

    console.log('PASS: Canonical case normalization');

    result = extract(
        metadata('Documentary', 'Podcast', '2030-01-15')
    );

    assert.equal(result.productionType, '');
    assert.equal(result.format, '');
    assert.equal(result.date, '2030-01-15');
    assert.equal(result.issues.length, 2);

    console.log('PASS: Unsupported metadata not guessed');

    for (const date of [
        '2030-02-30',
        '2030-13-01',
        'January 15',
        'Next Tuesday',
        '2030-1-5'
    ]) {
        result = extract(
            metadata('Hybrid', 'YouTube video', date)
        );

        assert.equal(result.date, '');
        assert(result.issues.length > 0);

        console.log('PASS: Invalid or ambiguous date —', date);
    }

    result = extract([
        '## Production type',
        'Hybrid',
        '',
        '## Production type',
        'Photography'
    ].join('\n'));

    assert.equal(result.productionType, '');
    assert.match(result.issues.join(' '), /conflicting/i);

    console.log('PASS: Conflicting production types rejected');

    result = extract([
        '## Project format',
        'YouTube video',
        '',
        '## Project format',
        'TikTok'
    ].join('\n'));

    assert.equal(result.format, '');
    assert.match(result.issues.join(' '), /conflicting/i);

    console.log('PASS: Conflicting project formats rejected');

    result = extract([
        '## Target publish date',
        '2030-01-15',
        '',
        '## Target publish date',
        '2030-01-20'
    ].join('\n'));

    assert.equal(result.date, '');
    assert.match(result.issues.join(' '), /conflicting/i);

    console.log('PASS: Conflicting publish dates rejected');

    result = extract([
        '## Production type',
        'Hybrid',
        '',
        '## Production type',
        'hybrid'
    ].join('\n'));

    assert.equal(result.productionType, 'Hybrid');
    assert.equal(result.issues.length, 0);

    console.log('PASS: Identical metadata does not create conflicts');

    result = extract(
        'Film a hybrid product review for YouTube on January 15.'
    );

    assert.equal(result.productionType, '');
    assert.equal(result.format, '');
    assert.equal(result.date, '');

    console.log('PASS: Narrative metadata is not inferred');

    result = extract([
        '[[CALENDAR]]',
        '2030-01-15 | Publishing | Publish video | Test',
        '[[END]]'
    ].join('\n'));

    assert.equal(result.date, '');

    console.log('PASS: Calendar date does not become publish target');

    result = extract([
        '```markdown',
        metadata('Hybrid', 'YouTube video', '2030-01-15'),
        '```'
    ].join('\n'));

    assert.equal(result.productionType, '');
    assert.equal(result.format, '');
    assert.equal(result.date, '');

    console.log('PASS: Fenced metadata examples excluded');

    result = extract([
        '[[DESCRIPTION]]',
        metadata('Hybrid', 'YouTube video', '2030-01-15'),
        '[[END]]'
    ].join('\n'));

    assert.equal(result.productionType, '');
    assert.equal(result.format, '');
    assert.equal(result.date, '');

    console.log('PASS: Metadata inside unrelated blocks excluded');

    result = extract(
        metadata('Hybrid', 'YouTube video', '2030-01-15')
            .replace(/\n/g, '\r\n')
    );

    assert.equal(result.productionType, 'Hybrid');
    assert.equal(result.date, '2030-01-15');

    console.log('PASS: Windows line endings supported');

    result = extract(
        metadata('Photography', 'Other', '2028-02-29')
    );

    assert.equal(result.date, '2028-02-29');

    console.log('PASS: Valid leap-year publish date');

    result = extract('');

    assert.equal(result.productionType, '');
    assert.equal(result.format, '');
    assert.equal(result.date, '');
    assert.equal(result.issues.length, 0);

    console.log('PASS: Empty metadata remains unspecified');

    console.log('=== RC16 PROJECT METADATA TESTS PASSED ===');
}

const completeDraft = ctx.ai36PlanDraft(
    fixture, '2026-12-25'
);

assert.equal(
    completeDraft.title,
    "I Couldn't Find the Perfect Creator App, So I Built My Own."
);

assert.match(
    completeDraft.description,
    /^Join me on a cinematic, faceless journey/
);

assert.equal(completeDraft.shots.length, 7);
assert.equal(completeDraft.checks.length, 8);
assert.equal(completeDraft.events.length, 7);
assert.equal(completeDraft.equipmentNotes.length, 7);
assert.equal(completeDraft.pastEvents.length, 7);
assert.equal(completeDraft.incompleteSettings, 7);

console.log('PASS: Complete real-world draft recovered');

// Exact live production response from December 25, 2026.
const exactLiveResponse = fs.readFileSync(
    'tests/fixtures/unbound-live-checklist-response.txt',
    'utf8'
);

const exactLiveChecks = [
    'Set up dark background to maintain minimalist style, minimize visual distractions',
    'Ensure lighting is soft, directional with strong shadows for mood, avoid harsh or frontal lights',
    'Use stationary tripod setups for stable, smooth shots, avoid handheld movement to maintain calm tone'
];

const exactLiveDraft = ctx.ai36PlanDraft(
    exactLiveResponse, '2026-12-25'
);

assert.equal(exactLiveDraft.shots.length, 3);
assert.equal(exactLiveDraft.checks.length, 3);
assert.equal(exactLiveDraft.events.length, 0);

assert.deepEqual(
    Array.from(exactLiveDraft.checks),
    exactLiveChecks
);

assert.deepEqual(
    Array.from(exactLiveDraft.shots),
    Array.from(ctx.ai33Block(exactLiveResponse, 'SHOTCARDS'))
);

console.log('PASS: Exact production plan contains 3 shots, 3 checklist items and 0 events');

// Load the actual individual task approval parser.
vm.runInContext(
    calendarSection(
        'function ai35ApprovalRows(',
        'function ai35Row('
    ),
    ctx
);

const exactApprovedShots = ctx.ai35ApprovalRows(
    exactLiveResponse, 'shots', false
);

const exactApprovedChecks = ctx.ai35ApprovalRows(
    exactLiveResponse, 'checklist', false
);

assert.equal(exactApprovedShots.length, 3);

assert.deepEqual(
    Array.from(exactApprovedChecks, item => item.text),
    exactLiveChecks
);

const expectedFocals = ['50mm', '24mm', '35mm'];
const expectedDurations = ['6s', '8s', '7s'];

for (let i = 0; i < 3; i++) {
    const shot = exactApprovedShots[i];

    assert.ok(!shot.invalid);
    assert.ok(shot.text);
    assert.equal(shot.camera.body, 'Canon EOS R50 V');
    assert.equal(shot.camera.lens, 'Sigma 18–50mm f/2.8');
    assert.equal(shot.camera.focal, expectedFocals[i]);
    assert.equal(shot.camera.duration, expectedDurations[i]);
    assert.equal(shot.camera.shutter, '1/50');
    assert.equal(shot.camera.iso, '800');
    assert.equal(shot.camera.profile, 'C-Log3');
}

console.log('PASS: Exact shot settings preserved');
console.log('PASS: Both import workflows agree');

// Reject incomplete inline blocks through both workflows.
const exactTruncated = exactLiveResponse.slice(
    0, -'[[END]]'.length
);

assert.throws(
    () => ctx.ai36PlanDraft(exactTruncated, '2026-12-25'),
    /Incomplete response/
);

for (const kind of ['shots', 'checklist']) {
    for (const manual of [false, true]) {
        assert.equal(
            ctx.ai35ApprovalRows(
                exactTruncated, kind, manual
            ).length,
            0
        );
    }
}

console.log('PASS: Incomplete exact response blocked in both workflows');

// Ensure fenced examples cannot contribute extra tasks.
const exactFencedExample = [
    '```markdown',
    '### Example [[CHECKLIST]]',
    'Do not import this example',
    '[[END]]',
    '```',
    exactLiveResponse
].join('\n');

const exactFencedDraft = ctx.ai36PlanDraft(
    exactFencedExample, '2026-12-25'
);

assert.equal(exactFencedDraft.shots.length, 3);
assert.equal(exactFencedDraft.events.length, 0);

assert.deepEqual(
    Array.from(exactFencedDraft.checks),
    exactLiveChecks
);

console.log('PASS: Fenced examples excluded from exact production plan');


assert.equal(
    completeDraft.diagnostics.find(
        x => x.field === 'Project title'
    ).origin,
    'Production plan heading'
);

assert.equal(
    completeDraft.diagnostics.find(
        x => x.field === 'Checklist'
    ).origin,
    'Editing workflow'
);

assert.ok(
    completeDraft.issues.some(
        x => x.includes('mixed filming and editing')
    )
);

assert.ok(
    completeDraft.issues.some(
        x => x.includes('7 calendar event(s)')
    )
);

console.log('PASS: Extraction provenance and warnings verified');

const structuredPlan = [
    '[[TITLE]]',
    'Structured project',
    '[[END]]',
    '[[DESCRIPTION]]',
    'Structured notes',
    '[[END]]',
    '[[SHOTCARDS]]',
    'Hero shot | 35mm | 24 | 1/50 | f/4 | Soft | Static | 5 sec',
    '[[END]]',
    '[[CHECKLIST]]',
    'Check battery',
    '[[END]]',
    '[[CALENDAR]]',
    '2026-12-28 | Filming | Hero shot |',
    '[[END]]',
    fixture
].join('\n');

const structuredDraft = ctx.ai36PlanDraft(
    structuredPlan, '2026-12-25'
);

assert.equal(structuredDraft.title, 'Structured project');
assert.equal(structuredDraft.description, 'Structured notes');
assert.equal(structuredDraft.shots.length, 1);
assert.equal(structuredDraft.checks.length, 1);
assert.equal(structuredDraft.events.length, 1);
assert.equal(structuredDraft.pastEvents.length, 0);

console.log('PASS: Structured data takes precedence over fallback');

const fencedDraft = ctx.ai36PlanDraft(
    '```markdown\n' + fixture + '\n```',
    '2026-12-25'
);

assert.equal(fencedDraft.title, '');
assert.equal(fencedDraft.description, '');
assert.equal(fencedDraft.shots.length, 0);
assert.equal(fencedDraft.checks.length, 0);
assert.equal(fencedDraft.events.length, 0);

console.log('PASS: Fenced examples excluded from unified extraction');

const emptyDraft = ctx.ai36PlanDraft('', '2026-12-25');

assert.equal(emptyDraft.shots.length, 0);
assert.equal(emptyDraft.events.length, 0);
assert.equal(emptyDraft.title, '');

console.log('PASS: Empty manual production plan supported');

assert.throws(
    () => ctx.ai36PlanDraft(
        '[[SHOTCARDS]]\nUnfinished shot'
    ),
    /Incomplete response/
);

assert.throws(
    () => ctx.ai36PlanDraft(
        '[Response reached output limit.]'
    ),
    /Incomplete response/
);

console.log('PASS: Incomplete response protections preserved');

const emptyStructured = ctx.ai36PlanDraft(
    '[[CHECKLIST]]\n[[END]]\n' + fixture,
    '2026-12-25'
);

assert.equal(emptyStructured.checks.length, 0);

console.log('PASS: Explicitly empty structured section respected');

console.log('=== WF-001F DIAGNOSTIC TESTS PASSED ===');

// Model the application's HTML escaping contract.
ctx.esc = value => String(value).replace(
    /[&<>"']/g,
    char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[char]
);

const preview = ctx.ai36DiagnosticMarkup(completeDraft);

assert.match(preview, /Import summary/);
assert.match(preview, /Production plan heading/);
assert.match(preview, /Editing workflow/);
assert.match(preview, /Production schedule/);
assert.match(preview, /Review required/);
assert.match(preview, /7 calendar event/);
assert.match(preview, /Original equipment assignments/);
assert.match(preview, /Canon EOS R50 V/);
assert.match(preview, /SmallRig Cage/);
assert.match(preview, /Nothing is saved until approved/);

console.log('PASS: Recovery summary and warnings rendered');

const hostile = '<img src=x onerror=alert(1)>';

const escaped = ctx.ai36DiagnosticMarkup({
    diagnostics: [{
        field: hostile,
        origin: hostile,
        count: 1
    }],
    issues: [hostile],
    equipmentNotes: [{
        scene: hostile,
        equipment: hostile,
        remaining: []
    }]
});

assert.ok(!escaped.includes(hostile));
assert.ok(escaped.includes('&lt;img'));

console.log('PASS: Untrusted diagnostic content escaped');

const emptyPreview = ctx.ai36DiagnosticMarkup({
    diagnostics: [],
    issues: [],
    equipmentNotes: []
});

assert.ok(!emptyPreview.includes('Review required'));
assert.ok(!emptyPreview.includes('Original equipment assignments'));

console.log('PASS: Empty warning sections omitted');

console.log('=== WF-001F DISPLAY TESTS PASSED ===');

vm.runInContext(
    calendarSection(
        'const ai35Order=',
        'const ai35Technical='
    ),
    ctx
);

const reviewFields = {};
let review = null;
let writes = 0;

Object.assign(ctx, {
    aiBusy: false,
    aiLast: fixture,
    aiProjectApprovalScope: () => '',
    aiAssociationCandidate: () => null,
    aiAssociationControls: () => '',
    aiProjectApprovalOptions: () =>
        '<option value="" disabled selected>Select a destination</option>' +
        '<option value="new">Create new project</option>',
    field: (label, name, value) => {
        reviewFields[name] = value;
        return '<input name="' + ctx.esc(name) + '">';
    },
    selectField: () => '',
    types: [
        'YouTube video',
        'YouTube Short',
        'TikTok',
        'Instagram Reel',
        'Other'
    ],
    productionTypes: ['Photography', 'Videography', 'Hybrid'],
    state: {projects: [], events: []},
    toast: message => {
        throw Error('Unexpected toast: ' + message);
    },
    openModal: (title, html, callback) => {
        review = {title, html, callback};
    },
    update: async () => {
        writes++;
        throw Error('Opening review must not save');
    }
});

vm.runInContext(
    calendarSection(
        'function ai33Draft(',
        'function ai33ShotDetails('
    ),
    ctx
);

ctx.ai33Draft();

assert.ok(review);
assert.equal(review.title, 'Review production plan');

assert.equal(
    reviewFields.title,
    "I Couldn't Find the Perfect Creator App, So I Built My Own."
);

assert.match(
    reviewFields.description,
    /^Join me on a cinematic, faceless journey/
);

assert.equal(reviewFields.shots.split('\n').length, 7);
assert.equal(reviewFields.checklist.split('\n').length, 8);
assert.equal(reviewFields.events.split('\n').length, 7);
assert.equal(reviewFields.date, '');

const firstRecoveredShot = ctx.ai33Shot(
    reviewFields.shots.split('\n')[0]
);

assert.equal(
    firstRecoveredShot.camera.body,
    'Canon EOS R50 V'
);

assert.equal(
    firstRecoveredShot.camera.lens,
    'Sigma 18–50mm'
);

assert.match(review.html, /Import summary/);
assert.match(review.html, /Original equipment assignments/);
assert.match(review.html, /disabled selected/);
assert.match(review.html, /Create new project/);

assert.equal(writes, 0);
assert.equal(ctx.state.projects.length, 0);
assert.equal(ctx.state.events.length, 0);

console.log('PASS: Real-world response populates review fields');
console.log('PASS: Diagnostics displayed inside review');
console.log('PASS: Destination remains explicitly unselected');
console.log('PASS: No automatic workspace writes');

console.log('=== WF-001F REVIEW INTEGRATION TESTS PASSED ===');

const embeddedExamples = [
    '[[DESCRIPTION]]',
    'Example content for reference only.',
    '### Shot list',
    '| Description | Focal Length | FPS |',
    '|-------------|--------------|-----|',
    '| Example shot | 35mm | 24 |',
    '### Checklist',
    '- Example task',
    '[[END]]'
].join('\n');

const isolatedDraft = ctx.ai36PlanDraft(
    embeddedExamples, '2026-12-25'
);

assert.equal(isolatedDraft.shots.length, 0);
assert.equal(isolatedDraft.checks.length, 0);

console.log(
    'PASS: Unrelated structured blocks cannot supply fallback tasks'
);

const legacyDraft = ctx.ai36PlanDraft([
    '[[SHOTS]]',
    '1. Legacy shot',
    '[[END]]'
].join('\n'), '2026-12-25');

assert.equal(legacyDraft.shots.length, 1);
assert.equal(legacyDraft.shots[0], 'Legacy shot');

console.log('PASS: Legacy SHOTS block remains supported');

vm.runInContext(
    calendarSection(
        'function ai33Event(',
        'function ai36MarkdownSections('
    ),
    ctx
);

async function verifyRealPlanSave() {
    let approved = false;
    let nextId = 0;
    let destination = '';

    const existing = {
        id: 'existing-project',
        title: 'Existing project',
        status: 'Planning',
        shots: [],
        checklist: []
    };

    ctx.state.projects.push(
        JSON.parse(JSON.stringify(existing))
    );

    Object.assign(ctx, {
        confirm: () => approved,
        uid: () => 'wf001f-test-' + (++nextId),
        aiAssociationIntent: () => null,
        aiAssociationApply: (state, intent) => {
            assert.equal(intent, null);
        },
        go: route => {
            destination = route;
        },
        update: async mutate => {
            writes++;
            mutate(ctx.state);
            return true;
        }
    });

    const form = {
        ...reviewFields,
        destination: 'new',
        type: 'YouTube video',
        productionType: 'Videography',
        date: '',
        associate: false
    };

    assert.equal(await review.callback(form), false);
    assert.equal(writes, 0);
    assert.equal(ctx.state.projects.length, 1);

    console.log('PASS: Cancelled real-world import makes no changes');

    approved = true;

    assert.equal(await review.callback(form), true);
    assert.equal(writes, 1);
    assert.equal(ctx.state.projects.length, 2);

    const project = ctx.state.projects.find(
        p => p.id !== existing.id
    );

    assert.ok(project);
    assert.equal(project.title, form.title);
    assert.equal(project.productionType, form.productionType);
    assert.equal(project.shots.length, 7);
    assert.equal(project.checklist.length, 8);
    assert.equal(ctx.state.events.length, 7);

    assert.equal(
        project.shots[0].camera.body,
        'Canon EOS R50 V'
    );

    assert.equal(
        project.shots[0].camera.lens,
        'Sigma 18–50mm'
    );

    assert.ok(ctx.state.events.every(
        event => event.projectId === project.id
    ));

    assert.equal(
        ctx.state.events.filter(
            event => event.date === '2026-12-20'
        ).length,
        2
    );

    assert.equal(
        JSON.stringify(ctx.state.projects[0]),
        JSON.stringify(existing)
    );

    assert.equal(destination, 'project/' + project.id);

    console.log('PASS: Seven recovered shots saved');
    console.log('PASS: Eight editing tasks saved');
    console.log('PASS: Seven calendar events linked');
    console.log('PASS: Existing project preserved');
    console.log('PASS: New project opens after approval');
    console.log('=== WF-001F SAVE ACCEPTANCE TESTS PASSED ===');
}


async function verifyRecoveredPlanSave() {
    const original = [
        '[[TITLE]]',
        'Recovered synthetic production',
        '[[DESCRIPTION]]',
        'Synthetic production notes',
        '[[CHECKLIST]]',
        'Prepare camera',
        'Review lighting',
        '[[END]]',
        '[[CALENDAR]]',
        '2030-01-01 | Planning | Prepare | Test fixture',
        '[[END]]'
    ].join('\n');

    let approved = true;
    let saveOK = true;
    let sequence = 0;
    let calls = 0;
    let currentReview = null;

    const notices = [];
    const navigation = [];

    const destinationField = {
        value: '',
        addEventListener() {}
    };

    const associationField = {
        checked: false,
        disabled: true
    };

    const recoveryForm = {
        destination: 'new',
        title: 'Recovered synthetic production',
        description: 'Synthetic production notes',
        productionType: 'Hybrid',
        type: 'YouTube video',
        date: '',
        shots: '',
        checklist: 'Prepare camera\nReview lighting',
        events: '2030-01-01 | Planning | Prepare | Test fixture',
        associate: ''
    };

    vm.runInContext(
        calendarSection(
            'function aiProjectApprovalScope(',
            'function aiApproval('
        ),
        ctx
    );

    function reset(linked = '') {
        approved = true;
        saveOK = true;
        sequence = 0;
        calls = 0;
        currentReview = null;

        notices.length = 0;
        navigation.length = 0;

        const turn = {
            question: 'Generate synthetic production',
            answer: original,
            mode: 'chat',
            date: '2027-01-01T08:00:00+00:00'
        };

        Object.assign(ctx, {
            aiBusy: false,
            saving: false,
            aiProjectScope: linked,
            ai32Id: 'recovery-chat',
            ai32Unsaved: false,
            aiHistory: [turn],
            aiLast: original,
            state: {
                projects: [{
                    id: 'existing',
                    title: 'Existing production',
                    productionType: 'Photography',
                    shots: [],
                    checklist: []
                }],
                events: [],
                ai_chats: [{
                    id: 'recovery-chat',
                    title: 'Synthetic recovery conversation',
                    projectId: linked,
                    turns: JSON.stringify([turn])
                }]
            },
            ai32Current: () => ctx.state.ai_chats.find(
                c => c.id === ctx.ai32Id
            ),
            ai32Turns: c => JSON.parse(c?.turns || '[]'),
            ai32Sync: () => {},
            aiProjectSwitch: id => {
                ctx.aiProjectScope = id;
                return true;
            },
            aiProjectRemember: () => {},
            render: () => {},
            toast: message => notices.push(message),
            confirm: () => approved,
            uid: () => 'recovery-test-' + (++sequence),
            go: route => navigation.push(route),
            $: selector => {
                if (selector === '#ai-associate-chat')
                    return associationField;

                if (
                    selector ===
                    '#modal-fields [name=destination]'
                ) return destinationField;

                return null;
            },
            openModal: (title, html, callback) => {
                currentReview = {title, html, callback};
            },
            update: async mutate => {
                calls++;

                const candidate = JSON.parse(
                    JSON.stringify(ctx.state)
                );

                mutate(candidate);

                if (!saveOK)
                    return false;

                ctx.state = candidate;
                return true;
            }
        });
    }

    function snapshot() {
        return JSON.stringify(ctx.state);
    }

    function open() {
        ctx.ai36ReviewRecovery();
        assert(currentReview);
        assert.match(
            currentReview.html,
            /Recovered production draft/
        );
    }

    reset();

    const beforeOpen = snapshot();

    open();

    assert.equal(calls, 0);
    assert.equal(snapshot(), beforeOpen);

    console.log('PASS: Recovery review opens without writes');

    approved = false;

    assert.equal(
        await currentReview.callback(recoveryForm),
        false
    );

    assert.equal(calls, 0);
    assert.equal(snapshot(), beforeOpen);

    console.log('PASS: Cancelled recovered plan preserves workspace');

    approved = true;

    assert.equal(
        await currentReview.callback(recoveryForm),
        true
    );

    assert.equal(calls, 1);
    assert.equal(ctx.state.projects.length, 2);

    const created = ctx.state.projects[1];

    assert.equal(created.title, recoveryForm.title);
    assert.equal(created.productionType, 'Hybrid');
    assert.equal(created.checklist.length, 2);
    assert.equal(ctx.state.events.length, 1);
    assert.equal(ctx.state.events[0].projectId, created.id);

    assert.equal(
        JSON.parse(ctx.state.ai_chats[0].turns)[0].answer,
        original
    );

    console.log('PASS: Recovered plan saved with original response preserved');

    reset();
    open();

    ctx.ai32Id = 'different-chat';

    const changedChat = snapshot();

    assert.equal(
        await currentReview.callback(recoveryForm),
        false
    );

    assert.equal(calls, 0);
    assert.equal(snapshot(), changedChat);
    assert.match(notices.at(-1), /conversation changed/i);

    console.log('PASS: Stale conversation save rejected');

    reset();
    open();

    const duplicateChat = {
        ...ctx.state.ai_chats[0],
        id: 'identical-chat'
    };

    ctx.state.ai_chats.push(duplicateChat);
    ctx.ai32Id = duplicateChat.id;

    const identicalBefore = snapshot();

    assert.equal(
        await currentReview.callback(recoveryForm),
        false
    );

    assert.equal(calls, 0);
    assert.equal(snapshot(), identicalBefore);

    console.log('PASS: Identical response in another chat rejected');

    reset('existing');
    open();

    ctx.state.projects[0].archived = true;

    const archivedBefore = snapshot();

    assert.equal(
        await currentReview.callback({
            ...recoveryForm,
            destination: 'existing'
        }),
        false
    );

    assert.equal(calls, 0);
    assert.equal(snapshot(), archivedBefore);

    console.log('PASS: Archived destination save rejected');

    reset('existing');

    ctx.state.projects[0].archived = true;

    ctx.ai36ReviewRecovery();

    assert.equal(currentReview, null);
    assert.equal(calls, 0);

    console.log('PASS: Archived linked project review blocked');

    reset();
    open();

    const originalTurns = ctx.state.ai_chats[0].turns;

    assert.equal(
        await currentReview.callback({
            ...recoveryForm,
            associate: 'yes'
        }),
        true
    );

    const associated = ctx.state.projects[1];

    assert.equal(
        ctx.state.ai_chats[0].projectId,
        associated.id
    );

    assert.equal(
        ctx.state.ai_chats[0].turns,
        originalTurns
    );

    console.log('PASS: Recovered plan and original chat associated');

    reset('existing');

    ctx.state.projects[0].checklist.push({
        id: 'original-task',
        text: 'Prepare camera',
        done: true
    });

    open();

    assert.equal(
        await currentReview.callback({
            ...recoveryForm,
            destination: 'existing'
        }),
        true
    );

    assert.equal(ctx.state.projects[0].checklist.length, 2);

    assert.equal(
        ctx.state.projects[0].checklist[0].id,
        'original-task'
    );

    assert.equal(
        ctx.state.projects[0].checklist[0].done,
        true
    );

    assert.equal(
        ctx.state.projects[0].productionType,
        'Photography'
    );

    console.log('PASS: Duplicate tasks and existing classification preserved');

    reset();
    open();

    saveOK = false;

    const failedBefore = snapshot();

    assert.equal(
        await currentReview.callback(recoveryForm),
        false
    );

    assert.equal(calls, 1);
    assert.equal(snapshot(), failedBefore);
    assert(currentReview);

    console.log('PASS: Failed recovery save preserves workspace and review');

    reset();
    open();

    ctx.aiHistory[0].incompleteReason =
        'max_output_tokens';

    const interruptedBefore = snapshot();

    assert.equal(
        await currentReview.callback(recoveryForm),
        false
    );

    assert.equal(calls, 0);
    assert.equal(snapshot(), interruptedBefore);

    console.log('PASS: Provider interruption blocks pending recovery save');

    console.log(
        '=== RC16 RECOVERED PLAN SAVE TESTS PASSED ==='
    );
}


async function verifyMetadataReview() {
    const plan = [
        '## Production type',
        'Hybrid',
        '',
        '## Project format',
        'YouTube video',
        '',
        '## Target publish date',
        '2030-01-15',
        '',
        '[[TITLE]]',
        'Synthetic metadata production',
        '[[END]]',
        '[[DESCRIPTION]]',
        'Synthetic production notes',
        '[[END]]',
        '[[CHECKLIST]]',
        'Prepare equipment',
        '[[END]]'
    ].join('\n');

    let modal;
    let fields;
    let writes = 0;
    let sequence = 0;

    const notices = [];

    function reset(answer) {
        modal = null;
        fields = {};
        writes = 0;
        notices.length = 0;

        Object.assign(ctx, {
            aiBusy: false,
            saving: false,
            aiLast: answer,
            aiProjectScope: '',
            ai32Id: '',
            ai32Unsaved: false,
            aiHistory: [],
            ai32Current: () => null,
            state: {
                projects: [{
                    id: 'existing-metadata',
                    title: 'Original project',
                    productionType: 'Photography',
                    type: 'Other',
                    date: '2030-03-01',
                    description: 'Original notes',
                    shots: [],
                    checklist: []
                }],
                events: [],
                ai_chats: []
            },
            field: (label, name, value) => {
                fields[name] = value;
                return '';
            },
            selectField: (label, name, options, value) => {
                fields[name] = value;
                fields[name + 'Options'] = options;
                return '';
            },
            openModal: (title, html, callback) => {
                modal = {title, html, callback};
            },
            toast: message => {
                notices.push(message);
                console.log(
                    'METADATA REVIEW DIAGNOSTIC:',
                    message
                );
            },
            confirm: () => true,
            uid: () => 'metadata-test-' + (++sequence),
            go: () => {},
            update: async mutate => {
                writes++;
                const next = JSON.parse(
                    JSON.stringify(ctx.state)
                );
                mutate(next);
                ctx.state = next;
                return true;
            }
        });

        ctx.ai33Draft();

        assert(modal);
        assert.equal(writes, 0);
    }

    reset(plan);

    assert.equal(fields.productionType, 'Hybrid');
    assert.equal(fields.type, 'YouTube video');
    assert.equal(fields.date, '2030-01-15');
    assert.equal(fields.title, 'Synthetic metadata production');
    assert.equal(fields.description, 'Synthetic production notes');

    assert.match(modal.html, /Project metadata/);
    assert.match(modal.html, /Hybrid/);

    console.log('PASS: Explicit metadata populates production review');

    function form(overrides = {}) {
        return {
            destination: 'new',
            title: fields.title,
            description: fields.description,
            productionType: fields.productionType,
            type: fields.type,
            date: fields.date,
            shots: fields.shots,
            checklist: fields.checklist,
            events: fields.events,
            associate: '',
            ...overrides
        };
    }

    assert.equal(await modal.callback(form()), true);
    assert.equal(writes, 1);

    const created = ctx.state.projects[1];

    assert.equal(created.productionType, 'Hybrid');
    assert.equal(created.type, 'YouTube video');
    assert.equal(created.date, '2030-01-15');

    console.log('PASS: Reviewed metadata saved to new project');

    reset(plan);

    assert.equal(await modal.callback(form({
        productionType: 'Photography',
        type: 'Other',
        date: '2030-02-01'
    })), true);

    assert.equal(
        ctx.state.projects[1].productionType,
        'Photography'
    );

    assert.equal(ctx.state.projects[1].type, 'Other');
    assert.equal(ctx.state.projects[1].date, '2030-02-01');

    console.log('PASS: Creator metadata overrides respected');

    reset(plan);

    const existingBefore = JSON.parse(
        JSON.stringify(ctx.state.projects[0])
    );

    assert.equal(await modal.callback(form({
        destination: 'existing-metadata'
    })), true);

    const existingAfter = ctx.state.projects[0];

    for (const key of [
        'title',
        'description',
        'productionType',
        'type',
        'date'
    ]) {
        assert.equal(
            existingAfter[key],
            existingBefore[key]
        );
    }

    assert.equal(existingAfter.checklist.length, 1);

    console.log('PASS: Existing project metadata preserved');

    reset([
        '[[TITLE]]',
        'Unclassified synthetic plan',
        '[[END]]',
        '[[CHECKLIST]]',
        'Prepare equipment',
        '[[END]]'
    ].join('\n'));

    assert.equal(fields.productionType, '');
    assert.equal(fields.type, '');
    assert.equal(fields.date, '');

    assert.equal(fields.productionTypeOptions[0], '');
    assert.equal(fields.typeOptions[0], '');

    assert.match(modal.html, /Not detected/);

    assert.equal(await modal.callback(form()), false);
    assert.equal(writes, 0);

    console.log('PASS: Missing metadata requires explicit selection');

    assert.equal(await modal.callback(form({
        productionType: 'Hybrid',
        type: 'Other'
    })), true);

    console.log('PASS: Manual metadata selection permits import');

    reset(plan.replace(
        '## Production type\nHybrid',
        '## Production type\nHybrid\n\n' +
        '## Production type\nPhotography'
    ));

    assert.equal(fields.productionType, '');
    assert.match(modal.html, /conflicting values/i);

    assert.equal(await modal.callback(form()), false);
    assert.equal(writes, 0);

    console.log('PASS: Conflicting metadata requires review');

    reset(plan.replace('2030-01-15', '2030-02-30'));

    assert.equal(fields.date, '');
    assert.match(modal.html, /unsupported or invalid value/i);

    console.log('PASS: Invalid publish date remains blank');

    reset('');

    assert.equal(fields.productionType, '');
    assert.equal(fields.type, '');
    assert.equal(fields.date, '');
    assert.equal(writes, 0);

    console.log('PASS: Manual production plan remains available');

    console.log('=== RC16 METADATA REVIEW TESTS PASSED ===');
}

verifyRealPlanSave().then(verifyRecoveredPlanSave).then(verifyMetadataReview).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
