import { normalizeInstance } from './schema.js'

// Private render/projection representation, not another supported wire format.
const renderState = Symbol('alloy-a4f-render-state')
export function markRenderInstance(instance) {
    Object.defineProperty(instance, renderState, { value: true })
    return instance
}

/** Lower shared input to the typed variants used by the extracted A4F renderer. */
export function toRenderInstance(value) {
    if (value?.[renderState]) return value
    const source = normalizeInstance(value)
    const membership = new Map([...source.types, ...source.sets].map(sig => [sig.name, new Set(sig.atoms)]))
    // XML/JSON now contains full membership. The original renderer associates
    // each atom only with its most specific primitive signature.
    const types = source.types.map(sig => {
        const inherited = new Set(source.types.filter(child => child.parent === sig.name).flatMap(child => child.atoms))
        return { ...sig, parents: sig.parent === null ? [] : [sig.parent],
            atoms: sig.atoms.filter(atom => !inherited.has(atom)) }
    })
    const byName = new Map([...source.types, ...source.sets].map(sig => [sig.name, sig]))
    const primitiveNames = new Set(source.types.map(sig => sig.name))
    const primitiveParents = (name, seen = new Set()) => {
        if (primitiveNames.has(name)) return [name]
        if (seen.has(name)) return []
        const next = new Set([...seen, name])
        return [...new Set((byName.get(name)?.parents || []).flatMap(parent => primitiveParents(parent, next)))]
    }
    // Alloy's visualization model represents each subset as separately typed
    // variants. Retain that internal form so projection removes only the
    // variant belonging to a projected primitive type.
    const sets = source.sets.flatMap(sig => primitiveParents(sig.name).map(parent => ({
        ...sig, parents: [parent], atoms: sig.atoms.filter(atom => membership.get(parent)?.has(atom))
    })))
    const rels = []
    const flatten = (relation, skolem = false, skolemIndex) => {
        for (const declared of relation.types) {
            const alternatives = declared.reduce((prefixes, name) => prefixes.flatMap(prefix =>
                primitiveParents(name).map(type => [...prefix, type])), [[]])
            for (const alternative of alternatives) {
                const atoms = relation.atoms.filter(tuple => declared.every((type, column) => membership.get(type)?.has(tuple[column]))
                    && alternative.every((type, column) => membership.get(type)?.has(tuple[column])))
                    .map(tuple => tuple.slice())
                if (alternative.length === 1) {
                    sets.push({ name: relation.name, parents: alternative.slice(), atoms: [...new Set(atoms.map(tuple => tuple[0]))] })
                } else {
                    rels.push({ ...relation, ...(skolem ? { skolem: true, skolemIndex } : {}),
                        types: alternative.slice(), arity: alternative.length, atoms })
                }
            }
        }
    }
    source.rels.forEach(relation => flatten(relation))
    const skolems = source.skolems || []
    skolems.forEach((relation, index) => flatten(relation, true, index))
    return markRenderInstance({ types, sets, rels })
}
