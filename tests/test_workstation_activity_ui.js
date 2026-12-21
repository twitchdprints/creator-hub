const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js', 'utf8');

const start = source.indexOf(
    'function activityPresentation(x) {'
);

const end = source.indexOf(
    'function display(x) {', start
);

assert(start >= 0 && end > start);

const context = vm.createContext({});

vm.runInContext(source.slice(start, end), context);

const present = context.activityPresentation;

const fixture = {
    status: 'running',
    mode: 'live',
    started_at: '2026-12-20T17:39:59Z',
    heartbeat_at: '2026-12-20T23:16:20Z',
    activity: {
        share_write_mbps: 10.93,
        last_log_write_at: '2026-12-20T23:16:15Z'
    }
};

let result = present(fixture);

assert.equal(result.speed, '10.9 Mbps');
assert(result.note.includes('5h 36m'));
assert(result.note.includes('Last log update:'));

console.log('PASS speed, elapsed time and log activity');

result = present({
    ...fixture,
    activity: { share_write_mbps: 0 }
});

assert.equal(result.speed, '0.0 Mbps');

console.log('PASS zero speed is not unavailable');

result = present({ ...fixture, activity: null });

assert.equal(result.speed, '--');
assert(result.note.includes('5h 36m'));

console.log('PASS legacy telemetry compatibility');

for (const value of [-1, Infinity, NaN, '10.9', null]) {
    result = present({
        ...fixture,
        activity: { share_write_mbps: value }
    });

    assert.equal(result.speed, '--');
}

console.log('PASS invalid speed protection');

for (const overrides of [
    { stale: true },
    { status: 'unavailable' },
    { status: 'completed' },
    { mode: 'simulation' }
]) {
    result = present({ ...fixture, ...overrides });

    assert.equal(result.speed, '--');
    assert.equal(result.note, '');
}

console.log('PASS stale, completed and dry-run protection');

result = present({ ...fixture, simulated: true });

assert(result.note.startsWith('Example: '));

console.log('PASS Sandbox simulation labeling');

const mismatchWarning = context.taskMismatchWarning;

const orphan = {
    ...fixture,
    current_folder: 'Videos',
    task_state_mismatch: true
};

assert.match(
    mismatchWarning(orphan),
    /Do not start another backup/
);

console.log('PASS orphaned process warning');

for (const overrides of [
    { task_state_mismatch: false },
    { task_state_mismatch: undefined },
    { task_state_mismatch: 'true' },
    { task_state_mismatch: 1 },
    { stale: true },
    { status: 'unavailable' },
    { status: 'interrupted' },
    { status: 'completed' },
    { mode: 'simulation' },
    { current_folder: null }
]) {
    assert.equal(
        mismatchWarning({ ...orphan, ...overrides }),
        ''
    );
}

console.log('PASS invalid and stale warning suppression');

assert.match(
    mismatchWarning({ ...orphan, simulated: true }),
    /Robocopy is active/
);

console.log('PASS Sandbox warning fixture');

console.log('=== UI-005B ACTIVITY UI TESTS PASSED ===');
