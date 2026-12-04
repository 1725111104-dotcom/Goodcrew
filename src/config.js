'use strict';
// Carga variables de entorno desde .env (sin dependencias) y expone la configuración.
const fs = require('node:fs');
const path = require('node:path');

function cargarEnv(archivo) {
  if (!fs.existsSync(archivo)) return;
  const texto = fs.readFileSync(archivo, 'utf8');
  for (const linea of texto.split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || linea.trim().startsWith('#')) continue;
    let valor = m[2];
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = valor;
  }
}

cargarEnv(path.join(__dirname, '..', '.env'));

const env = process.env;

const config = {
  puerto: Number(env.PORT || 3000),
  appUrl: (env.APP_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  supabaseUrl: (env.SUPABASE_URL || '').replace(/\/$/, ''),
  // Acepta las claves nuevas (sb_secret_ / sb_publishable_) y las antiguas (service_role / anon).
  supabaseServiceKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '',
  supabaseAnonKey: env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '',
  bucketFotos: env.SUPABASE_BUCKET_FOTOS || 'fotos-perfil',
  openaiKey: env.OPENAI_API_KEY || '',
  openaiModelo: env.OPENAI_MODEL || 'gpt-4o-mini',
  openaiUrl: (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
  openaiTimeoutMs: Number(env.OPENAI_TIMEOUT_MS || 45000),
  secretoSesion: env.SESSION_SECRET || '',
  horasSesion: Number(env.SESSION_HOURS || 12),
  diasInvitacion: Number(env.INVITATION_DAYS || 7),
  minutosTareas: Number(env.SCHEDULER_MINUTES || 15),
  cookieSegura: (env.APP_URL || '').startsWith('https://'),
  produccion: env.NODE_ENV === 'production',
};

function validarConfig() {
  const faltan = [];
  if (!config.supabaseUrl) faltan.push('SUPABASE_URL');
  if (!config.supabaseServiceKey) faltan.push('SUPABASE_SECRET_KEY');
  if (!config.secretoSesion || config.secretoSesion.length < 32) faltan.push('SESSION_SECRET (mínimo 32 caracteres)');
  return faltan;
}

module.exports = { config, validarConfig };
