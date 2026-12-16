import { iconMarkup } from './icons.js'
import { traceStateAt } from './traceWindow.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
let nextOverviewId = 0

function svgElement(name, attributes = {}) {
    const element = document.createElementNS(SVG_NS, name)
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
    return element
}

/**
 * Renders navigation controls for the states of one Alloy trace.
 *
 * The host remains responsible for rendering the selected state. The controls
 * only navigate the supplied trace controller and report the new state.
 */
export function createTraceControls(container, {
    controller,
    onChange,
    visibleStates = () => 1,
    onVisibleStatesChange,
    previousLabel = 'Previous trace state',
    nextLabel = 'Next trace state'
} = {}) {
    if (!container || !controller) throw new TypeError('A container and trace controller are required')

    const previous = document.createElement('button')
    previous.type = 'button'
    previous.className = 'cbutton alloy-trace-previous'
    previous.setAttribute('aria-label', previousLabel)
    previous.innerHTML = iconMarkup('arrow-left')

    const next = document.createElement('button')
    next.type = 'button'
    next.className = 'cbutton alloy-trace-next'
    next.setAttribute('aria-label', nextLabel)

    const current = document.createElement('div')
    current.className = 'alloy-trace-current'
    current.setAttribute('aria-live', 'polite')

    const overview = svgElement('svg', { class: 'alloy-trace-overview', role: 'group', 'aria-label': 'Trace shape' })
    const columns = document.createElement('button')
    columns.type = 'button'
    columns.className = 'alloy-trace-columns'
    columns.setAttribute('aria-label', 'Change visible states')
    columns.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="2" y="4" width="9" height="16" rx="1"/><rect x="13" y="4" width="9" height="16" rx="1"/></svg>'
    columns.addEventListener('click', () => onVisibleStatesChange(visibleStates() % 4 + 1))
    columns.addEventListener('contextmenu', event => {
        event.preventDefault()
        onVisibleStatesChange((visibleStates() + 2) % 4 + 1)
    })
    const markerId = `alloy-trace-arrow-${nextOverviewId++}`
    container.replaceChildren(previous, next, current, overview, columns)

    function renderOverview(index) {
        const length = controller.length()
        const loop = controller.loop()
        const spacing = 44
        const radius = 13
        const position = controller.position()
        const total = Math.max(length, position + visibleStates())
        const width = Math.min(7, total) * spacing
        const left = Math.max(0, Math.min(position * spacing - (width - spacing) / 2, total * spacing - width))
        overview.setAttribute('viewBox', `${left} 0 ${width} 72`)
        overview.replaceChildren()
        for (let state = 0; state < total - 1; state++) {
            overview.append(svgElement('path', {
                class: 'alloy-trace-overview-arrow',
                d: `M ${state * spacing + 30} 44 H ${(state + 1) * spacing + 9}`,
                'marker-end': `url(#${markerId})`
            }))
        }
        const end = (total - 1) * spacing + 22
        const target = (total - (length - loop)) * spacing + 22
        const loopPath = end === target
            ? `M ${end + 9} 33 C ${end + 34} -5, ${end - 34} -5, ${end - 9} 33`
            : `M ${end} 29 C ${end} 3, ${target} 3, ${target} 29`
        overview.append(svgElement('path', {
            class: 'alloy-trace-overview-arrow', d: loopPath,
            'marker-end': `url(#${markerId})`
        }))
        const defs = svgElement('defs')
        const marker = svgElement('marker', { id: markerId, markerWidth: 5, markerHeight: 5,
            refX: 4, refY: 2.5, orient: 'auto', markerUnits: 'strokeWidth' })
        marker.append(svgElement('path', { d: 'M 0 0 L 5 2.5 L 0 5 z' }))
        defs.append(marker)
        overview.prepend(defs)
        for (let state = 0; state < total; state++) {
            const labelIndex = traceStateAt(length, loop, state)
            const group = svgElement('g', {
                class: `alloy-trace-overview-state${state >= position && state < position + visibleStates() ? ' is-visible' : ''}`,
                role: 'button', tabindex: '0', 'aria-label': `Go to trace position ${state} (state ${labelIndex})`
            })
            group.append(svgElement('circle', { cx: state * spacing + 22, cy: 44, r: radius }))
            const label = svgElement('text', { x: state * spacing + 22, y: 44 })
            label.textContent = labelIndex
            group.append(label)
            group.addEventListener('click', () => controller.setPosition(state))
            group.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    controller.setPosition(state)
                }
            })
            overview.append(group)
        }
    }

    function render(state, index = controller.index()) {
        const hasState = controller.isTrace() && controller.length() > 0 && index >= 0
        container.hidden = !hasState
        previous.disabled = !controller.hasPrevious()
        next.disabled = !controller.hasNext()
        previous.hidden = !hasState
        next.hidden = !hasState
        current.hidden = !hasState
        current.textContent = hasState ? index : ''
        columns.hidden = !hasState
        container.style.setProperty('--alloy-trace-arrow-max-width', `${40 / visibleStates()}%`)
        columns.title = `${visibleStates()} parallel states · Click to cycle forward, right-click to cycle backward`
        if (hasState) renderOverview(index)
        else overview.replaceChildren()
        next.innerHTML = iconMarkup(hasState && controller.position() + visibleStates() - 1 >= controller.length() - 1 ? 'undo' : 'arrow-right')
    }

    function navigate(action) {
        const state = action()
        if (onChange) onChange(state, controller.index())
    }

    previous.addEventListener('click', () => navigate(() => controller.previous()))
    next.addEventListener('click', () => navigate(() => controller.next()))
    const unsubscribe = controller.subscribe(render)
    render(controller.current(), controller.index())

    return {
        element: container,
        navigationWidth: () => Math.max(previous.offsetWidth, next.offsetWidth),
        update: render,
        destroy() {
            unsubscribe()
            container.replaceChildren()
        }
    }
}
