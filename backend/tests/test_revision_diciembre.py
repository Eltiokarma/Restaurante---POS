"""Fallas encontradas en la revisión general del 23/12/2026.

Cada prueba reproduce una falla real del sistema (plata que no cuadra,
pedidos dobles, papeles que dicen lo que no es) y fija cómo debe quedar.
"""
import base64
import json
from datetime import timedelta

import pytest


@pytest.fixture()
def fonda(client, db):
    """El menú con los precios nuevos: S/ 12; con causa S/ 13; el segundo
    solo S/ 11. El táper cuesta S/ 1."""
    from app.models import (
        Config, MenuAlternativa, MenuPlantilla, MenuTiempo, Plato, hoy_lima,
    )

    def plato(nombre, categoria, corto=None):
        p = Plato(nombre=nombre, categoria=categoria, precio=11.0, activo_hoy=True,
                  en_catalogo=True, ultima_vez_activo=hoy_lima(), nombre_corto=corto)
        db.add(p)
        db.flush()
        return p

    sopa, causa = plato("Sopa de casa", "entrada"), plato("Causa", "entrada")
    pollo = plato("Pollo al horno con ensalada rusa", "fondo", "Pollo horno")
    lomo = plato("Lomo saltado", "fondo")
    chicha = plato("Chicha", "bebida")
    menu = MenuPlantilla(nombre="Menú del día", precio=12.0, activo_hoy=True)
    menu.tiempos = [
        MenuTiempo(orden=1, rotulo="Entrada", descuento_si_se_quita=1.0, alternativas=[
            MenuAlternativa(plato_id=sopa.id), MenuAlternativa(plato_id=causa.id, recargo=1.0)]),
        MenuTiempo(orden=2, rotulo="Segundo", precio_extra=11.0, alternativas=[
            MenuAlternativa(plato_id=pollo.id), MenuAlternativa(plato_id=lomo.id)]),
        MenuTiempo(orden=3, rotulo="Refresco", alternativas=[MenuAlternativa(plato_id=chicha.id)]),
    ]
    db.add_all([menu, Config(clave="precio_taper", valor="1"),
                Config(clave="modo_impresion", valor="puente")])
    db.commit()
    return {"menu": menu.id, "sopa": sopa.id, "causa": causa.id, "pollo": pollo.id, "lomo": lomo.id}


def _menu(fonda, entrada="sopa", segundo="pollo", **extra):
    elecciones = {}
    if entrada:
        elecciones[1] = fonda[entrada]
    if segundo:
        elecciones[2] = fonda[segundo]
    return {"menu_id": fonda["menu"], "cantidad": 1, "elecciones": elecciones, **extra}


def _pedir(client, *menus, **extra):
    r = client.post("/api/orders", json={"menus": list(menus), **extra})
    assert r.status_code == 201, r.text
    return r.json()["orden"]


def _papeles(client, tipo):
    cola = client.get("/api/print/cola").json()["trabajos"]
    return [base64.b64decode(t["datos_b64"]).decode("cp850", "replace") for t in cola if t["tipo"] == tipo]


# ---------- El precio nuevo, igual en todas partes ----------

def test_precio_nuevo_igual_en_orden_precuenta_caja_y_cierre(client, fonda):
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    simple = _pedir(client, _menu(fonda), pago="pagado", metodo_pago="efectivo")
    con_causa = _pedir(client, _menu(fonda, "causa"), pago="pagado", metodo_pago="yape")
    solo_segundo = _pedir(client, _menu(fonda, None, omitidos=[1]), pago="pagado", metodo_pago="efectivo")
    assert [o["total"] for o in (simple, con_causa, solo_segundo)] == [12.0, 13.0, 11.0]
    papeles = _papeles(client, "orden")
    for papel, monto in zip(papeles, ("12.00", "13.00", "11.00")):
        assert f"TOTAL PAGADO S/ {monto}" in papel
    cierre = client.post("/api/caja/cerrar", json={"monto_contado": 23.0}).json()
    assert (cierre["ventas_efectivo"], cierre["ventas_yape"], cierre["diferencia"]) == (23.0, 13.0, 0.0)


# ---------- Pedidos dobles ----------

