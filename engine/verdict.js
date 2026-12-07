export function judgeRemedy(counters) {
    const reasons = [];
    const resealed = counters.resealed ?? 0;
    const closed = counters.closed ?? 0;
    if (counters.streams === 0) {
        reasons.push('no stream passed through the wrapper: the seam is not mounted');
        return { state: 'unmeasured', headline: 'no measurement', reasons };
    }
    if (counters.fused === 0 && resealed === 0 && closed === 0) {
        reasons.push(`${counters.streams} stream(s) observed, no fused tool call`);
        if (counters.truncated > 0)
            reasons.push(`${counters.truncated} call(s) skipped as truncated`);
        return { state: 'quiet', headline: 'seam live, defect not seen', reasons };
    }
    if (counters.unrepaired > 0) {
        reasons.push(`${counters.fused} fused call(s), ${counters.unrepaired} could not be repaired`);
        reasons.push('the original failure was re-thrown, not swallowed');
        return { state: 'degraded', headline: 'repair incomplete', reasons };
    }
    if (counters.fused > 0) {
        reasons.push(`${counters.repaired}/${counters.fused} fused call(s) split into valid calls`);
    }
    if (resealed > 0) {
        reasons.push(`${resealed} bare value(s) resealed into a JSON string`);
    }
    if (closed > 0) {
        reasons.push(`${closed} call(s) closed by restoring one dropped delimiter`);
    }
    if (counters.truncated > 0)
        reasons.push(`${counters.truncated} call(s) skipped as truncated`);
    return { state: 'repaired', headline: 'defect seen and repaired', reasons };
}
export function formatRemedyVerdict(verdict, counters) {
    const counts = [
        `streams=${counters.streams}`,
        `fused=${counters.fused}`,
        `repaired=${counters.repaired}`,
        `unrepaired=${counters.unrepaired}`,
        `truncated=${counters.truncated}`,
        `errors=${counters.errors}`,
        `refused=${counters.refused}`,
        `withdrawn=${counters.withdrawn}`,
        ...(counters.resealed === undefined ? [] : [`resealed=${counters.resealed}`]),
        ...(counters.closed === undefined ? [] : [`closed=${counters.closed}`]),
    ].join(' ');
    return `remedy: ${verdict.state} — ${verdict.headline} (${counts})`;
}
//# sourceMappingURL=verdict.js.map