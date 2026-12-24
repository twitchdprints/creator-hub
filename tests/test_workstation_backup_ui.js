const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js', 'utf8');
const start = source.indexOf(
    'function mountWorkstationBackupMonitor(parent)'
);
const end = source.indexOf(
    '/* Unbound — NAS cloud backup monitor */'
);

assert(start >= 0 && end > start);

const fields = new Map();
const timers = new Map();

let timerId = 0;
let requests = 0;
let response;
let offline = false;

function element() {
    return {
        textContent: '',
        hidden: false,
        dataset: {},
        children: [],
        isConnected: true,

        querySelector(key) {
            if (!fields.has(key)) {
                fields.set(key, element());
            }
            return fields.get(key);
        },

        append(...items) {
            this.children.push(...items);
        },

        remove() {
            this.isConnected = false;
        }
    };
}

const panel = element();

const document = {
    hidden: false,
    createElement(tag) {
        return tag === 'section' ? panel : element();
    }
};

const context = vm.createContext({
    document,
    AbortController,

    fetch: async () => {
        requests++;
        if (offline) throw Error('Offline');

        return {
            ok: true,
            json: async () => response
        };
    },

    setTimeout(fn, delay) {
        const id = ++timerId;
        timers.set(id, {fn, delay});
        return id;
    },

    clearTimeout(id) {
        timers.delete(id);
    }
});

vm.runInContext(source.slice(start, end), context);

const get = key =>
    fields.get('[data-ws="' + key + '"]');

const settle = () =>
    new Promise(resolve => setImmediate(resolve));

async function poll() {
    const entry = [...timers.entries()]
        .find(([, t]) => t.delay === 30000);

    assert(entry, 'Missing polling timer');

    timers.delete(entry[0]);
    entry[1].fn();
    await settle();
}

