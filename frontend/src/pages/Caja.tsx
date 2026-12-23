import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, esperadoEnCaja, CATEGORIAS_EGRESO, EMPAQUES, NOMBRE_CATEGORIA, NOMBRE_EMPAQUE, NOMBRE_PAGO, NOMBRE_SERVICIO, lineaEntrega, menuAPayload, soles, subtotalMenu, tiemposPendientes, unidadesEnTaper } from '../api'
import type { Bebida, CajaEstado, ConfigOut, DatosLocal, EgresoOut, Entrega, ImpresionPendiente, MenuCaja, MenuHoy, MesaEstado, MetodoPago, OrdenOut, Plato, ResumenCierre as ResumenCierreDatos, StockPlato, TicketBebidaOut } from '../api'

const METODOS: MetodoPago[] = ['efectivo', 'tarjeta', 'yape', 'mixto']
// Pedido del dueño (13/10): los pedidos se toman en la terminal, así que
// la caja solo muestra los pedidos de hoy (3 por fila). El "Nuevo pedido"
// de la caja NO se borra: se silencia aquí y vuelve poniendo true
const TOMAR_PEDIDOS_EN_CAJA = false
import { menusEnPedido } from '../components/TarjetaOfertaMenu'
import {
  BarraPersonas, guardarDefectos, Hoja, HojaDefecto, leerDefectos, useTicketsPersonas,
} from '../components/RepartoMenu'
import { AvisoImpresion } from '../components/AvisoImpresion'
import { AgregarDeOtroDia } from '../components/AgregarDeOtroDia'
import { PorCobrar } from '../components/PorCobrar'
import { ResumenCierre } from '../components/ResumenCierre'
import { SugerenciaMenu } from '../components/SugerenciaMenu'
import { IconoBillete, IconoSilla } from '../components/Iconos'
import { TarjetaPlato } from '../components/TarjetaPlato'
import { Ticket, TicketBebidaImpreso, TicketCierre } from '../components/Ticket'
import {
  IconoAspa, IconoCandadoAbierto, IconoCandadoCerrado, IconoEgreso,
  IconoImpresora, IconoLapiz,
} from '../components/Iconos'
import { useCarrito } from '../hooks/useCarrito'

const SIGUIENTE_ESTADO: Record<string, string> = {
  pendiente: 'preparando',
  preparando: 'listo',
  listo: 'entregado',
}

/**
 * Vista de caja: el cajero registra pedidos de quienes no usan la
 * terminal (sin ventana de cancelación: el cajero confirma en persona)
 * y gestiona los pedidos del día — avanzar estado, reimprimir, anular.
 */

/** "ayer" / "el lun 28/09": cuándo se puso la cantidad que se sugiere */
function cuandoSugerido(fecha: string | null | undefined): string {
  if (!fecha) return 'última vez'
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
  const dias = Math.round((Date.parse(hoy) - Date.parse(fecha)) / 86400000)
  if (dias === 1) return 'ayer'
  const dia = new Date(`${fecha}T12:00:00`)
  return `el ${dia.toLocaleDateString('es-PE', { weekday: 'short' }).replace('.', '')} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`
}

