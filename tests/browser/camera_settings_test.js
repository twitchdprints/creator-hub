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

        const preset=await addPreset(
            'QA WF005 Camera Settings','24','800'
        );

        const project=await createProject(
            'QA WF005 Camera Production',
            'library:'+preset.id
        );

        const id=project.id;

        const first=await addTask(
            id,'shots','QA Filter combination'
        );

        const second=await addTask(
            id,'shots','QA Previous shot copy'
        );

        const expanded={
            nd:'VND 2–5 stops',
            mist:'Black Mist 1/8',
            cpl:'QA Circular polarizer',
            lut:'QA Cinematic LUT',
            audio:'QA External microphone'
        };

        const keys=await evaluate(
            'ai33Fields.map(([key])=>key)'
        );

        assert.equal(keys.length,23);

        async function editShot(shot){
            await click(
                '[data-action="edit-task"]'+
                '[data-task="'+shot.id+'"]'
            );

            await until(
                "Boolean(document.querySelector('.wf005-camera-groups'))",
                'Grouped shot editor'
            );
        }

        async function verifyGroups(prefix=''){
            const result=await evaluate(`
                (() => {
                    const root=document.querySelector(
                        '.wf005-camera-groups'
                    );

                    return {
                        groups:Array.from(
                            root.querySelectorAll('legend')
                        ).map(e=>e.textContent.trim()),
                        inputs:Array.from(
                            root.querySelectorAll('input')
                        ).map(e=>({
                            name:e.name,
                            id:e.id,
                            label:Boolean(e.labels?.length)
                        }))
                    };
                })()
            `);

            assert.deepEqual(result.groups,[
                'Camera & capture',
                'Color & filters',
                'Focus & recording',
                'Creative direction'
            ]);

            assert.equal(result.inputs.length,23);

            for(const key of keys){
                const matches=result.inputs.filter(
                    f=>f.name===prefix+key
                );

                assert.equal(matches.length,1,key);
                assert(matches[0].label,key);
                assert.equal(
                    matches[0].id,
                    'f-'+prefix+key
                );
            }
        }


        async function verifyAccessibility(editor){
            const originalTheme=await evaluate(
                "document.documentElement.getAttribute('data-theme')"
            );

            try {
                for(const width of [1440,1024,768,390]){
                    await command(
                        'Emulation.setDeviceMetricsOverride',{
                            width,
                            height:width===390?844:900,
                            deviceScaleFactor:1,
                            mobile:false
                        }
                    );

                    for(const theme of ['light','dark','dim']){
                        await evaluate(`
                            document.documentElement.setAttribute(
                                'data-theme',
                                ${JSON.stringify(theme)}
                            )
                        `);

                        await sleep(150);

                        const result=await evaluate(`
                            (() => {
                                const root=document.querySelector(
                                    '.wf005-camera-groups'
                                );

                                const modal=document.querySelector(
                                    '#modal'
                                );

                                const inputs=[
                                    ...root.querySelectorAll('input')
                                ];

                                const labels=[
                                    ...root.querySelectorAll(
                                        'label,legend'
                                    )
                                ];

                                function rgb(value){
                                    const parts=value.match(
                                        /[\\d.]+/g
                                    );

                                    return parts
                                        ?parts.map(Number)
                                        :[];
                                }

                                function background(el){
                                    const layers=[];

                                    for(let node=el;node;
                                        node=node.parentElement){

                                        const value=rgb(
                                            getComputedStyle(node)
                                                .backgroundColor
                                        );

                                        if(value.length>=3){
                                            layers.push(value);

                                            if((value[3]??1)===1)
                                                break;
                                        }
                                    }

                                    let base=[255,255,255];

                                    for(const layer of layers.reverse()){
                                        const alpha=layer[3]??1;

                                        base=base.map(
                                            (v,i)=>layer[i]*alpha+
                                                v*(1-alpha)
                                        );
                                    }

                                    return base;
                                }

                                function luminance(color){
                                    const channels=color.slice(0,3)
                                        .map(v=>{
                                            const c=v/255;

                                            return c<=0.04045
                                                ?c/12.92
                                                :Math.pow(
                                                    (c+0.055)/1.055,
                                                    2.4
                                                );
                                        });

                                    return channels[0]*0.2126+
                                        channels[1]*0.7152+
                                        channels[2]*0.0722;
                                }

                                const ratios=[
                                    ...labels,...inputs
                                ].map(el=>{
                                    const fg=luminance(rgb(
                                        getComputedStyle(el).color
                                    ));

                                    const bg=luminance(
                                        background(el)
                                    );

                                    return {
                                        field:el.name||
                                            el.textContent.trim(),
                                        ratio:
                                            (Math.max(fg,bg)+0.05)/
                                            (Math.min(fg,bg)+0.05)
                                    };
                                });

                                const bounds=
                                    modal.getBoundingClientRect();

                                return {
                                    viewport:innerWidth,
                                    modalLeft:bounds.left,
                                    modalRight:bounds.right,
                                    inputs:inputs.length,
                                    groups:root.querySelectorAll(
                                        'fieldset'
                                    ).length,
                                    minimumInputHeight:Math.min(
                                        ...inputs.map(el=>
                                            el.getBoundingClientRect()
                                                .height
                                        )
                                    ),
                                    contrastSamples:ratios.length,
                                    minimumContrast:Math.min(
                                        ...ratios.map(x=>x.ratio)
                                    ),
                                    contrastFailures:ratios.filter(
                                        x=>!Number.isFinite(x.ratio)||
                                            x.ratio<4.5
                                    ),
                                    horizontalOverflow:Math.max(
                                        0,
                                        root.scrollWidth-root.clientWidth
                                    ),
                                    columns:getComputedStyle(
                                        root.querySelector(
                                            '.wf005-camera-grid'
                                        )
                                    ).gridTemplateColumns
                                        .split(' ').length,
                                    nestedScroll:[
                                        ...root.querySelectorAll(
                                            'fieldset,.wf005-camera-grid'
                                        ),
                                        root
                                    ].some(el=>
                                        ['auto','scroll'].includes(
                                            getComputedStyle(el)
                                                .overflowY
                                        ) &&
                                        el.scrollHeight>
                                            el.clientHeight+2
                                    )
                                };
                            })()
                        `);

                        console.log(
                            'ACCESSIBILITY',
                            JSON.stringify({
                                editor,width,theme,...result
                            })
                        );

                        assert.equal(result.inputs,23);
                        assert.equal(result.groups,4);
                        assert(result.modalLeft>=-2);
                        assert(result.modalRight<=width+2);
                        assert(result.minimumInputHeight>=44);
                        assert.equal(result.contrastSamples,50);
                        assert.equal(
                            result.contrastFailures.length,0,
                            JSON.stringify(result.contrastFailures)
                        );
                        assert(result.horizontalOverflow<=2);
                        assert.equal(result.nestedScroll,false);
                        assert.equal(
                            result.columns,
                            width===390?1:2
                        );

                        if([1440,390].includes(width)){
                            await evaluate(`
                                document.querySelector(
                                    '.wf005-camera-groups legend'
                                ).scrollIntoView({
                                    block:'start'
                                })
                            `);

                            const image=await command(
                                'Page.captureScreenshot',{
                                    format:'png'
                                }
                            );

                            require('node:fs').writeFileSync(
                                process.env.QA_DIR+
                                '/wf005-'+editor+'-'+
                                theme+'-'+width+'.png',
                                Buffer.from(image.data,'base64')
                            );
                        }
                    }
                }

                // Verify actual keyboard traversal between fields.
                await command('Page.bringToFront');

                await evaluate(`
                    document.querySelector(
                        '.wf005-camera-groups input'
                    ).focus()
                `);

                await command('Input.dispatchKeyEvent',{
                    type:'rawKeyDown',
                    key:'Tab',
                    code:'Tab',
                    windowsVirtualKeyCode:9
                });

                await command('Input.dispatchKeyEvent',{
                    type:'keyUp',
                    key:'Tab',
                    code:'Tab',
                    windowsVirtualKeyCode:9
                });

                const focus=await evaluate(`
                    (() => {
                        const inputs=[
                            ...document.querySelectorAll(
                                '.wf005-camera-groups input'
                            )
                        ];

                        const el=document.activeElement;
                        const style=getComputedStyle(el);

                        return {
                            secondField:el===inputs[1],
                            visible:el.matches(':focus-visible'),
                            outline:style.outlineStyle,
                            width:parseFloat(style.outlineWidth)
                        };
                    })()
                `);

                console.log(
                    'KEYBOARD',editor,JSON.stringify(focus)
                );

                assert(focus.secondField);
                assert(focus.visible);
                assert.equal(focus.outline,'solid');
                assert(focus.width>=3);

                console.log(
                    'PASS responsive and accessibility acceptance:',
                    editor
                );

            } finally {
                await evaluate(`
                    (() => {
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

                await command(
                    'Emulation.clearDeviceMetricsOverride'
                );
            }
        }

        await editShot(first);
        await verifyGroups();

        await verifyAccessibility('individual');

        for(const [key,value] of Object.entries(expanded))
            await setField(key,value);

        await setField('lighting','QA Soft light');
        await setField('movement','QA Slow push in');
        await setField('duration','6 seconds');

        await saveModal();

        let saved=await projectById(id);

        for(const [key,value] of Object.entries(expanded))
            assert.equal(saved.shots[0].camera[key],value);

        assert.equal(saved.shots[0].id,first.id);
        assert.equal(saved.shots[0].done,first.done);

        console.log(
            'PASS grouped individual editor and expanded persistence'
        );

        await editShot(second);
        await verifyGroups();

        await setField('lighting','QA Rim light');
        await setField('movement','QA Static');
        await setField('duration','4 seconds');

        await confirmClick(
            '#ai35-project-previous',
            'Copy nonempty technical settings'
        );

        await saveModal();

        saved=await projectById(id);

        for(const [key,value] of Object.entries(expanded))
            assert.equal(saved.shots[1].camera[key],value);

        assert.equal(
            saved.shots[1].camera.lighting,
            'QA Rim light'
        );

        assert.equal(
            saved.shots[1].camera.movement,
            'QA Static'
        );

        assert.equal(
            saved.shots[1].camera.duration,
            '4 seconds'
        );

        console.log(
            'PASS previous shot technical copy preserves creative settings'
        );

        // Applying a preset changes only the current draft.
        await editShot(second);

        const beforeDraft=await inventory();

        await evaluate(`
            document.querySelector(
                '#ai35-project-preset'
            ).value=${JSON.stringify(preset.id)}
        `);

        await confirmClick(
            '#ai35-project-apply',
            'Apply nonempty preset settings'
        );

        for(const key of ['nd','mist','cpl','lut','audio']){
            assert.equal(
                await evaluate(
                    'document.getElementById('+
                    JSON.stringify('f-'+key)+').value'
                ),
                preset[key]
            );
        }

        assert.deepEqual(await inventory(),beforeDraft);

        await click('[data-action="close-modal"]');

        assert.deepEqual(await inventory(),beforeDraft);

        console.log(
            'PASS saved preset application remains draft-only until save'
        );

        await click(
            '[data-ai34-film="'+id+'"]'
        );

        await until(
            "Boolean(document.querySelector('#ai34-edit-shot'))",
            'Filming mode'
        );

        const beforeFilm=await projectById(id);

        const details=await evaluate(
            "document.querySelector('#ai34-film-body').innerText"
        );

        for(const value of Object.values(expanded))
            assert(details.includes(value),value);

        await click('#ai34-edit-shot');

        await verifyGroups('ai34-edit-');

        await verifyAccessibility('filming');

        await setField(
            'ai34-edit-cpl',
            'QA Discarded CPL'
        );

        await click('#ai34-edit-cancel');

        assert.deepEqual(
            await projectById(id),
            beforeFilm
        );

        console.log(
            'PASS Filming mode discard preserves saved settings'
        );

        await click('#ai34-edit-shot');

        await setField(
            'ai34-edit-cpl',
            'QA Filming CPL'
        );

        await setField(
            'ai34-edit-audio',
            'QA Filming microphone'
        );

        await click('#ai34-edit-save');

        await until(
            "!saving && Boolean(document.querySelector('#ai34-edit-shot'))",
            'Filming mode save'
        );

        saved=await projectById(id);

        assert.equal(
            saved.shots[0].camera.cpl,
            'QA Filming CPL'
        );

        assert.equal(
            saved.shots[0].camera.audio,
            'QA Filming microphone'
        );

        assert.equal(
            saved.shots[0].camera.mist,
            expanded.mist
        );

        assert.deepEqual(
            saved.shots[1],
            beforeFilm.shots[1]
        );

        assert.deepEqual(
            saved.shots.map(({camera,...rest})=>rest),
            beforeFilm.shots.map(({camera,...rest})=>rest)
        );

        console.log(
            'PASS Filming mode save preserves identity completion and order'
        );

        await click('[data-action="close-modal"]');

        const beforeReload=await projectById(id);

        await command('Page.reload');

        await until(
            "typeof loaded!=='undefined' && loaded && !saving",
            'Workspace reload'
        );

        await navigate('#project/'+id);

        assert.deepEqual(
            await projectById(id),
            beforeReload
        );

        console.log(
            'PASS expanded camera settings survive reload'
        );

        await command('Page.navigate',{
            url:process.env.QA_URL+
                '/worksheet34.html#'+encodeURIComponent(id)
        });

        await until(
            "Boolean(document.querySelector('#worksheet .shot'))",
            'Production worksheet'
        );

        const printable=await evaluate(`
            Array.from(
                document.querySelectorAll('#worksheet .shot')
            ).map(shot=>Object.fromEntries(
                Array.from(
                    shot.querySelectorAll('.settings > div')
                ).map(item=>[
                    item.querySelector('small').textContent,
                    item.querySelector('strong').textContent
                ])
            ))
        `);

        assert.equal(printable.length,2);

        assert.equal(
            printable[0]['ND / VND filter'],
            expanded.nd
        );

        assert.equal(
            printable[0]['Mist filter'],
            expanded.mist
        );

        assert.equal(
            printable[0]['CPL filter'],
            'QA Filming CPL'
        );

        assert.equal(
            printable[0]['LUT'],
            expanded.lut
        );

        assert.equal(
            printable[0]['Audio'],
            'QA Filming microphone'
        );

        assert.equal(
            printable[1]['CPL filter'],
            expanded.cpl
        );

        console.log(
            'PASS printable worksheet renders independent filter settings'
        );

        const worksheetImage=await command(
            'Page.captureScreenshot',{format:'png'}
        );

        require('node:fs').writeFileSync(
            process.env.QA_DIR+'/wf005-worksheet.png',
            Buffer.from(worksheetImage.data,'base64')
        );

        await command('Page.navigate',{
            url:process.env.QA_URL+'/#projects'
        });

        await until(
            "typeof loaded!=='undefined' && loaded && !saving",
            'Management workspace reload'
        );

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

        assert.deepEqual(await inventory(),original);

        require('node:fs').writeFileSync(
            process.env.QA_DIR+'/expected-final-state.json',
            JSON.stringify(original)
        );

        assert.equal(errors.length,0,errors.join('\n'));

        console.log('PASS original synthetic workspace restored');
        console.log('PASS zero browser runtime errors');
        console.log('=== WF-005 FUNCTIONAL BROWSER ACCEPTANCE PASSED ===');

    } finally {
        ws.close();
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
