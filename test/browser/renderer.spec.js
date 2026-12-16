import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
    await page.goto('/test/browser/harness.html')
    await page.waitForFunction(() => window.visualizer && window.testGraph)
})

async function settle(page) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

async function load(page, example) {
    await page.evaluate(async name => {
        const response = await fetch(`/demo/examples/${name}`)
        window.visualizer.setDocument(await response.json())
    }, example)
    await settle(page)
}

async function expectFitted(page) {
    const bounds = await page.evaluate(() => {
        const graph = window.testGraph
        const box = graph.elements(':visible').renderedBoundingBox()
        return { ...box, width: graph.width(), height: graph.height() }
    })
    expect(bounds.x1).toBeGreaterThanOrEqual(-1)
    expect(bounds.y1).toBeGreaterThanOrEqual(-1)
    expect(bounds.x2).toBeLessThanOrEqual(bounds.width + 1)
    expect(bounds.y2).toBeLessThanOrEqual(bounds.height + 1)
}

test('the actual demo lays out the single instance without overlap and applies theme edits', async ({ page }) => {
    await page.goto('/')
    await page.selectOption('#example', 'instance.json')
    await expect(page.locator('#status')).toHaveText('Loaded 1 state.')
    await settle(page)
    const nodes = await page.evaluate(() => {
        const graph = document.getElementById('graph')._cyreg.cy
        return graph.nodes().map(node => ({ box: node.boundingBox(), color: node.style('background-color') }))
    })
    expect(nodes).toHaveLength(3)
    for (let i = 0; i < nodes.length; i++) {
        expect(nodes[i].color).toBe('rgb(46,204,64)')
        for (let j = i + 1; j < nodes.length; j++) {
            const a = nodes[i].box
            const b = nodes[j].box
            expect(a.x2 <= b.x1 || b.x2 <= a.x1 || a.y2 <= b.y1 || b.y2 <= a.y1).toBe(true)
        }
    }
    await page.evaluate(() => { document.getElementById('graph')._cyreg.cy.getElementById('Room$0').emit('cxttap') })
    // Theme pickers live inside expandable menu sections; dispatch change directly.
    await page.locator('.changeAtomColorPicker[elm="Room"]').selectOption('#FF4136', { force: true })
    expect(await page.evaluate(() => document.getElementById('graph')._cyreg.cy.getElementById('Room$0').style('background-color'))).toBe('rgb(255,65,54)')
})

test('demo appearance switch restyles the same graph without changing its theme', async ({ page }) => {
    await page.goto('/')
    await page.selectOption('#example', 'instance.json')
    await expect(page.locator('#status')).toHaveText('Loaded 1 state.')
    const before = await page.evaluate(() => document.getElementById('graph')._cyreg.cy.nodes().map(node => node.id()))
    await page.selectOption('#appearance', 'dark')
    await expect(page.locator('#instanceViewer')).toHaveCSS('background-color', 'rgb(30, 34, 42)')
    expect(await page.evaluate(() => document.getElementById('graph')._cyreg.cy.nodes()[0].style('color'))).toBe('rgb(243,244,246)')
    expect(await page.evaluate(() => document.getElementById('graph')._cyreg.cy.nodes().map(node => node.id()))).toEqual(before)
    await page.selectOption('#appearance', 'light')
    await expect(page.locator('#instanceViewer')).toHaveCSS('background-color', 'rgb(248, 250, 252)')
    expect(await page.evaluate(() => document.getElementById('graph')._cyreg.cy.nodes()[0].style('color'))).toBe('rgb(0,0,0)')
})

