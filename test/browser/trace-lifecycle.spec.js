import { expect, test } from '@playwright/test'

test('trace navigation before the first layout frame keeps the union layout alive', async ({ page }) => {
    // Minimal form of the native past-function fixture, so this regression also
    // runs in ordinary CI without a separate format checkout.
    const state = linked => ({
        types: [{ name: 'A', parent: null, atoms: ['A0', 'A1'] }],
        sets: [],
        rels: [{ name: 'r', owner: 'A', types: [['A', 'A']], atoms: linked
            ? [['A0', 'A0'], ['A0', 'A1'], ['A1', 'A0'], ['A1', 'A1']] : [] }],
        skolems: [{ name: '$x', types: [['A']], atoms: linked ? [['A0'], ['A1']] : [] }]
    })
    const document = { states: [state(false), state(true), state(false), state(true)], loop: 2 }
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/test/browser/harness.html')
    await page.waitForFunction(() => window.visualizer && window.testGraph)
    await page.evaluate(document => {
        window.visualizer.setDocument(document)
        // Hosts may select a state immediately after supplying a document.
        for (let index = 0; index < document.states.length; index++) window.visualizer.trace.setIndex(index)
    }, document)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    expect(await page.evaluate(() => window.visualizer.trace.index())).toBe(document.states.length - 1)
    const shared = await page.evaluate(() => window.visualizer.shareInstanceDocument())
    expect(shared.loop).toBe(document.loop)
    expect(shared.states).toHaveLength(document.states.length)
    expect(shared.states.map(state => state.rels[0].atoms)).toEqual(document.states.map(state => state.rels[0].atoms))
    expect(await page.evaluate(() => window.testGraph.edges().length)).toBe(4)
    const viewport = await page.evaluate(() => ({ zoom: window.testGraph.zoom(), pan: window.testGraph.pan() }))
    await page.evaluate(() => window.visualizer.trace.setIndex(0))
    expect(await page.evaluate(() => window.testGraph.edges().length)).toBe(0)
    expect(await page.evaluate(() => ({ zoom: window.testGraph.zoom(), pan: window.testGraph.pan() }))).toEqual(viewport)
    await page.evaluate(document => {
        window.visualizer.setDocument(document)
        window.visualizer.trace.next()
        window.visualizer.setDocument({ states: [{
            types: [{ name: 'Replacement', parent: null, atoms: ['new'] }], sets: [], rels: []
        }], loop: -1 })
    }, document)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    expect(await page.evaluate(() => window.testGraph.nodes().map(node => node.id()))).toEqual(['new'])
    expect(await page.evaluate(() => window.testGraph.edges().length)).toBe(0)
    expect(errors).toEqual([])
})

