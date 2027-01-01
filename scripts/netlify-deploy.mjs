#!/usr/bin/env node
/**
 * Builds a zip from dist/client and deploys it to Netlify with the Netlify API.
 * The zip includes `_redirects`, so /api/* reaches the store backend Worker
 * while visitors only see the Netlify address.
 *
 * Environment:
 *   NETLIFY_API_BASE     Netlify API base (default: https://api.netlify.com/api/v1)
 *   NETLIFY_AUTH_TOKEN   Netlify personal access token
 *   API_ORIGIN           backend origin for the /api/* proxy rule
 *   SITE_NAMES           comma-separated Netlify site names to try
 *   SITE_DIR             build output folder (default: dist/client)
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const apiBase = (process.env.NETLIFY_API_BASE?.trim() || 'https://api.netlify.com/api/v1').replace(/\/+$/, '');
const token = process.env.NETLIFY_AUTH_TOKEN?.trim();
const siteDir = resolve(process.env.SITE_DIR?.trim() || 'dist/client');
const apiOrigin = (
  process.env.API_ORIGIN?.trim() || 'https://veyra-store-n9ftbx-preview.freebuff.site'
).replace(/\/+$/, '');
const candidates = [
  ...new Set(
    (process.env.SITE_NAMES?.trim() || 'extended-store,extendedstore,extended-gg,extended-shop')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  ),
];

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

function items(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

function errorText(result) {
  const message = result.data?.message || result.data?.error || result.text || '';
  return String(message).replace(/\s+/g, ' ').trim().slice(0, 300);
}

async function api(method, path, options = {}) {
  const headers = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    ...(options.headers || {}),
  };
  let body = options.body;
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.json);
  }
  const response = await fetch(`${apiBase}${path}`, { method, headers, body });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: response.ok, status: response.status, data, text };
}

function fail(message) {
  throw new Error(message);
}

async function main() {
  if (!token) fail('Missing NETLIFY_AUTH_TOKEN.');
  try {
    await stat(join(siteDir, 'index.html'));
  } catch {
    fail('Missing dist/client/index.html. Run npm run build first.');
  }

  const accountsRes = await api('GET', '/accounts');
  if (!accountsRes.ok) {
    fail(`Netlify account lookup failed (HTTP ${accountsRes.status}): ${errorText(accountsRes)}`);
  }
  const accounts = items(accountsRes.data);
  console.log(`Netlify accounts visible: ${accounts.length}.`);
  const account =
    accounts.find((entry) => /free/i.test(String(entry?.type_name || entry?.type || ''))) ||
    accounts[0] ||
    null;

  async function findExisting(name) {
    const result = await api('GET', `/sites?name=${encodeURIComponent(name)}`);
    if (!result.ok) return null;
    return items(result.data).find((entry) => entry?.name === name) || null;
  }

  let site = null;
  const createErrors = [];
  for (const name of candidates) {
    const existing = await findExisting(name);
    if (existing) {
      site = existing;
      break;
    }
    const payload = { name };
    if (account?.slug) payload.account_slug = account.slug;
    else if (account?.id) payload.account_id = account.id;
    const created = await api('POST', '/sites', { json: payload });
    if (created.ok && created.data?.id) {
      site = created.data;
      break;
    }
    createErrors.push(`${name}: HTTP ${created.status} ${errorText(created)}`);
    if (created.status !== 422 && created.status !== 409) break;
  }
  if (!site) {
    fail(
      `Could not create or find a Netlify site.${createErrors.length ? ` Tried: ${createErrors.join(' | ')}` : ''}`,
    );
  }

  const siteId = site.id;
  console.log(`Using Netlify site "${site.name}" (${siteId}).`);

  // Netlify serves the static site and proxies /api/* to the Worker.
  await writeFile(
    join(siteDir, '_redirects'),
    `/api/*  ${apiOrigin}/api/:splat  200\n/*  /index.html  200\n`,
    'utf8',
  );

  const tempDir = mkdtempSync(join(tmpdir(), 'extended-netlify-'));
  try {
    const zipPath = join(tempDir, 'site.zip');
    execFileSync('zip', ['-q', '-r', zipPath, '.'], { cwd: siteDir, stdio: 'ignore' });
    const zip = await readFile(zipPath);
    console.log(`Uploading ${zip.length} bytes to Netlify...`);

    const deployed = await api(
      'POST',
      `/sites/${siteId}/deploys?title=${encodeURIComponent('Extended storefront')}`,
      {
        body: zip,
        headers: { 'Content-Type': 'application/zip' },
      },
    );
    if (!deployed.ok) {
      fail(`Netlify deploy failed (HTTP ${deployed.status}): ${errorText(deployed)}`);
    }
    const deployId = deployed.data?.id;
    if (!deployId) fail('Netlify did not return a deploy id.');

    let finalDeploy = deployed.data;
    let state = finalDeploy?.state;
    console.log(`Deploy created: ${deployId} (state ${state || 'unknown'}).`);
    for (let attempt = 0; attempt < 45 && state !== 'ready' && state !== 'error'; attempt += 1) {
      await sleep(2000);
      const check = await api('GET', `/deploys/${deployId}`);
      if (!check.ok) {
        fail(`Could not check the deploy (HTTP ${check.status}): ${errorText(check)}`);
      }
      finalDeploy = check.data;
      state = finalDeploy?.state;
    }
    if (state !== 'ready') {
      fail(
        `Netlify deploy did not become ready (state: ${state || 'unknown'}). ${
          finalDeploy?.error_message || ''
        }`.trim(),
      );
    }

    let freshSite = site;
    const siteRes = await api('GET', `/sites/${siteId}`);
    if (siteRes.ok && siteRes.data) freshSite = siteRes.data;

    if (freshSite?.published_deploy?.id !== deployId) {
      console.log('Marking the new deploy as the published deploy...');
      const restored = await api('POST', `/sites/${siteId}/deploys/${deployId}/restore`);
      if (!restored.ok) {
        fail(`Could not publish the deploy (HTTP ${restored.status}): ${errorText(restored)}`);
      }
      await sleep(1500);
      const again = await api('GET', `/sites/${siteId}`);
      if (again.ok && again.data) freshSite = again.data;
    }

    const url = String(
      freshSite?.ssl_url || freshSite?.url || finalDeploy?.ssl_url || finalDeploy?.url || '',
    ).replace(/\/+$/, '');
    const published = freshSite?.published_deploy?.id === deployId;
    console.log(
      JSON.stringify(
        {
          siteId,
          siteName: freshSite?.name || site.name,
          deployId,
          state,
          url,
          published,
        },
        null,
        2,
      ),
    );
    if (!published) fail('The deploy is ready but it is not the published deploy.');
    if (!url) fail('The Netlify site URL is missing.');
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Netlify deployment failed.');
  process.exitCode = 1;
});
