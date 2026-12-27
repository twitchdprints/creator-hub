const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('static/app.js', 'utf8');

const start = src.indexOf('const overviewRefresh =');
const end = src.indexOf('function overviewPreset()', start);

assert(start >= 0 && end > start);

function harness(initial = null, blocked = false) {
    const timers = new Map();
    const docEvents = {};
    const winEvents = {};
    const storage = new Map();
    const status = {textContent: ''};
    const modal = {open: false};

    let nextTimer = 0;
    let renders = 0;
    let requests = 0;
    let logins = 0;
    let page = 'dashboard';

    const key = 'unbound.overviewRefreshSeconds';

    if (initial !== null) storage.set(key, initial);

    const ctx = vm.createContext({
        loaded: true,
        saving: false,
        aiBusy: false,
        version: 1,
        state: {projects: [], equipment: []},
        AbortController,

        localStorage: {
            getItem(k) {
                if (blocked) throw Error('Storage blocked');
                return storage.get(k) ?? null;
            },
            setItem(k, v) {
                if (blocked) throw Error('Storage blocked');
                storage.set(k, v);
            }
        },

        document: {
            hidden: false,
            activeElement: null,
            addEventListener(name, fn) {
                docEvents[name] = fn;
            }
        },

        window: {
            addEventListener(name, fn) {
                winEvents[name] = fn;
            }
        },

        $: selector => ({
            '#modal': modal,
            '#overview-refresh-status': status
        })[selector] || null,

        route: () => page,

        setTimeout(fn, delay) {
            const id = ++nextTimer;
            timers.set(id, {fn, delay});
            return id;
        },

        clearTimeout(id) {
            timers.delete(id);
        },

        fetch: async () => {
            requests++;
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    mode: 'management', version: ctx.version,
                    state: ctx.state
                })
            };
        },

        render() {
            renders++;
            api.rendered();
        },

        loginView() {
            logins++;
            ctx.loaded = false;
        },

        mountNasBackupMonitor() {}
    });

    const accessStart = src.indexOf('const studioAccess =');
    const accessEnd = src.indexOf(
        'async function load(show=false)', accessStart
    );

    assert(accessStart >= 0 && accessEnd > accessStart);

    vm.runInContext(
        src.slice(accessStart, accessEnd), ctx
    );

    vm.runInContext(
        "studioAccess.accept('management')", ctx
    );

    vm.runInContext(src.slice(start, end), ctx);

    const api = vm.runInContext('overviewRefresh', ctx);

    return {
        ctx, api, storage, status, modal, key,

        renders: () => renders,
        requests: () => requests,
        logins: () => logins,

        delays: () =>
            [...timers.values()].map(t => t.delay),

        choose(value) {
            docEvents.change({
                target: {
                    id: 'overview-refresh-interval',
                    value
                }
            });
        },

        navigate(value) {
            page = value;
            winEvents.hashchange();
            api.rendered();
        },

        visibility(hidden) {
            ctx.document.hidden = hidden;
            docEvents.visibilitychange();
        },

        async fire(delay) {
            const matches = [...timers.entries()]
                .filter(([, t]) => t.delay === delay);

            assert.equal(matches.length, 1);

            const [id, timer] = matches[0];
            timers.delete(id);

            return timer.fn();
        }
    };
}

