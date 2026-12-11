import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeDocument } from '../src/schema.js'

test('document boundary checks only the shape needed by the visualizer', () => {
    const state = { types: [], sets: [], rels: [] }
    for (const value of [null, [], 'instance', { states: {} }, { states: [null], loop: -1 },
        { states: [state] }, { states: [{ types: [], rels: [] }], loop: -1 },
        { states: [state], loop: '0' }]) {
        assert.throws(() => normalizeDocument(value), TypeError)
    }
    for (const loop of [-2, 1]) assert.throws(() => normalizeDocument({ states: [state], loop }), RangeError)
    assert.throws(() => normalizeDocument({ states: [], loop: -1 }), RangeError)
    assert.throws(() => normalizeDocument({ states: [state, state], loop: -1 }), RangeError)
    assert.throws(() => normalizeDocument({ states: [{ ...state, rels: [{ name: 'r', atoms: [] }] }], loop: -1 }), /relation.types/)
})

test('document copying preserves canonical content and does not mutate input', () => {
    const input = { states: [{
        types: [{ name: 'A', parent: null, atoms: ['A$0'] }],
        sets: [{ name: 'S', parents: ['A'], atoms: ['A$0'] }],
        rels: [{ name: 'r', owner: 'A', types: [['A', 'A']], atoms: [['A$0', 'A$0']] }]
    }], loop: -1 }
    const copy = normalizeDocument(input)
    assert.equal(copy.states[0].rels[0].arity, 2)
    copy.states[0].rels[0].atoms[0][0] = 'changed'
    assert.equal(input.states[0].rels[0].atoms[0][0], 'A$0')
})
