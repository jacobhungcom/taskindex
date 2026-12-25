import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const adminToken = randomBytes(32).toString('hex');
const setupCode = randomBytes(24).toString('hex');
try {
  await writeFile('.dev.vars', `ADMIN_TOKEN="${adminToken}"\nSETUP_CODE="${setupCode}"\nPUBLIC_APP_URL="http://127.0.0.1:8787"\nDEFAULT_USERNAME="owner"\n`, {flag: 'wx', mode: 0o600});
  console.log('Created .dev.vars. Keep this local file private.');
  console.log(`Local setup code: ${setupCode}`);
  console.log('Next: npm run dev');
  console.log('Open http://127.0.0.1:8787/app/ and create your account using this setup code.');
} catch (error) {
  if (error.code === 'EEXIST') {
    console.error('.dev.vars already exists. It was not changed. Use your existing configuration.');
    process.exitCode = 1;
  } else { throw error; }
}