(async () => {
    // Studio refresh must not overwrite Management settings.
    for (const preference of [null, '0', '60', '120']) {
        const studio = harness(preference);

        vm.runInContext(
            "studioAccess.reset(); studioAccess.accept('display');",
            studio.ctx
        );

        studio.ctx.fetch = async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                mode: 'display',
                version: studio.ctx.version,
                state: studio.ctx.state
            })
        });

        studio.api.rendered();

        assert.deepEqual(studio.delays(), [30000]);

        assert.match(
            studio.status.textContent,
            /Auto-refresh: every 30 seconds/
        );

        await studio.fire(30000);

        assert.equal(studio.logins(), 0);
        assert.equal(studio.renders(), 0);
        assert.deepEqual(studio.delays(), [30000]);

        assert.equal(
            studio.storage.get(studio.key),
            preference === null ? undefined : preference
        );

        vm.runInContext(
            "studioAccess.reset(); studioAccess.accept('management');",
            studio.ctx
        );

        studio.api.rendered();

        assert.deepEqual(
            studio.delays(),
            preference && preference !== '0'
                ? [Number(preference) * 1000]
                : []
        );
    }

    console.log(
        'PASS independent Studio refresh and Management preferences'
    );

    // A shared browser cookie may change permissions.
    // Never silently accept the new permission level.
    for (const mode of ['display', 'invalid', undefined]) {
        const changed = harness('30');
        changed.api.rendered();

        changed.ctx.fetch = async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                mode,
                version: changed.ctx.version,
                state: changed.ctx.state
            })
        });

        await changed.fire(30000);

        assert.equal(changed.logins(), 1);
        assert.equal(changed.renders(), 0);
        assert.equal(changed.ctx.loaded, false);
    }

    console.log('PASS changed or invalid session rejection');

    // Disabled by default and invalid preference fallback.
    for (const value of [null, 'invalid', '15']) {
        const h = harness(value);
        h.api.rendered();

        assert.deepEqual(h.delays(), []);
        assert.match(h.status.textContent, /Auto-refresh off/);
    }

    console.log('PASS default Off and invalid preferences');

    // Preference persistence and interval selection.
    const h = harness();

    for (const seconds of ['30', '60', '120', '300']) {
        h.choose(seconds);
        assert.equal(h.storage.get(h.key), seconds);
        assert.deepEqual(h.delays(), [Number(seconds) * 1000]);
    }

    h.choose('60');
    h.choose('invalid');

    assert.deepEqual(h.delays(), [60000]);

    console.log('PASS browser preferences and timer replacement');

    // Same workspace version does not rerender.
    await h.fire(60000);

    assert.equal(h.requests(), 1);
    assert.equal(h.renders(), 0);
    assert.match(h.status.textContent, /Last refreshed:/);
    assert.deepEqual(h.delays(), [60000]);

    // Updated workspace version rerenders once.
    h.ctx.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
            mode: 'management', version: 2,
            state: {
                projects: [{id: 'example'}],
                equipment: []
            }
        })
    });

    await h.fire(60000);

    assert.equal(h.ctx.version, 2);
    assert.equal(h.ctx.state.projects.length, 1);
    assert.equal(h.renders(), 1);
    assert.deepEqual(h.delays(), [60000]);

    console.log('PASS changed and unchanged workspace versions');

    // Pause while editing, saving or generating AI output.
    const guarded = harness('30');
    guarded.api.rendered();

    guarded.modal.open = true;
    await guarded.fire(30000);

    guarded.modal.open = false;
    guarded.ctx.saving = true;
    await guarded.fire(30000);

    guarded.ctx.saving = false;
    guarded.ctx.aiBusy = true;
    await guarded.fire(30000);

    guarded.ctx.aiBusy = false;
    guarded.ctx.document.activeElement = {
        closest: () => true,
        matches: () => true
    };
    await guarded.fire(30000);

    assert.equal(guarded.requests(), 0);

    guarded.ctx.document.activeElement = null;

    console.log('PASS modal, save, AI and focus protection');

    // No refresh outside Overview or in hidden tabs.
    guarded.navigate('projects');
    assert.deepEqual(guarded.delays(), []);

    guarded.navigate('dashboard');
    assert.deepEqual(guarded.delays(), [30000]);

    guarded.visibility(true);
    assert.deepEqual(guarded.delays(), []);

    guarded.visibility(false);
    assert.deepEqual(guarded.delays(), [30000]);

    console.log('PASS navigation and visibility lifecycle');

    // Manual refresh cancels pending automatic requests.
    const race = harness('30');
    race.api.rendered();

    let resolveResponse;
    let requestSignal;

    race.ctx.fetch = (_, options) => {
        requestSignal = options.signal;
        return new Promise(resolve => {
            resolveResponse = resolve;
        });
    };

    const pending = race.fire(30000);

    race.api.manualStarted();

    assert.equal(requestSignal.aborted, true);

    race.ctx.version = 3;
    race.ctx.state = {
        projects: [{id: 'newer'}],
        equipment: []
    };

    resolveResponse({
        ok: true,
        status: 200,
        json: async () => ({
            mode: 'management', version: 2,
            state: {projects: [], equipment: []}
        })
    });

    await pending;

    assert.equal(race.ctx.version, 3);
    assert.equal(race.ctx.state.projects[0].id, 'newer');
    assert.deepEqual(race.delays(), []);

    race.api.manualFinished();
    assert.deepEqual(race.delays(), [30000]);

    console.log('PASS manual refresh and stale response protection');

    // Connection failure retains existing workspace.
    const failure = harness('30');
    failure.api.rendered();

    const original = failure.ctx.state;

    failure.ctx.fetch = async () => {
        throw Error('Network unavailable');
    };

    await failure.fire(30000);

    assert.equal(failure.ctx.state, original);
    assert.match(failure.status.textContent, /retrying/);
    assert.deepEqual(failure.delays(), [30000]);

    console.log('PASS network failure and retry');

    // Authentication expiration.
    const expired = harness('30');
    expired.api.rendered();

    expired.ctx.fetch = async () => ({
        ok: false,
        status: 401
    });

    await expired.fire(30000);

    assert.equal(expired.logins(), 1);
    assert.deepEqual(expired.delays(), []);

    console.log('PASS authentication expiration');

    // Session-only operation when storage is unavailable.
    const blocked = harness(null, true);

    blocked.choose('60');

    assert.deepEqual(blocked.delays(), [60000]);

    blocked.choose('0');

    assert.deepEqual(blocked.delays(), []);

    console.log('PASS blocked storage and disabling refresh');


    // Request timeout must retain data and retry.
    const timeout = harness('30');
    timeout.api.rendered();

    const retained = timeout.ctx.state;

    timeout.ctx.fetch = (_, options) =>
        new Promise((resolve, reject) => {
            options.signal.addEventListener('abort', () =>
                reject(Error('Request aborted'))
            );
        });

    const timedRequest = timeout.fire(30000);

    await timeout.fire(15000);
    await timedRequest;

    assert.equal(timeout.ctx.state, retained);
    assert.match(timeout.status.textContent, /retrying/);
    assert.deepEqual(timeout.delays(), [30000]);

    console.log('PASS UI-003 request timeout');

    // Late responses must not replace data after navigation,
    // disabling refresh or opening an editing dialog.
    for (const action of ['navigate', 'disable', 'modal']) {
        const late = harness('30');
        late.api.rendered();

        const original = late.ctx.state;
        let resolve;

        late.ctx.fetch = () =>
            new Promise(r => { resolve = r; });

        const request = late.fire(30000);

        if (action === 'navigate')
            late.navigate('projects');

        if (action === 'disable')
            late.choose('0');

        if (action === 'modal')
            late.modal.open = true;

        resolve({
            ok: true,
            status: 200,
            json: async () => ({
                mode: 'management', version: 2,
                state: {projects: [], equipment: []}
            })
        });

        await request;

        assert.equal(late.ctx.state, original);
        assert.equal(late.ctx.version, 1);
        assert.equal(late.renders(), 0);
    }

    console.log('PASS UI-003 late response cancellation');

    // Older server versions must not replace newer data.
    const older = harness('30');
    older.ctx.version = 5;
    older.api.rendered();

    const newest = older.ctx.state;

    older.ctx.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
            mode: 'management', version: 4,
            state: {projects: [], equipment: []}
        })
    });

    await older.fire(30000);

    assert.equal(older.ctx.version, 5);
    assert.equal(older.ctx.state, newest);
    assert.equal(older.renders(), 0);

    console.log('PASS UI-003 older workspace rejection');

    console.log('PASS UI-003 Overview automatic refresh');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
