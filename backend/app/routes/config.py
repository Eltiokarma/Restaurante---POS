import hmac

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import requiere_admin
from ..db import get_db
from ..models import CONFIG_DEFAULTS, Config

router = APIRouter(prefix="/api/config", tags=["config"])


class ConfigIn(BaseModel):
    nombre_local: str | None = None
    direccion: str | None = None
    ruc: str | None = None
    ventana_cancelacion_seg: int | None = None
    timeout_inactividad_seg: int | None = None
    modo_impresion: str | None = None  # "terminal" | "estacion" | "puente"
    impresora_ip: str | None = None  # impresora térmica de red (modo puente)
    impresora_puerto: int | None = None
    impresora_columnas: int | None = None
    gaveta: str | None = None  # cajón de dinero: "pin2" | "pin5" | "no"
    pin_gaveta: str | None = None  # PIN de "Abrir cajón" (4 a 8 dígitos; "" = sin PIN)
    voz_habilitada: bool | None = None  # kill switch del pedido por voz
    exigir_caja_abierta: bool | None = None  # bloquear ventas sin apertura de caja
    terminal_solo_menus: bool | None = None  # la terminal muestra solo los menús
    precio_taper: float | None = None  # S/ por porción en táper (0 = gratis)
    empaques_ofrecidos: list[str] | None = None  # qué empaques se ofrecen
    cocina_bulk_min: int | None = None  # ventana de la tanda en cocina (0 = apagado)
    cocina_tandas: bool | None = None  # tablero de tandas en /cocina
    cocina_tanda_max_tickets: int | None = None  # tope de tickets por tanda (0 = sin tope)
    equipo_activo: bool | None = None  # perfiles del equipo (admin / cajero / mozo)
    bloqueo_pantalla: bool | None = None  # volver a pedir el PIN al apagarse o sin uso


def pin_gaveta(db: Session) -> str:
    """El PIN de "Abrir cajón" ("" = sin PIN). Aparte: no va en la config pública."""
    registro = db.get(Config, "pin_gaveta")
    return (registro.valor if registro else CONFIG_DEFAULTS["pin_gaveta"]).strip()


def leer_config(db: Session) -> dict:
    valores = dict(CONFIG_DEFAULTS)
    for c in db.scalars(select(Config)).all():
        valores[c.clave] = c.valor
    from ..services.voice import claves_configuradas

    modo = valores["modo_impresion"]
    voz_habilitada = valores["voz_habilitada"] in ("1", "true", "True")
    return {
        "nombre_local": valores["nombre_local"],
        "direccion": valores["direccion"],
        "ruc": valores["ruc"],
        "ventana_cancelacion_seg": int(valores["ventana_cancelacion_seg"]),
        "timeout_inactividad_seg": int(valores["timeout_inactividad_seg"]),
        "modo_impresion": modo if modo in ("terminal", "estacion", "puente") else "terminal",
        "impresora_ip": valores["impresora_ip"].strip(),
        "impresora_puerto": int(valores["impresora_puerto"] or 9100),
        "impresora_columnas": max(24, min(64, int(valores["impresora_columnas"] or 42))),
        "gaveta": valores["gaveta"] if valores["gaveta"] in ("pin2", "pin5", "no") else "pin2",
        # Solo SI hay PIN (esta config es pública: el PIN nunca sale)
        "gaveta_con_pin": bool(valores["pin_gaveta"].strip()),
        # El toggle guardado (para el admin) y la disponibilidad efectiva
        # (toggle encendido + API keys presentes) para la terminal
        "voz_habilitada": voz_habilitada,
        "voz_disponible": voz_habilitada and claves_configuradas(),
        "exigir_caja_abierta": valores["exigir_caja_abierta"] in ("1", "true", "True"),
        "terminal_solo_menus": valores["terminal_solo_menus"] in ("1", "true", "True"),
        "precio_taper": max(0.0, float(valores["precio_taper"] or 0)),
        # mesa siempre se ofrece; el resto según lo guardado
        "empaques_ofrecidos": ["mesa"] + [
            e for e in ("taper", "bolsa", "lonchera")
            if e in valores["empaques_ofrecidos"].split(",")
        ],
        "cocina_bulk_min": max(0, int(valores["cocina_bulk_min"])),
        "cocina_tandas": valores["cocina_tandas"] in ("1", "true", "True"),
        "cocina_tanda_max_tickets": max(0, int(valores["cocina_tanda_max_tickets"] or 0)),
        "equipo_activo": valores["equipo_activo"] in ("1", "true", "True"),
        "bloqueo_pantalla": valores["bloqueo_pantalla"] in ("1", "true", "True"),
    }


@router.get("")
def obtener(db: Session = Depends(get_db)):
    # Sin auth: la terminal de cliente necesita la duración de la ventana
    # de cancelación y el timeout de inactividad.
    return leer_config(db)


class PinIn(BaseModel):
    pin: str = ""


@router.post("/desbloquear")
def desbloquear_terminal(payload: PinIn, db: Session = Depends(get_db)):
    """Con `bloqueo_pantalla` encendido, la terminal se bloquea al apagarse la
    pantalla o tras un minuto sin tocarla, y se desbloquea con el PIN del cajón (pedido del
    dueño). Solo responde si coincide: el PIN nunca sale del backend."""
    pin = pin_gaveta(db)
    if pin and not hmac.compare_digest(payload.pin.strip().encode(), pin.encode()):
        raise HTTPException(status_code=403, detail="PIN incorrecto")
    return {"ok": True}


@router.put("", dependencies=[Depends(requiere_admin)])
def actualizar(payload: ConfigIn, db: Session = Depends(get_db)):
    for clave, valor in payload.model_dump(exclude_none=True).items():
        if clave in ("voz_habilitada", "exigir_caja_abierta", "terminal_solo_menus", "cocina_tandas",
                     "equipo_activo", "bloqueo_pantalla"):
            valor = "1" if valor else "0"
        elif clave == "empaques_ofrecidos":
            valor = ",".join(e for e in valor if e in ("mesa", "taper", "bolsa", "lonchera"))
        elif clave == "gaveta":
            if valor not in ("pin2", "pin5", "no"):
                continue
        elif clave == "pin_gaveta":
            valor = valor.strip()
            if valor and not (valor.isdigit() and 4 <= len(valor) <= 8):
                continue
        elif clave == "precio_taper":
            valor = round(max(0.0, float(valor)), 2)
        registro = db.get(Config, clave)
        if registro is None:
            db.add(Config(clave=clave, valor=str(valor)))
        else:
            registro.valor = str(valor)
    db.commit()
    return leer_config(db)
