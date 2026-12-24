// Build plugin: writes crm-offline.json, the files the CRM needs to open without internet. public/sw.js saves them on
// a team member's device after sign-in (src/utils/offlineShell.js). The other site pages are left out.
import { createHash } from 'node:crypto';

const CRM_PAGE = /\/src\/pages\/CrmPage\.jsx$/;
const SITE_PAGE = /\/src\/pages\//;
const PUBLIC_FILES = ['/fonts/cairo-arabic-v5.3.0.woff2', '/fonts/cairo-latin-v5.3.0.woff2', '/favicon.svg', '/logo-emblem.png', '/no-photo.svg', '/icon-crm-192.png', '/crm.webmanifest'];

export function crmFiles(chunks) {
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const entry = chunks.find((c) => c.isEntry);
  const isPage = (name) => SITE_PAGE.test(byName.get(name)?.facadeModuleId || '');
  const isCrm = (name) => CRM_PAGE.test(byName.get(name)?.facadeModuleId || '');
  const files = new Set();
  const visit = (name) => {
    const c = byName.get(name);
    if (!c || files.has(name)) return;
    files.add(name);
    for (const f of c.viteMetadata?.importedCss || []) files.add(f);
    for (const f of c.viteMetadata?.importedAssets || []) files.add(f);
    (c.imports || []).forEach(visit);
    (c.dynamicImports || []).filter((d) => !isPage(d) || isCrm(d)).forEach(visit);
  };
  if (entry) visit(entry.fileName);
  return { entry: entry ? `/${entry.fileName}` : '', files: [...files].map((f) => `/${f}`).sort() };
}

export default function crmOffline() {
  return {
    name: 'crm-offline-files',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const { entry, files } = crmFiles(Object.values(bundle).filter((f) => f.type === 'chunk'));
      if (!files.length) return;
      const id = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'crm-offline.json', source: JSON.stringify({ id, entry, files: [...files, ...PUBLIC_FILES] }) });
    }
  };
}
