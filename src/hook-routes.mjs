// Explicit project routes live on this device. Neither project names, Git
// remotes nor event-supplied work IDs can select work.
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { checkout, plainFile } from './projects.mjs';

const stat = p => lstatSync(p, { throwIfNoEntry: false });
const workFor = (c, path) => c.projectWorks === undefined ? c.works[0] : c.projectWorks[path];

export function validateRoutes(c, absolute) {
  const { projects, works, projectWorks: map, pluginRoots = [], linkedWorktrees = false } = c;
  if (c.sharedLauncher !== undefined && typeof c.sharedLauncher !== 'boolean')
    throw Error('Choose true or false for sharedLauncher.');
  if (new Set(projects).size !== projects.length ||
      typeof linkedWorktrees !== 'boolean' ||
      (map === undefined ? works.length !== 1 :
        !map || typeof map !== 'object' || Array.isArray(map) ||
        Object.keys(map).length !== projects.length ||
        !projects.every(p => Object.hasOwn(map, p) && works.includes(map[p])) ||
        !works.every(w => projects.some(p => map[p] === w)))) {
    throw Error('Use distinct projects. Map each path in projectWorks to one enrolled work and cover every work.');
  }
  if (!Array.isArray(pluginRoots) || pluginRoots.length > 16 ||
      (pluginRoots.length && c.host !== 'claude') ||
      !pluginRoots.every(absolute) || new Set(pluginRoots).size !== pluginRoots.length)
    throw Error('Select distinct, absolute shared Claude plugin roots.');
}

function pointer(file, prefix = '') {
  const info = stat(file);
  if (!info || info.size > 16384 || info.uid !== process.getuid() || info.mode & 0o022 || !plainFile(file))
    throw Error('Invalid worktree metadata.');
  const line = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
  if (!line.startsWith(prefix) || line.length === prefix.length || /[\x00-\x1f\x7f]/.test(line))
    throw Error('Invalid worktree pointer.');
  return resolve(dirname(file), line.slice(prefix.length));
}

// A Git checkout with a .git file must be linked in both directions. Verify
// the common directory first, before following a pointer in an arbitrary cwd.
function checkTree(root, bindings, directory) {
  const marker = join(root, '.git');
  const main = stat(marker)?.isDirectory();
  const admin = main ? marker : pointer(marker, 'gitdir: ');
  const common = main ? marker : dirname(dirname(admin));
  const route = bindings.find(b => b.common === common);
  if (!route || directory(common) !== route.identity) throw Error('Unregistered Git checkout.');
  directory(root);
  if (!main) {
    if (dirname(admin) !== join(common, 'worktrees') || realpathSync(admin) !== admin ||
        pointer(join(admin, 'gitdir')) !== marker || pointer(join(admin, 'commondir')) !== common)
      throw Error('Unrecognized linked worktree.');
    directory(admin);
  }
  return route;
}

function profileStore(c) {
  const path = join(c.path, 'plugins');
  return c.pluginRoots?.length && stat(path) ? realpathSync(path) : null;
}

export function bindRoutes(c, directory) {
  const routes = c.projects.map(project => {
    const route = { project, work: workFor(c, project) };
    if (c.linkedWorktrees) {
      const { root, common, identity } = checkout(project);
      if (root !== project) throw Error('Register the Git checkout root for linked worktrees.');
      Object.assign(route, { common, identity });
      checkTree(root, [route], directory);
    }
    return route;
  });
  if (c.linkedWorktrees && new Set(routes.map(r => r.common)).size !== routes.length)
    throw Error('Register each common Git directory only once when sharing linked worktrees.');
  const stores = (c.pluginRoots ?? []).map(path => ({ path, identity: directory(path) }));
  return { routes, stores, profileStore: profileStore(c) };
}

export function checkBindings(c, directory) {
  const { routes, stores } = c.anchor;
  if (c.anchor.profileStore !== profileStore(c)) return false;
  if (stores.length !== (c.pluginRoots?.length ?? 0) || routes.length !== c.projects.length) return false;
  for (const [n, row] of stores.entries()) {
    if (row.path !== c.pluginRoots[n] || directory(row.path) !== row.identity) return false;
  }
  // The registration is common to the profile. Individual checkouts may
  // move, disappear or acquire a competing hook independently.
  return routes.every((row, n) => row.project === c.projects[n] && row.work === workFor(c, row.project));
}

export function checkProjectBinding(c, index, directory) {
  const row = c.anchor.routes[index];
  return c.linkedWorktrees ? checkTree(row.project, [row], directory) === row : !row.common;
}

export function hookRoute(c, cwd, directory) {
  if (!c.linkedWorktrees) {
    const row = c.anchor.routes.filter(r => cwd === r.project || cwd.startsWith(r.project + sep))
      .sort((a, b) => b.project.length - a.project.length)[0];
    return row && { ...row, root: row.project };
  }
  for (let root = cwd; root !== dirname(root); root = dirname(root)) {
    if (!stat(join(root, '.git'))) continue;
    const row = checkTree(root, c.anchor.routes, directory);
    // Git also has to list this checkout. Stop at the nearest repository,
    // even when an outer directory is enrolled.
    const tree = checkout(root);
    if (tree.root === root && tree.common === row.common && tree.identity === row.identity)
      return { ...row, root };
    return null;
  }
  return null;
}
