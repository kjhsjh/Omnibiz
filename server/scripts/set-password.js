import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';

function readSecret(prompt) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Cette commande doit être lancée dans un terminal interactif.');
  }
  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const onData = (buffer) => {
      for (const character of buffer.toString('utf8')) {
        if (character === '\u0003') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          reject(new Error('Saisie annulée.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') {
          if (value.length) { value = value.slice(0, -1); process.stdout.write('\b \b'); }
          continue;
        }
        if (character >= ' ') { value += character; process.stdout.write('*'); }
      }
    };
    process.stdin.on('data', onData);
  });
}

const email = String(process.argv[2] ?? '').trim().toLowerCase();
try {
  if (!email) throw new Error('Usage : npm run admin:set-password -- adresse@example.com');
  const first = await readSecret('Nouveau mot de passe (8 caractères min.) : ');
  const second = await readSecret('Confirmer le mot de passe : ');
  if (first.length < 8) throw new Error('Le mot de passe doit contenir au moins 8 caractères.');
  if (first !== second) throw new Error('Les mots de passe ne correspondent pas.');
  const hash = await bcrypt.hash(first, 12);
  const [result] = await pool.execute('UPDATE auth_users SET password_hash=? WHERE email=?', [hash, email]);
  if (!result.affectedRows) throw new Error(`Aucun compte trouvé pour ${email}.`);
  console.info(`Mot de passe défini pour ${email}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