async function main() {
    response = {
        simulated: true,
        mode: 'live',
        status: 'running',
        current_folder: 'Videos',
        folders_total: 5,
        folders_completed: 1,
        bytes_reported: 1833951035,
        folders: [
            {name: 'Pictures', status: 'completed'},
            {name: 'Videos', status: 'running'}
        ]
    };

    const stop = context.mountWorkstationBackupMonitor({
        prepend() {}
    });

    await settle();

    assert.match(get('mode').textContent, /simulation/i);
    assert.equal(
        get('lastLabel').textContent,
        'Example last successful backup'
    );

    assert.equal(get('progress').value, 1);
    assert.equal(get('progress').max, 5);
    assert.match(get('bytes').textContent, /Example: 1.71 GiB/);

    console.log('PASS simulation and folder progress');

    response = {
        ...response,
        simulated: false,
        status: 'interrupted'
    };

    await poll();

    assert.equal(get('status').textContent, 'Interrupted');
    assert.match(get('bytes').textContent, /1.71 GiB/);
    assert.equal(get('transferArea').hidden, false);

    console.log('PASS interrupted backup and GiB counter');

    response.bytes_reported = 52428800;
    await poll();

    assert.match(get('bytes').textContent, /50.00 MiB/);

    console.log('PASS MiB formatting');

    response.bytes_reported = 0;
    await poll();

    assert.equal(get('transferArea').hidden, false);
    assert.match(get('bytes').textContent, /0 B/);

    console.log('PASS zero-byte incremental backup');

    response.bytes_reported = null;
    await poll();

    assert.equal(get('transferArea').hidden, true);

    console.log('PASS unknown byte total');

    response.mode = 'simulation';
    response.bytes_reported = 1073741824;
    await poll();

    assert.equal(get('transferArea').hidden, true);

    console.log('PASS dry-run transfer protection');

    response.mode = 'live';
    response.status = 'completed';
    response.folders_completed = 5;
    await poll();

    assert.equal(get('status').textContent, 'Completed');
    assert.equal(get('progress').value, 5);

    console.log('PASS completed backup');

    response.status = 'unavailable';
    response.stale = true;
    await poll();

    assert.equal(get('progressArea').hidden, true);
    assert.equal(get('transferArea').hidden, true);
    assert.match(get('message').textContent, /stale/i);

    console.log('PASS stale telemetry');


    const history = {
        run_id: 'history-test',
        result: 'completed',
        finished_at: '2026-12-22T04:54:00Z',
        bytes_copied: 4805030314,
        duration_seconds: 3239,
        folders_completed: 5,
        folders_total: 5,
        files_copied: 99,
        files_failed: 0
    };

    response = {
        simulated: false,
        mode: 'live',
        status: 'completed',
        stale: false,
        last_success_at: history.finished_at,
        last_success_summary: history,
        folders_total: 5,
        folders_completed: 5,
        bytes_reported: history.bytes_copied
    };

    await poll();

    assert.equal(get('speedLabel').textContent, 'Data copied');
    assert.equal(get('speed').textContent, '4.48 GiB');
    assert.equal(get('etaLabel').textContent, 'Duration');
    assert.equal(get('eta').textContent, '53m 59s');
    assert.equal(get('files').textContent, '5/5');
    assert.equal(get('folder').textContent, 'Successful');

    assert.match(
        get('metricsNote').textContent,
        /Last successful backup statistics/
    );

    assert.match(
        get('metricsNote').textContent,
        /99 files copied/
    );

    assert.equal(get('transferArea').hidden, true);
    assert.equal(get('transferNote').hidden, true);
    assert.equal(get('progressArea').hidden, true);

    console.log('PASS compact completed-state layout');
    console.log('PASS adaptive historical metrics');

    response.status = 'failed';
    await poll();

    assert.equal(get('status').textContent, 'Failed');
    assert.equal(get('speed').textContent, '4.48 GiB');
    assert.equal(get('folder').textContent, 'Successful');

    assert.match(
        get('metricsNote').textContent,
        /Last successful backup statistics/
    );

    console.log('PASS failed run distinguished from history');

    response.status = 'running';
    response.current_folder = 'Videos';

    response.folders = [
        {
            name: 'Pictures',
            status: 'completed',
            files_copied: 10
        },
        {
            name: 'Videos',
            status: 'running'
        }
    ];

    response.activity = {
        share_write_mbps: 10.9
    };

    await poll();

    assert.equal(
        get('speedLabel').textContent,
        'NAS write speed'
    );

    assert.equal(get('speed').textContent, '10.9 Mbps');
    assert.equal(get('eta').textContent, '--');
    assert.equal(get('files').textContent, '10');
    assert.equal(get('folder').textContent, 'Videos');

    assert.equal(get('transferArea').hidden, false);

    console.log('PASS live transfer counter restored');
    console.log('PASS transition from history to live metrics');

    response.status = 'unavailable';
    response.stale = true;

    await poll();

    assert.equal(get('status').textContent, 'Unavailable');
    assert.equal(get('speed').textContent, '4.48 GiB');
    assert.match(get('message').textContent, /stale/i);

    console.log('PASS stale activity retains labeled history');

    response.last_success_at = '2026-12-23T04:54:00Z';

    await poll();

    assert.equal(get('speed').textContent, '--');
    assert.equal(get('folder').textContent, '--');

    console.log('PASS mismatched historical run rejected');

    response.last_success_at = history.finished_at;
    response.status = 'completed';
    response.stale = false;

    response.last_success_summary = {
        ...history,
        bytes_copied: 0,
        duration_seconds: 0,
        files_copied: 0
    };

    await poll();

    assert.equal(get('speed').textContent, '0 B');
    assert.equal(get('eta').textContent, '0m 0s');

    console.log('PASS zero historical statistics preserved');

    response.last_success_summary = {
        ...history,
        bytes_copied: null,
        duration_seconds: null
    };

    await poll();

    assert.equal(get('speed').textContent, '--');
    assert.equal(get('eta').textContent, '--');

    assert.equal(get('transferArea').hidden, false);

    console.log('PASS fallback transfer information retained');
    console.log('PASS missing historical metrics stay unknown');

    response.last_success_summary = history;
    response.simulated = true;

    await poll();

    assert.equal(get('speed').textContent, '--');
    assert.equal(get('folder').textContent, '--');

    console.log('PASS simulated history suppressed');

    response.simulated = false;
    response.history_error = true;

    await poll();

    assert.match(
        get('metricsNote').textContent,
        /History storage unavailable/
    );

    console.log('PASS history storage warning');

    offline = true;
    await poll();

    assert.equal(get('status').textContent, 'Unavailable');
    assert.equal(get('details').hidden, true);

    console.log('PASS connection failure');

    document.hidden = true;
    const before = requests;
    await poll();

    assert.equal(requests, before);

    console.log('PASS hidden-tab protection');

    stop();

    assert.equal(timers.size, 0);
    assert.equal(panel.isConnected, false);
    assert(source.includes('stopWorkstation();'));

    console.log('PASS polling cleanup');
    console.log('=== UI-005 FRONTEND TESTS PASSED ===');
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
