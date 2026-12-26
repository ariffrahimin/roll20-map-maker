import { batch, canReorder, reorderObject, updateObject } from '../model/commands';
import { deleteItems } from '../model/deleteItems';
import type { TurnWay } from '../model/placement';
import { pruneSelection } from '../model/selection';
import { resized, turnItems } from '../model/turnItems';
import { TOOL_ACTIONS, type ActionId } from './keymap';
import { TURNS } from './tools/placing';
import { newId, type Tool, type ToolContext } from './tools/tool';

/** Whether a turn of what is picked is a big step: a mirror, or a quarter, as for everything with a wall. */
export function turnsOnce(ctx: ToolContext, way: TurnWay): boolean {
  const picked = new Set(pruneSelection(ctx.doc, ctx.selected()));
  return way === 'mirror' || ctx.doc.walls.some((w) => picked.has(w.id));
}

/**
 * Turns, mirrors, sizes, reorders or deletes what is picked, except on hidden or locked layers, as one step. False when
 * there is nothing for `action` to do. A key held down (`repeat`) goes on turning things by 15 degrees, but a house
 * would spin, one undo step for each quarter.
 */
export function actOnPicked(ctx: ToolContext, action: ActionId, repeat = false): boolean {
  const { doc } = ctx, way = TURNS[action];
  if (way) {
    if (repeat && turnsOnce(ctx, way)) return true;
    const turned = turnItems(doc, ctx.selected(), way, newId);
    if (!turned) return false;
    ctx.applyPlaced(turned);
    return true;
  }
  const ids = pruneSelection(doc, ctx.selected());
  if (action === 'delete') {
    const del = deleteItems(doc, ids, newId);
    if (!del) return false;
    ctx.applyPlaced('notice' in del ? del : { command: del, ids: [], ground: [] });
    return true;
  }
  const objs = doc.objects.filter((o) => ids.includes(o.id));
  if (!objs.length) return false;
  if (action === 'bigger' || action === 'smaller') ctx.history.apply(batch('Scale', objs.map((o) => updateObject(o.id, { scale: resized(o.scale, action) }))));
  else if (action === 'forward' || action === 'backward') {
    const dir = action === 'forward' ? 'up' : 'down';
    // The one furthest that way goes first: neighbours would only change places with each other.
    const moved = objs.filter((o) => canReorder(doc, o.id, dir)).sort((a, b) => (dir === 'up' ? b.z - a.z : a.z - b.z));
    if (moved.length) ctx.history.apply(batch('Reorder', moved.map((o) => reorderObject(o.id, dir))));
  } else return false;
  ctx.refresh();
  return true;
}

/** What a key means on the map: first to the active tool, then for what is picked. False when it means nothing. */
export function keyOnMap(ctx: ToolContext, tool: Tool, e: KeyboardEvent): boolean {
  if (tool.onKey?.(e)) return true;
  // Select has seen to what is picked itself, as that may be what it is dragging.
  if (tool.id === 'select' || !ctx.selected().length) return false;
  if (e.key === 'Escape') {
    ctx.select([]);
    return true;
  }
  const action = ctx.keyAction(e);
  if (!action || !TOOL_ACTIONS.has(action)) return false;
  // A stroke or a drag ends here, as its own step. What is only being drawn goes on.
  tool.commitPending(true);
  return actOnPicked(ctx, action, e.repeat);
}
