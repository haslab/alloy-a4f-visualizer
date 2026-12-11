/** Serialize model-owned visualization preferences, including projection. */
export function serializePreferences(theme, positions, projection) {
    return {
        ...theme,
        nodePositions: positions || {},
        projection: projection || { assignments: {} }
    }
}

/** Resolve the initial trace state, preserving A4F's stored theme state when present. */
export function resolveInitialStateIndex(document, requestedIndex, legacyPreferences) {
    const states = document && (document.states || document.instance)
    if (!Array.isArray(states) || states.length === 0) return 0

    const index = requestedIndex === undefined
        ? legacyPreferences && legacyPreferences.currentState
        : requestedIndex
    if (!Number.isInteger(index)) return 0
    return Math.max(0, Math.min(index, states.length - 1))
}

/** Use a stored state only for the first document installed by this visualizer. */
export function createInitialStateResolver(legacyPreferences) {
    let pendingState = legacyPreferences && legacyPreferences.currentState
    return (document, requestedIndex) => {
        const index = resolveInitialStateIndex(document, requestedIndex, { currentState: pendingState })
        pendingState = undefined
        return index
    }
}
