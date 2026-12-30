// EQ-001: archived equipment category protection.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const src=fs.readFileSync('static/v21.js','utf8');
const start=src.indexOf('function gearCategoryArchiveLocked(');
const end=src.indexOf('function categoriesModal()',start);

assert(start>=0&&end>start);

const ctx=vm.createContext({
    state:{
        equipment:[
            {category:'Camera'},
            {category:'Lens',archived:true},
            {category:'Lens'},
            {category:'Audio',archived:false}
        ]
    }
});

vm.runInContext(src.slice(start,end),ctx);

assert.equal(ctx.gearCategoryArchiveLocked('Lens'),true);
console.log('PASS archived and shared category protected');

assert.equal(ctx.gearCategoryArchiveLocked('Camera'),false);
console.log('PASS legacy active category editable');

assert.equal(ctx.gearCategoryArchiveLocked('Audio'),false);
console.log('PASS explicitly active category editable');

assert.equal(ctx.gearCategoryArchiveLocked('Lighting'),false);
console.log('PASS unused category editable');

ctx.state.equipment[1].archived=false;

assert.equal(ctx.gearCategoryArchiveLocked('Lens'),false);
console.log('PASS restored equipment releases category protection');

ctx.state.equipment=[];

assert.equal(ctx.gearCategoryArchiveLocked('Lens'),false);
console.log('PASS empty inventory');

console.log('=== EQ-001 CATEGORY REGRESSION PASSED ===');
