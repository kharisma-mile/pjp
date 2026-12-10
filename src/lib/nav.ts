export const navigate = (route: string) => { window.location.hash = `/${route}`; };
/** Like navigate, but the router sees the new route now instead of on the next hashchange task. */
export const navigateNow = (route: string) => { navigate(route); window.dispatchEvent(new HashChangeEvent("hashchange")); };
