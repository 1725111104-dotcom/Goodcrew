#!/usr/bin/env bash
# SOLO PRUEBAS: recrea la base local con el esquema, las funciones y reactivos de relleno.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-54329} PGUSER=${PGUSER:-postgres}
BD=${PGDATABASE:-goodcrew_test}
psql -X -q -d postgres -c "DROP DATABASE IF EXISTS $BD WITH (FORCE)" -c "CREATE DATABASE $BD"
for f in test/mock/supabase_stub.sql sql/01_esquema.sql sql/02_funciones.sql test/mock/reactivos_prueba.sql; do
  psql -X -q -v ON_ERROR_STOP=1 -d "$BD" -f "$f"
done
echo "Base $BD lista."
