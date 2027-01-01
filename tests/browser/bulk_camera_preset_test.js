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

    async function confirmClick(selector,expected,accept=true){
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
            'Page.handleJavaScriptDialog',{accept}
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
        await setField('description','Synthetic WF004 QA');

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
            'QA WF004 Cinematic','24','800'
        );

        const secondPreset=await addPreset(
            'QA WF004 Action','60','3200'
        );

        const project=await createProject(
            'QA WF004 Bulk Assignment',''
        );

        const id=project.id;

        const first=await addTask(
            id,'shots','QA Establishing shot'
        );

        const second=await addTask(
            id,'shots','QA Detail shot'
        );

        const third=await addTask(
            id,'shots','QA Unselected shot'
        );

        const checklist=await addTask(
            id,'checklist','QA Charge batteries'
        );

        await click(
            '[data-action="edit-task"]'+
            '[data-task="'+first.id+'"]'
        );

        await setField('fps','30');
        await setField('aperture','f/4');
        await setField('lighting','Soft side light');
        await setField('movement','Slow push in');
        await setField('duration','5 seconds');

        await saveModal();

        const initial=await projectById(id);

        const bulkSelector=
            '[data-action="project-bulk-tasks"]';

        const shotSelector=
            bulkSelector+'[data-kind="shots"]';

        const checkSelector=
            bulkSelector+'[data-kind="checklist"]';

        async function selectShot(shot){
            await click(
                '#project-bulk-list input[value="'+
                shot.id+'"]'
            );
        }

        async function openBulk(shots,preset,mode='fill'){
            await click(shotSelector);

            for(const shot of shots)
                await selectShot(shot);

            await setField('bulkAction','preset');
            await setField('bulkPreset',preset.id);
            await setField('bulkMode',mode);
        }

        async function makePreview(){
            await click('#project-bulk-preview');

            return evaluate(`
                document.querySelector(
                    '#project-bulk-preview-result'
                ).innerText
            `);
        }

        async function previewEmpty(){
            return evaluate(`
                !document.querySelector(
                    '#project-bulk-preview-result'
                ).innerHTML.trim()
            `);
        }

        async function revision(){
            return evaluate(`
                (async()=>{
                    const r=await fetch('/api/state');
                    return (await r.json()).version;
                })()
            `);
        }

        async function unchanged(before,rev){
            await sleep(250);

            assert.deepEqual(
                await projectById(id),before
            );

            assert.equal(await revision(),rev);

            assert.equal(await evaluate(`
                document.querySelector('#modal').open
            `),true);
        }

        async function closeBulk(){
            await click('[data-action="close-modal"]');

            await until(
                "!document.querySelector('#modal').open",
                'Close bulk dialog'
            );
        }

        console.log('PASS synthetic bulk fixtures created');

        // Save must be rejected until preview exists.
        await openBulk([first,second],firstPreset);

        let rev=await revision();

        await click('#modal-submit');
        await unchanged(initial,rev);

        console.log('PASS save without preview rejected');

        // Preview itself cannot write.
        let text=await makePreview();

        assert(text.includes('QA Establishing shot'));
        assert(text.includes('QA Detail shot'));
        assert(!text.includes('QA Unselected shot'));
        assert(text.includes('Fill missing settings only'));

        await unchanged(initial,rev);

        console.log('PASS preview is read-only');

        // Cancel confirmation.
        await confirmClick(
            '#modal-submit',
            'Fill missing settings',
            false
        );

        await unchanged(initial,rev);

        console.log('PASS cancelled confirmation preserves revision');

        // Accept fill-missing operation.
        await confirmClick(
            '#modal-submit',
            'Fill missing settings'
        );

        await until(
            "!document.querySelector('#modal').open && !saving",
            'Bulk fill save'
        );

        const filled=await projectById(id);

        assert.equal(await revision(),rev+1);

        assert.equal(filled.shots[0].camera.fps,'30');
        assert.equal(filled.shots[0].camera.aperture,'f/4');
        assert.equal(filled.shots[0].camera.iso,'800');
        assert.equal(filled.shots[1].camera.fps,'24');

        assert.deepEqual(
            filled.shots[2],initial.shots[2]
        );

        assert.deepEqual(
            filled.checklist,initial.checklist
        );

        console.log('PASS fill-missing assignment persisted');

        // Changing any selection invalidates the preview.
        await openBulk(
            [first,second],secondPreset,'replace'
        );

        rev=await revision();

        await makePreview();
        await selectShot(third);

        assert(await previewEmpty());

        await click('#modal-submit');
        await unchanged(filled,rev);

        await selectShot(third);
        await makePreview();

        await setField('bulkPreset',firstPreset.id);

        assert(await previewEmpty());

        await click('#modal-submit');
        await unchanged(filled,rev);

        await setField('bulkPreset',secondPreset.id);
        await makePreview();

        await setField('bulkMode','fill');

        assert(await previewEmpty());

        await click('#modal-submit');
        await unchanged(filled,rev);

        console.log('PASS selection preset and mode invalidate preview');

        // Explicit replacement.
        await setField('bulkMode','replace');

        text=await makePreview();

        assert(text.includes(
            'Replace matching technical settings'
        ));

        assert(text.includes('3200'));

        await confirmClick(
            '#modal-submit',
            'Replace matching technical settings',
            false
        );

        await unchanged(filled,rev);

        await confirmClick(
            '#modal-submit',
            'Replace matching technical settings'
        );

        await until(
            "!document.querySelector('#modal').open && !saving",
            'Bulk replacement save'
        );

        const replaced=await projectById(id);

        assert.equal(await revision(),rev+1);

        for(const shot of replaced.shots.slice(0,2)){
            assert.equal(shot.camera.fps,'60');
            assert.equal(shot.camera.iso,'3200');
            assert.equal(shot.camera.aperture,'f/2.8');
        }

        assert.equal(
            replaced.shots[0].camera.lighting,
            'Soft side light'
        );

        assert.equal(
            replaced.shots[0].camera.movement,
            'Slow push in'
        );

        assert.equal(
            replaced.shots[0].camera.duration,
            '5 seconds'
        );

        const metadata=shots=>shots.map(
            ({camera,...rest})=>rest
        );

        assert.deepEqual(
            metadata(replaced.shots),
            metadata(initial.shots)
        );

        assert.deepEqual(
            replaced.shots[2],initial.shots[2]
        );

        assert.deepEqual(
            replaced.checklist,initial.checklist
        );

        assert.equal(
            replaced.defaultCameraPreset,
            initial.defaultCameraPreset
        );

        console.log('PASS replacement preserves protected information');

        // Identical settings cannot produce a save.
        await openBulk(
            [first,second],secondPreset,'replace'
        );

        text=await makePreview();

        assert(text.includes(
            'Nothing needs to be updated'
        ));

        rev=await revision();

        await click('#modal-submit');
        await unchanged(replaced,rev);
        await closeBulk();

        console.log('PASS no-change assignment does not save');

        // Existing completion and deletion actions.
        await click(shotSelector);
        await selectShot(first);
        await setField('bulkAction','complete');
        await saveModal();

        assert.equal(
            (await projectById(id)).shots[0].done,true
        );

        await click(shotSelector);
        await selectShot(first);
        await setField('bulkAction','incomplete');
        await saveModal();

        assert.equal(
            (await projectById(id)).shots[0].done,false
        );

        const temporary=await addTask(
            id,'shots','QA Temporary deletion'
        );

        await click(shotSelector);
        await selectShot(temporary);
        await setField('bulkAction','delete');

        await confirmClick(
            '#modal-submit','Permanently delete'
        );

        await until(
            "!document.querySelector('#modal').open && !saving",
            'Bulk deletion'
        );

        assert.equal(
            (await projectById(id)).shots.length,3
        );

        console.log('PASS legacy bulk shot actions');

        // Checklists cannot receive camera presets.
        await click(checkSelector);

        assert.equal(await evaluate(`
            document.querySelectorAll(
                '#project-bulk-action option[value="preset"]'
            ).length
        `),0);

        await selectShot(checklist);
        await setField('bulkAction','complete');
        await saveModal();

        assert.equal(
            (await projectById(id)).checklist[0].done,
            true
        );

        console.log('PASS checklist preset exclusion');

        // Persistence.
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

        console.log('PASS bulk settings persist after reload');

        // Responsive preview inspection.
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

            await openBulk(
                [first,second],firstPreset,'replace'
            );

            await makePreview();

            const layout=await evaluate(`
                (()=>{
                    const modal=document.querySelector('#modal');

                    const preview=document.querySelector(
                        '#project-bulk-preview-result'
                    );

                    preview.scrollIntoView({
                        block:'nearest'
                    });

                    const r=modal.getBoundingClientRect();
                    const p=preview.getBoundingClientRect();

                    return {
                        viewport:innerWidth,
                        left:r.left,
                        right:r.right,
                        previewLeft:p.left,
                        previewRight:p.right,
                        previewVisible:Boolean(
                            preview.getClientRects().length
                        ),
                        previewOverflow:
                            preview.scrollWidth-
                            preview.clientWidth,
                        overflow:
                            document.documentElement.scrollWidth-
                            innerWidth
                    };
                })()
            `);

            console.log('LAYOUT',JSON.stringify(layout));

            assert(layout.previewVisible);
            assert(layout.left>=-2);
            assert(layout.right<=width+2);
            assert(layout.previewLeft>=-2);
            assert(layout.previewRight<=width+2);
            assert(layout.previewOverflow<=2);
            assert(layout.overflow<=2);

            const image=await command(
                'Page.captureScreenshot',{format:'png'}
            );

            require('node:fs').writeFileSync(
                process.env.QA_DIR+
                '/bulk-preset-'+width+'.png',
                Buffer.from(image.data,'base64')
            );

            await closeBulk();
        }

        console.log('PASS responsive bulk preview dialogs');


        // WF-004 accessibility acceptance.
        await openBulk(
            [first,second],firstPreset,'replace'
        );

        await makePreview();

        const originalTheme=await evaluate(`
            document.documentElement.getAttribute('data-theme')
        `);

        for(const theme of ['light','dark','dim']){
            await evaluate(`
                document.documentElement.setAttribute(
                    'data-theme',${JSON.stringify(theme)}
                )
            `);

            await sleep(200);

            const accessibility=await evaluate(`
                (()=>{
                    const root=document.querySelector(
                        '#project-bulk-preview-result'
                    );

                    function rgb(value){
                        const numbers=value.match(/[\\d.]+/g);
                        if(!numbers||numbers.length<3)
                            throw Error('Unsupported color: '+value);
                        return numbers.slice(0,3).map(Number);
                    }

                    function luminance(color){
                        const values=rgb(color).map(v=>{
                            v/=255;
                            return v<=0.04045
                                ?v/12.92
                                :Math.pow((v+0.055)/1.055,2.4);
                        });

                        return values[0]*0.2126+
                               values[1]*0.7152+
                               values[2]*0.0722;
                    }

                    function background(el){
                        while(el){
                            const color=getComputedStyle(el)
                                .backgroundColor;

                            if(color!=='transparent' &&
                               color!=='rgba(0, 0, 0, 0)'){
                                return color;
                            }

                            el=el.parentElement;
                        }

                        throw Error('No background color found');
                    }

                    function contrast(el){
                        const foreground=luminance(
                            getComputedStyle(el).color
                        );

                        const backdrop=luminance(
                            background(el)
                        );

                        return (
                            Math.max(foreground,backdrop)+0.05
                        )/(
                            Math.min(foreground,backdrop)+0.05
                        );
                    }

                    const targets=[...root.querySelectorAll(
                        'h3,p,summary,dt,'+
                        '.bulk-preset-value span,'+
                        '.bulk-preset-value strong'
                    )].filter(
                        el=>el.getClientRects().length
                    );

                    const ratios=targets.map(el=>({
                        text:el.textContent.trim().slice(0,60),
                        ratio:contrast(el)
                    }));

                    const summaries=[...root.querySelectorAll(
                        'summary'
                    )];

                    const list=root.querySelector(
                        '.bulk-preset-preview-list'
                    );

                    return {
                        theme:document.documentElement.dataset.theme,
                        contrastSamples:ratios.length,
                        minimumContrast:Math.min(
                            ...ratios.map(x=>x.ratio)
                        ),
                        contrastFailures:ratios.filter(
                            x=>x.ratio<4.5
                        ),
                        minimumSummaryHeight:Math.min(
                            ...summaries.map(
                                el=>el.getBoundingClientRect().height
                            )
                        ),
                        previewButtonHeight:
                            document.querySelector(
                                '#project-bulk-preview'
                            ).getBoundingClientRect().height,
                        nestedScroll:[
                            'auto','scroll'
                        ].includes(
                            getComputedStyle(list).overflowY
                        ),
                        horizontalOverflow:
                            root.scrollWidth-root.clientWidth
                    };
                })()
            `);

            console.log(
                'ACCESSIBILITY',
                JSON.stringify(accessibility)
            );

            assert.equal(accessibility.theme,theme);
            assert(accessibility.contrastSamples>0);

            assert(
                accessibility.minimumContrast>=4.5,
                JSON.stringify(accessibility.contrastFailures)
            );

            assert(accessibility.minimumSummaryHeight>=44);
            assert(accessibility.previewButtonHeight>=44);
            assert.equal(accessibility.nestedScroll,false);
            assert(accessibility.horizontalOverflow<=2);

            const image=await command(
                'Page.captureScreenshot',{format:'png'}
            );

            require('node:fs').writeFileSync(
                process.env.QA_DIR+
                '/bulk-accessibility-'+theme+'.png',
                Buffer.from(image.data,'base64')
            );

            console.log('PASS preview accessibility:',theme);
        }


        // Verify native keyboard expansion and visible focus.
        await command('Page.bringToFront');

        await evaluate(`
            (()=>{
                const summary=document.querySelector(
                    '.bulk-preset-preview-list summary'
                );

                summary.scrollIntoView({block:'center'});
                summary.focus();

                window.qaKeyboardEvents=[];

                for(const type of [
                    'keydown','keypress','keyup','click'
                ]){
                    summary.addEventListener(type,event=>{
                        window.qaKeyboardEvents.push({
                            type:event.type,
                            key:event.key||'',
                            trusted:event.isTrusted
                        });
                    });
                }
            })()
        `);

        assert(await evaluate(`
            document.activeElement===
                document.querySelector(
                    '.bulk-preset-preview-list summary'
                )
        `),'Preview summary did not receive focus');

        const expanded=await evaluate(`
            document.querySelector(
                '.bulk-preset-preview-list details'
            ).open
        `);

        async function pressKey(key,code,keyCode,text){
            const event={
                key,
                code,
                windowsVirtualKeyCode:keyCode,
                nativeVirtualKeyCode:keyCode
            };

            await command('Input.dispatchKeyEvent',{
                ...event,
                type:'rawKeyDown'
            });

            if(text){
                await command('Input.dispatchKeyEvent',{
                    ...event,
                    type:'char',
                    text,
                    unmodifiedText:text
                });
            }

            await command('Input.dispatchKeyEvent',{
                ...event,
                type:'keyUp'
            });

            await sleep(200);
        }

        const isExpanded=()=>evaluate(`
            document.querySelector(
                '.bulk-preset-preview-list details'
            ).open
        `);

        await pressKey('Enter','Enter',13,'\r');

        console.log(
            'KEYBOARD Enter',
            JSON.stringify(await evaluate(
                'window.qaKeyboardEvents'
            ))
        );

        assert.equal(
            await isExpanded(),
            !expanded,
            'Enter must toggle shot details'
        );

        await pressKey('Enter','Enter',13,'\r');

        assert.equal(
            await isExpanded(),
            expanded,
            'Enter must restore shot details'
        );

        await pressKey(' ','Space',32,' ');

        assert.equal(
            await isExpanded(),
            !expanded,
            'Space must toggle shot details'
        );

        await pressKey(' ','Space',32,' ');

        assert.equal(
            await isExpanded(),
            expanded,
            'Space must restore shot details'
        );

        const focus=await evaluate(`
            (()=>{
                const el=document.activeElement;
                const css=getComputedStyle(el);

                return {
                    summary:el.tagName==='SUMMARY',
                    visible:el.matches(':focus-visible'),
                    outline:css.outlineStyle,
                    width:parseFloat(css.outlineWidth)
                };
            })()
        `);

        console.log('KEYBOARD FOCUS',JSON.stringify(focus));

        assert(focus.summary);
        assert(focus.visible);
        assert.notEqual(focus.outline,'none');
        assert(focus.width>=2);

        console.log('PASS Enter and Space keyboard activation');
        console.log('PASS visible keyboard focus retained');

        console.log('PASS preview keyboard interaction');

        await evaluate(`
            (()=>{
                const theme=${JSON.stringify(originalTheme)};

                if(theme===null)
                    document.documentElement.removeAttribute(
                        'data-theme'
                    );
                else
                    document.documentElement.setAttribute(
                        'data-theme',theme
                    );
            })()
        `);

        await closeBulk();

        // Studio read-only protection.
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
                    controls:document.querySelectorAll(
                        '#content [data-action="project-bulk-tasks"],'+
                        '#content [data-action="edit-task"],'+
                        '#content .task-form'
                    ).length,
                    canWrite:studioAccess.canWrite()
                })
            `);

            assert.equal(details.controls,0);
            assert.equal(details.canWrite,false);

            assert.deepEqual(
                await projectById(id),beforeReload
            );

            console.log('PASS Studio bulk protection:',layout);

            await signOut(layout);
        }

        await login('management');

        // Remove only our synthetic fixtures.
        await navigate('#project/'+id);

        await confirmClick(
            '[data-action="delete-project"]',
            project.title
        );

        await until(`
            !saving && !state.projects.some(
                p=>p.id===${JSON.stringify(id)}
            )
        `,'Temporary project cleanup');

        await navigate('#presets');

        for(const preset of [firstPreset,secondPreset]){
            await confirmClick(
                '[data-action="v2-delete"]'+
                '[data-id="presets:'+preset.id+'"]',
                'Delete this record?'
            );

            await until(`
                !saving && !state.presets.some(
                    p=>p.id===${JSON.stringify(preset.id)}
                )
            `,'Temporary preset cleanup');
        }

        assert.deepEqual(await inventory(),original);

        require('node:fs').writeFileSync(
            process.env.QA_DIR+'/expected-final-state.json',
            JSON.stringify(original)
        );

        assert.equal(errors.length,0,errors.join('\n'));

        console.log('PASS original synthetic workspace restored');
        console.log('PASS zero browser runtime errors');
        console.log('=== WF-004 BROWSER ACCEPTANCE PASSED ===');

    } finally {
        ws.close();
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
