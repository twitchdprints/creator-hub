const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/v30.js', 'utf8');

function section(start, end) {
    const a = source.indexOf(start);
    const b = source.indexOf(end, a + start.length);
    assert(a >= 0 && b > a);
    return source.slice(a, b);
}

const storage = new Map();

function fixture({archived = false, blocked = false} = {}) {
    const context = vm.createContext({
        state: {
            projects: [
                {id: 'p1', title: 'Unbound', archived},
                {id: 'p2', title: 'Stitch Fix'}
            ],
            ai_chats: [
                {
                    id: 'associated',
                    projectId: 'p1',
                    updated: '2026-12-23',
                    turns: JSON.stringify([
                        {answer: 'Original reviewed shots'}
                    ])
                },
                {
                    id: 'newer',
                    projectId: 'p1',
                    updated: '2026-12-24',
                    turns: '[]'
                },
                {
                    id: 'unrelated',
                    projectId: 'p2',
                    updated: '2026-12-24',
                    turns: '[]'
                }
            ]
        },
        aiBusy: false,
        ai32Unsaved: false,
        ai32Id: '',
        aiHistory: [],
        aiLast: '',
        ai32Draft: '',
        ai32Search: '',
        aiQuestion: '',
        aiExperiment: '',
        aiNotes: false,
        aiWorkspace: false,
        aiPage: () => 'Assistant',
        toast: () => {},
        render: () => {},
        confirm: () => true,
        sessionStorage: {
            getItem(key) {
                if (blocked) throw Error('Storage blocked');
                return storage.get(key) ?? null;
            },
            setItem(key, value) {
                if (blocked) throw Error('Storage blocked');
                storage.set(key, String(value));
            },
            removeItem(key) {
                if (blocked) throw Error('Storage blocked');
                storage.delete(key);
            }
        }
    });

    vm.runInContext(
        section(
            "let aiProjectScope=",
            "document.addEventListener('click'"
        ),
        context
    );

    vm.runInContext(
        section(
            'function ai32Current(',
            'function ai32Options('
        ),
        context
    );

    return context;
}

function remember(chatId, projectId = 'p1') {
    storage.set('unbound.assistant.open', projectId);
    storage.set(
        'unbound.assistant.selection',
        JSON.stringify({projectId, chatId})
    );
}

function opened(context) {
    return vm.runInContext('aiProjectOpen', context);
}

// Select the older conversation and remember it.
let c = fixture();

assert.equal(c.aiProjectSwitch('p1'), true);
assert.equal(c.ai32Id, 'newer');

c.ai32Id = 'associated';
c.ai32Sync();
c.aiProjectRemember('p1');

// Simulate a fresh browser runtime.
c = fixture();
c.aiProjectRestore('project/p1');

assert.equal(opened(c), true);
assert.equal(c.ai32Id, 'associated');
assert.equal(c.aiLast, 'Original reviewed shots');

console.log('PASS exact older conversation restored');

// Deleted conversation falls back safely.
remember('deleted-chat');

c = fixture();
c.aiProjectRestore('project/p1');

assert.equal(c.ai32Id, 'newer');

console.log('PASS deleted conversation fallback');

// Cross-project conversation selection rejected.
remember('unrelated');

c = fixture();
c.aiProjectRestore('project/p1');

assert.equal(c.ai32Id, 'newer');

console.log('PASS cross-project selection isolation');

// New conversation selection preserved.
remember('');

c = fixture();
c.aiProjectRestore('project/p1');

assert.equal(c.ai32Id, '');

console.log('PASS new conversation selection preserved');

// Archived project assistant remains closed.
remember('associated');

c = fixture({archived: true});
c.aiProjectRestore('project/p1');

assert.equal(opened(c), false);

console.log('PASS archived assistant restoration blocked');

// Closing clears restoration preferences.
c = fixture();
c.aiProjectRemember('');

assert.equal(storage.size, 0);

c = fixture();
c.aiProjectRestore('project/p1');

assert.equal(opened(c), false);

console.log('PASS closed assistant remains closed');

// Browser storage restrictions.
c = fixture({blocked: true});

assert.doesNotThrow(() => c.aiProjectRemember('p1'));
assert.doesNotThrow(() => c.aiProjectRestore('project/p1'));

console.log('PASS blocked browser storage handled safely');

// Compatibility with older saved preferences.
storage.clear();
storage.set('unbound.assistant.open', 'p1');

c = fixture();
c.aiProjectRestore('project/p1');

assert.equal(opened(c), true);
assert.equal(c.ai32Id, 'newer');

console.log('PASS legacy assistant preference compatibility');

// Invalid stored selection.
storage.set('unbound.assistant.selection', '{invalid');

c = fixture();
c.aiProjectRestore('project/p1');

assert.equal(opened(c), true);
assert.equal(c.ai32Id, 'newer');

console.log('PASS malformed preference fallback');

// Main Assistant navigation must clear project scope.
remember('associated');

c = fixture();
c.aiProjectRestore('project/p1');

assert.equal(c.aiProjectRoute('project/p1'), true);
assert.equal(c.ai32Id, 'associated');

assert.equal(c.aiProjectRoute('ai'), true);
assert.equal(vm.runInContext('aiProjectScope', c), '');
assert.equal(opened(c), false);
assert.equal(c.ai32Id, '');
assert.equal(storage.size, 0);

console.log('PASS sidebar navigation returns to General');

// Active requests must retain their original project.
remember('associated');

c = fixture();
c.aiProjectRestore('project/p1');

const routed = [];
c.go = r => routed.push(r);
c.aiBusy = true;

assert.equal(c.aiProjectRoute('ai'), false);
assert.equal(vm.runInContext('aiProjectScope', c), 'p1');
assert.equal(c.ai32Id, 'associated');
assert.equal(opened(c), true);
assert.equal(routed.at(-1), 'project/p1');

console.log('PASS active request navigation protection');

// Declining to discard an unsaved response preserves it.
c.aiBusy = false;
c.ai32Unsaved = true;
c.confirm = () => false;

assert.equal(c.aiProjectRoute('ai'), false);
assert.equal(c.ai32Unsaved, true);
assert.equal(c.ai32Id, 'associated');
assert.equal(routed.at(-1), 'project/p1');

console.log('PASS unsaved response navigation protection');

// Explicit confirmation allows the scope transition.
c.confirm = () => true;

assert.equal(c.aiProjectRoute('ai'), true);
assert.equal(c.ai32Unsaved, false);
assert.equal(vm.runInContext('aiProjectScope', c), '');
assert.equal(opened(c), false);

console.log('PASS confirmed transition to General');

console.log('=== REFRESH PERSISTENCE TESTS PASSED ===');