test('hiding a signature hides incident relations and restoring it shows them again', async ({ page }) => {
    await load(page, 'instance.json')
    const visibility = () => page.evaluate(() => {
        const graph = window.testGraph
        return {
            people: graph.nodes().filter(node => node.data('type') === 'Person').map(node => node.visible()),
            room: graph.getElementById('Room$0').visible(),
            relations: graph.edges().map(edge => ({ name: edge.data('relation'), visible: edge.visible() }))
        }
    })
    expect(await visibility()).toEqual({
        people: [true, true], room: true,
        relations: [{ name: 'knows', visible: true }, { name: 'visits', visible: true }]
    })
    await page.evaluate(() => window.visualizer.theme.updateAtomVisibility('Person', true))
    await settle(page)
    expect(await visibility()).toEqual({
        people: [false, false], room: true,
        relations: [{ name: 'knows', visible: false }, { name: 'visits', visible: false }]
    })
    expect(await page.evaluate(() => {
        window.visualizer.theme.updateAtomVisibility('Room', true)
        return document.querySelector('.alloy-empty-instance').hidden
    })).toBe(false)
    await expect(page.locator('.alloy-empty-instance')).toHaveText('All atoms hidden by theme.')
    await page.evaluate(() => window.visualizer.theme.updateAtomVisibility('Room', false))
    await settle(page)
    await page.evaluate(() => window.visualizer.theme.updateAtomVisibility('Person', false))
    await settle(page)
    expect(await visibility()).toEqual({
        people: [true, true], room: true,
        relations: [{ name: 'knows', visible: true }, { name: 'visits', visible: true }]
    })

    await page.evaluate(() => window.visualizer.theme.updateAtomVisibility('Student:Person', true))
    await settle(page)
    expect(await visibility()).toEqual({
        people: [false, true], room: true,
        relations: [{ name: 'knows', visible: false }, { name: 'visits', visible: false }]
    })
    await page.evaluate(() => window.visualizer.theme.updateAtomVisibility('Student:Person', false))
    await settle(page)
    expect((await visibility()).relations.every(relation => relation.visible)).toBe(true)
    await page.evaluate(() => window.visualizer.theme.updateShowAsArcs(window.testGraph.edges()[0].data(), false))
    await settle(page)
    expect(await page.evaluate(() => window.testGraph.edges().map(edge => ({
        name: edge.data('relation'), visibility: edge.style('visibility')
    })))).toEqual([
        { name: 'knows', visibility: 'hidden' }, { name: 'visits', visibility: 'visible' }
    ])
})

test('hiding a signature updates each visible trace pane', async ({ page }) => {
    await load(page, 'trace.json')
    await page.evaluate(() => window.visualizer.setTraceStates(2))
    await settle(page)
    const paneVisibility = () => page.evaluate(() => [...document.querySelectorAll('.alloy-trace-pane-graph')]
        .map(pane => ({ nodes: pane._cyreg.cy.nodes().map(node => node.visible()),
            edges: pane._cyreg.cy.edges().map(edge => edge.visible()) })))
    expect(await paneVisibility()).toEqual([
        { nodes: [true], edges: [] }, { nodes: [true, true], edges: [true] }
    ])
    await page.evaluate(() => window.visualizer.theme.updateAtomVisibility('Node', true))
    await settle(page)
    expect(await paneVisibility()).toEqual([
        { nodes: [false], edges: [] }, { nodes: [false, false], edges: [false] }
    ])
})

test('the theme menu shows the empty-canvas message on the last hide action', async ({ page }) => {
    await load(page, 'instance.json')
    await page.evaluate(() => { window.testGraph.getElementById('Person$1').emit('cxttap') })
    await page.locator('.alloy-visualizer-menu a[data-action="hide"]').click()
    await page.evaluate(() => { window.testGraph.getElementById('Room$0').emit('cxttap') })
    await page.locator('.alloy-visualizer-menu a[data-action="hide"]').click()
    expect(await page.locator('.alloy-empty-instance').evaluate(element => element.hidden)).toBe(false)
})

test('demo navigation uses official inline SVGs without icon CSS or font requests', async ({ page }) => {
    const fontRequests = []
    page.on('request', request => { if (request.url().includes('fortawesome') || request.url().includes('.woff2')) fontRequests.push(request.url()) })
    await page.goto('/')
    await page.selectOption('#example', 'trace.json')
    await expect(page.locator('.alloy-trace-controls')).toBeVisible()
    const previous = page.getByRole('button', { name: 'Previous trace state', exact: true })
    await expect(previous.locator('svg')).toHaveAttribute('data-icon', 'arrow-left')
    const next = page.getByRole('button', { name: 'Next trace state', exact: true })
    await expect(next.locator('svg')).toHaveAttribute('data-icon', 'arrow-right')
    const size = await next.locator('svg').boundingBox()
    expect(size.height).toBe(48)
    expect(size.width).toBeGreaterThan(48)
    await next.click()
    await expect(next.locator('svg')).toHaveAttribute('data-icon', 'arrow-right')
    await next.click()
    await expect(next.locator('svg')).toHaveAttribute('data-icon', 'undo')
    await next.click()
    await expect(next.locator('svg')).toHaveAttribute('data-icon', 'undo')
    await expect(next.locator('svg path')).toHaveAttribute('d', /^M/)
    expect(fontRequests).toEqual([])
    await expect(page.getByRole('button', { name: 'Next trace state', exact: true })).toBeEnabled()
})

test('multi-state next icon follows the last visible state', async ({ page }) => {
    await load(page, 'trace.json')
    await page.evaluate(() => window.visualizer.setTraceStates(2))
    const next = page.getByRole('button', { name: 'Next trace state' })
    await expect(next.locator('svg')).toHaveAttribute('data-icon', 'arrow-right')
    await next.click()
    await expect(next.locator('svg')).toHaveAttribute('data-icon', 'undo')
    await next.click()
    await expect(next.locator('svg')).toHaveAttribute('data-icon', 'undo')
})

