// Test-data migration helper only. Production accepts the shared format alone.
export function fixtureState(input) {
    const state = structuredClone(input)
    state.types = state.types.map(({ parents, ...sig }) => {
        if (!Object.hasOwn(sig, 'parent')) {
            if (parents.length > 1) throw new TypeError('Primitive fixture types require a single parent')
            sig.parent = parents[0] ?? null
        }
        return sig
    })
    state.rels = state.rels.map(relation => ({ ...relation,
        owner: relation.owner ?? relation.types[0],
        types: typeof relation.types[0] === 'string' ? [relation.types] : relation.types }))
    if (!state.types.some(sig => sig.name === 'univ') && state.types.some(sig => sig.parent === 'univ')) {
        state.types.push({ name: 'univ', parent: null, atoms: [] })
    }
    let changed = true
    while (changed) {
        changed = false
        for (const child of state.types) {
            if (child.parent !== null) {
                const parent = state.types.find(sig => sig.name === child.parent)
                if (!parent) continue
                const atoms = [...new Set([...parent.atoms, ...child.atoms])]
                if (atoms.length !== parent.atoms.length) { parent.atoms = atoms; changed = true }
            }
        }
    }
    return state
}
