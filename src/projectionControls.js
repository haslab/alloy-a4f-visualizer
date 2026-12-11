import { iconMarkup } from './icons.js'
import { atomDisplayName, displayName } from './displayName.js'

/**
 * Per-type projection navigation. Each projected type owns an independent
 * focused-atom control; the controller remains the source of assignments.
 */
export function createProjectionControls(container, { controller, atomsForType } = {}) {
    if (!container || !controller || typeof atomsForType !== 'function') {
        throw new TypeError('A container, projection controller, and atom lookup are required')
    }

    container.classList.add('alloy-projection-controls')

    function render() {
        const assignments = controller.snapshot().assignments
        const types = Object.keys(assignments)
        container.hidden = types.length === 0
        container.replaceChildren(...types.map(type => {
            const group = document.createElement('div')
            group.className = 'projection-type-control'
            group.setAttribute('role', 'group')
            group.setAttribute('aria-label', `Projection for ${displayName(type)}`)

            const label = document.createElement('span')
            label.className = 'projection-type-label'
            label.textContent = displayName(type)

            const atoms = atomsForType(type)
            const index = atoms.indexOf(assignments[type])
            const previous = document.createElement('button')
            previous.type = 'button'
            previous.className = 'cbutton projection-atom-button'
            previous.setAttribute('aria-label', `Previous ${displayName(type)} atom`)
            previous.innerHTML = iconMarkup('step-backward')
            previous.disabled = index <= 0
            previous.addEventListener('click', () => controller.selectPrevious(type, atomsForType(type)))

            const atom = document.createElement('span')
            atom.className = 'projection-focused-atom'
            atom.setAttribute('aria-live', 'polite')
            atom.textContent = atomDisplayName(assignments[type], type, atoms.length === 1)

            const next = document.createElement('button')
            next.type = 'button'
            next.className = 'cbutton projection-atom-button'
            next.setAttribute('aria-label', `Next ${displayName(type)} atom`)
            next.innerHTML = iconMarkup('step-forward')
            next.disabled = index < 0 || index >= atoms.length - 1
            next.addEventListener('click', () => controller.selectNext(type, atomsForType(type)))

            group.append(label, previous, atom, next)
            return group
        }))
    }

    const unsubscribe = controller.subscribe(render)
    render()

    return {
        element: container,
        update: render,
        destroy() {
            unsubscribe()
            container.replaceChildren()
            container.hidden = true
        }
    }
}
