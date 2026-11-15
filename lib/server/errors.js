/** Erreur applicative : un code stable, un statut HTTP, un message lisible par l'utilisateur. */
export class AppError extends Error {
    code;
    status;
    constructor(code, status, message) {
        super(message);
        this.name = 'AppError';
        this.code = code;
        this.status = status;
    }
}
export const badRequest = (message, code = 'bad_request') => new AppError(code, 400, message);
export const notFound = (message) => new AppError('not_found', 404, message);
export const forbidden = (message, code = 'forbidden') => new AppError(code, 403, message);
/** Ramène n'importe quelle erreur à un couple code + message sûr à afficher. */
export function describeError(err) {
    if (err instanceof AppError)
        return { code: err.code, message: err.message, status: err.status };
    if (err instanceof Error && err.name === 'AbortError')
        return { code: 'aborted', message: 'Opération interrompue.', status: 499 };
    const message = err instanceof Error ? err.message : String(err);
    return { code: 'internal', message: `Erreur interne : ${message}`, status: 500 };
}
