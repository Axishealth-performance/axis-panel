/* Apartado «Valoraciones» del panel (AXIS Adaptive Assessment System).
 *
 * Todo se guarda en Supabase (tablas val_*), con la misma sesión que la Caja pero con su propia
 * lista de accesos (val_acceso): son datos de salud, y quien valora no tiene por qué ver las cuentas.
 *   - val_atletas: a quién se valora (cliente real o caso de prueba).
 *   - val_valoraciones: cada valoración; `datos` es el registro completo y `revision` evita que
 *     dos dispositivos se pisen. Cerrada = solo lectura; al reabrirla queda copia en val_historial.
 *   - val_catalogo: pruebas y reglas con versión (ver valoraciones-motor.js).
 * El PDF del cliente se dibuja en valoraciones-pdf.js.
 * Se carga antes de panel.js, que la usa al pintar.
 */
(function () {
  "use strict";
  const h = React.createElement;
  const { useState, useEffect, useMemo, useRef, useCallback } = React;
  const { U, semText, fresh, rec, sides, rid, errors, isValid } = AxisValMotor;
  const SB = () => window.__cajaSb;
  const ETAPAS = ["Anamnesis", "Postura", "Global Movement", "Decision Engine", "Contrastes", "Analíticos", "Reports"];
  const INFORMES = (servicio) => ["Interno", servicio === "The AXIS Club" ? "Para el Club" : "Para entrenamiento personal", "Para el cliente"];
  const SINTOMAS = ["Sin síntomas", "Con síntomas"];
  const CAMPOS_LISTA = "id, atleta_id, fecha, estado, metodologia, revision, creado_por, actualizado_por, cerrada_por, cerrada_at, updated_at, servicio:datos->profile->>service";
  // Cambios que aún no han llegado a Supabase (id → { datos, revision }): sobreviven a cambiar de apartado.
  const pendientes = new Map();
  window.addEventListener("beforeunload", (e) => { if (pendientes.size) { e.preventDefault(); e.returnValue = ""; } });

  const clave = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim().split(" ").filter(Boolean).sort().join(" ");
  const dmy = (iso) => { const [a, m, d] = String(iso || "").slice(0, 10).split("-"); return d ? `${d}/${m}/${a}` : ""; };
  const cuando = (iso) => iso ? new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const enDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const corto = (email) => String(email || "").split("@")[0];
  const reloj = (s) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  const fallo = (e) => /fetch|network/i.test(e && e.message || "") ? "sin conexión" : (e && e.message) || String(e);
  async function leerTodo(consulta) {
    const filas = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await consulta().range(desde, desde + 999);
      if (error) throw error;
      filas.push(...data);
      if (data.length < 1000) return filas;
    }
  }
  const ejemplo = () => {
    const s = fresh();
    Object.assign(s.profile, { age: "40–49", goals: "Ganar fuerza y entrenar regularmente con confianza.", experience: "Intermedia", activity: "Entrenamiento recreativo", screen: "Revisado por profesional", safety: "Continuar según criterio profesional", safetyNote: "Caso ficticio: revisión simulada, sin restricciones declaradas." });
    s.posture = { "Perfil postural": "Mixed", "Orientación pélvica sagital": "Anterior", "Apoyo aparente": "Predominio derecho", notes: "Orientaciones visuales, sin inferir rangos." };
    s.records["GM-01|Bilateral"] = { ...rec(), status: "Realizado", fields: { "Profundidad": "Paralelo", "Driver inicial": "Movimiento concurrente", "Relación tórax-tibia": "Mayor inclinación del tórax", "Desplazamiento lateral": "Derecha" }, consistency: "Recurrente", symptoms: "Sin síntomas", checkpointState: "Hallazgos registrados", checks: [{ behavior: "Elevación del talón", side: "Izquierda", phase: "Fondo", consistency: "Recurrente" }] };
    return s;
  };

  const salir = (caja) => { if (!pendientes.size || window.confirm("Hay cambios sin guardar en una valoración. Si sales ahora se pierden. ¿Salir?")) { pendientes.clear(); caja.api.salir(); } };

  /* ---------- piezas ---------- */
  const Btn = ({ tipo = "ghost", ...p }) => h("button", { type: "button", ...p, className: `axis-btn ${tipo} ${p.className || ""}` });
  const Card = ({ titulo, extra, children, className = "" }) => h("div", { className: "vl-card " + className }, (titulo || extra) && h("div", { className: "vl-entre" }, titulo && h("h2", null, titulo), extra), children);
  const Chip = ({ c = "", children }) => h("span", { className: "vl-chip " + c }, children);
  const Nota = ({ c = "", children }) => h("div", { className: "vl-nota " + c, role: c === "mal" ? "alert" : void 0 }, children);
  const Texto = ({ label, value, onChange, largo, ...p }) => h("label", { className: "vl-campo" }, h("span", null, label), h(largo ? "textarea" : "input", { className: "axis-input", rows: largo ? 3 : void 0, value: value || "", onChange: (e) => onChange(e.target.value), ...p }));
  const Lista = ({ label, value, opts, onChange, vacio }) => h("label", { className: "vl-campo" }, h("span", null, label), h("select", { className: "axis-input", value: value || "", onChange: (e) => onChange(e.target.value) },
    vacio !== void 0 && h("option", { value: "" }, vacio), opts.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h("option", { key: v, value: v }, t); })));
  // Opciones de un toque (pensado para iPad). Volver a tocar la elegida la quita.
  const Toques = ({ label, value, opts, onChange, nada, tonos }) => h("div", { className: "vl-campo", role: "group", "aria-label": label }, h("span", null, label),
    h("div", { className: "vl-toques" }, opts.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; const on = value === v; return h("button", { key: v, type: "button", "aria-pressed": on, className: (on ? "on " : "") + (tonos && tonos[v] || ""), onClick: () => onChange(on && nada !== void 0 ? nada : v) }, t); })));

  /* ---------- entrada ---------- */
  function Entrar({ caja, titulo = "Entra para ver las valoraciones", texto = "Contienen datos de salud: solo se ven con el usuario de cada profesional." }) {
    const [email, setEmail] = useState(""), [pw, setPw] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
    const enviar = async (ev) => { ev.preventDefault(); setBusy(true); setMsg(""); try { await caja.api.entrar(email, pw); } catch (e) { setMsg(fallo(e)); setBusy(false); } };
    return h("div", { className: "vl-page" }, h(Card, { titulo, className: "vl-login" },
      h("p", { className: "vl-gris" }, texto),
      h("form", { onSubmit: enviar },
        h(Texto, { label: "Email", type: "email", autoComplete: "username", value: email, onChange: setEmail, required: true }),
        h(Texto, { label: "Contraseña", type: "password", autoComplete: "current-password", value: pw, onChange: setPw, required: true }),
        h("button", { className: "axis-btn primary", disabled: busy }, busy ? "Entrando…" : "Entrar")),
      msg && h(Nota, { c: "mal" }, msg)));
  }

  function Pestana({ caja }) {
    const uid = caja.sesion && caja.sesion.user && caja.sesion.user.id;
    const [acceso, setAcceso] = useState({ st: "cargando" }); // cargando | no | error | ok
    const [abierta, setAbierta] = useState(null);
    const [intento, setIntento] = useState(0);
    useEffect(() => {
      if (!uid) { setAcceso({ st: "cargando" }); setAbierta(null); return; }
      let vivo = true;
      setAcceso({ st: "cargando" });
      (async () => {
        try {
          const r = await SB().rpc("val_rol");
          if (r.error) throw r.error;
          if (!r.data) return vivo && setAcceso({ st: "no" });
          const c = await SB().from("val_catalogo").select("version, vigente, datos");
          if (c.error) throw c.error;
          const vig = c.data.find((x) => x.vigente);
          if (!vig) throw new Error("no hay ninguna metodología marcada como vigente");
          if (vivo) setAcceso({ st: "ok", rol: r.data, vigente: vig.version, motores: Object.fromEntries(c.data.map((x) => [x.version, AxisValMotor.crear(x.datos)])) });
        } catch (e) { if (vivo) setAcceso({ st: "error", msg: fallo(e) }); }
      })();
      return () => { vivo = false; };
    }, [uid, intento]);
    if (!SB()) return h("div", { className: "vl-page" }, h(Nota, { c: "mal" }, "No se ha podido conectar con Supabase. Recarga el panel."));
    if (!uid) return caja.estado === "cargando" ? h("div", { className: "vl-page" }, h("p", { className: "vl-gris" }, "Cargando…")) : h(Entrar, { caja });
    if (acceso.st === "cargando") return h("div", { className: "vl-page" }, h("p", { className: "vl-gris" }, "Cargando…"));
    if (acceso.st === "error") return h("div", { className: "vl-page" }, h(Nota, { c: "mal" }, `No se han podido abrir las valoraciones (${acceso.msg}).`), h("div", null, h(Btn, { onClick: () => setIntento((n) => n + 1) }, "Reintentar")));
    if (acceso.st === "no") return h("div", { className: "vl-page" }, h(Nota, { c: "ojo" }, `El usuario ${caja.sesion.user.email} no tiene acceso a las valoraciones. Pide a un administrador que te lo dé.`), h("div", null, h(Btn, { onClick: () => caja.api.salir() }, "Entrar con otro usuario")));
    return abierta ? h(Editor, { key: abierta, id: abierta, acceso, volver: () => setAbierta(null) }) : h(Listado, { caja, acceso, abrir: setAbierta, recargar: () => setIntento((n) => n + 1) });
  }

  /* ---------- listado ---------- */
  function Listado({ caja, acceso, abrir, recargar }) {
    const [datos, setDatos] = useState(null); // { atletas, vals }
    const [msg, setMsg] = useState("");
    const [busca, setBusca] = useState(""), [estado, setEstado] = useState(""), [prueba, setPrueba] = useState(false);
    const [panel, setPanel] = useState(""); // nueva | accesos | biblioteca | id de la persona cuyo seguimiento se edita
    const esAdmin = acceso.rol === "admin";
    const cargar = useCallback(async () => {
      try {
        const [atletas, vals] = await Promise.all([
          leerTodo(() => SB().from("val_atletas").select("*").order("nombre").order("id")),
          leerTodo(() => SB().from("val_valoraciones").select(CAMPOS_LISTA).order("fecha", { ascending: false }).order("created_at", { ascending: false }).order("id"))
        ]);
        setDatos({ atletas, vals }); setMsg("");
      } catch (e) { setMsg(`No se han podido leer las valoraciones (${fallo(e)}).`); }
    }, []);
    useEffect(() => { cargar(); }, [cargar]);

    const grupos = useMemo(() => {
      if (!datos) return [];
      const q = clave(busca).split(" ").filter(Boolean);
      return datos.atletas.filter((a) => a.ficticio === prueba && q.every((t) => a.nombre_norm.includes(t)))
        .map((a) => ({ a, vals: datos.vals.filter((v) => v.atleta_id === a.id && (!estado || v.estado === estado)) }))
        .filter((g) => g.vals.length).sort((x, y) => y.vals[0].fecha.localeCompare(x.vals[0].fecha) || x.a.nombre.localeCompare(y.a.nombre));
    }, [datos, busca, estado, prueba]);

    const eliminar = async (a, v) => {
      const ultima = datos.vals.filter((x) => x.atleta_id === a.id).length === 1;
      if (!window.confirm(`¿Eliminar para siempre la valoración de ${a.nombre} del ${dmy(v.fecha)}? No se puede deshacer.`)) return;
      const r = ultima ? await SB().from("val_atletas").delete().eq("id", a.id).select("id") : await SB().from("val_valoraciones").delete().eq("id", v.id).select("id");
      if (r.error || !r.data.length) return setMsg(`No se ha podido eliminar (${r.error ? fallo(r.error) : "sin permiso o ya no existe"}).`);
      pendientes.delete(v.id);
      cargar();
    };
    const copia = async () => {
      try {
        const t = {};
        for (const [tabla, orden] of [["val_atletas", "id"], ["val_valoraciones", "id"], ["val_historial", "id"], ["val_catalogo", "version"]]) t[tabla] = await leerTodo(() => SB().from(tabla).select("*").order(orden));
        descargar(`valoraciones-axis-${hoy()}.json`, JSON.stringify(t, null, 1), "application/json");
      } catch (e) { setMsg(`No se ha podido descargar la copia (${fallo(e)}).`); }
    };
    const guardarSeguimiento = (a) => { setDatos((d) => ({ ...d, atletas: d.atletas.map((x) => x.id === a.id ? a : x) })); setPanel(""); };
    const nReales = datos ? datos.vals.filter((v) => { const a = datos.atletas.find((x) => x.id === v.atleta_id); return a && a.ficticio === prueba; }).length : 0;
    return h("div", { className: "vl-page" },
      h("div", { className: "vl-barra" },
        h(Btn, { tipo: "primary", onClick: () => setPanel(panel === "nueva" ? "" : "nueva"), "aria-expanded": panel === "nueva" }, "Nueva valoración"),
        h("input", { className: "axis-input vl-busca", type: "search", placeholder: "Buscar por nombre", "aria-label": "Buscar por nombre", value: busca, onChange: (e) => setBusca(e.target.value) }),
        h("div", { className: "ct-seg", role: "group", "aria-label": "Tipo" }, [[false, "Clientes"], [true, "Casos de prueba"]].map(([v, t]) => h("button", { key: t, type: "button", className: prueba === v ? "on" : "", "aria-pressed": prueba === v, onClick: () => setPrueba(v) }, t))),
        h("select", { className: "axis-input vl-corto", "aria-label": "Estado", value: estado, onChange: (e) => setEstado(e.target.value) }, h("option", { value: "" }, "Todas"), h("option", { value: "borrador" }, "Borradores"), h("option", { value: "cerrada" }, "Cerradas")),
        h("span", { className: "vl-der" },
          h(Btn, { onClick: () => setPanel(panel === "biblioteca" ? "" : "biblioteca"), "aria-expanded": panel === "biblioteca" }, "Lista de pruebas"),
          esAdmin && h(Btn, { onClick: () => setPanel(panel === "accesos" ? "" : "accesos"), "aria-expanded": panel === "accesos" }, "Accesos"),
          esAdmin && h(Btn, { onClick: copia, title: "Archivo con todas las valoraciones. Guárdalo en un sitio seguro: lleva datos de salud." }, "Descargar copia"),
          h(Btn, { onClick: () => salir(caja), title: caja.sesion.user.email }, "Salir"))),
      msg && h(Nota, { c: "mal" }, msg, " ", h(Btn, { onClick: cargar }, "Reintentar")),
      panel === "nueva" && h(Nueva, { acceso, prueba, atletas: datos ? datos.atletas : [], abrir }),
      panel === "accesos" && esAdmin && h(Accesos, { yo: caja.sesion.user.email }),
      panel === "biblioteca" && h(Biblioteca, { acceso, esAdmin, recargar }),
      !datos ? !msg && h("p", { className: "vl-gris" }, "Cargando…")
        : !grupos.length ? h("div", { className: "vl-vacio" }, nReales ? "Ninguna valoración coincide con la búsqueda." : prueba ? "Todavía no hay casos de prueba. Crea uno para practicar." : "Todavía no hay valoraciones de clientes. Pulsa «Nueva valoración» para empezar.")
          : h("div", { className: "vl-lista" }, grupos.map(({ a, vals }) => h("div", { key: a.id, className: "vl-atleta" },
            h("div", { className: "vl-nombre" }, a.nombre, a.ficticio && h(Chip, { c: "ojo" }, "Caso de prueba"),
              h("span", { className: "vl-seg" }, h("small", null, a.proxima_reunion ? `Próxima reunión: ${dmy(a.proxima_reunion)}${a.referente ? `, con ${a.referente}` : ""}` : a.referente ? `Lo lleva ${a.referente}` : ""), h("button", { type: "button", className: "vl-enlace", "aria-expanded": panel === a.id, onClick: () => setPanel(panel === a.id ? "" : a.id) }, "Seguimiento"))),
            panel === a.id && h("div", { className: "vl-sub" }, h(Seguimiento, { atleta: a, alGuardar: guardarSeguimiento })),
            vals.map((v) => h("div", { key: v.id, className: "vl-fila" },
              h("button", { type: "button", className: "vl-abrir", onClick: () => abrir(v.id) },
                h("b", null, dmy(v.fecha)), h("span", null, v.servicio || ""),
                h(Chip, { c: v.estado === "cerrada" ? "ok" : "" }, v.estado === "cerrada" ? "Cerrada" : "Borrador"),
                pendientes.has(v.id) && h(Chip, { c: "ojo" }, "Cambios sin guardar"),
                h("small", null, `${v.estado === "cerrada" ? "Cerrada por" : "Editada por"} ${corto(v.estado === "cerrada" ? v.cerrada_por : v.actualizado_por)} · ${cuando(v.updated_at)}`)),
              esAdmin && h("button", { type: "button", className: "vl-quitar", "aria-label": `Eliminar la valoración de ${a.nombre} del ${dmy(v.fecha)}`, onClick: () => eliminar(a, v) }, "Eliminar")))))));
  }

  function Nueva({ acceso, prueba, atletas, abrir }) {
    const [tipo, setTipo] = useState(prueba ? "prueba" : "cliente");
    const [nombre, setNombre] = useState(""), [elegido, setElegido] = useState(null);
    const [fecha, setFecha] = useState(hoy()), [servicio, setServicio] = useState("The AXIS Club"), [demo, setDemo] = useState(false);
    const [clientes, setClientes] = useState([]), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
    useEffect(() => { let vivo = true; (async () => { const r = await SB().rpc("val_clientes"); if (vivo) r.error ? setMsg(`No se ha podido leer la lista de clientes (${fallo(r.error)}). Puedes escribir el nombre a mano.`) : setClientes(r.data); })(); return () => { vivo = false; }; }, []);
    const ficticio = tipo === "prueba", k = clave(nombre);
    // Clientes del panel y personas ya valoradas (aunque todavía no estén en el panel), sin repetir.
    const candidatos = useMemo(() => {
      const m = new Map();
      if (!ficticio) for (const c of clientes) m.set(clave(c.nombre), { nombre: c.nombre, cliente_id: c.id });
      for (const a of atletas) if (a.ficticio === ficticio) m.set(a.nombre_norm, { nombre: a.nombre, cliente_id: a.cliente_id, atleta: a });
      return m;
    }, [clientes, atletas, ficticio]);
    const opciones = k && !elegido ? [...candidatos].filter(([c]) => k.split(" ").every((t) => c.includes(t))).slice(0, 8).map(([, v]) => v) : [];
    const exacto = candidatos.get(k);
    const crear = async (ev) => {
      ev.preventDefault();
      if (!k) return setMsg("Escribe el nombre.");
      setBusy(true); setMsg("");
      try {
        const x = elegido || exacto || { nombre: nombre.trim(), cliente_id: null };
        const buscar = () => SB().from("val_atletas").select("id").eq("nombre_norm", clave(x.nombre)).eq("ficticio", ficticio).maybeSingle();
        let r = await buscar();
        if (r.error) throw r.error;
        if (!r.data) {
          r = await SB().from("val_atletas").insert({ nombre: x.nombre, nombre_norm: clave(x.nombre), ficticio, cliente_id: ficticio ? null : x.cliente_id }).select("id").single();
          if (r.error && r.error.code === "23505") r = await buscar(); // lo acaba de crear otra persona
          if (r.error) throw r.error;
        }
        const datos = ficticio && demo ? ejemplo() : fresh();
        datos.profile.service = servicio;
        const v = await SB().from("val_valoraciones").insert({ atleta_id: r.data.id, fecha, metodologia: acceso.vigente, datos }).select("id").single();
        if (v.error) throw v.error;
        abrir(v.data.id);
      } catch (e) { setMsg(`No se ha podido crear (${fallo(e)}).`); setBusy(false); }
    };
    return h(Card, { titulo: "Nueva valoración" }, h("form", { onSubmit: crear },
      h(Toques, { label: "Para", value: tipo, opts: [["cliente", "Un cliente"], ["prueba", "Un caso de prueba"]], onChange: (v) => { setTipo(v); setElegido(null); } }),
      h("div", { className: "vl-grid" },
        h("div", { className: "vl-campo" }, h(Texto, { label: ficticio ? "Nombre inventado" : "Cliente", value: nombre, onChange: (v) => { setNombre(v); setElegido(null); }, autoComplete: "off", placeholder: ficticio ? "Por ejemplo, Caso 1" : "Escribe para buscar" }),
          opciones.length > 0 && !(opciones.length === 1 && exacto) && h("div", { className: "vl-opciones" }, opciones.map((o) => h("button", { key: o.nombre, type: "button", onClick: () => { setElegido(o); setNombre(o.nombre); } }, o.nombre, o.atleta && h("small", null, "ya tiene valoraciones")))),
          !ficticio && k && !elegido && !exacto && h("small", { className: "vl-gris" }, "Si no está en la lista, se añade como persona nueva con el nombre que has escrito.")),
        h(Texto, { label: "Fecha", type: "date", value: fecha, max: hoy(), onChange: setFecha, required: true }),
        h(Toques, { label: "Servicio", value: servicio, opts: ["The AXIS Club", "Entrenamiento 1:1"], onChange: setServicio })),
      ficticio && h("label", { className: "vl-check" }, h("input", { type: "checkbox", checked: demo, onChange: (e) => setDemo(e.target.checked) }), "Rellenar con el ejemplo de Marc"),
      h("div", null, h("button", { className: "axis-btn primary", disabled: busy || !k || !fecha }, busy ? "Creando…" : "Empezar")),
      msg && h(Nota, { c: "mal" }, msg)));
  }

  // Quién lleva a la persona y sus reuniones: van con ella, no con la valoración, y se cambian aunque esté cerrada.
  // Al guardar la próxima reunión, la base de datos crea (o cambia) la tarea de quien la tiene que hacer.
  function Seguimiento({ atleta, alGuardar }) {
    const de = (a) => ({ referente_id: a.referente_id || "", ultima_reunion: a.ultima_reunion || "", proxima_reunion: a.proxima_reunion || "" });
    const [f, setF] = useState(de(atleta)), [personas, setPersonas] = useState([]);
    const [msg, setMsg] = useState(null), [busy, setBusy] = useState(false);
    useEffect(() => { let vivo = true; (async () => { const r = await SB().rpc("axis_personas"); if (vivo) r.error ? setMsg(["mal", `No se ha podido leer el equipo (${fallo(r.error)}).`]) : setPersonas(r.data); })(); return () => { vivo = false; }; }, []);
    const pon = (k) => (v) => { setF({ ...f, [k]: v }); setMsg(null); };
    const nombre = (personas.find((p) => p.id === f.referente_id) || {}).nombre || "";
    const guardar = async (ev) => {
      ev.preventDefault(); setMsg(null);
      if (f.proxima_reunion && !f.referente_id) return setMsg(["mal", "Elige quién hace la reunión: a esa persona le llegará la tarea."]);
      setBusy(true);
      const x = { referente_id: f.referente_id || null, ultima_reunion: f.ultima_reunion || null, proxima_reunion: f.proxima_reunion || null };
      const r = await SB().from("val_atletas").update(x).eq("id", atleta.id).select("id").maybeSingle();
      setBusy(false);
      if (r.error || !r.data) return setMsg(["mal", `No se ha podido guardar (${r.error ? fallo(r.error) : "ya no existe o no tienes acceso"}).`]);
      setMsg(["ok", x.proxima_reunion && !atleta.ficticio ? `Guardado. ${nombre} la tiene en sus tareas.` : "Guardado."]); alGuardar({ ...atleta, ...x, referente: nombre });
    };
    return h("form", { onSubmit: guardar }, h("div", { className: "vl-grid tres" },
      h(Lista, { label: "Quién lleva el seguimiento", value: f.referente_id, vacio: "Sin asignar", opts: personas.map((p) => [p.id, p.nombre]), onChange: pon("referente_id") }),
      h(Texto, { label: "Última reunión", type: "date", value: f.ultima_reunion, max: hoy(), onChange: pon("ultima_reunion") }),
      h(Texto, { label: "Próxima reunión", type: "date", value: f.proxima_reunion, onChange: pon("proxima_reunion") })),
      h("p", { className: "vl-gris" }, atleta.ficticio ? "Es un caso de prueba: no se crea ninguna tarea." : f.proxima_reunion && nombre ? `${nombre} tendrá la tarea «Reunión con ${atleta.nombre}» para el ${dmy(f.proxima_reunion)}.` : "Si pones una próxima reunión, se crea sola la tarea para quien lleva el seguimiento."),
      h("div", { className: "vl-barra" }, h("button", { className: "axis-btn primary", disabled: busy }, busy ? "Guardando…" : "Guardar seguimiento"), msg && h("span", { role: "status" }, h(Chip, { c: msg[0] }, msg[1]))));
  }

  // Lista de pruebas. Cambiarla crea una versión nueva de la metodología: las valoraciones ya hechas no cambian.
  function Biblioteca({ acceso, esAdmin, recargar }) {
    const M = acceso.motores[acceso.vigente], fijos = new Set(M.RULES.flatMap((x) => x.a));
    const [comunes, setComunes] = useState(M.G.filter((g) => g.core).map((g) => g.id)), [lista, setLista] = useState(M.A);
    const [nuevo, setNuevo] = useState({ family: M.A[0].family, name: "" }), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
    const familias = [...new Set(M.A.map((x) => x.family))];
    const cambiada = JSON.stringify(lista) !== JSON.stringify(M.A) || M.G.some((g) => !!g.core !== comunes.includes(g.id));
    const anadir = (ev) => { ev.preventDefault(); const name = nuevo.name.trim(); if (!name) return; if (lista.some((x) => clave(x.name) === clave(name))) return setMsg("Ese analítico ya está en la lista."); setMsg(""); setLista([...lista, { family: nuevo.family, name }]); setNuevo({ ...nuevo, name: "" }); };
    const guardar = async () => {
      if (!window.confirm("¿Guardar la lista? Se usará en las valoraciones nuevas. Las que ya están empezadas siguen con la suya.")) return;
      setBusy(true); setMsg("");
      const r = await SB().rpc("val_guardar_biblioteca", { p_base: acceso.vigente, p_comunes: comunes, p_analiticos: lista });
      if (r.error) { setBusy(false); return setMsg(`No se ha podido guardar (${fallo(r.error)}).`); }
      recargar();
    };
    return h(Card, { titulo: "Lista de pruebas", extra: h(Chip, null, `Metodología ${acceso.vigente}`) },
      h("p", { className: "vl-gris" }, esAdmin ? "Marca qué globales se hacen siempre y añade o quita analíticos. Las valoraciones ya empezadas no cambian." : "Solo un administrador puede cambiarla."),
      h("h3", null, `Globales (${comunes.length} comunes)`),
      h("div", { className: "vl-lista-g" }, M.G.map((g) => h("details", { key: g.id }, h("summary", null, h("b", null, g.name), g.cliente && h("span", null, g.cliente),
        h("label", { className: "vl-check", onClick: (e) => e.stopPropagation() }, h("input", { type: "checkbox", disabled: !esAdmin, checked: comunes.includes(g.id), onChange: (e) => setComunes(e.target.checked ? [...comunes, g.id] : comunes.filter((x) => x !== g.id)) }), "Común")),
        h("p", null, `«${g.cue}»`), h("p", { className: "vl-gris" }, g.setup), h("p", { className: "vl-gris" }, "Se puede marcar: " + g.checks.join(", ") + ".")))),
      h("h3", null, `Analíticos (${lista.length})`),
      h("div", { className: "vl-biblio" }, familias.map((f) => h("div", { key: f }, h("b", null, f), lista.filter((x) => x.family === f).map((x) => h("div", { key: x.name, className: "vl-entre vl-item" }, h("span", null, x.name),
        esAdmin && !fijos.has(x.name) && h("button", { type: "button", className: "vl-quitar", "aria-label": `Quitar ${x.name}`, onClick: () => setLista(lista.filter((y) => y !== x)) }, "Quitar"), esAdmin && fijos.has(x.name) && h("small", { title: "Una regla lo propone, por eso no se puede quitar" }, "En uso")))))),
      esAdmin && h("form", { className: "vl-barra", onSubmit: anadir },
        h("select", { className: "axis-input vl-corto", "aria-label": "Región", value: nuevo.family, onChange: (e) => setNuevo({ ...nuevo, family: e.target.value }) }, familias.map((f) => h("option", { key: f }, f))),
        h("input", { className: "axis-input vl-busca", "aria-label": "Nombre del analítico", placeholder: "Nombre del analítico nuevo", value: nuevo.name, onChange: (e) => setNuevo({ ...nuevo, name: e.target.value }) }),
        h("button", { className: "axis-btn ghost", disabled: !nuevo.name.trim() }, "Añadir")),
      M.POSTURA.length > 0 && h(React.Fragment, null, h("div", { className: "vl-entre" }, h("h3", null, "Qué mirar según la postura"), M.propuesta && h(Chip, { c: "ojo" }, "Propuesta, pendiente de Marc")),
        h("div", { className: "vl-lista" }, M.POSTURA.map((z) => h("div", { key: z.key, className: "vl-sub" }, h("b", null, z.title), h("p", null, z.pregunta),
          h("p", { className: "vl-gris" }, "Sale con: " + M.P.flatMap((f) => f.opts.map((o) => `${f.label}: ${o}`)).filter((x) => z.match.test(x)).join(" · ")), h("p", { className: "vl-gris" }, "Mirar en: " + z.g.map((id) => M.prueba(id).name).join(", ")))))),
      msg && h(Nota, { c: "mal" }, msg),
      esAdmin && cambiada && h("div", { className: "vl-barra" }, h(Btn, { tipo: "primary", disabled: busy || !comunes.length, onClick: guardar }, busy ? "Guardando…" : "Guardar la lista"), h(Btn, { onClick: () => { setLista(M.A); setComunes(M.G.filter((g) => g.core).map((g) => g.id)); setMsg(""); } }, "Descartar cambios"), !comunes.length && h("span", { className: "vl-gris" }, "Tiene que haber al menos una común.")));
  }

  function Accesos({ yo }) {
    const [lista, setLista] = useState(null), [f, setF] = useState({ nombre: "", email: "", rol: "coach" }), [msg, setMsg] = useState("");
    const cargar = async () => { const r = await SB().rpc("val_estado_accesos"); r.error ? setMsg(`No se han podido leer los accesos (${fallo(r.error)}).`) : setLista(r.data); };
    useEffect(() => { cargar(); }, []);
    const hacer = async (p, bien) => { const r = await p; if (r.error) return setMsg(`No se ha podido guardar (${fallo(r.error)}).`); setMsg(""); if (bien) bien(); cargar(); };
    const dar = (ev) => { ev.preventDefault(); hacer(SB().from("val_acceso").upsert({ email: f.email.trim().toLowerCase(), nombre: f.nombre.trim(), rol: f.rol }), () => setF({ nombre: "", email: "", rol: "coach" })); };
    return h(Card, { titulo: "Quién puede entrar" },
      h("p", { className: "vl-gris" }, "Este permiso es solo para las valoraciones: no da acceso a la Caja. Tú entras por ser administrador de la Caja. Quien entra ve y edita todas las valoraciones; solo un administrador puede eliminarlas."),
      lista && (lista.length ? h("div", { className: "vl-lista" }, lista.map((a) => h("div", { key: a.email, className: "vl-fila vl-acceso" },
        h("b", null, a.nombre || corto(a.email)), h("span", null, a.email), h(Chip, { c: "ok" }, a.rol === "admin" ? "Administrador" : "Profesional"),
        !a.tiene_usuario && h(Chip, { c: "ojo" }, "Falta crear su usuario en Supabase"),
        a.email !== String(yo).toLowerCase() && h("button", { type: "button", className: "vl-quitar", onClick: () => window.confirm(`¿Quitar el acceso a ${a.nombre || a.email}?`) && hacer(SB().from("val_acceso").delete().eq("email", a.email)) }, "Quitar")))) : h("p", null, "Nadie más tiene acceso todavía.")),
      h("form", { onSubmit: dar }, h("div", { className: "vl-grid tres" },
        h(Texto, { label: "Nombre", value: f.nombre, onChange: (v) => setF({ ...f, nombre: v }), required: true }),
        h(Texto, { label: "Email con el que entra", type: "email", value: f.email, onChange: (v) => setF({ ...f, email: v }), required: true }),
        h(Lista, { label: "Permiso", value: f.rol, opts: [["coach", "Profesional"], ["admin", "Administrador"]], onChange: (v) => setF({ ...f, rol: v }) })),
        h("div", null, h("button", { className: "axis-btn primary" }, "Dar acceso"))),
      msg && h(Nota, { c: "mal" }, msg));
  }

  /* ---------- editor ---------- */
  function Editor({ id, acceso, volver }) {
    const [fila, setFila] = useState(null), [atleta, setAtleta] = useState(null), [s, setS] = useState(null);
    const [msg, setMsg] = useState(""), [guardado, setGuardado] = useState({ st: "ok" }); // ok | pendiente | guardando | error | conflicto
    const [etapa, setEtapaRaw] = useState(0), [sel, setSel] = useState({ id: "", side: "Bilateral" });
    const [inicio, setInicio] = useState(0), [, latido] = useState(0); // cronómetro: hora de arranque
    const ref = useRef({ s: null, fila: null, sucio: false, guardando: null, t: 0, vivo: true, inicio: 0 }).current;
    ref.inicio = inicio;
    const segundos = () => (ref.s ? ref.s.elapsed || 0 : 0) + (ref.inicio ? Math.floor((Date.now() - ref.inicio) / 1000) : 0);

    const poner = (v, x) => { ref.fila = v; ref.s = x; setFila(v); setS(x); };
    const cargar = useCallback(async (descartar) => {
      setMsg("");
      try {
        const r = await SB().from("val_valoraciones").select("*, atleta:val_atletas(*)").eq("id", id).maybeSingle();
        if (r.error) throw r.error;
        if (!r.data) throw new Error("ya no existe o no tienes acceso");
        const { atleta: a, datos, ...v } = r.data;
        if (!acceso.motores[v.metodologia]) throw new Error(`falta la metodología ${v.metodologia}`);
        const p = !descartar && pendientes.get(id);
        if (!ref.vivo) return;
        if (descartar) pendientes.delete(id);
        ref.sucio = !!p;
        setAtleta(a);
        poner(p ? { ...v, revision: p.revision } : v, { ...fresh(), ...(p ? p.datos : datos) });
        setSel((x) => { if (x.id) return x; const g = acceso.motores[v.metodologia].G[0]; return { id: g.id, side: sides(g)[0] }; });
        setGuardado({ st: p ? "pendiente" : "ok", at: v.updated_at });
        if (p) guardar();
      } catch (e) { if (ref.vivo) setMsg(`No se ha podido abrir la valoración (${fallo(e)}).`); }
    }, [id]);

    // Guarda si hay cambios. extra: { estado } para cerrar o reabrir. Devuelve true si todo está en Supabase.
    const guardar = async (extra) => {
      clearTimeout(ref.t);
      while (ref.guardando) await ref.guardando;
      if (!ref.sucio && !extra) return true;
      if (ref.conflicto) return false;
      const pinta = (g) => { if (ref.vivo) setGuardado(g); };
      const datos = ref.s, rev = ref.fila.revision;
      ref.sucio = false;
      pinta({ st: "guardando" });
      const tarea = (async () => {
        const r = await SB().from("val_valoraciones").update({ datos, ...(extra || {}) }).eq("id", id).eq("revision", rev).select("revision, estado, updated_at, cerrada_por, cerrada_at, actualizado_por").maybeSingle();
        if (r.error) throw r.error;
        return r.data;
      })();
      ref.guardando = tarea.catch(() => {}).then(() => { ref.guardando = null; });
      try {
        const d = await tarea;
        await ref.guardando;
        if (!d) { ref.sucio = true; ref.conflicto = true; pendientes.set(id, { datos: ref.s, revision: rev }); pinta({ st: "conflicto" }); return false; }
        ref.fila = { ...ref.fila, ...d };
        if (ref.sucio) pendientes.set(id, { datos: ref.s, revision: d.revision }); else pendientes.delete(id);
        if (ref.vivo) setFila(ref.fila);
        pinta({ st: ref.sucio ? "pendiente" : "ok", at: d.updated_at });
        if (ref.sucio && !ref.vivo) return guardar();
        return true;
      } catch (e) {
        await ref.guardando;
        ref.sucio = true;
        pendientes.set(id, { datos: ref.s, revision: rev });
        pinta({ st: "error", msg: fallo(e) });
        clearTimeout(ref.t);
        if (ref.vivo) ref.t = setTimeout(() => guardar(), 6000);
        return false;
      }
    };
    const marcar = (n) => {
      ref.s = n; ref.sucio = true; setS(n);
      pendientes.set(id, { datos: n, revision: ref.fila.revision });
      if (ref.conflicto) return;
      setGuardado((g) => g.st === "error" ? g : { st: "pendiente" });
      clearTimeout(ref.t); ref.t = setTimeout(() => guardar(), 1200);
    };
    // Cualquier cambio en el registro deja la decisión profesional otra vez pendiente (como en la V1.0).
    const mut = (fn, esValidacion) => { const n = structuredClone(ref.s); fn(n); if (!esValidacion) n.validation.decision = "Pendiente"; marcar(n); };
    const parar = () => { if (!ref.inicio) return; const n = { ...ref.s, elapsed: segundos() }; ref.inicio = 0; setInicio(0); marcar(n); };

    useEffect(() => {
      ref.vivo = true;
      cargar();
      const alOcultar = () => { if (document.visibilityState === "hidden") guardar(); };
      document.addEventListener("visibilitychange", alOcultar);
      return () => {
        document.removeEventListener("visibilitychange", alOcultar);
        if (ref.inicio && ref.s) { ref.s = { ...ref.s, elapsed: segundos() }; ref.inicio = 0; ref.sucio = true; pendientes.set(id, { datos: ref.s, revision: ref.fila.revision }); }
        ref.vivo = false;
        if (ref.s) guardar();
      };
    }, []);
    useEffect(() => { if (!inicio) return; const t = setInterval(() => latido((n) => n + 1), 1000); return () => clearInterval(t); }, [inicio]);

    if (!s) return h("div", { className: "vl-page" }, h("div", null, h(Btn, { onClick: volver }, "← Valoraciones")), msg ? h(Nota, { c: "mal" }, msg, " ", h(Btn, { onClick: () => cargar() }, "Reintentar")) : h("p", { className: "vl-gris" }, "Cargando…"));

    const M = acceso.motores[fila.metodologia], cerrada = fila.estado === "cerrada";
    const info = { nombre: atleta.nombre, ficticio: atleta.ficticio, fecha: dmy(fila.fecha), referente: atleta.referente || "", ultima: dmy(atleta.ultima_reunion), proxima: dmy(atleta.proxima_reunion) };
    const setEtapa = (i) => { setEtapaRaw(i); window.scrollTo(0, 0); };
    const cambiarEstado = async (estado) => {
      if (estado === "borrador") {
        if (!window.confirm("¿Reabrir la valoración para corregirla? La versión cerrada se conserva y habrá que volver a validarla.")) return;
        ref.s = { ...ref.s, validation: { ...ref.s.validation, decision: "Pendiente" } }; setS(ref.s);
      } else { parar(); clearTimeout(ref.t); }
      await guardar({ estado });
    };
    const G = { ok: ["ok", guardado.at ? `Guardado ${cuando(guardado.at).slice(-5)}` : "Guardado"], pendiente: ["", "Guardando…"], guardando: ["", "Guardando…"], error: ["mal", "Sin guardar"], conflicto: ["mal", "Sin guardar"] }[guardado.st];
    const vista = { s, mut, M, info, cerrada, setEtapa, sel, setSel, segundos, fila, acceso, cambiarEstado, guardado, atleta, setAtleta };
    return h("div", { className: "vl-page" },
      h("div", { className: "vl-cab" },
        h(Btn, { onClick: volver }, "← Valoraciones"),
        h("div", { className: "vl-quien" }, h("b", null, atleta.nombre), h("span", null, `${dmy(fila.fecha)} · ${s.profile.service} · metodología ${fila.metodologia}`)),
        atleta.ficticio && h(Chip, { c: "ojo" }, "Caso de prueba"),
        h(Chip, { c: cerrada ? "ok" : "" }, cerrada ? "Cerrada" : "Borrador"),
        h("span", { className: "vl-der" },
          h("span", { role: "status" }, h(Chip, { c: G[0] }, G[1])),
          !cerrada && h("span", { className: "vl-reloj" }, reloj(segundos())),
          !cerrada && h(Btn, { onClick: () => inicio ? parar() : setInicio(Date.now()) }, inicio ? "Pausar" : "Iniciar tiempo"))),
      guardado.st === "error" && h(Nota, { c: "mal" }, `No se han podido guardar los últimos cambios (${guardado.msg}). Se sigue intentando: no cierres ni recargues esta página.`),
      guardado.st === "conflicto" && h(Nota, { c: "mal" }, "Esta valoración se ha cambiado desde otro dispositivo o ya no tienes acceso, y tus últimos cambios no se han guardado.",
        h("div", { className: "vl-barra" }, h(Btn, { onClick: () => { ref.conflicto = false; cargar(true); } }, "Cargar la versión guardada"),
          h(Btn, { onClick: async () => {
            if (!window.confirm("¿Guardar tu versión encima de la otra? Los cambios del otro dispositivo se pierden.")) return;
            const r = await SB().from("val_valoraciones").select("revision, estado").eq("id", id).maybeSingle();
            if (r.error || !r.data) return window.alert("No se ha podido comprobar la versión guardada. Revisa la conexión y tu acceso.");
            if (r.data.estado === "cerrada") return window.alert("La otra versión ya está cerrada. Cárgala y reábrela si hay que corregirla.");
            ref.fila = { ...ref.fila, revision: r.data.revision }; ref.conflicto = false; ref.sucio = true; guardar();
          } }, "Guardar la mía encima"))),
      cerrada && h(Nota, { c: "ok" }, `Cerrada por ${corto(fila.cerrada_por)} el ${cuando(fila.cerrada_at)}. No se puede modificar sin reabrirla.`, h("div", null, h(Btn, { onClick: () => cambiarEstado("borrador") }, "Reabrir para corregir"))),
      h("nav", { className: "vl-etapas", "aria-label": "Partes de la valoración" }, ETAPAS.map((t, i) => h("button", { key: t, type: "button", className: etapa === i ? "on" : "", "aria-current": etapa === i ? "step" : void 0, onClick: () => setEtapa(i) }, h("i", null, i + 1), t))),
      h([Anamnesis, Postura, Globales, Motor, Contrastes, Analiticos, Informes][etapa], vista),
      h("div", { className: "vl-pie" }, etapa ? h(Btn, { onClick: () => setEtapa(etapa - 1) }, "← " + ETAPAS[etapa - 1]) : h("span"), etapa < 6 && h(Btn, { tipo: "primary", onClick: () => setEtapa(etapa + 1) }, ETAPAS[etapa + 1] + " →")));
  }
  // En una valoración cerrada los campos se ven pero no se tocan.
  const Bloque = ({ cerrada, children }) => h("fieldset", { className: "vl-bloque", disabled: cerrada }, children);
  const Seguridad = ({ s, M }) => M.safetyHold(s) ? h(Nota, { c: "mal" }, "Seguridad pendiente o síntomas registrados. Revísalo profesionalmente antes de hacer más pruebas.") : h(Nota, { c: "ok" }, "Revisión de seguridad registrada. Revalorar si aparecen síntomas.");

  function Anamnesis({ s, mut, M, info, cerrada }) {
    const p = s.profile, pon = (k) => (v) => mut((n) => { n.profile[k] = v; });
    const T = (k, label) => h(Texto, { key: k, label, largo: true, value: p[k], onChange: pon(k) });
    return h(Bloque, { cerrada },
      h(Card, { titulo: "Conocer al atleta" },
        h("div", { className: "vl-grid" },
          h(Toques, { label: "Servicio", value: p.service, opts: ["The AXIS Club", "Entrenamiento 1:1"], onChange: pon("service") }),
          h(Toques, { label: "Edad (franja)", value: p.age, opts: ["18–29", "30–39", "40–49", "50–59", "60+", "Otra"], nada: "", onChange: pon("age") }),
          h(Toques, { label: "Tiempo disponible (minutos)", value: String(s.budget), opts: ["30", "45", "60", "75", "90"], onChange: (v) => mut((n) => { n.budget = v; }) }),
          T("goals", "Objetivos y motivación")),
        h("details", { className: "vl-mas" }, h("summary", null, "Más datos (opcional)"), h("div", { className: "vl-grid" },
          h(Toques, { label: "Experiencia", value: p.experience, opts: ["Inicial", "Intermedia", "Avanzada"], nada: "", onChange: pon("experience") }),
          T("activity", "Actividad actual / deporte"), T("work", "Contexto laboral"), T("availability", "Disponibilidad semanal"), T("sleep", "Sueño / recuperación"), T("stress", "Estrés percibido"))),
        h("p", { className: "vl-gris" }, p.service === "The AXIS Club" ? "Club: prioriza hallazgos que puedan cambiar una tarea de grupo, la supervisión o la adaptación durante la clase." : "1:1: amplía contrastes y analíticos solo cuando puedan orientar decisiones individualizadas.")),
      h(Card, { titulo: "Historia y seguridad" },
        !info.ficticio && h("label", { className: "vl-check" }, h("input", { type: "checkbox", checked: !!s.informado, onChange: (e) => mut((n) => { n.informado = e.target.checked; }) }), "El cliente está informado y ha aceptado que guardemos sus datos de salud"),
        h("div", { className: "vl-grid" },
          T("pain", "Lesiones y molestias actuales: zona, cuándo, evolución"), T("history", "Lesiones y cirugías anteriores"), T("meds", "Patologías, medicación y restricciones"), T("current", "Tratamiento o seguimiento actual"),
          h(Toques, { label: "Cribado externo (PAR-Q+ u otro)", value: p.screen, opts: ["Pendiente", "Revisado por profesional", "No completado"], onChange: pon("screen") }),
          h(Toques, { label: "Decisión de seguridad", value: p.safety, opts: ["Pendiente", "Continuar según criterio profesional", "Posponer / derivar", "No realizar"], onChange: pon("safety") }),
          T("safetyNote", "Justificación profesional de seguridad")),
        h(Seguridad, { s, M })));
  }

  // Zonas que la postura invita a mirar en movimiento. No son hipótesis: eso lo decide lo que se ve al moverse.
  function Zonas({ s, M, ir }) {
    const z = M.zonas(s);
    if (!M.POSTURA.length) return null;
    return h(Card, { titulo: "Qué mirar según la postura", extra: M.propuesta && h(Chip, null, "Propuesta, pendiente de Marc") },
      !z.length ? h("div", { className: "vl-vacio" }, "Marca lo que veas en la postura y aquí saldrá en qué fijarte al moverse.")
        : z.map((x) => h("div", { key: x.key, className: "vl-sub" },
          h("div", { className: "vl-entre" }, h("b", null, x.title), h(Chip, { c: x.estado === "También se ve en movimiento" ? "ojo" : x.estado === "Por comprobar" ? "" : "ok" }, x.estado)),
          h("p", null, x.pregunta), h("small", { className: "vl-gris" }, "Por la postura: " + x.hits.join(" · ")),
          h("div", { className: "vl-barra" }, x.g.map((id) => h(Btn, { key: id, onClick: () => ir(id) }, "Ver " + M.prueba(id).name))))));
  }

  function Postura({ s, mut, M, cerrada, setSel, setEtapa }) {
    const pon = (k) => (v) => mut((n) => { n.posture[k] = v; });
    const ir = (id) => { setSel({ id, side: sides(M.prueba(id))[0] }); setEtapa(2); };
    return h(React.Fragment, null, h(Bloque, { cerrada }, h(Card, { titulo: "Organización postural" },
      h(Nota, null, "Son orientaciones estáticas, no mediciones: no deduzcas de ellas rango, rigidez, fuerza ni la posición real del centro de masas. Lo que merezca contraste, compruébalo en movimiento."),
      h("div", { className: "vl-grid" }, M.P.map((f) => h(Toques, { key: f.label, label: f.label, value: s.posture[f.label], opts: f.opts, nada: U, onChange: pon(f.label) })),
        h(Texto, { label: "Observaciones periféricas, respiratorias y asimetrías", largo: true, value: s.posture.notes, onChange: pon("notes") }),
        h(Texto, { label: "Hipótesis posturales a contrastar (no diagnósticos)", largo: true, value: s.posture.hypotheses, onChange: pon("hypotheses") })))), h(Zonas, { s, M, ir }));
  }

  function Globales({ s, mut, M, cerrada, sel, setSel }) {
    const g = M.prueba(sel.id) || M.G[0], side = sides(g).includes(sel.side) ? sel.side : sides(g)[0], k = rid(g, side);
    const r = s.records[k] || rec(), er = errors(r, g), hecho = r.status === "Realizado";
    const reg = (fn) => mut((n) => { const x = n.records[k] || (n.records[k] = rec()); fn(x, n); });
    const estado = (v) => {
      if (v === r.status) return;
      if (hecho && !window.confirm("¿Cambiar el estado? Se borrarán las observaciones de esta prueba.")) return;
      reg((x, n) => { if (v === "Realizado") x.status = v; else n.records[k] = { ...rec(), status: v, reason: x.reason }; });
    };
    // Un toque añade lo que se ha visto; otro toque lo quita. Solo queda decir lado y fase.
    const visto = (b) => {
      const ya = r.checks.filter((c) => c.behavior === b);
      if (ya.some((c) => c.side || c.phase) && !window.confirm(`¿Quitar «${b}»?`)) return;
      reg((x) => { x.checks = ya.length ? x.checks.filter((c) => c.behavior !== b) : x.checks.concat([{ behavior: b, side: "", phase: "", consistency: "No evaluada" }]); x.checkpointState = x.checks.length ? "Hallazgos registrados" : "No evaluados"; });
    };
    // Siguiente prueba común por resolver, empezando por el otro lado de la actual.
    const orden = M.G.filter((x) => x.core || x.id === g.id).flatMap((x) => sides(x).map((sd) => ({ id: x.id, side: sd })));
    const porHacer = (y) => { const q = s.records[rid(M.prueba(y.id), y.side)] || rec(); return q.status === "No evaluado" || errors(q, M.prueba(y.id)).length > 0; };
    const aqui = orden.findIndex((y) => y.id === g.id && y.side === side), sig = [...orden.slice(aqui + 1), ...orden.slice(0, aqui)].find(porHacer);
    const seguir = () => { if (sig) { setSel(sig); window.scrollTo(0, 0); } };
    const rapido = (x) => { mut((n) => { n.records[k] = { ...rec(), ...x }; }); seguir(); };
    const pistas = M.zonas(s).filter((z) => z.g.includes(g.id));
    return h("div", { className: "vl-dos" },
      h("div", null, h(Seguridad, { s, M }), h(Bloque, { cerrada }, h(Card, null,
        h("div", { className: "vl-entre" }, h("div", null, h("small", { className: "vl-gris" }, `${g.id} · ${g.core ? "Referencia común" : "Dirigido"}`), h("h2", null, g.name)), h(Chip, { c: hecho && !er.length ? "ok" : "" }, r.status)),
        h("p", { className: "vl-gris" }, g.setup),
        h("div", { className: "vl-cue" }, h("small", null, "Dile exactamente esto"), `«${g.cue}»`),
        h("p", { className: "vl-gris" }, "Observa primero sin corregir. Detén la prueba si no es segura."),
        pistas.length > 0 && h(Nota, null, h("b", null, "Por la postura, fíjate en esto"), h("ul", null, pistas.map((z) => h("li", { key: z.key }, z.pregunta)))),
        g.side ? h(Toques, { label: g.side, value: side, opts: sides(g).map((x) => { const rr = s.records[rid(g, x)]; return [x, x + (rr && isValid(rr, g) ? " ✓" : "")]; }), onChange: (v) => setSel({ id: g.id, side: v }) }) : h("p", { className: "vl-gris" }, "Tarea bilateral: no lleva lado."),
        h(Toques, { label: "Estado de ejecución", value: r.status, opts: ["No evaluado", "Realizado", "Omitido", "Interrumpido"], onChange: estado }),
        hecho && h(React.Fragment, null,
          h("h3", null, "Respuestas globales"),
          h("div", { className: "vl-grid" }, g.fields.map((f) => h(Toques, { key: f.label, label: f.label, value: r.fields[f.label], opts: f.opts, nada: U, onChange: (v) => reg((x) => { x.fields[f.label] = v; }) })),
            h(Toques, { label: "Consistencia global", value: r.consistency, opts: ["Aislada", "Recurrente", "Variable"], nada: "No evaluada", onChange: (v) => reg((x) => { x.consistency = v; }) }),
            h(Toques, { label: "Síntomas", value: r.symptoms, opts: SINTOMAS, nada: "No evaluados", tonos: { "Con síntomas": "rojo" }, onChange: (v) => reg((x) => { x.symptoms = v; }) })),
          r.symptoms === "Con síntomas" && h(Texto, { label: "Detalle de síntomas (obligatorio)", largo: true, value: r.detail, onChange: (v) => reg((x) => { x.detail = v; }) }),
          h("div", { className: "vl-campo", role: "group", "aria-label": "Qué has visto" }, h("h3", null, "Qué has visto"),
            h("div", { className: "vl-toques" }, g.checks.map((b) => { const on = r.checks.some((c) => c.behavior === b); return h("button", { key: b, type: "button", "aria-pressed": on, className: on ? "on" : "", onClick: () => visto(b) }, b); }),
              h("button", { type: "button", "aria-pressed": r.checkpointState === "Sin hallazgos seleccionados", className: r.checkpointState === "Sin hallazgos seleccionados" ? "on" : "", onClick: () => { if (!r.checks.length || window.confirm("¿Quitar lo que has marcado?")) reg((x) => { x.checks = []; x.checkpointState = "Sin hallazgos seleccionados"; }); } }, "Nada de esto"))),
          r.checks.map((c, i) => { const pon = (q) => (v) => reg((x) => { x.checks[i][q] = v; }); return h("div", { key: i, className: "vl-sub" },
            h("div", { className: "vl-entre" }, h("b", null, c.behavior || `Hallazgo ${i + 1}`), h("button", { type: "button", className: "vl-quitar", onClick: () => reg((x) => { x.checks.splice(i, 1); if (!x.checks.length) x.checkpointState = "No evaluados"; }) }, "Eliminar")),
            h("div", { className: "vl-grid" },
              h(Toques, { label: "Lado del hallazgo", value: c.side, opts: ["Derecha", "Izquierda", "Bilateral", "Central", "Indeterminada"], nada: "", onChange: pon("side") }),
              h(Toques, { label: "Fase", value: c.phase, opts: g.phases, nada: "", onChange: pon("phase") }),
              h(Toques, { label: "Consistencia", value: c.consistency, opts: ["Aislada", "Recurrente", "Variable", "No evaluada"], nada: "No evaluada", onChange: pon("consistency") })),
            h("div", null, h("button", { type: "button", className: "vl-enlace", onClick: () => reg((x) => { x.checks.splice(i + 1, 0, { ...c, side: "", phase: "" }); }) }, "También en otro lado o fase"))); }),
          h(Texto, { label: "Observaciones adicionales", largo: true, value: r.notes, onChange: (v) => reg((x) => { x.notes = v; }) })),
        !hecho && r.status !== "No evaluado" && h(Texto, { label: "Motivo de omisión o interrupción", largo: true, value: r.reason, onChange: (v) => reg((x) => { x.reason = v; }) }),
        er.length > 0 && h(Nota, { c: "ojo" }, h("ul", null, er.map((x) => h("li", { key: x }, x)))),
        r.status === "No evaluado" && h("div", { className: "vl-barra" },
          h(Btn, { tipo: "primary", onClick: () => rapido({ status: "Realizado", symptoms: "Sin síntomas", checkpointState: "Sin hallazgos seleccionados", notes: "Sin nada que destacar." }) }, "Hecha: bien y sin síntomas"),
          h(Btn, { onClick: () => rapido({ status: "Omitido", reason: "Falta de tiempo" }) }, "Omitir por tiempo")),
        r.status !== "No evaluado" && !er.length && sig && h("div", null, h(Btn, { tipo: "primary", onClick: seguir }, `Siguiente: ${M.prueba(sig.id).name}${sig.side === "Bilateral" ? "" : " · " + sig.side} →`))))),
      h(Card, { titulo: "Pruebas", extra: h(Chip, null, `${M.coreProgress(s)}/${M.comunes} comunes`), className: "vl-pruebas" },
        [[true, "Comunes"], [false, "Dirigidas"]].map(([c, t]) => h("div", { key: t }, h("small", { className: "vl-gris" }, t), M.G.filter((x) => !!x.core === c).map((x) => {
          const n = sides(x).filter((sd) => isValid(s.records[rid(x, sd)] || rec(), x)).length, tot = sides(x).length;
          return h("button", { key: x.id, type: "button", className: x.id === g.id ? "on" : "", onClick: () => { setSel({ id: x.id, side: sides(x)[0] }); window.scrollTo(0, 0); } }, x.name, h("small", { className: n === tot ? "hecha" : "" }, n === tot ? "✓" : tot > 1 ? `${n}/${tot}` : ""));
        })))));
  }

  const nuevoContraste = (hyp = "", mod = "") => ({ hyp, test: "", side: "Bilateral", base: "", mod, response: "", symptoms: "No evaluados", detail: "", note: "" });
  const nuevoAnalitico = (hyp = "", name = "") => ({ hyp, name, side: "Indeterminada", mode: "Activo", result: "", semaphore: "gray", symptoms: "No evaluados", detail: "", note: "" });

  function Motor({ s, mut, M, cerrada, setEtapa, setSel, segundos }) {
    const e = M.engine(s), resto = Math.max(0, Number(s.budget) - Math.ceil(segundos() / 60));
    const [aplaza, setAplaza] = useState({ key: "", por: "" });
    let t = resto;
    const titulo = (q) => q.type + " · " + (q.type === "Global" ? M.prueba(q.id).name : q.id);
    const tituloClave = (k) => { const i = k.indexOf(":"); return titulo({ type: k.slice(0, i), id: k.slice(i + 1) }); };
    const abrir = (q) => {
      if (q.type === "Global") { setSel({ id: q.id, side: sides(M.prueba(q.id))[0] }); return setEtapa(2); }
      if (q.type === "Contraste") { mut((n) => n.contrasts.push(nuevoContraste(q.hyp, q.id))); return setEtapa(4); }
      mut((n) => n.analytics.push(nuevoAnalitico(q.hyp, q.id))); setEtapa(5);
    };
    const ir = (id) => { setSel({ id, side: sides(M.prueba(id))[0] }); setEtapa(2); };
    return h(React.Fragment, null, h(Seguridad, { s, M }),
      h("div", { className: "vl-cifras" }, [[`${M.coreProgress(s)}/${M.comunes}`, "Referencias comunes resueltas"], [e.h.length, "Hipótesis descriptivas"], [`${resto} min`, "Tiempo restante estimado"]].map(([v, l]) => h("div", { key: l }, h("b", null, v), h("span", null, l)))),
      h(Card, { titulo: "Hipótesis a contrastar" },
        h("p", { className: "vl-gris" }, "Organiza lo observado; no diagnostica ni confirma causas."),
        !e.h.length && h("div", { className: "vl-vacio" }, "Todavía no hay hipótesis. Registra observaciones en Global Movement."),
        e.h.map((x) => h("div", { key: x.key, className: "vl-sub" }, h("div", { className: "vl-entre" }, h("b", null, x.title), h(Chip, { c: "ojo" }, x.status)),
          h("ul", null, x.hits.map((f, i) => h("li", { key: i }, `${f.source}${f.side === "Bilateral" ? "" : " (" + f.side.toLowerCase() + ")"}: ${f.text}`))),
          h("small", { className: "vl-gris" }, `Contrastes: ${x.linkedC.length} · Analíticos: ${x.linkedA.length}`)))),
      M.zonas(s).length > 0 && h(Zonas, { s, M, ir }),
      h(Bloque, { cerrada }, h(Card, { titulo: "Qué hacer ahora" },
        h("p", { className: "vl-gris" }, "No hace falta agotar la lista: haz solo lo que pueda cambiar una decisión."),
        !e.q.length && h("div", { className: "vl-vacio" }, "Sin sugerencias adicionales."),
        e.q.map((q) => { const cabe = t >= q.mins; t -= q.mins; return h("div", { key: q.key, className: "vl-sub" },
          h("div", { className: "vl-entre" }, h("div", null, h("b", null, titulo(q)), h("div", { className: "vl-gris" }, q.why)), h(Chip, { c: cabe ? "ok" : "ojo" }, `${q.mins} min · ${cabe ? "da tiempo" : "sin tiempo"}`)),
          aplaza.key === q.key ? h("form", { className: "vl-barra", onSubmit: (ev) => { ev.preventDefault(); if (!aplaza.por.trim()) return; mut((n) => { n.deferred[q.key] = aplaza.por.trim(); }); setAplaza({ key: "", por: "" }); } },
            h("input", { className: "axis-input vl-busca", autoFocus: true, "aria-label": "Motivo", placeholder: "Motivo: tiempo, no es relevante…", value: aplaza.por, onChange: (ev) => setAplaza({ ...aplaza, por: ev.target.value }) }), h("button", { className: "axis-btn primary", disabled: !aplaza.por.trim() }, "Aplazar"), h(Btn, { onClick: () => setAplaza({ key: "", por: "" }) }, "Cancelar"))
            : h("div", { className: "vl-barra" }, h(Btn, { tipo: "primary", disabled: e.hold, onClick: () => abrir(q) }, "Abrir registro"), h(Btn, { onClick: () => setAplaza({ key: q.key, por: "" }) }, "Aplazar"))); }),
        e.hold && e.q.length > 0 && h("p", { className: "vl-gris" }, "Las pruebas sugeridas se abren cuando la revisión de seguridad esté resuelta en Anamnesis."),
        Object.keys(s.deferred).length > 0 && h(React.Fragment, null, h("h3", null, "Aplazados"), Object.entries(s.deferred).map(([k, v]) => h("div", { key: k, className: "vl-entre" }, h("span", null, `${tituloClave(k)}: ${v}`), h(Btn, { onClick: () => mut((n) => { delete n.deferred[k]; }) }, "Restaurar")))))));
  }

  const vinculo = (M, x, pon) => h(Lista, { label: "Hipótesis vinculada (opcional)", value: x.hyp, vacio: "Sin vínculo", opts: M.RULES.map((r) => [r.key, r.title]), onChange: pon("hyp") });
  const sintomas = (x, pon) => [h(Toques, { key: "s", label: "Síntomas", value: x.symptoms, opts: SINTOMAS, nada: "No evaluados", tonos: { "Con síntomas": "rojo" }, onChange: pon("symptoms") }), x.symptoms === "Con síntomas" && h(Texto, { key: "d", label: "Detalle de síntomas (obligatorio)", largo: true, value: x.detail, onChange: pon("detail") })];
  const Registro = ({ titulo, quitar, children }) => h("div", { className: "vl-sub" }, h("div", { className: "vl-entre" }, h("b", null, titulo), h("button", { type: "button", className: "vl-quitar", onClick: () => window.confirm("¿Eliminar este registro?") && quitar() }, "Eliminar")), h("div", { className: "vl-grid" }, children));

  function Contrastes({ s, mut, M, cerrada }) {
    return h(React.Fragment, null, h(Seguridad, { s, M }), h(Bloque, { cerrada }, h(Card, { titulo: "Contrastes", extra: h(Btn, { tipo: "primary", onClick: () => mut((n) => n.contrasts.push(nuevoContraste())) }, "+ Añadir contraste") },
      h("p", { className: "vl-gris" }, "Cambia una sola condición, compara con lo que hizo antes y anota la respuesta. Que mejore no demuestra la causa."),
      !s.contrasts.length && h("div", { className: "vl-vacio" }, "Sin contrastes. Añádelos aquí o desde el Decision Engine."),
      s.contrasts.map((c, i) => {
        const g = M.prueba(c.test), pon = (k) => (v) => mut((n) => { const x = n.contrasts[i]; x[k] = v; if (k === "test") { const ng = M.prueba(v); x.side = ng && ng.side ? "Derecha" : "Bilateral"; } });
        return h(Registro, { key: i, titulo: `Contraste ${i + 1}`, quitar: () => mut((n) => n.contrasts.splice(i, 1)) },
          vinculo(M, c, pon),
          h(Lista, { label: "Prueba de partida", value: c.test, vacio: "Elegir…", opts: M.G.map((x) => [x.id, `${x.id} · ${x.name}`]), onChange: pon("test") }),
          g && g.side && h(Toques, { label: g.side, value: c.side, opts: ["Derecha", "Izquierda"], onChange: pon("side") }),
          h(Texto, { label: "Qué hacía antes del cambio", largo: true, value: c.base, onChange: pon("base") }),
          h(Lista, { label: "Modificación única", value: c.mod, vacio: "Elegir…", opts: M.C, onChange: pon("mod") }),
          h(Toques, { label: "Respuesta observada", value: c.response, opts: ["Mejora de la tarea", "Sin cambio", "Empeora", "Cambio sin valoración", "Indeterminada"], nada: "", onChange: pon("response") }),
          sintomas(c, pon),
          h(Texto, { label: "Observaciones / condición exacta", largo: true, value: c.note, onChange: pon("note") }));
      }))));
  }

  function Analiticos({ s, mut, M, cerrada }) {
    const anadir = (name) => mut((n) => n.analytics.push(nuevoAnalitico("", name)));
    return h(React.Fragment, null, h(Seguridad, { s, M }), h(Bloque, { cerrada },
      h(Card, { titulo: "Analíticos", extra: h(Btn, { tipo: "primary", onClick: () => anadir("") }, "+ Añadir analítico") },
        h("p", { className: "vl-gris" }, "Haz solo los que aclaren una hipótesis. El semáforo es criterio profesional, no una medición; rojo no significa lesión."),
        !s.analytics.length && h("div", { className: "vl-vacio" }, "Sin analíticos. Añádelos aquí, desde la biblioteca de abajo o desde el Decision Engine."),
        s.analytics.map((a, i) => {
          const pon = (k) => (v) => mut((n) => { n.analytics[i][k] = v; });
          return h(Registro, { key: i, titulo: a.name || `Analítico ${i + 1}`, quitar: () => mut((n) => n.analytics.splice(i, 1)) },
            vinculo(M, a, pon),
            h("label", { className: "vl-campo" }, h("span", null, "Prueba"), h("select", { className: "axis-input", value: a.name, onChange: (e) => pon("name")(e.target.value) }, h("option", { value: "" }, "Elegir…"), [...new Set(M.A.map((x) => x.family))].map((f) => h("optgroup", { key: f, label: f }, M.A.filter((x) => x.family === f).map((x) => h("option", { key: x.name, value: x.name }, x.name)))))),
            h(Toques, { label: "Lado", value: a.side, opts: ["Derecha", "Izquierda", "Bilateral", "Central"], nada: "Indeterminada", onChange: pon("side") }),
            h(Lista, { label: "Modo", value: a.mode, opts: ["Activo", "Asistido / pasivo (profesional cualificado)", "Observación funcional"], onChange: pon("mode") }),
            h(Toques, { label: "Disponibilidad cualitativa", value: a.result, opts: ["Suficiente para la tarea", "Reducida", "Marcadamente reducida", "Indeterminada"], nada: "", onChange: pon("result") }),
            h(Toques, { label: "Semáforo funcional", value: a.semaphore, opts: Object.entries(semText), tonos: { green: "verde", amber: "ambar", red: "rojo" }, onChange: pon("semaphore") }),
            sintomas(a, pon),
            h(Texto, { label: "Comparación, movimiento asociado y sensación", largo: true, value: a.note, onChange: pon("note") }));
        })),
      h(Card, { titulo: "Biblioteca por región" }, h("div", { className: "vl-biblio" }, [...new Set(M.A.map((x) => x.family))].map((f) => h("div", { key: f }, h("h3", null, f), M.A.filter((x) => x.family === f).map((x) => h("button", { key: x.name, type: "button", onClick: () => { anadir(x.name); window.scrollTo(0, 0); } }, "+ ", x.name))))))));
  }

  function descargar(nombre, texto, tipo) {
    const url = URL.createObjectURL(new Blob([texto], { type: tipo + ";charset=utf-8" })), a = document.createElement("a");
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const TITULOS = new Set(["ANAMNESIS", "OBSERVACIONES POSTURALES", "QUÉ COMPROBAR SEGÚN LA POSTURA", "OBSERVACIONES GLOBALES", "CONTRASTES", "ANALÍTICOS CUALITATIVOS", "ANALÍTICOS", "HIPÓTESIS PENDIENTES DE INTERPRETACIÓN", "OBJETIVOS DE MOVIMIENTO", "EVERY DAY WORK", "EN SALA", "EN CLASE", "EN SESIÓN", "DECISIONES", "DECISIÓN", "SEGUIMIENTO", "OBJETIVO", "LESIONES Y MOLESTIAS", "SÍNTOMAS DURANTE LA VALORACIÓN", "EN QUÉ FIJARTE", "QUÉ TRABAJAR", "QUEDA POR MIRAR"]);
  // Los títulos de cada bloque del informe van en MAYÚSCULAS al principio de la línea.
  const esTitulo = (l) => /^[A-ZÁÉÍÓÚÑ]{2}[A-ZÁÉÍÓÚÑ ]+(\(.*\))?$/.test(l) && TITULOS.has(l.replace(/ *\(.*/, ""));
  const Papel = ({ texto, titulo }) => h("div", { className: "vl-papel" }, h("h2", null, titulo), texto.split("\n").map((l, i) => esTitulo(l) ? h("h3", { key: i }, l) : l.startsWith("- ") ? h("p", { key: i, className: "vl-punto" }, l.slice(2)) : l.trim() ? h("p", { key: i }, l) : null));
  // Vista previa: son las mismas páginas que se descargan en el PDF.
  function Paginas({ datos }) {
    const [, listas] = useState(0);
    useEffect(() => { let vivo = true; AxisValPdf.letras().then(() => vivo && listas((n) => n + 1)); return () => { vivo = false; }; }, []);
    const html = useMemo(() => AxisValPdf.paginas(datos).join(""), [JSON.stringify(datos), AxisValPdf.listas()]);
    return h("div", { className: "vl-paginas", dangerouslySetInnerHTML: { __html: html } });
  }

  function Informes({ s, mut, M, info, cerrada, fila, acceso, cambiarEstado, guardado, atleta, setAtleta }) {
    const [i, setI] = useState(2), [bajando, setBajando] = useState(""), [copiado, setCopiado] = useState(""), [versiones, setVersiones] = useState([]), [ver, setVer] = useState("");
    const ve = M.validationErrors(s, info), v = s.validation, pon = (k) => (x) => mut((n) => { n.validation[k] = x; }, true);
    useEffect(() => { let vivo = true; (async () => { const r = await SB().from("val_historial").select("id, revision, metodologia, datos, cerrada_por, cerrada_at").eq("valoracion_id", fila.id).order("revision", { ascending: false }); if (vivo && !r.error) setVersiones(r.data); })(); return () => { vivo = false; }; }, [fila.id, fila.estado]);
    const vieja = versiones.find((x) => String(x.id) === ver), mv = vieja && acceso.motores[vieja.metodologia];
    const sv = vieja && mv ? { ...fresh(), ...vieja.datos } : s, mm = vieja && mv ? mv : M, titulos = INFORMES(sv.profile.service);
    const texto = mm.reports(sv, info)[i], cliente = i === 2 ? mm.paraCliente(sv, info) : null;
    const plan = { ...fresh().plan, ...(s.plan || {}) }, ponPlan = (k) => (x) => mut((n) => { n.plan = { ...fresh().plan, ...(n.plan || {}), [k]: x }; }, true);
    const quien = info.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/gi, "_");
    const nombre = `${titulos[i].replace(/ /g, "_")}_${quien}_${fila.fecha}.pdf`;
    const bajarPdf = async () => { setBajando("…"); try { await AxisValPdf.descargar(cliente || { titulo: `Valoración · ${titulos[i]}`, nombre: info.nombre, detalle: [sv.profile.service, info.fecha, texto.includes("PRELIMINAR") ? "Preliminar, pendiente de validar" : "Revisado por profesional", info.ficticio && "Caso de prueba"].filter(Boolean).join(" · "), texto, esTitulo }, cliente ? `Valoracion_AXIS_${quien}_${fila.fecha}.pdf` : nombre); setBajando(""); } catch (e) { setBajando(`No se ha podido crear el PDF (${fallo(e)}).`); } };
    const copiar = async () => { try { await navigator.clipboard.writeText(texto); setCopiado("✓ Copiado"); } catch (e) { setCopiado("No se ha podido copiar"); } setTimeout(() => setCopiado(""), 2500); };
    return h(React.Fragment, null,
      h(Card, { titulo: "Conclusiones y plan" },
        h("p", { className: "vl-gris" }, "Esto es lo que alimenta los informes. Escribe un punto por línea."),
        h(Bloque, { cerrada }, h("div", { className: "vl-grid" },
          h(Texto, { label: "Qué vamos a trabajar (objetivos de movimiento) · cliente y equipo", largo: true, value: plan.movimiento, onChange: ponPlan("movimiento"), placeholder: "Mejorar la movilidad del tobillo" }),
          h(Texto, { label: "Every Day Work · cliente y equipo", largo: true, value: plan.edw, onChange: ponPlan("edw"), placeholder: "90-90 Breathing" }),
          h(Texto, { label: "Mensaje para el cliente (opcional)", largo: true, value: plan.cliente, onChange: ponPlan("cliente"), placeholder: "Qué has visto, con tus palabras" }),
          h(Texto, { label: "Qué tener en cuenta en sala · solo equipo", largo: true, value: plan.sala, onChange: ponPlan("sala"), placeholder: "Variantes, límites, qué vigilar" }))),
        h("h3", null, "Seguimiento"), h(Seguimiento, { key: atleta.id, atleta, alGuardar: setAtleta })),
      h(Card, { titulo: "Validación profesional", extra: h(Chip, { c: ve.length ? "ojo" : "ok" }, ve.length ? "Preliminar" : "Lista para cerrar") },
        h(Bloque, { cerrada }, h("div", { className: "vl-grid" },
          h(Texto, { label: "Profesional que valida", value: v.name, onChange: pon("name") }),
          h(Toques, { label: "Decisión", value: v.decision, opts: ["Pendiente", "Validado para Club / 1:1", "Posponer / derivar", "Requiere más valoración"], onChange: pon("decision") }),
          h(Texto, { label: "Justificación y decisiones profesionales", largo: true, value: v.notes, onChange: pon("notes") }))),
        ve.length > 0 && h(Nota, { c: "ojo" }, h("b", null, "Falta para poder cerrarla"), h("ul", null, ve.map((x, n) => h("li", { key: n }, x)))),
        !cerrada && h("div", { className: "vl-barra" }, h(Btn, { tipo: "primary", disabled: ve.length > 0 || guardado.st === "guardando" || guardado.st === "conflicto", onClick: () => cambiarEstado("cerrada") }, "Cerrar valoración"), h("span", { className: "vl-gris" }, "Al cerrarla queda fija. Se puede reabrir y se conserva la versión anterior."))),
      h(Card, null,
        h("div", { className: "vl-barra" },
          h("div", { className: "ct-seg", role: "group", "aria-label": "Informe" }, titulos.map((t, n) => h("button", { key: t, type: "button", className: i === n ? "on" : "", "aria-pressed": i === n, onClick: () => setI(n) }, t))),
          versiones.length > 0 && h("select", { className: "axis-input vl-corto", "aria-label": "Versión", value: ver, onChange: (e) => setVer(e.target.value) }, h("option", { value: "" }, "Versión actual"), versiones.map((x) => h("option", { key: x.id, value: String(x.id) }, `Cerrada el ${cuando(x.cerrada_at)}`))),
          h("span", { className: "vl-der" }, h(Btn, { onClick: copiar }, copiado || "Copiar"), h(Btn, { tipo: "primary", disabled: bajando === "…", onClick: bajarPdf }, bajando === "…" ? "Creando el PDF…" : "Descargar PDF"))),
        bajando.length > 1 && h(Nota, { c: "mal" }, bajando),
        i === 2 && M.safetyHold(s) && !vieja && h(Nota, { c: "ojo" }, "No se lo envíes todavía: la revisión de seguridad sigue pendiente."),
        cliente ? h(Paginas, { datos: cliente }) : h(Papel, { texto, titulo: `Valoración · ${titulos[i]}` })));
  }

  // Las piezas las usa también tareas.js.
  window.AxisValoraciones = { Pestana, piezas: { Btn, Card, Chip, Nota, Texto, Lista, Entrar, dmy, hoy, enDias, fallo, leerTodo, clave, salir } };
})();
