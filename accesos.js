/* Quién entra en el panel y qué ve cada uno.
 *
 *  - Puerta: envuelve el panel. Según el usuario lo abre entero («todo») o solo con Agenda, Tareas y
 *    Valoraciones («entrenador»). Sin usuario funciona como siempre en los ordenadores ya preparados,
 *    salvo que un administrador active «Pedir usuario para abrir el panel».
 *  - Accesos (Ajustes › Accesos): un solo sitio para dar el permiso de cada persona.
 *  - CuentaGoogle: con qué cuenta de Google trabaja este ordenador (no tiene que ver con el usuario del panel).
 *
 * Los permisos de verdad los pone Supabase (axis_perfil, RLS y la función «agenda», que da las sesiones
 * sin cobros); aquí solo se decide qué enseñar. Se carga después de valoraciones.js y antes de panel.js.
 */
(function () {
  "use strict";
  const h = React.createElement;
  const { useState, useEffect, useRef } = React;
  const { Btn, Card, Chip, Nota, Entrar, fallo, salir } = AxisValoraciones.piezas;
  const SB = () => window.__cajaSb;
  const USUARIOS = "https://supabase.com/dashboard/project/jakvmfippiakvfgvzeam/auth/users";
  const leer = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin guardar */ } };
  const CLAVE_PERFIL = "axis-perfil", CLAVE_OBLIGA = "axis-login-obligatorio";
  // Lo que un entrenador no debe encontrar en el ordenador. Todo se recupera solo cuando entra alguien con permiso.
  const PRIVADO = ["axis-payments", "axis-autosync-url", "axis-gist-raw", "axis-sync-key", "axis-caja-cache", "axis-caja-app-cache"];
  const configurado = () => !!leer("axis-autosync-url");

  window.__axisPermiso = false; // hasta que la puerta abra, gcal.js no toca el calendario

  /* ---------- puerta ---------- */
  function Puerta({ Panel }) {
    const [usuario, setUsuario] = useState(void 0); // undefined = aún no se sabe · null = nadie
    const [e, setE] = useState({ st: "cargando" }); // cargando | login | sin | error | ok (perfil: "libre" | "todo" | "entrenador")
    const [intento, setIntento] = useState(0);
    useEffect(() => {
      if (!SB()) return setUsuario(null);
      const poner = (s) => setUsuario((u) => { const n = s && s.user ? { id: s.user.id, email: s.user.email } : null; return u && n && u.id === n.id ? u : n; });
      SB().auth.getSession().then(({ data }) => poner(data.session), () => poner(null));
      const { data } = SB().auth.onAuthStateChange((_ev, s) => poner(s));
      return () => data.subscription.unsubscribe();
    }, []);
    useEffect(() => {
      if (usuario === void 0) return;
      let vivo = true;
      const abrir = (perfil) => { window.__axisPermiso = perfil !== "entrenador"; setE({ st: "ok", perfil }); };
      const cerrar = (st, msg) => { window.__axisPermiso = false; setE({ st, msg }); };
      const sinUsuario = (obliga, st) => obliga || !configurado() && SB() ? cerrar(st) : abrir("libre");
      (async () => {
        const guardado = usuario && leer(CLAVE_PERFIL), sabido = guardado && guardado.id === usuario.id ? guardado.perfil : "";
        if (sabido) abrir(sabido); else if (usuario) cerrar("cargando"); else if (leer(CLAVE_OBLIGA) !== null) sinUsuario(leer(CLAVE_OBLIGA), "login");
        if (!SB()) return leer(CLAVE_OBLIGA) ? cerrar("error", "no hay conexión con Supabase") : abrir("libre");
        const [p, o] = await Promise.all([usuario ? SB().rpc("axis_perfil") : { data: null }, SB().rpc("axis_login_obligatorio")]);
        if (!vivo) return;
        const obliga = o.error ? !!leer(CLAVE_OBLIGA) : !!o.data;
        if (!o.error) guardar(CLAVE_OBLIGA, obliga);
        if (!usuario) return sinUsuario(obliga, "login");
        if (p.error) return sabido ? void 0 : cerrar("error", fallo(p.error));
        guardar(CLAVE_PERFIL, { id: usuario.id, perfil: p.data || "" });
        if (!p.data) return sinUsuario(obliga, "sin");
        if (p.data === "entrenador") {
          const c = await SB().rpc("axis_hay_conexion"); // si no está en Supabase, borrarla aquí sería perderla
          if (!vivo) return;
          if (c.data) for (const k of PRIVADO) { try { localStorage.removeItem(k); } catch (x) { /* nada */ } }
        }
        abrir(p.data);
      })().catch((x) => { if (vivo) cerrar("error", fallo(x)); });
      return () => { vivo = false; };
    }, [usuario, intento]);

    if (e.st === "ok") return h(Panel, { key: e.perfil === "entrenador" ? "e-" + (usuario && usuario.id) : "completo", perfil: e.perfil });
    const caja = { api: { entrar: async (email, password) => {
      const r = await SB().auth.signInWithPassword({ email: email.trim(), password });
      if (r.error) throw new Error(r.error.message === "Invalid login credentials" ? "Email o contraseña incorrectos." : r.error.message);
    }, salir: () => SB().auth.signOut() } };
    return h("div", { className: "ac-puerta" }, h("img", { src: "img/axis-logo-blanco.png", alt: "Axis Health & Performance", width: 480, height: 142 }),
      e.st === "login" ? h(Entrar, { caja, titulo: "Entra en el panel", texto: "Con el email y la contraseña que te han dado. Si no los tienes, pídeselos a un administrador." })
        : h("div", { className: "vl-page" }, h(Card, { className: "vl-login" },
          e.st === "cargando" ? h("p", { className: "vl-gris" }, "Cargando…")
            : e.st === "sin" ? h(React.Fragment, null, h("p", null, `El usuario ${usuario.email} no tiene permiso para ver el panel. Pídeselo a un administrador.`), h("div", null, h(Btn, { onClick: caja.api.salir }, "Entrar con otro usuario")))
              : h(React.Fragment, null, h("p", null, `No se ha podido comprobar tu acceso (${e.msg}).`), h("div", { className: "vl-barra" }, h(Btn, { tipo: "primary", onClick: () => SB() ? setIntento((n) => n + 1) : window.location.reload() }, "Reintentar"), usuario && h(Btn, { onClick: caja.api.salir }, "Entrar con otro usuario"))))));
  }

  /* ---------- Ajustes › Accesos ---------- */
  const PERFILES = [["", "Sin acceso"], ["entrenador", "Entrenador"], ["todo", "Todo"]];
  function Accesos({ caja }) {
    const [lista, setLista] = useState(null), [f, setF] = useState({}), [msg, setMsg] = useState(null), [busy, setBusy] = useState("");
    const [obliga, setObliga] = useState(null), [conexion, setConexion] = useState(true);
    const admin = caja.estado === "ok" && caja.rol === "admin";
    const cargar = async () => {
      const [a, o, c] = await Promise.all([SB().rpc("axis_accesos"), SB().rpc("axis_login_obligatorio"), SB().rpc("axis_hay_conexion")]);
      if (a.error || o.error) return setMsg(["mal", `No se han podido leer los accesos (${fallo(a.error || o.error)}).`]);
      setLista(a.data); setObliga(o.data); setConexion(!!c.data);
    };
    useEffect(() => { if (admin) cargar(); }, [admin]);
    if (caja.estado === "cargando") return h("div", { className: "vl-page" }, h("p", { className: "vl-gris" }, "Cargando…"));
    if (caja.estado === "sin-sesion") return h(Entrar, { caja, titulo: "Entra para ver los accesos", texto: "Solo los puede cambiar un administrador." });
    if (!admin) return h("div", { className: "vl-page" }, h(Nota, { c: "ojo" }, "Los accesos solo los puede cambiar un administrador."));

    const de = (p) => f[p.persona_id] || { email: p.email || p.email_calendario || "", perfil: p.perfil };
    const pon = (p, x) => { setMsg(null); setF({ ...f, [p.persona_id]: { ...de(p), ...x } }); };
    const cambiado = (p) => { const v = de(p); return v.perfil !== p.perfil || (v.perfil && v.email.trim().toLowerCase() !== p.email); };
    const guardarPersona = async (p) => {
      const v = de(p), email = v.email.trim().toLowerCase();
      if (v.perfil && !email) return setMsg(["mal", `Falta el email de ${p.nombre}.`]);
      if (v.perfil === "todo" && !window.confirm(`${p.nombre} (${email}) podrá ver y cambiar todo: cobros, contabilidad, gestoría y también estos accesos. ¿Seguir?`)) return;
      if (!v.perfil && !window.confirm(`¿Quitar a ${p.nombre} el acceso al panel? Sus tareas y valoraciones se conservan.`)) return;
      setBusy(p.persona_id); setMsg(null);
      const r = await SB().rpc("axis_dar_acceso", { p_persona: p.persona_id, p_email: email, p_perfil: v.perfil });
      setBusy("");
      if (r.error) return setMsg(["mal", `No se ha podido guardar: ${fallo(r.error)}.`]);
      setF((x) => { const y = { ...x }; delete y[p.persona_id]; return y; });
      setMsg(["ok", v.perfil ? `Guardado: ${p.nombre} entra con ${email}.` : `${p.nombre} ya no tiene acceso.`]);
      cargar();
    };
    const sinEntrar = (lista || []).filter((p) => p.perfil && !p.ha_entrado).map((p) => p.nombre);
    const cambiarObliga = async (v) => {
      if (v && !window.confirm(`Desde ahora nadie podrá abrir el panel sin su usuario, en ningún ordenador ni tablet.${sinEntrar.length ? ` Todavía no han entrado nunca: ${sinEntrar.join(", ")}. Si no tienen contraseña se quedarán fuera.` : ""} ¿Activarlo?`)) return;
      const r = await SB().from("axis_ajustes").upsert({ clave: "login_obligatorio", valor: v, updated_at: new Date().toISOString() });
      if (r.error) return setMsg(["mal", `No se ha podido guardar (${fallo(r.error)}).`]);
      guardar(CLAVE_OBLIGA, v); setObliga(v);
      setMsg(["ok", v ? "Activado: el panel pide usuario en todos los dispositivos." : "Desactivado: los ordenadores ya preparados abren el panel sin usuario."]);
    };
    return h("div", { className: "vl-page" },
      h(Card, { titulo: "Quién entra y qué ve" },
        h("ul", { className: "ac-perfiles" }, h("li", null, h("b", null, "Todo: "), "ve y cambia el panel entero, incluidos estos accesos."), h("li", null, h("b", null, "Entrenador: "), "solo Agenda, Tareas y Valoraciones. No recibe cobros ni importes.")),
        !lista ? !msg && h("p", { className: "vl-gris" }, "Cargando…") : h("div", null, lista.map((p) => {
          const v = de(p);
          return h("div", { key: p.persona_id, className: "vl-fila ac-fila" }, h("b", null, p.nombre),
            h("select", { className: "axis-input", "aria-label": `Permiso de ${p.nombre}`, value: v.perfil, disabled: p.soy_yo, onChange: (e) => pon(p, { perfil: e.target.value }) }, PERFILES.map(([k, t]) => h("option", { key: k, value: k }, t))),
            h("input", { className: "axis-input", type: "email", "aria-label": `Email de ${p.nombre}`, placeholder: "Email con el que entra", autoComplete: "off", value: v.email, disabled: p.soy_yo || !v.perfil, onChange: (e) => pon(p, { email: e.target.value }) }),
            p.soy_yo ? h(Chip, { c: "ok" }, "Eres tú") : cambiado(p) ? h(Btn, { tipo: "primary", disabled: busy === p.persona_id, onClick: () => guardarPersona(p) }, busy === p.persona_id ? "Guardando…" : "Guardar")
              : p.perfil && (!p.tiene_usuario ? h(Chip, { c: "mal" }, "Falta crear su usuario") : p.ha_entrado ? h(Chip, { c: "ok" }, "Puede entrar") : h(Chip, { c: "ojo" }, "Aún no ha entrado")));
        })),
        msg && h("div", { role: "status" }, h(Nota, { c: msg[0] }, msg[1])),
        h("details", { className: "vl-mas" }, h("summary", null, "Crear el usuario de alguien o darle una contraseña nueva"),
          h("ol", { className: "ac-pasos" },
            h("li", null, "Abre ", h("a", { href: USUARIOS, target: "_blank", rel: "noopener" }, "la lista de usuarios de Supabase"), "."),
            h("li", null, "Si la persona ya aparece y no sabe su contraseña, bórrala de esa lista. Aquí no pierde nada: sus permisos van con el email."),
            h("li", null, "Pulsa «Add user» y «Create new user». Pon el mismo email que aquí y una contraseña, y deja marcado «Auto Confirm User»."),
            h("li", null, "Dale la contraseña en persona.")))),
      h(Card, { titulo: "Pedir usuario para abrir el panel" },
        h("p", { className: "vl-gris" }, "Ahora, los ordenadores que ya estaban preparados abren el panel entero sin usuario. Actívalo cuando todos tengan su contraseña: hasta entonces, el permiso de «Entrenador» solo se aplica a quien entra con su usuario."),
        obliga !== null && h("label", { className: "vl-check" }, h("input", { type: "checkbox", checked: obliga, disabled: !obliga && !conexion, onChange: (e) => cambiarObliga(e.target.checked) }), "Pedir siempre usuario y contraseña"),
        !conexion && h(Nota, { c: "ojo" }, "Primero tiene que guardarse la conexión con AimHarder: abre el panel con tu usuario en el ordenador donde sincronizas y espera a que cargue la agenda.")));
  }

  /* ---------- cuenta de Google de este ordenador ---------- */
  function CuentaGoogle() {
    const [cuenta, setCuenta] = useState(() => { try { return localStorage.getItem("axis-google-cuenta") || ""; } catch (e) { return ""; } });
    return h("div", { className: "vl-page ac-google" }, h(Card, { titulo: "Cuenta de Google de este ordenador" },
      h("div", { className: "vl-barra" }, h("span", null, cuenta ? h("b", null, cuenta) : "Todavía no se ha elegido ninguna."),
        cuenta && h(Btn, { onClick: () => { if (window.FacturasDrive && FacturasDrive.olvidarCuenta) FacturasDrive.olvidarCuenta(); if (window.AxisGcal && AxisGcal.olvidarCuenta) AxisGcal.olvidarCuenta(); setCuenta(""); } }, "Usar otra cuenta")),
      h("p", { className: "vl-gris" }, "Es independiente de tu usuario del panel: usa la cuenta de Axis, no la tuya personal. El panel solo lee las facturas de la carpeta de gastos e ingresos; no puede borrar ni cambiar nada de Drive.")));
  }

  window.AxisAccesos = { Puerta, Accesos, CuentaGoogle, salir };
})();