test('trace overview shows the loop and navigates to a selected state', async ({ page }) => {
    await load(page, 'trace.json')
    const overview = page.locator('.alloy-trace-overview')
    await expect(overview).toBeVisible()
    await expect(overview.locator('.alloy-trace-overview-state')).toHaveCount(3)
    await expect(overview.locator('.alloy-trace-overview-arrow')).toHaveCount(3)
    const offset = await page.evaluate(() => {
        const svg = document.querySelector('.alloy-trace-overview')
        const states = [...svg.querySelectorAll('.alloy-trace-overview-state circle')]
        const first = states[0].getBoundingClientRect()
        const last = states.at(-1).getBoundingClientRect()
        const canvas = document.querySelector('.visualizer-canvas').getBoundingClientRect()
        return (first.left + first.width / 2 + last.left + last.width / 2) / 2 - (canvas.left + canvas.width / 2)
    })
    expect(Math.abs(offset)).toBeLessThan(1)
    await overview.getByRole('button', { name: 'Go to trace position 2 (state 2)' }).click()
    await expect(page.locator('.alloy-trace-current')).toHaveText('2')
    await page.evaluate(() => window.visualizer.setTraceStates(2))
    await expect(overview.locator('.alloy-trace-overview-state.is-visible')).toHaveCount(2)
    await load(page, 'instance.json')
    await expect(overview).toBeHidden()
})

test('trace overview unrolls the loop without covering the graph', async ({ page }) => {
    await load(page, 'trace.json')
    const overview = page.locator('.alloy-trace-overview')
    const next = page.getByRole('button', { name: 'Next trace state' })
    for (let step = 0; step < 5; step++) await next.click()
    await expect(overview.locator('.alloy-trace-overview-state text')).toHaveText(['0', '1', '2', '1', '2', '1'])
    await expect(page.locator('.alloy-trace-current')).toHaveText('1')
    const separated = await page.evaluate(() => {
        const overview = document.querySelector('.alloy-trace-overview').getBoundingClientRect()
        const graph = document.querySelector('.visualizer-graph').getBoundingClientRect()
        return overview.bottom <= graph.top
    })
    expect(separated).toBe(true)
    await page.getByRole('button', { name: 'Previous trace state' }).click()
    await expect(page.locator('.alloy-trace-current')).toHaveText('2')
})

test('one-state self-loop leaves the atom inside its graph viewport', async ({ page }) => {
    await page.addStyleTag({ content: '.visualizer-canvas { height: 400px }' })
    await page.evaluate(() => window.visualizer.setDocument({
        states: [{ types: [
            { name: 'univ', parent: null, atoms: ['a$0'] },
            { name: 'a', parent: 'univ', atoms: ['a$0'] }
        ], sets: [], rels: [] }], loop: 0
    }))
    await settle(page)
    const sizes = await page.evaluate(() => {
        const cy = window.testGraph
        return { zoom: cy.zoom(), graph: document.querySelector('.visualizer-graph').getBoundingClientRect().toJSON(),
            canvas: document.querySelector('.visualizer-canvas').getBoundingClientRect().toJSON(),
            node: cy.nodes().first().renderedBoundingBox() }
    })
    expect(sizes.node.y1).toBeGreaterThanOrEqual(0)
    expect(sizes.node.y2).toBeLessThanOrEqual(sizes.graph.height)
    expect(sizes.graph.bottom).toBeLessThanOrEqual(sizes.canvas.bottom)
    await expect(page.locator('.alloy-trace-overview-arrow').last())
        .toHaveAttribute('d', /^M 31 33 C 56 -5, -12 -5, 13 33$/)
    await expect(page.getByRole('button', { name: 'Next trace state' }).locator('svg'))
        .toHaveAttribute('data-icon', 'undo')
})

test('projection assignments survive document replacement and preference restoration', async ({ page }) => {
    await load(page, 'instance.json')
    await page.evaluate(() => window.visualizer.projection.setProjection({ Person: 'Person$1' }))
    const saved = await page.evaluate(() => window.visualizer.preferences())
    expect(saved.projection).toEqual({ assignments: { Person: 'Person$1' } })

    await page.evaluate(async () => {
        const document = await (await fetch('/demo/examples/instance.json')).json()
        window.visualizer.setDocument(document)
    })
    expect(await page.evaluate(() => window.visualizer.projection.snapshot().assignments))
        .toEqual({ Person: 'Person$1' })

    await page.evaluate(async saved => {
        const instanceDocument = await (await fetch('/demo/examples/instance.json')).json()
        window.visualizer.destroy()
        const { createVisualizer } = await import('/src/index.js')
        window.visualizer = createVisualizer(document.getElementById('graph'), { preferences: saved })
        window.visualizer.setDocument(instanceDocument)
    }, saved)
    expect(await page.evaluate(() => window.visualizer.projection.snapshot().assignments))
        .toEqual({ Person: 'Person$1' })
})

