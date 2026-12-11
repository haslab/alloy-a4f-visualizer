import { toRenderInstance } from './renderModel.js'
import { atomDisplayName } from './displayName.js'

export function instanceToGraph(inst) {
    inst = toRenderInstance(inst)
    const nodes = []
    const edges = []
    const signatures = []
    const atomTypes = new Map()

    ;(inst.types || []).forEach((sig) => {
        const parents = sig.parents
        signatures.push({ name: sig.name, parent: parents[0] || null, parents })
        ;(sig.atoms || []).forEach((atom) => {
            if (atomTypes.has(atom)) return
            atomTypes.set(atom, sig.name)
            nodes.push({
                group: 'nodes',
                classes: 'multiline-manual',
                data: { id: atom, type: sig.name, subsetSigs: [],
                    displayLabel: atomDisplayName(atom, sig.name, sig.atoms.length === 1 && !sig.isVar) }
            })
        })
    })

    ;(inst.sets || []).forEach((set) => {
        ;(set.atoms || []).forEach((atom) => {
            const node = nodes.find(candidate => candidate.data.id === atom)
            if (!node) return
            // Preserve A4F's persisted subset keys and inheritance: use the
            // member atom's concrete type, not the set's declared parents.
            const parent = node.data.type
            const subsetSig = `${set.name}:${parent}`
            if (!node.data.subsetSigs.includes(subsetSig)) node.data.subsetSigs.push(subsetSig)
            if (!signatures.some(sig => sig.name === subsetSig)) {
                signatures.push({ name: subsetSig, parent, parents: [parent], subset: true })
            }
        })
    })

    const rendered = new Set()
    ;(inst.rels || []).forEach((field) => {
        ;(field.atoms || []).forEach((relation) => {
            const key = JSON.stringify([field.skolem ? 'skolem' : 'field',
                field.skolem ? field.skolemIndex : field.owner, field.name, relation])
            if (rendered.has(key)) return
            rendered.add(key)
            edges.push({
                group: 'edges',
                selectable: true,
                data: {
                    relation: field.name,
                    owner: field.owner,
                    ...(field.skolem ? { skolemIndex: field.skolemIndex } : {}),
                    source: relation[0],
                    target: relation[relation.length - 1],
                    atoms: relation,
                    parent_sig: atomTypes.get(relation[0])
                }
            })
        })
    })

    return { nodes, edges, signatures }
}
