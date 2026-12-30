/* Apartado «Tareas» del panel: lo que hay que hacer y quién lo hace.
 *
 * Se guarda en Supabase, en tablas propias del panel (axis_tareas y axis_tareas_acceso), separadas
 * a propósito de las del CRM, que todavía no está en uso. Al migrar habrá que pasarlas a las suyas.
 *   - Cualquiera del equipo con acceso ve todas las tareas, y puede crearlas, cambiarlas y terminarlas.
 *   - Quién eres lo dice axis_tareas_acceso (persona del equipo ↔ email con el que entra).
 *   - Las reuniones de seguimiento de Valoraciones crean aquí su tarea solas (lo hace la base de
 *     datos): cambiar o terminar la tarea cambia la ficha del cliente, y al revés.
 * Usa las piezas y los estilos de valoraciones.js, que se carga antes. panel.js la pinta.
 */
(function () {
  "use strict";
  const h = React.createElement;
  const { useState, useEffect, useMemo, useRef, useCallback } = React;
  const { Btn, Card, Chip, Nota, Texto, Lista, Entrar, dmy, hoy, enDias, fallo, leerTodo, clave, salir } = AxisValoraciones.piezas;
  const SB = () => window.__cajaSb;
  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const HECHAS_VISIBLES = 200;
  const nombreDe = (personas, id) => (personas.find((p) => p.id === id) || {}).nombre || "";
  const deMano = (n) => String(n || "").split(" ")[0];
  // Más urgentes primero; sin fecha, al final.
  const porFecha = (a, b) => (a.vence || "9999").localeCompare(b.vence || "9999") || a.created_at.localeCompare(b.created_at);

  /* ---------- datos (los usa también el número del menú) ---------- */
  function useTareas(caja) {
    const uid = caja.sesion && caja.sesion.user && caja.sesion.user.id;
    const [d, setD] = useState({ st: "cargando" }); // cargando | no | error | ok
    const [aviso, setAviso] = useState("");
    const turno = useRef(0);
    const cargar = useCallback(async () => {
      if (!SB() || !uid) return;
      const n = ++turno.current;
      try {
        const rol = await SB().rpc("tar_rol");
        if (rol.error) throw rol.error;
        if (!rol.data) { if (n === turno.current) setD({ st: "no" }); return; }
        const [yo, personas, pend, hechas] = await Promise.all([
          SB().rpc("tar_persona"), SB().rpc("axis_personas"),
          leerTodo(() => SB().from("axis_tareas").select("*").eq("hecha", false).order("created_at").order("id")),
          SB().from("axis_tareas").select("*").eq("hecha", true).order("hecha_at", { ascending: false }).limit(HECHAS_VISIBLES)
        ]);
        for (const r of [yo, personas, hechas]) if (r.error) throw r.error;
        if (n !== turno.current) return; // ya hay una lectura más nueva en marcha
        setD({ st: "ok", rol: rol.data, yo: yo.data || "", personas: personas.data, tareas: [...pend, ...hechas.data] });
        setAviso("");
      } catch (e) {
        if (n !== turno.current) return;
        setD((x) => x.st === "ok" ? x : { st: "error", msg: fallo(e) });
        setAviso(`No se han podido actualizar las tareas (${fallo(e)}). Puede que no veas los últimos cambios.`);
      }
    }, [uid]);
    useEffect(() => {
      turno.current++;
      setD({ st: "cargando" }); setAviso("");
      if (!SB() || !uid) return;
      cargar();
      let t = null;
      const pronto = () => { clearTimeout(t); t = setTimeout(cargar, 250); };
      const canal = SB().channel("axis-tareas").on("postgres_changes", { event: "*", schema: "public", table: "axis_tareas" }, pronto).subscribe();
      const alVolver = () => { if (document.visibilityState === "visible") pronto(); };
      document.addEventListener("visibilitychange", alVolver);
      return () => { turno.current++; clearTimeout(t); SB().removeChannel(canal); document.removeEventListener("visibilitychange", alVolver); };
    }, [uid, cargar]);
    const urgentes = d.st === "ok" && d.yo ? d.tareas.filter((x) => !x.hecha && x.persona_id === d.yo && x.vence && x.vence <= hoy()).length : 0;
    const mias = d.st === "ok" && d.yo ? d.tareas.filter((x) => !x.hecha && x.persona_id === d.yo).length : 0;
    return { ...d, aviso, uid, mias, urgentes, cargar };
  }

  /* ---------- piezas ---------- */
  function Persona({ personas, id }) {
    const p = personas.find((x) => x.id === id);
    return h("span", { className: "tr-persona" + (p ? "" : " nadie") }, h("i", { style: p ? { background: p.color } : void 0, "aria-hidden": "true" }), p ? p.nombre : "Sin asignar");
  }
  function Fecha({ t }) {
    if (t.hecha) return h(Chip, { c: "ok" }, `Hecha el ${dmy(new Date(t.hecha_at).toLocaleDateString("sv-SE"))}${t.hecha_por ? ` por ${deMano(t.hecha_por)}` : ""}`);
    if (!t.vence) return null;
    if (t.vence < hoy()) return h(Chip, { c: "mal" }, `Vencida: ${dmy(t.vence)}`);
    if (t.vence === hoy()) return h(Chip, { c: "ojo" }, "Para hoy");
    if (t.vence === enDias(1)) return h(Chip, null, "Mañana");
    return h(Chip, null, t.vence <= enDias(6) ? `El ${DIAS[new Date(t.vence + "T12:00").getDay()]}, ${dmy(t.vence).slice(0, 5)}` : dmy(t.vence));
  }

  // Crear o cambiar una tarea.
  function Formulario({ datos, tarea, alTerminar, cancelar }) {
    const reunion = !!(tarea && tarea.atleta_id);
    const [f, setF] = useState(() => tarea ? { titulo: tarea.titulo, persona_id: tarea.persona_id || "", vence: tarea.vence || "", proyecto: tarea.proyecto, descripcion: tarea.descripcion } : { titulo: "", persona_id: datos.yo, vence: "", proyecto: "", descripcion: "" });
    const [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
    const pon = (k) => (v) => { setF({ ...f, [k]: v }); setMsg(""); };
    const proyectos = [...new Set(datos.tareas.map((t) => t.proyecto).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const guardar = async (ev) => {
      ev.preventDefault();
      if (!f.titulo.trim()) return setMsg("Escribe qué hay que hacer.");
      setBusy(true); setMsg("");
      const x = { titulo: f.titulo.trim(), persona_id: f.persona_id || null, vence: f.vence || null, proyecto: f.proyecto.trim(), descripcion: f.descripcion.trim() };
      const r = tarea ? await SB().from("axis_tareas").update(x).eq("id", tarea.id).select("id") : await SB().from("axis_tareas").insert(x).select("id");
      if (r.error || !r.data.length) { setBusy(false); return setMsg(`No se ha podido guardar (${r.error ? fallo(r.error) : "la tarea ya no existe"}). Lo que has escrito sigue aquí.`); }
      alTerminar(x);
    };
    return h("form", { onSubmit: guardar, className: "tr-form" },
      h(Texto, { label: "Qué hay que hacer", value: f.titulo, onChange: pon("titulo"), maxLength: 200, autoFocus: !tarea, required: true, disabled: busy }),
      h("div", { className: "vl-grid tres" },
        h(Lista, { label: "Quién lo hace", value: f.persona_id, vacio: "Sin asignar", opts: datos.personas.map((p) => [p.id, p.nombre]), onChange: pon("persona_id") }),
        h(Texto, { label: reunion ? "Día de la reunión" : "Para cuándo (opcional)", type: "date", value: f.vence, required: reunion, onChange: pon("vence") }),
        h(Texto, { label: "Proyecto (opcional)", value: f.proyecto, maxLength: 80, list: "tr-proyectos", autoComplete: "off", placeholder: "Por ejemplo, Redes", onChange: pon("proyecto") })),
      h("datalist", { id: "tr-proyectos" }, proyectos.map((p) => h("option", { key: p, value: p }))),
      h(Texto, { label: "Detalles (opcional)", largo: true, value: f.descripcion, maxLength: 4000, onChange: pon("descripcion") }),
      reunion && h("p", { className: "vl-gris" }, "Es una reunión de seguimiento: si cambias el día o la persona, cambia también en la ficha del cliente en Valoraciones."),
      msg && h(Nota, { c: "mal" }, msg),
      h("div", { className: "vl-barra" }, h("button", { className: "axis-btn primary", disabled: busy }, busy ? "Guardando…" : tarea ? "Guardar cambios" : "Crear tarea"), h(Btn, { onClick: cancelar }, "Cancelar")));
  }

  function Accesos() {
    const [lista, setLista] = useState(null), [f, setF] = useState({}), [msg, setMsg] = useState(null), [busy, setBusy] = useState("");
    const cargar = async () => { const r = await SB().rpc("tar_estado_accesos"); r.error ? setMsg(["mal", `No se han podido leer los accesos (${fallo(r.error)}).`]) : setLista(r.data); };
    useEffect(() => { cargar(); }, []);
    const guardar = async (p) => {
      const email = String(f[p.persona_id] === void 0 ? p.email : f[p.persona_id]).trim().toLowerCase();
      if (!email && p.email && !window.confirm(`¿Quitar el acceso de ${p.nombre} a las tareas? Sus tareas se conservan.`)) return;
      setBusy(p.persona_id); setMsg(null);
      const r = email ? await SB().from("axis_tareas_acceso").upsert({ persona_id: p.persona_id, email }) : await SB().from("axis_tareas_acceso").delete().eq("persona_id", p.persona_id);
      setBusy("");
      if (r.error) return setMsg(["mal", r.error.code === "23505" ? "Ese email ya lo usa otra persona." : r.error.code === "23514" ? "Ese email no parece válido." : `No se ha podido guardar (${fallo(r.error)}).`]);
      setMsg(["ok", email ? `Guardado: ${p.nombre} entra con ${email}.` : `${p.nombre} ya no tiene acceso.`]);
      setF((x) => { const y = { ...x }; delete y[p.persona_id]; return y; }); cargar();
    };
    return h(Card, { titulo: "Quién puede entrar" },
      h("p", { className: "vl-gris" }, "Pon el email con el que entra cada persona. Así el panel sabe cuáles son sus tareas. Este permiso es solo para las tareas: no deja ver la Caja ni las valoraciones."),
      lista && h("div", null, lista.map((p) => {
        const v = f[p.persona_id] === void 0 ? p.email : f[p.persona_id];
        return h("div", { key: p.persona_id, className: "vl-fila tr-acceso" }, h("b", null, p.nombre),
          h("input", { className: "axis-input", type: "email", value: v, placeholder: "Sin acceso", "aria-label": `Email de ${p.nombre}`, onChange: (e) => setF({ ...f, [p.persona_id]: e.target.value }) }),
          v.trim().toLowerCase() !== p.email ? h(Btn, { tipo: "primary", disabled: busy === p.persona_id, onClick: () => guardar(p) }, v.trim() ? "Guardar" : "Quitar acceso")
            : p.email && (p.tiene_usuario ? h(Chip, { c: "ok" }, "Puede entrar") : h(Chip, { c: "ojo" }, "Falta crear su usuario en Supabase")));
      })),
      msg && h(Nota, { c: msg[0] }, msg[1]));
  }

  // Al terminar una reunión: apuntar la siguiente, que se convierte en otra tarea para la misma persona.
  function Siguiente({ tarea, cerrar, cargar }) {
    const [dia, setDia] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
    const guardar = async (ev) => {
      ev.preventDefault(); setBusy(true);
      const r = await SB().rpc("tar_siguiente_reunion", { p_tarea: tarea.id, p_fecha: dia });
      if (r.error) { setBusy(false); return setMsg(`No se ha podido guardar (${fallo(r.error)}).`); }
      cerrar(); cargar();
    };
    return h("form", { className: "vl-barra tr-siguiente", onSubmit: guardar }, h("label", null, "¿Cuándo es la próxima? ", h("input", { className: "axis-input vl-corto", type: "date", min: hoy(), value: dia, required: true, onChange: (e) => setDia(e.target.value) })),
      h("button", { className: "axis-btn primary", disabled: busy || !dia }, "Apuntar reunión"), msg && h("span", { role: "alert" }, msg));
  }

  /* ---------- pantalla ---------- */
  function Pestana({ caja, tareas: d }) {
    if (!SB()) return h("div", { className: "vl-page" }, h(Nota, { c: "mal" }, "No se ha podido conectar con Supabase. Recarga el panel."));
    if (!d.uid) return caja.estado === "cargando" ? h("div", { className: "vl-page" }, h("p", { className: "vl-gris" }, "Cargando…")) : h(Entrar, { caja, titulo: "Entra para ver tus tareas", texto: "Con tu usuario, el panel sabe cuáles son las tuyas." });
    if (d.st === "cargando") return h("div", { className: "vl-page" }, h("p", { className: "vl-gris" }, "Cargando…"));
    if (d.st === "error") return h("div", { className: "vl-page" }, h(Nota, { c: "mal" }, `No se han podido abrir las tareas (${d.msg}).`), h("div", null, h(Btn, { onClick: d.cargar }, "Reintentar")));
    if (d.st === "no") return h("div", { className: "vl-page" }, h(Nota, { c: "ojo" }, `El usuario ${caja.sesion.user.email} todavía no tiene acceso a las tareas. Pide a un administrador que te añada en Tareas, botón «Accesos».`), h("div", null, h(Btn, { onClick: () => caja.api.salir() }, "Entrar con otro usuario")));
    return h(Tablero, { caja, d });
  }

  function Tablero({ caja, d }) {
    const [quien, setQuien] = useState(d.yo ? "mias" : "todas"); // mias | todas
    const [persona, setPersona] = useState(""), [proyecto, setProyecto] = useState(""), [busca, setBusca] = useState("");
    const [hechas, setHechas] = useState(false);
    const [panel, setPanel] = useState(""); // nueva | accesos | id de la tarea abierta
    const [msg, setMsg] = useState(""), [ultima, setUltima] = useState(null), [creada, setCreada] = useState("");
    const [enCurso, setEnCurso] = useState({}); // id → hecha: se ve al instante, antes de que responda Supabase
    const mias = quien === "mias" && !!d.yo;

    const proyectos = useMemo(() => [...new Set(d.tareas.map((t) => t.proyecto).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [d.tareas]);
    const lista = useMemo(() => {
      const q = clave(busca).split(" ").filter(Boolean);
      return d.tareas.filter((t) => t.hecha === hechas && (!mias || t.persona_id === d.yo) && (mias || !persona || (persona === "nadie" ? !t.persona_id : t.persona_id === persona)) && (!proyecto || t.proyecto === proyecto)
        && (!q.length || q.every((x) => clave(`${t.titulo} ${t.descripcion} ${t.proyecto} ${nombreDe(d.personas, t.persona_id)}`).includes(x))));
    }, [d, hechas, mias, persona, proyecto, busca]);

    // Mis tareas van por fecha; las de todos, por persona. Las hechas, de la última a la primera.
    const grupos = useMemo(() => {
      if (hechas) return lista.length ? [["", "", lista]] : [];
      const orden = [...lista].sort(porFecha), h0 = hoy(), semana = enDias(7);
      const g = mias
        ? [["v", "Vencidas", orden.filter((t) => t.vence && t.vence < h0)], ["h", "Hoy", orden.filter((t) => t.vence === h0)], ["s", "Próximos 7 días", orden.filter((t) => t.vence > h0 && t.vence <= semana)], ["m", "Más adelante", orden.filter((t) => t.vence && t.vence > semana)], ["n", "Sin fecha", orden.filter((t) => !t.vence)]]
        : [["nadie", null, orden.filter((t) => !d.personas.some((p) => p.id === t.persona_id))], ...d.personas.map((p) => [p.id, null, orden.filter((t) => t.persona_id === p.id)])];
      return g.filter((x) => x[2].length);
    }, [lista, hechas, mias, d.personas]);

    const marcar = async (t, hecha) => {
      if (enCurso[t.id] !== void 0) return;
      setMsg(""); setCreada(""); setEnCurso((x) => ({ ...x, [t.id]: hecha }));
      const r = await SB().from("axis_tareas").update({ hecha }).eq("id", t.id).select("id");
      if (r.error || !r.data.length) setMsg(`No se ha podido ${hecha ? "terminar" : "recuperar"} «${t.titulo}» (${r.error ? fallo(r.error) : "ya no existe"}).`);
      else setUltima(hecha ? t : null);
      await d.cargar();
      setEnCurso((x) => { const y = { ...x }; delete y[t.id]; return y; });
    };
    const borrar = async (t) => {
      if (!window.confirm(`¿Borrar la tarea «${t.titulo}»? No se puede deshacer.${t.atleta_id && !t.hecha ? " También se quita la próxima reunión de la ficha del cliente." : ""}`)) return;
      const r = await SB().from("axis_tareas").delete().eq("id", t.id).select("id");
      if (r.error) return setMsg(`No se ha podido borrar (${fallo(r.error)}).`);
      setPanel(""); d.cargar();
    };
    const alCrear = (x) => {
      setPanel(""); setUltima(null); d.cargar();
      // Si con los filtros de ahora no se va a ver, se dice a quién le ha llegado.
      setCreada(x.persona_id === d.yo ? "Tarea creada. Está en tus tareas." : x.persona_id ? `Tarea creada. Ya la tiene ${nombreDe(d.personas, x.persona_id)}.` : "Tarea creada sin asignar. Está en «Todas».");
    };

    const fila = (t) => {
      const marcada = enCurso[t.id] !== void 0 ? enCurso[t.id] : t.hecha, abierta = panel === t.id;
      return h("div", { key: t.id, className: "tr-tarea" + (marcada ? " hecha" : "") },
        h("div", { className: "tr-linea" },
          h("button", { type: "button", role: "checkbox", "aria-checked": marcada, className: "tr-check", "aria-label": `${marcada ? "Volver a pendiente" : "Marcar como hecha"}: ${t.titulo}`, onClick: () => marcar(t, !t.hecha) }, h("i", null, h("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, h("path", { d: "M5 12.5l4.5 4.5L19 7.5" })))),
          h("button", { type: "button", className: "tr-abrir", "aria-expanded": abierta, onClick: () => setPanel(abierta ? "" : t.id) },
            h("b", null, t.titulo), t.descripcion && !abierta && h("small", null, t.descripcion),
            h("span", { className: "tr-datos" }, (hechas ? !mias : false) && h(Persona, { personas: d.personas, id: t.persona_id }), h(Fecha, { t }), t.atleta_id && h(Chip, null, "Reunión de seguimiento"), t.proyecto && h(Chip, null, t.proyecto)))),
        abierta && h("div", { className: "vl-sub" },
          h(Formulario, { key: t.updated_at, datos: d, tarea: t, cancelar: () => setPanel(""), alTerminar: () => { setPanel(""); setMsg(""); d.cargar(); } }),
          h("div", { className: "vl-barra tr-pie" }, h("small", { className: "vl-gris" }, `Creada el ${dmy(t.created_at)}${t.creada_por ? ` por ${t.creada_por}` : ""}`), h("button", { type: "button", className: "vl-quitar", onClick: () => borrar(t) }, "Borrar tarea"))));
    };

    const nMias = d.mias, nTodas = d.tareas.filter((t) => !t.hecha).length;
    const filtrando = !!(busca.trim() || proyecto || !mias && persona);
    return h("div", { className: "vl-page" },
      h("div", { className: "vl-barra" },
        h(Btn, { tipo: "primary", "aria-expanded": panel === "nueva", onClick: () => { setCreada(""); setPanel(panel === "nueva" ? "" : "nueva"); } }, "Nueva tarea"),
        d.yo && h("div", { className: "ct-seg", role: "group", "aria-label": "De quién" }, [["mias", `Mis tareas (${nMias})`], ["todas", `Todas (${nTodas})`]].map(([v, t]) => h("button", { key: v, type: "button", className: quien === v ? "on" : "", "aria-pressed": quien === v, onClick: () => { setQuien(v); setPersona(""); } }, t))),
        h("div", { className: "ct-seg", role: "group", "aria-label": "Estado" }, [[false, "Pendientes"], [true, "Hechas"]].map(([v, t]) => h("button", { key: t, type: "button", className: hechas === v ? "on" : "", "aria-pressed": hechas === v, onClick: () => { setHechas(v); setPanel(""); } }, t))),
        !mias && h("select", { className: "axis-input vl-corto", "aria-label": "Persona", value: persona, onChange: (e) => setPersona(e.target.value) }, h("option", { value: "" }, "Todo el equipo"), d.personas.map((p) => h("option", { key: p.id, value: p.id }, p.nombre)), h("option", { value: "nadie" }, "Sin asignar")),
        proyectos.length > 0 && h("select", { className: "axis-input vl-corto", "aria-label": "Proyecto", value: proyecto, onChange: (e) => setProyecto(e.target.value) }, h("option", { value: "" }, "Todos los proyectos"), proyectos.map((p) => h("option", { key: p, value: p }, p))),
        h("input", { className: "axis-input vl-busca tr-busca", type: "search", placeholder: "Buscar tarea", "aria-label": "Buscar tarea", value: busca, onChange: (e) => setBusca(e.target.value) }),
        h("span", { className: "vl-der" }, d.rol === "admin" && h(Btn, { "aria-expanded": panel === "accesos", onClick: () => setPanel(panel === "accesos" ? "" : "accesos") }, "Accesos"), h(Btn, { title: caja.sesion.user.email, onClick: () => salir(caja) }, "Salir"))),
      (msg || d.aviso) && h(Nota, { c: "mal" }, msg || d.aviso, " ", h(Btn, { onClick: () => { setMsg(""); d.cargar(); } }, "Actualizar")),
      !d.yo && h(Nota, { c: "ojo" }, "Tu usuario no está unido a ninguna persona del equipo, así que ves las tareas de todos. Pon tu email en «Accesos» para tener las tuyas."),
      panel === "accesos" && d.rol === "admin" && h(Accesos),
      panel === "nueva" && h(Card, { titulo: "Nueva tarea" }, h(Formulario, { datos: d, alTerminar: alCrear, cancelar: () => setPanel("") })),
      h("div", { role: "status", className: "tr-estado" },
        creada && h(Nota, { c: "ok" }, creada),
        ultima && h("div", { className: "vl-nota ok" }, h("div", { className: "vl-barra" }, h("span", null, `Hecha: ${ultima.titulo}`), h("button", { type: "button", className: "vl-enlace", onClick: () => marcar({ ...ultima, hecha: true }, false) }, "Deshacer"), h("button", { type: "button", className: "vl-enlace", onClick: () => setUltima(null) }, "Cerrar")),
          ultima.atleta_id && h(Siguiente, { key: ultima.id, tarea: ultima, cargar: d.cargar, cerrar: () => { setCreada("Próxima reunión apuntada. Ya está en las tareas."); setUltima(null); } }))),
      !grupos.length ? h("div", { className: "vl-vacio" }, filtrando ? "Ninguna tarea coincide con lo que buscas." : hechas ? "Todavía no hay tareas hechas." : mias ? "No tienes tareas pendientes." : "No hay tareas pendientes. Pulsa «Nueva tarea» para crear la primera.")
        : grupos.map(([id, titulo, ts]) => h("div", { key: id, className: "tr-grupo" + (id === "v" ? " mal" : "") },
          !hechas && h("h2", null, titulo || h(Persona, { personas: d.personas, id }), h("span", null, ts.length)), h("div", { className: "tr-lista" }, ts.map(fila)))),
      hechas && d.tareas.filter((t) => t.hecha).length >= HECHAS_VISIBLES && h("p", { className: "vl-gris" }, `Se ven las últimas ${HECHAS_VISIBLES} tareas hechas.`));
  }

  window.AxisTareas = { useTareas, Pestana };
})();