def test_reintentar_el_mismo_envio_no_duplica_el_pedido(client, fonda):
    """El pedido se guardó pero la respuesta no llegó (se cortó el wifi):
    la terminal dice "intenta de nuevo" y el segundo toque es EL MISMO."""
    cuerpo = {"menus": [_menu(fonda)], "clave_envio": "envio-abc-12345"}
    primera = client.post("/api/orders", json=cuerpo)
    segunda = client.post("/api/orders", json={**cuerpo, "pago": "pagado", "metodo_pago": "yape"})
    assert primera.status_code == segunda.status_code == 201
    assert segunda.json()["orden"]["id"] == primera.json()["orden"]["id"]
    # Lo último que se dijo del pago es lo que vale
    assert segunda.json()["orden"]["metodo_pago"] == "yape"
    assert len(client.get("/api/orders/today").json()["ordenes"]) == 1
    # Otro envío (u otra terminal, sin clave) sí es otro pedido
    client.post("/api/orders", json={**cuerpo, "clave_envio": "envio-xyz-12345"})
    client.post("/api/orders", json={"menus": [_menu(fonda)]})
    assert len(client.get("/api/orders/today").json()["ordenes"]) == 3


def test_el_pedido_se_guarda_de_una_sola_vez(client, db, fonda, monkeypatch):
    """Antes la orden se guardaba y recién DESPUÉS se le ponía la mesa, el
    pago y las gaseosas: si la impresora preguntaba en ese instante, la
    comanda salía sin eso; si algo fallaba, quedaba un pedido a medias."""
    from app.models import Bebida, Orden
    from app.routes import orders

    db.add(Bebida(nombre="Inca Kola", precio=3.0))
    db.commit()

    def se_cae(*_a, **_k):
        raise ValueError("falla a propósito")

    monkeypatch.setattr(orders, "_sumar_bebidas", se_cae)
    r = client.post("/api/orders", json={
        "menus": [_menu(fonda)], "bebidas": [{"bebida_id": 1, "cantidad": 1}]})
    assert r.status_code == 422
    assert db.query(Orden).count() == 0


# ---------- Pedidos incompletos ----------

def test_elegir_despues_respeta_el_taper_que_se_pidio(client, fonda):
    """"El segundo en táper, después te digo cuál": al elegirlo salía en
    plato y no se cobraba el táper."""
    orden = _pedir(client, _menu(fonda, "sopa", None, empaques={2: "taper"}))
    om = orden["menus"][0]
    r = client.post(f"/api/orders/{orden['id']}/menus/{om['id']}/elegir",
                    json={"tiempo_orden": 2, "plato_id": fonda["pollo"]}).json()
    segundo = next(i for i in r["menus"][0]["items"] if i["tiempo_orden"] == 2)
    assert segundo["empaque"] == "taper"
    assert segundo["nombre_corto"] == "Pollo horno"
    assert r["total"] == 13.0
    assert r["tipo_servicio"] == "mixto"


# ---------- El papel dice la verdad del pago ----------

def test_la_reimpresion_dice_pagado_si_ya_cobraron_en_caja(client, fonda):
    orden = _pedir(client, _menu(fonda), pago="pendiente")
    client.patch(f"/api/orders/{orden['id']}/pago", json={"metodo_pago": "yape"})
    client.post(f"/api/orders/{orden['id']}/reprint")
    papel = _papeles(client, "orden")[0]
    assert "NO PAG" not in papel
    assert "YAPE - TOTAL PAGADO S/ 12.00" in papel


def test_la_reimpresion_dice_no_pago_si_caja_marco_falta_pagar(client, fonda):
    orden = _pedir(client, _menu(fonda), pago="pagado", metodo_pago="efectivo")
    client.patch(f"/api/orders/{orden['id']}/pago-pendiente", json={"pendiente": True})
    client.post(f"/api/orders/{orden['id']}/reprint")
    papel = _papeles(client, "orden")[0]
    assert "TOTAL PAGADO" not in papel and "NO PAGADO" in papel
    # Y al anular no manda devolver una plata que nunca entró
    r = client.post(f"/api/orders/{orden['id']}/anular", json={"motivo": "arrepentido"}).json()
    assert r["devolver"] == 0.0


