// The workbench: working on one piece of a page (a nav, a hero, one card) on its own.
//
// The piece is shown by compiling a derived project whose page contains only that node. Node ids
// are untouched, so selecting, dragging and typing in the workbench edit the real nodes, and the
// compiler, not the editor, decides how the piece looks. That keeps what you see here identical
// to what the page will export.

import { findNode, walk } from './schema.js';

/**
 * The project to compile in order to show `nodeId` alone, or null when it cannot be isolated
 * (unknown id, or the page's own root, which is the page and not a piece of it).
 * Shared header/footer pieces are shown on the page being edited. Other pages stay as they are, so links keep working.
 */
export function benchProject(project, nodeId, pageId) {
  const found = nodeId ? findNode(project, nodeId) : null;
  if (!found) return null;
  if (found.root.kind === 'page' && !found.parent) return null;
  const page = found.root.kind === 'page' ? found.root.page : project.pages.find((p) => p.id === pageId) || project.pages[0];
  return {
    ...project,
    shared: { header: null, footer: null },
    pages: project.pages.map((p) => (p === page ? { ...p, useHeader: false, useFooter: false, root: { ...p.root, children: [found.node] } } : p)),
  };
}

/** Ancestors from the page (or site header/footer) down to the node, for the breadcrumb. */
export function benchPath(project, nodeId) {
  const trail = [];
  let found = findNode(project, nodeId);
  while (found) {
    trail.unshift(found.node);
    found = found.parent ? findNode(project, found.parent.id) : null;
  }
  return trail;
}

export function isInside(project, ancestorId, id) {
  const top = findNode(project, ancestorId)?.node;
  if (!top) return false;
  let hit = false;
  walk(top, (n) => {
    if (n.id === id) hit = true;
    return !hit;
  });
  return hit;
}
