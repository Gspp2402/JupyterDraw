#!/usr/bin/env bash
# Compila l'estensione e la installa negli ambienti Python locali, poi verifica che i file
# installati coincidano con la build appena fatta.
#
# Ambienti predefiniti, in quest'ordine: il .venv del progetto (test) e poi il conda "jupyter"
# (uso reale). Se il .venv fallisce lo script si ferma senza toccare il conda. Per cambiarli:
#   JD_ENVS="/percorso/env1 /percorso/env2" npm run install:local
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

envs="${JD_ENVS:-$root/.venv $HOME/Programmi/miniconda3/envs/jupyter}"
build_dir="jupyter_draw/labextension/static"

# Nel conda (uso reale) va solo codice con i test verdi.
echo "==> Test"
npm test --silent > /dev/null 2>&1 || { echo "!!  test falliti, non installo nulla (vedi npm test)"; exit 1; }

# `jupyter` non è nel PATH di sistema: per la build si usa quello del .venv.
echo "==> Build"
PATH="$root/.venv/bin:$PATH" npm run --silent build > /dev/null

for env in $envs; do
  python="$env/bin/python"
  if [ ! -x "$python" ]; then
    echo "!!  $env: python non trovato, mi fermo"
    exit 1
  fi
  echo "==> Installo in $env"
  "$python" -m pip install . --force-reinstall --no-deps --quiet
  installed="$env/share/jupyter/labextensions/jupyter-draw/static"
  if diff -rq "$build_dir" "$installed" > /dev/null; then
    echo "    ok: identico alla build"
  else
    echo "!!  $env: i file installati non coincidono con la build, mi fermo"
    exit 1
  fi
done

echo "Fatto. Riavvia JupyterLab e ricarica la pagina con Ctrl+Shift+R."
