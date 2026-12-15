const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const html = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/index.html'), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const hook = "if (document.readyState === 'loading')";
assert.equal(script.split(hook).length, 2);
const scope = { document: { readyState: 'loading', addEventListener() {} } };
vm.runInNewContext(script.replace(hook, 'globalThis.calc = { state, ensureRecords, calcSummary, fmtKg, buildReport }; ' + hook), scope);
const { state, calcSummary, fmtKg, buildReport, ensureRecords } = scope.calc;
function populate(machines) {
    state.machines = Object.keys(machines);
    state.records = Object.assign(Object.create(null), machines);
    state.materials = ['PP', 'АБС', 'constructor'];
    ensureRecords();
}
const rec = values => ({ mat: 'PP', active: true, perBox: '', boxes: '', defect: '', weight: '', batchPrev: '', ...values });

test('shift counts and mass, decimals, idle and prior batch are separate', () => {
    populate({
        'ТПА 1': rec({ perBox: 120, boxes: 3, defect: 12, weight: '2,5', batchPrev: 240 }),
        'ТПА 2': rec({ perBox: 50, boxes: 2, defect: 4, weight: '4', mat: 'АБС' }),
        'ТПА 3': rec({ active: false, perBox: 300, boxes: 10, weight: '8' }),
    });
    const sum = calcSummary();
    assert.equal(sum.grandGoodParts, 460);
    assert.equal(sum.grandDefectParts, 16);
    assert.equal(fmtKg(sum.grandGoodKg), '1.300');
    assert.equal(fmtKg(sum.grandDefectKg), '0.046');
    assert.equal(fmtKg(sum.grandRawKg), '1.346');
    assert.equal(sum.items[0].machineBatchParts, 600);
    assert.equal(fmtKg(sum.items[0].machineBatchWeightKg), '1.500');
    assert.match(buildReport().text, /Расход сырья смены: 1\.346 кг/);
});

test('missing piece weight is unknown, not zero; defect-only shift is valid', () => {
    populate({ A: rec({ defect: '4' }) });
    let sum = calcSummary();
    assert.equal(sum.grandRawKg, null);
    assert.equal(sum.grandDefectParts, 4);
    assert.equal(sum.incomplete.join(), 'A');
    state.records.A.weight = '.5';
    sum = calcSummary();
    assert.equal(fmtKg(sum.grandRawKg), '0.002');
    assert.equal(sum.incomplete.length, 0);
});

test('negative, decimal or malformed quantities are never read as another number', () => {
    for (const boxes of ['-12', '1,5', '12xyz', '1e3', '9999999999999999999']) {
        populate({ A: rec({ perBox: '12', boxes, weight: '2' }) });
        const sum = calcSummary();
        assert.equal(sum.grandGoodParts, null, boxes);
        assert.equal(sum.grandRawKg, null, boxes);
        assert.equal(sum.incomplete.join(), 'A', boxes);
    }
    for (const weight of ['1.2.3', 'Infinity', '-1', '1e3']) {
        populate({ A: rec({ perBox: '12', boxes: '1', weight }) });
        assert.equal(calcSummary().grandRawKg, null, weight);
    }
});

test('positive boxes without pieces per box are incomplete, an unused preset is not', () => {
    populate({ A: rec({ boxes: '5', weight: '1' }) });
    assert.equal(calcSummary().grandGoodParts, null);
    assert.equal(calcSummary().incomplete.join(), 'A');
    populate({ A: rec({ perBox: '12', weight: '0,5' }) });
    assert.equal(calcSummary().items.length, 0);
});

test('ordinary names matching inherited JavaScript keys are valid', () => {
    populate({ ['__proto__']: rec({ perBox: 4, boxes: 2, weight: '2', mat: 'constructor' }) });
    const sum = calcSummary();
    assert.equal(sum.items[0].name, '__proto__');
    assert.equal(fmtKg(sum.materialTotals.constructor.rawTotalKg), '0.016');
});

test('incomplete active item makes the affected total unknown; other machine remains correct', () => {
    populate({ A: rec({ perBox: 20, boxes: 5, weight: '2' }), B: rec({ defect: 5, mat: 'АБС' }) });
    const sum = calcSummary();
    assert.equal(fmtKg(sum.materialTotals.PP.rawTotalKg), '0.200');
    assert.equal(sum.materialTotals.АБС.rawTotalKg, null);
    assert.equal(sum.grandRawKg, null);
    assert.equal(sum.grandGoodParts, 100);
    assert.equal(sum.grandDefectParts, 5);
});

test('old records with numeric strings, decimal commas and batch values remain readable', () => {
    const saved = '{"ТПА 1":{"active":true,"mat":"PP","perBox":"005","boxes":"03","defect":"2","weight":"1,25","batchPrev":100}}';
    populate(JSON.parse(saved));
    const sum = calcSummary();
    assert.equal(sum.grandGoodParts, 15);
    assert.equal(fmtKg(sum.grandRawKg), '0.021');
    assert.equal(sum.items[0].machineBatchParts, 115);
});