# ---------- Cierre de caja ----------

def _deuda_vieja(client, db, fonda):
    from app.models import Orden

    orden = _pedir(client, _menu(fonda), pago="pendiente")
    db.get(Orden, orden["id"]).fecha -= timedelta(days=2)
    db.commit()
    return orden


def test_corregir_el_fondo_no_olvida_lo_cobrado_de_otros_dias(client, db, fonda, admin_headers):
    vieja = _deuda_vieja(client, db, fonda)
    client.post("/api/caja/abrir", json={"monto_apertura": 100})
    client.post(f"/api/orders/{vieja['id']}/cobrar", json={"metodo_pago": "efectivo"})
    assert client.post("/api/caja/cerrar", json={"monto_contado": 162}).json()["diferencia"] == 50.0
    corregida = client.put("/api/caja/apertura", json={"monto_apertura": 150}).json()
    assert corregida["diferencia"] == 0.0
    # Y Finanzas deja de contar el descuadre que ya no existe
    d = client.get("/api/finanzas/movimientos", headers=admin_headers).json()
    assert [m for m in d["movimientos"] if m["categoria"] == "descuadre"] == []


def test_el_papel_del_cierre_suma_lo_cobrado_de_otros_dias(client, db, fonda):
    vieja = _deuda_vieja(client, db, fonda)
    client.post("/api/caja/abrir", json={"monto_apertura": 100})
    client.post(f"/api/orders/{vieja['id']}/cobrar", json={"metodo_pago": "efectivo"})
    assert client.get("/api/caja/hoy").json()["cobrado_de_otros_dias"] == 12.0
    client.post("/api/caja/cerrar", json={"monto_contado": 112})
    lineas = [" ".join(l.split()) for l in _papeles(client, "cierre")[0].splitlines()]
    assert "Esperado en caja 112.00" in lineas
    assert any("CUADRO EXACTO" in l for l in lineas)


def test_cobrar_dos_veces_la_misma_deuda_entra_una_sola_vez(client, db, fonda):
    vieja = _deuda_vieja(client, db, fonda)
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    for _ in range(2):
        r = client.post(f"/api/orders/{vieja['id']}/cobrar", json={"metodo_pago": "efectivo"})
        assert r.status_code == 200
    assert client.post("/api/caja/cerrar", json={"monto_contado": 12}).json()["diferencia"] == 0.0


def test_lo_que_se_fue_sin_pagar_hoy_no_se_espera_en_el_cajon(client, db, fonda):
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    orden = _pedir(client, _menu(fonda), pago="pendiente")
    client.post(f"/api/orders/{orden['id']}/incobrable")
    assert client.post("/api/caja/cerrar", json={"monto_contado": 0}).json()["diferencia"] == 0.0
    # Mañana tampoco aparece como "nadie anotó con qué se pagó"
    from app.models import Orden
    db.get(Orden, orden["id"]).fecha -= timedelta(days=1)
    db.commit()
    assert client.get("/api/orders/por-cobrar").json()["sin_metodo"] == []


def test_el_vuelto_pendiente_se_borra_si_al_final_no_fue_efectivo(client, fonda):
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    orden = _pedir(client, _menu(fonda))
    client.patch(f"/api/orders/{orden['id']}/vuelto", json={"pago_con": 50})
    client.patch(f"/api/orders/{orden['id']}/pago", json={"metodo_pago": "yape"})
    assert client.post("/api/caja/cerrar", json={"monto_contado": 0}).json()["diferencia"] == 0.0


def test_agregar_algo_descuenta_del_vuelto_que_se_debe(client, fonda):
    """Pagó con S/ 50 un menú de 12 (se le deben 38) y suma otro: ahora se
    le deben 26 y en el cajón siguen los 50."""
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    orden = _pedir(client, _menu(fonda))
    client.patch(f"/api/orders/{orden['id']}/vuelto", json={"pago_con": 50})
    r = client.post(f"/api/orders/{orden['id']}/agregar", json={"menus": [_menu(fonda)]}).json()
    assert r["orden"]["vuelto_pendiente"] == 26.0
    assert client.post("/api/caja/cerrar", json={"monto_contado": 50}).json()["diferencia"] == 0.0