test('higher-arity labels render distinctly, including parallel edges and a self-loop', async ({ page }) => {
    await load(page, 'higher-arity.json')
    const labels = await page.evaluate(() => window.testGraph.edges().map(edge => edge.style('label')))
    expect(labels).toEqual([
        'knows', 'visits [Day$0]', 'visits [Day$1]', 'visits [Day$0]',
        'books [Room$0,Day$0]', 'books [Room$1,Day$1]', 'between [Room$1]'
    ])
    await expectFitted(page)
})

test('higher-arity trace labels update and loop without moving the viewport', async ({ page }) => {
    await load(page, 'higher-arity-trace.json')
    const viewport = () => page.evaluate(() => ({ zoom: window.testGraph.zoom(), pan: window.testGraph.pan() }))
    const before = await viewport()
    const labels = () => page.evaluate(() => window.testGraph.edges().map(edge => edge.style('label')))
    expect(await labels()).toEqual(['visits [Day$0]', 'books [Room$0,Day$0]'])
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    await settle(page)
    expect(await labels()).toEqual(['visits [Day$1]', 'books [Room$1,Day$1]'])
    expect(await viewport()).toEqual(before)
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    await settle(page)
    expect(await labels()).toEqual(['visits [Day$0]', 'books [Room$0,Day$0]'])
    expect(await viewport()).toEqual(before)
})

test('Cytoscape 3 delivers node/edge/background interactions and every existing layout', async ({ page }) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await load(page, 'instance.json')
    await expect(page.locator('.alloy-trace-controls')).toBeHidden()
    await expect(page.locator('.alloy-projection-controls')).toBeHidden()
    await expectFitted(page)
    await page.evaluate(() => { window.testGraph.edges().first().emit('tap') })
    expect(await page.evaluate(() => window.testGraph.edges().first().selected())).toBe(true)
    expect(await page.evaluate(() => window.testGraph.edges().first().numericStyle('width'))).toBe(5)
    await page.evaluate(() => { window.testGraph.edges().first().emit('cxttap') })
    await expect(page.locator('.alloy-visualizer-menu')).toBeVisible()
    await expect(page.locator('.alloy-visualizer-menu')).toContainText('knows')
    await page.evaluate(() => { window.testGraph.nodes().first().emit('cxttap') })
    await expect(page.locator('.alloy-visualizer-menu')).toContainText('Person')
    for (const layout of ['breadthfirst', 'grid', 'circle', 'random', 'cocentric', 'cose']) {
        await page.evaluate(async name => {
            const graph = window.testGraph
            graph.emit('cxttap')
            const picker = document.querySelector('.changeLayoutPicker')
            await new Promise(resolve => {
                graph.one('layoutstop', resolve)
                picker.value = name
                picker.dispatchEvent(new Event('change', { bubbles: true }))
            })
        }, layout)
        await settle(page)
        await expectFitted(page)
    }
    expect(errors).toEqual([])
})

test('trace navigation preserves viewport and positions of temporarily absent atoms', async ({ page }) => {
    await load(page, 'trace.json')
    const viewport = await page.evaluate(() => ({ zoom: window.testGraph.zoom(), pan: window.testGraph.pan() }))
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    await settle(page)
    await expectFitted(page)
    expect(await page.evaluate(() => ({ zoom: window.testGraph.zoom(), pan: window.testGraph.pan() }))).toEqual(viewport)
    await page.evaluate(() => {
        const atom = window.testGraph.getElementById('Node$1')
        atom.position({ x: 320, y: 180 })
        atom.emit('free')
    })
    expect(await page.evaluate(() => window.preferenceChanges.at(-1).nodePositions['Node$1'])).toEqual({ x: 320, y: 180 })
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    expect(await page.evaluate(() => window.testGraph.getElementById('Node$1').length)).toBe(0)
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    expect(await page.evaluate(() => window.testGraph.getElementById('Node$1').position())).toEqual({ x: 320, y: 180 })
})

test('looping trace changes the displayed Node atoms', async ({ page }) => {
    await page.goto('/')
    await page.selectOption('#example', 'trace.json')
    await expect(page.locator('#status')).toHaveText('Loaded 3 states.')
    await settle(page)
    const nodes = () => page.evaluate(() => document.getElementById('graph')._cyreg.cy.nodes().map(node => node.id()).sort())
    expect(await nodes()).toEqual(['Node$0'])
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    expect(await nodes()).toEqual(['Node$0', 'Node$1'])
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    expect(await nodes()).toEqual(['Node$0'])
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    expect(await nodes()).toEqual(['Node$0', 'Node$1'])
})

