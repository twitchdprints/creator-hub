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

    async function confirmClick(selector,expected){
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

        const pendingClick=click(selector);

        const dialog=await Promise.race([
            opening,
            sleep(5000).then(()=>{
                throw Error('Confirmation dialog missing');
            })
        ]);

        assert.equal(dialog.type,'confirm');

        if(expected)
            assert(dialog.message.includes(expected));

        await command(
            'Page.handleJavaScriptDialog',{accept:true}
        );

        await pendingClick;
    }

    async function addPreset(name,fps,iso){
        await navigate('#presets');

        await click(
            '[data-action="v2-new"][data-id="presets"]'
        );

        await setField('name',name);
        await setField('camera','QA Canon EOS R50 V');
        await setField('lens','QA Sigma 18-50mm');
        await setField('resolution','4K');
        await setField('fps',fps);
        await setField('iso',iso);
        await setField('shutter','1/50');
        await setField('aperture','f/2.8');
        await setField('profile','Canon Log 3');
        await setField('nd','VND 2–5 stops');
        await setField('mist','1/4');
        await setField('cpl','QA polarizer');
        await setField('lut','QA LUT');
        await setField('audio','QA microphone');

        await saveModal();

        const result=(await inventory()).presets.find(
            p=>p.name===name
        );

        assert(result);
        assert.equal(result.nd,'VND 2–5 stops');
        assert.equal(result.mist,'1/4');
        assert.equal(result.cpl,'QA polarizer');
        assert.equal(result.lut,'QA LUT');
        assert.equal(result.audio,'QA microphone');
        return result;
    }

    async function createProject(title,choice){
        await navigate('#projects');

        await click('[data-action="new-project"]');

        assert.equal(await evaluate(`
            document.querySelector(
                '[name=projectPresetChoice]'
            ).value
        `),'');

        await setField('title',title);
        await setField('productionType','Hybrid');
        await setField('type','Other');
        await setField('description','Synthetic WF003 QA');

        if(choice)
            await setField('projectPresetChoice',choice);

        await saveModal();

        const project=(await inventory()).projects.find(
            p=>p.title===title
        );

        assert(project);

        await navigate('#project/'+project.id);

        return project;
    }

    async function addTask(id,kind,text){
        await navigate('#project/'+id);

        const before=await projectById(id);

        const selector=
            '.task-form[data-kind="'+kind+'"]';

        await evaluate(`
            (() => {
                const form=document.querySelector(
                    ${JSON.stringify(selector)}
                );

                if(!form)throw Error('Task form missing');

                form.querySelector('[name=task]').value=
                    ${JSON.stringify(text)};

                form.querySelector(
                    'button[type=submit]'
                ).click();
            })()
        `);

        await until(`
            !saving && state.projects.find(
                p=>p.id===${JSON.stringify(id)}
            )[${JSON.stringify(kind)}].length===
                ${before[kind].length+1}
        `,'Manual task save');

        const saved=await projectById(id);

        return saved[kind].find(t=>t.text===text);
    }

    async function editDefault(id,choice){
        await navigate('#project/'+id);

        await click('[data-action="edit-project"]');
        await setField('projectPresetChoice',choice);
        await saveModal();

        return projectById(id);
    }

    async function signOut(layout){
        if(layout==='management')
            await navigate('#settings');

        const selector=layout==='management'
            ?'#content [data-action="v2-logout"]'
            :'.studio-only[data-action="v2-logout"]';

        await click(selector);

        await until(
            "Boolean(document.querySelector('#login-form'))",
            'Signed out'
        );
    }

    try {
        await command('Runtime.enable');
        await command('Page.enable');

        await command('Page.navigate',{
            url:process.env.QA_URL+'/#projects'
        });

        await login('management');

        const original=await inventory();

        const firstPreset=await addPreset(
            'QA WF003 Cinematic','24','800'
        );

        const secondPreset=await addPreset(
            'QA WF003 Slow Motion','60','1600'
        );

        console.log('PASS synthetic library presets created');

        const legacy=await createProject(
            'QA WF003 No Default',''
        );

        assert(!Object.hasOwn(
            legacy,'defaultCameraPreset'
        ));

        const legacyShot=await addTask(
            legacy.id,'shots','No default shot'
        );

        assert(!Object.hasOwn(legacyShot,'camera'));

        console.log('PASS optional no-default workflow');

        const project=await createProject(
            'QA WF003 Preset Production',
            'library:'+firstPreset.id
        );

        const id=project.id;
        const snapshot=project.defaultCameraPreset;

        assert.equal(snapshot.presetId,firstPreset.id);
        assert.equal(snapshot.settings.body,'QA Canon EOS R50 V');
        assert.equal(snapshot.settings.fps,'24');
        assert.equal(snapshot.settings.iso,'800');

        assert(!Object.hasOwn(
            project,'projectPresetChoice'
        ));

        for(const key of ['nd','mist','cpl','lut','audio'])
            assert.equal(
                snapshot.settings[key],
                firstPreset[key]
            );

        assert(!Object.hasOwn(snapshot.settings,'notes'));

        console.log('PASS project default snapshot saved');

        const shot1=await addTask(
            id,'shots','First inherited shot'
        );

        const shot2=await addTask(
            id,'shots','Second inherited shot'
        );

        assert.deepEqual(shot1.camera,snapshot.settings);
        assert.deepEqual(shot2.camera,snapshot.settings);

        const check=await addTask(
            id,'checklist','Prepare lighting'
        );

        assert(!Object.hasOwn(check,'camera'));

        console.log('PASS manual inheritance and checklist isolation');

        await click(
            '[data-action="edit-task"]'+
            '[data-task="'+shot1.id+'"]'
        );

        await setField('iso','400');
        await setField('lighting','Soft side light');

        await saveModal();

        let saved=await projectById(id);

        const overridden=saved.shots.find(
            t=>t.id===shot1.id
        );

        assert.equal(overridden.camera.iso,'400');
        assert.equal(
            overridden.camera.lighting,'Soft side light'
        );

        assert.deepEqual(saved.shots[1],shot2);
        assert.deepEqual(saved.defaultCameraPreset,snapshot);

        console.log('PASS individual override remains independent');

        await navigate('#presets');

        await click(
            '[data-action="v2-edit"]'+
            '[data-id="presets:'+firstPreset.id+'"]'
        );

        await setField('iso','3200');
        await setField('name','QA WF003 Updated Cinematic');
        await saveModal();

        assert.equal(
            (await inventory()).presets.find(
                p=>p.id===firstPreset.id
            ).iso,'3200'
        );

        await navigate('#project/'+id);
        await click('[data-action="edit-project"]');

        assert.equal(await evaluate(`
            document.querySelector(
                '[name=projectPresetChoice]'
            ).value
        `),'keep');

        await setField(
            'description','Updated creative notes'
        );

        await saveModal();

        saved=await projectById(id);

        assert.deepEqual(saved.defaultCameraPreset,snapshot);
        assert.equal(
            saved.description,'Updated creative notes'
        );

        console.log('PASS ordinary edits retain saved snapshot');

        const shot3=await addTask(
            id,'shots','Shot after library edit'
        );

        assert.deepEqual(shot3.camera,snapshot.settings);

        await navigate('#presets');

        await confirmClick(
            '[data-action="v2-delete"]'+
            '[data-id="presets:'+firstPreset.id+'"]',
            'Delete this record?'
        );

        await until(`
            !saving && !state.presets.some(
                p=>p.id===${JSON.stringify(firstPreset.id)}
            )
        `,'Preset removal');

        saved=await editDefault(id,'keep');

        assert.deepEqual(saved.defaultCameraPreset,snapshot);

        const shot4=await addTask(
            id,'shots','Shot after library deletion'
        );

        assert.deepEqual(shot4.camera,snapshot.settings);

        console.log('PASS library edit and deletion preserve snapshot');

        const beforeReplacement=await projectById(id);

        saved=await editDefault(
            id,'library:'+secondPreset.id
        );

        assert.equal(
            saved.defaultCameraPreset.presetId,
            secondPreset.id
        );

        assert.deepEqual(
            saved.shots,beforeReplacement.shots
        );

        const shot5=await addTask(
            id,'shots','Shot after default replacement'
        );

        assert.equal(shot5.camera.fps,'60');
        assert.equal(shot5.camera.iso,'1600');

        console.log('PASS default replacement affects future shots only');

        const beforeRemoval=await projectById(id);

        saved=await editDefault(id,'');

        assert(!Object.hasOwn(
            saved,'defaultCameraPreset'
        ));

        assert.deepEqual(
            saved.shots,beforeRemoval.shots
        );

        const shot6=await addTask(
            id,'shots','Shot after default removal'
        );

        assert(!Object.hasOwn(shot6,'camera'));

        console.log('PASS default removal affects future shots only');

        await editDefault(
            id,'library:'+secondPreset.id
        );

        const beforeReload=await projectById(id);

        await command('Page.reload');

        await until(`
            typeof loaded!=='undefined' &&
            loaded && !saving &&
            document.querySelector('#content h1')
                ?.textContent.trim()===
                ${JSON.stringify(project.title)}
        `,'Workspace reload');

        assert.deepEqual(
            await projectById(id),beforeReload
        );

        console.log('PASS camera settings persist after reload');

        for(const width of [1440,1024,768,390]){
            await command(
                'Emulation.setDeviceMetricsOverride',{
                    width,
                    height:900,
                    deviceScaleFactor:1,
                    mobile:false
                }
            );

            await sleep(300);
            await click('[data-action="edit-project"]');

            const layout=await evaluate(`
                (() => {
                    const modal=document.querySelector('#modal');
                    const field=modal.querySelector(
                        '[name=projectPresetChoice]'
                    );

                    const r=modal.getBoundingClientRect();
                    const f=field.getBoundingClientRect();

                    return {
                        viewport:innerWidth,
                        left:r.left,
                        right:r.right,
                        fieldLeft:f.left,
                        fieldRight:f.right,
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
            assert(layout.fieldLeft>=-2);
            assert(layout.fieldRight<=width+2);
            assert(layout.overflow<=2);

            const image=await command(
                'Page.captureScreenshot',{format:'png'}
            );

            require('node:fs').writeFileSync(
                process.env.QA_DIR+
                '/default-preset-'+width+'.png',
                Buffer.from(image.data,'base64')
            );

            await click('[data-action="close-modal"]');

            await until(
                "!document.querySelector('#modal').open",
                'Close preset dialog'
            );
        }

        console.log('PASS responsive default preset dialogs');

        await signOut('management');

        for(const layout of ['tablet','tv']){
            await login(layout);
            await navigate('#project/'+id);

            await until(`
                document.querySelector('#content h1')
                    ?.textContent.trim()===
                    ${JSON.stringify(project.title)}
            `,'Studio project detail');

            const details=await evaluate(`
                ({
                    text:document.querySelector(
                        '#content'
                    ).innerText,
                    controls:document.querySelectorAll(
                        '#content [data-action="edit-project"],'+
                        '#content [data-action="edit-task"],'+
                        '#content [data-action="delete-project"],'+
                        '#content .task-form'
                    ).length,
                    canWrite:studioAccess.canWrite()
                })
            `);

            assert(details.text.includes('First inherited shot'));
            assert(details.text.includes('Soft side light'));
            assert.equal(details.controls,0);
            assert.equal(details.canWrite,false);

            assert.deepEqual(
                await projectById(id),beforeReload
            );

            console.log('PASS Studio read-only settings:',layout);

            await signOut(layout);
        }

        await login('management');

        for(const item of [project,legacy]){
            await navigate('#project/'+item.id);

            await confirmClick(
                '[data-action="delete-project"]',
                item.title
            );

            await until(`
                !saving && !state.projects.some(
                    p=>p.id===${JSON.stringify(item.id)}
                )
            `,'Temporary project cleanup');
        }

        await navigate('#presets');

        await confirmClick(
            '[data-action="v2-delete"]'+
            '[data-id="presets:'+secondPreset.id+'"]',
            'Delete this record?'
        );

        await until(`
            !saving && !state.presets.some(
                p=>p.id===${JSON.stringify(secondPreset.id)}
            )
        `,'Temporary preset cleanup');

        assert.deepEqual(await inventory(),original);

        require('node:fs').writeFileSync(
            process.env.QA_DIR+'/expected-final-state.json',
            JSON.stringify(original)
        );

        assert.equal(errors.length,0,errors.join('\n'));

        console.log('PASS original synthetic workspace restored');
        console.log('PASS zero browser runtime errors');
        console.log('=== WF-003 BROWSER ACCEPTANCE PASSED ===');

    } finally {
        ws.close();
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
