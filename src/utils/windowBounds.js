const MIN_WIDTH = 320;
const MIN_HEIGHT = 240;
const APP_MIN_WIDTH = 640;
const APP_MIN_HEIGHT = 480;

/**
 * @param {{x:number, y:number, width:number, height:number}} bounds
 * @param {{x:number, y:number, width:number, height:number}} workArea
 * @param {{minWidth?:number, minHeight?:number}} [limits]
 */
function clampBoundsToWorkArea(bounds, workArea, { minWidth = MIN_WIDTH, minHeight = MIN_HEIGHT } = {}) {
    const width = Math.min(Math.max(minWidth, Math.round(bounds.width)), workArea.width);
    const height = Math.min(Math.max(minHeight, Math.round(bounds.height)), workArea.height);
    return {
        x: Math.min(Math.max(Math.round(bounds.x), workArea.x), workArea.x + workArea.width - width),
        y: Math.min(Math.max(Math.round(bounds.y), workArea.y), workArea.y + workArea.height - height),
        width,
        height,
    };
}

/**
 * The bounds after dragging a resize handle by (dx, dy) from where the drag started. `edge` names the
 * sides that move, such as 'right', 'top', 'bottom' or 'top-left'. A left or top edge keeps the opposite side fixed.
 * @param {{x:number, y:number, width:number, height:number}} start
 * @param {string} edge
 * @param {number} dx
 * @param {number} dy
 * @param {{minWidth?:number, minHeight?:number}} [limits]
 */
function resizeBounds(start, edge, dx, dy, { minWidth = MIN_WIDTH, minHeight = MIN_HEIGHT } = {}) {
    const next = { ...start };
    if (edge.includes('right')) next.width = Math.max(minWidth, start.width + dx);
    if (edge.includes('left')) {
        next.width = Math.max(minWidth, start.width - dx);
        next.x = start.x + start.width - next.width;
    }
    if (edge.includes('bottom')) next.height = Math.max(minHeight, start.height + dy);
    if (edge.includes('top')) {
        next.height = Math.max(minHeight, start.height - dy);
        next.y = start.y + start.height - next.height;
    }
    return next;
}

/**
 * Resizes from `start` while keeping the opposite edge anchored if the dragged edge reaches `workArea`.
 * @param {{x:number, y:number, width:number, height:number}} start
 * @param {string} edge
 * @param {number} dx
 * @param {number} dy
 * @param {{x:number, y:number, width:number, height:number}} workArea
 * @param {{minWidth?:number, minHeight?:number}} [limits]
 */
function resizeBoundsInWorkArea(start, edge, dx, dy, workArea, limits = {}) {
    const minWidth = Math.min(limits.minWidth ?? MIN_WIDTH, workArea.width);
    const minHeight = Math.min(limits.minHeight ?? MIN_HEIGHT, workArea.height);
    const next = resizeBounds(start, edge, dx, dy, { minWidth, minHeight });
    if (edge.includes('left') && next.x < workArea.x) {
        const right = Math.min(start.x + start.width, workArea.x + workArea.width);
        next.x = workArea.x;
        next.width = Math.max(minWidth, right - workArea.x);
    }
    if (edge.includes('right') && next.x + next.width > workArea.x + workArea.width) {
        next.width = Math.max(minWidth, workArea.x + workArea.width - next.x);
    }
    if (edge.includes('top') && next.y < workArea.y) {
        const bottom = Math.min(start.y + start.height, workArea.y + workArea.height);
        next.y = workArea.y;
        next.height = Math.max(minHeight, bottom - workArea.y);
    }
    if (edge.includes('bottom') && next.y + next.height > workArea.y + workArea.height) {
        next.height = Math.max(minHeight, workArea.y + workArea.height - next.y);
    }
    return clampBoundsToWorkArea(next, workArea, { minWidth, minHeight });
}

module.exports = { MIN_WIDTH, MIN_HEIGHT, APP_MIN_WIDTH, APP_MIN_HEIGHT, clampBoundsToWorkArea, resizeBounds, resizeBoundsInWorkArea };
