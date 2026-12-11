import assert from 'node:assert/strict'
import { test } from 'node:test'
import { traceWindowIndices } from '../src/traceWindow.js'

const trace = { states: [{}, {}, {}], loop: 1 }

test('one visible state preserves the current trace index', () => {
    assert.deepEqual(traceWindowIndices(trace, 2, 1), [2])
})

test('trace windows follow the loop without inventing states', () => {
    assert.deepEqual(traceWindowIndices(trace, 0, 5), [0, 1, 2, 1, 2])
    assert.deepEqual(traceWindowIndices(trace, 2, 4), [2, 1, 2, 1])
    assert.deepEqual(traceWindowIndices(trace, 5, 3), [1, 2, 1])
})

test('static documents always have one visible state', () => {
    assert.deepEqual(traceWindowIndices({ states: [{}], loop: -1 }, 0, 4), [0])
})


