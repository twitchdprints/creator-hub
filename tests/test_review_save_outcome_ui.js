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
vm.runInContext(source.slice(start, end), context);

const attempt = {
    version: 324,
    state: {
        projects: [{
            id: 'new-project',
            title: 'Unbound Development Video',
            shots: [{id: 'shot-1', text: 'Hero shot'}]
        }],
        ai_chats: [{
            id: 'general-chat',
            projectId: 'new-project'
        }]
    }
};

const clone = value => JSON.parse(JSON.stringify(value));
const outcome = context.reviewSaveOutcome;

async function main() {
    let current = {
        version: 325,
        state: clone(attempt.state)
    };

    assert.equal(outcome(attempt,current),'confirmed');

    console.log('PASS committed save detected');

    current.state = {
        ai_chats: clone(attempt.state.ai_chats),
        projects: clone(attempt.state.projects)
    };

    assert.equal(outcome(attempt,current),'confirmed');

    console.log('PASS JSON property order independence');

    current.version = 324;

    assert.equal(outcome(attempt,current),'unconfirmed');

    console.log('PASS unchanged version is not proof of success');

    current.version = 325;
    current.state.projects[0].title = 'Different project';

    assert.equal(outcome(attempt,current),'conflict');

    console.log('PASS changed workspace detected');

    current.state = clone(attempt.state);
    current.state.ai_chats[0].projectId = '';

    assert.equal(outcome(attempt,current),'conflict');

    console.log('PASS incomplete association not confirmed');

    current.state = clone(attempt.state);
    current.state.projects[0].shots = [];

    assert.equal(outcome(attempt,current),'conflict');

    console.log('PASS missing reviewed shots not confirmed');

    assert.equal(outcome(attempt,null),'unavailable');

    assert.equal(
        outcome(attempt,{version:323,state:{}}),
        'unavailable'
    );

    console.log('PASS invalid readback rejected');

    let requests = 0;

    context.fetch = async (url,options) => {
        requests++;
        assert.equal(url,'/api/state');
        assert.equal(options.cache,'no-store');
        assert.equal(options.method,undefined);

        return {
            ok:true,
            json:async()=>({
                version:325,
                state:clone(attempt.state)
            })
        };
    };

    let result = await context.reviewSaveReadback(attempt);

    assert.equal(result.outcome,'confirmed');
    assert.equal(requests,1);

    console.log('PASS read-only save verification');

    context.fetch = async () => {
        throw Error('Network unavailable');
    };

    result = await context.reviewSaveReadback(attempt);

    assert.equal(result.outcome,'unavailable');

    console.log('PASS network interruption handled');

    context.fetch = async () => ({ok:false,status:401});

    result = await context.reviewSaveReadback(attempt);

    assert.equal(result.outcome,'unavailable');

    console.log('PASS expired authentication handled');

    console.log('=== SAVE OUTCOME TESTS PASSED ===');
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});
