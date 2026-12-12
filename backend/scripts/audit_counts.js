import fs from 'node:fs';
import path from 'node:path';
import { TOOL_DEFINITIONS } from '../src/ai/agent/tools.js';
import { ACTIONS, PAGES, REPORTS, RESOURCES } from '../src/ai/agent/catalog.js';

process.env.NODE_ENV = 'test';
const { default: app } = await import('../src/server.js');
const { eventRoutes, ledgerRoutes, pollRoutes, sosRoutes, staffRoutes } = await import('../src/routes/communityLifeRoutes.js');
const { forumRoutes, maintenanceRoutes, moveRoutes, parcelRoutes } = await import('../src/routes/operationsPlusRoutes.js');
const coreRoutes = await import('../src/routes/coreRoutes.js');

function extractRouterEndpoints(routerObj) {
  const out = [];
  for (const layer of routerObj?.stack || []) {
    if (layer.route) {
      for (const [m, enabled] of Object.entries(layer.route.methods || {})) {
        if (enabled && m !== '_all') {
          out.push({ method: m.toUpperCase(), path: layer.route.path });
        }
      }
    }
  }
  return out;
}

const namedRouters = {
  ...coreRoutes,
  eventRoutes,
  ledgerRoutes,
  pollRoutes,
  sosRoutes,
  staffRoutes,
  forumRoutes,
  maintenanceRoutes,
  moveRoutes,
  parcelRoutes,
};

const serverSrc = fs.readFileSync(path.resolve('./src/server.js'), 'utf8');
const mountMatches = [...serverSrc.matchAll(/app\.use\(['"]([^'"]+)['"],\s*([a-zA-Z0-9_]+)\)/g)];
const importMap = {};
for (const m of serverSrc.matchAll(/import\s+(?:\{([^}]+)\}|([a-zA-Z0-9_]+))\s+from\s+['"](\.\/routes\/[^'"]+)['"]/g)) {
  const rel = m[3];
  if (m[2]) importMap[m[2]] = { rel, exportName: 'default' };
  else {
    for (const sym of m[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      importMap[sym] = { rel, exportName: sym };
    }
  }
}

const uniqueRoutes = new Set();
for (const dm of serverSrc.matchAll(/app\.(get|post|patch|put|delete)\(['"]([^'"]+)['"]/g)) {
  uniqueRoutes.add(`${dm[1].toUpperCase()} ${dm[2]}`);
}

for (const [, prefix, symbol] of mountMatches) {
  let routerObj = namedRouters[symbol];
  if (!routerObj && importMap[symbol]) {
    const mod = await import(`../src/${importMap[symbol].rel.replace('./', '')}`);
    routerObj = importMap[symbol].exportName === 'default' ? mod.default : mod[importMap[symbol].exportName];
  }
  for (const ep of extractRouterEndpoints(routerObj)) {
    const fullPath = `${prefix}${ep.path === '/' ? '' : ep.path}`.replace(/\/+/g, '/');
    uniqueRoutes.add(`${ep.method} ${fullPath}`);
  }
}

const allSorted = [...uniqueRoutes].sort();
const apiOnly = allSorted.filter((r) => r.includes(' /api/'));
const aiOnly = apiOnly.filter((r) => /\/api\/(ai|knowledge|chatbot|agent)\//.test(r));
const healthOnly = apiOnly.filter((r) => /\/api\/(health|readiness)$/.test(r));
const businessOnly = apiOnly.filter((r) => !aiOnly.includes(r) && !healthOnly.includes(r));

const models = fs.readdirSync('./src/models').filter((f) => f.endsWith('.js')).sort();
const aiModels = models.filter((m) => ['AgentSession.js', 'AIAuditLog.js', 'ChatbotConfirmation.js', 'AIConversation.js', 'KnowledgeChunk.js', 'KnowledgeDocument.js'].includes(m));
const businessModels = models.filter((m) => !aiModels.includes(m));

const summary = {
  totalMountedUniqueEndpoints: allSorted.length,
  apiMountedEndpoints: apiOnly.length,
  businessApiEndpoints: businessOnly.length,
  aiApiEndpoints: aiOnly.length,
  healthEndpoints: healthOnly.length,
  rootNonApiEndpoints: allSorted.filter((r) => !r.includes(' /api/')).length,
  totalMongooseModels: models.length,
  businessMongooseModels: businessModels.length,
  aiMongooseModels: aiModels.length,
  registeredAgentTools: TOOL_DEFINITIONS.length,
  catalogResources: Object.keys(RESOURCES).length,
  catalogActions: Object.keys(ACTIONS).length,
  catalogReports: Object.keys(REPORTS).length,
  rbacRolesCount: Object.keys(PAGES).length,
  rbacRoles: Object.keys(PAGES),
  sampleRoutesCountCheck: allSorted.length,
};

console.log(JSON.stringify(summary, null, 2));
