const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const src = fs.readFileSync('static/app.js', 'utf8');
const yt = fs.readFileSync('static/v21.js', 'utf8');

const start = src.indexOf('function overviewPreset()');
const end = src.indexOf('function go(r)', start);

assert(start >= 0 && end > start);

const handlers = [];

const ctx = vm.createContext({
    location: {hash: '#projects/production'},
    filter: 'All',
    search: 'stale search',
    equipFilter: 'Cameras',
    equipSearch: 'old equipment search',
    window: {
        addEventListener(event, fn) {
            if (event === 'hashchange') handlers.push(fn);
        }
    }
});

vm.runInContext(src.slice(start, end), ctx);

const route = () => vm.runInContext('route()', ctx);

function navigate(hash) {
    ctx.location.hash = hash;
    handlers.forEach(fn => fn());
}

// Direct navigation on initial page load.
assert.equal(route(), 'projects');
assert.equal(ctx.filter, 'In production');
assert.equal(ctx.search, '');

assert.equal(handlers.length, 1);

// Project card navigation and stale search reset.
for (const [hash, expected] of [
    ['#projects/all', 'All'],
    ['#projects/production', 'In production'],
    ['#projects/published', 'Published']
]) {
    ctx.search = 'stale project search';
    navigate(hash);
    assert.equal(route(), 'projects');
    assert.equal(ctx.filter, expected);
    assert.equal(ctx.search, '');
}

// Equipment navigation resets filters.
ctx.equipFilter = 'Cameras';
ctx.equipSearch = 'old search';

navigate('#equipment/all');

assert.equal(route(), 'equipment');
assert.equal(ctx.equipFilter, 'All');
assert.equal(ctx.equipSearch, '');

// Ordinary navigation remains available.
for (const page of [
    'dashboard', 'projects', 'equipment',
    'calendar', 'analytics', 'settings', 'ai'
]) {
    navigate('#' + page);
    assert.equal(route(), page);
}

// Project detail navigation remains intact.
navigate('#project/example-id');
assert.equal(route(), 'project/example-id');

// Simulated history navigation.
navigate('#projects/published');
assert.equal(ctx.filter, 'Published');

navigate('#projects/production');
assert.equal(ctx.filter, 'In production');

navigate('#projects/published');
assert.equal(ctx.filter, 'Published');

// Native links and expected card destinations.
assert.ok(
    src.includes('class="metric overview-link"')
);

assert.ok(
    src.includes('href="#${target}"')
);

for (const target of [
    'projects/all',
    'projects/production',
    'projects/published',
    'equipment/all'
]) {
    assert.ok(src.includes("'" + target + "'"));
}

// YouTube statistics link to Analytics.
assert.ok(
    yt.includes('class="overview-link" href="#analytics"')
);

console.log(
    'PASS UI-002 Overview navigation, route presets, ' +
    'filter resets, history presets and card links'
);
