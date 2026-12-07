export const EFFORT_ORDER = ['off', 'low', 'high', 'xhigh', 'max'];
export function supportedEfforts(capability) {
    const reasoning = capability.reasoning;
    if (reasoning === undefined)
        return ['off'];
    const map = reasoning.thinkingLevelMap;
    if (map === undefined || Object.keys(map).length === 0) {
        return reasoning.efforts === undefined ? ['off'] : [...reasoning.efforts];
    }
    return EFFORT_ORDER.filter((level) => {
        const mapped = map[level];
        if (mapped === null)
            return false;
        if (level === 'xhigh' || level === 'max')
            return mapped !== undefined;
        return true;
    });
}
export function preflightEffort(declared, capability) {
    const supported = supportedEfforts(capability);
    if (declared === undefined || declared === '') {
        const fallback = capability.reasoning?.defaultEffort;
        return { verdict: 'ok', effective: fallback, supported };
    }
    if (supported.includes(declared)) {
        return { verdict: 'ok', effective: declared, supported };
    }
    if (capability.reasoning === undefined) {
        const suggestion = supported.includes('off') ? 'off' : undefined;
        return {
            verdict: 'refuse',
            effective: declared,
            supported,
            reason: `the model carries no reasoning metadata, so the adapter accepts only ${supported.join('/')}`,
            ...(suggestion === undefined ? {} : { suggestion }),
        };
    }
    const declaredAt = EFFORT_ORDER.indexOf(declared);
    const lower = declaredAt === -1
        ? []
        : supported.filter((level) => EFFORT_ORDER.indexOf(level) <= declaredAt);
    const suggestion = lower.length > 0 ? lower[lower.length - 1] : supported[supported.length - 1];
    return {
        verdict: 'refuse',
        effective: declared,
        supported,
        reason: `the adapter's declared efforts are ${supported.join('/')}, and the request asks for "${declared}"`,
        ...(suggestion === undefined ? {} : { suggestion }),
    };
}
export function describePreflight(provider, model, decision) {
    if (decision.verdict === 'ok')
        return `${provider}/${model}: effort "${decision.effective ?? '(default)'}" is accepted`;
    const tail = decision.suggestion === undefined ? '' : `; the nearest accepted level is "${decision.suggestion}"`;
    return `${provider}/${model}: ${decision.reason}${tail}`;
}
//# sourceMappingURL=preflight.js.map