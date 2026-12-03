// Turn anything thrown or rejected into a readable one-line message.
export function errMsg(err) {
  if (err === null || err === undefined) return 'Unknown error';
  if (typeof err === 'string') return err;
  if (err.name === 'AbortError') return 'Cancelled';
  if (err.message) return err.message;
  if (typeof err.status === 'number') {
    if (err.status === 0) return 'Network error (request blocked, offline, or session expired)';
    return 'HTTP ' + err.status + (err.statusText ? ' ' + err.statusText : '');
  }
  if (err.statusText) return err.statusText;
  return String(err);
}

// Error with a machine-readable code (e.g. 'login', 'timeout', 'http').
export class PmError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.code = code;
    if (extra) Object.assign(this, extra);
  }
}
