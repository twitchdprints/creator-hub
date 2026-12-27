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

    try {
        await command('Runtime.enable');
        await command('Page.enable');

        await command('Page.navigate',{
            url:process.env.QA_URL+'/#dashboard'
        });

        await login('tv');

        const tv = await inspect('TV Overview');

        assert.equal(tv.permission,'display');
        assert.equal(tv.layout,'tv');

        if (tv.sidebarVisible)
            failures.push('TV sidebar initially visible');

        await evaluate(
            "document.querySelector('#studio-nav-toggle').click()"
        );

        const expanded = await inspect('TV expanded menu');

        if (!expanded.sidebarVisible)
            failures.push('Sidebar did not expand');

        console.log('=== READ-ONLY DESTINATIONS ===');

        for (const route of [
            'projects',
            'calendar',
            'equipment',
            'analytics',
            'prints',
            'sessions',
            'dashboard'
        ]) {
            const before = errors.length;

            await evaluate(
                'location.hash='+JSON.stringify('#'+route)
            );

            await sleep(600);

            await inspect('Route '+route);

            if (errors.length > before)
                failures.push(route+' raised a runtime error');
        }


        console.log('=== POPULATED WORKSPACE TESTS ===');

        async function check(label, fn) {
            try {
                await fn();
                console.log('PASS:',label);
            } catch(error) {
                failures.push(label + ': ' + error.message);
                console.log('FAIL:',label,error.message);
            }
        }

        async function navigate(hash) {
            await evaluate(
                'location.hash='+JSON.stringify(hash)
            );
            await sleep(400);
        }

        async function contains(text) {
            return evaluate(
                "document.querySelector('#content').textContent.includes("+
                JSON.stringify(text)+")"
            );
        }

        await check('Dashboard production card', async()=>{
            await navigate('#dashboard');

            await evaluate(`
                document.querySelector(
                    '#content a[href="#projects/production"]'
                ).click()
            `);

            await until(
                "location.hash==='#projects/production'",
                'Production card navigation'
            );

            await until(
                "Boolean(document.querySelector('#studio-project-filter'))",
                'Project filter'
            );

            assert.equal(await evaluate(
                "document.querySelector('#studio-project-filter').value"
            ),'In production');

            assert(await contains('QA Cinematic Product Film'));
            assert(!(await contains('QA Archived Production')));
        });

        await check('Active project and camera details',async()=>{
            await navigate('#projects/production');

            await evaluate(`
                document.querySelector(
                    '#content a[href="#project/qa-active"]'
                ).click()
            `);

            await until(
                "location.hash==='#project/qa-active'",
                'Project card navigation'
            );

            await sleep(300);

            for(const text of [
                'QA Cinematic Product Film',
                'QA Product close-up',
                'Canon EOS R50 V',
                '23.98 fps',
                'QA Charge batteries',
                'QA Overhead product footage'
            ]){
                assert(await contains(text),'Missing: '+text);
            }

            assert.equal(await evaluate(`
                document.querySelectorAll(
                    '#content [data-action], ' +
                    '#content input[type="checkbox"]'
                ).length
            `),0);
        });

        await check('Archived project filter and details',async()=>{
            await navigate('#projects/archived');

            assert(await contains('QA Archived Production'));

            await evaluate(`
                document.querySelector(
                    '#content a[href="#project/qa-archived"]'
                ).click()
            `);

            await sleep(400);

            assert(await contains('QA Archived Production'));
            assert(await contains('Published'));
            assert(await contains('Archived'));

            assert.equal(await evaluate(
                "document.querySelectorAll('#content [data-action]').length"
            ),0);
        });

        await check('Project search',async()=>{
            await navigate('#projects/all');

            await evaluate(`
                (() => {
                    const input = document.querySelector(
                        '#studio-project-search'
                    );

                    input.value = 'QA Cinematic Product Film';
                    input.dispatchEvent(
                        new Event('input',{bubbles:true})
                    );
                })()
            `);

            assert(await contains('QA Cinematic Product Film'));

            assert.equal(await evaluate(
                "document.querySelectorAll('#content .project-card').length"
            ),1);
        });

        await check('Calendar event expansion',async()=>{
            await navigate('#calendar');

            const opened = await evaluate(`
                (() => {
                    const button = [...document.querySelectorAll(
                        '[data-studio-entry]'
                    )].find(e=>e.textContent.includes(
                        'QA Product filming session'
                    ));

                    if(!button)return false;

                    button.click();

                    const detail = document.getElementById(
                        'studio-calendar-dialog'
                    );

                    const valid = Boolean(
                        detail?.open &&
                        detail.textContent.includes(
                            'QA Overhead product footage'
                        ) &&
                        detail.querySelector(
                            'a[href="#project/qa-active"]'
                        ) &&
                        !detail.querySelector(
                            '[data-action], form, input, textarea'
                        )
                    );

                    document.querySelector(
                        '#studio-event-close'
                    ).click();

                    return valid && !detail.open;
                })()
            `);

            assert.equal(opened,true);
        });


        await check('Restored calendar agenda styling',async()=>{
            const valid = await evaluate(`
                (() => {
                    const row = [...document.querySelectorAll(
                        '.agenda .list-row.ai34-agenda-row'
                    )].find(e => e.innerText.includes(
                        'QA Product filming session'
                    ));

                    if(!row)return false;

                    const tile = row.querySelector('.datebox');
                    const project = row.querySelector(
                        'a[href="#project/qa-active"]'
                    );
                    const category = row.querySelector(
                        '.ai34-agenda-category'
                    );
                    const button = row.querySelector(
                        '[data-studio-entry]'
                    );

                    return Boolean(
                        tile && project && category && button &&
                        getComputedStyle(row).display==='flex' &&
                        getComputedStyle(tile).backgroundColor
                            !== 'rgba(0, 0, 0, 0)' &&
                        project.getClientRects().length &&
                        button.getBoundingClientRect().height>=44 &&
                        !row.querySelector('[data-action]')
                    );
                })()
            `);

            assert.equal(valid,true);
        });

        await check('Agenda event dialog interaction',async()=>{
            const valid = await evaluate(`
                (() => {
                    const row = [...document.querySelectorAll(
                        '.agenda .ai34-agenda-row'
                    )].find(e => e.innerText.includes(
                        'QA Product filming session'
                    ));

                    if(!row)return false;

                    row.querySelector(
                        '[data-studio-entry]'
                    ).click();

                    const dialog = document.querySelector(
                        '#studio-calendar-dialog'
                    );

                    const correct = Boolean(
                        dialog?.open &&
                        dialog.textContent.includes(
                            'QA Product filming session'
                        ) &&
                        dialog.textContent.includes(
                            'QA Overhead product footage'
                        ) &&
                        dialog.textContent.includes('Read-only') &&
                        dialog.querySelector(
                            'a[href="#project/qa-active"]'
                        )
                    );

                    document.querySelector(
                        '#studio-event-close'
                    ).click();

                    return correct && !dialog.open;
                })()
            `);

            assert.equal(valid,true);
        });

        await check('Calendar month navigation',async()=>{
            const before = await evaluate(
                "month.getMonth()"
            );

            await evaluate(
                "document.querySelector('#studio-next-month').click()"
            );

            assert.equal(await evaluate(
                "month.getMonth()"
            ),(before+1)%12);

            await evaluate(
                "document.querySelector('#studio-today').click()"
            );

            assert.equal(await evaluate(
                "month.getMonth()"
            ),before);
        });

        await check('Equipment category and search',async()=>{
            await navigate('#equipment/all');

            await evaluate(`
                (() => {
                    const select = document.querySelector(
                        '#studio-equipment-filter'
                    );

                    select.value='Camera';

                    select.dispatchEvent(
                        new Event('change',{bubbles:true})
                    );

                    const search = document.querySelector(
                        '#studio-equipment-search'
                    );

                    search.value='QA Cinema Camera';

                    search.dispatchEvent(
                        new Event('input',{bubbles:true})
                    );
                })()
            `);

            assert(await contains('QA Cinema Camera'));
            assert(await contains('435'));
        });


        await check('Studio equipment clear filters',async()=>{
            const result = await evaluate(`
                (() => {
                    const results = document.querySelector(
                        '#studio-equipment-results'
                    );
                    const search = document.querySelector(
                        '#studio-equipment-search'
                    );
                    const select = document.querySelector(
                        '#studio-equipment-filter'
                    );

                    const clear = results.querySelector(
                        '[data-gear-mode="clear"]'
                    );

                    if(!clear)return false;

                    clear.click();

                    return Boolean(
                        search.value === '' &&
                        select.value === 'All' &&
                        equipSearch === '' &&
                        equipFilter === 'All' &&
                        gearPriceFilter === 'all' &&
                        state.equipment.every(item =>
                            results.innerText.includes(item.name)
                        ) &&
                        !results.querySelector('[data-action]') &&
                        !results.querySelector(
                            '[data-gear-mode="clear"]'
                        )
                    );
                })()
            `);

            assert.equal(result,true);
        });

        await check('Studio investment category controls',async()=>{
            const result = await evaluate(`
                (() => {
                    const button = document.querySelector(
                        '#studio-equipment-summary ' +
                        '[data-gear-category="Camera"]'
                    );
                    const results = document.querySelector(
                        '#studio-equipment-results'
                    );

                    if(!button)return false;

                    button.click();

                    const filtered = Boolean(
                        equipFilter === 'Camera' &&
                        document.querySelector(
                            '#studio-equipment-filter'
                        ).value === 'Camera' &&
                        button.getAttribute('aria-pressed') === 'true' &&
                        results.innerText.includes('QA Cinema Camera') &&
                        !results.querySelector('[data-action]')
                    );

                    button.click();

                    return filtered &&
                        equipFilter === 'All' &&
                        state.equipment.every(item =>
                            results.innerText.includes(item.name)
                        );
                })()
            `);

            assert.equal(result,true);
        });

        await check('Studio investment price filters',async()=>{
            const result = await evaluate(`
                (() => {
                    const results = document.querySelector(
                        '#studio-equipment-results'
                    );

                    for(const mode of ['priced','missing']){
                        const button = document.querySelector(
                            '#studio-equipment-summary ' +
                            '[data-gear-mode="' + mode + '"]'
                        );

                        if(!button)return false;

                        button.click();

                        if(gearPriceFilter !== mode)return false;

                        const expected = state.equipment.filter(
                            item => gearMatchesPrice(item,mode)
                        );

                        if(!expected.length)return false;

                        if(!expected.every(item =>
                            results.innerText.includes(item.name)
                        ))return false;

                        if(results.querySelector('[data-action]'))
                            return false;

                        const clear = results.querySelector(
                            '[data-gear-mode="clear"]'
                        );

                        if(!clear)return false;

                        clear.click();

                        if(gearPriceFilter !== 'all' ||
                           equipFilter !== 'All' ||
                           equipSearch !== '')return false;
                    }

                    return state.equipment.every(item =>
                        results.innerText.includes(item.name)
                    );
                })()
            `);

            assert.equal(result,true);
        });

        await check('Server rejects display-session writes',async()=>{
            const result = await evaluate(`
                (async()=>{
                    const current = await fetch('/api/state')
                        .then(r=>r.json());

                    const response = await fetch('/api/state',{
                        method:'PUT',
                        headers:{
                            'Content-Type':'application/json'
                        },
                        body:JSON.stringify({
                            version:current.version,
                            state:current.state
                        })
                    });

                    return response.status;
                })()
            `);

            assert.equal(result,403);
        });

        await navigate('#dashboard');


        console.log('=== FINAL STUDIO ACCEPTANCE ===');

        await check('Read-only Analytics wording',async()=>{
            await navigate('#analytics');

            assert(await contains(
                'View recorded channel statistics and reporting periods.'
            ));

            assert(!(await contains(
                'Record Studio reporting periods or fetch'
            )));
        });

        await check('Populated printing records',async()=>{
            await navigate('#prints');

            assert(await contains('QA Camera Mount'));
            assert(await contains('Completed'));
            assert(await contains('PETG'));

            assert.equal(await evaluate(`
                document.querySelectorAll(
                    '#content [data-action], #content form'
                ).length
            `),0);
        });

        await check('Populated filming schedules',async()=>{
            await navigate('#sessions');

            assert(await contains('QA Studio Filming Plan'));

            assert.equal(await evaluate(`
                document.querySelectorAll(
                    '#content [data-action], #content form'
                ).length
            `),0);

            await navigate('#calendar');

            assert(await contains('QA Studio Filming Plan'));
        });

        await check('Restricted Studio destination',async()=>{
            await navigate('#settings');

            assert(await contains(
                'This destination requires Management access.'
            ));

            assert.equal(await evaluate(`
                document.querySelectorAll(
                    '#content [data-action]'
                ).length
            `),0);
        });

        await check('Same-page menu collapse',async()=>{
            await navigate('#dashboard');

            await evaluate(`
                document.querySelector(
                    '#studio-nav-toggle'
                ).click()
            `);

            assert(await evaluate(`
                document.body.classList.contains(
                    'studio-nav-open'
                )
            `));

            await evaluate(`
                document.querySelector(
                    '#nav a[href="#dashboard"]'
                ).click()
            `);

            assert.equal(await evaluate(`
                document.body.classList.contains(
                    'studio-nav-open'
                )
            `),false);

            assert.equal(await evaluate(`
                document.querySelector(
                    '#studio-nav-toggle'
                ).getAttribute('aria-expanded')
            `),'false');
        });

        await check('Actual Studio automatic refresh',async()=>{
            await navigate('#dashboard');
            await command('Page.bringToFront');

            assert.equal(
                await evaluate('document.hidden'),false
            );

            const refreshStamp = String.raw`
                document.querySelector('#content')
                    .innerText.match(
                        /Last refreshed: ([^\n]+)/
                    )?.[1]
            `;

            const before = await evaluate(refreshStamp);

            assert(before,'Refresh timestamp unavailable');

            let refreshed = false;
            const started = Date.now();

            console.log(
                'Initial refresh timestamp:',before
            );

            for(let i=0;i<100;i++){
                await sleep(500);

                const current = await evaluate(
                    refreshStamp
                );

                if(current && current!==before){
                    refreshed=true;

                    console.log(
                        'Updated refresh timestamp:',
                        current,
                        '| elapsed:',
                        Math.round(
                            (Date.now()-started)/1000
                        )+'s'
                    );

                    break;
                }
            }

            assert(refreshed,
                'Automatic refresh did not update timestamp'
            );

            assert.equal(await evaluate(
                'studioAccess.isDisplay()'
            ),true);

            assert.equal(await evaluate(
                'studioAccess.canWrite()'
            ),false);
        });

        await navigate('#dashboard');

        await evaluate(`
            document.querySelector(
                '.studio-only[data-action="v2-logout"]'
            ).click()
        `);

        await until(
            "Boolean(document.querySelector('#login-form'))",
            'TV sign-out'
        );

        console.log('PASS TV sign-out');

        await command('Emulation.setDeviceMetricsOverride',{
            width:800,
            height:1280,
            deviceScaleFactor:1,
            mobile:true
        });

        await command('Emulation.setTouchEmulationEnabled',{
            enabled:true
        });

        await login('tablet');

        const tablet = await inspect('Tablet Overview');

        assert.equal(tablet.permission,'display');
        assert.equal(tablet.layout,'tablet');

        if (tablet.sidebarVisible)
            failures.push('Tablet sidebar initially visible');

        await evaluate(`
            document.querySelector(
                '.studio-only[data-action="v2-logout"]'
            ).click()
        `);

        await until(
            "Boolean(document.querySelector('#login-form'))",
            'Tablet sign-out'
        );

        await command('Emulation.clearDeviceMetricsOverride');
        await command('Emulation.setTouchEmulationEnabled',{
            enabled:false
        });

        await login('management');

        const management = await inspect('Management Overview');

        assert.equal(management.permission,'management');

        if (!management.sidebarVisible)
            failures.push('Management sidebar not restored');


        console.log('=== REAL CROSS-TAB SESSION TESTS ===');

        const endpoint =
            `http://127.0.0.1:${process.env.CDP_PORT}`;

        const second = await fetch(
            endpoint+'/json/new?about:blank',
            {method:'PUT'}
        ).then(r=>r.json());

        assert(second.webSocketDebuggerUrl);

        const ws2 = new WebSocket(
            second.webSocketDebuggerUrl
        );

        await new Promise((resolve,reject)=>{
            ws2.addEventListener('open',resolve,{once:true});
            ws2.addEventListener('error',reject,{once:true});
        });

        const pending2 = new Map();
        let seq2 = 0;

        ws2.addEventListener('message',event=>{
            const m = JSON.parse(event.data);

            if(m.method==='Runtime.exceptionThrown'){
                errors.push(
                    m.params.exceptionDetails.exception
                        ?.description ||
                    m.params.exceptionDetails.text
                );
            }

            if(m.id && pending2.has(m.id)){
                const task=pending2.get(m.id);
                pending2.delete(m.id);

                if(m.error)
                    task.reject(Error(m.error.message));
                else
                    task.resolve(m.result);
            }
        });

        function cmd2(method,params={}){
            return new Promise((resolve,reject)=>{
                const id=++seq2;
                pending2.set(id,{resolve,reject});

                ws2.send(JSON.stringify({
                    id,method,params
                }));
            });
        }

        async function eval2(expression){
            const r=await cmd2('Runtime.evaluate',{
                expression,
                returnByValue:true,
                awaitPromise:true
            });

            if(r.exceptionDetails)
                throw Error(
                    r.exceptionDetails.exception
                        ?.description ||
                    r.exceptionDetails.text
                );

            return r.result.value;
        }

        async function until2(expression,label){
            for(let i=0;i<75;i++){
                if(await eval2(expression))return;
                await sleep(200);
            }

            throw Error('Timeout: '+label);
        }

        const locked = `
            typeof studioAccess !== 'undefined' &&
            studioAccess.requiresLogin() &&
            !studioAccess.canWrite() &&
            !loaded &&
            Boolean(document.querySelector('#login-form'))
        `;

        try {
            await cmd2('Runtime.enable');
            await cmd2('Page.enable');

            await cmd2('Page.navigate',{
                url:process.env.QA_URL+'/#dashboard'
            });

            await until2(
                "typeof loaded !== 'undefined' && loaded",
                'Second tab authentication'
            );

            assert.equal(await eval2(
                "studioAccess.permission()"
            ),'management');

            console.log(
                'PASS second tab shares authenticated session'
            );


            // Sign out through Management Settings.
            await eval2("location.hash='#settings'");

            await until2(`
                Boolean(
                    [...document.querySelectorAll(
                        '#content [data-action="v2-logout"]'
                    )].find(e =>
                        e.getClientRects().length &&
                        getComputedStyle(e).visibility
                            !== 'hidden'
                    )
                )
            `,'Management Settings sign-out control');

            console.log(
                'PASS Management sign-out control located'
            );

            await eval2(`
                (() => {
                    const button = [
                        ...document.querySelectorAll(
                            '#content [data-action="v2-logout"]'
                        )
                    ].find(e =>
                        e.getClientRects().length &&
                        getComputedStyle(e).visibility
                            !== 'hidden'
                    );

                    if(!button)
                        throw Error('Sign-out control unavailable');

                    button.click();
                })()
            `);

            await until(
                locked,
                'First tab reauthentication after logout'
            );

            await until2(
                locked,
                'Second tab logout'
            );

            assert.equal(await evaluate(`
                fetch('/api/state').then(r=>r.status)
            `),401);

            console.log(
                'PASS logout invalidates both tabs'
            );

            // Authenticate only the second tab as Display.
            await eval2(`
                (() => {
                    document.querySelector(
                        '#login-layout'
                    ).value='tablet';

                    document.querySelector(
                        '#password'
                    ).value='studio-test-password-123';

                    document.querySelector(
                        '#login-form button'
                    ).click();
                })()
            `);

            await until2(
                "loaded && studioAccess.isDisplay()",
                'Second tab Display authentication'
            );

            assert(await evaluate(locked));

            console.log(
                'PASS stale Management tab cannot adopt Display session'
            );

            // Refresh the first tab while the shared cookie is valid.
            const oldTime = await evaluate(
                'performance.timeOrigin'
            );

            await command('Page.reload');

            await until(
                "performance.timeOrigin !== "+
                JSON.stringify(oldTime),
                'First tab document reload'
            );

            await until(
                locked,
                'Persistent reauthentication lock'
            );

            console.log(
                'PASS stale tab remains locked after reload'
            );

            // Explicit Management authentication in first tab.
            await login('management');

            assert.equal(await evaluate(
                "studioAccess.canWrite()"
            ),true);

            await until2(
                locked,
                'Stale Display tab reauthentication'
            );

            console.log(
                'PASS Display tab cannot silently elevate'
            );

            assert.equal(await eval2(
                "studioAccess.canWrite()"
            ),false);

            console.log(
                'PASS explicit authentication restores Management'
            );

        } finally {
            ws2.close();

            await fetch(
                endpoint+'/json/close/'+second.id
            );
        }

        console.log('=== BROWSER RUNTIME ERRORS ===');

        console.log(
            errors.length ? errors.join('\n') : 'None'
        );

        console.log('=== ACCEPTANCE FAILURES ===');

        console.log(
            failures.length ? failures.join('\n') : 'None'
        );

        if (errors.length || failures.length)
            process.exitCode=1;
        else
            console.log('PASS: Browser smoke test');

    } finally {
        ws.close();
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