test('demo displays a rolling two-state trace window in separate canvases', async ({ page }) => {
    await page.goto('/')
    await page.selectOption('#example', 'trace.json')
    await expect(page.locator('#status')).toHaveText('Loaded 3 states.')
    await page.getByRole('button', { name: 'Change visible states' }).click()
    const panes = page.locator('.alloy-trace-pane')
    await expect(panes).toHaveCount(2)
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.alloy-trace-pane-graph')]
        .map(surface => surface._cyreg.cy.nodes().map(node => node.id())))).toEqual([
        ['Node$0'], ['Node$0', 'Node$1']
    ])
    await expect(panes.locator('.alloy-trace-pane-label')).toHaveText(['0', '1'])
    await expect(page.locator('.alloy-trace-current')).toBeHidden()
    expect(await page.evaluate(() => [...document.querySelectorAll('.alloy-trace-pane')]
        .map(pane => ({ overflow: getComputedStyle(pane).overflow, bounds: pane.getBoundingClientRect().toJSON() }))
        .every((pane, slot, all) => pane.overflow === 'hidden'
            && (slot === 0 || all[slot - 1].bounds.right <= pane.bounds.left)))).toBe(true)
    const synced = await page.evaluate(() => {
        const [left, right] = [...document.querySelectorAll('.alloy-trace-pane-graph')]
            .map(surface => surface._cyreg.cy)
        left.viewport({ zoom: left.zoom() * 1.2, pan: { x: left.pan('x') + 15, y: left.pan('y') - 10 } })
        const view = cy => ({ zoom: cy.zoom(), center: {
            x: (cy.width() / 2 - cy.pan('x')) / cy.zoom(),
            y: (cy.height() / 2 - cy.pan('y')) / cy.zoom()
        } })
        return [view(left), view(right)]
    })
    expect(synced[1].zoom).toBeCloseTo(synced[0].zoom)
    expect(synced[1].center.x).toBeCloseTo(synced[0].center.x)
    expect(synced[1].center.y).toBeCloseTo(synced[0].center.y)
    const before = await page.evaluate(() => [...document.querySelectorAll('.alloy-trace-pane-graph')]
        .map(surface => ({ zoom: surface._cyreg.cy.zoom(), pan: surface._cyreg.cy.pan() })))
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    expect(await page.evaluate(() => [...document.querySelectorAll('.alloy-trace-pane-graph')]
        .map(surface => surface._cyreg.cy.nodes().map(node => node.id())))).toEqual([
        ['Node$0', 'Node$1'], ['Node$0']
    ])
    await expect(panes.locator('.alloy-trace-pane-label')).toHaveText(['1', '2'])
    expect(await page.evaluate(() => [...document.querySelectorAll('.alloy-trace-pane-graph')]
        .map(surface => ({ zoom: surface._cyreg.cy.zoom(), pan: surface._cyreg.cy.pan() })))).toEqual(before)
})

test('trace column control cycles and is hidden for static instances', async ({ page }) => {
    await page.goto('/')
    await page.selectOption('#example', 'instance.json')
    const columns = page.getByRole('button', { name: 'Change visible states' })
    await expect(columns).toBeHidden()
    await page.selectOption('#example', 'trace.json')
    await expect(columns).toBeVisible()
    for (const count of [2, 3, 4, 1]) {
        await columns.click()
        await expect(page.locator('.alloy-trace-pane:visible')).toHaveCount(count === 1 ? 0 : count)
    }
    for (const count of [4, 3, 2, 1]) {
        await columns.click({ button: 'right' })
        await expect(page.locator('.alloy-trace-pane:visible')).toHaveCount(count === 1 ? 0 : count)
    }
})

test('trace fitting keeps atoms clear of arrows without clipping the canvas', async ({ page }) => {
    await load(page, 'trace.json')
    const previous = page.getByRole('button', { name: 'Previous trace state', exact: true })
    const next = page.getByRole('button', { name: 'Next trace state', exact: true })
    for (const count of [1, 4]) {
        await page.evaluate(count => { window.visualizer.setTraceStates(count) }, count)
        const surface = page.locator(count === 1 ? '.visualizer-graph' : '.alloy-trace-window')
        await expect(surface).toBeVisible()
        await settle(page)
        const [left, graph, right] = await Promise.all([previous, surface, next].map(element => element.boundingBox()))
        expect(graph.x).toBeLessThan(left.x + left.width)
        expect(graph.x + graph.width).toBeGreaterThan(right.x)
        const bounds = await page.locator(count === 1 ? '.visualizer-graph' : '.alloy-trace-pane-graph')
            .evaluateAll(surfaces => surfaces.map(surface => {
                const x = surface.getBoundingClientRect().left
                const box = surface._cyreg.cy.nodes(':visible').renderedBoundingBox()
                return { left: x + box.x1, right: x + box.x2 }
            }))
        expect(bounds[0].left).toBeGreaterThanOrEqual(left.x + left.width)
        expect(bounds.at(-1).right).toBeLessThanOrEqual(right.x)
    }
})

