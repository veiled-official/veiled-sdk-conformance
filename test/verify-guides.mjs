import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const matrix = JSON.parse(await fs.readFile(new URL('./sdk-matrix.json', import.meta.url), 'utf8'));

export async function verifyGuide(sdk, fetcher = fetch) {
  const url = 'https://veiled-official.github.io/' + sdk.name + '/';
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return { sdk: sdk.name, url, status: 'unavailable' };
    if (!response.ok) return { sdk: sdk.name, url, status: 'error', detail: 'HTTP ' + response.status };
    const html = await response.text();
    const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '';
    const normalized = value => value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const expected = normalized(sdk.name);
    if (!title || !normalized(title).includes(expected)) {
      return { sdk: sdk.name, url, status: 'error', detail: 'Unexpected guide title' };
    }
    return { sdk: sdk.name, url, status: 'verified', title };
  } catch (error) {
    return { sdk: sdk.name, url, status: 'error', detail: String(error.message || error) };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = await Promise.all(matrix.map(sdk => verifyGuide(sdk)));
  console.log(JSON.stringify(results, null, 2));
  if (results.some(result => result.status !== 'verified')) process.exitCode = 1;
}
