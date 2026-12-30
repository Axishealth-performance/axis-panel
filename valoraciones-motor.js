/* Motor de las valoraciones (AXIS Adaptive Assessment System), trasladado de la V1.0 de Marc.
 *
 * El catálogo (pruebas, instrucciones, opciones y reglas) NO está aquí: es material interno de
 * Axis y se lee de Supabase (tabla val_catalogo) con sesión iniciada. Cada valoración recuerda la
 * versión del catálogo con la que se hizo.
 *
 * Son reglas fijas, no IA: organizan posibles contrastes, no diagnostican ni confirman causas.
 * Diferencias con la V1.0 (ninguna cambia las hipótesis ni las pruebas sugeridas):
 *   - el nº de referencias comunes sale del catálogo, no es un 6 fijo;
 *   - los informes siguen el orden del catálogo y omiten los checkpoints a medio rellenar;
 *   - los textos dejan de decir «ficticio»/«demostración» y añaden la fecha;
 *   - con clientes reales hay que confirmar que están informados antes de cerrar.
 * Añadido después (catálogo 1.1, a petición de Marc): la postura propone qué mirar en movimiento
 * (zonas), sin crear hipótesis por sí sola, y los informes de sala y de cliente salen del plan.
 */
(function (raiz) {
  "use strict";
  const U = "No evaluado", NA = "No aplicable";
  const semText = { gray: "Gris · indeterminado/no evaluado", green: "Verde · suficiente para la tarea", amber: "Ámbar · requiere contraste", red: "Rojo · limitación funcional relevante" };
  const ETIQUETAS = { age: "Edad", experience: "Experiencia", activity: "Actividad", work: "Contexto laboral", availability: "Disponibilidad", sleep: "Sueño", stress: "Estrés", history: "Lesiones y cirugías anteriores", meds: "Patologías, medicación y restricciones", current: "Tratamiento actual", pain: "Lesiones y molestias actuales", screen: "Cribado", safety: "Seguridad", safetyNote: "Justificación" };

  const fresh = () => ({ profile: { service: "The AXIS Club", age: "", goals: "", experience: "", activity: "", work: "", availability: "", sleep: "", stress: "", history: "", meds: "", current: "", pain: "", screen: "Pendiente", safety: "Pendiente", safetyNote: "" }, informado: false, posture: {}, records: {}, contrasts: [], analytics: [], deferred: {}, budget: 45, plan: { movimiento: "", sala: "", cliente: "" }, validation: { name: "", decision: "Pendiente", notes: "" }, elapsed: 0 });
  const rec = () => ({ status: "No evaluado", fields: {}, consistency: "No evaluada", symptoms: "No evaluados", detail: "", checkpointState: "No evaluados", checks: [], notes: "", reason: "" });
  const sides = (g) => g.side ? ["Derecha", "Izquierda"] : ["Bilateral"];
  const rid = (g, side) => g.id + "|" + side;
  const real = (r) => r.status === "Realizado";
  const observed = (v) => v && v !== U && v !== NA && v !== "No evaluada" && v !== "Indeterminado";
  const lineas = (x) => String(x || "").split("\n").map((l) => l.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean).map((l) => "- " + l).join("\n");
  const completo = (c) => !!(c.behavior && c.side && c.phase && c.consistency);

  function errors(r, g) {
    if (r.status === "No evaluado") return [];
    if (r.status !== "Realizado") return r.reason.trim() ? [] : ["Indica el motivo de no realización."];
    const e = [];
    if (!Object.values(r.fields).some(observed) && !r.checks.some((c) => c.behavior) && !r.notes.trim()) e.push("Registra al menos una observación descriptiva.");
    if (r.symptoms === "Con síntomas" && !r.detail.trim()) e.push("Describe los síntomas.");
    if (r.symptoms === "No evaluados") e.push("Registra si hubo síntomas (o deja el registro preliminar).");
    if (r.checkpointState === "Hallazgos registrados" && !r.checks.length) e.push("Añade un checkpoint o cambia el estado.");
    if (r.checks.length && r.checkpointState !== "Hallazgos registrados") e.push("El estado de checkpoints no coincide.");
    r.checks.forEach((c, i) => { if (!c.behavior || !g.checks.includes(c.behavior) || !c.side || !g.phases.includes(c.phase) || !c.consistency) e.push("Completa checkpoint " + (i + 1) + " (conducta, lado, fase y consistencia)."); });
    return e;
  }
  const isValid = (r, g) => real(r) && !errors(r, g).length;

  // cat: { G, A, C, P, RULES } tal como está en val_catalogo.datos
  function crear(cat) {
    const { G, A, C, P } = cat;
    const RULES = cat.RULES.map((r) => ({ ...r, match: new RegExp(r.match, "i") }));
    const POSTURA = ((cat.POSTURA || {}).reglas || []).map((z) => ({ ...z, match: new RegExp(z.match, "i"), title: RULES.find((x) => x.key === z.key).title }));
    const PALABRAS = { checks: {}, campos: [], ...(cat.CLIENTE || {}) }, FRASES = PALABRAS.campos.map(([m, f]) => [new RegExp(m), f]);
    const comunes = G.filter((g) => g.core).length;
    const prueba = (id) => G.find((g) => g.id === id);
    const de = (s, g, side) => s.records[rid(g, side)] || rec();
    const allRecords = (s) => G.flatMap((g) => sides(g).map((side) => ({ g, side, r: de(s, g, side) })));
    const campos = (g, r) => g.fields.filter((f) => observed(r.fields[f.label])).map((f) => [f.label, r.fields[f.label]]);

    const safetyHold = (s) => s.profile.safety !== "Continuar según criterio profesional" || s.profile.screen !== "Revisado por profesional" || !s.profile.safetyNote.trim() || allRecords(s).some(({ r }) => real(r) && r.symptoms === "Con síntomas") || s.contrasts.some((c) => c.symptoms === "Con síntomas") || s.analytics.some((a) => a.symptoms === "Con síntomas");

    const findings = (s) => allRecords(s).filter(({ r, g }) => isValid(r, g)).flatMap(({ g, side, r }) => [
      ...campos(g, r).map(([k, v]) => ({ id: g.id, side, text: k + ": " + v, source: g.name })),
      ...r.checks.filter((c) => c.behavior && c.side && c.phase).map((c) => ({ id: g.id, side, text: [c.behavior, c.side, c.phase, c.consistency].filter((x) => x !== "No evaluada").join(" · "), source: g.name }))
    ]);

    function engine(s) {
      const f = findings(s);
      const h = RULES.map((rule) => {
        const hits = f.filter((x) => rule.match.test(x.text) && !/desplazamiento lateral: ninguno|equilibrio: estable/i.test(x.text));
        const ids = [...new Set(hits.map((x) => x.id))];
        const sintomasOk = (x) => x.symptoms !== "No evaluados" && (x.symptoms !== "Con síntomas" || x.detail.trim());
        const linkedC = s.contrasts.filter((c) => c.hyp === rule.key && c.test && c.base.trim() && c.mod && c.response && sintomasOk(c));
        const linkedA = s.analytics.filter((a) => a.hyp === rule.key && a.name && a.result && sintomasOk(a));
        return { ...rule, hits, ids, linkedC, linkedA, status: linkedC.length || linkedA.length ? "Contraste registrado · interpretar" : ids.length > 1 ? "Convergencia descriptiva" : "Hipótesis inicial" };
      }).filter((x) => x.hits.length).sort((a, b) => b.ids.length - a.ids.length || b.hits.length - a.hits.length);
      const q = [];
      const add = (type, id, x, mins) => { const key = type + ":" + id; if (!q.some((y) => y.key === key) && !s.deferred[key]) q.push({ type, id, key, hyp: x.key, why: x.title, mins }); };
      h.forEach((x) => {
        x.g.forEach((id) => { const g = prueba(id); if (!sides(g).every((side) => isValid(de(s, g, side), g))) add("Global", id, x, 3); });
        if (!x.linkedC.length) add("Contraste", x.c, x, 2);
        x.a.forEach((name) => { if (!x.linkedA.some((a) => a.name === name)) add("Analítico", name, x, 2); });
      });
      return { h, q, hold: safetyHold(s) };
    }

    // Qué mirar en movimiento según la postura. Orienta la observación: no genera hipótesis ni las confirma.
    function zonas(s) {
      const vistas = P.filter((f) => observed(s.posture[f.label])).map((f) => f.label + ": " + s.posture[f.label]);
      const h = engine(s).h;
      return POSTURA.map((z) => ({ ...z, hits: vistas.filter((t) => z.match.test(t)) })).filter((z) => z.hits.length).map((z) => ({ ...z,
        estado: h.some((x) => x.key === z.key) ? "También se ve en movimiento"
          : z.g.every((id) => { const g = prueba(id); return sides(g).every((side) => isValid(de(s, g, side), g)); }) ? "No se ha visto en movimiento" : "Por comprobar" }));
    }

    const coreProgress = (s) => G.filter((g) => g.core && sides(g).every((side) => { const r = de(s, g, side); return r.status !== "No evaluado" && !errors(r, g).length; })).length;

    // info: { nombre, ficticio, fecha }
    function validationErrors(s, info) {
      const e = [];
      if (!s.profile.goals.trim()) e.push("Objetivo pendiente.");
      if (info && !info.ficticio && !s.informado) e.push("Falta confirmar que el cliente está informado y acepta que se guarden sus datos de salud (Anamnesis).");
      if (s.profile.safety === "Pendiente" || s.profile.screen === "Pendiente" || !s.profile.safetyNote.trim()) e.push("Revisión de seguridad pendiente.");
      if (coreProgress(s) < comunes) e.push("Resuelve los " + comunes + " globales comunes (realizado o motivo de omisión).");
      allRecords(s).forEach(({ g, side, r }) => errors(r, g).forEach((x) => e.push(g.id + " " + side + ": " + x)));
      s.analytics.forEach((a, i) => { if (!a.name || !a.result || a.semaphore === "green" && a.result !== "Suficiente para la tarea" || a.semaphore === "red" && (a.result === "Suficiente para la tarea" || a.result === "Indeterminada") || !a.symptoms || a.symptoms === "No evaluados" || a.symptoms === "Con síntomas" && !a.detail.trim()) e.push("Analítico " + (i + 1) + ": registro incompleto o semáforo que no cuadra con el resultado."); });
      s.contrasts.forEach((c, i) => { const g = prueba(c.test); if (!c.test || g && g.side && c.side === "Bilateral" || !c.base.trim() || !c.mod || !c.response || c.symptoms === "No evaluados" || c.symptoms === "Con síntomas" && !c.detail.trim()) e.push("Contraste " + (i + 1) + ": registro incompleto."); });
      if (!s.validation.name.trim() || !s.validation.notes.trim() || s.validation.decision === "Pendiente") e.push("Validación profesional pendiente.");
      if (safetyHold(s) && s.validation.decision === "Validado para Club / 1:1") e.push("No se puede validar continuidad con seguridad o síntomas pendientes.");
      return e;
    }

    const lado = (x) => x === "Bilateral" || x === "Central" || x === "Indeterminada" ? "" : " " + x.toLowerCase();
    // El lado va dentro de la frase («la rodilla derecha…»), no colgado al final. Las reglas están en el catálogo: unas para el
    // lado del hallazgo y otras para el lado con el que se hizo la prueba. Un catálogo antiguo sin reglas lo pone entre paréntesis.
    const LADOS = PALABRAS.lados || {};
    const conLado = (frase, reglas, l, si) => {
      const r = (reglas || []).find(([m]) => new RegExp(m).test(frase));
      return r ? frase.replace(new RegExp(r[0]), r[1].replace("{o}", l === "Derecha" ? "derecho" : "izquierdo").replace("{a}", l.toLowerCase())) : frase + si;
    };
    // Lo registrado en cada movimiento, dicho para el cliente.
    function movimientos(s) {
      const hechos = allRecords(s).filter(({ g, r }) => isValid(r, g)), h = engine(s).h;
      const lista = G.map((g) => {
        const suyos = hechos.filter((x) => x.g === g);
        const cosas = suyos.flatMap(({ side, r }) => {
          const alHacerla = (f) => g.side && lado(side) ? conLado(f, (LADOS.prueba || {})[g.side], side, " (" + g.side.toLowerCase() + lado(side) + ")") : f;
          return campos(g, r).map(([k, v]) => (FRASES.find(([m]) => m.test(k + ": " + v)) || [])[1]).filter(Boolean).map(alHacerla)
            .concat(r.checks.filter(completo).map((c) => { const f = PALABRAS.checks[c.behavior] || c.behavior; return lado(c.side) ? conLado(f, LADOS.hallazgo, c.side, " (lado " + (c.side === "Derecha" ? "derecho" : "izquierdo") + ")") : alHacerla(f); }));
        });
        // Si algo ha dado una hipótesis pero no tiene frase propia, al menos se dice en qué nos fijamos.
        if (suyos.length && !cosas.length) h.filter((x) => x.ids.includes(g.id)).forEach((x) => { const n = x.cliente || x.title; cosas.push("Nos fijamos en " + n[0].toLowerCase() + n.slice(1)); });
        return suyos.length && { id: g.id, nombre: g.cliente || g.name, cosas: [...new Set(cosas)], molesta: suyos.some((x) => x.r.symptoms === "Con síntomas") };
      }).filter(Boolean);
      const destaca = (x) => x.cosas.length > 0 || x.molesta;
      return { lista, con: lista.filter(destaca), sin: lista.filter((x) => !destaca(x)) };
    }
    // Lado del cuerpo de cada hallazgo, si lo tiene.
    const ladoDe = (x) => { const m = x.text.match(/ · (Derecha|Izquierda)( · |$)/) || x.text.match(/(derecho|izquierdo): /); return m ? (/^der/i.test(m[1]) ? "Derecha" : "Izquierda") : x.side === "Bilateral" ? "" : x.side; };
    const puntosDe = (x) => lineas(x).split("\n").filter(Boolean).map((l) => l.slice(2));
    function paraCliente(s, info) {
      const plan = { movimiento: "", cliente: "", ...(s.plan || {}) }, m = movimientos(s);
      return {
        nombre: info.nombre, fecha: info.fecha, servicio: s.profile.service, prueba: !!info.ficticio, borrador: validationErrors(s, info).length > 0,
        objetivo: s.profile.goals.trim(), mensaje: plan.cliente.trim(), movimientos: m.con.concat(m.sin).map((x) => ({ ...x, bien: !m.con.includes(x) })),
        zonas: engine(s).h.map((h) => ({ key: h.key, nombre: h.cliente || h.title, lados: [...new Set(h.hits.map(ladoDe).filter(Boolean))] })),
        trabajo: puntosDe(plan.movimiento),
        referente: info.referente || "", proxima: info.proxima || ""
      };
    }

    function reports(s, info) {
      const e = engine(s), ve = validationErrors(s, info), p = s.profile, valid = !ve.length;
      const head = "AXIS · " + info.nombre + " | " + p.service + " | " + info.fecha + "\n" + (info.ficticio ? "CASO DE PRUEBA · datos ficticios\n" : "") + (valid ? "Revisado por profesional" : "PRELIMINAR · pendiente de validación profesional") + "\n";
      const rs = allRecords(s);
      const checks = (r) => r.checks.filter(completo);
      const tested = rs.filter(({ g, r }) => real(r) && (campos(g, r).length || checks(r).length || r.notes.trim()));
      const incomplete = rs.filter(({ g, r }) => real(r) && errors(r, g).length);
      const obs = tested.map(({ g, side, r }) => [
        g.id + " " + g.name + (g.side ? " (" + g.side + ": " + side + ")" : ""),
        campos(g, r).map(([k, v]) => k + ": " + v).join("; "),
        checks(r).map((c) => [c.behavior, c.side, c.phase, c.consistency].filter((x) => x !== "No evaluada").join(" / ")).join("; "),
        (r.consistency === "No evaluada" ? "" : "Consistencia: " + r.consistency + " | ") + "Síntomas: " + r.symptoms + (r.detail ? " — " + r.detail : ""),
        r.notes ? "Observaciones: " + r.notes : ""
      ].filter(Boolean).join("\n")).join("\n\n");
      const postpone = rs.filter(({ r }) => !real(r)).map(({ g, side, r }) => g.id + (g.side ? " " + side : "") + ": " + r.status + (r.reason ? " (" + r.reason + ")" : "")).join("; ");
      const hypotheses = e.h.map((h) => h.title + " — " + h.status + "; fuentes: " + h.hits.map((x) => x.id + " " + x.side + " " + x.text).join("; ") + ". No establece causalidad.").join("\n\n");
      const cs = s.contrasts.map((c) => c.test + " " + c.side + " | Basal: " + (c.base || "pendiente") + " | " + (c.mod || "pendiente") + " → " + (c.response || "pendiente") + " | Síntomas: " + (c.symptoms + " " + c.detail).trim() + (c.note ? " | " + c.note : "")).join("\n");
      const an = s.analytics.map((a) => (a.name || "Sin prueba") + " " + a.side + " | " + (a.result || "pendiente") + " | " + semText[a.semaphore] + " | " + a.mode + " | Síntomas: " + (a.symptoms + " " + a.detail).trim() + (a.note ? " | " + a.note : "")).join("\n");
      const nombreClave = (k) => { const [t, id] = [k.slice(0, k.indexOf(":")), k.slice(k.indexOf(":") + 1)]; const g = t === "Global" && prueba(id); return t + " " + (g ? g.id + " " + g.name : id); };
      const decisions = (e.hold ? "SEGURIDAD: no emitir decisiones de continuidad; revisión profesional necesaria." : "Seguridad revisada; verificar contexto y respuesta.") + "\n" + (valid ? s.validation.decision + " — " + s.validation.notes : "Decisiones pendientes: " + ve.join(" | ")) + "\n" + (e.q.length ? "Posibles pruebas pendientes: " + e.q.map((q) => nombreClave(q.key)).join("; ") : "Sin nuevas sugerencias automáticas con los datos actuales.") + "\nAplazados: " + (Object.entries(s.deferred).map(([k, v]) => nombreClave(k) + " — " + v).join("; ") || "Ninguno");
      const postura = P.filter((f) => observed(s.posture[f.label])).map((f) => f.label + ": " + s.posture[f.label]).concat((s.posture.notes || "").trim() ? ["Observaciones: " + s.posture.notes] : []).join("\n");
      const plan = { movimiento: "", sala: "", cliente: "", ...(s.plan || {}) };
      const z = zonas(s), club = p.service === "The AXIS Club";
      const bloque = (titulo, texto) => texto ? "\n\n" + titulo + "\n" + texto : "";
      const seguimiento = [info.referente && "Profesional referente: " + info.referente, info.ultima && "Última reunión: " + info.ultima, info.proxima && "Próxima reunión: " + info.proxima].filter(Boolean).join("\n");
      const planTecnico = bloque("OBJETIVOS DE MOVIMIENTO", lineas(plan.movimiento));

      const assess = head + "\nANAMNESIS\nObjetivo: " + (p.goals || "No registrado") + "\n" + Object.keys(ETIQUETAS).filter((k) => p[k]).map((k) => ETIQUETAS[k] + ": " + p[k]).join("\n") + "\n\nOBSERVACIONES POSTURALES (orientaciones, no capacidades)\n" + (postura || "No evaluadas") + bloque("QUÉ COMPROBAR SEGÚN LA POSTURA (orientativo)", z.map((x) => x.title + " — " + x.estado + "; por: " + x.hits.join(", ")).join("\n")) + "\n\nOBSERVACIONES GLOBALES\n" + (obs || "Sin registros descriptivos válidos.") + "\n\nNo evaluados / omitidos: " + (postpone || "Ninguno") + "\nIncompletos: " + (incomplete.map((x) => x.g.id + " " + x.side).join(", ") || "Ninguno") + "\n\nCONTRASTES (respuesta a una modificación, no causa)\n" + (cs || "No realizados") + "\n\nANALÍTICOS CUALITATIVOS\n" + (an || "No realizados") + "\n\nHIPÓTESIS PENDIENTES DE INTERPRETACIÓN\nHipótesis posturales manuales: " + (s.posture.hypotheses || "No registradas") + "\n" + (hypotheses || "Sin hipótesis sustentadas por el registro.") + planTecnico + bloque("EN SALA", lineas(plan.sala)) + "\n\nDECISIONES\n" + decisions + bloque("SEGUIMIENTO", seguimiento);

      // Informe de sala: corto para el Club; en entrenamiento personal se añade el detalle.
      const visto = (h) => [...new Set(h.hits.map((x) => x.source + ": " + x.text.split(" · ").slice(0, 3).join(", ")))];
      const puntos = e.h.slice(0, club ? 3 : e.h.length).map((h) => "- " + h.title + (h.ids.length > 1 ? " (en " + h.ids.length + " pruebas)" : "") + "\n" + visto(h).slice(0, club ? 2 : 99).map((x) => "   " + x).join("\n")).join("\n");
      const lesiones = [["Ahora", p.pain], ["Antes", p.history], ["Patologías y restricciones", p.meds]].filter(([, v]) => v && v.trim()).map(([k, v]) => k + ": " + v.trim()).join("\n");
      const sintomas = rs.filter(({ r }) => real(r) && r.symptoms === "Con síntomas").map(({ g, side, r }) => "- " + g.name + (g.side ? lado(side) : "") + ": " + (r.detail || "sin detallar"))
        .concat([...s.contrasts.map((c) => [c.mod || "Contraste", c]), ...s.analytics.map((a) => [a.name || "Analítico", a])].filter(([, x]) => x.symptoms === "Con síntomas").map(([n, x]) => "- " + n + ": " + (x.detail || "sin detallar"))).join("\n");
      const coach = head + (e.hold ? "SEGURIDAD PENDIENTE: consulta al profesional antes de que entrene.\n" : "") + "\nOBJETIVO\n" + (p.goals || "Pendiente")
        + "\n\nLESIONES Y MOLESTIAS\n" + (lesiones || "Nada registrado") + bloque("SÍNTOMAS DURANTE LA VALORACIÓN", sintomas)
        + "\n\nEN QUÉ FIJARTE\n" + (puntos || (tested.length ? "Sin puntos destacados con lo registrado." : "Sin datos suficientes todavía."))
        + "\n\nQUÉ TRABAJAR\n" + (lineas(plan.movimiento) || "Pendiente de que lo defina el profesional.")
        + bloque(club ? "EN CLASE" : "EN SESIÓN", lineas(plan.sala))
        + (club ? "" : bloque("CONTRASTES", cs) + bloque("ANALÍTICOS", s.analytics.map((a) => "- " + (a.name || "Sin prueba") + lado(a.side) + ": " + (a.result || "pendiente") + " · " + semText[a.semaphore].split(" · ")[0]).join("\n")) + bloque("QUEDA POR MIRAR", e.q.map((q) => "- " + nombreClave(q.key)).join("\n")))
        + "\n\nDECISIÓN\n" + (valid ? s.validation.decision + (s.validation.notes ? "\n" + s.validation.notes : "") : "Pendiente de validar.") + bloque("SEGUIMIENTO", seguimiento);

      // Informe del cliente: sin nombres técnicos ni hipótesis clínicas. El PDF usa estos mismos datos.
      const { con, sin } = movimientos(s);
      const hallazgos = con.map((x) => "- " + x.nombre + ": " + x.cosas.concat(x.molesta ? ["Notaste molestias"] : []).join(". ") + ".").concat(sin.length ? ["- Sin nada concreto que destacar en: " + sin.map((x) => x.nombre.toLowerCase()).join(", ") + "."] : []).join("\n");
      const athlete = "AXIS · " + info.nombre + " | " + p.service + " | " + info.fecha + "\n" + (info.ficticio ? "CASO DE PRUEBA · datos ficticios\n" : "") + (valid ? "" : "BORRADOR · tu entrenador todavía lo está revisando\n")
        + "\nLO QUE QUIERES CONSEGUIR\n" + (p.goals || "Lo concretamos contigo.")
        + "\n\nCÓMO TE MUEVES HOY\n" + (plan.cliente.trim() ? plan.cliente.trim() + (hallazgos ? "\n\n" : "") : "") + (hallazgos || (plan.cliente.trim() ? "" : "Todavía no hemos terminado de ver cómo te mueves."))
        + bloque("LO QUE QUEREMOS ENTENDER", e.h.map((h) => "- " + (h.cliente || h.title)).join("\n"))
        + "\n\nTUS LÍNEAS DE TRABAJO\n" + (lineas(plan.movimiento) || "Lo decidimos contigo cuando terminemos de revisar la valoración.")
        + bloque("LIVE IN LOOP", info.proxima ? "Nos reunimos contigo el " + info.proxima + (info.referente ? ", con " + info.referente : "") + "." : info.referente ? "Tu referente es " + info.referente + "." : "")
        + "\n\nEsto describe cómo te mueves hoy: es la base de tu plan, no un examen ni un diagnóstico médico. Si algo te molesta, escríbenos y lo vemos.";
      return [assess, coach, athlete];
    }
    return { G, A, C, P, RULES, POSTURA, propuesta: !!cat.POSTURA && cat.POSTURA.estado === "propuesta", comunes, zonas, paraCliente, prueba, safetyHold, findings, engine, coreProgress, validationErrors, reports };
  }

  const api = { U, semText, fresh, rec, sides, rid, errors, isValid, observed, crear };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else raiz.AxisValMotor = api;
})(typeof window !== "undefined" ? window : globalThis);