def test_quitar_una_persona_de_un_mixto_no_deja_efectivo_negativo(client, fonda):
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    orden = _pedir(client, _menu(fonda), _menu(fonda), pago="pagado", metodo_pago="mixto")
    client.patch(f"/api/orders/{orden['id']}/pago", json={"metodo_pago": "mixto", "monto_yape": 20})
    client.delete(f"/api/orders/{orden['id']}/menus/{orden['menus'][0]['id']}")
    caja = client.get("/api/caja/hoy").json()
    assert caja["ventas_efectivo"] >= 0
    assert caja["mixto_sin_desglose"] == 1  # la caja avisa que hay que ponerlo de nuevo


def test_reabrir_la_caja_borra_el_descuadre_anotado(client, fonda, admin_headers):
    client.post("/api/caja/abrir", json={"monto_apertura": 100})
    client.post("/api/caja/cerrar", json={"monto_contado": 10})
    client.post("/api/caja/reabrir")
    d = client.get("/api/finanzas/movimientos", headers=admin_headers).json()
    assert [m for m in d["movimientos"] if m["categoria"] == "descuadre"] == []


# ---------- Cocina ----------

def test_tachar_una_parte_no_pierde_la_presa_ni_los_cambios(client, fonda):
    menu = _menu(fonda, variantes={2: {"presa": "pierna", "opciones": ["sin_arroz"]}})
    menu["cantidad"] = 3
    orden = _pedir(client, menu)
    client.post("/api/orders/despachar-bulk", json={
        "estado_destino": "listo",
        "lineas": [{"plato_id": fonda["pollo"], "cantidad": 1}]})
    hoy = client.get("/api/orders/today").json()["ordenes"][0]
    pollos = [i for i in hoy["menus"][0]["items"] if i["tiempo_orden"] == 2]
    assert len(pollos) == 2 and orden["id"] == hoy["id"]
    assert {i["detalle"] for i in pollos} == {"PIERNA, SIN ARROZ"}
    assert {i["nombre_corto"] for i in pollos} == {"Pollo horno"}


# ---------- Datos ----------

def _dia_de_prueba(client, db, fonda):
    vieja = _deuda_vieja(client, db, fonda)
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    client.post("/api/caja/egresos", json={"concepto": "prueba", "monto": 5})
    client.post(f"/api/orders/{vieja['id']}/cobrar", json={"metodo_pago": "efectivo"})
    client.post("/api/caja/cerrar", json={"monto_contado": 99})


def test_reiniciar_no_deja_plata_de_prueba_en_la_primera_caja(client, db, fonda, admin_headers):
    """Los egresos y cobros de prueba quedaban colgados y la primera caja
    de verdad (que reusa el número 1) los heredaba."""
    _dia_de_prueba(client, db, fonda)
    client.post("/api/mantenimiento/reiniciar", headers=admin_headers, json={"confirmacion": "BORRAR"})
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    assert client.get("/api/caja/egresos").json()["total"] == 0
    assert client.post("/api/caja/cerrar", json={"monto_contado": 0}).json()["diferencia"] == 0.0


def test_borrar_el_dia_se_lleva_los_movimientos_de_su_caja(client, db, fonda, admin_headers):
    from app.models import hoy_lima

    _dia_de_prueba(client, db, fonda)
    client.post("/api/mantenimiento/borrar-dia", headers=admin_headers,
                json={"fecha": hoy_lima().isoformat(), "confirmacion": "BORRAR"})
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    assert client.post("/api/caja/cerrar", json={"monto_contado": 0}).json()["diferencia"] == 0.0


def test_las_copias_van_junto_a_la_base_y_no_dentro_del_programa():
    """En Railway la base vive en el volumen (/data) y el programa se borra
    en cada despliegue: ahí se perdían todas las copias."""
    from pathlib import Path

    from app.db import DATABASE_PATH
    from app.services.backup import BACKUPS_DIR

    assert BACKUPS_DIR.parent == Path(DATABASE_PATH).parent


def test_la_copia_no_llena_el_disco(tmp_path, monkeypatch):
    from collections import namedtuple

    from app.services import backup

    monkeypatch.setattr(backup.shutil, "disk_usage", lambda _p: namedtuple("U", "total used free")(1, 1, 0))
    assert backup.crear_backup(tmp_path) is None
    assert list(tmp_path.glob("pos-*.db")) == []


