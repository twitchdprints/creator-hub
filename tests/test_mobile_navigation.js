const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('static/app.js', 'utf8');
const start = source.indexOf('/* UI-007 — Mobile navigation */');
const end = source.indexOf('function render(){', start);

assert(start >= 0 && end > start);

let mobile = true;
let reduced = false;
let resize;
let scrollBehavior;
let activeOffset = 0;
let scrollLeft = 0;
let wrappers = 0;

function element() {
    return {
        disabled: false,
        attributes: {},
        listeners: {},
        setAttribute(k, v) {
            this.attributes[k] = v;
        },
        addEventListener(k, fn) {
            this.listeners[k] = fn;
        },
        append(...items) {
            this.children = items;
        }
    };
}

const doc = { createElement: element };
const nav = element();

Object.assign(nav, {
    ownerDocument: doc,
    parentNode: {
        insertBefore(shell) {
            wrappers++;
            this.shell = shell;
        }
    },
    clientWidth: 300,
    clientLeft: 0,
    scrollWidth: 1000,
    getBoundingClientRect() {
        return { left: 0, right: this.clientWidth };
    },
    querySelector() {
        return {
            getBoundingClientRect() {
                return {
                    left: activeOffset - nav.scrollLeft,
                    right: activeOffset - nav.scrollLeft + 80
                };
            }
        };
    },
    scrollBy(options) {
        scrollBehavior = options.behavior;
        this.scrollLeft += options.left;
        this.listeners.scroll();
    }
});

Object.defineProperty(nav, 'scrollLeft', {
    get() { return scrollLeft; },
    set(value) {
        scrollLeft = Math.max(
            0, Math.min(value, nav.scrollWidth - nav.clientWidth)
        );
    }
});

const window = {
    matchMedia(query) {
        return {
            get matches() {
                return query.includes('max-width')
                    ? mobile : reduced;
            }
        };
    },
    addEventListener(name, fn) {
        if (name === 'resize') resize = fn;
    }
};

const context = vm.createContext({ window });

vm.runInContext(source.slice(start, end), context);

const sync = context.syncMobileNavigation;

sync(nav, 'dashboard', 0);

const [left, middle, right] = nav.parentNode.shell.children;

assert.equal(middle, nav);
assert.equal(left.disabled, true);
assert.equal(right.disabled, false);
assert.equal(right.attributes['aria-controls'], 'nav');

console.log('PASS initial arrow visibility and accessible labels');

right.listeners.click();
assert(nav.scrollLeft > 0);
assert.equal(left.disabled, false);
assert.equal(scrollBehavior, 'smooth');

nav.scrollLeft = 700;
nav.listeners.scroll();
assert.equal(right.disabled, true);

console.log('PASS arrow scrolling and end-of-list detection');

nav.scrollLeft = 240;
sync(nav, 'dashboard', 240);

assert.equal(nav.scrollLeft, 240);
assert.equal(wrappers, 1);

console.log('PASS refresh preserves scroll position and controls');

activeOffset = 920;
sync(nav, 'settings', 240);

assert.equal(nav.scrollLeft, 700);
assert.equal(right.disabled, true);

console.log('PASS active section automatically revealed');

reduced = true;
left.listeners.click();

assert.equal(scrollBehavior, 'instant');

console.log('PASS reduced-motion preference');

mobile = false;
resize();

assert.equal(left.disabled, true);
assert.equal(right.disabled, true);

mobile = true;
resize();

assert.equal(nav.scrollLeft, 700);

console.log('PASS desktop and mobile transition');
console.log('=== UI-007 FRONTEND TESTS PASSED ===');
