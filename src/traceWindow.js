/** Indices in a rolling trace window, following its loop after the last state. */
export function traceWindowIndices(document, start, count) {
    if (document.loop < 0) return [0]
    const indices = []
    for (let slot = 0; slot < count; slot++) {
        indices.push(traceStateAt(document.states.length, document.loop, start + slot))
    }
    return indices
}

export function traceStateAt(length, loop, position) {
    return position < length ? position : loop + (position - length) % (length - loop)
}

