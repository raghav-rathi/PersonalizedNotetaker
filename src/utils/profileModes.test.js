const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isTechInterviewProfile, usesTwoPartScreen } = require('./profileModes');

test('only tech interview profiles enable the two-part screen by default', () => {
    for (const profile of ['interview', 'coding', 'lld', 'hld']) {
        assert.equal(isTechInterviewProfile(profile), true, profile);
        assert.equal(usesTwoPartScreen(profile), true, profile);
    }
    for (const profile of ['exam', 'meeting', 'sales', 'presentation', 'negotiation', '', null, undefined]) {
        assert.equal(isTechInterviewProfile(profile), false, String(profile));
        assert.equal(usesTwoPartScreen(profile), false, String(profile));
    }
});

test('explicit coding mode enables the two-part screen regardless of profile', () => {
    assert.equal(usesTwoPartScreen('exam', { codingMode: true }), true);
    assert.equal(usesTwoPartScreen('meeting', { codingMode: true }), true);
    assert.equal(usesTwoPartScreen('exam', { codingMode: false }), false);
});