# ---------- Accesos ----------

def test_una_clave_con_tildes_no_tumba_el_login(client):
    assert client.post("/api/admin/login", json={"password": "contraseña"}).status_code == 401


def test_el_pin_del_local_con_tildes_se_rechaza_sin_caerse(client, monkeypatch):
    monkeypatch.setenv("PIN_LOCAL", "abcd")
    r = client.get("/api/config", headers={"X-Pin-Local": "ñandú".encode("latin-1")})
    assert r.status_code == 401


def test_un_envio_repetido_a_la_vez_o_ya_anulado(client, fonda):
    """La anulada no cuenta como repetida: si se manda de nuevo, es otro."""
    cuerpo = {"menus": [_menu(fonda)], "clave_envio": "envio-abc-12345"}
    primera = client.post("/api/orders", json=cuerpo).json()["orden"]
    client.post(f"/api/orders/{primera['id']}/anular", json={"motivo": "duplicado"})
    segunda = client.post("/api/orders", json=cuerpo).json()["orden"]
    assert segunda["id"] != primera["id"] and segunda["estado"] == "pendiente"


def test_el_puente_no_reimprime_si_solo_fallo_el_aviso(monkeypatch):
    """Salió el papel pero se cortó internet antes de avisar al POS: antes
    volvía a imprimir la comanda (y a abrir el cajón) cada 3 segundos."""
    import base64
    import importlib.util
    from pathlib import Path

    ruta = Path(__file__).resolve().parents[2] / "scripts" / "puente_impresion.py"
    spec = importlib.util.spec_from_file_location("puente_impresion", ruta)
    puente = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(puente)

    impresos, avisos, ciclos = [], [], []

    def api(_url, _pin, ruta_api, metodo="GET"):
        if metodo == "GET":
            ciclos.append(1)
            if len(ciclos) > 3:
                raise KeyboardInterrupt
            return {"impresora": {"ip": "x"}, "trabajos": [] if len(avisos) >= 2 else [
                {"tipo": "orden", "orden_id": 7, "numero": "007",
                 "datos_b64": base64.b64encode(b"papel").decode()}]}
        avisos.append(ruta_api)
        if len(avisos) == 1:
            raise OSError("se cortó internet")
        return {}

    monkeypatch.setattr(puente, "api", api)
    monkeypatch.setattr(puente, "imprimir", lambda _ip, _p, datos: impresos.append(datos))
    monkeypatch.setattr(puente.time, "sleep", lambda _s: None)
    try:
        puente.ciclo("http://pos", "")
    except KeyboardInterrupt:
        pass
    assert impresos == [b"papel"] and len(avisos) == 2


@pytest.mark.parametrize("pago,efectivo,yape", [
    ({"metodo_pago": "efectivo"}, 12.0, 0.0),
    ({"metodo_pago": "yape"}, 0.0, 12.0),
    ({"metodo_pago": "mixto", "monto_yape": 5}, 7.0, 5.0),
])
def test_si_vence_el_tiempo_queda_falta_pagar_y_la_caja_lo_cobra(client, fonda, pago, efectivo, yape):
    """La terminal manda "pendiente" cuando se acaba el tiempo sin elegir."""
    client.post("/api/caja/abrir", json={"monto_apertura": 0})
    orden = _pedir(client, _menu(fonda), pago="pendiente")
    papel = _papeles(client, "orden")[0]
    assert "** NO PAGO **" in papel and "NO PAGADO" in papel
    caja = client.get("/api/caja/hoy").json()
    # Nada en el cajón: lo esperado es efectivo menos lo que falta pagar
    assert (caja["ventas_efectivo"] - caja["por_cobrar"], caja["por_cobrar"]) == (0.0, 12.0)
    assert client.patch(f"/api/orders/{orden['id']}/pago", json=pago).status_code == 200
    caja = client.get("/api/caja/hoy").json()
    assert (caja["ventas_efectivo"], caja["ventas_yape"], caja["por_cobrar"]) == (efectivo, yape, 0.0)
