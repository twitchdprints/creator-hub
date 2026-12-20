const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js', 'utf8');
const marker = 'function mountKlipperMonitor(parent)';
assert(source.includes(marker));

const code = source.slice(source.indexOf(marker));
const flush = () => new Promise(resolve => setImmediate(resolve));

const sample = {
    connection: 'online',
    state: 'printing',
    nozzle_c: 210.5,
    bed_c: 60.2,
    nozzle_target_c: 210,
    bed_target_c: 60,
    progress_percent: 25,
    current_layer: 25,
    total_layer: 100,
    filename: 'test.gcode',
    observed_at: '2026-12-20T04:51:38Z',
    message: ''
};

function setup(data, options = {}) {
    const elements = new Map();
    const timers = new Map();
    const requests = [];
    let nextTimer = 0;

    const panel = {
        hidden: false,
        isConnected: false,
        querySelector(key) {
            if (!elements.has(key)) {
                elements.set(key, {
                    textContent: '',
                    hidden: false,
                    dataset: {},
                    value: 0
                });
            }
            return elements.get(key);
        },
        remove() {
            this.isConnected = false;
        }
    };

    const parent = {
        append(element) {
            element.isConnected = true;
        }
    };

    const context = vm.createContext({
        document: {
            hidden: !!options.hidden,
            createElement: () => panel
        },
        AbortController,
        setTimeout(fn, delay) {
            timers.set(++nextTimer, {fn, delay});
            return nextTimer;
        },
        clearTimeout(id) {
            timers.delete(id);
        },
        async fetch(url, config) {
            requests.push({url, config});
            if (options.fail) throw new Error('Offline');
            return {
                status: options.status || 200,
                ok: !options.status,
                json: async () => data
            };
        }
    });

    vm.runInContext(code, context);
    const stop = context.mountKlipperMonitor(parent);

    return {
        panel, timers, requests, stop,
        el: key => panel.querySelector(
            '[data-k="' + key + '"]'
        )
    };
}

(async () => {
    let t = setup(sample);
    await flush();

    assert.equal(t.panel.hidden, false);
    assert.equal(t.el('status').textContent, 'Printing');
    assert.equal(t.el('nozzle').textContent, '210.5°C');
    assert.equal(t.el('bed').textContent, '60.2°C');
    assert.equal(t.el('percent').textContent, '25.0%');
    assert.equal(t.el('layers').textContent, '25 / 100');
    assert.equal(t.el('progress').hidden, false);
    assert.equal(t.el('progress').value, 25);
    assert.equal(t.requests[0].url, '/api/klipper/status');
    assert(t.panel.innerHTML.includes('klipper-icon'));
    console.log('PASS live telemetry and CoreXY icon');

    t.stop();
    assert.equal(t.timers.size, 0);
    assert.equal(t.panel.isConnected, false);
    assert.equal(t.requests[0].config.signal.aborted, true);
    console.log('PASS polling cleanup');

    t = setup({...sample, state: 'standby'});
    await flush();
    assert.equal(t.el('progress').hidden, true);
    t.stop();
    console.log('PASS standby presentation');

    const thermal = {
        ...sample,
        state: 'standby',
        nozzle_c: 80.5,
        nozzle_target_c: 195,
        bed_c: 27.7,
        bed_target_c: 60
    };

    const cases = [
        ['Heating', thermal],
        ['Preheated', {
            ...thermal,
            nozzle_c: 195.3,
            bed_c: 60.1
        }],
        ['Preheated', {
            ...thermal,
            nozzle_c: 195,
            bed_target_c: 0
        }],
        ['Cooldown', {
            ...thermal,
            nozzle_target_c: 0,
            bed_target_c: 0
        }],
        ['Standby', {
            ...thermal,
            nozzle_c: 25,
            bed_c: 24,
            nozzle_target_c: 0,
            bed_target_c: 0
        }],
        ['Printing', {...thermal, state: 'printing'}],
        ['Paused', {...thermal, state: 'paused'}],
        ['Error', {...thermal, state: 'error'}],
        ['Unreachable', {...thermal, connection: 'unreachable'}]
    ];

    for (const [expected, data] of cases) {
        t = setup(data);
        await flush();
        assert.equal(t.el('status').textContent, expected);
        assert.equal(
            t.el('icon').dataset.state,
            t.el('status').dataset.state
        );
        t.stop();
        console.log('PASS status: ' + expected);
    }


    t = setup({
        connection: 'unreachable',
        message: 'Moonraker connection unavailable'
    });
    await flush();
    assert.equal(t.el('nozzle').textContent, '--');
    assert.equal(t.el('progress').hidden, true);
    assert.equal(t.el('message').hidden, false);
    t.stop();
    console.log('PASS unreachable printer');

    t = setup({}, {fail: true});
    await flush();
    assert.equal(t.el('status').textContent, 'Unavailable');
    t.stop();
    console.log('PASS network failure');

    t = setup({connection: 'disabled'});
    await flush();
    assert.equal(t.panel.hidden, true);
    assert.equal(t.timers.size, 0);
    t.stop();
    console.log('PASS disabled monitoring');

    t = setup({}, {status: 401});
    await flush();
    assert.equal(t.panel.hidden, true);
    assert.equal(t.timers.size, 0);
    t.stop();
    console.log('PASS authentication expiration');

    t = setup(sample, {hidden: true});
    await flush();
    assert.equal(t.requests.length, 0);
    t.stop();
    console.log('PASS hidden-tab protection');

    console.log('=== UI-006A FRONTEND TESTS PASSED ===');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
