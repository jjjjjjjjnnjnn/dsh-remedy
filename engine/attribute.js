const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
function typeFits(value, type) {
    switch (type) {
        case 'string':
            return typeof value === 'string';
        case 'number':
            return typeof value === 'number' && Number.isFinite(value);
        case 'integer':
            return typeof value === 'number' && Number.isInteger(value);
        case 'boolean':
            return typeof value === 'boolean';
        case 'null':
            return value === null;
        case 'array':
            return Array.isArray(value);
        case 'object':
            return isRecord(value);
        default:
            return true;
    }
}
function valueFits(value, spec) {
    if (!isRecord(spec))
        return true;
    if (Object.hasOwn(spec, 'const') && !Object.is(spec.const, value))
        return false;
    const allowed = spec.enum;
    if (Array.isArray(allowed) && (value === null || typeof value !== 'object')) {
        if (!allowed.some((candidate) => Object.is(candidate, value)))
            return false;
    }
    const declared = spec.type;
    const types = Array.isArray(declared) ? declared : typeof declared === 'string' ? [declared] : [];
    if (types.length === 0)
        return true;
    return types.some((candidate) => typeFits(value, candidate));
}
export function fragmentFit(argumentsText, declaration) {
    let value;
    try {
        value = JSON.parse(argumentsText.trim() === '' ? '{}' : argumentsText);
    }
    catch {
        return 'foreign';
    }
    if (!isRecord(value))
        return 'foreign';
    const schema = declaration.parameters;
    if (!isRecord(schema))
        return 'unproven';
    const required = Array.isArray(schema.required) ? schema.required : [];
    if (required.some((key) => typeof key === 'string' && !Object.hasOwn(value, key)))
        return 'foreign';
    const properties = isRecord(schema.properties) ? schema.properties : undefined;
    if (properties !== undefined) {
        if (schema.additionalProperties === false && Object.keys(value).some((key) => !Object.hasOwn(properties, key))) {
            return 'foreign';
        }
        for (const key of Object.keys(value)) {
            if (!Object.hasOwn(properties, key))
                continue;
            if (!valueFits(value[key], properties[key]))
                return 'foreign';
        }
        return 'fits';
    }
    return required.length > 0 ? 'fits' : 'unproven';
}
//# sourceMappingURL=attribute.js.map