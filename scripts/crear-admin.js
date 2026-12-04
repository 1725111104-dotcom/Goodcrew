'use strict';
// Asigna el rol de administrador (equipo de soporte) a una cuenta ya registrada.
// Uso: node scripts/crear-admin.js correo@dominio.com
const { validarConfig } = require('../src/config');
const { db } = require('../src/supabase/rest');

async function main() {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  if (!email) throw new Error('Uso: node scripts/crear-admin.js correo@dominio.com');
  const faltan = validarConfig().filter((f) => !f.startsWith('SESSION_SECRET'));
  if (faltan.length) throw new Error('Faltan variables de entorno: ' + faltan.join(', '));
  const u = await db.from('usuarios').select('id_usuario,rol,estado').eq('email', email).maybeSingle();
  if (!u) throw new Error('No existe una cuenta con ese correo. Regístrala primero en la app.');
  await db.update('usuarios', { rol: 'administrador', estado: 'activo' }).eq('id_usuario', u.id_usuario);
  console.log(`Listo: ${email} ahora es administrador.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
