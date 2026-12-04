// The parts of an app that need a session: the role's own area and the pages every role shares.

/** The shared pages that need a session but no particular role. */
export const SHARED_AREAS = ["/notifications", "/settings"] as const;

/** Whether a path is the area's own page or one below it. */
export const isWithin = (path: string, area: string): boolean => path === area || path.startsWith(area + "/");
