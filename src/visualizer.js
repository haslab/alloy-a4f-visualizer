import cytoscape from 'cytoscape'
import { bindGraphInteractions } from './graphInteractions.js'
import { addGraph, replaceGraph } from './graphRenderer.js'
import { createContextMenu } from './contextMenu.js'
import { createCytoscapeStyle } from './cytoscapeStyle.js'
import { createPositionStore, applyLayout, layouts } from './layout.js'
import { createThemeState } from './themeState.js'
import { createTraceController } from './traceController.js'
import { createTraceControls } from './traceControls.js'
import { createProjectionController } from './projectionController.js'
import { createProjectionControls } from './projectionControls.js'
import { isProjectableType } from './projectionEligibility.js'
import { projectInstance } from './instanceProjection.js'
import { instanceToGraph } from './graphModel.js'
import { createVisualizerState } from './visualizerState.js'
import { createInitialStateResolver, serializePreferences } from './preferences.js'
import { normalizeDocument } from './schema.js'
import { traceWindowIndices } from './traceWindow.js'

/**
 * Mounts the complete reusable visualizer canvas.
 *
 * Hosts provide documents and persistence/projection callbacks. The component
 * owns rendering, themes, context-menu behavior, trace navigation, layouts,
 * and atom positions.
 */
export function createVisualizer(container, {
    document: initialDocument,
    preferences,
    theme,
    positions,
    projection,
    onChange,
    onStateChange,
    onThemeChange,
    onProjectionChange,
    onPreferencesChange,
    onRender,
    onResetTheme,
    appearance = 'light',
    traceStates = 1
} = {}) {
    if (!container || !container.parentElement) {
        throw new TypeError('A visualizer container with a parent element is required')
    }
    // Validate before mounting so bad initial input cannot leave a live renderer.
    if (initialDocument !== undefined) initialDocument = normalizeDocument(initialDocument)
    if (appearance !== 'light' && appearance !== 'dark') throw new RangeError(`Unknown appearance: ${appearance}`)
    if (!Number.isInteger(traceStates) || traceStates < 1) throw new RangeError('traceStates must be a positive integer')

    const canvas = container.parentElement
    const hadGraphClass = container.classList.contains('visualizer-graph')
    const hadCanvasClass = canvas.classList.contains('visualizer-canvas')
    container.classList.add('visualizer-graph')
    canvas.classList.add('visualizer-canvas')

    const themeState = createThemeState({ onChange: refreshGraph })
    const unsubscribeTheme = onThemeChange || onPreferencesChange
        ? themeState.subscribe(value => {
            if (onThemeChange) onThemeChange(value)
            if (onPreferencesChange) onPreferencesChange(getPreferences())
        })
        : undefined
    const positionStore = createPositionStore()
    if (positions || (preferences && preferences.nodePositions)) {
        positionStore.set(positions || preferences.nodePositions)
    }
    const unsubscribePositions = onPreferencesChange
        ? positionStore.subscribe(() => onPreferencesChange(getPreferences()))
        : undefined
    const visualizerState = createVisualizerState({ onChange })
    let settingDocument = false
    let hasDocument = false
    let hasRendered = false
    let traceLayoutPending = false
    let visibleTraceStates = traceStates
    const windowRenderers = []
    let syncingViewport = false
    const resolveInitialState = createInitialStateResolver(preferences)
    let projectionControls
    const traceController = createTraceController({ onChange: (state, index) => {
        visualizerState.setCurrentState(index)
        // The full trace is laid out when its document is installed. State
        // navigation reuses those positions and the current viewport.
        // Until the union layout is captured/fitted, replacing its elements
        // invalidates Cytoscape's pending layout/style work. Keep the selected
        // index current; layout completion renders that latest selection.
        if (!settingDocument && !traceLayoutPending) {
            if (isMultiStateTrace()) renderTraceWindow()
            else render(visualizerState.projectedInstance(), { layout: false })
        }
        if (onStateChange) onStateChange(state, index)
    } })
    const projectionController = createProjectionController({ onChange: value => {
        visualizerState.setProjection(value)
        if (onPreferencesChange && !settingDocument) onPreferencesChange(getPreferences())
        if (!settingDocument) {
            // Fit the projected graph after layout and position restoration.
            render(visualizerState.projectedInstance(), { layout: true })
        }
        if (projectionControls) projectionControls.update()
        if (onProjectionChange) onProjectionChange(value)
    } })
    const graph = cytoscape({ container, elements: [] })
    let currentLayout = 'breadthfirst'
    let currentAppearance = appearance === 'dark' ? 'dark' : 'light'
    let documentGeneration = 0
    let layoutGeneration = 0
    let destroyed = false

    const contextMenu = createContextMenu({
        container: container.parentElement || globalThis.document.body,
        theme: themeState,
        onProject: addProjection,
        onResetProjection: resetProjection,
        onResetTheme: () => {
            themeState.reset()
            currentLayout = themeState.getLayout()
            projectionController.clear()
            if (onResetTheme) onResetTheme()
        },
        onLayout: layout => {
            currentLayout = layout
            applyCurrentLayout({ restorePositions: false })
        },
        onRefresh: refreshGraph,
        canProject: type => isProjectableType(visualizerState.currentInstance(), type)
            && atomsForType(type).length > 0
    })

    function bindInteractions(renderer) {
        bindGraphInteractions(renderer, {
            onBackgroundContext: event => {
                contextMenu.open({ kind: 'background', label: 'general' }, menuPosition(event))
                return false
            },
            onNodeContext: event => {
                const data = event.target.data()
                contextMenu.open({ kind: 'node', labels: [data.type].concat(data.subsetSigs || []) }, menuPosition(event))
                return false
            },
            onEdgeContext: event => {
                const data = event.target.data()
                contextMenu.open({ kind: 'edge', labels: [themeState.relationId(data)] }, menuPosition(event))
                return false
            },
            onEdgeTap: event => event.target.select(),
            onNodeFree: event => {
                if (renderer === graph) return positionStore.capture(graph)
                const node = event.target
                const next = positionStore.snapshot()
                next[node.id()] = { ...node.position() }
                positionStore.set(next)
                for (const pane of windowRenderers) {
                    if (pane.renderer === renderer) continue
                    const copy = pane.renderer.getElementById(node.id())
                    if (copy.length) copy.position(next[node.id()])
                }
            },
            onTap: () => contextMenu.hide(),
            onRender
        })
    }
    bindInteractions(graph)

    function menuPosition(event) {
        const original = event.originalEvent || {}
        const parent = container.parentElement || globalThis.document.body
        const bounds = parent.getBoundingClientRect()
        const localX = (Number.isFinite(original.clientX) ? original.clientX : bounds.left) - bounds.left
        const localY = (Number.isFinite(original.clientY) ? original.clientY : bounds.top) - bounds.top
        return {
            left: localX + 1,
            top: localY + 1
        }
    }

    function refreshGraph() {
        for (const renderer of [graph, ...windowRenderers.map(pane => pane.renderer)]) {
            renderer.elements().updateStyle()
        }
        updateEmptyMessage()
    }

    function updateEmptyMessage() {
        const update = (message, renderer) => {
            message.hidden = !hasRendered || renderer.nodes().some(node => node.style('display') !== 'none')
            if (!message.hidden) message.textContent = renderer.nodes().length === 0
                ? 'No atoms in this instance.' : 'All atoms hidden by theme.'
        }
        if (isMultiStateTrace()) {
            emptyMessage.hidden = true
            windowRenderers.forEach(pane => update(pane.emptyMessage, pane.renderer))
        } else {
            windowRenderers.forEach(pane => { pane.emptyMessage.hidden = true })
            update(emptyMessage, graph)
        }
    }

    function hierarchyFor(graphData) {
        return {
            metaPrimSigs: graphData.signatures.filter(sig => !sig.subset).map(sig => ({ type: sig.name, parent: sig.parent })),
            metaSubsetSigs: graphData.signatures.filter(sig => sig.subset).map(sig => ({ type: sig.name, parent: sig.parent }))
        }
    }

    function atomsForType(type, instance = visualizerState.currentInstance()) {
        if (!instance) return []
        const entry = [...(instance.types || []), ...(instance.sets || [])]
            .find(candidate => candidate.name === type)
        return entry ? entry.atoms : []
    }

    function isMultiStateTrace() {
        return visibleTraceStates > 1 && traceController.isTrace()
    }

    function ensureWindowRenderers() {
        while (windowRenderers.length > visibleTraceStates) {
            const pane = windowRenderers.pop()
            pane.renderer.destroy()
            pane.element.remove()
        }
        while (windowRenderers.length < visibleTraceStates) {
            const element = document.createElement('div')
            element.className = 'alloy-trace-pane'
            const label = document.createElement('div')
            label.className = 'alloy-trace-pane-label'
            const surface = document.createElement('div')
            surface.className = 'alloy-trace-pane-graph'
            const paneEmptyMessage = document.createElement('div')
            paneEmptyMessage.className = 'alloy-empty-instance'
            paneEmptyMessage.hidden = true
            element.append(label, surface, paneEmptyMessage)
            windowContainer.append(element)
            const renderer = cytoscape({ container: surface, elements: [] })
            bindInteractions(renderer)
            renderer.on('viewport', () => {
                if (syncingViewport || !isMultiStateTrace()) return
                syncingViewport = true
                try {
                    const zoom = renderer.zoom()
                    const center = {
                        x: (renderer.width() / 2 - renderer.pan('x')) / zoom,
                        y: (renderer.height() / 2 - renderer.pan('y')) / zoom
                    }
                    for (const pane of windowRenderers) {
                        if (pane.renderer === renderer) continue
                        pane.renderer.viewport({ zoom, pan: {
                            x: pane.renderer.width() / 2 - center.x * zoom,
                            y: pane.renderer.height() / 2 - center.y * zoom
                        } })
                    }
                } finally {
                    syncingViewport = false
                }
            })
            windowRenderers.push({ element, label, renderer, emptyMessage: paneEmptyMessage })
        }
        windowContainer.style.gridTemplateColumns = `repeat(${visibleTraceStates}, minmax(0, 1fr))`
    }

    function fitTraceBounds(renderer, bounds, verticalPadding = 20) {
        const width = renderer.width()
        const height = renderer.height()
        // Leave room for the overlaid arrows at fit time without clipping the
        // graph surface or restricting subsequent manual pan and drag.
        const inset = Math.min(Math.max(20, traceControls.navigationWidth() + 4), width * 0.45)
        const zoom = Math.min((width - 2 * inset) / Math.max(bounds.w, 1),
            (height - 2 * verticalPadding) / Math.max(bounds.h, 1), renderer.maxZoom())
        if (!Number.isFinite(zoom) || zoom <= 0) return
        renderer.viewport({ zoom, pan: {
            x: width / 2 - zoom * (bounds.x1 + bounds.x2) / 2,
            y: height / 2 - zoom * (bounds.y1 + bounds.y2) / 2
        } })
    }

    function fitWindow() {
        const elements = graph.elements(':visible')
        if (elements.length === 0) return
        const bounds = elements.boundingBox()
        syncingViewport = true
        try {
            for (const { renderer } of windowRenderers) {
                renderer.resize()
                fitTraceBounds(renderer, bounds, 30)
            }
        } finally {
            syncingViewport = false
        }
    }

    function renderTraceWindow() {
        const traceDocument = visualizerState.currentDocument()
        ensureWindowRenderers()
        windowContainer.hidden = false
        traceContainer.classList.add('alloy-multi-state')
        container.style.visibility = 'hidden'
        const assignments = projectionController.snapshot().assignments
        const indices = traceWindowIndices(traceDocument, traceController.position(), visibleTraceStates)
        indices.forEach((index, slot) => {
            const pane = windowRenderers[slot]
            const stateGraph = instanceToGraph(projectInstance(traceDocument.states[index], assignments))
            pane.renderer.style(createCytoscapeStyle(themeState, themeState, currentAppearance))
            replaceGraph(pane.renderer, stateGraph)
            positionStore.apply(pane.renderer)
            pane.renderer.elements().recalculateRenderedStyle(false).dirtyStyleCache()
            pane.label.textContent = index
        })
        updateEmptyMessage()
    }

    function addProjection(type) {
        const atoms = atomsForType(type)
        if (isProjectableType(visualizerState.currentInstance(), type) && atoms.length > 0) {
            projectionController.addType(type, atoms[0])
        }
    }

    function resetProjection() {
        projectionController.clear()
    }

    function fitVisibleGraph(generation, layoutRun) {
        // Cytoscape can emit layoutstop before the host has finished applying
        // the canvas's new dimensions. Defer one frame, refresh renderer size,
        // then fit so the transform uses the actual viewport dimensions.
        requestAnimationFrame(() => {
            if (destroyed || generation !== documentGeneration || layoutRun !== layoutGeneration) return
            graph.resize()
            const visibleElements = graph.elements(':visible')
            if (visibleElements.length > 0) graph.fit(visibleElements, 20)
        })
    }

    function applyCurrentLayout({ restorePositions = true } = {}) {
        const document = visualizerState.currentDocument()
        const isTrace = document && document.loop >= 0
        traceLayoutPending = Boolean(isTrace)
        if (isTrace && isMultiStateTrace()) graph.remove(graph.elements())
        const assignments = projectionController.snapshot().assignments
        const states = isTrace
            ? document.states.map(state => projectInstance(state, assignments))
            : [visualizerState.projectedInstance()]
        const stateGraphs = states.filter(Boolean).map(instanceToGraph)

        // Alloy4Fun computes trace layouts using the union of every state's
        // graph, so atoms first appearing later in the trace already have a
        // stable position when they become visible.
        if (document && document.loop >= 0) {
            const signatures = new Map()
            stateGraphs.forEach(stateGraph => stateGraph.signatures.forEach(signature => {
                signatures.set(`${signature.name}\u0000${signature.parent || ''}`, signature)
            }))
            const allSignatures = Array.from(signatures.values())
            themeState.setHierarchy({
                metaPrimSigs: allSignatures.filter(sig => !sig.subset).map(sig => ({ type: sig.name, parent: sig.parent })),
                metaSubsetSigs: allSignatures.filter(sig => sig.subset).map(sig => ({ type: sig.name, parent: sig.parent }))
            })
            graph.style(createCytoscapeStyle(themeState, themeState, currentAppearance))
            stateGraphs.forEach(stateGraph => addGraph(graph, stateGraph))
        }

        // A newly added trace atom may not have a measured label size yet.
        // Cytoscape's visible() then caches it as taking no space even though
        // its style is visible, excluding future-state atoms from the layout.
        const layoutElements = graph.elements().filter(element =>
            element.style('visibility') === 'visible' && element.style('display') !== 'none')
        const generation = documentGeneration
        const layoutRun = ++layoutGeneration

        let onLayoutStop
        if (isTrace) {
            if (layoutElements.length === 0) {
                traceLayoutPending = false
                if (isMultiStateTrace()) renderTraceWindow()
                else {
                    const currentGraph = instanceToGraph(visualizerState.projectedInstance())
                    themeState.setHierarchy(hierarchyFor(currentGraph))
                    graph.style(createCytoscapeStyle(themeState, themeState, currentAppearance))
                    replaceGraph(graph, currentGraph)
                    updateEmptyMessage()
                }
                return
            }
            // Keep the union of trace atoms in the renderer until layoutstop.
            // Fitting after removing future-state atoms would fit only the
            // current state's graph and can leave later atoms off-canvas.
            onLayoutStop = () => {
                requestAnimationFrame(() => {
                    if (destroyed || generation !== documentGeneration || layoutRun !== layoutGeneration) return
                    graph.resize()
                    positionStore.capture(layoutElements)
                    traceLayoutPending = false
                    if (isMultiStateTrace()) {
                        renderTraceWindow()
                        fitWindow()
                    } else {
                        fitTraceBounds(graph, layoutElements.boundingBox())
                        render(visualizerState.projectedInstance(), { layout: false, capturePositions: false })
                    }
                })
            }
        } else {
            onLayoutStop = () => {
                requestAnimationFrame(() => {
                    if (destroyed || generation !== documentGeneration || layoutRun !== layoutGeneration) return
                    positionStore.capture(layoutElements)
                })
                fitVisibleGraph(generation, layoutRun)
            }
        }
        // Breadthfirst otherwise uses cy.extent(), which shrinks in model
        // coordinates after each fit and progressively compresses new layouts.
        const layoutOptions = layouts[currentLayout] || layouts.breadthfirst
        const stableOptions = layoutOptions.name === 'breadthfirst'
            ? { ...layoutOptions, fit: false, boundingBox: { x1: 0, y1: 0, w: graph.width(), h: graph.height() } }
            : { ...layoutOptions, fit: false }
        applyLayout(layoutElements, stableOptions,
            restorePositions ? positionStore : undefined, onLayoutStop)
        if (!isTrace) positionStore.capture(layoutElements)
    }

    function render(instance = visualizerState.projectedInstance(), { layout = true, capturePositions = true } = {}) {
        if (!instance) return
        hasRendered = true
        if (capturePositions && graph.nodes().length > 0 && !isMultiStateTrace()) positionStore.capture(graph)
        windowContainer.hidden = true
        traceContainer.classList.remove('alloy-multi-state')
        container.style.visibility = ''
        if (layout && isMultiStateTrace()) {
            // The trace layout installs the union graph itself. Don't queue
            // styles for a single-state graph that it will immediately remove.
            applyCurrentLayout()
            return
        }
        const graphData = instanceToGraph(instance)
        themeState.setHierarchy(hierarchyFor(graphData))
        graph.style(createCytoscapeStyle(themeState, themeState, currentAppearance))
        replaceGraph(graph, graphData)
        updateEmptyMessage()
        if (layout) applyCurrentLayout()
        else {
            positionStore.apply(graph)
            // A label-sized atom can be measured as zero while the new state
            // is inserted. Its cached visibility must reflect the final style.
            graph.elements().recalculateRenderedStyle(false).dirtyStyleCache()
        }
    }

    function setDocument(nextDocument, initialIndex) {
        // Reject invalid replacements before clearing positions or consuming
        // saved initial-state preferences.
        nextDocument = normalizeDocument(nextDocument)
        const replacingDocument = hasDocument
        hasDocument = true
        canvas.classList.toggle('alloy-has-trace-overview', nextDocument.loop >= 0)
        graph.resize()
        const selectedIndex = resolveInitialState(nextDocument, initialIndex)
        // A new instance/trace gets its own viewport transform after layout.
        // State changes inside the same trace use render() directly and keep
        // the current zoom and pan.
        documentGeneration += 1
        settingDocument = true
        try {
            if (replacingDocument) positionStore.clear()
            visualizerState.setDocument(nextDocument)
            traceController.setTrace(nextDocument, selectedIndex)
            const assignments = {}
            const previousAssignments = projectionController.snapshot().assignments
            Object.keys(previousAssignments).forEach(type => {
                const atoms = atomsForType(type)
                if (isProjectableType(visualizerState.currentInstance(), type) && atoms.length > 0) {
                    assignments[type] = atoms.includes(previousAssignments[type]) ? previousAssignments[type] : atoms[0]
                }
            })
            projectionController.setProjection(assignments)
        } finally {
            settingDocument = false
        }
        if (onPreferencesChange) onPreferencesChange(getPreferences())
        render(visualizerState.projectedInstance(), { layout: true, capturePositions: false })
        return snapshot()
    }

    function setTheme(value) {
        themeState.init(value)
        currentLayout = themeState.getLayout()
        return themeState.snapshot()
    }

    function setAppearance(value) {
        if (value !== 'dark' && value !== 'light') throw new RangeError(`Unknown appearance: ${value}`)
        currentAppearance = value
        canvas.classList.toggle('alloy-appearance-dark', value === 'dark')
        graph.style(createCytoscapeStyle(themeState, themeState, currentAppearance))
        for (const pane of windowRenderers) pane.renderer.style(createCytoscapeStyle(themeState, themeState, currentAppearance))
        return currentAppearance
    }

    function shareInstanceDocument() {
        return visualizerState.currentDocument()
    }

    function isEmpty() {
        const noVisibleAtoms = renderer => renderer.nodes().every(node => node.style('display') === 'none')
        if (isMultiStateTrace()) return windowRenderers.every(pane => noVisibleAtoms(pane.renderer))
        return noVisibleAtoms(graph)
    }

    function capturePositions() {
        if (isMultiStateTrace()) return positionStore.snapshot()
        return positionStore.capture(graph)
    }

    function applyPositions() {
        if (isMultiStateTrace()) {
            for (const pane of windowRenderers) positionStore.apply(pane.renderer)
            return positionStore.snapshot()
        }
        return positionStore.apply(graph)
    }

    function setTraceStates(count) {
        if (!Number.isInteger(count) || count < 1) throw new RangeError('traceStates must be a positive integer')
        if (count === visibleTraceStates) return count
        const wasMultiState = isMultiStateTrace()
        visibleTraceStates = count
        traceControls.update()
        if (hasDocument && traceController.isTrace() && !traceLayoutPending) {
            if (isMultiStateTrace() && wasMultiState) {
                renderTraceWindow()
                fitWindow()
            } else if (wasMultiState) {
                const elements = graph.elements(':visible')
                if (elements.length > 0) fitTraceBounds(graph, elements.boundingBox())
                render(visualizerState.projectedInstance(), { layout: false, capturePositions: false })
            } else {
                // The first multi-state view needs the trace-wide union graph
                // to measure and fit all states; subsequent count changes do not.
                render(visualizerState.projectedInstance(), { layout: true, capturePositions: false })
            }
        }
        return count
    }

    function clearPositions() {
        return positionStore.clear()
    }

    function refresh() {
        refreshGraph()
    }

    function snapshot() {
        return {
            document: visualizerState.currentDocument(),
            currentState: visualizerState.currentState(),
            theme: themeState.snapshot(),
            positions: positionStore.snapshot(),
            projection: visualizerState.projection()
        }
    }

    function getPreferences() {
        return serializePreferences(themeState.snapshot(), positionStore.snapshot(), projectionController.snapshot())
    }

    // Controls are part of the standalone visualizer UI. Create their mount
    // points beside the graph rather than requiring host applications to
    // provide A4F-specific trace/projection slots.
    const controlsContainer = document.createElement('div')
    controlsContainer.className = 'alloy-visualizer-controls'
    const traceContainer = document.createElement('div')
    traceContainer.className = 'alloy-trace-controls'
    const projectionContainer = document.createElement('div')
    projectionContainer.className = 'alloy-projection-controls'
    controlsContainer.append(traceContainer, projectionContainer)
    container.parentElement.insertBefore(controlsContainer, container)

    const windowContainer = document.createElement('div')
    windowContainer.className = 'alloy-trace-window'
    windowContainer.hidden = true
    canvas.append(windowContainer)

    const emptyMessage = document.createElement('div')
    emptyMessage.className = 'alloy-empty-instance'
    emptyMessage.textContent = 'No atoms in this instance.'
    emptyMessage.hidden = true
    canvas.append(emptyMessage)

    const traceControls = createTraceControls(traceContainer, {
        controller: traceController,
        visibleStates: () => visibleTraceStates,
        onVisibleStatesChange: setTraceStates
    })
    projectionControls = createProjectionControls(projectionContainer, { controller: projectionController, atomsForType })

    function destroy() {
        if (destroyed) return
        destroyed = true
        resizeObserver?.disconnect()
        contextMenu.hide()
        contextMenu.destroy()
        graph.destroy()
        for (const pane of windowRenderers) pane.renderer.destroy()
        if (unsubscribeTheme) unsubscribeTheme()
        if (unsubscribePositions) unsubscribePositions()
        if (traceControls) traceControls.destroy()
        if (projectionControls) projectionControls.destroy()
        controlsContainer.remove()
        windowContainer.remove()
        emptyMessage.remove()
        canvas.classList.remove('alloy-has-trace-overview')
        canvas.classList.remove('alloy-appearance-dark')
        container.style.visibility = ''
        if (!hadGraphClass) container.classList.remove('visualizer-graph')
        if (!hadCanvasClass) canvas.classList.remove('visualizer-canvas')
    }

    // Hosts commonly resize panes without resizing the browser window.
    const resizeObserver = typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            if (destroyed) return
            graph.resize()
            if (isMultiStateTrace() && !traceLayoutPending) fitWindow()
        })
        : undefined
    resizeObserver?.observe(container)

    const initialTheme = theme || (preferences && preferences.sigSettings ? preferences : undefined)
    if (initialTheme) {
        themeState.init(initialTheme)
        currentLayout = themeState.getLayout()
    }
    const initialProjection = projection || preferences?.projection
    canvas.classList.toggle('alloy-appearance-dark', currentAppearance === 'dark')
    if (initialProjection) projectionController.setProjection(initialProjection.assignments || initialProjection)
    if (initialDocument) setDocument(initialDocument)

    return {
        theme: themeState,
        trace: traceController,
        projection: projectionController,
        setDocument,
        setTraceStates,
        getTraceStates: () => visibleTraceStates,
        setTheme,
        setAppearance,
        snapshot,
        preferences: getPreferences,
        render,
        refresh,
        isEmpty,
        shareInstanceDocument,
        capturePositions,
        applyPositions,
        clearPositions,
        destroy
    }
}
