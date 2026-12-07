export const ENDINGS = ['completed', 'max_tokens', 'aborted', 'error'];
export function endingOf(kind) {
    return kind === 'max-tokens' ? 'max_tokens' : String(kind);
}
export function messageAnswers(blocks) {
    if (!Array.isArray(blocks))
        return false;
    return blocks.some((raw) => {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
            return false;
        const block = raw;
        if (block.type === 'tool-call')
            return true;
        return block.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '';
    });
}
export function messageOnToolCall(blocks) {
    if (!Array.isArray(blocks))
        return false;
    return blocks.some((raw) => raw !== null && typeof raw === 'object' && !Array.isArray(raw) && raw.type === 'tool-call');
}
export function noteAssistantMessage(last, turn, step, content) {
    const key = String(turn);
    const at = typeof step === 'number' && Number.isFinite(step) ? step : 0;
    const prior = last.get(key);
    if (prior !== undefined && at < prior.step)
        return;
    last.set(key, { step: at, answered: messageAnswers(content), toolCall: messageOnToolCall(content) });
}
export function turnAnswered(last, turn) {
    return last.get(String(turn))?.answered === true;
}
export function turnOnToolCall(last, turn) {
    return last.get(String(turn))?.toolCall === true;
}
//# sourceMappingURL=answer.js.map