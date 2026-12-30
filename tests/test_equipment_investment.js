const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const src=fs.readFileSync('static/app.js','utf8');
const start=src.indexOf('function gearCostCents(');
const end=src.indexOf('function equipmentCards()',start);
assert(start>=0&&end>start);

const ctx=vm.createContext({
  state:{equipment:[]},
  equipFilter:'All',
  esc:s=>String(s).replace(/</g,'&lt;')
});

vm.runInContext(src.slice(start,end),ctx);

const cents=ctx.gearCostCents;
const calculate=ctx.gearInvestment;

assert.equal(cents('435.00'),43500);
assert.equal(cents('0'),0);
assert.equal(cents('12.5'),1250);
assert.equal(cents(''),null);
assert.equal(cents(undefined),null);
assert.equal(cents('-10'),null);
assert.equal(cents('1.234'),null);
assert.equal(cents('1e4'),null);
assert.equal(cents('invalid'),null);

const items=[
  {category:'Cameras',purchaseCost:'435.00'},
  {category:'Lenses',purchaseCost:'549.99'},
  {category:'Cameras',purchaseCost:'100.01'},
  {category:'Lighting'},
  {category:'Accessories',purchaseCost:'0.00'}
];

let result=calculate(items);

assert.equal(result.total,108500);
assert.equal(result.count,5);
assert.equal(result.missing,1);
assert.equal(result.priced,4);

assert.equal(
  result.categories.find(x=>x.name==='Cameras').total,
  53501
);

items[0].category='Custom category';
result=calculate(items);

assert.equal(result.total,108500);
assert.equal(
  result.categories.find(x=>x.name==='Custom category').total,
  43500
);

items[0].purchaseCost='500.00';
assert.equal(calculate(items).total,115000);

items.shift();
assert.equal(calculate(items).total,65000);

assert.equal(calculate([]).total,0);

assert.equal(calculate([
  {category:'Test',purchaseCost:'0.10'},
  {category:'Test',purchaseCost:'0.20'}
]).total,30);

ctx.state.equipment=[
  {category:'<script>',purchaseCost:'1.00'}
];

assert(!ctx.gearInvestmentPanel().includes('<script>'));

console.log(
  'PASS equipment investment totals, categories, edits, deletion, missing prices, zero costs, precision and escaping'
);


assert.equal(ctx.gearMatchesPrice({},'missing'),true);
assert.equal(ctx.gearMatchesPrice({},'priced'),false);
assert.equal(ctx.gearMatchesPrice(
  {purchaseCost:'0.00'},'priced'),true);
assert.equal(ctx.gearMatchesPrice(
  {purchaseCost:'435.00'},'missing'),false);
assert.equal(ctx.gearMatchesPrice(
  {purchaseCost:'435.00'},'all'),true);

console.log('PASS equipment recorded, missing and zero-price filters');

// EQ-001 — Equipment lifecycle investment.
const inventory=[
  {id:'camera',purchaseCost:'435.00',category:'Camera'},
  {id:'lens',purchaseCost:'550.00',category:'Lens'},
  {id:'retired',purchaseCost:'450.00',category:'Camera',
    archived:true},
  {id:'unknown',category:'Accessories'},
  {id:'free',purchaseCost:'0.00',category:'Accessories',
    archived:true}
];

const original=JSON.stringify(inventory);
const lifecycle=ctx.gearLifecycleInvestment(inventory);

assert.equal(lifecycle.active.total,98500);
assert.equal(lifecycle.archived.total,45000);
assert.equal(lifecycle.lifetime.total,143500);

console.log('PASS active, archived and lifetime investment');

assert.equal(lifecycle.active.count,3);
assert.equal(lifecycle.archived.count,2);
assert.equal(lifecycle.lifetime.count,5);

console.log('PASS lifecycle inventory counts');

assert.equal(lifecycle.active.missing,1);
assert.equal(lifecycle.lifetime.missing,1);
assert.equal(lifecycle.archived.priced,2);

console.log('PASS missing and zero purchase costs');

assert.equal(ctx.gearMatchesArchive(inventory[0],'active'),true);
assert.equal(ctx.gearMatchesArchive(inventory[2],'active'),false);
assert.equal(ctx.gearMatchesArchive(inventory[2],'archived'),true);
assert.equal(ctx.gearMatchesArchive(inventory[0],'archived'),false);
assert.equal(ctx.gearMatchesArchive(inventory[2],'all'),true);
assert.equal(ctx.gearMatchesArchive(inventory[0],'all'),true);

console.log('PASS active, archived and all filters');

const restored=inventory.map(item=>
  item.id==='retired'?{...item,archived:false}:item
);

assert.equal(
  ctx.gearLifecycleInvestment(restored).active.total,
  143500
);

assert.equal(
  ctx.gearLifecycleInvestment(restored).lifetime.total,
  lifecycle.lifetime.total
);

console.log('PASS restoration preserves lifetime investment');

assert.equal(JSON.stringify(inventory),original);

console.log('PASS original inventory preserved');

const empty=ctx.gearLifecycleInvestment([]);

assert.equal(empty.active.total,0);
assert.equal(empty.archived.total,0);
assert.equal(empty.lifetime.total,0);

console.log('PASS empty inventory');
