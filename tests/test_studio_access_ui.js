const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('static/app.js', 'utf8');

const start = src.indexOf('const studioAccess =');
const end = src.indexOf(
    'async function load(show=false)', start
);

assert(start >= 0 && end > start);

function harness(
    initial,
    blocked = false,
    storage = new Map(),
    tabStorage = new Map()
) {

    const key = 'unbound.displayPreference';

    if (initial !== undefined)
        storage.set(key, initial);

    const ctx = vm.createContext({
        sessionStorage: {
            getItem(k) {
                if (blocked) throw Error('Storage blocked');
                return tabStorage.get(k);
            },
            setItem(k, v) {
                if (blocked) throw Error('Storage blocked');
                tabStorage.set(k, v);
            },
            removeItem(k) {
                if (blocked) throw Error('Storage blocked');
                tabStorage.delete(k);
            }
        },
        localStorage: {
            getItem(k) {
                if (blocked) throw Error('Storage blocked');
                return storage.get(k);
            },
            setItem(k, v) {
                if (blocked) throw Error('Storage blocked');
                storage.set(k, v);
            }
        }
    });

    vm.runInContext(src.slice(start, end), ctx);

    return {
        api: vm.runInContext('studioAccess', ctx),
        storage,
        key
    };
}

for (const preference of [
    undefined, 'management', 'tv', 'tablet', 'invalid'
]) {
    const {api} = harness(preference);

    assert.equal(api.permission(), null);
    assert.equal(api.canWrite(), false);
    assert.equal(api.layout(), null);
}

console.log('PASS: Preferences cannot authenticate a session');

const {api, storage, key} = harness('tv');

assert.equal(api.accept('display'), true);
assert.equal(api.isDisplay(), true);
assert.equal(api.canWrite(), false);
assert.equal(api.layout(), 'tv');

assert.equal(api.remember('tablet'), true);
assert.equal(api.layout(), 'tablet');
assert.equal(storage.get(key), 'tablet');

assert.equal(api.remember('management'), true);
assert.equal(api.canWrite(), false);
assert.equal(api.isDisplay(), true);
assert.equal(api.layout(), 'tablet');

console.log('PASS: Local preferences cannot elevate access');

assert.equal(api.accept('management'), false);
assert.equal(api.canWrite(), false);

console.log('PASS: Unexpected permission elevation rejected');

api.reset();

assert.equal(api.permission(), null);
assert.equal(api.canWrite(), false);

assert.equal(api.accept('management'), true);
assert.equal(api.canWrite(), true);
assert.equal(api.layout(), 'management');

assert.equal(api.accept('display'), false);

console.log('PASS: Unexpected permission changes rejected');

api.reset();

assert.equal(api.accept(undefined), false);
assert.equal(api.accept('unknown'), false);
assert.equal(api.canWrite(), false);

assert.equal(api.loginMode('management'), 'management');
assert.equal(api.loginMode('tv'), 'display');
assert.equal(api.loginMode('tablet'), 'display');
assert.equal(api.loginMode('unknown'), null);

console.log('PASS: Login permission mapping');

const blocked = harness(undefined, true).api;

assert.equal(blocked.canWrite(), false);
assert.equal(blocked.remember('tv'), true);
assert.equal(blocked.accept('display'), true);
assert.equal(blocked.layout(), 'tv');
assert.equal(blocked.canWrite(), false);

console.log('PASS: Safe operation without browser storage');


// Two tabs sharing browser storage, but separate UI state.
const shared = new Map();
const tabStorageA = new Map();
const tabStorageB = new Map();

const first = harness(
    'management', false, shared, tabStorageA
).api;

const second = harness(
    undefined, false, shared, tabStorageB
).api;

assert.equal(first.accept('management'), true);
assert.equal(second.accept('management'), true);

const before = second.sessionEpoch();

assert.equal(first.confirmLogin('display'), true);
assert.equal(first.canWrite(), false);

assert.equal(first.observeSessionChange(), false);
assert.equal(second.observeSessionChange(), true);
assert.equal(second.requiresLogin(), true);
assert.equal(second.canWrite(), false);
assert(second.sessionEpoch() > before);

assert.equal(second.accept('management'), false);
assert.equal(second.accept('display'), false);

second.reset();

assert.equal(second.requiresLogin(), true);
assert.equal(second.accept('management'), false);

console.log('PASS: Stale tab cannot adopt new permissions');

// Reloading a locked tab must retain its lock.
const reloaded = harness(
    undefined, false, shared, tabStorageB
).api;

assert.equal(reloaded.requiresLogin(), true);
assert.equal(reloaded.accept('management'), false);

console.log('PASS: Reauthentication lock survives reload');

// Explicit successful authentication clears the lock.
assert.equal(reloaded.confirmLogin('invalid'), false);
assert.equal(reloaded.requiresLogin(), true);

assert.equal(reloaded.confirmLogin('management'), true);
assert.equal(reloaded.canWrite(), true);
assert.equal(reloaded.requiresLogin(), false);

assert.equal(first.observeSessionChange(), true);
assert.equal(first.canWrite(), false);

console.log('PASS: Explicit authentication restores access');

reloaded.confirmLogout();

assert.equal(reloaded.requiresLogin(), true);
assert.equal(reloaded.canWrite(), false);

assert.equal(first.observeSessionChange(), true);
assert.equal(first.requiresLogin(), true);

console.log('PASS: Sign-out invalidates shared session state');

// Separate browser profile remains unaffected.
const independent = harness('tv').api;

assert.equal(independent.accept('display'), true);
assert.equal(independent.observeSessionChange(), false);
assert.equal(independent.isDisplay(), true);

console.log('PASS: Independent profile unaffected');

// Storage restrictions must not break explicit authentication.
assert.equal(blocked.confirmLogin('display'), true);
assert.equal(blocked.isDisplay(), true);

blocked.confirmLogout();

assert.equal(blocked.requiresLogin(), true);
assert.equal(blocked.canWrite(), false);

console.log('PASS: Storage failure handled safely');

console.log('PASS: UI-004C frontend permission suite');
