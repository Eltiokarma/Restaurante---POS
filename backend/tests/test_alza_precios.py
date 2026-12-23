"""Alza de S/ 1 en los segundos: una sola vez, sin pisar lo ya cambiado."""
import json

from app.models import (
    Config, MenuAlternativa, MenuGuardado, MenuPlantilla, MenuTiempo, Orden, Plato,
)
from app.services.alza_precios import aplicar_alza_de_segundos


def _datos(menu_id, ids, precio=11.0, recargo_causa=1.0):
    return {"platos": list(ids.values()), "plantillas": [{
        "id": menu_id, "nombre": "Menú del día", "precio": precio, "activo_hoy": True,
        "tiempos": [
            {"rotulo": "Entrada o sopa", "obligatorio": True, "precio_extra": 3.0,
             "descuento_si_se_quita": 1.0, "alternativas": [
                 {"plato_id": ids["Chairo"], "recargo": 0.0},
                 {"plato_id": ids["Causa rellena de atún"], "recargo": recargo_causa},
                 {"plato_id": ids["Papa a la Huancaína"], "recargo": 0.0}]},
            {"rotulo": "Segundo", "obligatorio": True, "precio_extra": 10.0,
             "descuento_si_se_quita": 0.0, "alternativas": [
                 {"plato_id": ids["Locro"], "recargo": 0.0},
                 {"plato_id": ids["Tallarín a la huancaína"], "recargo": 0.0}]},
        ],
    }]}


def _sembrar(db):
    platos = [
        Plato(nombre=n, categoria=c, precio=p, activo_hoy=True, en_catalogo=True)
        for n, c, p in [
            ("Chairo", "entrada", 1.0), ("Causa rellena de atún", "entrada", 1.0),
            ("Papa a la Huancaína", "entrada", 10.0), ("Locro", "fondo", 10.0),
            ("Tallarín a la huancaína", "fondo", 14.0),
        ]
    ]
    db.add_all(platos)
    db.flush()
    ids = {p.nombre: p.id for p in platos}
    menu = MenuPlantilla(nombre="Menú del día", precio=11.0, activo_hoy=True, en_catalogo=True)
    menu.tiempos = [
        MenuTiempo(orden=n, rotulo=t["rotulo"], precio_extra=t["precio_extra"],
                   descuento_si_se_quita=t["descuento_si_se_quita"],
                   alternativas=[MenuAlternativa(**a) for a in t["alternativas"]])
        for n, t in enumerate(_datos(0, ids)["plantillas"][0]["tiempos"], start=1)
    ]
    otro = MenuPlantilla(nombre="Ejecutivo", precio=18.0, activo_hoy=False, en_catalogo=True)
    db.add_all([menu, otro])
    db.flush()
    db.add_all([
        MenuGuardado(nombre="Lunes", datos_json=json.dumps(_datos(menu.id, ids))),
        MenuGuardado(nombre="Martes", datos_json=json.dumps(_datos(menu.id, ids, recargo_causa=2.0))),
        # Este ya lo cambió el dueño a mano
        MenuGuardado(nombre="Sábado", datos_json=json.dumps(_datos(menu.id, ids, precio=12.0))),
    ])
    db.commit()
    return ids, menu.id


def _guardado(db, nombre):
    db.expire_all()
    g = db.query(MenuGuardado).filter_by(nombre=nombre).one()
    return json.loads(g.datos_json)["plantillas"][0]


def _pedir(client, menu_id, entrada, segundo, omitidos=()):
    elecciones = {"2": segundo}
    if entrada:
        elecciones["1"] = entrada
    r = client.post("/api/orders", json={"items": [], "menus": [{
        "menu_id": menu_id, "cantidad": 1, "elecciones": elecciones, "omitidos": list(omitidos),
    }]})
    assert r.status_code == 201, r.text
    return r.json()["orden"]["total"]


def test_sube_menu_guardados_y_sueltos(client, db):
    ids, menu_id = _sembrar(db)
    antes = _pedir(client, menu_id, ids["Chairo"], ids["Locro"])
    assert antes == 11.0

    aplicar_alza_de_segundos()
    db.expire_all()

    assert db.get(MenuPlantilla, menu_id).precio == 12.0
    assert db.query(MenuPlantilla).filter_by(nombre="Ejecutivo").one().precio == 18.0
    precios = {p.nombre: p.precio for p in db.query(Plato).all()}
    assert precios["Locro"] == 11.0
    # Ni las entradas ni un segundo con otro precio
    assert precios["Papa a la Huancaína"] == 10.0 and precios["Tallarín a la huancaína"] == 14.0
    # Lo ya vendido no cambia
    assert [o.total for o in db.query(Orden).all()] == [11.0]

    # 12 con sopa, 13 con causa o huancaína, 11 el segundo solo
    assert _pedir(client, menu_id, ids["Chairo"], ids["Locro"]) == 12.0
    assert _pedir(client, menu_id, ids["Causa rellena de atún"], ids["Locro"]) == 13.0
    assert _pedir(client, menu_id, ids["Papa a la Huancaína"], ids["Locro"]) == 13.0
    assert _pedir(client, menu_id, ids["Chairo"], ids["Tallarín a la huancaína"]) == 12.0
    assert _pedir(client, menu_id, None, ids["Locro"], omitidos=[1]) == 11.0

    for dia in ("Lunes", "Martes", "Sábado"):
        pl = _guardado(db, dia)
        assert pl["precio"] == 12.0, dia
        entrada, segundo = pl["tiempos"]
        assert entrada["precio_extra"] == 3.0 and segundo["precio_extra"] == 11.0
        assert entrada["alternativas"][2]["recargo"] == 1.0
        assert [a["recargo"] for a in segundo["alternativas"]] == [0.0, 0.0]
    # Un recargo puesto a mano se respeta
    assert _guardado(db, "Martes")["tiempos"][0]["alternativas"][1]["recargo"] == 2.0


def test_cargar_un_dia_guardado_no_repone_el_precio_viejo(client, db, admin_headers):
    _, menu_id = _sembrar(db)
    aplicar_alza_de_segundos()
    lunes = db.query(MenuGuardado).filter_by(nombre="Lunes").one().id
    r = client.post(f"/api/menu/guardados/{lunes}/cargar", headers=admin_headers)
    assert r.json()["menus"][0]["precio"] == 12.0


def test_corre_una_sola_vez(db):
    _, menu_id = _sembrar(db)
    aplicar_alza_de_segundos()
    aplicar_alza_de_segundos()
    db.expire_all()
    assert db.get(MenuPlantilla, menu_id).precio == 12.0
    # El dueño vuelve a 11 después: el siguiente arranque no se lo cambia
    db.get(MenuPlantilla, menu_id).precio = 11.0
    db.commit()
    aplicar_alza_de_segundos()
    db.expire_all()
    assert db.get(MenuPlantilla, menu_id).precio == 11.0


def test_un_guardado_ilegible_no_tumba_el_arranque(db):
    _, menu_id = _sembrar(db)
    db.add(MenuGuardado(nombre="Roto", datos_json="{"))
    db.commit()
    aplicar_alza_de_segundos()
    db.expire_all()
    # Todo o nada, y sin marca: se reintenta en el próximo arranque
    assert db.get(MenuPlantilla, menu_id).precio == 11.0
    assert not [c for c in db.query(Config).all() if c.clave.startswith("alza_")]
