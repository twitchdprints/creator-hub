const assert = require('node:assert/strict');

const sleep = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

async function main() {
    const targets = await fetch(
        `http://127.0.0.1:${process.env.CDP_PORT}/json/list`
    ).then(r => r.json());

    const target = targets.find(t => t.type === 'page');

    assert(target);

    const ws = new WebSocket(target.webSocketDebuggerUrl);

    await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, {once:true});
        ws.addEventListener('error', reject, {once:true});
    });

    let serial = 0;
    const pending = new Map();
    const errors = [];

    ws.addEventListener('message', event => {
        const message = JSON.parse(event.data);

        if (message.method === 'Runtime.exceptionThrown') {
            errors.push(message.params.exceptionDetails.text);
        }

        if (pending.has(message.id)) {
            const {resolve, reject} = pending.get(message.id);
            pending.delete(message.id);

            if (message.error) reject(Error(message.error.message));
            else resolve(message.result);
        }
    });

    function command(method, params = {}) {
        return new Promise((resolve, reject) => {
            const id = ++serial;
            pending.set(id, {resolve, reject});
            ws.send(JSON.stringify({id,method,params}));
        });
    }

    async function evaluate(expression) {
        const response = await command('Runtime.evaluate',{
            expression,
            returnByValue:true,
            awaitPromise:true
        });

        assert(!response.exceptionDetails,
            JSON.stringify(response.exceptionDetails));

        return response.result.value;
    }

    async function until(expression) {
        for (let i=0;i<100;i++) {
            if (await evaluate(expression)) return;
            await sleep(100);
        }

        throw Error('Condition not reached: '+expression);
    }

    async function resize(width,height) {
        await command('Emulation.setDeviceMetricsOverride',{
            width,height,
            deviceScaleFactor:1,
            mobile:false
        });

        await until(`innerWidth===${width}`);
        await sleep(350);
    }

    async function measure() {
        return evaluate(`(() => {
            const nav=document.querySelector('#nav');
            const items=[...nav.querySelectorAll('.nav-item')];
            const n=nav.getBoundingClientRect();
            const first=items[0].getBoundingClientRect();
            const last=items.at(-1).getBoundingClientRect();
            const arrows=[...document.querySelectorAll(
                '.mobile-nav-arrow'
            )];

            return {
                width:innerWidth,
                tabs:items.length,
                display:getComputedStyle(nav).display,
                alignment:getComputedStyle(nav).justifyContent,
                overflow:nav.scrollWidth-nav.clientWidth,
                scroll:nav.scrollLeft,
                leftGap:first.left-n.left,
                rightGap:n.right-last.right,
                minimumHeight:Math.min(
                    ...items.map(x=>x.getBoundingClientRect().height)
                ),
                leftDisabled:arrows[0].disabled,
                rightDisabled:arrows[1].disabled,
                active:nav.querySelector(
                    '[aria-current="page"]'
                )?.textContent.trim()
            };
        })()`);
    }

    async function centered() {
        const m=await measure();
        console.log(JSON.stringify(m));

        assert.equal(m.tabs,7);
        assert.equal(m.display,'flex');
        assert.equal(m.alignment,'safe center');
        assert(m.overflow<=2);
        assert(m.leftGap>=-2);
        assert(m.rightGap>=-2);
        assert(Math.abs(m.leftGap-m.rightGap)<=3);
        assert(m.minimumHeight>=44);
        assert(m.leftDisabled && m.rightDisabled);
        assert.equal(m.active,'Overview');
    }


    async function toolbar(kind, touch=false) {
        const m=await evaluate(`(() => {
            const bar=document.querySelector('.topbar');
            const meta=document.querySelector(
                '.studio-toolbar-meta'
            );
            const controls=document.querySelector(
                '.studio-toolbar-controls'
            );
            const mode=document.querySelector(
                '#studio-mode-label'
            );
            const status=document.querySelector('#save-status');
            const title=document.querySelector('.breadcrumb');

            const rect=el=>{
                const r=el.getBoundingClientRect();
                return {
                    left:r.left,right:r.right,
                    top:r.top,bottom:r.bottom,
                    width:r.width,height:r.height
                };
            };

            const buttons=[...controls.querySelectorAll('.btn')]
                .filter(x=>getComputedStyle(x).display!=='none')
                .map(x=>({
                    label:x.textContent.trim(),
                    radius:getComputedStyle(x).borderRadius,
                    ...rect(x)
                }));

            return {
                viewport:innerWidth,
                display:getComputedStyle(bar).display,
                bar:rect(bar),
                title:rect(title),
                meta:rect(meta),
                controls:rect(controls),
                mode:mode.textContent.trim(),
                modeBorder:getComputedStyle(mode).borderTopWidth,
                status:status.textContent.trim(),
                buttons
            };
        })()`);

        console.log(kind,JSON.stringify(m));

        assert.equal(m.display,'grid');
        assert.equal(m.modeBorder,'0px');
        assert.equal(m.status,'Read-only');
        assert.equal(m.buttons.length,4);

        assert.deepEqual(
            m.buttons.map(b=>b.label),
            [m.buttons[0].label,'Overview','Refresh','Sign out']
        );

        assert(['Menu','Close menu'].includes(m.buttons[0].label));

        const heights=m.buttons.map(b=>b.height);

        assert(Math.max(...heights)-Math.min(...heights)<=1);
        assert.equal(new Set(m.buttons.map(b=>b.radius)).size,1);

        for(const b of m.buttons){
            assert(b.left>=m.bar.left-1);
            assert(b.right<=m.bar.right+1);
            assert(b.top>=m.bar.top-1);
            assert(b.bottom<=m.bar.bottom+1);
            assert(b.height>=(touch?44:36));

            if(touch)assert(b.width>=44);
        }

        assert(m.bar.right<=m.viewport+1);

        if(kind==='portrait'){
            assert(m.meta.top>=m.title.bottom-1);
            assert(m.controls.top>=m.meta.bottom-1);
        }else{
            assert(m.controls.left>=m.title.right-1);
            assert(m.controls.left>=m.meta.right-1);
        }

        if(kind==='TV'){
            assert.equal(m.mode,'Studio TV');
            assert(m.bar.height<=80);
        }else{
            assert.equal(m.mode,'Studio Tablet');
        }

        console.log('PASS: Toolbar '+kind);
    }

    async function keyboardOrder(){
        await evaluate(
            "document.querySelector('#studio-nav-toggle').focus()"
        );

        for(const label of ['Overview','Refresh','Sign out']){
            const key={
                key:'Tab',code:'Tab',
                windowsVirtualKeyCode:9,
                nativeVirtualKeyCode:9
            };

            await command('Input.dispatchKeyEvent',{
                type:'keyDown',...key
            });

            await command('Input.dispatchKeyEvent',{
                type:'keyUp',...key
            });

            assert.equal(await evaluate(
                'document.activeElement.textContent.trim()'
            ),label);
        }

        await evaluate('document.activeElement.blur()');

        console.log('PASS: Studio keyboard tab order');
    }

    async function signInAs(layout){
        await evaluate(
            `document.querySelector(
                '.topbar [data-action="v2-logout"]'
            ).click()`
        );

        await until("!!document.querySelector('#login-form')");

        await evaluate(`(() => {
            document.querySelector('#login-layout').value=
                ${JSON.stringify(layout)};
            document.querySelector('#password').value=
                'studio-test-password-123';
            document.querySelector('#login-form').requestSubmit();
            return true;
        })()`);

        const expected=layout==='management'
            ? 'management' : 'display';

        await until(
            `studioAccess.permission()===${JSON.stringify(expected)}
            && studioAccess.layout()===${JSON.stringify(layout)}
            && !!document.querySelector('#content h1')
            && !document.querySelector('#login-form')`
        );

        await sleep(350);
    }

    try {
        await command('Runtime.enable');
        await command('Page.enable');

        await command('Emulation.setTouchEmulationEnabled',{
            enabled:true,maxTouchPoints:5
        });

        await resize(740,450);

        await command('Page.navigate',{
            url:process.env.QA_URL+'/#dashboard'
        });

        await until("!!document.querySelector('#login-form')");

        await evaluate(`(() => {
            document.querySelector('#login-layout').value='tablet';
            document.querySelector('#password').value=
                'studio-test-password-123';
            document.querySelector('#login-form').requestSubmit();
            return true;
        })()`);

        await until(
            "document.body.classList.contains('studio-display')"
            +" && document.querySelector('#studio-mode-label')"
            +"?.textContent.trim()==='Studio Tablet'"
        );

        await evaluate(
            "document.querySelector('#studio-nav-toggle').click()"
        );

        await until(
            "document.body.classList.contains('studio-nav-open')"
        );

        await sleep(300);

        await centered();

        console.log('PASS: Landscape navigation centered');

        await toolbar('landscape',true);
        await keyboardOrder();

        await resize(360,740);
        await toolbar('portrait',true);

        await evaluate(
            "document.querySelector('#nav').scrollLeft=0"
        );

        await sleep(300);

        let m=await measure();
        console.log(JSON.stringify(m));

        assert(m.overflow>0);
        assert(Math.abs(m.leftGap)<=3);
        assert(m.leftDisabled);
        assert(!m.rightDisabled);

        console.log('PASS: Portrait first tab accessible');

        for(let i=0;i<15;i++){
            m=await measure();
            if(m.rightDisabled)break;

            await evaluate(
                "document.querySelectorAll('.mobile-nav-arrow')[1].click()"
            );

            await sleep(500);
        }

        m=await measure();

        assert(m.rightDisabled);
        assert(Math.abs(m.rightGap)<=3);

        console.log('PASS: Portrait last tab accessible');

        for(let i=0;i<15;i++){
            m=await measure();
            if(m.leftDisabled)break;

            await evaluate(
                "document.querySelectorAll('.mobile-nav-arrow')[0].click()"
            );

            await sleep(500);
        }

        m=await measure();

        assert(m.leftDisabled);
        assert(m.scroll<=2);

        console.log('PASS: Portrait reverse scrolling');

        await resize(1200,800);

        m=await measure();
        console.log(JSON.stringify(m));

        assert.equal(m.display,'grid');
        assert.notEqual(m.alignment,'safe center');

        console.log('PASS: Desktop sidebar unaffected');
        await toolbar('desktop tablet',true);

        await resize(740,450);
        await centered();

        console.log('PASS: Landscape restored after rotation');
        await toolbar('rotated landscape',true);

        const mode=await evaluate(
            "fetch('/api/state').then(r=>r.json()).then(x=>x.mode)"
        );

        assert.equal(mode,'display');

        await command('Emulation.setTouchEmulationEnabled',{
            enabled:false
        });

        await resize(2327,1309);

        assert.equal(await evaluate(
            "document.body.classList.contains('studio-tv')"
        ),false);

        console.log('PASS: Tablet excluded from TV styling');

        await signInAs('tv');

        await toolbar('TV');

        await sleep(1000);

        const dimensions = await evaluate(`(() => {
            const selectors = [
                '.topbar',
                '#content',
                '.page-head',
                '.overview-layout',
                '.metrics',
                '.metric',
                '.overview-columns',
                '.overview-column',
                '.overview-column .list-row',
                '.nas-backup-panel',
                '.workstation-backup',
                '.overview-cloud-backup',
                '.backup-metric-cubes',
                'footer'
            ];

            const describe = el => {
                const r = el.getBoundingClientRect();
                const c = getComputedStyle(el);

                return {
                    className: el.className,
                    top: Math.round(r.top),
                    bottom: Math.round(r.bottom),
                    width: Math.round(r.width),
                    height: Math.round(r.height),
                    padding: c.padding,
                    margin: c.margin,
                    gap: c.gap
                };
            };

            const root = document.scrollingElement;
            const backup = document.querySelector(
                '.nas-backup-panel'
            );

            return {
                viewport: {
                    width: innerWidth,
                    height: innerHeight,
                    devicePixelRatio
                },
                bodyClasses: document.body.className,
                documentHeight: root.scrollHeight,
                verticalOverflow: Math.max(
                    0, root.scrollHeight - innerHeight
                ),
                backupBottom: backup
                    ? Math.round(
                        backup.getBoundingClientRect().bottom
                    )
                    : null,
                sections: selectors.map(selector => ({
                    selector,
                    elements: [
                        ...document.querySelectorAll(selector)
                    ].filter(el => el.getClientRects().length)
                     .map(describe)
                }))
            };
        })()`);

        console.log('=== TV DASHBOARD GEOMETRY ===');
        console.log(JSON.stringify(dimensions,null,2));

        console.log('PASS: TV geometry measured');

        const comparison = await evaluate(`(() => {
            const body = document.body;
            const root = document.scrollingElement;

            if (!body.classList.contains('studio-tv')) {
                throw new Error('TV presentation class missing');
            }

            if (body.classList.contains('studio-nav-open')) {
                throw new Error('Expected collapsed TV menu');
            }

            window.scrollTo(0,0);

            const measure = () => {
                const content=document.querySelector('#content');
                const backup=document.querySelector('.nas-backup-panel');
                const footer=document.querySelector('footer');

                const bottom=el=>Math.round(
                    el.getBoundingClientRect().bottom
                );

                const visible=el=>el.getClientRects().length>0;

                const typography=[
                    ...content.querySelectorAll('*')
                ].filter(visible).map(el=>({
                    tag:el.tagName,
                    size:getComputedStyle(el).fontSize,
                    lineHeight:getComputedStyle(el).lineHeight
                }));

                return {
                    viewport:innerHeight,
                    documentHeight:root.scrollHeight,
                    overflow:Math.max(
                        0,root.scrollHeight-innerHeight
                    ),
                    backupBottom:bottom(backup),
                    backupOverflow:Math.max(
                        0,bottom(backup)-innerHeight
                    ),
                    footerBottom:bottom(footer),
                    horizontalOverflow:Math.max(
                        0,root.scrollWidth-root.clientWidth
                    ),
                    contentPadding:getComputedStyle(content).paddingTop,
                    metrics:content.querySelectorAll('.metric').length,
                    workflowCards:[
                        ...content.querySelectorAll('.overview-column')
                    ].filter(visible).map(el=>({
                        top:Math.round(
                            el.getBoundingClientRect().top
                        ),
                        bottom:bottom(el)
                    })),
                    recentRows:content.querySelectorAll(
                        '.overview-recent .list-row'
                    ).length,
                    scheduleRows:content.querySelectorAll(
                        '.overview-schedule .list-row'
                    ).length,
                    backupMetrics:content.querySelectorAll(
                        '.backup-metric-cubes > div'
                    ).length,
                    typography
                };
            };

            let before;

            body.classList.remove('studio-tv');

            try {
                before=measure();
            } finally {
                body.classList.add('studio-tv');
            }

            const after=measure();

            return {before,after};
        })()`);

        const {before,after}=comparison;

        const summary = m => {
            const {typography,...rest}=m;
            return rest;
        };

        console.log('BEFORE',JSON.stringify(summary(before)));
        console.log('AFTER',JSON.stringify(summary(after)));

        console.log(
            'Recovered document height:',
            before.documentHeight-after.documentHeight,
            'CSS pixels'
        );

        console.log(
            'Recovered backup position:',
            before.backupBottom-after.backupBottom,
            'CSS pixels'
        );

        assert(after.documentHeight<before.documentHeight);

        assert(
            after.backupBottom<=after.viewport+1,
            'Backup cards still extend below viewport'
        );

        assert.equal(after.horizontalOverflow,0);
        assert.equal(after.metrics,4);
        assert.equal(after.workflowCards.length,4);
        assert.equal(
            new Set(after.workflowCards.map(x=>x.top)).size,1
        );

        assert.equal(after.recentRows,before.recentRows);
        assert.equal(after.scheduleRows,before.scheduleRows);
        assert.equal(after.backupMetrics,before.backupMetrics);
        assert.equal(after.backupMetrics,8);

        assert.deepEqual(
            after.typography,before.typography
        );

        console.log('PASS: Both backup cards fit viewport');
        console.log('PASS: Four-column workflow retained');
        console.log('PASS: All dashboard entries and metrics retained');
        console.log('PASS: Typography unchanged');
        console.log('PASS: No horizontal clipping');

        if(after.overflow<=1){
            console.log('PASS: Entire dashboard and footer fit');
        }else{
            console.log(
                'NOTE: Remaining page overflow:',
                after.overflow
            );
        }

        await evaluate(
            "document.querySelector('#studio-nav-toggle').click()"
        );

        await until(
            "document.body.classList.contains('studio-nav-open')"
        );

        assert.equal(await evaluate(
            "getComputedStyle(document.querySelector('#content')).paddingTop"
        ),before.contentPadding);

        console.log('PASS: Compact styling suspended with menu open');

        await evaluate(
            "document.querySelector('#studio-nav-toggle').click()"
        );

        await until(
            "!document.body.classList.contains('studio-nav-open')"
        );

        assert.equal(await evaluate(
            "getComputedStyle(document.querySelector('#content')).paddingTop"
        ),after.contentPadding);

        console.log('PASS: Compact styling restored with menu closed');



        await signInAs('management');

        const management=await evaluate(`(() => {
            const visible=el=>el.getClientRects().length>0;
            const bar=document.querySelector('.topbar');

            return {
                display:getComputedStyle(bar).display,
                meta:getComputedStyle(document.querySelector(
                    '.studio-toolbar-meta'
                )).display,
                controls:getComputedStyle(document.querySelector(
                    '.studio-toolbar-controls'
                )).display,
                studio:document.body.classList.contains(
                    'studio-display'
                ),
                buttons:[...bar.querySelectorAll('.btn')]
                    .filter(visible)
                    .map(x=>x.textContent.trim()),
                statusVisible:visible(document.querySelector(
                    '#save-status'
                )),
                modeVisible:visible(document.querySelector(
                    '#studio-mode-label'
                ))
            };
        })()`);

        console.log('Management',JSON.stringify(management));

        assert.equal(management.display,'flex');
        assert.equal(management.meta,'contents');
        assert.equal(management.controls,'contents');
        assert.equal(management.studio,false);
        assert.equal(management.statusVisible,true);
        assert.equal(management.modeVisible,false);
        assert.deepEqual(
            management.buttons,['Refresh','+ New project']
        );

        console.log('PASS: Management toolbar retained');

        assert.equal(await evaluate(
            "document.body.classList.contains('studio-tv')"
        ),false);

        console.log('PASS: Management excluded from TV styling');
        console.log('PASS: Compact TV acceptance');

        assert.equal(errors.length,0,JSON.stringify(errors));

        console.log('PASS: Read-only session retained');
        console.log('PASS: Zero browser runtime exceptions');
        console.log('PASS: Responsive navigation acceptance');
    } finally {
        ws.close();
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
