function requireArray(value, path) {
    if (!Array.isArray(value)) throw new TypeError(`${path} must be an array`)
}

function copyState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
        throw new TypeError('Each state must be an object')
    }
    for (const kind of ['types', 'sets', 'rels']) requireArray(state[kind], kind)
    if (state.skolems !== undefined) requireArray(state.skolems, 'skolems')
    const copyType = node => {
        requireArray(node?.atoms, 'type.atoms')
        return { ...node, atoms: node.atoms.slice() }
    }
    const copySet = node => {
        requireArray(node?.parents, 'set.parents')
        requireArray(node?.atoms, 'set.atoms')
        return { ...node, parents: node.parents.slice(), atoms: node.atoms.slice() }
    }
    const copyRelation = relation => {
        requireArray(relation?.types, 'relation.types')
        if (relation.types.length === 0) throw new TypeError('relation.types must not be empty')
        relation.types.forEach(alternative => requireArray(alternative, 'relation typing alternative'))
        requireArray(relation.atoms, 'relation.atoms')
        return {
            ...relation,
            arity: relation.types[0].length,
            types: relation.types.map(alternative => alternative.slice()),
            atoms: relation.atoms.map(tuple => tuple.slice())
        }
    }
    return {
        ...state,
        types: state.types.map(copyType),
        sets: state.sets.map(copySet),
        rels: state.rels.map(copyRelation),
        ...(state.skolems ? { skolems: state.skolems.map(copyRelation) } : {})
    }
}

/** Copy the canonical input used by the renderer; the format library owns validation. */
export function normalizeInstance(instance) {
    return copyState(instance)
}

export function normalizeDocument(document) {
    if (!document || typeof document !== 'object' || Array.isArray(document)) {
        throw new TypeError('Document must be an object')
    }
    requireArray(document.states, 'states')
    if (document.states.length === 0) throw new RangeError('states must not be empty')
    if (!Number.isInteger(document.loop)) throw new TypeError('loop must be an integer')
    if (document.loop < -1 || document.loop >= document.states.length) {
        throw new RangeError('loop must be -1 or an index into states')
    }
    if (document.loop === -1 && document.states.length !== 1) {
        throw new RangeError('An instance must have exactly one state')
    }
    return { ...document, states: document.states.map(copyState) }
}
