const assert = require('node:assert/strict');
const { test } = require('node:test');
const { view } = require('../app/src/main/assets/update-progress.js');
const mb = 1024 * 1024;
test('progress reports real downloaded and total bytes, formatted for Russian display', () => {
    const p = view(JSON.stringify({state:'running',bytes:12.5*mb,total:50*mb}));
    assert.equal(p.percent,25);
    assert.equal(p.amount,'12,5 МБ из 50 МБ');
    assert.equal(p.track,true);
    assert.equal(p.terminal,false);
});
test('unknown or contradictory total does not invent a percentage', () => {
    assert.equal(view({state:'running',bytes:mb,total:-1}).percent,null);
    assert.equal(view({state:'running',bytes:mb,total:-1}).amount,'Скачано 1 МБ');
    assert.equal(view({state:'running',bytes:51*mb,total:50*mb}).percent,null);
    assert.equal(view({state:'queued',bytes:-1,total:0}).amount,'Скачано 0 Б');
});
test('paused transfer keeps known bytes and stops the indeterminate animation', () => {
    const known = view({state:'paused',bytes:2*mb,total:8*mb});
    assert.equal(known.percent,25);
    assert.equal(known.animate,false);
    assert.match(known.note,/автоматически/);
    const unknown = view({state:'paused',bytes:2*mb,total:-1});
    assert.equal(unknown.percent,null);
    assert.equal(unknown.animate,false);
});
test('100 percent means a completed download, not successful installation', () => {
    assert.equal(view({state:'running',bytes:50*mb,total:50*mb}).percent,99);
    assert.equal(view({state:'checking',bytes:50*mb,total:50*mb}).percent,100);
    const install = view({state:'installer',bytes:50*mb,total:50*mb});
    assert.equal(install.percent,100);
    assert.equal(install.terminal,true);
    assert.match(install.note,/Подтвердите установку/);
});
test('permission, errors and idle are distinct and never use a fictitious indicator', () => {
    assert.equal(view({state:'idle'}).hidden,true);
    assert.equal(view({state:'permission'}).terminal,false);
    assert.equal(view({state:'permission_denied'}).terminal,true);
    assert.equal(view({state:'failed',bytes:2*mb,total:8*mb}).track,false);
    assert.equal(view({state:'install_failed'}).percent,null);
    assert.equal(view('not JSON'),null);
    assert.equal(view({state:'constructor'}),null);
});
