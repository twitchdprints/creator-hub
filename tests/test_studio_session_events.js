const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync('static/app.js', 'utf8');
const v2 = fs.readFileSync('static/v2.js', 'utf8');

const access = app.slice(
    app.indexOf('const studioAccess ='),
    app.indexOf('async function load(show=false)')
);

const lifecycle = v2.slice(
    v2.indexOf('// UI-004C — Cross-tab session lifecycle.'),
    v2.indexOf("document.addEventListener('submit', async e => {")
);

const storage = new Map();
const tabStorage = new Map();
const events = {};
const timers = new Map();

let timerId = 0;
let logins = 0;
let invalidations = 0;
let monitorStops = 0;
let recoveryControls = 0;

const ctx = vm.createContext({
    localStorage: {
        getItem: k => storage.get(k) ?? null,
        setItem: (k,v) => storage.set(k,v)
    },
    sessionStorage: {
        getItem: k => tabStorage.get(k) ?? null,
        setItem: (k,v) => tabStorage.set(k,v),
        removeItem: k => tabStorage.delete(k)
    },
    window: {
        addEventListener: (k,fn) => events[k] = fn
    },
    document: {
        hidden: false,
        addEventListener: (k,fn) => events[k] = fn
    },
    setTimeout(fn) {
        timers.set(++timerId, fn);
        return timerId;
    },
    clearTimeout: id => timers.delete(id),
    saving: false,
    reviewSavePending: null,
    overviewRefresh: {
        invalidate: () => invalidations++
    },
    mountNasBackupMonitor(show) {
        assert.equal(show, false);
        monitorStops++;
    },
    loginView: () => logins++,
    reviewSaveControls(pending, locked) {
        assert.equal(locked, true);
        assert.equal(pending.authRequired, true);
        recoveryControls++;
    },
    statusText() {},
    ai34ModalMessage() {},
    toast() {},
    $: () => null
});

vm.runInContext(access, ctx);
vm.runInContext(lifecycle, ctx);

const api = vm.runInContext('studioAccess', ctx);
const key = api.sharedKey();

api.accept('management');

events.storage({key: 'unrelated.preference'});

assert.equal(logins, 0);
assert.equal(api.canWrite(), true);

console.log('PASS unrelated storage events ignored');

storage.set(key, 'remote-login-1');
events.storage({key});

assert.equal(api.requiresLogin(), true);
assert.equal(api.canWrite(), false);
assert.equal(logins, 1);
assert.equal(invalidations, 1);
assert.equal(monitorStops, 1);

console.log('PASS stale session locked and monitoring stopped');

events.focus();

assert.equal(logins, 1);

console.log('PASS repeated events do not duplicate cleanup');

api.confirmLogin('management');

ctx.reviewSavePending = {
    body: '{"original":"request"}',
    authRequired: false
};

storage.set(key, 'remote-login-2');
events.focus();

assert.equal(ctx.reviewSavePending.authRequired, true);
assert.equal(
    ctx.reviewSavePending.body,
    '{"original":"request"}'
);
assert.equal(recoveryControls, 1);
assert.equal(logins, 1);
assert.equal(api.canWrite(), false);

console.log('PASS pending recovery request preserved');

ctx.reviewSavePending = null;
api.confirmLogin('management');
ctx.saving = true;

storage.set(key, 'remote-login-3');
events.pageshow();

assert.equal(api.canWrite(), false);
assert.equal(timers.size, 1);
assert.equal(logins, 1);

ctx.saving = false;

for (const [id,fn] of [...timers]) {
    timers.delete(id);
    fn();
}

assert.equal(logins, 2);
assert.equal(timers.size, 0);

console.log('PASS in-flight save allowed to settle');

api.confirmLogin('display');

storage.set(key, 'remote-login-4');
ctx.document.hidden = true;

events.visibilitychange();

assert.equal(api.isDisplay(), true);

ctx.document.hidden = false;
events.visibilitychange();

assert.equal(api.requiresLogin(), true);
assert.equal(logins, 3);

console.log('PASS session verified when tab becomes visible');

console.log('PASS UI-004C browser lifecycle suite');
