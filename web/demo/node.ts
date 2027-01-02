// The website demo has no Node.js. Keel's modules name these when they load; the parts that would call them are refused before (see keel.ts).
const missing = (): never => { throw new Error('Not in the demo on the website.'); };
export {
  missing as Entry, missing as copyFileSync, missing as createCipheriv, missing as createDecipheriv, missing as createHash, missing as createHmac, missing as createPrivateKey, missing as createPublicKey, missing as verify,
  missing as createSign, missing as existsSync, missing as generateKeyPairSync, missing as homedir, missing as mkdir, missing as mkdirSync, missing as readFile,
  missing as readdir, missing as readdirSync, missing as rename, missing as rm, missing as rmSync, missing as scrypt, missing as sign, missing as writeFile, missing as writeFileSync,
  missing as dirname, missing as isAbsolute, missing as join, missing as randomBytes,
};
export const resolve = (...parts: string[]) => parts.filter(Boolean).join('/');
export const randomUUID = () => crypto.randomUUID();
Object.assign(globalThis, { process: { env: {}, execPath: 'node', platform: 'browser', argv: [] }, Buffer: { from: (text: string) => new TextEncoder().encode(text) } });
