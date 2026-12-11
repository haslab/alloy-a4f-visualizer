import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeDocument, instanceToGraph, projectInstance } from '../src/index.js'

function sample() {
    return { loop: -1, states: [{
        types: [
            { name: 'univ', parent: null, atoms: ['A0', 'A1', 'B0', 'C0'] },
            { name: 'A', parent: 'univ', atoms: ['A0', 'A1'] },
            { name: 'Child', parent: 'A', atoms: ['A1'] },
            { name: 'B', parent: 'univ', atoms: ['B0'] },
            { name: 'C', parent: 'univ', atoms: ['C0'] }
        ],
        sets: [{ name: 'X', parents: ['A', 'B'], atoms: ['A0', 'B0'] }],
        rels: [{ name: 'r', owner: 'X', types: [['A', 'C'], ['B', 'C']], atoms: [['A0', 'C0'], ['B0', 'C0']] }],
        skolems: [
            { name: '$focus', types: [['A']], atoms: [['A0']] },
            { name: '$pair', types: [['A', 'B']], atoms: [['A1', 'B0']] }
        ]
    }] }
}

test('full membership selects the most specific type independent of declaration order', () => {
    const input = sample()
    const state = normalizeDocument(input).states[0]
    for (const types of [state.types, [...state.types].reverse()]) {
        const graph = instanceToGraph({ ...state, types })
        assert.equal(graph.nodes.length, 4)
        assert.equal(graph.nodes.find(node => node.data.id === 'A1').data.type, 'Child')
        assert.equal(graph.nodes.find(node => node.data.id === 'A0').data.type, 'A')
        assert.equal(graph.nodes.some(node => node.data.type === 'univ'), false)
    }
})

test('union alternatives draw their tuples once and preserve subset owners and skolems', () => {
    const input = sample()
    const graph = instanceToGraph(normalizeDocument(input).states[0])
    assert.equal(graph.edges.length, 3)
    assert.deepEqual(graph.edges.filter(edge => edge.data.relation === 'r').map(edge => edge.data.owner), ['X', 'X'])
    assert.equal(graph.edges.find(edge => edge.data.relation === '$pair').data.parent_sig, 'Child')
    assert.ok(graph.nodes.find(node => node.data.id === 'A0').data.subsetSigs.includes('$focus:A'))
})

test('overloaded fields remain separate even when their tuples coincide', () => {
    const input = sample()
    input.states[0].rels.push({ name: 'r', owner: 'A', types: [['A', 'C']], atoms: [['A0', 'C0']] })
    const graph = instanceToGraph(normalizeDocument(input).states[0])
    assert.equal(graph.edges.filter(edge => edge.data.source === 'A0' && edge.data.relation === 'r').length, 2)
})

test('projection keeps the unprojected variant of a subset declared in a union', () => {
    const input = sample()
    const before = structuredClone(input)
    const projected = projectInstance(normalizeDocument(input).states[0], { A: 'A0' })
    assert.deepEqual(projected.sets.find(set => set.name === 'X'), { name: 'X', parents: ['B'], atoms: ['B0'] })
    assert.deepEqual(projected.sets.find(set => set.name === 'r'), { name: 'r', parents: ['C'], atoms: ['C0'] })
    const graph = instanceToGraph(projected)
    assert.deepEqual(graph.edges.filter(edge => edge.data.relation === 'r').map(edge => edge.data.atoms), [['B0', 'C0']])
    assert.deepEqual(input, before)
})

test('subset column references are lowered to primitive typing before projection', () => {
    const input = sample()
    input.states[0].rels[0].types = [['X', 'C']]
    const projected = projectInstance(normalizeDocument(input).states[0], { A: 'A0' })
    assert.deepEqual(projected.rels.find(relation => relation.name === 'r').types, ['B', 'C'])
    assert.deepEqual(projected.sets.find(set => set.name === 'r').atoms, ['C0'])
})

test('optional annotations do not affect input validity or overwrite canonical data', () => {
    const input = sample()
    input.scope = 'unknown'
    input.metadata = { tracelength: 999, metamodel: true }
    input.states[0].types[0].isOne = true
    const normalized = normalizeDocument(input)
    assert.deepEqual(normalized.metadata, input.metadata)
    input.states[0].rels[0].atoms[0][1] = 'missing'
    assert.doesNotThrow(() => normalizeDocument(input))
})

test('independent repeated skolem records preserve coincident graph edges', () => {
    const input = sample()
    const witness = { name: '$same', types: [['A', 'B'], ['univ', 'B']], atoms: [['A0', 'B0']] }
    input.states[0].skolems = [structuredClone(witness), structuredClone(witness),
        { name: '$same', types: [['A', 'B']], atoms: [['A1', 'B0']] }]
    const graph = instanceToGraph(normalizeDocument(input).states[0])
    const edges = graph.edges.filter(edge => edge.data.relation === '$same')
    assert.deepEqual(edges.map(edge => edge.data.atoms), [
        ['A0', 'B0'], ['A0', 'B0'], ['A1', 'B0']
    ])
})
