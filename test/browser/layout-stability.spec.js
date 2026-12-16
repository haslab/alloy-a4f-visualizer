import { test, expect } from '@playwright/test'

test('revisiting a trace document preserves its layout and viewport', async ({ page }) => {
  await page.goto('/test/browser/harness.html')
  await page.waitForFunction(() => window.testGraph)
  const measurements = await page.evaluate(async () => {
    const cy = window.testGraph
    const atoms = ['a$0', 'a$1', 'a$2']
    const types = [
      { name: 'univ', parent: null, atoms },
      { name: 'this/a', parent: 'univ', atoms }
    ]
    const relation = tuples => ({ name: 'r', owner: 'this/a', types: [['this/a', 'this/a']], atoms: tuples })
    const doc = tuples => ({ loop: 0, states: [
      { types, sets: [], rels: [relation(tuples)] },
      { types, sets: [], rels: [relation(tuples.slice().reverse())] }
    ] })
    const first = doc([['a$0','a$1'],['a$1','a$2'],['a$2','a$0'],['a$0','a$0']])
    const second = doc([['a$0','a$1'],['a$1','a$0'],['a$1','a$1'],['a$1','a$2']])
    const output = []
    let fits = 0
    const viewport = cy.viewport.bind(cy)
    cy.viewport = (...args) => { fits++; return viewport(...args) }
    for (const [label, document] of [['first', first], ['second', second], ['first-again', first], ['second-again', second]]) {
      const before = fits
      window.visualizer.setDocument(document)
      await new Promise(resolve => setTimeout(resolve, 120))
      output.push({ label, fitCalls: fits - before, zoom: cy.zoom(), pan: cy.pan(), nodes: cy.nodes().map(node => ({id:node.id(),pos:node.position(),width:node.width(),renderedWidth:node.renderedWidth()})), bounds:cy.elements().boundingBox() })
    }
    return output
  })
  expect(measurements[2]).toEqual({ ...measurements[0], label: 'first-again' })
  expect(measurements[3]).toEqual({ ...measurements[1], label: 'second-again' })
  expect(measurements.map(measurement => measurement.fitCalls)).toEqual([1, 1, 1, 1])
})
