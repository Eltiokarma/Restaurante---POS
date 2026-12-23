"""Apertura y cierre de caja.

Flujo: al empezar el servicio, el cajero abre la caja con el fondo
inicial (sencillo para vueltos). Al terminar, cuenta el efectivo y
cierra: el sistema calcula lo esperado (fondo + ventas del tramo) y la
diferencia. Puede haber VARIAS cajas en un mismo día (turnos): cerrada
una, se puede abrir la siguiente, y cada una cuadra solo con las ventas
de su tramo del día. El cierre se puede corregir re-cerrando.
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..auth import requiere_admin
from ..db import get_db
from ..models import CierreCaja, EgresoCaja, MovimientoCaja, Orden, OrdenItem, Plato, ahora_lima, hoy_lima
from ..permisos import Actor, actor_actual, exigir

router = APIRouter(prefix="/api/caja", tags=["caja"])


class AperturaIn(BaseModel):
    monto_apertura: float = Field(ge=0, le=10_000)
    notas: str = ""


class CierreIn(BaseModel):
    monto_contado: float = Field(ge=0, le=100_000)
    notas: str = ""


def _ventas_de_hoy(db: Session, desde_id: int | None = None) -> dict:
    """Ventas del día desglosadas por método de pago.

    `desde_id` acota a las órdenes posteriores a una caja anterior del
    día (turnos): así cada caja cuadra solo con las ventas de su tramo y
    ninguna venta queda fuera. None = todo el día (la primera caja).

    Una orden sin método registrado se asume EFECTIVO (comportamiento
    histórico: si la caja no usa los botones de cobro, el cierre sigue
    cuadrando como antes).
    """
    ordenes = [
        o for o in db.scalars(select(Orden).where(Orden.fecha == hoy_lima())).all()
        if o.estado != "anulada" and (desde_id is None or o.id > desde_id)
    ]
    # Se fue sin pagar y se dio por perdido: es venta (Finanzas anota la
    # pérdida aparte), pero esa plata no está en el cajón
    from .orders import ordenes_incobrables

    perdidas = ordenes_incobrables(db)

    def sin_entrar(o: Orden) -> bool:
        return o.pago_pendiente or (o.metodo_pago is None and o.id in perdidas)

    efectivo = sum(o.total for o in ordenes if o.metodo_pago in (None, "efectivo"))
    tarjeta = sum(o.total for o in ordenes if o.metodo_pago == "tarjeta")
    yape = sum(o.total for o in ordenes if o.metodo_pago == "yape")
    # Mixto: la parte Yape que puso la caja; el resto es efectivo. Sin
    # desglosar aún, todo cuenta como efectivo (y se avisa para ponerlo)
    mixtos = [o for o in ordenes if o.metodo_pago == "mixto"]
    yape += sum(o.pago_yape or 0.0 for o in mixtos)
    efectivo += sum(o.total - (o.pago_yape or 0.0) for o in mixtos)
    return {
        "total_vendido": round(efectivo + tarjeta + yape, 2),
        "ventas_efectivo": round(efectivo, 2),
        "ventas_tarjeta": round(tarjeta, 2),
        "ventas_yape": round(yape, 2),
        "sin_registrar": sum(
            1 for o in ordenes if o.metodo_pago is None and not sin_entrar(o)
        ),
        "mixto_sin_desglose": sum(1 for o in mixtos if o.pago_yape is None),
        # Tickets marcados "falta pagar": esa plata NO entró todavía
        "por_cobrar": round(sum(o.total for o in ordenes if sin_entrar(o)), 2),
        # Vueltos por dar: esa plata está DE MÁS en el cajón
        "vueltos_pendientes": round(
            sum(o.vuelto_pendiente or 0.0 for o in ordenes), 2
        ),
    }


def _a_dict(
    registro: CierreCaja | None, ventas: dict, turno: int = 1, egresos: float = 0.0,
    cobrado_de_otros_dias: float = 0.0,
) -> dict:
    base = {
        "abierta": False, "cerrada": False, "ventas_despues_del_cierre": False,
        "egresos": 0.0,
        # Efectivo que entró hoy por ventas de otros días (parte del esperado)
        "cobrado_de_otros_dias": cobrado_de_otros_dias, **ventas,
    }
    if registro is None:
        return base

    cerrada = registro.hora_cierre is not None
    # Con la caja cerrada manda el snapshot del cierre; abierta, lo vivo
    base["egresos"] = (
        registro.egresos if cerrada and registro.egresos is not None else round(egresos, 2)
    )
    if cerrada:
        # Con la caja cerrada se muestra el SNAPSHOT del cierre (lo que se
        # cuadró), no las ventas vivas: así los números son consistentes
        # con la diferencia guardada. Si llegaron ventas después, se avisa
        # para que el cajero corrija el conteo (re-cerrar).
        base.update({
            "total_vendido": registro.total_sistema or 0.0,
            # Cierres anteriores a la migración: todo su total fue efectivo
            "ventas_efectivo": (
                registro.ventas_efectivo
                if registro.ventas_efectivo is not None
                else (registro.total_sistema or 0.0)
            ),
            "ventas_tarjeta": registro.ventas_tarjeta or 0.0,
            "ventas_yape": registro.ventas_yape or 0.0,
            "por_cobrar": (
                registro.por_cobrar
                if registro.por_cobrar is not None
                else ventas.get("por_cobrar", 0.0)
            ),
            "vueltos_pendientes": (
                registro.vueltos_pendientes
                if registro.vueltos_pendientes is not None
                else ventas.get("vueltos_pendientes", 0.0)
            ),
            "ventas_despues_del_cierre": round(ventas["total_vendido"], 2)
            != round(registro.total_sistema or 0.0, 2),
        })

    # Descuadre con signo y magnitud SEPARADOS (§4): el cliente lo muestra
    # como cifra grande sin reconstruir el signo
    descuadre = None
    if registro.diferencia is not None:
        descuadre = {
            "tipo": (
                "exacta" if registro.diferencia == 0
                else "sobra" if registro.diferencia > 0
                else "falta"
            ),
            "monto": round(abs(registro.diferencia), 2),
        }

    return {
        **base,
        "abierta": not cerrada,
        "cerrada": cerrada,
        "turno": turno,
        "fecha": registro.fecha.isoformat(),
        "hora_apertura": registro.hora_apertura,
        "monto_apertura": registro.monto_apertura,
        "hora_cierre": registro.hora_cierre,
        "monto_contado": registro.monto_contado,
        "total_sistema": registro.total_sistema,
        "diferencia": registro.diferencia,
        "descuadre": descuadre,
        "notas": registro.notas,
    }


def _egresos_de(db: Session, registro: CierreCaja | None) -> list[EgresoCaja]:
    if registro is None:
        return []
    return list(db.scalars(
        select(EgresoCaja).where(EgresoCaja.cierre_id == registro.id).order_by(EgresoCaja.id)
    ))


def _total_egresos(egresos: list[EgresoCaja]) -> float:
    return round(sum(e.monto for e in egresos), 2)


def _movimientos_de(db: Session, registro: CierreCaja | None) -> list[MovimientoCaja]:
    """Movimientos de ESTA caja que sí mueven el efectivo del cajón
    (hoy: el cobro en efectivo de una venta de un día anterior)."""
    if registro is None:
        return []
    return list(db.scalars(
        select(MovimientoCaja).where(
            MovimientoCaja.cierre_id == registro.id,
            MovimientoCaja.afecta_caja == True,  # noqa: E712
        ).order_by(MovimientoCaja.id)
    ).all())


def _neto_movimientos(movimientos: list[MovimientoCaja]) -> float:
    return round(sum(m.monto if m.tipo == "entra" else -m.monto for m in movimientos), 2)


def _registrar_descuadre(db: Session, registro: CierreCaja) -> None:
    """Deja el sobrante o faltante del cierre anotado como movimiento.

    Pedido del dueño: "el exceso se considera un ingreso extra con la
    categoría de descuadre, hay negativo y positivo". No toca el cajón
    (`afecta_caja=False`): esa plata ya está —o ya no está— ahí; esto es
    solo para que Finanzas lo vea. Re-cerrar reemplaza el anterior."""
    for viejo in db.scalars(select(MovimientoCaja).where(
        MovimientoCaja.cierre_id == registro.id,
        MovimientoCaja.categoria == "descuadre",
    )).all():
        db.delete(viejo)

    diferencia = registro.diferencia or 0.0
    if abs(diferencia) < 0.01:
        return
    sobra = diferencia > 0
    hora = (registro.hora_cierre or "")[:5]
    db.add(MovimientoCaja(
        fecha=registro.fecha,
        hora=registro.hora_cierre or ahora_lima().strftime("%H:%M:%S"),
        tipo="entra" if sobra else "sale",
        concepto=("Sobró en el cierre" if sobra else "Faltó en el cierre")
                 + (f" de las {hora}" if hora else ""),
        monto=round(abs(diferencia), 2),
        categoria="descuadre",
        cierre_id=registro.id,
        afecta_caja=False,
    ))


def _registros_de_hoy(db: Session) -> list[CierreCaja]:
    return list(db.scalars(
        select(CierreCaja).where(CierreCaja.fecha == hoy_lima()).order_by(CierreCaja.id)
    ))


def _turno_actual(db: Session) -> tuple[CierreCaja | None, int]:
    """La caja vigente del día (la última) y su número de turno.

    Las cajas anteriores ya quedaron cuadradas: su tramo termina donde
    empieza el de la siguiente (desde_orden_id).
    """
    registros = _registros_de_hoy(db)
    if not registros:
        return None, 0
    return registros[-1], len(registros)


@router.get("/hoy")
def estado_de_hoy(db: Session = Depends(get_db)):
    registro, turno = _turno_actual(db)
    desde_id = registro.desde_orden_id if registro is not None else None
    egresos = _total_egresos(_egresos_de(db, registro))
    return _a_dict(registro, _ventas_de_hoy(db, desde_id), turno, egresos,
                   _neto_movimientos(_movimientos_de(db, registro)))


@router.post("/abrir", status_code=201)
def abrir(payload: AperturaIn, db: Session = Depends(get_db), actor: Actor = Depends(actor_actual)):
    exigir(actor, "caja", db)
    ultimo, turnos = _turno_actual(db)
    if ultimo is not None and ultimo.hora_cierre is None:
        raise HTTPException(
            status_code=409, detail="La caja ya está abierta; ciérrala antes de abrir otra"
        )
    ahora = ahora_lima()
    # Segunda caja del día en adelante: lo vendido hasta ahora quedó
    # cuadrado en la anterior; esta arranca desde la última orden del día
    desde_id = None
    if ultimo is not None:
        desde_id = db.scalar(
            select(func.max(Orden.id)).where(Orden.fecha == hoy_lima())
        )
    registro = CierreCaja(
        fecha=ahora.date(),
        desde_orden_id=desde_id,
        hora_apertura=ahora.strftime("%H:%M:%S"),
        monto_apertura=round(payload.monto_apertura, 2),
        notas=payload.notas.strip(),
    )
    db.add(registro)
    db.commit()
    return _a_dict(registro, _ventas_de_hoy(db, desde_id), turnos + 1)


@router.post("/cerrar")
def cerrar(payload: CierreIn, db: Session = Depends(get_db), actor: Actor = Depends(actor_actual)):
    """Cierra la caja del día. El conteo de efectivo se cuadra SOLO contra
    el efectivo esperado (fondo + ventas en efectivo del tramo); tarjeta y
    Yape se reportan aparte. Re-cerrar actualiza el conteo (corrección)."""
    exigir(actor, "caja", db)
    registro, turno = _turno_actual(db)
    if registro is None:
        raise HTTPException(status_code=409, detail="La caja de hoy no está abierta todavía")

    ventas = _ventas_de_hoy(db, registro.desde_orden_id)
    egresos = _total_egresos(_egresos_de(db, registro))
    # Cobros de ventas de días anteriores: plata que entró hoy al cajón
    # sin ser venta de hoy (y por eso no está en ventas_efectivo).
    movimientos = _neto_movimientos(_movimientos_de(db, registro))
    # Los egresos salieron del cajón y lo "por cobrar" nunca entró: bajan
    # el esperado. Los vueltos por dar están de más en el cajón: lo suben.
    esperado_efectivo = round(
        registro.monto_apertura + ventas["ventas_efectivo"] - egresos
        - ventas["por_cobrar"] + ventas["vueltos_pendientes"] + movimientos, 2,
    )
    registro.hora_cierre = ahora_lima().strftime("%H:%M:%S")
    registro.monto_contado = round(payload.monto_contado, 2)
    registro.total_sistema = ventas["total_vendido"]
    registro.ventas_efectivo = ventas["ventas_efectivo"]
    registro.ventas_tarjeta = ventas["ventas_tarjeta"]
    registro.ventas_yape = ventas["ventas_yape"]
    registro.egresos = egresos
    registro.por_cobrar = ventas["por_cobrar"]
    registro.vueltos_pendientes = ventas["vueltos_pendientes"]
    registro.diferencia = round(registro.monto_contado - esperado_efectivo, 2)
    if payload.notas.strip():
        registro.notas = payload.notas.strip()
    db.flush()
    _registrar_descuadre(db, registro)
    db.commit()
    _encolar_resumen_de_cierre(db, registro)
    return _a_dict(registro, ventas, turno, egresos, movimientos)


def _encolar_resumen_de_cierre(db: Session, registro: CierreCaja) -> None:
    """En modo puente, el cierre imprime su resumen por la ticketera.

    Se marca en config qué cierre imprimir; la cola lo renderiza y quien
    imprime confirma con POST /api/print/cierre/impresa (misma mecánica
    que el ticket de prueba). En modo terminal imprime la propia caja."""
    from ..models import Config
    from .config import leer_config

    if leer_config(db)["modo_impresion"] != "puente":
        return
    marca = db.get(Config, "imprimir_cierre")
    if marca is None:
        db.add(Config(clave="imprimir_cierre", valor=str(registro.id)))
    else:
        marca.valor = str(registro.id)
    db.commit()


def _venta_del_turno(db: Session, registro: CierreCaja) -> dict:
    """Lo vendido en el tramo de esta caja: pedidos, menús y platos.

    El tramo va desde donde empezó esta caja (desde_orden_id) hasta donde
    empezó la siguiente del mismo día, igual que el cuadre de plata.
    """
    siguiente = db.scalar(
        select(CierreCaja)
        .where(CierreCaja.fecha == registro.fecha, CierreCaja.id > registro.id)
        .order_by(CierreCaja.id)
    )
    hasta_id = siguiente.desde_orden_id if siguiente is not None else None
    ordenes = [
        o for o in db.scalars(select(Orden).where(Orden.fecha == registro.fecha)).all()
        if (registro.desde_orden_id is None or o.id > registro.desde_orden_id)
        and (hasta_id is None or o.id <= hasta_id)
    ]
    validas = [o for o in ordenes if o.estado != "anulada"]
    platos: dict[str, int] = {}
    ids_de: dict[str, int] = {}
    for o in validas:
        for i in o.items:
            # El cargo por táper es cobro, no un plato vendido
            if i.es_cargo:
                continue
            platos[i.nombre_snapshot] = platos.get(i.nombre_snapshot, 0) + i.cantidad
            if i.plato_id is not None:
                ids_de[i.nombre_snapshot] = i.plato_id

    # Cuántos SOBRAN (pedido del dueño): las porciones puestas ese día en
    # "¿Cuántos hay hoy?" menos lo vendido en TODO el día (el stock es del
    # día, no del turno). Sin porciones puestas, no se sabe: None
    con_stock = {
        p.id: p for p in db.scalars(select(Plato).where(Plato.stock_fecha == registro.fecha)).all()
        if p.stock_hoy is not None
    }
    vendidos_dia: dict[int, int] = {}
    if con_stock:
        for i in db.scalars(
            select(OrdenItem).join(Orden, OrdenItem.orden_id == Orden.id).where(
                Orden.fecha == registro.fecha, Orden.estado != "anulada",
                OrdenItem.plato_id.in_(con_stock), OrdenItem.es_cargo == False,  # noqa: E712
            )
        ).all():
            vendidos_dia[i.plato_id] = vendidos_dia.get(i.plato_id, 0) + i.cantidad
    # Lo que tenía porciones y no se vendió en el turno también sobra
    for p in con_stock.values():
        if p.nombre not in platos and p.id not in ids_de.values():
            platos[p.nombre] = 0
            ids_de[p.nombre] = p.id

    def sobran(nombre: str) -> int | None:
        plato = con_stock.get(ids_de.get(nombre, -1))
        return None if plato is None else plato.stock_hoy - vendidos_dia.get(plato.id, 0)

    return {
        "pedidos": len(validas),
        "anulados": len(ordenes) - len(validas),
        "menus": sum(m.cantidad for o in validas for m in o.menus),
        # Lo más vendido arriba; a igual cantidad, por nombre
        "platos": [
            {"nombre": n, "cantidad": c, "sobran": sobran(n)}
            for n, c in sorted(platos.items(), key=lambda x: (-x[1], x[0]))
        ],
    }


def resumen_de_cierre(db: Session, registro: CierreCaja) -> dict:
    """Datos del ticket de resumen de un cierre (para la impresión)."""
    registros = _registros_de_hoy(db) if registro.fecha == hoy_lima() else []
    turno = next(
        (n for n, r in enumerate(registros, start=1) if r.id == registro.id), 1
    )
    egresos = _egresos_de(db, registro)
    return {
        "fecha": registro.fecha.isoformat(),
        "turno": turno,
        "turnos_del_dia": max(len(registros), turno),
        "hora_apertura": registro.hora_apertura,
        "hora_cierre": registro.hora_cierre,
        "monto_apertura": registro.monto_apertura,
        "ventas_efectivo": registro.ventas_efectivo or 0.0,
        "ventas_tarjeta": registro.ventas_tarjeta or 0.0,
        "ventas_yape": registro.ventas_yape or 0.0,
        "total_sistema": registro.total_sistema or 0.0,
        "egresos": [
            {"hora": e.hora, "concepto": e.concepto, "monto": e.monto} for e in egresos
        ],
        "egresos_total": registro.egresos if registro.egresos is not None else _total_egresos(egresos),
        "por_cobrar": registro.por_cobrar or 0.0,
        "vueltos_pendientes": registro.vueltos_pendientes or 0.0,
        "cobrado_de_otros_dias": _neto_movimientos(_movimientos_de(db, registro)),
        "monto_contado": registro.monto_contado or 0.0,
        "venta": _venta_del_turno(db, registro),
        "diferencia": registro.diferencia or 0.0,
    }


# ---------- Egresos del turno ("salió plata del cajón") ----------


class EgresoIn(BaseModel):
    concepto: str = Field(min_length=1, max_length=120)
    monto: float = Field(gt=0, le=10_000)
    # Clave de categoría para agrupar en Finanzas (la lista vive en el front)
    categoria: str = Field(default="otros", min_length=1, max_length=40)


def _egresos_a_dict(egresos: list[EgresoCaja]) -> dict:
    return {
        "egresos": [
            {"id": e.id, "hora": e.hora, "concepto": e.concepto, "monto": e.monto,
             "categoria": e.categoria}
            for e in egresos
        ],
        "total": _total_egresos(egresos),
    }


@router.get("/egresos")
def egresos_del_turno(db: Session = Depends(get_db)):
    registro, _ = _turno_actual(db)
    return _egresos_a_dict(_egresos_de(db, registro))


@router.post("/egresos", status_code=201)
def registrar_egreso(payload: EgresoIn, db: Session = Depends(get_db),
                     actor: Actor = Depends(actor_actual)):
    exigir(actor, "caja", db)
    registro, _ = _turno_actual(db)
    if registro is None or registro.hora_cierre is not None:
        raise HTTPException(
            status_code=409, detail="Abre la caja antes de registrar un egreso"
        )
    ahora = ahora_lima()
    db.add(EgresoCaja(
        cierre_id=registro.id,
        fecha=ahora.date(),
        hora=ahora.strftime("%H:%M:%S"),
        concepto=payload.concepto.strip(),
        monto=round(payload.monto, 2),
        categoria=payload.categoria.strip() or "otros",
    ))
    db.commit()
    return _egresos_a_dict(_egresos_de(db, registro))


@router.delete("/egresos/{egreso_id}")
def borrar_egreso(egreso_id: int, db: Session = Depends(get_db),
                  actor: Actor = Depends(actor_actual)):
    exigir(actor, "caja_delicado", db, registrar="borrar_egreso")
    egreso = db.get(EgresoCaja, egreso_id)
    if egreso is None:
        raise HTTPException(status_code=404, detail="Ese egreso ya no existe")
    registro, _ = _turno_actual(db)
    if registro is None or egreso.cierre_id != registro.id or registro.hora_cierre is not None:
        # Con la caja cerrada el egreso ya entró al cuadre: no se toca
        raise HTTPException(
            status_code=409, detail="Solo se borran egresos de la caja abierta"
        )
    db.delete(egreso)
    db.commit()
    return _egresos_a_dict(_egresos_de(db, registro))


class FondoIn(BaseModel):
    monto_apertura: float = Field(ge=0, le=10_000)


@router.get("/resumen-cierre")
def ver_resumen_de_cierre(db: Session = Depends(get_db)):
    """El resumen del último cierre de hoy, para verlo en pantalla (lo
    mismo que sale impreso: lo vendido, cuánto sobra y el cuadre)."""
    registro, _ = _turno_actual(db)
    if registro is None or registro.hora_cierre is None:
        raise HTTPException(status_code=409, detail="La caja de hoy todavía no se ha cerrado")
    return resumen_de_cierre(db, registro)


@router.post("/imprimir-cierre")
def imprimir_cierre(db: Session = Depends(get_db), actor: Actor = Depends(actor_actual)):
    """Vuelve a mandar el resumen del último cierre a la ticketera (la app
    de la impresora estaba apagada al cerrar, se acabó el papel…)."""
    exigir(actor, "caja", db)
    from .config import leer_config

    registro, _ = _turno_actual(db)
    if registro is None or registro.hora_cierre is None:
        raise HTTPException(status_code=409, detail="La caja de hoy no está cerrada")
    if leer_config(db)["modo_impresion"] != "puente":
        raise HTTPException(status_code=409, detail="En este modo el resumen se imprime desde la caja")
    _encolar_resumen_de_cierre(db, registro)
    return {"ok": True}


@router.post("/reabrir")
def reabrir(db: Session = Depends(get_db), actor: Actor = Depends(actor_actual)):
    """Deshace el cierre del día: la caja queda abierta otra vez.

    Para el caso real del local: se cerró por error (o en una demo) y hay
    que seguir operando el día normal. Las ventas nunca se tocan; solo se
    borra el conteo, que se vuelve a hacer al cierre de verdad. Con varias
    cajas en el día, se reabre la última."""
    exigir(actor, "caja_delicado", db, registrar="reabrir_caja")
    registro, turno = _turno_actual(db)
    if registro is None:
        raise HTTPException(status_code=409, detail="La caja de hoy no está abierta todavía")
    if registro.hora_cierre is None:
        raise HTTPException(status_code=409, detail="La caja de hoy no está cerrada")
    registro.hora_cierre = None
    registro.monto_contado = None
    registro.total_sistema = None
    registro.ventas_efectivo = None
    registro.ventas_tarjeta = None
    registro.ventas_yape = None
    registro.egresos = None
    registro.por_cobrar = None
    registro.vueltos_pendientes = None
    registro.diferencia = None
    _registrar_descuadre(db, registro)  # sin diferencia: borra el anotado
    db.commit()
    egresos = _total_egresos(_egresos_de(db, registro))
    return _a_dict(registro, _ventas_de_hoy(db, registro.desde_orden_id), turno, egresos,
                   _neto_movimientos(_movimientos_de(db, registro)))


@router.put("/apertura")
def corregir_fondo(payload: FondoIn, db: Session = Depends(get_db),
                   actor: Actor = Depends(actor_actual)):
    """Corrige el fondo inicial de la caja de hoy (abierta o cerrada).

    Si ya se cerró, el descuadre se recalcula con el fondo nuevo sobre el
    snapshot del cierre (el conteo hecho no se pierde)."""
    exigir(actor, "caja_delicado", db, registrar="corregir_fondo")
    registro, turno = _turno_actual(db)
    if registro is None:
        raise HTTPException(status_code=409, detail="La caja de hoy no está abierta todavía")
    registro.monto_apertura = round(payload.monto_apertura, 2)
    if registro.hora_cierre is not None and registro.monto_contado is not None:
        esperado_efectivo = round(
            registro.monto_apertura + (registro.ventas_efectivo or 0.0)
            - (registro.egresos or 0.0)
            - (registro.por_cobrar or 0.0) + (registro.vueltos_pendientes or 0.0)
            + _neto_movimientos(_movimientos_de(db, registro)), 2
        )
        registro.diferencia = round(registro.monto_contado - esperado_efectivo, 2)
        _registrar_descuadre(db, registro)
    db.commit()
    egresos = _total_egresos(_egresos_de(db, registro))
    return _a_dict(registro, _ventas_de_hoy(db, registro.desde_orden_id), turno, egresos,
                   _neto_movimientos(_movimientos_de(db, registro)))


@router.get("/historial", dependencies=[Depends(requiere_admin)])
def historial(db: Session = Depends(get_db)):
    """Últimos 30 cierres, para el admin. Un día con varias cajas sale
    con una fila por caja, numeradas por turno."""
    registros = db.scalars(
        select(CierreCaja).order_by(CierreCaja.fecha.desc(), CierreCaja.id.desc()).limit(30)
    ).all()
    # Número de turno dentro de su día (1 = la primera caja de esa fecha)
    pares = db.execute(
        select(CierreCaja.fecha, CierreCaja.id)
        .where(CierreCaja.fecha.in_({r.fecha for r in registros}))
    ).all()
    turno_de: dict[int, int] = {}
    visto: dict = {}
    for fecha, id_ in sorted(pares):
        visto[fecha] = visto.get(fecha, 0) + 1
        turno_de[id_] = visto[fecha]
    egresos_por_cierre = dict(db.execute(
        select(EgresoCaja.cierre_id, func.sum(EgresoCaja.monto))
        .group_by(EgresoCaja.cierre_id)
    ).all())
    return {"cierres": [
        _a_dict(r, {
            "total_vendido": r.total_sistema or 0.0,
            # Cierres previos a la migración (columnas NULL): por la
            # semántica histórica, todo su total fue efectivo
            "ventas_efectivo": (
                r.ventas_efectivo if r.ventas_efectivo is not None else (r.total_sistema or 0.0)
            ),
            "ventas_tarjeta": r.ventas_tarjeta or 0.0,
            "ventas_yape": r.ventas_yape or 0.0,
            "sin_registrar": 0,
            "por_cobrar": r.por_cobrar or 0.0,
            "vueltos_pendientes": r.vueltos_pendientes or 0.0,
        }, turno_de.get(r.id, 1), round(egresos_por_cierre.get(r.id, 0.0) or 0.0, 2),
            _neto_movimientos(_movimientos_de(db, r)))
        for r in registros
    ]}
