'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync('static/theme.js', 'utf8');
function fixture(stored, dark, blocked=false) {
  const media = {matches:dark, addEventListener(_, f){this.change=f;}};
  const select = {value:''}, status = {textContent:''}, meta = {}, icon = {setAttribute(_,v){this.href=v;}};
  const doc = {documentElement:{dataset:{}}, querySelector(q){return q.startsWith('meta')?meta:icon;}, getElementById(id){return id==='unbound-appearance'?select:status;}, addEventListener(_,f){this.change=f;}};
  const window = {matchMedia:()=>media, addEventListener(_,f){this.storage=f;}};
  const localStorage = {getItem(){if(blocked)throw Error('blocked');return stored;},setItem(_,v){if(blocked)throw Error('blocked');stored=v;}};
  vm.runInNewContext(source,{window,document:doc,localStorage});
  return {media,select,status,meta,icon,doc,window,stored:()=>stored, choose:v=>doc.change({target:{id:'unbound-appearance',value:v}}),theme:()=>doc.documentElement.dataset.theme};
}
let f=fixture(null,true);
assert.equal(f.theme(),'dark'); assert.equal(f.select.value,'system');
f.media.matches=false; f.media.change(); assert.equal(f.theme(),'light');
f.choose('dark'); assert.equal(f.stored(),'dark'); assert.equal(f.theme(),'dark');
f.media.change(); assert.equal(f.theme(),'dark');
assert.equal(fixture(f.stored(),false).theme(),'dark');
f.choose('light'); assert.equal(f.icon.href,'/favicon-light.svg'); assert.equal(f.meta.content,'#E8E6EC');
assert.match(f.window.UnboundTheme.settingsPanel(), /value="light" selected/);
f.choose('invalid'); assert.equal(f.theme(),'light');
f.window.storage({key:'unbound.appearance',newValue:'system'}); assert.equal(f.select.value,'system');
f=fixture('invalid',false); assert.equal(f.theme(),'light');
f=fixture(null,true,true); f.choose('light'); assert.equal(f.theme(),'light'); assert.match(f.status.textContent,/session/);
console.log('PASS theme selection, system changes, persistence, invalid values, cross-tab sync, blocked storage, favicon and metadata');


// Dim mode and backward-compatible appearance preferences.
f = fixture(null, true);
assert.equal(f.meta.content, '#202126');

f.choose('dim');
assert.equal(f.theme(), 'dim');
assert.equal(f.stored(), 'dim');
assert.equal(f.meta.content, '#393840');
assert.equal(f.icon.href, '/favicon.svg');
assert.match(
    f.window.UnboundTheme.settingsPanel(),
    /value="dim" selected/
);

f.media.matches = false;
f.media.change();
assert.equal(f.theme(), 'dim');

assert.equal(fixture('dim', false).theme(), 'dim');
assert.equal(fixture('dim', true).theme(), 'dim');
assert.equal(fixture('light', true).theme(), 'light');
assert.equal(fixture('dark', false).theme(), 'dark');

f.choose('system');
assert.equal(f.theme(), 'light');

f.media.matches = true;
f.media.change();
assert.equal(f.theme(), 'dark');

f.window.storage({
    key:'unbound.appearance',
    newValue:'dim'
});
assert.equal(f.theme(), 'dim');

f = fixture(null, true, true);
f.choose('dim');
assert.equal(f.theme(), 'dim');
assert.match(f.status.textContent, /session/);

console.log('PASS Dim mode, legacy preferences, system compatibility, persistence and browser metadata');


// UI-001: Clean active navigation with accessible focus.
{
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');

    const css = fs.readFileSync(
        path.join(__dirname, '../static/style.css'),
        'utf8'
    );

    const rules = [...css.matchAll(
        /#nav \.nav-item\.active,\s*#nav \.nav-item\[aria-current="page"\]\s*\{([^}]+)\}/g
    )];

    assert.equal(rules.length, 2);

    for (const rule of rules) {
        assert.match(rule[1], /box-shadow:\s*none;/);
    }

    assert.match(rules[0][1], /background:\s*#66517f;/);
    assert.match(rules[0][1], /color:\s*#ffffff;/);

    const focus = css.match(
        /#nav \.nav-item:focus-visible\s*\{([^}]+)\}/
    );

    assert.ok(focus);
    assert.match(
        focus[1],
        /outline:\s*2px solid var\(--accent\);/
    );

    assert.doesNotMatch(
        css,
        /box-shadow:\s*inset (3px 0|0 -3px) 0 #d9c9ff/
    );

    console.log(
        'PASS UI-001 clean navigation and accessible focus'
    );
}
