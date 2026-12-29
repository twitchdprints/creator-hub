const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js', 'utf8');

const start = source.indexOf(
    'const projectSortPreference ='
);
const end = source.indexOf(
    'function projectCards()', start
);

assert(start >= 0 && end > start);

const storage = new Map();

function fixture(storageAvailable = true) {
    const context = vm.createContext({
        localStorage: {
            getItem(key) {
                if (!storageAvailable)
                    throw Error('Storage unavailable');
                return storage.get(key) || null;
            },
            setItem(key, value) {
                if (!storageAvailable)
                    throw Error('Storage unavailable');
                storage.set(key, value);
            }
        }
    });

    vm.runInContext(source.slice(start, end), context);

    return context;
}

const c = fixture();

const records = [
    {id: 'legacy'},
    {id: 'old', modifiedAt: '2026-12-20T10:00:00Z'},
    {id: 'new', modifiedAt: '2026-12-29T10:00:00Z'},
    {id: 'invalid', modifiedAt: 'invalid'},
    {id: 'tie', modifiedAt: '2026-12-29T10:00:00.000Z'}
];

const ids = rows => Array.from(rows, p => p.id);
const original = JSON.stringify(records);

assert.deepEqual(
    ids(c.sortProjectRecords(records, 'default')),
    ['legacy', 'old', 'new', 'invalid', 'tie']
);
console.log('PASS default project ordering');

assert.deepEqual(
    ids(c.sortProjectRecords(records, 'modified')),
    ['new', 'tie', 'old', 'legacy', 'invalid']
);
console.log('PASS newest modified first');
console.log('PASS stable ties and unknown dates last');

assert.equal(JSON.stringify(records), original);
console.log('PASS original project array unchanged');

assert.deepEqual(
    ids(c.sortProjectRecords([
        {id:'first', modifiedAt:'2026-12-29T10:00:00.000001Z'},
        {id:'second', modifiedAt:'2026-12-29T10:00:00.000002Z'}
    ], 'modified')),
    ['second', 'first']
);
console.log('PASS microsecond timestamp precision');

vm.runInContext(
    "projectSortPreference.set('modified')", c
);

assert.equal(
    vm.runInContext('projectSortPreference.get()', c),
    'modified'
);
console.log('PASS sorting preference updated');

const reload = fixture();

assert.equal(
    vm.runInContext('projectSortPreference.get()', reload),
    'modified'
);
console.log('PASS sorting preference survives reload');

vm.runInContext(
    "projectSortPreference.set('invalid')", reload
);

assert.equal(
    vm.runInContext('projectSortPreference.get()', reload),
    'modified'
);
console.log('PASS invalid preference rejected');

const unavailable = fixture(false);

assert.equal(
    vm.runInContext('projectSortPreference.get()', unavailable),
    'default'
);

vm.runInContext(
    "projectSortPreference.set('modified')", unavailable
);

assert.equal(
    vm.runInContext(
        'projectSortPreference.get()', unavailable
    ),
    'modified'
);
console.log('PASS safe operation without browser storage');

assert(c.projectSortControl('project-sort').includes(
    'aria-label="Sort projects"'
));
console.log('PASS accessible sorting control');

console.log('=== RC14 PROJECT SORT TESTS PASSED ===');
