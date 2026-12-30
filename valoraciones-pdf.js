/* PDF de la valoración para el cliente, con la luz verde de AXIS y la letra del panel.
 *
 * Las páginas se dibujan una sola vez, en SVG: es lo que se ve en pantalla y lo que se convierte en
 * PDF (con letra de verdad, no una foto). Los datos vienen de paraCliente() en valoraciones-motor.js.
 * No hay notas, recuentos ni porcentajes, porque la valoración es
 * cualitativa. Las librerías del PDF y las letras solo se descargan al pedir el primer PDF.
 */
(function () {
  "use strict";
  const W = 595, H = 842, M = 36, A = W - 2 * M, PIE = 46;
  const C = { tinta: "#12211B", verde: "#2F6F6D", suave: "#E3F0EF", fondo: "#F1F5F3", gris: "#5A6B63", linea: "#E3E9E6", ambar: "#E9A23B", ambarSuave: "#FDF0DC", ambarTexto: "#7A4F00", blanco: "#FFFFFF" };
  const LETRAS = { r: ["Barlow", 400, "Barlow-Regular"], m: ["Barlow", 500, "Barlow-Medium"], s: ["Barlow", 600, "Barlow-SemiBold"], b: ["Barlow", 700, "Barlow-Bold"] };
  const LIBS = [
    ["https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js", "sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3"],
    ["https://cdn.jsdelivr.net/npm/svg2pdf.js@2.10.0/dist/svg2pdf.umd.min.js", "sha384-uCkUorHW/3lY1k/+cq68yyQlxSr6/G2ukOrGX4/rYZcOJB1li7krlvT0FMN+2lQL"]
  ];
  const lienzo = document.createElement("canvas").getContext("2d");
  const fondos = {}, LOGO = [128, 38];
  let logo = "", cargadas = 0, recortes = 0, enPdf = false;

  const limpio = (t) => String(t == null ? "" : t).replace(/\s*[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200D\uFE0F]+/gu, "").replace(/→/g, "›").replace(/[\u0000-\u0008\u000B-\u001F]/g, " ");
  const esc = (t) => limpio(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const n1 = (x) => Math.round(x * 100) / 100;
  const ancho = (t, l, z) => { lienzo.font = `${LETRAS[l][1]} ${z}px "${LETRAS[l][0]}"`; return lienzo.measureText(limpio(t)).width; };
  // Parte un texto en líneas que caben. Si pasa de `max` líneas, corta con puntos suspensivos.
  function partir(t, l, z, w, max) {
    const out = [];
    for (const parrafo of limpio(t).split("\n")) {
      let linea = "";
      for (let p of parrafo.split(/\s+/).filter(Boolean)) {
        while (ancho(p, l, z) > w) { let k = p.length - 1; while (k > 1 && ancho(p.slice(0, k), l, z) > w) k--; if (linea) { out.push(linea); linea = ""; } out.push(p.slice(0, k)); p = p.slice(k); }
        if (linea && ancho(linea + " " + p, l, z) > w) { out.push(linea); linea = p; } else linea = linea ? linea + " " + p : p;
      }
      if (linea) out.push(linea);
    }
    if (max && out.length > max) { let u = out[max - 1]; while (u && ancho(u + "…", l, z) > w) u = u.slice(0, -1).trim(); return out.slice(0, max - 1).concat([u + "…"]); }
    return out;
  }
  const texto = (x, y, t, l, z, color, ancla) => `<text x="${n1(ancla ? x - ancho(t, l, z) / (ancla === "end" ? 1 : 2) : x)}" y="${n1(y)}" ${enPdf ? `font-family="ax${l}"` : `font-family="${LETRAS[l][0]}, sans-serif" font-weight="${LETRAS[l][1]}"`} font-size="${z}" fill="${color}">${esc(t)}</text>`;
  const parrafo = (x, y, ls, l, z, color, alto) => ls.map((t, i) => texto(x, y + i * alto, t, l, z, color)).join("");
  const caja = (x, y, w, h, r, f, borde) => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${r}" ry="${r}" fill="${f}"${borde ? ` stroke="${borde}" stroke-width="0.8"` : ""}/>`;
  const punto = (x, y, r, f, extra) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r}" fill="${f}" ${extra || ""}/>`;
  const trazo = (d, color, g) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${g}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const chip = (x, y, t, f, color, ancla) => { const w = ancho(t, "s", 9.5) + 18; const x0 = ancla === "end" ? x - w : x; return caja(x0, y, w, 19, 9.5, f) + texto(x0 + 9, y + 12.8, t, "s", 9.5, color); };

  // Muñecos de cada movimiento en 48×48: [cabeza x, cabeza y, [líneas del cuerpo], [líneas de apoyo]]
  const FIG = {
    "GM-01": [28, 10, ["M26 17 L18 29 L31 31 L26 43 L33 43", "M26 18 L35 6"]],
    "GM-02": [22, 8, ["M22 15 L22 29 L22 43 L27 43", "M22 29 L33 27 L34 37 L38 36", "M13 18 L31 18"], ["M41 43 L41 34"]],
    "GM-03": [37, 32, ["M29 43 L23 43 L23 30 L21 18 L32 23 L34 27", "M32 24 L30 39"]],
    "GM-04": [7, 35, ["M13 38 L27 38 L43 38", "M27 38 L33 15"], ["M4 43 L44 43"]],
    "GM-05": [24, 8, ["M24 15 L24 29 L19 43", "M24 29 L29 43", "M24 18 L35 21", "M24 18 L14 22"], ["M11 31 C14 38 34 38 37 31", "M37 31 L33 32", "M37 31 L38 35"]],
    "GM-06": [13, 14, ["M23 43 L26 30 L19 18", "M19 18 L15 4", "M23 43 L28 43"]],
    "GM-07": [24, 8, ["M24 16 L24 31 L20 43", "M24 31 L28 43", "M24 18 L33 11 L27 22", "M24 18 L15 27 L22 29"]],
    "GM-08": [23, 7, ["M22 14 L18 24 L25 30 L21 36", "M18 24 L31 29 L33 41"], ["M8 43 L8 37 L25 37 L25 43"]],
    "GM-09": [39, 14, ["M31 43 L25 43 L27 32 L18 23 L33 17", "M32 18 L32 30"]],
    "GM-10": [24, 13, ["M24 20 L24 32 L20 43", "M24 32 L28 43", "M24 21 L15 5", "M24 21 L33 5"]],
    "GM-11": [23, 8, ["M23 15 L23 28 L35 30 L35 43 L39 43", "M23 28 L17 39 L8 42"]],
    "GM-12": [38, 26, ["M41 42 L32 29 L16 29 L22 42 L9 42"], ["M4 45 L44 45"]]
  };
  function figura(id, x, y, t, color, apoyo) {
    const f = FIG[id]; if (!f) return punto(x + t / 2, y + t / 2, t / 6, color);
    const k = t / 48;
    return `<g transform="translate(${n1(x)} ${n1(y)}) scale(${n1(k * 100) / 100})">` + (f[3] || []).map((d) => trazo(d, apoyo, 2.2)).join("") + f[2].map((d) => trazo(d, color, 3.6)).join("") + punto(f[0], f[1], 4.6, color) + "</g>";
  }
  // Dibujo de espaldas (izquierda a la izquierda), en 120×240: media silueta y su reflejo. Los puntos salen de lo observado.
  const MEDIA = "M59 24 L65.5 25 C65 36 68 39.5 76 42 C84 44 89 48 90.5 56 C92 66 94 76 96.5 86 C99 96 101.5 106 103 118 C105 124 106 130 104 135 C102 138 99 136 98.5 131 C98 126 97 122 96 118 C92 106 89 97 86.5 87 C84.5 78 83 71 81.5 66 C81 78 78 88 77 97 C77 104 81 112 82 122 C83.5 140 81 155 78 170 C80 184 79 198 74.5 216 C75 224 80 230 81 233 C81 236 70 236 68.5 233 C67.5 226 67.5 220 67.5 214 C66 200 65 188 66 174 C65 158 62.5 144 60.8 130 L59 130 Z";
  const PUNTOS = { ankle: [[49, 217, "Izquierda"], [71, 217, "Derecha"]], unilateral: [[48, 172, "Izquierda"], [72, 172, "Derecha"]], hip: [[60, 120]], flexion: [[49, 146], [71, 146]], overhead: [[37, 53, "Izquierda"], [83, 53, "Derecha"]], extension: [[60, 97]], rotation: [[60, 74]] };
  function cuerpo(x, y, zonas, k) {
    let d = `<g transform="translate(${n1(x)} ${n1(y)}) scale(${k})"><ellipse cx="60" cy="18" rx="10.5" ry="13" fill="#DCEBE3"/><path d="${MEDIA}" fill="#DCEBE3"/><path d="${MEDIA}" transform="translate(120 0) scale(-1 1)" fill="#DCEBE3"/>`;
    zonas.forEach((z, i) => (PUNTOS[z.key] || []).filter((p) => !p[2] || !z.lados.length || z.lados.includes(p[2])).forEach((p) => { d += punto(p[0], p[1], 9.5, C.blanco) + punto(p[0], p[1], 7.8, C.ambar) + texto(p[0], p[1] + 3.3, String(i + 1), "b", 9.5, C.tinta, "middle"); }));
    return d + "</g>";
  }
  // Fondo verde de la portada (o su versión clara) recortado con las esquinas redondeadas. Es un degradado suave: se puede estirar.
  function luz(cual, x, y, w, h, r) {
    const src = fondos[cual], caj = `x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}"`;
    if (!src) return caja(x, y, w, h, r, cual === "claro" ? C.fondo : C.verde);
    const img = `<image ${caj} preserveAspectRatio="none" href="${src}" xlink:href="${src}"/>`;
    if (!r) return img;
    const id = `luz${++recortes}`;
    return `<clipPath id="${id}"><rect ${caj} rx="${r}" ry="${r}"/></clipPath><g clip-path="url(#${id})">${img}</g>`;
  }
  const MESES = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
  const larga = (f) => { const p = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(f || ""); return p && MESES[p[2] - 1] ? `${+p[1]} de ${MESES[p[2] - 1]} de ${p[3]}` : f || ""; };

  // Reparte un texto corto en líneas parecidas; en un párrafo, solo evita que la última sea una palabra suelta.
  const parejo = (t, l, z, w) => { let ls = partir(t, l, z, w); if (ls.length < 2) return ls; for (let v = w - 4; v > w / 2; v -= 4) { const x = partir(t, l, z, v); if (x.length > ls.length) break; ls = x; } return ls; };
  const sinViuda = (t, l, z, w) => { const ls = partir(t, l, z, w); for (let v = w; v > w * .88 && ls.length > 1; v -= 3) { const x = partir(t, l, z, v); if (x.length === ls.length && x[x.length - 1].trim().split(" ").length > 2) return x; } return ls; };

  // Textos fijos. Salen del brand book, de la guía de tono y de la web: antes de cambiar uno, mirar cómo lo dicen ahí.
  // El contenido y su orden son los del Athlete Report de Marc: objetivo, lo observado, lo que queremos entender y los próximos
  // pasos que acuerda el profesional. Nada de recuentos, ejercicios ni Every Day Work: están fuera por decisión suya.
  // Cada claim aparece una sola vez: el eje en la portada, los atletas al abrir y Live in Loop al cerrar.
  const VOZ = {
    claim: "Todo empieza contigo.",
    atletas: "No entrenamos personas.\nConstruimos atletas.",
    atleta: "Para nosotros, un atleta no es alguien que compite. Es alguien que se cuida, entrena porque forma parte de quien es y tiene hábitos sólidos. Da igual tu punto de partida: el rigor es el mismo. Lo que cambia es el plan, porque no hay dos personas iguales.",
    hoy: "No es un examen: es la base de tu plan. Esto es lo que hemos observado.",
    resto: "Aquí no hemos registrado nada concreto que destacar.",
    entender: "Comparamos tareas para entender cómo te mueves. No significa que haya una lesión.",
    plan: "Lo que tu profesional ha acordado contigo. Cada decisión tiene un porqué.",
    loop: (f) => `Revisamos, medimos y ajustamos para volver a empezar desde más arriba. ${f ? `Nos reunimos contigo el ${f}. Hasta entonces` : "Mientras tanto"} tienes detrás a un equipo que conoce tu caso: entrenamiento, fisioterapia, nutrición y mindset. Si algo te molesta o te surge una duda, escríbenos y lo vemos.`
  };
  function portada(d) {
    const pila = d.nombre.trim().split(/\s+/)[0] || "", fin = "el eje eres tú";
    let c = luz("portada", 0, 0, W, H, 0) + (logo ? `<image x="${M}" y="${M}" width="${LOGO[0]}" height="${LOGO[1]}" href="${logo}" xlink:href="${logo}"/>` : "");
    const aviso = [d.borrador && "Borrador, pendiente de revisar", d.prueba && "Ejemplo con datos inventados"].filter(Boolean);
    aviso.forEach((t, i) => { c += chip(W - M, M + 8 + i * 28, t, C.ambarSuave, C.ambarTexto, "end"); });
    // Panel de abajo: con lo que vino la persona y los datos de la cita
    const datos = [[larga(d.fecha), d.servicio], d.referente && [d.referente, "Tu profesional en AXIS"], d.proxima && [larga(d.proxima), "Tu próxima reunión"]].filter(Boolean);
    const x = 20, w = W - 40, p = 30, aw = w - 2 * p, meta = d.objetivo || "Lo concretamos contigo.";
    let z = 21, ls = partir(meta, "m", z, aw); if (ls.length > 4) { z = 15; ls = partir(meta, "m", z, aw, 11); }
    const il = Math.round(z * 1.36), h = 52 + ls.length * il + 82, y = H - 20 - h, cw = aw / datos.length;
    let t = 58; while (t > 26 && Math.max(ancho(pila + ",", "m", t), ancho(fin, "m", t)) > A - 6) t -= 2;
    const base = y - 84;
    c += (pila ? texto(M, base - t * 1.04, pila + ",", "m", t, C.blanco) : "") + texto(M, base, pila ? fin : "El eje eres tú", "m", t, C.blanco) + texto(M + 2, y - 42, VOZ.claim, "m", 21, C.blanco);
    c += caja(x, y, w, h, 34, C.blanco) + texto(x + p, y + 37, "Lo que quieres conseguir", "r", 12.5, C.gris) + parrafo(x + p, y + 42 + il, ls, "m", z, C.tinta, il);
    const yd = y + h - 64;
    datos.forEach(([v, l], i) => { const xd = x + p + i * cw; c += texto(xd, yd + 18, partir(v, "s", 13, cw - 12, 1)[0], "s", 13, C.verde) + texto(xd, yd + 34, partir(l, "r", 10.5, cw - 12, 1)[0], "r", 10.5, C.gris); });
    return c;
  }

  function paginas(d) {
    const pags = [portada(d)], TOPE = H - PIE; let c = "", y = 0;
    const abrir = () => { c = luz("claro", 0, 0, W, H, 0); y = 46; };
    const nueva = () => { pags.push(c); abrir(); };
    const cabe = (h) => { if (y + h > TOPE && y > 46) nueva(); };
    // Dos maneras de titular sobre la misma rejilla: encima cuando debajo va una ficha, y al lado cuando va texto.
    const X2 = M + 218, A2 = W - M - X2, AIRE = 26;
    const titulo = (t, sigue, nota) => { const alto = nota ? 46 : 30; if (y > 46) y += AIRE; cabe(alto + (sigue || 0)); c += texto(M, y + 14, t, "m", 17, C.tinta) + (nota ? texto(M, y + 31, nota, "r", 10.5, C.gris) : ""); y += alto; };
    const alLado = (t, nota, x = M, color = C.tinta, gris = C.gris) => {
      const ls = t.split("\n").flatMap((l) => partir(l, "m", 17, X2 - x - 14)), ln = nota ? parejo(nota, "r", 10.5, X2 - x - 34) : [], alto = ls.length * 21 + (ln.length ? 3 + ln.length * 14 : 0);
      return { alto, pinta: (y0) => { c += parrafo(x, y0 + 14, ls, "m", 17, color, 21) + (ln.length ? parrafo(x, y0 + 14 + ls.length * 21 - 2, ln, "r", 10.5, gris, 14) : ""); } };
    };
    // Una lista que cabe entera en una página no se parte: pasa completa a la siguiente.
    const junta = (base, fs) => { const h = base + fs.reduce((s, f) => s + f.h, 0); return h <= TOPE - 46 - 58 ? h : base + fs[0].h; };
    abrir();

    // Qué entendemos por atleta y, después, el mensaje del entrenador: título a la izquierda y texto a la derecha.
    const carta = (tit, t) => {
      const lado = alLado(tit); let ls = sinViuda(t, "r", 11, A2);
      if (y > 46) y += AIRE;
      cabe(Math.max(lado.alto, Math.min(ls.length, 4) * 17)); lado.pinta(y);
      let suelo = y + lado.alto;
      while (ls.length) { const n = Math.max(1, Math.min(ls.length, Math.floor((TOPE - y) / 17))); c += parrafo(X2, y + 13, ls.slice(0, n), "r", 11, C.tinta, 17); y += n * 17; ls = ls.slice(n); if (ls.length) { nueva(); suelo = 0; } }
      y = Math.max(y, suelo);
    };
    carta(VOZ.atletas, VOZ.atleta);
    if (d.mensaje) carta(d.referente ? `${d.referente.split(" ")[0]} te lo explica` : "Te lo explicamos", d.mensaje);

    // Movimientos: una sola ficha con una fila por movimiento. A la derecha del todo, el lado del cuerpo.
    const ojo = d.movimientos.filter((m) => !m.bien), bien = d.movimientos.filter((m) => m.bien);
    if (ojo.length) {
      const filas = ojo.map((m) => {
        const nom = parejo(m.nombre, "s", 12, X2 - M - 82);
        const cosas = m.cosas.concat(m.molesta ? ["Notaste molestias"] : []).map((t) => { const [, que, lado] = t.match(/^(.*) \(([^()]*)\)$/) || [0, t, ""]; return { lado, ls: partir(que, "r", 11, A2 - 18 - (lado ? ancho(lado, "r", 10) + 10 : 0)) }; });
        const hc = cosas.reduce((s, x) => s + x.ls.length * 14 + 4, -4); return { m, nom, cosas, hc, h: Math.max(62, hc + 30) };
      });
      titulo("Cómo te mueves hoy", junta(0, filas), VOZ.hoy);
      while (filas.length) {
        cabe(filas[0].h);
        let n = 1, h = filas[0].h; while (n < filas.length && y + h + filas[n].h <= TOPE) h += filas[n++].h;
        c += caja(M, y, A, h, 24, C.blanco);
        filas.splice(0, n).forEach(({ m, nom, cosas, hc, h: hf }, i) => {
          if (i) c += `<path d="M${M + 66} ${n1(y)} H${W - M - 18}" stroke="${C.linea}" stroke-width="0.8"/>`;
          const yi = y + (hf - 38) / 2; c += luz("panel", M + 14, yi, 38, 38, 12) + figura(m.id, M + 19, yi + 5, 28, C.blanco, "#A9CFC1") + parrafo(M + 66, y + hf / 2 - (nom.length - 1) * 7.5 + 4.2, nom, "s", 12, C.tinta, 15);
          let yy = y + (hf - hc) / 2 + 10.5;
          cosas.forEach((x) => { c += parrafo(X2, yy, x.ls, "r", 11, C.tinta, 14) + (x.lado ? texto(W - M - 18, yy, x.lado, "r", 10, C.gris, "end") : ""); yy += x.ls.length * 14 + 4; });
          y += hf;
        });
      }
    }
    if (bien.length) {
      const w = A2 / 2, filas = [], lado = alLado(ojo.length ? "También hemos visto" : "Cómo te mueves hoy", VOZ.resto);
      for (let i = 0; i < bien.length; i += 2) filas.push(bien.slice(i, i + 2));
      y += AIRE; cabe(Math.max(lado.alto, Math.min(filas.length, 2) * 36)); lado.pinta(y);
      let suelo = y + lado.alto;
      filas.forEach((f) => { if (y + 36 > TOPE) { nueva(); suelo = 0; } f.forEach((m, i) => { const x0 = X2 + i * w, ls = partir(m.nombre, "r", 11, w - 46, 2); c += caja(x0, y, 28, 28, 9, C.blanco) + figura(m.id, x0 + 3.5, y + 3.5, 21, C.verde, "#9CC4C0") + parrafo(x0 + 38, y + 18 - (ls.length - 1) * 6.5, ls, "r", 11, C.tinta, 13); }); y += 36; });
      y = Math.max(y - 8, suelo);
    }

    // Cuerpo con las zonas
    const zonas = d.zonas;
    if (zonas.length) {
      const w1 = 190, x2 = M + w1 + 28, w2 = A - w1 - 28;
      const filas = zonas.map((z) => { const ls = parejo(z.nombre, "m", 12.5, w2 - 34); return { z, ls, h: ls.length * 17 + 26 }; });
      const suma = filas.reduce((s, f) => s + f.h, 0), hueco = TOPE - y - AIRE - 46;
      // La figura se encoge un poco si así cabe en lo que queda de página.
      const h = Math.max(suma, hueco >= 235 ? Math.min(298, hueco) : 298), k = Math.min(1.1, (h - 34) / 240);
      titulo("Lo que queremos entender", h, VOZ.entender);
      c += luz("panel", M, y, w1, h, 30) + cuerpo(M + w1 / 2 - 60 * k, y + (h - 14 - 240 * k) / 2, zonas, k) + texto(M + w1 / 2, y + h - 13, "Visto de espaldas", "r", 10, "#DCEBE3", "middle");
      let yy = y + (h - suma) / 2 + 4;
      filas.forEach(({ z, ls, h: hf }, i) => {
        c += punto(x2 + 9, yy + 9.5, 9.5, C.ambar) + texto(x2 + 9, yy + 13.4, String(i + 1), "b", 11, C.tinta, "middle") + parrafo(x2 + 30, yy + 13.6, ls, "m", 12.5, C.tinta, 17);
        yy += hf;
      });
      y += h;
    }

    // Plan, sobre el verde de la portada: es lo que la persona se lleva
    const plan = (d.trabajo.length ? d.trabajo : [d.borrador ? "Lo decidimos contigo cuando terminemos de revisar la valoración." : "Lo concretamos contigo."]).map((t) => { const ls = parejo(t, "m", 12, A2 - 26); return { ls, h: ls.length * 16 + 18 }; });
    const cab = alLado("Tus líneas de trabajo", d.trabajo.length ? VOZ.plan : "", M + 26, C.blanco, "#DCEBE3");
    y += AIRE; cabe(Math.max(cab.alto + 48, junta(28, plan)));
    for (let primera = true; plan.length; primera = false) {
      cabe(28 + plan[0].h);
      let n = 1, s = plan[0].h; while (n < plan.length && y + 28 + s + plan[n].h <= TOPE) s += plan[n++].h;
      const h = Math.max(28 + s, primera ? cab.alto + 48 : 0);
      c += luz("panel", M, y, A, h, 28); if (primera) cab.pinta(y + 23);
      let yy = y + 14 + Math.max(0, h - 28 - s) / 2;
      plan.splice(0, n).forEach((f, i) => { if (i) c += `<path d="M${X2} ${n1(yy)} H${W - M - 26}" stroke="#8FBFAF" stroke-opacity="0.6" stroke-width="0.7"/>`; c += parrafo(X2, yy + 21, f.ls, "m", 12, C.blanco, 16); yy += f.h; });
      y += h;
    }

    // Cierre: la próxima cita. Nunca sola en una página, que la fecha ya sale en la portada.
    if (y + AIRE + partir(VOZ.loop(larga(d.proxima)), "r", 11, A2).length * 17 <= TOPE) carta("Live in Loop", VOZ.loop(larga(d.proxima)));
    pags.push(c);
    return cerrar(pags, (d.borrador ? "Borrador, pendiente de revisar. " : "") + "Describe cómo te mueves hoy; no es un diagnóstico médico.", true);
  }
  const cerrar = (pags, nota, conPortada) => pags.map((p, i) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Página ${i + 1} de ${pags.length}">${p}${conPortada && !i ? "" : texto(M, H - 24, nota, "r", 9.5, C.gris) + texto(W - M, H - 24, `${i + 1} de ${pags.length}`, "r", 9.5, C.gris, "end") + (conPortada ? texto(W - M - 48, H - 24, "theaxistraining.com", "r", 9.5, C.gris, "end") : "")}</svg>`);

  // Informes del equipo (interno y de sala): el mismo aspecto, con cada apartado del texto en su tarjeta.
  function paginasEquipo({ titulo, nombre, detalle, texto: t, esTitulo }) {
    const pags = []; let c = "", y = 0;
    const cab = (primera) => { c = caja(0, 0, W, H, 0, C.fondo); if (!primera) { c += texto(M, 40, titulo, "s", 10, C.gris) + texto(W - M, 40, nombre, "s", 10, C.gris, "end"); y = 56; return; }
      c += luz("panel", 16, 16, W - 32, 104, 28) + texto(M, 58, partir(nombre, "m", 25, A, 1)[0], "m", 25, C.blanco) + texto(M, 80, titulo, "s", 12.5, C.blanco) + texto(M, 99, partir(detalle, "r", 11, A, 1)[0], "r", 11, "#DCEBE3"); y = 134; };
    const secciones = []; let s = null;
    t.split("\n").forEach((l) => { if (esTitulo(l)) secciones.push(s = { tit: l, ls: [] }); else if (s && (l.trim() || s.ls.length)) s.ls.push(l); });
    cab(true);
    secciones.forEach(({ tit, ls }) => {
      while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
      let filas = ls.flatMap((l) => { if (!l.trim()) return [{ h: 6 }]; const p = l.startsWith("- "), sang = p ? 12 : /^ {3}/.test(l) ? 12 : 0; return partir(p ? l.slice(2) : l, "r", 11, A - 32 - sang).map((x, i) => ({ h: 15, x, sang, p: p && !i, g: sang && !p, b: /^GM-\d+ [^:;]*$/.test(l) })); });
      let primero = true;
      while (filas.length) {
        const base = primero ? 40 : 22;
        if (y + base + Math.min(3, filas.length) * 15 > H - PIE) { pags.push(c); cab(false); }
        let h = base, n = 0; while (n < filas.length && (n === 0 || y + h + filas[n].h <= H - PIE)) h += filas[n++].h;
        c += caja(M, y, A, h, 20, C.blanco, C.linea);
        if (primero) c += texto(M + 16, y + 22, tit[0] + tit.slice(1).toLowerCase(), "b", 12.5, C.verde);
        let yy = y + (primero ? 41 : 21);
        filas.slice(0, n).forEach((f) => { if (f.p) c += punto(M + 19, yy - 3.6, 2.2, C.verde); if (f.x) c += texto(M + 16 + f.sang, yy, f.x, f.b ? "s" : "r", 11, f.g ? C.gris : C.tinta); yy += f.h; });
        filas = filas.slice(n); primero = false; y += h + 9;
      }
    });
    pags.push(c);
    return cerrar(pags, "Documento interno de AXIS con datos de salud. No lo compartas fuera del equipo.");
  }

  const aBase64 = (buf) => { const b = new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); };
  const bajar = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`falta ${url}`); return r.arrayBuffer(); };
  const unaVez = (fn) => { let p = null; return () => p || (p = fn().catch((e) => { p = null; throw e; })); };
  // Fondos: la luz verde de AXIS. Se pintan una vez y se guardan como imagen, porque los degradados difuminados no pasan bien a PDF.
  // El grano, casi invisible, evita que el degradado se vea a franjas.
  function pintar(w, h, base, focos, grano, encima) {
    const l = document.createElement("canvas"), k = l.getContext("2d"); l.width = w; l.height = h;
    const g = k.createLinearGradient(0, 0, w * .35, h); base.forEach(([p, col]) => g.addColorStop(p, col)); k.fillStyle = g; k.fillRect(0, 0, w, h);
    for (const [x, y, r, rgb, a] of focos) { const f = k.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * w); for (let i = 0; i <= 8; i++) { const t = i / 8; f.addColorStop(t, `rgba(${rgb},${a * (1 - t) * (1 - t) * (1 + 2 * t)})`); } k.fillStyle = f; k.fillRect(0, 0, w, h); }
    if (encima) encima(k, w, h);
    const px = k.getImageData(0, 0, w, h), v = px.data; let s = 7;
    for (let i = 0; i < v.length; i += 4) { s = (s * 16807) % 2147483647; const n = (s / 2147483647 - .5) * grano; v[i] += n; v[i + 1] += n; v[i + 2] += n; }
    k.putImageData(px, 0, 0); return l;
  }
  const imagen = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
  async function pintarFondos() {
    const [marca, simbolo] = await Promise.all([imagen("img/axis-logo-blanco.png"), imagen("img/axis-simbolo-blanco.png")]);
    const VERDE = [[0, "#1B4A46"], [.45, "#2F6F6D"], [1, "#4E8F76"]];
    const tapa = pintar(1190, 1684, VERDE, [[.95, .02, .95, "208,232,148", .66], [.1, .5, .8, "18,52,48", .5], [.8, 1.05, 1, "186,220,176", .8], [.0, 1.1, .8, "120,190,170", .5], [.2, .62, .6, "24,66,60", .45]], 3, (k, w) => {
      const a = w * .96, b = a * simbolo.naturalHeight / simbolo.naturalWidth; k.save(); k.globalAlpha = .2; k.translate(w * .87, w * .43); k.rotate(-.12); k.drawImage(simbolo, -a / 2, -b / 2, a, b); k.restore();
    });
    fondos.portada = tapa.toDataURL("image/jpeg", .93);
    fondos.panel = pintar(700, 700, [[0, "#1B4A46"], [.45, "#2C6967"], [1, "#3D7E68"]], [[1, 0, 1, "190,220,130", .3], [.05, 1, .9, "18,52,48", .35]], 3).toDataURL("image/jpeg", .93);
    fondos.claro = pintar(595, 842, [[0, "#F3F8F3"], [1, "#EFF6F2"]], [[1, 0, .8, "214,226,160", .5], [0, 1, .85, "150,205,185", .38]], 2).toDataURL("image/jpeg", .9);
    // El logo va ya sobre su trozo de fondo: con transparencia, algunos lectores de PDF lo agrisan.
    const pinta = (fondo, x, y, f) => { const l = document.createElement("canvas"), k = l.getContext("2d"), z = 5; l.width = LOGO[0] * z; l.height = LOGO[1] * z; k.imageSmoothingQuality = "high"; k.drawImage(fondo, x * f, y * f, LOGO[0] * f, LOGO[1] * f, 0, 0, l.width, l.height); for (let v = 0; v < 3; v++) k.drawImage(marca, 0, 0, l.width, l.height); return l.toDataURL("image/jpeg", .95); };
    LOGO[1] = LOGO[0] * marca.naturalHeight / marca.naturalWidth;
    logo = pinta(tapa, M, M, 2);
  }
  // Las medidas del texto dependen de que las letras estén cargadas: se espera antes de dibujar.
  const letras = unaVez(async () => {
    await Promise.all(Object.values(LETRAS).map(([f, w]) => document.fonts.load(`${w} 12px "${f}"`, "Añó").catch(() => {})));
    try { await pintarFondos(); } catch (e) { logo = ""; }
    cargadas++;
  });
  const script = ([src, integrity]) => new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.integrity = integrity; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = () => { s.remove(); ko(new Error("no se ha podido cargar el creador de PDF; revisa la conexión")); }; document.head.appendChild(s); });
  const librerias = unaVez(async () => { for (const l of LIBS) await script(l); });
  const ttf = unaVez(async () => Promise.all(Object.entries(LETRAS).map(async ([k, l]) => [k, l[2] + ".ttf", aBase64(await bajar(`fuentes/${l[2]}.ttf`))])));

  async function crear(datos) {
    await letras(); await librerias();
    const fuentes = await ttf();
    const pdf = new window.jspdf.jsPDF({ unit: "pt", format: [W, H], compress: true });
    fuentes.forEach(([k, f, b]) => { pdf.addFileToVFS(f, b); pdf.addFont(f, "ax" + k, "normal"); });
    pdf.setProperties({ title: `Valoración de ${datos.nombre}`, author: "AXIS Health & Performance" });
    let hojas; enPdf = true; try { hojas = datos.texto ? paginasEquipo(datos) : paginas(datos); } finally { enPdf = false; }
    const taller = document.createElement("div"); taller.style.cssText = "position:absolute;left:-9999px;top:0"; document.body.appendChild(taller);
    try {
      for (let i = 0; i < hojas.length; i++) { if (i) pdf.addPage([W, H]); taller.innerHTML = hojas[i]; await window.svg2pdf.svg2pdf(taller.firstChild, pdf, { x: 0, y: 0, width: W, height: H }); }
    } finally { taller.remove(); }
    return pdf;
  }
  async function descargar(datos, nombre) { (await crear(datos)).save(nombre); }
  window.AxisValPdf = { paginas, letras, listas: () => cargadas, crear, descargar };
})();