test('opening a trace with a saved column count lays out the union directly', async ({ page }) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.evaluate(() => { window.visualizer.setTraceStates(2) })
    await load(page, 'trace.json')
    await expect(page.locator('.alloy-trace-pane:visible')).toHaveCount(2)
    await load(page, 'trace.json')
    await expect(page.locator('.alloy-trace-pane:visible')).toHaveCount(2)
    expect(errors).toEqual([])
})

test('dragging a repeated atom updates its shared position in every visible state', async ({ page }) => {
    await load(page, 'trace.json')
    await page.evaluate(() => window.visualizer.setTraceStates(2))
    await settle(page)
    const result = await page.evaluate(() => {
        const copies = [...document.querySelectorAll('.alloy-trace-pane-graph')]
            .map(surface => surface._cyreg.cy.getElementById('Node$0'))
        const second = copies[1]
        second.position({ x: second.position('x') + 50, y: second.position('y') + 20 })
        second.emit('free')
        return {
            positions: window.visualizer.snapshot().positions,
            gap: copies[1].position('x') - copies[0].position('x'),
            y: copies.map(node => node.position('y'))
        }
    })
    expect(result.positions['Node$0']).toBeDefined()
    expect(result.gap).toBe(0)
    expect(result.y[0]).toBe(result.y[1])
    await page.evaluate(() => window.visualizer.trace.next())
    expect(await page.evaluate(() => document.querySelector('.alloy-trace-pane-graph')
        ._cyreg.cy.getElementById('Node$0').position('y'))).toBe(result.y[0])
})

test('changing an established trace window reuses the shared layout', async ({ page }) => {
    await load(page, 'trace.json')
    expect(await page.evaluate(() => {
        try { window.visualizer.setTraceStates(0) } catch (error) { return error.name }
    })).toBe('RangeError')
    await page.evaluate(() => window.visualizer.setTraceStates(2))
    await expect(page.locator('.alloy-trace-pane')).toHaveCount(2)
    await expect(page.locator('.alloy-trace-window')).toBeVisible()
    await settle(page)
    const measurements = await page.evaluate(() => {
        const base = document.getElementById('graph')._cyreg.cy
        let layouts = 0
        const layout = base.layout.bind(base)
        base.layout = (...args) => { layouts++; return layout(...args) }
        window.visualizer.setTraceStates(3)
        const countAfterExpansion = document.querySelectorAll('.alloy-trace-pane').length
        window.visualizer.setTraceStates(1)
        return { layouts, countAfterExpansion, nodes: base.nodes().map(node => node.id()),
            state: window.visualizer.trace.index(), hidden: document.querySelector('.alloy-trace-window').hidden }
    })
    expect(measurements.layouts).toBe(0)
    expect(measurements.countAfterExpansion).toBe(3)
    expect(measurements).toEqual({ layouts: 0, countAfterExpansion: 3,
        nodes: ['Node$0'], state: 0, hidden: true })
    await expect(page.locator('.alloy-trace-window')).toBeHidden()
})

test('empty traces still display separate state panes', async ({ page }) => {
    const canvasMessage = page.locator('.visualizer-canvas > .alloy-empty-instance')
    await expect(canvasMessage).toBeHidden()
    await page.evaluate(() => window.visualizer.setTraceStates(2))
    await page.evaluate(() => window.visualizer.setDocument({
        states: [
            { types: [], sets: [], rels: [] },
            { types: [], sets: [], rels: [] }
        ], loop: 0
    }))
    const panes = page.locator('.alloy-trace-pane')
    await expect(panes).toHaveCount(2)
    await expect(panes.locator('.alloy-trace-pane-label')).toHaveText(['0', '1'])
    const paneMessages = panes.locator('.alloy-empty-instance')
    await expect(paneMessages).toHaveText(['No atoms in this instance.', 'No atoms in this instance.'])
    await expect(paneMessages.nth(0)).toBeVisible()
    await expect(paneMessages.nth(1)).toBeVisible()
    await expect(canvasMessage).toBeHidden()
    expect(await page.evaluate(() => document.querySelector('.alloy-trace-pane .alloy-empty-instance').getBoundingClientRect().top
        >= document.querySelector('.alloy-trace-overview').getBoundingClientRect().bottom)).toBe(true)
    await page.evaluate(() => window.visualizer.trace.next())
    await expect(panes.locator('.alloy-trace-pane-label')).toHaveText(['1', '0'])
    await page.evaluate(() => window.visualizer.setDocument({
        states: [{ types: [], sets: [], rels: [] }], loop: -1
    }))
    await expect(canvasMessage).toBeVisible()
    await load(page, 'instance.json')
    await expect(canvasMessage).toBeHidden()
})

