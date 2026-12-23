"""Copias de seguridad de la base de datos.

Usado por dos vías:
- `python backup.py` (manual o tarea programada del sistema).
- La tarea de fondo del servidor, que refresca la copia del día cada
  30 minutos mientras el sistema corre (`ciclo_backup_automatico`).

Una copia por día (backups/pos-AAAA-MM-DD.db), refrescada in situ; se
conservan las últimas RETENER copias. La carpeta va JUNTO A LA BASE: en la
nube el programa se borra en cada despliegue y solo sobrevive el volumen
donde vive la base; dentro del programa se perdían todas.
"""
import asyncio
import logging
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path

from ..db import BACKEND_DIR, DATABASE_PATH
from ..models import hoy_lima

logger = logging.getLogger("uvicorn.error")

BACKUPS_DIR = Path(DATABASE_PATH).parent / "backups"
# En la PC del local sobra disco; un volumen en la nube es chico y si las
# copias lo llenan, la base deja de poder guardar pedidos
RETENER = 60 if Path(DATABASE_PATH).parent == BACKEND_DIR else 14
ESPACIO_MINIMO = 100 * 1024 * 1024
INTERVALO_SEG = 30 * 60
RETRASO_INICIAL_SEG = 60


def crear_backup(directorio: Path | None = None) -> Path | None:
    """Crea (o refresca) la copia de hoy. Devuelve la ruta, o None si no
    hay base de datos que respaldar o queda muy poco disco."""
    origen = Path(DATABASE_PATH)
    if not origen.exists():
        return None

    directorio = directorio or BACKUPS_DIR
    directorio.mkdir(parents=True, exist_ok=True)
    destino = directorio / f"pos-{hoy_lima().isoformat()}.db"

    for viejo in sorted(directorio.glob("pos-*.db"))[:-RETENER]:
        viejo.unlink()

    libre = shutil.disk_usage(directorio).free
    if libre < origen.stat().st_size + ESPACIO_MINIMO:
        logger.warning("Sin copia de seguridad: quedan %.0f MB de disco", libre / 1024**2)
        return None

    # sqlite3.backup copia de forma consistente aunque el servidor esté
    # escribiendo (una copia de archivo a secas podría salir corrupta)
    # Primero a un archivo aparte: si se corta, la copia buena sigue ahí
    parcial = destino.with_suffix(".parcial")
    try:
        with closing(sqlite3.connect(origen)) as con_origen, closing(sqlite3.connect(parcial)) as con_destino:
            con_origen.backup(con_destino)
        parcial.replace(destino)
    finally:
        parcial.unlink(missing_ok=True)

    return destino


async def ciclo_backup_automatico() -> None:
    """Tarea de fondo: refresca la copia del día cada 30 minutos, así lo
    máximo que se puede perder ante una falla del disco es media hora.
    El primer respaldo espera un minuto para no estorbar el arranque."""
    await asyncio.sleep(RETRASO_INICIAL_SEG)
    while True:
        try:
            destino = await asyncio.to_thread(crear_backup)
            if destino is not None:
                logger.info("Backup automático: %s", destino.name)
        except Exception:
            logger.exception("Falló el backup automático; se reintenta en el próximo ciclo")
        await asyncio.sleep(INTERVALO_SEG)
