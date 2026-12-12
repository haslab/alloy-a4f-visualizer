import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createInitialStateResolver, resolveInitialStateIndex, serializePreferences } from '../src/preferences.js'
import { isProjectableType } from '../src/projectionEligibility.js'
import { fixtureState } from './fixture-format.js'
import {
    instanceToGraph,
    relationLabel,
    nodeLabel,
    replaceGraph,
    addGraph,
    createCytoscapeStyle,
    bindGraphInteractions,
    createTraceController,
    createTraceControls,
    createProjectionController,
    normalizeInstance,
    normalizeDocument,
    createVisualizerState,
    createThemeState,
    createPositionStore,
    applyLayout,
    projectInstance
} from '../src/index.js'

describe('Alloy visualizer core', function() {
    it('converts Alloy instances into graph data', function() {
        const graph = instanceToGraph(fixtureState({
            types: [{ name: 'Person', parents: ['univ'], atoms: ['Person$0', 'Person$1'] }],
            sets: [{ name: 'Student', parents: ['Person'], atoms: ['Person$0'] }],
            rels: [{ name: 'knows', types: ['Person', 'Person'], atoms: [['Person$0', 'Person$1']] }]
        }))
        assert.equal(graph.nodes.length, 2)
        assert.deepEqual(graph.nodes[0].data.subsetSigs, ['Student:Person'])
        assert.equal(graph.edges[0].data.parent_sig, 'Person')
    })

    it('preserves legacy subset theme keys and concrete-type inheritance', function() {
        for (const metadata of [{ parents: ['Person'] }, { parents: ['Student'] }]) {
            const graph = instanceToGraph(fixtureState({
                types: [
                    { name: 'Person', parents: ['univ'], atoms: [] },
                    { name: 'Student', parents: ['Person'], atoms: ['Student0'] }
                ],
                sets: [{ name: 'Chosen', ...metadata, atoms: ['Student0'] }],
                rels: []
            }))
            const subset = graph.nodes[0].data.subsetSigs[0]
            assert.equal(subset, 'Chosen:Student')
            assert.deepEqual(graph.signatures.find(sig => sig.subset), {
                name: 'Chosen:Student', parent: 'Student', parents: ['Student'], subset: true
            })
            const generalSettings = {
                metaPrimSigs: [{ type: 'Person', parent: 'univ' }, { type: 'Student', parent: 'Person' }],
                metaSubsetSigs: [{ type: subset, parent: 'Student' }]
            }
            const theme = createThemeState()
            const nodeColors = [{ type: 'Person', color: 'red' }, { type: 'Student', color: 'purple' }]
            theme.init({ sigSettings: { nodeColors }, generalSettings })
            assert.equal(theme.getInheritedAtomColor(subset), 'purple')
            theme.init({
                sigSettings: { nodeColors: [...nodeColors, { type: 'Chosen:Student', color: 'blue' }] },
                generalSettings
            })
            assert.equal(theme.getInheritedAtomColor(subset), 'blue')
        }
    })

    it('uses each member atom concrete type for sets with multiple declared parents', function() {
        const graph = instanceToGraph(fixtureState({
            types: [
                { name: 'A', parents: ['univ'], atoms: ['A0'] },
                { name: 'B', parents: ['univ'], atoms: ['B0'] }
            ],
            sets: [{ name: 'Chosen', parents: ['A', 'B'], atoms: ['A0', 'B0'] }],
            rels: []
        }))
        assert.deepEqual(graph.nodes.map(node => node.data.subsetSigs), [['Chosen:A'], ['Chosen:B']])
        assert.deepEqual(graph.signatures.filter(sig => sig.subset).map(sig => [sig.name, sig.parent]),
            [['Chosen:A', 'A'], ['Chosen:B', 'B']])
        assert.equal(nodeLabel(graph.nodes[0].data), 'A0\n(Chosen)\n')
    })

    it('displays native atom names like Alloy without changing their identities', function() {
        const graph = instanceToGraph(fixtureState({
            types: [
                { name: 'this/Person', parents: ['univ'], atoms: ['Person$0', 'Person$1'] },
                { name: 'this/Room', parents: ['univ'], atoms: ['Room$0'] }
            ],
            sets: [], rels: []
        }))
        assert.deepEqual(graph.nodes.map(node => node.data.id), ['Person$0', 'Person$1', 'Room$0'])
        assert.deepEqual(graph.nodes.map(node => nodeLabel(node.data)), ['Person0\n', 'Person1\n', 'Room\n'])
    })

    it('derives labels without application state', function() {
        assert.equal(relationLabel({ relation: 'visits', atoms: ['A', 'Room', 'Day', 'B'] }), 'visits [Room,Day]')
        assert.equal(nodeLabel({ id: 'A', subsetSigs: ['S:A'] }, 'r: B'), 'A\n(S)\nr: B')
    })

    it('manages graph replacement and additions', function() {
        const calls = []
        const renderer = {
            elements: () => ['old'],
            remove: value => calls.push(['remove', value]),
            add: value => calls.push(['add', value]),
            resize: () => calls.push(['resize'])
        }
        replaceGraph(renderer, { nodes: ['n'], edges: ['e'] })
        addGraph(renderer, { nodes: ['n2'], edges: ['e2'] })
        assert.deepEqual(calls, [
            ['remove', ['old']], ['add', ['n']], ['add', ['e']], ['resize'],
            ['add', ['n2']], ['add', ['e2']]
        ])
    })

    it('creates an injectable Cytoscape stylesheet', function() {
        const style = createCytoscapeStyle({
            getInheritedAtomColor: () => 'red', getInheritedAtomBorder: () => 'solid',
            getInheritedAtomShape: () => 'ellipse', getInheritedAtomVisibility: () => false
        }, {
            getAttributeLabel: () => '', getEdgeColor: () => 'blue', getEdgeLabel: () => 'r',
            getEdgeStyle: () => 'solid', isShowAsArcsOn: () => true
        })
        assert.equal(style.length, 6)
        assert.equal(style[0].selector, 'node')
        assert.equal(style[1].selector, 'edge')
    })

    it('uses legible foregrounds and borders in the dark appearance', function() {
        const dark = createCytoscapeStyle({
            getInheritedAtomColor: () => 'green', getInheritedAtomBorder: () => 'solid',
            getInheritedAtomShape: () => 'ellipse', getInheritedAtomVisibility: () => false
        }, {
            getAttributeLabel: () => '', getEdgeColor: () => 'blue', getEdgeLabel: () => 'r',
            getEdgeStyle: () => 'solid', isShowAsArcsOn: () => true
        }, 'dark')
        assert.equal(dark[0].style.color, '#f3f4f6')
        assert.equal(dark[0].style['border-color'], '#e5e7eb')
        assert.equal(dark[1].style.color, '#f3f4f6')
    })

    it('binds generic renderer interactions', function() {
        const bindings = []
        bindGraphInteractions({ on: (...args) => bindings.push(args) }, {})
        assert.deepEqual(bindings.map(binding => binding[0]), ['cxttap', 'tap', 'render', 'free'])
    })

    it('reports completed node drags through renderer interactions', function() {
        const bindings = []
        const released = []
        bindGraphInteractions({ on: (...args) => bindings.push(args) }, {
            onNodeFree: event => released.push(event)
        })
        const [, selector, handler] = bindings.find(binding => binding[0] === 'free')
        assert.equal(selector, 'node')
        const event = { target: { id: 'A0' } }
        handler(event)
        assert.deepEqual(released, [event])
    })

    it('navigates trace states and follows the loop', function() {
        const changes = []
        const controller = createTraceController({ onChange: (state, index) => changes.push([state, index]) })
        controller.setTrace({ states: ['s0', 's1', 's2'], loop: 1 })
        assert.equal(controller.current(), 's0')
        assert.equal(controller.next(), 's1')
        assert.equal(controller.next(), 's2')
        assert.equal(controller.next(), 's1')
        assert.equal(controller.position(), 3)
        assert.equal(controller.previous(), 's2')
        assert.equal(controller.previous(), 's1')
        assert.equal(controller.previous(), 's0')
        assert.deepEqual(changes, [['s0', 0], ['s1', 1], ['s2', 2], ['s1', 1], ['s2', 2], ['s1', 1], ['s0', 0]])
    })

    it('does not wrap backwards and rejects invalid state indices', function() {
        const controller = createTraceController()
        controller.setTrace({ states: ['s0', 's1'], loop: -1 })
        controller.previous()
        assert.equal(controller.index(), 0)
        assert.throws(() => controller.setIndex(2), RangeError)
    })

    it('notifies subscribers when trace state changes', function() {
        const changes = []
        const controller = createTraceController()
        const unsubscribe = controller.subscribe((state, index) => changes.push([state, index]))
        controller.setTrace({ states: ['s0', 's1'], loop: -1 })
        controller.next()
        unsubscribe()
        controller.previous()
        assert.deepEqual(changes, [['s0', 0], ['s1', 1]])
    })

    it('requires a DOM container for trace controls', function() {
        assert.throws(() => createTraceControls(), TypeError)
    })

    it('manages projection assignments without an API dependency', function() {
        const changes = []
        const requests = []
        const controller = createProjectionController({
            project: state => requests.push(state),
            onChange: state => changes.push(state)
        })
        controller.addType('A', 'A$0')
        controller.addType('B', 'B$2')
        controller.selectNext('A', ['A$0', 'A$1'])
        controller.selectPrevious('B', ['B$0', 'B$1', 'B$2'])
        controller.removeType('A')
        controller.request()
        assert.deepEqual(controller.snapshot(), { assignments: { B: 'B$1' } })
        assert.deepEqual(requests, [{ assignments: { B: 'B$1' } }])
        assert.equal(changes.length, 5)
    })

    it('allows projection only for top-level non-variable signatures', function() {
        const instance = {
            types: [
                { name: 'Person', parent: 'univ', atoms: ['Person0'] },
                { name: 'State', parent: 'univ', isVar: true, atoms: ['State0'] },
                { name: 'Student', parent: 'Person', atoms: ['Person0'] }
            ]
        }
        assert.equal(isProjectableType(instance, 'Person'), true)
        assert.equal(isProjectableType(instance, 'State'), false)
        assert.equal(isProjectableType(instance, 'Student'), false)
        assert.equal(isProjectableType(instance, 'Missing'), false)
    })

    it('does not offer projection for the mutable Node signature in the trace demo', function() {
        const document = JSON.parse(readFileSync(new URL('../demo/examples/trace.json', import.meta.url), 'utf8'))
        for (const state of document.states) {
            assert.equal(isProjectableType(normalizeInstance(state), 'Node'), false)
        }
    })

    it('provides a trace demo that can project static types over a changing relation', function() {
        const document = normalizeDocument(JSON.parse(readFileSync(
            new URL('../demo/examples/projection-trace.json', import.meta.url), 'utf8')))
        for (const state of document.states) {
            assert.equal(isProjectableType(state, 'Person'), true)
            assert.equal(isProjectableType(state, 'Room'), true)
        }
        const projected = document.states.map(state => projectInstance(state, { Person: 'Person$0' }))
        assert.deepEqual(projected[0].sets, [{ name: 'visits', parents: ['Room'], atoms: ['Room$0'] }])
        assert.deepEqual(projected[1].sets, [{ name: 'visits', parents: ['Room'], atoms: [] }])
        assert.deepEqual(projected[2].sets, [{ name: 'visits', parents: ['Room'], atoms: ['Room$1'] }])
    })

    it('preserves canonical parent and relation metadata', function() {
        const instance = normalizeInstance(fixtureState({
            types: [{ name: 'A', parents: [], atoms: [] }],
            sets: [{ name: 'S', parents: ['A', 'B'], atoms: ['A$0'] }],
            rels: [{ name: 'r', arity: 2, types: ['A', 'B'], atoms: [] }]
        }))
        assert.equal(instance.types[0].parent, null)
        assert.deepEqual(instance.sets[0].parents, ['A', 'B'])
        assert.deepEqual(instance.rels[0].types, [['A', 'B']])
        assert.equal(instance.rels[0].arity, 2)
    })

    it('accepts both canonical traces and Alloy4Fun execution responses', function() {
        const trace = normalizeDocument({ states: [{ types: [], sets: [], rels: [] }], loop: 0 })
        assert.equal(trace.states.length, 1)
        assert.equal(trace.loop, 0)

        const instance = normalizeDocument({ states: [{ types: [], sets: [], rels: [] }], loop: -1 })
        assert.equal(instance.states.length, 1)
        assert.equal(instance.loop, -1)
        assert.throws(() => normalizeDocument({ states: [], loop: -1 }), RangeError)
    })

    it('owns document, theme, position, and projection state independently of the host', function() {
        const visualizerState = createVisualizerState()
        visualizerState.setDocument({ states: [{ types: [], sets: [], rels: [] }], loop: -1 })
        visualizerState.setTheme({ sigSettings: { nodeColors: [] } })
        visualizerState.setPositions({ nodes: { 'A$0': { x: 10, y: 20 } } })
        visualizerState.setProjection({ assignments: { Person: 'Person$0' } })
        assert.equal(visualizerState.currentState(), 0)
        assert.equal(visualizerState.currentInstance().types.length, 0)
        assert.deepEqual(visualizerState.projection().assignments, { Person: 'Person$0' })
        assert.deepEqual(visualizerState.projectedInstance().types, [])
    })

    it('owns persistent theme settings without application globals', function() {
        const theme = createThemeState()
        theme.setHierarchy({
            metaPrimSigs: [{ type: 'univ', parent: null }, { type: 'Person', parent: 'univ' }],
            metaSubsetSigs: []
        })
        theme.updateAtomColor('Person', '#ff0000')
        theme.updateAtomShape('Person', 'ellipse')
        theme.getEdgeColor('Person<:visits')
        theme.updateEdgeColor('Person<:visits', '#00ff00')
        assert.equal(theme.getInheritedAtomColor('Person'), '#ff0000')
        assert.equal(theme.getEdgeColor('Person<:visits'), '#00ff00')
        assert.equal(theme.getLayout(), 'breadthfirst')
        assert.equal(theme.snapshot().sigSettings.nodeColors.find(setting => setting.type === 'Person').color, '#ff0000')
        theme.isShowAsAttributesOn('Person<:visits')
        theme.updateShowAsAttributes('Person<:visits', true)
        assert.equal(theme.getAttributeLabel({ id: 'Person$0' }, [{ source: 'Person$0', parent_sig: 'Person', relation: 'visits', atoms: ['Person$0', 'Room$0'] }]), 'visits: Room$0\n')
    })

    it('applies historical unqualified theme keys to qualified local signatures', function() {
        const theme = createThemeState()
        theme.init({ sigSettings: {
            nodeColors: [{ type: 'univ', color: '#2ECC40' }, { type: 'a', color: '#7FDBFF' },
                { type: 'this/b:a', color: '#39CCCC' }],
            nodeVisibility: [{ type: 'univ', visibility: false }, { type: 'a', visibility: true }]
        } })
        theme.setHierarchy({
            metaPrimSigs: [{ type: 'univ', parent: null }, { type: 'this/a', parent: 'univ' }],
            metaSubsetSigs: [{ type: 'this/b:this/a', parent: 'this/a' }]
        })
        assert.equal(theme.getInheritedAtomColor('this/a'), '#7FDBFF')
        assert.equal(theme.getInheritedAtomColor('this/b:this/a'), '#39CCCC')
        assert.deepEqual(theme.getAllHiddenAtoms(), ['this/a'])
        theme.updateAtomColor('this/a', '#0074D9')
        assert.equal(theme.snapshot().sigSettings.nodeColors.find(setting => setting.type === 'a').color, '#0074D9')
    })

    it('serializes projection with model-owned visualization preferences', function() {
        const settings = {
            sigSettings: { nodeColors: [{ type: 'Person', color: '#ff0000' }] },
            relationSettings: { edgeColors: [] },
            generalSettings: { currentLayout: 'circle' }
        }
        const positions = { Person0: { x: 12, y: 34 } }
        const projection = { assignments: { Person: 'Person$1' } }
        assert.deepEqual(serializePreferences(settings, positions, projection), {
            ...settings,
            nodePositions: positions,
            projection
        })
    })

    it('restores and bounds the initial trace state from legacy model preferences', function() {
        const document = { states: ['state 0', 'state 1', 'state 2'], loop: 0 }
        assert.equal(resolveInitialStateIndex(document, undefined, { currentState: 2 }), 2)
        assert.equal(resolveInitialStateIndex(document, undefined, { currentState: 8 }), 2)
        assert.equal(resolveInitialStateIndex(document, undefined, { currentState: -1 }), 0)
        assert.equal(resolveInitialStateIndex(document, undefined, {}), 0)
        assert.equal(resolveInitialStateIndex(document, 1, { currentState: 2 }), 1)

        const resolveInitialState = createInitialStateResolver({ currentState: 2 })
        assert.equal(resolveInitialState(document), 2)
        assert.equal(resolveInitialState(document), 0)
    })

    it('loads and updates legacy relation settings keyed by bare field names', function() {
        const theme = createThemeState()
        theme.init({
            relationSettings: {
                edgeColors: [{ relation: 'visits', color: '#ff0000' }],
                edgeStyles: [{ relation: 'visits', edgeStyle: 'dashed' }],
                showAsAttributes: [{ relation: 'visits', showAsAttributes: true }],
                showAsArcs: [{ relation: 'visits', showAsArcs: false }]
            }
        })
        const relation = { parent_sig: 'Person', relation: 'visits' }

        assert.equal(theme.getEdgeColor(relation), '#ff0000')
        assert.equal(theme.getEdgeStyle(relation), 'dashed')
        assert.equal(theme.isShowAsAttributesOn(relation), true)
        assert.equal(theme.isShowAsArcsOn(relation), false)

        theme.updateEdgeColor(relation, '#00ff00')
        assert.deepEqual(theme.snapshot().relationSettings.edgeColors, [
            { relation: 'visits', color: '#00ff00' }
        ])
    })

    it('applies relation visibility updates before a relation setting is read', function() {
        const theme = createThemeState()
        const relation = { parent_sig: 'Person', relation: 'knows' }
        theme.updateShowAsArcs(relation, false)
        assert.equal(theme.isShowAsArcsOn(relation), false)
        assert.deepEqual(theme.getAllHiddenRels(), ['Person<:knows'])
    })

    it('preserves Alloy4Fun theme defaults, hierarchy, and hidden-element behavior', function() {
        const theme = createThemeState()
        theme.setHierarchy({
            metaPrimSigs: [{ type: 'univ', parent: null }, { type: 'Person', parent: 'univ' }],
            metaSubsetSigs: [{ type: 'Student', parent: 'Person' }]
        })
        assert.equal(theme.getAtomColor('Student'), 'inherit')
        assert.equal(theme.getInheritedAtomColor('Student'), '#2ECC40')
        assert.equal(theme.getSigParent('Student'), 'Person')
        assert.equal(theme.hasSubsetSig('Student'), true)
        theme.addPrimSig('Room', 'univ')
        theme.addSubSig('Guest', 'Person')
        assert.equal(theme.getSigParent('Guest'), 'Person')
        assert.equal(theme.hasSubsetSig('Guest'), true)

        theme.updateAtomVisibility('Person', true)
        assert.deepEqual(theme.getAllHiddenAtoms(), ['Person'])
        theme.isShowAsArcsOn('visits')
        theme.updateShowAsArcs('visits', false)
        assert.deepEqual(theme.getAllHiddenRels(), ['visits'])
        theme.resetHierarchy()
        assert.equal(theme.hasSubsetSig('Student'), false)
        assert.deepEqual(theme.getAllHiddenAtoms(), [])
    })

    it('captures and restores atom positions independently of the renderer', function() {
        const values = { A: { x: 10, y: 20 }, B: { x: 30, y: 40 } }
        const nodes = Object.entries(values).map(([id, position]) => ({
            data: () => ({ id }),
            position: next => next ? Object.assign(position, next) : position
        }))
        const renderer = {
            nodes: () => nodes,
            layout: () => ({ run() {} })
        }
        const positions = createPositionStore()
        positions.capture(renderer)
        values.A.x = 0
        positions.apply(renderer)
        assert.equal(values.A.x, 10)
        applyLayout(renderer, { name: 'grid' }, positions)
        assert.deepEqual(positions.snapshot().B, { x: 30, y: 40 })
    })

    it('notifies position subscribers on capture and clearing, and supports unsubscribing', function() {
        const updates = []
        const store = createPositionStore()
        const unsubscribe = store.subscribe(value => updates.push(value))
        store.capture({ nodes: () => [{ data: () => ({ id: 'A0' }), position: () => ({ x: 12, y: 34 }) }] })
        assert.deepEqual(updates, [{ A0: { x: 12, y: 34 } }])
        updates[0].A0.x = 99
        assert.equal(store.snapshot().A0.x, 12)
        store.clear()
        assert.deepEqual(updates[1], {})
        unsubscribe()
        store.set({ B0: { x: 56, y: 78 } })
        assert.equal(updates.length, 2)
    })

    it('projects a state without mutating the source', function() {
        const source = fixtureState({
            types: [
                { name: 'Person', parents: ['univ'], atoms: ['Person$0', 'Person$1'] },
                { name: 'Room', parents: ['univ'], atoms: ['Room$0'] }
            ],
            sets: [],
            rels: [
                { name: 'visits', arity: 2, types: ['Person', 'Room'], atoms: [['Person$0', 'Room$0']]},
                { name: 'knows', arity: 2, types: ['Person', 'Person'], atoms: [['Person$0', 'Person$1'], ['Person$1', 'Person$0']]}
            ]
        })
        const projected = projectInstance(source, { Person: 'Person$0' })
        assert.deepEqual(projected.types.filter(type => type.name !== 'univ').map(type => type.name), ['Room'])
        assert.deepEqual(projected.rels, [])
        assert.deepEqual(projected.sets, [
            { name: 'visits', parents: ['Room'], atoms: ['Room$0'] },
        ])

        const otherProjection = projectInstance(source, { Person: 'Person$1' })
        assert.deepEqual(otherProjection.sets, [
            { name: 'visits', parents: ['Room'], atoms: [] }
        ])
        assert.equal(source.rels[0].atoms.length, 1)
    })

    it('projects the first demo instance over Person to Room atoms in the visits subset', function() {
        const document = JSON.parse(readFileSync(new URL('../demo/examples/instance.json', import.meta.url), 'utf8'))
        const source = document.states[0]
        const person = source.types.find(type => type.name === 'Person')
        const projected = projectInstance(source, { Person: person.atoms[0] })
        const graph = instanceToGraph(projected)

        assert.deepEqual(projected.sets.find(set => set.name === 'visits'), {
            name: 'visits',
            atoms: ['Room$0'],
            parents: ['Room']
        })
        assert.deepEqual(graph.nodes.map(node => node.data.id), ['Room$0'])
        assert.deepEqual(graph.nodes[0].data.subsetSigs, ['visits:Room'])
        assert.equal(nodeLabel(graph.nodes[0].data), 'Room\n(visits)\n')
        assert.deepEqual(graph.edges, [])
    })

    it('projects every occurrence of a projected column and drops nullary relations', function() {
        const source = fixtureState({
            types: [
                { name: 'A', parents: ['univ'], atoms: ['A0', 'A1'] },
                { name: 'B', parents: ['univ'], atoms: ['B0', 'B1'] },
                { name: 'C', parents: ['univ'], atoms: ['C0'] }
            ],
            sets: [{ name: 'OnlyA', parents: ['A'], atoms: ['A0'] }],
            rels: [
                { name: 'r', types: ['A', 'B', 'C'], arity: 3, atoms: [['A0', 'B0', 'C0'], ['A1', 'B1', 'C0']] },
                { name: 't', types: ['A', 'B'], arity: 2, atoms: [['A0', 'B0'], ['A1', 'B1']] },
                { name: 's', types: ['A', 'A'], arity: 2, atoms: [['A0', 'A0'], ['A0', 'A1']] }
            ]
        })
        const projected = projectInstance(source, { A: 'A0' })
        assert.deepEqual(projected.types.filter(type => type.name !== 'univ').map(type => type.name), ['B', 'C'])
        assert.deepEqual(projected.rels.map(relation => relation.name), ['r'])
        assert.deepEqual(projected.rels[0], { name: 'r', owner: 'A', types: ['B', 'C'], arity: 2, atoms: [['B0', 'C0']] })
        assert.deepEqual(projected.sets.map(set => set.name), ['t'])
        assert.deepEqual(projected.sets[0], { name: 't', parents: ['B'], atoms: ['B0'] })
    })
})
