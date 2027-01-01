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
    types: ['YouTube video'],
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

verifyRealPlanSave().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
