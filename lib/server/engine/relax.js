export const isPolicyMode = (value) => value === 'stricte' || value === 'souple';
export function decide(verdict, mode) {
    const blocks = verdict.reasons.filter((r) => r.severity === 'block');
    if (blocks.length === 0)
        return { outcome: verdict.level === 'read' ? 'read' : 'sensitive', blocking: [] };
    if (mode === 'stricte')
        return { outcome: 'refused', blocking: blocks };
    const floors = blocks.filter((r) => r.floor === true);
    return floors.length > 0 ? { outcome: 'refused', blocking: floors } : { outcome: 'outside', blocking: [] };
}
