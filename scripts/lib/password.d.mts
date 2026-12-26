export const MIN_PASSWORD_LENGTH: number;
export function validatePassword(password: string): string | null;
export function hashPassword(password: string): Promise<string>;
export function verifyPassword(password: string, stored: string): Promise<boolean>;
