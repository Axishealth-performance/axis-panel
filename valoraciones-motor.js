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
 */
(function (raiz) {
  "use strict";
  const U = "No evaluado", NA = "No aplicable";
  const semText = { gray: "Gris · indeterminado/no evaluado", green: "Verde · suficiente para la tarea", amber: "Ámbar · requiere contraste", red: "Rojo · limitación funcional relevante" };
  const ETIQUETAS = { age: "Edad", experience: "Experiencia", activity: "Actividad", work: "Contexto laboral", availability: "Disponibilidad", sleep: "Sueño", stress: "Estrés", history: "Antecedentes", meds: "Condiciones / restricciones", current: "Tratamiento actual", pain: "Molestias", screen: "Cribado", safety: "Seguridad", safetyNote: "Justificación" };

  const fresh = () => ({ profile: { service: "The AXIS Club", age: "", goals: "", experience: "", activity: "", work: "", availability: "", sleep: "", stress: "", history: "", meds: "", current: "", pain: "", screen: "Pendiente", safety: "Pendiente", safetyNote: "" }, informado: false, posture: {}, records: {}, contrasts: [], analytics: [], deferred: {}, budget: 45, validation: { name: "", decision: "Pendiente", notes: "" }, elapsed: 0 });
  const rec = () => ({ status: "No evaluado", fields: {}, consistency: "No evaluada", symptoms: "No evaluados", detail: "", checkpointState: "No evaluados", checks: [], notes: "", reason: "" });
  const sides = (g) => g.side ? ["Derecha", "Izquierda"] : ["Bilateral"];
  const rid = (g, side) => g.id + "|" + side;
  const real = (r) => r.status === "Realizado";
  const observed = (v) => v && v !== U && v !== NA && v !== "No evaluada" && v !== "Indeterminado";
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
    const comunes = G.filter((g) => g.core).length;
    const prueba = (id) => G.find((g) => g.id === id);
    const de = (s, g, side) => s.records[rid(g, side)] || rec();
    const allRecords = (s) => G.flatMap((g) => sides(g).map((side) => ({ g, side, r: de(s, g, side) })));
    const campos = (g, r) => g.fields.filter((f) => observed(r.fields[f.label])).map((f) => [f.label, r.fields[f.label]]);

    const safetyHold = (s) => s.profile.safety !== "Continuar según criterio profesional" || s.profile.screen !== "Revisado por profesional" || !s.profile.safetyNote.trim() || allRecords(s).some(({ r }) => real(r) && r.symptoms === "Con síntomas") || s.contrasts.some((c) => c.symptoms === "Con síntomas") || s.analytics.some((a) => a.symptoms === "Con síntomas");

    const findings = (s) => allRecords(s).filter(({ r, g }) => isValid(r, g)).flatMap(({ g, side, r }) => [
      ...campos(g, r).map(([k, v]) => ({ id: g.id, side, text: k + ": " + v, source: g.name })),
      ...r.checks.filter((c) => c.behavior && c.side && c.phase).map((c) => ({ id: g.id, side, text: c.behavior + " · " + c.side + " · " + c.phase + " · " + c.consistency, source: g.name }))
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
        checks(r).map((c) => c.behavior + " / " + c.side + " / " + c.phase + " / " + c.consistency).join("; "),
        "Consistencia: " + r.consistency + " | Síntomas: " + r.symptoms + (r.detail ? " — " + r.detail : ""),
        r.notes ? "Observaciones: " + r.notes : ""
      ].filter(Boolean).join("\n")).join("\n\n");
      const postpone = rs.filter(({ r }) => !real(r)).map(({ g, side, r }) => g.id + (g.side ? " " + side : "") + ": " + r.status + (r.reason ? " (" + r.reason + ")" : "")).join("; ");
      const hypotheses = e.h.map((h) => h.title + " — " + h.status + "; fuentes: " + h.hits.map((x) => x.id + " " + x.side + " " + x.text).join("; ") + ". No establece causalidad.").join("\n\n");
      const cs = s.contrasts.map((c) => c.test + " " + c.side + " | Basal: " + (c.base || "pendiente") + " | " + (c.mod || "pendiente") + " → " + (c.response || "pendiente") + " | Síntomas: " + (c.symptoms + " " + c.detail).trim() + (c.note ? " | " + c.note : "")).join("\n");
      const an = s.analytics.map((a) => (a.name || "Sin prueba") + " " + a.side + " | " + (a.result || "pendiente") + " | " + semText[a.semaphore] + " | " + a.mode + " | Síntomas: " + (a.symptoms + " " + a.detail).trim() + (a.note ? " | " + a.note : "")).join("\n");
      const nombreClave = (k) => { const [t, id] = [k.slice(0, k.indexOf(":")), k.slice(k.indexOf(":") + 1)]; const g = t === "Global" && prueba(id); return t + " " + (g ? g.id + " " + g.name : id); };
      const decisions = (e.hold ? "SEGURIDAD: no emitir decisiones de continuidad; revisión profesional necesaria." : "Seguridad revisada; verificar contexto y respuesta.") + "\n" + (valid ? s.validation.decision + " — " + s.validation.notes : "Decisiones pendientes: " + ve.join(" | ")) + "\n" + (e.q.length ? "Posibles pruebas pendientes: " + e.q.map((q) => nombreClave(q.key)).join("; ") : "Sin nuevas sugerencias automáticas con los datos actuales.") + "\nAplazados: " + (Object.entries(s.deferred).map(([k, v]) => nombreClave(k) + " — " + v).join("; ") || "Ninguno");
      const postura = P.filter((f) => observed(s.posture[f.label])).map((f) => f.label + ": " + s.posture[f.label]).concat((s.posture.notes || "").trim() ? ["Observaciones: " + s.posture.notes] : []).join("\n");
      const assess = head + "\nANAMNESIS\nObjetivo: " + (p.goals || "No registrado") + "\n" + Object.keys(ETIQUETAS).filter((k) => p[k]).map((k) => ETIQUETAS[k] + ": " + p[k]).join("\n") + "\n\nOBSERVACIONES POSTURALES (orientaciones, no capacidades)\n" + (postura || "No evaluadas") + "\n\nOBSERVACIONES GLOBALES\n" + (obs || "Sin registros descriptivos válidos.") + "\n\nNo evaluados / omitidos: " + (postpone || "Ninguno") + "\nIncompletos: " + (incomplete.map((x) => x.g.id + " " + x.side).join(", ") || "Ninguno") + "\n\nCONTRASTES (respuesta a una modificación, no causa)\n" + (cs || "No realizados") + "\n\nANALÍTICOS CUALITATIVOS\n" + (an || "No realizados") + "\n\nHIPÓTESIS PENDIENTES DE INTERPRETACIÓN\nHipótesis posturales manuales: " + (s.posture.hypotheses || "No registradas") + "\n" + (hypotheses || "Sin hipótesis sustentadas por el registro.") + "\n\nDECISIONES\n" + decisions;
      const coach = head + "\nOBJETIVO\n" + (p.goals || "Pendiente") + "\n\nOBSERVACIONES RELEVANTES\n" + (tested.map(({ g, side, r }) => g.name + (g.side ? " " + side : "") + ": " + (checks(r).map((c) => c.behavior + " " + c.side + " (" + c.phase + ")").join(", ") || campos(g, r).map(([k, v]) => k + ": " + v).slice(0, 2).join("; ") || r.notes) + " | síntomas: " + r.symptoms).join("\n") || "Sin datos suficientes") + "\n\nHIPÓTESIS (no diagnósticos)\n" + (e.h.map((h) => h.title + " [" + h.ids.join(", ") + "]").join("\n") || "Ninguna generada") + "\n\nDECISIONES Y ADAPTACIONES\n" + decisions + "\nNo se prescribe ejercicio, carga ni EDW. Las adaptaciones durante la sesión requieren decisión del coach.";
      const athlete = head + "\nTU OBJETIVO\n" + (p.goals || "Por concretar con tu entrenador") + "\n\nLO QUE HEMOS OBSERVADO\n" + (tested.length ? tested.map(({ g, side, r }) => g.name + (g.side ? " (" + side + ")" : "") + ": " + (checks(r).length ? checks(r).map((c) => c.behavior + " " + c.side).join(", ") : "movimiento observado; " + (r.symptoms === "Sin síntomas" ? "sin síntomas registrados" : "respuesta pendiente de revisar")) + ".").join("\n") : "Todavía no hay resultados suficientes para describir tus movimientos.") + "\n\nLO QUE QUEREMOS ENTENDER\n" + (e.h.length ? "Vamos a comparar algunas tareas para entender cómo te organizas al moverte. Estas observaciones no significan que exista una lesión." : "Completaremos la valoración antes de interpretar el movimiento.") + "\n\nSIGUIENTES PASOS\n" + (e.hold ? "El profesional debe revisar la seguridad antes de decidir cómo continuar." : valid ? "Tu equipo revisará contigo la decisión: " + s.validation.decision + "." : "Tu equipo revisará los resultados contigo antes de decidir las adaptaciones.") + "\nNo es un diagnóstico ni una predicción de lesión.";
      return [assess, coach, athlete];
    }
    return { G, A, C, P, RULES, comunes, prueba, safetyHold, findings, engine, coreProgress, validationErrors, reports };
  }

  const api = { U, semText, fresh, rec, sides, rid, errors, isValid, observed, crear };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else raiz.AxisValMotor = api;
})(typeof window !== "undefined" ? window : globalThis);
