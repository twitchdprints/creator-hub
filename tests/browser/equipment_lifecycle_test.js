const assert = require('node:assert/strict');

const sleep = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

async function main() {
    const tabs = await fetch(
        `http://127.0.0.1:${process.env.CDP_PORT}/json/list`
    ).then(r => r.json());

    const tab = tabs.find(t => t.type === 'page');
    assert(tab, 'Chromium page target unavailable');

    const ws = new WebSocket(tab.webSocketDebuggerUrl);

    await new Promise((resolve,reject) => {
        ws.addEventListener('open',resolve,{once:true});
        ws.addEventListener('error',reject,{once:true});
    });

    let sequence = 0;
    const pending = new Map();
    const errors = [];
    const failures = [];

    ws.addEventListener('message', event => {
        const message = JSON.parse(event.data);

        if (message.method === 'Runtime.exceptionThrown') {
            const detail = message.params.exceptionDetails;
            errors.push(
                detail.exception?.description ||
                detail.text
            );
        }

        if (message.id && pending.has(message.id)) {
            const request = pending.get(message.id);
            pending.delete(message.id);

            if (message.error)
                request.reject(Error(message.error.message));
            else
                request.resolve(message.result);
        }
    });

    function command(method,params={}) {
        return new Promise((resolve,reject) => {
            const id = ++sequence;
            pending.set(id,{resolve,reject});
            ws.send(JSON.stringify({id,method,params}));
        });
    }

    async function evaluate(expression) {
        const result = await command('Runtime.evaluate',{
            expression,
            returnByValue:true,
            awaitPromise:true
        });

        if (result.exceptionDetails)
            throw Error(
                result.exceptionDetails.exception?.description ||
                result.exceptionDetails.text
            );

        return result.result.value;
    }

    async function until(expression,label) {
        for (let i=0;i<60;i++) {
            if (await evaluate(expression)) return;
            await sleep(200);
        }

        throw Error('Timeout: '+label);
    }

    async function login(layout) {
        await until(
            "Boolean(document.querySelector('#login-form'))",
            'Login form'
        );

        await evaluate(`
            (() => {
                document.querySelector('#login-layout').value =
                    ${JSON.stringify(layout)};

                document.querySelector('#password').value =
                    'studio-test-password-123';

                document.querySelector(
                    '#login-form button'
                ).click();
            })()
        `);

        await until(
            "typeof loaded !== 'undefined' && loaded",
            layout+' authentication'
        );

        await sleep(500);

        console.log('PASS authenticated:',layout);
    }

    async function inspect(label) {
        const result = await evaluate(`
            (() => {
                const content =
                    document.querySelector('#content');

                const sidebar =
                    document.querySelector('.sidebar');

                return {
                    route:location.hash,
                    heading:
                        content?.querySelector('h1')
                        ?.textContent.trim() || '',
                    breadcrumb:
                        document.querySelector('#crumb')
                        ?.textContent.trim() || '',
                    permission:studioAccess.permission(),
                    layout:studioAccess.layout(),
                    sidebarVisible:Boolean(
                        sidebar?.getClientRects().length
                    ),
                    placeholder:
                        /under development/i.test(
                            content?.textContent || ''
                        ),
                    actions:Array.from(
                        content?.querySelectorAll(
                            '[data-action]'
                        ) || []
                    ).map(e=>e.dataset.action),
                    text:(content?.innerText || '')
                        .trim().slice(0,300)
                };
            })()
        `);

        console.log(label,JSON.stringify(result));

        if (result.placeholder || !result.text)
            failures.push(label+' incomplete or empty');

        return result;
    }

    async function navigate(hash) {
        await evaluate(
            'location.hash='+JSON.stringify(hash)
        );
        await sleep(600);
    }

    async function filter(mode) {
        await evaluate(`
            (() => {
                const select=document.querySelector(
                    '#equipment-archive-filter'
                );

                select.value=${JSON.stringify(mode)};
                select.dispatchEvent(
                    new Event('change',{bubbles:true})
                );
            })()
        `);
    }

    async function inventory() {
        return evaluate(`
            (async()=>{
                const response=await fetch('/api/state');
                return (await response.json()).state;
            })()
        `);
    }

    async function lifecycle(action, accept=true) {
        const selector=
            '[data-action="'+action+'-equipment"]'+
            '[data-id="qa-camera"]';

        const opening=new Promise(resolve=>{
            const listener=event=>{
                const message=JSON.parse(event.data);

                if(message.method===
                    'Page.javascriptDialogOpening'){
                    ws.removeEventListener('message',listener);
                    resolve(message.params);
                }
            };

            ws.addEventListener('message',listener);
        });

        const click=evaluate(
            'document.querySelector('+
            JSON.stringify(selector)+').click()'
        );

        const dialog=await Promise.race([
            opening,
            sleep(5000).then(()=>{
                throw Error('Confirmation dialog missing');
            })
        ]);

        assert.equal(dialog.type,'confirm');

        await command('Page.handleJavaScriptDialog',{
            accept
        });

        await click;
    }

    try {
        await command('Runtime.enable');
        await command('Page.enable');

        await command('Page.navigate',{
            url:process.env.QA_URL+'/#equipment'
        });

        await login('management');

        await until(
            "Boolean(document.querySelector('#equipment-results'))",
            'Equipment inventory'
        );

        const original=await inventory();

        const camera=original.equipment.find(
            item=>item.id==='qa-camera'
        );

        assert(camera);

        const totals=await evaluate(`
            gearLifecycleInvestment(state.equipment)
        `);

        assert.equal(await evaluate(
            "document.querySelector('#equipment-archive-filter').value"
        ),'active');

        console.log('PASS default active inventory');

        await lifecycle('archive',false);

        assert.deepEqual(await inventory(),original);

        console.log('PASS cancelled archive preserves workspace');

        await lifecycle('archive');

        await until(`
            state.equipment.find(
                x=>x.id==='qa-camera'
            ).archived===true
        `,'Equipment archived');

        const archived=await inventory();

        const retained=archived.equipment.find(
            x=>x.id==='qa-camera'
        );

        assert.equal(retained.archived,true);
        assert(retained.archivedAt);

        const restoredFields={...retained};
        delete restoredFields.archived;
        delete restoredFields.archivedAt;

        assert.deepEqual(restoredFields,camera);

        console.log('PASS archive preserves complete equipment record');

        assert.equal(await evaluate(`
            Boolean(document.querySelector(
                '[data-id="qa-camera"]'
            ))
        `),false);

        console.log('PASS archived equipment hidden from active inventory');

        const afterTotals=await evaluate(`
            gearLifecycleInvestment(state.equipment)
        `);

        assert.equal(
            afterTotals.lifetime.total,
            totals.lifetime.total
        );

        assert.equal(
            afterTotals.active.total,
            totals.active.total-43500
        );

        console.log('PASS investment totals after archive');

        await filter('archived');

        assert(await evaluate(`
            Boolean(document.querySelector(
                '[data-action="restore-equipment"]'+
                '[data-id="qa-camera"]'
            ))
        `));

        assert.equal(await evaluate(`
            Boolean(document.querySelector(
                '[data-action="edit-equipment"]'+
                '[data-id="qa-camera"]'
            ))
        `),false);

        console.log('PASS archived inventory controls');

        await navigate('#dashboard');
        await navigate('#equipment/all');

        assert.equal(await evaluate(`
            document.querySelector(
                '#equipment-archive-filter'
            ).value
        `),'all');

        assert(await evaluate(`
            Boolean(document.querySelector(
                '[data-action="restore-equipment"]'+
                '[data-id="qa-camera"]'
            ))
        `));

        console.log('PASS Overview all-equipment navigation');

        await lifecycle('delete',false);

        assert.deepEqual(await inventory(),archived);

        console.log('PASS cancelled permanent deletion preserves record');

        await lifecycle('restore');

        await until(`
            state.equipment.find(
                x=>x.id==='qa-camera'
            ).archived!==true
        `,'Equipment restored');

        assert.deepEqual(await inventory(),original);

        console.log('PASS restoration preserves original workspace content');

        assert.deepEqual(await evaluate(`
            gearLifecycleInvestment(state.equipment)
        `),totals);

        console.log('PASS restoration preserves investment totals');

        for(const width of [1440,1024,768,390]) {
            await command('Emulation.setDeviceMetricsOverride',{
                width,
                height:900,
                deviceScaleFactor:1,
                mobile:false
            });

            await sleep(400);

            const layout=await evaluate(`
                (() => {
                    const panel=document.querySelector(
                        '.investment-summary'
                    );

                    return {
                        width:innerWidth,
                        metrics:panel.children.length,
                        columns:getComputedStyle(panel)
                            .gridTemplateColumns.split(' ').length,
                        overflow:document.documentElement.scrollWidth
                            -innerWidth
                    };
                })()
            `);

            console.log('LAYOUT',JSON.stringify(layout));

            assert.equal(layout.metrics,5);
            assert(layout.overflow<=2);

            const image=await command(
                'Page.captureScreenshot',{format:'png'}
            );

            require('node:fs').writeFileSync(
                process.env.QA_DIR+
                '/equipment-'+width+'.png',
                Buffer.from(image.data,'base64')
            );
        }

        console.log('PASS responsive equipment layouts');

        assert.equal(errors.length,0,errors.join('\n'));

        console.log('PASS no browser runtime errors');

        require('node:fs').writeFileSync(
            process.env.QA_DIR+'/expected-final-state.json',
            JSON.stringify(original)
        );

        console.log('=== EQ-001 BROWSER ACCEPTANCE PASSED ===');

    } finally {
        ws.close();
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
