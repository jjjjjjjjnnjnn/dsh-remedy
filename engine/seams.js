const SEAM_TEST = /[a-z][a-z0-9_-]*\/[a-z][a-z0-9_/-]*/;
const ON_CALL = /\bon\(\s*['"]([^'"]+)['"]/g;
const EMIT_CALL = /\bemit\(\s*['"]([^'"]+)['"]/g;
const PREPEND = /prepend\s*:\s*true/;
const OPTIONS_WINDOW = 600;
export function registrationsIn(text) {
    const hasOn = text.includes('on(') && (text.includes("'") || text.includes('"'));
    const hasEmit = text.includes('emit(') && (text.includes("'") || text.includes('"'));
    if (!hasOn && !hasEmit)
        return [];
    const found = [];
    const scan = (mode, pattern) => {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
            const seam = match[1] ?? '';
            if (!SEAM_TEST.test(seam))
                continue;
            const pAt = text.indexOf('prepend', match.index);
            const prepend = pAt !== -1 &&
                pAt < match.index + OPTIONS_WINDOW &&
                PREPEND.test(text.slice(match.index, match.index + OPTIONS_WINDOW));
            found.push({ seam, mode, prepend });
        }
    };
    if (hasOn)
        scan('on', ON_CALL);
    if (hasEmit)
        scan('emit', EMIT_CALL);
    return found;
}
export function reservedUsesIn(text, reserved) {
    return reserved.filter((name) => text.includes(name));
}
export function orderRegistrants(registrants) {
    const rank = (entry) => entry.load_index ?? Number.MAX_SAFE_INTEGER;
    const prepended = registrants.filter((entry) => entry.prepend).sort((a, b) => rank(b) - rank(a));
    const plain = registrants.filter((entry) => !entry.prepend).sort((a, b) => rank(a) - rank(b));
    return [...prepended, ...plain];
}
export function buildInventory(packages) {
    const bySeam = new Map();
    const warnings = [];
    for (const pkg of packages) {
        for (const registration of pkg.registrations) {
            const list = bySeam.get(registration.seam) ?? [];
            list.push({
                name: pkg.name,
                version: pkg.version,
                load_index: pkg.load_index,
                mode: registration.mode,
                prepend: registration.prepend,
                file: registration.file ?? null,
            });
            bySeam.set(registration.seam, list);
        }
        for (const name of pkg.reserved ?? []) {
            if (pkg.name === 'dsh-remedy' || pkg.name === 'dsh-remedy-core')
                continue;
            warnings.push(`${pkg.name}@${String(pkg.version)} uses the reserved name "${name}"`);
        }
    }
    const seams = [...bySeam.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([seam, registrants]) => ({
        seam,
        registrants: orderRegistrants(registrants),
        same_seam: registrants.length > 1,
    }));
    const conflicts = seams.filter((row) => row.same_seam).map((row) => {
        const outermost = row.registrants[0];
        return {
            seam: row.seam,
            order: row.registrants.map((entry) => `${entry.name}@${String(entry.version)}`),
            outermost: outermost === undefined ? null : `${outermost.name}@${String(outermost.version)}`,
            prepend_involved: row.registrants.some((entry) => entry.prepend),
            wraps: row.registrants.filter((entry) => entry.mode === 'on').length,
            observes: row.registrants.filter((entry) => entry.mode === 'emit').length,
        };
    });
    for (const conflict of conflicts) {
        warnings.push(`${conflict.seam}: ${String(conflict.order.length)} registrations, outermost ${String(conflict.outermost)}` +
            (conflict.prepend_involved ? ' (a prepend is involved, so load order alone does not decide)' : ''));
    }
    return { seams, conflicts, warnings };
}
//# sourceMappingURL=seams.js.map