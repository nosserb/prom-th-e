/**
 * QR code, sans dépendance : octets, correction d'erreur M (15 %), versions 1 à 10, masque choisi par pénalité.
 * Assez pour l'adresse d'appairage du téléphone (une soixantaine d'octets, version 4 ou 5). Suit la norme ISO/IEC 18004
 * dans l'ordre de la construction de référence de Project Nayuki : motifs fixes, données et correction entrelacées, masque.
 */
const MAX_VERSION = 10;
/** Correction M : codes de correction par bloc et nombre de blocs, par version (index 0 inutilisé). */
const ECC_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
/** Bits de format du niveau M. */
const FORMAT_M = 0;
/** Modules utilisables pour les données et la correction, motifs fixes retirés. */
export function rawDataModules(version) {
    let n = (16 * version + 128) * version + 64;
    if (version >= 2) {
        const align = Math.floor(version / 7) + 2;
        n -= (25 * align - 10) * align - 55;
        if (version >= 7)
            n -= 36;
    }
    return n;
}
export const dataCodewords = (version) => Math.floor(rawDataModules(version) / 8) - (ECC_PER_BLOCK[version] ?? 0) * (BLOCKS[version] ?? 0);
/** Multiplication dans GF(256), polynôme 0x11D. */
function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11d);
        z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
}
function rsDivisor(degree) {
    const result = new Array(degree).fill(0);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
        for (let j = 0; j < degree; j++) {
            result[j] = gfMul(result[j] ?? 0, root);
            if (j + 1 < degree)
                result[j] = (result[j] ?? 0) ^ (result[j + 1] ?? 0);
        }
        root = gfMul(root, 0x02);
    }
    return result;
}
/** Codes de correction Reed-Solomon d'un bloc. */
export function rsRemainder(data, degree) {
    const divisor = rsDivisor(degree);
    const result = new Array(degree).fill(0);
    for (const b of data) {
        const factor = b ^ (result.shift() ?? 0);
        result.push(0);
        divisor.forEach((coef, i) => {
            result[i] = (result[i] ?? 0) ^ gfMul(coef, factor);
        });
    }
    return result;
}
/** Les 15 bits de format (niveau et masque), code BCH et masque fixe compris. */
export function formatBits(level, mask) {
    const data = (level << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++)
        rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
}
/** Les 18 bits de version (7 et plus). */
export function versionBits(version) {
    let rem = version;
    for (let i = 0; i < 12; i++)
        rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    return (version << 12) | (rem & 0xfff);
}
export function alignmentPositions(version) {
    if (version === 1)
        return [];
    const count = Math.floor(version / 7) + 2;
    const size = version * 4 + 17;
    const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
    const result = [6];
    for (let pos = size - 7; result.length < count; pos -= step)
        result.splice(1, 0, pos);
    return result;
}
/** Données en mode octet, bourrage compris, puis blocs de correction entrelacés. */
function codewords(bytes, version) {
    const capacity = dataCodewords(version) * 8;
    const bits = [];
    const put = (value, length) => {
        for (let i = length - 1; i >= 0; i--)
            bits.push((value >>> i) & 1);
    };
    put(0b0100, 4);
    put(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes)
        put(b, 8);
    put(0, Math.min(4, capacity - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11)
        put(pad, 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8)
        data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    const blocks = BLOCKS[version] ?? 1;
    const eccLength = ECC_PER_BLOCK[version] ?? 0;
    const raw = Math.floor(rawDataModules(version) / 8);
    const shortBlocks = blocks - (raw % blocks);
    const shortLength = Math.floor(raw / blocks);
    const all = [];
    for (let i = 0, k = 0; i < blocks; i++) {
        const block = data.slice(k, k + shortLength - eccLength + (i < shortBlocks ? 0 : 1));
        k += block.length;
        const ecc = rsRemainder(block, eccLength);
        if (i < shortBlocks)
            block.push(0);
        all.push([...block, ...ecc]);
    }
    const result = [];
    for (let i = 0; i < (all[0]?.length ?? 0); i++)
        all.forEach((block, j) => {
            if (i !== shortLength - eccLength || j >= shortBlocks)
                result.push(block[i] ?? 0);
        });
    return result;
}
const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (_x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
class Grid {
    size;
    dark;
    fixed;
    version;
    constructor(version) {
        this.version = version;
        this.size = version * 4 + 17;
        this.dark = Array.from({ length: this.size }, () => new Array(this.size).fill(false));
        this.fixed = Array.from({ length: this.size }, () => new Array(this.size).fill(false));
    }
    set(x, y, dark) {
        const row = this.dark[y];
        const fixed = this.fixed[y];
        if (!row || !fixed || x < 0 || x >= this.size)
            return;
        row[x] = dark;
        fixed[x] = true;
    }
    functionPatterns() {
        const { size } = this;
        for (let i = 0; i < size; i++) {
            this.set(6, i, i % 2 === 0);
            this.set(i, 6, i % 2 === 0);
        }
        for (const [cx, cy] of [
            [3, 3],
            [size - 4, 3],
            [3, size - 4],
        ])
            for (let dy = -4; dy <= 4; dy++)
                for (let dx = -4; dx <= 4; dx++) {
                    const d = Math.max(Math.abs(dx), Math.abs(dy));
                    const x = cx + dx;
                    const y = cy + dy;
                    if (x >= 0 && x < size && y >= 0 && y < size)
                        this.set(x, y, d !== 2 && d !== 4);
                }
        const align = alignmentPositions(this.version);
        const n = align.length;
        for (let i = 0; i < n; i++)
            for (let j = 0; j < n; j++) {
                if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0))
                    continue;
                for (let dy = -2; dy <= 2; dy++)
                    for (let dx = -2; dx <= 2; dx++)
                        this.set((align[i] ?? 0) + dx, (align[j] ?? 0) + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
            }
        this.format(0);
        if (this.version >= 7) {
            const bits = versionBits(this.version);
            for (let i = 0; i < 18; i++) {
                const bit = ((bits >>> i) & 1) === 1;
                const a = size - 11 + (i % 3);
                const b = Math.floor(i / 3);
                this.set(a, b, bit);
                this.set(b, a, bit);
            }
        }
    }
    format(mask) {
        const bits = formatBits(FORMAT_M, mask);
        const bit = (i) => ((bits >>> i) & 1) === 1;
        const { size } = this;
        for (let i = 0; i <= 5; i++)
            this.set(8, i, bit(i));
        this.set(8, 7, bit(6));
        this.set(8, 8, bit(7));
        this.set(7, 8, bit(8));
        for (let i = 9; i < 15; i++)
            this.set(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++)
            this.set(size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++)
            this.set(8, size - 15 + i, bit(i));
        this.set(8, size - 8, true);
    }
    place(data) {
        const { size } = this;
        let i = 0;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6)
                right = 5;
            for (let vert = 0; vert < size; vert++)
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    const upward = ((right + 1) & 2) === 0;
                    const y = upward ? size - 1 - vert : vert;
                    const row = this.dark[y];
                    if (row && !this.fixed[y]?.[x] && i < data.length * 8) {
                        row[x] = (((data[i >>> 3] ?? 0) >>> (7 - (i & 7))) & 1) === 1;
                        i++;
                    }
                }
        }
    }
    mask(mask) {
        const test = MASKS[mask];
        if (!test)
            return;
        for (let y = 0; y < this.size; y++)
            for (let x = 0; x < this.size; x++) {
                const row = this.dark[y];
                if (row && !this.fixed[y]?.[x] && test(x, y))
                    row[x] = !row[x];
            }
    }
    /** Pénalité de la norme : longues suites, carrés 2 × 2, faux motifs de repérage, déséquilibre foncé / clair. */
    penalty() {
        const { size, dark } = this;
        let score = 0;
        const line = (get) => {
            let run = 1;
            for (let i = 1; i <= size; i++) {
                if (i < size && get(i) === get(i - 1))
                    run++;
                else {
                    if (run >= 5)
                        score += 3 + (run - 5);
                    run = 1;
                }
            }
            const cells = Array.from({ length: size }, (_, i) => (get(i) ? 1 : 0));
            const text = cells.join('');
            for (const motif of ['10111010000', '00001011101'])
                for (let at = text.indexOf(motif); at >= 0; at = text.indexOf(motif, at + 1))
                    score += 40;
        };
        for (let y = 0; y < size; y++)
            line((x) => dark[y]?.[x] === true);
        for (let x = 0; x < size; x++)
            line((y) => dark[y]?.[x] === true);
        for (let y = 0; y < size - 1; y++)
            for (let x = 0; x < size - 1; x++) {
                const c = dark[y]?.[x];
                if (c === dark[y]?.[x + 1] && c === dark[y + 1]?.[x] && c === dark[y + 1]?.[x + 1])
                    score += 3;
            }
        const total = dark.reduce((n, row) => n + row.filter(Boolean).length, 0);
        const k = Math.ceil(Math.abs(total * 20 - size * size * 10) / (size * size)) - 1;
        score += Math.max(0, k) * 10;
        return score;
    }
}
/**
 * Le QR code d'un texte : une ligne par rangée, « 1 » pour un module foncé, sans marge. La plus petite version qui le
 * contient. Lève une erreur au-delà de la version 10 (213 octets).
 */
export function qrRows(text) {
    const bytes = new TextEncoder().encode(text);
    let version = 1;
    while (version <= MAX_VERSION && dataCodewords(version) * 8 < 4 + (version <= 9 ? 8 : 16) + bytes.length * 8)
        version++;
    if (version > MAX_VERSION)
        throw new Error('Texte trop long pour le QR code.');
    const data = codewords(bytes, version);
    let best = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
        const grid = new Grid(version);
        grid.functionPatterns();
        grid.place(data);
        grid.mask(m);
        grid.format(m);
        const score = grid.penalty();
        if (score < bestScore) {
            best = grid;
            bestScore = score;
        }
    }
    return (best?.dark ?? []).map((row) => row.map((d) => (d ? '1' : '0')).join(''));
}
