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

function fixture({
    projects = [],
    linked = '',
    chat = null,
    unsaved = false,
    manual = false,
    plan = false,
    kind = 'shots',
    confirmed = true,
    saveOK = true,
    tasks = Array.from({length: 7}, (_, i) => ({
        text: 'Reviewed shot ' + (i + 1)
    }))
} = {}) {
    let save;
    let markup;
    let writes = 0;
    let sequence = 0;
    let sentAssociation = null;

    const navigation = [];
    const notices = [];

    const rows = tasks.map(task => ({
        task,
        querySelector: () => ({checked: true})
    }));

    const fields = {
        '#ai-ap-project': {
            value: linked,
            addEventListener(event, callback) {
                const previous = this[event];
                this[event] = () => {
                    if(previous) previous();
                    callback();
                };
            }
        },
        '#ai-associate-chat': {
            checked: false,
            disabled: true
        },
        '#ai-ap-new-project': {
            hidden: true,
            disabled: true
        },
        '#ai-ap-kind': {value: kind},
        '#ai-ap-source': {value: 'Reviewed tasks'},
        '#ai-ap-manual': {checked: false},
        '#ai-ap-count': {},
        '#ai-ap-all': {},
        '#ai-ap-none': {},
        '#ai-ap-rebuild': {},
        '#ai-ap-items': {
            querySelectorAll(selector) {
                return selector === '.ai-ap-row'
                    ? rows
                    : [];
            },
            addEventListener() {}
        }
    };

    fields['#modal-fields [name=destination]'] =
        fields['#ai-ap-project'];

    const context = vm.createContext({
        state: {
            projects: JSON.parse(JSON.stringify(projects)),
            ai_chats: chat
                ? [JSON.parse(JSON.stringify(chat))]
                : [],
            events: []
        },
        aiProjectScope: linked,
        ai32Id: chat?.id || '',
        ai32Unsaved: unsaved,
        aiProjectOpen: false,
        ai32Current: () => context.state.ai_chats.find(
            c => c.id === context.ai32Id
        ),
        ai32Turns: c => JSON.parse(c?.turns || '[]'),
        ai32Sync: () => {},
        aiProjectSwitch: id => {
            context.aiProjectScope = id;
            // Simulate the ordinary newest-chat selection.
            context.ai32Id = 'different-conversation';
            return true;
        },
        aiProjectRemember: () => {},
        render: () => {},
        aiLast: 'Reviewed tasks',
        aiBusy: false,
        ai32Incomplete: () => false,
        esc: String,
        field: () => '',
        selectField: () => '',
        types: ['YouTube video'],
        productionTypes: ['Photography', 'Videography', 'Hybrid'],
        ai33Date: date => /^\d{4}-\d{2}-\d{2}$/.test(date),
        ai35ApprovalRows: () => [],
        ai36ProjectMetadata: () => ({
            productionType: '',
            format: '',
            date: '',
            issues: []
        }),
        ai36PlanDraft: () => ({
            title: '',
            description: '',
            shots: [],
            checks: [],
            events: [],
            diagnostics: [],
            issues: [],
            equipmentNotes: []
        }),
        ai36DiagnosticMarkup: () => '',
        ai35Marked: () => [],
        ai33Block: () => [],
        ai31Candidates: () => [],
        ai35Order: 'Shot description',
        ai33Lines: value => (value || '').split('\n')
            .filter(Boolean),
        ai33Shot: text => ({text}),
        ai33Event: () => {
            throw Error('Unexpected calendar event in empty-calendar fixture');
        },
        ai35Row: () => '',
        ai35ReadRow: row => row.task,
        $: selector => fields[selector] || null,
        toast: message => notices.push(message),
        confirm: () => confirmed,
        uid: () => 'generated-' + (++sequence),
        go: route => navigation.push(route),
        openModal: (title, html, callback) => {
            markup = html;
            save = callback;
        },
        update: async (
            mutator, message, archiveAction, association
        ) => {
            writes++;
            sentAssociation = association || null;
            const next = JSON.parse(
                JSON.stringify(context.state)
            );
            mutator(next);
            if (!saveOK) return false;
            context.state = next;
            return true;
        }
    });

    vm.runInContext(
        section(
            'function aiProjectApprovalScope(',
            "document.addEventListener('input'"
        ),
        context
    );

    if(plan){
        vm.runInContext(
            section(
                'function ai33Draft(',
                'function ai33ShotDetails('
            ),
            context
        );
        if(manual)context.ai33Draft('');
        else context.ai33Draft();
    }else{
        if(manual)context.aiApproval('');
        else context.aiApproval();
    }

    return {
        context,
        fields,
        notices,
        navigation,
        markup,
        writes: () => writes,
        association: () => sentAssociation,
        save: data => save(data)
    };
}

