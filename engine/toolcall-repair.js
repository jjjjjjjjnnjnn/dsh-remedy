import { closeMissingDelimiter } from './closer.js';
import { splitTopLevelJsonObjects } from './json-split.js';
import { resealToolCallArguments } from './reseal.js';
const DEFAULT_MAX_CALLS = 8;
export { DEFAULT_MAX_CALLS };
function reject(code, detail) {
    return { status: 'rejected', code, detail };
}
const isBlank = (s) => {
    if (s.length === 0)
        return true;
    const c = s.charCodeAt(0);
    return (c <= 32 || c > 127) && s.trim() === '';
};
function uniqueId(base, taken) {
    if (!taken.has(base)) {
        taken.add(base);
        return base;
    }
    let suffix = 2;
    while (taken.has(`${base}-${suffix}`))
        suffix += 1;
    const id = `${base}-${suffix}`;
    taken.add(id);
    return id;
}
export function repairToolCallArguments(call, options = {}) {
    if (options.truncated === true) {
        return reject('truncated', 'finish reason is length: the tail was cut, not fused');
    }
    if (isBlank(call.id)) {
        return reject('missing-id', 'a synthetic call cannot be traced without an id');
    }
    if (isBlank(call.name)) {
        return reject('missing-name', 'a synthetic call cannot be dispatched without a tool name');
    }
    const text = call.arguments;
    if (isBlank(text)) {
        return { status: 'unchanged', code: 'empty-arguments', calls: [call] };
    }
    const split = splitTopLevelJsonObjects(text);
    if (!split.ok) {
        if (split.code === 'not-an-object') {
            try {
                JSON.parse(text);
                return { status: 'unchanged', code: 'already-valid', calls: [call] };
            }
            catch {
            }
        }
        const closer = closeMissingDelimiter(text);
        if (closer.status === 'closed') {
            return {
                status: 'repaired',
                code: 'closed',
                calls: [{ id: call.id, name: call.name, arguments: closer.text }],
                fragments: 1,
                key: `${closer.delimiter}@${closer.at}`,
            };
        }
        const why = closer.status === 'refused' ? `${split.code}: ${split.detail}; closer: ${closer.detail}` : `${split.code}: ${split.detail}`;
        return reject('not-an-object-sequence', why);
    }
    if (split.slices.length === 1) {
        try {
            JSON.parse(text);
            return { status: 'unchanged', code: 'already-valid', calls: [call] };
        }
        catch {
        }
        const reseal = resealToolCallArguments(text);
        if (reseal.status !== 'resealed') {
            return reject('single-object', `the text is one object; ${reseal.detail}`);
        }
        return {
            status: 'repaired',
            code: 'resealed',
            calls: [{ id: call.id, name: call.name, arguments: reseal.text }],
            fragments: 1,
            key: reseal.key,
        };
    }
    const maxCalls = options.maxCalls ?? DEFAULT_MAX_CALLS;
    if (split.slices.length > maxCalls) {
        return reject('too-many-calls', `${split.slices.length} objects exceeds the ceiling of ${maxCalls}`);
    }
    const values = [];
    for (let index = 0; index < split.slices.length; index += 1) {
        const slice = split.slices[index];
        let value;
        try {
            value = JSON.parse(slice);
        }
        catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            return reject('unparsable-fragment', `fragment ${index} does not parse: ${detail}`);
        }
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
            return reject('fragment-not-object', `fragment ${index} is not a JSON object`);
        }
        values.push(value);
    }
    const taken = new Set(options.existingIds ?? []);
    taken.add(call.id);
    const calls = [];
    for (let index = 0; index < values.length; index += 1) {
        const id = index === 0 ? call.id : uniqueId(`${call.id}#remedy-${index}`, taken);
        calls.push({ id, name: call.name, arguments: JSON.stringify(values[index]) });
    }
    return { status: 'repaired', code: 'split', calls, fragments: values.length };
}
export function wouldRepair(call, options = {}) {
    return repairToolCallArguments(call, options).status === 'repaired';
}
//# sourceMappingURL=toolcall-repair.js.map