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

    try {
        await command('Runtime.enable');
        await command('Page.enable');

        await command(
            'Emulation.setDeviceMetricsOverride',
            {
                width:1440,
                height:900,
                deviceScaleFactor:1,
                mobile:false
            }
        );

        await command('Page.navigate',{
            url:process.env.QA_URL+'/#ai'
        });

        await login('management');

        await until(
            "Boolean(document.querySelector('#ai-form'))",
            'Assistant composer'
        );

        // All AI requests are intercepted locally.
        // Saved-chat readback is simulated in browser memory.
        // The actual QA database must remain unchanged.
        await evaluate(`
            (() => {
                const originalFetch=window.fetch.bind(window);

                const qa=window.__composerQA={
                    requests:[],
                    pending:null,
                    chats:structuredClone(state.ai_chats)
                };

                const json=data=>new Response(
                    JSON.stringify(data),
                    {
                        status:200,
                        headers:{
                            'Content-Type':'application/json'
                        }
                    }
                );

                window.fetch=async(input,options={})=>{
                    const path=new URL(
                        typeof input==='string'
                            ? input : input.url,
                        location.href
                    ).pathname;

                    if(path==='/api/ai/status'){
                        return json({
                            simulation:true,
                            configured:true,
                            model:'Local browser fixture',
                            dailyUsed:0,
                            dailyLimit:50,
                            monthlyUsed:0,
                            monthlyLimit:500,
                            monthlyInputTokens:0,
                            monthlyOutputTokens:0,
                            usageByModel:[],
                            weekly:false,
                            message:'Isolated browser test'
                        });
                    }

                    if(path==='/api/ai/ask'){
                        const body=JSON.parse(options.body);
                        qa.requests.push(body);

                        return new Promise((resolve,reject)=>{
                            qa.pending={body,resolve,reject};
                        });
                    }

                    const response=await originalFetch(
                        input,options
                    );

                    if(path==='/api/state'&&response.ok){
                        const data=await response.json();

                        data.state.ai_chats=
                            structuredClone(qa.chats);

                        return json(data);
                    }

                    return response;
                };

                qa.finish=(kind,customAnswer=null)=>{
                    const pending=qa.pending;

                    if(!pending)
                        throw Error('No pending request');

                    qa.pending=null;

                    if(kind==='failure'){
                        pending.reject(
                            Error('Simulated network failure')
                        );
                        return;
                    }

                    const body=pending.body;

                    const answer=customAnswer??Array.from(
                        {length:45},
                        (_,i)=>'Production recommendation '+(i+1)
                            +': Review the camera, lighting and framing.'
                    ).join('\\n\\n');

                    if(kind==='saved'){
                        let chat=qa.chats.find(
                            c=>c.id===body.chatId
                        );

                        if(!chat){
                            chat={
                                id:body.chatId,
                                title:body.question,
                                projectId:body.projectId||'',
                                created:new Date().toISOString(),
                                updated:new Date().toISOString(),
                                turns:'[]'
                            };

                            qa.chats.push(chat);
                        }

                        const turns=JSON.parse(chat.turns);

                        turns.push({
                            question:body.question,
                            answer,
                            mode:body.mode
                        });

                        chat.turns=JSON.stringify(turns);
                        chat.updated=new Date().toISOString();
                    }

                    pending.resolve(json({
                        answer,
                        chatSaved:kind==='saved',
                        simulation:true,
                        incomplete:false,
                        inputTokens:0,
                        outputTokens:0
                    }));
                };

                ai32Select('');
            })()
        `);

        async function draft(text,consent=true){
            await evaluate(`
                (() => {
                    const field=
                        document.querySelector('#ai-question');

                    field.value=${JSON.stringify(text)};

                    field.dispatchEvent(
                        new Event('input',{bubbles:true})
                    );

                    document.querySelector('#ai-consent')
                        .checked=${consent};
                })()
            `);
        }

        async function submit(){
            await evaluate(
                "document.querySelector('#ai-form').requestSubmit()"
            );
        }

        async function count(){
            return evaluate(
                'window.__composerQA.requests.length'
            );
        }

        console.log('=== COMPOSER STRUCTURE ===');

        assert.equal(await evaluate(`
            document.querySelectorAll('#ai-form').length===1 &&
            document.querySelectorAll('#ai-question').length===1 &&
            Boolean(
                document.querySelector('#ai-conversation')
                    .compareDocumentPosition(
                        document.querySelector('#ai-question')
                    ) & Node.DOCUMENT_POSITION_FOLLOWING
            )
        `),true);

        assert.equal(await evaluate(
            "document.querySelector('#ai-question').maxLength"
        ),4000);

        console.log('PASS: Single composer beneath conversation');

        await draft('Test character counter',false);

        assert.equal(await evaluate(
            "document.querySelector('#ai-question-count').textContent"
        ),'22 / 4000 characters');

        await submit();

        assert.equal(await count(),0);

        console.log('PASS: Character counter and required consent');

        console.log('=== CONFIGURATION PERSISTENCE ===');

        await evaluate(`
            document.querySelector('#ai-request-config').open=false
        `);

        await until(
            'aiComposerConfigOpen===false',
            'Collapsed configuration preference'
        );

        await evaluate('render()');

        assert.equal(await evaluate(
            "document.querySelector('#ai-request-config').open"
        ),false);

        console.log('PASS: Configuration stays collapsed');

        console.log('=== REQUEST FAILURE AND RETRY ===');

        const first='Plan a cinematic product video.';

        await draft(first);
        await submit();

        await until(
            'aiBusy && Boolean(window.__composerQA.pending)',
            'Pending first request'
        );

        assert.equal(await count(),1);

        assert.equal(await evaluate(`
            document.querySelector('#ai-question').disabled &&
            document.querySelector('#ai-form button[type=submit]')
                .disabled
        `),true);

        // Deliberately dispatch a duplicate submit event.
        await evaluate(`
            document.querySelector('#ai-form').dispatchEvent(
                new Event('submit',{
                    bubbles:true,
                    cancelable:true
                })
            )
        `);

        assert.equal(await count(),1);

        await evaluate('render()');

        assert.equal(await evaluate(`
            document.querySelector('#ai-question').disabled &&
            document.querySelector('#ai-result').textContent
                .includes('Waiting for AI response')
        `),true);

        console.log('PASS: Pending state and duplicate prevention');

        await evaluate(
            "window.__composerQA.finish('failure')"
        );

        await until(
            "!aiBusy && document.querySelector('#ai-result')" +
            ".textContent.includes('Simulated network failure')",
            'Failed request'
        );

        assert.equal(await evaluate(
            "document.querySelector('#ai-question').value"
        ),first);

        assert.equal(await evaluate(
            "document.querySelector('#ai-question').disabled"
        ),false);

        console.log('PASS: Failed request retains editable draft');

        await draft(first);
        await submit();

        await until(
            'Boolean(window.__composerQA.pending)',
            'Retry request'
        );

        await evaluate(
            "window.__composerQA.finish('saved')"
        );

        await until(
            '!aiBusy && !ai32Unsaved && aiHistory.length===1',
            'Confirmed first response'
        );

        assert.equal(await evaluate(
            "document.querySelector('#ai-question').value"
        ),'');

        assert.equal(await evaluate(
            "document.querySelector('#ai-request-config').open"
        ),false);

        console.log('PASS: Successful reply clears draft');

        assert.equal(await evaluate(`
            !document.querySelector('#ai-approve').disabled &&
            !document.querySelector('#ai33-plan').disabled
        `),true);

        console.log('PASS: Complete response enables both imports');


        console.log('=== FOLLOW-UP CONTEXT ===');

        await draft('Continue with a detailed shot list.');
        await submit();

        await until(
            'Boolean(window.__composerQA.pending)',
            'Follow-up request'
        );

        const followUp=await evaluate(
            'window.__composerQA.requests.at(-1)'
        );

        const previous=await evaluate(
            'window.__composerQA.requests.at(-2)'
        );

        assert.equal(followUp.chatId,previous.chatId);
        assert.equal(followUp.chatNew,false);
        assert.equal(followUp.history.length,1);
        assert.equal(followUp.history[0].question,first);
        assert.equal(followUp.consent,true);

        await evaluate(
            "window.__composerQA.finish('saved')"
        );

        await until(
            '!aiBusy && !ai32Unsaved && aiHistory.length===2',
            'Confirmed follow-up'
        );

        console.log('PASS: Existing conversation context retained');

        console.log('=== CONVERSATION VIEWPORT ===');

        const position=await evaluate(`
            (() => {
                const p=document.querySelector('#ai-conversation');

                return {
                    top:p.scrollTop,
                    max:p.scrollHeight-p.clientHeight
                };
            })()
        `);

        assert(position.max>0);
        assert(Math.abs(position.max-position.top)<=2);

        await evaluate(`
            document.querySelector('#ai-conversation').scrollTop=100
        `);

        const readingPosition=await evaluate(
            "document.querySelector('#ai-conversation').scrollTop"
        );

        await evaluate('render()');

        assert.equal(await evaluate(
            "document.querySelector('#ai-conversation').scrollTop"
        ),readingPosition);

        console.log('PASS: Latest exchange and reading position');

        console.log('=== RESPONSIVE COMPOSER ===');

        for(const [label,width,height] of [
            ['Desktop',1440,900],
            ['Tablet landscape',1024,768],
            ['Tablet portrait',768,1024],
            ['Mobile',390,844]
        ]){
            await command(
                'Emulation.setDeviceMetricsOverride',
                {
                    width,height,
                    deviceScaleFactor:1,
                    mobile:false
                }
            );

            await sleep(300);

            const geometry=await evaluate(`
                (() => {
                    const form=document.querySelector('#ai-form');

                    const question=
                        document.querySelector('#ai-question');

                    const submit=form.querySelector(
                        'button[type=submit]'
                    );

                    const bounds=question.getBoundingClientRect();

                    return {
                        viewport:innerWidth,
                        overflow:Math.max(
                            0,form.scrollWidth-form.clientWidth
                        ),
                        questionLeft:bounds.left,
                        questionRight:bounds.right,
                        questionWidth:bounds.width,
                        sendHeight:
                            submit.getBoundingClientRect().height,
                        sendEnabled:!submit.disabled
                    };
                })()
            `);

            console.log(label,JSON.stringify(geometry));

            assert(geometry.overflow<=2,label+' form overflow');
            assert(geometry.questionWidth>0);
            assert(geometry.questionLeft>=-2);
            assert(
                geometry.questionRight<=geometry.viewport+2
            );
            assert(geometry.sendEnabled);

            if(width<=760)
                assert(geometry.sendHeight>=44);

            console.log('PASS: '+label+' composer geometry');
        }


        console.log('=== RC16 RECOVERY AND METADATA ===');

        const originalHistoryLength=await evaluate(
            'aiHistory.length'
        );

        const malformed=[
            '## Production type',
            'Hybrid',
            '',
            '## Project format',
            'YouTube video',
            '',
            '## Target publish date',
            '2030-01-15',
            '',
            '[[TITLE]]',
            'RC16 synthetic production',
            '[[DESCRIPTION]]',
            'Synthetic production notes',
            '[[CHECKLIST]]',
            'Prepare camera',
            '[[END]]'
        ].join('\n');

        await draft('Create a synthetic production plan.');
        await submit();

        await until(
            'Boolean(window.__composerQA.pending)',
            'RC16 synthetic request'
        );

        await evaluate(
            "window.__composerQA.finish('saved',"+
            JSON.stringify(malformed)+")"
        );

        await until(
            '!aiBusy && !ai32Unsaved && '+
            'aiHistory.length==='+(originalHistoryLength+1),
            'RC16 synthetic response'
        );

        assert.equal(
            await evaluate('aiLast'),
            malformed
        );

        await until(
            "Boolean(document.querySelector('#ai36-review-recovery'))",
            'Explicit recovery action'
        );

        console.log('PASS: Recoverable malformed response recognized');

        assert.equal(await evaluate(`
            document.querySelector('#ai-approve').disabled &&
            document.querySelector('#ai33-plan').disabled &&
            !document.querySelector('#ai36-review-recovery').disabled
        `),true);

        assert.equal(await evaluate(`
            document.querySelector('#ai-import-guidance')
                .textContent.includes('Normal import is unavailable')
        `),true);

        assert.equal(await evaluate(`
            !document.querySelector('#ai31-copy').disabled &&
            !document.querySelector('#ai-save-report').disabled &&
            !document.querySelector('#ai-question').disabled
        `),true);

        console.log('PASS: Malformed response disables normal imports');
        console.log('PASS: Eligible recovery remains available');
        console.log('PASS: Persistent guidance and response actions retained');


        const beforeRecovery=await evaluate(
            'JSON.stringify(state.projects)'
        );

        await evaluate(
            "document.querySelector('#ai36-review-recovery').click()"
        );

        await until(
            "Boolean(document.querySelector('#f-productionType'))",
            'Recovered production review'
        );

        const metadata=await evaluate(`
            (() => {
                const value=name=>document.querySelector(
                    '#modal-form [name="'+name+'"]'
                ).value;

                return {
                    destination:value('destination'),
                    title:value('title'),
                    description:value('description'),
                    productionType:value('productionType'),
                    format:value('type'),
                    date:value('date'),
                    checklist:value('checklist')
                };
            })()
        `);

        assert.equal(metadata.destination,'');
        assert.equal(metadata.title,'RC16 synthetic production');
        assert.equal(metadata.description,'Synthetic production notes');
        assert.equal(metadata.productionType,'Hybrid');
        assert.equal(metadata.format,'YouTube video');
        assert.equal(metadata.date,'2030-01-15');
        assert.equal(metadata.checklist,'Prepare camera');

        console.log('PASS: Recovered review populates actual metadata controls');

        await evaluate(`
            document.querySelector('#f-productionType')
                .value='Photography';

            document.querySelector('#f-type')
                .value='Other';

            document.querySelector('#f-date')
                .value='2030-02-01';
        `);

        assert.equal(await evaluate(
            "document.querySelector('#f-productionType').value"
        ),'Photography');

        assert.equal(await evaluate(
            "document.querySelector('#f-type').value"
        ),'Other');

        assert.equal(await evaluate(
            "document.querySelector('#f-date').value"
        ),'2030-02-01');

        console.log('PASS: Creator can override detected metadata');

        assert.equal(
            await evaluate('JSON.stringify(state.projects)'),
            beforeRecovery
        );

        assert.equal(await evaluate('aiLast'),malformed);

        console.log('PASS: Recovery review preserves source and workspace');

        const modalControls=await evaluate(`
            Array.from(document.querySelectorAll('#modal button'))
                .map(b=>({
                    id:b.id,
                    type:b.type,
                    text:b.textContent.trim()
                }))
        `);

        console.log(
            'RECOVERY MODAL CONTROLS',
            JSON.stringify(modalControls)
        );

        await evaluate(`
            (() => {
                const button=Array.from(
                    document.querySelectorAll('#modal button')
                ).find(b=>b.textContent.trim()==='Cancel');

                if(!button)
                    throw Error('Modal cancel control unavailable');

                button.click();
            })()
        `);

        assert.equal(
            await evaluate('JSON.stringify(state.projects)'),
            beforeRecovery
        );

        console.log('PASS: Cancelled recovery review makes no changes');

        console.log('=== RC16 REQUEST CAPACITY ===');

        const longQuestion='q'.repeat(4000);

        await draft(longQuestion);

        assert.equal(await evaluate(
            "document.querySelector('#ai-question-count').textContent"
        ),'4000 / 4000 characters');

        await submit();

        await until(
            'Boolean(window.__composerQA.pending)',
            'Maximum length request'
        );

        assert.equal(await evaluate(
            'window.__composerQA.requests.at(-1).question.length'
        ),4000);

        console.log('PASS: Full 4000-character request transmitted');

        const longAnswer='A'.repeat(12001);

        await evaluate(
            "window.__composerQA.finish('saved',"+
            JSON.stringify(longAnswer)+")"
        );

        await until(
            '!aiBusy && !ai32Unsaved && '+
            'aiHistory.length==='+(originalHistoryLength+2),
            'Long synthetic response'
        );

        console.log('=== RC16 CONTINUATION PAYLOAD ===');

        await draft('Continue the production plan.');
        await submit();

        await until(
            'Boolean(window.__composerQA.pending)',
            'Expanded continuation request'
        );

        const continuation=await evaluate(
            'window.__composerQA.requests.at(-1)'
        );

        assert.equal(continuation.history.length,4);

        const latest=continuation.history.at(-1);

        assert.equal(latest.question,longQuestion);
        assert.equal(latest.answer.length,12000);
        assert.equal(latest.answerClipped,true);
        assert.equal(latest.questionClipped,undefined);
        assert.equal(continuation.consent,true);

        assert(
            continuation.history.slice(0,-1)
                .every(t=>t.answer.length<=2500)
        );

        console.log('PASS: Latest question preserved in full');
        console.log('PASS: Latest answer receives expanded context');
        console.log('PASS: Historical clipping indicator transmitted');
        console.log('PASS: Earlier conversation remains bounded');

        await evaluate(
            "window.__composerQA.finish('saved')"
        );

        await until(
            '!aiBusy && !ai32Unsaved && '+
            'aiHistory.length==='+(originalHistoryLength+3),
            'Continuation response saved'
        );



        assert.equal(await evaluate(`
            !document.querySelector('#ai-approve').disabled &&
            !document.querySelector('#ai33-plan').disabled
        `),true);

        console.log('PASS: Complete follow-up re-enables normal imports');

        const truncated=[
            '[[TITLE]]',
            'Synthetic incomplete production',
            '[[END]]',
            '[[CHECKLIST]]',
            'Prepare camera',
            '[Response reached output limit.]'
        ].join('\n');

        await draft('Synthetic truncation acceptance');
        await submit();

        await until(
            'Boolean(window.__composerQA.pending)',
            'Truncation acceptance request'
        );

        await evaluate(
            "window.__composerQA.finish('saved',"+
            JSON.stringify(truncated)+")"
        );

        await until(
            '!aiBusy && !ai32Unsaved && '+
            'aiHistory.length==='+(originalHistoryLength+4),
            'Truncated response received'
        );

        assert.equal(await evaluate(`
            document.querySelector('#ai-approve').disabled &&
            document.querySelector('#ai33-plan').disabled &&
            !document.querySelector('#ai36-review-recovery')
        `),true);

        console.log('PASS: Truncated response disables both imports and recovery');

        const beforeBlockedClick=await evaluate(
            'JSON.stringify(state.projects)'
        );

        await evaluate(`
            document.querySelector('#ai-approve').click();
            document.querySelector('#ai33-plan').click();
        `);

        assert.equal(await evaluate(
            'JSON.stringify(state.projects)'
        ),beforeBlockedClick);

        assert.equal(await evaluate(`
            !document.querySelector('#modal').open
        `),true);

        console.log('PASS: Disabled buttons cannot open import review');

        console.log('=== RC16 DEDICATED BROWSER CHECKS PASSED ===');

        console.log('=== UNSAVED RESPONSE PROTECTION ===');

        await draft('Test an unconfirmed save.');
        await submit();

        await until(
            'Boolean(window.__composerQA.pending)',
            'Unsaved response request'
        );

        await evaluate(
            "window.__composerQA.finish('unsaved')"
        );

        await until(
            '!aiBusy && ai32Unsaved',
            'Unconfirmed response'
        );

        const before=await count();

        await draft('Do not send another request.');
        await submit();

        assert.equal(await count(),before);

        assert.equal(await evaluate(
            'aiHistory.length'
        ),originalHistoryLength+5);

        console.log('PASS: Unsaved reply retained and protected');

        assert.deepEqual(errors,[]);

        console.log('PASS: Zero browser runtime exceptions');
        console.log('PASS: Assistant composer browser suite');

    } finally {
        ws.close();
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