test('mixed trace window labels only its empty pane', async ({ page }) => {
    await page.evaluate(() => window.visualizer.setTraceStates(2))
    await page.evaluate(() => window.visualizer.setDocument({ states: [
        { types: [], sets: [], rels: [] },
        { types: [{ name: 'A', parent: null, atoms: ['A$0'] }], sets: [], rels: [] }
    ], loop: 0 }))
    const messages = page.locator('.alloy-trace-pane .alloy-empty-instance')
    await expect(messages.nth(0)).toBeVisible()
    await expect(messages.nth(1)).toBeHidden()
    await page.evaluate(() => window.visualizer.trace.next())
    await expect(messages.nth(0)).toBeHidden()
    await expect(messages.nth(1)).toBeVisible()
})

test('empty message follows the visible trace state', async ({ page }) => {
    await page.evaluate(() => window.visualizer.setDocument({ states: [
        { types: [], sets: [], rels: [] },
        { types: [{ name: 'A', parent: null, atoms: ['A$0'] }], sets: [], rels: [] }
    ], loop: 0 }))
    const emptyMessage = page.locator('.alloy-empty-instance')
    await expect(emptyMessage).toBeVisible()
    await expect(emptyMessage).toHaveText('No atoms in this instance.')
    await page.evaluate(() => window.visualizer.trace.next())
    await expect(emptyMessage).toBeHidden()
    await page.evaluate(() => window.visualizer.trace.previous())
    await expect(emptyMessage).toBeVisible()
})

test('multi-state projection applies to each visible state without changing the source document', async ({ page }) => {
    await load(page, 'projection-trace.json')
    await page.evaluate(() => window.visualizer.setTraceStates(2))
    await settle(page)
    const before = await page.evaluate(() => window.visualizer.shareInstanceDocument())
    await page.evaluate(() => window.visualizer.projection.setProjection({ Person: 'Person$0' }))
    await settle(page)
    expect(await page.evaluate(() => [...document.querySelectorAll('.alloy-trace-pane-graph')]
        .every(surface => surface._cyreg.cy.nodes().length > 0))).toBe(true)
    expect(await page.evaluate(() => window.visualizer.shareInstanceDocument())).toEqual(before)
    await page.evaluate(() => window.visualizer.trace.next())
    expect(await page.evaluate(() => window.visualizer.projection.snapshot().assignments.Person)).toBe('Person$0')
})

test('looping trace updates after navigation during initial layout', async ({ page }) => {
    await page.goto('/')
    await page.selectOption('#example', 'instance.json')
    await expect(page.locator('#status')).toHaveText('Loaded 1 state.')
    await page.selectOption('#example', 'trace.json')
    await expect(page.locator('#status')).toHaveText('Loaded 3 states.')
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    await settle(page)
    expect(await page.evaluate(() => document.getElementById('graph')._cyreg.cy.nodes().map(node => node.id()).sort()))
        .toEqual(['Node$0', 'Node$1'])
    await expect.poll(() => page.evaluate(() => document.getElementById('graph')._cyreg.cy.nodes(':visible').map(node => node.id()).sort()))
        .toEqual(['Node$0', 'Node$1'])
})

test('overloaded skolem records have independent edge themes', async ({ page }) => {
    await page.goto('/test/browser/harness.html')
    await page.waitForFunction(() => window.visualizer && window.testGraph)
    await page.evaluate(() => window.visualizer.setDocument({
        states: [{
            types: [{ name: 'A', parent: null, atoms: ['A0', 'A1'] }], sets: [], rels: [],
            skolems: [
                { name: '$same', types: [['A', 'A']], atoms: [['A0', 'A1']] },
                { name: '$same', types: [['A', 'A']], atoms: [['A1', 'A0']] }
            ]
        }], loop: -1
    }))
    await settle(page)
    expect(await page.evaluate(() => window.testGraph.edges().map(edge => edge.data('skolemIndex')))).toEqual([0, 1])
    await page.evaluate(() => window.testGraph.edges().first().emit('cxttap'))
    const picker = page.locator('.alloy-visualizer-menu .changeAtomColorPicker')
    await picker.selectOption('#FF4136', { force: true })
    expect(await page.evaluate(() => window.testGraph.edges().map(edge => edge.style('line-color'))))
        .toEqual(['rgb(255,65,54)', 'rgb(0,116,217)'])
    expect(await page.evaluate(() => window.visualizer.preferences().relationSettings.edgeColors
        .find(setting => setting.color === '#FF4136')?.relation)).toBe('skolem:0:$same')
})

