import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export function endpoint(target) {
  const p = encodeURIComponent(target.package ?? '');
  const v = encodeURIComponent(target.version);
  switch (target.kind) {
    case 'npm': return `https://registry.npmjs.org/${p}/${v}`;
    case 'pypi': return `https://pypi.org/pypi/${p}/${v}/json`;
    case 'cargo': return `https://crates.io/api/v1/crates/${p}/${v}`;
    case 'nuget': return `https://api.nuget.org/v3-flatcontainer/${p}/${v}/${p}.${v}.nupkg`;
    case 'maven': {
      const [group, artifact] = target.package.split(':');
      return `https://repo.maven.apache.org/maven2/${group.replaceAll('.', '/')}/${artifact}/${v}/${artifact}-${v}.pom`;
    }
    case 'go': return `https://proxy.golang.org/${target.package}/@v/v${v}.info`;
    case 'composer': return `https://repo.packagist.org/p2/${target.package}.json`;
    case 'rubygems': return `https://rubygems.org/api/v2/rubygems/${p}/versions/${v}.json`;
    case 'hex': return `https://hex.pm/api/packages/${p}/releases/${v}`;
    case 'github': return `https://api.github.com/repos/veiled-official/${target.repo}/releases/tags/v${v}`;
    case 'openvsx': return `https://open-vsx.org/api/${target.package}/${v}`;
    case 'vscode': return `https://marketplace.visualstudio.com/_apis/public/gallery/publishers/veiled-official/vsextensions/veiled-presence/${v}/vspackage`;
    default: throw new Error(`Unknown registry kind: ${target.kind}`);
  }
}

export function validateResponse(target, body) {
  const version = target.version;
  switch (target.kind) {
    case 'npm': return body.name === target.package && body.version === version && !!body.dist?.tarball;
    case 'pypi': return body.info?.version === version && body.urls?.some(x => x.packagetype === 'bdist_wheel') &&
      body.urls?.some(x => x.packagetype === 'sdist');
    case 'cargo': return body.version?.num === version && body.version?.crate === target.package;
    case 'go': return body.Version === `v${version}`;
    case 'composer': return body.packages?.[target.package]?.some(x => x.version?.replace(/^v/, '') === version);
    case 'rubygems': return body.version === version || body.number === version;
    case 'hex': return body.version === version;
    case 'openvsx': return body.version === version && `${body.namespace}/${body.name}` === target.package && !!body.files?.download;
    case 'github': return body.tag_name === `v${version}` && target.assets.every(pattern => {
      const expected = pattern.replaceAll('{version}', version);
      return body.assets?.some(asset => expected.startsWith('*.')
        ? asset.name.endsWith(expected.slice(1)) : asset.name === expected);
    });
    default: return false;
  }
}

function zipEntry(bytes, matches) {
    const zip = Buffer.from(bytes);
    for (let i = 0; i + 46 <= zip.length; i++) {
      if (zip.readUInt32LE(i) !== 0x02014b50) continue;
      const nameLength = zip.readUInt16LE(i + 28);
      const name = zip.subarray(i + 46, i + 46 + nameLength).toString();
      if (!matches(name)) continue;
      const offset = zip.readUInt32LE(i + 42);
      const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(i + 20));
      const method = zip.readUInt16LE(i + 10);
      if (method !== 0 && method !== 8) return null;
      return (method === 8 ? inflateRawSync(data) : data).toString();
    }
    return null;
}

export function validateArtifact(target, bytes) {
  if (target.kind === 'nuget') {
      const xml = zipEntry(bytes, name => name.toLowerCase().endsWith('.nuspec'));
      if (!xml) return false;
      return xml.toLowerCase().includes(`<id>${target.package.toLowerCase()}</id>`) &&
        xml.includes(`<version>${target.version}</version>`);
  }
  if (target.kind === 'vscode') {
    const manifest = zipEntry(bytes, name => name === 'extension/package.json');
    if (!manifest) return false;
    const data = JSON.parse(manifest);
    return `${data.publisher}.${data.name}` === target.package && data.version === target.version;
  }
  if (target.kind === 'maven') {
    const pom = new TextDecoder().decode(bytes);
    const [group, artifact] = target.package.split(':');
    return pom.includes('<project') &&
      new RegExp(`<groupId>\\s*${group.replaceAll('.', '\\.') }\\s*</groupId>`).test(pom) &&
      pom.includes(`<artifactId>${artifact}</artifactId>`) && pom.includes(`<version>${target.version}</version>`);
  }
  return false;
}

export async function verifyTarget(target, fetcher = fetch) {
  const url = endpoint(target);
  try {
    const response = await fetcher(url, {
      headers: { 'User-Agent': 'veiled-sdk-conformance-registry-check', Accept: 'application/json, */*' },
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 404) return { sdk: target.sdk, status: 'unavailable', url, detail: 'HTTP 404' };
    if (!response.ok) return { sdk: target.sdk, status: 'error', url, detail: `HTTP ${response.status}` };
    if (target.kind === 'vscode') {
      const bytes = new Uint8Array(await response.arrayBuffer());
      const valid = validateArtifact(target, bytes);
      return { sdk: target.sdk, status: valid ? 'verified' : 'error', url, detail: valid ? 'versioned VSIX present' : 'unexpected artifact' };
    }
    if (target.kind === 'nuget' || target.kind === 'maven') {
      const bytes = new Uint8Array(await response.arrayBuffer());
      const valid = validateArtifact(target, bytes);
      return { sdk: target.sdk, status: valid ? 'verified' : 'error', url, detail: valid ? 'artifact present' : 'unexpected artifact' };
    }
    const valid = validateResponse(target, await response.json());
    return { sdk: target.sdk, status: valid ? 'verified' : 'error', url, detail: valid ? 'version and metadata match' : 'version or metadata mismatch' };
  } catch (error) {
    return { sdk: target.sdk, status: 'error', url, detail: String(error.message ?? error) };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const targets = JSON.parse(await fs.readFile(new URL('./registry-targets.json', import.meta.url), 'utf8'));
  const results = [];
  for (const target of targets) results.push(await verifyTarget(target));
  console.log(JSON.stringify(results, null, 2));
  if (results.some(result => result.status !== 'verified')) process.exitCode = 1;
}
