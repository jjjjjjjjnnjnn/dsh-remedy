function fail(code, detail) {
    return { ok: false, code, detail };
}
export function splitTopLevelJsonObjects(text) {
    const len = text.length;
    const slices = [];
    let depth = 0;
    let start = -1;
    let inString = false;
    let escaped = false;
    for (let i = 0; i < len; i += 1) {
        const code = text.charCodeAt(i);
        if (inString) {
            if (escaped) {
                escaped = false;
            }
            else if (code === 92) {
                escaped = true;
            }
            else if (code === 34) {
                inString = false;
            }
            continue;
        }
        if (depth === 0) {
            if (code === 123) {
                depth = 1;
                start = i;
                continue;
            }
            if (code === 32 || code === 10 || code === 13 || code === 9)
                continue;
            if (code === 34)
                return fail('not-an-object', `string outside an object at offset ${i}`);
            if (code === 125 || code === 93) {
                return fail('unbalanced', `unexpected "${text[i]}" at offset ${i}`);
            }
            if (code === 91)
                return fail('not-an-object', `top-level array at offset ${i}`);
            if ((code === 11 || code === 12 || code > 127) && text[i].trim() === '')
                continue;
            return fail('not-an-object', `unexpected "${text[i]}" at offset ${i}`);
        }
        if (code === 34) {
            inString = true;
        }
        else if (code === 123 || code === 91) {
            depth += 1;
        }
        else if (code === 125 || code === 93) {
            depth -= 1;
            if (depth === 0) {
                slices.push(text.slice(start, i + 1));
                start = -1;
            }
        }
    }
    if (inString)
        return fail('unterminated-string', 'input ends inside a JSON string');
    if (depth !== 0)
        return fail('unbalanced', `input ends at depth ${depth}`);
    if (slices.length === 0)
        return fail('empty', 'no top-level JSON object found');
    return { ok: true, slices };
}
export function isFusedJsonObjectText(text) {
    const len = text.length;
    let depth = 0;
    let start = -1;
    let inString = false;
    let escaped = false;
    let firstStart = -1;
    let firstEnd = -1;
    let slices = null;
    for (let i = 0; i < len; i += 1) {
        const code = text.charCodeAt(i);
        if (inString) {
            if (escaped)
                escaped = false;
            else if (code === 92)
                escaped = true;
            else if (code === 34)
                inString = false;
            continue;
        }
        if (depth === 0) {
            if (code === 123) {
                depth = 1;
                start = i;
                continue;
            }
            if (code === 32 || code === 10 || code === 13 || code === 9)
                continue;
            if ((code === 11 || code === 12 || code > 127) && text[i].trim() === '')
                continue;
            return false;
        }
        if (code === 34) {
            inString = true;
        }
        else if (code === 123 || code === 91) {
            depth += 1;
        }
        else if (code === 125 || code === 93) {
            depth -= 1;
            if (depth === 0) {
                if (firstStart === -1) {
                    firstStart = start;
                    firstEnd = i + 1;
                }
                else {
                    if (slices === null)
                        slices = [text.slice(firstStart, firstEnd)];
                    slices.push(text.slice(start, i + 1));
                }
                start = -1;
            }
        }
    }
    if (inString || depth !== 0 || slices === null)
        return false;
    for (const slice of slices) {
        try {
            const value = JSON.parse(slice);
            if (value === null || typeof value !== 'object' || Array.isArray(value))
                return false;
        }
        catch {
            return false;
        }
    }
    return true;
}
//# sourceMappingURL=json-split.js.map