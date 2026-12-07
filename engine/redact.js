const RE_API_KEY = /\bsk-[A-Za-z0-9_-]{16,}\b/g;
const RE_BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi;
const RE_ASSIGNMENT = /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password)\b(\s*[:=]\s*["']?)[^\s"',}]{8,}/gi;
const RE_EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const RE_WINDOWS_HOME = /\b[A-Za-z]:(?:\\{1,2}|\/)(?:Users|users)(?:\\{1,2}|\/)[^\\/\s"']+/gi;
const RE_POSIX_HOME = /(^|[\s"'(=,:;\/])\/(?:home|Users)\/[^\/\s"']+/g;
const RE_ENCODED_HOME = /--(?:[A-Za-z]-)?(?:Users|home)-[A-Za-z0-9._]+(?:~[0-9A-Fa-f]{4})*(?=-)/g;
const RE_QUICK_ANY = /@|sk-|--|\/(?:home|Users)\/|[:=]|bearer\s/i;
const RE_BEARER_HINT = /bearer\s/i;
const RE_USERS_HINT = /users/i;
const KIND_ORDER = ['api-key', 'assignment', 'bearer', 'email', 'encoded-home', 'posix-home', 'windows-home'];
function kindsFromMask(mask) {
    if (mask === 0)
        return [];
    const out = [];
    for (let bit = 0; bit < KIND_ORDER.length; bit += 1) {
        if ((mask & (1 << bit)) !== 0)
            out.push(KIND_ORDER[bit]);
    }
    return out;
}
function redactCore(text) {
    if (text.length < 6 || !RE_QUICK_ANY.test(text)) {
        return { text, replacements: 0, mask: 0 };
    }
    let output = text;
    let replacements = 0;
    let mask = 0;
    if (output.includes('sk-')) {
        output = output.replace(RE_API_KEY, () => {
            replacements += 1;
            mask |= 1;
            return 'sk-***';
        });
    }
    if (RE_BEARER_HINT.test(output)) {
        output = output.replace(RE_BEARER, (_m, p1) => {
            replacements += 1;
            mask |= 4;
            return `${p1}***`;
        });
    }
    const hasColon = output.includes(':');
    const hasAssign = hasColon || output.includes('=');
    if (hasAssign) {
        output = output.replace(RE_ASSIGNMENT, (_m, p1, p2) => {
            replacements += 1;
            mask |= 2;
            return `${p1}${p2}***`;
        });
    }
    if (output.includes('@')) {
        output = output.replace(RE_EMAIL, () => {
            replacements += 1;
            mask |= 8;
            return '***@***';
        });
    }
    if (hasColon && RE_USERS_HINT.test(output)) {
        output = output.replace(RE_WINDOWS_HOME, () => {
            replacements += 1;
            mask |= 64;
            return '<home>';
        });
    }
    if (output.includes('/home/') || output.includes('/Users/')) {
        output = output.replace(RE_POSIX_HOME, (_m, p1) => {
            replacements += 1;
            mask |= 32;
            return `${p1}<home>`;
        });
    }
    if (output.includes('--')) {
        output = output.replace(RE_ENCODED_HOME, () => {
            replacements += 1;
            mask |= 16;
            return '--<home-encoded>';
        });
    }
    return { text: output, replacements, mask };
}
export function redact(text) {
    const res = redactCore(text);
    return {
        text: res.text,
        summary: { replacements: res.replacements, kinds: kindsFromMask(res.mask) },
    };
}
export function redactValue(value) {
    let replacements = 0;
    let mask = 0;
    const walk = (input) => {
        if (typeof input === 'string') {
            const res = redactCore(input);
            replacements += res.replacements;
            mask |= res.mask;
            return res.text;
        }
        if (Array.isArray(input))
            return input.map(walk);
        if (input !== null && typeof input === 'object') {
            const src = input;
            const out = {};
            for (const key in src) {
                if (Object.hasOwn(src, key))
                    out[key] = walk(src[key]);
            }
            return out;
        }
        return input;
    };
    return { value: walk(value), summary: { replacements, kinds: kindsFromMask(mask) } };
}
//# sourceMappingURL=redact.js.map