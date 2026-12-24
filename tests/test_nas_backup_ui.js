const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js', 'utf8');

const start = source.indexOf(
    'function mountNasBackupMonitor(show)'
);

const end = source.indexOf(
    '// Interactive equipment investment dashboard',
    start
);

assert(start >= 0 && end > start);

const fields = new Map();
const timers = new Map();

let timerId = 0;
let response;
let offline = false;

function element() {
    return {
        textContent: '',
        hidden: false,
        dataset: {},
        isConnected: true,
        firstChild: null,
        append() {},
        appendChild() {},
        querySelector(key) {
            if (!fields.has(key)) {
                fields.set(key, element());
            }
            return fields.get(key);
        }
    };
}

const context = vm.createContext({
    document: {
        getElementById: () => element(),
        createElement: () => element()
    },

    AbortController,

    mountWorkstationBackupMonitor: () => () => {},
    mountKlipperMonitor: () => () => {},

    fetch: async () => {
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
    fields.get('[data-nas="' + key + '"]');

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
    const history = {
        result: 'completed',
        source: 'journal',
        finishedAt: '2026-12-22T09:24:48+00:00',
        bytesCopied: 4806068404,
        durationSeconds: 1320,
        foldersCompleted: 5,
        foldersTotal: 5,
        filesCopied: null
    };

    response = {
        state: 'idle',
        simulated: false,
        progress: null,
        lastSuccessSummary: history,
        nextRun: 'Daily at 02:00'
    };

    context.mountNasBackupMonitor(true);

    assert(
        [...timers.values()].some(t => t.delay === 20000),
        'NAS request timeout must allow backend collection'
    );

    await settle();

    console.log('PASS NAS request timeout budget');

    assert.equal(get('speedLabel').textContent, 'Data copied');
    assert.equal(get('speed').textContent, '≈ 4.48 GiB');
    assert.equal(get('eta').textContent, '22m');
    assert.equal(get('files').textContent, '5/5');
    assert.equal(get('folder').textContent, 'Successful');

    assert.match(
        get('metricsNote').textContent,
        /Final file count unavailable/
    );

    console.log('PASS NAS historical statistics');

    response.state = 'failed';
    await poll();

    assert.equal(get('status').textContent, 'Failed');
    assert.equal(get('speed').textContent, '≈ 4.48 GiB');

    console.log('PASS failed run distinguished from history');

    response.state = 'uploading';

    response.progress = {
        transferredBytes: 1024,
        totalBytes: 2048,
        percent: 50,
        speedMbps: 35.7,
        eta: '12m13s',
        filesCompleted: 30,
        filesTotal: 100,
        folder: 'Backups'
    };

    await poll();

    assert.equal(get('speed').textContent, '35.7 Mbps');
    assert.equal(get('eta').textContent, '12m13s');
    assert.equal(get('files').textContent, '30/100');
    assert.equal(get('folder').textContent, 'Backups');
    assert.equal(get('progressArea').hidden, false);
    assert.equal(get('next').textContent, 'Daily at 02:00');

    console.log('PASS live metrics and schedule visibility');

    response.progress.percent = null;
    await poll();

    assert.equal(get('progressArea').hidden, true);

    console.log('PASS missing progress protection');

    response.state = 'running';
    response.progress = null;

    await poll();

    assert.equal(get('speed').textContent, '--');
    assert.equal(get('eta').textContent, '--');

    console.log('PASS unknown live statistics');

    response.state = 'idle';
    response.historyOutdated = true;

    await poll();

    assert.equal(get('speed').textContent, '--');

    assert.match(
        get('metricsNote').textContent,
        /Newer successful backup reported/
    );

    console.log('PASS outdated history rejected');

    response.historyOutdated = false;
    response.simulated = true;

    await poll();

    assert.equal(get('speed').textContent, '--');
    assert.equal(get('folder').textContent, '--');
    assert.match(get('mode').textContent, /simulation/i);

    console.log('PASS simulation isolation');

    response.simulated = false;
    response.journalError = true;

    await poll();

    assert.match(
        get('metricsNote').textContent,
        /Journal unavailable/
    );

    console.log('PASS journal warning');

    offline = true;
    await poll();

    assert.equal(get('status').textContent, 'Unavailable');
    assert.equal(get('speed').textContent, '--');

    console.log('PASS connection failure');

    context.mountNasBackupMonitor.cleanup();

    assert.equal(timers.size, 0);

    console.log('PASS polling cleanup');
    console.log('=== NAS FRONTEND TESTS PASSED ===');
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
