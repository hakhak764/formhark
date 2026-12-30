import { readFileSync } from 'node:fs';
import { join } from 'node:path';
export const at = (...p: string[]) => join(import.meta.dirname, '..', ...p);
export const file = (...p: string[]) => new Uint8Array(readFileSync(at(...p)));
/** An invented form of an invented town: flat, as it left the word processor. */
export const flat = () => file('assets/sample/permit-form.pdf');
/** The same form after the repair with the Formhark app. */
export const repaired = () => file('test/files/permit-form-accessible.pdf');