test('projection refits the canvas and only exposes navigation while projected', async ({ page }) => {
    await load(page, 'instance.json')
    await page.evaluate(() => window.visualizer.projection.setProjection({ Person: 'Person$0' }))
    await settle(page)
    await expect(page.locator('.alloy-projection-controls')).toBeVisible()
    await expect(page.locator('.projection-focused-atom')).toHaveText('Person0')
    expect(await page.evaluate(() => window.testGraph.getElementById('Room$0').length)).toBe(1)
    await expectFitted(page)
    await page.evaluate(() => { window.testGraph.zoom(100); window.testGraph.pan({ x: 9000, y: 9000 }) })
    await page.getByRole('button', { name: 'Next Person atom' }).click()
    await settle(page)
    await expectFitted(page)
    expect(await page.evaluate(() => window.testGraph.zoom())).toBeLessThan(100)
    await page.evaluate(() => window.visualizer.projection.clear())
    await settle(page)
    await expect(page.locator('.alloy-projection-controls')).toBeHidden()
    await expectFitted(page)
})

test('two mounted components navigate independently and clean up on remount', async ({ page }) => {
    await load(page, 'trace.json')
    await page.evaluate(async () => {
        const { createVisualizer } = await import('/src/index.js')
        const host = document.createElement('section')
        host.id = 'second-host'
        host.style.cssText = 'width: 600px; height: 400px'
        const graph = document.createElement('div')
        host.append(graph)
        document.body.append(host)
        window.secondVisualizer = createVisualizer(graph)
        window.secondVisualizer.setDocument(await (await fetch('/demo/examples/trace.json')).json())
    })
    await settle(page)
    const second = page.locator('#second-host')
    await second.getByRole('button', { name: 'Next trace state', exact: true }).click()
    expect(await page.evaluate(() => [window.visualizer.trace.index(), window.secondVisualizer.trace.index()])).toEqual([0, 1])
    expect(await page.evaluate(() => {
        const ids = [...document.querySelectorAll('[id]')].map(element => element.id)
        return ids.length === new Set(ids).size
    })).toBe(true)
    await page.evaluate(async () => {
        window.secondVisualizer.destroy()
        window.secondVisualizer.destroy()
        const host = document.getElementById('second-host')
        window.destroyedClasses = [host.classList.contains('visualizer-canvas'), host.firstElementChild.classList.contains('visualizer-graph')]
        const { createVisualizer } = await import('/src/index.js')
        window.secondVisualizer = createVisualizer(host.firstElementChild)
    })
    expect(await page.evaluate(() => window.destroyedClasses)).toEqual([false, false])
    await expect(second.locator('.alloy-visualizer-controls')).toHaveCount(1)
    await expect(second.locator('.alloy-visualizer-menu')).toHaveCount(1)
    await expect(page.locator('.alloy-trace-controls').first()).toBeVisible()
})

test('invalid document replacements preserve the document and saved positions', async ({ page }) => {
    await load(page, 'instance.json')
    const before = await page.evaluate(() => window.visualizer.snapshot())
    const message = await page.evaluate(() => {
        try { window.visualizer.setDocument({ states: [], loop: -1 }) }
        catch (error) { return error.message }
    })
    expect(message).toContain('states must not be empty')
    expect(await page.evaluate(() => window.visualizer.snapshot())).toEqual(before)
    await load(page, 'trace.json')
    await page.getByRole('button', { name: 'Next trace state', exact: true }).click()
    expect(await page.evaluate(() => window.visualizer.trace.index())).toBe(1)
})

test('renderer follows host pane size changes', async ({ page }) => {
    await load(page, 'instance.json')
    await page.evaluate(() => {
        const host = document.getElementById('graph').parentElement
        host.style.width = '600px'
        host.style.height = '350px'
    })
    await expect.poll(() => page.evaluate(() => [window.testGraph.width(), window.testGraph.height()])).toEqual([598, 348])
})

test('shared union/skolem input renders inherited membership once and preserves projection UX', async ({ page }) => {
    await load(page, 'unions-and-skolems.json')
    const graph = await page.evaluate(() => ({
        nodes: window.testGraph.nodes().map(node => node.data()),
        edges: window.testGraph.edges().map(edge => edge.data())
    }))
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toHaveLength(6)
    expect(graph.nodes.find(node => node.id === 'A$0').subsetSigs).toContain('$witness:this/A')
    expect(new Set(graph.edges.filter(edge => edge.relation === 'r').map(edge => edge.owner))).toEqual(new Set(['this/X', 'this/C']))
    await expectFitted(page)
    await page.evaluate(() => window.visualizer.projection.setProjection({ 'this/A': 'A$0' }))
    await settle(page)
    expect(await page.evaluate(() => window.testGraph.nodes().map(node => node.id()))).toEqual(['B$0', 'C$0'])
    await expectFitted(page)
})
