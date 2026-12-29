const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js', 'utf8');
const metadataStart = source.indexOf(
    'function applySavedProjectMetadata('
);
const metadataEnd = source.indexOf(
    'async function update(mutator,', metadataStart
);
assert(metadataStart >= 0 && metadataEnd > metadataStart);
const start = source.indexOf('function reviewSaveCanonical(');
const end = source.indexOf('// UI-003:', start);

assert(start >= 0 && end > start);

const context = vm.createContext({});
vm.runInContext(
    source.slice(metadataStart, metadataEnd),
    context
);
vm.runInContext(source.slice(start,end),context);

const state = {
    projects: [{
        id: 'original-project-id',
        title: 'Unbound Development Video',
        shots: [{
            id: 'original-shot-id',
            text: 'Reviewed hero shot'
        }]
    }],
    ai_chats: [{
        id: 'original-chat-id',
        projectId: 'original-project-id'
    }]
};

const intent = {
    chatId: 'original-chat-id',
    projectId: 'original-project-id'
};

const body = context.reviewSaveRequest(324,state,intent);

const committed = {
    version: 325,
    state
};

const unchanged = {
    version: 324,
    state: {projects:[],ai_chats:[]}
};

const conflict = {
    version: 326,
    state: {projects:[{id:'different-project'}],ai_chats:[]}
};

function response(data,status=200){
    return {
        ok:status>=200&&status<300,
        status,
        json:async()=>data
    };
}

async function main(){
    let requests=[];
    let result;

    // Normal successful save.
    context.fetch=async(url,options)=>{
        requests.push(options);
        assert.equal(options.method,'PUT');
        assert.equal(options.body,body);
        return response({version:325});
    };

    result=await context.reviewSaveTransmit(body);

    assert.equal(result.outcome,'confirmed');
    assert.equal(requests.length,1);

    console.log('PASS normal save acknowledgement');

    // Server commits, but acknowledgement is lost.
    requests=[];

    context.fetch=async(url,options)=>{
        requests.push(options);

        if(options.method==='PUT'){
            throw Error('Connection interrupted');
        }

        return response(committed);
    };

    result=await context.reviewSaveTransmit(body);

    assert.equal(result.outcome,'confirmed');
    assert.equal(requests.length,2);
    assert.equal(requests[1].method,undefined);

    console.log('PASS lost acknowledgement recovered by readback');

    // Explicit recovery of an already committed request.
    requests=[];

    context.fetch=async(url,options)=>{
        requests.push(options);
        return response(committed);
    };

    result=await context.reviewSaveRetry(body);

    assert.equal(result.outcome,'confirmed');
    assert.equal(requests.length,1);
    assert.equal(requests[0].method,undefined);

    console.log('PASS confirmed request never written twice');

    // Explicit retry when the original version is unchanged.
    requests=[];

    context.fetch=async(url,options)=>{
        requests.push(options);

        if(options.method==='PUT'){
            assert.equal(options.body,body);
            return response({version:325});
        }

        return response(unchanged);
    };

    result=await context.reviewSaveRetry(body);

    assert.equal(result.outcome,'confirmed');
    assert.equal(requests.length,2);
    assert.equal(requests[1].body,body);

    console.log('PASS retry preserves original IDs and version');

    // A different workspace must never receive a retry.
    requests=[];

    context.fetch=async(url,options)=>{
        requests.push(options);
        return response(conflict);
    };

    result=await context.reviewSaveRetry(body);

    assert.equal(result.outcome,'conflict');
    assert.equal(requests.length,1);
    assert.equal(requests[0].method,undefined);

    console.log('PASS conflicting workspace blocks retry');

    // Server remains unreachable.
    requests=[];

    context.fetch=async(url,options)=>{
        requests.push(options);
        throw Error('Offline');
    };

    result=await context.reviewSaveRetry(body);

    assert.equal(result.outcome,'unavailable');
    assert.equal(requests.length,1);
    assert.equal(requests[0].method,undefined);

    console.log('PASS offline recovery does not repeat writes');

    // Explicit server rejection.
    requests=[];

    context.fetch=async(url,options)=>{
        requests.push(options);
        return response({
            error:'Workspace version conflict'
        },409);
    };

    result=await context.reviewSaveTransmit(body);

    assert.equal(result.outcome,'rejected');
    assert.equal(result.status,409);
    assert.equal(requests.length,1);

    console.log('PASS explicit rejection distinguished');

    // Original request commits between readback and retry.
    requests=[];

    context.fetch=async(url,options)=>{
        requests.push(options);

        if(requests.length===1){
            return response(unchanged);
        }

        if(requests.length===2){
            assert.equal(options.body,body);

            return response({
                error:'Workspace version conflict'
            },409);
        }

        return response(committed);
    };

    result=await context.reviewSaveRetry(body);

    assert.equal(result.outcome,'confirmed');
    assert.equal(requests.length,3);

    console.log('PASS concurrent original commit recovered');

    console.log('=== SAFE RETRY TESTS PASSED ===');
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
