/**
 * How long what has just replaced something else takes no press. A press meant for what was there
 * before would otherwise do something that nobody asked for: skip a screen, or answer a question
 * that has not been seen.
 */
export const SETTLE = 800;

/**
 * How long options take no press after they appear. A press that began before, or that soon after,
 * was not made for an option: nobody has read one yet. Too short to cost anyone speed points, and
 * not shown.
 */
export const GLANCE = 300;
