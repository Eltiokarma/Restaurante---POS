"""Alza de S/ 1 en los segundos (pedido del dueño, 23/12/2026).

Corre UNA sola vez, al arrancar la versión que la trae (marca en `config`):

- el menú de S/ 11 pasa a S/ 12, en las plantillas de hoy y en cada menú
  guardado (Lunes a Sábado), que lleva su propio precio y repondría el viejo;
- el segundo suelto (a la carta o como porción extra) de S/ 10 pasa a S/ 11;
- la causa y la papa a la huancaína sin recargo quedan con S/ 1.

Solo toca los montos exactos de antes: un precio que el dueño ya cambió a
mano se respeta. Las órdenes no se tocan: guardan su propio snapshot.
"""
import json
import logging
import unicodedata

from sqlalchemy import select

from ..db import SessionLocal
from ..models import Config, MenuGuardado, MenuPlantilla, Plato

logger = logging.getLogger("uvicorn.error")

MARCA = "alza_segundos_2026_12"
MENU_ANTES, MENU_AHORA = 11.0, 12.0
SEGUNDO_ANTES, SEGUNDO_AHORA = 10.0, 11.0
RECARGO_ENTRADA = 1.0


def _es(monto: float | None, esperado: float) -> bool:
    return monto is not None and abs(monto - esperado) < 0.005


def _lleva_recargo(plato: Plato) -> bool:
    """Causa y papa a la huancaína, como ENTRADA (un tallarín a la
    huancaína es segundo y no entra)."""
    sin_tildes = unicodedata.normalize("NFD", plato.nombre.lower())
    nombre = "".join(c for c in sin_tildes if not unicodedata.combining(c))
    return plato.categoria == "entrada" and (
        "causa" in nombre.split() or ("papa" in nombre and "huancaina" in nombre)
    )


def _subir_guardado(datos: dict, segundos: set[int], con_recargo: set[int]) -> int:
    """Lo mismo que en las plantillas, sobre el JSON de un menú guardado."""
    cambios = 0
    for pl in datos.get("plantillas", []):
        if _es(pl.get("precio"), MENU_ANTES):
            pl["precio"] = MENU_AHORA
            cambios += 1
        for t in pl.get("tiempos", []):
            alternativas = t.get("alternativas", [])
            if _es(t.get("precio_extra"), SEGUNDO_ANTES) and any(
                a["plato_id"] in segundos for a in alternativas
            ):
                t["precio_extra"] = SEGUNDO_AHORA
                cambios += 1
            for a in alternativas:
                if a["plato_id"] in con_recargo and _es(a.get("recargo", 0.0), 0.0):
                    a["recargo"] = RECARGO_ENTRADA
                    cambios += 1
    return cambios


def aplicar_alza_de_segundos() -> None:
    db = SessionLocal()
    try:
        if db.get(Config, MARCA) is not None:
            return
        platos = db.scalars(select(Plato)).all()
        segundos = {p.id for p in platos if p.categoria == "fondo"}
        con_recargo = {p.id for p in platos if _lleva_recargo(p)}

        sueltos = 0
        for plato in platos:
            if plato.id in segundos and _es(plato.precio, SEGUNDO_ANTES):
                plato.precio = SEGUNDO_AHORA
                sueltos += 1

        menus = 0
        for plantilla in db.scalars(select(MenuPlantilla)).all():
            if _es(plantilla.precio, MENU_ANTES):
                plantilla.precio = MENU_AHORA
                menus += 1
            for tiempo in plantilla.tiempos:
                if _es(tiempo.precio_extra, SEGUNDO_ANTES) and any(
                    a.plato_id in segundos for a in tiempo.alternativas
                ):
                    tiempo.precio_extra = SEGUNDO_AHORA
                for a in tiempo.alternativas:
                    if a.plato_id in con_recargo and _es(a.recargo, 0.0):
                        a.recargo = RECARGO_ENTRADA

        guardados = 0
        for guardado in db.scalars(select(MenuGuardado)).all():
            datos = json.loads(guardado.datos_json)
            if _subir_guardado(datos, segundos, con_recargo):
                # `actualizado` no se toca: es la fecha en que lo guardó el dueño
                guardado.datos_json = json.dumps(datos, ensure_ascii=False)
                guardados += 1

        db.add(Config(clave=MARCA, valor="1"))
        db.commit()
        logger.info(
            "Alza de segundos: %d menús, %d menús guardados y %d segundos sueltos",
            menus, guardados, sueltos,
        )
    except Exception:
        # Todo o nada: con un dato raro el local abre igual con los precios
        # de antes y se reintenta en el próximo arranque
        db.rollback()
        logger.exception("No se pudo aplicar el alza de segundos")
    finally:
        db.close()
