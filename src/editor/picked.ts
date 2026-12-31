import { batch, reorderObjects, updateObject } from '../model/commands';
import { deleteItems } from '../model/deleteItems';
import type { Command } from '../model/history';
import type { House } from '../model/house';
import { alongWith, cornersOf } from '../model/placeHouse';
import type { Placed } from '../model/placeItems';
import type { TurnWay } from '../model/placement';
import { pruneSelection } from '../model/selection';
import { updateName } from '../model/textCommands';
import { namesOf } from '../model/texts';
import { resized, resizedName, turnItems } from '../model/turnItems';
import { TOOL_ACTIONS, type ActionId } from './keymap';
import { TURNS } from './tools/placing';
import { newId, type Tool, type ToolContext } from './tools/tool';

/** Whether a turn of what is picked is a big step: a mirror, or a quarter, as for everything with a wall or a scatter area. */
export function turnsOnce(ctx: ToolContext, way: TurnWay): boolean {
  const picked = new Set(pruneSelection(ctx.doc, ctx.selected()));
  return way === 'mirror' || [...ctx.doc.walls, ...(ctx.doc.scatter ?? [])].some((x) => picked.has(x.id));
}

/** The house to move or turn now, as `along` says. What is still being typed ends first, for the steps are worked out for the maps as they are then. */
export function houseToMove(ctx: ToolContext): House | null {
  if (!ctx.along()) return null;
  ctx.writing.land();
  return ctx.along();
}

/** The step that turns or mirrors what is picked, on all floors of a house, or why there is none; null when there is nothing to turn. */
export function turnPicked(ctx: ToolContext, way: TurnWay): Placed | null {
  const h = houseToMove(ctx);
  if (!h) return turnItems(ctx.doc, ctx.selected(), way, newId);
  const turned = turnItems(ctx.doc, h.open.ids, way, newId, cornersOf(h), h.open);
  // A house has rooms, so it always turns by quarters about a box.
  return !turned || 'notice' in turned ? turned : alongWith(turned, h, turned.by!, newId);
}

/**
 * What `action` would do to what is picked: a function that does it, false when there is nothing for it, and true when
 * there is but nothing would change. A notice says why where that isn't plain.
 */
function planned(ctx: ToolContext, action: ActionId, repeat: boolean): (() => void) | boolean {
  const { doc } = ctx, way = TURNS[action];
  const place = (p: Placed) => {
    if (!('notice' in p)) return () => void ctx.applyPlaced(p);
    ctx.notify(p.notice);
    return true;
  };
  if (way) {
    if (repeat && turnsOnce(ctx, way)) return true;
    const turned = turnPicked(ctx, way);
    return !!turned && place(turned);
  }
  const ids = pruneSelection(doc, ctx.selected());
  if (action === 'delete') {
    const del = deleteItems(doc, ids, newId);
    if (!del || 'notice' in del) return !!del && place(del);
    return () => ctx.applyDelete(del);
  }
  const picked = new Set(ids), objs = doc.objects.filter((o) => picked.has(o.id)), names = namesOf(doc).filter((n) => picked.has(n.id));
  let c: Command | null = null;
  if (!objs.length && !names.length) return false;
  if (action === 'bigger' || action === 'smaller') {
    const sized = objs.filter((o) => resized(o.scale, action) !== o.scale);
    const written = names.filter((n) => resizedName(n.size, action) !== n.size);
    if (sized.length + written.length) {
      c = batch('Scale', [...sized.map((o) => updateObject(o.id, { scale: resized(o.scale, action) })), ...written.map((n) => updateName(n.id, { size: resizedName(n.size, action) }))]);
    }
  } else if (!objs.length) return false;
  else if (action === 'forward' || action === 'backward') c = reorderObjects(doc, picked, action === 'forward' ? 'up' : 'down');
  else return false;
  return !c || (() => {
    ctx.history.apply(c);
    ctx.refresh();
  });
}

/**
 * Turns, mirrors, sizes, reorders or deletes what is picked, except on hidden or locked layers, as one step. False when
 * there is nothing for `action` to do. A key held down (`repeat`) goes on turning things by 15 degrees, but a house
 * would spin, one undo step for each quarter. `land` ends what the tool is in the middle of, and says false when that
 * can't be: it is only called when there is something to do.
 */
export function actOnPicked(ctx: ToolContext, action: ActionId, repeat = false, land?: () => boolean): boolean {
  let act = planned(ctx, action, repeat);
  if (typeof act === 'boolean') return act;
  if (land) {
    const was = ctx.history.revision;
    if (!land()) return true;
    // The step was worked out for the map as it was before that.
    if (ctx.history.revision !== was) act = planned(ctx, action, repeat);
  }
  if (typeof act !== 'boolean') act();
  return true;
}

/** Ends the stroke or drag a tool is in the middle of, before a key acts. What isn't on the map yet goes on. */
export function landTool(tool: Tool): void {
  if (tool.land) tool.land();
  else tool.commitPending(true);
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
  return actOnPicked(ctx, action, e.repeat, () => {
    landTool(tool);
    return true;
  });
}
