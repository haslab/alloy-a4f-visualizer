/** Shorten the main-module qualifier for display without changing JSON or theme keys. */
export function displayName(name) {
    return name.replace(/(^|:)this\//g, '$1')
}

/** AlloyAtom.getVizName(null, true), using the XML atom identity and primitive type. */
export function atomDisplayName(atom, type, singleton = false) {
    const name = displayName(type)
    const dollar = atom.lastIndexOf('$')
    if (dollar < 0) return atom
    const suffix = atom.slice(dollar + 1)
    const index = /^-?\d+$/.test(suffix) ? Number(suffix) : null
    if (name === 'Int' || name === 'seq/Int') return index === null ? atom : String(index)
    return singleton || index === null ? name : `${name}${index}`
}
