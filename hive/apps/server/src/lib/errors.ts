export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export const badRequest = (code: string, msg: string) => new HttpError(400, code, msg);
export const unauthorized = (msg = 'Sign in to continue.') => new HttpError(401, 'unauthorized', msg);
export const forbidden = (msg = 'You don’t have access to this.') => new HttpError(403, 'forbidden', msg);
export const notFound = (msg = 'Not found.') => new HttpError(404, 'not_found', msg);
export const stepUpRequired = () => new HttpError(403, 'step_up_required', 'Confirm it’s you to continue.');
