const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const html = fs.readFileSync(path.join(__dirname, '../app/src/main/assets/index.html'), 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const hook = "if (document.readyState === 'loading')";
assert.equal(script.split(hook).length, 2);
const scope = { window: {}, document: { readyState: 'loading', addEventListener() {} } };
vm.runInNewContext(script.replace(hook, 'globalThis.calc = { state, ensureRecords, calcSummary, fmtKg, buildReport, appendPart, currentPart, partsFor, loadState }; ' + hook), scope);
const { state, calcSummary, fmtKg, buildReport, ensureRecords, appendPart, currentPart, partsFor, loadState } = scope.calc;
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

test('adding a detail preserves a single-part shift and aggregates by part and material', () => {
    populate({ A: rec({ partName: 'Крышка', perBox: '120', boxes: '3', defect: '12', weight: '2,5', batchPrev: '240' }) });
    const machine = state.records.A;
    assert.equal(appendPart(machine), true);
    assert.equal(currentPart(machine).boxes, '');
    assert.equal(partsFor(machine)[0].boxes, '3');
    Object.assign(currentPart(machine), { partName: 'Корпус', mat: 'АБС', perBox: '10', boxes: '5', defect: '2', weight: '4', batchPrev: '30' });
    const sum = calcSummary();
    assert.equal(sum.machinesWithData, 1);
    assert.equal(sum.activeCount, 1);
    assert.equal(sum.items.length, 2);
    assert.equal(sum.items[0].machineBatchParts, 600);
    assert.equal(sum.items[1].machineBatchParts, 80);
    assert.equal(sum.grandGoodParts, 410);
    assert.equal(sum.grandDefectParts, 14);
    assert.equal(fmtKg(sum.grandRawKg), '1.138');
    assert.equal(fmtKg(sum.materialTotals.PP.rawTotalKg), '0.930');
    assert.equal(fmtKg(sum.materialTotals.АБС.rawTotalKg), '0.208');
    const report = buildReport().text;
    assert.match(report, /A · Крышка \(PP\)/);
    assert.match(report, /A · Корпус \(АБС\)/);
    assert.match(report, /Расход сырья смены: 1\.138 кг/);
});

test('a blank added part is not counted; a different part with invalid data blocks the report totals', () => {
    populate({ A: rec({ perBox: '12', boxes: '3', weight: '2' }) });
    const machine = state.records.A;
    appendPart(machine);
    assert.equal(calcSummary().items.length, 1);
    Object.assign(currentPart(machine), { partName: 'Корпус', defect: '4' });
    machine.selectedPart = 0;
    assert.equal(calcSummary().grandRawKg, null);
    assert.equal(calcSummary().incomplete.join(), 'A · Корпус');
    machine.active = false;
    assert.equal(calcSummary().incomplete.length, 0);
    assert.equal(calcSummary().items.length, 0);
    assert.equal(calcSummary().idleCount, 1);
});

test('current data round-trips independently of selected part', () => {
    populate({ A: rec({ perBox: '25', boxes: '2', weight: '3' }) });
    appendPart(state.records.A);
    Object.assign(currentPart(state.records.A), { mat: 'АБС', defect: '2', weight: '10' });
    const copy = JSON.parse(JSON.stringify(state.records));
    populate(copy);
    assert.equal(state.records.A.selectedPart, 1);
    assert.equal(currentPart(state.records.A).defect, '2');
    assert.equal(fmtKg(calcSummary().grandRawKg), '0.170');
    state.records.A.selectedPart = 999;
    assert.equal(currentPart(state.records.A).boxes, '2');
    assert.equal(fmtKg(calcSummary().grandRawKg), '0.170');
});

test('migration imports multiple original Android parts once, with separate materials', () => {
    scope.window = { localStorage: { getItem() { return null; } }, TpaAndroid: {
        getLegacyState() {
            return JSON.stringify({ data: JSON.stringify([{ enabled: true, parts: [
                { name: 'Старая крышка', material: 'PP', perBox: '2', boxes: '3', weight: '10' },
                { name: 'Старый корпус', material: 'Новый материал', defect: '1', weight: '20' }
            ] }]) });
        }
    }};
    loadState();
    const sum = calcSummary();
    assert.equal(sum.items.length, 2);
    assert.equal(sum.machinesWithData, 1);
    assert.equal(fmtKg(sum.grandRawKg), '0.080');
    assert.match(buildReport().text, /ТПА 1 · Старый корпус/);
    scope.window.localStorage.getItem = () => '{"machines":["A"],"records":{"A":{"active":true,"mat":"PP","boxes":"3","perBox":"2","weight":"1"}}}';
    scope.window.TpaAndroid.getLegacyState = () => { throw Error('Must not reimport'); };
    loadState();
    assert.equal(calcSummary().items.length, 1);
    assert.equal(fmtKg(calcSummary().grandRawKg), '0.006');
});

test('round a true half gram upwards even after summing decimal weights', () => {
    populate({
        A: rec({ perBox: '20', boxes: '3', defect: '3', weight: '2,5' }),
        B: rec({ perBox: '10', boxes: '2', defect: '1', weight: '4' })
    });
    assert.equal(fmtKg(calcSummary().grandRawKg), '0.242');
    assert.equal(fmtKg(0.241499), '0.241');
    assert.equal(fmtKg(0.241501), '0.242');
});
