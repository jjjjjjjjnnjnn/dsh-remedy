import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { registrationsIn, reservedUsesIn } from './seams.js';
const RESERVED = ['remedy_unattributed'];
const rd = (p) => { try {
    return readdirSync(p, { withFileTypes: true });
}
catch {
    return [];
} };
const pkgDirs = (root) => rd(root).flatMap((e) => {
    if (!e.isDirectory() || e.name.startsWith('.'))
        return [];
    const p = join(root, e.name);
    if (!e.name.startsWith('@'))
        return existsSync(join(p, 'package.json')) ? [p] : [];
    return rd(p).filter((s) => s.isDirectory() && existsSync(join(p, s.name, 'package.json'))).map((s) => join(p, s.name));
});
const sources = (dir) => {
    const out = [];
    const walk = (p, depth) => {
        if (depth > 4)
            return;
        for (const e of rd(p)) {
            const f = join(p, e.name);
            if (e.isDirectory())
                walk(f, depth + 1);
            else if (/\.(js|mjs|cjs)$/.test(e.name))
                out.push(f);
        }
    };
    walk(join(dir, 'dist'), 0);
    if (out.length === 0)
        walk(join(dir, 'lib'), 0);
    return out;
};
export function scanProfile(profileDir) {
    let bundles = [];
    try {
        const p = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
        bundles = Array.isArray(p.dsh?.profile?.bundles) ? p.dsh.profile.bundles : [];
    }
    catch { }
    const packages = [];
    const unreadable_dirs = [];
    const skipped_large_files = [];
    let files_read = 0;
    let bytes_read = 0;
    const seen = new Set();
    const dirs = [];
    const addDir = (d) => {
        let real = d;
        try {
            real = realpathSync(d);
        }
        catch { }
        if (seen.has(real))
            return;
        seen.add(real);
        dirs.push(d);
    };
    for (const dir of pkgDirs(join(profileDir, 'node_modules'))) {
        addDir(dir);
        const nestedNm = join(dir, 'node_modules');
        if (existsSync(nestedNm)) {
            for (const nested of pkgDirs(nestedNm))
                addDir(nested);
        }
    }
    for (const dir of dirs) {
        let pkg;
        try {
            pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
        }
        catch {
            unreadable_dirs.push(relative(profileDir, dir).replaceAll('\\', '/'));
            continue;
        }
        if (typeof pkg.name !== 'string')
            continue;
        const reg = new Map();
        const reserved = new Set();
        for (const f of sources(dir)) {
            try {
                const size = statSync(f).size;
                if (size > 4e6) {
                    skipped_large_files.push(`${pkg.name}:${relative(dir, f).replaceAll('\\', '/')}`);
                    continue;
                }
                const text = readFileSync(f, 'utf8');
                files_read += 1;
                bytes_read += size;
                for (const r of reservedUsesIn(text, RESERVED))
                    reserved.add(r);
                for (const r of registrationsIn(text)) {
                    const prev = reg.get(r.seam);
                    reg.set(r.seam, { seam: r.seam, mode: prev?.mode === 'on' || r.mode === 'on' ? 'on' : r.mode, prepend: prev?.prepend === true || r.prepend, file: relative(dir, f).replaceAll('\\', '/') });
                }
            }
            catch { }
        }
        const index = bundles.indexOf(pkg.name);
        packages.push({ name: pkg.name, version: typeof pkg.version === 'string' ? pkg.version : null, load_index: index < 0 ? null : index, registrations: [...reg.values()], reserved: [...reserved] });
    }
    return { packages, unreadable_dirs, skipped_large_files, files_read, bytes_read };
}
//# sourceMappingURL=seams-fs.js.map