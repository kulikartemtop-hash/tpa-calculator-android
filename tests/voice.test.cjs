const assert = require('node:assert/strict');
const { test } = require('node:test');
const { review } = require('../app/src/main/assets/voice.js');
const ctx = {machine:'ТПА 7',part:'Крышка',materials:['ПВХ серый','ПВХ коричневый','АБС','PP']};
const result = (...texts) => review(texts, ctx);
const values = (...texts) => ({...result(...texts).values});

test('one natural command fills only the fields that were dictated', () => {
    const r = result('ТПА семь, деталь Крышка, материал АБС, вес одной детали два с половиной грамма, три коробки по сто двадцать, брак двенадцать');
    assert.equal(r.blocker, '');
    assert.deepEqual({...r.values}, {mat:'АБС',weight:'2.5',boxes:'3',perBox:'120',defect:'12'});
    assert.deepEqual(values('брак ноль'), {defect:'0'});
    assert.deepEqual(values('название детали корпус верхний'), {partName:'корпус верхний'});
});

test('recognizes integer numbers, spoken decimals and safely converts units', () => {
    const commands = [
        ['вес двадцать пять грамм','25'], ['вес 2,5 грамма','2.5'],
        ['вес 0,0025 кг','2.5'], ['вес две тысячи пятьсот миллиграммов','2.5'],
        ['вес пять сотых грамма','0.05'], ['вес ноль целых пять сотых грамма','0.05'],
        ['вес два запятая ноль пять грамма','2.05'], ['масса полтора грамма','1.5'],
        ['вес два с четвертью грамма','2.25'], ['вес 2.50 г','2.5']
    ];
    for (const [command, weight] of commands) assert.deepEqual(values(command), {weight}, command);
    assert.deepEqual(values('партия ранее два миллиона триста тысяч пятнадцать штук'), {batchPrev:'2300015'});
    assert.deepEqual(values('коробок 3 по 120 шт'), {boxes:'3',perBox:'120'});
    assert.deepEqual(values('в коробке 120, коробок 3'), {perBox:'120',boxes:'3'});
});

test('does not silently repair malformed input or assume the units', () => {
    for (const phrase of ['брак минус два','брак -12','брак двадцать тридцать','брак 1,5','брак 1 5',
        'коробок 1,5','минус три коробки по 120','вес 2,5','вес -25 граммов',
        'вес 1.2.3 грамма','вес 0 г','коробок 99999999','вес 2 тонны']) {
        const r = result(phrase);
        assert.equal(Object.keys(r.values).length, 0, phrase);
        assert.ok(Object.keys(r.issues).length || r.blocker, phrase);
    }
});

test('disagreement about a number clears only that field', () => {
    const r = result('брак пятнадцать вес два с половиной грамма', 'брак пятьдесят вес 2,5 грамма');
    assert.equal(r.values.defect, undefined);
    assert.ok(r.issues.defect);
    assert.equal(r.values.weight, '2.5');
    const mixed = result('брак 12 брак 21');
    assert.equal(mixed.values.defect, undefined);
    assert.ok(mixed.issues.defect);
});

test('wrong, unrecognised or ambiguous machine or part cannot silently receive data', () => {
    for (const phrase of ['тпа восемь брак 2','тпа-8 брак 2','TPA8 брак 2','деталь корпус брак 2','ТПА брак 2','пресс девять брак 2'])
        assert.ok(result(phrase).blocker, phrase);
    for (const phrase of ['тпа семь брак 2','на станке семь брак 2','станок тпа семь брак 2','тпа-7 брак 2','ТПА седьмой брак 2','деталь крышка брак 2'])
        assert.equal(result(phrase).blocker, '', phrase);
    assert.ok(result('тпа семь брак 2','тпа восемь брак 2').blocker);
    assert.equal(review(['деталь два брак один'], {...ctx,part:'Деталь 2'}).blocker,'');
    assert.equal(review(['станок пресс пять брак один'], {...ctx,machine:'Пресс 5'}).blocker,'');
});

test('material must match a configured name or a unique standard pronunciation', () => {
    assert.deepEqual(values('материал п в х серый'), {mat:'ПВХ серый'});
    assert.deepEqual(values('материал пэ пэ'), {mat:'PP'});
    assert.deepEqual(values('сырьё ABS'), {mat:'АБС'});
    assert.ok(result('материал ПВХ').issues.mat);
    assert.ok(result('материал полиэтилен').issues.mat);
    assert.ok(review(['материал а б эс'], {...ctx,materials:['ABS','АБС']}).issues.mat);
    assert.deepEqual(values('случайные слова без команды'), {});
});
