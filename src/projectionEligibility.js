/** Whether a signature is eligible for Alloy GUI-style projection. */
export function isProjectableType(instance, typeName) {
    const signature = (instance?.types || []).find(type => type.name === typeName)
    return Boolean(signature && signature.parent === 'univ' && signature.isVar !== true)
}
