/**
 * Décodage de la sortie de PowerShell.
 *
 * PowerShell 5.1 et les outils Windows (ipconfig, whoami…) écrivent dans la page de codes OEM de
 * la console (850 sur un Windows français), alors que curl, nmap ou git écrivent en UTF-8.
 * Chaque ligne est donc décodée en UTF-8 si elle est valide, sinon avec la table OEM lue sur la machine.
 */
const utf8 = new TextDecoder('utf-8', { fatal: true });
export function decodeLine(bytes, oemTable) {
    let ascii = true;
    for (const b of bytes) {
        if (b >= 0x80) {
            ascii = false;
            break;
        }
    }
    if (ascii)
        return Buffer.from(bytes).toString('latin1');
    try {
        return utf8.decode(bytes);
    }
    catch {
        if (!oemTable || oemTable.length !== 128)
            return Buffer.from(bytes).toString('latin1');
        let out = '';
        for (const b of bytes)
            out += b < 0x80 ? String.fromCharCode(b) : oemTable.charAt(b - 0x80);
        return out;
    }
}
export function createLineDecoder(oemTable) {
    let pending = Buffer.alloc(0);
    return {
        push(chunk) {
            pending = pending.length === 0 ? Buffer.from(chunk) : Buffer.concat([pending, chunk]);
            let out = '';
            let start = 0;
            let nl = pending.indexOf(0x0a, start);
            while (nl >= 0) {
                const end = nl > start && pending[nl - 1] === 0x0d ? nl - 1 : nl;
                out += `${decodeLine(pending.subarray(start, end), oemTable)}\n`;
                start = nl + 1;
                nl = pending.indexOf(0x0a, start);
            }
            pending = pending.subarray(start);
            return out;
        },
        flush() {
            if (pending.length === 0)
                return '';
            const text = decodeLine(pending, oemTable);
            pending = Buffer.alloc(0);
            return text;
        },
    };
}
const ERR_LOCATION = /^(?:Au caractère|At) (?:Ligne|line):\d+\s*(?::|char:)\s*\d+\s*$/;
const ERR_DETAIL = /^\s+\+ (?:CategoryInfo|FullyQualifiedErrorId)\s*:/;
/**
 * Allège les erreurs de PowerShell : retire l'emplacement dans le script, le soulignement et
 * les lignes CategoryInfo, pour ne garder que le message.
 */
export function createErrorTidier() {
    let inLocation = false;
    let inDetail = false;
    return (text) => {
        const kept = [];
        const lines = text.split('\n');
        const last = lines.pop() ?? '';
        for (const raw of lines) {
            const line = raw.replace(/\r$/, '');
            if (ERR_LOCATION.test(line)) {
                inLocation = true;
                continue;
            }
            if (inLocation && line.startsWith('+ '))
                continue;
            inLocation = false;
            if (ERR_DETAIL.test(line)) {
                inDetail = true;
                continue;
            }
            if (inDetail && line.startsWith(' ') && line.trim() !== '')
                continue;
            inDetail = false;
            kept.push(line.trimEnd());
        }
        const body = kept.join('\n');
        return (kept.length > 0 ? `${body}\n` : '') + last;
    };
}
