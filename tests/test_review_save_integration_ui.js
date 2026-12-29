const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js','utf8');

function section(start,end){
    const a=source.indexOf(start);
    const b=source.indexOf(end,a+start.length);
    assert(a>=0&&b>a);
    return source.slice(a,b);
}

const clone=x=>JSON.parse(JSON.stringify(x));

function fixture(){
    const handlers={};
    const requests=[];
    const notices=[];

    let completed=0;
    let approvals=0;
    let closed=0;
    let refreshed=0;

    const fields={inert:false};
    const button={textContent:'Save',disabled:false};

    const dialog={
        open:true,
        close(){
            this.open=false;
            closed++;
        },
        addEventListener(name,fn){
            handlers[name]=fn;
        }
    };

    const elements={
        '#modal':dialog,
        '#modal-fields':fields,
        '#modal-submit':button,
        '#modal-leading-actions':{
            insertAdjacentHTML(position,html){
                assert(html.includes('review-save-password'));

                elements['#review-save-password']={
                    value:''
                };

                elements['#review-save-auth']={
                    remove(){
                        delete elements['#review-save-auth'];
                        delete elements['#review-save-password'];
                    }
                };
            }
        },
        '#modal-form':{
            addEventListener(name,fn){
                handlers[name]=fn;
            }
        }
    };

    const c=vm.createContext({
        loaded:true,
        saving:false,
        version:324,
        state:{projects:[],ai_chats:[]},
        copy:clone,
        $:id=>elements[id],
        toast:()=>{},
        statusText:()=>{},
        render:()=>{},
        confirm:()=>false,
        load:()=>{refreshed++;},
        ai34ModalMessage:msg=>notices.push(msg),
        overviewRefresh:{
            invalidate(){},
            schedule(){}
        },
        window:{
            addEventListener(name,fn){
                handlers[name]=fn;
            }
        },
        FormData:class{
            constructor(){
                return [['title','Reviewed project']];
            }
        }
    });

    // RC.14: load server-owned modification metadata helpers.
    vm.runInContext(
        section(
            'function applySavedProjectMetadata(',
            'async function update(mutator,'
        ),
        c
    );

    vm.runInContext(
        section(
            'function reviewSaveCanonical(',
            '// UI-003:'
        ),
        c
    );

    // Initialize the actual server-session controller.
    vm.runInContext(
        section(
            'const studioAccess =',
            'async function load(show=false)'
        ),
        c
    );

    vm.runInContext(
        "studioAccess.accept('management')", c
    );

    const start=source.indexOf('async function update(');
    const ending='finally{saving=false;overviewRefresh.schedule();}}';
    const end=source.indexOf(ending,start);

    assert(start>=0&&end>start);

    vm.runInContext(
        source.slice(start,end+ending.length),
        c
    );

    const modalStart=source.indexOf(
        "$('#modal-form').addEventListener('submit'"
    );

    const unloadStart=source.indexOf(
        "window.addEventListener('beforeunload'",
        modalStart
    );

    const modalEnd=source.indexOf('});',unloadStart);

    assert(modalStart>=0&&unloadStart>modalStart);
    assert(modalEnd>unloadStart);

    vm.runInContext(
        source.slice(modalStart,modalEnd+3),
        c
    );

    const complete=()=>{completed++;};

    c.modalSave=async ()=>{
        approvals++;

        const ok=await c.update(s=>{
            s.projects.push({
                id:'project-'+approvals,
                title:'Reviewed project',
                shots:[{id:'original-shot'}]
            });
        },'Saved.',null,null,complete);

        if(ok)complete();

        return ok;
    };

    function network(fn){
        c.fetch=async(url,options)=>{
            requests.push(options);
            return fn(options,url);
        };
    }

    return {
        c,fields,button,dialog,
        password:()=>elements['#review-save-password'],
        requests,notices,handlers,network,
        submit:()=>handlers.submit({
            preventDefault(){},
            target:{}
        }),
        pending:()=>vm.runInContext(
            'reviewSavePending',c
        ),
        completed:()=>completed,
        approvals:()=>approvals,
        closed:()=>closed,
        refreshed:()=>refreshed
    };
}

