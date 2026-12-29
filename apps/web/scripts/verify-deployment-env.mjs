// Refuse a build before migrations if Git, Vercel and Neon disagree.
export function verifyDeploymentEnv(env) {
  const node = env.BLM_RUNTIME === 'node';
  if (env.BLM_RUNTIME !== undefined && !node) throw new Error('Unknown runtime.');
  if (!node && (env.BLM_DEPLOYMENT_ENV !== undefined || env.BLM_GIT_REF !== undefined)) throw new Error('Missing Node runtime.');
  const stage = node ? env.BLM_DEPLOYMENT_ENV : env.VERCEL_ENV;
  const branch = node ? env.BLM_GIT_REF : env.VERCEL_GIT_COMMIT_REF;
  if (node) {
    if (env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL || env.VERCEL_GIT_COMMIT_REF ||
        !['direct', 'https'].includes(env.BLM_PROXY_MODE)) throw new Error('Invalid Node proxy or provider mapping.');
    const site = new URL(env.NEXT_PUBLIC_SITE_URL);
    if (site.origin !== env.NEXT_PUBLIC_SITE_URL || site.protocol !== 'https:'
      || !/^[a-z0-9.-]+$/.test(site.hostname)) throw new Error('Invalid canonical origin.');
    const slug = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
    if (env.BLM_WORKSPACE_SLUG !== undefined && !slug.test(env.BLM_WORKSPACE_SLUG)) throw new Error('Invalid workspace pin.');
    if (env.BLM_WORKSPACE_HOSTS !== undefined) {
      const map = JSON.parse(env.BLM_WORKSPACE_HOSTS);
      if (!map || Array.isArray(map) || typeof map !== 'object' || !Object.hasOwn(map, site.host)
        || !Object.entries(map).every(([host, value]) => /^[a-z0-9.-]+(:[0-9]{1,5})?$/.test(host)
          && typeof value === 'string' && slug.test(value) && (!env.BLM_WORKSPACE_SLUG || value === env.BLM_WORKSPACE_SLUG))) {
        throw new Error('Invalid workspace host mapping.');
      }
    }
  } else if (!stage || stage === 'development') {
    if (env.VERCEL && !stage) throw new Error('Missing deployment mapping.');
    return;
  }
  const targets = {
    preview: { git: 'main', endpoint: 'ep-patient-silence-azg78q0i' },
    production: { git: 'blm-cloud-release', endpoint: 'ep-sweet-river-azg84cej' },
  };
  const target = Object.hasOwn(targets, stage) && targets[stage];
  if (!target || branch !== target.git) {
    throw new Error('Git branch does not match the configured deployment environment.');
  }
  if (env.NEXT_PUBLIC_DATA_BACKEND !== 'neon') throw new Error('Deployment requires NEXT_PUBLIC_DATA_BACKEND=neon.');
  const suffix = 'c-3.ap-southeast-1.aws.neon.tech';
  for (const key of ['NEON_DATABASE_URL', 'NEON_AUTH_BASE_URL', 'NEXT_PUBLIC_NEON_AUTH_BASE_URL', 'NEXT_PUBLIC_NEON_DATA_API_URL']) {
    let url;
    try { url = new URL(env[key]); } catch { throw new Error(`${key} is missing or invalid.`); }
    const kind = key.includes('AUTH') ? 'auth' : key.includes('DATA_API') ? 'data' : 'db';
    const hosts = kind === 'auth' ? [`${target.endpoint}.neonauth.${suffix}`]
      : kind === 'data' ? [`${target.endpoint}.apirest.${suffix}`]
      : [`${target.endpoint}.${suffix}`, `${target.endpoint}-pooler.${suffix}`];
    const path = kind === 'auth' ? '/neondb/auth' : kind === 'data' ? '/neondb/rest/v1' : '/neondb';
    if ((node && (url.port || url.hash || (kind !== 'db' && (url.search || url.username || url.password)))) || !hosts.includes(url.hostname) || url.pathname.replace(/\/$/, '') !== path ||
        !(kind === 'db' ? ['postgres:', 'postgresql:'] : ['https:']).includes(url.protocol)) {
      throw new Error(`${key} does not target the expected Neon ${stage} branch.`);
    }
  }
}

export function schemaReady(latest, required) {
  return Number.isSafeInteger(required?.when) && required.when > 0 &&
    Number.isSafeInteger(Number(latest)) && Number(latest) >= required.when;
}

export function migrationDatabaseUrl(env) {
  verifyDeploymentEnv(env);
  const url = new URL(env.NEON_DATABASE_URL);
  url.hostname = url.hostname.replace('-pooler.', '.');
  return url.toString();
}

if (process.argv[1]?.endsWith('/verify-deployment-env.mjs')) {
  if (process.argv.includes('--migration-url')) {
    process.stdout.write(migrationDatabaseUrl(process.env));
  } else {
    verifyDeploymentEnv(process.env);
    console.log('Deployment environment mapping verified.');
  }
}
