let csrfToken: string | null = null;
export function setCustomerCsrfToken(token: string | null) { csrfToken = token; }
export function getCustomerCsrfToken() { return csrfToken; }