function response(data,status=200){
    return {
        ok:status>=200&&status<300,
        status,
        json:async()=>(
            data && data.state &&
            !Object.prototype.hasOwnProperty.call(data,'mode')
                ? {...data,mode:'management'}
                : data
        )
    };
}

async function main(){
    // Restricted sessions must not enter the save workflow.
    const restricted=fixture();

    vm.runInContext(
        "studioAccess.reset(); studioAccess.accept('display');",
        restricted.c
    );

    let mutated=false;

    restricted.network(()=>{
        throw Error('Unexpected restricted request');
    });

    const allowed=await restricted.c.update(s=>{
        mutated=true;
    });

    assert.equal(allowed,false);
    assert.equal(mutated,false);
    assert.equal(restricted.requests.length,0);
    assert.equal(restricted.pending(),null);
    assert.equal(restricted.c.state.projects.length,0);

    console.log('PASS display session cannot initiate save');

    let f=fixture();

    // Initial write and verification both fail.
    f.network(()=>{
        throw Error('Simulated offline');
    });

    await f.submit();

    assert(f.pending());
    assert(f.dialog.open);
    assert(f.fields.inert);
    assert.equal(f.button.textContent,'Verify / retry save');
    assert.equal(f.c.state.projects.length,0);
    assert.equal(f.completed(),0);

    const original=f.pending().body;

    console.log('PASS unresolved save retains review and original request');

    // Unrelated writes must not proceed.
    assert.equal(
        await f.c.update(()=>{}),
        false
    );

    assert.equal(f.requests.length,2);

    console.log('PASS unrelated workspace writes blocked');

    // Cancel and browser reload protection.
    f.c.reviewSaveClose();

    assert(f.pending());
    assert(f.dialog.open);

    let prevented=false;

    f.handlers.beforeunload({
        preventDefault(){prevented=true;}
    });

    assert(prevented);

    console.log('PASS unresolved close and reload protection');

    // Reconnect and explicitly retry.
    f.network(options=>{
        if(options.method==='PUT'){
            assert.equal(options.body,original);
            return response({version:325});
        }

        return response({
            version:324,
            state:{projects:[],ai_chats:[]}
        });
    });

    await f.submit();

    assert.equal(f.approvals(),1);
    assert.equal(f.completed(),1);
    assert.equal(f.closed(),1);
    assert.equal(f.pending(),null);
    assert.equal(f.fields.inert,false);
    assert.equal(f.button.textContent,'Save');
    assert.equal(f.c.version,325);
    assert.equal(f.c.state.projects.length,1);
    assert.equal(f.c.state.projects[0].id,'project-1');

    console.log('PASS explicit recovery saves original project exactly once');

    // Commit succeeds but acknowledgement disappears.
    f=fixture();

    let committed;

    f.network(options=>{
        if(options.method==='PUT'){
            const body=JSON.parse(options.body);

            committed={
                version:325,
                state:body.state
            };

            throw Error('Acknowledgement lost');
        }

        return response(committed);
    });

    await f.submit();

    assert.equal(f.pending(),null);
    assert.equal(f.completed(),1);
    assert.equal(f.closed(),1);
    assert.equal(f.requests.length,2);

    console.log('PASS lost acknowledgement completes original review');

    // A competing workspace revision blocks retries.
    f=fixture();

    f.network(()=>{
        throw Error('Offline');
    });

    await f.submit();

    f.network(options=>{
        assert.equal(options.method,undefined);

        return response({
            version:326,
            state:{
                projects:[{id:'another-project'}],
                ai_chats:[]
            }
        });
    });

    await f.submit();

    assert(f.pending());
    assert(f.dialog.open);
    assert(f.fields.inert);
    assert.equal(f.approvals(),1);
    assert.equal(f.completed(),0);
    assert.equal(f.requests.length,3);

    console.log('PASS workspace conflict blocks duplicate creation');

    // Explicit server rejection unlocks the review.
    f=fixture();

    f.network(()=>response({
        error:'Workspace version conflict'
    },409));

    await f.submit();

    assert.equal(f.pending(),null);
    assert.equal(f.fields.inert,false);
    assert(f.dialog.open);
    assert.equal(f.completed(),0);
    assert.equal(f.c.state.projects.length,0);

    console.log('PASS rejected save leaves review editable');

    // Closing while offline must not discard the request.
    f=fixture();

    f.network(()=>{
        throw Error('Offline');
    });

    await f.submit();

    const retained=f.pending().body;
    f.c.confirm=()=>true;

    await f.c.reviewSaveClose();

    assert(f.dialog.open);
    assert(f.pending());
    assert.equal(f.pending().body,retained);
    assert.equal(f.closed(),0);
    assert.equal(f.requests.length,3);
    assert.equal(f.requests[2].method,undefined);

    console.log('PASS offline closure preserves pending request');

    // Closing discovers that the original save committed.
    f.network(options=>{
        assert.equal(options.method,undefined);

        return response({
            version:325,
            state:JSON.parse(retained).state
        });
    });

    await f.c.reviewSaveClose();

    assert.equal(f.pending(),null);
    assert.equal(f.completed(),1);
    assert.equal(f.closed(),1);
    assert.equal(f.c.state.projects[0].id,'project-1');

    console.log('PASS closure verifies committed save without another write');

    // Conflicting review requires explicit abandonment.
    f=fixture();

    f.network(()=>{
        throw Error('Offline');
    });

    await f.submit();

    f.network(options=>{
        assert.equal(options.method,undefined);

        return response({
            version:326,
            state:{
                projects:[{id:'latest-project'}],
                ai_chats:[]
            }
        });
    });

    let confirmations=0;
    f.c.confirm=()=>++confirmations===1;

    await f.c.reviewSaveClose();

    assert(f.pending());
    assert(f.dialog.open);
    assert.equal(f.completed(),0);

    console.log('PASS declined conflict abandonment retains review');

    f.c.confirm=()=>true;

    await f.c.reviewSaveClose();

    assert.equal(f.pending(),null);
    assert.equal(f.closed(),1);
    assert.equal(f.completed(),0);
    assert.equal(f.c.version,326);
    assert.equal(f.c.state.projects[0].id,'latest-project');

    console.log('PASS explicit conflict abandonment loads verified workspace');

    // Initial save encounters an expired session.
    f=fixture();

    f.network(()=>response({
        error:'Sign in first.'
    },401));

    await f.submit();

    assert(f.pending());
    assert(f.pending().authRequired);
    assert(f.password());
    assert(f.fields.inert);
    assert.equal(
        f.button.textContent,
        'Sign in / retry save'
    );

    const authBody=f.pending().body;

    console.log('PASS expired session preserves original review');

    // Empty password must not send another request.
    const beforeEmpty=f.requests.length;

    await f.submit();

    assert.equal(f.requests.length,beforeEmpty);
    assert(f.pending());
    assert(f.dialog.open);

    console.log('PASS empty password rejected locally');

    // Incorrect password must not trigger another write.
    f.password().value='test-incorrect-password';

    f.network((options,url)=>{
        assert.equal(url,'/api/login');
        assert.equal(options.method,'POST');

        return response({error:'Invalid password'},401);
    });

    await f.submit();

    assert(f.pending());
    assert(f.pending().authRequired);
    assert.equal(f.pending().body,authBody);
    assert.equal(f.password().value,'');
    assert.equal(f.completed(),0);

    console.log('PASS incorrect password preserves pending request');

    // Successful authentication followed by a safe retry.
    f.password().value='test-correct-password';

    const authRequests=[];

    f.network((options,url)=>{
        authRequests.push([url,options.method]);

        if(url==='/api/login'){
            assert.equal(
                JSON.parse(options.body).mode,
                'management'
            );
            return response({
                ok:true,
                mode:'management'
            });
        }

        if(options.method==='PUT'){
            assert.equal(options.body,authBody);
            assert(!options.body.includes('test-correct-password'));

            return response({version:325});
        }

        return response({
            version:324,
            state:{projects:[],ai_chats:[]}
        });
    });

    await f.submit();

    assert.deepEqual(authRequests,[
        ['/api/login','POST'],
        ['/api/state',undefined],
        ['/api/state','PUT']
    ]);

    assert.equal(f.pending(),null);
    assert.equal(f.password(),undefined);
    assert.equal(f.completed(),1);
    assert.equal(f.approvals(),1);
    assert.equal(f.closed(),1);
    assert.equal(f.c.state.projects[0].id,'project-1');

    console.log('PASS authentication verifies before retrying');
    console.log('PASS original IDs preserved after authentication');
    console.log('PASS password controls removed after recovery');

    // Original save committed, acknowledgement was lost,
    // and authentication expired during verification.
    f=fixture();

    let savedWorkspace;

    f.network(options=>{
        if(options.method==='PUT'){
            savedWorkspace={
                version:325,
                state:JSON.parse(options.body).state
            };

            throw Error('Acknowledgement lost');
        }

        return response({error:'Sign in first.'},401);
    });

    await f.submit();

    assert(f.pending());
    assert(f.pending().authRequired);

    f.password().value='test-correct-password';

    const recoveredRequests=[];

    f.network((options,url)=>{
        recoveredRequests.push([url,options.method]);

        if(url==='/api/login'){
            assert.equal(
                JSON.parse(options.body).mode,
                'management'
            );
            return response({
                ok:true,
                mode:'management'
            });
        }

        assert.equal(options.method,undefined);

        return response(savedWorkspace);
    });

    await f.submit();

    assert.deepEqual(recoveredRequests,[
        ['/api/login','POST'],
        ['/api/state',undefined]
    ]);

    assert.equal(f.pending(),null);
    assert.equal(f.completed(),1);
    assert.equal(f.c.state.projects.length,1);

    console.log('PASS committed save recovered after session expiry');
    console.log('PASS authentication recovery prevents duplicate writes');


    // Recovery must reject unexpected login permissions.
    for(const mode of ['display',undefined,'invalid']){
        f=fixture();

        f.network(()=>response({
            error:'Session expired'
        },401));

        await f.submit();

        assert(f.pending());
        assert(f.pending().authRequired);

        const original=f.pending().body;
        const before=f.requests.length;

        f.password().value='test-password';

        f.network((options,url)=>{
            assert.equal(url,'/api/login');

            assert.equal(
                JSON.parse(options.body).mode,
                'management'
            );

            return response({ok:true,mode});
        });

        await f.submit();

        assert.equal(f.requests.length,before+1);
        assert.equal(f.pending().body,original);
        assert.equal(f.pending().authRequired,true);
        assert.equal(f.completed(),0);

        assert.equal(
            vm.runInContext(
                'studioAccess.canWrite()',f.c
            ),
            false
        );
    }

    console.log('PASS unexpected recovery permissions rejected');

    // A session change during readback must prevent replay.
    f=fixture();

    f.network(()=>response({
        error:'Session expired'
    },401));

    await f.submit();

    const originalRecoveryBody=f.pending().body;

    f.password().value='test-password';

    const staleRequests=[];

    f.network((options,url)=>{
        staleRequests.push([url,options.method]);

        if(url==='/api/login'){
            return response({
                ok:true,
                mode:'management'
            });
        }

        assert.equal(options.method,undefined);

        vm.runInContext(
            'studioAccess.requireLogin()',f.c
        );

        return response({
            version:324,
            mode:'management',
            state:{projects:[],ai_chats:[]}
        });
    });

    await f.submit();

    assert.deepEqual(staleRequests,[
        ['/api/login','POST'],
        ['/api/state',undefined]
    ]);

    assert.equal(f.pending().body,originalRecoveryBody);
    assert.equal(f.pending().authRequired,true);
    assert.equal(f.completed(),0);

    console.log('PASS session change prevents recovery replay');

    // Ordinary updates retain the existing save pathway.
    f=fixture();

    f.network(()=>response({version:325}));

    assert.equal(await f.c.update(s=>{
        s.projects.push({id:'ordinary-project'});
    }),true);

    assert.equal(f.pending(),null);
    assert.equal(f.c.state.projects[0].id,'ordinary-project');

    console.log('PASS ordinary save pathway unchanged');

    console.log('=== INTEGRATED RECOVERY TESTS PASSED ===');
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