const stitch = {
    id: 'stitch-fix',
    title: 'Stitch Fix Unboxing',
    shots: [],
    checklist: []
};

const archived = {
    ...stitch,
    id: 'archived',
    archived: true
};

const form = {
    project: 'new',
    title: 'Unbound Development Video',
    type: 'YouTube video',
    productionType: 'Videography',
    date: '',
    description: 'Reviewed production',
    kind: 'shots'
};

async function main() {
    // WF-002: Both import paths preserve creator classification.
    for (const plan of [false, true]) {
        for (const productionType of [
            'Photography', 'Videography', 'Hybrid'
        ]) {
            const f = fixture({plan});

            const data = {
                ...form,
                productionType,
                destination: 'new',
                shots: 'Reviewed hero shot',
                checklist: '',
                events: ''
            };

            assert.equal(
                await f.save(data), true,
                f.notices.join(' | ')
            );

            assert.equal(f.writes(), 1);

            assert.equal(
                f.context.state.projects[0].productionType,
                productionType
            );

            assert.equal(
                f.context.state.projects[0].type,
                form.type
            );
        }
    }

    console.log('PASS WF-002 all classifications saved by both import paths');

    // Invalid classifications must not create projects.
    for (const plan of [false, true]) {
        for (const productionType of [
            undefined, '', null, 'Invalid', true
        ]) {
            const f = fixture({plan});

            assert.equal(await f.save({
                ...form,
                productionType,
                destination: 'new',
                shots: 'Reviewed hero shot',
                checklist: '',
                events: ''
            }), false);

            assert.equal(f.writes(), 0);
            assert.equal(f.context.state.projects.length, 0);
        }
    }

    console.log('PASS WF-002 invalid import classifications rejected');

    // Importing into existing projects cannot reclassify them.
    for (const plan of [false, true]) {
        for (const existingType of [
            undefined, 'Photography', 'Hybrid'
        ]) {
            const existing = {
                ...stitch,
                shots: [],
                checklist: []
            };

            if (existingType !== undefined) {
                existing.productionType = existingType;
            }

            const f = fixture({
                projects: [existing],
                plan
            });

            assert.equal(await f.save({
                ...form,
                project: existing.id,
                destination: existing.id,
                productionType: 'Videography',
                shots: 'Reviewed hero shot',
                checklist: '',
                events: ''
            }), true, f.notices.join(' | '));

            const saved = f.context.state.projects[0];

            assert.equal(saved.productionType, existingType);

            assert.equal(
                Object.hasOwn(saved, 'productionType'),
                existingType !== undefined
            );

            assert.ok(saved.shots.length > 0);
            assert.equal(f.context.state.projects.length, 1);
        }
    }

    console.log('PASS WF-002 existing and legacy classifications preserved');

    // Original failure scenario.
    let f = fixture({projects: [stitch]});

    assert(f.markup.includes('value="new"'));

    const destination = f.fields['#ai-ap-project'];
    const details = f.fields['#ai-ap-new-project'];

    assert(details.hidden && details.disabled);

    destination.value = 'new';
    destination.change();

    assert(!details.hidden && !details.disabled);

    destination.value = 'stitch-fix';
    destination.change();

    assert(details.hidden && details.disabled);

    assert.equal(await f.save(form), true);

    let projects = f.context.state.projects;
    assert.equal(projects.length, 2);
    assert.equal(f.writes(), 1);
    assert.equal(projects[0].shots.length, 0);
    assert.equal(projects[1].shots.length, 7);
    assert.equal(projects[1].title, form.title);
    assert.equal(projects[1].status, 'Planning');
    assert.equal(projects[1].checklist.length, 0);

    assert.equal(
        f.navigation[0],
        'project/' + projects[1].id
    );

    console.log('PASS seven shots saved to new project');
    console.log('PASS existing Stitch Fix project unchanged');
    console.log('PASS new project field visibility');

    // Empty workspace.
    f = fixture();

    assert.equal(await f.save(form), true);
    assert.equal(f.context.state.projects.length, 1);

    console.log('PASS project creation in empty workspace');

    // Checklist creation.
    f = fixture({kind: 'checklist'});

    assert.equal(
        await f.save({...form, kind: 'checklist'}),
        true
    );

    assert.equal(f.context.state.projects[0].shots.length, 0);
    assert.equal(f.context.state.projects[0].checklist.length, 7);

    console.log('PASS checklist-based project creation');

    // Missing destination and invalid project details.
    for (const invalid of [
        {...form, project: ''},
        {...form, title: ''},
        {...form, type: 'Invalid'},
        {...form, kind: 'Invalid'},
        {...form, project: 'archived'}
    ]) {
        f = fixture({projects: [archived]});

        assert.equal(await f.save(invalid), false);
        assert.equal(f.writes(), 0);
    }

    console.log('PASS invalid destinations and fields rejected');

    // Cancellation.
    f = fixture({confirmed: false});

    assert.equal(await f.save(form), false);
    assert.equal(f.writes(), 0);
    assert.equal(f.context.state.projects.length, 0);

    console.log('PASS cancelled creation leaves no project');

    // Failed save.
    f = fixture({saveOK: false});

    assert.equal(await f.save(form), false);
    assert.equal(f.context.state.projects.length, 0);
    assert.equal(f.navigation.length, 0);

    console.log('PASS failed save creates no local project');

    // Duplicate task prevention.
    f = fixture({
        tasks: [
            {text: 'Hero shot'},
            {text: 'Hero shot'},
            {text: 'Detail shot'}
        ]
    });

    assert.equal(await f.save(form), true);
    assert.equal(f.context.state.projects[0].shots.length, 2);

    console.log('PASS duplicate tasks skipped');

    // Linked conversations cannot create unrelated projects.
    f = fixture({
        projects: [stitch],
        linked: 'stitch-fix'
    });

    assert.equal(await f.save(form), false);
    assert.equal(f.writes(), 0);

    console.log('PASS linked project isolation');

    console.log('=== WF-001C CREATION TESTS PASSED ===');

    const chat = {
        id: 'general-chat',
        title: 'Unbound production planning',
        projectId: '',
        updated: '2030-01-01T12:00:00Z',
        turns: JSON.stringify([{
            question: 'Plan a video',
            answer: 'Reviewed tasks',
            mode: 'shots',
            date: '2030-01-01T12:00:00Z'
        }])
    };

    // Explicit consent, atomic creation and exact chat selection.
    f = fixture({projects: [stitch], chat});

    assert(f.markup.includes('name="associate"'));
    assert(!f.fields['#ai-associate-chat'].checked);

    assert.equal(
        await f.save({...form, associate: 'yes'}),
        true
    );

    let savedProject = f.context.state.projects[1];
    let savedChat = f.context.state.ai_chats[0];

    assert.equal(f.writes(), 1);
    assert.equal(savedProject.shots.length, 7);
    assert.equal(savedChat.projectId, savedProject.id);
    assert.equal(savedChat.turns, chat.turns);
    assert.equal(f.association().chatId, chat.id);
    assert.equal(f.association().projectId, savedProject.id);
    assert.equal(f.context.ai32Id, chat.id);
    assert.equal(f.context.aiProjectOpen, true);

    console.log('PASS atomic task creation and chat association');
    console.log('PASS exact associated conversation selected');

    // Association remains optional.
    f = fixture({chat});

    assert.equal(await f.save(form), true);
    assert.equal(f.context.state.ai_chats[0].projectId, '');
    assert.equal(f.association(), null);

    console.log('PASS unchecked association leaves chat General');

    // Existing active project association.
    f = fixture({projects: [stitch], chat});

    assert.equal(await f.save({
        ...form,
        project: 'stitch-fix',
        associate: 'yes'
    }), true);

    assert.equal(f.context.state.projects.length, 1);
    assert.equal(
        f.context.state.ai_chats[0].projectId,
        'stitch-fix'
    );

    console.log('PASS association with existing project');

    // Manual and unsaved content must not offer association.
    for(const options of [
        {chat, manual: true},
        {chat, unsaved: true}
    ]){
        f = fixture(options);
        assert(!f.markup.includes('name="associate"'));

        assert.equal(await f.save({
            ...form,
            associate: 'yes'
        }), false);

        assert.equal(f.writes(), 0);
    }

    console.log('PASS manual and unsaved association rejected');

    // Edited source must not link an unrelated conversation.
    f = fixture({chat});
    f.fields['#ai-ap-source'].value = 'Unrelated pasted text';

    assert.equal(await f.save({
        ...form,
        associate: 'yes'
    }), false);

    assert.equal(f.writes(), 0);

    console.log('PASS changed source association rejected');

    // Restoring source text without rebuilding must not
    // associate rows generated from unrelated content.
    f = fixture({chat});

    f.fields['#ai-ap-source'].value = 'Unrelated source';
    f.fields['#ai-ap-rebuild'].onclick();
    f.fields['#ai-ap-source'].value = 'Reviewed tasks';

    assert.equal(await f.save({
        ...form,
        associate: 'yes'
    }), false);

    assert.equal(f.writes(), 0);

    console.log('PASS rebuilt unrelated source association blocked');

    // Rebuilding from the original source restores eligibility.
    f.fields['#ai-ap-rebuild'].onclick();

    assert.equal(await f.save({
        ...form,
        associate: 'yes'
    }), true);

    console.log('PASS original source rebuild restores eligibility');

    // The saved conversation must still match its snapshot.
    f = fixture({chat});
    f.context.state.ai_chats[0].title = 'Changed title';

    assert.equal(await f.save({
        ...form,
        associate: 'yes'
    }), false);

    assert.equal(f.writes(), 0);

    console.log('PASS changed conversation rejected');

    // Failed save leaves both project and chat unchanged.
    f = fixture({chat, saveOK: false});

    assert.equal(await f.save({
        ...form,
        associate: 'yes'
    }), false);

    assert.equal(f.context.state.projects.length, 0);
    assert.equal(f.context.state.ai_chats[0].projectId, '');
    assert.equal(f.navigation.length, 0);

    console.log('PASS failed association save preserves local state');

    // Production plan review.
    const planForm = {
        ...form,
        destination: 'new',
        shots: 'Reviewed hero shot',
        checklist: 'Check camera battery',
        events: '',
        associate: 'yes'
    };

    f = fixture({chat, plan: true});

    assert(f.markup.includes('name="associate"'));
    assert.equal(
        await f.save(planForm),
        true,
        'Production plan save failed: '+f.notices.join(' | ')
    );

    savedProject = f.context.state.projects[0];

    assert.equal(savedProject.shots.length, 1);
    assert.equal(savedProject.checklist.length, 1);
    assert.equal(
        f.context.state.ai_chats[0].projectId,
        savedProject.id
    );
    assert.equal(f.writes(), 1);
    assert.equal(f.context.ai32Id, chat.id);

    console.log('PASS production plan association');

    // Calendar-only destination cannot associate a chat.
    f = fixture({chat, plan: true});

    f.fields['#ai-ap-project'].value = 'new';
    f.fields['#ai-ap-project'].change();

    assert(!f.fields['#ai-associate-chat'].disabled);

    f.fields['#ai-associate-chat'].checked = true;
    f.fields['#ai-ap-project'].value = 'calendar';
    f.fields['#ai-ap-project'].change();

    assert(f.fields['#ai-associate-chat'].disabled);
    assert(!f.fields['#ai-associate-chat'].checked);

    assert.equal(await f.save({
        ...planForm,
        destination: 'calendar'
    }), false);

    assert.equal(f.writes(), 0);

    console.log('PASS calendar-only association prevented');

    console.log('=== WF-001D ASSOCIATION UI TESTS PASSED ===');
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