export function Caja() {
  const [platos, setPlatos] = useState<Plato[]>([])
  const [menusHoy, setMenusHoy] = useState<MenuHoy[]>([])
  const [config, setConfig] = useState<ConfigOut | null>(null)

  const [ordenes, setOrdenes] = useState<OrdenOut[]>([])
  const [totalVendido, setTotalVendido] = useState(0)
  const [impresion, setImpresion] = useState<ImpresionPendiente | undefined>()
  const [mensaje, setMensaje] = useState('')
  const [error, setError] = useState('')
  // La conexión es un ESTADO (cintillo persistente), no un mensaje más
  const [sinConexion, setSinConexion] = useState(false)
  const [registrando, setRegistrando] = useState(false)
  const [ticket, setTicket] = useState<{ orden: OrdenOut; local: DatosLocal } | null>(null)
  const [estadoCaja, setEstadoCaja] = useState<CajaEstado | null>(null)
  const [montoCaja, setMontoCaja] = useState('')
  const [cerrandoCaja, setCerrandoCaja] = useState(false)
  // Doble check del cierre: primero se escribe el conteo, luego se confirma
  const [confirmandoCierre, setConfirmandoCierre] = useState(false)
  const [abriendoNueva, setAbriendoNueva] = useState(false)
  const [corrigiendoFondo, setCorrigiendoFondo] = useState(false)
  const [montoFondo, setMontoFondo] = useState('')
  // Egresos del turno ("salió plata del cajón")
  const [egresos, setEgresos] = useState<EgresoOut[]>([])
  const [agregandoEgreso, setAgregandoEgreso] = useState(false)
  const [conceptoEgreso, setConceptoEgreso] = useState('')
  const [montoEgreso, setMontoEgreso] = useState('')
  // Para agrupar los gastos en Finanzas (verduras, limpieza, adelantos…)
  const [categoriaEgreso, setCategoriaEgreso] = useState('otros')
  // Resumen de cierre que se imprime desde esta pantalla (modo no-puente)
  const [ticketCierre, setTicketCierre] = useState<{
    estado: CajaEstado; egresos: EgresoOut[]; local: DatosLocal
  } | null>(null)
  const [mesas, setMesas] = useState<MesaEstado[]>([])
  const [mesasNuevoPedido, setMesasNuevoPedido] = useState<number[]>([])
  // Con 30+ mesas la parrilla come la pantalla: vive plegada
  const [mostrarMesasNuevo, setMostrarMesasNuevo] = useState(false)
  // Orden a la que se le está eligiendo mesa (muestra los chips inline)
  const [asignandoMesa, setAsignandoMesa] = useState<number | null>(null)
  // Orden con el menú "⋯" desplegado (acciones secundarias)
  const [menuAbierto, setMenuAbierto] = useState<number | null>(null)
  // Orden a la que se le está registrando el vuelto ("¿pagó con cuánto?")
  const [vueltoAbierto, setVueltoAbierto] = useState<number | null>(null)
  // Gaseosas: lista fija de bebidas y la orden a la que se le agregan
  const [bebidas, setBebidas] = useState<Bebida[]>([])
  const [bebidasAbierto, setBebidasAbierto] = useState<OrdenOut | null>(null)
  const [pedidoBebidas, setPedidoBebidas] = useState<Map<number, number>>(new Map())
  const [agregandoBebidas, setAgregandoBebidas] = useState(false)
  // El ticket chico de gaseosas que imprime ESTA pantalla (modo terminal)
  const [ticketBebida, setTicketBebida] = useState<{ ticket: TicketBebidaOut; local: DatosLocal } | null>(null)
  // Traslado de mesa: mover TODOS los pedidos de una mesa a otra
  const [trasladando, setTrasladando] = useState(false)
  const [trasladoDe, setTrasladoDe] = useState<number | null>(null)
  const [trasladoReimprimir, setTrasladoReimprimir] = useState(false)
  const [pagoConTexto, setPagoConTexto] = useState('')
  // Pago mixto: ticket con el "¿cuánto fue por Yape?" abierto
  const [mixtoAbierto, setMixtoAbierto] = useState<number | null>(null)
  const [yapeTexto, setYapeTexto] = useState('')

  // El "⋯" cierra con Escape y con un toque fuera
  useEffect(() => {
    if (menuAbierto === null) return
    const alTocarFuera = (ev: MouseEvent) => {
      if (!(ev.target as HTMLElement).closest('.menu-mas')) setMenuAbierto(null)
    }
    const alTeclear = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMenuAbierto(null)
    }
    document.addEventListener('click', alTocarFuera)
    document.addEventListener('keydown', alTeclear)
    return () => {
      document.removeEventListener('click', alTocarFuera)
      document.removeEventListener('keydown', alTeclear)
    }
  }, [menuAbierto])

  const cargarMesas = useCallback(async () => {
    try {
      setMesas((await api.mesas()).mesas)
    } catch {
      /* sin conexión: se mantiene lo último */
    }
  }, [])
  const carrito = useCarrito()
  const empaquesOfrecidos = config?.empaques_ofrecidos ?? EMPAQUES
  const precioTaper = config?.precio_taper ?? 0
  const cargoTaper = precioTaper * unidadesEnTaper(carrito.items, carrito.menus)
  const totalConCargos = carrito.totalSoles + cargoTaper
  const { sincronizarConMenu } = carrito
  const tickets = useTicketsPersonas(carrito, { empaques: empaquesOfrecidos, precioTaper, conEspera: false })

  // Pedido por personas: "platos por defecto" por menú (guardados en esta
  // caja) y, por defecto, el pedido arranca con UNA persona
  const [defectos, setDefectos] = useState(leerDefectos)
  const [editandoDefecto, setEditandoDefecto] = useState<MenuHoy | null>(null)
  const empezarConUno = useRef(true)
  const agregarPersona = useCallback(
    (m: MenuHoy) => carrito.agregarMenuCompleto(m, true, defectos[m.id]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [carrito.agregarMenuCompleto, defectos],
  )
  useEffect(() => {
    if (!empezarConUno.current || menusHoy.length === 0) return
    if (carrito.menus.length === 0 && carrito.items.length === 0) agregarPersona(menusHoy[0])
    empezarConUno.current = false
  }, [menusHoy, carrito.menus.length, carrito.items.length, agregarPersona])

  // Menú del día desde la caja (sin pasar por admin)
  const [menuCaja, setMenuCaja] = useState<MenuCaja | null>(null)
  const [editandoMenuDia, setEditandoMenuDia] = useState(false)
  const abrirMenuDelDia = async () => {
    setEditandoMenuDia(true)
    try {
      setMenuCaja(await api.menuCaja())
    } catch {
      setError('No se pudo cargar el menú del día')
    }
  }
  /** "Usar lo de ayer en todos": pone cada sugerencia de un solo toque */
  const usarStockSugerido = async (filas: StockPlato[]) => {
    await cambiarMenuDelDia(async () => {
      let ultimo: MenuCaja | null = null
      for (const s of filas) ultimo = await api.stockPlato(s.plato_id, s.sugerido ?? 0)
      return ultimo as MenuCaja
    }, filas.length === 1 ? `${filas[0].nombre}: ${filas[0].sugerido} porciones` : 'Listo: las cantidades de la última vez')
  }

  // "Abrir cajón" con PIN (pedido del dueño): si el admin puso PIN, se
  // pide cada vez; "Pagó efectivo" en la terminal lo sigue abriendo solo
  const [pidiendoPin, setPidiendoPin] = useState(false)
  const [pinCajon, setPinCajon] = useState('')
  const [errorPin, setErrorPin] = useState('')
  const abrirCajon = async (pin = '') => {
    try {
      const r = await api.abrirGaveta(pin)
      setMensaje(r.encolada ? 'Abriendo el cajón…' : 'El cajón no está configurado')
      setError('')
      setPidiendoPin(false)
      setPinCajon('')
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        setErrorPin('PIN incorrecto')
        setPinCajon('')
        return
      }
      setPidiendoPin(false)
      setError(e instanceof Error ? e.message : 'No se pudo abrir el cajón')
    }
  }

  const cambiarMenuDelDia = async (accion: () => Promise<MenuCaja>, aviso: string) => {
    try {
      setMenuCaja(await accion())
      setMensaje(aviso)
      setError('')
      cargarMenu()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar el menú del día')
    }
  }

  const cargarCaja = useCallback(async () => {
    try {
      setEstadoCaja(await api.cajaHoy())
      setEgresos((await api.egresosTurno()).egresos)
    } catch {
      /* el banner de conexión ya lo maneja cargarOrdenes */
    }
  }, [])
  const totalEgresos = egresos.reduce((s, e) => s + e.monto, 0)

  const cargarMenu = useCallback(async () => {
    try {
      const data = await api.menuHoy()
      setPlatos(data.platos)
      setMenusHoy(data.menus)
      sincronizarConMenu(data.platos, data.menus)
    } catch {
      /* mantiene el último menú conocido */
    }
  }, [sincronizarConMenu])

  const cargarOrdenes = useCallback(async () => {
    try {
      const data = await api.ordenesHoy()
      setOrdenes(data.ordenes)
      setTotalVendido(data.total_vendido)
      setImpresion(data.impresion_pendiente)
      setSinConexion(false)
    } catch {
      setSinConexion(true)
    }
  }, [])

  // El aviso de éxito se limpia solo; el de error espera una acción
  useEffect(() => {
    if (!mensaje) return
    const timer = window.setTimeout(() => setMensaje(''), 6_000)
    return () => window.clearTimeout(timer)
  }, [mensaje])

  useEffect(() => {
    api.config().then(setConfig).catch(() => {})
    cargarMenu()
    cargarOrdenes()
    cargarCaja()
    cargarMesas()
    const iMenu = window.setInterval(cargarMenu, 30_000)
    const iOrdenes = window.setInterval(cargarOrdenes, 10_000)
    const iMesas = window.setInterval(cargarMesas, 10_000)
    return () => {
      window.clearInterval(iMenu)
      window.clearInterval(iOrdenes)
      window.clearInterval(iMesas)
    }
  }, [cargarMenu, cargarOrdenes, cargarCaja, cargarMesas])

  const liberarMesa = async (mesa: MesaEstado) => {
    const aviso =
      mesa.ordenes.length > 1
        ? `¿Liberar la ${mesa.nombre} COMPLETA? Se liberan TODOS sus tickets (#${mesa.ordenes.join(', #')}). ` +
          'Si solo se fue un grupo, usa "🪑 Se fue" en su ticket.'
        : `¿Liberar la ${mesa.nombre}? (ticket #${mesa.ordenes.join(', #')})`
    if (!window.confirm(aviso)) return
    try {
      await api.liberarMesa(mesa.id)
      setMensaje(`${mesa.nombre} liberada`)
      cargarMesas()
      cargarOrdenes()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo liberar la mesa')
    }
  }

  // Lo que una persona dejó "sin elegir" se decide aquí, ya registrada la orden
  const elegirPendiente = async (
    orden: OrdenOut, ordenMenuId: number | undefined, tiempoOrden: number, platoId: number, nombre: string,
  ) => {
    if (ordenMenuId === undefined) return
    try {
      await api.elegirPendiente(orden.id, ordenMenuId, tiempoOrden, platoId)
      setMensaje(`#${String(orden.numero_orden_dia).padStart(3, '0')}: ${nombre} agregado — cocina ya lo ve`)
      setError('')
      cargarOrdenes()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo elegir')
      cargarMenu()
    }
  }

  const corregirEntrega = async (orden: OrdenOut, entrega: Entrega) => {
    try {
      await api.corregirEntrega(orden.id, entrega)
      cargarOrdenes()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar la entrega')
    }
  }

  const seFue = async (orden: OrdenOut) => {
    try {
      await api.liberarMesaDeTicket(orden.id)
      setMensaje(`Mesa del ticket #${String(orden.numero_orden_dia).padStart(3, '0')} liberada`)
      cargarOrdenes()
      cargarMesas()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo liberar la mesa del ticket')
    }
  }

  const asignarMesasAOrden = async (orden: OrdenOut, mesaIds: number[]) => {
    try {
      await api.asignarMesas(orden.id, mesaIds)
      setAsignandoMesa(null)
      cargarOrdenes()
      cargarMesas()
      if (mesaIds.length > 0) {
        // El ticket ya impreso no dice la mesa: se reimprime con ella
        // (pedido del dueño; el mozo sabe adónde llevarlo)
        const nombres = mesas.filter((m) => mesaIds.includes(m.id)).map((m) => m.nombre)
        await reimprimir({ ...orden, mesa_ids: mesaIds, mesas: nombres, mesa_liberada: false })
        setMensaje(
          `Ticket #${String(orden.numero_orden_dia).padStart(3, '0')} va de nuevo a imprimir con su mesa`,
        )
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo asignar la mesa')
    }
  }

  const abrirCaja = async () => {
    const monto = parseFloat(montoCaja)
    if (!(monto >= 0)) {
      setError('Pon el fondo inicial de caja (puede ser 0)')
      return
    }
    try {
      const resultado = await api.abrirCaja(monto)
      setEstadoCaja(resultado)
      setMontoCaja('')
      setAbriendoNueva(false)
      const n = resultado.turno ?? 1
      setMensaje(
        n > 1
          ? `Caja ${n} del día abierta con ${soles(monto)} de fondo`
          : `Caja abierta con ${soles(monto)} de fondo`,
      )
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo abrir la caja')
    }
  }

  // Paso 1 del cierre: valida el conteo y pide el doble check
  const revisarCierre = () => {
    const monto = parseFloat(montoCaja)
    if (!(monto >= 0)) {
      setError('Pon cuánto efectivo contaste en caja')
      return
    }
    setError('')
    setConfirmandoCierre(true)
  }

  const cerrarCaja = async () => {
    const monto = parseFloat(montoCaja)
    if (!(monto >= 0)) {
      setError('Pon cuánto efectivo contaste en caja')
      return
    }
    try {
      const resultado = await api.cerrarCaja(monto)
      setEstadoCaja(resultado)
      setMontoCaja('')
      setCerrandoCaja(false)
      setConfirmandoCierre(false)
      const dif = resultado.diferencia ?? 0
      setMensaje(
        dif === 0
          ? 'Caja cerrada: cuadró exacto — imprimiendo el resumen'
          : dif > 0
            ? `Caja cerrada: sobran ${soles(dif)} — imprimiendo el resumen`
            : `Caja cerrada: faltan ${soles(-dif)} — imprimiendo el resumen`,
      )
      setError('')
      // El resumen impreso del cierre: en modo puente lo saca la
      // ticketera (lo encola el backend); si no, se imprime aquí mismo
      // Pedido del dueño: el resumen de la venta también en pantalla
      api.resumenCierre().then(setResumenCierre).catch(() => {})
      const cfg = config ?? (await api.config())
      if (cfg.modo_impresion !== 'puente') {
        setTicketCierre({
          estado: resultado,
          egresos,
          local: { nombre: cfg.nombre_local, direccion: cfg.direccion, ruc: cfg.ruc },
        })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cerrar la caja')
    }
  }

  const registrarEgreso = async () => {
    const monto = parseFloat(montoEgreso)
    if (!conceptoEgreso.trim() || !(monto > 0)) {
      setError('Pon en qué se gastó y cuánto salió del cajón')
      return
    }
    try {
      const datos = await api.registrarEgreso(conceptoEgreso.trim(), monto, categoriaEgreso)
      setEgresos(datos.egresos)
      setConceptoEgreso('')
      setMontoEgreso('')
      setCategoriaEgreso('otros')
      setAgregandoEgreso(false)
      setMensaje(`Egreso registrado: −${soles(monto)}`)
      setError('')
      cargarCaja()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el egreso')
    }
  }

  const borrarEgreso = async (egreso: EgresoOut) => {
    if (!window.confirm(`¿Borrar el egreso "${egreso.concepto}" (−${soles(egreso.monto)})?`)) return
    try {
      const datos = await api.borrarEgreso(egreso.id)
      setEgresos(datos.egresos)
      cargarCaja()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar el egreso')
    }
  }

  // La app de la impresora estaba apagada al cerrar, se acabó el papel…
  const imprimirResumenCierre = async () => {
    try {
      const cfg = config ?? (await api.config())
      if (cfg.modo_impresion === 'puente') {
        await api.imprimirCierre()
      } else if (estadoCaja) {
        setTicketCierre({
          estado: estadoCaja,
          egresos,
          local: { nombre: cfg.nombre_local, direccion: cfg.direccion, ruc: cfg.ruc },
        })
      }
      setMensaje('Imprimiendo el resumen del cierre')
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo imprimir el resumen')
    }
  }

  const [resumenCierre, setResumenCierre] = useState<ResumenCierreDatos | null>(null)
  const verResumenCierre = async () => {
    try {
      setResumenCierre(await api.resumenCierre())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el resumen')
    }
  }

  const reabrirCaja = async () => {
    try {
      setEstadoCaja(await api.reabrirCaja())
      setCerrandoCaja(false)
      setMensaje('Caja reabierta: el conteo se hace de nuevo al cierre de verdad')
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo reabrir la caja')
    }
  }

  const corregirFondo = async () => {
    const monto = parseFloat(montoFondo)
    if (!(monto >= 0)) {
      setError('Pon el fondo inicial correcto (puede ser 0)')
      return
    }
    try {
      setEstadoCaja(await api.corregirFondoCaja(monto))
      setMontoFondo('')
      setCorrigiendoFondo(false)
      setMensaje(`Fondo inicial corregido a ${soles(monto)}`)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo corregir el fondo')
    }
  }

  // Impresión local (modo "terminal"): igual que en admin, el ticket se
  // monta oculto y se imprime cuando está en el DOM
  useEffect(() => {
    if (!ticket) return
    const timer = window.setTimeout(() => {
      window.print()
      setTicket(null)
    }, 150)
    return () => window.clearTimeout(timer)
  }, [ticket])

  // El ticket chico de gaseosas se imprime igual (modo terminal)
  useEffect(() => {
    if (!ticketBebida) return
    const timer = window.setTimeout(() => {
      window.print()
      setTicketBebida(null)
    }, 150)
    return () => window.clearTimeout(timer)
  }, [ticketBebida])

  // La lista fija de bebidas cambia poco: se carga una vez
  useEffect(() => {
    api.bebidas()
      .then((d) => setBebidas(d.bebidas.filter((b) => b.activa)))
      .catch(() => {})
  }, [])

  // El resumen de cierre se imprime igual: montado oculto y print
  useEffect(() => {
    if (!ticketCierre) return
    const timer = window.setTimeout(() => {
      window.print()
      setTicketCierre(null)
    }, 150)
    return () => window.clearTimeout(timer)
  }, [ticketCierre])

  const imprimeAqui = (config?.modo_impresion ?? 'terminal') === 'terminal'

  // Igual que en la terminal: un plato al momento (también dentro de un
  // menú) obliga a registrar con entrega separada; la caja puede corregirla
  // (cada menú ya decide la suya con entregaDeMenu)
  const hayAlMomento = carrito.items.some((i) => i.plato.sale_al_momento)

  const registrandoRef = useRef(false)
  // Lo que falta elegir NO bloquea (pedido del dueño): el ticket sale y
  // lo dice ("SEGUNDO SIN ELEGIR")
  const sinElegir = carrito.menus.reduce((n, m) => n + tiemposPendientes(m).length, 0)
  // copias = 2: sale una comanda extra para la guía/mozo
  const registrar = async (copias = 1) => {
    if (registrandoRef.current || carrito.totalItems === 0) return
    registrandoRef.current = true
    setRegistrando(true)
    setError('')
    setMensaje('')
    try {
      const resultado = await api.crearOrden(
        carrito.items.map((i) => ({
          plato_id: i.plato.id, cantidad: i.cantidad, empaque: i.empaque, nota: i.nota.trim(),
        })),
        undefined,
        'tactil',
        mesasNuevoPedido,
        // La de la orden rige para lo suelto; cada menú lleva la suya.
        // Por tiempos salvo que todo lo suelto sea para llevar
        !hayAlMomento && carrito.items.length > 0 && carrito.items.every((i) => i.empaque !== 'mesa')
          ? 'junto' : 'separado',
        carrito.menus.map(menuAPayload),
        copias,
      )
      empezarConUno.current = true
      carrito.vaciar()
      setMesasNuevoPedido([])
      setMostrarMesasNuevo(false)
      cargarOrdenes()
      cargarCaja()
      cargarMesas()
      const numero = String(resultado.orden.numero_orden_dia).padStart(3, '0')
      if (imprimeAqui) {
        setTicket(resultado)
        setMensaje(`ORDEN #${numero} registrada — imprimiendo ticket`)
      } else {
        setMensaje(`ORDEN #${numero} registrada — el ticket sale por la ticketera`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión, intenta de nuevo')
      cargarMenu() // por si el error fue un plato recién agotado
    } finally {
      registrandoRef.current = false
      setRegistrando(false)
    }
  }

  const avanzar = async (orden: OrdenOut) => {
    const siguiente = SIGUIENTE_ESTADO[orden.estado]
    if (!siguiente) return
    setOrdenes((prev) => prev.map((o) => (o.id === orden.id ? { ...o, estado: siguiente } : o)))
    try {
      await api.cambiarEstado(orden.id, siguiente)
    } catch {
      cargarOrdenes()
    }
  }

  const anular = async (orden: OrdenOut) => {
    const numero = String(orden.numero_orden_dia).padStart(3, '0')
    if (!window.confirm(`¿Anular la orden #${numero} (${soles(orden.total)})? No contará como venta.`)) return
    try {
      await api.cambiarEstado(orden.id, 'anulada')
      setMensaje(`Orden #${numero} anulada`)
      cargarOrdenes()
      cargarCaja()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo anular, intenta de nuevo')
    }
  }

  const cobrar = async (orden: OrdenOut, metodo: MetodoPago) => {
    // Pagó: el método queda registrado y el "falta pagar" se levanta solo
    setOrdenes((prev) =>
      prev.map((o) =>
        o.id === orden.id ? { ...o, metodo_pago: metodo, pago_pendiente: false } : o,
      ),
    )
    try {
      await api.cobrarOrden(orden.id, metodo)
      cargarCaja()
    } catch {
      cargarOrdenes()
    }
  }

  // "Falta pagar": el ticket salió pero la plata no entró — mientras esté
  // marcado, el cierre no espera ese efectivo
  const alternarFaltaPagar = async (orden: OrdenOut) => {
    try {
      await api.marcarPagoPendiente(orden.id, !orden.pago_pendiente)
      setMensaje(
        orden.pago_pendiente
          ? `Ticket #${String(orden.numero_orden_dia).padStart(3, '0')}: se levantó el "falta pagar"`
          : `Ticket #${String(orden.numero_orden_dia).padStart(3, '0')} marcado FALTA PAGAR`,
      )
      setError('')
      cargarOrdenes()
      cargarCaja()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo marcar el ticket')
    }
  }

  // Mixto: parte efectivo y parte Yape. La terminal solo dice "mixto"; aquí
  // se pone cuánto fue por Yape y el resto cuadra como efectivo
  const guardarMixto = async (orden: OrdenOut) => {
    const yape = Math.round((parseFloat(yapeTexto) || 0) * 100) / 100
    if (!(yape > 0 && yape < orden.total)) {
      setError(`Pon cuánto fue por Yape (más de S/ 0 y menos de ${soles(orden.total)})`)
      return
    }
    try {
      await api.cobrarOrden(orden.id, 'mixto', yape)
      setMixtoAbierto(null)
      setYapeTexto('')
      setMensaje(
        `Ticket #${String(orden.numero_orden_dia).padStart(3, '0')}: Yape ${soles(yape)} + efectivo ${soles(orden.total - yape)}`,
      )
      setError('')
      cargarOrdenes()
      cargarCaja()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el pago mixto')
    }
  }

  // "Falta vuelto": pagó con billete grande; se registra con cuánto pagó
  // y el sistema calcula el vuelto que se le debe
  const guardarVuelto = async (orden: OrdenOut) => {
    const monto = parseFloat(pagoConTexto)
    if (!(monto > 0)) {
      setError('Pon con cuánto pagó el cliente')
      return
    }
    try {
      const r = await api.registrarVuelto(orden.id, monto)
      setVueltoAbierto(null)
      setPagoConTexto('')
      setMensaje(
        r.vuelto_pendiente
          ? `Ticket #${String(orden.numero_orden_dia).padStart(3, '0')}: FALTA VUELTO ${soles(r.vuelto_pendiente)}`
          : 'Pagó exacto: no queda vuelto pendiente',
      )
      setError('')
      cargarOrdenes()
      cargarCaja()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el vuelto')
    }
  }

  const vueltoEntregado = async (orden: OrdenOut) => {
    try {
      await api.registrarVuelto(orden.id, null)
      setMensaje(`Vuelto del ticket #${String(orden.numero_orden_dia).padStart(3, '0')} entregado`)
      setError('')
      cargarOrdenes()
      cargarCaja()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el vuelto')
    }
  }

  const reimprimir = async (orden: OrdenOut) => {
    try {
      const cfg = config ?? (await api.config())
      if (cfg.modo_impresion !== 'terminal') {
        // Reencolar: lo imprime la ticketera o el puente, según el modo
        await api.reimprimirOrden(orden.id)
        setMensaje(`Ticket #${String(orden.numero_orden_dia).padStart(3, '0')} enviado a imprimir`)
      } else {
        setTicket({
          orden: { ...orden, copias: 1, reimpresion: true }, // sale una vez
          local: { nombre: cfg.nombre_local, direccion: cfg.direccion, ruc: cfg.ruc },
        })
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo reimprimir')
    }
  }

  // ---------- Gaseosas ----------

  const abrirBebidas = (orden: OrdenOut) => {
    setBebidasAbierto(orden)
    setPedidoBebidas(new Map())
    setMenuAbierto(null)
  }

  const cambiarBebida = (id: number, delta: number) => {
    setPedidoBebidas((prev) => {
      const m = new Map(prev)
      const n = (m.get(id) ?? 0) + delta
      if (n <= 0) m.delete(id)
      else m.set(id, Math.min(20, n))
      return m
    })
  }

  const totalBebidasElegidas = [...pedidoBebidas.entries()].reduce((suma, [id, cant]) => {
    const bebida = bebidas.find((b) => b.id === id)
    return suma + (bebida?.precio ?? 0) * cant
  }, 0)

  const confirmarBebidas = async () => {
    if (!bebidasAbierto || pedidoBebidas.size === 0) return
    setAgregandoBebidas(true)
    try {
      const items = [...pedidoBebidas.entries()].map(([bebida_id, cantidad]) => ({ bebida_id, cantidad }))
      const r = await api.agregarBebidas(bebidasAbierto.id, items)
      setBebidasAbierto(null)
      const resumen = r.ticket_bebida.items.map((i) => `${i.cantidad}× ${i.nombre}`).join(', ')
      if (r.modo_impresion === 'terminal') {
        // El comprobante chico sale de esta misma pantalla
        const cfg = config ?? (await api.config())
        setTicketBebida({
          ticket: r.ticket_bebida,
          local: { nombre: cfg.nombre_local, direccion: cfg.direccion, ruc: cfg.ruc },
        })
        setMensaje(`${resumen} en el ticket #${r.ticket_bebida.numero} (+${soles(r.ticket_bebida.total)})`)
      } else {
        setMensaje(
          `${resumen} en el ticket #${r.ticket_bebida.numero} (+${soles(r.ticket_bebida.total)}). ` +
          'El ticket de gaseosas va a imprimir.',
        )
      }
      cargarOrdenes()
      cargarCaja()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo agregar la gaseosa')
    } finally {
      setAgregandoBebidas(false)
    }
  }

  // ---------- Traslado de mesa ----------

  const confirmarTraslado = async (aMesaId: number) => {
    if (trasladoDe === null) return
    const nombreDe = mesas.find((m) => m.id === trasladoDe)?.nombre ?? `#${trasladoDe}`
    const nombreA = mesas.find((m) => m.id === aMesaId)?.nombre ?? `#${aMesaId}`
    const reimprime = trasladoReimprimir && config?.modo_impresion !== 'terminal'
    try {
      const r = await api.trasladarMesa(trasladoDe, aMesaId, reimprime)
      setTrasladando(false)
      setTrasladoDe(null)
      setTrasladoReimprimir(false)
      setMensaje(
        `${r.trasladadas} pedido${r.trasladadas === 1 ? '' : 's'} de ${nombreDe} ${r.trasladadas === 1 ? 'pasó' : 'pasaron'} a ${nombreA}` +
        (reimprime ? '; las comandas van a reimprimir con la mesa nueva' : ''),
      )
      cargarOrdenes()
      cargarMesas()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo trasladar la mesa')
    }
  }

  // Con "solo menús" encendido, la caja tampoco muestra los platos
  // sueltos (pedido del dueño): todo se vende como menú armado. Si hoy
  // no hay menú activo, la carta reaparece como respaldo.
  const soloMenus = (config?.terminal_solo_menus ?? true) && menusHoy.length > 0
  const categorias = soloMenus
    ? []
    : ['entrada', 'fondo', 'bebida', 'postre'].filter((c) =>
        platos.some((p) => p.categoria === c),
      )
  // Para la caja lo útil es lo más reciente arriba
  const ordenesRecientes = [...ordenes].reverse()

  return (
    <div className="pantalla-caja">
      {resumenCierre && <ResumenCierre resumen={resumenCierre} onCerrar={() => setResumenCierre(null)} />}
      <header className="caja-cabecera">
        <h1><IconoBillete tam={30} /> Caja</h1>
        <button className="boton boton--sm boton--papel" onClick={abrirMenuDelDia}>
          📋 Menú del día
        </button>
        {config?.modo_impresion === 'puente' && config.gaveta !== 'no' && (
          <button
            className="boton boton--sm boton--papel"
            onClick={() => {
              if (config.gaveta_con_pin) {
                setErrorPin('')
                setPinCajon('')
                setPidiendoPin(true)
              } else {
                abrirCajon()
              }
            }}
          >
            💵 Abrir cajón
          </button>
        )}
        {pidiendoPin && (
          <div className="modal-fondo" onClick={() => setPidiendoPin(false)}>
            <form
              className="modal modal-pin-cajon"
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => { e.preventDefault(); abrirCajon(pinCajon) }}
            >
              <h2>💵 PIN del cajón</h2>
              <input
                type="password" inputMode="numeric" autoFocus maxLength={8}
                className="input-pin-cajon"
                value={pinCajon}
                onChange={(e) => { setPinCajon(e.target.value.replace(/\D/g, '')); setErrorPin('') }}
                aria-label="PIN del cajón"
              />
              {errorPin && <p className="error-pin-cajon">{errorPin}</p>}
              <div className="botones-pin-cajon">
                <button type="button" className="boton boton--md boton--papel" onClick={() => setPidiendoPin(false)}>
                  Cancelar
                </button>
                <button type="submit" className="boton boton--md boton--culantro" disabled={pinCajon.length < 4}>
                  Abrir
                </button>
              </div>
            </form>
          </div>
        )}
        <span className="caja-total-dia">Vendido hoy: <strong>{soles(totalVendido)}</strong></span>
      </header>
      {tickets.hojas}
      {editandoDefecto && (
        <HojaDefecto
          menu={editandoDefecto}
          defecto={defectos[editandoDefecto.id] ?? { elecciones: {}, omitidos: [], empaques: {} }}
          empaques={empaquesOfrecidos}
          personas={menusEnPedido(carrito.menus, editandoDefecto.id)}
          onCerrar={() => setEditandoDefecto(null)}
          onGuardar={(d, aplicar) => {
            const nuevos = { ...defectos, [editandoDefecto.id]: d }
            setDefectos(nuevos)
            guardarDefectos(nuevos)
            if (aplicar) carrito.aplicarDefecto(editandoDefecto.id, d)
            setEditandoDefecto(null)
          }}
        />
      )}
      {editandoMenuDia && (
        <Hoja titulo="Menú del día" onCerrar={() => setEditandoMenuDia(false)}>
          {!menuCaja && <p className="rh-ayuda">Cargando…</p>}
          {menuCaja && menuCaja.guardados.length > 0 && (
            <div className="defecto-bloque">
              <h4>Cargar un menú guardado</h4>
              <div className="defecto-chips">
                {menuCaja.guardados.map((g) => (
                  <button
                    key={g.id}
                    className="defecto-chip"
                    title={g.resumen}
                    onClick={() => {
                      if (window.confirm(`¿Cargar "${g.nombre}" como el menú de hoy? Reemplaza los platos de hoy.`)) {
                        cambiarMenuDelDia(() => api.cargarGuardadoCaja(g.id), `Menú "${g.nombre}" cargado`)
                      }
                    }}
                  >
                    {g.nombre}
                  </button>
                ))}
              </div>
            </div>
          )}
          {menuCaja?.plantillas.map((pl) => (
            <div key={pl.id} className="defecto-bloque">
              <h4>
                {pl.nombre} · {soles(pl.precio)}{' '}
                <button
                  className={`defecto-chip ${pl.activo_hoy ? 'defecto-chip-activo' : ''}`}
                  aria-pressed={pl.activo_hoy}
                  onClick={() => cambiarMenuDelDia(
                    () => api.menuParaHoy(pl.id, !pl.activo_hoy),
                    `${pl.nombre} ${pl.activo_hoy ? 'apagado' : 'prendido'} para hoy`,
                  )}
                >
                  {pl.activo_hoy ? '✔ Se vende hoy' : 'Apagado hoy'}
                </button>
              </h4>
              {pl.tiempos.filter((t) => t.alternativas.length > 0).map((t) => (
                <div key={t.orden} className="menu-dia-tiempo">
                  <span className="menu-dia-rotulo">{t.rotulo}</span>
                  <div className="defecto-chips">
                    {t.alternativas.map((a) => (
                      <button
                        key={a.plato_id}
                        className={`defecto-chip ${a.activo_hoy ? 'defecto-chip-activo' : ''}`}
                        aria-pressed={a.activo_hoy}
                        onClick={() => cambiarMenuDelDia(
                          () => api.platoParaHoy(a.plato_id, !a.activo_hoy),
                          `${a.nombre}: ${a.activo_hoy ? 'sale del menú de hoy' : 'entra al menú de hoy'}`,
                        )}
                      >
                        {a.activo_hoy ? '✔ ' : ''}{a.nombre}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
          {menuCaja && (
            <AgregarDeOtroDia
              menuCaja={menuCaja}
              onAgregar={(plantillaId, p) => cambiarMenuDelDia(
                () => api.agregarAlMenu(plantillaId, p.plato_id, p.recargo),
                `${p.nombre} entra al menú de hoy`,
              )}
            />
          )}
          {menuCaja?.stock && menuCaja.stock.length > 0 && (
            <div className="defecto-bloque">
              <h4>¿Cuántos hay hoy?</h4>
              <p className="rh-ayuda">
                Se ve en la terminal cuántos quedan. Es solo aviso: si se acaba, igual se puede vender.
              </p>
              {(() => {
                const sugeribles = menuCaja.stock.filter((s) => s.stock === null && s.sugerido != null)
                return sugeribles.length > 1 ? (
                  <button className="stock-usar-todos" onClick={() => usarStockSugerido(sugeribles)}>
                    Usar lo de la última vez en todos ({sugeribles.length})
                  </button>
                ) : null
              })()}
              {menuCaja.stock.map((s) => (
                <div key={s.plato_id} className="stock-fila">
                  <span className="stock-fila-nombre">
                    {s.nombre}
                    {s.stock === null && s.sugerido != null && (
                      <small> · {cuandoSugerido(s.sugerido_fecha)}: {s.sugerido}</small>
                    )}
                    {s.stock !== null && (
                      <small> · vendidos {s.vendidos} · quedan <strong className={(s.quedan ?? 0) <= 0 ? 'stock-fila-agotado' : ''}>{s.quedan}</strong></small>
                    )}
                  </span>
                  <div className="stock-fila-controles">
                    <button
                      className="boton-cantidad"
                      aria-label={`Una porción menos de ${s.nombre}`}
                      disabled={s.stock === null || s.stock === 0}
                      onClick={() => cambiarMenuDelDia(() => api.stockPlato(s.plato_id, Math.max(0, (s.stock ?? 0) - 1)), `${s.nombre}: ${Math.max(0, (s.stock ?? 0) - 1)} porciones`)}
                    >
                      −
                    </button>
                    <span className="stock-fila-numero">{s.stock ?? '—'}</span>
                    <button
                      className="boton-cantidad boton-mas"
                      aria-label={`Una porción más de ${s.nombre}`}
                      onClick={() => cambiarMenuDelDia(() => api.stockPlato(s.plato_id, (s.stock ?? 0) + 1), `${s.nombre}: ${(s.stock ?? 0) + 1} porciones`)}
                    >
                      +
                    </button>
                    <button
                      className="boton-cantidad boton-mas"
                      aria-label={`Cinco porciones más de ${s.nombre}`}
                      onClick={() => cambiarMenuDelDia(() => api.stockPlato(s.plato_id, (s.stock ?? 0) + 5), `${s.nombre}: ${(s.stock ?? 0) + 5} porciones`)}
                    >
                      +5
                    </button>
                    {s.stock === null && s.sugerido != null && (
                      <button
                        className="defecto-chip stock-usar"
                        aria-label={`Poner ${s.sugerido} porciones de ${s.nombre}, como la última vez`}
                        onClick={() => usarStockSugerido([s])}
                      >
                        Usar {s.sugerido}
                      </button>
                    )}
                    {s.stock !== null && (
                      <button
                        className="defecto-chip"
                        onClick={() => cambiarMenuDelDia(() => api.stockPlato(s.plato_id, null), `${s.nombre}: sin contar`)}
                      >
                        No contar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="rh-ayuda">
            Platos nuevos, precios y armar menús: Admin → Menú del día.
          </p>
        </Hoja>
      )}

      {sinConexion && (
        <div className="cintillo-sin-conexion">Sin conexión con el sistema · reintentando…</div>
      )}
      {/* Franja con alto reservado: que aparezca un aviso no empuja lo
          que el cajero está tocando. Un solo aviso a la vez. */}
      <div className="franja-avisos" aria-live="polite">
        {error ? (
          <div className="banner-error">{error}</div>
        ) : mensaje ? (
          <div className="banner-ok">{mensaje}</div>
        ) : null}
      </div>

      <AvisoImpresion estado={impresion} />

      {estadoCaja && !estadoCaja.abierta && !estadoCaja.cerrada && (
        <div className="caja-panel caja-panel-apertura">
          <strong>La caja de hoy no está abierta.</strong>
          <label>
            Fondo inicial (sencillo para vueltos)
            <input
              type="number" step="0.50" min="0" placeholder="50.00"
              value={montoCaja} onChange={(e) => setMontoCaja(e.target.value)}
            />
          </label>
          <button className="boton-grande boton-confirmar" onClick={abrirCaja}>
            <IconoCandadoAbierto tam={22} /> Abrir caja
          </button>
        </div>
      )}

      {estadoCaja?.abierta && (
        <div className="caja-panel caja-panel-tablero">
          {/* Tablero de cifras, no una frase: la que decide el cierre
              (esperado en efectivo) manda; el resto acompaña */}
          <div className="caja-panel-contexto">
            <span className="caja-panel-estado">
              <IconoCandadoAbierto tam={16} />
              {(estadoCaja.turno ?? 1) > 1
                ? `Caja ${estadoCaja.turno} abierta`
                : 'Caja abierta'} · {estadoCaja.hora_apertura?.slice(0, 5)}
            </span>
            <span className="caja-panel-dato">fondo {soles(estadoCaja.monto_apertura ?? 0)}</span>
            {estadoCaja.sin_registrar > 0 && (
              <span className="chip-aviso">
                {estadoCaja.sin_registrar} sin registrar → efectivo
              </span>
            )}
            {(estadoCaja.mixto_sin_desglose ?? 0) > 0 && (
              <span className="chip-aviso">
                {estadoCaja.mixto_sin_desglose} mixto{estadoCaja.mixto_sin_desglose === 1 ? '' : 's'} sin
                poner el Yape → efectivo
              </span>
            )}
          </div>
          <div className="caja-cifra-principal">
            <span className="cifra-etiqueta">Esperado en efectivo</span>
            <span className="cifra-valor">{soles(esperadoEnCaja(estadoCaja))}</span>
          </div>
          <div className="caja-cifras-grid">
            <div className="caja-cifra">
              <span className="cifra-etiqueta">Egresos</span>
              <span className="cifra-chica cifra-egreso">−{soles(estadoCaja.egresos ?? 0)}</span>
            </div>
            <div className="caja-cifra">
              <span className="cifra-etiqueta">Tarjeta</span>
              <span className="cifra-chica">{soles(estadoCaja.ventas_tarjeta)}</span>
            </div>
            <div className="caja-cifra">
              <span className="cifra-etiqueta">Yape</span>
              <span className="cifra-chica">{soles(estadoCaja.ventas_yape)}</span>
            </div>
            {(estadoCaja.por_cobrar ?? 0) > 0 && (
              <div className="caja-cifra">
                <span className="cifra-etiqueta">Falta pagar</span>
                <span className="cifra-chica cifra-egreso">−{soles(estadoCaja.por_cobrar ?? 0)}</span>
              </div>
            )}
            {(estadoCaja.vueltos_pendientes ?? 0) > 0 && (
              <div className="caja-cifra">
                <span className="cifra-etiqueta">Vueltos por dar</span>
                <span className="cifra-chica cifra-vuelto">+{soles(estadoCaja.vueltos_pendientes ?? 0)}</span>
              </div>
            )}
            {(estadoCaja.cobrado_de_otros_dias ?? 0) > 0 && (
              <div className="caja-cifra">
                <span className="cifra-etiqueta">De otros días</span>
                <span className="cifra-chica cifra-vuelto">+{soles(estadoCaja.cobrado_de_otros_dias ?? 0)}</span>
              </div>
            )}
          </div>
          <div className="caja-panel-acciones">
            {!cerrandoCaja && !corrigiendoFondo && (
              <>
                <button className="boton boton--md boton--culantro" onClick={() => setCerrandoCaja(true)}>
                  <IconoCandadoCerrado tam={20} /> Cerrar caja
                </button>
                <button className="boton boton--md boton--papel" onClick={() => setCorrigiendoFondo(true)}>
                  <IconoLapiz tam={20} /> Corregir fondo
                </button>
              </>
            )}
            {corrigiendoFondo && (
              <span className="caja-cierre-form">
                <label>
                  Fondo inicial correcto
                  <input
                    type="number" step="0.10" min="0" autoFocus
                    value={montoFondo} onChange={(e) => setMontoFondo(e.target.value)}
                  />
                </label>
                <button className="boton-grande boton-confirmar" onClick={corregirFondo}>Guardar</button>
                <button className="boton boton--md boton--papel" onClick={() => setCorrigiendoFondo(false)}>Cancelar</button>
              </span>
            )}
            {cerrandoCaja && !confirmandoCierre && (
              <span className="caja-cierre-form">
                <label>
                  Efectivo contado
                  <input
                    type="number" step="0.10" min="0" autoFocus
                    value={montoCaja} onChange={(e) => setMontoCaja(e.target.value)}
                  />
                </label>
                <button className="boton-grande boton-confirmar" onClick={revisarCierre}>Confirmar cierre</button>
                <button className="boton boton--md boton--papel" onClick={() => setCerrandoCaja(false)}>Cancelar</button>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Doble check del cierre: el MISMO resumen que va a salir impreso,
          en pantalla, para revisarlo antes de cerrar */}
      {confirmandoCierre && estadoCaja && (
        <div className="modal-fondo">
          <div className="modal modal-cierre">
            <h2>Revisa antes de cerrar</h2>
            <div className="vista-previa-cierre">
              <TicketCierre
                estado={{
                  ...estadoCaja,
                  cerrada: true,
                  hora_cierre: null,
                  monto_contado: parseFloat(montoCaja) || 0,
                  diferencia:
                    Math.round(((parseFloat(montoCaja) || 0) - esperadoEnCaja(estadoCaja)) * 100) / 100,
                }}
                egresos={egresos}
                local={{
                  nombre: config?.nombre_local ?? 'Restaurante',
                  direccion: config?.direccion ?? '',
                  ruc: config?.ruc ?? '',
                }}
              />
            </div>
            <p className="nota-admin">
              Si algo no cuadra, vuelve y corrige el conteo. Después de cerrar también
              puedes reabrir la caja o abrir una nueva.
            </p>
            {/* El banner del header queda tapado por el modal: el error va aquí */}
            {error && <div className="banner-error">{error}</div>}
            <div className="modal-botones">
              <button className="boton-grande boton-secundario" onClick={() => setConfirmandoCierre(false)}>
                ↩ Volver
              </button>
              <button className="boton-grande boton-confirmar" onClick={cerrarCaja}>
                ✅ SÍ, CERRAR CAJA
              </button>
            </div>
          </div>
        </div>
      )}

      {estadoCaja?.cerrada && (
        <div className={`caja-panel caja-panel-tablero ${estadoCaja.diferencia ? 'caja-panel-descuadre' : ''}`}>
          <div className="caja-panel-contexto">
            <span className="caja-panel-estado caja-panel-estado-neutro">
              <IconoCandadoCerrado tam={16} />
              {(estadoCaja.turno ?? 1) > 1
                ? `Caja ${estadoCaja.turno} cerrada`
                : 'Caja cerrada'} · {estadoCaja.hora_cierre?.slice(0, 5)}
            </span>
            <span className="caja-panel-dato">fondo {soles(estadoCaja.monto_apertura ?? 0)}</span>
            {estadoCaja.ventas_despues_del_cierre && (
              <span className="chip-aviso">ventas tras el cierre — corrige el conteo</span>
            )}
          </div>
          {/* El descuadre es LA cifra del cierre: grande y sin reconstruir signos */}
          {estadoCaja.descuadre && (
            <div className={`descuadre-grande descuadre-${estadoCaja.descuadre.tipo}`}>
              {estadoCaja.descuadre.tipo === 'exacta' ? (
                <>
                  <span className="descuadre-etiqueta">Cuadró</span>
                  <span className="descuadre-cifra">exacto</span>
                </>
              ) : (
                <>
                  <span className="descuadre-etiqueta">
                    {estadoCaja.descuadre.tipo === 'sobra' ? 'Sobran' : 'Faltan'}
                  </span>
                  <span className="descuadre-cifra">{soles(estadoCaja.descuadre.monto)}</span>
                </>
              )}
            </div>
          )}
          <div className="caja-cifras-grid">
            <div className="caja-cifra">
              <span className="cifra-etiqueta">Esperado</span>
              <span className="cifra-chica">{soles(esperadoEnCaja(estadoCaja))}</span>
            </div>
            <div className="caja-cifra">
              <span className="cifra-etiqueta">Contado</span>
              <span className="cifra-chica">{soles(estadoCaja.monto_contado ?? 0)}</span>
            </div>
            <div className="caja-cifra">
              <span className="cifra-etiqueta">Egresos</span>
              <span className="cifra-chica cifra-egreso">−{soles(estadoCaja.egresos ?? 0)}</span>
            </div>
            <div className="caja-cifra">
              <span className="cifra-etiqueta">Tarjeta</span>
              <span className="cifra-chica">{soles(estadoCaja.ventas_tarjeta)}</span>
            </div>
            <div className="caja-cifra">
              <span className="cifra-etiqueta">Yape</span>
              <span className="cifra-chica">{soles(estadoCaja.ventas_yape)}</span>
            </div>
            {(estadoCaja.por_cobrar ?? 0) > 0 && (
              <div className="caja-cifra">
                <span className="cifra-etiqueta">Falta pagar</span>
                <span className="cifra-chica cifra-egreso">−{soles(estadoCaja.por_cobrar ?? 0)}</span>
              </div>
            )}
            {(estadoCaja.vueltos_pendientes ?? 0) > 0 && (
              <div className="caja-cifra">
                <span className="cifra-etiqueta">Vueltos por dar</span>
                <span className="cifra-chica cifra-vuelto">+{soles(estadoCaja.vueltos_pendientes ?? 0)}</span>
              </div>
            )}
            {(estadoCaja.cobrado_de_otros_dias ?? 0) > 0 && (
              <div className="caja-cifra">
                <span className="cifra-etiqueta">De otros días</span>
                <span className="cifra-chica cifra-vuelto">+{soles(estadoCaja.cobrado_de_otros_dias ?? 0)}</span>
              </div>
            )}
          </div>
          <div className="caja-panel-acciones">
            {!cerrandoCaja && !abriendoNueva && (
              <>
                <button className="boton boton--md boton--culantro" onClick={() => setCerrandoCaja(true)}>
                  <IconoLapiz tam={20} /> Corregir conteo
                </button>
                <button className="boton boton--md boton--papel" onClick={verResumenCierre}>
                  📊 Ver resumen
                </button>
                <button className="boton boton--md boton--papel" onClick={imprimirResumenCierre}>
                  <IconoImpresora tam={20} /> Imprimir resumen
                </button>
                <button className="boton boton--md boton--papel" onClick={reabrirCaja}
                        title="Se cerró por error: deshace el cierre y el día sigue normal">
                  <IconoCandadoAbierto tam={20} /> Reabrir caja
                </button>
                <button className="boton boton--md boton--papel" onClick={() => setAbriendoNueva(true)}
                        title="Empieza otra caja hoy mismo: la cerrada queda cuadrada tal cual">
                  Abrir caja nueva
                </button>
              </>
            )}
            {cerrandoCaja && (
              <span className="caja-cierre-form">
                <label>
                  Efectivo contado
                  <input
                    type="number" step="0.10" min="0" autoFocus
                    value={montoCaja} onChange={(e) => setMontoCaja(e.target.value)}
                  />
                </label>
                <button className="boton-grande boton-confirmar" onClick={cerrarCaja}>Guardar corrección</button>
                <button className="boton boton--md boton--papel" onClick={() => setCerrandoCaja(false)}>Cancelar</button>
              </span>
            )}
            {abriendoNueva && (
              <span className="caja-cierre-form">
                <label>
                  Fondo inicial de la caja nueva
                  <input
                    type="number" step="0.50" min="0" autoFocus placeholder="50.00"
                    value={montoCaja} onChange={(e) => setMontoCaja(e.target.value)}
                  />
                </label>
                <button className="boton-grande boton-confirmar" onClick={abrirCaja}>
                  <IconoCandadoAbierto tam={20} /> Abrir caja nueva
                </button>
                <button className="boton boton--md boton--papel" onClick={() => setAbriendoNueva(false)}>Cancelar</button>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Deudas de días anteriores: las de hoy ya se ven en su ticket */}
      <PorCobrar soloOtrosDias alCambiar={cargarCaja} />

      {estadoCaja && (estadoCaja.abierta || (estadoCaja.cerrada && egresos.length > 0)) && (
        <div className="caja-panel caja-egresos">
          <div className="caja-egresos-cabecera">
            <span className="caja-panel-estado caja-panel-estado-neutro">
              <IconoEgreso tam={16} /> Egresos del turno
            </span>
            {egresos.length > 0 ? (
              <span className="fila-egreso-monto">−{soles(totalEgresos)}</span>
            ) : (
              <span className="caja-panel-dato">salió plata del cajón: gas, verduras…</span>
            )}
            {estadoCaja.abierta && !agregandoEgreso && (
              <button className="boton boton--md boton--papel" onClick={() => setAgregandoEgreso(true)}>
                + Registrar egreso
              </button>
            )}
          </div>
          {/* Filas, no chips: los egresos se auditan de un barrido al cierre */}
          {egresos.map((e) => (
            <div className="fila-egreso" key={e.id}>
              <span className="fila-egreso-hora">{e.hora.slice(0, 5)}</span>
              <span className="fila-egreso-concepto">{e.concepto}</span>
              <span className="fila-egreso-monto">−{soles(e.monto)}</span>
              {estadoCaja.abierta && (
                <button
                  className="boton boton--peligro boton-aspa"
                  onClick={() => borrarEgreso(e)}
                  title="Borrar egreso" aria-label={`Borrar egreso ${e.concepto}`}
                >
                  <IconoAspa tam={20} />
                </button>
              )}
            </div>
          ))}
          {agregandoEgreso && (
            <span className="caja-cierre-form">
              <label>
                ¿En qué se gastó?
                <input
                  autoFocus placeholder="balón de gas" maxLength={120}
                  value={conceptoEgreso} onChange={(e) => setConceptoEgreso(e.target.value)}
                />
              </label>
              <label>
                Tipo de gasto
                <select value={categoriaEgreso} onChange={(e) => setCategoriaEgreso(e.target.value)}>
                  {CATEGORIAS_EGRESO.map((c) => (
                    <option key={c.clave} value={c.clave}>{c.nombre}</option>
                  ))}
                </select>
              </label>
              <label>
                S/
                <input
                  type="number" step="0.10" min="0" placeholder="20.00"
                  value={montoEgreso} onChange={(e) => setMontoEgreso(e.target.value)}
                />
              </label>
              <button className="boton-grande boton-confirmar" onClick={registrarEgreso}>Guardar</button>
              <button className="boton boton--md boton--papel" onClick={() => setAgregandoEgreso(false)}>Cancelar</button>
            </span>
          )}
        </div>
      )}

      {mesas.filter((m) => m.activa).length === 0 && (
        <div className="panel-mesas panel-mesas-vacio">
          🪑 Todavía no hay mesas configuradas. Créalas en <strong>Admin → Configuración →
          "Mesas del local"</strong> para poder asignarlas a los tickets.
        </div>
      )}
      {mesas.length > 0 && (
        <div className="panel-mesas">
          <span className="panel-mesas-titulo">Mesas:</span>
          {mesas.filter((m) => m.activa).map((m) => (
            <button
              key={m.id}
              className={`chip-mesa ${m.ocupada ? 'mesa-ocupada' : 'mesa-libre'}`}
              onClick={() => (m.ocupada ? liberarMesa(m) : undefined)}
              title={m.ocupada ? `Ocupada por #${m.ordenes.join(', #')} — toca para liberar` : 'Libre'}
            >
              <IconoSilla tam={18} /> {m.nombre}
              {m.ocupada && <span className="chip-mesa-tickets"> #{m.ordenes.join(' #')}</span>}
            </button>
          ))}
        </div>
      )}

      <div className={`caja-columnas ${TOMAR_PEDIDOS_EN_CAJA ? '' : 'caja-solo-pedidos'}`}>
        {TOMAR_PEDIDOS_EN_CAJA && (
        <section className="caja-nuevo">
          <h2>Nuevo pedido</h2>
          {platos.length === 0 && menusHoy.length === 0 && (
            <p className="nota-admin">No hay menú cargado (Admin → Menú del día).</p>
          )}
          {menusHoy.length > 0 && (
            <div>
              <h3 className="titulo-categoria">Menús</h3>
              {/* Una tarjeta = una persona: + y − grandes, el monto a la
                  vista y los platos por defecto (boceto del dueño) */}
              {menusHoy.map((m) => (
                <BarraPersonas
                  key={m.id}
                  menu={m}
                  personas={menusEnPedido(carrito.menus, m.id)}
                  // El monto de ESTE menú (con varios menús, cada barra el suyo)
                  total={menusHoy.length > 1
                    ? carrito.menus.filter((x) => x.menu.id === m.id).reduce((s, x) => s + subtotalMenu(x), 0)
                    : totalConCargos}
                  onMas={() => agregarPersona(m)}
                  onMenos={() => carrito.quitarUltimoMenu(m.id)}
                  onDefecto={() => setEditandoDefecto(m)}
                  onAplicarDefecto={defectos[m.id] ? () => carrito.aplicarDefecto(m.id, defectos[m.id]) : undefined}
                />
              ))}
            </div>
          )}
          {categorias.map((cat) => (
            <div key={cat}>
              <h3 className="titulo-categoria">{NOMBRE_CATEGORIA[cat] ?? cat}</h3>
              <div className="grilla-platos grilla-caja">
                {platos
                  .filter((p) => p.categoria === cat)
                  .map((p) => (
                    <TarjetaPlato
                      key={p.id}
                      plato={p}
                      cantidad={carrito.cantidadDe(p.id)}
                      onCambiar={(delta) => carrito.cambiarCantidad(p, delta)}
                    />
                  ))}
              </div>
            </div>
          ))}
          {(carrito.items.length > 0 || carrito.menus.length > 0) && (
            <div className="caja-carrito">
              <h3 className="titulo-categoria">Pedido en armado</h3>
              <SugerenciaMenu items={carrito.items} menus={menusHoy} onConvertir={carrito.convertirEnMenu} />
              {/* Un ticket vertical por persona (boceto del dueño) */}
              {tickets.grilla}
              {carrito.items.map((i) => (
                <div className="caja-carrito-item" key={i.plato.id}>
                  <span className="caja-carrito-nombre">
                    {i.cantidad} × {i.plato.nombre}
                  </span>
                  <input
                    className="input-nota-plato input-nota-caja"
                    placeholder="📝 sin frijoles, con huevo frito…"
                    maxLength={150}
                    value={i.nota}
                    onChange={(e) => carrito.cambiarNota(i.plato.id, e.target.value)}
                  />
                  <div className="empaques-linea">
                    {empaquesOfrecidos.map((e) => (
                      <button
                        key={e}
                        className={`boton-servicio boton-empaque boton-empaque-caja ${i.empaque === e ? 'servicio-activo' : ''}`}
                        onClick={() => carrito.cambiarEmpaque(i.plato.id, e)}
                      >
                        {NOMBRE_EMPAQUE[e]}
                        {e === 'taper' && precioTaper > 0 && <small> +{soles(precioTaper)}</small>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {mesas.some((m) => m.activa) && carrito.totalItems > 0 && (
            <div className="caja-mesas-nuevo pliegue-extras">
              <button className="pliegue-cabecera pliegue-caja" onClick={() => setMostrarMesasNuevo((v) => !v)}>
                <span className="pliegue-titulo">🪑 Mesa <small>(elige varias para combinar)</small></span>
                {mesasNuevoPedido.length > 0 && (
                  <span className="pliegue-resumen">
                    {mesas.filter((m) => mesasNuevoPedido.includes(m.id)).map((m) => m.nombre).join(' + ')}
                  </span>
                )}
                <span className="tarjeta-menu-flecha">{mostrarMesasNuevo ? '▲' : '▼'}</span>
              </button>
              {mostrarMesasNuevo && (
                <div className="empaques-linea">
                  {mesas.filter((m) => m.activa).map((m) => (
                    <button
                      key={m.id}
                      className={`boton-servicio boton-empaque boton-empaque-caja ${mesasNuevoPedido.includes(m.id) ? 'servicio-activo' : ''} ${m.ocupada && !mesasNuevoPedido.includes(m.id) ? 'mesa-chip-ocupada' : ''}`}
                      onClick={() =>
                        setMesasNuevoPedido((prev) =>
                          prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id],
                        )
                      }
                    >
                      {m.nombre}{m.ocupada ? ' •' : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="caja-acciones">
            <button
              className="boton-grande boton-secundario"
              disabled={carrito.totalItems === 0}
              onClick={() => { empezarConUno.current = true; carrito.vaciar() }}
            >
              Limpiar
            </button>
            <button
              className="boton-grande boton-confirmar caja-registrar"
              disabled={carrito.totalItems === 0 || registrando}
              onClick={() => registrar()}
            >
              {registrando
                ? 'Registrando…'
                : carrito.totalItems === 0
                  ? 'REGISTRAR PEDIDO'
                  : `✅ REGISTRAR — ${soles(totalConCargos)}${sinElegir > 0 ? ` · ${sinElegir} sin elegir` : ''}`}
            </button>
            <button
              className="boton-dos-comandas"
              disabled={carrito.totalItems === 0 || registrando}
              onClick={() => registrar(2)}
              title="Registrar e imprimir 2 comandas (una para la guía)"
            >
              🖨 ×2<small>comandas</small>
            </button>
          </div>
        </section>
        )}

        <section className="caja-ordenes">
          <div className="caja-ordenes-cabecera">
            <h2>Pedidos de hoy ({ordenes.length})</h2>
            <button className="boton boton--sm boton--papel"
                    onClick={() => { setTrasladando(true); setTrasladoDe(null); setTrasladoReimprimir(false) }}>
              ⇄ Trasladar mesa
            </button>
          </div>
          <div className="caja-lista">
            {ordenesRecientes.map((o) => (
              <div key={o.id} className={`caja-orden estado-${o.estado} ${o.estado === 'anulada' ? 'caja-orden-anulada' : ''}`}>
                <div className="caja-orden-info">
                  <span className="caja-orden-numero">#{String(o.numero_orden_dia).padStart(3, '0')}</span>
                  <span className={`etiqueta-estado etiqueta-${o.estado}`}>{o.estado}</span>
                  {o.tipo_servicio !== 'sala' && (
                    <span className="badge-servicio">{NOMBRE_SERVICIO[o.tipo_servicio]}</span>
                  )}
                  {o.mesas.length > 0 && !o.mesa_liberada && (
                    <span className="badge-mesa"><IconoSilla tam={15} /> {o.mesas.join(' + ')}</span>
                  )}
                  {(o.items.length + o.menus.length >= 2 || o.menus.length > 0) && (
                    <span className="badge-servicio">
                      {/* Cada persona puede salir distinto: la línea real, no solo la de la orden */}
                      {lineaEntrega(o).texto === 'TODO JUNTO' ? 'Sale junto'
                        : lineaEntrega(o).texto === 'SEPARADO' ? 'Separado'
                          : lineaEntrega(o).texto.toLowerCase()}
                    </span>
                  )}
                  {o.pago_pendiente && o.metodo_mozo ? (
                    // El mozo cobró: la plata la tiene él. Se levanta tocando
                    // el método con el que entró a la caja
                    <span className="chip-falta chip-pago-mozo">
                      PAGÓ A {(o.tomado_por ?? 'MOZO').toUpperCase()} ({NOMBRE_PAGO[o.metodo_mozo as MetodoPago] ?? o.metodo_mozo}) · LEVANTAR
                    </span>
                  ) : o.pago_pendiente && (
                    <span className="chip-falta chip-falta-pagar">FALTA PAGAR</span>
                  )}
                  {(o.vuelto_pendiente ?? 0) > 0 && (
                    <span className="chip-falta chip-falta-vuelto">
                      FALTA VUELTO {soles(o.vuelto_pendiente ?? 0)}
                    </span>
                  )}
                  {o.tomado_por && <span className="caja-tomado-por">👤 {o.tomado_por}</span>}
                  <span className="caja-orden-hora">{o.hora.slice(0, 5)}</span>
                  <span className="caja-orden-total">{soles(o.total)}</span>
                </div>
                {o.estado !== 'anulada' && o.menus.some((m) => (m.pendientes_detalle ?? []).length > 0) && (
                  <div className="caja-orden-pendientes">
                    {o.menus.flatMap((m, mi) =>
                      (m.pendientes_detalle ?? []).map((p) => {
                        const tiempo = menusHoy
                          .find((x) => x.id === m.menu_id)
                          ?.tiempos.find((t) => t.orden === p.tiempo_orden)
                        return (
                          <div key={`${mi}-${p.tiempo_orden}`} className="caja-pendiente">
                            <span className="cobro-etiqueta">
                              {m.nombre_persona ? `${m.nombre_persona}: ` : `Persona ${mi + 1}: `}
                              {p.rotulo} sin elegir →
                            </span>
                            {(tiempo?.alternativas ?? []).map((a) => (
                              <button
                                key={a.plato_id}
                                className="boton-cobro"
                                onClick={() => elegirPendiente(o, m.id, p.tiempo_orden, a.plato_id, a.nombre)}
                              >
                                {a.nombre}{a.recargo > 0 ? ` +${soles(a.recargo)}` : ''}
                              </button>
                            ))}
                            {!tiempo && <em>(ese menú ya no está hoy)</em>}
                          </div>
                        )
                      }),
                    )}
                  </div>
                )}
                <div className="caja-orden-items">
                  {o.menus.length > 0 && (
                    <span>
                      {o.menus
                        .map(
                          (m) =>
                            `${m.cantidad}× ${m.nombre} (${[
                              ...m.omitidos.map((x) => `SIN ${x.rotulo.toLowerCase()}`),
                              ...m.items.map((i) =>
                                i.es_agregado
                                  ? `+${i.cantidad} ${i.nombre}`
                                  : i.es_extra
                                    ? `+${i.cantidad} ${i.nombre} extra`
                                    : i.nombre,
                              ),
                            ].join(' + ')})`,
                        )
                        .join(', ')}
                      {o.items.length > 0 && ', '}
                    </span>
                  )}
                  {o.items.map((i, idx) => (
                    <span key={idx}>
                      {idx > 0 && ', '}
                      {i.cantidad}× {i.nombre}
                      {i.nota && <em className="nota-item"> ({i.nota})</em>}
                    </span>
                  ))}
                </div>
                {o.estado !== 'anulada' && (
                  <div className="caja-orden-cobro">
                    {o.metodo_pago === null && !o.pago_pendiente && (
                      <span className="cobro-etiqueta">Cobrar:</span>
                    )}
                    {METODOS.map((m) => (
                      <button
                        key={m}
                        className={`boton-cobro ${o.metodo_pago === m ? 'cobro-activo' : ''}`}
                        onClick={() => {
                          if (m !== 'mixto') {
                            cobrar(o, m)
                            return
                          }
                          setMixtoAbierto(mixtoAbierto === o.id ? null : o.id)
                          setYapeTexto(o.pago_yape ? String(o.pago_yape) : '')
                        }}
                      >
                        {NOMBRE_PAGO[m]}
                        {m === 'mixto' && o.metodo_pago === 'mixto' && (
                          o.pago_yape ? ` (Yape ${soles(o.pago_yape)})` : ' · falta el Yape'
                        )}
                      </button>
                    ))}
                    <button
                      className={`boton-cobro ${o.pago_pendiente ? 'cobro-falta-activo' : ''}`}
                      onClick={() => alternarFaltaPagar(o)}
                      title="El ticket salió pero aún no pagan: el cierre no espera esa plata"
                    >
                      Falta pagar
                    </button>
                    {(o.vuelto_pendiente ?? 0) > 0 ? (
                      <button
                        className="boton boton--sm boton--culantro"
                        onClick={() => vueltoEntregado(o)}
                        title="Ya se le dio su vuelto"
                      >
                        Di el vuelto {soles(o.vuelto_pendiente ?? 0)}
                      </button>
                    ) : (
                      <button
                        className="boton-cobro"
                        onClick={() => {
                          setVueltoAbierto(vueltoAbierto === o.id ? null : o.id)
                          setPagoConTexto('')
                        }}
                        title="Pagó con billete grande y el vuelto queda debiendo"
                      >
                        Vuelto…
                      </button>
                    )}
                  </div>
                )}
                {vueltoAbierto === o.id && (
                  <div className="caja-orden-cobro fila-vuelto">
                    <label className="etiqueta-vuelto">
                      ¿Pagó con cuánto?
                      <input
                        type="number" step="0.10" min="0" autoFocus placeholder="50.00"
                        value={pagoConTexto} onChange={(e) => setPagoConTexto(e.target.value)}
                      />
                    </label>
                    {parseFloat(pagoConTexto) > o.total && (
                      <span className="vuelto-calculado">
                        vuelto: <strong>{soles(parseFloat(pagoConTexto) - o.total)}</strong>
                      </span>
                    )}
                    <button className="boton boton--sm boton--culantro" onClick={() => guardarVuelto(o)}>
                      Guardar
                    </button>
                    <button className="boton boton--sm boton--papel" onClick={() => setVueltoAbierto(null)}>
                      Cancelar
                    </button>
                  </div>
                )}
                {mixtoAbierto === o.id && (
                  <div className="caja-orden-cobro fila-vuelto">
                    <label className="etiqueta-vuelto">
                      ¿Cuánto fue por Yape?
                      <input
                        type="number" step="0.10" min="0" autoFocus placeholder="10.00"
                        value={yapeTexto} onChange={(e) => setYapeTexto(e.target.value)}
                      />
                    </label>
                    {parseFloat(yapeTexto) > 0 && parseFloat(yapeTexto) < o.total && (
                      <span className="vuelto-calculado">
                        efectivo: <strong>{soles(o.total - parseFloat(yapeTexto))}</strong>
                      </span>
                    )}
                    <button className="boton boton--sm boton--culantro" onClick={() => guardarMixto(o)}>
                      Guardar
                    </button>
                    <button className="boton boton--sm boton--papel" onClick={() => setMixtoAbierto(null)}>
                      Cancelar
                    </button>
                  </div>
                )}
                <div className="caja-orden-botones">
                  {SIGUIENTE_ESTADO[o.estado] && (
                    <button
                      className="boton-avanzar"
                      onClick={() => avanzar(o)}
                    >▶ {SIGUIENTE_ESTADO[o.estado]}</button>
                  )}
                  <button onClick={() => reimprimir(o)}><IconoImpresora tam={18} /> Ticket</button>
                  {o.estado !== 'anulada' && (
                    <button onClick={() => abrirBebidas(o)}
                            aria-label={`Agregar gaseosa al ticket ${String(o.numero_orden_dia).padStart(3, '0')}`}>
                      🥤 Gaseosa
                    </button>
                  )}
                  {o.estado !== 'anulada' && (
                    <div className="menu-mas">
                      <button
                        className="boton-mas"
                        aria-haspopup="menu"
                        aria-expanded={menuAbierto === o.id}
                        aria-label="Más acciones"
                        onClick={() => setMenuAbierto(menuAbierto === o.id ? null : o.id)}
                      >
                        ⋯
                      </button>
                      {menuAbierto === o.id && (
                        <div className="popover-mas" role="menu">
                          <button role="menuitem" onClick={() => {
                            setMenuAbierto(null)
                            setAsignandoMesa(asignandoMesa === o.id ? null : o.id)
                          }}>
                            <IconoSilla tam={18} /> Mesa
                          </button>
                          {o.mesas.length > 0 && !o.mesa_liberada && (
                            <button role="menuitem" onClick={() => { setMenuAbierto(null); seFue(o) }}>
                              <IconoSilla tam={18} /> Se fue (liberar mesa)
                            </button>
                          )}
                          {(o.items.length + o.menus.length >= 2 || o.menus.length > 0) && (
                            <button role="menuitem" onClick={() => {
                              setMenuAbierto(null)
                              corregirEntrega(o, lineaEntrega(o).separado ? 'junto' : 'separado')
                            }}>
                              Cambiar a {lineaEntrega(o).separado ? 'todo junto' : 'por tiempos'}
                            </button>
                          )}
                          {o.estado !== 'entregado' && (
                            <button role="menuitem" className="popover-peligro"
                                    onClick={() => { setMenuAbierto(null); anular(o) }}>
                              <IconoAspa tam={18} /> Anular
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {asignandoMesa === o.id && mesas.filter((m) => m.activa).length === 0 && (
                  <p className="nota-admin">
                    No hay mesas creadas todavía: ve a Admin → Configuración → "Mesas del local".
                  </p>
                )}
                {asignandoMesa === o.id && (
                  <div className="empaques-linea">
                    {mesas.filter((m) => m.activa).map((m) => (
                      <button
                        key={m.id}
                        className={`boton-servicio boton-empaque boton-empaque-caja ${o.mesa_ids.includes(m.id) && !o.mesa_liberada ? 'servicio-activo' : ''}`}
                        onClick={() => {
                          const actuales = o.mesa_liberada ? [] : o.mesa_ids
                          const nuevas = actuales.includes(m.id)
                            ? actuales.filter((x) => x !== m.id)
                            : [...actuales, m.id]
                          asignarMesasAOrden(o, nuevas)
                        }}
                      >
                        {m.nombre}{m.ocupada && !o.mesa_ids.includes(m.id) ? ' •' : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {ordenes.length === 0 && <p className="nota-admin">Todavía no hay pedidos hoy.</p>}
          </div>
        </section>
      </div>

      {/* Gaseosas: elegir de la lista fija y agregarlas al ticket */}
      {bebidasAbierto && (
        <div className="modal-fondo" onClick={() => setBebidasAbierto(null)}>
          <div className="modal modal-bebidas" onClick={(e) => e.stopPropagation()}>
            <h2>🥤 Gaseosas — ticket #{String(bebidasAbierto.numero_orden_dia).padStart(3, '0')}</h2>
            {bebidas.length === 0 ? (
              <p className="nota-admin">
                Todavía no hay bebidas en la lista. Créalas en Admin → Menú del día →
                "🥤 Bebidas de caja" (marca, tamaño y precio) y aparecen aquí.
              </p>
            ) : (
              <div className="lista-bebidas">
                {bebidas.map((b) => {
                  const cant = pedidoBebidas.get(b.id) ?? 0
                  return (
                    <div className={`fila-bebida ${cant > 0 ? 'elegida' : ''}`} key={b.id}>
                      <span className="insumo-ref">
                        <span>{b.nombre}</span>
                        <span className="meta">{soles(b.precio)}</span>
                      </span>
                      <div className="stepper-bebida">
                        <button aria-label={`Quitar ${b.nombre}`} disabled={cant === 0}
                                onClick={() => cambiarBebida(b.id, -1)}>−</button>
                        <strong>{cant}</strong>
                        <button aria-label={`Agregar ${b.nombre}`}
                                onClick={() => cambiarBebida(b.id, 1)}>+</button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            <p className="nota-admin">
              Se cobra en este mismo ticket y sale un comprobante SOLO de las gaseosas
              (la comanda de cocina no se reimprime).
            </p>
            <div className="modal-botones">
              <button className="boton-grande boton-secundario" onClick={() => setBebidasAbierto(null)}>
                Cancelar
              </button>
              <button className="boton-grande boton-confirmar"
                      disabled={pedidoBebidas.size === 0 || agregandoBebidas}
                      onClick={confirmarBebidas}>
                {agregandoBebidas
                  ? 'Agregando…'
                  : pedidoBebidas.size === 0
                    ? 'Agregar'
                    : `Agregar +${soles(totalBebidasElegidas)}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Traslado: el grupo se cambió de mesa */}
      {trasladando && (
        <div className="modal-fondo" onClick={() => setTrasladando(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>⇄ Trasladar mesa</h2>
            <p>Mueve TODOS los pedidos de una mesa a otra (el grupo se cambió de sitio).</p>
            <div className="campo-etiquetado">
              <label>De la mesa</label>
              {mesas.filter((m) => m.activa && m.ocupada).length === 0 ? (
                <p className="nota-admin">Ninguna mesa tiene pedidos ahora.</p>
              ) : (
                <div className="empaques-linea">
                  {mesas.filter((m) => m.activa && m.ocupada).map((m) => (
                    <button key={m.id}
                            className={`boton-servicio boton-empaque boton-empaque-caja ${trasladoDe === m.id ? 'servicio-activo' : ''}`}
                            onClick={() => setTrasladoDe(m.id)}>
                      {m.nombre} · {m.ordenes.length}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {trasladoDe !== null && config?.modo_impresion !== 'terminal' && (
              <label className="opcion-al-momento">
                <input type="checkbox" checked={trasladoReimprimir}
                       onChange={(e) => setTrasladoReimprimir(e.target.checked)} />
                <span className="explica">
                  <strong>Reimprimir las comandas</strong>
                  <span>Cada ticket movido vuelve a salir con su mesa nueva.</span>
                </span>
              </label>
            )}
            {trasladoDe !== null && (
              <div className="campo-etiquetado">
                <label>A la mesa (tócala y se traslada)</label>
                <div className="empaques-linea">
                  {mesas.filter((m) => m.activa && m.id !== trasladoDe).map((m) => (
                    <button key={m.id}
                            className="boton-servicio boton-empaque boton-empaque-caja"
                            onClick={() => confirmarTraslado(m.id)}>
                      {m.nombre}{m.ocupada ? ' •' : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="modal-botones">
              <button className="boton-grande boton-secundario" onClick={() => setTrasladando(false)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {ticket && (
        <div className="solo-impresion">
          <Ticket orden={ticket.orden} local={ticket.local} />
        </div>
      )}

      {ticketBebida && (
        <div className="solo-impresion">
          <TicketBebidaImpreso ticket={ticketBebida.ticket} local={ticketBebida.local} />
        </div>
      )}

      {ticketCierre && (
        <div className="solo-impresion">
          <TicketCierre
            estado={ticketCierre.estado}
            egresos={ticketCierre.egresos}
            local={ticketCierre.local}
          />
        </div>
      )}
    </div>
  )
}
