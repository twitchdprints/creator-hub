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


    async function click(selector) {
        await evaluate(`
            (() => {
                const el=document.querySelector(
                    ${JSON.stringify(selector)}
                );
                if(!el)throw Error('Missing control');
                el.click();
            })()
        `);
    }

    async function setField(name,value) {
        await evaluate(`
            (() => {
                const el=document.querySelector(
                    '#modal-fields [name='+
                    ${JSON.stringify(name)}+']'
                );
                if(!el)throw Error('Missing field');
                el.value=${JSON.stringify(value)};
                el.dispatchEvent(
                    new Event('change',{bubbles:true})
                );
            })()
        `);
    }

    async function saveModal() {
        await click('#modal-submit');

        await until(
            "!document.querySelector('#modal').open && !saving",
            'Modal save'
        );
    }

    async function projectById(id) {
        const workspace=await inventory();
        return workspace.projects.find(p=>p.id===id);
    }

    async function searchProjects(value,studio=false) {
        const selector=studio
            ?'#studio-project-search'
            :'#project-search';

        await evaluate(`
            (() => {
                const el=document.querySelector(
                    ${JSON.stringify(selector)}
                );
                el.value=${JSON.stringify(value)};
                el.dispatchEvent(
                    new Event('input',{bubbles:true})
                );
            })()
        `);
    }

    try {
        await command('Runtime.enable');
        await command('Page.enable');

        await command('Page.navigate',{
            url:process.env.QA_URL+'/#projects'
        });

        await login('management');

        await until(
            "Boolean(document.querySelector('#project-results'))",
            'Project list'
        );

        const original=await inventory();
        const created=[];

        const cases=[
            {
                type:'Photography',
                title:'QA WF002 Alpha',
                heading:'Photography checklist',
                count:7
            },
            {
                type:'Videography',
                title:'QA WF002 Beta',
                heading:'Filming checklist',
                count:6
            },
            {
                type:'Hybrid',
                title:'QA WF002 Gamma',
                heading:'Production checklist',
                count:7
            }
        ];

        for(const item of cases) {
            await navigate('#projects');

            await click('[data-action="new-project"]');

            await until(
                "document.querySelector('#modal').open",
                'New project modal'
            );

            assert.equal(await evaluate(`
                document.querySelector(
                    '#modal-fields [name=productionType]'
                ).value
            `),'Videography');

            await setField('title',item.title);
            await setField('productionType',item.type);
            await setField('type','Other');
            await setField(
                'description',
                'Synthetic classification acceptance'
            );

            await saveModal();

            await until(
                "location.hash.startsWith('#project/')",
                'New project navigation'
            );

            const workspace=await inventory();

            const project=workspace.projects.find(
                p=>p.title===item.title
            );

            assert(project);
            assert.equal(project.productionType,item.type);
            assert.equal(project.type,'Other');

            created.push({...item,id:project.id});

            assert(await evaluate(`
                Array.from(
                    document.querySelectorAll('#content h2')
                ).some(e=>e.textContent.trim()===
                    ${JSON.stringify(item.heading)})
            `));

            await click('[data-action="starter-checklist"]');

            await until(`
                !saving && state.projects.find(
                    p=>p.id===${JSON.stringify(project.id)}
                ).checklist.length===${item.count}
            `,'Starter checklist');

            const saved=await projectById(project.id);

            assert.equal(saved.checklist.length,item.count);
            assert(saved.checklist.every(t=>!t.done));

            assert.equal(await evaluate(`
                Boolean(document.querySelector(
                    '[data-action="starter-checklist"]'
                ))
            `),false);

            console.log(
                'PASS create and starter checklist:',
                item.type
            );
        }

        const photo=created[0];

        await navigate('#project/'+photo.id);

        const beforeEdit=await projectById(photo.id);

        await click('[data-action="edit-project"]');

        await setField('productionType','Hybrid');

        await saveModal();

        const edited=await projectById(photo.id);

        assert.equal(edited.productionType,'Hybrid');
        assert.equal(edited.id,beforeEdit.id);
        assert.deepEqual(edited.shots,beforeEdit.shots);
        assert.deepEqual(
            edited.checklist,beforeEdit.checklist
        );
        assert.equal(edited.description,beforeEdit.description);
        assert.equal(edited.type,beforeEdit.type);
        assert.equal(edited.status,beforeEdit.status);

        console.log('PASS classification editing preserves content');

        await click('[data-action="edit-project"]');

        await setField('productionType','Unclassified');

        await saveModal();

        const cleared=await projectById(photo.id);

        assert.equal(
            Object.hasOwn(cleared,'productionType'),false
        );

        assert.deepEqual(
            cleared.checklist,beforeEdit.checklist
        );

        console.log('PASS clearing classification preserves content');

        await click('[data-action="edit-project"]');
        await setField('productionType','Photography');
        await saveModal();

        await navigate('#projects');

        for(const item of created) {
            await searchProjects(item.type);

            const cards=await evaluate(`
                Array.from(document.querySelectorAll(
                    '#project-results .project-card'
                )).map(e=>e.innerText)
            `);

            assert(cards.some(t=>t.includes(item.title)));

            for(const other of created) {
                if(other.id!==item.id)
                    assert(!cards.some(
                        t=>t.includes(other.title)
                    ));
            }
        }

        await searchProjects('');

        console.log('PASS classification search');

        for(const width of [1440,1024,768,390]) {
            await command(
                'Emulation.setDeviceMetricsOverride',{
                    width,
                    height:900,
                    deviceScaleFactor:1,
                    mobile:false
                }
            );

            await sleep(300);

            await click('[data-action="new-project"]');

            const layout=await evaluate(`
                (() => {
                    const modal=document.querySelector('#modal');
                    const field=modal.querySelector(
                        '[name=productionType]'
                    );
                    const r=modal.getBoundingClientRect();

                    return {
                        viewport:innerWidth,
                        left:r.left,
                        right:r.right,
                        fieldVisible:Boolean(
                            field.getClientRects().length
                        ),
                        overflow:
                            document.documentElement.scrollWidth
                            -innerWidth
                    };
                })()
            `);

            console.log('LAYOUT',JSON.stringify(layout));

            assert(layout.fieldVisible);
            assert(layout.left>=-2);
            assert(layout.right<=width+2);
            assert(layout.overflow<=2);

            const image=await command(
                'Page.captureScreenshot',{format:'png'}
            );

            require('node:fs').writeFileSync(
                process.env.QA_DIR+
                '/classification-'+width+'.png',
                Buffer.from(image.data,'base64')
            );

            await click('[data-action="close-modal"]');

            await until(
                "!document.querySelector('#modal').open",
                'Close project modal'
            );
        }

        console.log('PASS responsive classification dialogs');

        for(const item of created) {
            // Match opening a fresh worksheet document.
            // Hash-only navigation does not rerun initialization.
            await command('Page.navigate',{
                url:'about:blank'
            });

            await until(
                "location.href==='about:blank'",
                'Fresh worksheet document'
            );

            await command('Page.navigate',{
                url:process.env.QA_URL+
                    '/worksheet34.html#'+
                    encodeURIComponent(item.id)
            });

            await until(`
                document.querySelector('#worksheet h1')
                ?.textContent===${JSON.stringify(item.title)}
            `,'Worksheet loading');

            const result=await evaluate(`
                ({
                    meta:document.querySelector(
                        '#worksheet .meta'
                    ).textContent,
                    headings:Array.from(
                        document.querySelectorAll('#worksheet h2')
                    ).map(e=>e.textContent),
                    checks:document.querySelectorAll(
                        '#worksheet .checkrow'
                    ).length
                })
            `);

            assert(result.meta.includes(item.type+' · Other'));
            assert(result.headings.includes(item.heading));
            assert.equal(result.checks,item.count);

            console.log('PASS worksheet:',item.type);
        }

        await command('Page.navigate',{
            url:process.env.QA_URL+'/#projects'
        });

        await until(
            "typeof loaded!=='undefined' && loaded && !saving",
            'Management workspace reload'
        );


        async function signOut(layout) {
            if(layout==='management'){
                await navigate('#settings');
            }

            const selector=layout==='management'
                ?'#content [data-action="v2-logout"]'
                :'.studio-only[data-action="v2-logout"]';

            await until(
                'Boolean(document.querySelector('+
                JSON.stringify(selector)+'))',
                'Sign-out control'
            );

            await click(selector);

            await until(
                "Boolean(document.querySelector('#login-form'))",
                'Signed out'
            );
        }

        await signOut('management');

        for(const layout of ['tablet','tv']) {
            await login(layout);

            assert.equal(await evaluate(
                'studioAccess.permission()'
            ),'display');

            assert.equal(await evaluate(
                'studioAccess.layout()'
            ),layout);

            await navigate('#projects');

            await until(
                "Boolean(document.querySelector('#studio-project-search'))",
                'Studio project search'
            );

            for(const item of created) {
                await searchProjects(item.type,true);

                const cards=await evaluate(`
                    Array.from(document.querySelectorAll(
                        '#content .project-card'
                    )).map(e=>e.innerText)
                `);

                assert(cards.some(
                    t=>t.includes(item.title)&&
                       t.includes(item.type+' · Other')
                ));

                for(const other of created) {
                    if(other.id!==item.id)
                        assert(!cards.some(
                            t=>t.includes(other.title)
                        ));
                }
            }

            await searchProjects('',true);

            console.log(
                'PASS Studio classification search:',layout
            );

            for(const item of created) {
                await navigate('#project/'+item.id);

                await until(`
                    document.querySelector('#content h1')
                    ?.textContent.trim()===
                    ${JSON.stringify(item.title)}
                `,'Studio project detail');

                const detail=await evaluate(`
                    ({
                        label:document.querySelector(
                            '#content .eyebrow'
                        )?.textContent.trim(),
                        headings:Array.from(
                            document.querySelectorAll(
                                '#content h2'
                            )
                        ).map(e=>e.textContent.trim()),
                        text:document.querySelector(
                            '#content'
                        ).innerText,
                        editControls:document.querySelectorAll(
                            '#content [data-action="edit-project"],'+
                            '#content [data-action="delete-project"],'+
                            '#content [data-action="starter-checklist"],'+
                            '#content .task-form'
                        ).length,
                        canWrite:studioAccess.canWrite()
                    })
                `);

                assert.equal(
                    detail.label,item.type+' · Other'
                );

                assert(detail.headings.includes(item.heading));
                assert(detail.text.includes('Read-only'));
                assert.equal(detail.editControls,0);
                assert.equal(detail.canWrite,false);

                console.log(
                    'PASS Studio read-only classification:',
                    layout,item.type
                );
            }

            await signOut(layout);
        }

        await login('management');

        assert.equal(await evaluate(
            'studioAccess.canWrite()'
        ),true);

        console.log(
            'PASS explicit Management reauthentication'
        );

        // Remove only projects created by this synthetic test.
        for(const item of created) {
            await navigate('#project/'+item.id);

            const opening=new Promise(resolve=>{
                const listener=event=>{
                    const message=JSON.parse(event.data);

                    if(message.method===
                        'Page.javascriptDialogOpening'){
                        ws.removeEventListener(
                            'message',listener
                        );
                        resolve(message.params);
                    }
                };
                ws.addEventListener('message',listener);
            });

            const pendingClick=click(
                '[data-action="delete-project"]'
            );

            const dialog=await Promise.race([
                opening,
                sleep(5000).then(()=>{
                    throw Error('Delete confirmation missing');
                })
            ]);

            assert.equal(dialog.type,'confirm');
            assert(dialog.message.includes(item.title));

            await command(
                'Page.handleJavaScriptDialog',{accept:true}
            );

            await pendingClick;

            await until(`
                !saving && !state.projects.some(
                    p=>p.id===${JSON.stringify(item.id)}
                )
            `,'Synthetic project removal');
        }

        assert.deepEqual(await inventory(),original);

        console.log('PASS original synthetic workspace restored');

        assert.equal(errors.length,0,errors.join('\n'));

        require('node:fs').writeFileSync(
            process.env.QA_DIR+'/expected-final-state.json',
            JSON.stringify(original)
        );

        console.log('PASS zero browser runtime errors');
        console.log('=== WF-002 BROWSER ACCEPTANCE PASSED ===');

    } finally {
        ws.close();
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
